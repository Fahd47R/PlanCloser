# PlanCloser privacy boundary

The public notice lives in src/trust-content.ts and is rendered at /privacy. /trust explains key boundaries; /terms explains service expectations. English and Arabic share section identifiers.

Guests submit a name, explicit availability choices, a private maximum budget and an optional organizer-visible note. Organizers receive names, availability, notes and response counts. Neither organizers nor guests receive individual budgets or budget-derived fit counts. The final public result shows availability counts, not affordability counts. Invitation holders can view the plan details; invitations are access links.

Protected SQL reads budgets for decision inputs. Browser-facing RPCs and guest recovery omit budgets and credential hashes. Browser localStorage holds authentication and guest edit credentials; sessionStorage holds creation drafts. Clearing storage can remove access before email verification.

Public-page Vercel analytics uses a strict route allowlist and strips URL query strings and fragments. Plan, guest, account, create, login and unknown page events are dropped; custom events are dropped. These controls do not alter provider hosting/security logs. Do not log submitted budgets, edit credentials or authenticated tokens.

Terminal plan cleanup runs after 30 days from finalization (or last update for cancelled plans). This does not promise simultaneous deletion of accounts, provider logs or backups. Operator requests, transfer arrangements and statutory obligations remain operational responsibilities; the UI does not claim certification or complete legal compliance.

Sources consulted 28 October 2026: SDAIA PDPL/Implementing Regulations and privacy-policy guidance at https://dgp.sdaia.gov.sa/wps/portal/pdp ; Vercel analytics redaction documentation at https://vercel.com/docs/analytics/redacting-sensitive-data .
