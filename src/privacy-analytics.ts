import type { ComponentProps } from "react";
import type { Analytics } from "@vercel/analytics/react";
type Event = Parameters<NonNullable<ComponentProps<typeof Analytics>["beforeSend"]>>[0];
const publicPages = new Set(["/", "/how-it-works", "/features", "/blog", "/blog/why-group-plans-fall-apart", "/blog/how-plancloser-chooses", "/blog/private-budget-voting", "/demo", "/trust", "/privacy", "/terms"]);
// Allowlist public routes; never send invitation/account paths or URL secrets.
export function filterAnalyticsEvent(event: Event): Event | null {
  try {
    const url = new URL(event.url);
    const path = url.pathname === "/" ? "/" : url.pathname.replace(/\/$/, "");
    if (event.type !== "pageview" || !publicPages.has(path)) return null;
    url.search = "";
    url.hash = "";
    return { ...event, url: url.toString() };
  } catch { return null; }
}
