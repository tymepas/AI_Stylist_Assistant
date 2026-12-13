# Verdict AI: Know Before You Buy

Verdict AI is a fashion purchase decision-support web app. Upload a photo of yourself and of a garment you are considering, choose the occasion, and Verdict returns a structured decision report: six ratings with their reasons, a verdict calculated from those ratings by a fixed formula, what the assessment rests on, and what it could not see.

- **Live application:** https://verdictai-fawn.vercel.app/
- **Repository:** https://github.com/tymepas/AI_Stylist_Assistant

<p align="center">
  <img src="public/images/verdict-hero.webp" alt="AI-generated editorial portrait used as the homepage hero image" width="320">
</p>

The image above is the homepage hero: an AI-generated editorial portrait, released with the limitations recorded in `specs/design/IMAGE_PROVENANCE.md`. No interface screenshots are committed to the repository; the live application shows the current design.

---

## The problem

Buying clothes online means deciding without trying: is this right for the occasion, does it suit my style, is there a better choice? Most tools either show products or give an opinion. Verdict aims to help with one decision, before you spend money, and to show its reasoning so that you can judge it yourself.

The product's guiding idea: **AI should help people make better decisions, not make decisions for them.** Verdict is decision support, not a guarantee. It does not judge your body, measure fit, predict whether you will be satisfied, or check price, material, brand or durability.

## What it does today

- **Analysis.** One personal photo, one to three garment photos and an occasion. The garment photos are either one garment, several views of one garment, or items of one outfit; you choose which.
- **Searchable occasion picker.** 32 occasions in five groups, with search words (for example "shaadi" finds the wedding occasions). Events without an occasion profile yet, such as Sangeet, Diwali or Eid, are named as not supported rather than mapped to a different occasion.
- **Decision report.** Six ratings (occasion fit, colour harmony, formality, seasonality, style consistency, style preference match), each with a reason, a confidence and the evidence it rests on; the verdict and score; what Verdict observed in each photo; what limited the assessment; occasion context; consistency notes; things to consider.
- **Optional personalization.** Manual style preferences and an optional AI-generated Style DNA profile. Both are optional and affect one dimension, style preference match.
- **Shopping Advisor.** With Style DNA, up to three advisory suggestions for alternatives, with retailer *search* links built by the application. No prices, stock, affiliate links or product data. It never changes the verdict.
- **History.** Opt-in, local-only saved summaries (verdict, score, occasion, garment mode, six rating labels, analysis source and when it was saved). Each card says whether it was a mock example, an OpenAI analysis or of unknown source. Off by default; full reports are never stored.

## How a verdict is reached

The model rates; the application decides.

1. The model rates six dimensions as Excellent, Good, Fair, Poor or Unable to Evaluate, each with a reason and a confidence.
2. The application converts five of them to numbers (Excellent 5, Good 4, Fair 3, Poor 2) and computes a weighted average: occasion 30%, formality 25%, style preference match 20%, colour 15%, seasonality 10%. Style consistency is shown but not weighted. A dimension that could not be evaluated is left out and the remaining weights are rescaled.
3. The score is rounded to one decimal, exactly half up, and mapped to a band: 4.5 and above **Highly Recommended**, 3.5 **Recommended**, 2.5 **Consider Alternatives**, below that **Not Recommended**.
4. The score is then capped (`verdict-score/3`): a Poor occasion or formality rating limits it to 3.4, at best **Consider Alternatives**; both Poor limit it to 2.4, **Not Recommended**; an occasion that could not be evaluated limits it to 3.4. A missing formality rating is not capped. The report says when a cap lowered the score.
5. When nothing weighted could be evaluated, the calculation returns a score of 0 with Consider Alternatives. The report then shows that band with "No score" and a note that there was not enough to go on; the 0 is never displayed as a rating.

The model is told it never decides the verdict, and the code never reads anything but the six ratings to calculate it (`computeVerdict` in `lib/services/analysisService.ts`). Explanations, observations, evidence, confidence and the Shopping Advisor inform the report; none of them can move the verdict. The current contracts are `analysis-output/4` for the model's output and `verdict-score/3` for the calculation (`verdict-score/2`, the calculation without caps, is kept for replaying earlier results).

## Privacy and storage

- **No account.** There is no sign-in, and Verdict keeps no user accounts, profiles, photos or analysis reports on its servers. Requests are processed transiently on the server; operational log events, rate-limit counters keyed by a hashed client address and the AI provider's own processing are described in the privacy specification.
- **Photos.** Prepared in your browser (resized and re-encoded, so camera metadata such as GPS is not uploaded), sent when you press Analyze, re-encoded again on the server, and, in live mode, sent to the AI provider for that one analysis. Verdict does not store them. The provider's own data handling applies.
- **In your browser only:** your style preferences, your Style DNA, and saved summaries if you choose to keep them. You can delete each of them in the app.
- **Spend protection** stores cost counters and rate-limit counters keyed by a hashed client address, never photos or results.

Details: `specs/phase3/11_PRIVACY_AND_SECURITY.md` and `specs/phase3/08_STORAGE_SPECIFICATION.md`.

## Architecture

```
Browser: prepare images → POST /api/analyze
API route: origin check → size limits → server image intake (decode, re-encode, strip metadata)
        → spend reservation (live mode) → one multimodal model call
        → strict validation of the six ratings → verdict calculated by application code
        → separate validation of each advisory block → response
Browser: validate the whole response → decision report → optional local saved summary
```

- One model call per analysis, no automatic retry. The provider is asked for JSON; the application, not the provider, checks it against strict schemas. The model must be on an allowlist (`lib/services/openai/modelConfig.ts`).
- `ANALYSIS_MODE=mock` (the default) returns fixed example results and never calls a model.
- Billable calls are protected by an atomic Redis spend guard with rate limits and daily and total budgets; it fails closed.
- Logs are structured and allowlisted: no images, prompts, model text or request bodies.

Full description: `memory/ARCHITECTURE.md`.

## Reliability and security engineering

- **Structured, validated AI output.** The six ratings are validated strictly; observations, rating evidence, outfit notes and Shopping Advisor suggestions are each validated on their own and marked unavailable when invalid, never repaired with invented values. Text claiming materials, brands, prices, links or instructions makes its block unavailable.
- **Validated twice.** The browser validates the whole response again before showing it, refuses a malformed core without losing the user's inputs, and contains a fault in one report section to that section. It also recalculates the verdict from the ratings with the server's own function and refuses a result that does not match. Valid structure does not make a statement true: no check confirms that an observation or explanation is correct.
- **Honest uncertainty.** Each rating carries a confidence; the report says when the verdict rests on few or uncertain ratings, what limited each photo, and when an explanation names something that was not observed. None of this moves the verdict.
- **Versioned prompts and schemas.** Prompt and output-schema versions are fingerprinted and pinned by tests; a prompt change is visible in review. The worst-case prompt text is held within an 8,000-byte budget by a test, with one byte left.
- **Spend protection.** Each billable call first reserves an estimated cost, calculated from configured token bounds, atomically in Redis, under per-client rate limits, a concurrency cap and daily and total budgets. It settles afterwards to a cost calculated from the usage the provider reports. A missing or invalid store refuses the call. The reservation is not a guaranteed maximum of what the provider bills.
- **Request hardening.** Cross-site state-changing requests are refused before any work; security headers on every route; strict size, format and pixel limits on uploads; images re-encoded on the server.
- **Safe logging.** Allowlisted structured events with a request id; never images, prompts, model text or request bodies.
- **Continuous integration.** Type check, Jest and a production build on Node 22 and 24, Playwright end-to-end tests with a fail-closed API mock layer, and a weekly production dependency audit. The audit's exception list is currently empty, so no advisory is being tolerated by policy. That is not evidence that no vulnerability exists.

## Technology

| Area | Technology |
|---|---|
| Framework | Next.js 15.5 (App Router), React 18.3, TypeScript 5.8 |
| UI | Tailwind CSS 3.4, shadcn/ui and Radix primitives, cmdk, Framer Motion; Inter and Bodoni Moda via `next/font` |
| Validation | Zod 4.6 |
| Images | `sharp` (server), canvas (browser) |
| AI | OpenAI Responses API, called with `fetch` |
| Spend store | Upstash Redis REST API |
| Tests | Jest 30 with Testing Library; Playwright (Chromium) |
| Hosting and CI | Vercel; GitHub Actions |

## Project structure

| Path | Contents |
|---|---|
| `app/` | Pages (homepage, dashboard, profile, analysis, history, settings) and the API route `app/api/[[...path]]/route.js` |
| `components/fashion/` | Report, form, occasion picker, saved-summary and history components |
| `lib/services/` | Verdict calculation, validation, storage services, model client and schemas (`openai/`) |
| `lib/spend/`, `lib/security/`, `lib/observability/`, `lib/images/` | Spend guard, origin policy and headers, safe logger, image preparation and intake |
| `memory/` | Architecture, roadmap, changelog, backlog, output contract and the runtime system prompts |
| `specs/` | Storage, privacy, design and earlier phase specifications |
| `evaluation/`, `benchmark/` | Evaluation framework, datasets and the benchmark runner |
| `browser-eval/` | Browser evaluation runner: drives the real pages and reports what came back |
| `tests/`, `e2e/` | Jest and Playwright suites |

## Running locally

**Prerequisites.** Node.js 22 (CI tests Node 22.x and 24.x) and npm. The repository is installed with npm from `package-lock.json`.

```bash
git clone https://github.com/tymepas/AI_Stylist_Assistant.git
cd AI_Stylist_Assistant
npm ci
```

**Mock mode (recommended for development).** No key and no cost: every analysis returns one of three fixed examples, whatever you upload. Create `.env.local`:

```env
ANALYSIS_MODE=mock
```

Start the development server and open http://localhost:3000:

```bash
npm run dev
```

`npm run dev` sets `NODE_OPTIONS` with POSIX shell syntax. On Windows, where npm runs scripts in `cmd.exe` by default, use `npm run dev:no-reload` instead. Both bind to `0.0.0.0`, so the server is reachable from your local network.

**Live mode** calls a paid model. It needs a supported model, a key and a spend store; without a store, billable calls are refused unless you explicitly opt out for local development. Read "Spending protection" in `memory/ARCHITECTURE.md` first, and give local development its own Upstash database and small budgets.

| Variable | Purpose |
|---|---|
| `ANALYSIS_MODE` | `mock` (default) or `openai` |
| `OPENAI_API_KEY` | Provider key (server-side only) |
| `OPENAI_MODEL` | Must be an allowlisted model: `gpt-4.1` or `gpt-6.1-terra` |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL`, `KV_REST_API_TOKEN`) | Spend-guard store |
| `SPEND_DAILY_LIMIT_USD`, `SPEND_DAILY_WARN_USD`, `SPEND_TOTAL_LIMIT_USD`, `SPEND_MAX_CONCURRENT` | Budget overrides (defaults $1, $0.75, $25, 2) |
| `SPEND_GUARD_ALLOW_UNPROTECTED_DEV` | Local `next dev` only: allows unprotected billable calls when set to the exact opt-in phrase in `lib/spend/spendGuard.ts`. Ignored in production builds |
| `CORS_ORIGINS` | Optional comma-separated list of exact origins allowed to call the API cross-origin |

Never commit `.env.local` or any key.

## Testing

| Command | What it runs |
|---|---|
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Jest unit, component and integration tests (the Redis integration suite runs only where a Redis service is available, as in CI) |
| `npm run test:e2e` | Playwright end-to-end tests against a mock-mode dev server on port 3100, with every API call answered by a test mock |
| `npm run build` | Production build |
| `npm run audit:check` | Production dependency audit with the reviewed exception policy |

No test calls a model or spends money.

## Evaluation

Verdict is developed against evaluations, not against how convincing its reports sound.

- **Mock and replay** (`npm run eval`, `npm run eval:replay`): score recorded or hand-written outputs without calling a model. Synthetic scenario datasets cover all three garment modes.
- **Golden dataset** (`evaluation/datasets/golden-v1/`): a plan for 45 human-reviewed cases. **No case has been reviewed yet**, so no accuracy figure exists, and reports say so rather than showing a number.
- **Benchmark** (`npm run benchmark`): dry run by default; a live run needs an explicit opt-in and a spend cap.
- **Browser evaluation** (`npm run eval:browser`): runs a list of cases through the real pages. A mock run by default, which costs nothing; a live run needs an explicit opt-in and an owner-written authorization.

**Practical evaluation, December 2026.** Thirty live cases were run through the browser runner: 29 complete responses and one abstention. 29 of 30 cases (96.67%) passed every applicable objective check, and all 29 scored verdicts matched an independent calculation. **That is a technical result, not fashion accuracy:** it covers one personal photograph, one preference profile and AI-generated garment images, with one response per case. No independent person has reviewed the advice. Full figures and limits: `memory/ROADMAP.md`, "Stage 2".

`memory/BENCHMARK_RESULTS.md` is a historical, unverified record from July 2026. Its figures are not current and are not an accuracy measure.

See `evaluation/README.md`, `evaluation/HUMAN_REVIEW.md`, `evaluation/LIVE_VALIDATION_PLAN.md`, `benchmark/README.md` and `browser-eval/README.md`.

## Limitations

- **No measured accuracy yet.** Fashion accuracy has not been measured. The product owner has assessed evaluation garments personally, and has checked some model explanations with AI assistance; neither is independent human fashion validation, which has not been done. Live behaviour has been seen in a small smoke test and in the 30-case practical evaluation above, neither of which represents ordinary use or shows how repeatable an answer is.
- **Style DNA and the Shopping Advisor** were outside that evaluation; their quality has not been measured.
- **Photo-dependent.** Lighting, angle, cropping and image quality limit what can be assessed; the report says when they did.
- **Not considered:** price, material quality, brand, durability, comfort and exact fit.
- **Occasions.** 32 occasions are supported; some important events, including several Indian cultural events, are recognised but not yet supported.
- **Mock results.** A mock report shows a fixed notice above the verdict: "Example result: mock mode. No photo was analysed." A saved summary records whether it was a mock example, an OpenAI analysis or of unknown source; summaries saved before this was recorded stay unknown. The source names the server path that ran, not whether the analysis was accurate.
- **Single device.** Profiles and saved summaries live in one browser and are not synced.

## Status

| Stage | Status |
|---|---|
| 1. Engineering Foundation | Complete |
| 2. AI Reliability and Evaluation | Practical technical baseline accepted. Owner-led assessments made; independent human fashion validation outstanding; golden-dataset requirements H1 and H2 deferred, unmet |
| 2.1. Engineering Cleanup and Workspace Consolidation | Complete |
| 3. Fashion Intelligence 2.0 | In progress, in separately approved steps. Six are released (verdict guardrail, accurate summaries, evidence warnings, runtime text check, several-items guidance, photo-evidence advisory). No prompt calibration has been released, and none of this is measured fashion accuracy |
| 4. Advanced AI Architecture; 5. Personalization | Deferred |

Details and later stages: `memory/ROADMAP.md`.

## Documentation

| Document | Contents |
|---|---|
| `memory/ARCHITECTURE.md` | Architecture, verdict calculation, validation, security, spend protection, evaluation |
| `memory/ROADMAP.md` | What is released, what is not yet validated, what is planned |
| `memory/ENGINEERING_BACKLOG.md` | Pending engineering tasks with evidence, priorities and acceptance criteria |
| `memory/CHANGELOG.md` | Changes by pull request |
| `memory/AI_OUTPUT_SCHEMA.md` | The model output contract |
| `specs/phase3/08_STORAGE_SPECIFICATION.md`, `specs/phase3/11_PRIVACY_AND_SECURITY.md` | Browser storage; data flows and security controls |
| `specs/design/DESIGN_SYSTEM.md`, `specs/design/IMAGE_PROVENANCE.md` | Released design system; homepage image provenance |
| `e2e/README.md` | End-to-end test suite |
| `browser-eval/README.md` | Browser evaluation runner |

## Project background

Verdict was started during OpenAI Build Week, where Codex was used as an AI engineering collaborator. The later work in this repository (pull requests #1 to #26: hardening, spend protection, evaluation tooling, the observations and evidence programme, end-to-end tests, the redesign and saved summaries) was prepared with Claude Code; later pull requests are listed in `memory/CHANGELOG.md`. Product and architecture decisions, reviews and merges were made by the maintainer.

## Contributing

Issues and pull requests are welcome. Keep the verdict calculation in application code, keep every AI output advisory to it, and run `npm run typecheck`, `npm test` and `npm run test:e2e` before opening a pull request. Changes to prompts, schemas, models or the verdict formula need their own review (`memory/ARCHITECTURE.md`).

## Contact

**Garvit Mathur**: [GitHub](https://github.com/tymepas) · [LinkedIn](https://www.linkedin.com/in/garvitai/)
