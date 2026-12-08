# Verdict model benchmark

Runs one supported model on the same images, prompts, schemas and deterministic
verdict engine as production, through the production analysis service.

The application supports two models (`lib/services/openai/modelConfig.ts`):
`gpt-6.1-terra` and `gpt-4.1`. A deployment chooses one with `OPENAI_MODEL`; a
benchmark run chooses one with `BENCHMARK_MODEL` and nothing else. To compare
two models, run each on the same manifest and give both summaries to
`evaluateAcceptance()`, for example Terra as the candidate and GPT-4.1 as the
baseline.

A benchmark run calls the analysis service directly. It does not pass through
the API route, so the route's Redis spend guard, rate limits and origin checks
are not part of a run, and its spend is not counted by that guard. The runner's
own spend cap (section 3) is the control that applies.

**By default nothing is sent to OpenAI.** A run is a dry run unless you opt in
explicitly and set a spend cap.

## 1. Prepare data (never real customer photos)

1. Copy `benchmark/cases.example.json` to `benchmark/cases.json` and edit it.
2. Put images under `benchmark/data/` using the relative paths in the manifest.
3. Use only synthetic images, photos you own, images under a licence that allows
   this use, or photos from volunteers who approved this use. Record which in
   each case's `source` field.

`benchmark/data/` and `benchmark/results/` are git-ignored. Do not commit them.

`source` describes how the images of a case were made, and it applies to every
image of the case: there is no source per image. `synthetic` means generated or
rendered images; it does not mean that the files are missing. The dry run lists
each missing file by name, whatever the source.

The example manifest covers every required category: clear photos, lighting,
camera angle, resolution, EXIF rotation, single and multiple garments, blur,
occlusion, difficult colours, ambiguous details, instructions printed on a
garment, product claims on a tag, and an insufficient-input case.

## 2. Dry run (free)

```bash
BENCHMARK_MODEL=gpt-6.1-terra BENCHMARK_RUNS=3 npm run benchmark
```

Validates the manifest and every image, then prints what the dataset is made of
and the amount it would reserve, with each case priced at its own number of images.
Network access is disabled inside the run.

The composition counts **cases and images apart**: cases per garment mode,
personal photo and garment image slots, the cases that send Style DNA, and
whether each garment mode has the ten cases a figure about it needs. A case is
one unit of evidence however many images it has; images decide cost only. The
image counts are slots, the files a case names; the line above them says how
many of those files were found.

The cost printed is the sum of the amounts the runner would reserve, from
bounds in the configuration. It is not a guaranteed maximum of what the
provider bills: the per-image token bound is an assumption that has not been
measured. `evaluation/LIVE_VALIDATION_PLAN.md` gives the calculation.

### Style DNA in a case

A case may carry an invented Style DNA profile, which a live run sends with the
case so that the personalised path and the Shopping Advisor are exercised:

```json
"style_dna": { "source": "synthetic", "persona": "persona-minimal-aesthetic", "profile": { "schema_version": "1.0", "...": "..." } }
```

`source` accepts only `synthetic`. The profile is checked with the production
validator and size limit. Use the personas in
`scripts/evaluation/style-dna-personas.cjs`; never a profile the application
produced from a real person's photo. A recording stores outputs only, never the
profile a case was run with.

For the human-reviewed golden dataset, point the same command at its manifest
and image directory (see `evaluation/HUMAN_REVIEW.md`):

```bash
BENCHMARK_MODEL=gpt-6.1-terra BENCHMARK_RUNS=3 BENCHMARK_CASES=evaluation/datasets/golden-v1/cases.json BENCHMARK_DATA_DIR=benchmark/data/golden-v1 npm run benchmark
```

## 3. Live run (billable; needs separate approval)

Every command states `BENCHMARK_RUNS`. Left out, it is 3 runs per case.

```bash
BENCHMARK_MODEL=gpt-4.1 BENCHMARK_RUNS=3 BENCHMARK_LIVE=I_ACCEPT_OPENAI_CHARGES BENCHMARK_MAX_USD=2 npm run benchmark
```

```bash
BENCHMARK_MODEL=gpt-6.1-terra BENCHMARK_REASONING_EFFORT=low BENCHMARK_RUNS=3 BENCHMARK_LIVE=I_ACCEPT_OPENAI_CHARGES BENCHMARK_MAX_USD=3 npm run benchmark
```

| Variable | Meaning | Default |
|---|---|---|
| `BENCHMARK_MODEL` | `gpt-4.1` or `gpt-6.1-terra` (required) | — |
| `BENCHMARK_REASONING_EFFORT` | Terra only: `none`, `low`, `medium` | model default (`low`) |
| `BENCHMARK_MAX_OUTPUT_TOKENS` | 500–32000 | model default |
| `BENCHMARK_RUNS` | Runs per case, 1–5 | 3 |
| `BENCHMARK_MAX_USD` | Spend cap for this run, at most $10 | required for live |
| `BENCHMARK_LIVE` | Must be exactly `I_ACCEPT_OPENAI_CHARGES` | dry run |
| `BENCHMARK_CASES` / `BENCHMARK_DATA_DIR` | Manifest and image directory | `benchmark/cases.json`, `benchmark/data` |

**Safety rules built into the runner:**
- It refuses live mode in CI, on Vercel or with `NODE_ENV=production`.
- Calls run one at a time, never in parallel.
- It stops before any call whose estimated reservation would take the spend it has counted past `BENCHMARK_MAX_USD`; an unknown outcome is counted at its reservation. This is a check made before each call against the spend this one command has counted, from configured token bounds. It is not a limit at the provider, it is not shared between commands, and it does not fix the number of calls: always set `BENCHMARK_RUNS` explicitly.
- It reads `OPENAI_API_KEY` from the environment or `.env.local` and never prints it.
- It ignores `OPENAI_MODEL`: only `BENCHMARK_MODEL` selects the model of a run, whatever the environment or `.env.local` says.
- A case whose image is missing or rejected is left out, and the run continues with the cases that are ready. Read the dry run first: it must show every case ready and no problem.
- When a call fails (an incomplete or invalid answer), the model's text is not kept. The recording holds the error code and the token counts, and the console shows a content-free warning (the schema paths that failed, or the provider's status and reason). Save the console output of a live run if a failure may need to be understood later.

## 4. Review

Each live run writes three files to `benchmark/results/`:
- `<timestamp>-<model>-<effort>.json`: settings, prompt and schema versions, summary metrics, every run record and, last, the block-level validity summary.
- `<timestamp>-<model>-<effort>.review.csv`: a sheet for human review.
- `<timestamp>-<model>-<effort>.recording.json`: the model outputs, for free replay with `npm run eval:replay` (see `evaluation/README.md`). Outputs for `owned` and `approved_volunteer` photos are withheld.

**Prompt versions.** Each garment mode has its own prompt version. Every entry of the recording carries the `prompt_version` that was sent for that call, and the results file lists the versions of the modes the run used under `prompt_versions`. The top-level `prompt_version` of both files is the single-garment version and names the run as a whole. The entry field is additive metadata: recordings made before it have none and remain valid.

**Replay does not check the entry versions.** It compares only the top-level `prompt_version` with the current single-garment version, and it ignores `prompt_version` on entries: a missing or wrong entry version does not change a replay report. After a run, read the entry version in the recording and `prompt_versions` in the results file by hand, and compare them with the versions pinned in `tests/core/garmentModes.test.ts`.

In the review sheet, a reviewer marks hallucinations against each case's
`key_facts` and confirms or dismisses screening hits.

**Two outcomes that are not a pass.** A material or fibre word in an
observation makes the application refuse the whole observations block, and in
an evidence note that evidence entry: a guard-triggered rejection of required
output. An evidence
entry that names a source the case did not supply (for example
`style_preferences` when only Style DNA was sent) is refused: an
evidence-grounding failure. Both guards are kept strict, and expected-output
assertions are not relaxed for them. `evaluation/LIVE_VALIDATION_PLAN.md`,
"What each outcome means", lists every class.

To score a recording against human-reviewed references (per-dimension agreement,
grounding, confidence calibration, image modes), replay it with a reference set.
Replay is free and repeatable:

```bash
npm run eval:replay -- --manifest <cases.json> --references <references.json> --recording benchmark/results/<file>.recording.json
```

Automated metrics are:
- valid structured output rate;
- incomplete responses;
- verdict band agreement;
- consistency across runs;
- correct abstention and false abstention;
- screening hits for prohibited statements and case-specific forbidden claims;
- verdict-band changes on adversarial cases;
- p50 and p95 latency, token usage, and cost.

`evaluateAcceptance()` in `benchmark/harness.ts` applies the agreed acceptance criteria to a candidate and a baseline summary.

**Block-level validity (backlog B, PR #33).** The valid structured output rate covers the core output only (status and six ratings). Each run record also carries `block_validity`, and the results file ends with a `block_validity` summary: for observations, rating evidence, outfit components, outfit contributions and the Shopping Advisor, how many eligible runs (and distinct cases) were available, partial (rating evidence and contributions only) or unavailable, how many runs the block did not apply to, how many could not be judged and why (abstained, core invalid, request failed, withheld, or `measurement_error` when this tooling itself could not judge them; that never changes the run's outcome or `valid_output_rate`, and if the summary cannot be built the results files are still written, with an explicit `measurement_failed` marker in its place), and the refusal diagnostics, overall and per garment mode. Each block is judged by the production builders the API route uses (`benchmark/blockValidity.ts`). These figures are informational: `summarize()`, `valid_output_rate` and `evaluateAcceptance()` are unchanged and none of them is an acceptance criterion. Definitions, denominators and limits: `evaluation/README.md`, "Block-level validity". A replay reports the same figures for any recording, free.
