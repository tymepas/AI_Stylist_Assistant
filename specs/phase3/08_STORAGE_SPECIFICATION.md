# Storage Specification

## Document Status

Implemented. This document describes the browser storage of `main` at `57492ea` (2026-12-03) and was checked line by line against the code named in each section. The file keeps its Phase 3 name and path so existing links still work; it now covers every key the application stores, not only the Phase 3 profile. If this document and the code disagree, the code is right.

**Saved summaries, version 2 (A2).** The `verdict_saved_summaries` and versioning sections below describe storage version 2, released in PR #32 (merge `c84f7f0`, 2026-12-04 UTC); the Production deployment of `c84f7f0` was verified. Builds from `c84f7f0` on write version 2.

---

## Storage Architecture Overview

Verdict has no user accounts and keeps no profiles, photos or analysis reports on its servers. What the application deliberately keeps about a person (preferences, Style DNA, saved summaries) is kept in this browser's `localStorage`, under the site's own origin, and only after the person has done something that stores it. Server-side processing of a request is transient; operational log events, spend and rate-limit counters keyed by a hashed client address, and the AI provider's processing are separate and are described in `specs/phase3/11_PRIVACY_AND_SECURITY.md`.

| Key | Holds | Written when | Code |
|---|---|---|---|
| `verdict_style_profile` | Manual style preferences | The user saves preferences on the Style profile page | `lib/services/styleProfileService.ts` |
| `verdict_ai_style_profile` | Style DNA (AI-generated style profile) | A Style DNA generation completes and validates | `lib/services/aiStyleProfileService.ts` |
| `verdict_profile_prompt_dismissed` | `"true"` | The user dismisses the "Build Style DNA" prompt on the analysis page | `app/dashboard/analysis/page.tsx` |
| `verdict_saved_summaries` | Saved analysis summaries | The user saves a summary, or automatic saving is on and a report is shown | `lib/services/savedSummaryService.ts` |
| `verdict_saved_summaries_auto` | `"true"` | The user turns on automatic saving in History | `lib/services/savedSummaryService.ts` |

Each key is independent: writing or deleting one never changes another.

**Not used.** The application code writes no cookie, nothing to `sessionStorage` and nothing to IndexedDB. (`components/ui/sidebar.jsx`, a template component that sets a cookie, is not imported anywhere.) Photos are never stored: they exist in memory from selection until the page lets them go (see "What Is Temporary").

**Access.** `lib/services/browserStorage.ts` wraps `localStorage` so that no read or write ever throws: blocked storage, private browsing modes and a full quota are reported as `null` or `false`, never as an exception that could take a page down. It never logs, because a stored value can be personal. The Style DNA service accesses `localStorage` directly with its own `try`/`catch` and the same effect.

---

## What Is Stored

### `verdict_style_profile`

```
{
  preferredStyles: string[],
  favoriteColors: string[],
  occasionPreferences: string[]
}
```

A JSON string written by `saveProfile()`. On read, a value is used only when it has exactly these three string lists (`toStyleProfile()`); anything else (an older shape, a value another script wrote, a half-written entry) reads as "no saved preferences" and is left in place. `saveProfile()` returns `false` when the browser refuses the write, and the Style profile page then says that the preferences could not be saved on this device. "Clear Style Preferences" on the Settings page removes this key only.

### `verdict_ai_style_profile` (Style DNA)

The complete `AIStyleProfile` returned by `POST /api/generate-profile`, after the server has set `generated_at_utc` and the browser has validated it again with `validateAIStyleProfile()`:

```json
{
  "schema_version": "1.0",
  "generated_at_utc": "<ISO 8601>",
  "status": "complete",
  "coloring": { ... },
  "proportions": { ... },
  "aesthetic_signals": { ... },
  "style_keywords": [ ... ],
  "wardrobe_context": { ... },
  "analysis_notes": { ... }
}
```

- Only a `status: "complete"` profile with `schema_version` `"1.0"` is written. A failed or `unable_to_generate` generation writes nothing and leaves an existing profile in place.
- On read, a value that is not valid JSON, has another `schema_version`, or fails the schema is **deleted** and treated as no profile. The user can then generate a new profile from a photo, but regeneration is not guaranteed to reproduce the deleted profile exactly: a new photo, and the model itself, can give a different result.
- A refused write is caught and reported in the browser console only; the user sees no message. (A UI message would be an improvement; not scheduled.)
- Deleted from the Style profile page ("Delete", then a confirmation dialog). Clearing style preferences does not delete it.
- The full profile is sent with each analysis request as optional context; the server uses only its colouring, aesthetic and proportion fields in the prompt (see `specs/phase3/11_PRIVACY_AND_SECURITY.md`).

Field contents are specified in `specs/phase3/05_STYLE_PROFILE_SCHEMA.md` and enforced by `lib/services/openai/aiStyleProfileSchema.ts`.

### `verdict_profile_prompt_dismissed`

The plain string `"true"`. Never deleted by the application; clearing the browser's site data removes it.

### `verdict_saved_summaries` (saved summaries, PR #26; version 2, A2)

A versioned document. Every write uses version 2:

```json
{
  "version": 2,
  "summaries": [
    {
      "id": "<random local identifier>",
      "savedAt": "<ISO 8601>",
      "occasion": "<one of the 32 canonical occasion labels>",
      "garmentMode": "single | same_garment_views | outfit_items",
      "verdict": "Highly Recommended | Recommended | Consider Alternatives | Not Recommended",
      "score": 3.8,
      "ratings": {
        "occasion": "<rating>", "color": "<rating>", "formality": "<rating>",
        "seasonality": "<rating>", "style": "<rating>", "style_preference_match": "<rating>"
      },
      "analysisMode": "mock | openai | unknown"
    }
  ]
}
```

Version 1 (PR #26) is the same entry without `analysisMode`: exactly the first seven fields.

| Field | Rule (enforced on write and on read by a strict Zod schema) |
|---|---|
| `id` | Matches `^[A-Za-z0-9-]{8,64}$`. See "The local summary identifier" |
| `savedAt` | ISO 8601 date-time: when the summary was saved, not when the analysis ran |
| `occasion` | Exactly one of the canonical labels in `lib/constants/options.ts` |
| `garmentMode` | One of the three garment modes |
| `verdict` | The band calculated by the application, exactly as the report showed it |
| `score` | The calculated score from 0 to 5, or `null` when the report showed no score (no weighted dimension could be rated). See "No-score summaries" below |
| `ratings` | The six rating labels (`Excellent`, `Good`, `Fair`, `Poor`, `Unable to Evaluate`), keyed by dimension |
| `analysisMode` | Version 2 only, required. Exactly `mock`, `openai` or `unknown`: the execution mode the server reported for the report (`X-Verdict-Analysis-Mode`, validated in the browser; see `memory/ARCHITECTURE.md`, "Analysis provenance"), or `unknown` when it was missing or not exactly a known value. Never inferred from report text, the verdict, the deployment or the date. It names the server path that ran, not whether the analysis was accurate |

**No-score summaries.** When none of the five weighted dimensions could be rated, `computeVerdict` returns Consider Alternatives with an internal score of 0, and the report shows no score. That 0 is never persisted: `buildSavedSummary()` stores `"score": null` whenever the evidence level is `insufficient`, so a legitimate no-score summary reads `"verdict": "Consider Alternatives", "score": null`. A stored `0` would be a real calculated score of 0, which the rating scale (Poor = 2) cannot produce.

**Scores saved before the rounding correction (backlog D, released in PR #36).** A summary records the decision the application made when it was saved. The correction changes the result of 43 rating combinations (each by +0.1, two of them by one band), but a stored summary is never recalculated, relabelled or migrated: an old `4.4` Recommended stays `4.4` Recommended. Newly calculated reports are saved with their corrected result. There is no scoring-version field and no storage version change.

**Refused results are never saved (backlog E, pending review).** A complete result the browser refuses because its verdict does not match its ratings, or because its scoring version is unsupported, never reaches the report, so no summary is offered or saved automatically. Stored summaries are records of earlier decisions and are never re-verified against the current calculation; the scoring version (`X-Verdict-Scoring-Version`) is not stored.

No other field is accepted (`.strict()`), so a summary can hold nothing beyond this list. Every value comes from a fixed vocabulary or is generated by the application; no model-written text can reach this key. Never stored: photos or image data, object URLs, the request, prompts, the full response, rating explanations, confidence, observations, evidence, outfit notes, Style DNA, style preferences, Shopping Advisor text. **A saved summary is not a saved report**: the report itself is shown once and not kept.

Behaviour:

- **Cap and order.** At most 30 summaries (`MAX_SAVED_SUMMARIES`), newest first by `savedAt`. Saving a 31st drops the oldest.
- **Duplicates.** Saving an id that is already stored is a no-op (`duplicate`). On read, a second entry with an id already seen is skipped.
- **Manual saving.** A complete report offers "Save summary" for that one decision. After saving, "Remove summary" deletes it again.
- **Automatic saving.** Off by default. When on, each complete report is saved once when it is shown (React StrictMode's double effect is absorbed by the duplicate rule). See `verdict_saved_summaries_auto`.
- **Deletion.** History deletes one summary or all of them, each after a confirmation dialog. "Delete all" removes the key entirely, including any unreadable data under it, and leaves automatic saving as it is.
- **What is never saved.** A failed request, a response that fails browser validation, and an `unable_to_analyze` result produce no report, so no summary. A result whose occasion is not a canonical label, or whose garment mode is unknown, is not saved rather than saved with a made-up value (the save panel is then not shown at all).
- **Analysis source.** Manual and automatic saving store the same `analysisMode`, the one that belongs to that report. Mock results can be saved like any other; History and dashboard cards label them "Mock example" ("No photo was analysed."), `openai` summaries "OpenAI analysis", and `unknown` ones "Analysis source unknown" ("The original execution mode is unavailable."). Saving the same id again is a no-op, so a stored source is never changed by a second save.
- **Version 1 compatibility (lazy migration).** A version-1 document is still read with its own strict seven-field schema. Each valid entry is returned with `analysisMode: "unknown"` and every other value exactly as stored: id, `savedAt`, occasion, garment mode, verdict, score (including `null`) and ratings. Nothing is recalculated or reclassified. **Reading writes nothing**: opening History, the dashboard or Settings, or turning automatic saving on or off, leaves the stored text as it was. The document is written as version 2 only by an explicit change, a save or a single deletion, which writes every valid entry it read, legacy ones marked `unknown`. A version-2 entry without `analysisMode`, or with any other value or field, is invalid; it is not taken for a legacy entry. Only the value coming from a report is normalised (`buildSavedSummary()` turns a missing or unexpected mode into `unknown` before saving); a stored entry, and a summary passed to `saveSummary()`, is validated strictly and refused if its value is not exactly one of the three.
- **Entries skipped on read (policy unchanged from version 1).** An entry that fails validation, or repeats an id already read (the first in document order is kept), is skipped and counted. The next save or single deletion writes back only the entries that were read as valid, capped at 30, newest first, so skipped entries are not kept from then on. "Delete all" removes the key.
- **Several tabs.** `localStorage` offers no transactions. Each save or deletion reads the document and writes it whole, so two tabs changing summaries at the same moment can overwrite each other's change (the later write wins). The same holds between tabs running different builds: each change re-reads the stored document, so an older build refuses a version-2 document it finds, but nothing makes a read and the following write one transaction. Open pages do not refresh when another tab changes summaries.

Damaged, blocked and full storage (`readSavedSummaries()`, `saveSummary()`):

| Situation | What happens |
|---|---|
| Storage blocked (reading throws) | Status `storage_unavailable`. History says the browser does not allow saving; nothing is written, and the test for this condition only reads |
| Stored value is not JSON, or is not a `{ version, summaries }` document | Status `unreadable`. Nothing is shown and **nothing is saved over it**; History offers "Clear unreadable data" behind a confirmation |
| Version-1 document | Read as described above; every entry `unknown`; nothing written until the user saves or deletes a summary |
| Document of an unsupported version (any other than 1 or 2, for example written by a newer build) | Treated as `unreadable`, as above. Ordinary saves and individual deletions are refused when the stored document has an unsupported version. Explicit user-confirmed clearing remains available. Concurrent-tab writes are not transactionally protected |
| Version-2 document opened by an older build (version 1 only) | The older build treats it as an unsupported version: `unreadable`, nothing shown, its saves and single deletions refused, the stored text unchanged. Only its "Clear unreadable data", after a confirmation, removes it. An older build cannot display version-2 summaries |
| Single entries that fail validation | Skipped and counted; History says how many could not be read. The rest are shown |
| Quota full on write | `saveSummary()` returns `storage_failed`; the panel says the summary could not be saved. Nothing partial is written |

### `verdict_saved_summaries_auto`

The string `"true"` while automatic saving is on. Turning it off removes the key. **Turning it off keeps every existing summary**; they are deleted separately in History. If the browser refuses the change, History says so and the setting stays as it was.

---

## The local summary identifier

Every saved summary has an `id`. It is created by `createSummaryId()` in `lib/services/savedSummaryService.ts`: `crypto.randomUUID()` where the browser provides it, otherwise a time-based value followed by a random string.

- **When.** One id is created each time a complete report is displayed (`app/dashboard/analysis/page.tsx`). It is stored only if that report's summary is saved, by the user or by automatic saving.
- **What it is for.**
  1. Duplicate protection: one report can be saved only once.
  2. Deletion of a specific summary: "Remove summary" on the report and "Delete" in History remove the entry with that id.
  3. List keys: React uses it as the key of each History and dashboard card.
- **What it is not.** It is random and is not derived from the user, the device, the photos, the request or the response. It is never sent anywhere: saved summaries are never part of a request, there is no account, server copy, sync, analytics or telemetry. It is not linked to `verdict_style_profile` or `verdict_ai_style_profile`. It is not an account identifier or a tracking identifier.
- **Lifetime.** It is removed with its summary (individual delete, Delete all, or clearing the browser's site data).
- **User-facing copy.** Earlier copy left the identifier out (product decision, 2026-12-03). With version 2 (A2, product owner's direction of 2026-12-04), every disclosure that lists what a summary keeps, in the Save Summary panel, History and Settings, names all stored fields, the analysis source and "a random ID" included.

---

## What Is Temporary (Not Stored)

| Data | Lifetime | Where |
|---|---|---|
| Selected and prepared photos | Page memory until removed, replaced, the form is reset or the page is left; preview object URLs are revoked when no longer shown | Browser memory only (`lib/images/prepareImageForUpload.ts` writes no storage) |
| Uploaded photos on the server | The request: decoded and re-encoded in memory, no temporary file | Server memory (`lib/images/normalizeImage.ts`) |
| The analysis report | Until the user leaves or resets the page | React state; only a summary may be saved |
| Raw model responses | The request | Server memory; never stored, never logged |
| Loading and error states | Component state | Not persisted |

---

## Style DNA Lifecycle

### Creation
1. The user chooses a photo on the Style profile page; it is prepared in the browser.
2. The browser sends it to `POST /api/generate-profile`.
3. The server validates and re-encodes the image, reserves spend (live mode), calls the model, validates the response and sets `generated_at_utc`.
4. The browser validates the returned profile again and writes it to `verdict_ai_style_profile`.

### Reading
- On the Style profile, analysis and dashboard pages: `aiStyleProfileService.getProfile()`.
- Blocked storage reads as no profile. A corrupt, wrong-version or invalid value is deleted and reads as no profile.

### Regeneration
A new successful generation overwrites the stored value (`localStorage.setItem` is synchronous: the write completes or it does not). A failed generation leaves the old value in place.

### Deletion
"Delete" on the Style profile page, then confirmation, calls `clearProfile()` (`localStorage.removeItem`).

---

## Versioning

### Style DNA (`schema_version`)

| Version | Changes |
|---|---|
| 1.0 | Initial Phase 3 schema |

Increment when a required field is added, a field's type changes, or allowed values change so that old values become invalid. Do not increment for optional fields with defaults or for wording changes. A stored profile of another version is deleted on read.

### Saved summaries (`version`)

| Version | Changes |
|---|---|
| 1 | Initial schema (PR #26). Still read; never written |
| 2 | Adds the required `analysisMode` field (A2, PR #32, released 2026-12-04). Written by every save and deletion |

Version 1 is read through its own strict schema and converted in memory, with `analysisMode: "unknown"` and every other value unchanged; it is stored as version 2 only by the user's next save or single deletion (see "Version 1 compatibility" above). A stored document of any other version is unreadable, never overwritten and never migrated automatically; the user clears it explicitly. A future version must again add an explicit, tested migration rather than reinterpret old data, and any added field needs its own review.

---

## Limits of Browser Storage

- `localStorage` is readable by any script running on the site's origin; the application adds no encryption. A cross-site scripting flaw would expose it.
- Data stays on one browser profile on one device. There is no sync and no server copy of these keys, so deleting them in the browser is the whole deletion, and nothing can be recovered if the user clears site data.
- Deleting removes the key; the browser's own on-disk handling of deleted data is outside the application's control.

---

## Future Compatibility (not designed, not approved)

Earlier Phase 3 plans described cloud persistence, accounts, a wardrobe key and profile history. None is designed or approved. Any of them would move user data off the device and needs its own privacy review before any storage contract here changes.
