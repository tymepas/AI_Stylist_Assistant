# Changelog

All notable changes to Verdict AI are documented here.

Entries are in the order the work was done. Version numbers (v0.1.0 to v0.4.0) were used only for the early July 2026 work; later work is identified by pull request and merge date, and no new version numbers are assigned here. Every merge to `main` creates a Production deployment on Vercel.

**Merge record for entries headed "Unreleased".** These headings were written before the work merged. All of it is now on `main`:

| Entry | Pull request | Merged to `main` (UTC) |
|---|---|---|
| Phase 4 Shopping Advisor | Committed directly to `main`, no pull request | 2026-07-14 |
| Stage 1 Camera Capture and Image Preparation | #4 | 2026-11-16 |
| Evaluation harness, image intake, garment modes and redesign | #7 (harness), #15 | 2026-11-16, 2026-11-17 |
| Evaluation Framework 2.0 | #16 | 2026-11-17 |
| Phase 4 Milestone 0 | #20 | 2026-11-17 |
| Phase 4 Milestones 1 to 4 | #21 | 2026-11-30 |
| Consented evaluation infrastructure (H1-A3), headed "pending review" | #39 | 2026-12-05 |
| Documentation synchronization (Stage 2.1B) | #43 | 2026-12-08 |
| Stage 3B-1 deterministic recommendation guardrail | #44 | 2026-12-09 |
| Stage 3B-2 accurate summaries and conflict warnings | #45 | 2026-12-10 |
| Stage 3B-4a deterministic evidence consistency warnings | #46 | 2026-12-11 |

---

## v0.1.0 – Phase 1 (Mock Prototype)

### Added

- Initial dashboard
- Profile page
- Analysis workflow
- Decision Report UI
- Mock analysis engine
- Mock recommendation scenarios
- Verdict calculation algorithm
- Six evaluation dimensions
- Style profile support (local)

---

## v0.2.0 – Phase 2 Foundation

### Added

- Real multipart image upload
- Image validation
- Resolution validation (minimum 512×512)
- Automatic client-side image preparation
- Style profile included in analysis request

### Improved

- Upload reliability
- Validation pipeline

---

## v0.3.0 – Real AI Integration

### Added (v0.3.0)

- OpenAI Responses API integration
- GPT-4.1 Vision support
- Runtime schema validation
- Separate OpenAI provider layer
- Server-side verdict calculation
- Raw model output mapping
- Timeout handling
- Rate limit handling
- Provider error handling

### Improved

- Structured JSON validation
- Security
- Prompt loading from SYSTEM_PROMPT.md

---

## v0.3.1 – Evaluation Infrastructure

### Added

- 30 benchmark evaluation cases
- Benchmark tracking
- Evaluation dataset
- Versioned benchmark results
- AI quality measurement process

---

## v0.4.0 – Phase 2.4 Smart Occasion System

### Changed

- **Occasion taxonomy expanded** — replaced the 8-item flat list with a 32-item grouped taxonomy across five categories: Work (9), Social (7), Formal (5), Casual (6), Outdoor / Seasonal (5).
- **Occasion selector grouped** — the analysis page `Select` now uses `SelectGroup` / `SelectLabel` sections (Radix UI / shadcn/ui), preserving full keyboard navigation (Arrow, Tab, Enter, Escape).
- **Label copy updated** — "What is this for?" replaced with "Choose the occasion" (label) and "Where will you wear this outfit?" (description).

### Files Changed

- `lib/constants/options.ts` — Added `OccasionGroup` interface and `OCCASION_GROUPS` constant; `OCCASION_OPTIONS` is now derived from it (flat, for profile page compatibility). No breaking change to existing consumers.
- `app/dashboard/analysis/page.tsx` — Switched import from `OCCASION_OPTIONS` to `OCCASION_GROUPS`; added `SelectGroup` / `SelectLabel` to grouped rendering; updated label copy.
- `memory/CHANGELOG.md` — This entry.

### Reason

Benchmark Case 005 ("Startup Interview") could not be reproduced because the UI offered no matching occasion. The closest available option ("Formal Event") produced a stricter evaluation and artificially lowered the verdict score. The occasion taxonomy limitation was identified as a UX gap, not an AI reasoning gap.

### Benchmark Motivation

Expanding the occasion list to include "Startup Interview", "Networking Event", "Client Presentation", "Coffee Date", "Dinner Date", "Wedding Guest", "Black Tie Event", and "Business Casual" allows all current and planned benchmark cases to be reproduced exactly without substituting occasions. Case 005 can now be re-run with the correct occasion.

### Preserved

- Backend API unchanged — `occasion` continues to be sent as a plain `string`.
- No schema changes, no API route changes, no AI logic changes.
- Compare Another Outfit, Start New Analysis, photo thumbnail, loading animation, upload validation, style profile, and report rendering are all unaffected.
---

## Unreleased - Phase 4 Shopping Advisor

### Added

- Advisory shopping alternatives returned as part of the existing single analysis call
- Strict recommendation validation isolated from core verdict validation
- Qualitative match labels and expected-outcome guidance
- Application-generated Myntra, Amazon, and Ajio search links

### Preserved

- Deterministic verdict calculation, weights, thresholds, and report dimensions
- Existing multipart upload and Style DNA privacy model
- No retailer API, scraping, affiliate links, or saved shopping data

---

## Unreleased - Stage 1 Camera Capture and Image Preparation

### Added

- Camera capture through native file inputs: front camera for the personal photo and Style DNA, rear camera for the garment, each with a separate gallery/file picker
- Preview, retake and remove for every photo
- Browser image preparation (`lib/images/prepareImageForUpload.ts`): orientation, 1,536 px long edge, JPEG re-encode on a white background, about 1 MB per image, 4.0 MB request budget
- Upload helper (`lib/services/uploadRequest.ts`): double-submit protection, 70-second client timeout, no automatic retries, distinct errors for offline, network failure and HTTP 400, 413, 429 and 503
- Component tests with React Testing Library

### Changed

- Photos are always re-encoded before upload, so EXIF metadata (including GPS position) is no longer sent
- Source photos up to 25 MB are accepted in the browser; the server limit of 10 MB per uploaded image is unchanged
- HEIC/HEIF photos are refused with a specific message instead of a generic one

### Preserved

- Deterministic verdict calculation, prompts, schemas, model configuration and spend guard
- Server-side upload validation
- Desktop drag and drop and file selection

---

## Unreleased - Evaluation harness, image intake, garment modes and redesign

### Added

- Evaluation: a synthetic scenario dataset (54 cases), per-case checks with failure reasons, a report summary, latency and cost when measured, partial runs, regression classification against a committed baseline, and an explicit, protected baseline update (`evaluation/README.md`)
- Server-side image intake with `sharp`: content validation, pixel and request size limits, orientation, metadata stripping and re-encoding, before any spend reservation or model call
- Garment modes chosen by the user: one garment photo, two or three views of one garment, or two or three items of one outfit, with per-item notes for outfits
- A six-step analysis journey: photo, garment mode, garment photos, occasion, optional style preferences, review
- A design system (tokens, typography, motion with reduced-motion support) and redesigned dashboard, navigation, analysis journey, decision report, Shopping Advisor, history and settings

### Changed

- Output schema `analysis-output/2`: adds the optional `outfit_components` block. Every `/1` output is still valid
- The decision report states when a verdict rests on few or uncertain ratings, and shows each dimension's weight
- Fonts are self-hosted through `next/font`; the Google Fonts stylesheet import is removed
- Privacy wording in history and settings now says what actually happens: photos are sent for analysis and not kept; reports are not saved

### Fixed

- Mock mode with Style DNA lost the whole Shopping Advisor, so its "Why it is suggested" explanations never appeared (seen on Preview). The mock route passed the application-shaped advisor to the validator for model output, which rejected it
- A Shopping Advisor or per-item outfit block that cannot be used is now stated in one labelled note instead of disappearing without a trace, and the drop is logged with schema paths only
- The report leaves out a section that has nothing to show, and says so when a rating has no explanation, instead of showing a heading over an empty space
- "Things to consider" and "What this is based on" stack at tablet width, where the sidebar leaves too little room for two columns

### Preserved

- `computeVerdict`, its weights, thresholds, bands and rounding (pinned exhaustively by `tests/evaluation/verdictIntegrity.test.ts`)
- The system prompt files, the model configuration, spend limits and concurrency, and fail-closed behaviour without Redis
- A single-garment request: same request, same prompt version, same response shape
- Shopping Advisor as advice only, with its four qualitative match levels and the Myntra, Amazon and Ajio search links
- Style DNA as optional

---

## Unreleased - Evaluation Framework 2.0

### Added

- Reference sets with provenance (`verdict-reference-set/1`): reviewer, review date, basis, status, image hashes and the right to use each image. Four tiers keep human-reviewed images apart from brief-derived, synthetic and unreviewed expectations
- Per-dimension metrics for the six dimensions: exact agreement, agreement within one band, mean absolute error and coverage, each with its sample size and a status (`measured`, `insufficient_sample`, `unavailable`)
- Explanation grounding against reviewer-listed facts: mentioned and missing facts, contradictions, claims about details that cannot be seen, uncertainty handling. Labelled as a proxy
- Confidence calibration: agreement by stated confidence, high-confidence error rates, the confidence gap and the ordering of levels
- Image-mode evaluation: results per garment mode, outfit note completeness, outfit garment type accuracy, comparison groups for one photo against several
- Metric-level regression classification with a minimum sample and a noise margin, included in baseline protection
- Run records with a run id and timestamps, kept apart from the deterministic report
- Human review guide, rubric, stub generator (`npm run eval:review-stubs`) and validator (`npm run eval:references`); `npm run eval:replay`
- A deliberately degraded fixture that shows a quality regression being detected although no per-case check fails

### Changed

- Evaluation report format `verdict-evaluation-report/3`. Every `/2` field is unchanged; the `scenarios-v1` baseline was refreshed through `npm run eval:baseline`
- The benchmark dry run prices each case at its own number of images instead of pricing every call as a two-image call

### Preserved

- `computeVerdict`, the system prompts, the output schema, the model configuration and the spend safeguards: no production code changed
- Mock and replay stay deterministic and free; the evaluation command has no live mode; the $10 benchmark hard cap and its opt-in phrase

### Not measured

- No model accuracy figure exists yet. The golden dataset is empty until real images are reviewed, and scoring them needs a separately approved live run

---

## Unreleased - Phase 4 Milestone 0: preparation for a first measured baseline

Preparation only. No model was called, nothing was spent, and no prompt, output schema, model setting, verdict rule or spend safeguard changed.

### Added

- Synthetic Style DNA in the benchmark manifest (`style_dna`): an invented profile per case, checked with the production validator and size limit. Only `source: "synthetic"` is accepted. A library of five invented personas, two of them aesthetic-only for use next to real photos
- Dataset composition in every report, in the benchmark dry run and in the reference validator: cases and images counted apart, cases per garment mode against a minimum of ten, cases with Style DNA
- Second reviews in a reference set (`second_reviews`) and a tool for them (`npm run eval:second-review`): a blind sheet for the second reviewer, and a merge that records both reviews and lists every difference
- Agreement between reviewers per dimension, the list of cases reviewers differ on, and how often the model lies within the reviewers' range
- Shopping Advisor figures: usable block and mistargeted recommendations with Style DNA, unrequested recommendations without
- `scenarios-v2`: the 54 synthetic cases of `scenarios-v1` unchanged plus 25 more, giving 55 single, 12 multi-view and 12 outfit cases, 12 of them with Style DNA, and its own baseline (`npm run eval:scenarios:v2`, `npm run eval:baseline:v2`)
- A golden case plan of 45 cases (21 single, 12 multi-view, 12 outfit, with two reserve cases in each multi-image mode; ten comparison pairs; fourteen with Style DNA) and a case matrix that lists every case with its mode, images, Style DNA, expected abstention and how its results are reported. Both generated by `npm run eval:build-golden-plan`. It holds no image and no rating
- A review rubric with an anchor for every band of every dimension, and a procedure for recording reviewer disagreement (`evaluation/HUMAN_REVIEW.md`)

### Changed

- Evaluation report format `verdict-evaluation-report/4`. Every `/3` field is unchanged. The `scenarios-v1` baseline was refreshed through `npm run eval:baseline`: its dataset fingerprint and every existing figure are identical, and only the new sections were added
- The live validation plan now has 45 cases instead of 37: every garment mode reaches ten, and each multi-image mode has two reserve cases. The reservations add up to $5.11 at three runs per case and $3.41 at two (was $4.12 for 37 cases at three runs). These are sums of reservations from configured bounds, not a guaranteed maximum spend: the per-image token bound is an assumption
- Reference-dependent figures are compared between two reports on the first reviews only (`scoring_fingerprint`). A change to any first review still makes them incomparable. A second review, or a bump of the hand-kept `dataset_version` with no review changed, no longer does: neither can move a figure, and a comparison that is switched off hides a regression. Reports written before this are compared on the full fingerprint as before
- A comparison names the figures that are new in a report and so were not gated
- The benchmark runner passes a case's synthetic Style DNA profile to the analysis. Cases without one are sent exactly as before

### Preserved

- `computeVerdict`, its weights, thresholds and bands; the system prompts; the output schemas; the model configuration and output token limits; the spend safeguards; API keys and environment variables
- `scenarios-v1`, its 54 cases and outputs, and the protection its baseline gives
- Mock and replay stay deterministic and free; the evaluation command has no live mode; the benchmark's opt-in phrase and $10 hard cap
- Synthetic results stay apart from image-reviewed results: no scenario dataset has a reference set

### Style DNA as a separately reported condition

- Style DNA is a condition on a case, not a garment mode, and a profile changes what the model is told. A report no longer mixes the two conditions silently
- Every figure that combines cases with and without a profile is labelled pooled, in the metric index and at the head of each section of the Markdown summary
- Each figure is also computed for each condition on its own, by the same code as the pooled figure, and listed in the metric index under `style_dna.with_style_dna.` and `style_dna.without_style_dna.`
- A separate figure needs ten cases of its condition. With fewer it is unavailable, with no value; it is not shown as a small-sample number
- Separate figures take part in regression comparison, so a change that affects only one condition is attributed to it
- The reference validator prints which separate figures a dataset can support, before any model is called

### Fixed after two independent reviews, before the pull request

- Adding a second review switched off metric-level comparison, because it changed the only fingerprint; see the change above
- The blind sheet for a second reviewer left out the Style DNA context that the rubric rates against; it now carries it, in the words the model is given, and the hash of each image
- The merge of a second review could write a file the validator refused (a date that does not exist, an over-long note, a fifth review, a sheet for another dataset, a case named twice); it now checks every limit first and adds a sheet completely or not at all
- A second review is refused on a first review that is not finished
- A comparison group may no longer mix Style DNA conditions or style preferences
- A run that rated every dimension Excellent no longer counts against the mistargeted-recommendation figure
- Readiness counts, per garment mode, only cases that can give ratings to score
- Reviewer tables are shown in their own tier's section; hand-written outputs are never labelled "Model"
- The extra single cases of the plan have neutral ids, so an id tells a reviewer nothing about what to expect
- Image counts are called slots, and a synthetic dataset says that none of the files exists

### Not measured

- Still no model accuracy figure. The golden dataset is empty: the plan needs public-licence images, a review of each case, a second review, and a separately approved live run
- The plan has no margin for its ten comparison pairs, its pairs are not independent observations, and within the multi-image modes its figures exist only pooled over Style DNA: eight cases without a profile and four with one are too few for a separate figure
- The dependency audit fails on `picomatch` GHSA-fc5q-39xc-vjpf, on `main` as well. It is left unresolved and is documented in `memory/ARCHITECTURE.md`; no dependency, override or exception was changed
- The colouring part of Style DNA is not exercised on real images, because only aesthetic-only personas go with a real photo

---

## Unreleased - Phase 4 Milestone 1: visual observations and rating evidence

### Added

- `observations` block (analysis-output/3): per garment image, a garment name and category, up to three broad colour families (dominant and secondary), a pattern category, up to three visible details and photo limitations, with `observed` / `uncertain` / `not_visible` statuses. Views of one garment say whether they appear to show the same garment. Validated separately; never part of the verdict
- `evidence` block: for each of the six dimensions, the inputs used, the observations cited, the level of support and what was missing. Validated per dimension against the ratings, the validated observations and the inputs actually sent
- Refusal of unsupported claims in both blocks (material, fibre, brand, price, durability, comfort, quality, links, instructions), with logged problem codes only
- Decision report: "What Verdict AI observed" and a "Why this rating" disclosure on each rating, with honest unavailable states
- Evaluation: `quality.visual_evidence` (structural figures and figures against reviewer garment facts), the blocking `visual_evidence` check, report format `/5`, the `scenarios-v3` dataset with a synthetic reference set and its own baseline, and garment facts for every garment mode in the reference format

### Changed

- System prompt rewritten: every rule stated once, the output shapes the code enforces given directly (it no longer refers to a schema document the model never received), all three image modes described, and every garment image numbered. The prompt text stays within the 8,000-token text bound (worst case 7,827 bytes). New prompt versions: single `8dd94dba7564`, views `cc0b04509e09`, outfit `9be41c46ccc1`
- `memory/AI_OUTPUT_SCHEMA.md` rewritten to match the enforced schemas
- `scenarios-v1` and `scenarios-v2` baselines refreshed for the new prompt version and report format; no figure and no case outcome changed
- After two independent reviews: the prompt states every limit the schema enforces and where `views` and `outfit_components` go; a top-level `views` no longer fails the six ratings; mock observations report nothing as observed; claim screening misses fewer claims and refuses fewer ordinary descriptions; problem rates leave out runs whose block was missing; the blocking check does not judge recordings made before /3

### Unchanged

- `computeVerdict`, weights, thresholds and bands; the model, the output token cap (4,000) and the text bound (8,000); spend reservation and fail-closed protections; image intake
- No live model call was made. No accuracy figure exists for the new blocks

---

## Unreleased - Phase 4 Milestone 2: occasion intelligence

### Added

- Occasion profile catalogue (`occasion-profiles/1`), one profile for each of the 32 occasions offered, sent to the model as one compact line and shown in the report as "Occasion context"
- Evaluation section `quality.occasion` (report format `/6`) and the `scenarios-v4` dataset with its own baseline

### Changed

- The API refuses an occasion that is not in the list, before any spend reservation
- The prompt defines the six dimensions apart (occasion fit, formality, seasonality without inferred weather, style consistency, style preference match only from stated preferences and Style DNA); rules for a single garment mode are sent only with that mode
- Output schema `analysis-output/4` (rules changed; shape as in /3 until Milestones 3 and 4)

---

## Unreleased - Phase 4 Milestone 3: multi-view and outfit reasoning

### Added

- Views: `observations.views.differences` (detail seen in one view only, lighting, a different item), and rules to observe each view on its own and claim nothing no view shows
- Outfit items: per-item contributions (supports, tension, unclear) citing the item's own observations, validated per item, shown on each item card
- Evaluation section `quality.multi_image_reasoning`; 24 more `scenarios-v4` cases (11 views, 13 outfits)

### Unchanged

- The six ratings describe the whole outfit; `computeVerdict` never reads contributions

---

## Unreleased - Phase 4 Milestone 4: limitations, uncertainty and report UX

### Added

- Limit codes `shadow` and `partial_view`; evidence and item contributions may cite a limit of their image to tie it to the rating it weakened
- Consistency flags (never changes): a colour named but not observed, an occasion explanation about another occasion, an Excellent High-confidence rating on partial evidence
- Report: "What limited this assessment", "Limited by" in each rating's evidence, "Check this explanation" next to a flagged rating; honest unavailable states; older results unchanged
- Evaluation section `quality.uncertainty`, reviewer limit recall, exact consistency expectations in the blocking check, 15 more `scenarios-v4` cases

### Fixed

- The schema version guard now fingerprints every schema of the output, the observation and evidence schemas included (the Milestone 1 change to it had not taken effect)

### Fixed after the consolidated review (Milestones 2 to 4)

- A malformed contribution field (an unknown dimension, a bad citation, too many citations) dropped every outfit note; it now drops only that item's contribution (`malformed_contribution`), and `"colour"` is read as `color`
- Style preferences could start a prompt line of their own that looked like the application's `Occasion:` or `Profile:` lines; client text is now kept on one line
- Consistency flags fired on sound explanations ("navy blue", "black-tie", suggested shoes, "red carpet", "off-white", a cocktail dress for a wedding, a vacation feel at the beach) and missed "works" as a mention of Office Work; narrowed and matched by whole words; mock results no longer carry flags
- The prompt budget helper under-measured the worst case by up to 91 bytes; it now fills every field to its real limit (worst case 7,989 of 8,000 bytes, still within the bound)
- A contribution supported only by a photo-limit citation is refused; `limit_recall` is unavailable for recordings before analysis-output/4; `consistency_flag_rate` leaves out runs with no observations and no evidence instead of counting them as clean

---

## Phase 4 Milestones 1 to 4: merged as PR #21 (2026-11-30)

The four "Unreleased - Phase 4 Milestone" entries above shipped together in PR #21, with these later additions:

### Added

- Benchmark recordings carry the prompt version of each entry by garment mode, and results list every prompt version used
- `evaluation/LIVE_VALIDATION_PLAN.md`: a three-case contract smoke test, run on 2026-11-30 with four separately approved live calls on synthetic images. Cases A (single) and B (views) passed; Case C (outfit) failed on its item notes and passed after the correction below. One call per case shows that the contract can be met, not how reliably

### Fixed

- The outfit instruction again states the allowed `garment_type` categories (dropped by the Milestone 1 prompt compression); new outfit prompt version `0e83c8874060`. Worst-case prompt text is now 7,999 of 8,000 bytes in outfit mode

### Recorded for later, not changed

- The benchmark's `valid_output_rate` covers the status and the six ratings only, so it reported the failed Case C run as valid
- A `colour_not_observed` consistency flag fired on a stated preferred colour (Case B)
- `computeVerdict` rounds 43 of 3,125 weighted-rating combinations 0.1 low, 2 of them one band low

---

## Playwright end-to-end tests: PR #22 (2026-11-30)

### Added

- Playwright suite (`e2e/`, Chromium) run in CI against a mock-mode dev server on its own port
- A fail-closed API mock layer (`e2e/support/network.ts`): every `/api/*` request must be answered by a mock the test registered, otherwise the test fails; requests to any other host are aborted, except decorative-image hosts, which get a local placeholder
- `npm run test:e2e`, `test:e2e:ui` and `test:e2e:report`

---

## Prompt files checked out with LF: PR #23 (2026-12-01)

### Fixed

- `.gitattributes` checks out `memory/SYSTEM_PROMPT.md` and `memory/STYLE_PROFILE_SYSTEM_PROMPT.md` with LF on every platform. A CRLF checkout added one byte per line and failed the prompt-budget tests on Windows. No other file's line endings changed

---

## Browser response validation: PR #24 (2026-12-01)

### Added

- `lib/services/analysisResponseValidation.ts`: the browser validates the whole analysis response before showing it. The core (ratings, score, band, next step, considerations, basis) is all or nothing; optional blocks degrade one by one; `unable_to_analyze` is validated separately; older output formats still validate
- `components/fashion/ReportSectionBoundary.tsx`: a fault in one optional report section is contained to that section

### Changed

- A malformed response shows "We received an unexpected response"; photos, garment mode, occasion and preferences stay, "Try Again" returns to the review step, and nothing is retried automatically
- The e2e known-issue test for a malformed `complete` body became positive regression tests

### Unchanged

- The verdict is never recalculated in the browser; `computeVerdict`, weights, bands, prompts, schemas and the spend guard are unchanged. The server's own validation (from Phase 4 and earlier) is unchanged

---

## UI redesign and searchable occasion picker: PR #25 (2026-12-02)

Four commits: the redesign (`bb9e4ac`), a phone overflow fix (`c407377`), the golden-theme refinement (`d75eb05`) and a merge of `main`. The released design is the refined one; the pull request description's first design section (a sage accent) describes the first commit and was superseded.

### Added

- `components/fashion/OccasionPicker.tsx`: searchable, grouped occasion picker (Radix Popover and cmdk) with keyboard support, common choices and screen-reader announcements. Its value is always one of the 32 canonical occasion labels; search words help find a label, and 13 events without an occasion profile are named as not yet supported rather than mapped to a nearby occasion
- Local homepage hero images (`public/images/verdict-hero.webp`, `verdict-hero-detail.webp`) with a provenance record (`specs/design/IMAGE_PROVENANCE.md`)
- `e2e/layout.spec.ts`: no sideways scrolling from 320 to 2560 px, report and advisor layout, navigation order

### Changed

- Champagne-gold editorial theme on warm obsidian and ivory; distinct verdict tones; Bodoni Moda display type with Inter for text (both self-hosted)
- One shared page container (`.page-shell`) instead of per-page widths
- Homepage, dashboard, profile, settings and history layouts; sidebar order Dashboard, Style profile, New analysis, History, Settings
- Decision report: verdict header beside the occasion context, ratings as a grid of cards, observations beside their limitations, Shopping Advisor laid out by the number of suggestions

### Fixed

- Dashboard cards overflowed the screen on phones in CI (Linux font metrics); both dashboard grids now use one column on small screens

### Unchanged

- Verdict engine, weights, bands, prompts, schemas, API routes, spend guard, Shopping Advisor logic and the occasion catalogue

---

## Saved analysis summaries: PR #26 (2026-12-02)

### Added

- `lib/services/savedSummaryService.ts`: opt-in, local-only saved summaries in `localStorage` (`verdict_saved_summaries`, version 1, at most 30, newest first). Each summary holds a random local id, when it was saved, the canonical occasion, the garment mode, the calculated verdict and score, and the six rating labels. No photo, explanation, observation, evidence, Style DNA, preference or Shopping Advisor text
- Automatic saving, off by default, turned on only by the user in History (`verdict_saved_summaries_auto`); "Save summary" on a report saves that one decision
- History: list, delete one, delete all, each deletion after a confirmation dialog (`components/fashion/ConfirmDialog.tsx`, Radix AlertDialog); separate messages for damaged data, data from another version, blocked storage and a full quota. Unreadable data is never saved over; it is cleared only on request
- The dashboard shows saved summaries in place of the examples when there are any

### Fixed (review commits in the same pull request)

- Saved-summary cards wrap their rating rows at 320, 1024 and 1280 px
- Deletion dialogs stay centred and on screen
- The summary copy says that it records when it was saved

### Unchanged

- Existing storage keys (`verdict_style_profile`, `verdict_ai_style_profile`, `verdict_profile_prompt_dismissed`) and the code that reads them; nothing is sent to a server

---

## Runtime prompt packaging verification: PR #28 (2026-12-03)

Merge commit `4b6c5ae` (feature commit `8355bc6`). Preventive hardening from engineering backlog item J; **not a fix for a confirmed Production defect**. A mock-mode build at `bf6895d` had already shown both runtime prompts in the API route trace and the standalone output through automatic tracing.

### Added

- `scripts/verification/verify-prompt-packaging.cjs`: after a build, checks that `memory/SYSTEM_PROMPT.md` and `memory/STYLE_PROFILE_SYSTEM_PROMPT.md` exist and are not empty, that both resolve from the API route trace (`.next/server/app/api/[[...path]]/route.js.nft.json`) by path rather than by filename, and that `.next/standalone/memory/` holds byte-identical copies. Node built-ins only; no network, server or credentials; exits non-zero on any failure
- CI step "Verify runtime prompt packaging", directly after the production build in the Node 22 and Node 24 jobs

### Changed

- `next.config.js`: `outputFileTracingIncludes['/*']` lists the Style DNA prompt beside the analysis prompt, so its packaging no longer depends on automatic tracing. The glob also adds it to the page traces; the standalone output keeps one copy

### Verification

- A fresh Windows build (mock mode, unusable model credentials) and the Linux CI builds passed; both prompts traced and packaged byte-identical to source
- 13 local cases on copies of the build output: one control passed, twelve broken cases failed as expected
- The packaging check passed on Node 22 and Node 24, before and after the merge; 196 related existing tests in nine suites (prompt versions, OpenAI services, spend units, prompt budget and garment modes among them) and the type check passed
- No paid AI calls

### Unchanged

- Both runtime prompts, their loading code, prompt versions and the prompt budget; scoring, schemas, API contracts and dependencies

### Not verified

- The files inside the deployed Vercel function were not inspected directly

---

## Report-level mock provenance (A1): PR #30 (2026-12-04)

Merge commit `77f6e3c` (feature commit `abb5ad5`). Engineering backlog item A1.

### Added

- `X-Verdict-Analysis-Mode: mock | openai` on successful `POST /api/analyze` responses (`complete` and `unable_to_analyze`), set from the same `analysisMode` value that selected the branch. Error responses, other endpoints and `OPTIONS` carry none (`lib/services/analysisProvenance.ts`)
- The browser reads it from the same response (`postFormData` returns `analysisMode`); only exactly `mock` or `openai` count, anything else is `unknown`. It is kept with the validated result, never inferred from report text
- A fixed, non-dismissible note above the verdict of a mock report: "Example result: mock mode. No photo was analysed."

### Changed

- A new report opens at the top of the page, instantly, with focus on the report; once per result, never for interactions inside it, failures or cancellations

### Unchanged

- Response bodies, schemas and fingerprints, prompts, the verdict engine, CORS and origin policy, spend guard, saved summaries (provenance in summaries is A2)

---

## Saved-summary provenance (A2): PR #32 (2026-12-04)

Merge commit `c84f7f0` (2026-12-04 18:31 UTC). Version-2 saved-summary storage is released; the Production deployment of `c84f7f0` was verified READY. Engineering backlog item A2.

### Changed

- Saved summaries are stored as version 2 (`verdict_saved_summaries`, same key), with one added required field, `analysisMode` (`mock`, `openai` or `unknown`): the report's validated A1 value, for manual and automatic saving alike. A missing or unrecognised value is stored as `unknown`
- Version 1 is still read: each valid entry is returned with `analysisMode: "unknown"` and every other value unchanged; reading writes nothing. The document is stored as version 2 when the user next saves or deletes a summary. Other versions stay unreadable and are never written over
- History and dashboard cards label every summary "Mock example" (with "No photo was analysed."), "OpenAI analysis" or "Analysis source unknown" (with "The original execution mode is unavailable.")
- The Save Summary panel, History and Settings list the analysis source and the random ID among the stored fields

### Unchanged

- Cap (30), order, duplicate rule, consent and automatic-saving default, deletion confirmations, no-score `null`, the handling of damaged storage, and everything outside saved summaries

---

## Benchmark block-level validity (B): PR #33 (2026-12-04)

Merge commit `3394c62` (2026-12-04 20:04 UTC). The Production deployment of `3394c62` was verified READY; all four post-merge CI jobs passed. Engineering backlog item B. Developer tooling only.

### Added

- `benchmark/blockValidity.ts`: judges the observations, rating evidence, outfit components, outfit contributions and Shopping Advisor of each run with the production builders (`buildVisualEvidence`, `buildShoppingAdvisor`, `buildOutfitComponents`), in the route's order and with its context, and reads refusal diagnostics from the builders' own structured warnings. Statuses `available`, `partial` (rating evidence and contributions only), `unavailable`, `not_applicable`, or `unmeasurable` with a reason that never counts as a failure
- Benchmark: a `block_validity` field on each run record and an additive `block_validity` summary in the results file and console: per block and per garment mode, with eligible runs and distinct cases as denominators, null where nothing was eligible, and diagnostic counts. Informational; not an acceptance criterion
- Evaluation: a companion report, `verdict-block-validity-report/1`, written next to each evaluation report as `<name>.blocks.json` and appended to its Markdown
- `tests/evaluation/blockValidity.test.ts`: the adapter, aggregation, warning-capture safety, metric integrity on every committed dataset, and a synthetic Case C regression fixture (technical acceptance, runs in CI); plus two checks that replay the real Case C recordings of 2026-11-30 when they exist locally (git-ignored; skipped otherwise)

### Unchanged

- `valid_output_rate` and every other benchmark and evaluation figure, `verdict-evaluation-report/6`, the committed baselines, the regression rules, recordings and their fingerprints, prompts, schemas, validators, the verdict engine, the API and the browser

### Known limits

- The original Case C manifest (fingerprint `e4dd3bbfb370`) no longer exists, so a matching replay of the original recording is blocked. Its replay against the corrected manifest is supplementary diagnostic evidence only, marked as a mismatch and refused as a baseline
- Report names: a replay of a recording made for another manifest is written as `<stem>-recording-<recording fingerprint>` (`evaluation/reportName.ts`), so the matching and mismatched Case C replays no longer overwrite each other. Every other run keeps its name. Two matching replays of different recordings made for the same manifest with the same top-level prompt version still share a name
- Block validity is structural. A valid block is not shown to be correct, grounded or useful

---

## Historical replay evidence (C): accepted 2026-12-05

Merged in PR #34 (merge `a939834`, 2026-12-05 UTC).

Historical replay evidence accepted on 2026-12-05 UTC. Three matching historical replays passed and reproduced their recorded verdicts and scores. The original Case C matching-manifest replay remains blocked because its original manifest is unavailable. This limitation is explicitly accepted for backlog C closure. Recorded in the documentation pull request from branch `feat/historical-replay-evidence`; the evidence acceptance does not depend on that pull request's merge. Documentation only. Engineering backlog item C.

### Added

- `evaluation/LIVE_VALIDATION_PLAN.md`, "Historical replay results (backlog C, 2026-12-05 UTC)": inventory and fingerprints of the four 2026-11-30 recordings, strict eligibility, the three matching replays (verdicts and scores reproduced exactly, every applicable block available), reproducibility, historical token use and calculated cost, findings and limits

### Not changed

- Code, recordings, manifests, results files, baselines, the replay runner and its fingerprint rules. No model call

### Known limits

- The first Case C recording cannot be replayed against its own manifest, which no longer exists; it remains diagnostic evidence only. This exception is explicitly accepted for closure; it is not four matching replays
- Strict refusal of a mismatched recording was a task-level preflight; an opt-in strict replay mode is recorded as backlog item N, unscheduled
- Synthetic images, one call per case and prompt version: no accuracy figure

---

## Zod 4 security remediation (G): PR #35 (2026-12-05)

Merge commit `fe541b7` (2026-12-05 07:43 UTC). All four post-merge CI jobs passed (Node 22 and 24: 1,937 passed, 3 skipped; Playwright 233 passed; dependency audit). The Production deployment of `fe541b7` was independently verified through Vercel on 2026-12-05: READY, with the Production domain assigned to it. G is fully released. Engineering backlog item G.

### Security

- `zod` 3.25.67 → 4.6.7 (exact), patched for GHSA-mrhx-c7xc-m3w5 (high, memory exhaustion while validating oversized collections; first patched in 4.6.6). 4.6.7 has the same code as 4.6.6 and, unlike 4.6.6, provenance that verifies against the official repository history. Only the Zod entry of `package-lock.json` changes
- The exception for that advisory is removed from `security/audit-exceptions.json`, which now lists none. The raw production audit reports no advisory; the policy check passes without any exception

### Changed

- String length bounds are written with `utf16Min`/`utf16Max` (`lib/services/validation/utf16Length.ts`), so they keep counting UTF-16 code units as under Zod 3; Zod 4 alone would count code points
- `dimension_ratings` in the benchmark manifest uses `z.partialRecord`, so any subset of the six dimensions is still accepted
- `tests/helpers/zodFingerprint.ts` reads Zod 4 schema definitions and writes the same canonical description

### Unchanged

- `analysis-output/4` (`4883ec6a125d`) and `profile-output/1.0` (`92ade7f4ea84`) fingerprints, prompt versions, response bodies, storage keys and versions, the verdict engine, the evaluation metrics, reports and baselines, and every historical replay (verdicts and scores reproduced exactly)

### Known differences (Zod 4 behaviour)

- A collection above its bound is refused before its elements are parsed (the advisory's fix), so the logged issue paths of such a refusal are fewer; the refusal itself is unchanged
- Intentional tightening of recording metadata: the `usage` token counts and `max_output_tokens` refuse integers beyond 2^53 (valid JSON, but not exactly representable in JavaScript), and `latency_ms` refuses `Infinity` (not valid JSON). Every committed and historical recording is still accepted
- Zod's own issue codes and messages are worded differently; the application logs paths only, and every custom message is unchanged

---

## Deterministic verdict rounding (D): PR #36 (2026-12-05)

Merged to `main` on 2026-12-05 at 09:24:28 UTC as `5aa7d0e` (feature commits `7785cf9`, `87171f7`). Post-merge CI passed: type check, Jest and build on Node 22 and 24 (1,958 passed, 3 skipped, 96 suites; Redis integration passed), Playwright (233 passed) and the production dependency audit. Production deployment READY with the public domain assigned to the merge commit, independently verified through Vercel. Engineering backlog item D. An explicitly authorised correction of the frozen verdict engine. Corrected verdict-table digest `ca13a4e6132dd51e7f133d9384a54ebd5b546680cd84e1ff7519d1308083f882`; historical saved summaries preserved; no evaluation baseline replaced.

### Fixed

- `computeVerdict()` rounds exactly half up: integer weights (30, 25, 20, 15, 10), integer sums and quotient-and-remainder rounding on integer tenths, bands chosen from integer tenths (45, 35, 25). 43 of the 3,125 weighted rating combinations, all exact half-way scores, showed 0.1 too low under floating point and now show the correct score; 2 of them move up one band (4.4 Recommended → 4.5 Highly Recommended; 2.4 Not Recommended → 2.5 Consider Alternatives)
- `VERDICT_TABLE_DIGEST` updated deliberately (`464f4cb0…` → `ca13a4e6…`)

### Unchanged

- Rating values, weights, thresholds and band names, the exclusion of style consistency, the rescaling for Unable to Evaluate, the no-score case, the response shape, prompts, schemas and their fingerprints
- Saved summaries keep the score and verdict they were saved with; nothing is recalculated, relabelled or migrated. New reports are saved with their corrected result
- Every committed evaluation report and baseline (byte-identical) and the three matching historical replays (A Highly Recommended 4.8, B Highly Recommended 4.6, corrected C Recommended 3.8)

---

## Browser verdict integrity (E): PR #37 (2026-12-05)

Merged to `main` on 2026-12-05 at 10:29:38 UTC as `35a9d48` (feature commit `4fca24f`). Post-merge CI passed: type check, Jest and build on Node 22 and 24 (2,091 passed, 3 skipped, 99 suites; Redis integration passed), Playwright (249 passed) and the production dependency audit. Production deployment READY with the public domain assigned to the merge commit, independently verified through Vercel. Engineering backlog item E. Defensive validation: no Production server has been observed sending a contradictory result; the gap was that the browser would have shown and saved one.

### Added

- The browser refuses a complete analysis result whose score or band is not exactly what the shared `computeVerdict()` gives for its six ratings (`checkAnalysisResponse`, new codes `verdict_mismatch` and `unsupported_scoring_version`). The received verdict is shown unchanged when it matches; a calculated verdict is never shown in its place
- `X-Verdict-Scoring-Version: verdict-score/2` on successful complete results of `POST /api/analyze`, mock and OpenAI (`lib/services/scoringVersion.ts`); omitted on `unable_to_analyze`, errors and other endpoints. A missing header is checked against the current calculation; any other value refuses a complete result
- Two error states in the existing design: "Verdict Could Not Be Verified" and "Analysis Version Mismatch" (refresh advised, never automatic). A refused result never reaches the report, gets no analysis id and is never saved, manually or automatically; nothing is retried
- Tests: all 15,625 rating combinations built by the server and accepted by the browser unchanged; contradiction, compatibility, header, transport and page tests; `e2e/verdict-integrity.spec.ts`

### Changed

- `tests/core/analysisResponseValidation.test.ts`: the test that accepted a contradictory score and band now requires a valid decision to be kept and a contradictory one to be refused
- `tests/helpers/uploadTestUtils.ts`: the page-test response claimed 4.1 for ratings that calculate to 4.3; corrected. A second helper gives a consistent Highly Recommended 4.6 body for tests that overrode only the band and score
- The analysis page clears the previous report's analysis id when a new request starts

### Unchanged

- `computeVerdict()` and the verdict-table digest, response bodies, schemas and their fingerprints, prompts, `X-Verdict-Analysis-Mode`, CORS, spend protection, saved-summary keys, versions and stored values, optional-block degradation, evaluation reports and baselines

### Known limits

- A browser bundle loaded before this change cannot enforce the check
- Passing means the verdict agrees with the ratings received; it says nothing about model accuracy, grounding or fashion quality, and the header is compatibility metadata, not authentication

---

## Colour consistency correction (F): PR #38 (2026-12-05)

Merged to `main` on 2026-12-05 at 11:51:08 UTC as `5750dbd` (feature commits `1baca5b`, `d429254`). Post-merge CI passed: type check, Jest and build on Node 22 and 24 (2,163 passed, 4 skipped, 100 suites; Redis integration passed), Playwright (249 passed) and the production dependency audit. Production deployment READY with the public domain assigned to the merge commit, independently verified through Vercel. Engineering backlog item F. Advisory consistency flags only.

### Fixed

- `colour_not_observed` no longer fires on a colour the explanation explicitly attributes to the user's stated favourite colours ("its dominant white differs from the preferred black and grey"), when that colour is one of the favourites the request carried and the preference appears in an explicit context: after a contrast ("differs from", "unlike", "than", "not", "versus"; a bare "from" does not count), in a preference-only statement opening the sentence, or after "you prefer", with the colour list ending where the preference ends. Only that occurrence is exempt: the same colour named as the garment's colour, or preference wording that describes the garment ("the garment is in your preferred black", "your preferred black blazer", "made from your preferred black fabric"), is still flagged. Historical smoke-test Case B no longer shows the unwarranted flag

### Changed

- `checkConsistency()` accepts optional, transient `favoriteColors`; the API route passes the validated style preferences' favourite colours through `AnalysisResultExtras.favoriteColors`, and evaluation passes the manifest's, so both apply the same check to the same context. Nothing new is returned, stored, logged or sent in a header
- Evaluation: the replay-B report's `uncertainty.consistency_flag_rate` falls from 1 to 0 (one case, too few to conclude); every other report is unchanged

### Unchanged

- `occasion_not_selected` and `confident_on_partial_evidence`; every existing colour exemption and true positive; flag codes and the fixed detail vocabulary; ratings, explanations, `computeVerdict()` and the verdict-table digest; prompts, schemas and fingerprints; Style DNA, personalisation, the Shopping Advisor; browser verdict integrity; saved summaries; committed baselines and scenario expectations

### Known limits

- A bounded word-level heuristic, not language understanding; it cannot guarantee that every unanticipated phrasing is read correctly. It recognises only the explicit contexts above. Other phrasings, a colour named before the cue, "you said you like", multi-word favourites and Style DNA wording are still checked; Style DNA's `color_palette_notes` is not supplied to the analysis model, so there is no Style DNA colour preference to attribute
- A heuristic over words, not semantic understanding; fixing one recorded case is not a measured accuracy gain

---

## Consented evaluation infrastructure (H1-A3): pending review

> **Correction, 2026-12-09.** Merged as PR #39 on 2026-12-05 UTC (`7244922`). The heading and the text below are kept as written before the merge.

Implemented on branch `feat/golden-v1-human-review`; not merged. Developer-evaluation tooling only: the deployed application is unchanged. No real participant data has been collected or processed.

### Added

- A fifth manifest source, `consented_evaluation`, for private evaluation datasets used under recorded consent and permissions, and a top-level manifest `dataset` name (required with such cases)
- A private, git-ignored authorization ledger format (`verdict-authorization-ledger/1`) and one shared fail-closed check (`evaluation/authorizationCore.cjs`, typed in `evaluation/authorization.ts`) for six scopes and six actions; checked at manifest loading, human review, live preflight, each external request, recording, replay and readiness
- `private_dataset` marker on recordings of consented runs; replay needs the same dataset's manifest and ledger
- `--ledger` for the evaluation commands and review scripts, `BENCHMARK_LEDGER` for the benchmark; consented reports written to `benchmark/results/private-evaluation/`
- A withdrawal-impact dry run that lists affected cases (including shared photos), files, recordings and references, and deletes nothing
- The bytes prepared for each request are bound to the authorized SHA-256 (a file swapped after preflight, or swapped and put back, is refused); private paths, images and permission records are contained after resolving links and junctions; the ledger itself must be in a private folder
- PR #39 corrections: the live benchmark needs `record_output` as well as `external_request` at preflight and before each request; a consented output whose retention is not authorized when it arrives is not handed back to the run (error `output_not_retained`, usage and cost only), and the ledger is read again before any file is written, reducing affected records and recording entries the same way; every consented artifact destination and folder is checked before it is created or written (redirected private roots and dangling links refused); permission records must be regular readable files, the permissions folder must stay beside its ledger, keeper and provider dates may not be in the future and approval may not precede review; revoking one authorization stops every other authorization of the same non-public file (`shared_image_revoked`)
- `tests/evaluation/consentedEvaluation.test.ts` (72 tests, synthetic data only), including revocation and expiry after preflight and between a model answer and its recording, changed images, traversal, absolute paths and Windows junctions

### Changed

- Written-permission images are resolved: usable only in `consented_evaluation` cases, never as `public_license`
- The reference validator's message lists the new source (one existing test expectation updated)

### Unchanged

- `synthetic`, `public_license`, `owned` and `approved_volunteer` behave exactly as before; `RECORDABLE_SOURCES` is unchanged; ordinary owned and volunteer outputs stay withheld
- Every earlier recording, reference, manifest, report and baseline (24 evaluation artifacts byte-identical); the live opt-in and spend cap; `store: false`; the API route, frontend, prompts, schemas, scoring and dependencies

---

## Consented second reviews and comparison groups (H1-A4): PR #40 (2026-12-05)

Developer evaluation tooling only. Merge commit `3a41724`. The deployed application is unchanged.

### Fixed

- `second-review merge` now enforces authorization for consented references: it requires the manifest, the ledger and the images, and checks them before any difference is printed or anything is written. Before, it accepted `--ledger` without using it

### Added

- `review-stubs --groups-from <template>` keeps the comparison group of planned pairs

---

## Generated garment images in hybrid evaluation (H1-A4): PR #41 (2026-12-06)

Developer evaluation tooling and documentation only. Merge commit `558ccb2`. The deployed application is unchanged.

### Added

- Image basis `ai_generated` in the authorization ledger, accepted only in the dataset `hybrid-golden-v1-pilot`, only with no identifiable person, and never for a case's personal photo
- A scoped policy for hybrid datasets in `evaluation/HUMAN_REVIEW.md`

---

## Browser evaluation runner: PR #42 (2026-12-07)

Developer tooling only. Merge commit `b827753`. The deployed application is unchanged.

### Added

- `browser-eval/` and `npm run eval:browser`: runs a list of analysis cases through the real pages in Chromium, one request per case, and writes one report (HTML, JSON, CSV) that keeps technical execution, objective checks and human judgment apart
- Mock by default, at no cost. A live run needs an opt-in phrase and an owner-written authorization bound to the manifest and the image bytes, rechecked before each case; a live batch stops at any failed step or check and retries nothing

### Known limits

- It measures no fashion quality. `max_usd` is compared with a reservation estimate and does not limit actual spending

---

## Practical evaluation (2026-12-07 and 2026-12-08)

No pull request: an evaluation, not a code change. Thirty cases were run live through the browser runner, and the product owner accepted the result as the practical technical baseline. 29 of 30 cases passed every applicable objective check, and no case had been reviewed by a person at that point, so this is not an accuracy measure. (The product owner later assessed the garments personally. That is not independent validation; see the roadmap.) Figures and limits: `memory/ROADMAP.md`, "Stage 2".

---

## Documentation synchronization (Stage 2.1B): unreleased

Documentation only; no application, test, prompt, schema, scoring or dependency change.

### Changed

- Release checkpoints brought up to PR #42; stage definitions, owner decisions and the practical evaluation added. H1 and H2 recorded as deferred, unmet
- Cost wording: a reservation is an estimate from configured bounds, not a guaranteed maximum or the provider's bill
- The July 2026 benchmark, the Phase 1 requirements, the original evaluation template and twelve Phase 3 specifications labelled as historical, with their original text kept

---

## Stage 3B-1 deterministic recommendation guardrail (`verdict-score/3`): unreleased

Branch `feat/stage-3b-1-verdict-guardrail`, from `main` `24b0d4c`. Policy P7, approved by the product owner (decisions D1 and D2) on the basis of the Stage 3A design. No prompt, model, schema, spend or dependency change.

### Changed

- `computeVerdict` applies verdict caps after the unchanged weighted score, as min(score, cap): occasion or formality Poor, at most 3.4; both Poor, at most 2.4; occasion Unable to Evaluate, at most 3.4 (formality Unable to Evaluate is not capped). The band is taken from the capped score; the all-unrated result is unchanged
- Over the 3,125 weighted combinations: 146 Highly Recommended, 988 Recommended, 1,776 Consider Alternatives, 215 Not Recommended; 623 combinations lower, none higher
- `X-Verdict-Scoring-Version` is now `verdict-score/3`. The browser refuses a live result labelled `verdict-score/2`
- The report shows a "Score capped" note, from fixed text derived from the ratings, when a cap lowered the score. The calculation copy in the report and on the dashboard mentions the caps

### Kept

- `computeVerdictV2`: `verdict-score/2`, frozen, for replaying earlier results (`VERDICT_CALCULATIONS`)
- Saved summaries keep the score and verdict they were saved with; nothing recalculates them
- Recorded evaluations are replayed under the scoring version they name; a recording without one predates `verdict-score/3` and is replayed under `verdict-score/2`. All four committed baselines are byte-identical. New recordings name the current version

---

## Stage 3B-2 accurate summaries and conflict warnings: unreleased

Branch `feat/stage-3b-2-honest-summaries`, from `main` `2db0617`. Not merged or deployed. It changes how a result is described, not the result: no rating, confidence, score, verdict, prompt, model, schema, spend, dependency or response-field change, and no new AI call. It makes no claim that fashion accuracy improved.

### Changed

- `things_to_consider` and `next_step` are written by a deterministic summary policy, `lib/services/reportSummary.ts`, called by `buildCompleteAnalysisResult` after `computeVerdict`. It reads the ratings, the calculated band, the validated observations and evidence, the garment mode and the consistency flags. The earlier text read the ratings and the band only
- The unconditional "No major conflicts were identified across the evaluated dimensions." is gone. A result with nothing to consider shows "No significant concerns were identified in the available assessment."; any material limitation removes that line
- A positive verdict is qualified, first match wins: views reported as different garments; views unclear; observations or evidence unavailable; every photo limited ("Based on limited photo evidence; check the notes below before deciding."); a key rating uncertain, missing or flagged; occasion fit or formality Fair ("Works for this occasion with care; check the considerations first.")
- Consider Alternatives keeps its sentence and gains one reason for caution in front of it, taken from the ratings alone: occasion fit not evaluated, or occasion fit or formality Poor or Fair, worst first; otherwise the other weighted ratings rated Poor, or failing that Fair ("Formality is rated Poor and occasion fit is rated Fair. Compare this with a few alternatives before purchasing."). A rating the model was unsure of is marked "with low model confidence". No cause is given for a rating. Under an apparent different-garment conflict the conflict is stated and no rating is named. The neutral sentence remains the fallback
- When nothing weighted could be rated, the next step says there was not enough information for a meaningful purchase recommendation. The no-score display is unchanged
- The considerations add, where the validated data states it: the views conflict, unavailable observations or evidence, the photo limits with the ratings whose evidence cites them, several items in one photo, Low confidence on occasion fit or formality, flagged explanations, and evidence missing for some ratings. The rating lines keep their wording and order
- Response fixtures follow the builder: four changed in their two summary texts only, and two were added (`single-garment-clean`, `garment-views-different-items`). `e2e/support/bandScenarios.ts` takes its summary text from the policy

### Kept

- `computeVerdict` and `verdict-score/3`, the frozen `computeVerdictV2`, the "Score capped" explanation, the all-unrated result and the abstention path: unchanged
- The Not Recommended sentence and both clean positive sentences: unchanged
- Saved summaries, the evaluation, the benchmark and the four committed baselines read neither text: unchanged. Recorded browser evaluations keep the text they were recorded with

### Rule precedence

Documented in `lib/services/reportSummary.ts` and in ARCHITECTURE.md, "Summary text". A negative verdict keeps its own sentence; a capped verdict is never positive; an explicit different-garment conflict is stated under every band.

### Historical replay (private, read-only; case-level results are not committed)

The 29 scored responses and the one abstention of the December 2026 practical evaluation, replayed through the policy from the recorded blocks:

- 29 of 29 `verdict-score/3` scores and bands identical with and without the summary; 29 of 29 recorded results reproduced by `verdict-score/2`; the abstention is still an abstention; the recordings were only read (tree hash unchanged)
- Next step, against `main`: 12 of 29 changed (5 "with care", 3 "limited photo evidence", 1 different-garment conflict, 3 Consider Alternatives now carrying their reason); 17 unchanged, including all 5 Not Recommended
- The old reassuring line appeared in 14 recorded responses: 3 now state a limitation instead, 11 show the restrained line
- Considerations added: 5 photo-limit lines, 3 several-items notes, 1 unavailable-blocks line, 1 views-conflict line. None removed except the old line
- This matches the Stage 3A expected list, with four documented differences: the different-garment case gets the views sentence in place of the general limited-evidence sentence; the three Consider Alternatives next steps change, by an owner amendment of that list; the three consistency flags proposed in Stage 3A and the outfit tension line were deferred by the product owner
- Correction to the Stage 3A summary: the blurred-photo response never contained the "No major conflicts" line (it listed a seasonality note); only its next step overstated

### Verification

- `tests/core/reportSummary.test.ts`: each rule, the precedence, determinism, and on all 3,125 weighted combinations under seven advisory input sets: every verdict equals `computeVerdict`, no rating changes, and the next step agrees with the band
- `e2e/summary-warnings.spec.ts`: five results on a desktop and a phone viewport, mock only

### Known limitations

- The summary reports what the validated blocks state; it does not verify them. Evidence validation and confidence calibration are later work packages
- The Not Recommended next step does not name a reason; the considerations and the "Score capped" note do. The Consider Alternatives reason names ratings, not their causes
- `colour_not_observed` does not qualify a verdict; it stays beside its rating
- Wording was reviewed against recorded responses of one evaluation set with one reviewer; it is not validated with users

---

## Stage 3B-3 occasion, formality and preference calibration: closed, not released

Two prompt candidates were implemented and evaluated locally against the released prompt (authorized live comparisons on an adapted development set of the December 2026 practical evaluation). Both improved agreement on clearly suitable garments; neither was approved for release because of rating, evidence and recommendation regressions. Nothing from Stage 3B-3 is on `main`: the analysis prompt, the text bound and the model configuration are unchanged here.

---

## Stage 3B-4a deterministic evidence consistency warnings: unreleased

Branch `feat/stage-3b-4a-evidence-consistency`, from `main` `e7af8e8`. Local and uncommitted. No prompt, model output schema, scoring, validator, model, spend or dependency change, and no new AI call. It makes no claim that fashion accuracy improved.

### Added

- `excellent_despite_image_limit`: an Excellent rating while every garment photo reports an image limit that can hide what decides that rating (`LIMITS_THAT_CAN_HIDE` in `lib/services/consistencyService.ts`). Blur, low resolution, a crop, too little of the garment and an occlusion count for every rating except colour harmony; lighting and shadow count for colour harmony only; an unusual angle, several items and text in a photo never count. One limited photo among several never fires. It reads the validated observations and the rating only, not the evidence's own support label and not any text. The detail names the limits, from the fixed vocabulary
- `person_photo_cited`: a rating other than colour harmony whose validated evidence lists the personal photo as a source. Colour harmony is exempt. It reads only the declared source
- One vocabulary for every consumer, `lib/constants/consistencyFlags.ts`: the result type, the browser's response validation and benchmark manifests

### Changed

- The report shows each new flag beside its rating ("Check this explanation", a fixed sentence, "The rating itself is shown as given"). The photo-limits line names a flagged Excellent rating under "Ratings potentially affected" when its evidence does not cite the limit (the existing "Ratings limited by this" keeps the ratings that cite it); `person_photo_cited` adds one line naming the ratings concerned
- Next step: under Highly Recommended or Recommended, `person_photo_cited` replaces only the band's own unqualified sentence with "Some assessments cite your personal photo where garment-specific evidence is expected; check them against the garment photo before deciding." Every earlier rule keeps precedence; Consider Alternatives and Not Recommended are unchanged; `excellent_despite_image_limit` never changes the next step. Results without the flags read exactly as before
- Two response fixtures follow the builder: `single-garment-full` (Excellent colour harmony on a photo with lighting) and `single-garment-limited-flagged` (Excellent formality on a blurred, cropped photo) gain `excellent_despite_image_limit`; one synthetic fixture was added (`single-garment-evidence-warnings`)

### Compatibility

- `analysis-output/4`, `verdict-score/3`, the frozen `verdict-score/2`, every validator, every rating and confidence, saved summaries, recordings and the four baselines are unchanged
- A browser built before this change drops the two unknown codes, as it drops any unknown code, and keeps the result and its verdict

### Verification

- Unit tests for each rule, the fixed table, several photos, missing and legacy blocks, the summary lines, the browser vocabulary and scoring invariance over all 3,125 combinations; a Playwright spec on desktop and phone
- Private historical replay of recorded development responses: detection counts matched the design's frozen expectations exactly; every verdict, score, rating, confidence and existing flag was identical to the released code; every result without a new flag had a byte-identical summary and next step; one next step changed, a Recommended result citing the personal photo

### Known limitations

- The rules read what the model reported. A limit the model did not report, or a personal-photo dependence it did not declare, is not detected; a flagged rating may still be right
- In outfit mode an Excellent rating is flagged only when every item photo is limited

---

## Stage 3B-4b several-items guidance: verified and closed without changes

Verified on released `main` `f78ff56` (2026-12-11). The guidance the Stage 3B-4 design assigned to 3B-4b was already released with Stage 3B-2 (PR #45): a garment photo reported to show several items adds "…shows several items, so the ratings may describe only one of them", with "To rate items together, use "Items of one outfit" with one photo per item." for one garment photo or views of one garment, and "Use one photo per item." in outfit mode. The mode name comes from the mode labels the interface uses. The text never switches the mode, starts another analysis or changes a rating, a confidence, the score or the band, and it is not written when the observations are unavailable or were refused (the summary says they are unavailable instead). No application change and no new test was needed; the 169 focused tests of the summary, the garment modes and the Stage 3B-4a warnings passed.

---

## Runtime analysis text-budget check

Branch `feat/analysis-runtime-text-budget`, from `main` `f78ff56`; released as pull request #47, merged to `main` on 2026-12-11 (UTC) as `3dbab63`. No prompt, model, price, reasoning effort, token limit, image assumption, timeout, spend limit, rate or concurrency limit, scoring, validation, response schema or dependency change, and no new AI call. The check was first written during Stage 3B-3; only the check is taken from there, with `main`'s 8,000 bound.

### Added

- `lib/services/openai/promptTextBudget.ts`: the UTF-8 byte size of an analysis request's text, that is the system instructions, every text part of the user message (mode rules, request context and image labels) and a 200-byte allowance. Image parts and their base64 data are never counted
- `analyzeWithOpenAI` builds the request content once, measures it, and refuses text over the selected model's `maxTextInputTokens` before the provider call, with the existing configuration error. The content that was measured is the content that is sent. Nothing is truncated or retried
- Config issue `prompt_text_over_bound`, the only thing logged for a refused request

### Behaviour

- A refused request makes no provider call. Through the API route it is answered as any configuration error (HTTP 500, "The analysis service is not configured. Please try again later."), its reservation is settled at zero and its concurrency lease is released, by the settlement path that already existed
- The largest request text the tests construct from input the route accepts is 7,971 bytes, and 7,999 with the unknown 64-character occasion only a benchmark manifest can carry; both are within 8,000, so the tested request shapes are sent as before

### Verification

- The budget helper and the runtime check share one measurement, and the helper fails if they differ. The released worst case is reproduced: single 7,532, views 7,961, outfit items 7,999
- Unit tests: exactly at the bound (sent) and one byte over (refused) for both models; far larger text; two-, three- and four-byte characters; the largest accepted request in each garment mode for every occasion; a benchmark model override; image data not counted. The largest inputs are checked against the route's own parsers and the Style DNA schema rather than assumed
- Route tests with the in-memory spend store: no provider call, settlement at zero, no remaining lease, no spend counted, the safe error body and no prompt, user input or credential in the logs, for one garment and for a three-item outfit

### Known limitations

- A byte comparison, not a tokenizer measurement, and not a provider-enforced or billing limit: it keeps a request within the text assumption of the reservation. The per-image bound remains an assumption
- Analysis only. The profile operation's text bound is still enforced by tests alone
- One byte is left in outfit mode for a benchmark's longest occasion, and 29 bytes for the largest request the route accepts. A prompt edit that needs more room now fails closed with a configuration error instead of exceeding the bound

## Stage 3C-1: several-items guidance when the observations are refused (2026-12-12)

Released: pull request #48, merged to `main` on 2026-12-12 UTC as `4d52553` (branch `feat/stage-3c-1-evidence-guidance`, from `main` `3dbab63`). No prompt, model, price, limit, scoring, validation rule, response schema, consistency warning or dependency change, and no new AI call.

### Fixed

- **The several-items advice no longer disappears with a refused observation block.** When one photo shows several items, the model sometimes writes a single entry that names what it sees (`identification: observed`) but gives it no single category (`category: unclear`). The validator refuses that entry as inconsistent, so the observations and the rating evidence become unavailable. The report then said only that the photo details were unavailable, although the model had marked the photo `several_items`. The report now also says, as a possibility: "The garment photo may contain several items, so the ratings may not describe every item shown. To rate items together, use "Items of one outfit" with one photo per item." Views and outfit items use their existing photo names and advice. The wording for validated observations ("shows several items") is unchanged.

### How it stays fail closed

- The block is still refused: the observations stay `unavailable` with no images, and evidence that cites them is still refused. No garment name, category, colour, detail or other model text from the refused block is restored, shown, logged or sent to the browser.
- This is a narrowly scoped, advisory-only exception approved by the owner on 2026-12-12: one schema-validated closed value may survive one specific refusal. It does not establish what the photo shows, and it is not to be extended to any other field of a refused block.
- `inspectObservations` returns one extra value on a refusal, `severalItemsDeclaredIn`: the numbers of the inconsistent entries whose limits contain the closed value `several_items`. Another image of the same block is never returned, even when it carries the mark. It is returned only when the block's shape passed the strict schema, `identification_inconsistent` is the only problem, every inconsistent entry is the "observed but category unclear" form, and every such entry itself carries `several_items`. Any other problem, a wrong shape, an unknown limit value, the "not visible" form of the inconsistency, or an inconsistency without the mark returns nothing.
- Several items are never inferred from the unclear category or the inconsistency; only the model's explicit mark counts, exactly as it does when the block is valid.
- The value travels server-side to the summary text only (`VisualEvidence` to `AnalysisResultExtras` to `ReportSummaryInput`). It is not part of the response, it is read only while the observations are unavailable, and image numbers outside 1 to 3 are dropped. The summary keeps it apart from validated several-items observations, so the two wordings are never mixed. No warning code and no response field was added.

### Behaviour

- Ratings, model confidence, the score, the verdict, the next step, the consistency warnings, the other "Things to consider" lines and their order are unchanged. The mode is not switched and no further request is made.

### Verification

- 23 unit tests (`tests/stage3c1/severalItemsGuidance.test.ts`) and 4 mock-only browser tests (`e2e/several-items-guidance.spec.ts`) cover the valid path, the refused path and the malformed or contradictory signals.
- Private replay of 134 recorded responses through the application's own pipeline, before and after: 8 responses (three cases, each previously refused for this inconsistency with the mark present) gain exactly that one qualified line; in all 134 everything else is byte-identical. Every response whose observations were unavailable in that set is one of the 8. The recordings are private and are not part of the repository.

### Known limitations

- The line rests on the model's own mark, as it does for valid observations: it is not an independent check that the photo holds several items.
- The observations and the rating evidence of such a response remain unavailable. Describing a several-items photo consistently is a prompt matter and is not addressed here.


## Stage 3C-2 calibration experiments: combined candidate and isolated grounding (2026-12-12; nothing released)

A record of two evaluated prompt candidates. Neither is on `main`; Production keeps the released prompt (`5a46417ea17e`, `6a8b1dc5424f`, `0e83c8874060`), the 8,000 analysis text bound and `verdict-score/3`. Both were run under the owner's written authorization for that run. All figures are development-set results on cases that shaped the candidates: not independent validation and not measured fashion accuracy. Recordings, criteria and analyses are private and are not part of the repository.

### Combined candidate (`705eb27`, branch `feat/stage-3c-2-fashion-intelligence`): not released

- Personal-photo grounding, an occasion and formality scale and a style-preference rule in one prompt. 44 requests (40 candidate, 4 released anchors).
- Its frozen development criteria were **not met**: four of twelve failed (over-rating against the reference, an Excellent rating on a photo the reviewer found only partly sufficient, repeat consistency, an optional block lost). Personal-photo citations fell from 9 of 40 to none. Its second phase was cancelled.

### Isolated grounding candidate (`649c032`, branch `feat/stage-3c-2-isolated-grounding`): completed, not released

- Three prompt sentences only (rate the garment images; the personal photo serves colour harmony only and items worn only there are ignored; evidence names the inputs used), with the analysis text bound at 8,100 on that branch. 24 requests: three garment cases, two synthetic persons, both prompts, two passes, in one session.
- **Grounding threshold met:** the released prompt referred to the person's clothing in 3 of 12 responses (declared sources and, once, only in the wording); the candidate in 0 of 12, with all 12 shown clean. Eight guards passed (substitution, colour, technical validity, coverage, verdict integrity, repeat consistency).
- **Guard T-6 failed:** Excellent among 36 occasion, formality and style-preference ratings rose from 6 to 12 (limit 8), and two responses rated colour Excellent while reporting a lighting limit (limit 1). All of it is on one deliberately darkened test image. Overall decision: **not supported**. The frozen threshold stands and is not reinterpreted.
- The grounding improvement is preserved as experimental evidence. The candidate commit, its branch and the two Stage 3B-3 candidates (`73e8507`, `df7fc2c`) are kept and remain unreleased.

### Follow-up findings (offline, from the retained recordings)

- With the released prompt, every recorded response to that darkened image with the first synthetic person explains its lower ratings with the person's T-shirt and sneakers. Its lower verdict there was contamination, not caution about the photo.
- The model reported a lighting limit for that one image in 8 of 13 recorded responses. Where it did not, the report gave its most confident sentence. This is what R1 (next entry) addresses.
- Unresolved, each separate: integrating the grounding sentences (P2), occasion and formality calibration (P3), style-preference calibration (P4). A future grounding evaluation may use uncontaminated controls; its method needs approval in advance.

## R1: photo evidence and the measured-brightness advisory (2026-12-12; released 2026-12-13)

Branch `feat/assessment-reliability-advisory`, from `main` `4d52553`; released as pull request #49, merged to `main` on 2026-12-13 (UTC) as `c540d6b` (reviewed head `648e781`, identical tree). Post-merge CI and the dependency audit passed on `c540d6b`, and its Production deployment succeeded. Not validated on representative real photographs. It does not build on any prompt candidate. **Advisory only.** No prompt, prompt fingerprint, model, price, text bound, limit, scoring weight, cap, band, scoring version, validation rule, model output schema, Style DNA, Shopping Advisor or dependency change, and no new AI call.

### Added

- **A brightness measurement of each garment photo** (`lib/images/photoBrightness.ts`), taken by the application on the normalised JPEG beside image intake. Integer Rec. 601 luma on a copy scaled to fit 256 x 256 px; the 99th percentile by nearest rank; `low` at or below 140. The personal photo is never measured. Nothing about a photo is stored or logged. A measurement that fails is reported as `unavailable` and never blocks or changes an analysis.
- **An optional response field**, `photo_checks` (`photo-checks/1`): one entry per garment photo with `low`, `not_low` or `unavailable`. Application-derived metadata, kept apart from the model's observations, validated on the server and again in the browser. It must fit the result it belongs to: one photo for a single garment, two or three for views or an outfit, numbered in order, and as many as the observations describe when those are available. Additive: `analysis-output/4` is unchanged, a result without the field reads as before, and a field that is malformed or does not fit is dropped without refusing the result.
- **A "Photo evidence" note in the report**, apart from the verdict, in which each line names its source: "Measured by the application: the garment photo has low brightness.", "Reported by the model: …", both, or "Brightness could not be measured for the garment photo." When every garment photo was measured without a warning and the model's observations list no limit it reads "No low-brightness warning was triggered, and the model reported no photo limitations." A failed measurement is never worded as a check that passed, and missing observations are never worded as the model finding nothing. It always adds that the application measures brightness only and that neither source is a check of overall photo quality. No reliability score and no High, Medium or Low reliability.

### Changed

- **A low measured brightness counts as a photo limit in the summary.** When every garment photo is limited, a positive next step is qualified: with "The ratings are positive, but they rest on limited photo evidence; check the garment with clearer photos before purchasing." where the model reported a limit for every photo, and with "The ratings are positive, but low photo brightness was measured; check the garment with a clearer photo before purchasing." where the rule is met only through the measurement. One dark view among several views of one garment does not qualify the next step; it is named in its own line ("View 2 has low measured brightness, which may make colour and garment details harder to assess."). No rating is named as affected.
- **An outfit names its dark items in the next step.** Each outfit item has one photo, so under a positive band one or more items with a low measured brightness give "The ratings are positive, but low brightness was measured for Item 2; check that item with a clearer photo before purchasing." (plural: "…for Items 1 and 3; check those items with clearer photos…"). Only the affected items are named. When only some items are dark it replaces nothing but the band's own positive sentence; the existing warnings keep precedence. Limits the model reports for single outfit items behave as before.
- **The positive next steps no longer assert confidence.** "You can move forward with this purchase with confidence." is now "The ratings indicate a strong fit for this occasion."; "This is a strong option; review the considerations before making your decision." is now "The ratings indicate a good fit for this occasion; review the considerations before deciding."; "Based on limited photo evidence; check the notes below before deciding." is now the limited-evidence sentence above.
- Mock mode measures the real uploaded photos and uses the same sentences.

### Not changed

- Every rating, confidence, score, cap and band. `computeVerdict` is the only source of the verdict, and darkness alone never lowers one: a Highly Recommended result may carry the advisory (decision D9, resolved for advisory handling).
- The existing consistency warnings and the precedence of the next step. Consider Alternatives and Not Recommended keep their own sentences.
- Saved summaries (they store neither text nor photo checks) and their storage version. Recorded evaluations keep the text they were recorded with.

### Verification (offline, non-billable; 2026-12-12)

- One pass on the final tree: type check clean; full Jest suite 2,828 passed and 10 skipped (the Redis integration suite runs in CI), which includes 152 new tests in `tests/r1/` and `tests/components/PhotoEvidenceReport.test.tsx`; scenario evaluations v1 to v4 with no regression; dependency audit passed; production build and prompt packaging passed (the packaged analysis prompt is byte-identical to its source, and its three fingerprints are the released ones); mock-only Playwright 332 of 332, with `e2e/photo-evidence.spec.ts` on a desktop and a phone viewport and the real route in mock mode answering a dark upload.
- Scoring invariance: for all 3,125 combinations of the five weighted ratings, under `verdict-score/2` and `verdict-score/3`, the score and band are identical whatever the photo checks say.
- Private replay of 198 recorded complete responses (202 recorded calls; 4 are abstentions with nothing to rebuild) through the pipeline, with the photo checks recomputed from the original garment images: ratings, confidence, score, band, consistency warnings, observations and evidence identical in all 198; the summary text identical in the 179 whose photos are not marked; the 19 with a marked photo (two deliberately darkened test images) all carry a qualified next step, 5 of them newly. The recordings are private, were not modified and are not part of the repository.
- The existing tests that pinned the three reworded sentences and the exact response keys were updated to the new sentences and to the additional optional field; none was removed, skipped or loosened.

### Known limitations

- **Not validated on representative real photographs.** The threshold was fixed once from 21 synthetic studio-style images (the half-brightness photo measured 123; every other 203 to 255) and was not tuned afterwards.
- **False alarms:** a dark garment on a dark background, or a close-up in which a dark garment fills the frame, is marked although the lighting may be fine. The measurement reads the brightness of the image, not the exposure. This is why the measured-only next step states the measurement and does not assert that the evidence is limited.
- **Misses:** a dim photo with about 1% or more of bright pixels, a moderately dim photo, and a dark garment on a transparent background (flattened onto white) are not marked.
- It measures brightness only: not blur, crop, focus or colour cast. For those the report still depends on what the model reports.
- It does not make any rating more accurate, and it does not address personal-photo grounding or calibration.

## Stage 3C-3 package G1: garment grounding (2026-12-13; evaluated, not supported, not released)

No application change on `main`. Candidate `6794ce6`, a local branch from `main` `c540d6b`, carried the three grounding sentences of the Stage 3C-2 candidate `649c032` unchanged, with the analysis text bound at 8,100 on that branch only.

- **Evaluation.** 120 authorized requests in two separately authorized stages, all completed, no retry. Five new synthetic garment cases; a casual, a formal and a head-and-neck personal photo of one synthetic person; both prompts; four passes. Criteria, stage rules and analysis were frozen by hash before any output. Counted cost $0.724153 (stages: $0.359539 and $0.364614), calculated by the application from reported usage.
- **Grounding.** The released prompt used the person's clothing in 13 of 40 responses in which it was visible; the candidate in 0 of 40.
- **Outcome: not supported.** One of 16 mandatory guards failed: ratings that change with the personal photo, 2 of 20 cells against a limit of 1. The other 15 passed.
- **Diagnostics, which decided nothing.** On the control photo, where no clothing was visible, one rating rose from Good to Excellent in all four passes. Excellent ratings rose from 52 to 69 of 300, and the top verdict from 3 to 8 of 60. In two situations the higher verdict repeated across passes with no grounding explanation.
- **Review.** Explanations were classified by an AI model on sheets that hid the prompt; the product owner verified a predefined subset with AI assistance. No independent human assessment. In the second stage the reviewers already knew which prompt had used clothing.
- **Decision.** Not released; this wording is not tuned further; the candidate is kept as research evidence. The frozen thresholds and the Stage 3C-2 result (guard T-6 failed) are not reinterpreted.
- **Limits.** One synthetic person, synthetic images, one formal photo composed from two generated images, and a control photo softer than the others. Not independent validation and not measured fashion accuracy.

## Documentation reconciliation after R1 and G1 (2026-12-13)

Documentation only; no application, prompt, scoring, schema, test, dependency or configuration change.

- R1 recorded as released, and the released work of PRs #44 to #49 listed in the roadmap.
- Stage 2.1 recorded as complete, Stage 3 as in progress, Stages 4 and 5 as deferred.
- G1 recorded as evaluated, not supported and not released. G2 named as a proposed research direction only.
- Owner-led assessments and AI-assisted owner verification acknowledged, and kept apart from independent human fashion validation, which has not been done.
- `c540d6b` named as the currently verified Production implementation baseline.
