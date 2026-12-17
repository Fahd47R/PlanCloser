import { useReducer, useState, type CSSProperties } from "react";
import { getHomeWidgetRecommendation, homeWidgetReducer, HOME_WIDGET_INITIAL_STATE, HOME_WIDGET_OPTIONS, type HomeWidgetAction } from "../home-widget-model";
import { defaultCurrencyForLanguage } from "../locale-currency";
import type { AvailabilityChoice } from "../decision-engine";

type Props = { language: "en" | "ar"; onCreate: () => void };

const answerLabels = {
  en: { yes: "Yes", maybe: "Maybe", no: "No" },
  ar: { yes: "نعم", maybe: "ربما", no: "لا" },
} as const;

export function HomeDecisionWidget({ language, onCreate }: Props) {
  const ar = language === "ar";
  const currency = defaultCurrencyForLanguage(language);
  const [{ votes, budget }, dispatch] = useReducer(homeWidgetReducer, HOME_WIDGET_INITIAL_STATE);
  const [pulseTick, setPulseTick] = useState(0);
  const recommendation = getHomeWidgetRecommendation(votes, budget);
  const winnerKey = recommendation.winner?.option.id ?? "none";
  const labels = answerLabels[language];
  const budgetExcludedOption = recommendation.budgetExcludedOption;

  function applyAction(action: HomeWidgetAction) {
    const next = homeWidgetReducer({ votes, budget }, action);
    const nextWinnerKey = getHomeWidgetRecommendation(next.votes, next.budget).winner?.option.id ?? "none";
    dispatch(action);
    if (nextWinnerKey !== winnerKey) {
      setPulseTick((tick) => tick + 1);
    }
  }

  function resetDemo() {
    const initialWinnerKey = getHomeWidgetRecommendation(
      HOME_WIDGET_INITIAL_STATE.votes,
      HOME_WIDGET_INITIAL_STATE.budget
    ).winner?.option.id ?? "none";
    dispatch({ type: "reset" });
    if (initialWinnerKey !== winnerKey) {
      setPulseTick((tick) => tick + 1);
    }
  }

  return (
    <section className="home-decision-widget" dir={ar ? "rtl" : "ltr"} aria-labelledby="home-demo-title">
      <div className="home-widget-heading">
        <strong id="home-demo-title">⚡ {ar ? "جرّبها الآن" : "TRY IT LIVE"}</strong>
        <span>{ar ? "أصوات تجريبية · ٣ من ٤" : "Sample votes · 3 of 4"}</span>
      </div>
      <p className="home-widget-context">{ar ? "غيّر التصويت أو الميزانية لتتغير التوصية. لن يُحفظ شيء." : "Change a vote or budget to see the recommendation update. Nothing is saved."}</p>

      <div className="home-widget-options">
        {HOME_WIDGET_OPTIONS.map((option) => {
          const optionLabel = ar
            ? option.id === "italian-bistro" ? "مطعم إيطالي" : option.id === "mini-golf" ? "ميني غولف" : "مطعم ستيك"
            : option.label;
          const result = recommendation.results.find((entry) => entry.option.id === option.id);
          const fitRatio = result ? Math.max(0, Math.min(1, result.fit / 4)) : 0;
          const isWinner = recommendation.winner?.option.id === option.id;
          const isExcluded = option.cost > budget || votes[option.id] === "no";
          return (
            <div
              className="home-widget-row"
              key={option.id}
              data-winner={isWinner ? "true" : undefined}
              data-excluded={isExcluded ? "true" : undefined}
              style={{ "--fit": fitRatio } as CSSProperties}
            >
              <span className="home-widget-place">
                <strong>{optionLabel}</strong>
                <small className="font-mono-num"><bdi dir="ltr">~{option.cost} {currency}</bdi></small>
              </span>
              <div className="home-widget-votes" role="group" aria-label={ar ? `التصويت على ${optionLabel}` : `${option.label} vote`}>
                {(["yes", "maybe", "no"] as const).map((answer: AvailabilityChoice) => (
                  <button
                    key={answer}
                    type="button"
                    className={`home-vote-button ${votes[option.id] === answer ? `is-${answer}` : ""}`}
                    aria-pressed={votes[option.id] === answer}
                    onClick={() => applyAction({ type: "vote", optionId: option.id, choice: answer })}
                  >
                    {labels[answer]}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <label className="home-widget-budget">
        <span>
          <strong>{ar ? "🔒 ميزانيتك الخاصة" : "🔒 Your PRIVATE budget"}</strong>
          <bdi className="font-mono-num">{budget} {currency}</bdi>
        </span>
        <div className="home-budget-slider-wrap" style={{ "--budget-ratio": budget / 100 } as CSSProperties}>
          <span className="home-budget-track" aria-hidden="true">
            <span className="home-budget-fill" />
          </span>
          <input
            aria-label={ar ? "ميزانيتك الخاصة" : "Your private budget"}
            type="range"
            min="0"
            max="100"
            step="5"
            value={budget}
            onChange={(event) => applyAction({ type: "budget", value: Number(event.target.value) })}
          />
        </div>
        <small>{ar ? "مخفية عن الأصدقاء" : "Hidden from friends"}</small>
      </label>

      <div className={`home-widget-result ${recommendation.winner ? "has-winner" : "no-consensus"}`} role="status" aria-live="polite">
        <div key={pulseTick} className={pulseTick > 0 ? "home-widget-result-body is-pulsing" : "home-widget-result-body"}>
          {recommendation.winner ? (
            <>
              <strong>🏆 {ar ? "التوصية الحالية:" : "Current recommendation:"} {ar ? recommendation.winner.option.id === "mini-golf" ? "ميني غولف" : recommendation.winner.option.id === "italian-bistro" ? "مطعم إيطالي" : "مطعم ستيك" : recommendation.winner.option.label} (<bdi className="font-mono-num" dir="ltr">~{recommendation.winner.option.cost} {currency}</bdi>)</strong>
              <span>{budgetExcludedOption
                ? ar
                  ? `${budgetExcludedOption.id === "mini-golf" ? "ميني غولف" : budgetExcludedOption.id === "steakhouse" ? "مطعم ستيك" : "مطعم إيطالي"} يتجاوز ميزانيتك؛ وهذه أفضل توصية متاحة.`
                  : `${budgetExcludedOption.label} exceeds your budget; this is the best available recommendation.`
                : ar ? "أفضل توافق متاح من أصوات المثال." : "Best fit from the sample votes."}</span>
            </>
          ) : (
            <>
              <strong>⚠ {ar ? "لا يوجد توافق" : "No Consensus"}</strong>
              <span>{ar ? recommendation.overBudget ? "كل الخيارات تتجاوز ميزانيتك." : "كل الخيارات محددة كغير مناسبة." : recommendation.overBudget ? "Every option exceeds your budget." : "Every option is marked unavailable."}</span>
            </>
          )}
        </div>
      </div>

      <div className="home-widget-actions">
        <button type="button" className="home-widget-reset" onClick={resetDemo}>
          {ar ? "إعادة التجربة" : "Reset demo"}
        </button>
        <button type="button" className="home-widget-create" onClick={onCreate}>
          {ar ? "ابدأ خطة حقيقية" : "Start a real plan"}
        </button>
      </div>
    </section>
  );
}
