# Approved mobile design preview — 1 November 2026

The owner approved implementation of the three 31 October image concepts. Production deployment is explicitly prohibited until the owner approves the preview.

## Scope

- Homepage: plain explanation, single primary CTA, three-state interactive example, one budget slider, deterministic live recommendation and reset. The clearly labelled example uses the existing decision engine and is never persisted.
- Guest voting: clear option names/dates/estimated prices, three deliberate answers, selected states, private-budget presets/custom entry, optional organizer note, existing validation and recovery. Existing submit/edit/load requests and protected budget handling are retained.
- Confirmed results: one clear card, genuine availability counts only when supplied, calendar/maps/WhatsApp actions, expandable other options, honest organizer-override labels. Budget-derived percentages were removed from this presentation. No schema, Auth, Edge Function, scoring or ownership change.
- Original logo, Instrument Sans, EN/Arabic, RTL, light/dark themes and existing routes are preserved. Arabic uses the established Segoe UI/Tahoma fallback.

## Verification

- 148 unit/handler/decision/migration/presentation tests; typecheck, ESLint and build are run for the final revision.
- In-app browser exercised homepage answers, budget via keyboard, reset, form validation/error focus, custom budget and disclosure controls. Console error log was empty.
- Actual CSS viewport evidence is saved under output/approved-mobile/responsive-checks.json. Voting was checked at 320/360/390/430px, landscape 844x390 and desktop 1440px in Arabic dark mode, plus English light checks. Additional homepage and result states were checked in both languages/themes. This is not a complete physical-device or screen-reader certification.
- A disposable staging plan was created through the deployed preview. Real guest Yes/If needed/No submission succeeded, organizer polling showed one response, reload restored answers/name with budget blank, and keyboard editing saved successfully. The authorized staging backend finalizer produced a real confirmed result, which loaded in the redesigned view. Manual-close confirmation UI was not claimed as tested.
- The exact disposable plan and newly created anonymous organizer were removed after verification. No production records were created or changed.
- The demo calendar button downloaded a valid VCALENDAR event with matching title and a 90-minute UTC event. An actual calendar-app import was not tested.

## Preview environment

Vercel is deployed with `vercel deploy --yes` (no `--prod`, no promotion). Both browser build and preview-function environment overrides point to staging project `etkbcgbhseyivfzjbdwu`. Only publishable configuration is used. Source is saved locally and on the private `preview/mobile-design-approved` GitHub branch; production/main remains untouched pending approval.

## Fidelity notes

The approved images are in design-references/. The design is translated into functional, responsive interfaces rather than raster screenshots. Actual values, dates and availability come from the existing demo fixtures or live staging data; the original logo is retained. Main controls remain at least 44px high and inputs use 16px type, so the rendered page scrolls more than the compressed raster concept. Minor icon/notched-border differences are listed in design-qa.md. No claim of pixel-identical mobile geometry or physical-phone validation is made.
