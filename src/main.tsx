import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Analytics } from "@vercel/analytics/react";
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
import { PlaceDiscovery } from "./components/place-discovery";
import { hydratePlaceOptions, type PlaceSuggestion } from "./places";
import { ensureOrganizerSession, requestOrganizerEmailRecovery } from "./organizer-auth";
import { buildPlanInviteMessage, buildPlanReminderMessage, whatsappShareUrl } from "./sharing";
import { buildIcs } from "../supabase/functions/_shared/ics";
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
async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    showToast("Copied to clipboard");
  } catch {
    showToast("Copy failed — select the link manually");
  }
}
async function shareText(value: string) {
  if (navigator.share) {
    await navigator.share({ title: "PlanCloser plan", text: value }).then(
      () => showToast("Shared successfully"),
      () => undefined,
    );
  } else await copyText(value);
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

function downloadDemoIcs(title: string, location: string, description: string) {
  const winner = demoResult.winner;
  const start = winner.option.startsAt;
  const end = new Date(start.getTime() + 90 * 60 * 1000);
  const calendar = buildIcs({
    id: "demo-" + start.toISOString().replace(/[-:.]/g, ""),
    title,
    description,
    location,
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    confirmationUrl: new URL("/demo", window.location.origin).href,
  });
  downloadCalendarFile(
    new Blob([calendar], { type: "text/calendar;charset=utf-8" }),
    safeCalendarFilename(winner.option.label),
  );
  showToast("Calendar file is ready");
}
async function downloadRemoteIcs(publicToken: string, title: string) {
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
    showToast("Calendar file is ready");
  } catch (e) {
    alert(e instanceof Error ? e.message : "Calendar export failed.");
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
    ?.setAttribute("content", theme === "dark" ? "#152831" : "#f8f7f2");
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
    const original = element.dataset.pcAriaOriginal ?? element.getAttribute("aria-label") ?? "";
    element.dataset.pcAriaOriginal = original;
    if (language === "ar" && ARABIC_TRANSLATIONS[original]) element.setAttribute("aria-label", ARABIC_TRANSLATIONS[original]);
    if (language === "en") element.setAttribute("aria-label", original);
  });
  document.querySelectorAll<HTMLElement>("[placeholder]").forEach((element) => {
    const original = element.dataset.pcPlaceholderOriginal ?? element.getAttribute("placeholder") ?? "";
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
function Nav({ onCreate }: { onCreate: () => void }) {
  const [signedIn, setSignedIn] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const mobilePanelRef = useRef<HTMLDivElement>(null);
  const { language } = useLanguage();
  const ar = language === "ar";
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
  return (
    <nav>
      <button
        className="brand"
        onClick={() => navTo("/")}
        aria-label={ar ? "الصفحة الرئيسية لـ PlanCloser" : "PlanCloser home"}
      >
        <BrandMark /> PlanCloser
      </button>
      <div className="navlinks">
        <a
          href="/how-it-works"
          onClick={(e) => {
            e.preventDefault();
            navTo("/how-it-works");
          }}
        >
          {ar ? "كيف يعمل" : "How it works"}
        </a>
        <a
          href="/features"
          onClick={(e) => {
            e.preventDefault();
            navTo("/features");
          }}
        >
          {ar ? "المزايا" : "Features"}
        </a>
        <a
          href="/blog"
          onClick={(e) => {
            e.preventDefault();
            navTo("/blog");
          }}
        >
          {ar ? "المدونة" : "Blog"}
        </a>
        <a
          href="/demo"
          onClick={(e) => {
            e.preventDefault();
            navTo("/demo");
          }}
        >
          {ar ? "تجربة" : "Demo"}
        </a>
      </div>
      <div className="nav-actions">
        <LanguageToggle />
        <ThemeToggle />
        {signedIn ? (
          <>
            <button className="text-btn" onClick={() => navTo("/app")}>
              Dashboard
            </button>
            <div className="account-menu">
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
      {mobileOpen && (
        <div
          ref={mobilePanelRef}
          id="mobile-primary-navigation"
          className="mobile-nav-popover"
          aria-label={ar ? "قائمة التنقل الرئيسية" : "Primary navigation"}
        >
          <LanguageToggle />
          <ThemeToggle />
          <a href="/how-it-works" onClick={() => setMobileOpen(false)}>
              {ar ? "كيف يعمل" : "How it works"}
          </a>
          <a href="/features" onClick={() => setMobileOpen(false)}>
              {ar ? "المزايا" : "Features"}
          </a>
          <a href="/blog" onClick={() => setMobileOpen(false)}>
              {ar ? "المدونة" : "Blog"}
          </a>
          <a href="/demo" onClick={() => setMobileOpen(false)}>
              {ar ? "تجربة" : "Demo"}
          </a>
          {signedIn ? (
            <>
              <a href="/app" onClick={() => setMobileOpen(false)}>
                Dashboard
              </a>
              <button onClick={logout}>Log out</button>
            </>
          ) : (
            <a href="/login" onClick={() => setMobileOpen(false)}>
                {ar ? "تسجيل الدخول" : "Log in"}
            </a>
          )}
          <button
            className="primary small"
            onClick={() => {
              setMobileOpen(false);
              onCreate();
            }}
          >
            {ar ? "أنشئ خطة" : "Start a plan"} <ArrowRight size={14} />
          </button>
        </div>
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
  return (
    <>
      <Nav onCreate={onCreate} />
      <main className="landing">
        <section className="hero">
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
                {ar ? "أنشئ خطة" : "Start a plan"} <ArrowRight size={16} />
              </button>
              <button className="secondary" onClick={onDemo}>
                {ar ? "جرّب العرض" : "Try the demo"} <ChevronRight size={16} />
              </button>
            </div>
          </div>
          <HomeDecisionWidget language={ar ? "ar" : "en"} onCreate={onCreate} />
          <div className="proof-row hero-proof-row">
            <span><UsersThree size={18} /> {ar ? "لا حسابات للضيوف" : "No accounts for guests"}</span>
            <span><ShieldCheck size={18} /> {ar ? "ميزانيات خاصة" : "Private budgets"}</span>
            <span><CheckCircle size={18} /> {ar ? "قرار تلقائي" : "Automatic decision"}</span>
          </div>
        </section>
        <section className="quick-steps" aria-label="How PlanCloser works">
          <div>
            <b>1</b>
            <span>
              <strong>Add a few options</strong>
              <small>Give the group real choices.</small>
            </span>
          </div>
          <div>
            <b>2</b>
            <span>
              <strong>Share one link</strong>
              <small>Friends vote privately.</small>
            </span>
          </div>
          <div>
            <b>3</b>
            <span>
              <strong>We confirm the best fit</strong>
              <small>No more group-chat limbo.</small>
            </span>
          </div>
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
  return (
    <section className="decision-story">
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
            >
              <span>{item.icon}</span>
              <strong>{item.label}</strong>
              <small>{item.meta}</small>
            </div>
            {i < 4 && (
              <span className="flow-line" aria-hidden="true" />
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
  const rows = HOME_EXAMPLE_ROWS.map((row) => ({
    ...row,
    budget: row.budgetCompatible,
    winner: row.sortOrder === homeExampleWinner.sortOrder,
  }));
  return (
    <section className="why-wins" aria-labelledby="why-wins-title">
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
        <div className="why-wins-table" role="table" aria-label="Example decision calculation">
          <div className="why-wins-row why-wins-head" role="row">
            <span role="columnheader">{ar ? "الخيار" : "Option"}</span>
            <span role="columnheader">{ar ? "متاح" : "Available"}</span>
            <span role="columnheader">{ar ? "ضمن الميزانية" : "Within budget"}</span>
            <span role="columnheader">{ar ? "كلاهما" : "Both"}</span>
          </div>
          {rows.map((row) => (
            <div className={`why-wins-row ${row.winner ? "is-winner" : ""}`} role="row" key={row.option}>
              <span role="cell">{row.option}</span>
              <span role="cell">{row.available}/4</span>
              <span role="cell">{row.budget}/4</span>
              <strong role="cell">{row.fit}/4</strong>
            </div>
          ))}
        </div>
        <div className="why-wins-result">
          <CheckCircle size={22} weight="fill" />
          <span>
            <strong>{ar ? "يفوز السبت · ٧:٣٠ مساءً" : "Saturday · 7:30 PM wins"}</strong>
            <small>{ar ? "٣ من أصل ٤ أشخاص متاحون وضمن الميزانية." : "3 of 4 people are both available and within budget."}</small>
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
  const useCases = [
    { icon: <ForkKnife />, label: "Dinners" },
    { icon: <Ticket />, label: "Bowling & activities" },
    { icon: <UsersThree />, label: "Meetups" },
    { icon: <CalendarCheck />, label: "Beach days" },
  ];
  return (
    <section className="use-case-strip" aria-label="PlanCloser use cases">
      <p>Built for the plans that stall in group chat.</p>
      <div>
        {useCases.map((item) => (
          <span key={item.label}>
            {item.icon} {item.label}
          </span>
        ))}
      </div>
    </section>
  );
}
function FeatureShowcase() {
  const features = [
    {
      icon: <UsersThree />,
      title: "Guests stay guests",
      text: "One link. No account or app required.",
      tone: "mint",
    },
    {
      icon: <ShieldCheck />,
      title: "Private by design",
      text: "Budgets stay hidden from hosts and guests.",
      tone: "yellow",
    },
    {
      icon: <Timer />,
      title: "Closes itself",
      text: "A deadline turns opinions into a decision.",
      tone: "coral",
    },
    {
      icon: <LinkSimple />,
      title: "Easy to share",
      text: "Send a secure link anywhere your group chats.",
      tone: "blue",
    },
    {
      icon: <CalendarCheck />,
      title: "Calendar-ready",
      text: "The confirmed plan exports in one tap.",
      tone: "violet",
    },
    {
      icon: <CheckCircle />,
      title: "Reason you can trust",
      text: "See exactly why the winning option fit best.",
      tone: "rose",
    },
  ];
  return (
    <section className="feature-showcase">
      <div className="section-heading">
        <Pill>Everything you need</Pill>
        <h2>
          Less coordination <em>More doing the thing</em>
        </h2>
      </div>
      <div className="feature-mosaic">
        {features.map((f, i) => (
          <article
            className={`feature-tile ${f.tone} feature-${i + 1}`}
            key={f.title}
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
function Confirmed() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const result = demoResult;
  const winner = result.winner;
  const planTitle = ar ? "برانش الأحد" : winner.option.label;
  const planLocation = ar ? "غرفة الحديقة" : winner.option.location;
  const planDate = formatDemoDate(winner.option.startsAt, language);
  const planTime = formatDemoTime(winner.option.startsAt, language);
  const details =
    planTitle + " — " + planDate + " · " + planTime + ", " + planLocation + ".";
  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="confirmed">
        <div className="confirmed-left">
          <Pill green>
            <Check size={12} /> Voting closed automatically
          </Pill>
          <h1>
            Decision made.
            <br />
            <em>Plan confirmed.</em>
          </h1>
          <p>
            Based on availability and budget fit, we picked the best option that
            works for the most people.
          </p>
          <div className="metric-row">
            <div>
              <b>{result.totalResponses}</b>
              <span>Total responses</span>
            </div>
            <div>
              <b>{Math.round((winner.fit / result.totalResponses) * 100)}%</b>
              <span>{ar ? "أفضل توافق" : "Best match rate"}</span>
              <small>
                {winner.fit} {ar ? "من" : "of"} {result.totalResponses} {ar ? "أشخاص" : "people fit"}
              </small>
            </div>
            <div>
              <b>
                {Math.round(
                  (winner.budgetCompatible / result.totalResponses) * 100,
                )}
                %
              </b>
              <span>{ar ? "ضمن الميزانية" : "Within budget"}</span>
              <small>
                {winner.budgetCompatible} {ar ? "من" : "of"} {result.totalResponses} {ar ? "ضمن الميزانية" : "within budget"}
              </small>
            </div>
          </div>
          <div className="winner-note">
            <Check size={19} />
            <span>
              <b>
                {ar
                  ? planDate + " · " + planTime + " يناسب معظم الأشخاص"
                  : planDate + " · " + planTime + " works for the most people"}
              </b>
              <small>{winner.reason}</small>
            </span>
          </div>
        </div>
        <div className="confirmed-card">
          <Pill>{ar ? "مثال توضيحي" : "Demo example"}</Pill>
          <Pill green>Confirmed</Pill>
          <div className="confirmed-title">
            <div>
              <h3>{planTitle}</h3>
              <span>
                {planDate} · {planTime} ·{" "}
                {winner.option.cost} <bdi dir="ltr">SAR</bdi> ·{" "}
                {result.totalResponses} {ar ? "أشخاص" : "people"}
              </span>
            </div>
            <div className="photo food" />
          </div>
          <div className="why">
            <Sparkles size={17} />
            <span>
              <b>Selected because it works for the most people</b>
              <small>{winner.reason}</small>
            </span>
          </div>
          <div className="card-actions">
            <button
              className="primary"
              onClick={() =>
                downloadDemoIcs(
                  planTitle,
                  planLocation,
                  ar ? "خطة تجريبية مؤكدة" : "Confirmed sample plan",
                )
              }
            >
              <Download size={14} /> Add to calendar
            </button>
            <button className="secondary" onClick={() => copyText(details)}>
              <Copy size={14} /> Copy details
            </button>
            <button className="secondary" onClick={() => shareText(details)}>
              <Share2 size={14} /> Share final plan
            </button>
          </div>
          <h4 className="other-title">Other options</h4>
          {result.results.slice(1).map((r) => (
            <div className="rejected" key={r.option.id}>
              <div className="photo food" />
              <span>
                <b>
                  {formatDemoDate(r.option.startsAt, language)} ·{" "}
                  {formatDemoTime(r.option.startsAt, language)}
                </b>
                <small>
                  {ar
                    ? r.fit + " أشخاص يمكنهم الحضور"
                    : r.fit + " people could attend"}
                </small>
              </span>
              <strong>
                {Math.round((r.fit / result.totalResponses) * 100)}%
              </strong>
            </div>
          ))}
        </div>
      </main>
    </>
  );
}
type CreateOptionInput = {
  date: string;
  time: string;
  location: string;
  cost: string;
  placeName?: string;
  placeCategory?: string;
  placeProvider?: string;
  placeProviderId?: string;
  placeLatitude?: number | null;
  placeLongitude?: number | null;
  placePriceLevel?: string;
};
type CreateDraft = {
  title: string;
  description: string;
  location: string;
  discoveryCity: string;
  currency: string;
  expectedParticipants: string;
  closeAt: string;
  optionInputs: CreateOptionInput[];
};
const CREATE_DRAFT_KEY = "plancloser:create-draft:v2";
function newOptionInput(index: number): CreateOptionInput {
  const date = new Date(Date.now() + (7 + index) * 86400000);
  date.setHours(index % 2 ? 19 : 18, 0, 0, 0);
  return {
    date: date.toISOString().slice(0, 10),
    time: `${String(date.getHours()).padStart(2, "0")}:00`,
    location: "",
    cost: "",
  };
}
function loadCreateDraft(): CreateDraft | null {
  try {
    const value = sessionStorage.getItem(CREATE_DRAFT_KEY);
    if (!value) return null;
    const parsed = JSON.parse(value) as Partial<CreateDraft>;
    if (!Array.isArray(parsed.optionInputs)) return null;
    return {
      title: typeof parsed.title === "string" ? parsed.title : "",
      description:
        typeof parsed.description === "string" ? parsed.description : "",
      location: typeof parsed.location === "string" ? parsed.location : "",
      discoveryCity: typeof parsed.discoveryCity === "string" ? parsed.discoveryCity : "Madinah",
      currency:
        typeof parsed.currency === "string" ? parsed.currency : "SAR",
      expectedParticipants:
        typeof parsed.expectedParticipants === "string"
          ? parsed.expectedParticipants
          : "",
      closeAt: typeof parsed.closeAt === "string" ? parsed.closeAt : "",
      optionInputs: parsed.optionInputs.slice(0, 5).map((item, index) => ({
        ...newOptionInput(index),
        ...(item && typeof item === "object" ? item : {}),
        ...(item && typeof item === "object" && item.placeProvider === "google"
          ? { placeName: undefined, placeLatitude: null, placeLongitude: null, placePriceLevel: undefined }
          : {}),
      })),
    };
  } catch {
    return null;
  }
}
function RealCreate({
  onBack,
  onPublished,
}: {
  onBack: () => void;
  onPublished: (planId: string, token: string) => void;
}) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const initialDraft = useRef(loadCreateDraft()).current;
  const [step, setStep] = useState(1);
  const [title, setTitle] = useState(initialDraft?.title ?? "");
  const [description, setDescription] = useState(
    initialDraft?.description ?? "",
  );
  const [location, setLocation] = useState(initialDraft?.location ?? "");
  const [discoveryCity, setDiscoveryCity] = useState(initialDraft?.discoveryCity ?? "Madinah");
  const [currency, setCurrency] = useState(initialDraft?.currency ?? "SAR");
  const [expectedParticipants, setExpectedParticipants] = useState(
    initialDraft?.expectedParticipants ?? "",
  );
  const [closeAt, setCloseAt] = useState(() => {
    if (initialDraft?.closeAt) return initialDraft.closeAt;
    const d = new Date(Date.now() + 3 * 86400000);
    return `${d.toISOString().slice(0, 10)}T20:00`;
  });
  const [optionInputs, setOptionInputs] = useState<CreateOptionInput[]>(() =>
    initialDraft?.optionInputs?.length && initialDraft.optionInputs.length >= 2
      ? initialDraft.optionInputs
      : [newOptionInput(0), newOptionInput(1), newOptionInput(2)],
  );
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
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    sessionStorage.setItem(
      CREATE_DRAFT_KEY,
      JSON.stringify({
        title,
        description,
        location,
        discoveryCity,
        currency,
        expectedParticipants,
        closeAt,
        optionInputs: optionInputs.map((item) => item.placeProvider === "google"
          ? { ...item, placeName: undefined, placeLatitude: null, placeLongitude: null, placePriceLevel: undefined }
          : item),
      } satisfies CreateDraft),
    );
  }, [
    title,
    description,
    location,
    discoveryCity,
    currency,
    expectedParticipants,
    closeAt,
    optionInputs,
  ]);
  function updateOption(
    index: number,
    key: "date" | "time" | "location" | "cost",
    value: string,
  ) {
    setOptionInputs((current) =>
      current.map((item, i) =>
        i === index ? { ...item, [key]: value } : item,
      ),
    );
  }
  function validateDetails() {
    const expected = Number(expectedParticipants);
    if (!title.trim()) throw new Error("Add an activity name.");
    if (title.trim().length > 200)
      throw new Error("Keep the activity name under 200 characters.");
    if (!Number.isInteger(expected) || expected < 2 || expected > 500)
      throw new Error("Enter an expected group size between 2 and 500.");
  }
  function parsedOptions() {
    if (optionInputs.length < 2 || optionInputs.length > 5)
      throw new Error("Add between two and five options.");
    return optionInputs.map((item) => {
      const startsAt = new Date(`${item.date}T${item.time}`);
      const cost = Number(item.cost);
      if (
        Number.isNaN(startsAt.getTime()) ||
        startsAt <= new Date() ||
        !item.cost.trim() ||
        !Number.isFinite(cost) ||
        cost < 0 ||
        cost > 1_000_000
      ) {
        throw new Error("Check each future date, time, and estimated cost. Choose Free, a price tier, or enter a custom amount.");
      }
      return {
        starts_at: startsAt.toISOString(),
        location: item.location.trim() || location.trim() || null,
        estimated_cost_minor: Math.round(cost * 100),
        place_name: null,
        place_category: item.placeProvider === "google" ? item.placeCategory || null : null,
        place_provider: item.placeProvider || null,
        place_provider_id: item.placeProviderId || null,
        place_latitude: null,
        place_longitude: null,
        place_price_level: null,
      };
    });
  }
  function addDiscoveredPlace(place: PlaceSuggestion) {
    setOptionInputs((current) => {
      let index = current.findIndex((item) => !item.placeName && !item.location);
      if (index < 0 && current.length < 5) {
        index = current.length;
        return [...current, {
          ...newOptionInput(index),
          location: "",
          placeName: place.name,
          placeCategory: place.categoryId,
          placeProvider: place.provider,
          placeProviderId: place.id,
          placeLatitude: place.latitude,
          placeLongitude: place.longitude,
          placePriceLevel: place.priceLevel,
        }];
      }
      if (index < 0) return current;
      return current.map((item, i) => i === index ? {
        ...item,
        location: item.location,
        placeName: place.name,
        placeCategory: place.categoryId,
        placeProvider: place.provider,
        placeProviderId: place.id,
        placeLatitude: place.latitude,
        placeLongitude: place.longitude,
        placePriceLevel: place.priceLevel,
      } : item);
    });
  }
  function validateDeadline(payload = parsedOptions()) {
    const deadline = new Date(closeAt);
    const earliestOption = Math.min(
      ...payload.map((item) => new Date(item.starts_at).getTime()),
    );
    if (
      Number.isNaN(deadline.getTime()) ||
      deadline <= new Date() ||
      deadline.getTime() >= earliestOption
    ) {
      throw new Error(
        "Choose a voting deadline after now and before the first option.",
      );
    }
  }
  function advance(nextStep: number) {
    try {
      setError("");
      if (step === 1) validateDetails();
      if (step === 2) parsedOptions();
      if (step === 3) validateDeadline();
      setStep(nextStep);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check the plan details.");
    }
  }
  async function publish() {
    setBusy(true);
    setError("");
    try {
      const client = requireSupabase();
      validateDetails();
      const deadline = new Date(closeAt);
      const payload = parsedOptions();
      validateDeadline(payload);
      let requestKey = sessionStorage.getItem("plancloser:create-request:v1") ?? "";
      if (!requestKey) {
        requestKey = secureToken();
        sessionStorage.setItem("plancloser:create-request:v1", requestKey);
      }
      const { data, error: rpcError } = await client.rpc(
        "create_plan_with_options_idempotent",
        {
          p_request_key: requestKey,
          p_title: title.trim(),
          p_description: description.trim() || null,
          p_location: location.trim() || null,
          p_currency: currency.trim().toUpperCase(),
          p_expected_participants: Number(expectedParticipants),
          p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          p_closes_at: deadline.toISOString(),
          p_options: payload,
        },
      );
      if (rpcError) throw rpcError;
      sessionStorage.removeItem(CREATE_DRAFT_KEY);
      sessionStorage.removeItem("plancloser:create-request:v1");
      onPublished(data.id, data.public_token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to create plan.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="workspace">
        <div className="page-head">
          <div>
            <button className="back" onClick={onBack}>
              ← Back
            </button>
            <h2>Create your plan</h2>
            <p>Get everyone aligned with a few simple options.</p>
          </div>
          <div className="stepper" aria-label="Plan creation progress">
            {[1, 2, 3, 4].map((n) => (
              <span className={step === n ? "current" : ""} key={n}>
                {n}
              </span>
            ))}
          </div>
        </div>
        <div className="create-grid">
          <div className="panel form-panel">
            <Pill>Step {step} of 4</Pill>
            {step === 1 && (
              <>
                <h3>What are you doing?</h3>
                <label>
                  Activity name
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      maxLength={200}
                      autoComplete="off"
                    />
                </label>
                <label>
                  Description <small>Optional</small>
                  <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Add a little context for your guests..."
                      maxLength={2000}
                  />
                </label>
                <label>
                  Default location <small>Optional</small>
                  <input
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="e.g. The Garden Room"
                      maxLength={240}
                  />
                </label>
                <PlaceDiscovery
                  language={ar ? "ar" : "en"}
                  city={discoveryCity}
                  onCityChange={(city) => {
                    setDiscoveryCity(city);
                    if (["Madinah", "Riyadh", "Jeddah"].includes(city)) setCurrency("SAR");
                    else if (city === "Dubai") setCurrency("AED");
                    else if (city === "London") setCurrency("GBP");
                  }}
                  availableSlots={optionInputs.filter((item) => !item.placeName && !item.location).length + (5 - optionInputs.length)}
                  onAddPlace={addDiscoveredPlace}
                />
                <div className="field-row">
                  <label>
                    Currency
                    <select
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                    >
                      <option value="SAR">SAR — Saudi riyal</option>
                      <option value="AED">AED — UAE dirham</option>
                      <option value="USD">USD — US dollar</option>
                      <option value="EUR">EUR — Euro</option>
                      <option value="GBP">GBP — British pound</option>
                    </select>
                  </label>
                  <label>
                    Guest response limit
                    <input
                      type="number"
                      min="2"
                      max="500"
                      value={expectedParticipants}
                      onChange={(e) => setExpectedParticipants(e.target.value)}
                      placeholder="8"
                      required
                    />
                    <span className="field-hint">
                      The invite accepts up to this many distinct responses.
                    </span>
                  </label>
                </div>
                {error && (
                  <p role="alert" className="form-error">
                    {error}
                  </p>
                )}
                <button
                  className="primary full"
                  onClick={() => advance(2)}
                >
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
                {optionInputs.map((item, i) => (
                  <div className="option-line option-line-rich" key={i}>
                    <b>{item.placeName ? `${item.placeName}` : `Option ${i + 1}`}</b>
                    <input
                      aria-label={`Option ${i + 1} date`}
                      type="date"
                      value={item.date}
                      onChange={(e) => updateOption(i, "date", e.target.value)}
                    />
                    <input
                      aria-label={`Option ${i + 1} time`}
                      type="time"
                      value={item.time}
                      onChange={(e) => updateOption(i, "time", e.target.value)}
                    />
                    <input
                      aria-label={`Option ${i + 1} location`}
                      placeholder="Location"
                      value={item.location}
                      maxLength={240}
                      onChange={(e) =>
                        updateOption(i, "location", e.target.value)
                      }
                    />
                    <div className="option-cost-editor">
                    <label className="field-hint">Estimated cost per person (~{currency})
                    <input
                      aria-label={`Option ${i + 1} cost`}
                      type="number"
                      min="0"
                      max="1000000"
                      step="0.01"
                      placeholder="Custom amount"
                      data-option-cost={i}
                      value={item.cost}
                      onChange={(e) => updateOption(i, "cost", e.target.value)}
                    />
                    </label>
                    <div className="price-quick-picks" role="group" aria-label={`Option ${i + 1} estimated price shortcuts`}>
                      {[{ label: "Free", value: "0" }, { label: `~35 ${currency}`, value: "35" }, { label: `~65 ${currency}`, value: "65" }, { label: `~100+ ${currency}`, value: "100" }].map((tier) => (
                        <button type="button" key={tier.value} className={item.cost === tier.value ? "chosen" : ""} aria-pressed={item.cost === tier.value} onClick={() => updateOption(i, "cost", tier.value)}>{tier.label}</button>
                      ))}
                      <button type="button" className={item.cost !== "0" && item.cost !== "35" && item.cost !== "65" && item.cost !== "100" ? "chosen" : ""} aria-pressed={item.cost !== "0" && item.cost !== "35" && item.cost !== "65" && item.cost !== "100"} onClick={() => {
                        if (["0", "35", "65", "100"].includes(item.cost)) updateOption(i, "cost", "");
                        window.setTimeout(() => document.querySelector<HTMLInputElement>(`[data-option-cost="${i}"]`)?.focus(), 0);
                      }}>Custom amount</button>
                    </div>
                    <small className="field-hint">Prices are estimates, not quotes. {item.placePriceLevel && item.placePriceLevel !== "UNSPECIFIED" ? `Provider price level: ${item.placePriceLevel.toLowerCase().replace(/_/g, " ")}.` : ""}</small>
                    </div>
                  </div>
                ))}
                <div className="option-actions">
                  {optionInputs.length < 5 && (
                    <button
                      className="secondary"
                      onClick={() =>
                        setOptionInputs((current) => [
                          ...current,
                          newOptionInput(current.length),
                        ])
                      }
                    >
                      Add option
                    </button>
                  )}
                  {optionInputs.length > 2 && (
                    <button
                      className="text-btn"
                      onClick={() =>
                        setOptionInputs((current) => current.slice(0, -1))
                      }
                    >
                      Remove last option
                    </button>
                  )}
                </div>
                {error && (
                  <p role="alert" className="form-error">
                    {error}
                  </p>
                )}
                <button
                  className="primary full"
                  onClick={() => advance(3)}
                >
                  Continue <ArrowRight size={16} />
                </button>
              </>
            )}
            {step === 3 && (
              <>
                <h3>When should voting close?</h3>
                <p className="muted">
                  Choose a closing time so everyone knows when the decision will be made.
                </p>
                <div className="review deadline-review">
                  <Timer size={24} />
                  <label>
                    Voting deadline
                    <input
                      type="datetime-local"
                      value={closeAt}
                      onChange={(e) => setCloseAt(e.target.value)}
                    />
                  </label>
                  <p className="deadline">
                    Guests see this in your local timezone (
                    {Intl.DateTimeFormat().resolvedOptions().timeZone}).
                  </p>
                </div>
                {error && (
                  <p role="alert" className="form-error">
                    {error}
                  </p>
                )}
                <button
                  className="primary full"
                  onClick={() => advance(4)}
                >
                  Review plan <ArrowRight size={16} />
                </button>
              </>
            )}
            {step === 4 && (
              <>
                <h3>Review and publish</h3>
                <div className="review">
                  <Pill green>Ready to share</Pill>
                  <h4>{title || "Untitled plan"}</h4>
                  <p>
                    {optionInputs.length} options · {currency.toUpperCase()} · Budget answers
                    private
                  </p>
                  <p className="deadline">
                    Voting closes {new Date(closeAt).toLocaleString()}.
                  </p>
                </div>
                {error && (
                  <p role="alert" className="muted">
                    {error}
                  </p>
                )}
                <button
                  className="primary full"
                  disabled={busy}
                  onClick={publish}
                >
                  {busy ? "Creating…" : "Create plan & get link"}{" "}
                  {!busy && <ArrowRight size={16} />}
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
              Your secure guest link appears after publishing <Copy size={15} />
            </div>
            <div className="share-stats">
              <b>
                0/0 <span>responses</span>
              </b>
              <strong>Open</strong>
            </div>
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
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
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
  }, [publicToken]);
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
  const details = `${data.title} — ${winningOption.label}, ${winningOption.date} at ${winningOption.time}, ${winningOption.location}.`;
  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="confirmed">
        <div className="confirmed-left">
          <Pill green>
            <Check size={12} /> {isOrganizerOverride ? "Organizer override" : "Voting closed"}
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
              <div><b>{total}</b><span>Responses received</span></div>
            </div>
          ) : (
            <div className="metric-row">
              <div><b>{total}</b><span>Total responses</span></div>
              <div>
                <b>{total ? Math.round((availabilityCount / total) * 100) : 0}%</b>
                <span>Available to attend</span>
              </div>
              <div>
                <b>{hasBudgetAggregate ? `${Math.round(((winnerResult?.budget_compatible_count ?? 0) / total) * 100)}%` : "Private"}</b>
                <span>{hasBudgetAggregate ? "Budget alignment" : "Budget aggregate hidden"}</span>
              </div>
            </div>
          )}
          <div className="winner-note">
            <Check size={19} />
            <span>
              <b>{isOrganizerOverride ? "Organizer-selected option" : `${winningOption.date} · ${winningOption.time} was selected by the decision rules`}</b>
              <small>{isOrganizerOverride ? "The group did not vote this option into a consensus result." : `${availabilityCount} of ${total} respondents were available. Budget-derived fit details remain private.`}</small>
            </span>
          </div>
        </div>
        <div className="confirmed-card">
          <Pill green>{isOrganizerOverride ? "Organizer override" : "Confirmed"}</Pill>
          <div className="confirmed-title">
            <div>
              <h3>{winningOption.label}</h3>
              <span>
                {winningOption.date} · {winningOption.time} ·{" "}
                {formatMoney(winningOption.cost, data.currency)} · {total} responses
              </span>
            </div>
            <div className="photo food" />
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
              className="primary"
              onClick={() => downloadRemoteIcs(publicToken, data.title)}
            >
              <Download size={14} /> Add to calendar
            </button>
            <button className="secondary" onClick={() => copyText(details)}>
              <Copy size={14} /> Copy details
            </button>
            <button className="secondary" onClick={() => shareText(details)}>
              <Share2 size={14} /> Share final plan
            </button>
          </div>
          <h4 className="other-title">Other options</h4>
          {(data.finalization?.results ?? [])
            .filter((r: any) => r.option_id !== winner.id)
            .map((r: any) => {
              const o = data.options.find((x: any) => x.id === r.option_id);
              return (
                <div className="rejected" key={r.option_id}>
                  <div className="photo food" />
                  <span>
                    <b>
                      {o
                        ? `${formatDate(o.starts_at)} · ${formatTime(o.starts_at)}`
                        : "Alternative option"}
                    </b>
                    <small>
                      {isOrganizerOverride ? "Not selected by the organizer." : Number.isFinite(r.fit_count)
                        ? `${r.fit_count} people could attend within budget`
                        : `${r.availability_count ?? 0} people were available`}
                    </small>
                  </span>
                  <strong>
                    {isOrganizerOverride ? "—" : Number.isFinite(r.fit_count) && total
                      ? `${Math.round((r.fit_count / total) * 100)}%`
                      : "Private"}
                  </strong>
                </div>
              );
            })}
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
  const [plan, setPlan] = useState<any>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [selected, setSelected] = useState<Record<string, "yes" | "maybe" | "no">>({});
  const [name, setName] = useState("");
  const [budget, setBudget] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);
  const [hasResponse, setHasResponse] = useState(false);
  const [recoveryUnavailable, setRecoveryUnavailable] = useState(false);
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
          const initial = Object.fromEntries((hydratedPlan.options ?? []).map((o: any) => [o.id, "no"]));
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
  if (plan.status !== "OPEN")
    return (
      <main className="guest-shell">
        <div className="guest-card center">
          <Pill green={plan.status === "CONFIRMED"}>
            {plan.status === "CONFIRMED"
              ? "Voting closed"
              : "Voting unavailable"}
          </Pill>
          <h2>
            {plan.status === "CONFIRMED"
              ? "This plan is confirmed."
              : "Voting is closed."}
          </h2>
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
          <h2>You’re all set.</h2>
          <p>
            Your response is private. Return to this link to check the result when voting closes.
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
        <h2>{plan.title}</h2>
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
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Maya Chen"
              maxLength={120}
              autoComplete="name"
            />
          </label>
        </div>
        <div className="guest-section">
          <h4 id="availability-question">Which times work for you?</h4>
          <div role="group" aria-labelledby="availability-question">
          {guestOptions.map((o: any) => (
            <div className="vote-option" key={o.id}>
              <span><b>{o.name || o.date}</b><small>{o.name ? `${o.date} · ${o.time} · ` : ""}{o.location}</small></span>
              <strong>{o.time}</strong>
              <div className="availability-choice" role="group" aria-label={`Availability for ${o.date} ${o.time}`}>
                {(["yes", "maybe", "no"] as const).map((choice) => (
                  <button key={choice} type="button" className={selected[o.id] === choice ? "chosen" : ""} aria-pressed={selected[o.id] === choice} onClick={() => setSelected((s) => ({ ...s, [o.id]: choice }))}>
                    {choice === "yes" ? "Yes" : choice === "maybe" ? "If needed" : "No"}
                  </button>
                ))}
              </div>
            </div>
          ))}
          </div>
        </div>
        <div className="guest-section">
          <label>
            Note for the organizer <small>Optional</small>
            <span className="field-hint">Only the organizer can see this note.</span>
            <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} placeholder="e.g. Arriving a little later" />
          </label>
        </div>
        <div className="guest-section">
          <h4>What’s your budget per person?</h4>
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
            <LockKeyhole size={14} /> Your budget is private. The organizer and
            other guests can’t see it.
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
            recoveryUnavailable ||
            !name.trim() ||
            budget === null ||
            !Number.isFinite(budget) ||
            budget < 0
          }
          onClick={save}
        >
          {busy
            ? "Saving…"
            : hasResponse
              ? "Replace saved response"
              : "Submit response"}{" "}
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
        <a className="footer-contact" href="mailto:plancloserofficial@gmail.com">
          {ar ? "تواصل معنا" : "Get in touch"} <ArrowRight size={15} />
        </a>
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
function InfoPage({ kind }: { kind: "how" | "features" | "blog" }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const isHow = kind === "how";
  const isFeatures = kind === "features";
  const title = isHow
    ? "From “what works?” to “it’s confirmed”"
    : isFeatures
      ? "Everything groups need to decide"
      : "Ideas for making group plans easier";
  const intro = isHow
    ? "PlanCloser removes the last mile of group coordination with a simple, private decision flow."
    : isFeatures
      ? "A focused tool for turning vague group messages into a clear, confirmed plan."
      : "Practical notes on group decisions, private budgets, and better coordination.";
  const items = isHow
    ? [
        "Create a plan",
        "Add up to 5 options",
        "Share the guest link",
        "Guests vote without accounts",
        "Availability + private budget are evaluated",
        "PlanCloser selects the strongest option",
        "Everyone gets the confirmed plan",
      ]
    : isFeatures
      ? [
          "Account-free guest voting",
          "Private budget voting",
          "Automatic decision making",
          "Automatic voting deadlines",
          "Shareable invite links",
          "Responsive guest experience",
          "Confirmed plan page",
          "Calendar export",
          "Host dashboard",
          "Editable responses before closing",
          "Transparent decision reasoning",
        ]
      : [
          "Why group plans stall",
          "How PlanCloser chooses the best option",
          "How private budget voting works",
        ];
  const descriptions = isHow
    ? [
        "Name the plan, add the essentials, and set a clear voting deadline.",
        "Offer a focused shortlist so the group can compare realistic choices.",
        "Send one secure link in any chat—no separate invitations to manage.",
        "Friends share availability and budget comfort without creating accounts.",
        "Each response is checked for time and affordability while budgets stay private.",
        "The decision engine ranks every option using transparent, consistent rules.",
        "Everyone lands on the same confirmed choice, ready to save or share.",
      ]
    : isFeatures
      ? [
          "Guests open the shared link and vote immediately—no signup or app download.",
          "Each person sets a comfort limit that stays hidden from the organizer and group.",
          "PlanCloser closes the loop by selecting the option with the strongest overall fit.",
          "Set a closing time so everyone knows when the decision will be made.",
          "One secure invite works in WhatsApp, iMessage, email, or wherever your group talks.",
          "A calm, mobile-first voting flow makes responding easy on any screen.",
          "The winner, timing, location, and reasoning appear together in one clear summary.",
          "Add the confirmed choice to your calendar without copying details by hand.",
          "Organizers can review live participation, deadlines, and active plans at a glance.",
          "Guests can revise their availability or budget until voting officially closes.",
          "See the availability and affordability signals that made the winning option strongest.",
        ]
      : [
          "Plans can stall between “what works?” and a clear answer. Here are a few coordination patterns that leave the organizer without a decision.",
          "PlanCloser uses a transparent deterministic order: fit, availability, budget coverage, cost, then original order.",
          "Private budgets let people answer honestly without turning money into a public negotiation.",
        ];
  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="workspace info-page">
        <Pill>{isHow ? "How it works" : isFeatures ? "Features" : "Blog"}</Pill>
        <h1>{title}</h1>
        <p className="lead">{intro}</p>
        <div className="info-grid">
          {items.map((x, i) => {
            const content = (
              <>
                <b>{String(i + 1).padStart(2, "0")}</b>
                <h3>{x}</h3>
                <p>{descriptions[i]}</p>
                {kind === "blog" && (
                  <span className="text-link">
                    Read article <ArrowRight size={14} />
                  </span>
                )}
              </>
            );
            if (kind === "blog") {
              const articlePaths = [
                "/blog/why-group-plans-fall-apart",
                "/blog/how-plancloser-chooses",
                "/blog/private-budget-voting",
              ];
              return (
                <a
                  className="panel info-card info-card-link"
                  href={articlePaths[i]}
                  key={x}
                >
                  {content}
                </a>
              );
            }
            return (
              <article className="panel info-card info-card-static" key={x}>
                {content}
              </article>
            );
          })}
        </div>
        {isHow && (
          <section className="decision-rules" aria-labelledby="decision-rules-title">
            <Pill>{ar ? "قواعد واضحة" : "Clear decision rules"}</Pill>
            <h2 id="decision-rules-title">
              {ar ? "كيف نختار الخطة؟" : "How the winner is chosen"}
            </h2>
            <p>
              {ar
                ? "نختار أولاً الخيار الذي يناسب أكبر عدد من الأشخاص المتاحين وضمن ميزانيتهم. وعند التعادل، نستخدم الترتيب التالي:"
                : "First we choose the option that works for the most people who are available and within budget. Ties follow this order:"}
            </p>
            <ol>
              <li>{ar ? "عدد أكبر من الأشخاص المتاحين" : "More people available"}</li>
              <li>{ar ? "تغطية أكبر للميزانية" : "More people within budget"}</li>
              <li>{ar ? "التكلفة التقديرية الأقل" : "Lower estimated cost"}</li>
              <li>{ar ? "الترتيب الأصلي للخيار" : "Original option order"}</li>
            </ol>
            <p className="decision-rules-note">
              {ar
                ? "تبقى مبالغ الميزانية الفردية خاصة؛ وتُستخدم فقط في الحساب."
                : "Individual budget amounts stay private and are used only in the calculation."}
            </p>
          </section>
        )}
        <PublicCta
          ar={ar}
          title={
            ar
              ? "حوّل النقاش إلى خطة مؤكدة"
              : kind === "blog"
                ? "See the decision rules in action"
                : "See how a group reaches one clear choice"
          }
          description={
            ar
              ? "استكشف مثالاً مكتملاً، ثم ابدأ خطة عندما تكون مستعداً."
              : "Explore a completed example, then start a plan when you’re ready."
          }
        />
      </main>
      <Footer />
    </>
  );
}
function Article({ slug }: { slug: string }) {
  const content = slug.includes("fall")
    ? [
        "Why group plans stall",
        "A group plan can stall even when everyone cares. Often, each person is answering a slightly different question in a different message.",
        "The host becomes the translator, collecting vague preferences and trying to reconcile time, cost, and social pressure. A better flow asks the same concrete questions of everyone, privately, before the host has to decide.",
        "PlanCloser narrows the conversation to a few options, makes budget compatibility safe to answer, and closes with a decision the group can act on.",
        "The important shift is from collecting opinions to collecting decisions. “Maybe” is comfortable in a chat, but it leaves the organizer with the same problem they started with: choosing for everyone.",
        "A short list, a deadline, and one explainable result give the group a clear way forward without turning a simple dinner into a project.",
      ]
    : slug.includes("chooses")
      ? [
          "How PlanCloser chooses the best option",
          "PlanCloser does not guess and it does not use opaque weighting. For every candidate option it counts who is available, who can afford it, and who satisfies both conditions.",
          "The winner is the option with the highest fit count. Ties are resolved by availability, budget coverage, lower cost, and then original option order. That makes the result predictable and auditable.",
          "For example, an option that works for three people within budget beats one that works for two, even if the second option is cheaper. If two options fit the same number of people, the tie-breakers make the choice consistent rather than subjective.",
          "The final page shows the same summary the engine used: how many people fit, how many were available, and why the other options came second.",
        ]
      : [
          "How private budget voting works",
          "Budget conversations can make people answer strategically or stay silent. Private budget voting lets each guest share a genuine comfort limit without exposing it to the host or other guests.",
          "The decision engine sees the budget server-side and returns only aggregate compatibility counts. The organizer can understand the result without learning who entered which amount.",
          "Guests are not asked to choose a public budget tier or justify their number. They simply enter the most they would be comfortable spending per person, while the rest of the group sees only the result of the calculation.",
          "That keeps affordability part of the decision without making money the topic of the conversation.",
        ];
  const { language } = useLanguage();
  const ar = language === "ar";
  const wordCount = content.slice(1).join(" ").trim().split(/\s+/).filter(Boolean).length;
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 200));
  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="workspace article">
        <Pill>PlanCloser notes</Pill>
        <h1>{content[0]}</h1>
        <div className="article-meta">
          <span>{ar ? "بقلم فريق PlanCloser" : "By the PlanCloser team"}</span>
          <span aria-hidden="true">·</span>
          <span>{ar ? `${readingMinutes} دقيقة للقراءة` : `About ${readingMinutes} min read`}</span>
        </div>
        {content.slice(1).map((p) => (
          <p key={p}>{p}</p>
        ))}
        <PublicCta
          ar={ar}
          title={ar ? "شاهد القرار العملي" : "See a finished decision"}
          description={
            ar
              ? "جرّب مثالاً مكتملاً لتعرف كيف تتحول الردود إلى خطة واضحة."
              : "Walk through a completed example to see how responses become one clear plan."
          }
        />
        <button className="secondary" onClick={() => go("/blog")}>
          ← Back to blog
        </button>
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
              aria-label="Close confirmation"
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
function Legal({ terms }: { terms: boolean }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const privacySections = [
    {
      enTitle: "Service operator",
      arTitle: "مشغّل الخدمة",
      enBody:
        "PlanCloser is operated by Fahd and Co LLC. For privacy questions or deletion requests, contact the operator using the details below.",
      arBody:
        "تدير Fahd and Co LLC خدمة PlanCloser. للاستفسارات المتعلقة بالخصوصية أو طلبات الحذف، تواصل مع المشغّل عبر بيانات الاتصال أدناه.",
    },
    {
      enTitle: "Information organizers enter",
      arTitle: "المعلومات التي يدخلها المنظمون",
      enBody:
        "Organizers use an email address to sign in. They enter a plan title, optional description and default location, currency, optional group size, a voting deadline, and each option’s date, time, location, and estimated cost.",
      arBody:
        "يستخدم المنظمون عنوان بريد إلكتروني لتسجيل الدخول. ويدخلون عنوان الخطة ووصفاً وموقعاً افتراضياً عند الحاجة، والعملة وحجم المجموعة اختيارياً وموعد انتهاء التصويت وتاريخ كل خيار ووقته وموقعه وتكلفته التقديرية.",
    },
    {
      enTitle: "Information guests enter",
      arTitle: "المعلومات التي يدخلها الضيوف",
      enBody:
        "Guests do not create accounts. The current response form asks for a name, which options they can attend, and the highest amount they are comfortable spending per person. It does not ask guests for an email address.",
      arBody:
        "لا ينشئ الضيوف حسابات. ويطلب نموذج الرد الحالي الاسم والخيارات التي يمكنهم حضورها وأعلى مبلغ مريح لهم لكل شخص. ولا يطلب النموذج عنوان بريد إلكتروني من الضيف.",
    },
    {
      enTitle: "How the information is used",
      arTitle: "كيف تُستخدم المعلومات",
      enBody:
        "Plan details create the invitation and describe the choices. Names and availability help the organizer review responses. Budgets are used by protected server-side logic to score affordability and help select a result. Guest edit tokens let a guest revise a response before voting closes, and request limits help protect the response service.",
      arBody:
        "تُستخدم تفاصيل الخطة لإنشاء الدعوة وشرح الخيارات. وتساعد الأسماء والتوافر المنظم على مراجعة الردود. وتستخدم آلية محمية على الخادم الميزانيات لحساب ملاءمة التكلفة والمساعدة في اختيار النتيجة. وتتيح رموز التعديل للضيف تحديث رده قبل إغلاق التصويت، كما تساعد حدود الطلبات في حماية خدمة الردود.",
    },
    {
      enTitle: "What plan links show",
      arTitle: "ما الذي تعرضه روابط الخطط",
      enBody:
        "Treat an invitation link as an access link: anyone who has it can view the plan title, description, default location, options and their dates, times, locations and estimated costs, currency, deadline, and status. After voting closes, the public confirmation page shows the selected option and group availability counts. In the authenticated organizer area, the organizer can see guest names and availability. Guests do not see other guests’ individual responses. Avoid putting information in a plan that should only be shared privately.",
      arBody:
        "تعامل مع رابط الدعوة كرابط يتيح الوصول: يمكن لكل من يملكه الاطلاع على عنوان الخطة ووصفها وموقعها الافتراضي والخيارات وتواريخها وأوقاتها ومواقعها وتكاليفها التقديرية والعملة والموعد النهائي والحالة. وبعد إغلاق التصويت تعرض صفحة التأكيد العامة الخيار المختار والأعداد الإجمالية للتوافر. وفي مساحة المنظم المحمية بتسجيل الدخول، يستطيع المنظم رؤية أسماء الضيوف وتوافرهم. ولا يرى الضيوف ردود الضيوف الآخرين الفردية. تجنب إضافة معلومات ينبغي أن تبقى خاصة.",
    },
    {
      enTitle: "Private budgets",
      arTitle: "خصوصية الميزانيات",
      enBody:
        "A guest’s budget is stored in Supabase and evaluated by server-side decision logic. Neither individual budgets nor budget-derived group counts are shown to the organizer or other guests. Public confirmation pages show availability counts only.",
      arBody:
        "تُخزّن ميزانية الضيف في Supabase وتقيّمها آلية القرار على الخادم. ولا تظهر الميزانيات الفردية أو أعداد التوافق الإجمالية مع الميزانية للمنظم أو الضيوف الآخرين. تعرض صفحة التأكيد العامة أعداد التوافر فقط.",
    },
    {
      enTitle: "Services and data retention",
      arTitle: "الخدمات والاحتفاظ بالبيانات",
      enBody:
        "Supabase provides organizer authentication and stores plan and response data. Vercel hosts the PlanCloser website. Confirmed plans, plans closed without responses, and cancelled plans are automatically deleted 30 days after they end. Deletion also removes their options, guest responses, availability, and decision records. Draft and open plans are not automatically deleted while active. To request earlier deletion or ask a privacy question, email the team below. We will reply within three calendar days; this is a response timeframe and does not promise that deletion will be completed within three days.",
      arBody:
        "توفر Supabase مصادقة المنظمين وتخزّن بيانات الخطط والردود. وتستضيف Vercel موقع PlanCloser. تُحذف الخطط المؤكدة والخطط المغلقة دون ردود والخطط الملغاة تلقائياً بعد 30 يوماً من انتهائها. ويؤدي حذف الخطة إلى حذف خياراتها وردود الضيوف وبيانات التوفر وسجلات القرار المرتبطة بها. لا تُحذف المسودات والخطط المفتوحة تلقائياً ما دامت نشطة. لطلب الحذف قبل الموعد أو للاستفسار عن الخصوصية، راسل الفريق أدناه. سنرد خلال ثلاثة أيام تقويمية؛ وهذه مدة للرد وليست وعداً بإتمام الحذف خلال ثلاثة أيام.",
    },
    {
      enTitle: "Optional place discovery",
      arTitle: "اكتشاف الأماكن الاختياري",
      enBody:
        "If you use Near Me, the browser asks permission and sends your current coordinates to Google for that search; PlanCloser does not save those coordinates. When you add a Google place, PlanCloser stores its place ID and your own estimated cost, then requests current place details when the plan is viewed. Search text and coordinates are handled by Google under its own privacy policy. Google Maps content is subject to Google's terms and Places attribution rules. Place results are not verified reservations or price quotes.",
      arBody:
        "عند استخدام ميزة بالقرب مني، يطلب المتصفح إذنك ويرسل إحداثياتك الحالية إلى Google لهذا البحث فقط؛ ولا تحفظ PlanCloser هذه الإحداثيات. عند إضافة مكان من Google، تحفظ PlanCloser معرّف المكان والتكلفة التقديرية التي أدخلتها، ثم تطلب تفاصيل المكان الحالية عند عرض الخطة. تعالج Google نص البحث والإحداثيات وفق سياسة الخصوصية الخاصة بها. تخضع بيانات Google Maps لشروط Google وقواعد نسب بيانات Places إليها. نتائج البحث ليست حجوزات مؤكدة ولا عروض أسعار.",
    },
  ];
  const termsSections = [
    {
      enTitle: "Operator",
      arTitle: "مشغّل الخدمة",
      enBody:
        "PlanCloser is operated by Fahd and Co LLC. In these terms, “PlanCloser,” “we,” and “us” refer to that operator.",
      arBody:
        "تدير Fahd and Co LLC خدمة PlanCloser. ويُقصد بـ PlanCloser و«نحن» في هذه الشروط ذلك المشغّل.",
    },
    {
      enTitle: "Governing law and venue",
      arTitle: "القانون الواجب التطبيق والاختصاص المكاني",
      enBody:
        "The laws of the Kingdom of Saudi Arabia govern these terms. The competent courts in Medina, Saudi Arabia, will have jurisdiction over disputes relating to them.",
      arBody:
        "تخضع هذه الشروط لأنظمة المملكة العربية السعودية، وتختص المحاكم المختصة في المدينة المنورة، المملكة العربية السعودية، بالنظر في النزاعات المتعلقة بها.",
    },
    {
      enTitle: "What PlanCloser does",
      arTitle: "ما الذي تقدمه PlanCloser",
      enBody:
        "PlanCloser lets an organizer offer a small set of activity options, share an invitation link, collect guest availability and private budgets, and present a confirmed result. Guests can respond without an account.",
      arBody:
        "تتيح PlanCloser للمنظم عرض مجموعة صغيرة من خيارات النشاط ومشاركة رابط دعوة وجمع توافر الضيوف وميزانياتهم الخاصة ثم عرض نتيجة مؤكدة. ويمكن للضيوف الرد دون إنشاء حساب.",
    },
    {
      enTitle: "Voting and automatic decisions",
      arTitle: "التصويت والقرارات التلقائية",
      enBody:
        "For each option, the server counts guests who are both available and within budget. It ranks options by combined fit, then availability, budget coverage, lower estimated cost, and original option order. The same rules are used when voting closes, so the result is consistent. If nobody responds, the plan closes without a winner. If no option fits everyone, the strongest-ranked option is still selected and the result does not promise universal agreement.",
      arBody:
        "يحسب الخادم لكل خيار عدد الضيوف المتاحين والواقعين ضمن الميزانية معاً. ويرتّب الخيارات بحسب التوافق المشترك، ثم التوافر، وتغطية الميزانية، والتكلفة التقديرية الأقل، ثم الترتيب الأصلي للخيار. وتُستخدم القواعد نفسها عند إغلاق التصويت لضمان اتساق النتيجة. إذا لم يرد أحد، تُغلق الخطة دون فائز. وإذا لم يناسب أي خيار الجميع، يُختار الخيار الأعلى ترتيباً دون ادعاء موافقة الجميع.",
    },
    {
      enTitle: "What to expect",
      arTitle: "ما الذي ينبغي توقعه",
      enBody:
        "PlanCloser records the choices and estimates entered by users; it does not verify venue details, make a reservation, book an activity, or handle payments. A confirmed result is a group decision summary, not a guarantee that every guest agrees or that an option remains available. Users should share only information they have permission to submit and keep invitation and edit links private.",
      arBody:
        "تسجل PlanCloser الخيارات والتقديرات التي يدخلها المستخدمون، ولا تتحقق من تفاصيل المواقع ولا تجري حجوزات أو تتولى المدفوعات. والنتيجة المؤكدة ملخص لقرار المجموعة، وليست ضماناً لموافقة كل ضيف أو استمرار توفر الخيار. ينبغي للمستخدمين مشاركة المعلومات التي يحق لهم تقديمها فقط والحفاظ على خصوصية روابط الدعوة والتعديل.",
    },
    {
      enTitle: "Third-party place services",
      arTitle: "خدمات الأماكن التابعة لجهات خارجية",
      enBody:
        "Optional place discovery is provided through Google Maps Platform. Use of Google Maps Platform content is subject to the Google Maps Platform Terms of Service and Privacy Policy. Google Maps attribution appears with place results. Google may process search and location information under its own terms and policies.",
      arBody:
        "تُقدّم ميزة اكتشاف الأماكن الاختيارية عبر Google Maps Platform. ويخضع استخدام محتوى Google Maps Platform لشروط الخدمة وسياسة الخصوصية الخاصة بها. يظهر الإسناد إلى Google Maps مع نتائج الأماكن. وقد تعالج Google معلومات البحث والموقع وفق شروطها وسياساتها.",
    },
    {
      enTitle: "Updates and contact",
      arTitle: "التحديثات والتواصل",
      enBody:
        "The service may change as the product develops. For questions about these terms or using PlanCloser, contact the team at",
      arBody:
        "قد تتغير الخدمة مع تطور المنتج. للاستفسار عن هذه الشروط أو استخدام PlanCloser، تواصل مع الفريق عبر",
    },
  ];
  const sections = terms ? termsSections : privacySections;
  return (
    <>
      <Nav onCreate={() => go("/create")} />
      <main className="workspace article">
        <Pill>{terms ? "Terms" : "Privacy"}</Pill>
        <h1>{terms ? (ar ? "شروط PlanCloser" : "PlanCloser terms") : (ar ? "خصوصية PlanCloser" : "PlanCloser privacy")}</h1>
        {sections.map((section) => (
          <section className="legal-section" key={section.enTitle}>
            <h2>{ar ? section.arTitle : section.enTitle}</h2>
            <p>
              {ar ? section.arBody : section.enBody}
              {section.enTitle === "Optional place discovery" || section.enTitle === "Third-party place services" ? (
                <> <a href="https://policies.google.com/terms" target="_blank" rel="noreferrer">Google Maps Platform Terms</a> · <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google Privacy Policy</a> · <a href="https://developers.google.com/maps/documentation/places/web-service/policies" target="_blank" rel="noreferrer">Places policies and attribution</a></>
              ) : null}
              {terms && section.enTitle === "Updates and contact" ? " " : ""}
              {terms && section.enTitle === "Updates and contact" && (
                <a
                  className="text-ltr"
                  href="mailto:plancloserofficial@gmail.com"
                  aria-label={
                    ar
                      ? "أرسل بريداً إلى فريق PlanCloser"
                      : "Email the PlanCloser team"
                  }
                >
                  plancloserofficial@gmail.com
                </a>
              )}
              {terms && section.enTitle === "Updates and contact"
                ? ar
                  ? "."
                  : "."
                : ""}
            </p>
          </section>
        ))}
        {!terms && (
          <section className="legal-section">
            <h2>{ar ? "التواصل" : "Contact"}</h2>
            <p>
              {ar
                ? "للاستفسار عن الاحتفاظ بالبيانات أو تقديم طلب متعلق بالخصوصية أو الحذف، راسل الفريق على "
                : "For questions about retention or to make a privacy or deletion request, email the team at "}
              <a
                className="text-ltr"
                href="mailto:plancloserofficial@gmail.com?subject=PlanCloser%20privacy%20request"
                aria-label={
                  ar
                    ? "راسل الفريق بطلب متعلق بالخصوصية"
                    : "Email a PlanCloser privacy request"
                }
              >
                plancloserofficial@gmail.com
              </a>
              .
            </p>
          </section>
        )}
      </main>
      <Footer />
    </>
  );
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
    load();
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
            <h2>{summary.title}</h2>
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
            {["OPEN", "NO_CONSENSUS"].includes(summary.status) && (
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
        const session = await ensureOrganizerSession(client.auth, allowAnonymous);
        if (!session) {
          if (active) go("/login");
          return;
        }
        const { data, error } = await client.auth.getUser();
        if (error) throw error;
        if (!active) return;
        if (!data.user) go("/login");
        else setState("ready");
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
  if (path === "/demo") return "demo";
  if (path.startsWith("/p/")) return "guest";
  if (path.startsWith("/plan/") && path.endsWith("/confirmed"))
    return "confirmed";
  if (path === "/login") return "login";
  if (path === "/create") return "create";
  if (path === "/app") return "dashboard";
  if (path.startsWith("/app/plans/")) return "hostPlan";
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
      <OrganizerGate allowAnonymous>
        <RealCreate
          onBack={() => go("/")}
          onPublished={(planId) => go(`/app/plans/${planId}?published=1`)}
        />
      </OrganizerGate>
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
  if (normalizedPath === "/demo") return <Confirmed />;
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
  if (normalizedPath === "/privacy") return <Legal terms={false} />;
  if (normalizedPath === "/terms") return <Legal terms />;
  if (normalizedPath === "/")
    return <Landing onCreate={create} onDemo={() => go("/demo")} />;
  return <NotFound />;
}
createRoot(document.getElementById("root")!).render(
  <>
    <App />
    <Analytics />
  </>
);
