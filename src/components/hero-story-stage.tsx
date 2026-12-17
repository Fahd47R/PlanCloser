import React, { useEffect, useState } from "react";
import { Check, LockKeyhole } from "lucide-react";

type BeatIndex = 0 | 1 | 2;

const BEAT_DURATIONS_MS: readonly [number, number, number] = [2200, 2000, 2600];

const COPY = {
  en: {
    regionLabel: "How PlanCloser turns group chat chaos into a confirmed plan",
    controlsLabel: "Story steps",
    pills: ["1. Chaos", "2. Private", "3. Locked"] as const,
    bubbles: ["Friday dinner?", "Too pricey for me 😬", "idk maybe??"] as const,
    filterLabel: "Private budgets locked",
    filterMeta: "3 options · 8 guests",
    bars: [
      { label: "Option A", ratio: 0.48, winner: false },
      { label: "Option B", ratio: 0.62, winner: false },
      { label: "Option C", ratio: 0.88, winner: true },
    ] as const,
    stamp: "CONFIRMED",
    summary: "Italian Dinner · Fri 8 PM · 7/8 fit",
    pausedHint: "Paused — click to resume",
    playingHint: "Click to pause",
  },
  ar: {
    regionLabel: "كيف يحوّل PlanCloser فوضى الدردشة إلى خطة مؤكدة",
    controlsLabel: "مراحل القصة",
    pills: ["١. فوضى", "٢. خصوصية", "٣. تأكيد"] as const,
    bubbles: ["عشاء الجمعة؟", "غالي شوي عليّ 😬", "مدري يمكن؟؟"] as const,
    filterLabel: "الميزانيات الخاصة مخفية",
    filterMeta: "٣ خيارات · ٨ ضيوف",
    bars: [
      { label: "الخيار أ", ratio: 0.48, winner: false },
      { label: "الخيار ب", ratio: 0.62, winner: false },
      { label: "الخيار ج", ratio: 0.88, winner: true },
    ] as const,
    stamp: "تم التأكيد",
    summary: "عشاء إيطالي · الجمعة ٨ م · ٧/٨ متوافقين",
    pausedHint: "متوقف مؤقتاً — اضغط للاستئناف",
    playingHint: "اضغط للإيقاف المؤقت",
  },
} as const;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function HeroStoryStage({ language }: { language: "en" | "ar" }) {
  const [reducedMotion, setReducedMotion] = useState<boolean>(prefersReducedMotion);
  const [beat, setBeat] = useState<BeatIndex>(() => (prefersReducedMotion() ? 2 : 0));
  const [paused, setPaused] = useState<boolean>(prefersReducedMotion);
  const [cycleKey, setCycleKey] = useState<number>(0);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (event: MediaQueryListEvent) => {
      const nextReduced = event.matches;
      setReducedMotion(nextReduced);
      if (nextReduced) {
        setBeat(2);
        setPaused(true);
      }
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (paused || reducedMotion) return;
    const timer = window.setTimeout(() => {
      setBeat((prev) => ((prev + 1) % 3) as BeatIndex);
    }, BEAT_DURATIONS_MS[beat]);
    return () => window.clearTimeout(timer);
  }, [beat, paused, reducedMotion, cycleKey]);

  const t = COPY[language];
  const isPlaying = !paused && !reducedMotion;

  const handleSelectBeat = (index: BeatIndex) => {
    if (reducedMotion) {
      setBeat(index);
      setPaused(true);
      return;
    }
    if (index === beat) {
      if (paused) {
        setPaused(false);
        setCycleKey((k) => k + 1);
      } else {
        setPaused(true);
      }
      return;
    }
    setBeat(index);
    setPaused(true);
  };

  return (
    <div
      className="hero-story-stage"
      dir={language === "ar" ? "rtl" : "ltr"}
      role="region"
      aria-label={t.regionLabel}
      data-beat={beat}
      data-playing={isPlaying ? "true" : "false"}
    >
      <div className="hero-story-pills" role="group" aria-label={t.controlsLabel}>
        {t.pills.map((label, idx) => {
          const index = idx as BeatIndex;
          const active = beat === index;
          const title = active && !reducedMotion ? (paused ? t.pausedHint : t.playingHint) : undefined;
          return (
            <button
              key={label}
              type="button"
              className={`hero-story-pill${active ? " is-active" : ""}`}
              aria-pressed={active}
              title={title}
              onClick={() => handleSelectBeat(index)}
            >
              <span className="hero-story-pill-label">{label}</span>
              {active && isPlaying && (
                <span
                  key={`${beat}-${cycleKey}`}
                  className="hero-story-pill-progress"
                  style={{ "--beat-duration": `${BEAT_DURATIONS_MS[beat]}ms` } as React.CSSProperties}
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="hero-story-viewport" aria-live="polite" aria-atomic="true">
        {beat === 0 && (
          <div key="beat-0" className="hero-story-beat hero-story-chaos">
            {t.bubbles.map((msg, i) => (
              <div
                key={msg}
                className={`hero-story-bubble hero-story-bubble-${i + 1}`}
                style={{ "--stagger": i } as React.CSSProperties}
              >
                {msg}
              </div>
            ))}
          </div>
        )}

        {beat === 1 && (
          <div key="beat-1" className="hero-story-beat hero-story-private">
            <div className="hero-story-ghost-chat" aria-hidden="true">
              <span className="hero-story-ghost-line" />
              <span className="hero-story-ghost-line is-mid" />
              <span className="hero-story-ghost-line is-short" />
            </div>
            <div className="hero-story-filter-card">
              <div className="hero-story-filter-head">
                <span className="hero-story-lock-badge" aria-hidden="true">
                  <LockKeyhole size={12} strokeWidth={2.4} />
                </span>
                <strong>{t.filterLabel}</strong>
                <small>{t.filterMeta}</small>
              </div>
              <div className="hero-story-bars">
                {t.bars.map((bar, i) => (
                  <div key={bar.label} className="hero-story-bar-row">
                    <span className="hero-story-bar-track" aria-hidden="true">
                      <span
                        className={`hero-story-bar-fill${bar.winner ? " is-winner" : ""}`}
                        style={
                          {
                            "--bar-ratio": bar.ratio,
                            "--stagger": i,
                          } as React.CSSProperties
                        }
                      />
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {beat === 2 && (
          <div key="beat-2" className="hero-story-beat hero-story-locked">
            <div className="hero-story-stamp-wrap">
              <span className="hero-story-pulse-ring" aria-hidden="true" />
              <span className="hero-story-stamp">
                <Check size={14} strokeWidth={3} aria-hidden="true" />
                {t.stamp}
              </span>
            </div>
            <p className="hero-story-summary">{t.summary}</p>
          </div>
        )}
      </div>
    </div>
  );
}
