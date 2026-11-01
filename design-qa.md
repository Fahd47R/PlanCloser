# Approved mobile design QA — 1 November 2026

## Sources and captures

Selected visual truth: design-references/homepage-approved.png, voting-approved.png and confirmed-approved.png (each 1024 x 1536 raster pixels). Existing production logo is the deliberate brand source instead of the generated marks.

Implementation: output/approved-mobile/home-final.jpg, voting-final.jpg and confirmed-final.jpg. In-app browser, English/dark, CSS viewport 390 x 1200. Browser captures are 375–390px wide with compositor/scrollbar scaling; comparison sheets normalize each source/capture to 390px width without stretching their aspect ratios. These are conceptual raster sources without supplied CSS viewport/DPR. Pixel-identical geometry is not asserted.

Full-view comparisons: output/approved-mobile/homepage-comparison-final.jpg, voting-comparison-final.jpg, confirmed-comparison-final.jpg. Focused comparisons: homepage-detail-final.jpg, voting-detail-final.jpg and confirmed-detail-final.jpg. The first stale confirmed capture showed the preceding guest page and was discarded; the final capture was checked against its route, heading and screenshot before use.

States: homepage initial Yes/conditional/No and 75 SAR; guest example first Yes and 65 SAR with the second unanswered; result uses the pre-existing clearly labelled demo aggregates. Its real demo dates/cost/counts differ from the illustrative artwork. Actual staging data was separately verified.

## Comparison history

1. P1 inherited hero inset and dark navigation surface differed from the reference: removed double hero padding, scoped the canvas/header tokens and corrected white/teal headline emphasis. Final home capture shows the new hierarchy and selected states.
2. P2 oversized inherited gaps and small language controls: removed inherited widget grid spacing, tightened the card/type rhythm, kept language/vote/preset targets >=44px and 16px form inputs. Final captures show the post-fix rhythm; responsive DOM measurements had no overflow/outside targets.
3. P2 Arabic fallback and dynamic times: applied the established Segoe UI/Tahoma stack, localized time/availability labels and mirrored directional arrows. Arabic at 320/360/390/430px plus landscape and desktop was inspected/measured. English light was separately inspected.
4. P2 legacy demo alternatives repeated the winner: filter by winner ID rather than slicing unsorted rows. The expanded Arabic alternatives showed only the two other options.
5. P2 slider tick spacing did not correspond to numeric values: corrected 0/50/100/200 positions to 0/25/50/100 percent.

## Required fidelity surfaces

- Typography: Instrument Sans retained, strong compact heading hierarchy and clear input labels; Arabic gets the established fallback. No title/venue clipping in tested views.
- Spacing/layout: approved single-column hierarchy, deliberate three-state rows, separate budget section and one result card. Main controls preserve mobile touch sizing. The functional pages scroll more than the compressed raster concept rather than shrinking controls to its scaled ~20–30px dimensions.
- Colors/tokens: petrol #132a2e, card #1c343d, border #36535d, teal #0cae9b/#53d3bf, conditional gold #f2cc72; readable light counterparts retained.
- Assets: original PlanCloser raster mark, existing font package and library line icons. No screenshot-as-UI, invented venue photo or generated logo replacement.
- Copy/content: approved explanations and privacy wording; actual values remain genuine to data. No fabricated live metrics or absolute security/consensus claims. Organizer-selected results stay clearly distinguished from group recommendations.

## Functional evidence

148 tests passed, plus typecheck, ESLint and Vite build (existing third-party directive / bundle-size warnings). In-app browser console had no error logs. Homepage votes, keyboard budget changes, no-fit state and reset worked. Guest validation focused its alert; custom budget focus and entry worked. Calendar download parsed as a valid 90-minute UTC event. Maps/WhatsApp hrefs contain public plan details, not budgets or edit credentials.

The deployed staging preview published one disposable three-option plan. Guest submission, organizer polling, reload recovery with budget blank, and keyboard editing succeeded. Authorized backend finalization produced a real confirmed result. The disposable plan and new anonymous test owner were removed afterward. No production mutation or deployment.

## Follow-up polish / limits

- P3: generated icon shapes and subtle ticket notches are approximated by existing library icons and a restrained rounded card; the original logo intentionally differs from the generated marks.
- Intentional runtime differences: live values, optional note/recovery/privacy controls, responsive reflow and accessible hit areas are retained. This is a faithful functional translation, not a claim of pixel-identical raster reproduction.
- Physical phones, OS keyboard/date-picker behavior, screen-reader use and calendar-app import remain unverified. The existing separate browser audit script was updated to current selectors and a forced dummy backend, but was not executed in this pass; direct in-app browser checks were used.

final result: passed
