# Roadmap

Status as of `main` at `c540d6b` (2026-12-13, after PR #49, the photo-evidence advisory), with the product owner's decisions up to 2026-12-13. That commit is the currently verified Production implementation baseline: post-merge CI and the dependency audit passed, its Production deployment succeeded, and the public site serves that deployment. A feature is listed as released only when it is merged to `main` and deployed; a design document alone does not make it complete. Engineering tasks, with evidence, priorities and acceptance criteria, are in `memory/ENGINEERING_BACKLOG.md`.

## Stages

### Stage 1: Engineering Foundation

Complete.

### Stage 2: AI Reliability and Evaluation

The practical technical baseline is accepted. Practical live execution and the scoped technical reliability assessment are closed. Two things are not complete:

- **Independent human fashion validation** is outstanding. The owner-led assessments described below do not replace it. (It was first planned as a condition for Stage 3; the product owner has since approved individual Stage 3 steps, none of which claims better fashion accuracy.)
- **H1 and H2** (the human-reviewed golden dataset and a measured baseline on it) are deferred as unmet requirements.

**Accepted practical baseline.** Thirty cases run live through the browser runner on 2026-12-07 and 2026-12-08.

| Metric | Result |
|---|---:|
| Unique evaluated cases | 30 |
| Historical attempts | 31 |
| Recorded analysis requests | 30 |
| Complete responses | 29 |
| Abstentions | 1 |
| Objective case passes | 29 |
| Objective case pass rate | 96.67% |
| Attempt-level execution success | 96.77% |
| Passed objective checks | 958 |
| Failed objective checks | 2 |
| Not-applicable checks | 51 |
| Scored verdicts matching independent calculations | 29/29 |
| Independently human-reviewed cases | 0 |

**The 96.67% is not fashion accuracy.** It is the share of cases that passed every applicable objective check: the workflow ran, the response was valid, the verdict matched its ratings and the expected blocks were present.

- **Case 013** was an evidence-integrity failure: its observations and rating evidence were unavailable. Its ratings were valid and its verdict was calculated correctly.
- **Case 020** was interrupted before submission and later recovered in a separate run. Both attempts are counted.
- **Case 030** abstained on a non-garment image, and the abstention passed every applicable objective check. An abstention is a valid outcome, not a technical failure; human judgment of it is outstanding.

Limits of this baseline:

- one personal photograph and one preference profile;
- AI-generated garment images, with one recorded response per case;
- no Style DNA coverage and no measure of Shopping Advisor quality;
- no independent human reference judgments, so no measured fashion accuracy;
- no claim of repeatability, and no generalization to representative Production traffic.

**Human involvement since then (December 2026).** Three different activities, none of them independent human fashion validation:

| Activity | What it was | What it is not |
|---|---|---|
| Owner-led fashion assessments | The product owner gave their own ratings and recommendation for the garments of the 30 practical cases and of a separate 20-case set, where they could judge them | One person, who is also the product owner. For the 30 cases they had already seen evaluation reports. It rates the garments, not the model's advice |
| AI-assisted review | An AI model classified model explanations in the Stage 3 comparisons | Not a human judgment |
| AI-assisted owner verification | The product owner, with AI assistance, checked a small predefined part of those classifications | Not an unassisted human reading, and not a check of fashion quality |

Agreement with one owner's ratings is development evidence, so it is not published as an accuracy figure. H1 and H2 stay unmet.

### Stage 2.1: Engineering Cleanup and Workspace Consolidation

| Step | Status |
|---|---|
| 2.1A: workspace audit | Completed |
| 2.1B: approved documentation and organization work | Completed (documentation in PR #43, 2026-12-08 UTC) |
| 2.1C: final integrity and baseline verification | Completed (2026-12-09) |

Complete. The closure record was checked again on 2026-12-13: the consolidated evidence archive still holds the recorded number of files and bytes. The last approved clean-up step was made on 2026-12-10.

### Stage 3: Fashion Intelligence 2.0

In progress, in small steps that the product owner approves one at a time. Released so far: Stages 3B-1, 3B-2, 3B-4a and 3C-1, the runtime text-budget check, and R1. Evaluated and not released: every prompt candidate (Stages 3B-3, 3C-2 and 3C-3). Independent human fashion validation, H1 and H2 are still outstanding, so no step claims better fashion accuracy. Topics:

- recommendation severity and scoring policy;
- style preference reasoning;
- multi-item recognition and evidence integrity;
- garment grounding;
- consistency of explanations and summaries;
- uncertainty and confidence calibration;
- colour and seasonality intelligence;
- evaluation coverage.

A topic is not an approval. Only the steps recorded below were approved, each within its own scope.

**Stage 3B-1 (released: PR #44, merged 2026-12-09 UTC).** The deterministic recommendation guardrail, policy P7, as `verdict-score/3`: occasion or formality Poor caps the score at 3.4, both Poor at 2.4, occasion Unable to Evaluate at 3.4. Approved by the product owner (D1, D2).

**Stage 3B-2 (released: PR #45, merged 2026-12-10 UTC).** Accurate summaries and conflict warnings: `things_to_consider` and `next_step` are written by a deterministic, advisory summary policy that reads the validated observations, evidence, confidence and consistency flags as well as the ratings. No rating, score, verdict, prompt, model, schema or response field changes. It makes no claim about fashion accuracy. Three further consistency flags and an outfit tension statement from the Stage 3A design are deferred. (Since then Stage 3B-3 was closed without release and Stage 3B-4a was released; see below.)

**Stage 3B-3 (closed without release).** Occasion, formality and preference calibration of the analysis prompt. Two prompt candidates were implemented and evaluated locally, on an adapted development set of the December 2026 practical evaluation, with authorized live comparisons against the released prompt. Both improved agreement on clearly suitable garments; neither was approved for release, because of rating, evidence and recommendation regressions. Prompt tuning against those development cases has stopped; any future prompt change needs a held-out evaluation. The released prompt is unchanged.

**Stage 3B-4a (released: PR #46, merged 2026-12-11 UTC).** Two deterministic, advisory consistency warnings: an Excellent rating made while every garment photo reports a limit that can hide what decides it, and a non-colour rating whose evidence cites the personal photo. They are shown beside the rating and in the summary, and never change a rating, a confidence, the score or the band; a personal-photo citation qualifies an otherwise unqualified positive next step. They detect inconsistencies in the model's own statements; they do not measure or improve fashion accuracy.

**Stage 3B-4b (verified and closed on 2026-12-11; no application change).** Several-items guidance. The guidance the design asked for was already released with Stage 3B-2: when a garment photo is reported to show several items, the summary says the ratings may describe only one of them and names the existing "Items of one outfit" mode with one photo per item (in outfit mode: one photo per item). It never switches the mode, starts another analysis or changes a rating, a confidence, the score or the band. When the observations are unavailable or were refused, nothing is said about several items; the summary states that the observations are unavailable instead. That fail-closed behaviour is kept. A per-item observation schema stays deferred, and any later evidence-layer change is not approved.

**Runtime analysis text-budget check (released: pull request #47, merged to `main` on 2026-12-11 UTC as `3dbab63`).** The assembled text of an analysis request is measured in UTF-8 bytes immediately before the provider call and refused when it exceeds the bound the spend reservation was computed from (8,000 for both models, unchanged). No prompt, model, price, limit, scoring, schema or dependency change. See the changelog and "Spending protection" in the architecture document.

**Stage 3C-1: several-items guidance when the observations are refused (released: pull request #48, merged to `main` on 2026-12-12 UTC as `4d52553`).** A photo of several items is sometimes described by the model as one entry that is named but has no single category. That entry is inconsistent, so the whole observation block is refused, and until now the specific several-items advice was lost with it. The block is still refused and nothing from it is restored; only the numbers of the inconsistent entries the model itself marked `several_items` are kept, and only when that one inconsistency is the block's sole problem and is explained by the mark. This is an advisory-only exception the owner approved for this one refusal; it verifies nothing about the photo and is not to be extended to other refused fields. The report then says, beside the existing "not available" line, that the photo "may contain several items"; validated observations keep the wording "shows several items". No prompt, model, scoring, validation rule, response schema, warning, mode or request changes. On 134 recorded responses, 8 (three cases) gain that one line and nothing else in any result changes.

**Stage 3C-2: fashion-intelligence calibration experiments (2026-12-12; nothing released).** Two prompt candidates were built and evaluated on development cases under the owner's written authorizations. Neither is on `main`, and Production keeps the released prompt.

- **Combined candidate** (`705eb27`, branch `feat/stage-3c-2-fashion-intelligence`): personal-photo grounding, an occasion and formality scale and a style-preference rule together. 44 requests. It did not meet its frozen development criteria and its second phase was cancelled.
- **Isolated grounding candidate** (`649c032`, branch `feat/stage-3c-2-isolated-grounding`): three prompt sentences only, with the analysis text bound raised to 8,100 on that branch. 24 requests, completed. Its **grounding threshold was met** (the released prompt referred to the person's clothing in 3 of 12 responses, the candidate in none) and eight guards passed, but guard **T-6 failed** (more Excellent ratings than the frozen limit, all on one deliberately darkened test image), so the overall decision is **not supported** and the candidate is **not released**. The grounding improvement is kept as experimental evidence; the frozen threshold is not reinterpreted.
- The two Stage 3B-3 candidates (`73e8507`, `df7fc2c`) also remain unreleased.
- These are development-set results on cases that shaped the candidates. They are not independent validation and not measured fashion accuracy.

**R1: photo evidence and the measured-brightness advisory (released: pull request #49, merged to `main` on 2026-12-13 UTC as `c540d6b`).** The application measures the brightness of each garment photo and states it apart from the verdict, in a "Photo evidence" note, beside what the model reported. A positive next step is qualified when every garment photo is limited, and for an outfit when any item's photo is measured as dark (that item is named); one dark view among several views of one garment is named without qualifying the next step. The positive sentences no longer assert confidence. **Advisory only:** no rating, score, cap or band changes, and the prompt, the model configuration and the scoring are untouched. **It is not validated on representative real photographs**, and it marks a dark garment on a dark background as readily as an underexposed photo. Details: "Photo evidence and the measured-brightness advisory" in the architecture document.

- **Decision D9 (open since Stage 3B-3) is resolved for advisory handling:** a top verdict may stand on a dark photo, with the advisory. Darkness alone never caps or lowers a rating, a score or a band.
- A prompt-based grounding change (P2) was evaluated again in Stage 3C-3, below, and is closed.

**Stage 3C-3, package G1: garment grounding (2026-12-13; evaluated, NOT SUPPORTED, not released).** The three grounding sentences of `649c032`, unchanged, as candidate `6794ce6` (a local branch, never pushed). A prospective comparison with the released prompt: 120 authorized requests in two stages, on five new synthetic garment cases with three personal-photo conditions, including a control with no clothing in it. Criteria were frozen before any output. Counted cost $0.724153.

- **Grounding improved on this set:** the released prompt used the person's clothing in 13 of 40 responses, the candidate in none.
- **One of 16 mandatory guards failed:** the candidate's ratings still changed with the personal photo in 2 of 20 rating cells, against a limit of 1, without mentioning the clothing. Not mentioning it is therefore not proof that it has no influence.
- **Unexplained inflation persisted:** some ratings rose where no clothing was visible, and two situations moved from Recommended to Highly Recommended.
- **Decision (product owner):** not released, and this wording is not tuned further. The candidate is kept as research evidence. The Stage 3C-2 result (guard T-6) stands unchanged beside it.

**Outstanding in Stage 3 (none scheduled or approved):**

- occasion and formality calibration (P3), including what Excellent should mean;
- style-preference calibration (P4);
- **G2, a proposed research direction only:** reduce the clothing in the personal photo before analysis, instead of instructing the model to ignore it. With no clothing in the photo, the released prompt used none in 20 of 20 control responses. Not designed, approved or scheduled;
- a check of R1's brightness threshold on representative real photographs;
- independent human fashion validation: reviewers outside the project, H1 and H2, and a final validation set that no tuning has used.

**Limits of every evaluation so far.** AI-generated garment images and very few personal photos; few cases, several related; one model; reviews by the product owner or by an AI model, some with AI assistance, and no independent human assessment. The cases used to develop a candidate are development evidence. No result is measured fashion accuracy or represents real users' photographs.

### Stage 4: Advanced AI Architecture

Deferred; conditional future work. Retrieval (RAG), orchestration, fine-tuning or custom models need measurable justification first.

### Stage 5: Personalization

Deferred. Future Style DNA and Shopping Advisor development.

### Terms

| Term | Meaning |
|---|---|
| Stages 1 to 5 | The current plan, above |
| Stage 2.1A, 2.1B, 2.1C | Audit, approved work and final verification within Stage 2.1 |
| H1, H2 | The golden dataset (sourced and human-reviewed), and a measured baseline on it. Deferred, unmet |
| Phases 1 to 4, Milestones 0 to 4 | Earlier product development. Not the same as Stages |
| "Stage" in older changelog entries | Steps of the work they describe. Not the current Stages |

## Released (merged to `main`, which deploys to Production)

| Area | What exists | Merged in |
|---|---|---|
| Decision report | Six ratings with reasons and confidence; score and verdict band calculated by `computeVerdict`; considerations, basis and next step | Foundation (July 2026) |
| Style preferences | Manual styles, colours and occasion preferences, stored in the browser | Foundation |
| Style DNA | Optional AI-generated style profile from one photo, stored in the browser, sent as context for style preference match | Phase 3 (July 2026) |
| Shopping Advisor | Advisory suggestions with Style DNA, validated separately; application-built retailer search links | Phase 4 Shopping Advisor (July 2026) |
| Security and engineering foundation | Characterisation tests and CI, safe structured logging, origin policy and security headers, dependency audit, request trace and versions | PRs #1 to #14 (2026-11-16) |
| Spend protection | Upstash-backed reservation, rate limits, daily and total budgets, fail-closed rules | PR #3 (2026-11-16) |
| Image intake | Browser preparation, server decode and re-encode, metadata removal, camera capture inputs | PRs #4, #15, #18 |
| Garment modes | One garment, several views of one garment, items of one outfit (one to three garment photos) | PR #15 (2026-11-17) |
| Evaluation framework | Mock and replay harness, Evaluation Framework 2.0, synthetic scenario datasets, golden-case plan | PRs #7, #16, #20 |
| Storage resilience | Blocked, full or damaged browser storage no longer breaks a page; error boundaries | PR #19 (2026-11-17) |
| Fashion intelligence (Phase 4 M1 to M4) | Observations, rating evidence, occasion profiles for the 32 occasions, view and outfit reasoning, limits, consistency flags, report sections for each | PR #21 (2026-11-30) |
| End-to-end tests | Playwright suite with a fail-closed API mock layer | PR #22 (2026-11-30) |
| Prompt line endings | Prompt files checked out with LF everywhere | PR #23 (2026-12-01) |
| Browser response validation | Whole-response validation before display, recovery without losing inputs, contained report sections | PR #24 (2026-12-01) |
| UI redesign | Champagne-gold editorial theme, searchable occasion picker, responsive layouts, local hero image | PR #25 (2026-12-02) |
| Saved summaries | Opt-in, local-only short summaries in History, with consent and deletion controls | PR #26 (2026-12-02) |
| Runtime prompt packaging protection | Both runtime system prompts explicitly traced for the server; a post-build check in CI (Node 22 and 24) that the API route trace and the standalone output contain both, byte-identical to source. Preventive: no defect had been found | PR #28 (2026-12-03) |
| Report-level mock provenance (A1) | `X-Verdict-Analysis-Mode` on successful analyses; a fixed "Example result: mock mode. No photo was analysed." notice above the verdict of a mock report; a new report opens at its start with focus on it. Names the server's execution path, not model accuracy | PR #30 (2026-12-04) |
| Saved-summary provenance (A2) | Saved summaries stored as version 2 with the analysis source (`mock`, `openai` or `unknown`), labelled in History and on the dashboard; version-1 summaries read as `unknown`, never classified after the fact. Production deployment of `c84f7f0` verified | PR #32 (2026-12-04) |
| Block-level validity in benchmark and replay (B) | Observations, rating evidence, outfit components, outfit contributions and Shopping Advisor judged per run by the production builders: available, partial, unavailable, not applicable or unmeasurable, with refusal diagnostics; a companion evaluation report; `valid_output_rate` and baselines unchanged. Structural, not accuracy | PR #33 (2026-12-04) |
| Zod 4 security remediation (G) | zod 4.6.7 (patched for GHSA-mrhx-c7xc-m3w5, verifiable provenance); string limits still counted in UTF-16 code units; the audit exception removed; schema fingerprints and validation contracts unchanged | PR #35 (2026-12-05) |
| Deterministic verdict rounding (D) | `computeVerdict` rounds exactly half up with integer arithmetic: 43 weighted rating combinations show 0.1 higher, 2 of them one band higher; weights, thresholds and the no-score case unchanged; saved summaries keep the values they were saved with; no evaluation baseline replaced. Production deployment of `5aa7d0e` verified | PR #36 (2026-12-05) |
| Browser verdict integrity (E) | The browser compares each complete result's score and band with the shared `computeVerdict` and refuses a contradictory one ("Verdict Could Not Be Verified"); `X-Verdict-Scoring-Version: verdict-score/2` on complete results, unsupported versions refused ("Analysis Version Mismatch"); a refused result is never shown or saved, nothing retried. Consistency, not model accuracy or authentication. Production deployment of `35a9d48` verified | PR #37 (2026-12-05) |
| Colour consistency correction (F) | `colour_not_observed` no longer fires on a colour the explanation attributes to the request's stated favourite colours in explicit contexts (contrast, a preference-only statement, "you prefer"); garment-colour claims stay checked; advisory flags only. A bounded word-level heuristic. Production deployment of `5750dbd` verified | PR #38 (2026-12-05) |
| Consent-gated private evaluation (developer tooling) | A `consented_evaluation` source and a private authorization ledger, checked fail-closed at every step; the second-review merge enforces it too. No participant data has been collected | PRs #39, #40 (2026-12-05) |
| Generated garment images in hybrid evaluation (developer tooling) | AI-generated garment images allowed in one named private dataset, never as the personal photo | PR #41 (2026-12-06) |
| Browser evaluation runner (developer tooling) | Runs a list of cases through the real pages and reports technical execution, objective checks and, separately, what a person still has to judge. Mock by default; a live run needs an opt-in and an owner-written authorization | PR #42 (2026-12-07) |
| Verdict guardrail (Stage 3B-1) | `verdict-score/3`: caps when occasion or formality is Poor, or the occasion could not be evaluated | PR #44 (2026-12-09) |
| Accurate summaries and conflict warnings (Stage 3B-2) | A deterministic, advisory summary policy for the considerations and the next step | PR #45 (2026-12-10) |
| Evidence consistency warnings (Stage 3B-4a) | Two advisory warnings: Excellent despite a photo limit; a non-colour rating that cites the personal photo | PR #46 (2026-12-11) |
| Runtime analysis text-budget check | A request whose text exceeds its reserved bound is refused before the model call | PR #47 (2026-12-11) |
| Several-items guidance when observations are refused (Stage 3C-1) | Keeps that one line of advice in one narrow case | PR #48 (2026-12-12) |
| Photo evidence and measured-brightness advisory (R1) | Measures the brightness of each garment photo, states it apart from the verdict and qualifies the next step. Not validated on real photographs | PR #49 (2026-12-13) |

## Implemented, not yet validated with real photographs

These work as built and pass their tests, but nothing yet measures how well the model does them on real photographs.

- **Model accuracy.** No validated figure exists. `memory/BENCHMARK_RESULTS.md` holds a historical, unverified figure from July 2026. The golden dataset (`evaluation/datasets/golden-v1/`) is a plan of 45 cases with no reviewed image; every accuracy figure reads "Unavailable: insufficient human-reviewed ground truth".
- **Analysis-output/4 with a live model.** A three-case smoke test (2026-11-30, four live calls on synthetic images, one per case and prompt version) showed that the contract can be met in each garment mode. It shows possibility, not reliability (`evaluation/LIVE_VALIDATION_PLAN.md`).
- **Multi-image modes, observations, evidence, occasion profiles, consistency flags.** Built and tested with fixtures and mocks; live behaviour seen in the smoke test and in the practical evaluation (Stage 2 above), with four cases in each multi-image mode.
- **Production live path.** The Production deployment's mode and spend-store connection are configured in Vercel and are not verified from the repository; a non-billable check of the live analysis path does not exist. The files inside the deployed Vercel function are not inspected either: PR #28 verifies that both runtime prompts are in the Next.js build output (Windows and Linux builds), not in the deployed function itself.

## Fashion Intelligence and AI Reliability 2.0

The programme that delivered Phase 4, Milestones 0 to 4. Its name is close to that of Stage 3 (Fashion Intelligence 2.0, above), which is the current programme. Every step stays advisory to the verdict: `computeVerdict` remains the only source of the verdict, and each prompt, schema or model change needs its own approval and a new recording.

| Milestone | What | Status |
|---|---|---|
| 0 | Preparation for a first measured baseline: balanced datasets, review rubric, second reviews, Style DNA in the benchmark, dry run | Merged (PR #20). The live run it prepares for is **not approved and has not been run** |
| 1 to 4 | Observations and evidence; occasion intelligence; multi-view and outfit reasoning; limitations, uncertainty and consistency | Merged (PR #21). Validated with fixtures and a three-case smoke test only |
| Next | Measure before expanding: block-level validity in the benchmark, replay of the existing recordings, then a reviewed golden set and an approved live run | B released (PR #33); C historical replay evidence accepted on 2026-12-05 (three matching replays; the original Case C matching-manifest replay is blocked, an explicitly accepted exception); G, D, E and F released (PRs #35 to #38). The reviewed golden set and its live run (H1, H2) are deferred, unmet. Next: Stage 2.1, the human review, then Stage 3 |

What a measured baseline still needs from a person: public-licence images for the 45 planned cases, a review of each, a second review of at least ten, and a separately approved live run.

## Deferred engineering work

Recorded, not scheduled; each needs its own decision. Details in `memory/ENGINEERING_BACKLOG.md`.

- Prompt loaders keep a failed prompt read cached until the server instance restarts (item M); a recovery improvement, no failure observed.

## Known follow-ups (not scheduled)

Behaviour that is deliberate today and worth revisiting. Each needs its own decision; none is changed as a side effect of other work.

- **Consistent photo replacement.** Where a card is one of several garment photos, the current photo stays until its replacement has been prepared and accepted. A card that holds the only photo (the personal photo, the single garment photo, the Style DNA photo) drops its photo as soon as another one is chosen, so a failed replacement leaves the card empty. This has been deliberate since PR #15 and is pinned by `tests/components/GarmentReplacement.test.tsx`. Making every card keep its photo until the replacement is accepted is a UX improvement to schedule; change the tests together with the behaviour.
- **Deleting Style DNA from Settings.** "Clear Style Preferences" on the Settings page removes the manual style preferences only. Style DNA is a separate entry in the browser and is deleted on the Style profile page; the Settings page says so. Whether Settings should also offer to delete Style DNA, or delete both at once, is a product decision that has not been made.
- **Review step and submission read the profile from different places.** The Review step shows the style preferences and Style DNA held in page state; the request re-reads both from browser storage when Analyze is pressed. They differ only if storage changed in another tab in between. Sending exactly what the Review step shows would remove the gap.
- **Occasions without a profile.** The occasion picker recognises 13 events it cannot yet analyse (for example Sangeet, Mehendi, Diwali, Eid, Onam) and says so rather than mapping them to a nearby occasion (`NOT_YET_SUPPORTED` in `lib/constants/occasionSearch.ts`). Adding any of them means a new occasion profile, which changes the prompt version and must fit the one byte of prompt budget left.

## Future product ideas (not designed, not approved)

Ideas only. None has a specification, an approval or code.

- **AI fashion intelligence improvements**: measured improvements to observations and reasoning once a reviewed baseline exists.
- **Style DNA 2.0**: a richer, user-editable profile; how it is stored and what it may contain needs its own privacy review.
- **Shopping Advisor 2.0**: better-targeted suggestions; any live product data, prices or affiliate links would be a new data flow needing its own review.
- Earlier phase ideas kept for the record: wardrobe memory, virtual try-on, user accounts and cloud sync. Each would change the privacy model (today there are no accounts and no persistent server-side profiles, photos or reports).

## Change Log

Record any change to verdict weighting, rating enums, or evaluation dimensions here, with date and benchmark evidence. Shopping Advisor is advisory and does not change the deterministic verdict formula.

- (none until 2026-12-05: v1 verdict formula frozen)
- 2026-12-05, backlog D (released in PR #36, merge `5aa7d0e`): rounding correction only, no change to weights, ratings, thresholds or dimensions. 43 weighted rating combinations whose score was exactly half-way between two tenths and was shown 0.1 too low now show the round-half-up score; for 2 of them the verdict moves up one band (Excellent, Excellent, Good, Good, Fair for occasion, formality, style preference, colour, seasonality: 4.4 Recommended → 4.5 Highly Recommended; Poor, Fair, Poor, Poor, Good: 2.4 Not Recommended → 2.5 Consider Alternatives). Rating values, weights, thresholds, the exclusion of style, the rescaling for Unable to Evaluate and the no-score case are unchanged. Evidence: an exhaustive comparison with an exact reference (all 3,125 weighted and 15,625 six-dimensional combinations); 8 of the 525 recorded complete runs of the evaluation datasets change score only, and no evaluation report, baseline or historical replay changes.
- 2026-12-05, backlog E (released in PR #37, merge `35a9d48`): no change to the formula, weights, ratings, thresholds or dimensions. The browser compares each complete result's score and band with the shared `computeVerdict` and refuses one that differs; the scoring contract after D is named `verdict-score/2`.
