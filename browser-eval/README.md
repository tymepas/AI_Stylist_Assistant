# Browser evaluation runner

Runs a list of analysis cases through Verdict in a real browser, one after the other, the way a person would: it adds the photos, picks the garment mode, the occasion and the preferences, presses Analyze once, and records what came back and what the page showed. At the end it writes one consolidated report.

It exists so that nobody has to submit twenty or thirty cases by hand. A person's time goes into reading the results.

**What it shows, and what it does not.** It shows that the browser workflow ran, that each answer is valid and internally consistent, and what the answer was. It does not show that a rating or an explanation is good fashion advice: every case is marked *pending human review*, and the runner never writes a human judgment or uses a model's answer as a reference. It is practical product validation, not the human-reviewed benchmark (`evaluation/`, `benchmark/`), which it neither replaces nor changes.

## The two kinds of run

| | Mock run (the default) | Live run |
| --- | --- | --- |
| What answers | The application's mock mode: canned example results, chosen at random. No image is analysed. | The application at the target you name, with its real model. |
| Cost | None. | Billable. |
| Server | The runner starts its own dev server on its own port with `ANALYSIS_MODE=mock` and an empty `OPENAI_API_KEY`, and opens nothing else. | None is started. The browser opens the target in your authorization file. |
| Images | Person photos must be `synthetic`. | Whatever your authorization covers. |
| Needs | Nothing. | `--mode live`, `--live I_ACCEPT_OPENAI_CHARGES` and `--authorization <file>`, all three. |
| Evidence about AI quality | **None.** | For the cases run, once a person has reviewed them. |

There is no option that points a mock run at another server, and no environment variable is read from your shell: a run is decided by the flags on its own command line.

## Commands

Every command is `node scripts/evaluation/browser-eval.cjs` followed by flags, from the repository root. (`npm run eval:browser` is the same command without flags.) It is never started by `npm test`, `npm run test:e2e`, the build, CI or a deployment.

| Flag | Meaning | Default |
| --- | --- | --- |
| `--manifest <file>` | The cases to run. | `browser-eval/fixtures/manifest.mock.json` |
| `--asset-root <dir>` | Replaces the manifest's `assetRoot`. | the manifest's value |
| `--preflight` | Check everything and print the plan. Opens no browser, starts no server, sends nothing. | off |
| `--mode mock\|live` | Which kind of run. | `mock` |
| `--live I_ACCEPT_OPENAI_CHARGES` | The opt-in for a live run. Refused without `--mode live`. | none |
| `--authorization <file>` | The owner's authorization for a live run. | none |
| `--model-for-estimate <model>` | Preflight only, before an authorization exists: the model to estimate with. | none |
| `--output <dir>` | Mock only: an existing directory for results. A live run takes it from the authorization. | `browser-eval/results/` |
| `--port <n>` | Mock only: the port of the runner's own server. | `3210` |
| `--server-logs` | Mock only: show the dev server's output. | off |

### The demonstration (free)

```powershell
node scripts/evaluation/browser-eval.cjs
```

Three cases with synthetic drawings: one garment, two views of a garment, three items of an outfit. About a minute. Stop your own `npm run dev` first: two dev servers in one project folder share `.next` and break each other (the runner checks port 3000 and refuses, as the end-to-end tests do).

Because the application's mock service picks one of three canned answers at random, a case may come back as *unable to analyze*. That is a valid outcome and is reported as *abstained*.

### Check a batch without sending anything

```powershell
node scripts/evaluation/browser-eval.cjs --preflight --mode live --manifest <manifest> --model-for-estimate gpt-6.1-terra
```

Prints the number of cases and image files, the two digests an authorization must contain (`manifest_sha256`, `image_set_sha256`), the reservation estimate, and every problem found. With `--authorization <file>` added it also checks the authorization and ends with `status: READY` or `status: REFUSED`. The image files are read from disk to check and hash them; nothing leaves the machine.

### A live batch (billable)

```powershell
node scripts/evaluation/browser-eval.cjs --mode live --live I_ACCEPT_OPENAI_CHARGES --manifest <manifest> --authorization <authorization>
```

Run the preflight first and read it. Do not run this without the owner's approval for that batch.

## The manifest

One JSON file per batch. `fixtures/manifest.mock.json` is the demonstration; `fixtures/manifest.pilot.example.json` is a template for a real batch. Keep a real manifest out of Git: `browser-eval/local/` is git-ignored, or keep it outside the repository.

```json
{
  "format": "verdict-browser-eval-manifest/1",
  "batch": "browser-pilot-v1",
  "assetRoot": "C:\\path\\to\\the\\image\\folder",
  "defaults": {
    "stylePreferences": ["Classic"],
    "favoriteColors": ["Navy", "Black", "Beige"],
    "source": { "person": "owner", "garments": "ai_generated" }
  },
  "cases": [
    {
      "id": "browser-pilot-001",
      "person": "people/g01-photo.jpg",
      "garments": ["garments_generated/g01-blazer-front.png"],
      "mode": "single",
      "occasion": "Corporate Interview",
      "comparisonGroup": "pilot-g01",
      "expectedBehavior": ["Recognize the uploaded navy blazer"]
    }
  ]
}
```

| Field | Rule |
| --- | --- |
| `assetRoot` | A directory, absolute or relative to the manifest file. Every image path is below it. |
| `id` | Unique. Lower-case letters, digits, `-`, `_`. |
| `person`, `garments` | Paths relative to `assetRoot`, `.jpg`, `.jpeg`, `.png` or `.webp`. No `..`, no absolute path. |
| `mode` | `single` (exactly one garment image), `same_garment_views` or `outfit_items` (two or three). |
| `occasion` | Exactly one of the occasions the application offers (`lib/constants/options.ts`). |
| `stylePreferences`, `favoriteColors` | Only labels the application offers. On the case, or inherited from `defaults`. |
| `styleDna` | Only `false`. The runner confirms that no Style DNA is stored before it submits. |
| `comparisonGroup` | Cases with the same group are shown side by side in the report. |
| `expectedBehavior` | What a reviewer should look for. Shown in the report; never scored. |
| `acceptedVerdictBands` | Optional. Bands a person accepted for the case beforehand. The report says whether the result is within them. |
| `reviewNotes` | Free text for the reviewer. |
| `source` | Where the images come from: `person` is `synthetic`, `owner` or `consented_participant`; `garments` is `synthetic`, `ai_generated` or `photographed`. On the case, or in `defaults`. A live run processes only `synthetic` and `owner` person photos: `consented_participant` can be stated truthfully, and is then refused. |

Nothing is guessed or replaced. A label the application does not offer, a wrong number of images for the mode, a repeated id, a missing file, a file whose content is not the format its name says, or a path that leaves the asset root refuses the whole batch before anything is opened. Cases run in the order they are written.

**Adding cases.** Add entries to `cases` and put the images under the asset root. The runner does not change.

## The authorization of a live batch

A live batch needs a small JSON file written by the product owner (template: `fixtures/authorization.example.json`, which authorizes nothing as it stands). It is local and private: keep it next to the private manifest.

| Field | Meaning |
| --- | --- |
| `batch` | The manifest's `batch`. |
| `manifest_sha256`, `image_set_sha256` | Copied from the preflight. If the manifest or any image changes afterwards, the authorization no longer matches and the batch is refused. |
| `target_url` | The origin the browser opens, for example `https://example.com`. No path. It must use `https`; plain `http` is accepted only for this machine (`localhost`, `127.0.0.1`, `[::1]`). It may be the production site: naming it here is what authorizes it as the target. |
| `approved_case_ids` | Exactly the manifest's case ids, in order. |
| `max_usd` | The highest reservation estimate you accept for the whole batch, at most 5. The runner refuses the batch if its estimate is above this. It is not a limit on actual spending (see "Spending"). |
| `model_for_estimate` | The model the target is configured with (`gpt-6.1-terra` or `gpt-4.1`). Used for the estimate only. |
| `spend_guard_confirmed` | `true`: you confirm that the target's spend guard is configured and active. |
| `processing.external_ai_processing` | `true`: these images may be sent to the model provider through the application. |
| `processing.output_retention` | `true`: the results and screenshots may be kept in `output_dir`. |
| `processing.person_sources` | Exactly `["owner"]`. The pilot is owner-only: a live run processes the product owner's own photograph and no other person's, and no value here can widen that. |
| `output_dir` | An existing directory, absolute. Results go to `<output_dir>/live/<run id>/`. Inside the repository only `benchmark/results/` and `benchmark/data/` are accepted; anywhere outside it is accepted. Choose a folder that only your own account can read; the runner does not set permissions. An encrypted volume is optional. |
| `expires_on` | The last day (UTC) the authorization may be used. |
| `pace_seconds` | Optional. Seconds to wait between cases. The application allows six analyses per ten minutes per address, so a batch of more than six cases needs about 110. |

What it is and is not:

- It is the owner's statement for one exact batch. The runner checks that the statement is complete, matches the files and has not expired. It cannot check that permission was really given, and it never writes this file.
- It is separate from the consented-evaluation ledger (`evaluation/authorizationCore.cjs`), which governs `consented_evaluation` benchmark cases and is unchanged. The runner does not read that ledger, and a browser batch produces no benchmark recording.
- Another person's photograph is not supported. A case whose person source is `consented_participant` is refused in a live run, and an authorization that lists anything but `owner` is not valid. Supporting it would be a separate, reviewed change.
- It is checked twice: when the batch is planned, and again immediately before every case submits. The second check reads the manifest, the image files and the authorization file again and uses the current date, so an authorization that expired, was edited or was removed while the batch was running stops it before the next request.

## Spending

- **Default.** A mock run has no path to a model provider unless several separate checks all fail. It opens only `localhost` on the runner's own port; there is no flag or variable that names another server. Playwright starts that server itself, never reusing a running one, with `ANALYSIS_MODE=mock` and an empty `OPENAI_API_KEY` in the server's process environment, which a `.env` file cannot override. In mock mode the route returns a canned result without building a model request, and with an empty key the model client refuses before any network call. Before each case the runner reads the loaded configuration and refuses to run if the server is not exactly that. After each response it reads `X-Verdict-Analysis-Mode` and stops the batch if it is not `mock`.
- **Where a live run may be started.** A live run is refused when the runner itself runs in CI, on Vercel or with `NODE_ENV=production`. That is about the machine the runner runs on, not about the target: the target of a live run is whatever origin the authorization names, and the production site is a valid one.
- **What `max_usd` is.** Before a live batch starts, the runner adds up, for every case, the amount the application's own spend guard would reserve for one analysis with that many images (`estimateMaxCostMicroUsd`, from configured token bounds), and refuses the batch if the sum is above `max_usd`. It checks an estimate: the same whole-batch comparison is made when the batch is planned and repeated in the authorization check before each case. It never adds up what was actually spent. It is not a limit on the server or at the provider, and the bounds are configuration, not measurements.
- **What limits spend on the server.** The target's own spend guard and rate limits (`lib/spend/`), unchanged. The runner cannot inspect them; `spend_guard_confirmed` is the owner's confirmation.
- **Number of requests.** One case sends one analysis request. A second `POST /api/analyze` in the same case is aborted inside the browser before it is sent, and the batch stops. Cases run one at a time. Nothing is retried, and a request that got no answer is counted as sent.
- **Cost of a run.** The API response carries no model, token or cost information, so the report states them as unavailable and shows the reservation estimate, labelled as an estimate. It is not a bill and not a guaranteed maximum: the per-image token bound it rests on is an assumption that has not been measured. Read the actual spend in the provider's dashboard.

A batch stops, and later cases are not run, when: the request count of a case is not one; a response's `X-Verdict-Analysis-Mode` is not the expected one (`mock` in a mock run, `openai` in a live run; missing or anything else counts as wrong); the answer is HTTP 429 or 503 (the spend guard or a rate limit) or any other HTTP error; the application's validation refuses the answer (including a verdict that is not what `computeVerdict` gives for its ratings); a submitted request gets no answer; or a case cannot be recorded.

A live batch also stops after any failed step of the browser workflow, an authorization that no longer holds, any failed technical check and any failed integrity check. That includes a valid result whose optional blocks came back unavailable or partial: the pilot stops there so the finding is looked at before more is spent. A mock demonstration goes on past those, so its report shows every case.

Stopping does not rest on one mechanism (`batch.ts`):

1. A case starts only if every earlier case left a record on disk and, in a live batch, each of those records is clean. A missing record counts against starting, so a case that could not be recorded stops the batch even if nothing else was written.
2. A stop file, `stop.json`, is written when a case calls for a stop.
3. A flag in the running process is set before either file is written.
4. In a live run Playwright itself schedules nothing after the first failed test.

A case that is refused opens no browser and sends nothing.

## What a run writes

Everything goes into one new directory, `<output>/<mock|live>/<run id>/`. A run id is the UTC time plus a random suffix, so no run overwrites another.

| File | Content |
| --- | --- |
| `report.html` | The readable report. Open it in a browser; print it to PDF from there. |
| `results.json` | The same content, machine-readable, with every case's validated result. |
| `results.csv` | One row per case. |
| `cases/<nn>-<id>.json` | One record per executed case, written as the case ends, so a stopped run keeps what it did. |
| `screenshots/<nn>-<id>.png` | The result area of each case. |
| `run.json`, `stop.json` | What was planned; why the batch stopped, if it did. |

The report keeps three kinds of finding apart:

- **A. Technical execution**: did the browser workflow run (uploads accepted, inputs confirmed, one request, a response, the page showing the verdict, score and six ratings it received).
- **B. Objective checks**: is the answer valid and complete, decided by the application's own `checkAnalysisResponse` (schema, rating values, the verdict against `computeVerdict`), plus whether the blocks the case needs came back (observations for every image, evidence, per-item notes for an outfit, the selected occasion).
- **C. Fashion quality**: left for a person, with the case's `expectedBehavior` as a checklist.

A block that is unavailable is reported as unavailable, never as empty. A case in a comparison group is shown next to the others of its group with differences highlighted; a difference is not a failure.

## Privacy

- A person photo that is not `synthetic` is refused in a mock run before any image file is opened.
- The bytes that are uploaded are the bytes that were verified. Every image is hashed when the batch is checked. When its case begins, each file is read into memory once, the SHA-256 of that buffer is compared with the checked digest, and the buffer itself is handed to the browser; the file is not read from disk again. A file that changed since the check is not uploaded: the case fails at `load_verified_images` with nothing uploaded, and a live batch stops. The page receives generic file names (`person.jpg`, `garment-1.png`), never the file's own name or path.
- Each case runs in a new browser context, which is closed when the case ends. No trace, video, HAR or browser profile is recorded, and there are no automatic failure screenshots.
- A screenshot is of the result element only, never the page. Before capturing, the runner checks that the element contains no image or embedded element, no object-URL background, and none of the batch's file names or folders; if it does, no screenshot is taken and the reason is recorded. The page's sticky header and sidebar are hidden for the capture so they cannot cover the result.
- The console shows case ids, fixed codes and counts. No response text and no image path is printed. In a live run a failure is recorded as a step name and an error class only.
- A live run's results contain the model's descriptions of the photos and the image file names. Keep the output directory private. `browser-eval/results/` and `browser-eval/local/` are git-ignored; nothing under them belongs in Git or in a CI artifact.

## How it is put together

```
playwright.browser-eval.config.ts    its own Playwright configuration
scripts/evaluation/browser-eval.cjs  flags to settings; starts Playwright with that configuration
browser-eval/
  plan.ts            decides what a command will do, before anything starts
  manifest.ts        the manifest and the image checks
  authorization.ts   the owner's authorization of a live batch
  checks.ts          objective checks on one case
  batch.ts           when a case may start and when a batch stops
  report.ts          records, summary, comparison, CSV and HTML
  run.browser-eval.ts  the browser workflow, one test per case
  support/           run files, global setup and teardown
  fixtures/          the demonstration manifest and two templates
tests/browser-eval/  unit tests of everything above except the browser workflow
```

It reuses the end-to-end tests' journey helpers (`e2e/support/journey.ts`) for every step of the form, their multipart parser and their global setup, and the application's own validation, scoring, provenance and cost-estimate code. It adds no dependency.

## Known limitations

- Chromium, desktop viewport, one run per case.
- The mock demonstration says nothing about the model, and its canned answers do not depend on the images.
- The revision of a deployed target is not visible to the browser and is reported as unavailable.
- Style DNA cases are not supported yet (`styleDna` must be `false`).
- The rating shown on each rating card is read from the page's structure (the card's heading and its "Rating" label), because the cards have no dedicated accessible name for it. A change to that markup shows up as a failed `page_shows_the_six_received_ratings` check, not as a wrong result.
