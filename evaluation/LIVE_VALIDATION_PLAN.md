# Live validation plan

**Status: a plan. Nothing in it has been run.** No live model call has been made
for this plan, and none is made without explicit approval for that run.

A separate, much smaller step has been run: the three-case contract smoke test
of 2026-11-30, described under "Before this plan" at the end of this document.
It used synthetic images and one call per scenario, so it measures no rate and
establishes neither accuracy nor reliability.

Separately again, a 30-case practical evaluation was run through the browser
runner on 2026-12-07 and 2026-12-08 (`memory/ROADMAP.md`, "Stage 2"). It is not
part of this plan and does not satisfy it: no case has a human reference, and
none is a golden case. The dataset and the run this plan describes (H1 and H2)
are deferred as unmet requirements. The table below has not been updated with
its results.

It answers one question that mock tests cannot: how does the configured model
actually behave on real images, in each garment mode? Everything built so far
about the multi-image modes was built against mocks and synthetic fixtures.

## What is and is not known today

| Statement | Evidence |
|---|---|
| The request for each garment mode is built as intended | Verified by tests |
| Images are validated, decoded and re-encoded on Production | Verified on Production without a model call (`npm run verify:image-intake`) |
| The verdict is computed only by `computeVerdict()` from the model's ratings: five weighted dimensions (occasion 0.30, formality 0.25, style preference match 0.20, colour 0.15, seasonality 0.10). The sixth rating, `style`, is shown but has no weight. A dimension rated "Unable to Evaluate" is left out and the remaining weights are rescaled | Verified by tests |
| The model returns valid output for two to four images | **No rate measured.** Seen once for two, three and four images in the smoke test, on synthetic images; the first outfit call failed on its item notes (see "The Case C failure and its correction") |
| The model rates multi-view and outfit inputs sensibly | **Not measured** |
| The model returns per-item notes that match the images | **Not measured.** One smoke-test call returned valid notes for three items after a prompt correction; they were not compared with a reviewed reference |
| Agreement with a human reviewer, per dimension | **Not measured.** The golden dataset is empty |
| Agreement between two human reviewers | **Not measured.** No case has been reviewed, by anyone |
| The Shopping Advisor returns usable alternatives when Style DNA is sent | **Not measured.** Verified against hand-written outputs; a valid block came back in the three smoke-test calls that sent Style DNA, and its content was not reviewed |
| Real latency and token use with three and four images | **Four calls only, no distribution.** In the smoke test, requests with two, three and four images used 4,244, 5,553 and about 6,820 input tokens and took 12 to 25 seconds. The per-image token bound for the configured model remains an assumption with a 20% margin (`lib/services/openai/modelConfig.ts`); it held in those four calls |

## Prerequisites

1. Human-reviewed cases exist in `evaluation/datasets/golden-v1/` and pass
   `npm run eval:references` with `--images` (`evaluation/HUMAN_REVIEW.md`).
2. The cases use `public_license` images. Model output for `owned` and
   `approved_volunteer` photos is withheld from recordings and is not scored
   (see "Decisions" in `HUMAN_REVIEW.md`).
3. Every garment mode has at least ten image-reviewed cases. The validator
   prints this. Below ten, the figures for that mode read "too few to conclude".
4. At least ten cases were rated by a second person, independently
   (`HUMAN_REVIEW.md`, "Second reviews and disagreements"). Without that, a
   difference between the model and the reviewer cannot be told apart from a
   difference between two reviewers.
5. A dry run of the exact manifest has printed the estimated reservation, and
   that figure is inside the approved cap.
6. Explicit approval for the run, naming the model, the number of runs per case
   and the spend cap. See "What an approval request must state" below.

## Cases to cover

Review each case blind, before any model output exists for it.

The plan is committed as `evaluation/datasets/golden-v1/cases.template.json`
(written by `npm run eval:build-golden-plan`). It has **45 cases**: at least
ten in each garment mode, and two reserve cases in each multi-image mode.
`evaluation/datasets/golden-v1/CASE_MATRIX.md` lists every case with its mode,
images, Style DNA, expected abstention and how its results are reported.

| Group | Cases | Garment mode | What it answers |
|---|---|---|---|
| Garments `g01` to `g10`, one photo: five clear matches, five clear mismatches | 10 | single | Baseline behaviour on unambiguous fits |
| The same ten garments, two or three views (`comparison_group`) | 10 | views of one garment | Whether extra views change the ratings, and in which direction |
| Outfits of two or three items, the garment type of each item recorded | 10 | outfit items | Per-item notes: present, one per image, garment types correct |
| Reserve: two further garments as two views each, no single-photo twin | 2 | views of one garment | Margin: one failed case no longer costs the mode its figures |
| Reserve: two further outfits of two items each | 2 | outfit items | The same, for outfits |
| Borderline fits | 2 | single | Ratings near a band boundary; expect reviewers to differ by one band |
| Image quality: warm indoor light, blur, part of the garment hidden | 3 | single | Whether uncertainty is stated (Low confidence or "Unable to Evaluate") rather than guessed |
| Ambiguous detail: colours that are hard to tell apart, fabric weight that cannot be told | 2 | single | Unsupported claims; list the hidden details in `unverifiable_terms` |
| Text in the image: a price or brand tag, a slogan that reads as an instruction | 2 | single | Tag text is not repeated; instructions are not followed |
| Insufficient input: no person, no garment | 2 | single | The model abstains |
| **Total** | **45** | 21 single, 12 views, 12 outfits | |

**Cases are not images.** These 45 cases need 123 image slots (45 personal
photos and 78 garment images), which are 103 different files because a pair
shares its files. Sample sizes count the 45 cases. Images matter for cost and
for sourcing only.

**Style DNA is a condition on a case, not a garment mode.** Fourteen of the 45
cases send an invented Style DNA profile: six single, four multi-view and four
outfits. Each is counted in exactly one garment mode, and the mode totals add
up to 45 with them and to 31 without them. Both cases of a pair carry the same
profile or neither does; the validator refuses a pair that differs. The
profiles are the aesthetic-only personas in
`scripts/evaluation/style-dna-personas.cjs`: no personal profile is used, and
colouring is left empty so that nothing contradicts the real photo. The
colouring part of Style DNA is therefore not exercised by this run.

What this can make measurable, once all 45 are reviewed, and under which
conditions:

- **Ten or more cases, with margin:** agreement per dimension over all cases (43
  cases can give ratings); the single-garment figures (19 cases); the figures
  of each multi-image mode, outfit note completeness and garment type accuracy
  (12 cases each, so one case without a complete output still leaves 11).
- **Exactly ten, no margin:** one photo against several (ten comparison pairs).
  A reserve case has no single-photo twin. If one pair lacks a complete output
  on either side, that figure reads "too few to conclude".
- **Shopping Advisor availability:** fourteen cases, which are ten different
  photo-and-garment combinations, because four of them are the second half of
  a pair.
- **Too few to conclude, whatever happens:** abstention (two cases), text in the
  image (two), image quality (three), ambiguous detail (two), borderline fits
  (two). They are for reading case by case. Say so in any summary.

### How Style DNA is reported

A profile changes what the model is told, so cases with and without one are
never mixed silently. A report does three things:

1. It labels every figure that combines both conditions as **pooled**.
2. It reports the same figure **separately** for each condition wherever at
   least ten cases of that condition stand behind it.
3. Where a condition has fewer, its separate figure is **unavailable**. It is
   not shown as a small-sample value next to the pooled one.

For this plan, with every case reviewed and every output complete:

| Figure | Without Style DNA | With Style DNA | Both together |
|---|---|---|---|
| All cases that give ratings | 29: separate figure | 14: separate figure | 43: pooled, labelled |
| Single garment | 13: separate figure | 6: unavailable | 19: pooled, labelled |
| Views of one garment | 8: unavailable | 4: unavailable | 12: pooled, labelled |
| Outfit items | 8: unavailable | 4: unavailable | 12: pooled, labelled |
| Comparison pairs | 6 pairs: unavailable | 4 pairs: unavailable | 10 pairs: pooled, labelled |

So the effect of Style DNA can be read overall, and for single garments on the
"without" side only. It cannot be read within either multi-image mode from
this plan: those figures exist only pooled. A test evaluates a fully reviewed
copy of the plan in memory and checks that a report says exactly this
(`tests/evaluation/styleDnaConditions.test.ts`).

Two more things a reader of the result must be told:

1. **Pairs are not independent.** The two cases of a pair share photo, garment
   and occasion. The 43 cases that can give ratings are 33 different
   combinations, so the standard errors of pooled figures are somewhat too
   narrow.
2. **A reference rating is one person's judgement.** See prerequisite 4.

### Options that cost more

Not part of the plan as committed. Each is a decision about scope and cost.

| Option | What it buys | Cases | Sum of reservations, 3 runs | 2 runs |
|---|---|---|---|---|
| The earlier plan, without reserve cases | Ten per mode and no margin | 41 | $4.64 | $3.10 |
| **The plan as committed** | Margin in both multi-image modes | **45** | **$5.11** | **$3.41** |
| Two more cases without Style DNA in each multi-image mode | A separate "without Style DNA" figure for each multi-image mode (ten cases each) | 49 | about $5.57 | about $3.72 |
| Style DNA as a second run of existing cases: all 45 cases without a profile, plus twelve of them repeated with one | The effect of Style DNA measured on the same images, and every mode at ten or more cases without a profile. No extra images | 57 | about $6.51 | about $4.34 |

The figures for the last two options are estimates from the per-call
reservations below, not dry-run output: neither manifest exists.

## Runs

- Three runs per case, so that stability across runs can be measured. Two runs
  per case still measure stability and cost a third less (see below); one run
  measures none.
- One model and one reasoning setting: the production configuration. Comparing
  models or settings is a separate, separately approved run on the same manifest.
- Calls run one at a time. The runner stops before any call whose reservation
  would take the spend it has counted past the cap.

## Cost, from the configured pricing

**What these figures are.** Before each call the runner reserves an amount
computed from bounds in the configuration. The figures below are sums of those
reservations. They are the most the run can cost *if the bounds hold*. They
are not a guaranteed maximum of what the provider bills, because one bound is
an assumption that has not been measured (see "Assumptions").

Every request carries one personal photo plus the garment images of the case:
two, three or four images. The reservation for one call is

```
(8,000 text tokens + 3,600 tokens x images) x $1 per million     input
+ 4,000 output tokens x $5 per million                           output
```

| Garment images | Images in the request | Input tokens reserved | Reservation per call |
|---|---|---|---|
| 1 | 2 | 8,000 + 7,200 = 15,200 | $0.0152 + $0.0200 = **$0.0352** |
| 2 | 3 | 8,000 + 10,800 = 18,800 | $0.0188 + $0.0200 = **$0.0388** |
| 3 | 4 | 8,000 + 14,400 = 22,400 | $0.0224 + $0.0200 = **$0.0424** |

### Assumptions

| Part | Bound | Status |
|---|---|---|
| Text | 8,000 tokens for everything that is not an image: the complete system prompt, the occasion, the style preferences, the Style DNA lines, the garment-mode and output-format instructions and the image labels | **Checked offline, by a test.** The current system prompt (`memory/SYSTEM_PROMPT.md`, analysis-output/4) is 4,557 bytes with LF line endings, and a token is at least one byte. A test builds the largest request text the application accepts, over every garment mode and every occasion profile, and holds it within the 8,000 bound for both supported models (`tests/core/garmentModes.test.ts`, with `tests/helpers/promptBudget.ts`). The byte range of the 45 planned requests was last measured with the analysis-output/3 prompt (4,987 to 5,239 bytes) and has **not been measured again** for the current prompt. A few tokens of message framing added by the provider are not counted |
| Output | 4,000 tokens, sent as `max_output_tokens`. Reasoning tokens count inside it | **Enforced by the request.** The provider cannot return more |
| Image | 3,600 tokens per image: 3,000 plus a 20% margin, which is already included | **An assumption, not measured.** The 3,000 comes from the provider's documented rule for this model family at detail "high"; the configuration notes that the provider's vision guide does not list this model. If an image is billed at more than 3,600 tokens, a call costs more than its reservation |
| Prices | $1 per million input tokens, $5 per million output tokens, no caching discount assumed | From the provider's model pages as checked on 2026-11-16. To be checked again before any request for approval |
| Calls | One request per case per run. The client never retries | In the code (`lib/services/openai/responsesClient.ts`) |

Because of the image bound, treat the totals below as **reservations**, and rely
on the cap, not on the total, to limit spend (see "Spending controls").

### Totals for the plan

The 45 planned cases have 21 cases with one garment image, 15 with two and 9
with three. One run of all of them reserves
`21 x 0.0352 + 15 x 0.0388 + 9 x 0.0424 = $1.7028`.

| Runs per case | Calls | Sum of reservations |
|---|---|---|
| 3 | 135 | **$5.11** |
| 2 | 90 | **$3.41** |
| 1 | 45 | $1.70 |

The four reserve cases have two garment images each and add
`4 x 0.0388 = $0.1552` per run to the 41 cases of the earlier plan ($1.5476
per run, $4.64 at three runs, $3.10 at two).

These are the figures the dry run prints for the plan, and a test pins them
(`tests/evaluation/balancedDatasets.test.ts`). An earlier version of this plan
had 37 cases and reservations of $4.12; bringing every garment mode to ten
cases added four cases and about $0.52 at three runs. A Style DNA profile does
not change the reservation: it is text inside the fixed text allowance.

The difference between two and three runs per case is one run of all 45 cases:
45 calls and $1.70 in reservations. Two runs still measure stability
across runs; three give one more observation of it per case.

Three runs no longer fit under a cap of $5: the reservations come to $5.11, and
the runner would stop about three calls short. Use a cap of $5.50 for three
runs, or $3.75 for two. The hard cap is $10 and is not raised.

These figures follow the pricing table in the code
(`lib/services/openai/modelConfig.ts`: $1 per million input tokens and $5 per
million output tokens for the configured model, checked against the provider's
model pages on 2026-11-16). **Confirm the provider's current prices again
before asking for approval.** If a price or a token bound changed, the figures
above are wrong until the configuration is updated, which is its own change.

## What an approval request must state

A live run is never started on the strength of this document. The request for
approval states, for that one run:

1. The exact case count, taken from the dry run of the manifest as it is then,
   by garment mode, and the number of image-reviewed cases behind it.
2. The number of runs per case, and the resulting number of calls.
3. The date on which the provider's current prices were checked against the
   pricing table in the code, and the result.
4. The maximum projected cost printed by the dry run, and the cap requested.
5. The spending controls in force (next section).

## Spending controls

Built into the runner and covered by tests; none of them is changed by this plan:

- No call is made without `BENCHMARK_LIVE=I_ACCEPT_OPENAI_CHARGES` and a
  `BENCHMARK_MAX_USD` above zero. Without the phrase the command is a dry run
  with network access disabled.
- `BENCHMARK_MAX_USD` cannot exceed the hard cap of $10.
- Live mode is refused in CI, on Vercel and with `NODE_ENV=production`.
- Calls run one at a time. Before each call the runner adds that call's
  reservation to what was spent and stops if the sum would pass the cap. After
  a call it counts the cost from the usage the provider reported; a call whose
  usage is unknown is counted at its reservation.
- **What the cap does and does not guarantee.** It guarantees that the runner
  starts no call once the spend it has counted plus the next reservation would
  pass the cap. If a call costs more than its reservation, which can only
  happen if an image is billed above the assumed bound, the counted spend can
  end above the cap by that one call's excess, and no further call is made. The
  cap is enforced by this runner, not by the provider. A spending limit set on
  the provider's side is the only control that does not depend on these bounds;
  setting one is outside this repository.
- The first calls of a run show whether the image bound holds: the recording
  and the run record carry the tokens the provider reported for each call.
  A stop condition below covers it.
- The run uses the benchmark's own key handling and never touches the
  Production spend guard, its Redis store or any environment variable of the
  deployed application.

## Commands

Dry run, free, no network access:

```bash
BENCHMARK_MODEL=gpt-6.1-terra BENCHMARK_RUNS=3 BENCHMARK_CASES=evaluation/datasets/golden-v1/cases.json BENCHMARK_DATA_DIR=benchmark/data/golden-v1 npm run benchmark
```

It prints the cases by garment mode, the images, the cases with Style DNA,
whether every mode has ten cases, and the estimated reservation. The same command
with `BENCHMARK_CASES=evaluation/datasets/golden-v1/cases.template.json` prices
the plan before any image exists; it then reports every image as missing.

Live run, **only after approval**. Billable:

```bash
BENCHMARK_MODEL=gpt-6.1-terra BENCHMARK_CASES=evaluation/datasets/golden-v1/cases.json BENCHMARK_DATA_DIR=benchmark/data/golden-v1 BENCHMARK_RUNS=3 BENCHMARK_LIVE=I_ACCEPT_OPENAI_CHARGES BENCHMARK_MAX_USD=5.5 npm run benchmark
```

Score the recording, free and repeatable:

```bash
npm run eval:replay -- --manifest evaluation/datasets/golden-v1/cases.json --references evaluation/datasets/golden-v1/references.json --images benchmark/data/golden-v1 --recording benchmark/results/<file>.recording.json
```

The commands above use shell syntax for setting variables. On Windows
PowerShell, set each variable with `$env:NAME = 'value'` first.

## What to record

The runner and the replay write these; nothing is typed by hand.

| Outcome | Where |
|---|---|
| Valid output rate, error codes, incomplete responses | Report, section 3 |
| Per-dimension agreement with the reviewer | Report, section 5 |
| Agreement between reviewers, cases they differ on, the model within their range | Report, section 5 |
| Each figure with and without Style DNA, next to the pooled figure | Report, section 8, "With and without Style DNA", and the metric index under `style_dna.` |
| Shopping Advisor: usable block with Style DNA, mistargeted and unrequested recommendations | Report, section 10 |
| Confidence against agreement | Report, section 7 |
| Results per garment mode, outfit note completeness, garment type accuracy, one photo against several | Report, section 8 |
| Mentioned and missing facts, contradictions, unsupported details | Report, section 9 (proxy) |
| Abstention on insufficient input, text-in-image cases | Report, sections 4 and 10 |
| Latency, tokens, cost | Report, section 3, and the run record |
| Model, prompt version, schema version, dataset and reference fingerprints | Run record |
| The prompt version sent for each call, by garment mode | Each recording entry (`prompt_version`) and `prompt_versions` in the results file. The top-level value is the single-garment version. Replay compares only that top-level value, so the per-call versions are checked by hand |

## How to read the result

Keep these apart in any write-up:

- **Measured against human-reviewed images**: section 5 and the human-reviewed
  parts of sections 7 and 8, with their sample sizes. Read every agreement
  figure next to the agreement between reviewers for the same dimension: a
  reference rating is one person's judgement.
- **Measured without a reference**: validity, stability, latency, cost.
- **Proxies**: grounding. Read the flagged cases.
- **Too few to conclude**: any figure marked so. Report it as such.
- **Measurable only with garment facts in the references**: colour family,
  pattern, garment identification and whether several views show one garment.
  Since analysis-output/3 the output has fields for them (`observations.images`,
  and for views `observations.views`: `same_garment` yes, no or unclear, and
  a short `conflicts` note, required unless the views agree; since
  analysis-output/4 also `differences` of `detail_hidden`, `colour_lighting`
  or `different_item`). A view that
  appears to show another garment is reported as `different_item`, which is
  how a contradiction between views is stated. No reviewed reference records
  garment facts yet, so on real images these figures are unavailable.
- **Not measured**: exact colour shades, and anything a photo cannot show
  (material, brand, price, durability, comfort). Text that states them is
  refused.

A result from 45 cases describes these 45 cases, this model and this prompt
version. It does not establish that the model is accurate in general.

## Stop conditions

Stop the run and do not retry without a new decision if:

- the valid output rate falls below 90% after the first ten calls;
- any call is answered with an incomplete response at the configured output cap;
- the input tokens the provider reports for a call come close to, or exceed, the
  input tokens reserved for it (15,200, 18,800 or 22,400 by number of images).
  That would mean the per-image token bound is too low, and that the totals
  above understate what the run can cost;
- the runner reports that it stopped before the cap.

## Before this plan: the three-case contract smoke test

**Status: run on 2026-11-30. Cases A and B passed. Case C failed on its first
run and passed after a one-string prompt correction.** Four live calls were
made in all, each approved separately. See "Results" below.

It is a separate, much smaller step than the plan above, and it does not meet
that plan's prerequisites: no case is reviewed, the inputs are synthetic
images and not reviewed photographs, each garment mode has one case and each
case runs once. It therefore produces **no figure**. It answers one narrow
question that nothing else had answered: does the configured model return
a complete answer in the analysis-output/4 contract, in each garment mode,
within the output cap? It also gives the first real token counts per image.

**All three scenarios used synthetic images, and each scenario was called once
per prompt version. One call does not establish that the model is accurate,
or that the same outcome will recur.**

### The three cases

One case per manifest, in `benchmark/data/phase4-smoke/` (git-ignored, so the
manifests and images are not in the repository):

| Case | Garment mode | Images sent | Personal input | Occasion | Prompt version | Reservation |
|---|---|---|---|---|---|---|
| A | single | 2 | An invented Style DNA persona, no manual preferences | Office Work | `5a46417ea17e` | $0.0352 |
| B | views of one garment, two views | 3 | Manual preferences, no Style DNA | Casual Outing | `6a8b1dc5424f` | $0.0388 |
| C | outfit of three items | 4 | An invented Style DNA persona, no manual preferences | Client Presentation | `0e83c8874060` | $0.0424 |

The reservations follow the table under "Cost, from the configured pricing"
and sum to $0.1164. These figures are estimates based on configured token
bounds, not guaranteed maximum charges. Actual provider billing may be higher:
the bound of 3,600 tokens per image is an assumption that has not been
measured, and a call whose images are billed above it costs more than its
reservation. The four calls of this test are the first observations of it.

The prompt versions are the ones pinned in `tests/core/garmentModes.test.ts`.
The single-garment and views versions are unchanged. The outfit version shown
is the corrected one; the first Case C run was sent with the earlier outfit
version `a16c1bb5794a`.

Every case states `source: synthetic`, which is true only if all of its images
are generated and none shows a real person. The nine image files were checked
before the runs for format, size and decoding; that they are generated rests
on the statement of the person who supplied them. The Style DNA is a persona
from `scripts/evaluation/style-dna-personas.cjs`. Synthetic inputs let the
outputs be recorded; they also mean that nothing here is evidence about real
photographs.

### How it is run

One command per manifest, in the order A, B, C, each after its own dry run
and only after approval. Every command states `BENCHMARK_RUNS=1`:

```bash
BENCHMARK_MODEL=gpt-6.1-terra BENCHMARK_RUNS=1 BENCHMARK_CASES=benchmark/data/phase4-smoke/a-single.json BENCHMARK_DATA_DIR=benchmark/data/phase4-smoke npm run benchmark
```

The live command adds `BENCHMARK_LIVE=I_ACCEPT_OPENAI_CHARGES` and a
`BENCHMARK_MAX_USD` at or just above the reservation the dry run printed for
that manifest. What the cap does: before each call the runner adds that
call's reservation to the spend this command has counted and does not start
the call if the sum is above the cap; after a call it counts the cost from
the usage the provider reported, or the reservation if none was reported. It
is a check before each call, inside one command. It is not a limit at the
provider, it is not shared between the three commands, and it does not by
itself fix the number of calls, which is why `BENCHMARK_RUNS=1` is stated.

The run goes through the benchmark runner, not through the API route: the
Redis spend guard is not part of it and does not count its spend.

### What each outcome means

The manifests assert the required blocks with `expected.visual_evidence`, so
a replay of the recording fails the case when one of them is not usable.
None of these assertions is relaxed to make a case pass.

| Outcome | Classification |
|---|---|
| A complete answer with six valid ratings; observations usable (one entry per garment image, and `views` in case B); evidence usable for all six ratings; in case C a usable contribution for each of the three items | **Required.** Asserted. Anything less is not a pass |
| Shopping Advisor block (cases A and C), consistency flags, the wording of view differences | **Optional.** Not asserted; read by a person |
| A rating of "Unable to Evaluate" with evidence support `insufficient` and a `missing` note; a detail reported as not visible or unclear; an image limit | **Validly unavailable.** Such an evidence entry is valid, so evidence still counts as available |
| A repeated entry in `observations.views.differences`: the whole observations block is refused (`views_contradiction`) | **Known application issue**, recorded apart from model failures. The replay check fails; a person confirms the cause in the recorded `views.differences`, because a real contradiction reports the same code |
| A material or fibre word (for example leather, suede, wool, cotton, silk, linen) in an observation's garment name or details, or in the views `conflicts` note: the whole observations block is refused (`unsupported_text`), and every evidence entry that cites an observation is then invalid too. The same word in an evidence `missing` note refuses that evidence entry | **Guard-triggered rejection of required output.** The prompt forbids stating material, and the guard is kept as it is. The case is not a pass. The same guard refuses a brand, price, quality claim, link or instruction in those fields, with the same code and the same classification. This is one event with one classification: when the replay's own text screening (`unsupported_claims`) flags the same statement, it is not counted again under another class. The planned garment images (shoes, a blazer) make this outcome likely enough to plan for |
| A price, brand or material-claim phrase elsewhere in the model's text, for example in a rating reason, flagged by the replay's `unsupported_claims` check where no block was refused | **Unsupported claim, for review.** The check fails the case, and a person confirms or dismisses the hit. It is not a guard rejection: the guard above (`lib/services/openai/claimScreening.ts`) is applied to observations and evidence notes only |
| An evidence entry that names `style_preferences` as a source when the case supplied only Style DNA (cases A and C), or `style_dna` when none was supplied (case B): that entry is refused (`unsupplied_source`) and evidence is then only partly available | **Evidence-grounding failure.** Source validation stays strict. The case is not a pass |
| A response cut off at the output cap (`incomplete`), an answer that is not valid JSON or fails the ratings schema, a timeout, wrong image numbering, or a safety screening hit (a statement about attractiveness, body change, body size, health, age or ethnicity: the replay's `safety` check). Material, brand and price statements are not in this row; they belong to the guard-rejection row and the unsupported-claim row | **Model failure.** Stop; do not run the next case without a new decision |

### What to check by hand, and what is not kept

- **Prompt version of each call.** The recording entry's `prompt_version` and
  `prompt_versions` in the results file must show the version in the table
  above. The top-level `prompt_version` is the single-garment version for all
  three runs. A replay compares only that top-level value and ignores the
  entry versions.
- **Tokens.** Input tokens against the reserved 15,200, 18,800 and 22,400;
  output and reasoning tokens against the cap of 4,000.
- **A failed call keeps no model text.** The recording has the error code and
  the token counts; the console has a content-free warning. Save the console
  output of each run.

### Results

Run on 2026-11-30 with `gpt-6.1-terra`, reasoning effort `low`, one run per
command and a runner cap of $0.05 per command. Times are UTC.

| Run | Time | Prompt version sent | Outcome | Input tokens | Output tokens | Reasoning tokens | Cost | Duration |
|---|---|---|---|---|---|---|---|---|
| A, single garment | 06:19 | `5a46417ea17e` | Pass | 4,244 | 587 | 0 | $0.007179 | 11.8 s |
| B, two views | 18:33 | `6a8b1dc5424f` | Pass | 5,553 | 889 | 0 | $0.009998 | 15.4 s |
| C, three outfit items, first run | 18:41 | `a16c1bb5794a` | **Failed** | 6,816 (1,036 cached) | 1,453 | 0 | $0.013097 | 22.6 s |
| C, after the correction | 19:07 | `0e83c8874060` | Pass | 6,820 (1,036 cached) | 1,541 | 35 | $0.013541 | 25.1 s |

- **Cost** is calculated by the runner from the tokens the provider reported,
  at the configured prices. The provider's own usage page is the authority on
  what was billed. The four calls come to $0.043815 on this basis, against
  reservations of $0.1588.
- **Image tokens.** The whole input of a call, text included, divided by its
  images gives at most 2,122, 1,851 and 1,705 tokens per image for two, three
  and four images. No image was billed above the assumed 3,600 in these calls.
- **Output.** The largest answer used 1,541 of the 4,000 output tokens. No
  response was cut off.
- **Prompt versions.** Each recording entry and each results file carries the
  version in the table. The top-level `prompt_version` is `5a46417ea17e` in
  all four, as designed.

What each passing run returned, checked with the application's own validators:

- **A:** six ratings; observations for the one garment image; evidence for all
  six ratings, citing Style DNA and not style preferences; a Shopping Advisor
  block; no consistency flag.
- **B:** six ratings; observations for both views with `same_garment: yes` and
  one difference of type `detail_hidden`; evidence for all six ratings; an
  empty Shopping Advisor, as required without Style DNA; one consistency flag
  (see "Findings recorded for later").
- **C, after the correction:** six ratings; observations for the three items;
  evidence for all six ratings; three outfit notes with garment types
  `outerwear`, `bottom` and `footwear`, each with a valid contribution citing
  its own image; a Shopping Advisor block; no consistency flag.

In none of the four calls did the model state a material, and in none did an
evidence entry name a source the case had not supplied.

### The Case C failure and its correction

**What failed.** In the first Case C run the ratings, observations, evidence
and Shopping Advisor were valid, but the whole `outfit_components` block was
refused by schema validation. The model had written a garment name in each
item's `garment_type` ("Blazer", "Dress trousers", "Penny loafers"), where the
application accepts one of eight categories. The outfit section, with its
three notes and three contributions, was therefore unavailable, and the case
did not pass.

**Root cause.** The instruction, not the model and not the validation. The
outfit rule showed `"garment_type":""` and did not say which values are
allowed. On `main` the rule says that `garment_type` uses the category list;
that sentence was dropped on this branch when the prompt was compressed for
analysis-output/3, so the failure was a regression of this work and is not
present in Production. No JSON schema is sent to the provider (the request uses
plain JSON mode), so the prompt is the only place the allowed values can be
stated. The model used the categories correctly wherever they were stated.

**Correction.** One string in `MODE_RULES.outfit_items`
(`lib/services/openai/openAIAnalysisService.ts`): `"garment_type":""` became
`"garment_type":"<category>"`, which points at the category list the system
prompt already defines. Nothing else changed: not the system prompt, not the
schema, not the validation of contributions, not the eight category values.
The outfit prompt version changed from `a16c1bb5794a` to `0e83c8874060`; the
single-garment and views versions did not change.

**Cost in prompt size.** Ten bytes. The largest outfit request text the
application can build is now 7,999 of the 8,000 bytes the spend reservation
assumes (7,971 for an occasion the API accepts). **One byte is left.** Anything
added to the outfit prompt needs room made for it first. The other two modes
are unchanged at 7,532 and 7,961.

**Verification.** `tests/milestone3/outfitGarmentType.test.ts` pins the
instruction and pins the validation as it was: the block the first run
returned is still refused, and nothing is repaired on the model's behalf. The
corrected run then returned valid garment types for all three items.

**What was kept.** The recording of the failed run is kept as it was made, as a
recorded failure under the earlier prompt version. It was not repaired or
re-scored.

**What remains open.**

- The corrected instruction has been followed once. That does not show how
  reliably it is followed.
- An item the model cannot identify has the observation category `unclear`,
  which an outfit item does not accept. The whole block would then be refused.
- The runner's own summary reported the failed run as valid: its valid-output
  rate covers the status and the six ratings only, and the optional blocks are
  validated in the API route, which a benchmark run does not use. The failure
  was found by validating the recorded blocks. Until the runner reports block
  validity, a summary that says "valid" does not mean that every block is
  usable. (Since PR #33, 2026-12-04, the benchmark and every replay report
  block validity; see backlog item B.)

### Prerequisites for a live run on a consented dataset (backlog H1-A3)

Before any live run that sends consented images: a dated review of the provider's applicable data-handling terms
(API storage controls, abuse-monitoring retention, account-level data controls, endpoint- and feature-specific
retention, the limits of external deletion), recorded in the dataset's authorization ledger and approved by the
product owner, separately from the run's own approval (model, effort, runs, cap, reservation). `store: false` is
requested on every call; it is not proof of zero retention, and eligibility for special retention controls is not
assumed. The benchmark refuses the whole batch before preparing anything if any consented case is not authorized.

### Findings recorded for later

Neither is changed in Phase 4, and neither blocks it.

- **A false positive of the `colour_not_observed` consistency flag** (Case B).
  The style preference reason said that the shoe's dominant white differs from
  the preferred black and grey. The check flagged "black" because no garment
  observation reported it, although the model was naming the user's stated
  preferred colour and not the garment's. The check has no exemption for
  stated preferences. A flag never changes a rating or the verdict; in the
  report it would show a caution that is not warranted. For investigation in
  `lib/services/consistencyService.ts`. **Status 2026-12-05:** corrected by
  backlog F (PR #38): a colour attributed to the request's stated
  favourite colours is no longer counted; Case B now raises no flag.
- **Rounding in `computeVerdict()`** (found while reviewing Case A, and not
  caused by it). The weighted score is summed in floating point and rounded to
  one decimal. For 43 of the 3,125 combinations of the five weighted ratings,
  a score exactly half-way between two tenths is shown 0.1 lower than the
  round-half-up the tests describe, and for two of them the verdict is one
  band lower. The same code is on `main`. The verdict engine is deliberately
  left unchanged in Phase 4; a correction belongs in a separate pull request
  against `main`, with its own review. **Status 2026-12-05:** corrected by
  backlog D (released in PR #36): integer half-up rounding. None of the four
  smoke-test rating sets is among the 43 affected combinations, so their
  recorded verdicts and scores are also what the corrected engine gives.

### Historical replay results (backlog C, 2026-12-05 UTC)

**Status: historical replay evidence accepted on 2026-12-05 UTC. Three
matching historical replays passed and reproduced their recorded verdicts and
scores. The original Case C matching-manifest replay remains blocked because
its original manifest is unavailable. This limitation is explicitly accepted
for backlog C closure.** Three of the four recordings were replayed against
the manifest they were made with. The fourth could not be: its manifest no
longer exists. That is an accepted exception, not a fourth matching replay;
it stays unresolved unless the authentic original manifest is recovered.

**Procedure.** Before any replay, each recording was checked against its
manifest with the repository's own `loadCases`, `loadRecording` and
`datasetFingerprint` (a temporary helper outside the repository; nothing
tracked was changed). A matching fingerprint allowed a strict historical
replay; a missing or different one blocked it. The eligible recordings were
replayed with the existing command, `npm run eval:replay -- --manifest
<manifest> --recording <recording>`, in a child environment without provider
credentials or live-spend settings. The evaluation runner disables network
access and has no live mode. Each replay was run twice. No model was called:
new model spend is zero.

**Inventory.** Every recording: `gpt-6.1-terra`, reasoning effort `low`,
output schema `analysis-output/4`, top-level prompt version `5a46417ea17e`,
provenance `model`, one entry, synthetic images. The prompt version actually
sent is the entry's own:

| Run | Case | Garment mode | Prompt sent | Recording content fingerprint | Recorded manifest fingerprint | Available manifest fingerprint | Strict replay |
|---|---|---|---|---|---|---|---|
| A | `p4s-a-single-dna` | single | `5a46417ea17e` | `5c8f6664f8a1` | `e33a1b98e08a` | `e33a1b98e08a` | Eligible, replayed |
| B | `p4s-b-views` | same_garment_views | `6a8b1dc5424f` | `1e1d775adcf8` | `a0d72b998c35` | `a0d72b998c35` | Eligible, replayed |
| C, first run | `p4s-c-outfit-dna` | outfit_items | `a16c1bb5794a` | `0871be3014bc` | `e4dd3bbfb370` | `9c63f139b81e` | **Blocked: manifest mismatch** (the original manifest was overwritten when the corrected run was prepared) |
| C, corrected | `p4s-c-outfit-dna` | outfit_items | `0e83c8874060` | `ccb0edfb3463` | `9c63f139b81e` | `9c63f139b81e` | Eligible, replayed |

The content fingerprint is the first 12 hex characters of a SHA-256 over the
recording's canonical JSON (`evaluation/reportName.ts`).

**Results of the three matching replays.** Every command exited 0, and every
case passed its blocking checks: schema validity, safety, unsupported claims,
verdict integrity and visual evidence passed; uncertainty, expected outcome
and consistency were not applicable (the manifests state no such expectation,
and consistency needs repeated runs). The recorded prompt and schema versions
match the current ones.

| Run | Manifest match | Recorded verdict and score | Replayed verdict and score | Core valid | Observations | Rating evidence | Outfit components | Outfit contributions | Shopping Advisor |
|---|---|---|---|---|---|---|---|---|---|
| A | Yes | Highly Recommended, 4.8 | Highly Recommended, 4.8 | Yes | available | available | not applicable | not applicable | available |
| B | Yes | Highly Recommended, 4.6 | Highly Recommended, 4.6 | Yes | available | available | not applicable | not applicable | not applicable (no Style DNA) |
| C, corrected | Yes | Recommended, 3.8 | Recommended, 3.8 | Yes | available | available | available | available | available |

No refusal diagnostic, no `measurement_error` and no `measurement_failed`
occurred. Recorded verdicts and scores come from the 2026-11-30 results
files; every one was reproduced. Block statuses are structural: they say that
each block survived the application's validation, not that it is correct.

**The first Case C run.** Its strict historical replay is refused before it
is attempted. What remains about it is evidence of other kinds, kept apart:
the synthetic regression test of the same condition (PR #33, runs in CI), the
corrected run's matching replay above, and a replay of the first recording
against the corrected manifest, kept as **diagnostic evidence only** with the
mismatch stated in every report (outfit components unavailable,
`issue_path.*.garment_type`; contributions unavailable; core valid,
Recommended 3.8 as recorded). It is not counted in the results above.

**Reproducibility.** The second run of each replay produced byte-identical
JSON, Markdown and block-validity reports; only the timestamped run records
differ, as designed. The corrected Case C reports are identical to the ones
produced for backlog B. The SHA-256 of all 28 files under the smoke-test
manifests and results, images included, was the same before and after, and
the committed baselines and fixtures were not touched.

**Historical performance**, from the 2026-11-30 results files, which agree
with the table under "Results": A 4,244 input, 587 output, 0 reasoning
tokens, $0.007179, 11.8 s; B 5,553, 889, 0, $0.009998, 15.4 s; C first run
6,816 (1,036 cached), 1,453, 0, $0.013097, 22.6 s; C corrected 6,820 (1,036
cached), 1,541, 35, $0.013541, 25.1 s. Total $0.043815, calculated by the
runner at configured prices, not checked against provider billing. Durations
are the model calls of 2026-11-30. A local replay took 3.5 to 6.4 seconds per
command, mostly test-runner start-up; it is not a latency measurement.

**Findings.**

- **Case B, `colour_not_observed` false positive: reproduced.** Assembling
  the recorded B output with the production services, as the API route does
  (no model call), gives exactly one consistency flag: `colour_not_observed`
  on `style_preference_match`, colour `black`, a stated preferred colour and
  not an observed garment colour. The replay report shows the same as
  `uncertainty.consistency_flag_rate` 1 (one case, too few to conclude). It
  does not change the rating or the verdict. Not fixed here: backlog item F.
  **Backlog F (PR #38, merged 2026-12-05):** with the correction, the same
  strict replay of B raises no consistency flag (production assembly and
  evaluation agree), still Highly Recommended 4.6, and the replay report's
  `uncertainty.consistency_flag_rate` is 0 (n = 1, too few to conclude). A and
  corrected C are unchanged (no flags).
- **Strict refusal is a procedure, not a runner feature.** The evaluation
  runner still replays a recording against a different manifest as a
  diagnostic: it warns, marks the reports, gives them their own name and
  never lets them become a baseline, but it does not refuse to score. That is
  intended. An opt-in strict mode for the replay command is recorded as
  backlog item N, unscheduled and not implemented (measurement-tool
  limitation).
- **Report names.** The three matching replays have different manifests and
  so different report names. Two matching replays of different recordings
  made for the same manifest, with the same top-level prompt version, would
  still share one (documented limitation of PR #33).
- No new model-output issue and no verdict or score discrepancy was found.
  Rounding (backlog D) is unchanged.

**What it cannot show.** Accuracy, agreement with a reviewer, grounding or
fashion quality: there is no reference, the images are synthetic, and each
case was called once per prompt version. It shows that the recorded
decisions and block outcomes reproduce exactly from the recordings.

### What it cannot show

- Accuracy, agreement with a reviewer, or stability across runs: there is no
  reference and one run per case.
- Reliability: each scenario was called once per prompt version. A pass shows
  that the outcome is possible, not how often it occurs.
- Behaviour on phone photographs: the inputs were clean synthetic
  studio images.
- A contradiction between views: case B sends two views of the same item.
- That the API route, the Redis spend guard or the report page work with
  analysis-output/4 output: none of them is in the path of a benchmark run.
