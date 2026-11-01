import { useReducer } from "react";
import { RotateCcw } from "lucide-react";
import { getHomeWidgetRecommendation, homeWidgetReducer, HOME_WIDGET_INITIAL_STATE, HOME_WIDGET_OPTIONS } from "../home-widget-model";
import { ActivityIcon, displayPrice } from "./mobile-plan-ui";
import type { AvailabilityChoice } from "../decision-engine";

type Props = { language: "en" | "ar"; onCreate: () => void };
const labels = { en: { yes: "Yes", maybe: "If needed", no: "No" }, ar: { yes: "نعم", maybe: "عند الحاجة", no: "لا" } } as const;
const names: Record<string, string> = { "park-walk": "نزهة في الحديقة", "mini-golf": "ميني غولف", dinner: "عشاء" };

export function HomeDecisionWidget({ language }: Props) {
  const ar = language === "ar";
  const [{ votes, budget }, dispatch] = useReducer(homeWidgetReducer, HOME_WIDGET_INITIAL_STATE);
  const recommendation = getHomeWidgetRecommendation(votes, budget);
  const winner = recommendation.winner?.option;
  function resetDemo() { dispatch({ type: "reset" }); }
  return <section className="home-decision-widget pc-home-demo" dir={ar ? "rtl" : "ltr"} aria-labelledby="home-demo-title">
    <header className="pc-demo-heading"><h2 id="home-demo-title">{ar ? "جرّب مثالاً سريعاً" : "Try a quick example"}</h2><p>{ar ? "غيّر الإجابة أو الميزانية لترى الخيار المناسب." : "Change an answer or budget to see what fits."}</p></header>
    <div className="pc-demo-options">
      {HOME_WIDGET_OPTIONS.map(option => <div className="pc-demo-option" key={option.id}>
        <div className="pc-demo-option-label"><ActivityIcon name={option.label} /><span><strong>{ar ? names[option.id] : option.label}</strong><small>{option.cost === 0 ? (ar ? "مجاني" : "Free") : "~" + displayPrice(option.cost, "SAR", ar)}</small></span></div>
        <div className="pc-vote-choices" role="group" aria-label={(ar ? "التصويت على " + names[option.id] : option.label + " vote")}>
          {(["yes", "maybe", "no"] as AvailabilityChoice[]).map(answer => <button key={answer} className="home-vote-button" type="button" data-choice={answer} aria-pressed={votes[option.id] === answer} onClick={() => dispatch({ type: "vote", optionId: option.id, choice: answer })}>{labels[language][answer]}</button>)}
        </div>
      </div>)}
    </div>
    <label className="pc-demo-budget"><span><strong>{ar ? "ميزانية المثال للفرد" : "Example budget per person"}</strong><bdi>{displayPrice(budget, "SAR", ar)}</bdi></span><input aria-label={ar ? "ميزانية المثال للفرد" : "Example budget per person"} type="range" min="0" max="200" step="5" value={budget} onChange={event => dispatch({ type: "budget", value: Number(event.target.value) })} /><span className="pc-range-labels" aria-hidden="true"><span>0</span><span>50</span><span>100</span><span>200</span></span></label>
    <div className="pc-demo-result" role="status" aria-live="polite"><p>{ar ? "توصية المثال" : "Example recommendation"}</p>{winner ? <div><ActivityIcon name={winner.label} /><span><strong>{ar ? names[winner.id] : winner.label} · {winner.cost === 0 ? (ar ? "مجاني" : "Free") : "~" + displayPrice(winner.cost, "SAR", ar)}</strong><small>{ar ? "أقوى خيار مؤهل لك في هذا المثال." : "Your strongest eligible choice in this example."}</small></span></div> : <strong>{ar ? "لا يوجد خيار مناسب لإجاباتك وميزانيتك." : "No option fits your answers and budget."}</strong>}</div>
    <div className="pc-demo-footer"><span>{ar ? "مثال توضيحي. لا يُحفظ شيء." : "Illustrative example. Nothing is saved."}</span><button className="home-widget-reset" type="button" onClick={resetDemo}><RotateCcw size={14} />{ar ? "إعادة التجربة" : "Reset demo"}</button></div>
  </section>;
}
