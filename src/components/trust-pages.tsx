import type { MouseEvent } from "react";
import { privacySections, termsSections, trustSections, type PolicyKind } from "../trust-content";
import "./trust-pages.css";

const email = "plancloserofficial@gmail.com";

export function TrustPages({
  kind,
  language,
  onNavigate,
}: {
  kind: PolicyKind;
  language: "en" | "ar";
  onNavigate?: (path: string) => void;
}) {
  const ar = language === "ar";
  const sections =
    kind === "privacy" ? privacySections : kind === "terms" ? termsSections : trustSections;
  const title =
    kind === "privacy"
      ? ar
        ? "خصوصيتك، بوضوح."
        : "Your privacy, in plain words."
      : kind === "terms"
        ? ar
          ? "توقعات واضحة. خطط أفضل."
          : "Clear expectations. Better plans."
        : ar
          ? "اعرف ما تشاركه. وخطّط بثقة."
          : "Know what you share. Plan with confidence.";
  const intro =
    kind === "privacy"
      ? ar
        ? "ما نحتاجه لتشغيل خطتك، وما يراه الآخرون، وكيف تتحكم ببياناتك."
        : "What your plan needs, what other people can see, and how to take control of your information."
      : kind === "terms"
        ? ar
          ? "ما تقدمه PlanCloser، وما تبقى مسؤولاً عن التحقق منه قبل اللقاء."
          : "What PlanCloser does, and what you still need to check before meeting up."
        : ar
          ? "ميزانيات خاصة، روابط تُشارك بعناية، ونتيجة تصف ما حدث فعلاً."
          : "Private budgets, thoughtfully shared links, and a result that tells you how it was chosen.";

  const tabs: { kind: PolicyKind; en: string; ar: string }[] = [
    { kind: "trust", en: "Trust", ar: "الثقة" },
    { kind: "privacy", en: "Privacy", ar: "الخصوصية" },
    { kind: "terms", en: "Terms", ar: "الشروط" },
  ];

  const glanceRows = ar
    ? [
        ["خاصة", "ميزانيتك مخفية عن المجموعة", "يستخدمها الحساب المحمي على الخادم فقط."],
        ["قرارك", "اختر من تدعو", "كل من يملك رابط الدعوة يرى تفاصيل الخطة."],
        ["واضح", "اختيار المنظم مُميّز", "لا نسمّيه إجماع المجموعة أبداً."],
      ]
    : [
        ["Private", "Your budget stays out of view", "Used only by the protected server calculation."],
        ["Your call", "Choose who gets the link", "Anyone holding the invitation can view the plan."],
        ["Labeled", "Host choices stay honest", "An override is never presented as group consensus."],
      ];

  const handleTabClick = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (
      !onNavigate ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    onNavigate(href);
  };

  return (
    <main id="trust-main" tabIndex={-1} className="trust-page" dir={ar ? "rtl" : "ltr"}>
      <header className="trust-hero">
        <div className="trust-eyebrow">
          PlanCloser / {ar ? "الثقة والوضوح" : "TRUST & CLARITY"}
        </div>
        <h1>{title}</h1>
        <p>{intro}</p>
        <div className="trust-meta">
          <span>{ar ? "المشغّل: Fahd and co LLC" : "Operated by Fahd and co LLC"}</span>
          <span>{ar ? "آخر مراجعة: ٢٨ أكتوبر ٢٠٢٦" : "Reviewed 28 October 2026"}</span>
        </div>
      </header>

      <div className="trust-tabs" role="navigation" aria-label={ar ? "الثقة والسياسات" : "Trust and policies"}>
        {tabs.map((tab) => {
          const href = `/${tab.kind}`;
          return (
            <a
              key={tab.kind}
              href={href}
              aria-current={kind === tab.kind ? "page" : undefined}
              onClick={(event) => handleTabClick(event, href)}
            >
              {ar ? tab.ar : tab.en}
            </a>
          );
        })}
      </div>

      {kind === "trust" && (
        <section className="trust-glance-section" aria-labelledby="trust-glance-title">
          <h2 id="trust-glance-title" className="trust-eyebrow">
            {ar ? "بنظرة واحدة" : "AT A GLANCE"}
          </h2>
          <dl className="trust-glance">
            {glanceRows.map(([label, heading, detail]) => (
              <div className="trust-glance-row" key={label}>
                <dt>{label}</dt>
                <dd>
                  <strong>{heading}</strong>
                  <span>{detail}</span>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <div className="trust-toc" role="navigation" aria-label={ar ? "في هذه الصفحة" : "On this page"}>
        <strong className="trust-eyebrow">{ar ? "في هذه الصفحة" : "ON THIS PAGE"}</strong>
        <ol className="trust-toc-list">
          {sections.map((section, index) => (
            <li key={section.id}>
              <a href={`#${kind}-${section.id}`}>
                <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                {section[language][0]}
              </a>
            </li>
          ))}
        </ol>
      </div>

      {kind === "privacy" && <VisibilityGuide ar={ar} />}

      <div className="trust-reading">
        {sections.map((section, index) => (
          <section id={`${kind}-${section.id}`} className="trust-section" key={section.id}>
            <span className="trust-section-number" aria-hidden="true">
              {String(index + 1).padStart(2, "0")}
            </span>
            <div className="trust-section-body">
              <h2>{section[language][0]}</h2>
              {section[language].slice(1).map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </section>
        ))}

        {kind === "privacy" && (
          <p className="trust-source">
            <a href="https://dgp.sdaia.gov.sa/wps/portal/pdp" target="_blank" rel="noreferrer">
              {ar ? "تعرّف على حقوق حماية البيانات عبر سدايا" : "Learn about data-protection rights from SDAIA"}{" "}
              <span aria-hidden="true">↗</span>
            </a>
          </p>
        )}
      </div>

      <section className="trust-contact" aria-labelledby="trust-contact-title">
        <div className="trust-contact-copy">
          <span className="trust-eyebrow">{ar ? "ابدأ محادثة" : "LET’S MAKE IT CLEAR"}</span>
          <h2 id="trust-contact-title">
            {ar ? "سؤال عن خطتك أو بياناتك؟" : "A question about your plan or data?"}
          </h2>
          <p>
            {ar
              ? "طلبات الخصوصية ومشكلات الوصول والاستفسارات تصل إلى الفريق نفسه. لا ترسل كلمات مرور أو رموز تحقق."
              : "Privacy requests, access problems and questions go to the same team. Leave passwords and verification codes out of your message."}
          </p>
        </div>
        <div className="trust-contact-actions">
          <a
            className="primary"
            href={`mailto:${email}?subject=PlanCloser%20${kind === "privacy" ? "privacy%20request" : "support"}`}
          >
            {ar ? "راسل الفريق" : "Email the team"}
            <span aria-hidden="true">↗</span>
          </a>
          <small>
            <bdi>{email}</bdi>
          </small>
        </div>
      </section>
    </main>
  );
}

function VisibilityGuide({ ar }: { ar: boolean }) {
  const rows = ar
    ? [
        ["تفاصيل الخطة ومواقعها وتكاليفها", "كل من يملك رابط الدعوة"],
        ["اسمك وإجاباتك وملاحظتك", "المنظّم"],
        ["مبلغ ميزانيتك الخاصة", "الحساب المحمي على الخادم؛ لا يظهر للمجموعة"],
        ["النتيجة وأعداد التوافر", "كل من يملك رابط النتيجة"],
      ]
    : [
        ["Plan details, locations and estimated costs", "Anyone with the invitation"],
        ["Your name, answers and note", "The organizer"],
        ["Your private budget amount", "Protected server calculation; hidden from the group"],
        ["Result and availability counts", "Anyone with the result link"],
      ];

  return (
    <section id="privacy-visibility-guide" className="trust-visibility" aria-labelledby="visibility-title">
      <span className="trust-eyebrow">{ar ? "بنظرة واحدة" : "AT A GLANCE"}</span>
      <h2 id="visibility-title">{ar ? "ما يراه الآخرون" : "What other people can see"}</h2>
      <dl className="trust-visibility-rows">
        {rows.map(([data, audience]) => (
          <div key={data}>
            <dt>{data}</dt>
            <dd>{audience}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function PlanningTrustNote({ ar, guest = false }: { ar: boolean; guest?: boolean }) {
  const label = guest
    ? ar
      ? "اسمك وإجاباتك وملاحظتك للمنظم. ميزانيتك مخفية عن المجموعة."
      : "Your name, answers and note go to the organizer. Your budget stays hidden from the group."
    : ar
      ? "كل من يملك رابط الدعوة يرى تفاصيل خطتك. أضف المعلومات المناسبة للمشاركة فقط."
      : "Anyone with the invitation can see your plan details. Include only what you are comfortable sharing.";
  return (
    <p className="planning-trust-note">
      {label}{" "}
      <a href="/privacy" target="_blank" rel="noreferrer">
        {ar ? "كيف تُستخدم بياناتك ↗" : "How your data is used ↗"}
      </a>
    </p>
  );
}
