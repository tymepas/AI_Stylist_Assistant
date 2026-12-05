# Privacy and Security Specification

## Document Status

Implemented. This document describes `main` at `57492ea` (2026-12-03) and was checked against the code it names. It keeps its Phase 3 name and path so existing links still work.

It is a technical description of how the application handles data, written so that user-facing wording can be checked against it. **It is not a privacy policy and not a legal or compliance assessment.** Where it depends on a third party (the hosting platform, the model provider, the Redis provider), it says only what the application controls and marks the rest as not verified here.

---

## Core Privacy Stance

> Never state a privacy guarantee the backend cannot enforce. Re-verify privacy language against the actual backend before every release. — `memory/MEMORY.md`

- **Guest mode only.** There is no account, sign-in, user database or cross-device sync.
- **Optional personalization.** Style preferences and Style DNA are optional. An analysis works without them; they affect one dimension, style preference match.
- **Local by default.** What Verdict deliberately keeps about a person (preferences, Style DNA, saved summaries) is kept in that person's browser (`specs/phase3/08_STORAGE_SPECIFICATION.md`). There are no persistent server-side accounts, profiles, photos or analysis reports; transient server processing, operational logs, pseudonymous rate-limit identifiers and the AI provider's processing are described below.
- **Explicit consent for saved summaries.** Nothing about an analysis is kept unless the user saves a summary or turns on automatic saving.

---

## Data Flows

Five kinds of data handling, kept apart on purpose.

### 1. Retained locally, in the browser

| Data | Key | Kept until | User control |
|---|---|---|---|
| Manual style preferences | `verdict_style_profile` | Cleared, or site data cleared | Style profile page; "Clear Style Preferences" in Settings |
| Style DNA (structured profile, no image) | `verdict_ai_style_profile` | Deleted, regenerated, or site data cleared | Style profile page, "Delete" with confirmation |
| Profile prompt dismissed | `verdict_profile_prompt_dismissed` | Site data cleared | None (a minor UI preference) |
| Saved summaries (verdict, score, occasion, garment mode, six rating labels, saved time, random local id, and with version 2 (A2, PR #32) the analysis source: `mock`, `openai` or `unknown`) | `verdict_saved_summaries` | Deleted, or site data cleared; at most 30 | History: delete one or all, with confirmation |
| Automatic saving on | `verdict_saved_summaries_auto` | Turned off, or site data cleared | History toggle, off by default |

The random local id of a saved summary identifies that summary on this device only; it is never sent anywhere and is not an account or tracking identifier (`specs/phase3/08_STORAGE_SPECIFICATION.md`, "The local summary identifier").

**Saved summaries are not saved reports.** The full report (explanations, observations, evidence, Shopping Advisor) is shown once and not kept anywhere. Photos are never stored in the browser: they exist in page memory only, and `lib/images/prepareImageForUpload.ts` writes no storage of any kind.

### 2. Processed transiently by the application

Only when the user presses Analyze (or Build Style DNA) are photos and context sent to the application's API route.

- **Photos.** Prepared in the browser first (decoded, oriented, resized to a 1,536 px long edge, re-encoded as JPEG), so the original file and its EXIF/GPS metadata never leave the device. The server validates and re-encodes each image again in memory with `sharp` and drops all metadata (`lib/images/normalizeImage.ts`); no temporary file is written and `sharp`'s cache is off. Only the re-encoded JPEG is used afterwards.
- **Duplicate check.** The server hashes each garment upload (SHA-256, in memory) to refuse the same file twice. The hashes are not stored or logged.
- **Text fields.** The occasion (refused unless it is one of the 32 canonical labels), the style preferences (at most 2,048 bytes) and the Style DNA JSON (at most 8,192 bytes), size-checked before parsing.
- **Lifetime.** The request. The application writes no database record, file or cache of the images, the text fields or the result. What does outlive the request is covered in sections 3 and 4: the AI provider's processing, operational log events and the spend and rate-limit counters.
- **Mock mode.** Uploads are still validated and re-encoded, but nothing is sent to a model provider and the result is one of three fixed examples.

### 3. Transmitted to the AI provider (live mode only)

When `ANALYSIS_MODE=openai`, one request per analysis goes to the OpenAI Responses API (`lib/services/openai/responsesClient.ts`):

- the system prompt (`memory/SYSTEM_PROMPT.md`) and a user message with the garment mode, the occasion and its profile line, the style preferences, and these Style DNA fields if present: skin tone depth and undertone, hair colour, whether contrast is high, style keywords, current outfit formality and proportion notes. The rest of the stored Style DNA is not sent to the provider;
- the personal photo and one to three garment photos, as re-encoded JPEGs at `detail: "high"`.

Style DNA generation sends the one profile photo with `memory/STYLE_PROFILE_SYSTEM_PROMPT.md`.

Requests set `store: false`, which asks the provider not to keep the response for later retrieval through its API. **The provider's own retention, abuse monitoring and data-use terms still apply and are not verified by this document.** User-facing text must not claim more than: Verdict does not store the photo; the provider processes it for that analysis under its terms.

### 4. Used for operational controls

- **Spend guard (live mode, `lib/spend/`).** Upstash Redis holds, per environment namespace (`verdict:<environment>:spend:*`): daily and cumulative spend counters in micro-dollars, short-lived reservation leases, and per-client rate-limit counters. A client is identified by an HMAC-SHA256 of its IP address (first 32 hex characters), keyed with the store's token, never by the raw address. Outside Vercel every client counts as `local`. Day counters expire after three days; rate-window counters after their window. **No photo, text, rating or result is sent to Redis.**
- **Request id.** Each API request gets a random id. It is returned to the client in the `X-Request-Id` response header and included in that request's operational log events, so it is kept for as long as those logs are retained by the hosting platform. Authorized operators can use it to locate that request's log events, for example when a user quotes it in a problem report, subject to the logging access and retention available at the time; those events hold only the allowlisted fields listed below. Verdict keeps no dedicated request-history database and offers no user-facing feature or API endpoint that retrieves anything by request id.
- **Logs.** `lib/observability/safeLogger.ts` writes one JSON object per event from a fixed allowlist of fields (request id, endpoint, operation, model, prompt and schema versions, outcome, durations, token counts and cost, error categories, HTTP status, schema issue paths). Unknown fields are dropped and secret-like strings redacted; `debug` events are suppressed in production. Never logged: images, prompts, model output text, request bodies, error messages, stack traces, style preferences or Style DNA. Where the hosting platform keeps these logs, and for how long, is set outside the repository and not verified here.
- **Browser console.** The Style DNA storage service writes warnings to the user's own browser console when a stored profile is unreadable; that never leaves the device.

### 5. Deliberately preserved in developer benchmark recordings

The benchmark (`benchmark/`) and evaluation (`evaluation/`) tools run on a developer's machine, never in the deployed application:

- Benchmark images, manifests, results and recordings live in git-ignored folders (`benchmark/data/`, `benchmark/results/`) and are never committed.
- A recording stores model output text only for cases whose source is `synthetic` or `public_license`. For `owned` and `approved_volunteer` photos the output is withheld, because it describes a real person.
- The one exception is a private `consented_evaluation` dataset (backlog H1-A3, developer tooling only): output is kept only when a git-ignored authorization ledger, verified by the dataset keeper, authorizes retention for that case at that moment, and every such artifact (images, ledger, consent records, recordings, references, reports) stays in git-ignored folders. Git-ignore is commit hygiene, not access control: the keeper restricts those folders to their own account on an encrypted disk, keeps them out of synced storage and protects any backup (evaluation/HUMAN_REVIEW.md). Nothing in the deployed application changes, and no user upload can become a consented evaluation case.
- Committed evaluation data holds only synthetic cases, templates and hand-written mock outputs: no photograph.
- A billable benchmark run needs an explicit opt-in and a spend cap (`benchmark/README.md`).

---

## User Consent

| Action | What the user is told, and when |
|---|---|
| Analysis | Settings says that photos stay on the device until Analyze is pressed and are then sent to Verdict and to the AI provider for that one analysis, and that preferences and Style DNA are sent as context; the homepage says photos are used for one analysis and are not kept. There is no separate consent step: pressing Analyze sends the request |
| Style DNA generation | Before generating: "Your photo is sent to our AI for analysis only when you press Build Style DNA, and is not stored on our servers." |
| Saved summaries | Off by default. Saving one report is an explicit "Save summary" press; automatic saving is an explicit toggle in History, which states what a summary keeps and never keeps |

Wording that must stay accurate: "not stored on our servers" (true of Verdict; the provider processes the photo); "not kept" (by Verdict). Wording that must not be used: "never stored anywhere", "no data ever leaves your device", "completely private", "encrypted" (local storage is not encrypted by the application), "GDPR compliant" or any compliance claim without a legal review.

---

## Deletion

| Data | How | Effect |
|---|---|---|
| Style DNA | Style profile page, Delete, confirm | Key removed from this browser |
| Style preferences | Settings, Clear Style Preferences | Key removed; Style DNA untouched |
| One saved summary | Report "Remove summary", or History Delete with confirmation | Entry removed from the list |
| All saved summaries | History, Delete all, confirm | Key removed, including unreadable data; automatic saving unchanged |
| Automatic saving | History toggle off | Flag removed; existing summaries kept until deleted |
| Everything | Clearing the browser's site data | All keys removed |

The application keeps no user profile, photo or report on a server, so the deletions above are complete for the data they name. Deletion is local to one browser on one device. Operational log events and the spend and rate-limit counters are not tied to an account and cannot be deleted from within the app; counters expire as described under "Data Flows", section 4, and log retention is set by the hosting platform. Provider-side retention of a request that was already sent is outside the application's control.

---

## Security Controls

- **Origin policy** (`lib/security/originPolicy.ts`). A state-changing request from another site is refused with 403 before validation, spend or any model call. CORS is granted only to origins listed exactly in `CORS_ORIGINS`; no wildcard, no credentials.
- **Security headers** (`lib/security/securityHeaders.js`, applied to every route): `X-Frame-Options: DENY`; a CSP of `frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`; `nosniff`; `strict-origin-when-cross-origin`; a Permissions-Policy that allows the camera on the site's own origin only. `X-Powered-By` is off. HSTS comes from Vercel.
- **Input limits.** Request bodies above 4.5 MB are refused before reading; images must be JPEG, PNG or WEBP by content, 512 px to 8,192 px per side and at most 16 megapixels; occasions must be canonical; text fields are size-capped.
- **Output validation.** The server validates the model's core output strictly and each advisory block on its own; unsupported claims (materials, brands, prices, links, instructions) make their block unavailable. The browser validates the whole response again before display (`lib/services/analysisResponseValidation.ts`).
- **Spend protection.** Worst-case cost is reserved atomically before each billable call, with per-client rate limits, a global concurrency cap and daily and total budgets. A missing or invalid store fails closed (503, no model call) in every production build and, unless explicitly opted out, in local development.
- **Secrets.** `OPENAI_API_KEY` and the Upstash credentials are server-side environment variables, never sent to the browser and never logged. A model setting that looks like a key is redacted in logs.
- **Errors.** Provider errors are mapped to fixed user messages; stack traces and raw provider messages never reach the client.
- **Dependencies.** A production dependency audit runs on every pull request, push to `main` and weekly. One accepted, time-limited exception exists (zod GHSA-mrhx-c7xc-m3w5, until 2027-02-14); it is not a resolved vulnerability (`memory/ENGINEERING_BACKLOG.md`, item G).

---

## Current Limitations

- **Browser storage is not encrypted** by the application and is readable by any script on the site's origin; a cross-site scripting flaw would expose it. The CSP does not yet restrict script, style, image or connection sources.
- **Provider and platform retention are not verified here.** This includes the model provider's handling of images, and the hosting platform's log retention.
- **Requests without an `Origin` header** (scripts, curl) are not stopped by the origin policy; rate limits and the spend guard are what limit them.
- **Analysis provenance is not attestation.** A mock report shows a fixed notice since PR #30 (A1), driven by a server header that names the execution path, not the accuracy of an analysis. Since A2 (PR #32, 2026-12-04), a saved summary stores that source; summaries saved before it stay "unknown". Saved summaries live in the browser and are not tamper-proof: anyone or any script with access to this origin's storage could change them (`memory/ENGINEERING_BACKLOG.md`, item A).
- **Shared devices.** Anyone using the same browser profile can see saved summaries and profiles.

---

## Privacy Review Gate (before each release that changes data handling)

1. Re-check the model provider's current API data-retention terms and adjust user-facing wording.
2. Confirm that no new log field carries request content (`tests/logging/` covers the logger).
3. Confirm that browser storage holds nothing beyond `specs/phase3/08_STORAGE_SPECIFICATION.md`.
4. Have a non-engineer read every privacy statement shown in the UI against this document.
