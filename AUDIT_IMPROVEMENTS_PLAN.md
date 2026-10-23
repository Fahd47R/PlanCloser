---
phase: 1
plan: 1
wave: 1
depends_on: []
files_modified:
  - src/main.tsx
  - src/design-system.css
autonomous: true
must_haves:
  truths:
    - "The demo shows the numerator and denominator behind its match and budget percentages."
    - "Public examples use the product's SAR default consistently."
    - "A first-time organizer can understand the email-link entry flow and reach the demo from the supporting pages."
  artifacts:
    - "src/main.tsx contains the corrected demo metrics, currency, and contextual calls to action."
    - "src/design-system.css keeps secondary decision labels legible at desktop and narrow widths."
---

# Plan 1.1: Clarify the product story and make the next step obvious

<objective>
Close the audit's product-clarity and conversion gaps without changing PlanCloser's core promise or backend behavior.

Purpose: The current marketing story is strong, but sample currencies and demo percentages are easy to misread, and first-time organizer access could be clearer.
Output: Clearer sample data, contextual demo/create actions, and readable secondary labels.
</objective>

<context>
Load for context:
- `AI_HANDOFF.md`
- `DECISION_ENGINE.md`
- `src/main.tsx`
- `src/design-system.css`
</context>

<tasks>

<task type="auto">
  <name>Make sample data and decision metrics self-explanatory</name>
  <files>src/main.tsx</files>
  <action>
    Change the landing mockup's dollar examples to SAR to match the app's default and confirmed demo. Keep the demo's underlying decision result unchanged, but show counts such as “6 of 8 people” and “8 of 8 within budget” alongside the percentages. Add a concise, visible explanation of the ranking order on the supporting product-explanation page. Do not change decision-engine logic or imply unanimous agreement.
  </action>
  <verify>Inspect the landing mockup, `/demo`, and `/how-it-works` copy; compare visible counts to the existing demo result and `src/decision-engine.ts`.</verify>
  <done>Every displayed demo percentage has a count/denominator, all public price examples use SAR, and tie-break order is stated consistently with the engine.</done>
</task>

<task type="auto">
  <name>Improve first-time organizer and supporting-page conversion</name>
  <files>src/main.tsx, src/design-system.css</files>
  <action>
    Add consistent “Try the demo” and “Start a plan” actions to the how-it-works and features pages and a relevant demo action at the end of articles. Clarify on the organizer access page that sign-in uses a one-time email link and explain the first-time path only to the extent the existing Supabase OTP flow supports it. Preserve the existing guest-without-account distinction. Do not send a magic link or enter an email during verification.
  </action>
  <verify>Review the `/how-it-works`, `/features`, blog article, and `/login` render paths; confirm actions point to the existing `/demo` and `/login` routes.</verify>
  <done>Visitors can reach a demo or organizer entry point from supporting content, and login copy explains the password-free email-link step without promising unsupported account behavior.</done>
</task>

</tasks>

<success_criteria>
- [x] Demo metrics and sample prices are easy to interpret.
- [x] Existing deterministic decision behavior is unchanged.
- [x] Supporting pages expose a clear next step.
</success_criteria>
