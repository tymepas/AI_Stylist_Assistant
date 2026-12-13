# Architecture

Status: describes `main` at `57492ea` (2026-12-03, after PRs #24 to #26), plus runtime prompt packaging from PR #28 (`4b6c5ae`), report-level provenance from PR #30 (`77f6e3c`) and saved-summary provenance from PR #32 (`c84f7f0`), plus block-level validity in the benchmark and evaluation tooling from PR #33 (`3394c62`) and the Zod 4 security remediation from PR #35 (`fe541b7`), plus the deterministic rounding correction from PR #36 (`5aa7d0e`), plus browser verdict integrity from PR #37 (`35a9d48`), plus the colour consistency correction from PR #38 (`5750dbd`), plus developer evaluation tooling from PRs #39 to #42 (`main` at `b827753`, 2026-12-07), which changed no deployed behaviour. Where this document and the code disagree, the code is right and this document is out of date. Developer evaluation tooling additionally has a private `consented_evaluation` source gated by a git-ignored authorization ledger (backlog H1-A3, PRs #39 to #41; see `evaluation/HUMAN_REVIEW.md`), and a browser evaluation runner (PR #42; see "Browser evaluation runner").

Browser (image preparation, request) → API route (origin check, size limits) → server image intake (decode, re-encode, strip metadata) → spend reservation (live mode only) → one multimodal model call → core JSON validation → verdict calculated by application code → independent validation of each advisory block → browser validation of the whole response, including the verdict against its ratings → decision report → optional local saved summary.

## Stack

Versions are the exact entries in `package.json` (installed from `package-lock.json` with `npm ci`).

| Area | What | Version |
|---|---|---|
| Framework | Next.js, App Router (`app/`) | 15.5.29 |
| UI runtime | React and React DOM | 18.3.1 |
| Language | TypeScript (strict type check with `npm run typecheck`) | 5.8.2 |
| Styling | Tailwind CSS with CSS custom-property tokens; shadcn/ui and Radix primitives | 3.4.1 |
| Motion | CSS animations first; Framer Motion for step transitions | 11.18.0 |
| Validation | Zod | 4.6.7 (PR #35, `fe541b7`; 3.25.67 before). String bounds count UTF-16 code units (`lib/services/validation/utf16Length.ts`) |
| Images | `sharp` on the server; browser canvas for preparation | 0.35.5 |
| Model provider | OpenAI Responses API over `fetch` (`lib/services/openai/responsesClient.ts`); no OpenAI SDK | — |
| Spend store | Upstash Redis REST API over `fetch` (`lib/spend/upstashRest.ts`); no Redis SDK | — |
| Unit and component tests | Jest with Testing Library | 30.4.2 |
| End-to-end tests | Playwright (Chromium) | 1.65.1 |

`package.json` still declares `packageManager: yarn@1.22.22`, a leftover from the original template. The repository is installed and tested with npm.

## Application structure

| Route | File | What it is |
|---|---|---|
| `/` | `app/page.tsx` | Homepage: editorial hero (local AI-generated image, see `specs/design/IMAGE_PROVENANCE.md`), how a verdict is reached, example report |
| `/dashboard` | `app/dashboard/page.tsx` | Starting point: what Verdict does, the profile state, recent saved summaries (or clearly labelled examples) |
| `/dashboard/profile` | `app/dashboard/profile/page.tsx` | Style profile: manual style preferences and optional Style DNA |
| `/dashboard/analysis` | `app/dashboard/analysis/page.tsx` | The analysis form (photo, garment mode and garment photos, occasion, review) and the decision report |
| `/dashboard/history` | `app/dashboard/history/page.tsx` | Saved summaries: opt-in automatic saving, list, delete one, delete all |
| `/dashboard/settings` | `app/dashboard/settings/page.tsx` | What is stored where; clearing style preferences |
| `/api/analyze`, `/api/generate-profile` | `app/api/[[...path]]/route.js` | The two POST endpoints (one catch-all route file; it also answers `GET /api/` and `GET /api/root` with a fixed message) |

The dashboard pages share `app/dashboard/layout.tsx` (sidebar, `components/fashion/Sidebar.tsx`, in the order Dashboard, Style profile, New analysis, History, Settings) and an error boundary (`app/dashboard/error.tsx`). Report and form components live in `components/fashion/`; generic primitives in `components/ui/` (many of the latter are unused template files).

## Deployment and environments

- **Hosting.** Vercel. GitHub deployment records show a Production deployment for every merge to `main` (for example `57492ea`, 2026-12-02 23:07 UTC). Other branches get Preview deployments.
- **Configuration is held in Vercel, not in the repository.** No environment value is committed, and this document cannot show which mode or model a deployment uses. The maintainer's recorded intent (2026-11-16) is: Preview runs `ANALYSIS_MODE=mock` without a provider key; Production uses the live model with the spend guard backed by Upstash. Treat that as intent, not as a verified setting.
- **Modes.** `ANALYSIS_MODE` is `mock` (the default when unset) or `openai`; any other value answers 500 before any model call. Mock mode returns one of three fixed example results whatever was uploaded (`getMockAnalysis()` in `lib/services/analysisService.ts`) and never reaches the spend guard or the provider.
- **Continuous integration** (`.github/workflows/ci.yml`, on pull requests and pushes to `main`): type check, Jest, a production build and a runtime prompt packaging check (see "Runtime prompt packaging") on Node 22.x and 24.x, with a throwaway Redis container for the Redis integration suite; Playwright end-to-end tests on Node 22.x against a mock-mode dev server. The `Dependency audit` workflow is separate (see "Dependency audit").

## Model use

`OPENAI_MODEL` must name a model in the allowlist in `lib/services/openai/modelConfig.ts` (`gpt-4.1` or `gpt-6.1-terra`); see "Model configuration" below for the settings of each. One call per analysis, images at `detail: "high"`, no automatic retry. The request uses the provider's JSON mode (`text.format: json_object`), which enforces no schema; the application's own Zod schemas decide what is accepted. A valid structure says nothing about whether an observation, a citation or an explanation is true. Requests set `store: false`, which asks the provider not to keep the response for later retrieval through its API; it does not guarantee that the provider retains nothing (its own retention and abuse-monitoring terms apply, see `specs/phase3/11_PRIVACY_AND_SECURITY.md`).

## Failure States

| Failure | User Experience |
|---|---|
| No person detected | Ask for a clearer full or upper body photo |
| No garment detected | Ask for a garment image with the full item visible |
| AI timeout | Show retry option, never a silent hang |
| Invalid JSON | Friendly generic error with retry; log the error category and schema issue paths only, never the raw response |
| Low confidence across dimensions | Show a limited report with a visible low confidence note |
| Image exceeds size/resolution limits | Reject at upload with a specific message |

No failure state should ever produce a broken UI or an unexplained spinner.

## Data Handling

Photos are prepared in the browser, re-encoded on the server and, in live mode, sent to the model provider for that one request. The application stores no photo, request content or full report on a server (operational log events and spend counters are described in the privacy specification). In the browser it keeps only what the user chooses to keep: style preferences, Style DNA and, since PR #26, optional short saved summaries. The complete contracts are in `specs/phase3/08_STORAGE_SPECIFICATION.md` (browser storage) and `specs/phase3/11_PRIVACY_AND_SECURITY.md` (data flows and limits). Privacy language must be re-verified against the actual provider and retention policy before each release.

## Deterministic decision pipeline

The model rates; the application decides. The boundary is enforced in code (`computeVerdict` in `lib/services/analysisService.ts`) and in the prompt, which tells the model that it never decides the verdict.

| Produced by the model | Produced by the application |
|---|---|
| Six dimension ratings, each with a reason and a confidence (`High`, `Medium`, `Low`) | The score and the verdict band, from the ratings only |
| Observations, rating evidence, outfit item notes, Shopping Advisor suggestions (all optional, each validated on its own) | `things_to_consider` and `next_step` (the summary policy, see "Summary text" below), `analysis_based_on`, occasion context, consistency flags, retailer search links |

**Rating values.** `Excellent` = 5, `Good` = 4, `Fair` = 3, `Poor` = 2. `Unable to Evaluate` has no value.

**Weights.** Five of the six dimensions are weighted: occasion 0.30, formality 0.25, style preference match 0.20, colour 0.15, seasonality 0.10. Style consistency (`style`) is shown but never weighted.

**Calculation.** Score = Σ(value × weight) / Σ(weight), over the weighted dimensions that were rated. A dimension rated `Unable to Evaluate` is left out of both sums, so the remaining weights are rescaled; it is never counted as a low rating. The score is rounded to one decimal, half up, exactly: the weights are integer percentages (30, 25, 20, 15, 10), so Σ(value × weight) and Σ(weight) are integers (at most 500 and 100), and the score in tenths, 10·Σ(value × weight) / Σ(weight), is rounded half up by quotient and remainder (backlog D, PR #36; before it, `Math.round(score × 10) / 10` on a floating-point sum). The band is chosen from the rounded score in tenths (45, 35, 25).

**Bands**, taken from the rounded score: ≥ 4.5 Highly Recommended; ≥ 3.5 Recommended; ≥ 2.5 Consider Alternatives; otherwise Not Recommended.

**Caps (`verdict-score/3`, Stage 3B-1, policy P7).** The rounded score is then limited by the lowest applicable cap, as min(score, cap), and the band taken from the result: occasion or formality Poor, at most 3.4; both Poor, at most 2.4; occasion Unable to Evaluate, at most 3.4. Formality Unable to Evaluate is deliberately not capped. `Unable to Evaluate` is never read as Poor, so it never triggers a Poor cap. The caps read the two ratings only. `verdictCap(dimensions)` returns the cap that lowered the score (limit, fixed reason codes, uncapped score) or null; the report shows it as a "Score capped" note (`describeVerdictCap` in `lib/services/evidenceSummary.ts`), derived in the browser from the same ratings, so no field is added to the response. Over the 3,125 weighted combinations: 146 Highly Recommended, 988 Recommended, 1,776 Consider Alternatives, 215 Not Recommended; 623 lower than `verdict-score/2`, none higher; monotonic in every rated dimension (`tests/core/verdictCaps.test.ts`, against an independent reference).

**Historical calculation.** `computeVerdictV2` is `verdict-score/2`, frozen: the same weighted score with no cap. `VERDICT_CALCULATIONS` maps each reproducible scoring version to its function. Recorded evaluations carry an optional `scoring_version`; one without it was made before `verdict-score/3` and is replayed under `verdict-score/2`, so committed baselines stay byte-identical. New recordings name the current version, and a report names it when the recording does (`evaluation/recording.ts`, `evaluation/evaluate.ts`).

**No score.** When none of the five weighted dimensions could be rated, `computeVerdict` returns Consider Alternatives with a score of 0. The 0 is internal: the report still shows the Consider Alternatives band, with "No score" in place of the number and a "Not enough to go on" note (`lib/services/evidenceSummary.ts`, level `insufficient`), and a saved summary records the score as `null`.

**What does not move the verdict.** Confidence, explanations, observations, evidence, outfit notes, occasion context, consistency flags and the Shopping Advisor. The report states, next to the verdict, when it rests on few or Low-confidence ratings; it never changes a rating, the score or the band.

**Rounding finding (corrected by backlog D, PR #36; kept for the record).** Before the correction: The weighted sum is computed in floating point, so some exact half-way scores arrive just below the tie and round down. Of the 3,125 combinations of the five weighted dimensions (each rated or Unable to Evaluate; 3,124 of them yield a score), 568 are exact ties; 43 of those show 0.1 lower than round-half-up, none higher, and 2 fall one band lower (Excellent, Excellent, Good, Good, Fair for occasion, formality, style preference, colour, seasonality gives 4.4 Recommended instead of 4.5; Poor, Fair, Poor, Poor, Good gives 2.4 Not Recommended instead of 2.5). Measured against the old formula on 2026-12-03, and corrected on 2026-12-05 (`memory/ENGINEERING_BACKLOG.md`, item D).

## Browser response validation and report resilience (PR #24)

The browser validates every analysis response before it shows anything (`lib/services/analysisResponseValidation.ts`, called from `app/dashboard/analysis/page.tsx`):

- **Core** (six ratings, calculated score from 0 to 5, verdict band, next step, considerations, basis lists): all or nothing. A malformed core shows "We received an unexpected response" and is never rendered as a verdict. Nothing is filled in, no score is invented, and a verdict calculated in the browser is never shown in place of the server's (see "Browser verdict integrity" below). Core fields check type and vocabulary only, never a length the server does not enforce.
- **Optional blocks** (observations, evidence, outfit notes, occasion context, consistency flags, Shopping Advisor) are checked one by one and degrade as the server degrades them: unavailable, or left out as for older results.
- **`unable_to_analyze`** is validated separately and shown as an explanation with a next step, never as a report.
- **Recovery.** The photos, garment mode, occasion and preferences stay in the form; "Try Again" returns to the review step. Nothing is retried automatically.
- **Containment.** `components/fashion/ReportSectionBoundary.tsx` wraps the optional report sections only, so a fault in one section does not take down the report. The verdict, score and ratings are deliberately not wrapped.

## Browser verdict integrity (backlog E, PR #37)

- **Check.** After the core passes, `checkAnalysisResponse(body, scoringVersion)` compares the received score and band with `computeVerdict(dimensions)`, imported from `lib/services/analysisService.ts` (the server's own function; no second implementation). Exact comparison, no rounding of the received score; either difference is `verdict_mismatch`. Only the ratings are read, so optional blocks cannot move or fail the check and still degrade as above.
- **Scoring contract header.** `X-Verdict-Scoring-Version: verdict-score/3` (`lib/services/scoringVersion.ts`) names the current calculation (post-D weighted score plus the Stage 3B-1 caps; `verdict-score/2` before Stage 3B-1). A live result labelled `verdict-score/2` is now unsupported and refused: the server no longer sends it, and showing it would present a verdict without the caps. `verdict-score/2` stays reproducible for replay only. `withScoringVersion` in `app/api/[[...path]]/route.js` sets it beside `withAnalysisMode` on a successful complete result, mock or OpenAI; `unable_to_analyze`, errors and other endpoints carry none. `postFormData` reads it from the same response as the body (`scoringVersion`: `current`, `unversioned` when absent, `unsupported` for anything else). Unversioned results are checked like current ones; an unsupported version refuses a complete result (`unsupported_scoring_version`). Not exposed to other origins, not stored.
- **Page.** `verdict_mismatch` shows "Verdict Could Not Be Verified"; `unsupported_scoring_version` shows "Analysis Version Mismatch" (refresh advised, never done automatically; the button returns to the review step). Structural problems keep "Something Went Wrong". The report and its analysis id are cleared when each request starts and set only for an accepted complete result, so a refused result never reaches `DecisionReport` or `SaveSummaryPanel` and cannot be saved. No retry.
- **Not covered.** Saved History entries are not re-verified or re-scored (they record earlier decisions): a summary saved under `verdict-score/2` keeps its score and verdict even where `verdict-score/3` would cap it. Summaries do not record the scoring version. A page loaded before this change does not run the check. Consistency is not accuracy, and the header is not authentication.

## Analysis provenance (A1, PR #30) and saved-summary provenance (A2, PR #32)

- **Server.** A successful `POST /api/analyze` response (`complete` or `unable_to_analyze`) carries `X-Verdict-Analysis-Mode: mock | openai`, set where the mock or the OpenAI branch returns its result, from the same `analysisMode` value that chose the branch (`withAnalysisMode` in `app/api/[[...path]]/route.js`; names in `lib/services/analysisProvenance.ts`). Errors, other endpoints and `OPTIONS` carry none. The body, schemas and CORS policy are unchanged; the first-party page reads the header same-origin, and it is not exposed to other origins.
- **Browser.** `postFormData` returns the header's value as `analysisMode`: exactly `mock` or `openai`, anything else (missing, empty, combined, other) `unknown`. The analysis page keeps it with the validated result in one state value; it is never inferred from the report's content and never affects validation.
- **Report.** For `mock`, a fixed note above the verdict: "Example result: mock mode. No photo was analysed." A new report opens at the top of the page with focus on the report article, once per result.
- **Saved summaries (A2).** The same value is stored with a saved summary (storage version 2, `analysisMode`), by manual and automatic saving alike, and labelled on History and dashboard cards. Summaries saved before version 2 are read as `unknown`; see `specs/phase3/08_STORAGE_SPECIFICATION.md`.
- **What it means.** The header names the server path that ran. It is not proof that a model interpreted the photos correctly, and a value kept in the browser is not tamper-proof.

## Camera capture and browser image preparation

Photos are chosen with native file inputs only (`components/fashion/UploadCard.tsx`): one with a `capture` hint (front camera for the personal photo and Style DNA, rear camera for the garment) and a separate gallery/file input. Every garment slot has both. With several garment photos, each is prepared to a smaller target (about 0.7 MB) so that they fit one request together with the personal photo. There is no `getUserMedia` and no camera SDK.

Every chosen photo is prepared in the browser by `lib/images/prepareImageForUpload.ts` before it can be submitted:

| Step | Behaviour |
|---|---|
| Format check | Leading bytes must be JPEG, PNG or WEBP. HEIC/HEIF is detected and refused with a specific message; it is not converted. |
| Decode | Browser decoders, with EXIF orientation applied. Source files above 25 MB are refused. |
| Resize | Long edge reduced to 1,536 px. The short side is never reduced below 512 px, and an image that already fits is never enlarged. A source under 512 px is enlarged just enough (outfit analysis) or refused (Style DNA). |
| Encode | Always re-encoded as JPEG on a white background, so the original bytes and their metadata (EXIF, GPS) are never uploaded. |
| Size | Quality steps 0.86 → 0.62 aim for 1 MB per image; if none fits, dimensions shrink by 15% up to three times. Above 1.8 MB the image is refused. |
| Request budget | One request must stay within 4.0 MB, below Vercel's 4.5 MB body limit. |

Images are held in memory only: nothing is written to localStorage, sessionStorage or IndexedDB, preview object URLs are revoked when replaced, removed or unmounted, and nothing is uploaded until the user submits. Files are sent under generic names (`photo.jpg`, `garment.jpg`).

Uploads go through `lib/services/uploadRequest.ts`: one request per submission, no automatic retry, a 70-second client timeout (above the route's 60-second `maxDuration`), and distinct messages for offline, network failure and HTTP 400, 413, 429 and 503. Server-side validation in `lib/services/analysisService.ts` still applies to every request, and the server then decodes and re-encodes every image itself (see "Server-side image intake").

## Server-side image intake

Every uploaded image passes through `lib/services/uploadIntake.ts` and `lib/images/normalizeImage.ts` before anything else uses it, on both `/api/analyze` and `/api/generate-profile`, in mock mode as well as live mode. All of it runs before any spend reservation or model call, so a rejected upload costs nothing.

| Step | Behaviour |
|---|---|
| Request size | A declared `Content-Length` above 4.5 MB is refused with 413 before the body is read. The images of a parsed request are summed against the same limit, so a request without a usable header is checked too. |
| Header check | The existing header validation: JPEG, PNG or WEBP, at most 10 MB, at least 512 px on each side. |
| Content check | The leading bytes decide the format. A file whose content does not match its declared type is refused, as is any other format, whatever name or type it claims. |
| Pixel limits | At most 8,192 px on a side and 16 megapixels, checked from the header before any pixel is decoded, and enforced again by the decoder (`limitInputPixels`). |
| Decode | `sharp` with `failOn: 'error'`: a truncated or corrupt file is refused, not partly decoded. First frame only. A 10-second timeout. |
| Normalise | EXIF orientation applied; long edge reduced to 1,536 px, never enlarged; transparency flattened onto white; re-encoded as JPEG at quality 85. |
| Metadata | Nothing is carried over: EXIF, GPS, ICC and XMP are all dropped. |

Only the re-encoded JPEG is passed on. The uploaded bytes are never sent to the model provider. Processing is in memory: no temporary file is written, `sharp`'s cache is off, one decode runs at a time per process, and neither the input nor the output is logged. A failure in the image library is answered with 400 and no model call.

The browser still prepares every photo first (see above), so for photos from the Verdict frontend the server step resizes nothing and re-encodes once. It exists for clients that call the API directly, which could otherwise send metadata, a decompression bomb or bytes that are not an image. The benchmark runner applies the same normalisation, so a benchmark sends the model exactly what production sends.

`sharp` is a native module. `output: 'standalone'` traces it and its platform binary into the deployment. A successful build does not show that it runs, so the deployment is checked from outside:

```bash
npm run verify:image-intake -- https://verdictai-fawn.vercel.app
```

`scripts/verification/image-intake-probes.cjs` sends 20 synthetic requests to `/api/analyze`. None can reach a model call: each is refused before the spend reservation, either at image intake or at the duplicate-garment check, which runs only after `sharp` has decoded and re-encoded every image of the request. `tests/upload/imageIntakeProbes.test.ts` runs every probe through the real route in live mode with a model stub and fails if one reaches the model or reserves budget.

| Verified on Production, 2026-11-17, commit `8afeb7b` | Result |
|---|---|
| JPEG, PNG, transparent PNG and WEBP decoded and re-encoded | Passed |
| A 2400 x 3200 image (resize path), a JPEG with an EXIF orientation tag, a 15.2 MP image, four images in one request | Passed |
| Refused: 17.6 MP, a side of 8,300 px, 300 x 300, a truncated JPEG, a corrupt garment, text sent as a JPEG, a PNG declared as JPEG, a GIF | Passed, each with its specific message |
| Refused: two garments in single mode, four garments, no garment | Passed |
| A request above 4.5 MB | Refused by the platform with 413 before the function runs |
| Model calls made, budget reserved | None |

What this does not show: the API does not return the processed image, so the bytes produced on the deployment cannot be inspected from outside. Metadata stripping, the output size and the JPEG quality are verified by `tests/images/normalizeImage.test.ts` on the same code. Re-run the command after any change to image intake, `sharp` or the build configuration.

**Brightness measurement (R1).** After intake the analysis route measures the brightness of each normalised garment photo and reports it as application metadata. It is advisory, never refuses an upload and never blocks an analysis. See "Photo evidence and the measured-brightness advisory" below.

## Garment modes: one garment, several views, or an outfit

An analysis has one personal photo and one to three garment photos. How the garment photos relate is the **garment mode** (`lib/constants/garmentModes.ts`), and it is always chosen by the user:

| Mode | Garment photos | Meaning |
|---|---|---|
| `single` | exactly 1 | One photo of the garment. The original behaviour. |
| `same_garment_views` | 2 or 3 | Different views of ONE garment (front, back, side). Combined evidence about a single item. |
| `outfit_items` | 2 or 3 | DIFFERENT items worn together (shirt, trousers, jacket). The six ratings are for the outfit as a whole. |

Rules that hold everywhere (API, UI, evaluation manifest, benchmark):

- **The mode is never inferred** from the number of photos, and a photo is never dropped to make a request fit. A count that does not fit the mode is an error with a message; in the UI, switching to one garment photo while several are added asks first.
- **Backward compatible.** `POST /api/analyze` takes the field `garment` one to three times and `garmentMode`. A request without `garmentMode` is a `single` request and gets exactly the response it always did (no `garment_mode` field). The same garment file twice is refused.
- **Prompt.** Since analysis-output/3 (Phase 4 Milestone 1) every mode, `single` included, is named in the first line of the user message, and every garment image is numbered (`Garment image 1:`, `Garment image 2 of 3 (view):`, `Garment image 2 of 3 (item):`). The rules for each mode are in `memory/SYSTEM_PROMPT.md`, stated once. Each mode has its own recorded prompt version (`tests/core/garmentModes.test.ts`). The whole prompt text stays within `maxTextInputTokens`, the bound the spend reservation is computed from; for the current figures see "Budget" under Milestone 4 below.
- **Spend.** The reservation covers every image actually sent (the personal photo plus one to three garment photos). Limits, budgets and concurrency are unchanged.
- **Per-item notes.** In `outfit_items` mode the model may return `outfit_components`: one note per item with a qualitative label (Works well, Works, Needs attention, Unable to tell). It is validated separately (`lib/services/openai/outfitComponentsSchema.ts`), exactly like the shopping advisor: a missing or malformed block leaves the analysis untouched, and nothing in it reaches `computeVerdict`. This is `analysis-output/2`; every `/1` output is still valid.
- **Not validated against a live model.** The multi-image modes were built and tested with mocks and synthetic fixtures only. How well a model follows the new instructions is unknown until an approved live benchmark is run and replayed.

## Observations and rating evidence (analysis-output/3)

Phase 4 Milestone 1 adds two informational blocks to a complete analysis. The full contract is in `memory/AI_OUTPUT_SCHEMA.md`.

- **`observations`**: what is visible in each garment image: a short garment name and a category (or `unclear`), up to three broad colour families (dominant and secondary), a pattern category, up to three visible details, and photo limitations. Each status distinguishes `observed`, `uncertain` and `not_visible`; "Unable to Evaluate" stays a rating. One entry per garment image: outfit items are never merged, and views of one garment carry a `views` entry saying whether they appear to show the same garment.
- **`evidence`**: per dimension, the inputs used (`person_photo`, `garment_images`, `occasion`, `style_preferences`, `style_dna`), the observations it rests on (`g1.colour`, `g2.d1`), whether the support was `sufficient`, `partial` or `insufficient`, and what was missing. It carries no explanation of its own.

How they are handled:

- **Validated after, and apart from, the six ratings** (`lib/services/visualEvidenceService.ts`), like the Shopping Advisor. A missing or invalid block is `unavailable`; evidence is checked per dimension, so one bad entry does not remove the others. Nothing is filled in on the model's behalf.
- **Cross-references are checked.** Evidence may cite only observations that exist and were visible, and name only inputs that were sent. Evidence that contradicts its rating is dropped; the rating is never changed.
- **Unsupported claims are refused.** Observation and evidence text that states a material or fibre, a brand, a price, durability, comfort or quality, a link or an instruction makes its block (or dimension) unavailable (`lib/services/openai/claimScreening.ts`). Text visible in an image is data, never an instruction.
- **Never part of the verdict.** `computeVerdict` reads the six ratings only. The blocks are attached to the result afterwards (`buildCompleteAnalysisResult`), and the evaluation's `verdict_integrity` and `visual_evidence` checks prove on every recorded run that adding, removing or breaking them never moves the band or the score.
- **Logging.** A dropped block logs `observations_unavailable` or `rating_evidence_unavailable` with fixed problem codes (`problem_codes`), the number of dimensions kept and schema paths; never model text. The logger accepts only short lower-case codes in that field.
- **Mock mode** returns mock blocks that say no image was analysed, built in the raw model shape and passed through the same validation (`lib/services/mockVisualEvidence.ts`).
- **Report.** "What Verdict AI observed" (`components/fashion/VisualObservations.tsx`) shows one card per garment image, and each rating has a "Why this rating" disclosure separating observed facts from the explanation. Unavailable blocks are stated plainly; results from before /3 show neither.
- **Output size.** The blocks make a complete answer longer, inside the unchanged output cap. The largest blocks validation accepts are 3,174 bytes (`tests/milestone1/routeAndBudget.test.ts`). With `gpt-6.1-terra` (cap 4,000, reasoning included) the room left for reasoning shrinks; with `gpt-4.1` (cap 1,500, benchmark only) a three-item outfit with Style DNA may not fit. An answer cut off at the cap is `incomplete` and the whole analysis fails, so a live run must report the share of incomplete answers per mode before this is trusted.
- **Not validated against a live model.** Everything was built and tested with hand-written fixtures and mocks. How well a model fills these blocks is unknown until an approved live run is replayed.

## Occasion intelligence (Phase 4 Milestone 2)

- **Catalogue.** `lib/constants/occasionProfiles.ts` (`occasion-profiles/1`) holds one profile for each of the 32 occasions the user can choose (`OCCASION_GROUPS`): a formality range on the shared scale (casual, smart casual, business casual, business formal, formal), the setting, what usually suits, how expectations vary, and a season only where the occasion states one (Summer Event, Winter Event, Beach, Rainy Day). Profiles assume no culture, religion, region or dress code; where those decide what is appropriate, `varies` says so. Tests check that every option has exactly one profile, matched by exact label only.
- **Validation.** `POST /api/analyze` accepts only an occasion from the list. Any other value is refused with 400 before the spend reservation; it is never mapped to a different occasion. (Before, any string up to 64 characters was accepted.)
- **Prompt.** The user message carries the occasion and one compact profile line (`Profile: formality ...; setting ...; suits ...; varies: ...; season ...`). The system prompt says the profile is guidance, not a rule, and defines the six dimensions apart: occasion fit is the setting and expectations beyond formality; formality is whether the level matches the profile's range; seasonality uses a season the occasion states and never climate, region or weather inferred from images (with none stated, versatility at most Medium confidence); style is internal coherence regardless of preferences; style_preference_match uses only stated preferences and Style DNA, and is Unable to Evaluate when neither is given. The catalogue is part of the prompt fingerprint, so editing a profile changes the prompt version.
- **Budget.** To make room, the rules and output of one garment mode are sent only with that mode (`MODE_RULES`), garment images are labelled `Garment image N:`, and shared wording was shortened. `tests/helpers/promptBudget.ts` measures the worst case over every mode and every occasion against the unchanged 8,000-token text bound.
- **Report.** The result carries `occasion_context` (the profile the model was given); the report shows it in an "Occasion context" section next to the Occasion fit rating, and older results without it render as before.
- **Behaviour change to note.** For a user with no style preferences and no Style DNA, style_preference_match is now asked to be Unable to Evaluate rather than rated; `computeVerdict` then leaves its weight out, as it already does for any unrated dimension. The formula is unchanged.

## Multi-view and outfit reasoning (Phase 4 Milestone 3)

- **Views of one garment.** The views-mode rules ask the model to observe each view on its own, combine them as evidence about one item, and claim no feature that no view shows. `observations.views` may list `differences`: `detail_hidden` (a detail seen in one view only: missing evidence, not a contradiction), `colour_lighting`, `different_item`. "The same garment" with a different item, or "not the same" without one, is refused as contradictory.
- **Outfit items.** Each item in `outfit_components` may state the dimensions it `supports`, creates `tension` with, or is `unclear` on, citing its own visible observations (`g<item>.*`). `lib/services/openai/outfitComponentsSchema.ts` checks each item: no dimension in two lists, an effect needs a citation, an item cites only its own image, every citation resolves to a visible observation, and the item's garment type matches what its observation identified with confidence (a jacket is never described as a shirt). A refused contribution is dropped and logged by code; the note stays. `outfit_components.contributions` says whether contributions came back for every item, some or none.
- **Isolation.** The six ratings still describe the whole outfit. Contributions explain them; they are never a rating, never a per-item verdict, and `computeVerdict` never reads them.
- **Report.** Each outfit item card says which ratings the item helps, works against or is too little to judge, and what it rests on; a dropped contribution says so. The views note explains how views differ.
- **Mock mode.** Outfit items in mock mode say they cannot be judged on any dimension, citing only the "no image was analysed" note.

## Limitations, uncertainty and consistency (Phase 4 Milestone 4)

- **Limit codes.** Image limits are `lighting`, `shadow`, `occlusion`, `cropped`, `blur`, `low_resolution`, `angle`, `partial_view` (too little of the garment visible), `image_text` and `several_items`. Conflicting evidence between images is `observations.views`; missing input is unable_to_analyze or an evidence `missing` note.
- **Limits tied to a rating.** Evidence may cite `g<image>.<limit>` to say a limit weakened that rating; the citation resolves only when that image reported the limit. Outfit contributions may cite their own image's limits the same way.
- **Four states.** Observed, uncertain and not visible describe what a photo shows; Unable to Evaluate is a rating. No percentage is ever asked for or shown.
- **Consistency flags.** `lib/services/consistencyService.ts` runs after the verdict and only flags: an explanation naming a garment colour that was never observed (sentences about skin, hair or eyes, dress codes such as "black tie" and occasion names are skipped), an occasion explanation about a different occasion, an Excellent High-confidence rating whose evidence is partial. The result carries `consistency.flags` (dimension, code, a detail from a fixed vocabulary); the report shows "Check this explanation" next to the rating, which is shown as given. Evidence that cites something unseen or contradicts its rating is refused by validation, as before. Stage 3B-4a adds two advisory flags (vocabulary in `lib/constants/consistencyFlags.ts`): `excellent_despite_image_limit`, an Excellent rating while every garment photo reports a limit that can hide what decides it, from a fixed table (`LIMITS_THAT_CAN_HIDE`: blur, low resolution, a crop, too little of the garment or an occlusion for every rating but colour harmony; lighting or shadow for colour harmony only; an unusual angle, several items or text never count, and one limited photo among several never fires); and `person_photo_cited`, a rating other than colour harmony whose validated evidence lists the personal photo as a source. Both read only validated observations, ratings and evidence sources, never text and never the photo; they mark a possible evidence limitation or an unexpected source, not a wrong rating.
- **Report.** "What limited this assessment" lists, in plain sentences per photo, the limits, uncertain or hidden colours, unclear patterns, unidentified garments and disagreeing views; it is left out when nothing limited the photos. Each rating's evidence shows "Limited by". Older results render without any of these sections.
- **Truncation.** An answer cut off at the output cap is `incomplete` and fails the whole analysis; cut-short JSON is `invalid_response`. Nothing partial is ever shown. Missing informational blocks alone never fail an analysis.
- **Consistency check scope.** Colour flags skip suggestions and comparisons ("would", "pair", shoes or accessories that were not photographed), idioms such as "red carpet" and "off-white", hyphenated dress codes, and a colour word next to an observed one ("navy blue"). Backlog F (PR #38): a colour in a list after a preference cue is not counted as a garment claim only in explicit contexts: after a contrast ("differs from", "unlike", "than", "not", "versus"; a bare "from" does not count), in a preference-only statement opening the sentence ("Your preferred colours are black and grey", "Your preferred black is not …"), or after "you prefer"; the list must end where the preference ends (end of sentence or punctuation, so "your preferred black blazer" attributes nothing); and the colour must be one of the request's validated favourite colours (`favoriteColors`, passed transiently by the route and by evaluation, never stored or returned); every other occurrence, including "the garment is in your preferred black", is still checked. A bounded heuristic, not language understanding: unanticipated phrasings may still be misread. Style DNA's `color_palette_notes` is not supplied to the analysis model, so no Style DNA colour is exempted. Occasion flags ignore dress codes ("cocktail", "black tie") and closely related occasions (beach and vacation), and match the selected occasion by whole words, ignoring "work", "event" and "party". Mock results carry no flags: they describe no photo.
- **Client text on one line.** Style preferences, the hair colour and the keywords are reduced to one line before they reach the prompt (`clientText`), so a value cannot imitate an application line such as `Occasion:` or `Profile:`.
- **Budget.** The project's enforced constraint is that the worst-case prompt text fits in **8,000 bytes**. Because a token covers at least one byte, this keeps the text within the 8,000-token `maxTextInputTokens` bound from which spend is reserved. Tests enforce it: `tests/helpers/promptBudget.ts` measures the worst case over every garment mode and occasion, and `tests/milestone3/outfitGarmentType.test.ts` pins the current figures on `main`: single 7,532 bytes, views 7,961, outfit items 7,999 (a 200-byte allowance included). The outfit figure rose from 7,989 when PR #21's smoke test restored the outfit `garment_type` category instruction (outfit prompt version `0e83c8874060`). It is reached by an unknown 64-character occasion in outfit mode, which only a benchmark manifest can carry (the API refuses it); every client field holds the most bytes its limit accepts. **One byte is left in outfit mode**: any further prompt text needs room made first. The prompt files must be checked out with LF line endings (`.gitattributes`, PR #23); a CRLF checkout adds a byte per line and fails this bound locally. The same measurement is also applied to each analysis request at runtime, before the call (see "Spending protection").

## Evidence summary and the decision report

`lib/services/evidenceSummary.ts` describes how much a verdict rests on: which weighted dimensions were rated, which were left "Unable to Evaluate", and which have Low confidence. It is display only. The report (`components/fashion/DecisionReport.tsx`) uses it to state, next to the verdict, when the verdict rests on few or uncertain ratings, and to show no score when nothing that counts could be evaluated. It never changes a rating, the score or the band.

### Summary text: things to consider and the next step (Stage 3B-2, released in PR #45)

`lib/services/reportSummary.ts` writes `things_to_consider` and `next_step` for a complete result; `buildCompleteAnalysisResult` calls it after `computeVerdict`. It replaces the earlier rule (the weak ratings or "No major conflicts…", and one fixed sentence per band), which read neither the observations, the evidence, the confidence nor the consistency flags and so could reassure over a reported conflict.

**Advisory only.** It reads the six ratings, the band `computeVerdict` calculated, the validated observations and evidence, the garment mode and the consistency flags, and returns two pieces of text. It never changes a rating, a confidence, the score or the band, nothing it returns is read by the verdict calculation, and it adds no response field. Every sentence is fixed text; the only model-written words are the rating reasons, as before. It infers nothing: an absent block (an older result, the benchmark, the evaluation) says nothing; a block that is present but unavailable is reported as unavailable; a suspected conflict is worded as suspected ("appear to show"). An abstention (`unable_to_analyze`) never reaches it.

**Material signals** (they qualify a positive next step and remove the "no significant concerns" line): views of one garment reported as different items, or as unclear; the observations block or the whole evidence block unavailable; every garment photo limited (an image limit other than text in the photo, or a garment or colour not clearly observed); Low model confidence on occasion fit or formality, or formality not evaluated under a positive verdict; the flags `occasion_not_selected` and `confident_on_partial_evidence`.

**Deliberately not material:** partial evidence on its own (seasonality is partial whenever no season is stated); a limit on one photo among several (a detail crop is expected to be cropped; the limitations section lists it); Low confidence outside occasion fit and formality (the note beside the verdict states it); `colour_not_observed` (shown beside its rating; too unreliable to qualify a verdict).

**Stage 3B-4a warnings** (advisory; they never change a rating, the confidence, the score or the band): a rating flagged `excellent_despite_image_limit` is added to the photo-limits line, which always appears with it, under "Ratings limited by this" when its own evidence cites the limit and otherwise under "Ratings potentially affected"; it is not repeated elsewhere and never changes the next step. `person_photo_cited` adds one line naming the ratings concerned and, under a positive band, replaces only the band's own unqualified sentence with "Some assessments cite your personal photo where garment-specific evidence is expected; check them against the garment photo before deciding." Every earlier next-step rule keeps precedence; Consider Alternatives and Not Recommended are unchanged. Beside each flagged rating the report shows "Check this explanation" with a fixed sentence and "The rating itself is shown as given." A result without these flags reads exactly as before.

**Next step, first match wins:**

1. nothing weighted could be rated: "There was not enough information to make a meaningful purchase recommendation…" (the no-score behaviour is unchanged);
2. Not Recommended: the band's own sentence, unchanged and never softened; an explicit different-garment conflict is added after it;
3. Consider Alternatives: the band's own sentence, never softened, with the one most relevant reason for caution (below);
4. a positive band: (a) views reported as different garments; (b) views unclear; (c) observations or evidence unavailable; (d) every photo limited: "The ratings are positive, but they rest on limited photo evidence…" when the model reported a limit for every photo, or "…low photo brightness was measured…" when the rule is met only through the R1 measurement (below); (e) a key rating uncertain, missing or flagged; (f) occasion fit or formality Fair: "Works for this occasion with care…"; (g) otherwise the band's own positive sentence, which since R1 describes what the ratings indicate and no longer asserts confidence (below).

**The reason for caution under Consider Alternatives, first match wins:** (a) views reported as different garments: the band's sentence, then the conflict, worded as apparent, and no rating is named, because it is not certain which garment the ratings describe; (b) occasion fit not evaluated, or occasion fit or formality rated Poor or Fair: those ratings, worst first, before the band's sentence ("Formality is rated Poor and occasion fit is rated Fair. Compare this with a few alternatives before purchasing."); (c) otherwise the other weighted ratings rated Poor, or failing that Fair; (d) otherwise the band's sentence alone. A rating is stated as given, with "with low model confidence" when the model said so; a missing rating is stated as not evaluated, never as poor. No cause is given for a rating: a photo limit, an unavailable block or a flag is never named as the reason for it. Style consistency is not weighted and is never given as the reason. On every weighted combination that calculates to Consider Alternatives a reason exists; the neutral sentence is the fallback.

A capped verdict is never in a positive band, so a positive sentence cannot sit above a "Score capped" note; the cap explanation itself (`describeVerdictCap`) is unchanged and no second calculation exists.

**Things to consider, in order:** not enough information; the views conflict; the Fair, Poor and Unable to Evaluate ratings with their reasons (wording and order unchanged); unavailable blocks; photo limits, with the ratings whose own evidence cites them; several items in one photo (from the validated observations, or, when the observation block was refused only because a several-items photo was described as observed with no single category, from the inconsistent entries the model marked `several_items`, in a line worded as a possibility, "may contain several items": the block stays refused and nothing else is read from it); then Low confidence on a key rating, flagged explanations and evidence missing for some ratings. When nothing applies: "No significant concerns were identified in the available assessment."

**Tests.** `tests/core/reportSummary.test.ts` pins each rule and the precedence on synthetic fixtures, and proves on all 3,125 weighted combinations, under seven sets of advisory inputs, that every verdict equals `computeVerdict`, that no rating changes, and that the next step agrees with the band. `e2e/summary-warnings.spec.ts` checks five results on a desktop and a phone viewport. The response fixtures follow the builder (`e2e/fixture-contract.spec.ts`).

**Known limits.** The wording reports what the model's validated blocks state; it does not check them (evidence validation and confidence calibration are later work packages). The Not Recommended sentence does not name a reason; the considerations and the "Score capped" note do. The Consider Alternatives reason names ratings only and at most the key ones. No new consistency flag and no outfit tension statement was added (both deferred by the product owner). Saved summaries, the evaluation, the benchmark and the committed baselines do not read either text and are unchanged; recorded browser evaluations keep the text they were recorded with.

### Photo evidence and the measured-brightness advisory (R1; released 2026-12-13, not validated on real photographs)

**What it is for.** The report now states two things apart: how suitable the garment is on the ratings given (the verdict, unchanged), and what is known about the garment photos. Before R1 the second rested entirely on what the model reported about each photo, and the model does not report a limit consistently: for one deliberately darkened test image it listed a lighting limit in 8 of 13 recorded responses, and a response without it read as an unqualified recommendation.

**Advisory only.** Nothing here changes a rating, a confidence, the score, a cap or the band, and nothing here is read by `computeVerdict`, which remains the only source of the verdict. A dark photo never lowers a verdict: a Highly Recommended result may carry a photo-evidence note.

**The measurement** (`lib/images/photoBrightness.ts`, server only; the route calls it after image intake):

| | |
|---|---|
| Measured image | The normalised JPEG of each **garment** photo: the bytes sent to the model. The personal photo is never measured |
| Transparency | Already flattened onto white by normalisation, so a transparent upload is measured as it looks on white |
| Downsampling | Decoded with `sharp` (already a dependency) and scaled to fit inside 256 x 256 px, aspect ratio kept, never enlarged, 8-bit sRGB |
| Luminance | Integer Rec. 601 luma of the gamma-encoded values: `floor((299 R + 587 G + 114 B + 500) / 1000)` |
| Statistic | The 99th percentile over all pixels, by nearest rank |
| Rule | `low` when that percentile is at most **140**; `not_low` at 141 and above |
| Failure | Any error or timeout gives `unavailable`. It never throws, never blocks or changes an analysis, and the route guards the call as well |
| Kept or logged | Nothing but the three-valued result per photo. No pixel, histogram, percentile, file name or size is stored, returned or logged |
| Overhead | About 17 ms per garment photo on a development machine (median of 30 rounds; about 52 ms for three), against about 26 ms for normalising one photo |

The threshold was fixed once, before the wider tests, from 21 synthetic studio-style images: the one half-brightness photo measured 123 and every other 203 to 255. It was placed nearer the dark sample so that ordinary photos are not marked. It was not tuned afterwards.

**What the measurement is not.** It is an experimental signal about the brightness of an image. It is not a validated exposure classifier, it measures neither blur, crop, focus nor colour cast, and it says nothing about the garment. Known behaviour, each covered by a test:

- **False alarms:** a dark garment on a dark background, and a close-up in which a dark garment fills the frame, are marked although the lighting may be fine. The measurement reads the image, not the exposure.
- **Misses:** a dim photo with about 1% or more of bright pixels (a lamp, a window, a white label), a moderately dim photo (99th percentile 141 to about 200), and a dark garment on a transparent background are not marked.
- **Unverified on real photographs.** Every image it has been run on is synthetic.

**The response field.** A complete result may carry `photo_checks: { version: "photo-checks/1", garment_images: [{ image, brightness }] }`, with `brightness` one of `low`, `not_low`, `unavailable` (`lib/constants/photoChecks.ts`). It is application-derived metadata, kept apart from the model's `observations`: a measured value is never written into the observations, the evidence, a confidence or a rating. The field is additive and optional. The model's output schema (`analysis-output/4`) is unchanged. The server attaches it only when it is exactly the known shape and fits the result it belongs to (`sanitizePhotoChecks`): one photo for a single garment, two or three for views or an outfit, numbered 1, 2, 3 in order, and exactly as many as the observations describe when those are available. The browser validates it the same way and drops one that is malformed or does not fit, without refusing the result. A result without it, which is every result from before R1, renders exactly as before, and a browser built before R1 ignores the field.

**How it reaches the summary** (`lib/services/reportSummary.ts`):

- A garment photo measured as `low` counts as a limited photo, as one with a model-reported limit does. "Every garment photo is limited" is true when each photo has a reported limit or a low measured brightness.
- Under a positive band, every photo limited qualifies the next step: "The ratings are positive, but they rest on limited photo evidence; check the garment with clearer photos before purchasing." when the model reported a limit for every photo; "The ratings are positive, but low photo brightness was measured; check the garment with a clearer photo before purchasing." when the rule is met only through the measurement. The second states what was measured and does not assert that the evidence is limited, because of the false alarms above.
- **Views of one garment:** one dark view among usable views does **not** qualify the next step, in line with the existing rule for reported limits: another view may show what decides the ratings. The view is named in its own line.
- **Items of an outfit are different.** Each item has one photo and no other photo shows it. Under a positive band, one or more items with a low measured brightness give a next step that names them: "The ratings are positive, but low brightness was measured for Item 2; check that item with a clearer photo before purchasing." ("…for Items 1 and 3; check those items with clearer photos…"). Only the affected items are named; nothing says that all photos are limited. When only some items are dark this replaces nothing but the band's own positive sentence, so every existing step keeps precedence (a reported limit on every photo, an uncertain, flagged or Fair key rating, the personal-photo warning). When every item is limited it stands where "every photo limited" stands. Limits the model reports for single outfit items behave as before.
- A line names the affected photos: "The garment photo has low measured brightness, which may make colour and garment details harder to assess.", "View 2 has…", "Items 1 and 3 have…". It is left out where the photo-limits line already says that lighting affects that photo. It names no rating as affected.
- Consider Alternatives and Not Recommended keep their own next step. Views that conflict, and unavailable observations or evidence, keep precedence over a dark photo. When every garment photo is limited, the dark-photo step stands exactly where "every photo limited" already stood, before the personal-photo warning, a Fair key rating and Low confidence.
- `unavailable` and `not_low` add nothing to the summary.

**The positive next steps** no longer assert confidence. "You can move forward with this purchase with confidence." became "The ratings indicate a strong fit for this occasion."; "This is a strong option; review the considerations before making your decision." became "The ratings indicate a good fit for this occasion; review the considerations before deciding." They describe what the ratings indicate and make no claim about the photos.

**The report** (`components/fashion/PhotoEvidence.tsx`, wording in `lib/services/photoEvidence.ts`) shows a "Photo evidence" note in the verdict card for a result that carries photo checks. Each line names its source, and each statement is made only when it is supported:

| What is known | The note says |
|---|---|
| Every garment photo measured, none low; observations available with no limit | "No low-brightness warning was triggered, and the model reported no photo limitations." |
| A low measured brightness | "Measured by the application: the garment photo has low brightness." (or the views or items by number) |
| A limit in the model's observations | "Reported by the model: lighting may affect the colours." |
| Both | Both lines |
| A photo could not be measured | "Brightness could not be measured for the garment photo.", with "The model reported no photo limitations." when that is so. Never worded as a check that passed |
| The model's observations are missing or unavailable | "The model's photo observations are not available for this result.", with "No low-brightness warning was triggered." when every photo was measured and none was low. Never worded as the model finding nothing |
| A result without `photo_checks` (every earlier result) | No note |

The note always ends: "The application measures brightness only; other limits are reported by the model. Neither is a check of overall photo quality, and neither changes the ratings or the verdict." There is no reliability score and no High, Medium or Low reliability.

**Mock mode** measures the real uploaded photos too and qualifies its demo text with the same sentences.

**Saved summaries** store neither text nor photo checks and are unchanged, as is their storage version.

**Tests.** `tests/r1/` (measurement on synthetic fixtures, wording, summary rules, the response contract, the route) and `tests/components/PhotoEvidenceReport.test.tsx`; scoring invariance over all 3,125 weighted combinations under both preserved scoring versions; `e2e/photo-evidence.spec.ts` on a desktop and a phone viewport, mock only.

The report also shows each dimension's weight and the band boundaries on the score scale. Those are display copies of the values inside `computeVerdict`; `tests/core/evidenceSummary.test.ts` derives the real values from `computeVerdict` and fails if a copy disagrees.

## Design system

Tokens live in `app/globals.css` and are exposed through `tailwind.config.js`: one warm dark palette (warm obsidian surfaces, ivory text), a champagne-gold brand accent, and four verdict tones (`verdict-high`, `-good`, `-caution`, `-low`) shared by bands and ratings through `lib/constants/verdictTones.ts`. Body text is Inter and display headings are Bodoni Moda, both self-hosted by `next/font` (no request to a font CDN from the browser). The released system is described in `specs/design/DESIGN_SYSTEM.md`.

Motion is CSS first (entrances, verdict reveal, meters, skeletons, progress). Framer Motion remains for step transitions and existing pages; no animation library was added. Reduced motion is handled in one place: a `prefers-reduced-motion` block in `globals.css` switches off every CSS animation and transition, and `MotionConfig reducedMotion="user"` in `app/providers.js` does the same for Framer Motion. No content depends on an animation having run.

## API origin policy and security headers

The frontend calls the API from its own origin, so no cross-origin access is granted by default (`lib/security/originPolicy.ts`).

- **Refusing cross-site requests.** A `POST` whose `Origin` header is neither the request's own host nor listed in `CORS_ORIGINS` gets `403 forbidden_origin` before validation, spend reservation or any model call. This is separate from CORS: a multipart `POST` needs no preflight, so a browser would send it (and the model call would be billed) even when the page could not read the answer. The same-origin test compares the `Origin` host with `X-Forwarded-Host` (set by Vercel) or `Host`, so Production, every Preview deployment and local development work with no configuration.
- **CORS.** `Access-Control-Allow-Origin` is sent only to an origin listed exactly in `CORS_ORIGINS` (comma-separated, for example `https://app.example.com`). Wildcards are ignored. `Access-Control-Allow-Credentials` is never sent: the API uses no cookies. Preflights allow `GET, POST, OPTIONS` and the `Content-Type` header only.
- **Requests without an `Origin` header** (curl, scripts) are not affected by this policy. Rate limits and the spend guard are what protect against them.
- **Methods.** The route exports `GET`, `POST` and `OPTIONS` only; other methods get 405 from the framework.

Every response carries the headers in `lib/security/securityHeaders.js`, applied by `next.config.js`:

| Header | Value |
|---|---|
| `X-Frame-Options` | `DENY` |
| `Content-Security-Policy` | `frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(self)`, with microphone, geolocation, payment, USB and motion sensors off |

`Strict-Transport-Security` is sent by Vercel and is not set in code. The policy does not yet restrict script, style, image or connection sources: Next.js inline bootstrap scripts and the Vercel preview toolbar would need nonces and a check on a real Preview deployment first. Fonts are now self-hosted and the homepage images are local files, so the Google Fonts and Unsplash reasons given in the comment in `lib/security/securityHeaders.js` no longer apply (that comment is out of date; `next.config.js` still allows `images.unsplash.com`, unused).

The template's unauthenticated MongoDB `/api/status` endpoints have been removed. Nothing in the app used them.

## Shopping Advisor

Shopping Advisor is an optional extension of the existing single multimodal analysis call. It is validated independently after the core dimensions so malformed advisory data cannot affect a calculated verdict. Retail search links are generated by the application from validated recommendation fields and fixed retailer URL templates; no retailer APIs, scraping, affiliate links, or product data are used.

## Logging

Server code logs through `lib/observability/safeLogger.ts`, which emits one JSON object per event with an allowlisted set of fields (request id, endpoint, operation, model, duration, token usage, error category, HTTP status, schema issue count and paths). Unknown fields are dropped, secret-like strings are redacted, and a model name that looks like an API key is replaced with `[redacted]` and flagged as `model_config_suspect`.

Never logged: API keys, uploaded images, prompts, model output text (it can describe a person's appearance), validation messages or received values, request bodies, error messages or stack traces. Each API request gets a server-generated `request_id` so its events can be correlated.

## Request trace

Every API request gets a random `request_id`. It is returned to the client in an `X-Request-Id` response header and written on every log event of that request. The application keeps it nowhere else than in those allowlisted log events, which last as long as the hosting platform retains logs. Authorized operators can use it to locate that request's log events, subject to the logging access and retention available at the time; those events never contain request content. There is no dedicated request-history database, and no user-facing feature or API endpoint looks anything up by it.

The trace of one analysis is the set of events sharing its `request_id`:

| Field | Event | Meaning |
|---|---|---|
| `request_id` | all | Correlates the events of one request |
| `model`, `reasoning_effort` | `openai_request_*` | Allowlisted model id and the effort actually sent |
| `prompt_version` | `openai_request_*` | Fingerprint of the prompt template that was sent |
| `schema_version` | `openai_request_*` | Version of the schema the output is validated against |
| `analysis_mode` | `openai_request_*`, `api_request_completed` | `openai`, `benchmark` or `mock` |
| `outcome` | `openai_request_completed`, `api_request_completed` | Result status, for example `complete` or `unable_to_analyze` |
| `duration_ms` | `openai_request_completed`, `openai_request_failed`, `api_request_completed` | Provider latency, or total latency in mock mode |
| token counts, `cost_micro_usd` | `openai_request_completed`, `openai_request_failed` | Reported usage and the cost computed from it, when the provider reported usage |
| `validation` | `openai_request_*` | `passed`, `failed` (schema mismatch) or `not_run` (the provider failed first) |
| `error_code`, `http_status` | `openai_request_failed` | Failure category |
| reservation and settlement | `spend_reserved`, `spend_settled`, `spend_rejected` | Budget accounting for the same request |

Mock mode never reaches the model client, so it writes one `api_request_completed` event with the mode, outcome, status and latency.

## Prompt and schema versions

- **Prompt version** (`lib/services/openai/promptVersion.ts`): the first 12 hex characters of a SHA-256 over the system prompt file and the user message, as produced by the same builder functions that produce the real request. User values and images are replaced by fixed placeholders first, so the version identifies the template and never depends on a user. Line endings are normalised, so a Windows checkout and the Linux deployment report the same version. Editing `memory/SYSTEM_PROMPT.md`, `memory/STYLE_PROFILE_SYSTEM_PROMPT.md` or any fixed instruction line changes the version automatically. `tests/versioning/promptVersion.test.ts` records the current versions, so a prompt change is visible in review.
- **Schema version**: `ANALYSIS_OUTPUT_SCHEMA_VERSION` (`analysis-output/4`, covering the analysis, shopping recommendation, outfit component, observation and evidence schemas; `/2` added the optional `outfit_components` block, `/3` the optional `observations` and `evidence` blocks, `/4` occasion profiles, view differences, item contributions, limit codes and consistency flags) and `PROFILE_OUTPUT_SCHEMA_VERSION` (`profile-output/1.0`). `tests/versioning/schemaVersions.test.ts` pairs each version with a fingerprint of the schema's structure and fails if a schema changes without a version bump. With Zod 4 (backlog G) the fingerprint helper reads Zod 4's schema definitions and writes the same canonical description as before, so the recorded fingerprints are unchanged; a string bound counts UTF-16 code units, as under Zod 3, and Zod 4's own code-point bounds are described differently so they cannot pass for the old contract.

## Runtime prompt packaging

The analysis service reads `memory/SYSTEM_PROMPT.md` and the profile service reads `memory/STYLE_PROFILE_SYSTEM_PROMPT.md` from disk at request time, as `path.join(process.cwd(), 'memory', <file>)`, only in live mode and after the key and model checks. A missing file fails that request with `configuration_error` (`prompt_unreadable`).

- **Tracing.** `next.config.js` lists both files under `outputFileTracingIncludes['/*']` (PR #28). Automatic tracing already included both; the explicit entries keep packaging independent of the tracer's analysis of the loaders. The glob applies to every route, so the page traces list both files as well; the standalone output holds one copy of each.
- **Verification.** `scripts/verification/verify-prompt-packaging.cjs` runs in CI after the production build, on Node 22.x and 24.x. It fails the job unless both prompts resolve from the API route trace (`.next/server/app/api/[[...path]]/route.js.nft.json`, compared by resolved path) and `.next/standalone/memory/` (the standalone server changes directory to its own root) holds byte-identical copies. Run it locally after `npm run build`; it checks whatever build is on disk.
- **Limit.** This verifies the Next.js build output, from which Vercel assembles the function; the files inside the deployed function have not been inspected directly.

## Client disconnects

A client that disconnects does not cancel the model call. This is deliberate:

- Aborting leaves the cost unknown, and an unknown outcome keeps the full reservation charged. Letting the call finish settles the reservation to the cost calculated from the usage the provider reports.
- There is no evidence that aborting a non-streaming request stops the provider from billing it.
- The function still ends within the route's `maxDuration`, and the reservation is always settled in a `finally` block. If the function is killed, the lease expires after 90 seconds and stays charged in full. A reservation is never left open indefinitely.

`tests/trace/requestTrace.test.ts` pins this behaviour. The browser stops waiting after 70 seconds (`lib/services/uploadRequest.ts`); that does not affect the server.

## Model configuration

`lib/services/openai/modelConfig.ts` is the single allowlist of models: `gpt-4.1` and `gpt-6.1-terra`. Any other `OPENAI_MODEL` value is rejected before a request is made (`config_issue: unsupported_model`); the value itself is never logged.

| | gpt-4.1 | gpt-6.1-terra |
|---|---|---|
| Reasoning effort | none sent (unsupported) | `low`, set explicitly (provider default is `medium`) |
| Output cap (analysis / profile) | 1,500 / 2,000 | 4,000 / 4,000, which includes reasoning tokens |
| Timeout (analysis / profile) | 20 s / 30 s | 45 s / 45 s |
| Price per 1M tokens (input / cached / output) | $2 / $0.50 / $8 | $1 / $0.05 / $5 |

GPT-4.1 requests are byte-for-byte what they were before. All calls go through `lib/services/openai/responsesClient.ts`, which never retries. A response cut off by the output cap returns error code `incomplete` (still billed); users see the same 502 message as for invalid output. The route's `maxDuration` is 60 seconds.

## Dependency audit

`npm run audit:check` (`scripts/security/audit-check.cjs`) runs `npm audit` for production dependencies and applies the policy in `scripts/security/audit-policy.cjs`. The `Dependency audit` workflow runs it on every pull request, on every push to `main`, and weekly, because an advisory can be published for a dependency that has not changed.

- **Fails on** any high or critical advisory that is not listed in `security/audit-exceptions.json`, on an expired exception, on an invalid exceptions file, on an audit record that cannot be read, and when the audit itself cannot be completed.
- **Reports without failing:** moderate and low advisories, and exceptions that are no longer needed.
- **Exceptions** name individual advisories (never a whole package), state a reason and a plan, and expire after at most 180 days. A new advisory for a package that already has an exception still fails. Each package and advisory pair is judged on its own: when one advisory is reported for two packages, an exception for one never covers the other.
- **Not covered:** development-only dependencies (test and build tooling that is not deployed) are not enforced. Run `npm audit` without `--omit=dev` to see them.

A passing check means no unreviewed high or critical advisory is known for the production dependency tree on that day. It does not mean the dependencies are free of vulnerabilities, and it only knows what has been published.

The workflow is separate from the test workflow and is not a required status check unless it is added to the branch protection rules for `main`.

**PostCSS override.** Next.js 15.5.x declares an exact, unpatched PostCSS (8.4.31) and no 15.5.x release ships a patched one. `package.json` therefore pins `postcss` to an exact patched version in `devDependencies` and uses an npm `overrides` entry (`next > postcss: $postcss`) so that Next.js loads that same single copy. This repository is installed with npm (`package-lock.json`, `npm ci` in CI), so `overrides` is what takes effect; the `resolutions` block is read only by Yarn and is kept on the same PostCSS version so it cannot bring an old copy back. `tests/dependencies/patchedDependencies.test.ts` fails if the override is lost, if a second PostCSS copy returns, or once Next.js declares a patched PostCSS itself, at which point the override should be removed.

**Open items, reviewed 2026-11-17; status updated 2026-12-03.**
- Production: `zod` GHSA-mrhx-c7xc-m3w5 (high) is resolved by the upgrade to zod 4.6.7 (the same code as 4.6.6, the first patched release, with verifiable provenance), released in PR #35 (`fe541b7`, 2026-12-05). Its exception is removed: `security/audit-exceptions.json` lists none, and the raw production audit reported no advisory at that time. An empty exception list means that no advisory is tolerated by policy, not that no vulnerability exists.
- **Closed by withdrawal, 2026-11-18:** `picomatch` GHSA-fc5q-39xc-vjpf was withdrawn in the GitHub Advisory Database on 2026-11-18 at 15:38 UTC (checked through the GitHub API on 2026-12-03). Nothing in this repository was changed for it; the audit check passes on `main` (`57492ea`). The investigation of 2026-11-17 is kept below for the record. `picomatch` GHSA-fc5q-39xc-vjpf (high, regular expression denial of service through a crafted glob *pattern*; every version up to 4.0.7, the latest, is affected and there is no patched release). No exception was recorded and nothing was overridden, upgraded or suppressed: at the time, the check was left failing until a decision was made. Facts as investigated on 2026-11-17:
  - Installed: 2.3.2 and 4.0.5. Paths: `tailwindcss` 3.4.1 → `chokidar` → `anymatch` / `readdirp`; `tailwindcss` → `micromatch` (also through `fast-glob`); `tailwindcss` → `sucrase` → `tinyglobby` (and its `fdir`). Jest carries further copies, development only.
  - `tailwindcss` is a development dependency. The chain counts as production because `tailwindcss-animate`, which names `tailwindcss` as a peer, is listed under `dependencies`. It is loaded only by `tailwind.config.js`, at build time.
  - No application or script file imports any of these packages, and none is traced into the production server output. The only patterns are the four fixed `content` globs in `tailwind.config.js`; no path was found by which user input becomes a pattern.
  - The advisory was published on 2026-10-19 and reviewed by GitHub on 2026-11-17 at 15:56 UTC, which is when the check started to fail. The last run on `main` before that passed.
  - **Not covered by the audit:** Next.js 15.5.29 ships its own bundled copy (`next/dist/compiled/picomatch`) with no version recorded, and that copy is in the server output. A pattern of the advisory's shape does show exponential matching time in it. Next uses it for `images.remotePatterns` and `localPatterns`; this project's patterns are fixed in `next.config.js` (two literal hostnames and `/**`), matched hostile inputs of a million characters in under 3 ms in a local timing test, and with `images.unoptimized: true` the image route answers 404 before any matching (Production answers 404 on `/_next/image`). **Limitation:** the exact version of the bundled copy could not be established, and the timing test is evidence, not a proof.
  - Ways to resolve it, none taken: a reviewed, time-limited exception; moving `tailwindcss-animate` to `devDependencies`, which changes how the advisory is classified and not whether the package is affected; an upgrade to Tailwind 4, the only automatic fix npm offers.
- Development only, not enforced: `glob` GHSA-3g3m-2fjr-6pw4 and `minimatch` GHSA-g3hv-75wg-m249 (moderate), both installed through Jest 30. The newest Jest release still depends on an affected `glob`, so there is no update to take yet. They run only in the test runner, on this repository's own files. `deepmerge` GHSA-gcqx-w48m-w2h4 was withdrawn in the GitHub Advisory Database on 2026-11-16 and is not an open item.

`sharp` is a direct dependency pinned to an exact version, shared with Next.js as a single copy. It is used by the server-side image intake; `tests/dependencies/sharpDependency.test.ts` checks that the pinned binary loads on each CI Node version.

## Spending protection

`lib/spend/spendGuard.ts` runs around every billable call in `app/api/[[...path]]/route.js`:

1. **Reserve** an estimated cost atomically in Redis (one Lua script): the text-input bound, the per-image bound and the full output cap, at the configured prices. It is not a guaranteed maximum, because the per-image bound is an assumption. The same script enforces:
   - per-client rate limits: analysis 6 per 10 minutes and 30 per day; profile 3 per 10 minutes and 10 per day;
   - one in-flight call per client, and a global concurrency cap;
   - the daily budget and the cumulative budget.
2. **Check the text, then call** OpenAI. Immediately before an analysis call, `analyzeWithOpenAI` measures the text it is about to send (`lib/services/openai/promptTextBudget.ts`): the system instructions, every text part of the user message (the mode rules, the request's context and the image labels) and a 200-byte allowance, in UTF-8 bytes. Image parts and their base64 data are not text and are not counted; each image has its own bound. Text over the selected model's `maxTextInputTokens` (8,000 for analysis) is refused with a configuration error before any call: nothing is truncated, retried or sent, only the issue code `prompt_text_over_bound` is logged, and the route answers as for any configuration error (HTTP 500, "not configured"). The content that is measured is the content that is sent, and `tests/helpers/promptBudget.ts` uses the same measurement.
3. **Settle**:
   - reported usage: settle to the cost calculated from that usage at the configured prices (the application-settled cost, not the provider's bill);
   - configuration errors and HTTP 4xx: settle to $0;
   - timeouts, network errors, 5xx and anything else unknown: keep the full reservation;
   - a lease that is never settled expires after 90 seconds and stays charged in full.

| Variable | Purpose | Default |
|---|---|---|
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL`, `KV_REST_API_TOKEN`) | Budget store. The URL must be an https `*.upstash.io` endpoint. | required in production |
| `SPEND_DAILY_LIMIT_USD` | Daily application budget | 1 |
| `SPEND_DAILY_WARN_USD` | Logs `spend_daily_warning_threshold` once per day | 0.75 |
| `SPEND_TOTAL_LIMIT_USD` | Cumulative budget; never resets in code | 25 |
| `SPEND_MAX_CONCURRENT` | Global in-flight billable calls | 2 |

**Fail-closed rules:**
- A missing, invalid or unreachable store, or an invalid `SPEND_*` value, returns 503 with no OpenAI call. This applies to every `NODE_ENV=production` build, including Vercel Preview.
- Local `next dev` fails closed too: Production, Preview and local development share the same OpenAI credits. Unprotected local calls are allowed only with `SPEND_GUARD_ALLOW_UNPROTECTED_DEV=I_ACCEPT_UNPROTECTED_SPEND`, which logs `spend_guard_disabled` once and is ignored in production builds.
- Mock mode never reaches the guard.

**Local development with real calls:** give local development its own Upstash database in `.env.local`, with smaller limits (for example `SPEND_TOTAL_LIMIT_USD=3`, `SPEND_DAILY_LIMIT_USD=0.5`, `SPEND_DAILY_WARN_USD=0.4`). Keys are namespaced by environment, so local and Production counters are separate. Their limits together must stay within the available OpenAI credit.

**Client identity:** client addresses come from Vercel-set headers only when `VERCEL=1`, and are stored as an HMAC, never raw.

**Administration:** there is no endpoint to read or reset budgets; counters are visible and editable only in the Upstash console (`verdict:<environment>:spend:*`).

**What the text check is and is not.** A token covers at least one UTF-8 byte, so text of at most 8,000 bytes is at most 8,000 text tokens: the check keeps a request within the text assumption of its reservation. It is a byte comparison, not a tokenizer measurement, and not a limit the provider enforces or bills by; the per-image bound stays an assumption. The largest text the tests construct from input the API route accepts measures 7,971 bytes (outfit mode, "Wedding Reception", the largest style preferences and Style DNA context their limits allow); a benchmark manifest with an unknown 64-character occasion reaches 7,999. The tests send each of those requests through the check in every mode and for every occasion, and none is refused. A later prompt edit that outgrows the bound fails closed instead of exceeding it. The profile operation has no runtime check; its bound is enforced by tests only.

**Limits of this guard:** it enforces the application's own counters, built from reservations and settled costs, not what the provider bills. It does not see spend made with the same OpenAI key outside this app (local development, benchmarks). Give production its own OpenAI project and key.

## Benchmark

`benchmark/` compares models on the production code path. It defaults to a dry run with networking disabled; billable runs need an explicit opt-in phrase and a spend cap. See `benchmark/README.md`.

## Evaluation

`evaluation/` scores model output without calling a model. See `evaluation/README.md`.

| Mode | Input | Calls a model |
|---|---|---|
| Mock | Hand-written fixture outputs, committed in `evaluation/fixtures/mock/`; runs in `npm test` and CI | Never |
| Replay | A recording written by an earlier live benchmark run | Never |
| Live | `npm run benchmark` with its opt-in phrase and spend cap; writes a recording | Yes |

`npm run eval` has no live mode and disables network access, so it cannot fall back to a billable call. A recording ties each output to the model, prompt version, schema version and a fingerprint of the manifest. These recordings never hold output for `owned` or `approved_volunteer` photos of real people; the one exception is a private `consented_evaluation` dataset whose ledger authorizes it (PR #39). Reports are JSON with sorted keys and no timestamps or model text, so they can be compared with a diff.

Metrics are reported in three groups: model output (validity, abstention, stability across runs, confidence), Verdict's own deterministic code, and end-to-end results (verdict band agreement, sensitivity to adversarial text).

**Block-level validity (backlog B, PR #33).** `valid_output_rate` covers the core output only. `benchmark/blockValidity.ts` judges each optional block of a run (observations, rating evidence, outfit components, outfit contributions, Shopping Advisor) with the production builders, in the route's order and with its context, and reads refusal diagnostics from the builders' own structured warnings; it implements no validation of its own. The live benchmark reports it in its results file; replay and mock evaluations write it as a companion report (`verdict-block-validity-report/1`, `<report>.blocks.json`), so the `/6` report and its byte-compared baselines are unchanged. Informational only: no threshold, and structural validity is not accuracy.

### Consented and hybrid evaluation (PRs #39 to #41)

Developer tooling only. A case marked `consented_evaluation` is refused unless a private, git-ignored ledger authorizes that action for that case at that moment; the check fails closed and binds each image to its recorded SHA-256. It runs at manifest loading, human review, second-review merge, live preflight, each request, recording and replay. Consented artifacts stay in `benchmark/data/` and `benchmark/results/`. AI-generated garment images are accepted only in the dataset `hybrid-golden-v1-pilot`, and never as the personal photo. The ledger is a human-verified record, not legal verification. Rules: `evaluation/HUMAN_REVIEW.md`.

### Browser evaluation runner

`browser-eval/` (PR #42, `npm run eval:browser`) runs a list of cases through the real pages in Chromium, one analysis per case, and reports three things apart: technical execution, objective checks, and fashion quality, which it leaves to a person.

- **Mock by default.** It starts its own mock-mode server with an empty provider key.
- **Live only with authorization.** A live run needs an opt-in phrase and an owner-written file bound to the exact manifest and image bytes. The authorization is checked when the batch is planned and again before each case submits. Only the owner's own photograph, or a synthetic one, is accepted.
- **Cost check.** `max_usd` is compared with the batch's reservation estimate at each of those checks. It measures no actual spending and is not an enforced limit.
- **Fails closed.** A live batch stops at any failed step or check, and nothing is retried.
- **Private results.** A live run's results hold the validated responses, which describe the photos. They are written outside the repository or to a git-ignored results folder, and are never committed.

It neither replaces nor feeds the golden dataset. The practical evaluation run with it is summarized in `memory/ROADMAP.md`, "Stage 2". Details: `browser-eval/README.md`.

### Evaluation Framework 2.0

An extension of the same harness. It adds no production code and changes no prompt, schema, model setting or verdict.

| Piece | Where | What it does |
|---|---|---|
| Reference sets | `evaluation/reference.ts` | What a case is expected to produce, with provenance. Four tiers: image-reviewed, brief-derived, synthetic, unreviewed. Only image-reviewed references, scored against model outputs, are evidence about accuracy on real images |
| Quality metrics | `evaluation/quality.ts` | Per-dimension exact agreement, agreement within one band and mean absolute error; explanation grounding (a labelled proxy); confidence calibration; image modes; outfit garment type accuracy |
| Metric-level regression | `evaluation/regression.ts` | Improvement, no meaningful change, regression, inconclusive or unavailable, with a minimum sample of 10 and a documented noise margin. Baseline protection covers it |
| Run records | `evaluation/runRecord.ts` | Run id, timestamps, versions, counts, cost and outcome in a separate file, so the report stays byte-reproducible |
| Human review | `evaluation/HUMAN_REVIEW.md`, `evaluation/datasets/golden-v1/` | Rubric, review file format, stub generator and validator for adding reviewed cases without touching application code |

Rules that hold:

- Without image-reviewed references, accuracy on real images reads `Unavailable: insufficient human-reviewed ground truth`. It never reads 0.
- Tiers are scored separately and never added together. There is no combined accuracy score.
- Review images are never committed. They live in git-ignored `benchmark/data/`; the committed reference file holds ratings, garment facts and image hashes.
- Colour, pattern and single-garment identification cannot be measured: the model output has no field for them. Garment identification covers the `garment_type` of outfit items only.
- The golden dataset is empty until real images have been reviewed. Until then every figure about model quality is unavailable.

### Phase 4, Milestone 0: preparation for a first measured baseline

Preparation for the first measurement of the model on real images. It adds no production code and changes no prompt, output schema, model setting, verdict or spend safeguard. No model was called.

| Piece | Where | What it does |
|---|---|---|
| Synthetic Style DNA in a manifest | `benchmark/harness.ts`, `scripts/evaluation/style-dna-personas.cjs` | A case may send an invented Style DNA profile, checked with the production validator. Only `source: "synthetic"` is accepted, and a test fails if a committed profile is not one from the persona library |
| Composition | `benchmark/harness.ts` (`describeComposition`) | Cases and images counted apart, cases per garment mode against a minimum of ten, cases with Style DNA. Shown by the dry run, the validator and every report |
| Second reviews | `evaluation/reference.ts`, `scripts/evaluation/second-review.cjs` | A second person rates the same case blind. Both reviews are kept; a difference is recorded, never resolved by editing a rating |
| Agreement between reviewers | `evaluation/quality.ts`, `evaluation/readiness.ts` | How often two reviewers agree per dimension, every case they differ on, and how often the model lies within their range |
| Shopping Advisor figures | `evaluation/quality.ts` | With Style DNA: usable block and mistargeted recommendations. Without: unrequested recommendations. Advisory only; the verdict integrity check still proves the block cannot move the verdict |
| `scenarios-v2` | `evaluation/datasets/scenarios-v2/`, `evaluation/baselines/scenarios-v2.json` | The 54 cases of `scenarios-v1` unchanged, plus 25: at least ten cases per garment mode and twelve with Style DNA. Synthetic, with its own baseline |
| Golden case plan | `evaluation/datasets/golden-v1/cases.template.json` | 45 planned cases (21 single, 12 multi-view, 12 outfit, two reserve cases in each multi-image mode), ten comparison pairs, fourteen with Style DNA. No image, no rating. `CASE_MATRIX.md` lists every case |

Rules added:

- A rating is one reviewer's judgement. Reports say how far reviewers agree with each other, and say so plainly when no case has a second review.
- Sample sizes count cases, never images.
- Synthetic results stay apart from image-reviewed results: neither scenario dataset has a reference set, and a synthetic expectation cannot carry a reviewer or a second review.
- Style DNA is a condition on a case, not a garment mode, and the two conditions are never mixed silently. A figure that combines them is labelled pooled; each condition gets its own figure where ten cases stand behind it, and that figure is unavailable otherwise. A comparison group may not mix them.
- Adding a second review, or bumping the hand-kept dataset version, does not switch off metric comparison: reference-dependent figures are compared on the first reviews (`scoring_fingerprint`).
- "Measured" is a status about sample size. The scenario baselines hold hand-written outputs and measure nothing about a model.
- A live run of the plan would reserve $5.11 at three runs per case and $3.41 at two. That is a sum of reservations from configured bounds, not a guaranteed maximum: the per-image token bound is an assumption. It has not been run and needs its own approval (`evaluation/LIVE_VALIDATION_PLAN.md`).
