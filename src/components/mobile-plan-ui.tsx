import { useRef, type ReactNode } from "react";
import { ArrowRight, CalendarDays, Check, Clock, Coins, Flag, Info, LockKeyhole, MapPin, MessageCircle, TreePine, Users, Utensils } from "lucide-react";
import type { AvailabilityChoice } from "../decision-engine";

export function ActivityIcon({ name }: { name: string }) {
  return /golf|غولف/i.test(name) ? <Flag /> : /dinner|bistro|restaurant|مطعم|عشاء/i.test(name) ? <Utensils /> : /park|walk|hike|حديقة|نزهة|مشي/i.test(name) ? <TreePine /> : <MapPin />;
}

export function displayPrice(amount: number, currency: string, ar = false) {
  return new Intl.NumberFormat(ar ? "ar" : "en", { maximumFractionDigits: 2 }).format(amount) + " " + currency.toUpperCase();
}

export type VotingOption = { id: string; name: string; date: string; time: string; location: string; cost: number };
type VotingProps = {
  ar: boolean; title: string; description?: string; currency: string; example?: boolean;
  options: VotingOption[]; name: string; onName: (value: string) => void;
  selected: Record<string, AvailabilityChoice>; onChoice: (id: string, choice: AvailabilityChoice) => void;
  budget: number | null; onBudget: (value: number | null) => void; budgetChoices: number[];
  note: string; onNote: (value: string) => void; savedResponse: boolean;
  busy: boolean; disabled?: boolean; error: string; errorNode?: ReactNode;
  deadline?: string; onSave: () => void;
};

/** Presentation only: real guest identity, submission and recovery stay in the existing flow. */
export function MobileVotingForm(p: VotingProps) {
  const budgetInput = useRef<HTMLInputElement>(null);
  const nameInvalid = Boolean(p.error && !p.name.trim());
  const budgetInvalid = Boolean(p.error && (p.budget === null || !Number.isFinite(p.budget) || p.budget < 0 || p.budget > 1000000));
  const presets = p.budgetChoices.slice(0, 3);
  const ar = p.ar;
  return <main className="pc-screen pc-voting" dir={ar ? "rtl" : "ltr"}>
    {p.example && <p className="pc-eyebrow">{ar ? "دعوة توضيحية" : "Example invitation"}</p>}
    <header className="pc-voting-intro"><h1>{p.title}</h1><p>{ar ? "ما الخيارات التي تناسبك؟" : "Which options work for you?"}</p>{p.description && <p className="pc-plan-description">{p.description}</p>}</header>
    {p.savedResponse && <p className="pc-saved-note" role="status">{ar ? "يمكنك تعديل إجاباتك المحفوظة. أعد إدخال ميزانيتك الخاصة للحفظ." : "You can edit your saved answers. Re-enter your private budget to save changes."}</p>}
    <label className="pc-field pc-name">{ar ? "اسمك" : "Your name"}<input value={p.name} onChange={e => p.onName(e.target.value)} placeholder={ar ? "أدخل اسمك" : "Enter your name"} autoComplete="name" maxLength={120} aria-invalid={nameInvalid || undefined} aria-describedby={nameInvalid ? "guest-error" : undefined} /></label>
    <div className="pc-options" role="group" aria-label={ar ? "إجابات الخيارات" : "Answers for each option"}>
      {p.options.map((option, index) => <section className="pc-vote-card" key={option.id} aria-labelledby={"pc-option-" + index}>
        <div className="pc-option-details"><span className="pc-activity-icon" aria-hidden="true"><ActivityIcon name={option.name} /></span><div><h2 id={"pc-option-" + index}>{option.name || (ar ? "الخيار " : "Option ") + (index + 1)}</h2><p>{option.date} · {option.time}</p>{option.location && option.location !== option.name && <p className="pc-option-location">{option.location}</p>}<p>{option.cost === 0 ? (ar ? "مجاني" : "Free") : (ar ? "تقدير: " : "Estimated: ") + displayPrice(option.cost, p.currency, ar) + (ar ? " للفرد" : " per person")}</p></div></div>
        <div className="pc-vote-choices" role="group" aria-label={(ar ? "التوافر: " : "Availability: ") + (option.name || (ar ? "الخيار " : "Option ") + (index + 1)) + " · " + option.date + " · " + option.time} aria-invalid={Boolean(p.error && !p.selected[option.id]) || undefined} aria-describedby={p.error && !p.selected[option.id] ? "guest-error" : undefined}>
          {(["yes", "maybe", "no"] as const).map(choice => <button key={choice} type="button" data-choice={choice} aria-pressed={p.selected[option.id] === choice} onClick={() => p.onChoice(option.id, choice)}>{choice === "yes" && p.selected[option.id] === choice && <Check size={19} aria-hidden="true" />}{ar ? ({ yes: "نعم", maybe: "عند الحاجة", no: "لا" }[choice]) : ({ yes: "Yes", maybe: "If needed", no: "No" }[choice])}</button>)}
        </div>
      </section>)}
    </div>
    <section className="pc-budget-panel" aria-labelledby="pc-budget-title">
      <div className="pc-budget-heading"><LockKeyhole aria-hidden="true" /><div><h2 id="pc-budget-title">{ar ? "ميزانيتك الخاصة" : "Your private budget"}</h2><p>{ar ? "لا يظهر مبلغك الفردي للمجموعة." : "Your individual amount is not shown to the group."}</p></div></div>
      <div className="pc-budget-presets" role="group" aria-label={ar ? "مبالغ مقترحة للميزانية" : "Suggested budget amounts"}>
        {presets.map(value => <button type="button" key={value} aria-pressed={p.budget === value} onClick={() => p.onBudget(value)}>{displayPrice(value, p.currency, ar)}</button>)}
        <button type="button" aria-pressed={p.budget !== null && !presets.includes(p.budget)} onClick={() => { p.onBudget(null); budgetInput.current?.focus(); }}>{ar ? "مخصص" : "Custom"}</button>
      </div>
      <label className="pc-field pc-budget-input">{ar ? "الحد الأقصى للفرد" : "Maximum per person"}<span><input ref={budgetInput} type="number" min="0" max="1000000" step="0.01" inputMode="decimal" value={p.budget ?? ""} onChange={e => p.onBudget(e.target.value === "" ? null : Number(e.target.value))} aria-invalid={budgetInvalid || undefined} aria-describedby={budgetInvalid ? "guest-error" : undefined} /><bdi>{p.currency.toUpperCase()}</bdi></span></label>
      <details className="pc-note" open={p.note ? true : undefined}><summary>{ar ? "ملاحظة للمنظّم (اختياري)" : "Note for the organizer (optional)"}</summary><label className="pc-field"><span>{ar ? "يرى المنظّم وحده هذه الملاحظة." : "Only the organizer can see this note."}</span><textarea value={p.note} onChange={e => p.onNote(e.target.value)} maxLength={500} /></label></details>
      {p.errorNode}
      <button type="button" className="pc-primary pc-save" onClick={p.onSave} disabled={p.busy || p.disabled}>{p.busy ? (ar ? "جارٍ الحفظ…" : "Saving…") : p.savedResponse ? (ar ? "تحديث ردي" : "Update my response") : (ar ? "احفظ ردي" : "Save my response")}<ArrowRight size={21} aria-hidden="true" /></button>
      <p className="pc-answer-hint"><Info size={17} aria-hidden="true" />{ar ? "اختر إجابة لكل خيار." : "Choose an answer for every option."}</p>
    </section>
    <footer className="pc-private-footer">{p.example && <p>{ar ? "مثال توضيحي، لا يُحفظ شيء." : "Illustrative example. Nothing is saved."}</p>}{p.deadline && <p>{ar ? "يغلق التصويت " : "Voting closes "}{p.deadline}</p>}<a href="/privacy">{ar ? "كيف تُستخدم بياناتك" : "How your data is used"}</a></footer>
  </main>;
}

export type ConfirmedOption = { name: string; date: string; time: string; location: string; cost: number };
type ConfirmedProps = { ar: boolean; option: ConfirmedOption; currency: string; organizerOverride?: boolean; example?: boolean; total: number; available?: number; onCalendar: () => void; mapsUrl?: string; shareUrl: string; onCopy: () => void; alternatives?: ReactNode };

export function MobileConfirmedPlan(p: ConfirmedProps) {
  const ar = p.ar;
  return <main className="pc-screen pc-confirmed" dir={ar ? "rtl" : "ltr"}>
    {p.example && <p className="pc-eyebrow">{ar ? "نتيجة توضيحية" : "Illustrative result"}</p>}
    <header className="pc-result-intro"><span className="pc-result-check" aria-hidden="true"><Check /></span><div><h1>{ar ? "تم تأكيد خطتك" : "Your plan is confirmed"}</h1><p>{p.organizerOverride ? (ar ? "اختار المنظّم هذا الخيار يدوياً، وليس بإجماع المجموعة." : "The organizer selected this option manually. This is not group consensus.") : (ar ? "هذا هو الخيار المحدد من إجابات المجموعة." : "Here’s the option selected from the group’s responses.")}</p></div></header>
    <section className="pc-result-card" aria-labelledby="pc-result-name">
      <span className="pc-result-badge"><Users size={17} aria-hidden="true" />{p.organizerOverride ? (ar ? "اختيار المنظّم" : "Organizer choice") : (ar ? "توصية المجموعة" : "Group recommendation")}</span>
      <h2 id="pc-result-name">{p.option.name}</h2>
      <dl className="pc-result-facts">
        <div><dt><CalendarDays aria-hidden="true" /><span className="sr-only">{ar ? "التاريخ" : "Date"}</span></dt><dd>{p.option.date}</dd></div>
        <div><dt><Clock aria-hidden="true" /><span className="sr-only">{ar ? "الوقت" : "Time"}</span></dt><dd>{p.option.time}</dd></div>
        {p.option.location && <div><dt><MapPin aria-hidden="true" /><span className="sr-only">{ar ? "المكان" : "Place"}</span></dt><dd>{p.option.location}</dd></div>}
        <div><dt><Coins aria-hidden="true" /><span className="sr-only">{ar ? "التكلفة التقديرية" : "Estimated cost"}</span></dt><dd>{p.option.cost === 0 ? (ar ? "مجاني" : "Free") : (ar ? "تقدير: " : "Estimated: ") + displayPrice(p.option.cost, p.currency, ar) + (ar ? " للفرد" : " per person")}</dd></div>
      </dl>
      <div className="pc-result-reason"><Users aria-hidden="true" /><div>{!p.organizerOverride && Number.isFinite(p.available) && <strong>{ar ? p.available + " من " + p.total + " يمكنهم الحضور." : p.available + " of " + p.total + " respondents can attend."}</strong>}<p>{p.organizerOverride ? (ar ? "سُجّل اختيار المنظّم في سجل الخطة." : "The organizer’s choice is recorded in plan history.") : (ar ? "حصل هذا الخيار على أقوى دعم مؤهل." : "This option earned the strongest eligible support.")}</p><p>{ar ? "التوصية لا تعني موافقة الجميع." : "A recommendation does not mean everyone agreed."}</p></div></div>
    </section>
    <div className="pc-result-actions"><button type="button" className="pc-primary" onClick={p.onCalendar}><CalendarDays aria-hidden="true" />{ar ? "أضف إلى التقويم" : "Add to calendar"}</button><div>{p.mapsUrl ? <a className="pc-secondary" href={p.mapsUrl} target="_blank" rel="noreferrer"><MapPin aria-hidden="true" />{ar ? "افتح الخرائط" : "Open in Maps"}</a> : <button className="pc-secondary" type="button" disabled><MapPin aria-hidden="true" />{ar ? "لم يحدد المكان" : "No location set"}</button>}<a className="pc-secondary" href={p.shareUrl} target="_blank" rel="noreferrer"><MessageCircle aria-hidden="true" />{ar ? "شارك عبر واتساب" : "Share on WhatsApp"}</a></div></div>
    <p className="pc-venue-note"><Info size={18} aria-hidden="true" />{ar ? "تحقق من السعر الحالي ومواعيد عمل المكان." : "Check the venue’s current price and opening hours."}</p>
    <details className="pc-other-options"><summary>{ar ? "اطّلع على الخيارات الأخرى" : "View the other options"}<ArrowRight size={18} aria-hidden="true" /></summary>{p.alternatives}<button type="button" className="pc-text-action" onClick={p.onCopy}>{ar ? "انسخ التفاصيل" : "Copy details"}</button></details>
  </main>;
}
