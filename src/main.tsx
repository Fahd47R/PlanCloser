import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { Analytics } from "@vercel/analytics/react";
import { TrustPages, PlanningTrustNote } from "./components/trust-pages";
import { filterAnalyticsEvent } from "./privacy-analytics";
import "@fontsource-variable/instrument-sans";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Copy,
  Download,
  House,
  LockKeyhole,
  Menu,
  Moon,
  Share2,
  Sun,
  Users,
  X,
  Sparkles,
} from "lucide-react";
import {
  CalendarCheck,
  CheckCircle,
  ForkKnife,
  LinkSimple,
  ShieldCheck,
  Ticket,
  Timer,
  UsersThree,
} from "@phosphor-icons/react";
import { Option } from "./decision-engine";
import {
  compareAggregates,
  DEMO_AGGREGATES,
  DEMO_RESPONSES,
  HOME_EXAMPLE_RESPONSES,
  HOME_EXAMPLE_ROWS,
} from "./decision-fixtures";
import { requireSupabase, supabase } from "./lib/supabase";
import { HomeDecisionWidget } from "./components/home-decision-widget";
import { HeroStoryStage } from "./components/hero-story-stage";
import { useScrollReveal } from "./use-scroll-reveal";
import { PlaceDiscovery } from "./components/place-discovery";
import { hydratePlaceOptions, type PlaceSuggestion } from "./places";
import { ensureVerifiedOrganizerSession, requestOrganizerEmailRecovery } from "./organizer-auth";
import { buildPlanInviteMessage, buildPlanReminderMessage, whatsappShareUrl } from "./sharing";
import {
  defaultCurrencyForLanguage,
  getClientTimezone,
  isSupportedCurrency,
  SUPPORTED_CURRENCIES,
} from "./locale-currency";
import {
  clearCreateDraft,
  countFilledOptionalFields,
  defaultCloseAtIso,
  ensureFutureOption,
  getFirstInvalidFieldId,
  loadCreateDraft,
  newOptionInput,
  saveCreateDraft,
  validateCreateStep1,
  validateCreateStep2,
  type CreateOptionInput,
} from "./create-draft";
import {
  buildConfirmedPlanIcs,
  createInteractiveDemoOptions,
  DEMO_INITIAL_BUDGET,
  DEMO_INITIAL_VOTES,
  evaluateDemoPlan,
  type DemoVotes,
} from "./demo-model";
import "./styles.css";
import "./account.css";
import "./design-system.css";

type DemoOption = Option & { startsAt: Date };
const DEMO_LOCATION = "The Garden Room";

function nextLocalWeekday(weekday: number) {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysAhead = (weekday - date.getDay() + 7) % 7 || 7;
  date.setDate(date.getDate() + daysAhead);
  return date;
}

function withLocalTime(date: Date, time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  const result = new Date(date);
  result.setHours(hours, minutes, 0, 0);
  return result;
}

function formatDemoDate(date: Date, language: Language = "en") {
  return new Intl.DateTimeFormat(language === "ar" ? "ar" : "en", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function formatDemoTime(date: Date, language: Language = "en") {
  return new Intl.DateTimeFormat(language === "ar" ? "ar" : "en", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function createDemoOption(
  id: string,
  label: string,
  date: Date,
  time: string,
  cost: number,
  sortOrder: number,
): DemoOption {
  const startsAt = withLocalTime(date, time);
  return {
    id,
    label,
    date: formatDemoDate(startsAt),
    time: formatDemoTime(startsAt),
    location: DEMO_LOCATION,
    cost,
    sortOrder,
    startsAt,
  };
}

const nextFriday = nextLocalWeekday(5);
const nextSaturday = nextLocalWeekday(6);
const options: DemoOption[] = [
  createDemoOption("a", "Italian Dinner", nextFriday, "19:00", 40, 0),
  createDemoOption("b", "Riverside Hike", nextSaturday, "10:00", 0, 1),
  createDemoOption("c", "Glow Putt Mini Golf", nextSaturday, "19:30", 25, 2),
];
// Demo rendering consumes a sanitized, server-shaped aggregate DTO. Raw budgets never enter browser state.
const demoResultRows = options.map((option, index) => {
  const aggregate = DEMO_AGGREGATES[index];
  return {
    option,
    ...aggregate,
    reason: `${aggregate.fit} of ${DEMO_RESPONSES} respondents are both available and within budget.`,
  };
});
const demoResult = {
  totalResponses: DEMO_RESPONSES,
  winner: [...demoResultRows].sort((a, b) => compareAggregates(a, b))[0],
  results: demoResultRows,
};
const homeExampleWinner = [...HOME_EXAMPLE_ROWS].sort(compareAggregates)[0];

function go(path: string) {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
function showToast(message: string) {
  document.querySelector(".app-toast")?.remove();
  const toast = document.createElement("div");
  toast.className = "app-toast";
  toast.setAttribute("role", "status");
  toast.textContent = message;
  document.body.appendChild(toast);
  window.setTimeout(() => toast.classList.add("leaving"), 1700);
  window.setTimeout(() => toast.remove(), 2000);
}
async function copyText(value: string, toastMessage = "Copied to clipboard") {
  try {
    await navigator.clipboard.writeText(value);
    showToast(toastMessage);
  } catch {
    showToast("Copy failed — select the link manually");
  }
}
async function shareToChat(value: string, title = "PlanCloser plan", ar = false) {
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, text: value });
      showToast(ar ? "تمت المشاركة بنجاح" : "Shared successfully");
      return;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      // Non-abort error: fall through to WhatsApp / clipboard fallback.
    }
  }
  try {
    const popup = window.open(whatsappShareUrl(value), "_blank", "noopener,noreferrer");
    if (popup) {
      showToast(ar ? "تم فتح رابط المشاركة" : "Opened share chat");
      return;
    }
  } catch {
    // Popup blocked or unavailable: fall back to clipboard copy.
  }
  await copyText(value, ar ? "تم نسخ التفاصيل للمشاركة" : "Copied details to share");
}
function whatsappShare(value: string) {
  window.open(whatsappShareUrl(value), "_blank", "noopener,noreferrer");
}
function safeCalendarFilename(title: string) {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 64);
  return (slug || "plancloser-confirmed-plan") + ".ics";
}

function downloadCalendarFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadClientIcs(params: {
  id: string;
  title: string;
  location: string;
  description: string;
  startsAt: Date | string;
  confirmationUrl: string;
  ar?: boolean;
}) {
  const start = params.startsAt instanceof Date ? params.startsAt : new Date(params.startsAt);
  const end = new Date(start.getTime() + 90 * 60 * 1000);
  const calendar = buildConfirmedPlanIcs({
    id: params.id,
    title: params.title,
    description: params.description,
    location: params.location,
    startsAt: start,
    endsAt: end,
    confirmationUrl: params.confirmationUrl,
  });
  downloadCalendarFile(
    new Blob([calendar], { type: "text/calendar;charset=utf-8" }),
    safeCalendarFilename(params.title),
  );
  showToast(params.ar ? "تم تجهيز ملف التقويم (.ics)" : "Calendar file (.ics) is ready");
}
async function downloadRemoteIcs(
  publicToken: string,
  title: string,
  fallback?: {
    id: string;
    location: string;
    description: string;
    startsAt: string | Date;
    confirmationUrl: string;
    ar?: boolean;
  },
) {
  try {
    const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    const apiKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;
    if (!baseUrl || !apiKey)
      throw new Error("Calendar export is not configured.");
    const response = await fetch(
      `${baseUrl}/functions/v1/plan-ics?token=${encodeURIComponent(publicToken)}`,
      { headers: { apikey: apiKey } },
    );
    if (!response.ok) throw new Error("Calendar export is unavailable.");
    const blob = await response.blob();
    downloadCalendarFile(blob, safeCalendarFilename(title));
    showToast(fallback?.ar ? "تم تجهيز ملف التقويم (.ics)" : "Calendar file is ready");
  } catch (e) {
    if (fallback) {
      downloadClientIcs({
        id: fallback.id,
        title,
        location: fallback.location,
        description: fallback.description,
        startsAt: fallback.startsAt,
        confirmationUrl: fallback.confirmationUrl,
        ar: fallback.ar,
      });
      return;
    }
    showToast(
      e instanceof Error ? e.message : "Calendar export failed.",
    );
  }
}
async function guestResponse(
  action: "submit" | "edit" | "load",
  payload: Record<string, unknown>,
) {
  const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const apiKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;
  if (!baseUrl || !apiKey)
    throw new Error("Guest responses are not configured.");
  const response = await fetch(`${baseUrl}/functions/v1/guest-response`, {
    method: "POST",
    headers: { apikey: apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      typeof data.error === "string"
        ? data.error
        : "Unable to save the response.",
    );
  return data;
}
function secureToken() {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
}
function formatDate(iso: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}
function formatTime(iso: string) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}
function formatMoney(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}
function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <img
        src="/assets/plancloser-mark.webp"
        alt=""
        width="512"
        height="512"
        decoding="async"
      />
    </span>
  );
}
type Language = "en" | "ar";
type Theme = "light" | "dark";
const THEME_STORAGE_KEY = "plancloser-theme";

function readSavedTheme(): Theme | null {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "light" || saved === "dark" ? saved : null;
  } catch {
    return null;
  }
}

function getSystemTheme(): Theme {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document
    .querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "dark" ? "#081215" : "#f8f7f2");
}

function useTheme() {
  const [theme, setThemeState] = useState<Theme>(
    () => readSavedTheme() ?? getSystemTheme(),
  );
  const hasExplicitChoice = useRef(readSavedTheme() !== null);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const onThemeChange = (event: Event) => {
      const next = (event as CustomEvent<Theme>).detail;
      hasExplicitChoice.current = true;
      setThemeState(next);
    };
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onSystemThemeChange = () => {
      if (!hasExplicitChoice.current) {
        setThemeState(media?.matches ? "dark" : "light");
      }
    };
    window.addEventListener("plancloser-theme-change", onThemeChange);
    media?.addEventListener("change", onSystemThemeChange);
    return () => {
      window.removeEventListener("plancloser-theme-change", onThemeChange);
      media?.removeEventListener("change", onSystemThemeChange);
    };
  }, []);

  const setTheme = (next: Theme) => {
    hasExplicitChoice.current = true;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // The in-memory choice still applies when storage is unavailable.
    }
    applyTheme(next);
    setThemeState(next);
    window.dispatchEvent(
      new CustomEvent("plancloser-theme-change", { detail: next }),
    );
  };

  return { theme, setTheme };
}

function readSavedLanguage(): Language {
  try {
    return window.localStorage.getItem("plancloser-language") === "ar"
      ? "ar"
      : "en";
  } catch {
    return "en";
  }
}

const ARABIC_TRANSLATIONS: Record<string, string> = {
  "How it works": "كيف يعمل", Features: "المزايا", Blog: "المدونة", Demo: "تجربة",
  "Log in": "تسجيل الدخول", Dashboard: "لوحة التحكم", Account: "الحساب", "Log out": "تسجيل الخروج",
  "Start a plan": "أنشئ خطة", "Try the demo": "جرّب العرض", "No accounts for guests": "لا حسابات للضيوف",
  "Private budgets": "ميزانيات خاصة", "Automatic decision": "قرار تلقائي", "Decision clarity for every group": "وضوح القرار لكل مجموعة",
  "Stop discussing": "توقف عن النقاش", "Get a confirmed plan": "واحصل على خطة مؤكدة",
  "Propose an activity, collect availability and budget, and automatically lock the best option.": "اقترح نشاطاً، واجمع التوافر والميزانية، وثبّت أفضل خيار تلقائياً.",
  "Add a few options": "أضف عدة خيارات", "Give the group real choices.": "امنح المجموعة خيارات حقيقية.",
  "Share one link": "شارك رابطاً واحداً", "Friends vote privately.": "يصوّت الأصدقاء بخصوصية.",
  "We confirm the best fit": "نؤكد الخيار الأنسب", "No more group-chat limbo.": "لا مزيد من التردد في الدردشة.",
  "Your options": "خياراتك", "Private fit": "التوافق الخاص", "PLAN CONFIRMED": "الخطة مؤكدة",
  "Watch PlanCloser decide": "شاهد PlanCloser يقرر", "A clear result,": "نتيجة واضحة،", "not a black box.": "وليست قراراً غامضاً.",
  "Example plan": "خطة تجريبية", Option: "الخيار", Available: "متاح", "Within budget": "ضمن الميزانية", Both: "كلاهما",
  "Everything you need": "كل ما تحتاجه", "Less coordination": "تنسيق أقل", "More doing the thing": "وقت أكثر للاستمتاع",
  "Built for the plans that stall in group chat.": "مصمم للخطط التي تتعطل في دردشة المجموعة.",
  "Guests stay guests": "الضيوف يبقون ضيوفاً", "One link. No account or app required.": "رابط واحد. لا حساب أو تطبيق مطلوب.",
  "Private by design": "الخصوصية في التصميم", "Budgets stay hidden from hosts and guests.": "تبقى الميزانيات مخفية عن المنظم والضيوف.",
  "Closes itself": "يغلق تلقائياً", "A deadline turns opinions into a decision.": "الموعد النهائي يحول الآراء إلى قرار.",
  "Easy to share": "سهل المشاركة", "Send a secure link anywhere your group chats.": "أرسل رابطاً آمناً إلى أي دردشة.",
  "Calendar-ready": "جاهز للتقويم", "The confirmed plan exports in one tap.": "صدّر الخطة المؤكدة بلمسة واحدة.",
  "Reason you can trust": "سبب يدعو للثقة", "See exactly why the winning option fit best.": "اعرف بالضبط لماذا كان الخيار الفائز الأنسب.",
  "Create your plan": "أنشئ خطتك", "Get everyone aligned with a few simple options.": "اجعل الجميع على توافق مع خيارات بسيطة.",
  "What are you doing?": "ماذا ستفعلون؟", Optional: "اختياري", Description: "الوصف", "Default location": "الموقع الافتراضي",
  "When could you go?": "متى يمكنكم الذهاب؟", "When should voting close?": "متى ينتهي التصويت؟", "Review and publish": "راجع وانشر",
  "Ready to share": "جاهز للمشاركة", "Live preview": "معاينة مباشرة", "Share your plan": "شارك خطتك", responses: "ردود",
  Open: "مفتوح", "Response saved": "تم حفظ الرد", "You’re all set.": "تم كل شيء.",
  "Which options work for you?": "ما الخيارات المناسبة لك؟", "Which times work for you?": "ما الأوقات المناسبة لك؟",
  "What’s your comfortable budget per person?": "ما الميزانية المريحة لك لكل شخص؟", "What’s your budget per person?": "ما ميزانيتك لكل شخص؟",
  "Your budget stays private.": "تبقى ميزانيتك خاصة.", "Voting closes": "ينتهي التصويت", Confirmed: "مؤكدة",
  "Total responses": "إجمالي الردود", "Best match rate": "أفضل نسبة توافق", "Budget alignment": "توافق الميزانية",
  "Decision made.": "تم اتخاذ القرار.", "Plan confirmed.": "تم تأكيد الخطة.", "Voting closed automatically": "أُغلق التصويت تلقائياً",
  "Based on availability and budget fit, we picked the best option that works for the most people.": "بناءً على التوافر والتوافق مع الميزانية، اخترنا الخيار الأنسب لأكبر عدد من الأشخاص.",
  "Submit response": "أرسل الرد", "The organizer and other guests can’t see it.": "لا يستطيع المنظم أو الضيوف الآخرون رؤيته.",
  "Available to attend": "المتاحون للحضور", "Other options": "خيارات أخرى", "Selected because it works for the most people": "تم اختيارها لأنها تناسب أكبر عدد من الأشخاص",
  "Invitation unavailable": "الدعوة غير متاحة", "We couldn’t open this plan.": "تعذر فتح هذه الخطة.", "Loading plan": "جارٍ تحميل الخطة",
  "Opening your invite…": "جارٍ فتح دعوتك…", "Plan unavailable": "الخطة غير متاحة", "This plan is not confirmed yet.": "لم يتم تأكيد هذه الخطة بعد.",
  "Responses can no longer be changed.": "لم يعد بإمكانك تعديل الردود.", "Guest voting": "تصويت الضيوف", "You've been invited": "تمت دعوتك",
  Product: "المنتج", "Made independently": "منتج مستقل", Trust: "الثقة", Privacy: "الخصوصية", Terms: "الشروط",
  "From “what works?” to “it’s confirmed”": "من «ما المناسب؟» إلى «تم التأكيد»", "From “what works?” to ": "من «ما المناسب؟» إلى ", "“it’s confirmed”": "«تم التأكيد»",
  "Everything groups need to decide": "كل ما تحتاجه المجموعات لاتخاذ القرار", "Ideas for making group plans easier": "أفكار لجعل خطط المجموعة أسهل",
  "PlanCloser removes the last mile of group coordination with a simple, private decision flow.": "يحل PlanCloser المرحلة الأخيرة من تنسيق المجموعة عبر مسار قرار بسيط وخاص.",
  "A focused tool for turning vague group messages into a clear, confirmed plan.": "أداة مركزة تحول رسائل المجموعة الغامضة إلى خطة واضحة ومؤكدة.",
  "Practical notes on group decisions, private budgets, and better coordination.": "ملاحظات عملية حول قرارات المجموعة والميزانيات الخاصة والتنسيق الأفضل.",
  "Create a plan": "أنشئ خطة", "Add up to 5 options": "أضف حتى ٥ خيارات", "Share the guest link": "شارك رابط الضيوف",
  "Guests vote without accounts": "يصوت الضيوف بدون حسابات", "Availability + private budget are evaluated": "يتم تقييم التوافر والميزانية الخاصة",
  "PlanCloser selects the strongest option": "يختار PlanCloser الخيار الأقوى", "Everyone gets the confirmed plan": "يحصل الجميع على الخطة المؤكدة",
  "Account-free guest voting": "تصويت الضيوف بلا حساب", "Private budget voting": "تصويت الميزانية الخاصة", "Automatic decision making": "اتخاذ القرار تلقائياً",
  "Automatic voting deadlines": "مواعيد إغلاق تلقائية", "Shareable invite links": "روابط دعوة قابلة للمشاركة", "Responsive guest experience": "تجربة ضيف متجاوبة",
  "Confirmed plan page": "صفحة الخطة المؤكدة", "Calendar export": "تصدير إلى التقويم", "Host dashboard": "لوحة تحكم المنظم",
  "Editable responses before closing": "تعديل الردود قبل الإغلاق", "Transparent decision reasoning": "سبب قرار واضح وشفاف",
  "Plans can stall between “what works?” and a clear answer. Here are a few coordination patterns that leave the organizer without a decision.": "قد تتعثر الخطط بين سؤال «ما المناسب؟» والإجابة الواضحة. إليك بعض أنماط التنسيق التي تترك المنظم دون قرار.",
  "PlanCloser uses a transparent deterministic order: fit, availability, budget coverage, cost, then original order.": "يستخدم PlanCloser ترتيباً شفافاً وحتمياً: التوافق، ثم التوافر، ثم تغطية الميزانية، ثم التكلفة، ثم الترتيب الأصلي.",
  "Private budgets let people answer honestly without turning money into a public negotiation.": "تتيح الميزانيات الخاصة للجميع الإجابة بصدق دون تحويل المال إلى نقاش علني.",
  "Read article": "اقرأ المقال", "PlanCloser notes": "ملاحظات PlanCloser", "← Back to blog": "← العودة إلى المدونة",
  "Why group plans stall": "لماذا تتعثر خطط المجموعة", "How PlanCloser chooses the best option": "كيف يختار PlanCloser أفضل خيار", "How private budget voting works": "كيف يعمل تصويت الميزانية الخاصة",
  "A group plan can stall even when everyone cares. Often, each person is answering a slightly different question in a different message.": "قد تتعثر خطة المجموعة رغم اهتمام الجميع. وغالباً ما يجيب كل شخص عن سؤال مختلف قليلاً في رسالة مختلفة.",
  "The host becomes the translator, collecting vague preferences and trying to reconcile time, cost, and social pressure. A better flow asks the same concrete questions of everyone, privately, before the host has to decide.": "يصبح المنظم مترجماً يجمع التفضيلات الغامضة ويحاول التوفيق بين الوقت والتكلفة والضغط الاجتماعي. المسار الأفضل يطرح الأسئلة المحددة نفسها على الجميع وبخصوصية قبل أن يضطر المنظم لاتخاذ القرار.",
  "PlanCloser narrows the conversation to a few options, makes budget compatibility safe to answer, and closes with a decision the group can act on.": "يختصر PlanCloser الحوار في خيارات قليلة، ويجعل التوافق مع الميزانية آمناً للإجابة، وينهيه بقرار يمكن للمجموعة تنفيذه.",
  "The important shift is from collecting opinions to collecting decisions. “Maybe” is comfortable in a chat, but it leaves the organizer with the same problem they started with: choosing for everyone.": "التحول المهم هو الانتقال من جمع الآراء إلى جمع القرارات. كلمة «ربما» مريحة في الدردشة، لكنها تترك المنظم أمام المشكلة نفسها: الاختيار نيابة عن الجميع.",
  "A short list, a deadline, and one explainable result give the group a clear way forward without turning a simple dinner into a project.": "تمنح القائمة المختصرة والموعد النهائي والنتيجة القابلة للتفسير المجموعة طريقاً واضحاً دون تحويل عشاء بسيط إلى مشروع.",
  "PlanCloser does not guess and it does not use opaque weighting. For every candidate option it counts who is available, who can afford it, and who satisfies both conditions.": "لا يخمّن PlanCloser ولا يستخدم أوزاناً غامضة. لكل خيار، يحسب من هو متاح ومن يستطيع تحمّل التكلفة ومن يحقق الشرطين معاً.",
  "The winner is the option with the highest fit count. Ties are resolved by availability, budget coverage, lower cost, and then original option order. That makes the result predictable and auditable.": "الخيار الفائز هو صاحب أعلى عدد من المتوافقين. تُحسم التعادلات بالتوافر وتغطية الميزانية والتكلفة الأقل ثم ترتيب الخيار الأصلي، لتكون النتيجة متوقعة وقابلة للمراجعة.",
  "Private budget voting lets each guest share a genuine comfort limit without exposing it to the host or other guests.": "يتيح تصويت الميزانية الخاصة لكل ضيف مشاركة حده المريح الحقيقي دون كشفه للمنظم أو الضيوف الآخرين.",
  "Guest budgets are stored as private decision inputs.": "تُخزن ميزانيات الضيوف كمدخلات قرار خاصة.", "PlanCloser privacy": "خصوصية PlanCloser", "PlanCloser terms": "شروط PlanCloser",
  "Log in to PlanCloser": "تسجيل الدخول إلى PlanCloser", "Use an email magic link. Guests never need an account.": "استخدم رابط دخول عبر البريد الإلكتروني. لا يحتاج الضيوف إلى حساب.",
  "Save your plan for later": "احفظ خطتك لوقت لاحق", "Save with email": "احفظ بالبريد الإلكتروني", "Maybe later": "ربما لاحقاً",
  "WhatsApp invite": "دعوة عبر واتساب", "Send reminder": "أرسل تذكيراً", "If needed": "إذا لزم الأمر", Yes: "نعم", No: "لا",
  "Note for the organizer": "ملاحظة للمنظم", "Only the organizer can see this note.": "لا يستطيع رؤية هذه الملاحظة سوى المنظم.", "Your previous response was securely recognized on this device. You can update it while voting is open.": "تم التعرّف بأمان على ردك السابق في هذا الجهاز. يمكنك تحديثه ما دام التصويت مفتوحاً.",
  "We couldn’t restore your saved response. Refresh this page before submitting changes.": "تعذر استعادة ردك المحفوظ. حدّث الصفحة قبل إرسال أي تغييرات.",
  "Re-enter your private budget to update your response.": "أعد إدخال ميزانيتك الخاصة لتحديث ردك.",
  "Add between two and five options.": "أضف خيارين إلى خمسة خيارات.", "Remove last option": "احذف الخيار الأخير",
  Email: "البريد الإلكتروني", "Send magic link": "أرسل رابط الدخول", "Check your email for the secure magic link.": "تحقق من بريدك للحصول على رابط الدخول الآمن.",
  "Check your inbox": "تحقق من صندوق الوارد", "Email sent": "تم إرسال البريد", "Use a different email": "استخدم بريداً آخر",
  "Your email is used only for organizer authentication.": "يُستخدم بريدك فقط لمصادقة المنظم.", "Close confirmation": "إغلاق التأكيد",
  Options: "الخيارات", "3 good choices": "٣ خيارات جيدة", Availability: "التوافر", "Who can make it?": "من يستطيع الحضور؟",
  "Who fits comfortably?": "من يناسبه السعر؟", "Strongest overlap": "أقوى تقاطع", "One clear answer": "إجابة واضحة واحدة",
  "Get in touch": "تواصل معنا", "Email the team": "راسل الفريق", "Clear plans, without the group-chat drag": "خطط واضحة دون فوضى دردشة المجموعة", "PlanCloser team": "فريق PlanCloser",
  "A focused planning tool built to turn group-chat maybes into one confirmed plan.": "أداة تخطيط مركزة تحول تردد دردشة المجموعة إلى خطة مؤكدة واحدة.",
  "Private budgets stay private": "تبقى الميزانيات الخاصة سرية", "3 options · 4 responses": "٣ خيارات · ٤ ردود",
  "Friday dinner": "عشاء الجمعة", "Saturday · 7:30 PM wins": "يفوز السبت · ٧:٣٠ مساءً", "3 of 4 people are both available and within budget.": "٣ من أصل ٤ أشخاص متاحون وضمن الميزانية.",
  "Ties are resolved by availability, budget coverage, lower cost, then original order.": "تُحسم التعادلات بالتوافر وتغطية الميزانية والتكلفة الأقل ثم الترتيب الأصلي.",
  "Budgets are used only for the calculation. People see aggregate fit, never individual amounts.": "تُستخدم الميزانيات للحساب فقط. يرى الناس التوافق الإجمالي دون المبالغ الفردية.",
  "Budgets are used privately to calculate fit; only aggregate results are shown.": "تُستخدم الميزانيات بخصوصية لحساب التوافق؛ وتظهر النتائج الإجمالية فقط.",
  "Calendar file is ready": "ملف التقويم جاهز",
  "Copied to clipboard": "تم النسخ إلى الحافظة",
  "Copy failed — select the link manually": "تعذر النسخ — حدّد الرابط يدوياً",
  "Shared successfully": "تمت المشاركة بنجاح",
  "Calendar export is not configured.": "تصدير التقويم غير مُعد.",
  "Calendar export is unavailable.": "تصدير التقويم غير متاح.",
  "Calendar export failed.": "تعذر تصدير التقويم.",
  "Guest responses are not configured.": "ردود الضيوف غير مُعدة.",
  "Unable to save the response.": "تعذر حفظ الرد.",
  "Unable to save your response.": "تعذر حفظ ردك.",
  "Unable to process the response right now.": "تعذر معالجة الرد حالياً.",
  "Unable to save the response right now.": "تعذر حفظ الرد حالياً.",
  "This invitation is unavailable.": "هذه الدعوة غير متاحة.",
  "Invitation or edit link is invalid.": "رابط الدعوة أو التعديل غير صالح.",
  "Voting is closed and responses can no longer be changed.": "أُغلق التصويت ولم يعد بالإمكان تغيير الردود.",
  "This plan has reached its response limit.": "وصلت هذه الخطة إلى الحد الأقصى للردود.",
  "Please check the response details and try again.": "تحقق من تفاصيل الرد ثم حاول مرة أخرى.",
  "This response was already submitted.": "سبق إرسال هذا الرد.",
  "This action is not authorized.": "غير مصرح بهذا الإجراء.",
  "Too many attempts. Please wait before trying again.": "محاولات كثيرة. انتظر قليلاً قبل المحاولة مجدداً.",
  "Invalid response action.": "إجراء الرد غير صالح.",
  "Invalid response details.": "تفاصيل الرد غير صالحة.",
  "Response payload is too large.": "بيانات الرد كبيرة جداً.",
  "Unable to create plan.": "تعذر إنشاء الخطة.",
  "We couldn’t start secure organizer access. No account is needed and no plan was published. Try again; if it keeps happening, anonymous sign-ins must be enabled for this environment.": "تعذر بدء الوصول الآمن للمنظم. لا تحتاج إلى حساب ولم تُنشر أي خطة. حاول مرة أخرى؛ إذا استمرت المشكلة، يجب تفعيل تسجيل الدخول المجهول لهذه البيئة.",
  "Add an activity name.": "أضف اسماً للنشاط.",
  "Keep the activity name under 200 characters.": "اجعل اسم النشاط أقل من ٢٠٠ حرف.",
  "Enter an expected group size between 2 and 500.": "أدخل حجماً متوقعاً للمجموعة بين ٢ و٥٠٠.",
  "Add two or three options.": "أضف خيارين أو ثلاثة خيارات.",
  "Check each future date, time, and cost.": "تحقق من أن تاريخ كل خيار ووقته وتكلفته صحيحة وفي المستقبل.",
  "Choose a voting deadline after now and before the first option.": "اختر موعداً نهائياً للتصويت بعد الآن وقبل أول خيار.",
  "Check the plan details.": "تحقق من تفاصيل الخطة.",
  "Unable to send magic link.": "تعذر إرسال رابط الدخول.",
  "PlanCloser home": "الصفحة الرئيسية لـ PlanCloser",
  "Open navigation": "فتح قائمة التنقل",
  "Close navigation": "إغلاق قائمة التنقل",
  "Primary navigation": "قائمة التنقل الرئيسية",
  "Suggested budget amounts": "مبالغ الميزانية المقترحة",
  "How PlanCloser works": "كيف تعمل PlanCloser",
  "Three choices becoming one confirmed plan": "ثلاثة خيارات تتحول إلى خطة واحدة مؤكدة",
  "Example decision calculation": "مثال على حساب القرار",
  "PlanCloser use cases": "حالات استخدام PlanCloser",
  "Plan creation progress": "تقدم إنشاء الخطة",
  "Plan overview": "نظرة عامة على الخطة",
  "Example plan preview": "معاينة مثال لخطة",
  "Organizer access unavailable": "تعذر الوصول إلى مساحة المنظم",
  "We couldn’t verify your session": "تعذر التحقق من جلستك",
  "Please return to login and try again.": "ارجع إلى صفحة الدخول وحاول مرة أخرى.",
  "Go to login": "الانتقال إلى صفحة الدخول",
  "Checking organizer access": "جارٍ التحقق من صلاحية المنظم",
  "Opening your workspace…": "جارٍ فتح مساحة العمل…",
  "The link may be invalid, closed, or still collecting responses.": "قد يكون الرابط غير صالح أو مغلقاً أو ما زال يستقبل الردود.",
  "Loading confirmed plan…": "جارٍ تحميل الخطة المؤكدة…",
  "Dinners": "العشاء",
  "Bowling & activities": "البولينغ والأنشطة",
  "Meetups": "اللقاءات",
  "Beach days": "أيام الشاطئ",
  "Italian Dinner": "عشاء إيطالي",
  "Friday · 7:00 PM · SAR 30–50": "الجمعة · ٧:٠٠ مساءً · ٣٠–٥٠ ريالاً",
  "Riverside Hike": "نزهة على ضفة النهر",
  "Saturday · 10:00 AM · Free": "السبت · ١٠:٠٠ صباحاً · مجاناً",
  "Glow Putt Mini Golf": "غلو بوت للغولف المصغر",
  "Saturday · 7:30 PM · SAR 20–30": "السبت · ٧:٣٠ مساءً · ٢٠–٣٠ ريالاً",
  "Organizer account": "حساب المنظم",
  "Saving…": "جارٍ الحفظ…",
  "Replace saved response": "استبدال الرد المحفوظ",
  "Your response was saved.": "تم حفظ ردك.",
  "Plan created": "تم إنشاء الخطة",
  "Copy link": "نسخ الرابط",
  "Copy guest link": "نسخ رابط الضيوف",
  "Close voting": "إغلاق التصويت",
  "Cancel plan": "إلغاء الخطة",
  "Extend deadline": "تمديد الموعد النهائي",
  "No plans yet": "لا توجد خطط بعد",
  "Create your first plan": "أنشئ خطتك الأولى",
  "No responses yet": "لا توجد ردود بعد",
  "Organizer": "المنظم",
  "Guest": "الضيف",
  "Name": "الاسم",
  "Your name": "اسمك",
  "The link may be invalid, closed, or temporarily unavailable.": "قد يكون الرابط غير صالح أو مغلقاً أو غير متاح مؤقتاً.",
  "Budget aggregate hidden": "إجمالي الميزانية مخفي",
  "Respondents": "المستجيبون",
  "Deadline": "الموعد النهائي",
};
Object.assign(ARABIC_TRANSLATIONS, {
  "The link may be invalid, closed, or temporarily unavailable.": "قد يكون الرابط غير صالح أو مغلقًا أو غير متاح مؤقتًا.",
  "Your response is private. Return to this link to check the result when voting closes.": "ردك خاص. عُد إلى هذا الرابط لمعرفة النتيجة عند إغلاق التصويت.",
  "Choose a closing time so everyone knows when the decision will be made.": "اختر وقتًا لإغلاق التصويت ليعرف الجميع متى سيُتخذ القرار.",
  "Voting closed": "أُغلق التصويت",
  "Voting closed by the host": "أغلق المنظم التصويت",
  "Voting closed at the deadline": "أُغلق التصويت عند الموعد المحدد",
  "Voting unavailable": "التصويت غير متاح",
  "Voting is closed.": "أُغلق التصويت.",
  "This plan is confirmed.": "تم تأكيد هذه الخطة.",
  "No option fits the responses.": "لا يوجد خيار يناسب ردود المشاركين.",
  "The host can review the responses and decide what to do next. Individual budget details remain private.": "يمكن للمنظم مراجعة الردود وتحديد الخطوة التالية. تظل تفاصيل ميزانية كل شخص خاصة.",
  "Voting closed and this plan was confirmed. Responses can no longer be changed.": "أُغلق التصويت وتم تأكيد الخطة. لا يمكن تغيير الردود بعد الآن.",
  "Voting closed without a suitable option. The host can review the responses.": "أُغلق التصويت دون خيار مناسب. يمكن للمنظم مراجعة الردود.",
  "The host cancelled this plan. Responses can no longer be changed.": "ألغى المنظم هذه الخطة. لا يمكن تغيير الردود بعد الآن.",
  "Voting closed without a confirmed plan. Responses can no longer be changed.": "أُغلق التصويت دون تأكيد خطة. لا يمكن تغيير الردود بعد الآن.",
  "Total responses": "إجمالي الردود",
  "NO_CONSENSUS": "لا يوجد توافق",
  "No suitable option found": "لم يتم العثور على خيار مناسب",
  "No response selected an option that was both available and within budget. Review the response totals and consider sharing a new plan with different options.": "لم يحدد أي رد خيارًا متاحًا وضمن الميزانية معًا. راجع إجمالي الردود وفكر في مشاركة خطة جديدة بخيارات مختلفة.",
  "Takes about 10 seconds": "يستغرق نحو ١٠ ثوانٍ",
  "Help the host find a time that works for everyone.": "ساعد المنظم في اختيار وقت يناسب الجميع.",
  "Your name": "اسمك",
  "e.g. Maya Chen": "مثال: مايا تشين",
  "Or enter an exact amount (": "أو أدخل مبلغًا محددًا (",
  "The organizer and other guests can’t see it.": "لا يستطيع المنظم أو الضيوف الآخرون رؤيته.",
  "Saving…": "جارٍ الحفظ…",
  "Open confirmed plan": "افتح الخطة المؤكدة",
  "Organizer access": "دخول المنظم",
  "Log in to PlanCloser": "سجّل الدخول إلى PlanCloser",
  "Use an email magic link. Guests never need an account.": "استخدم رابط دخول يُرسل إلى بريدك. لا يحتاج الضيوف إلى حساب.",
  "Sending…": "جارٍ الإرسال…",
  "Send magic link": "أرسل رابط الدخول",
  "Your email is used only for organizer authentication.": "يُستخدم بريدك الإلكتروني لمصادقة المنظم فقط.",
  "Close confirmation": "إغلاق التأكيد",
  "Email sent": "تم إرسال البريد",
  "Check your inbox": "تحقق من بريدك الوارد",
  "It may take a minute to arrive.": "قد يستغرق وصوله دقيقة.",
  "Use a different email": "استخدم بريدًا إلكترونيًا آخر",
  "You can close this window after opening the link.": "يمكنك إغلاق هذه النافذة بعد فتح الرابط.",
  "Organizer dashboard": "لوحة المنظم",
  "Your plans": "خططك",
  "Monitor responses and let the strongest option win.": "تابع الردود ودع الخيار الأنسب يفوز.",
  "Plan overview": "نظرة عامة على الخطط",
  "Open plans": "الخطط المفتوحة",
  "Loading your plans…": "جارٍ تحميل خططك…",
  "Checking the latest response totals.": "جارٍ التحقق من أحدث إجمالي للردود.",
  "Open plan": "افتح الخطة",
  "Ready when you are": "جاهز عندما تكون مستعدًا",
  "Your first confirmed plan starts here.": "تبدأ خطتك الأولى المؤكدة هنا.",
  "Start with a real activity, add a few options, and send one link to your group. We will keep the decision moving after you share it.": "ابدأ بنشاط حقيقي، وأضف بعض الخيارات، وأرسل رابطًا واحدًا إلى مجموعتك. سنساعد على استمرار القرار بعد مشاركة الرابط.",
  "Create your first plan": "أنشئ خطتك الأولى",
  "See an example": "شاهد مثالًا",
  "EXAMPLE PLAN": "خطة تجريبية",
  "Response progress": "تقدم الردود",
  "Leading availability": "أعلى نسبة توفر",
  "Option fit": "ملاءمة الخيار",
  "available": "متاحون",
  "fit budget": "يناسب ميزانياتهم",
  "budget fit stays private while voting is open": "تبقى ملاءمة الميزانية خاصة ما دام التصويت مفتوحًا",
  "Copy invite": "انسخ الدعوة",
  "Share invite": "شارك الدعوة",
  "Extend deadline": "مدّد الموعد النهائي",
  "Close voting now": "أغلق التصويت الآن",
  "Cancel plan": "ألغِ الخطة",
  "Add an activity name.": "أدخل اسم النشاط.",
  "Keep the activity name under 200 characters.": "اجعل اسم النشاط أقل من ٢٠٠ حرف.",
  "Enter an expected group size between 2 and 500.": "أدخل عددًا متوقعًا للمجموعة بين ٢ و٥٠٠.",
  "Add two or three options.": "أضف خيارين أو ثلاثة.",
  "Check each future date, time, and cost.": "تحقق من تاريخ ووقت وتكلفة كل خيار مستقبلي.",
  "Choose a voting deadline after now and before the first option.": "اختر موعدًا نهائيًا للتصويت بعد الآن وقبل أول خيار.",
  "Plan creation progress": "تقدم إنشاء الخطة",
  "Activity name": "اسم النشاط",
  "Add a little context for your guests...": "أضف بعض التفاصيل لضيوفك...",
  "e.g. The Garden Room": "مثال: غرفة الحديقة",
  "Currency": "العملة",
  "SAR — Saudi riyal": "SAR — ريال سعودي",
  "USD — US dollar": "USD — دولار أمريكي",
  "EUR — Euro": "EUR — يورو",
  "GBP — British pound": "GBP — جنيه إسترليني",
  "Expected group size": "العدد المتوقع للمجموعة",
  "Add option": "أضف خيارًا",
  "Remove option": "احذف الخيار",
  "Back": "رجوع",
  "Continue": "متابعة",
  "Publish plan": "انشر الخطة",
  "Publishing…": "جارٍ النشر…",
  "Alternative option": "خيار بديل",
  "people could attend within budget": "أشخاص يمكنهم الحضور ضمن الميزانية",
  "people were available": "أشخاص كانوا متاحين",
  "Available to attend": "متاحون للحضور",
  "Budget aggregate hidden": "إجمالي الميزانية مخفي",
  "Private": "خاص",
  "This invitation is unavailable.": "هذه الدعوة غير متاحة.",
  "We couldn’t open this plan.": "تعذر فتح هذه الخطة.",
  "Loading plan": "جارٍ تحميل الخطة",
  "Opening your invite…": "جارٍ فتح دعوتك…",
  "Response saved": "تم حفظ الرد",
  "You’re all set.": "تم كل شيء.",
  "Which options work for you?": "ما الخيارات المناسبة لك؟",
  "What’s your comfortable budget per person?": "ما الميزانية المناسبة لك لكل شخص؟",
  "Your budget stays private.": "تبقى ميزانيتك خاصة.",
  "Submit response": "أرسل الرد",
  "Suggested budget amounts": "مبالغ الميزانية المقترحة",
  "Add to calendar": "أضف إلى التقويم",
  "Copy details": "انسخ التفاصيل",
  "Share final plan": "شارك الخطة النهائية",
});
const ENGLISH_TRANSLATIONS = Object.fromEntries(
  Object.entries(ARABIC_TRANSLATIONS).map(([english, arabic]) => [arabic, english]),
);
const originalTextNodes = new WeakMap<Text, string>();
function translateDocument(language: Language) {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let node: Node | null;
  while ((node = walker.nextNode())) nodes.push(node as Text);
  nodes.forEach((textNode) => {
    if (textNode.parentElement?.closest("script,style")) return;
    const current = textNode.nodeValue ?? "";
    const knownOriginal = originalTextNodes.get(textNode);
    const knownTranslation = knownOriginal
      ? ARABIC_TRANSLATIONS[knownOriginal.trim()]
      : undefined;
    const knownRendered = knownOriginal && knownTranslation
      ? knownOriginal.replace(knownOriginal.trim(), knownTranslation)
      : knownOriginal;
    const original =
      knownOriginal && (current === knownOriginal || current === knownRendered)
        ? knownOriginal
        : ENGLISH_TRANSLATIONS[current.trim()] ?? current;
    originalTextNodes.set(textNode, original);
    const key = original.trim();
    let translated = original;
    if (language === "ar" && ARABIC_TRANSLATIONS[key]) {
      translated = original.replace(key, ARABIC_TRANSLATIONS[key]);
    }
    if (current !== translated) textNode.nodeValue = translated;
  });
  document.querySelectorAll<HTMLElement>("[aria-label]").forEach((element) => {
    const current = element.getAttribute("aria-label") ?? "";
    const cached = element.dataset.pcAriaOriginal;
    const original = cached && (current === cached || current === ARABIC_TRANSLATIONS[cached]) ? cached : ENGLISH_TRANSLATIONS[current] ?? current;
    element.dataset.pcAriaOriginal = original;
    if (language === "ar" && ARABIC_TRANSLATIONS[original]) element.setAttribute("aria-label", ARABIC_TRANSLATIONS[original]);
    if (language === "en") element.setAttribute("aria-label", original);
  });
  document.querySelectorAll<HTMLElement>("[placeholder]").forEach((element) => {
    const current = element.getAttribute("placeholder") ?? "";
    const cached = element.dataset.pcPlaceholderOriginal;
    const original = cached && (current === cached || current === ARABIC_TRANSLATIONS[cached]) ? cached : ENGLISH_TRANSLATIONS[current] ?? current;
    element.dataset.pcPlaceholderOriginal = original;
    if (language === "ar" && ARABIC_TRANSLATIONS[original]) {
      element.setAttribute("placeholder", ARABIC_TRANSLATIONS[original]);
    } else if (language === "en") {
      element.setAttribute("placeholder", original);
    }
  });
}
function useLanguage() {
  const [language, setLanguageState] = useState<Language>(readSavedLanguage);
  useEffect(() => {
    const onLanguage = (event: Event) => {
      const next = (event as CustomEvent<Language>).detail;
      setLanguageState(next);
    };
    window.addEventListener("plancloser-language", onLanguage);
    return () => window.removeEventListener("plancloser-language", onLanguage);
  }, []);
  const setLanguage = (next: Language) => {
    try {
      window.localStorage.setItem("plancloser-language", next);
    } catch {
      // Language switching remains available for this page session.
    }
    document.documentElement.lang = next;
    document.documentElement.dir = next === "ar" ? "rtl" : "ltr";
    window.dispatchEvent(new CustomEvent("plancloser-language", { detail: next }));
  };
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  }, [language]);
  useEffect(() => {
    const run = () => translateDocument(language);
    run();
    const observer = new MutationObserver(run);
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
  }, [language]);
  return { language, setLanguage };
}
function LanguageToggle() {
  const { language, setLanguage } = useLanguage();
  const toggleRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLSpanElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    targetLanguage: Language;
    boundsLeft: number;
    minLeft: number;
    travel: number;
    pointerOffset: number;
    dragged: boolean;
  } | null>(null);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => () => activeDragCleanupRef.current?.(), []);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0 || dragRef.current) return;
    const toggle = toggleRef.current;
    const thumb = thumbRef.current;
    if (!toggle || !thumb) return;

    const bounds = toggle.getBoundingClientRect();
    const thumbBounds = thumb.getBoundingClientRect();
    if (thumbBounds.width <= 0) return;
    const travel = thumbBounds.width;
    const minLeft = thumbBounds.left - bounds.left - (language === "ar" ? travel : 0);
    const onThumb = event.clientX >= thumbBounds.left && event.clientX <= thumbBounds.right;
    const drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      targetLanguage: language,
      boundsLeft: bounds.left,
      minLeft,
      travel,
      pointerOffset: onThumb ? event.clientX - thumbBounds.left : travel / 2,
      dragged: false,
    };
    dragRef.current = drag;

    const updateDrag = (moveEvent: PointerEvent) => {
      const activeDrag = dragRef.current;
      if (!activeDrag || moveEvent.pointerId !== activeDrag.pointerId) return;
      const deltaX = moveEvent.clientX - activeDrag.startX;
      const deltaY = moveEvent.clientY - activeDrag.startY;
      if (!activeDrag.dragged) {
        if (Math.abs(deltaX) < 5 || Math.abs(deltaX) <= Math.abs(deltaY)) return;
        activeDrag.dragged = true;
        setIsDragging(true);
      }

      const left = Math.max(
        activeDrag.minLeft,
        Math.min(moveEvent.clientX - activeDrag.boundsLeft - activeDrag.pointerOffset, activeDrag.minLeft + activeDrag.travel),
      );
      const shift = left - activeDrag.minLeft;
      thumb.style.transform = `translateX(${shift}px)`;
      activeDrag.targetLanguage = shift >= activeDrag.travel / 2 ? "ar" : "en";
    };

    const finishDrag = (finishEvent: PointerEvent, cancelled = false) => {
      const activeDrag = dragRef.current;
      if (!activeDrag || finishEvent.pointerId !== activeDrag.pointerId) return;
      if (!cancelled) updateDrag(finishEvent);
      window.removeEventListener("pointermove", updateDrag, true);
      window.removeEventListener("pointerup", onPointerUp, true);
      window.removeEventListener("pointercancel", onPointerCancel, true);
      activeDragCleanupRef.current = null;
      dragRef.current = null;

      if (activeDrag.dragged && !cancelled) {
        setLanguage(activeDrag.targetLanguage);
        suppressClickRef.current = true;
        window.setTimeout(() => { suppressClickRef.current = false; }, 0);
      }
      thumb.style.removeProperty("transform");
      setIsDragging(false);
    };

    const onPointerUp = (upEvent: PointerEvent) => finishDrag(upEvent);
    const onPointerCancel = (cancelEvent: PointerEvent) => finishDrag(cancelEvent, true);
    window.addEventListener("pointermove", updateDrag, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", onPointerCancel, true);
    activeDragCleanupRef.current = () => {
      window.removeEventListener("pointermove", updateDrag, true);
      window.removeEventListener("pointerup", onPointerUp, true);
      window.removeEventListener("pointercancel", onPointerCancel, true);
    };
  };

  return (
    <div
      ref={toggleRef}
      className={`language-toggle ${language === "ar" ? "is-ar" : "is-en"}${isDragging ? " is-dragging" : ""}`}
      role="group"
      aria-label={language === "ar" ? "اللغة" : "Language"}
      onPointerDown={handlePointerDown}
      onClickCapture={(event) => {
        if (!suppressClickRef.current) return;
        suppressClickRef.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <span ref={thumbRef} className="language-thumb" aria-hidden="true" />
      <button
        type="button"
        className={language === "en" ? "active" : ""}
        onClick={() => setLanguage("en")}
        aria-pressed={language === "en"}
        aria-label={language === "ar" ? "الإنجليزية" : "English"}
      >
        EN
      </button>
      <button
        type="button"
        className={language === "ar" ? "active" : ""}
        onClick={() => setLanguage("ar")}
        aria-pressed={language === "ar"}
        aria-label={language === "ar" ? "العربية" : "Arabic"}
      >
        AR
      </button>
    </div>
  );
}
function ThemeToggle() {
  const { language } = useLanguage();
  const { theme, setTheme } = useTheme();
  const ar = language === "ar";
  const isDark = theme === "dark";
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-pressed={isDark}
      onClick={() => setTheme(isDark ? "light" : "dark")}
    >
      {isDark ? (
        <Sun size={15} aria-hidden="true" />
      ) : (
        <Moon size={15} aria-hidden="true" />
      )}
      <span>
        {ar
          ? !isDark
            ? "الوضع الداكن"
            : "الوضع الفاتح"
          : isDark
            ? "Light mode"
            : "Dark mode"}
      </span>
    </button>
  );
}
function InstagramIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}
function Nav({ onCreate }: { onCreate: () => void }) {
  const [signedIn, setSignedIn] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [currentPath, setCurrentPath] = useState(() =>
    typeof window !== "undefined"
      ? window.location.pathname.replace(/\/+$/, "") || "/"
      : "/",
  );
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const mobilePanelRef = useRef<HTMLDivElement>(null);
  const { language } = useLanguage();
  const ar = language === "ar";
  useEffect(() => {
    const syncPath = () => {
      setCurrentPath(window.location.pathname.replace(/\/+$/, "") || "/");
    };
    window.addEventListener("popstate", syncPath);
    return () => window.removeEventListener("popstate", syncPath);
  }, []);
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (active) setSignedIn(Boolean(data.user));
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setSignedIn(Boolean(session));
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (!mobileOpen) return;
    const panel = mobilePanelRef.current;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        mobileToggleRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !panel?.contains(target) &&
        !mobileToggleRef.current?.contains(target)
      ) {
        setMobileOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    window.requestAnimationFrame(() =>
      panel?.querySelector<HTMLElement>("a, button")?.focus(),
    );
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [mobileOpen]);
  async function logout() {
    if (supabase) await supabase.auth.signOut();
    setAccountOpen(false);
    setMobileOpen(false);
    go("/");
  }
  const navTo = (path: string) => {
    setMobileOpen(false);
    go(path);
  };
  const isRouteActive = (href: string) =>
    currentPath === href || currentPath.startsWith(`${href}/`);
  const primaryLinks = [
    { href: "/how-it-works", label: ar ? "كيف يعمل" : "How it works" },
    { href: "/features", label: ar ? "المزايا" : "Features" },
    { href: "/blog", label: ar ? "المدونة" : "Blog" },
    { href: "/demo", label: ar ? "تجربة" : "Demo" },
  ];
  const legalLinks = [
    { href: "/trust", label: ar ? "الثقة" : "Trust" },
    { href: "/privacy", label: ar ? "الخصوصية" : "Privacy" },
    { href: "/terms", label: ar ? "الشروط" : "Terms" },
  ];
  return (
    <nav>
      <button
        className="brand"
        onClick={() => navTo("/")}
        aria-label={ar ? "الصفحة الرئيسية لـ PlanCloser" : "PlanCloser home"}
      >
        <BrandMark /> PlanCloser <span className="brand-version">2.0</span>
      </button>
      <div className="navlinks">
        {primaryLinks.map((item) => (
          <a
            key={item.href}
            href={item.href}
            aria-current={isRouteActive(item.href) ? "page" : undefined}
            onClick={(e) => {
              e.preventDefault();
              navTo(item.href);
            }}
          >
            {item.label}
          </a>
        ))}
      </div>
      <div className="nav-actions">
        <LanguageToggle />
        <ThemeToggle />
        {signedIn ? (
          <>
            <button className="text-btn" onClick={() => navTo("/app")}>
              Dashboard
            </button>
            <div className="account-menu" onKeyDown={(event) => {
              if (event.key === "Escape") {
                setAccountOpen(false);
                event.currentTarget.querySelector<HTMLButtonElement>("button")?.focus();
              }
            }}>
              <button
                className="text-btn"
                aria-expanded={accountOpen}
                onClick={() => setAccountOpen((v) => !v)}
              >
                Account
              </button>
              {accountOpen && (
                <div className="account-popover">
                  <span>Organizer account</span>
                  <button onClick={() => navTo("/app")}>Dashboard</button>
                  <button onClick={logout}>Log out</button>
                </div>
              )}
            </div>
          </>
        ) : (
          <button className="text-btn" onClick={() => navTo("/login")}>
            {ar ? "تسجيل الدخول" : "Log in"}
          </button>
        )}
        <button className="primary small" onClick={onCreate}>
          {ar ? "أنشئ خطة" : "Start a plan"} <ArrowRight size={14} />
        </button>
      </div>
      <button
        ref={mobileToggleRef}
        className="mobile-menu"
        aria-label={
          mobileOpen
            ? ar
              ? "إغلاق قائمة التنقل"
              : "Close navigation"
            : ar
              ? "فتح قائمة التنقل"
              : "Open navigation"
        }
        aria-expanded={mobileOpen}
        aria-controls="mobile-primary-navigation"
        onClick={() => setMobileOpen((v) => !v)}
      >
        {mobileOpen ? <X size={22} /> : <Menu size={22} />}
      </button>
      <div className="mobile-language-picker"><LanguageToggle /></div>
      {mobileOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            <div
              className="mobile-drawer-backdrop"
              aria-hidden="true"
              onClick={() => {
                setMobileOpen(false);
                mobileToggleRef.current?.focus();
              }}
            />
            <div
              ref={mobilePanelRef}
              id="mobile-primary-navigation"
              className="mobile-nav-popover"
              role="dialog"
              aria-modal="true"
              aria-label={ar ? "قائمة التنقل الرئيسية" : "Primary navigation"}
            >
              <div className="mobile-drawer-header">
                <button
                  type="button"
                  className="brand"
                  onClick={() => navTo("/")}
                  aria-label={ar ? "الصفحة الرئيسية لـ PlanCloser" : "PlanCloser home"}
                >
                  <BrandMark /> PlanCloser <span className="brand-version">2.0</span>
                </button>
                <button
                  type="button"
                  className="mobile-drawer-close"
                  aria-label={ar ? "إغلاق قائمة التنقل" : "Close navigation"}
                  onClick={() => {
                    setMobileOpen(false);
                    mobileToggleRef.current?.focus();
                  }}
                >
                  <X size={20} />
                </button>
              </div>
              <div className="mobile-drawer-links">
                {primaryLinks.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    aria-current={isRouteActive(item.href) ? "page" : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      navTo(item.href);
                    }}
                  >
                    {item.label}
                  </a>
                ))}
                {signedIn ? (
                  <>
                    <a
                      href="/app"
                      aria-current={isRouteActive("/app") ? "page" : undefined}
                      onClick={(e) => {
                        e.preventDefault();
                        navTo("/app");
                      }}
                    >
                      {ar ? "لوحة التحكم" : "Dashboard"}
                    </a>
                    <button type="button" className="mobile-drawer-action" onClick={logout}>
                      {ar ? "تسجيل الخروج" : "Log out"}
                    </button>
                  </>
                ) : (
                  <a
                    href="/login"
                    aria-current={isRouteActive("/login") ? "page" : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      navTo("/login");
                    }}
                  >
                    {ar ? "تسجيل الدخول" : "Log in"}
                  </a>
                )}
              </div>
              <button
                type="button"
                className="primary small"
                onClick={() => {
                  setMobileOpen(false);
                  onCreate();
                }}
              >
                {ar ? "أنشئ خطة" : "Start a plan"} <ArrowRight size={14} aria-hidden="true" />
              </button>
              <div className="mobile-drawer-footer">
                <div className="mobile-drawer-utilities">
                  <ThemeToggle />
                  <LanguageToggle />
                </div>
                <div className="mobile-drawer-legal">
                  {legalLinks.map((item) => (
                    <a
                      key={item.href}
                      href={item.href}
                      aria-current={isRouteActive(item.href) ? "page" : undefined}
                      onClick={(e) => {
                        e.preventDefault();
                        navTo(item.href);
                      }}
                    >
                      {item.label}
                    </a>
                  ))}
                </div>
                <a
                  className="mobile-drawer-social"
                  href="https://instagram.com/plancloserofficial"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <InstagramIcon size={17} />
                  <bdi dir="ltr">@plancloserofficial</bdi>
                </a>
              </div>
            </div>
          </>,
          document.body,
        )}
    </nav>
  );
}
function Pill({
  children,
  green = false,
}: {
  children: React.ReactNode;
  green?: boolean;
}) {
  return (
    <span className={"pill " + (green ? "green" : "")}>
      {green && <Check size={12} />} {children}
    </span>
  );
}
function Landing({
  onCreate,
  onDemo,
}: {
  onCreate: () => void;
  onDemo: () => void;
}) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const heroRef = useRef<HTMLElement | null>(null);
  const quickStepsReveal = useScrollReveal<HTMLElement>();
  const trustReveal = useScrollReveal<HTMLElement>();

  useEffect(() => {
    const hero = heroRef.current;
    if (
      !hero ||
      typeof window === "undefined" ||
      !window.matchMedia("(hover: hover) and (pointer: fine)").matches ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    let frame = 0;
    let nextX = 62;
    let nextY = 38;
    const onMove = (event: PointerEvent) => {
      const rect = hero.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      nextX = ((event.clientX - rect.left) / rect.width) * 100;
      nextY = ((event.clientY - rect.top) / rect.height) * 100;
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        hero.style.setProperty("--mx", `${nextX.toFixed(2)}%`);
        hero.style.setProperty("--my", `${nextY.toFixed(2)}%`);
      });
    };
    hero.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      hero.removeEventListener("pointermove", onMove);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
      <a className="skip-link" href="#main-content">{ar ? "انتقل إلى المحتوى" : "Skip to content"}</a>
      <Nav onCreate={onCreate} />
      <main id="main-content" tabIndex={-1} className="landing">
        <section className="hero" ref={heroRef}>
          <div className="hero-copy">
            <Pill>
              <UsersThree size={14} weight="bold" /> Decision clarity for every
              group
            </Pill>
            <h1>
              {ar ? "توقف عن النقاش" : "Stop discussing"}
              <br />
              <em>{ar ? "واحصل على خطة مؤكدة" : "Get a confirmed plan"}</em>
            </h1>
            <p>
              {ar ? "اقترح نشاطاً، واجمع التوافر والميزانية، وثبّت أفضل خيار تلقائياً." : "Propose an activity, collect availability and budget, and automatically lock the best option."}
            </p>
            <div className="hero-actions">
              <button className="primary" onClick={onCreate}>
                {ar ? "أنشئ خطة" : "Start a Plan"} <ArrowRight size={16} />
              </button>
              <button className="hero-secondary-link" type="button" onClick={onDemo}>
                {ar ? "شاهد العرض المباشر" : "View live demo"} <ChevronRight size={16} />
              </button>
            </div>
            <div className="proof-row hero-proof-row">
              <span><UsersThree size={18} /> {ar ? "لا حسابات للضيوف" : "No accounts for guests"}</span>
              <span><ShieldCheck size={18} /> {ar ? "ميزانيات خاصة" : "Private budgets"}</span>
              <span><CheckCircle size={18} /> {ar ? "قرار تلقائي" : "Automatic decision"}</span>
            </div>
            <HeroStoryStage language={ar ? "ar" : "en"} />
          </div>
          <HomeDecisionWidget language={ar ? "ar" : "en"} onCreate={onCreate} />
        </section>
        <section
          className="quick-steps"
          aria-label="How PlanCloser works"
          ref={quickStepsReveal.ref}
          data-reveal="quick-steps"
          data-revealed={quickStepsReveal.revealed ? "true" : undefined}
        >
          <div style={{ "--stagger": 0 } as React.CSSProperties}>
            <b>1</b>
            <span>
              <strong>Add a few options</strong>
              <small>Give the group real choices.</small>
            </span>
          </div>
          <div style={{ "--stagger": 1 } as React.CSSProperties}>
            <b>2</b>
            <span>
              <strong>Share one link</strong>
              <small>Friends vote privately.</small>
            </span>
          </div>
          <div style={{ "--stagger": 2 } as React.CSSProperties}>
            <b>3</b>
            <span>
              <strong>We confirm the best fit</strong>
              <small>No more group-chat limbo.</small>
            </span>
          </div>
        </section>
        <section
          className="home-trust-panel"
          aria-labelledby="home-trust-title"
          ref={trustReveal.ref}
          data-reveal="trust"
          data-revealed={trustReveal.revealed ? "true" : undefined}
        >
          <div><span className="trust-eyebrow">{ar ? "وضوح من البداية" : "CLEAR FROM THE START"}</span><h2 id="home-trust-title">{ar ? "خطّط مع أصدقائك. واعرف ما تشاركه." : "Plan with friends. Know what you share."}</h2><p>{ar ? "يرى المنظم إجاباتك، وتبقى ميزانيتك مخفية عن المجموعة. كل من يملك الدعوة يستطيع رؤية تفاصيل الخطة." : "The organizer sees your answers; your budget stays hidden from the group. Anyone with the invitation can view the plan details."}</p><a href="/trust">{ar ? "تعرّف على طريقة عملها" : "See how it works"} <ArrowRight size={16} /></a></div>
          <dl><div><dt><UsersThree size={18} />{ar ? "اسمك وإجاباتك وملاحظتك" : "Name, answers & note"}</dt><dd>{ar ? "للمنظّم" : "Visible to the organizer"}</dd></div><div><dt><ShieldCheck size={18} />{ar ? "ميزانيتك الخاصة" : "Your private budget"}</dt><dd>{ar ? "للحساب فقط، مخفية عن المجموعة" : "Used to decide, hidden from the group"}</dd></div><div><dt><CheckCircle size={18} />{ar ? "اختيار يدوي" : "A host’s manual choice"}</dt><dd>{ar ? "يظهر بوضوح كاختيار المنظم" : "Clearly labeled as an organizer choice"}</dd></div></dl>
        </section>
        <UseCaseStrip />
        <DecisionStory />
        <DecisionWhyWins />
        <FeatureShowcase />
      </main>
      <Footer />
    </>
  );
}

function DecisionStory() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const storyReveal = useScrollReveal<HTMLElement>();
  return (
    <section
      className="decision-story"
      ref={storyReveal.ref}
      data-reveal="story"
      data-revealed={storyReveal.revealed ? "true" : undefined}
    >
      <div className="story-heading">
        <Pill>{ar ? "شاهد PlanCloser يقرر" : "Watch PlanCloser decide"}</Pill>
        <h2>
          {ar ? "من «ما المناسب؟» إلى " : "From “what works?” to "}
          <em>{ar ? "«تم التأكيد»" : "“it’s confirmed”"}</em>
        </h2>
        <p>
          {ar
            ? "يمر كل خيار عبر الفحوصات الشفافة والحتمية نفسها. بلا ذكاء اصطناعي ولا أوزان غامضة."
            : "Every option moves through the same transparent, deterministic checks. No AI. No mystery weighting."}
        </p>
      </div>
      <div
        className="decision-flow"
        role="list"
        aria-label={ar ? "مراحل اتخاذ القرار" : "Decision steps"}
      >
        {[
           { icon: <ForkKnife />, label: ar ? "الخيارات" : "Options", meta: ar ? "٣ خيارات جيدة" : "3 good choices" },
          {
            icon: <UsersThree />,
             label: ar ? "التوافر" : "Availability",
             meta: ar ? "من يستطيع الحضور؟" : "Who can make it?",
          },
          {
            icon: <ShieldCheck />,
             label: ar ? "الميزانيات الخاصة" : "Private budgets",
             meta: ar ? "من يناسبه السعر؟" : "Who fits comfortably?",
          },
          {
            icon: <CheckCircle />,
             label: ar ? "أفضل توافق" : "Best fit",
             meta: ar ? "أقوى تقاطع" : "Strongest overlap",
          },
          {
            icon: <CalendarCheck />,
             label: ar ? "مؤكدة" : "Confirmed",
             meta: ar ? "إجابة واضحة واحدة" : "One clear answer",
          },
        ].map((item, i) => (
          <React.Fragment key={item.label}>
            <div
              className={"flow-node " + (i === 4 ? "flow-final" : "")}
              role="listitem"
              style={{ "--stagger": i } as React.CSSProperties}
            >
              <span>{item.icon}</span>
              <strong>{item.label}</strong>
              <small>{item.meta}</small>
            </div>
            {i < 4 && (
              <span
                className="flow-line"
                aria-hidden="true"
                style={{ "--stagger": i } as React.CSSProperties}
              />
            )}
          </React.Fragment>
        ))}
      </div>
      <p className="story-note">
         <ShieldCheck size={16} /> {ar ? "تُستخدم الميزانيات بخصوصية لحساب التوافق؛ وتظهر النتائج الإجمالية فقط." : "Budgets are used privately to calculate fit; only aggregate results are shown."}
      </p>
    </section>
  );
}
function DecisionWhyWins() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const whyReveal = useScrollReveal<HTMLElement>();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [pinnedIndex, setPinnedIndex] = useState<number | null>(null);
  const rows = HOME_EXAMPLE_ROWS.map((row) => ({
    ...row,
    budget: row.budgetCompatible,
    winner: row.sortOrder === homeExampleWinner.sortOrder,
    fitRatio: row.fit / HOME_EXAMPLE_RESPONSES,
  }));
  const formatCount = (value: number) => new Intl.NumberFormat(ar ? "ar" : "en").format(value);
  const activeIndex = hoveredIndex ?? pinnedIndex;
  const inspectedRow = activeIndex !== null ? rows[activeIndex] : null;
  const showingNonWinner = inspectedRow !== null && !inspectedRow.winner;
  const togglePin = (index: number) => {
    setPinnedIndex((prev) => (prev === index ? null : index));
  };
  return (
    <section
      className="why-wins"
      aria-labelledby="why-wins-title"
      ref={whyReveal.ref}
      data-reveal="why-wins"
      data-revealed={whyReveal.revealed ? "true" : undefined}
    >
      <div className="why-wins-heading">
        <Pill>
           <CheckCircle size={14} weight="fill" /> {ar ? "لماذا يفوز هذا الخيار" : "Why this wins"}
        </Pill>
        <h2 id="why-wins-title">
          {ar ? "نتيجة واضحة، " : "A clear result, "}<em>{ar ? "وليست قراراً غامضاً." : "not a black box."}</em>
        </h2>
         <p>{ar ? "يحسب PlanCloser الأشخاص المتاحين وضمن الميزانية معاً. ويفوز أولاً الخيار الأكثر توافقاً." : "PlanCloser counts the people who are both available and within budget. The option with the strongest fit wins first."}</p>
      </div>
      <div className="why-wins-example">
        <div className="why-wins-context">
          <span>{ar ? "خطة تجريبية" : "Example plan"}</span>
          <strong>{ar ? "عشاء الجمعة" : "Friday dinner"}</strong>
          <small>{ar ? "٣ خيارات · ٤ ردود" : `3 options · ${HOME_EXAMPLE_RESPONSES} responses`}</small>
        </div>
        <div
          className={`why-wins-table${activeIndex !== null ? " has-active" : ""}`}
          role="table"
          aria-label={ar ? "حساب توضيحي للقرار" : "Example decision calculation"}
          onMouseLeave={() => setHoveredIndex(null)}
        >
          <div className="why-wins-row why-wins-head" role="row">
            <span role="columnheader">{ar ? "الخيار" : "Option"}</span>
            <span role="columnheader">{ar ? "متاح" : "Available"}</span>
            <span role="columnheader">{ar ? "ضمن الميزانية" : "Within budget"}</span>
            <span role="columnheader">{ar ? "كلاهما" : "Both"}</span>
          </div>
          {rows.map((row, index) => {
            const isActive = activeIndex === index;
            return (
              <div
                className={`why-wins-row${row.winner ? " is-winner" : ""}${isActive ? " is-active" : ""}`}
                role="row"
                tabIndex={0}
                aria-selected={isActive}
                key={row.option}
                style={
                  {
                    "--stagger": index,
                    "--fit-ratio": row.fitRatio,
                  } as React.CSSProperties
                }
                onMouseEnter={() => setHoveredIndex(index)}
                onFocus={() => setHoveredIndex(index)}
                onBlur={() => setHoveredIndex((prev) => (prev === index ? null : prev))}
                onClick={() => togglePin(index)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    togglePin(index);
                  }
                }}
              >
                <span role="cell" className="why-wins-option-cell">
                  {row.winner && (
                    <span className="why-wins-check" aria-hidden="true">
                      <Check size={10} strokeWidth={3.2} />
                    </span>
                  )}
                  {ar ? row.optionAr : row.option}
                </span>
                <span role="cell" className="font-mono-num" data-label={ar ? "متاح" : "Available"}>{ar ? `${formatCount(row.available)} من ٤` : `${row.available}/4`}</span>
                <span role="cell" className="font-mono-num" data-label={ar ? "ضمن الميزانية" : "Within budget"}>{ar ? `${formatCount(row.budget)} من ٤` : `${row.budget}/4`}</span>
                <strong role="cell" className="font-mono-num" data-label={ar ? "كلاهما" : "Both"}>{ar ? `${formatCount(row.fit)} من ٤` : `${row.fit}/4`}</strong>
              </div>
            );
          })}
        </div>
        <div
          className={`why-wins-result${showingNonWinner ? " is-inspecting" : ""}`}
          aria-live="polite"
        >
          <CheckCircle size={22} weight="fill" />
          <span>
            {showingNonWinner && inspectedRow ? (
              <>
                <strong>{ar ? inspectedRow.optionAr : inspectedRow.option}</strong>
                <small>
                  {ar
                    ? `${formatCount(inspectedRow.fit)} من ٤ متوافقون (${formatCount(inspectedRow.available)} متاحون، ${formatCount(inspectedRow.budget)} ضمن الميزانية).`
                    : `${inspectedRow.fit} of ${HOME_EXAMPLE_RESPONSES} fit (${inspectedRow.available} available, ${inspectedRow.budget} within budget).`}
                </small>
              </>
            ) : (
              <>
                <strong>{ar ? "يفوز السبت · ٧:٣٠ مساءً" : "Saturday · 7:30 PM wins"}</strong>
                <small>{ar ? "٣ من أصل ٤ أشخاص متاحون وضمن الميزانية." : "3 of 4 people are both available and within budget."}</small>
              </>
            )}
          </span>
        </div>
        <p className="why-wins-tiebreaker">
          {ar ? "تُحسم التعادلات بالتوافر وتغطية الميزانية والتكلفة الأقل ثم الترتيب الأصلي." : "Ties are resolved by availability, budget coverage, lower cost, then original order."}
        </p>
      </div>
      <p className="why-wins-footnote">
        <ShieldCheck size={16} /> {ar ? "تُستخدم الميزانيات للحساب فقط. يرى الناس التوافق الإجمالي دون المبالغ الفردية." : "Budgets are used only for the calculation. People see aggregate fit, never individual amounts."}
      </p>
    </section>
  );
}
function UseCaseStrip() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const useCaseReveal = useScrollReveal<HTMLElement>();
  const useCases = [
    { icon: <ForkKnife />, label: ar ? "العشاء" : "Dinners" },
    { icon: <Ticket />, label: ar ? "البولينغ والأنشطة" : "Bowling & activities" },
    { icon: <UsersThree />, label: ar ? "اللقاءات" : "Meetups" },
    { icon: <CalendarCheck />, label: ar ? "أيام الشاطئ" : "Beach days" },
  ];
  return (
    <section
      className="use-case-strip"
      aria-label={ar ? "استخدامات PlanCloser" : "PlanCloser use cases"}
      ref={useCaseReveal.ref}
      data-reveal="use-cases"
      data-revealed={useCaseReveal.revealed ? "true" : undefined}
    >
      <p>{ar ? "لخطط تتعطل عادةً في دردشة المجموعة." : "Built for the plans that stall in group chat."}</p>
      <div>
        {useCases.map((item, index) => (
          <span key={item.label} style={{ "--stagger": index } as React.CSSProperties}>
            {item.icon} {item.label}
          </span>
        ))}
      </div>
    </section>
  );
}
function FeatureShowcase() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const featureReveal = useScrollReveal<HTMLElement>();
  const features = [
    {
      icon: <UsersThree />,
      title: ar ? "الضيوف بلا حسابات" : "Guests stay guests",
      text: ar ? "رابط واحد، دون حساب أو تطبيق." : "One link. No account or app required.",
      tone: "mint",
    },
    {
      icon: <ShieldCheck />,
      title: ar ? "الخصوصية أساس التصميم" : "Private by design",
      text: ar ? "تبقى الميزانيات مخفية عن المنظم والضيوف." : "Budgets stay hidden from hosts and guests.",
      tone: "yellow",
    },
    {
      icon: <Timer />,
      title: ar ? "إغلاق تلقائي" : "Closes itself",
      text: ar ? "يحوّل الموعد النهائي الآراء إلى قرار." : "A deadline turns opinions into a decision.",
      tone: "coral",
    },
    {
      icon: <LinkSimple />,
      title: ar ? "مشاركة سهلة" : "Easy to share",
      text: ar ? "أرسل رابطاً آمناً إلى دردشة مجموعتك." : "Send a secure link anywhere your group chats.",
      tone: "blue",
    },
    {
      icon: <CalendarCheck />,
      title: ar ? "جاهزة للتقويم" : "Calendar-ready",
      text: ar ? "أضف الخطة المؤكدة إلى تقويمك بلمسة واحدة." : "The confirmed plan exports in one tap.",
      tone: "violet",
    },
    {
      icon: <CheckCircle />,
      title: ar ? "نتيجة واضحة" : "Reason you can trust",
      text: ar ? "اعرف لماذا كان الخيار الفائز هو الأنسب." : "See exactly why the winning option fit best.",
      tone: "rose",
    },
  ];
  return (
    <section
      className="feature-showcase"
      ref={featureReveal.ref}
      data-reveal="features"
      data-revealed={featureReveal.revealed ? "true" : undefined}
    >
      <div className="section-heading">
        <Pill>{ar ? "كل ما تحتاجه" : "Everything you need"}</Pill>
        <h2>
          {ar ? <>تنسيق أقل <em>ووقت أكثر للاستمتاع</em></> : <>Less coordination <em>More doing the thing</em></>}
        </h2>
      </div>
      <div className="feature-mosaic">
        {features.map((f, i) => (
          <article
            className={`feature-tile ${f.tone} feature-${i + 1}`}
            key={f.title}
            style={{ "--stagger": i } as React.CSSProperties}
          >
            <span>{f.icon}</span>
            <h3>{f.title}</h3>
            <p>{f.text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
function Feature({
  icon,
  title,
  text,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="feature">
      <div className="feature-icon">{icon}</div>
      <div>
        <b>{title}</b>
        <span>{text}</span>
      </div>
    </div>
  );
}
function DashboardPreview() {
  return (
    <div className="dash-card">
      <div className="dash-side">
        <div className="brand mini">
          <BrandMark /> PlanCloser
        </div>
        {["Overview", "Plans", "People", "Settings"].map((x, i) => (
          <span className={i === 0 ? "active" : ""} key={x}>
            {x}
          </span>
        ))}
      </div>
      <div className="dash-main">
        <div className="dash-top">
          <span>Good evening, Alex 👋</span>
          <button className="primary tiny" onClick={() => go("/create")}>
            + New plan
          </button>
        </div>
        <div className="stats">
          <div>
            <b>3</b>
            <span>Open votes</span>
          </div>
          <div>
            <b>12</b>
            <span>Plans confirmed</span>
          </div>
          <div>
            <b>
              28<span className="unit">+ hrs</span>
            </b>
            <span>Planning time saved</span>
          </div>
        </div>
        <div className="upcoming">
          <div className="section-label">
            Upcoming votes <span>View all</span>
          </div>
          <div className="plan-preview">
            <div className="photo food" />
            <div>
              <b>Saturday Night Out</b>
              <span>Sat, May 24 · 7:30 PM</span>
            </div>
            <strong>87%</strong>
            <ChevronRight size={16} />
          </div>
        </div>
      </div>
    </div>
  );
}
function Create({
  onBack,
  onGuest,
}: {
  onBack: () => void;
  onGuest: () => void;
}) {
  const [step, setStep] = useState(1);
  return (
    <>
      <Nav onCreate={() => {}} />
      <main className="workspace">
        <div className="page-head">
          <div>
            <button className="back" onClick={onBack}>
              ← Back
            </button>
            <h2>Create your plan</h2>
            <p>Get everyone aligned with a few simple options.</p>
          </div>
          <div className="stepper">
            {[1, 2, 3].map((n) => (
              <span className={step === n ? "current" : ""} key={n}>
                {n}
              </span>
            ))}
          </div>
        </div>
        <div className="create-grid">
          <div className="panel form-panel">
            <Pill>Step {step} of 3</Pill>
            {step === 1 && (
              <>
                <h3>What are you doing?</h3>
                <label>
                  Activity name
                  <input defaultValue="Dinner at an Italian restaurant" />
                </label>
                <label>
                  Description <small>Optional</small>
                  <textarea placeholder="Add a little context for your guests..." />
                </label>
                <label>
                  Default location <small>Optional</small>
                  <input placeholder="e.g. The Garden Room" />
                </label>
                <button className="primary full" onClick={() => setStep(2)}>
                  Continue <ArrowRight size={16} />
                </button>
              </>
            )}
            {step === 2 && (
              <>
                <h3>When could you go?</h3>
                <p className="muted">
                  Add 2–5 options. Friends will choose what works for them.
                </p>
                {options.map((o, i) => (
                  <div className="option-line" key={o.id}>
                    <b>Option {i + 1}</b>
                    <input defaultValue={o.date} />
                    <input defaultValue={o.time} />
                    <input defaultValue={`$${o.cost}`} />
                  </div>
                ))}
                <button className="primary full" onClick={() => setStep(3)}>
                  Continue <ArrowRight size={16} />
                </button>
              </>
            )}
            {step === 3 && (
              <>
                <h3>Review and publish</h3>
                <div className="review">
                  <Pill green>Ready to share</Pill>
                  <h4>Dinner at an Italian restaurant</h4>
                  <p>
                    3 options · Budget answers private · Auto-close in 3 days
                  </p>
                </div>
                <button className="primary full" onClick={onGuest}>
                  Create plan & get link <ArrowRight size={16} />
                </button>
              </>
            )}
          </div>
          <div className="panel share-panel">
            <Pill green>Live preview</Pill>
            <h3>Share your plan</h3>
            <p className="muted">
              Guests can vote from this link without signing up.
            </p>
            <div className="link-box">
              plancloser.com/p/saturday-night-out <Copy size={15} />
            </div>
            <div className="share-stats">
              <b>
                5/8 <span>responses</span>
              </b>
              <strong>63%</strong>
            </div>
            <div className="respondents">
              {["A", "M", "S", "L", "J"].map((x, i) => (
                <div key={x}>
                  <span className="avatar">{x}</span>
                  <span>
                    {
                      [
                        "Alex Morgan",
                        "Maya Chen",
                        "Sam Taylor",
                        "Lena Ortiz",
                        "Jordan Kim",
                      ][i]
                    }
                  </span>
                  <Check size={14} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
function Guest({ onConfirmed }: { onConfirmed: () => void }) {
  const [selected, setSelected] = useState<Record<string, boolean>>({
    a: true,
    b: false,
    c: true,
  });
  const [submitted, setSubmitted] = useState(false);
  if (submitted)
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <div className="success-icon">
            <Check />
          </div>
          <Pill green>Response saved</Pill>
          <h2>You’re all set.</h2>
          <p>
            Your response is private. Return to this link to check the result when voting closes.
          </p>
          <div className="response-success-actions">
            <button className="primary full" onClick={() => go("/")}>
              <House size={16} /> Go to PlanCloser home
            </button>
            <button className="secondary full" onClick={onConfirmed}>
              Preview confirmed plan <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </main>
    );
  return (
    <main className="guest-shell">
      <div className="guest-card">
        <div className="guest-brand">
          <span className="brand">
            <BrandMark /> PlanCloser
          </span>
          <span>
            <Timer size={15} /> Takes about 10 seconds
          </span>
        </div>
        <Pill>Guest voting · Demo data</Pill>
        <h2>Dinner at an Italian restaurant</h2>
        <p className="muted">Help Alex find a time that works for everyone.</p>
        <div className="guest-section">
          <label>
            Your name
            <input placeholder="e.g. Maya Chen" />
          </label>
        </div>
        <div className="guest-section">
          <h4>Which options work for you?</h4>
          {options.map((o) => (
            <button
              className={"vote-option " + (selected[o.id] ? "selected" : "")}
              key={o.id}
              onClick={() => setSelected((s) => ({ ...s, [o.id]: !s[o.id] }))}
            >
              <span className="check-box">
                {selected[o.id] && <Check size={14} />}
              </span>
              <span>
                <b>{o.date}</b>
                <small>{o.location}</small>
              </span>
              <strong>{o.time}</strong>
            </button>
          ))}
        </div>
        <div className="guest-section">
          <h4>What’s your comfortable budget per person?</h4>
          <div className="budget-row">
            {[25, 35, 50, 80].map((n) => (
              <button key={n} className={n === 50 ? "chosen" : ""}>
                ${n}
              </button>
            ))}
          </div>
          <p className="privacy">
            <LockKeyhole size={16} />{" "}
            <span>
              <strong>Your budget stays private.</strong>
              The organizer and other guests can’t see it.
            </span>
          </p>
        </div>
        <button className="primary full" onClick={() => setSubmitted(true)}>
          Submit response <ArrowRight size={16} />
        </button>
        <p className="deadline">Voting closes Sunday, May 18 at 8:00 PM</p>
      </div>
    </main>
  );
}
function demoPhotoClass(label: string): string {
  const lower = label.toLowerCase();
  if (lower.includes("putt") || lower.includes("golf")) return "photo golf";
  if (
    lower.includes("rooftop") ||
    lower.includes("tapas") ||
    lower.includes("mocktail") ||
    lower.includes("lounge") ||
    lower.includes("skyline")
  ) {
    return "photo rooftop";
  }
  if (lower.includes("hike") || lower.includes("trail") || lower.includes("river") || lower.includes("walk")) return "photo hike";
  return "photo food";
}
function Confirmed() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const demoCurrency = defaultCurrencyForLanguage(language);
  const demoOptions = useRef(createInteractiveDemoOptions()).current;
  const [activeTab, setActiveTab] = useState<"confirmed" | "vote">(() => {
    try {
      return new URLSearchParams(window.location.search).get("tab") === "vote"
        ? "vote"
        : "confirmed";
    } catch {
      return "confirmed";
    }
  });
  const [votes, setVotes] = useState<DemoVotes>({ ...DEMO_INITIAL_VOTES });
  const [budget, setBudget] = useState<number>(DEMO_INITIAL_BUDGET);

  const evaluation = evaluateDemoPlan(demoOptions, votes, budget);
  const winner = evaluation.winner;
  const voteLabels = ar
    ? ({ yes: "نعم", maybe: "ربما", no: "لا" } as const)
    : ({ yes: "Yes", maybe: "Maybe", no: "No" } as const);

  function resetDemoVotes() {
    setVotes({ ...DEMO_INITIAL_VOTES });
    setBudget(DEMO_INITIAL_BUDGET);
  }

  const winnerTitle = winner
    ? ar
      ? winner.option.labelAr
      : winner.option.labelEn
    : "";
  const winnerLocation = winner
    ? ar
      ? winner.option.locationAr
      : winner.option.locationEn
    : "";
  const winnerDate = winner ? formatDemoDate(winner.option.startsAt, language) : "";
  const winnerTime = winner ? formatDemoTime(winner.option.startsAt, language) : "";
  const winnerPrice = winner ? `~${winner.option.cost} ${demoCurrency}` : "";
  const details = winner
    ? `${winnerTitle} — ${winnerDate} · ${winnerTime} · ${winnerPrice} · ${winnerLocation}`
    : "";

  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="confirmed-shell">
        <div
          className="demo-tab-bar"
          role="tablist"
          aria-label={ar ? "أوضاع العرض التفاعلي" : "Interactive demo views"}
        >
          <button
            type="button"
            role="tab"
            id="demo-tab-confirmed"
            aria-selected={activeTab === "confirmed"}
            aria-controls="demo-panel-confirmed"
            className={`demo-tab-btn${activeTab === "confirmed" ? " is-active" : ""}`}
            onClick={() => setActiveTab("confirmed")}
          >
            {ar ? "النتيجة المؤكدة" : "Confirmed result"}
          </button>
          <button
            type="button"
            role="tab"
            id="demo-tab-vote"
            aria-selected={activeTab === "vote"}
            aria-controls="demo-panel-vote"
            className={`demo-tab-btn${activeTab === "vote" ? " is-active" : ""}`}
            onClick={() => setActiveTab("vote")}
          >
            {ar ? "جرّب التصويت كضيف" : "Try voting as a guest"}
          </button>
        </div>

        <section className="confirmed">
          <div className="confirmed-left">
            {activeTab === "confirmed" ? (
              <div
                id="demo-panel-confirmed"
                role="tabpanel"
                aria-labelledby="demo-tab-confirmed"
              >
                <Pill green>
                  {ar ? "أُغلق التصويت تلقائياً" : "Voting closed automatically"}
                </Pill>
                <h1>
                  {ar ? "تم اتخاذ القرار." : "Decision made."}
                  <br />
                  <em>{ar ? "الخطة مؤكدة." : "Plan confirmed."}</em>
                </h1>
                <p>
                  {ar
                    ? "بناءً على التوافر وتوافق الميزانية الخاصة، اخترنا الخيار الأنسب لأكبر عدد من الأصدقاء."
                    : "Based on availability and private budget fit, we picked the strongest option that works for the most people."}
                </p>
              </div>
            ) : (
              <div
                id="demo-panel-vote"
                role="tabpanel"
                aria-labelledby="demo-tab-vote"
                className="demo-guest-panel"
              >
                <div className="demo-guest-head">
                  <Pill>{ar ? "تصويت تفاعلي تجريبي" : "Live guest sandbox"}</Pill>
                  <button
                    type="button"
                    className="text-btn demo-reset-link"
                    onClick={resetDemoVotes}
                  >
                    {ar ? "إعادة الضبط" : "Reset"}
                  </button>
                </div>
                <h2>{ar ? "غيّر تصويتك وميزانيتك" : "Toggle votes & budget"}</h2>
                <p className="muted">
                  {ar
                    ? "شاهد النتيجة والمؤشرات تتحدث فوراً مع كل تعديل."
                    : "Watch the winner and KPIs recalculate live as you vote."}
                </p>
                <div className="demo-vote-list">
                  {demoOptions.map((option) => {
                    const label = ar ? option.labelAr : option.labelEn;
                    return (
                      <div className="home-widget-row demo-vote-row" key={option.id}>
                        <span className="home-widget-place">
                          <strong>{label}</strong>
                          <small className="font-mono-num">
                            <bdi dir="ltr">
                              ~{option.cost} {demoCurrency}
                            </bdi>
                          </small>
                        </span>
                        <div
                          className="home-widget-votes"
                          role="group"
                          aria-label={ar ? `التصويت على ${label}` : `${label} vote`}
                        >
                          {(["yes", "maybe", "no"] as const).map((choice) => (
                            <button
                              key={choice}
                              type="button"
                              className={`home-vote-button ${votes[option.id] === choice ? `is-${choice}` : ""}`}
                              aria-pressed={votes[option.id] === choice}
                              onClick={() =>
                                setVotes((prev) => ({ ...prev, [option.id]: choice }))
                              }
                            >
                              {voteLabels[choice]}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <label className="home-widget-budget demo-budget-control">
                  <span>
                    <strong>
                      <LockKeyhole size={14} />{" "}
                      {ar ? "ميزانيتك الخاصة" : "Your private budget"}
                    </strong>
                    <bdi className="font-mono-num" dir="ltr">
                      {budget} {demoCurrency}
                    </bdi>
                  </span>
                  <input
                    aria-label={ar ? "ميزانيتك الخاصة" : "Your private budget"}
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={budget}
                    onChange={(event) => setBudget(Number(event.target.value))}
                  />
                  <small className="demo-budget-reassurance">
                    {ar
                      ? "تبقى ميزانيتك مخفية تماماً عن المجموعة."
                      : "Your budget stays hidden from the group."}
                  </small>
                </label>
              </div>
            )}

            <div className="metric-row" aria-live="polite">
              <div>
                <b className="font-mono-num">{evaluation.totalResponses}</b>
                <span>{ar ? "الردود" : "Responses"}</span>
              </div>
              <div>
                <b className="font-mono-num">{evaluation.bestMatchPercent}%</b>
                <span>{ar ? "أفضل توافق" : "Best match"}</span>
              </div>
              <div>
                <b className="font-mono-num">{evaluation.inBudgetPercent}%</b>
                <span>{ar ? "ضمن الميزانية" : "In budget"}</span>
              </div>
            </div>
          </div>

          <div className="confirmed-card" aria-live="polite">
            {evaluation.status === "CONFIRMED" && winner ? (
              <>
                <div className="confirmed-badges">
                  <Pill>{ar ? "مثال تفاعلي" : "Interactive demo"}</Pill>
                  <Pill green>{ar ? "مؤكدة" : "Confirmed"}</Pill>
                </div>
                <div className="confirmed-title">
                  <div>
                    <h3>{winnerTitle}</h3>
                    <span>
                      {winnerDate} · {winnerTime} ·{" "}
                      <bdi className="font-mono-num" dir="ltr">
                        ~{winner.option.cost} {demoCurrency}
                      </bdi>{" "}
                      ·{" "}
                      <span className="font-mono-num">
                        {evaluation.totalResponses}
                      </span>{" "}
                      {ar ? "أشخاص" : "people"}
                    </span>
                  </div>
                  <div className={demoPhotoClass(winner.option.labelEn)} />
                </div>
                <div className="why">
                  <Sparkles size={17} />
                  <span>
                    <b>
                      {ar
                        ? "اختيرت لأنها تناسب أكبر عدد من الأصدقاء"
                        : "Selected because it works for the most people"}
                    </b>
                    <small>
                      {ar
                        ? `${winner.fitCount} من ${evaluation.totalResponses} متاحون وضمن الميزانية (تُحسم التعادلات بأعلى نعم ثم السعر الأقل).`
                        : `${winner.fitCount} of ${evaluation.totalResponses} respondents are available and within budget (ties break by highest Yes count, then lowest price).`}
                    </small>
                  </span>
                </div>
                <div className="card-actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={() =>
                      downloadClientIcs({
                        id: `demo-${winner.option.id}-${winner.option.startsAt.toISOString().replace(/[-:.]/g, "")}`,
                        title: winnerTitle,
                        location: winnerLocation,
                        description: ar
                          ? `خطة تجريبية مؤكدة (${winnerPrice})`
                          : `Confirmed sample plan (${winnerPrice})`,
                        startsAt: winner.option.startsAt,
                        confirmationUrl: new URL("/demo", window.location.origin).href,
                        ar,
                      })
                    }
                  >
                    <Download size={14} /> {ar ? "أضف للتقويم" : "Add to calendar"}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      copyText(
                        details,
                        ar ? "تم نسخ تفاصيل الخطة" : "Plan details copied",
                      )
                    }
                  >
                    <Copy size={14} /> {ar ? "نسخ التفاصيل" : "Copy details"}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => shareToChat(details, winnerTitle, ar)}
                  >
                    <Share2 size={14} /> {ar ? "مشاركة في الدردشة" : "Share to chat"}
                  </button>
                </div>
              </>
            ) : (
              <div className="demo-no-budget-card" role="status">
                <Pill>
                  {evaluation.status === "NO_BUDGET_MATCH"
                    ? ar
                      ? "لا يوجد توافق للميزانية"
                      : "No budget match"
                    : ar
                      ? "لا يوجد توافق"
                      : "No consensus"}
                </Pill>
                <h3>
                  {evaluation.status === "NO_BUDGET_MATCH"
                    ? ar
                      ? "لا يوجد خيار ضمن ميزانيتك الحالية"
                      : "No option fits your current budget"
                    : ar
                      ? "كل الخيارات المتاحة محددة بـ لا"
                      : "Every affordable option is marked No"}
                </h3>
                <p className="muted">
                  {evaluation.status === "NO_BUDGET_MATCH"
                    ? ar
                      ? `ميزانيتك الخاصة (${budget} ${demoCurrency}) أقل من جميع الخيارات المدفوعة. لا يختار PlanCloser أبداً خياراً يتجاوز الميزانية.`
                      : `Your private budget (${budget} ${demoCurrency}) is below every paid option. PlanCloser never crowns an over-budget option.`
                    : ar
                      ? "جرّب تعديل أحد اختياراتك إلى نعم أو ربما لإيجاد أفضل توافق."
                      : "Switch an affordable option to Yes or Maybe to see the best group fit."}
                </p>
                <button
                  type="button"
                  className="secondary demo-reset-btn"
                  onClick={resetDemoVotes}
                >
                  {ar ? "إعادة ضبط العرض التجريبي" : "Reset demo"}
                </button>
              </div>
            )}

            <h4 className="other-title">{ar ? "الخيارات الأخرى" : "Other options"}</h4>
            {evaluation.runnerUps.map((r) => {
              const optionName = ar ? r.option.labelAr : r.option.labelEn;
              return (
                <div className="rejected runner-up-item" key={r.option.id}>
                  <div className={demoPhotoClass(r.option.labelEn)} />
                  <span className="runner-up-copy">
                    <b>{optionName}</b>
                    <small>
                      {formatDemoDate(r.option.startsAt, language)} ·{" "}
                      {formatDemoTime(r.option.startsAt, language)} ·{" "}
                      <bdi className="font-mono-num" dir="ltr">
                        ~{r.option.cost} {demoCurrency}
                      </bdi>
                    </small>
                    <small>
                      {ar
                        ? `${r.fitCount} من ${evaluation.totalResponses} مناسب لهم`
                        : `${r.fitCount} of ${evaluation.totalResponses} fit`}
                    </small>
                  </span>
                  <strong className="runner-up-score font-mono-num">
                    {r.fitPercent}%
                  </strong>
                </div>
              );
            })}
          </div>
        </section>

        <section className="demo-conversion-banner" aria-labelledby="demo-cta-title">
          <div>
            <h2 id="demo-cta-title">
              {ar ? "جاهز لبناء خطتك الخاصة؟" : "Ready to build your own plan?"}
            </h2>
            <p>
              {ar
                ? "أضف ٢ إلى ٥ خيارات في أقل من دقيقة وشارك رابطاً واحداً في دردشة المجموعة."
                : "Add 2–5 options in under a minute and drop one link in the group chat."}
            </p>
          </div>
          <button
            type="button"
            className="primary demo-conversion-cta"
            onClick={() => go("/create")}
          >
            {ar ? "أنشئ خطة" : "Start a Plan"} <ArrowRight size={16} />
          </button>
        </section>
      </main>
      <Footer />
    </>
  );
}
const STARTER_CHIPS = [
  { id: "dinner", en: "Dinner", ar: "عشاء", cost: "45" },
  { id: "coffee", en: "Coffee", ar: "قهوة", cost: "20" },
  { id: "bowling", en: "Bowling", ar: "بولينج", cost: "35" },
  { id: "movie", en: "Movie", ar: "سينما", cost: "25" },
] as const;

function RealCreate({
  onBack,
  onPublished,
}: {
  onBack: () => void;
  onPublished: (planId: string, token: string) => void;
}) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const defaultTitle = ar ? "طلعة نهاية الأسبوع" : "Weekend Hangout";
  const initialDraft = useRef(loadCreateDraft()).current;
  const initialCloseAtRef = useRef(defaultCloseAtIso());
  const [step, setStep] = useState(initialDraft?.step ?? 1);
  const [title, setTitle] = useState(initialDraft?.title ?? "");
  const [description, setDescription] = useState(initialDraft?.description ?? "");
  const [location, setLocation] = useState(initialDraft?.location ?? "");
  const [discoveryCity, setDiscoveryCity] = useState(initialDraft?.discoveryCity ?? "Madinah");
  const [currency, setCurrency] = useState<string>(
    initialDraft?.currency && isSupportedCurrency(initialDraft.currency)
      ? initialDraft.currency
      : defaultCurrencyForLanguage(language),
  );
  const [currencyTouched, setCurrencyTouched] = useState(
    Boolean(initialDraft?.currency && isSupportedCurrency(initialDraft.currency)),
  );
  const [expectedParticipants, setExpectedParticipants] = useState(
    initialDraft?.expectedParticipants?.trim() ? initialDraft.expectedParticipants : "8",
  );
  const [closeAt, setCloseAt] = useState(() => {
    if (initialDraft?.closeAt) {
      const parsed = new Date(initialDraft.closeAt);
      if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now() + 600000) {
        return initialDraft.closeAt;
      }
    }
    return initialCloseAtRef.current;
  });
  const [optionDatesTouched, setOptionDatesTouched] = useState(
    Boolean(initialDraft?.optionDatesTouched),
  );
  const [optionInputs, setOptionInputs] = useState<CreateOptionInput[]>(() =>
    initialDraft?.optionInputs?.length && initialDraft.optionInputs.length >= 2
      ? initialDraft.optionInputs
      : [newOptionInput(0), newOptionInput(1)],
  );
  const [publishedPlan, setPublishedPlan] = useState<{ id: string; token: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Sync default currency strictly with EN (USD) / AR (SAR) only if user hasn't picked one manually
  useEffect(() => {
    if (!currencyTouched) {
      setCurrency(defaultCurrencyForLanguage(language));
    }
  }, [language, currencyTouched]);

  useEffect(() => {
    const savedGooglePlaces = initialDraft?.optionInputs?.filter((item) => item.placeProvider === "google" && item.placeProviderId) ?? [];
    if (!savedGooglePlaces.length) return;
    let active = true;
    void hydratePlaceOptions(savedGooglePlaces.map((item, index) => ({
      id: `draft-${index}`,
      place_provider: item.placeProvider,
      place_provider_id: item.placeProviderId,
      place_category: item.placeCategory,
    })), (name, args) => requireSupabase().functions.invoke(name, args)).then((resolved) => {
      if (!active) return;
      setOptionInputs((current) => current.map((item) => {
        if (item.placeProvider !== "google" || !item.placeProviderId) return item;
        const resolvedPlace = resolved.find((place) => place.place_provider_id === item.placeProviderId);
        return resolvedPlace ? {
          ...item,
          placeName: typeof resolvedPlace.place_name === "string" ? resolvedPlace.place_name : undefined,
          placePriceLevel: typeof resolvedPlace.place_price_level === "string" ? resolvedPlace.place_price_level : undefined,
        } : item;
      }));
    });
    return () => { active = false; };
  }, [initialDraft]);

  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const errorRef = useRef<HTMLParagraphElement>(null);
  const optionalDetailsRef = useRef<HTMLDetailsElement>(null);
  const chipsRowRef = useRef<HTMLDivElement>(null);
  const [chipsOverflow, setChipsOverflow] = useState(false);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  useEffect(() => {
    const el = chipsRowRef.current;
    if (!el) return;
    const check = () => {
      setChipsOverflow(el.scrollWidth > el.clientWidth + 2);
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [language, step]);

  function clearFieldError(field: string) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function fieldProps(field: string) {
    const hasError = Boolean(fieldErrors[field]);
    return {
      id: field,
      "aria-invalid": hasError || undefined,
      "aria-describedby": hasError ? `${field}-error` : undefined,
    };
  }

  function focusFirstInvalid(errors: Record<string, string>, openOptionalIfStep2 = false) {
    const firstId = getFirstInvalidFieldId(errors, optionInputs.length);
    if (!firstId) return;
    if (
      openOptionalIfStep2 &&
      (firstId === "voting-deadline" ||
        firstId === "guest-limit" ||
        firstId.endsWith("-date") ||
        firstId.endsWith("-time")) &&
      optionalDetailsRef.current
    ) {
      optionalDetailsRef.current.open = true;
    }
    window.requestAnimationFrame(() => {
      const target = document.getElementById(firstId);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        target.focus();
      }
    });
  }

  const [busy, setBusy] = useState(false);

  const buildCurrentDraft = useCallback(
    () => ({
      step,
      title,
      description,
      location,
      discoveryCity,
      currency: currencyTouched ? currency : "",
      expectedParticipants,
      closeAt,
      optionDatesTouched,
      optionInputs,
    }),
    [
      step,
      title,
      description,
      location,
      discoveryCity,
      currency,
      currencyTouched,
      expectedParticipants,
      closeAt,
      optionDatesTouched,
      optionInputs,
    ],
  );

  useEffect(() => {
    if (publishedPlan) return;
    saveCreateDraft(buildCurrentDraft());
  }, [publishedPlan, buildCurrentDraft]);

  function saveAndExit() {
    saveCreateDraft(buildCurrentDraft());
    onBack();
  }

  const showMadinahDiscovery = currency === "SAR" || ar;
  const filledOptionalCount = countFilledOptionalFields({
    location,
    description,
    expectedParticipants,
    closeAt,
    initialCloseAt: initialCloseAtRef.current,
    optionDatesTouched,
  });

  function updateOption(
    index: number,
    key: "date" | "time" | "location" | "cost" | "placeName",
    value: string,
  ) {
    if (key === "placeName") clearFieldError(`option-${index}-name`);
    if (key === "cost") clearFieldError(`option-${index}-cost`);
    if (key === "date") {
      clearFieldError(`option-${index}-date`);
      setOptionDatesTouched(true);
    }
    if (key === "time") {
      clearFieldError(`option-${index}-time`);
      setOptionDatesTouched(true);
    }
    setOptionInputs((current) =>
      current.map((item, i) =>
        i === index ? { ...item, [key]: value } : item,
      ),
    );
  }

  function applyStarterChip(label: string, cost: string) {
    setError("");
    setOptionInputs((current) => {
      const emptyIdx = current.findIndex((item) => !(item.placeName?.trim() || item.location.trim()));
      if (emptyIdx >= 0) {
        clearFieldError(`option-${emptyIdx}-name`);
        clearFieldError(`option-${emptyIdx}-cost`);
        return current.map((item, i) =>
          i === emptyIdx
            ? ensureFutureOption({ ...item, placeName: label, cost: item.cost.trim() || cost }, i)
            : item,
        );
      }
      if (current.length < 5) {
        return [...current, newOptionInput(current.length, { placeName: label, cost })];
      }
      return current;
    });
  }

  function quickFillThreeIdeas() {
    setError("");
    setFieldErrors((prev) => {
      const next: Record<string, string> = {};
      if (prev["activity-title"]) next["activity-title"] = prev["activity-title"];
      return next;
    });
    const ideas = ar
      ? [
          { placeName: "عشاء", cost: "45" },
          { placeName: "قهوة وحلى", cost: "20" },
          { placeName: "بولينج", cost: "35" },
        ]
      : [
          { placeName: "Dinner", cost: "45" },
          { placeName: "Coffee & Dessert", cost: "20" },
          { placeName: "Bowling", cost: "35" },
        ];
    setOptionInputs(ideas.map((idea, index) => newOptionInput(index, idea)));
  }

  function parsedOptions() {
    if (optionInputs.length < 2 || optionInputs.length > 5)
      throw new Error("Add between two and five options.");
    return optionInputs.map((rawItem, index) => {
      const item = ensureFutureOption(rawItem, index);
      const startsAt = new Date(`${item.date}T${item.time}`);
      const cost = Number(item.cost);
      const googlePlace = item.placeProvider === "google";
      const storedProvider = item.placeProvider === "google" || item.placeProvider === "openstreetmap"
        ? item.placeProvider
        : null;
      return {
        starts_at: startsAt.toISOString(),
        location: item.location.trim() || location.trim() || null,
        estimated_cost_minor: Math.round(cost * 100),
        place_name: googlePlace ? null : item.placeName?.trim() || null,
        place_category: item.placeCategory || null,
        place_provider: storedProvider,
        place_provider_id: storedProvider ? item.placeProviderId || null : null,
        place_latitude: googlePlace ? null : item.placeLatitude ?? null,
        place_longitude: googlePlace ? null : item.placeLongitude ?? null,
        place_price_level: googlePlace ? null : item.placePriceLevel || null,
      };
    });
  }

  function addDiscoveredPlace(place: PlaceSuggestion) {
    setOptionInputs((current) => {
      let index = current.findIndex((item) => !item.placeName?.trim() && !item.location.trim());
      if (index < 0 && current.length < 5) {
        index = current.length;
        return [...current, newOptionInput(index, {
          location: place.address,
          placeName: place.name,
          placeCategory: place.categoryId,
          placeProvider: place.provider,
          placeProviderId: place.id,
          placeLatitude: place.latitude,
          placeLongitude: place.longitude,
          placePriceLevel: place.priceLevel,
        })];
      }
      if (index < 0) return current;
      clearFieldError(`option-${index}-name`);
      return current.map((item, i) => i === index ? ensureFutureOption({
        ...item,
        location: item.location || place.address,
        placeName: place.name,
        placeCategory: place.categoryId,
        placeProvider: place.provider,
        placeProviderId: place.id,
        placeLatitude: place.latitude,
        placeLongitude: place.longitude,
        placePriceLevel: place.priceLevel,
      }, i) : item);
    });
  }

  function advanceToPublish() {
    setError("");
    const step1Errors = validateCreateStep1({ title, optionInputs, ar });
    if (Object.keys(step1Errors).length > 0) {
      setFieldErrors(step1Errors);
      focusFirstInvalid(step1Errors);
      return;
    }
    setFieldErrors({});
    setStep(2);
  }

  async function publish() {
    setError("");
    const step1Errors = validateCreateStep1({ title, optionInputs, ar });
    if (Object.keys(step1Errors).length > 0) {
      setFieldErrors(step1Errors);
      setStep(1);
      focusFirstInvalid(step1Errors);
      return;
    }
    const step2Errors = validateCreateStep2({
      closeAt,
      expectedParticipants,
      optionInputs,
      ar,
    });
    if (Object.keys(step2Errors).length > 0) {
      setFieldErrors(step2Errors);
      focusFirstInvalid(step2Errors, true);
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      const effectiveTitle = title.trim();
      const payload = parsedOptions();
      const deadline = new Date(closeAt);
      const client = requireSupabase();
      try {
        const session = await ensureVerifiedOrganizerSession(client.auth, true);
        if (!session) throw new Error("Organizer session unavailable.");
      } catch {
        throw new Error("We couldn’t start secure organizer access. No account is needed and no plan was published. Try again; if it keeps happening, anonymous sign-ins must be enabled for this environment.");
      }
      let requestKey = sessionStorage.getItem("plancloser:create-request:v1") ?? "";
      if (!requestKey) {
        requestKey = secureToken();
        sessionStorage.setItem("plancloser:create-request:v1", requestKey);
      }
      const { data, error: rpcError } = await client.rpc(
        "create_plan_with_options_idempotent",
        {
          p_request_key: requestKey,
          p_title: effectiveTitle,
          p_description: description.trim() || null,
          p_location: location.trim() || null,
          p_currency: currency.trim().toUpperCase(),
          p_expected_participants: Number(expectedParticipants || "8"),
          p_timezone: getClientTimezone() || "UTC",
          p_closes_at: deadline.toISOString(),
          p_options: payload,
        },
      );
      if (rpcError) throw rpcError;
      clearCreateDraft();
      sessionStorage.removeItem("plancloser:create-request:v1");
      setPublishedPlan({ id: data.id, token: data.public_token });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to create plan.");
    } finally {
      setBusy(false);
    }
  }

  const guestUrl = publishedPlan
    ? `${window.location.origin}/p/${publishedPlan.token}`
    : "";

  async function copyGuestLink() {
    if (!guestUrl) return;
    try {
      await navigator.clipboard.writeText(guestUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  }

  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="workspace create-workspace">
        <div className="page-head create-page-head">
          <div>
            {!publishedPlan && (
              <div className="create-head-actions">
                {step > 1 && (
                  <button
                    type="button"
                    className="back"
                    onClick={() => {
                      setError("");
                      setFieldErrors({});
                      setStep(1);
                    }}
                  >
                    {ar ? "العودة للخيارات" : "← Back to options"}
                  </button>
                )}
                <button type="button" className="text-btn save-draft-exit-btn" onClick={saveAndExit}>
                  {ar ? "حفظ المسودة والخروج" : "Save draft & exit"}
                </button>
              </div>
            )}
            <h1>{ar ? "أنشئ خطتك" : "Create your plan"}</h1>
            <p>{ar ? "أضف ٢ إلى ٥ خيارات، شارك رابطاً واحداً، ودع الخصوصية تحسم القرار." : "Add 2–5 options, share one link, and let private budgets lock the plan."}</p>
          </div>
          <div className="stepper" role="navigation" aria-label={ar ? "تقدم إنشاء الخطة" : "Plan creation progress"}>
            {[1, 2].map((n) => (
              <button
                type="button"
                className={step === n ? "stepper-btn current" : "stepper-btn"}
                aria-current={step === n ? "step" : undefined}
                aria-label={ar ? `الخطوة ${n}` : `Step ${n}`}
                disabled={Boolean(publishedPlan)}
                key={n}
                onClick={() => {
                  if (publishedPlan) return;
                  if (n === 1) {
                    setError("");
                    setFieldErrors({});
                    setStep(1);
                  } else if (n === 2 && step === 1) {
                    advanceToPublish();
                  }
                }}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        <div className="create-single-column">
          <div className="panel form-panel create-form-panel">
            {publishedPlan ? (
              <div className="published-share-card" role="status" aria-live="polite">
                <Pill green>{ar ? "الخطة جاهزة" : "Plan live"}</Pill>
                <h2>{ar ? "خطتك جاهزة للمشاركة" : "Your plan is ready to share"}</h2>
                <p className="muted">
                  {ar
                    ? "أرسل هذا الرابط لمجموعتك — يصوّت الجميع خلال ١٠ ثوانٍ بدون حساب، والميزانيات تبقى خاصة."
                    : "Drop this link in the group chat — friends vote in 10 seconds with zero signups and private budgets."}
                </p>
                <div className="link-box published-link-box">
                  <span className="published-link-url">{guestUrl}</span>
                </div>
                <div className="published-actions">
                  <button type="button" className="primary full" onClick={copyGuestLink}>
                    {copiedLink ? <Check size={16} /> : <Copy size={16} />}{" "}
                    {copiedLink
                      ? (ar ? "تم نسخ الرابط!" : "Link copied!")
                      : (ar ? "انسخ رابط التصويت" : "Copy Link")}
                  </button>
                  <a
                    className="secondary full published-action-link"
                    href={whatsappShareUrl(buildPlanInviteMessage(guestUrl))}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Share2 size={16} /> {ar ? "شارك عبر واتساب" : "Share to WhatsApp"}
                  </a>
                  <a
                    className="secondary full published-action-link"
                    href={guestUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <LinkSimple size={16} /> {ar ? "معاينة كضيف" : "Preview as Guest"}
                  </a>
                  <button
                    type="button"
                    className="text-btn published-dashboard-btn"
                    onClick={() => onPublished(publishedPlan.id, publishedPlan.token)}
                  >
                    {ar ? "فتح لوحة المنظم" : "Open Host Dashboard"} <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            ) : (
              <>
                {step === 1 && (
                  <>
                    <div className="create-title-card">
                      <div className="create-top-row">
                        <label className="create-title-field">
                          {ar ? "اسم الطلعة" : "Plan title"}
                          <input
                            {...fieldProps("activity-title")}
                            value={title}
                            onChange={(e) => {
                              clearFieldError("activity-title");
                              setTitle(e.target.value);
                            }}
                            placeholder={defaultTitle}
                            maxLength={200}
                            autoComplete="off"
                          />
                          {fieldErrors["activity-title"] && (
                            <p id="activity-title-error" className="field-inline-error">
                              {fieldErrors["activity-title"]}
                            </p>
                          )}
                        </label>
                        <label className="create-currency-field">
                          {ar ? "العملة" : "Currency"}
                          <select
                            aria-label={ar ? "العملة" : "Currency"}
                            value={currency}
                            onChange={(e) => {
                              setCurrencyTouched(true);
                              setCurrency(e.target.value);
                            }}
                          >
                            {SUPPORTED_CURRENCIES.map((code) => (
                              <option key={code} value={code}>
                                {code}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </div>

                    <div
                      ref={chipsRowRef}
                      className={chipsOverflow ? "starter-chips-row has-overflow" : "starter-chips-row"}
                      role="group"
                      aria-label={ar ? "أفكار سريعة" : "Starter outing ideas"}
                    >
                      <button
                        type="button"
                        className="starter-chip starter-chip-quick"
                        onClick={quickFillThreeIdeas}
                      >
                        <Sparkles size={13} /> {ar ? "تعبئة ٣" : "Quick-fill 3"}
                      </button>
                      {STARTER_CHIPS.map((chip) => {
                        const label = ar ? chip.ar : chip.en;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            className="starter-chip"
                            onClick={() => applyStarterChip(label, chip.cost)}
                          >
                            + {label}
                          </button>
                        );
                      })}
                    </div>

                    {optionInputs.map((item, i) => (
                      <div className="option-card" key={i}>
                        <div className="option-card-head">
                          <b>{ar ? `الخيار ${i + 1}` : `Option ${i + 1}`}</b>
                          {optionInputs.length > 2 && (
                            <button
                              type="button"
                              className="text-btn option-remove-btn"
                              onClick={() =>
                                setOptionInputs((current) =>
                                  current.filter((_, idx) => idx !== i),
                                )
                              }
                            >
                              {ar ? "حذف" : "Remove"}
                            </button>
                          )}
                        </div>
                        <div className="option-simple-grid">
                          <label className="option-field">
                            <span>{ar ? "الاسم" : "Name"}</span>
                            <input
                              {...fieldProps(`option-${i}-name`)}
                              aria-label={ar ? `اسم الخيار ${i + 1}` : `Option ${i + 1} name`}
                              placeholder={ar ? "مثال: عشاء، قهوة" : "e.g. Dinner, Coffee"}
                              value={item.placeName ?? ""}
                              maxLength={140}
                              onChange={(e) => updateOption(i, "placeName", e.target.value)}
                            />
                            {fieldErrors[`option-${i}-name`] && (
                              <p id={`option-${i}-name-error`} className="field-inline-error">
                                {fieldErrors[`option-${i}-name`]}
                              </p>
                            )}
                          </label>
                          <label className="option-field">
                            <span>{ar ? `السعر (${currency})` : `Price (${currency})`}</span>
                            <input
                              {...fieldProps(`option-${i}-cost`)}
                              className="font-mono-num"
                              aria-label={ar ? `سعر الخيار ${i + 1}` : `Option ${i + 1} cost`}
                              type="number"
                              min="0"
                              max="1000000"
                              step="0.01"
                              placeholder="35"
                              data-option-cost={i}
                              value={item.cost}
                              onChange={(e) => updateOption(i, "cost", e.target.value)}
                            />
                            {fieldErrors[`option-${i}-cost`] && (
                              <p id={`option-${i}-cost-error`} className="field-inline-error">
                                {fieldErrors[`option-${i}-cost`]}
                              </p>
                            )}
                          </label>
                        </div>
                        <div className="price-quick-picks price-pills-row" role="group" aria-label={`Option ${i + 1} estimated price shortcuts`}>
                          {[
                            { label: ar ? "مجاني" : "Free", value: "0" },
                            { label: "~35", value: "35" },
                            { label: "~65", value: "65" },
                            { label: "~100+", value: "100" },
                          ].map((tier) => (
                            <button
                              type="button"
                              key={tier.value}
                              className={`font-mono-num${item.cost === tier.value ? " chosen" : ""}`}
                              aria-pressed={item.cost === tier.value}
                              onClick={() => updateOption(i, "cost", tier.value)}
                            >
                              {tier.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}

                    <div className="option-actions-row">
                      {optionInputs.length < 5 && (
                        <button
                          type="button"
                          className="secondary add-option-btn"
                          onClick={() =>
                            setOptionInputs((current) => [
                              ...current,
                              newOptionInput(current.length),
                            ])
                          }
                        >
                          {ar ? "+ إضافة خيار" : "+ Add option"}
                        </button>
                      )}
                      {showMadinahDiscovery && (
                        <details className="optional-discovery optional-discovery-subtle">
                          <summary>
                            {ar
                              ? "استعرض أماكن مختارة (المدينة المنورة)"
                              : "Browse curated spots (Madinah)"}
                          </summary>
                          <PlaceDiscovery
                            language={ar ? "ar" : "en"}
                            city={discoveryCity}
                            onCityChange={(city) => {
                              setDiscoveryCity(city);
                              if (["Madinah", "Riyadh", "Jeddah"].includes(city)) {
                                setCurrencyTouched(true);
                                setCurrency("SAR");
                              } else if (city === "Dubai") {
                                setCurrencyTouched(true);
                                setCurrency("AED");
                              } else if (city === "London") {
                                setCurrencyTouched(true);
                                setCurrency("GBP");
                              }
                            }}
                            availableSlots={optionInputs.filter((item) => !item.placeName?.trim() && !item.location.trim()).length + (5 - optionInputs.length)}
                            onAddPlace={addDiscoveredPlace}
                          />
                        </details>
                      )}
                    </div>

                    {error && (
                      <p ref={errorRef} id="create-error" tabIndex={-1} role="alert" className="form-error">
                        {error}
                      </p>
                    )}
                    <button
                      type="button"
                      className="primary full create-submit-cta"
                      onClick={advanceToPublish}
                    >
                      {ar ? "المتابعة للنشر" : "Continue to Publish"} <ArrowRight size={16} />
                    </button>
                  </>
                )}

                {step === 2 && (
                  <>
                    <PlanningTrustNote ar={ar} />
                    <div className="review">
                      <Pill green>{ar ? "جاهز للنشر" : "Ready to share"}</Pill>
                      <h4>{title.trim() || defaultTitle}</h4>
                      <p>
                        <span className="font-mono-num">{optionInputs.length}</span> {ar ? "خيارات" : "options"} · <span className="font-mono-num">{currency.toUpperCase()}</span> · {ar ? "الميزانيات خاصة" : "Budget answers private"}
                      </p>
                      <ol className="review-options">
                        {optionInputs.map((option, index) => (
                          <li key={index}>
                            <strong>{option.placeName?.trim() || option.location.trim() || (ar ? `الخيار ${index + 1}` : `Option ${index + 1}`)}</strong>
                            <p className="font-mono-num">
                              {Number(option.cost) === 0
                                ? (ar ? "مجاني" : "Free")
                                : `${ar ? "تقريباً" : "Estimated"} ${formatMoney(Number(option.cost), currency)}`}
                            </p>
                          </li>
                        ))}
                      </ol>
                      <button type="button" className="text-btn" onClick={() => setStep(1)}>
                        {ar ? "→ تعديل الخيارات" : "← Edit options"}
                      </button>
                    </div>

                    <details ref={optionalDetailsRef} className="optional-settings-drawer">
                      <summary>
                        <span className="optional-summary-label">
                          <Timer size={16} />{" "}
                          {ar
                            ? "إعدادات إضافية (الأوقات، الموعد، الموقع، الملاحظة)"
                            : "Optional settings (dates, deadline, guests, note)"}
                        </span>
                        {filledOptionalCount > 0 && (
                          <span className="optional-filled-badge font-mono-num">
                            {ar ? `${filledOptionalCount} محدد` : `${filledOptionalCount} set`}
                          </span>
                        )}
                      </summary>
                      <div className="optional-settings-body">
                        <label>
                          {ar ? "موعد إغلاق التصويت" : "Voting deadline"}
                          <input
                            type="datetime-local"
                            {...fieldProps("voting-deadline")}
                            value={closeAt}
                            onChange={(e) => {
                              clearFieldError("voting-deadline");
                              setCloseAt(e.target.value);
                            }}
                          />
                          {fieldErrors["voting-deadline"] && (
                            <p id="voting-deadline-error" className="field-inline-error">
                              {fieldErrors["voting-deadline"]}
                            </p>
                          )}
                        </label>
                        <label>
                          {ar ? "الحد الأقصى للردود" : "Guest response limit"}
                          <input
                            type="number"
                            className="font-mono-num"
                            min="2"
                            max="500"
                            {...fieldProps("guest-limit")}
                            value={expectedParticipants}
                            onChange={(e) => {
                              clearFieldError("guest-limit");
                              setExpectedParticipants(e.target.value);
                            }}
                            placeholder="8"
                          />
                          {fieldErrors["guest-limit"] && (
                            <p id="guest-limit-error" className="field-inline-error">
                              {fieldErrors["guest-limit"]}
                            </p>
                          )}
                        </label>
                        <label>
                          {ar ? "موقع افتراضي (اختياري)" : "Default location (optional)"}
                          <input
                            value={location}
                            onChange={(e) => setLocation(e.target.value)}
                            placeholder={ar ? "مثال: وسط المدينة" : "e.g. Downtown"}
                            maxLength={240}
                          />
                        </label>
                        <label>
                          {ar ? "ملاحظة للضيوف (اختياري)" : "Note for friends (optional)"}
                          <textarea
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder={ar ? "أضف تفاصيل مختصرة..." : "Add a little context for your guests..."}
                            maxLength={2000}
                          />
                        </label>
                        <div className="optional-option-dates">
                          <span className="field-hint">
                            {ar ? "تواريخ وأوقات الخيارات:" : "Option dates & times:"}
                          </span>
                          {optionInputs.map((item, i) => (
                            <div className="optional-date-row" key={i}>
                              <strong>{item.placeName?.trim() || `${ar ? "الخيار" : "Option"} ${i + 1}`}</strong>
                              <div className="optional-date-field">
                                <input
                                  {...fieldProps(`option-${i}-date`)}
                                  aria-label={ar ? `تاريخ الخيار ${i + 1}` : `Option ${i + 1} date`}
                                  type="date"
                                  value={item.date}
                                  onChange={(e) => updateOption(i, "date", e.target.value)}
                                />
                                {fieldErrors[`option-${i}-date`] && (
                                  <p id={`option-${i}-date-error`} className="field-inline-error">
                                    {fieldErrors[`option-${i}-date`]}
                                  </p>
                                )}
                              </div>
                              <div className="optional-date-field">
                                <input
                                  {...fieldProps(`option-${i}-time`)}
                                  aria-label={ar ? `وقت الخيار ${i + 1}` : `Option ${i + 1} time`}
                                  type="time"
                                  value={item.time}
                                  onChange={(e) => updateOption(i, "time", e.target.value)}
                                />
                                {fieldErrors[`option-${i}-time`] && (
                                  <p id={`option-${i}-time-error`} className="field-inline-error">
                                    {fieldErrors[`option-${i}-time`]}
                                  </p>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </details>

                    {error && (
                      <p ref={errorRef} id="create-error" tabIndex={-1} role="alert" className="form-error">
                        {error}
                      </p>
                    )}
                    <button
                      type="button"
                      className="primary full"
                      disabled={busy}
                      onClick={publish}
                    >
                      {busy ? (ar ? "جاري الإنشاء…" : "Creating…") : (ar ? "إنشاء الخطة والحصول على الرابط" : "Create Plan & Get Link")}{" "}
                      {!busy && <ArrowRight size={16} />}
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </main>
    </>
  );
}

function RealGuest({
  publicToken,
  onConfirmed,
}: {
  publicToken: string;
  onConfirmed: (token: string) => void;
}) {
  const [plan, setPlan] = useState<any>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [name, setName] = useState("");
  const [budget, setBudget] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const client = requireSupabase();
        const { data, error: rpcError } = await client.rpc("get_public_plan", {
          p_public_token: publicToken,
        });
        if (rpcError) throw rpcError;
        if (!data) throw new Error("This invitation is unavailable.");
        const options = await hydratePlaceOptions(data.options ?? [], (name, args) => client.functions.invoke(name, args));
        const hydratedPlan = { ...data, options };
        if (active) {
          setPlan(hydratedPlan);
          setSelected(
            Object.fromEntries(
              (hydratedPlan.options ?? []).map((o: any) => [o.id, false]),
            ),
          );
        }
      } catch (e) {
        if (active)
          setLoadError(
            e instanceof Error ? e.message : "This invitation is unavailable.",
          );
      }
    })();
    return () => {
      active = false;
    };
  }, [publicToken]);
  const guestOptions =
    plan?.options?.map((o: any) => ({
      id: o.id,
      date: formatDate(o.starts_at),
      time: formatTime(o.starts_at),
      location: o.location || plan.location || "",
      cost: o.estimated_cost_minor / 100,
    })) ?? [];
  const budgetChoices = [25, 35, 50, 80];
  async function submit() {
    setBusy(true);
    setError("");
    try {
      let submissionKey =
        sessionStorage.getItem(`plancloser:submission:${publicToken}`) ?? "";
      let editToken =
        sessionStorage.getItem(`plancloser:pending-edit:${publicToken}`) ??
        sessionStorage.getItem(`plancloser:edit:${publicToken}`) ??
        "";
      if (!submissionKey) {
        submissionKey = secureToken();
        sessionStorage.setItem(
          `plancloser:submission:${publicToken}`,
          submissionKey,
        );
      }
      if (!editToken) {
        editToken = secureToken();
      }
      sessionStorage.setItem(`plancloser:pending-edit:${publicToken}`, editToken);
      await guestResponse("submit", {
        p_public_token: publicToken,
        p_submission_key: submissionKey,
        p_edit_token: editToken,
        p_guest_name: name,
        p_budget_max_minor: Math.round((budget ?? 0) * 100),
        p_availability: selected,
      });
      sessionStorage.setItem(`plancloser:edit:${publicToken}`, editToken);
      sessionStorage.setItem(`plancloser:saved:${publicToken}`, "1");
      sessionStorage.removeItem(`plancloser:pending-edit:${publicToken}`);
      setSubmitted(true);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to save your response.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (loadError)
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <Pill>Invitation unavailable</Pill>
          <h2>We couldn’t open this plan.</h2>
          <p className="muted">
            The link may be invalid, closed, or temporarily unavailable.
          </p>
          <button className="secondary" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </main>
    );
  if (!plan)
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <Pill>Loading plan</Pill>
          <h2>Opening your invite…</h2>
        </div>
      </main>
    );
  if (submitted)
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <div className="success-icon">
            <Check />
          </div>
          <Pill green>Response saved</Pill>
          <h2>You’re all set.</h2>
          <p>
            Your response is private. Return to this link to check the result when voting closes.
          </p>
          <button
            className="secondary full"
            onClick={() => onConfirmed(publicToken)}
          >
            Open confirmed plan <ArrowRight size={16} />
          </button>
        </div>
      </main>
    );
  return (
    <main className="guest-shell">
      <div className="guest-card">
        <div className="guest-brand">
          <span className="brand">
            <BrandMark /> PlanCloser
          </span>
          <span>
            <Timer size={15} /> Takes about 10 seconds
          </span>
        </div>
        <Pill>You've been invited</Pill>
        <h2>{plan.title}</h2>
        <p className="muted">
          {plan.description ||
            "Help the host find a time that works for everyone."}
        </p>
        <div className="guest-section">
          <label>
            Your name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Maya Chen"
            />
          </label>
        </div>
        <div className="guest-section">
          <h4>Which options work for you?</h4>
          {guestOptions.map((o: any) => (
            <button
              className={"vote-option " + (selected[o.id] ? "selected" : "")}
              key={o.id}
              onClick={() => setSelected((s) => ({ ...s, [o.id]: !s[o.id] }))}
            >
              <span className="check-box">
                {selected[o.id] && <Check size={14} />}
              </span>
              <span>
                <b>{o.date}</b>
                <small>{o.location}</small>
              </span>
              <strong>{o.time}</strong>
            </button>
          ))}
        </div>
        <div className="guest-section">
          <h4>What’s your comfortable budget per person?</h4>
          <div
            className="budget-row"
            role="group"
            aria-label="Suggested budget amounts"
          >
            {budgetChoices.map((n) => (
              <button
                key={n}
                type="button"
                className={n === budget ? "chosen" : ""}
                aria-pressed={n === budget}
                onClick={() => setBudget(n)}
              >
                {formatMoney(n, plan.currency)}
              </button>
            ))}
          </div>
          <label className="custom-budget">
            Or enter an exact amount ({plan.currency})
            <input
              type="number"
              min="0"
              max="1000000"
              step="0.01"
              value={budget ?? ""}
              onChange={(event) =>
                setBudget(
                  event.target.value === "" ? null : Number(event.target.value),
                )
              }
              inputMode="decimal"
            />
          </label>
          <p className="privacy">
            <LockKeyhole size={16} />{" "}
            <span>
              <strong>Your budget stays private.</strong>
              The organizer and other guests can’t see it.
            </span>
          </p>
        </div>
        {error && (
          <p role="alert" className="muted">
            {error}
          </p>
        )}
        <button
          className="primary full"
          disabled={
            busy ||
            !name.trim() ||
            budget === null ||
            !Number.isFinite(budget) ||
            budget < 0
          }
          onClick={submit}
        >
          {busy ? "Saving…" : "Submit response"}{" "}
          {!busy && <ArrowRight size={16} />}
        </button>
        <p className="deadline">
          Voting closes {new Date(plan.closes_at).toLocaleString()}
        </p>
      </div>
    </main>
  );
}

function RealConfirmed({ publicToken }: { publicToken: string }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  const [hostPlanId, setHostPlanId] = useState<string | null>(null);
  const [hostBusy, setHostBusy] = useState(false);
  const [overrideOptionId, setOverrideOptionId] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const client = requireSupabase();
        const [confirmed, publicPlan] = await Promise.all([
          client.rpc("get_confirmed_plan", { p_public_token: publicToken }),
          client.rpc("get_public_plan", { p_public_token: publicToken }),
        ]);
        if (confirmed.error) throw confirmed.error;
        const options = await hydratePlaceOptions(publicPlan.data?.options ?? [], (name, args) => client.functions.invoke(name, args));
        if (active) {
          const winner = options.find((option: any) => option.id === confirmed.data?.winner?.id) ?? confirmed.data?.winner;
          setData({
            ...confirmed.data,
            winner,
            options,
          });
        }
        // Silently check whether the current authenticated session is the plan's organizer.
        const planIdCandidate = confirmed.data?.plan_id || publicPlan.data?.id || null;
        if (planIdCandidate && active) {
          try {
            const { data: authData } = await client.auth.getUser();
            if (authData?.user) {
              const hostCheck = await client.rpc("get_host_plan_summary", {
                p_plan_id: planIdCandidate,
              });
              if (!hostCheck.error && hostCheck.data && active) {
                setHostPlanId(planIdCandidate);
              }
            }
          } catch {
            // Non-host or unauthenticated guest: silently ignore authorization rejection.
          }
        }
      } catch (e) {
        if (active)
          setError(
            e instanceof Error ? e.message : "This plan is not confirmed yet.",
          );
      }
    })();
    return () => {
      active = false;
    };
  }, [publicToken, reloadNonce]);

  async function hostReopenVoting() {
    if (!hostPlanId) return;
    const confirmedPrompt = ar
      ? "إعادة فتح التصويت لمدة ٢٤ ساعة؟ سيتم الاحتفاظ بالردود الحالية ومسح الفائز السابق."
      : "Reopen voting for 24 hours? Existing responses will be preserved and the current winner cleared.";
    if (!window.confirm(confirmedPrompt)) return;
    setHostBusy(true);
    try {
      const { error: rpcError } = await requireSupabase().rpc("reopen_plan_v2", {
        p_plan_id: hostPlanId,
        p_confirmed: data?.status === "CONFIRMED",
      });
      if (rpcError) throw rpcError;
      showToast(ar ? "تمت إعادة فتح التصويت لمدة ٢٤ ساعة" : "Voting reopened for 24 hours");
      go(`/app/plans/${hostPlanId}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Unable to reopen voting.");
    } finally {
      setHostBusy(false);
    }
  }

  async function hostSelectRunnerUp() {
    if (!hostPlanId || !overrideOptionId) return;
    const confirmPrompt = ar
      ? "تأكيد هذا الخيار كاختيار المنظّم؟ سيظهر للضيوف أنه اختيار يدوي."
      : "Confirm this runner-up as the organizer’s choice? Guests will see it is a manual override.";
    if (!window.confirm(confirmPrompt)) return;
    setHostBusy(true);
    try {
      const { error: rpcError } = await requireSupabase().rpc("override_plan_option", {
        p_plan_id: hostPlanId,
        p_option_id: overrideOptionId,
        p_confirmed: true,
      });
      if (rpcError) throw rpcError;
      setOverrideOptionId("");
      showToast(ar ? "تم تحديث الخيار المؤكد" : "Confirmed option updated");
      setReloadNonce((n) => n + 1);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Unable to apply organizer choice.");
    } finally {
      setHostBusy(false);
    }
  }
  if (error)
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <Pill>Plan unavailable</Pill>
          <h2>{error}</h2>
        </div>
      </main>
    );
  if (!data)
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <Pill>Loading plan</Pill>
          <h2>Loading confirmed plan…</h2>
        </div>
      </main>
    );
  if (data.status === "NO_CONSENSUS" || !data.winner)
    return (
      <>
        <Nav onCreate={() => go("/create")} />
        <main className="guest-shell">
          <div className="guest-card center">
            <Pill>Voting closed</Pill>
            <h2>No option fits the responses.</h2>
            <p className="muted">
              The host can review the responses and decide what to do next.
              Individual budget details remain private.
            </p>
            <button className="primary full" onClick={() => go("/")}>
              Go to PlanCloser home <ArrowRight size={16} />
            </button>
          </div>
        </main>
      </>
    );
  const winner = data.winner;
  const isOrganizerOverride = data.decision_source === "organizer_override";
  const winnerResult = data.finalization?.results?.find(
    (r: any) => r.option_id === winner.id,
  );
  const total = data.finalization?.input_response_count ?? 0;
  const availabilityCount = Number.isFinite(winnerResult?.availability_count)
    ? winnerResult.availability_count
    : 0;
  const hasBudgetAggregate =
    total >= 3 && Number.isFinite(winnerResult?.budget_compatible_count);
  const winningOption = {
    label: winner.place_name || data.title,
    date: formatDate(winner.starts_at),
    time: formatTime(winner.starts_at),
    location: winner.location || data.default_location || "",
    cost: winner.estimated_cost_minor / 100,
  };
  const details = [data.title, winner.place_name && winner.place_name !== data.title ? winner.place_name : null, `${winningOption.date} · ${winningOption.time}`, winningOption.location || null].filter(Boolean).join(" — ");
  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="confirmed">
        <div className="confirmed-left">
          <Pill green>
            {isOrganizerOverride ? "Organizer override" : "Voting closed"}
          </Pill>
          <h1>
            {isOrganizerOverride ? "Organizer choice." : "Decision made."}
            <br />
            <em>Plan confirmed.</em>
          </h1>
          <p>
            {isOrganizerOverride
              ? "The organizer selected this option manually. This is not a group-consensus result."
              : "Based on availability and budget fit, PlanCloser selected the strongest eligible option. Individual budgets remain private."}
          </p>
          {isOrganizerOverride ? (
            <div className="metric-row">
              <div>
                <b className="font-mono-num">{total}</b>
                <span>{ar ? "الردود" : "Responses"}</span>
              </div>
            </div>
          ) : (
            <div className="metric-row">
              <div>
                <b className="font-mono-num">{total}</b>
                <span>{ar ? "الردود" : "Responses"}</span>
              </div>
              <div>
                <b className="font-mono-num">
                  {total ? Math.round((availabilityCount / total) * 100) : 0}%
                </b>
                <span>{ar ? "أفضل توافق" : "Best match"}</span>
              </div>
              <div>
                <b className="font-mono-num">
                  {hasBudgetAggregate
                    ? `${Math.round(((winnerResult?.budget_compatible_count ?? 0) / total) * 100)}%`
                    : ar
                      ? "خاص"
                      : "Private"}
                </b>
                <span>{ar ? "ضمن الميزانية" : "In budget"}</span>
              </div>
            </div>
          )}
        </div>
        <div className="confirmed-card">
          <Pill green>{isOrganizerOverride ? (ar ? "اختيار المنظّم" : "Organizer override") : (ar ? "مؤكدة" : "Confirmed")}</Pill>
          <div className="confirmed-title">
            <div>
              <h3>{winningOption.label}</h3>
              <span>
                {winningOption.date} · {winningOption.time} ·{" "}
                <bdi className="font-mono-num" dir="ltr">
                  {formatMoney(winningOption.cost, data.currency)}
                </bdi>{" "}
                · <span className="font-mono-num">{total}</span> {ar ? "ردود" : "responses"}
              </span>
            </div>
            <div className="photo plan-neutral" />
          </div>
          <div className="why">
            <Sparkles size={17} />
            <span>
              <b>{isOrganizerOverride ? "Manually selected by the organizer" : "Selected by PlanCloser’s decision rules"}</b>
              <small>{isOrganizerOverride ? "This override is recorded in plan history and is not represented as group consensus." : "The deterministic availability-and-budget rules were applied while individual budget signals stayed private."}</small>
            </span>
          </div>
          <div className="card-actions">
            <button
              type="button"
              className="primary"
              onClick={() =>
                downloadRemoteIcs(publicToken, data.title, {
                  id: winner.id || publicToken,
                  location: winningOption.location,
                  description: `${data.title} (${formatMoney(winningOption.cost, data.currency)})`,
                  startsAt: winner.starts_at,
                  confirmationUrl: window.location.href,
                  ar,
                })
              }
            >
              <Download size={14} /> {ar ? "أضف للتقويم" : "Add to calendar"}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                copyText(details, ar ? "تم نسخ تفاصيل الخطة" : "Plan details copied")
              }
            >
              <Copy size={14} /> {ar ? "نسخ التفاصيل" : "Copy details"}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => shareToChat(details, winningOption.label, ar)}
            >
              <Share2 size={14} /> {ar ? "مشاركة في الدردشة" : "Share to chat"}
            </button>
          </div>
          <h4 className="other-title">{ar ? "الخيارات الأخرى" : "Other options"}</h4>
          {(data.finalization?.results ?? [])
            .filter((r: any) => r.option_id !== winner.id)
            .map((r: any) => {
              const o = data.options.find((x: any) => x.id === r.option_id);
              const optionTitle = o?.place_name || (o ? `${formatDate(o.starts_at)} · ${formatTime(o.starts_at)}` : ar ? "خيار بديل" : "Alternative option");
              return (
                <div className="rejected runner-up-item" key={r.option_id}>
                  <div className="photo plan-neutral" />
                  <span className="runner-up-copy">
                    <b>{optionTitle}</b>
                    {o?.place_name && (
                      <small>
                        {formatDate(o.starts_at)} · {formatTime(o.starts_at)}
                      </small>
                    )}
                    <small>
                      {isOrganizerOverride
                        ? ar
                          ? "لم يقع عليه اختيار المنظّم."
                          : "Not selected by the organizer."
                        : Number.isFinite(r.fit_count)
                          ? ar
                            ? `${r.fit_count} أشخاص مناسب لهم ضمن الميزانية`
                            : `${r.fit_count} people could attend within budget`
                          : ar
                            ? `${r.availability_count ?? 0} أشخاص متاحون`
                            : `${r.availability_count ?? 0} people were available`}
                    </small>
                  </span>
                  <strong className="runner-up-score font-mono-num">
                    {isOrganizerOverride
                      ? "—"
                      : Number.isFinite(r.fit_count) && total
                        ? `${Math.round((r.fit_count / total) * 100)}%`
                        : ar
                          ? "خاص"
                          : "Private"}
                  </strong>
                </div>
              );
            })}
          {hostPlanId && (
            <section className="confirmed-host-panel" aria-labelledby="confirmed-host-heading">
              <div className="confirmed-host-head">
                <strong id="confirmed-host-heading">
                  {ar ? "أدوات المنظّم" : "Host controls"}
                </strong>
                <button
                  type="button"
                  className="secondary"
                  disabled={hostBusy}
                  onClick={hostReopenVoting}
                >
                  {ar ? "إعادة فتح التصويت (+٢٤ ساعة)" : "Reopen voting (+24h)"}
                </button>
              </div>
              {(data.options ?? []).filter((o: any) => o.id !== winner.id).length > 0 && (
                <div className="confirmed-host-override">
                  <select
                    aria-label={ar ? "اختر خياراً بديلاً" : "Select runner-up option"}
                    value={overrideOptionId}
                    onChange={(event) => setOverrideOptionId(event.target.value)}
                  >
                    <option value="">
                      {ar ? "اختر خياراً بديلاً لتأكيده" : "Select a runner-up to confirm"}
                    </option>
                    {(data.options ?? [])
                      .filter((o: any) => o.id !== winner.id)
                      .map((o: any) => (
                        <option key={o.id} value={o.id}>
                          {o.place_name || `${formatDate(o.starts_at)} · ${formatTime(o.starts_at)}`}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    className="secondary"
                    disabled={hostBusy || !overrideOptionId}
                    onClick={hostSelectRunnerUp}
                  >
                    {ar ? "تأكيد الخيار المختار" : "Confirm runner-up"}
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      </main>
    </>
  );
}

function RealGuestFlow({
  publicToken,
  onConfirmed,
}: {
  publicToken: string;
  onConfirmed: (token: string) => void;
}) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const errorRef = useRef<HTMLParagraphElement>(null);
  const [plan, setPlan] = useState<any>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [selected, setSelected] = useState<Record<string, "yes" | "maybe" | "no">>({});
  const [name, setName] = useState("");
  const [budget, setBudget] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [showNote, setShowNote] = useState(false);
  const [saved, setSaved] = useState(false);
  const [hasResponse, setHasResponse] = useState(false);
  const [recoveryUnavailable, setRecoveryUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const client = requireSupabase();
        const { data, error: rpcError } = await client.rpc("get_public_plan", {
          p_public_token: publicToken,
        });
        if (rpcError) throw rpcError;
        if (!data) throw new Error("This invitation is unavailable.");
        const options = await hydratePlaceOptions(data.options ?? [], (name, args) => client.functions.invoke(name, args));
        const hydratedPlan = { ...data, options };
        if (active) {
          setPlan(hydratedPlan);
          const initial: Record<string, "yes" | "maybe" | "no"> = {};
          setSelected(initial);
          const editToken = localStorage.getItem(`plancloser:edit:${publicToken}`) ?? sessionStorage.getItem(`plancloser:edit:${publicToken}`) ?? "";
          if (editToken) {
            localStorage.setItem(`plancloser:edit:${publicToken}`, editToken);
            setHasResponse(true);
            try {
              const previous = await guestResponse("load", { p_public_token: publicToken, p_edit_token: editToken });
              if (active && previous?.response) {
                setName(previous.response.guest_name ?? "");
                // Budget remains server-only; a returning guest re-enters it before updating.
                setBudget(null);
                setNote(previous.response.note ?? "");
                setSelected({ ...initial, ...(previous.response.availability ?? {}) });
                setHasResponse(true);
                setRecoveryUnavailable(false);
              }
            } catch (restoreError) {
              const invalidEditToken = restoreError instanceof Error && restoreError.message === "Invitation or edit link is invalid.";
              if (invalidEditToken) {
                localStorage.removeItem(`plancloser:edit:${publicToken}`);
                sessionStorage.removeItem(`plancloser:edit:${publicToken}`);
                setHasResponse(false);
              } else {
                setRecoveryUnavailable(true);
                setError("We couldn’t restore your saved response. Refresh this page before submitting changes.");
              }
            }
          }
        }
      } catch (e) {
        if (active)
          setLoadError(
            e instanceof Error ? e.message : "This invitation is unavailable.",
          );
      }
    })();
    return () => {
      active = false;
    };
  }, [publicToken]);
  const guestOptions =
    plan?.options?.map((o: any) => ({
      id: o.id,
      name: o.place_name || "",
      date: formatDate(o.starts_at),
      time: formatTime(o.starts_at),
      location: o.location || plan.location || "",
      cost: o.estimated_cost_minor / 100,
    })) ?? [];
  const budgetChoices = (() => {
    const optionCosts: number[] = guestOptions.map(
      (option: { cost: number }) => option.cost,
    );
    const costs = Array.from(
      new Set<number>(
        optionCosts.filter((cost) => Number.isFinite(cost) && cost >= 0),
      ),
    ).sort((a, b) => a - b);
    const maximum = costs[costs.length - 1] ?? 50;
    for (const multiplier of [1.25, 1.5, 2]) {
      costs.push(Math.max(1, Math.ceil(maximum * multiplier)));
    }
    return Array.from(new Set(costs)).slice(0, 4);
  })();
  async function save() {
    setBusy(true);
    setError("");
    try {
      if (!name.trim()) throw new Error(ar ? "أدخل اسمك." : "Enter your name.");
      if (budget === null || !Number.isFinite(budget) || budget < 0 || budget > 1000000) throw new Error(ar ? "أدخل ميزانية من ٠ إلى ١٬٠٠٠٬٠٠٠." : "Enter a private budget between 0 and 1,000,000.");
      if (guestOptions.some((option: { id: string }) => !selected[option.id])) throw new Error(ar ? "أجب عن كل خيار: نعم أو عند الحاجة أو لا." : "Answer every option: Yes, If needed, or No.");
      const editToken = localStorage.getItem(`plancloser:edit:${publicToken}`) ?? secureToken();
      const responsePayload = {
        p_public_token: publicToken,
        p_edit_token: editToken,
        p_guest_name: name.trim().replace(/\s+/g, " "),
        p_budget_max_minor: Math.round((budget ?? 0) * 100),
        p_availability: selected,
        p_guest_note: note.trim() || null,
      };
      // Persist this credential before the first request so a lost response can
      // safely retry with the same idempotency key and edit identity.
      localStorage.setItem(`plancloser:edit:${publicToken}`, editToken);
      if (hasResponse) {
        await guestResponse("edit", responsePayload);
      } else {
        const submissionKey = localStorage.getItem(`plancloser:submission:${publicToken}`) ?? secureToken();
        localStorage.setItem(`plancloser:submission:${publicToken}`, submissionKey);
        await guestResponse("submit", { ...responsePayload, p_submission_key: submissionKey });
      }
      localStorage.setItem(`plancloser:edit:${publicToken}`, editToken);
      localStorage.setItem(`plancloser:saved:${publicToken}`, "1");
      setHasResponse(true);
      setSaved(true);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to save your response.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (loadError)
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <Pill>Invitation unavailable</Pill>
          <h1>{ar ? "تعذّر فتح هذه الخطة." : "We couldn’t open this plan."}</h1>
          <p className="muted">
            The link may be invalid, closed, or temporarily unavailable.
          </p>
          <button className="secondary" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </main>
    );
  if (!plan)
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <Pill>Loading plan</Pill>
          <h1>{ar ? "جارٍ فتح الدعوة…" : "Opening your invite…"}</h1>
        </div>
      </main>
    );
  if (plan.status !== "OPEN")
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <Pill green={plan.status === "CONFIRMED"}>
            {plan.status === "CONFIRMED"
              ? "Voting closed"
              : "Voting unavailable"}
          </Pill>
          <h1>{ar ? (plan.status === "CONFIRMED" ? "تم تأكيد هذه الخطة." : "أُغلق التصويت.") : (plan.status === "CONFIRMED" ? "This plan is confirmed." : "Voting is closed.")}</h1>
          <p className="muted">
            {plan.status === "CONFIRMED"
              ? "Voting closed and this plan was confirmed. Responses can no longer be changed."
              : plan.status === "NO_CONSENSUS"
                ? "Voting closed without a suitable option. The host can review the responses."
              : plan.status === "CANCELLED"
                ? "The host cancelled this plan. Responses can no longer be changed."
                : "Voting closed without a confirmed plan. Responses can no longer be changed."}
          </p>
          {plan.status === "CONFIRMED" && (
            <button
              className="primary full"
              onClick={() => onConfirmed(publicToken)}
            >
              Open confirmed plan <ArrowRight size={16} />
            </button>
          )}
        </div>
      </main>
    );
  if (saved)
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <div className="success-icon">
            <Check />
          </div>
          <Pill green>Response saved</Pill>
          <h1>{ar ? "تم حفظ ردك." : "You’re all set."}</h1>
          <p>
            {ar ? "حُفظ ردك. يرى المنظّم إجاباتك وملاحظتك وتبقى ميزانيتك مخفية. عُد إلى الرابط بعد إغلاق التصويت للاطلاع على النتيجة." : "Your response is saved. The organizer can see your answers and note; your budget stays hidden. Return to this link to check the result when voting closes."}
          </p>
          <div className="response-success-actions">
            <button className="primary full" onClick={() => go("/")}>
              <House size={16} /> Go to PlanCloser home
            </button>
            <button className="secondary full" onClick={() => setSaved(false)}>
              Edit response
            </button>
          </div>
        </div>
      </main>
    );
  return (
    <main className="guest-shell">
      <div className="guest-card">
        <Pill>Guest voting</Pill>
        <h1>{plan.title}</h1>
        <p className="muted">
          {plan.description ||
            "Help the host find a time that works for everyone."}
        </p>
        {hasResponse && !saved && (
          <p className="edit-safety-note" role="status">
            Your previous response was securely recognized on this device. You can update it while voting is open.
          </p>
        )}
        <div className="guest-section">
          <label>
            Your name
            <input
              aria-invalid={Boolean(error && !name.trim()) || undefined}
              aria-describedby={error && !name.trim() ? "guest-error" : undefined}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Maya Chen"
              maxLength={120}
              autoComplete="name"
            />
          </label>
        </div>
        <div className="guest-section">
          <h2 id="availability-question">{ar ? "ما الخيارات التي تناسبك؟" : "Which options work for you?"}</h2>
          <p className="field-hint">{hasResponse ? (ar ? "إجاباتك المحفوظة محددة. يمكنك تغييرها قبل إغلاق التصويت." : "Your saved answers are selected. You can change them before voting closes.") : (ar ? "اختر إجابة لكل خيار. لا توجد إجابات محددة مسبقاً." : "Choose an answer for each option. Nothing is selected in advance.")}</p>
          <div className="vote-option-list" role="group" aria-labelledby="availability-question" aria-describedby={error ? "guest-error" : undefined} aria-invalid={Boolean(error && guestOptions.some((option: { id: string }) => !selected[option.id])) || undefined}>
          {guestOptions.map((o: any) => {
            const metaParts = [o.name ? o.date : null, o.time, o.location || null].filter(Boolean);
            return (
              <div className="vote-option vote-option-vertical" key={o.id}>
                <div className="vote-option-head">
                  <div className="vote-option-info">
                    <b>{o.name || o.date}</b>
                    <small>{metaParts.join(" · ")}</small>
                  </div>
                  <span className="option-price-tag">
                    {o.cost === 0 ? (ar ? "مجاني" : "Free") : `~${formatMoney(o.cost, plan.currency)}`}
                  </span>
                </div>
                <div className="availability-choice availability-choice-row" role="group" aria-label={`Availability for ${o.name || o.date} ${o.time}`}>
                  {(["yes", "maybe", "no"] as const).map((choice) => (
                    <button key={choice} type="button" className={selected[o.id] === choice ? "chosen" : ""} aria-pressed={selected[o.id] === choice} onClick={() => setSelected((s) => ({ ...s, [o.id]: choice }))}>
                      {ar ? (choice === "yes" ? "نعم" : choice === "maybe" ? "عند الحاجة" : "لا") : (choice === "yes" ? "Yes" : choice === "maybe" ? "If needed" : "No")}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          </div>
        </div>
        <div className="guest-section guest-note-section">
          {showNote || note.trim() ? (
            <label>
              {ar ? "ملاحظة للمنظم" : "Note for the organizer"} <small>{ar ? "اختياري" : "Optional"}</small>
              <input
                type="text"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={500}
                placeholder={ar ? "مثال: سأصل متأخراً قليلاً" : "e.g. Arriving a little later (only organizer sees this)"}
              />
            </label>
          ) : (
            <button
              type="button"
              className="guest-note-toggle"
              onClick={() => setShowNote(true)}
            >
              {ar ? "+ إضافة ملاحظة للمنظم" : "+ Add a note for the organizer"}
            </button>
          )}
        </div>
        <div className="guest-section guest-budget-card">
          <h2>{ar ? "ما ميزانيتك للفرد؟" : "What’s your budget per person?"}</h2>
          {hasResponse && budget === null && <p className="field-hint">Re-enter your private budget to update your response.</p>}
          <div
            className="budget-row"
            role="group"
            aria-label="Suggested budget amounts"
          >
            {budgetChoices.map((n) => (
              <button
                key={n}
                type="button"
                className={n === budget ? "chosen" : ""}
                aria-pressed={n === budget}
                onClick={() => setBudget(n)}
              >
                {formatMoney(n, plan.currency)}
              </button>
            ))}
          </div>
          <label className="custom-budget">
            Or enter an exact amount ({plan.currency})
            <input
              type="number"
              min="0"
              max="1000000"
              step="0.01"
              aria-invalid={Boolean(error && (budget === null || !Number.isFinite(budget) || budget < 0 || budget > 1000000)) || undefined}
              aria-describedby={error ? "guest-error" : undefined}
              value={budget ?? ""}
              onChange={(event) =>
                setBudget(
                  event.target.value === "" ? null : Number(event.target.value),
                )
              }
              inputMode="decimal"
            />
          </label>
        </div>
        <p className="guest-privacy-strip">
          <LockKeyhole size={14} aria-hidden="true" />
          <span>
            {ar
              ? "ميزانيتك خاصة ومخفية عن المنظم والضيوف. "
              : "Your budget stays private — hidden from the host and group. "}
            <a href="/privacy" target="_blank" rel="noreferrer">
              {ar ? "كيف تُستخدم بياناتك ↗" : "How your data is used ↗"}
            </a>
          </span>
        </p>
        {error && (
          <p id="guest-error" ref={errorRef} tabIndex={-1} role="alert" className="form-error">
            {error}
          </p>
        )}
        <button
          className="primary full"
          disabled={
            busy ||
            recoveryUnavailable
          }
          onClick={save}
        >
          {ar ? (busy ? "جارٍ الحفظ…" : hasResponse ? "تحديث الرد المحفوظ" : "إرسال الرد") : (busy ? "Saving…" : hasResponse ? "Replace saved response" : "Submit response")}{" "}
          {!busy && <ArrowRight size={16} />}
        </button>
        <p className="deadline">
          Voting closes {new Date(plan.closes_at).toLocaleString()}
        </p>
      </div>
    </main>
  );
}

function RealConfirmedGuard({ publicToken }: { publicToken: string }) {
  const [state, setState] = useState<"loading" | "ready" | "missing">(
    "loading",
  );
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const client = requireSupabase();
        const { data, error } = await client.rpc("get_confirmed_plan", {
          p_public_token: publicToken,
        });
        if (error || !data) {
          if (active) setState("missing");
        } else if (active) setState("ready");
      } catch {
        if (active) setState("missing");
      }
    })();
    return () => {
      active = false;
    };
  }, [publicToken]);
  if (state === "missing")
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <Pill>Plan unavailable</Pill>
          <h2>This plan is not confirmed yet.</h2>
          <p className="muted">
            The link may be invalid, closed, or still collecting responses.
          </p>
        </div>
      </main>
    );
  if (state === "loading")
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <Pill>Loading plan</Pill>
          <h2>Loading confirmed plan…</h2>
        </div>
      </main>
    );
  return <RealConfirmed publicToken={publicToken} />;
}

function Footer() {
  const { language } = useLanguage();
  const ar = language === "ar";
  return (
    <footer className="site-footer">
      <div className="footer-intro">
        <div className="brand">
          <BrandMark /> PlanCloser
        </div>
        <p>
          {ar ? "أداة تخطيط مركزة تحول تردد دردشة المجموعة إلى خطة مؤكدة واحدة." : "A focused planning tool built to turn group-chat maybes into one confirmed plan."}
        </p>
        <div className="footer-intro-links">
          <a className="footer-contact" href="mailto:plancloserofficial@gmail.com">
            {ar ? "تواصل معنا" : "Get in touch"} <ArrowRight size={15} />
          </a>
          <a
            className="footer-instagram"
            href="https://instagram.com/plancloserofficial"
            target="_blank"
            rel="noopener noreferrer"
          >
            <InstagramIcon size={16} />
            <bdi dir="ltr">@plancloserofficial</bdi>
          </a>
        </div>
      </div>
      <div className="footer-column">
        <strong>{ar ? "المنتج" : "Product"}</strong>
        <a href="/how-it-works">{ar ? "كيف يعمل" : "How it works"}</a>
        <a href="/features">{ar ? "المزايا" : "Features"}</a>
        <a href="/blog">{ar ? "المدونة" : "Blog"}</a>
        <a href="/demo">{ar ? "تجربة" : "Demo"}</a>
      </div>
      <div className="footer-column footer-company">
        <strong>{ar ? "منتج مستقل" : "Made independently"}</strong>
        <div className="footer-company-card">
          <span className="footer-team-mark">
            <UsersThree size={20} weight="duotone" />
          </span>
          <span>
            <b>{ar ? "فريق PlanCloser" : "PlanCloser team"}</b>
            <small>{ar ? "نركز على قرارات أوضح للمجموعات." : "Focused on clearer group decisions."}</small>
          </span>
        </div>
        <a className="footer-email" href="mailto:plancloserofficial@gmail.com">
          {ar ? "راسل الفريق" : "Email the team"} <ArrowRight size={13} />
        </a>
      </div>
      <div className="footer-column footer-trust">
        <strong>{ar ? "الثقة" : "Trust"}</strong>
        <a href="/trust">{ar ? "مركز الثقة" : "Trust center"}</a>
        <a href="/privacy">{ar ? "الخصوصية" : "Privacy"}</a>
        <a href="/terms">{ar ? "الشروط" : "Terms"}</a>
        <span className="footer-privacy-note">
          <ShieldCheck size={16} weight="duotone" />
          {ar ? "تبقى الميزانيات الخاصة سرية" : "Private budgets stay private"}
        </span>
      </div>
      <div className="footer-bottom">
        <span>© 2026 PlanCloser</span>
        <span>{ar ? "خطط واضحة دون فوضى دردشة المجموعة" : "Clear plans, without the group-chat drag"}</span>
      </div>
    </footer>
  );
}
function PublicCta({
  title,
  description,
  ar,
}: {
  title: string;
  description: string;
  ar: boolean;
}) {
  return (
    <section className="info-page-cta" aria-labelledby="public-cta-title">
      <div className="info-page-cta-copy">
        <Pill>{ar ? "شاهدها عملياً" : "See it in action"}</Pill>
        <h2 id="public-cta-title">{title}</h2>
        <p>{description}</p>
      </div>
      <div className="info-page-cta-actions">
        <a className="secondary" href="/demo">
          {ar ? "جرّب العرض" : "Try the demo"} <ChevronRight size={15} />
        </a>
        <a className="primary" href="/create">
          {ar ? "أنشئ خطة" : "Start a plan"} <ArrowRight size={15} />
        </a>
      </div>
    </section>
  );
}
type InfoCopy = { en: string; ar: string };
type GuideStep = { title: InfoCopy; summary: InfoCopy; detail: InfoCopy; boundary: InfoCopy };

const GUIDE_STEPS: GuideStep[] = [
  { title: { en: "Set the plan", ar: "أنشئ الخطة" }, summary: { en: "Give everyone the same starting point.", ar: "امنح الجميع نقطة بداية واضحة." }, detail: { en: "Name the outing, add the key details, and choose when voting closes. Guests see one clear invitation instead of a long chat history.", ar: "اكتب اسم المناسبة وأضف تفاصيلها وحدد موعد إغلاق التصويت. سيرى الضيوف دعوة واضحة بدلاً من الرجوع إلى محادثة طويلة." }, boundary: { en: "You can publish without creating an organizer account.", ar: "يمكنك النشر دون إنشاء حساب منظم." } },
  { title: { en: "Build a shortlist", ar: "أضف الخيارات" }, summary: { en: "Compare a few realistic choices.", ar: "قارن بين خيارات واقعية قليلة." }, detail: { en: "Add two to five times or places. Keep each option specific enough that guests can tell whether it works for them.", ar: "أضف من خيارين إلى خمسة أوقات أو أماكن. اجعل كل خيار واضحاً بما يكفي ليقرر الضيوف إن كان مناسباً لهم." }, boundary: { en: "Prices are estimates, not a quote or a promise of affordability.", ar: "الأسعار تقديرية وليست عرضاً ملزماً أو ضماناً للقدرة على الدفع." } },
  { title: { en: "Share one link", ar: "شارك رابطاً واحداً" }, summary: { en: "Bring the whole group into the same flow.", ar: "اجمع المجموعة في مسار واحد." }, detail: { en: "Send the guest link in WhatsApp or another chat. Reminders can use the real participation count, so you do not have to guess who has replied.", ar: "أرسل رابط الضيوف عبر واتساب أو أي دردشة. ويمكن أن يستند التذكير إلى عدد الردود الفعلي بدلاً من تخمين من أجاب." }, boundary: { en: "The guest link is separate from organizer controls.", ar: "رابط الضيوف منفصل عن صلاحيات المنظم." } },
  { title: { en: "Guests respond", ar: "يرد الضيوف" }, summary: { en: "Collect clear answers without sign-up.", ar: "اجمع إجابات واضحة دون تسجيل." }, detail: { en: "Guests choose Yes, Maybe, or No for each option and can add a short note. They can return in the same browser to restore and edit their response while voting is open.", ar: "يختار الضيوف نعم أو ربما أو لا لكل خيار، ويمكنهم إضافة ملاحظة قصيرة. ويستطيعون العودة من المتصفح نفسه لاستعادة ردهم وتعديله أثناء فتح التصويت." }, boundary: { en: "Guests do not need an account to vote.", ar: "لا يحتاج الضيوف إلى حساب للتصويت." } },
  { title: { en: "Check fit privately", ar: "احسب التوافق بخصوصية" }, summary: { en: "Availability and comfort both matter.", ar: "التوافر والراحة كلاهما مهم." }, detail: { en: "The decision checks responses against the option time and estimated cost. Individual budget amounts stay private, and a high score cannot turn a No into a Yes.", ar: "يفحص القرار الردود وفق وقت الخيار وتكلفته التقديرية. تبقى ميزانية كل شخص خاصة، ولا يمكن للنتيجة المرتفعة تحويل إجابة لا إلى نعم." }, boundary: { en: "A No remains unavailable for that option.", ar: "تعني إجابة لا عدم التوافر لذلك الخيار." } },
  { title: { en: "See the recommendation", ar: "اطّلع على التوصية" }, summary: { en: "Follow a consistent, explainable rule.", ar: "اتبع قاعدة متسقة وواضحة." }, detail: { en: "Yes counts more strongly than If needed. No means unavailable. An answer only helps an option when the private budget covers its estimated cost. Consistent tie-breakers settle equal scores.", ar: "تسهم نعم أكثر من عند الحاجة. وتعني لا عدم التوافر. ولا يدعم الرد خياراً إلا إذا غطت الميزانية الخاصة تكلفته التقديرية. وتحسم قواعد ثابتة النتائج المتعادلة." }, boundary: { en: "A recommendation is not a claim of unanimous agreement.", ar: "التوصية لا تعني إجماع الجميع." } },
  { title: { en: "Confirm and share", ar: "أكّد الخطة وشاركها" }, summary: { en: "Give everyone one answer to act on.", ar: "امنح الجميع إجابة واحدة قابلة للتنفيذ." }, detail: { en: "The organizer can close voting, reopen it for another day, or record a clearly labeled override. Guests can tell whether the result came from the rules or the host.", ar: "يمكن للمنظم إغلاق التصويت أو فتحه ليوم إضافي أو تسجيل اختيار يدوي بوسم واضح. ويعرف الضيوف إن كانت النتيجة من قواعد القرار أم من اختيار المنظم." }, boundary: { en: "An override is labeled separately from group consensus.", ar: "يُوسم اختيار المنظم منفصلاً عن توافق المجموعة." } },
];

function HowItWorksExplorer({ ar }: { ar: boolean }) {
  const [active, setActive] = useState(0);
  const step = GUIDE_STEPS[active]!;
  const text = (copy: InfoCopy) => copy[ar ? "ar" : "en"];
  return (
    <section className="process-explorer" aria-labelledby="process-explorer-title">
      <div className="explorer-heading"><div><Pill>{ar ? "استكشف المسار" : "Explore the flow"}</Pill><h2 id="process-explorer-title">{ar ? "من الرسالة الأولى إلى قرار واضح" : "From the first message to a clear decision"}</h2></div><span className="explorer-count" aria-live="polite">{ar ? "الخطوة " + (active + 1) + " من " + GUIDE_STEPS.length : "Step " + String(active + 1).padStart(2, "0") + " of " + GUIDE_STEPS.length}</span></div>
      <div className="process-explorer-layout">
        <div className="process-step-list" role="group" aria-label={ar ? "اختر خطوة" : "Choose a step"}>{GUIDE_STEPS.map((item, index) => <button type="button" key={item.title.en} aria-pressed={active === index} className={active === index ? "process-step-button is-active" : "process-step-button"} onClick={() => setActive(index)}><span>{String(index + 1).padStart(2, "0")}</span><strong>{text(item.title)}</strong><small>{text(item.summary)}</small></button>)}</div>
        <article className="process-step-detail" aria-live="polite" aria-atomic="true"><span className="process-detail-kicker">{ar ? "ما الذي يحدث؟" : "WHAT HAPPENS"}</span><h3>{text(step.title)}</h3><p>{text(step.detail)}</p><div className="process-private-note"><ShieldCheck size={19} aria-hidden="true" /><span><strong>{ar ? "حد واضح" : "A useful boundary"}</strong><small>{text(step.boundary)}</small></span></div><div className="process-progress" role="progressbar" aria-label={ar ? "تقدم الخطوات" : "Process progress"} aria-valuemin={1} aria-valuemax={GUIDE_STEPS.length} aria-valuenow={active + 1}><span style={{ width: ((active + 1) / GUIDE_STEPS.length * 100) + "%" }} /></div><div className="process-step-controls"><button type="button" className="secondary" onClick={() => setActive((current) => (current + GUIDE_STEPS.length - 1) % GUIDE_STEPS.length)}>{ar ? "السابق" : "Previous"}</button><button type="button" className="primary" onClick={() => setActive((current) => (current + 1) % GUIDE_STEPS.length)}>{ar ? "الخطوة التالية" : "Next step"}<ArrowRight size={16} aria-hidden="true" /></button></div></article>
      </div>
    </section>
  );
}

type FeatureItem = { title: InfoCopy; summary: InfoCopy; detail: InfoCopy; note: InfoCopy };
type FeatureGroup = { id: string; title: InfoCopy; subtitle: InfoCopy; items: FeatureItem[] };
const FEATURE_GROUPS: FeatureGroup[] = [
  { id: "guests", title: { en: "For guests", ar: "للضيوف" }, subtitle: { en: "A quick, low-friction response.", ar: "رد سريع وبخطوات بسيطة." }, items: [
    { title: { en: "Vote without an account", ar: "صوّت دون حساب" }, summary: { en: "Open a link and answer.", ar: "افتح الرابط وأجب." }, detail: { en: "Guests can respond from a shared link without creating an account or installing an app. They choose Yes, Maybe, or No for each option.", ar: "يستطيع الضيوف الرد من رابط مشترك دون إنشاء حساب أو تثبيت تطبيق. ويختارون نعم أو ربما أو لا لكل خيار." }, note: { en: "The organizer owns the plan; guests receive voting access.", ar: "يملك المنظم الخطة؛ ويحصل الضيوف على صلاحية التصويت." } },
    { title: { en: "Return and edit", ar: "عُد وعدّل ردك" }, summary: { en: "Update a response while voting is open.", ar: "حدّث ردك ما دام التصويت مفتوحاً." }, detail: { en: "A browser-associated recovery token helps a returning guest restore and edit a saved response before the plan closes.", ar: "يساعد رمز الاستعادة المرتبط بالمتصفح الضيف العائد على استرجاع رده وتعديله قبل إغلاق الخطة." }, note: { en: "Guest names are labels, not proof of identity.", ar: "أسماء الضيوف للتعريف فقط وليست إثباتاً للهوية." } },
    { title: { en: "Respond on mobile", ar: "أجب من الهاتف" }, summary: { en: "A focused flow for small screens.", ar: "مسار واضح للشاشات الصغيرة." }, detail: { en: "Plan details, option choices, and private budget input stay together, so guests can answer without navigating a dashboard.", ar: "تجتمع تفاصيل الخطة والخيارات والميزانية الخاصة في صفحة واحدة، ليجيب الضيف دون التنقل في لوحة تحكم." }, note: { en: "No app download is needed.", ar: "لا حاجة إلى تنزيل تطبيق." } },
  ] },
  { id: "decisions", title: { en: "Fair decisions", ar: "قرارات أوضح" }, subtitle: { en: "Use the same rules for every option.", ar: "طبّق القواعد نفسها على كل خيار." }, items: [
    { title: { en: "Three clear answers", ar: "ثلاث إجابات واضحة" }, summary: { en: "Yes, Maybe, or No.", ar: "نعم أو ربما أو لا." }, detail: { en: "Maybe stays distinct from a firm Yes. A No remains unavailable even when another option scores well.", ar: "تبقى ربما مختلفة عن نعم الواضحة. وتظل لا تعني عدم التوافر حتى لو حقق خيار آخر نتيجة مرتفعة." }, note: { en: "Yes counts more strongly than If needed; No means unavailable.", ar: "تسهم نعم أكثر من عند الحاجة؛ وتعني لا عدم التوافر." } },
    { title: { en: "Private budgets", ar: "ميزانيات خاصة" }, summary: { en: "Share comfort, not a public number.", ar: "شارك حد الراحة دون إعلان الرقم." }, detail: { en: "Each guest enters a personal per-person limit. The application uses it to check affordability without showing the amount to the organizer or group.", ar: "يدخل كل ضيف حداً شخصياً للفرد. ويستخدمه التطبيق لفحص القدرة على الدفع دون عرض المبلغ على المنظم أو المجموعة." }, note: { en: "Prices are estimates and can change.", ar: "الأسعار تقديرية وقد تتغير." } },
    { title: { en: "Explainable results", ar: "نتائج قابلة للتفسير" }, summary: { en: "Follow one deterministic order.", ar: "اتبع ترتيباً حتمياً واحداً." }, detail: { en: "Ties follow the eligible-Yes count, budget coverage, lower cost, and original option order. No eligible support means No Consensus.", ar: "يُكسر التعادل وفق عدد نعم المؤهلة ثم تغطية الميزانية والتكلفة الأقل وترتيب الخيار. وغياب الدعم المؤهل يعني عدم وجود توافق." }, note: { en: "An organizer override is labeled separately.", ar: "يُوسم اختيار المنظم منفصلاً." } },
  ] },
  { id: "organizers", title: { en: "For organizers", ar: "للمنظمين" }, subtitle: { en: "Keep the plan moving with clear controls.", ar: "حرّك الخطة بأدوات واضحة." }, items: [
    { title: { en: "Two to five options", ar: "من خيارين إلى خمسة" }, summary: { en: "Keep the choice focused.", ar: "أبقِ الاختيار مركزاً." }, detail: { en: "Offer a small shortlist of times or places. Estimated cost and location details help guests compare before they respond.", ar: "اعرض قائمة قصيرة من الأوقات أو الأماكن. تساعد التكلفة التقديرية وتفاصيل الموقع الضيوف على المقارنة قبل الرد." }, note: { en: "Every guest compares the same options.", ar: "يقارن كل الضيوف الخيارات نفسها." } },
    { title: { en: "Close, reopen, or override", ar: "أغلق أو أعد الفتح أو اختر يدوياً" }, summary: { en: "Choose the right next step.", ar: "اختر الخطوة المناسبة." }, detail: { en: "Organizers can close early, reopen voting for 24 hours, or force-confirm a valid option. Reopened and overridden decisions are recorded and labeled.", ar: "يمكن للمنظم الإغلاق مبكراً أو إعادة فتح التصويت لمدة ٢٤ ساعة أو تأكيد خيار صالح يدوياً. وتُسجل قرارات إعادة الفتح والاختيار اليدوي وتوسم بوضوح." }, note: { en: "Only the authenticated plan owner can use these controls.", ar: "لا يستخدم هذه الأدوات إلا مالك الخطة المصادق عليه." } },
    { title: { en: "Share and save the result", ar: "شارك النتيجة واحفظها" }, summary: { en: "Move from decision to action.", ar: "انتقل من القرار إلى التنفيذ." }, detail: { en: "Share the guest link, send a participation-based reminder, view the final plan, and export it to a calendar.", ar: "شارك رابط الضيوف وأرسل تذكيراً يستند إلى المشاركة الفعلية واطّلع على الخطة النهائية وأضفها إلى التقويم." }, note: { en: "The public result does not expose individual budgets or private notes.", ar: "لا تكشف النتيجة العامة الميزانيات الفردية أو الملاحظات الخاصة." } },
  ] },
];

function FeatureExplorer({ ar }: { ar: boolean }) {
  const [groupIndex, setGroupIndex] = useState(0);
  const [itemIndex, setItemIndex] = useState(0);
  const group = FEATURE_GROUPS[groupIndex]!;
  const item = group.items[itemIndex] ?? group.items[0]!;
  const text = (copy: InfoCopy) => copy[ar ? "ar" : "en"];
  return (
    <section className="feature-explorer" aria-labelledby="feature-explorer-title">
      <div className="explorer-heading"><div><Pill>{ar ? "استكشف الأدوات" : "Explore the toolkit"}</Pill><h2 id="feature-explorer-title">{ar ? "اختر ما تريد معرفته" : "See what each part does"}</h2></div><span className="explorer-count">{ar ? "٩ مزايا عملية" : "9 practical features"}</span></div>
      <div className="feature-group-tabs" role="group" aria-label={ar ? "فئات المزايا" : "Feature categories"}>{FEATURE_GROUPS.map((entry, index) => <button type="button" key={entry.id} aria-pressed={groupIndex === index} className={groupIndex === index ? "is-active" : ""} onClick={() => { setGroupIndex(index); setItemIndex(0); }}><strong>{text(entry.title)}</strong><small>{text(entry.subtitle)}</small></button>)}</div>
      <div className="feature-explorer-layout">
        <div className="feature-picker" role="group" aria-label={text(group.title)}>{group.items.map((entry, index) => <button type="button" key={entry.title.en} aria-pressed={itemIndex === index} className={itemIndex === index ? "is-active" : ""} onClick={() => setItemIndex(index)}><span>{String(index + 1).padStart(2, "0")}</span><strong>{text(entry.title)}</strong><ChevronRight size={16} aria-hidden="true" /></button>)}</div>
        <article className="feature-detail-panel" aria-live="polite" aria-atomic="true"><div className="feature-detail-visual" aria-hidden="true"><div className="feature-orbit feature-orbit-one" /><div className="feature-orbit feature-orbit-two" /><span><CheckCircle size={28} weight="duotone" /></span><i>{groupIndex + 1}.{itemIndex + 1}</i></div><div className="feature-detail-copy"><span className="process-detail-kicker">{text(group.title)}</span><h3>{text(item.title)}</h3><p>{text(item.detail)}</p><div className="feature-proof"><Check size={16} aria-hidden="true" /><span>{text(item.note)}</span></div></div></article>
      </div>
    </section>
  );
}

const BLOG_POSTS = [
  { path: "/blog/why-group-plans-fall-apart", type: "coordination", time: { en: "4 min read", ar: "٤ دقائق" }, title: { en: "Why group plans stall (and how to get unstuck)", ar: "لماذا تتعطل خطط المجموعة وكيف تتجاوز ذلك" }, summary: { en: "Replace a sprawling chat with a clear question, a short list, and a deadline people can answer.", ar: "استبدل المحادثة المتشعبة بسؤال واضح وقائمة قصيرة وموعد يستطيع الجميع الرد قبله." }, takeaway: { en: "Ask for Yes / Maybe / No on each option, not a general opinion about the whole plan.", ar: "اطلب نعم أو ربما أو لا لكل خيار، لا رأياً عاماً عن الخطة كلها." } },
  { path: "/blog/how-plancloser-chooses", type: "decision", time: { en: "5 min read", ar: "٥ دقائق" }, title: { en: "How PlanCloser ranks options", ar: "كيف يرتب PlanCloser الخيارات" }, summary: { en: "How availability, private budgets, tie-breakers, and host choices shape the result.", ar: "كيف يشكل التوافر والميزانيات الخاصة وكسر التعادل واختيار المنظم النتيجة." }, takeaway: { en: "The same answers produce the same result; a No never silently becomes availability.", ar: "تنتج الإجابات نفسها النتيجة نفسها، ولا تتحول إجابة لا إلى توافر." } },
  { path: "/blog/private-budget-voting", type: "decision", time: { en: "4 min read", ar: "٤ دقائق" }, title: { en: "Private budget voting without awkwardness", ar: "تصويت الميزانية الخاصة دون إحراج" }, summary: { en: "Ask about price comfort respectfully, use estimates carefully, and keep individual numbers out of the group chat.", ar: "اسأل عن التكلفة باحترام، وتعامل مع التقديرات بحذر، وأبقِ الأرقام الفردية خارج دردشة المجموعة." }, takeaway: { en: "Ask for a comfortable maximum; don’t ask anyone to explain their number.", ar: "اسأل عن الحد المريح، ولا تطلب من أحد تبرير رقمه." } },
];

function BlogIndex({ ar }: { ar: boolean }) {
  const [filter, setFilter] = useState("all");
  const posts = BLOG_POSTS.filter((post) => filter === "all" || post.type === filter);
  const labels = ar ? { all: "كل المقالات", coordination: "تنسيق المجموعة", decision: "قرارات عادلة" } : { all: "All notes", coordination: "Group coordination", decision: "Fair decisions" };
  return (
    <section className="blog-library" aria-label={ar ? "مقالات PlanCloser" : "PlanCloser articles"}>
      <div className="blog-library-toolbar"><div><span className="process-detail-kicker">{ar ? "ملاحظات قابلة للتطبيق" : "PRACTICAL NOTES"}</span><p>{ar ? "أدلة قصيرة تساعدك في قرار المجموعة القادم." : "Short guides you can use for your next group decision."}</p></div><div className="blog-filters" role="group" aria-label={ar ? "تصفية المقالات" : "Filter articles"}>{(["all", "coordination", "decision"] as const).map((key) => <button type="button" key={key} aria-pressed={filter === key} className={filter === key ? "is-active" : ""} onClick={() => setFilter(key)}>{labels[key]}</button>)}</div></div>
      <div className="blog-card-grid" aria-live="polite">{posts.map((post, index) => <article className={index === 0 && filter === "all" ? "blog-card blog-card-featured" : "blog-card"} key={post.path}><div className="blog-card-topline"><span>{ar ? (post.type === "decision" ? "قرار" : "تنسيق") : (post.type === "decision" ? "Decision guide" : "Planning guide")}</span><small>{post.time[ar ? "ar" : "en"]}</small></div><h2>{post.title[ar ? "ar" : "en"]}</h2><p>{post.summary[ar ? "ar" : "en"]}</p><div className="blog-takeaway"><strong>{ar ? "فكرة للتجربة" : "Try this"}</strong><span>{post.takeaway[ar ? "ar" : "en"]}</span></div><a href={post.path} className="text-link">{ar ? "اقرأ الدليل" : "Read the guide"}<ArrowRight size={15} aria-hidden="true" /></a></article>)}</div>
    </section>
  );
}

function InfoPage({ kind }: { kind: "how" | "features" | "blog" }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const isHow = kind === "how";
  const isFeatures = kind === "features";
  const copy = ar
    ? { title: isHow ? "من «ما المناسب؟» إلى «تم التأكيد»" : isFeatures ? "كل ما تحتاجه المجموعة لتقرر" : "أفكار عملية لخطط أسهل", intro: isHow ? "استكشف كل خطوة، واعرف ما يحدث وما يبقى خاصاً." : isFeatures ? "اختر جانباً من PlanCloser لتعرف كيف يساعد المجموعة على الانتقال من الاقتراح إلى خطة واضحة." : "أدلة عملية قابلة للتطبيق في تنسيق المجموعة واتخاذ القرار.", pill: isHow ? "كيف يعمل" : isFeatures ? "المزايا" : "المدونة" }
    : { title: isHow ? "From “what works?” to “it’s confirmed”" : isFeatures ? "Everything your group needs to decide" : "Practical ideas for easier group plans", intro: isHow ? "Explore each step to see what happens and what stays private." : isFeatures ? "Choose a part of PlanCloser to see how it helps your group move from suggestions to a clear plan." : "Useful guides for group coordination, fair decisions, and private budgets.", pill: isHow ? "How it works" : isFeatures ? "Features" : "Blog" };
  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className={"workspace info-page info-page-" + kind}>
        <Pill>{copy.pill}</Pill><h1>{copy.title}</h1><p className="lead">{copy.intro}</p>
        {isHow ? <HowItWorksExplorer ar={ar} /> : isFeatures ? <FeatureExplorer ar={ar} /> : <BlogIndex ar={ar} />}
        {isHow && <details className="decision-rules"><summary>{ar ? "اعرض قواعد اختيار النتيجة" : "See the decision rules"}</summary><p>{ar ? "تسهم إجابات نعم وربما المؤهلة بوحدات ٥ و٣. ويكسر التعادل عدد إجابات نعم المؤهلة، ثم تغطية الميزانية، ثم التكلفة الأقل، ثم ترتيب الخيار الأصلي." : "Eligible Yes and Maybe responses contribute 5 and 3 integer units. Ties break by eligible Yes count, budget coverage, lower cost, then original option order."}</p><p className="decision-rules-note">{ar ? "تبقى مبالغ الميزانية الفردية خاصة، ويظهر اختيار المنظم بوسم مستقل." : "Individual budget amounts remain private, and a host override is labeled separately."}</p></details>}
        <PublicCta ar={ar} title={ar ? "حوّل النقاش إلى خطة مؤكدة" : kind === "blog" ? "Put one idea into practice" : "Try the decision flow with your group"} description={ar ? "استكشف مثالاً مكتملاً، ثم ابدأ خطة عندما تكون مستعداً." : "Walk through a completed example, then start a plan when you’re ready."} />
      </main><Footer />
    </>
  );
}

const ARTICLE_DETAILS: Record<string, { title: InfoCopy; intro: InfoCopy; sections: Array<{ heading: InfoCopy; body: InfoCopy }>; takeaways: InfoCopy[]; groupPrompt: InfoCopy }> = {
  fall: {
    title: { en: "Why group plans stall (and how to get unstuck)", ar: "لماذا تتعطل خطط المجموعة وكيف تتجاوز ذلك" },
    intro: { en: "A plan can stall even when everyone wants to meet. The group is often answering different questions across several messages: which day, what kind of place, and what feels affordable?", ar: "قد تتعطل الخطة رغم رغبة الجميع في اللقاء. غالباً ما تجيب المجموعة عن أسئلة مختلفة في رسائل متفرقة: أي يوم؟ أي نوع من الأماكن؟ وما التكلفة المناسبة؟" },
    sections: [
      { heading: { en: "Ask one concrete question at a time", ar: "اسأل سؤالاً محدداً في كل مرة" }, body: { en: "Start with a decision the group can actually make. Offer a few specific times or places, then ask each person to mark Yes, Maybe, or No for each one. This separates “I like the idea” from “I can make that time.”", ar: "ابدأ بقرار يمكن للمجموعة اتخاذه فعلاً. اعرض أوقاتاً أو أماكن محددة، ثم اطلب من كل شخص اختيار نعم أو ربما أو لا لكل واحد. بهذا تفرّق بين الإعجاب بالفكرة والقدرة على الحضور في ذلك الوقت." } },
      { heading: { en: "Keep the shortlist short", ar: "اجعل القائمة قصيرة" }, body: { en: "Two to five options are enough to compare without turning the plan into a research project. Give each option the details that affect the decision: date, time, location, and an estimated per-person cost when you have one.", ar: "يكفي خياران إلى خمسة للمقارنة دون تحويل الخطة إلى مشروع بحث. أضف لكل خيار التفاصيل المؤثرة: التاريخ والوقت والموقع والتكلفة التقديرية للفرد إن توفرت." } },
      { heading: { en: "Set a deadline and close the loop", ar: "حدد موعداً وأنهِ التنسيق" }, body: { en: "A deadline gives everyone a fair window to respond and gives the organizer a clear next step. If the result has no consensus, say so plainly and offer a fresh shortlist. Don’t present a forced choice as agreement.", ar: "يمنح الموعد الجميع فرصة عادلة للرد ويوضح للمنظم خطوته التالية. إذا لم يتحقق توافق، اذكر ذلك بوضوح واعرض قائمة جديدة. لا تقدّم اختياراً إجبارياً على أنه اتفاق." } },
    ],
    takeaways: [{ en: "Choose a reply deadline before you send the invite.", ar: "حدد موعد الرد قبل إرسال الدعوة." }, { en: "Use a small, specific shortlist instead of open-ended suggestions.", ar: "استخدم قائمة قصيرة ومحددة بدلاً من الاقتراحات المفتوحة." }, { en: "Treat Maybe as useful information, not a final Yes.", ar: "اعتبر ربما معلومة مفيدة وليست موافقة نهائية." }],
    groupPrompt: { en: "I’m trying to lock in our plan. Please mark Yes, Maybe, or No for each option by Thursday at 6 PM. If none works, say so and I’ll suggest another shortlist.", ar: "أحاول تثبيت خطتنا. اختاروا نعم أو ربما أو لا لكل خيار قبل الخميس الساعة ٦ مساءً. إذا لم يناسبكم أي خيار فأخبروني لأقترح قائمة أخرى." },
  },
  chooses: {
    title: { en: "How PlanCloser ranks options", ar: "كيف يرتب PlanCloser الخيارات" },
    intro: { en: "PlanCloser applies a consistent, deterministic rule to the responses. It does not use an AI guess or a hidden preference model; the same plan data produces the same ordering.", ar: "يطبق PlanCloser قاعدة متسقة وحتمية على الردود. لا يعتمد على تخمين ذكاء اصطناعي أو تفضيلات مخفية؛ بيانات الخطة نفسها تنتج الترتيب نفسه." },
    sections: [
      { heading: { en: "Eligibility comes first", ar: "الأهلية أولاً" }, body: { en: "A No is unavailable for that option. A Yes or Maybe only contributes when the guest’s private budget covers the estimated cost. This keeps affordability and explicit availability in the calculation.", ar: "تعني لا أن الخيار غير متاح لذلك الضيف. ولا تسهم نعم أو ربما إلا إذا غطت ميزانية الضيف الخاصة التكلفة التقديرية. وهكذا يدخل التوافر والقدرة على الدفع في الحساب." } },
      { heading: { en: "How answers count", ar: "كيف تُحتسب الإجابات" }, body: { en: "Yes counts more strongly than If needed. No means unavailable. Only answers whose private budget covers the option’s estimated cost contribute to its score. Equal scores are settled by the same tie-breakers every time.", ar: "تسهم نعم أكثر من عند الحاجة، وتعني لا عدم التوافر. لا يدعم الرد خياراً إلا إذا غطت الميزانية الخاصة تكلفته التقديرية. وتحسم قواعد ثابتة النتائج المتعادلة في كل مرة." } },
      { heading: { en: "Ties and human control", ar: "التعادل ودور المنظم" }, body: { en: "Ties follow the eligible-Yes count, budget coverage, lower estimated cost, then original option order. If no option has eligible support, the result is No Consensus. An organizer can override, but that outcome is labeled as a host decision.", ar: "يُكسر التعادل وفق عدد إجابات نعم المؤهلة ثم تغطية الميزانية فالتكلفة التقديرية الأقل ثم ترتيب الخيار الأصلي. وإذا لم يحصل أي خيار على دعم مؤهل فالنتيجة هي لا يوجد توافق. ويمكن للمنظم الاختيار يدوياً، لكن النتيجة توسم كقرار منه." } },
    ],
    takeaways: [{ en: "No votes are never counted as available.", ar: "لا تُحسب إجابة لا كتوافر أبداً." }, { en: "The tie-break order is stable and documented.", ar: "ترتيب كسر التعادل ثابت وموضح." }, { en: "A host override is different from a group recommendation.", ar: "اختيار المنظم يختلف عن توصية المجموعة." }],
    groupPrompt: { en: "Please answer based on whether you can attend and whether the estimated price feels comfortable. You can choose Maybe if you are unsure; you don’t need to justify your budget.", ar: "أجيبوا بناءً على قدرتكم على الحضور وارتياحكم للتكلفة التقديرية. يمكنكم اختيار ربما عند التردد، ولا حاجة لتبرير الميزانية." },
  },
  budget: {
    title: { en: "Private budget voting without awkwardness", ar: "تصويت الميزانية الخاصة دون إحراج" },
    intro: { en: "Money can be personal, and public budget questions can make people hold back. A private limit lets each guest share what is comfortable without turning the number into a group debate.", ar: "قد تكون الأمور المالية شخصية، وقد تجعل أسئلة الميزانية العلنية البعض يتردد. يتيح الحد الخاص لكل ضيف مشاركة ما يناسبه دون تحويل الرقم إلى نقاش جماعي." },
    sections: [
      { heading: { en: "Ask for a comfortable maximum", ar: "اسأل عن الحد المريح" }, body: { en: "The useful number is the most a person is comfortable spending per person for this plan, not what they think everyone else will accept. Make it optional when the plan does not need cost filtering.", ar: "الرقم المفيد هو الحد الأقصى الذي يرتاح الشخص لدفعه للفرد في هذه الخطة، لا ما يظن أن الآخرين سيقبلونه. واجعل السؤال اختيارياً عندما لا تحتاج الخطة إلى تصفية التكلفة." } },
      { heading: { en: "Use estimates honestly", ar: "استخدم التقديرات بوضوح" }, body: { en: "Label venue prices as estimates, and avoid suggesting that a menu range guarantees the final bill. Include likely extras only when you have a trustworthy basis, and let the organizer edit the estimate.", ar: "صف أسعار الأماكن بأنها تقديرية، ولا توحِ بأن نطاق أسعار القائمة يضمن الفاتورة النهائية. أضف التكاليف المحتملة حين تتوفر معلومات موثوقة، ودع المنظم يعدل التقدير." } },
      { heading: { en: "Show the decision, not personal numbers", ar: "أظهر القرار لا الأرقام الشخصية" }, body: { en: "Guests should not have to explain their limit to the group. Results can explain that affordability was considered while keeping individual amounts private; small-group summaries need extra care because repeated totals can reveal who answered what.", ar: "لا ينبغي أن يضطر الضيف إلى شرح حده للمجموعة. يمكن للنتيجة توضيح أن القدرة على الدفع أُخذت في الحسبان مع إبقاء المبلغ الفردي خاصاً؛ وتتطلب ملخصات المجموعات الصغيرة عناية إضافية لأن تكرار الإجماليات قد يكشف ردود الأفراد." } },
    ],
    takeaways: [{ en: "Ask privately and only collect the number the decision needs.", ar: "اسأل بخصوصية واجمع فقط الرقم الذي يحتاجه القرار." }, { en: "Mark prices as estimates and keep them editable.", ar: "صف الأسعار بالتقديرية واتركها قابلة للتعديل." }, { en: "Never ask guests to defend a personal spending limit.", ar: "لا تطلب من الضيوف تبرير حد إنفاقهم الشخصي." }],
    groupPrompt: { en: "Please enter the maximum per-person cost you’d feel comfortable with for this plan. Your number is private, and you don’t need to explain it to the group.", ar: "أدخل الحد الأقصى للتكلفة للفرد الذي ترتاح له في هذه الخطة. رقمك خاص ولا تحتاج إلى شرحه للمجموعة." },
  },
};

function Article({ slug }: { slug: string }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const key = slug.includes("fall") ? "fall" : slug.includes("chooses") ? "chooses" : "budget";
  const article = ARTICLE_DETAILS[key]!;
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const display = (copy: InfoCopy) => copy[ar ? "ar" : "en"];
  const wordCount = [display(article.intro), ...article.sections.map((section) => display(section.body)), ...article.takeaways.map(display)].join(" ").split(/\s+/).filter(Boolean).length;
  const readingMinutes = Math.max(2, Math.ceil(wordCount / 180));
  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(display(article.groupPrompt));
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }
  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="workspace article article-expanded">
        <Pill>{ar ? "ملاحظات PlanCloser" : "PlanCloser field guide"}</Pill>
        <h1>{display(article.title)}</h1>
        <div className="article-meta"><span>{ar ? "بقلم فريق PlanCloser" : "By the PlanCloser team"}</span><span aria-hidden="true">·</span><span>{ar ? String(readingMinutes) + " دقائق للقراءة" : String(readingMinutes) + " min read"}</span></div>
        <p className="article-intro">{display(article.intro)}</p>
        <div className="article-section-list">{article.sections.map((section, index) => <section className="article-section" key={section.heading.en}><span>{String(index + 1).padStart(2, "0")}</span><div><h2>{display(section.heading)}</h2><p>{display(section.body)}</p></div></section>)}</div>
        <section className="article-takeaways"><h2>{ar ? "جرّب هذه الخطوات" : "Put it into practice"}</h2><ol>{article.takeaways.map((item) => <li key={item.en}>{display(item)}</li>)}</ol></section>
        <section className="article-prompt"><span className="process-detail-kicker">{ar ? "رسالة يمكنك استخدامها" : "A message you can adapt"}</span><p>{display(article.groupPrompt)}</p><button type="button" className="secondary" onClick={copyPrompt}>{copyState === "copied" ? (ar ? "تم النسخ" : "Copied") : (ar ? "انسخ الرسالة" : "Copy message")}<Copy size={15} aria-hidden="true" /></button><span className="sr-only" role="status">{copyState === "failed" ? (ar ? "تعذر النسخ. يمكنك تحديد الرسالة ونسخها." : "Couldn’t copy. Select the message to copy it manually.") : ""}</span></section>
        <PublicCta ar={ar} title={ar ? "شاهد القرار العملي" : "See a finished decision"} description={ar ? "جرّب مثالاً مكتملاً لتعرف كيف تتحول الردود إلى خطة واضحة." : "Walk through a completed example to see how responses become one clear plan."} />
        <button className="secondary article-back" onClick={() => go("/blog")}>{ar ? "← العودة إلى المدونة" : "← Back to all guides"}</button>
      </main>
      <Footer />
    </>
  );
}
function RealLogin() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const sendButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!status) return;
    const dialog = dialogRef.current;
    const previous = document.activeElement as HTMLElement | null;
    const fallback = sendButtonRef.current;
    const focusable = () =>
      Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'button, a[href], input, [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
    window.requestAnimationFrame(() => focusable()[0]?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setStatus("");
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      (previous ?? fallback)?.focus();
    };
  }, [status]);
  async function submit() {
    setError("");
    setStatus("");
    setSending(true);
    try {
      if (
        import.meta.env.DEV &&
        new URLSearchParams(window.location.search).has("design-preview")
      ) {
        setStatus("Check your email for the secure magic link.");
        return;
      }
      const client = requireSupabase();
      const { error: authError } = await client.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: `${window.location.origin}/app` },
      });
      if (authError) throw authError;
      setStatus("Check your email for the secure magic link.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to send magic link.");
    } finally {
      setSending(false);
    }
  }
  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="guest-shell">
        <div className="guest-card">
          <Pill>{ar ? "دخول المنظم" : "Organizer access"}</Pill>
          <h2>{ar ? "ابدأ خطة أو أدرها" : "Start or manage a plan"}</h2>
          <p className="muted">
            {ar
              ? "يستخدم المنظمون رابطاً لمرة واحدة عبر البريد دون كلمة مرور. أدخل بريد المنظم لبدء الخطط أو إدارتها. لا يحتاج الضيوف إلى حساب."
              : "Organizer access uses a one-time email link—no password. Enter the organizer email to start or manage plans. Guests can vote without an account."}
          </p>
          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError("");
              }}
              placeholder="you@example.com"
              autoComplete="email"
            />
          </label>
          {error && (
            <p role="alert" className="muted">
              {error}
            </p>
          )}
          <button
            ref={sendButtonRef}
            className="primary full"
            disabled={!email.includes("@") || sending}
            onClick={submit}
          >
            {sending ? "Sending…" : "Send magic link"} <ArrowRight size={16} />
          </button>
          <p className="deadline">
            {ar
              ? "يُستخدم بريدك لمصادقة المنظم فقط."
              : "Your email is used only for organizer authentication."}
          </p>
        </div>
      </main>
      {status && (
        <div className="email-sent-backdrop" role="presentation">
          <section
            ref={dialogRef}
            className="email-sent-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="email-sent-title"
          >
            <button
              className="dialog-close"
              aria-label={ar ? "إغلاق التأكيد" : "Close confirmation"}
              onClick={() => setStatus("")}
            >
              <X size={18} />
            </button>
            <span className="email-sent-icon">
              <CheckCircle size={32} weight="fill" />
            </span>
            <Pill>Email sent</Pill>
            <h2 id="email-sent-title">Check your inbox</h2>
            <p>
              We sent a secure sign-in link to <strong>{email}</strong>. It may
              take a minute to arrive.
            </p>
            <button className="primary full" onClick={() => setStatus("")}>
              Use a different email
            </button>
            <small>You can close this window after opening the link.</small>
          </section>
        </div>
      )}
    </>
  );
}
function Legal({ terms, trust = false }: { terms: boolean; trust?: boolean }) {
  const { language } = useLanguage();
  return <><a className="skip-link" href="#trust-main">{language === "ar" ? "انتقل إلى المحتوى" : "Skip to content"}</a><Nav onCreate={() => go("/create")} /><TrustPages kind={trust ? "trust" : terms ? "terms" : "privacy"} language={language} onNavigate={go} /><Footer /></>;
}

function HostDashboard() {
  const [plans, setPlans] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (
      import.meta.env.DEV &&
      new URLSearchParams(window.location.search).has("design-preview")
    ) {
      const now = Date.now();
      setPlans([
        {
          id: "preview-open",
          title: "Saturday Night Out",
          status: "OPEN",
          closes_at: new Date(now + 86400000).toISOString(),
          total_responses: 6,
        },
        {
          id: "preview-picnic",
          title: "Riverside Picnic",
          status: "OPEN",
          closes_at: new Date(now + 2 * 86400000).toISOString(),
          total_responses: 4,
        },
        {
          id: "preview-confirmed",
          title: "Sunday Brunch",
          status: "CONFIRMED",
          closes_at: new Date(now - 86400000).toISOString(),
          total_responses: 8,
        },
      ]);
      setLoading(false);
      return;
    }
    let active = true;
    (async () => {
      try {
        const client = requireSupabase();
        const { data: user } = await client.auth.getUser();
        if (!user.user) {
          go("/login");
          return;
        }
        const { data, error: queryError } = await client.rpc("list_host_plans");
        if (queryError) throw queryError;
        if (active) setPlans((data ?? []) as any[]);
      } catch (e) {
        if (active)
          setError(
            e instanceof Error ? e.message : "Unable to load dashboard.",
          );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="workspace">
        <div className="page-head">
          <div>
            <Pill>Organizer dashboard</Pill>
            <h2>Your plans</h2>
            <p>Monitor responses and let the strongest option win.</p>
          </div>
          <button className="primary" onClick={() => go("/create")}>
            Start a plan <ArrowRight size={16} />
          </button>
        </div>
        {!!plans.length && (
          <div className="dashboard-summary" aria-label="Plan overview">
            <div>
              <span>Open plans</span>
              <b>{plans.filter((p) => p.status === "OPEN").length}</b>
            </div>
            <div>
              <span>Total responses</span>
              <b>
                {plans.reduce(
                  (sum, p) => sum + (p.total_responses ?? 0),
                  0,
                )}
              </b>
            </div>
            <div>
              <span>Confirmed</span>
              <b>{plans.filter((p) => p.status === "CONFIRMED").length}</b>
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="muted">
            {error}
          </p>
        )}
        {loading && !error && (
          <div className="panel" role="status">
            <h3>Loading your plans…</h3>
            <p className="muted">Checking the latest response totals.</p>
          </div>
        )}
        {!loading && !plans.length && !error && (
          <EmptyDashboard />
        )}
        <div className="info-grid dashboard-grid">
          {plans.map((p) => (
            <article
              className="panel info-card"
              key={p.id}
              role="link"
              tabIndex={0}
              onClick={() => go(`/app/plans/${p.id}`)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  go(`/app/plans/${p.id}`);
                }
              }}
            >
              <Pill green={p.status === "CONFIRMED"}>{p.status}</Pill>
              <h3>{p.title}</h3>
              <p>
                {p.total_responses ?? 0} responses · closes{" "}
                {new Date(p.closes_at).toLocaleString()}
              </p>
              <span className="text-link">
                Open plan <ArrowRight size={14} />
              </span>
            </article>
          ))}
        </div>
      </main>
    </>
  );
}

function EmptyDashboard() {
  return (
    <section className="panel empty-dashboard" aria-labelledby="empty-dashboard-title">
      <div className="empty-dashboard-copy">
        <Pill>Ready when you are</Pill>
        <h3 id="empty-dashboard-title">Your first confirmed plan starts here.</h3>
        <p className="muted">
          Start with a real activity, add a few options, and send one link to your group.
          We will keep the decision moving after you share it.
        </p>
        <div className="empty-dashboard-actions">
          <button className="primary" onClick={() => go("/create")}>
            Create your first plan <ArrowRight size={15} />
          </button>
          <button className="secondary" onClick={() => go("/demo")}>
            See an example <ChevronRight size={15} />
          </button>
        </div>
      </div>
      <div className="empty-dashboard-preview" aria-label="Example plan preview">
        <span className="empty-preview-label">EXAMPLE PLAN</span>
        <strong>Saturday Night Out</strong>
        <small>3 options · private budgets · one confirmed answer</small>
        <div className="empty-preview-options">
          <span>Sat · 6:00 PM</span>
          <span>Sat · 7:30 PM</span>
          <span>Sun · 1:00 PM</span>
        </div>
      </div>
    </section>
  );
}

function HostPlan({ planId }: { planId: string }) {
  const [summary, setSummary] = useState<any>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [anonymousOrganizer, setAnonymousOrganizer] = useState(false);
  const [overrideOptionId, setOverrideOptionId] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const load = useCallback(async () => {
    try {
      const client = requireSupabase();
      const { data, error: rpcError } = await client.rpc(
        "get_host_plan_summary",
        { p_plan_id: planId },
      );
      if (rpcError) throw rpcError;
      const options = await hydratePlaceOptions(data?.options ?? [], (name, args) => client.functions.invoke(name, args));
      setSummary(data ? { ...data, options } : data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load plan.");
    }
  }, [planId]);
  useEffect(() => {
    void load();
    const interval = window.setInterval(() => { void load(); }, 15000);
    const refresh = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);
  useEffect(() => {
    requireSupabase().auth.getUser().then(({ data }) => {
      setAnonymousOrganizer(Boolean(data.user?.is_anonymous));
    });
  }, []);
  async function saveRecoveryEmail() {
    setRecoveryBusy(true);
    setRecoveryMessage("");
    try {
      await requestOrganizerEmailRecovery(
        (email, redirectTo) => requireSupabase().auth.updateUser(
          { email },
          { emailRedirectTo: redirectTo },
        ),
        recoveryEmail,
        `${window.location.origin}/app/plans/${planId}`,
      );
      setRecoveryMessage("Check your email to verify recovery access. Your plan is already live.");
    } catch (e) {
      setRecoveryMessage(e instanceof Error ? e.message : "Unable to save this email.");
    } finally {
      setRecoveryBusy(false);
    }
  }
  async function finalize() {
    if (!window.confirm("Close voting now and calculate the result from the responses received?")) return;
    setBusy(true);
    try {
      const client = requireSupabase();
      const { error: rpcError } = await client.rpc("finalize_plan", {
        p_plan_id: planId,
      });
      if (rpcError) throw rpcError;
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to close voting.");
    } finally {
      setBusy(false);
    }
  }
  async function cancel() {
    if (
      !window.confirm(
        "Cancel this plan? Voting will close immediately and this cannot be undone.",
      )
    )
      return;
    setBusy(true);
    try {
      const client = requireSupabase();
      const { error: rpcError } = await client.rpc("cancel_plan", {
        p_plan_id: planId,
      });
      if (rpcError) throw rpcError;
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to cancel plan.");
    } finally {
      setBusy(false);
    }
  }
  async function extendDeadline() {
    setBusy(true);
    try {
      const client = requireSupabase();
      const currentDeadline = new Date(summary.closes_at).getTime();
      const requestedDeadline = new Date(
        Math.max(Date.now(), currentDeadline) + 24 * 60 * 60 * 1000,
      );
      const { error: rpcError } = await client.rpc("extend_plan_deadline", {
        p_plan_id: planId,
        p_closes_at: requestedDeadline.toISOString(),
      });
      if (rpcError) throw rpcError;
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to extend deadline.");
    } finally {
      setBusy(false);
    }
  }
  async function reopenVoting() {
    const wasConfirmed = summary.status === "CONFIRMED";
    const prompt = wasConfirmed
      ? "Reopen this confirmed plan for 24 hours? The existing result will be retained in its history, voting will reopen, and the previous winner will be cleared."
      : "Reopen voting for this plan for another 24 hours? Existing votes will be preserved.";
    if (!window.confirm(prompt)) return;
    setBusy(true);
    try {
      const { error: rpcError } = await requireSupabase().rpc("reopen_plan_v2", {
        p_plan_id: planId,
        p_confirmed: wasConfirmed,
      });
      if (rpcError) throw rpcError;
      await load();
      setActionNotice("Voting has reopened for 24 hours. Existing responses are preserved and can be edited while voting is open.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to reopen voting.");
    } finally {
      setBusy(false);
    }
  }
  async function overrideWinner() {
    setActionNotice("");
    const option = (summary.options ?? []).find((item: any) => item.id === overrideOptionId);
    if (!option) {
      setError("Choose an option to confirm.");
      return;
    }
    const label = option.place_name || `${formatDate(option.starts_at)} ${formatTime(option.starts_at)}`;
    if (!window.confirm(`Force confirm “${label}” as the organizer’s choice? This is an override, not a group-consensus result.`)) return;
    setBusy(true);
    try {
      const { error: rpcError } = await requireSupabase().rpc("override_plan_option", {
        p_plan_id: planId,
        p_option_id: overrideOptionId,
        p_confirmed: true,
      });
      if (rpcError) throw rpcError;
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to apply the organizer override.");
    } finally {
      setBusy(false);
    }
  }
  if (error)
    return (
      <main className="workspace">
        <button className="back" onClick={() => go("/app")}>
          ← Dashboard
        </button>
        <p role="alert" className="muted">
          {error}
        </p>
      </main>
    );
  if (!summary)
    return (
      <main className="workspace">
        <Pill>Loading plan</Pill>
        <h2>Loading…</h2>
      </main>
    );
  const link = `${window.location.origin}/p/${summary.public_token ?? ""}`;
  const inviteMessage = buildPlanInviteMessage(link);
  const reminderMessage = buildPlanReminderMessage(
    summary.title,
    link,
    summary.total_responses,
    Number.isInteger(summary.expected_participants) ? summary.expected_participants : null,
  );
  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="workspace">
        <button className="back" onClick={() => go("/app")}>
          ← Dashboard
        </button>
        <div className="page-head">
          <div>
            <Pill green={summary.status === "CONFIRMED"}>{summary.status}</Pill>
            {summary.decision_source === "organizer_override" && <Pill>Organizer override</Pill>}
            {summary.decision_source === "algorithm" && <Pill green>Algorithm decision</Pill>}
            <h1>{summary.title}</h1>
            <p>
              {summary.total_responses} responses · closes{" "}
              {new Date(summary.closes_at).toLocaleString()}
            </p>
          </div>
          <div className="hero-actions">
            <button className="secondary" onClick={() => copyText(link)}>
              <Copy size={14} /> Copy invite
            </button>
            <button className="secondary" onClick={() => whatsappShare(inviteMessage)}>
              <Share2 size={14} /> WhatsApp invite
            </button>
            {summary.status === "OPEN" && new Date(summary.closes_at).getTime() > Date.now() && (
              <button className="secondary" onClick={() => whatsappShare(reminderMessage)}>
                <Share2 size={14} /> Send reminder
              </button>
            )}
          </div>
        </div>
        {anonymousOrganizer && (
          <section className="panel recovery-panel" aria-labelledby="recovery-heading">
            <h3 id="recovery-heading">Save your plan for later</h3>
            <p className="muted">Add your email to manage this plan from another device. Your plan is already live. If you lose this browser session before verifying an email, you may lose management access.</p>
            <div className="field-row">
              <label>Email<input type="email" autoComplete="email" value={recoveryEmail} onChange={(event) => setRecoveryEmail(event.target.value)} placeholder="you@example.com" /></label>
              <button className="primary" disabled={recoveryBusy || !recoveryEmail.includes("@")} onClick={saveRecoveryEmail}>{recoveryBusy ? "Sending…" : "Save with email"}</button>
            </div>
            {recoveryMessage && <p role="status" className="muted">{recoveryMessage}</p>}
            <button className="text-btn" onClick={() => setAnonymousOrganizer(false)}>Maybe later</button>
          </section>
        )}
        {summary.status === "NO_CONSENSUS" && (
          <div className="panel" role="status">
            <h3>No suitable option found</h3>
            <p className="muted">
              No response selected an option that was both available and within budget. Review the response totals and consider sharing a new plan with different options.
            </p>
          </div>
        )}
        <div className="create-grid">
          {actionNotice && <p className="host-action-notice" role="status">{actionNotice}</p>}
          <div className="panel">
            <h3>Response progress</h3>
            <div className="metric-row">
              <div>
                <b>{summary.total_responses}</b>
                <span>Responses</span>
              </div>
              <div>
                <b>{Math.max(0, ...(summary.options ?? []).map((option: any) => option.availability_count ?? 0))}</b>
                <span>Leading availability</span>
              </div>
            </div>
            <h4>Option fit</h4>
            {(summary.options ?? []).map((option: any) => (
              <div className="respondents" key={option.id}>
                <div>
                  <span>
                  {option.place_name ? `${option.place_name} · ` : ""}{formatDate(option.starts_at)} ·{" "}
                    {formatTime(option.starts_at)}
                  </span>
                  <span>
                    {option.availability_count} yes · {option.maybe_count ?? 0} maybe
                  </span>
                </div>
              </div>
            ))}
            <h4>Respondents</h4>
            {(summary.respondents ?? []).map((r: any) => (
              <div className="respondents" key={r.id}>
                <div>
                  <span className="avatar">{r.guest_name.slice(0, 1)}</span>
                  <span>{r.guest_name}</span>
                  <Check size={14} />
                </div>
              </div>
            ))}
            {(summary.respondents ?? []).filter((r: any) => r.note).map((r: any) => (
              <p className="muted" key={`note-${r.id}`}><b>{r.guest_name}:</b> {r.note}</p>
            ))}
          </div>
          <div className="panel share-panel">
            <h3>Plan controls</h3>
            <p className="muted">Individual budgets and budget-derived totals stay private.</p>
            {summary.status === "OPEN" && (
              <>
                <button
                  className="primary full"
                  disabled={busy}
                  onClick={finalize}
                >
                  {busy ? "Closing…" : "Close voting now"}
                </button>
                <button
                  className="secondary full"
                  disabled={busy}
                  onClick={extendDeadline}
                >
                  Extend deadline 24h
                </button>
                <button
                  className="secondary full"
                  disabled={busy}
                  onClick={cancel}
                >
                  Cancel plan
                </button>
              </>
            )}
            {summary.status === "CONFIRMED" && (
              <>
                <button className="primary full" onClick={() => go(`/plan/${summary.public_token}/confirmed`)}>
                  Open confirmed plan <ArrowRight size={16} />
                </button>
                <button className="secondary full" disabled={busy} onClick={reopenVoting}>Reopen voting (+24 hours)</button>
              </>
            )}
            {["NO_CONSENSUS", "CLOSED_NO_RESPONSES"].includes(summary.status) && (
              <button className="secondary full" disabled={busy} onClick={reopenVoting}>Reopen voting (+24 hours)</button>
            )}
            {["OPEN", "NO_CONSENSUS", "CONFIRMED"].includes(summary.status) && (
              <section className="host-override-controls" aria-labelledby="override-heading">
                <h4 id="override-heading">Force confirm / Host override</h4>
                <p className="muted">Choose a valid plan option. Guests will see that this was your choice, not a group consensus.</p>
                <label>
                  Option to confirm
                  <select value={overrideOptionId} onChange={(event) => setOverrideOptionId(event.target.value)}>
                    <option value="">Choose an option</option>
                    {(summary.options ?? []).filter((option: any) => new Date(option.starts_at).getTime() > Date.now()).map((option: any) => (
                      <option key={option.id} value={option.id}>{option.place_name || `${formatDate(option.starts_at)} · ${formatTime(option.starts_at)}`}</option>
                    ))}
                  </select>
                </label>
                <button type="button" className="secondary full" disabled={busy || !overrideOptionId} onClick={overrideWinner}>Confirm selected option as organizer</button>
              </section>
            )}
          </div>
        </div>
      </main>
    </>
  );
}

function NotFound() {
  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="guest-shell">
        <div className="guest-card center">
          <Pill>404 · Page not found</Pill>
          <h2>This page doesn’t exist</h2>
          <p className="muted">
            Check the address, or return to PlanCloser to start a plan.
          </p>
          <button className="primary full" onClick={() => go("/")}>
            Go to the homepage <ArrowRight size={16} />
          </button>
        </div>
      </main>
    </>
  );
}

function OrganizerGate({ children, allowAnonymous = false }: { children: React.ReactNode; allowAnonymous?: boolean }) {
  const [state, setState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const client = requireSupabase();
        const session = await ensureVerifiedOrganizerSession(client.auth, allowAnonymous);
        if (!session) {
          if (active) go("/login");
          return;
        }
        if (!active) return;
        setState("ready");
      } catch {
        if (active) setState("error");
      }
    })();
    return () => {
      active = false;
    };
  }, [allowAnonymous]);
  if (state === "ready") return <>{children}</>;
  if (state === "error")
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <Pill>Organizer access unavailable</Pill>
          <h2>We couldn’t verify your session</h2>
          <p className="muted">Please return to login and try again.</p>
          <button className="primary full" onClick={() => go("/login")}>
            Go to login <ArrowRight size={16} />
          </button>
        </div>
      </main>
    );
  return (
    <main className="guest-shell">
      <div className="guest-card center" role="status">
        <Pill>Checking organizer access</Pill>
        <h2>Opening your workspace…</h2>
      </div>
    </main>
  );
}

type MetadataKey =
  | "home"
  | "how"
  | "features"
  | "blog"
  | "articleFall"
  | "articleChoice"
  | "articleBudget"
  | "demo"
  | "guest"
  | "confirmed"
  | "login"
  | "create"
  | "dashboard"
  | "hostPlan"
  | "trust"
  | "privacy"
  | "terms"
  | "notFound";
type PageMetadata = { title: string; description: string };
const PAGE_METADATA: Record<Language, Record<MetadataKey, PageMetadata>> = {
  en: {
    home: {
      title: "PlanCloser — Get a confirmed plan",
      description:
        "PlanCloser helps groups compare a few options, share availability and private budgets, then confirm a plan.",
    },
    how: {
      title: "How PlanCloser works",
      description:
        "See how organizers offer a shortlist, guests vote without accounts, and PlanCloser confirms a result.",
    },
    features: {
      title: "Features | PlanCloser",
      description:
        "Explore PlanCloser tools for guest voting, private budget fit, deadlines, and confirmed plans.",
    },
    blog: {
      title: "Group planning notes | PlanCloser",
      description:
        "Practical notes on group decisions, private budgets, and clearer coordination.",
    },
    articleFall: {
      title: "Why group plans stall | PlanCloser",
      description:
        "Why group plans stall in chat and how a short list, a deadline, and clear responses help.",
    },
    articleChoice: {
      title: "How PlanCloser chooses an option",
      description:
        "Learn how PlanCloser ranks availability, budget fit, cost, and original option order.",
    },
    articleBudget: {
      title: "Private budget voting | PlanCloser",
      description:
        "How guests share a comfortable spending limit without showing individual amounts to the group.",
    },
    demo: {
      title: "PlanCloser demo",
      description:
        "View a sample group decision and download its confirmed plan as a calendar event.",
    },
    guest: {
      title: "Guest voting | PlanCloser",
      description:
        "Review the proposed options and send your availability and private budget response.",
    },
    confirmed: {
      title: "Confirmed plan | PlanCloser",
      description:
        "See the selected plan, event details, and the group-level decision summary.",
    },
    login: {
      title: "Organizer sign in | PlanCloser",
      description:
        "Sign in to create and manage PlanCloser group plans with an email magic link.",
    },
    create: {
      title: "Create a plan | PlanCloser",
      description:
        "Set up a group plan with a few options, a deadline, and a guest voting link.",
    },
    dashboard: {
      title: "Organizer dashboard | PlanCloser",
      description:
        "Review your PlanCloser plans, response counts, and voting deadlines.",
    },
    hostPlan: {
      title: "Manage a plan | PlanCloser",
      description:
        "Review responses and manage the status and deadline for your PlanCloser plan.",
    },
    trust: { title: "Trust center | PlanCloser", description: "Understand private budgets, invitation access, organizer choices and how to contact the team." },
    privacy: {
      title: "Privacy | PlanCloser",
      description:
        "Learn what plan organizers and guests enter, how budgets are used, and what a public plan link shows.",
    },
    terms: {
      title: "Terms | PlanCloser",
      description:
        "Read how PlanCloser voting and automatic decisions work and what the service does not provide.",
    },
    notFound: {
      title: "Page not found | PlanCloser",
      description: "The page you requested could not be found.",
    },
  },
  ar: {
    home: {
      title: "PlanCloser — خطتك المؤكدة",
      description:
        "يساعد PlanCloser المجموعات على مقارنة الخيارات ومشاركة التوافر والميزانيات الخاصة ثم تأكيد الخطة.",
    },
    how: {
      title: "كيف يعمل PlanCloser",
      description:
        "تعرّف على طريقة اقتراح الخيارات وتصويت الضيوف دون حسابات وتأكيد النتيجة.",
    },
    features: {
      title: "مزايا PlanCloser",
      description:
        "اكتشف أدوات التصويت للضيوف وملاءمة الميزانية الخاصة والمواعيد والخطط المؤكدة.",
    },
    blog: {
      title: "ملاحظات عن تخطيط المجموعات | PlanCloser",
      description:
        "ملاحظات عملية عن قرارات المجموعات والميزانيات الخاصة والتنسيق الواضح.",
    },
    articleFall: {
      title: "لماذا تتعثر خطط المجموعات | PlanCloser",
      description:
        "لماذا تتوقف الخطط في المحادثات وكيف تساعد الخيارات المحددة والموعد والردود الواضحة.",
    },
    articleChoice: {
      title: "كيف يختار PlanCloser الخيار",
      description:
        "تعرّف على ترتيب التوافر وملاءمة الميزانية والتكلفة والترتيب الأصلي للخيارات.",
    },
    articleBudget: {
      title: "تصويت الميزانية الخاصة | PlanCloser",
      description:
        "كيف يشارك الضيوف حد الإنفاق المناسب لهم دون إظهار المبالغ الفردية للمجموعة.",
    },
    demo: {
      title: "تجربة PlanCloser",
      description:
        "شاهد مثالاً لقرار جماعي ونزّل الخطة المؤكدة كموعد في التقويم.",
    },
    guest: {
      title: "تصويت الضيوف | PlanCloser",
      description:
        "راجع الخيارات المقترحة وأرسل توافرك وميزانيتك الخاصة.",
    },
    confirmed: {
      title: "الخطة المؤكدة | PlanCloser",
      description:
        "اطّلع على الخطة المختارة وتفاصيل الموعد وملخص القرار الإجمالي.",
    },
    login: {
      title: "دخول المنظم | PlanCloser",
      description:
        "سجّل الدخول برابط البريد الإلكتروني لإنشاء خطط المجموعات وإدارتها.",
    },
    create: {
      title: "إنشاء خطة | PlanCloser",
      description:
        "أنشئ خطة جماعية بخيارات محددة وموعد نهائي ورابط لتصويت الضيوف.",
    },
    dashboard: {
      title: "لوحة المنظم | PlanCloser",
      description:
        "راجع خططك وعدد الردود والمواعيد النهائية للتصويت في PlanCloser.",
    },
    hostPlan: {
      title: "إدارة خطة | PlanCloser",
      description:
        "راجع الردود وأدر حالة الخطة وموعدها النهائي في PlanCloser.",
    },
    trust: { title: "مركز الثقة | PlanCloser", description: "اعرف كيف تعمل خصوصية الميزانية وروابط الدعوة واختيار المنظم والتواصل مع الفريق." },
    privacy: {
      title: "الخصوصية | PlanCloser",
      description:
        "تعرّف على البيانات التي يدخلها المنظمون والضيوف وكيف تُستخدم الميزانيات وما يظهر عبر رابط الخطة.",
    },
    terms: {
      title: "الشروط | PlanCloser",
      description:
        "اقرأ آلية التصويت والقرار التلقائي وما لا تقدمه خدمة PlanCloser.",
    },
    notFound: {
      title: "الصفحة غير موجودة | PlanCloser",
      description: "تعذر العثور على الصفحة المطلوبة.",
    },
  },
};

function metadataKey(path: string): MetadataKey {
  if (path === "/") return "home";
  if (path === "/how-it-works") return "how";
  if (path === "/features") return "features";
  if (path === "/blog") return "blog";
  if (path === "/blog/why-group-plans-fall-apart") return "articleFall";
  if (path === "/blog/how-plancloser-chooses") return "articleChoice";
  if (path === "/blog/private-budget-voting") return "articleBudget";
  if (path === "/demo" || path === "/demo/confirmed") return "demo";
  if (path.startsWith("/p/")) return "guest";
  if (path.startsWith("/plan/") && path.endsWith("/confirmed"))
    return "confirmed";
  if (path === "/login") return "login";
  if (path === "/create") return "create";
  if (path === "/app") return "dashboard";
  if (path.startsWith("/app/plans/")) return "hostPlan";
  if (path === "/trust") return "trust";
  if (path === "/privacy") return "privacy";
  if (path === "/terms") return "terms";
  return "notFound";
}

function updatePageMetadata(metadata: PageMetadata) {
  document.title = metadata.title;
  document
    .querySelector<HTMLMetaElement>('meta[name="description"]')
    ?.setAttribute("content", metadata.description);
  document
    .querySelector<HTMLMetaElement>('meta[property="og:title"]')
    ?.setAttribute("content", metadata.title);
  document
    .querySelector<HTMLMetaElement>('meta[property="og:description"]')
    ?.setAttribute("content", metadata.description);
}

function App() {
  const [path, setPath] = useState(window.location.pathname);
  const { language } = useLanguage();
  useEffect(() => {
    const listener = () => setPath(window.location.pathname);
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
  }, []);
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [path]);
  const normalizedPath =
    path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  useEffect(() => {
    updatePageMetadata(PAGE_METADATA[language][metadataKey(normalizedPath)]);
  }, [normalizedPath, language]);
  const create = () => go("/create");
  if (normalizedPath === "/create")
    return (
      <RealCreate
        onBack={() => go("/")}
        onPublished={(planId) => go(`/app/plans/${planId}?published=1`)}
      />
    );
  if (normalizedPath === "/app")
    return (
      <OrganizerGate>
        <HostDashboard />
      </OrganizerGate>
    );
  if (normalizedPath.startsWith("/app/plans/")) {
    const planId = normalizedPath.slice("/app/plans/".length);
    return planId ? (
      <OrganizerGate>
        <HostPlan planId={planId} />
      </OrganizerGate>
    ) : (
      <NotFound />
    );
  }
  if (normalizedPath.startsWith("/p/")) {
    const token = normalizedPath.slice(3);
    if (!token) return <NotFound />;
    if (token === "demo-response")
      return <Guest onConfirmed={() => go("/plan/demo/confirmed")} />;
    return (
      <RealGuestFlow
        publicToken={token}
        onConfirmed={(t) => go(`/plan/${t}/confirmed`)}
      />
    );
  }
  if (
    normalizedPath.startsWith("/plan/") &&
    normalizedPath.endsWith("/confirmed")
  ) {
    const token = normalizedPath.slice(6, -10);
    if (!token) return <NotFound />;
    if (token === "demo") return <Confirmed />;
    return <RealConfirmed publicToken={token} />;
  }
  if (normalizedPath === "/demo" || normalizedPath === "/demo/confirmed") return <Confirmed />;
  if (normalizedPath === "/login") return <RealLogin />;
  if (normalizedPath === "/how-it-works") return <InfoPage kind="how" />;
  if (normalizedPath === "/features") return <InfoPage kind="features" />;
  if (normalizedPath === "/blog") return <InfoPage kind="blog" />;
  if (
    [
      "/blog/why-group-plans-fall-apart",
      "/blog/how-plancloser-chooses",
      "/blog/private-budget-voting",
    ].includes(normalizedPath)
  )
    return <Article slug={normalizedPath} />;
  if (normalizedPath === "/trust") return <Legal terms={false} trust />;
  if (normalizedPath === "/privacy") return <Legal terms={false} />;
  if (normalizedPath === "/terms") return <Legal terms />;
  if (normalizedPath === "/")
    return <Landing onCreate={create} onDemo={() => go("/demo")} />;
  return <NotFound />;
}
createRoot(document.getElementById("root")!).render(
  <>
    <App />
    <Analytics beforeSend={filterAnalyticsEvent} debug={false} />
  </>
);
