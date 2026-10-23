---
phase: 1
plan: 2
wave: 2
depends_on: [1.1]
files_modified:
  - src/main.tsx
  - src/design-system.css
autonomous: true
must_haves:
  truths:
    - "The privacy page describes actual current access and deletion limits and gives readers a direct contact path."
    - "Editorial content does not present unsupported population-wide claims as facts."
    - "Small decision-flow labels and confirmation details are easier to read."
  artifacts:
    - "src/main.tsx contains honest lifecycle/access disclosures and article metadata."
    - "src/design-system.css improves the smallest public decision labels."
---

# Plan 1.2: Close trust and presentation gaps

<objective>
Make privacy disclosures easier to act on, improve content attribution, and resolve the remaining small-text issues found in the browser audit.

Purpose: Business users need a candid account of link visibility and data lifecycle, while readers need clearer, more credible product explanations.
Output: An actionable privacy contact path, measured copy, article metadata, and legible microcopy.
</objective>

<context>
Load for context:
- `AI_HANDOFF.md`
- `SECURITY.md`
- `src/main.tsx`
- `src/design-system.css`
</context>

<tasks>

<task type="auto">
  <name>Make privacy access and lifecycle disclosures actionable</name>
  <files>src/main.tsx</files>
  <action>
    State plainly that invite links expose the plan details already listed in the policy, that the current app has no self-service deletion or automatic plan/response expiry, and that the retention schedule is not yet defined. Add a privacy-request email link with a useful subject. Keep individual-budget privacy claims aligned with the existing server-side implementation. Do not invent a retention period, legal entity, jurisdiction, deletion SLA, security certification, or link-revocation behavior; capture those as owner decisions if still needed.
  </action>
  <verify>Compare each privacy statement with the current UI, migrations, and edge functions; confirm the email link only opens a draft and no message is sent.</verify>
  <done>Readers can understand what an invite link exposes, what deletion controls currently exist, and how to contact the team without seeing unsupported guarantees.</done>
</task>

<task type="auto">
  <name>Improve editorial trust and secondary-text legibility</name>
  <files>src/main.tsx, src/design-system.css</files>
  <action>
    Soften broad unsupported blog claims, identify PlanCloser-authored articles as brand content, and show an estimated reading time derived from article text. Increase the smallest process captions and confirmation-mockup labels to readable sizes/colors while preserving the established navy, teal, and amber system. Keep the language selector's existing mutually exclusive pressed-button semantics. Do not invent customer stories, logos, usage numbers, or publication dates.
  </action>
  <verify>Inspect the landing decision rail, hero confirmation card, blog index, and article page in both existing theme styles; check that article reading times derive from the displayed copy.</verify>
  <done>Secondary labels are visibly easier to read; article claims are appropriately qualified and the author/reading-time context is visible.</done>
</task>

</tasks>

<verification>
- [x] `npm run build` completes without source or bundling errors.
- [x] Public copy matches implemented behavior and contains no fabricated legal or customer claims.
- [x] No auth, database, RLS, or decision-engine behavior has been changed.
</verification>

<success_criteria>
- [x] All implementable audit findings above are addressed.
- [x] Any owner-specific retention, legal identity, and customer-proof facts remain explicitly unresolved rather than guessed.
</success_criteria>

## Owner facts needed to finish the remaining business-readiness items

- The actual retention period for closed plans and guest responses, or whether records remain until deletion is requested.
- Whether deletion requests are handled manually and what response/deletion timeline the team can commit to.
- The exact operating/legal entity and governing jurisdiction, if these should appear in the legal pages.
- Any verified pilot outcomes or customer permission that can support a case study.
