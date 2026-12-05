# Engineering backlog

Backlog version 1, 2026-12-03, baseline `main` at `57492ea`. Consolidates the follow-ups recorded during Phase 4, the smoke test and the redesign, each re-checked against the code on that date. **Nothing here is approved or started** unless its status says so. Each item needs its own decision and its own pull request. `memory/ROADMAP.md` gives the product-level view.

| Version | Date | Change |
|---|---|---|
| 1 | 2026-12-03 | First consolidated backlog (documentation sync after PRs #24 to #26), with the product owner's directions of the same day |
| 2 | 2026-12-03 | Item J completed (investigation, then preventive hardening in PR #28, `main` at `4b6c5ae`); prompt-loader caching of a failed read recorded as item M |
| 3 | 2026-12-04 | A1 released (PR #30, merge `77f6e3c`); A2 implemented on branch `feat/saved-summary-provenance`, pending review and release |
| 4 | 2026-12-05 | A2 released (PR #32, merge `c84f7f0`, 2026-12-04 UTC; Production deployment verified); B, the current task, implemented on branch `feat/benchmark-block-validity`, pending review |
| 5 | 2026-12-05 | B released (PR #33, merge `3394c62`, 2026-12-04 UTC; Production deployment verified); C historical replay evidence accepted by the product owner (three matching replays passed; the original Case C matching-manifest replay remains blocked, an explicitly accepted exception), recorded in the documentation pull request from `feat/historical-replay-evidence`; next scheduled task: G; strict replay mode recorded as item N, unscheduled |
| 6 | 2026-12-05 | C recorded in PR #34 (merge `a939834`, 2026-12-05 UTC); G (Zod 4 security remediation) implemented on branch `feat/zod4-security-remediation`, pending review |
| 7 | 2026-12-05 | G released (PR #35, merge `fe541b7`, 2026-12-05 UTC; zod 4.6.7, security exception removed; four post-merge CI jobs passed); D (deterministic rounding) implemented on branch `fix/deterministic-verdict-rounding`, pending review |

## Product-owner directions (2026-12-03)

These set the direction of future work. They are decisions about what to build next, **not descriptions of current behaviour**: none of them is implemented, and each implementation needs its own scoped pull request and approval.

| Item | Direction |
|---|---|
| A. Mock-result provenance | Address **both** report-level provenance and saved-summary provenance, as separately scoped pieces of work. Existing saved summaries stay "unknown" unless reliable provenance is already available; they are never classified after the fact. **A1 released 2026-12-04 (PR #30); A2 released 2026-12-04 (PR #32)** (see item A) |
| D. Deterministic rounding | The 43 score and 2 band discrepancies justify a dedicated correction task. It must include exhaustive verification of every rating combination, boundary tests, and an assessment of compatibility with existing saved summaries and evaluation baselines. `computeVerdict()` is not changed until that task is approved **Implemented 2026-12-05 on branch `fix/deterministic-verdict-rounding`, pending review** (see item D) |
| H. Golden dataset | Non-billable preparation first: image sourcing, human review planning and replay evaluation come before any further paid model testing. **No paid calls are currently authorized** |
| J. Deployment tracing | Keep as a high-priority **investigation**. It is not a confirmed defect until the packaged server output or deployment evidence shows the file missing. **Completed 2026-12-03**: no defect found; preventive hardening released in PR #28 (see item J) |
| G. Dependency remediation | Keep the zod exception's expiry (2027-02-14) in view and schedule a dedicated remediation investigation well before it |

## Summary and recommended order

Reliability, provenance and evaluation come before new product scope.

| Order | Item | Priority | Paid model calls | Storage or API contract change | Changes deterministic behaviour |
|---|---|---|---|---|---|
| Done (PR #27) | L. Saved-summary local id in the technical privacy documentation | — | No | No | No |
| Done (PR #28) | J. Investigate whether the Style DNA prompt file is deployed; preventive packaging hardening | — | No | No | No |
| Done (PR #30) | A1. Report-level mock provenance (response header, notice, report entry position) | — | No | Additive response header | No |
| Done (PR #32) | A2. Saved-summary provenance (storage version 2) | — | No | **Yes**: saved-summary schema | No |
| Done (PR #33) | B. Block-level validity metrics in the benchmark | — | No | No (developer tooling) | No |
| Done (evidence accepted 2026-12-05) | C. Replay the existing smoke-test recordings | — | No | No | No |
| Done (PR #35) | G. Zod 4 remediation investigation and migration | High, time-bound: start by mid-January 2027 | No | Must not change any contract | Must not |
| In review (current task) | D. Deterministic rounding correction | Medium; implemented, pending review | No | No | **Yes**: 43 scores and 2 bands |
| 5 | E. Browser verdict integrity, fail closed | Medium, after D | No | No | Yes: an inconsistent response is refused, not shown |
| 6 | F. `colour_not_observed` false positive | Low | No | No | No (flags never affect the verdict) |
| 7 | H. Golden dataset: non-billable preparation, then a measured baseline | High value, blocked on images and review | Preparation: no. Baseline: **yes, not authorized** | No | No |
| 8 | K. Small hygiene items | Low | No | No | No |
| Unscheduled | M. Prompt loaders keep a failed read until restart | Low (reliability) | No | No | No |
| Unscheduled | N. Opt-in strict mode for the replay command | Low (developer tooling) | No | No | No |
| Later | I. Future product proposals | — | Depends | Likely | Depends |

---

## A. Mock-result provenance

- **Status (2026-12-05).**
  - **A1: released** in PR #30 (merge `77f6e3c`). Successful `POST /api/analyze` responses carry `X-Verdict-Analysis-Mode: mock | openai`, set from the same `analysisMode` value that chose the branch; errors carry none. The browser accepts only exactly `mock` or `openai` (anything else is `unknown`), keeps the value with the validated result, and shows "Example result: mock mode. No photo was analysed." above the verdict of a mock report. A new report opens at the top of the page with focus on it. The response body, schemas and CORS policy are unchanged.
  - **A2: released** in PR #32 (merge `c84f7f0`, 2026-12-04 18:31 UTC); the Production deployment of `c84f7f0` was verified READY. Saved summaries are stored as version 2, which adds one required field, `analysisMode` (`mock`, `openai` or `unknown`), taken from the report's validated A1 value for manual and automatic saving. Version-1 summaries are still read, each marked `unknown`, with every other value unchanged and nothing written by reading; they are stored as version 2 only when the user next saves or deletes a summary. History and the dashboard label every summary "Mock example", "OpenAI analysis" or "Analysis source unknown". Details: `specs/phase3/08_STORAGE_SPECIFICATION.md`.
  - The options and direction below are the record of how A was decided (2026-12-03).
- **Problem.** `ANALYSIS_MODE` defaults to `mock`. In mock mode `getMockAnalysis()` returns one of three fixed scenarios, whatever photos were uploaded, and the report looks like a real analysis. The only signal is the text "Mock example: no image was analysed" inside the observations and evidence (`lib/services/mockVisualEvidence.ts`), not a statement at the top. The browser has no trustworthy way to tell a mock report from a real one, and inferring it from report text would be fragile and forgeable.
- **Evidence.** `app/api/[[...path]]/route.js` (mock branch), `lib/services/analysisService.ts` (`getMockAnalysis`). Which mode each deployment runs is configured in Vercel and not visible from the repository; if any public deployment runs mock mode, visitors can receive example results that look real. That makes this the highest-priority product-honesty item.
- **Impact.** Users may act on an example result; saved summaries from mock reports are indistinguishable from real ones.
- **Options.**
  - **A (recommended first step).** The server sets `X-Verdict-Analysis-Mode: mock | openai` on `POST /api/analyze` responses, from the same `ANALYSIS_MODE` value the route reads. When it says `mock`, the report shows a fixed banner above the verdict: "Example result: mock mode. No photo was analysed." The body and its schema do not change; the header carries no personal data; the e2e mock layer can set it.
  - **B (only if summaries must keep the distinction).** A validated `provenance: { mode: 'mock' | 'model' }` field in the response body, an optional block for the browser validator. It would let a saved summary record "example". This changes the API contract and the response schema, and the saved-summary schema (a version bump or a new optional field with migration rules).
  - **Not recommended.** Inferring mock mode from report text.
- **Existing saved summaries.** They carry no provenance. They cannot be classified after the fact and must not be: existing summaries stay "unknown" and are shown as such, never guessed.
- **Direction (2026-12-03).** Both report-level provenance (A1, option A) and saved-summary provenance (A2) are to be built, as separately scoped pull requests. A2 needs a source the browser can trust (option B, or an equivalent server-set signal), a saved-summary schema change with explicit migration rules (`specs/phase3/08_STORAGE_SPECIFICATION.md`, "Versioning"), and an "unknown" state for every summary saved before it.
- **Dependencies.** None for A1. A2 follows A1 and the schema decision.
- **Boundary.** Route response header, the analysis page and report banner, e2e mock layer, tests. No change to the verdict, schemas or prompts for A.
- **Acceptance criteria (A).** Every mock-mode analysis response carries the header and the report shows the banner above the verdict; live-mode responses carry `openai` and show no banner; a missing header changes nothing (older deployments); e2e tests cover both modes; no response body or schema fingerprint changes.

## B. Benchmark block-level validity metrics

- **Status (2026-12-05): released in PR #33 (merge `3394c62`, 2026-12-04 20:04 UTC); the Production deployment of `3394c62` was verified READY and all four post-merge CI jobs passed.** Block-level validity metrics are released. The original Case C matching-manifest replay remains unavailable (see below). Developer tooling only; no production code, prompt, schema, baseline or recording changed, and no model was called.
  - `benchmark/blockValidity.ts` judges each optional block of a run with the production builders, in the route's order and with the route's context (garment mode, garment count, Style DNA presence, style preferences): `buildVisualEvidence` (observations, then rating evidence), `buildShoppingAdvisor`, `buildOutfitComponents` (components, then contributions against the validated observations). Statuses: `available`, `partial` (rating evidence and outfit contributions only, as in production), `unavailable`, `not_applicable`, or `unmeasurable` with a reason (`unsupported_schema`, `abstained`, `core_invalid`, `request_failed`, `output_withheld`), which never counts as a failure. Refusal diagnostics come from the builders' own structured warnings: `absent`, `problem.<code>`, `issue_path.<path>`, `no_detail` where the validator gives none, and `parent.outfit_components_unavailable` for contributions.
  - Benchmark: each record carries `block_validity`; the results file gains an additive `block_validity` summary (overall and per garment mode, eligible runs and cases as denominators, null rates with no denominator, diagnostic counts). `summarize()`, `valid_output_rate` and the acceptance criteria are unchanged, and no new figure is an acceptance threshold.
  - Evaluation: a companion report, `verdict-block-validity-report/1` (`<report>.blocks.json`, also appended to the Markdown report). `verdict-evaluation-report/6`, every committed baseline and the regression rules are unchanged; the companion exists because baselines are compared byte for byte and are never regenerated to make room.
  - Acceptance, as decided in review (2026-12-05): **technical acceptance** by a synthetic regression fixture with the Case C condition (garment names in `garment_type`) and a corrected twin, identical ratings, in `tests/evaluation/blockValidity.test.ts`, which runs in CI. **Corrected Case C** (prompt `0e83c8874060`, manifest fingerprint `9c63f139b81e`, matching) replays with every block available: valid historical evidence. **Original Case C matching-manifest replay: blocked**, because its manifest (fingerprint `e4dd3bbfb370`) no longer exists (the git-ignored manifest was updated in place for the corrected run) and is not reconstructed. Its replay against the corrected manifest (prompt `a16c1bb5794a`; outfit components unavailable, `issue_path.*.garment_type`; contributions unavailable, `parent.outfit_components_unavailable`; core valid, verdict unchanged) is supplementary diagnostic evidence only, marked as a mismatch in every report, refused as a baseline, and written under its own report name (`-recording-<recording fingerprint>`) so it cannot overwrite the matching replay.
  - Measurement isolation: a failure of this tooling marks blocks `unmeasurable: measurement_error`, or writes an explicit `measurement_failed` summary or companion report, and never changes a run's outcome, verdict, score, usage, cost, `valid_output_rate` or the acceptance criteria.
- **Problem.** The benchmark's `valid_output_rate` (`benchmark/harness.ts`) counts a run as valid when the status and the six ratings validate. The optional blocks (observations, evidence, outfit notes, Shopping Advisor) are validated in the API route, which a benchmark run does not use.
- **Evidence.** Smoke test Case C, 2026-11-30: the runner's summary reported the run as valid, but the whole `outfit_components` block was refused because `garment_type` held garment names instead of categories. The failure was found only by validating the recorded blocks separately (`evaluation/LIVE_VALIDATION_PLAN.md`, "The Case C failure and its correction"). Re-checked in `benchmark/harness.ts` on 2026-12-03: `valid_output_rate` is computed from the same records as before.
- **Impact.** A summary that says "valid" does not mean every block is usable; a block regression could pass a benchmark unnoticed.
- **Proposal.** Run each recorded output through the same block validators the route uses (`buildVisualEvidence`, `buildOutfitComponents`, `buildShoppingAdvisor`) and report per block and per garment mode: available, partial, unavailable, not applicable, with the refusal codes. Keep `valid_output_rate` unchanged and add the new rates beside it.
- **Acceptance criteria.** A replay of the first Case C recording reports its outfit block as unavailable with the refusal code; a replay of the corrected Case C reports it available; per-block rates appear in the benchmark summary and the evaluation report; existing figures and baselines are unchanged; no model call.
- **Dependencies.** None. **Paid calls:** none.

## C. Replay of the existing smoke-test recordings

- **Status (2026-12-05): Historical replay evidence accepted on 2026-12-05 UTC; the record merged in PR #34 (merge `a939834`, 2026-12-05 UTC). Three matching historical replays passed and reproduced their recorded verdicts and scores. The original Case C matching-manifest replay remains blocked because its original manifest is unavailable. This limitation is explicitly accepted for backlog C closure.** Recorded in the documentation pull request from branch `feat/historical-replay-evidence`; the evidence acceptance does not depend on that pull request's merge. Documentation only, no code change. Results in `evaluation/LIVE_VALIDATION_PLAN.md`, "Historical replay results".
  - Strict eligibility was checked before any replay with the repository's `loadCases`, `loadRecording` and `datasetFingerprint`. A, B and the corrected Case C match their manifests and were replayed with `npm run eval:replay`, twice each, without network access or credentials. The first Case C recording (manifest fingerprint `e4dd3bbfb370`, manifest lost) was refused before replay.
  - All three replays reproduce the recorded verdict and score exactly (A Highly Recommended 4.8, B Highly Recommended 4.6, corrected C Recommended 3.8), are core-valid, pass their blocking checks, and have every applicable block available (B's Shopping Advisor is not applicable: no Style DNA). Reports are byte-identical across the two runs; all 28 input files kept their SHA-256.
  - Case B's `colour_not_observed` false positive was reproduced through the production services (item F). No new model-output issue.
  - Against the acceptance criteria: replays complete without network access, bands and scores are reproduced; the first Case C is shown as a block failure by its diagnostic replay and by the synthetic regression of item B; a mismatched recording is refused for strict evidence by procedure, while the generic runner keeps its intended diagnostic mode (an opt-in strict mode is recorded as item N, unscheduled and not implemented).
  - **Acceptance exception, recorded rather than rewritten.** The acceptance criteria below are unchanged. "The recorded band and score are reproduced" is met for the three matching recordings. For the first Case C recording no matching replay is possible, because its manifest no longer exists; the product owner explicitly accepted that limitation for closure on 2026-12-05. It stays unresolved unless the authentic original manifest is recovered, and its mismatched replay remains diagnostic evidence only. This is not four matching replays, and not a human-reviewed accuracy baseline.
- **Problem.** The four smoke-test recordings (2026-11-30) have not been replayed through `npm run eval:replay`.
- **Evidence.** Recordings are git-ignored local files written by the benchmark; outputs for synthetic images only.
- **Proposal.** Replay each recording against its own manifest (`npm run eval:replay -- --manifest <manifest> --recording <file>`), confirm that replay reproduces the recorded verdicts and block outcomes, and record the result in `evaluation/LIVE_VALIDATION_PLAN.md`.
- **Acceptance criteria.** Each replay completes with no network access; the recorded band and score are reproduced; the first Case C is reported as a block failure (after item B); a recording whose manifest fingerprint does not match is refused, not scored.
- **Dependencies.** Best after B. **Paid calls:** none. Not run as part of this documentation work.

## D. Deterministic rounding in `computeVerdict`

- **Status (2026-12-05): implemented on branch `fix/deterministic-verdict-rounding`, pending review.** Not merged or released. `computeVerdict()` now uses integer weights (30, 25, 20, 15, 10) and rounds half up on integer tenths by quotient and remainder (all values ≤ 5,000, exact). Effect: 43 weighted rating combinations whose score was exactly half-way between two tenths and was shown 0.1 too low now show the round-half-up score; for 2 of them the verdict moves up one band (Excellent, Excellent, Good, Good, Fair for occasion, formality, style preference, colour, seasonality: 4.4 Recommended → 4.5 Highly Recommended; Poor, Fair, Poor, Poor, Good: 2.4 Not Recommended → 2.5 Consider Alternatives). Rating values, weights, thresholds, the exclusion of style, the rescaling for Unable to Evaluate and the no-score case are unchanged. Verified against an independent BigInt reference on all 3,125 weighted and 15,625 six-dimensional combinations; the 43 changed combinations are pinned in `tests/core/verdictRounding.test.ts`; `VERDICT_TABLE_DIGEST` changed deliberately from `464f4cb0…66fcb11` to `ca13a4e6…083f882` (215 scores and 10 bands of the six-dimensional table). Saved summaries keep the score and verdict they were saved with (`tests/core/savedSummaryRounding.test.ts`). Evaluation: 8 of 525 recorded complete runs change score only (no band), every committed report, baseline and historical replay is byte-identical, and the three matching historical replays reproduce their recorded results.
- **Problem.** The weighted score is summed in floating point and rounded with `Math.round(score × 10) / 10`. Some exact half-way scores arrive as, for example, 4.4499… and round down, although the tests describe round-half-up.
- **Evidence.** Re-measured on 2026-12-03 with an exact copy of the current formula against integer arithmetic: of the 3,125 combinations of the five weighted dimensions (each rated or Unable to Evaluate), 568 are exact ties; **43 round 0.1 low, none high; 2 fall one band low**:
  - occasion Excellent, formality Excellent, style preference Good, colour Good, seasonality Fair: 4.4 Recommended instead of 4.5 Highly Recommended;
  - occasion Poor, formality Fair, style preference Poor, colour Poor, seasonality Good: 2.4 Not Recommended instead of 2.5 Consider Alternatives.

  First recorded in `evaluation/LIVE_VALIDATION_PLAN.md`. The same code is in Production.
- **Impact.** In 2 of 3,125 combinations the user sees a lower band than the documented formula gives; in 41 more the score is 0.1 low.
- **Correction (implemented as proposed, pending review).** Integer arithmetic: weights as hundredths (30, 25, 20, 15, 10), integer sums, round half up in tenths, bands on integer tenths (45, 35, 25). Weights, thresholds, the rescaling for Unable to Evaluate, the exclusion of `style` and the no-score case stay as they are.
- **Direction (2026-12-03).** The discrepancies justify a dedicated correction task. It changes what users see for those 43 combinations and the verdict formula has been frozen since v1, so the implementation itself still needs approval and a `memory/ROADMAP.md` change-log entry. `computeVerdict()` is unchanged until then.
- **Compatibility to assess in that task.** Saved summaries store the score and band calculated at the time; summaries saved before the correction keep their old values (no rewrite), and the task must decide how History presents them. Evaluation baselines and recorded verdict tables that contain any of the 43 combinations must be regenerated deliberately and reviewed, not silently updated.
- **Acceptance criteria.** An exhaustive test against an exact reference over all combinations; boundary tests at every band floor; the two band cases pinned by name; the change list pinned at exactly 43; `VERDICT_TABLE_DIGEST` in `tests/evaluation/verdictIntegrity.test.ts` updated deliberately; existing boundary tests unchanged; the saved-summary and baseline assessment recorded.
- **Dependencies.** None. Item E depends on it.

## E. Browser verdict integrity

- **Problem.** The browser validator checks that the band is one of the four and the score is a finite number from 0 to 5. It does not check that the band, the score and the six ratings agree. The application's own server cannot produce a contradictory report (band and score always come from `computeVerdict`), but a tampered response, a proxy, a stale cache or a future server bug could, and the browser would show, for example, "Not Recommended, 2.3" above six Excellent ratings.
- **Why it was not done with PR #24.**
  - Rounding (item D): a browser that recomputes the score must use exactly the server's function, or a later rounding fix would make it reject correct responses, or accept wrong ones, during the deployment window.
  - **No-score case:** when nothing weighted can be rated the server sends Consider Alternatives with score 0; a naive band-from-score check would flag it.
  - Version skew: browser and server bundles from different deployments could disagree after a weights or threshold change.
- **Options.** (1) Check that the band matches the score using the shared band floors; cheap and independent of D (the server takes the band from the rounded score), with an explicit no-score exception. (2) Recompute band and score from the six ratings with the shared `computeVerdict`; strongest, needs D settled and a version-skew policy. On a mismatch, either refuse through the existing "unexpected response" state, or show the ratings with a "verdict could not be verified" notice instead of a band: a product decision.
- **Direction (2026-12-03).** Fail closed: a response whose ratings, score and band contradict each other is refused with a clear verification-failure message, never shown as a trustworthy verdict, and never saved to History (no summary is offered or saved automatically). The legitimate no-score case (nothing weighted rated: Consider Alternatives, score 0, no score shown) must pass. Which check is used (band floors, or recomputation with the shared function) is part of the detailed design, which needs separate approval.
- **Acceptance criteria.** A table test over all weighted combinations plus the unrated cases, in which every server-built result passes; hand-made contradictory bodies refused, one per band plus a contradictory no-score body; the legitimate no-score result accepted; an e2e test that a contradictory response shows the verification failure, never a verdict, and leaves History unchanged.
- **Dependencies.** Recomputation needs D. **Not implemented**; the browser must not recompute verdicts until this is approved.

## F. `colour_not_observed` false positive

- **Problem.** `checkConsistency()` (`lib/services/consistencyService.ts`) flags any broad colour family named in a rating reason that no garment observation reported. It has no exemption for colours the user stated as preferences (or Style DNA colour notes).
- **Evidence.** Smoke test Case B, 2026-11-30: the style preference reason said the garment's dominant white differs from the preferred black and grey; the check flagged "black" although the model was naming the user's stated colour (`evaluation/LIVE_VALIDATION_PLAN.md`, "Findings recorded for later").
- **Impact.** No effect on ratings or the verdict (flags never feed `computeVerdict`); the report shows an unwarranted "Check this explanation" next to that rating. Likely to recur when a preference reason contrasts the garment with a preferred colour.
- **Possible direction (not designed).** Pass stated favourite colours (and Style DNA colour words) into the check and skip them for `style_preference_match`, or skip sentences about stated preferences; add a test with the Case B reason text.
- **Boundary.** The consistency check and its tests only. Personalization logic and prompts unchanged.
- **Acceptance criteria.** The Case B reason raises no flag; the existing true-positive cases still flag; no change to ratings, prompts or schemas.

## G. Dependency security: Zod advisory exception

- **Status (2026-12-05): released in PR #35 (merge `fe541b7`, 2026-12-05 07:43 UTC). All four post-merge CI jobs passed (Node 22 and 24: 1,937 tests passed, 3 skipped; Playwright: 233 passed; production dependency audit). The Production deployment of `fe541b7` was independently verified through Vercel on 2026-12-05: READY, with the Production domain assigned to it. G is fully released.** zod 4.6.7 is in Production's code and `security/audit-exceptions.json` lists no exception. The implementation record below is unchanged.
  - **Advisory.** GHSA-mrhx-c7xc-m3w5 (CVE-2023-54404, high, CWE-770): Zod can exhaust memory while validating oversized collections. Affected: `zod` below 4.6.6; first patched: 4.6.6. Not withdrawn (checked in the GitHub Advisory Database on 2026-12-05). The only other Zod advisory, GHSA-m95q-7qp3-xv42, affects 3.22.2 and earlier.
  - **Version.** `zod` 3.25.67 → **4.6.7**, pinned exactly. 4.6.6 is the first patched release and carries the fix (array, set and map size bounds checked before the elements are parsed), but it lost its verifiable provenance: its npm attestations are valid, yet the source commit they name (`284243fb`) is no longer on the official history after the maintainer cleaned it of malicious commits (they were never published; GitHub community discussion 208477), and the maintainer states that 4.6.6 lost its provenance. 4.6.7 has the same published code (840 files, only version strings differ) and an end-to-end verifiable chain: valid attestations (`npm audit signatures`), tarball digest equal to the attestation subject and the registry integrity, and an attested commit (`b500a2ee`) that is signed, on `main` and equal to tag `v4.6.7`. No engine, peer or dependency requirement; TypeScript 5.8.2; one copy installed; `@hookform/resolvers` neither depends on Zod nor is used. `package-lock.json` changes only the Zod entry.
  - **Migration.** (1) `z.record(z.enum(...))` in `benchmark/harness.ts` became `z.partialRecord`, so dimension ratings stay a subset of the six keys. (2) Zod 4.5 and later count string `.min/.max` in code points; every string bound of the application and the evaluation tooling now uses `utf16Min`/`utf16Max` (`lib/services/validation/utf16Length.ts`, built with Zod's public `z.check`), which keep the UTF-16 measure, the `too_small`/`too_big` issue codes and the issue paths. (3) `tests/helpers/zodFingerprint.ts` reads Zod 4's schema definitions and writes the same canonical description as before; Zod 4's own string bounds are written with `unit: 'code_point'`, so they can never pass for the old ones. (4) One test expected Zod's internal issue code `invalid_enum_value`, which Zod 4 names `invalid_value`; the paths are unchanged and the application never logs or shows the code.
  - **Contracts.** `analysis-output/4` keeps `4883ec6a125d` and `profile-output/1.0` keeps `92ade7f4ea84`, from canonical descriptions byte-identical to Zod 3's; prompt versions unchanged. A before-and-after comparison of 474 synthetic validation probes (accepted values, normalised outputs, issue paths, logged summaries, ASCII, BMP, emoji and combining-character boundaries, numbers, datetimes, storage reads and writes) differs only where Zod 4 itself differs: a collection above its bound is now refused before its elements are parsed, so fewer issue paths are logged (same refusal; the fix of the advisory); an unknown key of a partial record is reported at the record; and Zod's built-in message wording. One **intentional tightening**, accepted for recording metadata only: the five `usage` token counts and `max_output_tokens` now refuse integers beyond 2^53 (valid JSON, but not exactly representable in JavaScript; Zod 3 accepted them as integers), and `latency_ms` refuses `Infinity` (not a JSON number, so only reachable from code). Every committed and historical recording parses identically; no score, storage, usage or cost value the application produces is affected; every other numeric field (bounded indices, scores, the saved-summary version) has the same outcome as before. Every evaluation report, block report and historical replay is byte-identical.
  - **Exception.** Removed from `security/audit-exceptions.json`, which now lists none; the raw production audit reports no advisory and the policy check passes without it.
- **Before backlog G (kept for the record).** `security/audit-exceptions.json` held one exception: `zod` GHSA-mrhx-c7xc-m3w5 (high), decision `accepted_with_mitigation`, reviewed 2026-11-16, **expires 2027-02-14**. The advisory (memory exhaustion while validating oversized constrained collections) affects zod below 4.6.6 and is fixed only in Zod 4. This is an **accepted temporary exception, not a resolved vulnerability**. After the expiry the audit check fails again.
- **Mitigation in place.** Untrusted inputs are size-capped before parsing (Style DNA above 8,192 bytes is refused; model output is bounded by the output cap).
- **Work.** A dedicated migration to Zod 4 (4.6.6 or later), checked against advisories before pinning. Known incompatibilities to handle: `z.record(z.enum(...))` in `benchmark/harness.ts` becomes exhaustive (use `z.partialRecord`); `tests/helpers/zodFingerprint.ts` reads `_def.typeName` and must be rewritten to reproduce the recorded schema fingerprints; string `.min/.max` count code points from 4.5; Zod 4 rejects `Infinity` and unsafe integers.
- **Acceptance criteria.** The exception removed from `security/audit-exceptions.json`; every schema-version fingerprint unchanged (or a deliberate, reviewed version bump); the full test suite, e2e suite and build pass; no response or storage contract changes.
- **Timing.** Start the remediation investigation by mid-January 2027, so review is not rushed against the 14 February expiry. Check the advisory database and release notes before pinning any version.
- Closed for the record: `picomatch` GHSA-fc5q-39xc-vjpf was withdrawn on 2026-11-18; no action was needed.

## H. Evaluation Framework 2.0 and the golden dataset

Counts verified from the committed files on 2026-12-03.

| What | Status |
|---|---|
| Mock fixtures (`evaluation/fixtures/mock/`) | 9 cases, hand-written outputs; run in `npm test` and CI |
| `scenarios-v1` | 54 synthetic cases (49 single, 3 views, 2 outfit); hand-written outputs, two runs per case |
| `scenarios-v2` | 79 synthetic cases (55 single, 12 views, 12 outfit) |
| `scenarios-v3` | 43 synthetic cases (21 single, 11 views, 11 outfit): observation and evidence checks |
| `scenarios-v4` | 87 synthetic cases (61 single, 12 views, 14 outfit): occasion, multi-image and uncertainty checks |
| Replay infrastructure | `npm run eval:replay`; recordings tie each output to model, prompt version, schema version and manifest fingerprint; no network access |
| Golden dataset (`evaluation/datasets/golden-v1/`) | **A plan, not data**: 45 planned cases (21 single, 12 views, 12 outfit; 14 with Style DNA; all to be public-licence images), 45 empty review stubs, **0 reviewed** |
| Human review process | `evaluation/HUMAN_REVIEW.md` (rubric, review file format, second reviews); image sourcing rules in `evaluation/GOLDEN_IMAGE_SOURCING.md` |
| Live evidence | The three-case smoke test only: four live calls on synthetic images on 2026-11-30, about $0.044 at configured prices (`evaluation/LIVE_VALIDATION_PLAN.md`) |

- **Remaining gaps.** No accuracy, agreement or stability figure exists for real photographs. The scenario datasets measure Verdict's own deterministic code and validation, not the model. Block-level validity is not yet reported (item B). Multi-image reasoning has been seen live once per mode.
- **Direction (2026-12-03).** Non-billable work comes first: image sourcing, human review planning and replay evaluation (B and C) precede any further paid model testing. **No paid calls are currently authorized.**
- **Next steps.** Source and review public-licence images for the 45 cases; a second review of at least ten; replay the existing recordings. Only then, and only with a separate approval, a live run under `evaluation/LIVE_VALIDATION_PLAN.md` (its reservation totals are computed there), replayed for the figures.
- **Dependencies.** People and images first; B and C before any live run. A live run would make paid calls and is **not authorized**; if approved later, each run states model, effort, cases, cap and reservation.
- **Acceptance criteria.** Reviewed cases validate with `npm run eval:references`; figures are reported per garment mode and per Style DNA condition only where at least ten cases stand behind them, and read "Unavailable" otherwise; templates are never reported as reviewed cases.

## I. Future product proposals (not designed, not approved)

Kept separate from shipped features. Each needs a specification, a privacy review where it touches personal data, and evaluation evidence before it changes what users see.

- **AI fashion intelligence improvements:** measured changes to observations and reasoning, only after a reviewed baseline (H) shows where the model falls short. Any prompt change must first make room in the one-byte outfit prompt budget.
- **Style DNA 2.0:** a richer, user-editable profile. Open questions: what it may contain, how it is stored (today: one local key, regenerable), how users see and correct it.
- **Shopping Advisor 2.0:** better-targeted suggestions. Live product data, prices or affiliate links would be a new data flow and a new trust question; today the advisor makes no such claims.

## J. Investigate whether the Style DNA prompt file is deployed

- **Status.** **Completed 2026-12-03.** The investigation found no defect; preventive hardening was released in PR #28 (merge commit `4b6c5ae`). Not a fix for a confirmed Production failure.
- **Original concern.** `lib/services/openai/openAIProfileService.ts` reads `memory/STYLE_PROFILE_SYSTEM_PROMPT.md` from disk at request time, but `next.config.js` listed only `memory/SYSTEM_PROMPT.md` in `outputFileTracingIncludes`. Had file tracing missed the profile prompt, live-mode Style DNA generation would have failed with a configuration error (`prompt_unreadable`) while analysis worked.
- **Investigation (mock-mode build at `bf6895d`, no model call).** The suspected packaging defect was **not reproduced**. Automatic tracing already included both runtime prompts: Next.js traces with `process.cwd()` set to the project root, so the loaders' `path.join(process.cwd(), 'memory', <file>)` resolves at build time. Both files were in the API route trace (`.next/server/app/api/[[...path]]/route.js.nft.json`) and in the standalone output (`.next/standalone/memory/`), byte-identical to their sources, and a read from the standalone server's working directory succeeded.
- **Hardening (PR #28).** `next.config.js` now lists both prompt files under `outputFileTracingIncludes['/*']`, so packaging no longer depends on the tracer's analysis of the loaders. `scripts/verification/verify-prompt-packaging.cjs` checks the build output: both prompts resolve from the API route trace by path (not by filename), and both standalone copies are byte-identical to source. It runs in CI after the production build on Node 22 and Node 24.
- **Verification.** A fresh Windows build and the Linux CI builds passed with both prompts traced and packaged; the check passed on both Node versions before and after the merge. Thirteen local cases on copies of the build output: one control passed and twelve deliberately broken cases failed as expected (missing or malformed trace, a prompt missing from the trace, a same-named file in another directory, a missing, altered or one-bit-different packaged copy, a missing standalone server, an empty source). Prompts, prompt versions and the prompt budget are unchanged; no paid calls.
- **Limitation.** The contents of the deployed Vercel function were **not inspected directly**. The evidence covers the Next.js build output, from which Vercel assembles the function, and Production deploying successfully; it does not show the function's files.
- **Trade-off.** The `'/*'` glob also lists the Style DNA prompt in the page traces (which already listed the analysis prompt); the standalone output keeps one copy of each file.
- **Follow-up.** Item M (not scheduled).

## K. Small hygiene items

- `lib/services/analysisService.ts` starts with a "Phase 1 MOCK ONLY" comment, although the file now also holds the production verdict calculation and image validation.
- The comment in `lib/security/securityHeaders.js` still gives Google Fonts and Unsplash as reasons the CSP cannot restrict sources; fonts are self-hosted and the homepage images are local. `next.config.js` still allows `images.unsplash.com`, now unused.
- `npm run dev` uses POSIX `NODE_OPTIONS=` syntax and does not start in the default Windows script shell; `dev:no-reload` works.
- `package.json` declares `packageManager: yarn@1.22.22`, a template leftover; the repository is installed with npm.
- A refused Style DNA write is reported only in the browser console; the user sees no message.

Each is a source or configuration change and therefore out of scope for a documentation-only pull request.

## L. Saved-summary local id in the technical privacy documentation

- **Status.** Addressed by the documentation pull request that added this backlog (PR #27, merged). The identifier's implementation, purposes, limits and lifetime are documented in `specs/phase3/08_STORAGE_SPECIFICATION.md`, "The local summary identifier", and referenced from `specs/phase3/11_PRIVACY_AND_SECURITY.md`. User-facing copy deliberately leaves it out (product decision, 2026-12-03). No code or schema change.

## M. Prompt loaders keep a failed read until restart

- **Status.** Reliability follow-up, **not scheduled and not implemented**. Observed during the item J investigation, 2026-12-03.
- **Observation.** `loadSystemPrompt()` in `lib/services/openai/openAIAnalysisService.ts` and `loadProfileSystemPrompt()` in `lib/services/openai/openAIProfileService.ts` cache the promise returned by `readFile`. If one read fails, the rejected promise stays cached, so every later live request handled by that server instance fails with `configuration_error` (`prompt_unreadable`) until the instance restarts, even if the file has become readable.
- **Impact.** None observed. With both prompts packaged (item J) a failed read is unlikely; the concern is recovery from a transient failure.
- **Possible direction (not designed).** Clear the cached promise when the read fails, so the next request reads again; a test that a failed read followed by a successful one recovers.
- **Boundary.** The two loaders and their tests only. Prompt content, prompt versions and the error contract unchanged.

## N. Opt-in strict mode for the replay command

- **Status.** Developer-tooling follow-up, **not scheduled and not implemented**. Recorded during item C, 2026-12-05.
- **Observation.** The evaluation runner replays a recording against a different manifest as a diagnostic: it warns, marks every report (`dataset.matches_recording: false`), names the reports apart and never lets them become a baseline, but it still scores them. That is intended. Item C needed strict historical evidence, so its refusal of the first Case C recording was a task-level preflight with the repository's `loadCases`, `loadRecording` and `datasetFingerprint`, not a runner feature.
- **Possible direction (not designed).** An opt-in flag for `npm run eval:replay` that refuses, before scoring, a recording whose dataset fingerprint differs from the manifest's. The default diagnostic behaviour would stay as it is.
- **Boundary.** The replay command and its tests only. Fingerprints, reports, baselines and the regression rules unchanged. Needs its own decision.
