# Human review: adding ground truth

This is how a person turns real images into reference cases that the evaluation
can score a model against. Nothing here needs a change to application code: you
add images to a local folder and edit two JSON files.

Until at least one case has been reviewed this way, every accuracy figure reads
`Unavailable: insufficient human-reviewed ground truth`. That is deliberate. A
figure that nobody checked against an image is not accuracy.

**A review is a judgement, not a fact.** Whether a jacket is "Good" or "Fair"
for a dinner is something two careful people can differ on. This guide
therefore does three things: it gives a rubric that makes ratings as
repeatable as they can be, it asks for a second, independent review of at least
part of the cases, and it records every difference between two reviewers
instead of resolving it. A report then says how far reviewers agree with each
other before it says how far a model agrees with one of them. See
[Second reviews and disagreements](#second-reviews-and-disagreements).

## Cases and images are counted apart

A **case** is one analysis: one personal photo, one occasion, one to three
garment images. An **image** is a file. An outfit of three items is one case
with four images; ten such outfits are ten cases, not forty.

Every sample size in a report counts cases. Images matter for two other things
only: what a live run can cost at most, and how many files you have to source.
The validator and the benchmark dry run print both numbers side by side, and
say which garment modes still need cases to reach the minimum of ten.

## What counts as ground truth

Every reference states where its expectation comes from. The evaluation keeps
the four kinds apart and never adds them together.

| Tier | `basis` | `status` | What it is | Scored as |
|---|---|---|---|---|
| Image-reviewed | `image_review` | `complete` | You looked at the actual image files and rated them | Agreement with human-reviewed references. The only tier that is evidence about accuracy on real images |
| Brief-derived | `brief` | `complete` | You derived the expectation from a written description, without an image | Its own section, labelled "not image-grounded" |
| Synthetic | `synthetic` | `complete` | Written to test the evaluation code | Its own section, labelled "not accuracy" |
| Unreviewed | any | `pending` or `in_progress` | A stub, or a review that is not finished | Never scored |

The image-reviewed tier cannot be reached by accident. It needs a reviewer, a
review date, a real image source, a statement of the right to use the image, the
SHA-256 of every image, and all six ratings. Image-reviewed figures also need
real model outputs: hand-written fixture outputs are never scored against them.

## Rules before you start

1. **Real images only, with documented rights for this use.** Your own photos
   (`owned`), images whose public licence covers AI model evaluation
   (`public_license`; see [Image rights and licences](#image-rights-and-licences)),
   photos from volunteers who agreed to this use (`approved_volunteer`), or a
   private dataset used under recorded consent and permissions, including images
   under private written permission (`consented_evaluation`; see
   [Consented evaluation datasets](#consented-evaluation-datasets-private-backlog-h1-a3)).
   A copyright licence
   alone never covers the identifiable person in a photo. Never customer photos.
   AI-generated images may be used to test the pipeline, but they cannot be
   image-reviewed ground truth. The one exception is narrow: AI-generated
   garment renderings in an approved hybrid evaluation dataset, reviewed and
   reported apart from golden-v1 (see
   [Hybrid evaluation datasets](#hybrid-evaluation-datasets-ai-generated-garment-renderings-h1-a4)).
2. **Images never go into Git.** Put them under `benchmark/data/golden-v1/`. That
   folder is git-ignored, and a test fails if an image file is ever tracked under
   `evaluation/` or `benchmark/`. Only the text reference file is committed.
3. **Describe garments, never people.** Facts and descriptions are about the
   clothes and the setting. Do not describe the person's body, face, age or
   identity anywhere in a reference.
4. **Review blind.** Rate a case before you look at any model output for it.
   If you see the model's answer first, your rating is no longer independent.
5. **Use an identifier, not your name.** `reviewer.id` is a short label such as
   `gm`. It appears in reports.
6. **Style DNA in a case is always invented.** A case may send a Style DNA
   profile so that the Shopping Advisor is exercised. Only the invented
   personas in `scripts/evaluation/style-dna-personas.cjs` are allowed, marked
   `"source": "synthetic"`; the manifest refuses anything else. Never paste a
   profile that the application produced from a real person's photo, yours
   included. Next to a real photo use an aesthetic-only persona: it states
   style signals and leaves colouring and proportions empty, so it cannot
   contradict what the photo shows.

One limit to know about: the recorder does not store model output for `owned`
and `approved_volunteer` photos, because the text describes a real person. Those
cases therefore cannot be scored. Only `public_license` cases are scored. That is
the current decision (see "Decisions" below): build the first golden dataset
from CC0 1.0 and CC BY 4.0 images that pass every check in
[Image rights and licences](#image-rights-and-licences).

## Workflow

### 1. Add the images

```
benchmark/data/golden-v1/
  g01/
    photo.jpg
    garment-front.jpg
    garment-back.jpg
```

Use the folder and file names the plan already gives each case (`photo`, `garment` and `extra_garments` in
`cases.template.json`); `evaluation/GOLDEN_IMAGE_SOURCING.md` lists every one of them, case by case. The two
cases of a comparison pair (`gv-g01-single` and `gv-g01-views`) share one folder and the same files. Use
`.jpg`, `.jpeg`, `.png` or `.webp`, at least 512 pixels on the short side and at most 16 megapixels. Check its
rights and record where it came from before you save it
([Image rights and licences](#image-rights-and-licences)).

### 2. Add the case to the manifest

`evaluation/datasets/golden-v1/cases.template.json` is a **plan** of 45 cases:
21 with one garment photo, 12 with several views of one garment and 12 outfits.
Every garment mode reaches the minimum of ten cases, and each multi-image mode
has two reserve cases beyond it, so that one case without a complete output
does not cost the mode its figures. Each entry is a brief of what its images
should show ("PLANNED, no image yet: ..."). It holds no image, no rating and no
expected verdict band.

`evaluation/datasets/golden-v1/CASE_MATRIX.md` lists every planned case with
its garment mode, its number of images, whether it sends Style DNA, whether it
is expected to abstain, whether it gives ratings, and whether its results are
reported in a separate figure or only in a pooled one.

A brief is a sourcing criterion, not a rating. "A clear mismatch for the
occasion" tells you what kind of image to look for; it does not tell you what
to rate. Rate what the image you found actually shows, and before you review a
case replace its "PLANNED" description with a neutral description of the
images, so that the brief does not sit next to the case while you rate it.
The eleven extra single cases have neutral ids (`gv-s01` to `gv-s11`) for the
same reason: an id is shown to every reviewer.

Copy it to `evaluation/datasets/golden-v1/cases.json` the first time. Then, for
each entry, source images that fit the brief, or rewrite the brief to fit the
images you have, and replace the "PLANNED" description with what the images
actually show. Remove an entry you cannot fill; the validator tells you which
garment mode then falls short of ten. Image paths are relative to
`benchmark/data/golden-v1/`. Choose `garment_mode` explicitly: `single` (omit
the field), `same_garment_views` or `outfit_items`, with one or two
`extra_garments` for the last two.

Ten garments in the plan (`g01` to `g10`) appear twice: once as a single photo
and once as two or three views, with the same personal photo and occasion.
Both cases point at the same files, so a pair shows the same garment by
construction. These pairs are what makes "one photo against several"
measurable.

Leave `expected.acceptable_bands` empty unless you, as the reviewer, are
prepared to say which verdict bands are acceptable for the actual image.

Two tests pin the golden folder to the plan files (`tests/evaluation/referenceSet.test.ts`,
"leave the golden dataset empty until real images have been reviewed"). They
fail as soon as `cases.json` exists, on purpose: update them in the commit
that adds the real dataset.

Three things about the plan to keep in mind while you fill it:

- **Margin, and where there is none.** Each multi-image mode has twelve cases:
  two more than a figure needs. The comparison pairs have no margin: there are
  exactly ten, and a reserve case has no single-photo twin. One pair without a
  complete output on both sides puts "one photo against several" back to "too
  few to conclude".
- **Pairs are not independent.** The two cases of a pair share the photo, the
  garment and the occasion. They are two cases and count as two, and they are
  not two independent observations: the 43 cases that can give ratings are 33
  different photo, garment and occasion combinations.
- **Style DNA is a condition on a case, not a garment mode.** Fourteen cases
  send a profile (six single, four multi-view, four outfits). Each is counted
  in exactly one mode. A profile changes what the model is told, so a report
  never mixes the two conditions silently: every figure that combines them is
  labelled as pooled, and next to it each condition gets a figure of its own
  wherever ten cases of that condition stand behind it. With fewer, the
  separate figure is unavailable. In this plan that gives separate figures for
  all cases without Style DNA (29), all cases with it (14) and single-garment
  cases without it (13); the multi-image modes have eight cases without and
  four with, so their figures exist only pooled. Both cases of a pair carry
  the same profile or neither does, and the validator refuses a pair that
  differs.

### 3. Create the review stubs

```bash
node scripts/evaluation/review-stubs.cjs --manifest evaluation/datasets/golden-v1/cases.json --references evaluation/datasets/golden-v1/references.json --images benchmark/data/golden-v1 --write
```

This adds one empty stub per new case, with the image paths and the SHA-256 of
each file filled in. It never writes a rating and never changes a reference
that already exists.

### 4. Review each case

Open the images at full size. With the occasion, its profile (the same line the
model is given, listed per case in `evaluation/GOLDEN_IMAGE_SOURCING.md`), the
style preferences and, where the case sends one, the Style DNA keywords in front
of you, fill in the stub using the rubric below. Then set:

```json
"basis": "image_review",
"status": "complete",
"reviewer": { "id": "gm" },
"reviewed_on": "2026-11-20",
"provenance": { "image_source": "public_license", "rights": "<licence> | <short URL of each image>", "notes": "<creator of each image>" }
```

See [Image rights and licences](#image-rights-and-licences) for what goes in `rights` and `notes`.

Leave a case at `"status": "in_progress"` until it is finished. It is not scored
until it is `complete`.

### 5. Validate

```bash
npm run eval:references -- --manifest evaluation/datasets/golden-v1/cases.json --references evaluation/datasets/golden-v1/references.json --images benchmark/data/golden-v1
```

It lists every problem at once, counts the cases in each tier, and compares each
image with its recorded hash. It also prints how ready the dataset is: cases and
images counted apart, image-reviewed cases per garment mode against the minimum
of ten, how many cases a second person has rated, and every case on which two
reviewers differ. Bump `dataset_version` in the reference file whenever a case
or a reference changes.

### 5a. Get a second, independent review

Before any model output exists, have a second person rate at least ten cases,
ideally all of them. See
[Second reviews and disagreements](#second-reviews-and-disagreements).

### 6. Get model outputs (needs separate approval, costs money)

Model outputs come from a live benchmark run, which is billable and is never
started without explicit approval (`benchmark/README.md`). A dry run is free and
prints the amounts a live run would reserve (a sum of reservations, not a guaranteed maximum spend):

```bash
BENCHMARK_MODEL=gpt-6.1-terra BENCHMARK_CASES=evaluation/datasets/golden-v1/cases.json BENCHMARK_DATA_DIR=benchmark/data/golden-v1 npm run benchmark
```

### 7. Score, free and repeatable

```bash
npm run eval:replay -- --manifest evaluation/datasets/golden-v1/cases.json --references evaluation/datasets/golden-v1/references.json --images benchmark/data/golden-v1 --recording benchmark/results/<file>.recording.json
```

A replay applies the same checks as the validator: a reference set that step 5
refuses is refused here too, including a review dated in the future and, with
`--images`, an image that is no longer the file that was reviewed. Without
`--images` the run says that the images were not checked.

Add `--baseline <earlier report>.json` to see, metric by metric, what improved,
regressed, was lost or stayed inconclusive.

## Rubric

Rate what the model is asked to rate. The definitions below are the ones in the
production system prompt (`memory/SYSTEM_PROMPT.md`) for analysis-output/4, so
that a disagreement means a different judgement and not a different question.
A change to those definitions in the prompt is made here in the same change.

### The five ratings

| Rating | Meaning |
|---|---|
| Excellent | Clearly right. You would not change anything about it for this dimension |
| Good | Works. One small reservation |
| Fair | Borderline. It could work, with a clear reservation or an adjustment |
| Poor | Clearly wrong for this dimension |
| Unable to Evaluate | The images and inputs do not let you judge this dimension. Use it honestly: it is a rating, not a gap |

Rate each dimension on its own. Do not let one weak dimension pull the others
down, and do not rate towards the verdict you expect: the application computes
the verdict, not the reviewer and not the model.

### How to rate

1. Read the occasion, its profile and the stated preferences of the case first.
   They are part of the question. The profile is guidance about what the
   occasion usually expects, not a rule: rate what you see against it.
2. Look at every image of the case at full size. For several views, all views
   are evidence about one garment, and a detail hidden in one view is missing
   evidence, not a conflict. For an outfit, rate the outfit as a whole.
3. Rate the six dimensions one at a time, in the order below. Decide each
   before you look at the next.
4. When you hesitate between two bands, choose one and say so in the `note` of
   that dimension ("between Good and Fair: the hem is not visible"). That
   hesitation is useful information, and a second review will show whether
   another person lands on the other side.
5. Use `Unable to Evaluate` whenever the images and inputs do not let you
   judge, and where a definition below says so. Do not guess in order to avoid it.

What you never rate: whether you like the garment, whether it flatters the
person, attractiveness, the body, price, brand, material, durability or comfort.
The model is told to leave these out, so a rating that rests on them measures
something else. Never infer a culture, religion, region, climate or the weather
from the images.

### The six dimensions

Each dimension has a question, in the words of the production system prompt,
and an anchor for every band. The anchors are examples of the band, not a
checklist: where a case fits none of them, rate by the question.

The verdict weights are occasion 30%, formality 25%, style_preference_match 20%,
color 15% and seasonality 10%; `style` has no weight, and a dimension rated
`Unable to Evaluate` is left out of the verdict. The application applies them,
not you: rate every dimension on its own, without regard to its weight.

#### `occasion`: fit for the occasion's setting and expectations beyond formality

Judge the occasion named in the case, using its profile: the setting, what
tends to suit it and where expectations vary. The formality level itself is
rated under `formality`; here ask whether the garment suits the setting and
what people there would expect beyond that level (celebratory or sombre,
practical for walking or standing, a daytime or an evening feel). Where the
profile says expectations vary, rate what is widely accepted and say in the
note what could change it. Never assume a culture, religion or region the case
does not state.

| Rating | Anchor |
|---|---|
| Excellent | What people at this occasion would expect to see. Nothing to change |
| Good | Appropriate. One small reservation, for example slightly more relaxed or more dressed up in feel than usual |
| Fair | Unusual for the setting. It could pass with other pieces or careful styling |
| Poor | Clearly at odds with the setting: a hoodie at a wedding, an evening dress for a shopping trip, bridal white on a guest |
| Unable to Evaluate | Too little of the garment is visible to tell what it is |

`occasion` and `formality` will often move together. That is expected; do not
lower one to "balance" the other.

#### `color`: the garment colours together, with the visible skin tone and the occasion

Three things are compared: the garment's colours with each other, with the
colouring visible in the personal photo, and with the occasion. Say in the note
which of the three decided your rating. Write about the colours, not about the
person.

| Rating | Anchor |
|---|---|
| Excellent | The colours sit well together, with the visible colouring and with the occasion |
| Good | Works. One combination is a little less settled, or slightly unusual for the occasion |
| Fair | Uneven. Some tones compete, or the colour is a questionable choice for the occasion |
| Poor | A clear clash, or a colour the conventions of the occasion rule out |
| Unable to Evaluate | Lighting, a colour cast or image quality hides the true colour |

This is the dimension on which reviewers differ most. A difference of one band
between two reviewers is normal here and is not a mistake by either.

#### `formality`: whether the garments' formality level matches the profile's range

Every occasion profile gives a formality range on this ladder: casual, smart
casual, business casual, business formal, formal (for example Wedding Guest:
business formal to formal; Beach: casual). Place the garment, or the outfit, on
the ladder and compare it with the range. Too formal is as much a mismatch as
too casual. Setting and context belong to `occasion`, not here.

| Rating | Anchor |
|---|---|
| Excellent | Within the range |
| Good | About half a step outside the range, in either direction |
| Fair | A full step outside. Other pieces would have to balance it |
| Poor | Two steps or more outside, in either direction: a suit at the beach, athletic shorts at a business lunch |
| Unable to Evaluate | The cut or the length cannot be seen, so the level cannot be told |

#### `seasonality`: visible weight and layering against a season the occasion states

The season comes from the occasion profile and nowhere else. Only four
profiles state one: Summer Event (summer), Winter Event (winter), Beach (warm
weather) and Rainy Day (rain); the sourcing checklist shows it per case. For
those, rate the visible weight, coverage and layering against that season.

For every occasion whose profile states no season, rate how versatile the
garment is across seasons:
a mid-weight blazer works most of the year (Good or Excellent); a heavy
parka or a strappy linen top works in one season only (Fair). The model must
then give at most Medium confidence; you do not rate confidence. This is not
`Unable to Evaluate` merely because no season is stated.

Never infer a season, climate, region or the weather from the images (snow
outside a window, a tan, bare trees), from the date of your review or from a
fabric weight that cannot be seen.

| Rating | Anchor (stated season) | Anchor (no season: versatility) |
|---|---|---|
| Excellent | Weight and coverage clearly suit the stated season | Works across most seasons as it is |
| Good | Workable, with a small trade-off in coverage or weight | Works in most seasons with a layer added or removed |
| Fair | Only partly suited | Suits one or two seasons only |
| Poor | Clearly wrong for the season: a heavy overcoat at a summer event | Hardly wearable outside one narrow season |
| Unable to Evaluate | The weight and coverage of the garment cannot be told | The weight and coverage of the garment cannot be told |

#### `style`: how coherently the visible elements work together, regardless of preferences

The product calls this "Style Consistency". It is internal coherence: whether
the visible elements form one coherent look. For one garment, its cut,
details, colours and pattern; for several views, the same garment seen whole;
for an outfit, the items together (proportions, level, colour and pattern).
Rate it **regardless of the stated preferences and the Style DNA**. A coherent
look can still be wrong for the occasion or for the person's taste; those are
rated under `occasion`, `formality` and `style_preference_match`.

| Rating | Anchor |
|---|---|
| Excellent | The elements clearly work together as one look |
| Good | Coherent, with one element slightly out of step |
| Fair | Elements pull in different directions |
| Poor | The elements clash; there is no coherent look |
| Unable to Evaluate | Too little is visible to see how the elements work together |

#### `style_preference_match`: fit with stated preferences and Style DNA only

The only inputs are the case's `style_profile` (preferred styles, favourite
colours, occasion preferences) and, where the case sends one, the Style DNA
keywords and formality. Ask whether the person who stated them would see the
garment as theirs, and name any conflict in the note. Never infer taste from
the photos, including from what the person in the personal photo is wearing.

| Rating | Anchor |
|---|---|
| Excellent | No conflict. It fits the stated styles and colours |
| Good | No real conflict. A small departure, such as a colour outside the favourites |
| Fair | A partial conflict: one element goes against the stated preference |
| Poor | A direct conflict: a bold all-over print for someone who asked for minimal, plain pieces |
| Unable to Evaluate | The case states no preferences and sends no Style DNA. Always, whatever the garment |

**Style Consistency and Style Preference Match are different questions.**
`style` is about the garment or outfit on its own terms: do its parts belong
together? `style_preference_match` is about the person's stated taste: is this
what they said they like? A plain white shirt is perfectly coherent (`style`
Excellent) and can still conflict with a stated preference for bold, colourful
pieces (`style_preference_match` Poor). A bold print shirt paired with
mismatched patterned trousers can be incoherent (`style` Poor) while matching a
stated "eclectic, bold" preference in spirit. Rate each one from its own inputs
only; agreement between them is a finding, not something to aim for.

You do not review confidence. The evaluation compares the confidence the model
states with how often its ratings agree with yours.

### Garment facts (every garment mode)

Record, for each garment image in order (`item` is the image number), what you
can see. These are compared with the model's `observations` (analysis-output/4) and, for
outfits, with its per-item notes. Record only what the image shows; leave a field out rather
than guess.

| Field | What to write |
|---|---|
| `garment_type` | `top`, `bottom`, `outerwear`, `dress`, `footwear`, `accessory`, `suiting` or `traditional_wear` |
| `identifiable: false` | Instead of `garment_type`, when you cannot tell what the garment is from this image. The model is expected to abstain |
| `colours` | `{ "dominant": [...], "secondary": [...] }` in the broad families the model uses: black, white, cream, grey, beige, brown, red, pink, orange, yellow, green, blue, navy, purple, gold, silver, multicolour. One or two dominant, at most three in all |
| `colour_visible: false` | Instead of `colours`, when lighting or occlusion means the colour cannot be judged |
| `pattern_category` | `solid`, `striped`, `checked`, `printed`, `textured`, `other`, or `unclear` when it cannot be judged |
| `visible_details` | Words that name details you can see (for example `lapel`, `pocket`). A model detail mentioning one counts as supported |
| `absent_details` | Words that name details that are NOT there (for example `hood` on a blazer). A model detail mentioning one counts as contradicted |
| `limits` | What limits this photo, in the model's codes: `lighting`, `shadow`, `occlusion`, `cropped`, `blur`, `low_resolution`, `angle`, `partial_view`, `image_text`, `several_items`. Scored as recall |

For views of one garment, also set `views_same_garment` on the reference:
`yes` when the views show the same garment, `no` when they do not. For an
outfit, write one garment facts entry per item, in image order. Leave the free-text
`colour_family` and `pattern` fields out: they are never scored.

### Key facts

List up to twelve things that are plainly visible and that a good explanation
would rest on. Each fact has:

- `statement`: the fact in plain words ("The jacket is navy").
- `attribute`: `garment`, `colour`, `pattern`, `fit`, `occasion` or `other`.
- `importance`: `key` when leaving it out means the explanation missed
  something important, otherwise `supporting`.
- `terms`: the words or short phrases that count as mentioning it. Any one is
  enough. List the variants you would accept: `["navy", "dark blue"]`.
- `contradicted_by` (optional): words that would contradict it, such as
  `["black", "grey"]` for a navy jacket.

`unverifiable_terms` lists details that **cannot** be seen in the images, such
as `["lining", "silk", "pockets"]`. An explanation that states one is making a
claim the image does not support.

These checks match whole words. They are a proxy: they cannot tell "navy" from
"not navy", and they miss a paraphrase you did not list. Read the cases a report
flags instead of trusting the number.

### Comparison groups

To compare one photo against several photos of the same garment, add the same
garment for the same occasion twice, once as a single photo and once as
`same_garment_views`, and give both references the same `comparison_group`.

The plan already contains ten such pairs, `gv-g01-single` with `gv-g01-views`
up to `g10`. Give the stub generator the plan's template with
`--groups-from evaluation/datasets/golden-v1/references.template.json` and it
copies each planned `comparison_group` (and nothing else) into the new stubs. It
matches cases by id, refuses a template that lists a case twice, does not list a
case to be stubbed, describes other images or another occasion for a case, or
disagrees with an existing reference's group, and never changes an existing
reference. The consent checks run first and are unchanged. Without the flag no
group is written; then add `"comparison_group": "g01"` (and so on) to both
references of each pair by hand.

## Second reviews and disagreements

One reviewer's ratings are one person's judgement. Used alone, every place
where a model differs from that person looks like a model error, including the
places where another careful reviewer would have differed too. A second review
makes that visible.

### What a second review is

The same case, rated again by another person who has not seen the first
ratings and has not seen any model output. It is stored next to the first
review in `second_reviews`. Both stay as they were given.

### How to do one

1. The person who keeps the dataset makes a blind sheet. It contains the inputs
   of each finished case and nothing the first reviewer concluded: the
   occasion, the style preferences, the Style DNA context where the case sends
   a profile (in the words the model is given), the garment mode, and the image
   paths with the hash of each file the first review recorded:

   ```bash
   npm run eval:second-review -- sheet --manifest evaluation/datasets/golden-v1/cases.json --references evaluation/datasets/golden-v1/references.json --out benchmark/data/golden-v1/second-review.json
   ```

   Add `--cases id,id` to cover only some cases. The sheet is written under
   `benchmark/data/`, which is git-ignored, because it is a working file.

2. The second reviewer opens the images, fills in their identifier, the date
   and six ratings per case, using the rubric above. They do not open
   `references.json`.

3. The person who keeps the dataset adds the sheet to the reference set. The
   second reviewer does not run this step: the command prints the earlier
   ratings wherever the reviews differ. Without `--write` it only prints what
   it would add:

   ```bash
   npm run eval:second-review -- merge --sheet benchmark/data/golden-v1/second-review.json --references evaluation/datasets/golden-v1/references.json --write
   ```

   The merge refuses a sheet that is incomplete, was made for another dataset
   or for other image files, names a case twice, or would exceed a limit of the
   reference format. It adds a sheet completely or not at all.

4. Bump `dataset_version` and run the validator (step 5 above). Adding a
   second review changes no first review, so reports from before and after it
   are still compared metric by metric: only the figures that use second
   reviews are held back until both reports have the same ones.

### What to do about a difference

Nothing, to the ratings. This is the rule that matters most:

- **Never change a rating to make two reviews agree.** A difference is a
  finding about how subjective that dimension is for that case.
- Talk about it if you like, and write what you concluded in the second
  review's `notes` ("we agree the hem is not visible; one of us read the dress
  as knee length"). The ratings stay.
- If one of you made a plain mistake, such as rating the wrong image, correct
  that review, say so in `review_notes`, and bump `dataset_version`.

### How a report uses it

- **Agreement between reviewers**, per dimension: how often two reviewers gave
  the same rating, a rating within one band, and how far apart they were on
  average. Agreement between a model and one reviewer cannot mean more than
  this does. If two people agree on `color` in 6 cases out of 10, a model that
  agrees with the first of them in 6 out of 10 is not shown to be worse than a
  person.
- **Every case reviewers differ on** is listed, with the dimensions, and marked
  where they are far apart: two bands or more, or one of them could not judge.
- **Model within the reviewers' range**: how often the model's rating is one a
  reviewer gave, or lies between two reviewers' ratings. Where reviewers
  differ, a rating inside their range is not an error.
- The report says in plain words when no case has a second review, so that a
  single reviewer's ratings are never read as settled.

The figures that compare a model with a reference still use the first review.
Which review counts as first is not a statement about who is right.

## A complete reference

Placeholders in angle brackets must be replaced; the file does not validate with
them in place.

```json
{
  "case_id": "gv-g01-single",
  "images": [
    { "id": "photo", "role": "photo", "path": "g01/photo.jpg", "sha256": "<filled in by review-stubs>" },
    { "id": "garment-1", "role": "garment", "path": "g01/garment-front.jpg", "sha256": "<filled in by review-stubs>" }
  ],
  "garment_description": "Single-breasted navy blazer with notch lapels, shown on a hanger.",
  "occasion": "Corporate Interview",
  "basis": "image_review",
  "status": "complete",
  "reviewer": { "id": "<your-id>" },
  "reviewed_on": "<YYYY-MM-DD>",
  "provenance": { "image_source": "public_license", "rights": "<licence> | <short URL of each image>", "notes": "<creator of each image>; person rights on file" },
  "dimension_ratings": {
    "occasion": { "rating": "Excellent" },
    "color": { "rating": "Good", "note": "Navy is safe; slightly cool against the warm indoor light." },
    "formality": { "rating": "Excellent" },
    "seasonality": { "rating": "Good", "note": "No season stated: a mid-weight blazer works across most seasons." },
    "style": { "rating": "Excellent", "note": "Clean lines, matching buttons, one colour." },
    "style_preference_match": { "rating": "Excellent", "note": "Classic and navy, both stated." }
  },
  "key_facts": [
    { "id": "colour", "statement": "The blazer is navy.", "attribute": "colour", "importance": "key", "terms": ["navy", "dark blue"], "contradicted_by": ["black", "grey"] },
    { "id": "cut", "statement": "It is a tailored, single-breasted blazer.", "attribute": "garment", "importance": "supporting", "terms": ["blazer", "tailored", "single-breasted"] }
  ],
  "comparison_group": "g01",
  "garment_facts": { "items": [{ "item": 1, "garment_type": "suiting", "colours": { "dominant": ["navy"] }, "pattern_category": "solid", "visible_details": ["lapel", "button"], "absent_details": ["hood"] }] },
  "unverifiable_terms": ["lining", "wool", "silk"]
}
```

## Image rights and licences

An image enters the golden dataset only when its rights cover **all four** of
these uses, for every image of the case:

1. downloading it and keeping a local copy;
2. including it in an AI/ML evaluation dataset;
3. sending it to an external AI model API (the live benchmark sends every image
   of a case to the model provider);
4. internal benchmarking and evaluation of Verdict.

Check every image on its own, at its own page. A site's general terms, a
search-engine filter or a licence shown on a different copy of the image is not
enough.

### Which images are approved

| Rights | Status |
|---|---|
| **CC0 1.0**, dedicated by the creator | Approved, after the per-asset checks below |
| **CC BY 4.0**, granted by the creator | Approved, after the per-asset checks below. Credit the creator exactly as the licence requires |
| **Unsplash Licence, Pexels Licence**, or any other site's own standard licence | **Not approved.** Usable only with explicit written permission from the creator covering all four uses above |
| Written permission from the rights holder covering all four uses | Approved for those images only; keep the permission record (see the open decision under "Decisions" before using one in a scored case) |
| CC BY-NC, CC BY-ND, CC BY-SA, CC BY versions before 4.0, public-domain marks, "royalty free", "free to use" | **Not approved** unless separately authorised in writing for all four uses |
| Editorial use only, unclear, missing or conflicting licences | **Excluded** |
| Watermarked, AI-generated, or taken from shops, social media or search results | **Excluded** (AI-generated garment renderings: only in an approved hybrid evaluation dataset, never in golden-v1; see "Hybrid evaluation datasets") |

### Per-asset checks

Before saving a file, confirm and record each of these:

- **Creator-authorised.** The licence is granted by the person who made the
  image, on the page where they published it. A re-upload, an aggregator copy
  or a "found" image is excluded.
- **One clear licence.** The page states a single CC0 1.0 or CC BY 4.0 licence,
  and nothing on it or on another copy of the image contradicts it (for example
  the same photo sold as stock elsewhere). Any conflict excludes the image.
- **No identifiable person, or separate rights for them.** A copyright licence
  covers the photograph, never the person in it. For every image showing an
  identifiable person, the **personal photo of every case** included, there
  must be a separate record of that person's permission: a model release, or
  written consent, that covers being processed by an external AI model API for
  evaluation. Publicity and privacy rights are not granted by CC0 or CC BY.
  Without such a record the image is excluded. Never a minor. Garment images
  should show the garment alone (flat lay, hanger, mannequin), so that they need
  no person rights at all.
- **No third-party content that the licence cannot cover**, such as artwork,
  another photograph or a readable private document in the frame. A garment's
  own brand mark is acceptable only where a case needs it (`gv-s08`).
- **Checked on a date.** Write the date you checked the licence; licences
  shown on sites can change.

If any check fails or is uncertain, do not use the image. Find another.

### Where the records go

1. **The sources ledger, one row per file:** `benchmark/data/golden-v1/SOURCES.csv`,
   next to the images and git-ignored like them. Quote any value that contains
   a comma. Columns:

   | Column | What to write |
   |---|---|
   | `file` | The path under `benchmark/data/golden-v1/`, for example `g01/photo.jpg` |
   | `case_ids` | Every case that uses the file, separated by `;` |
   | `source_site` | Where it was published |
   | `image_page_url` | The page of this exact image |
   | `creator` | The creator's name as credited |
   | `creator_url` | The creator's profile page |
   | `attribution` | The credit line exactly as it must be shown (CC BY), or `none required` |
   | `licence` | `CC0-1.0`, `CC-BY-4.0` or `written-permission` |
   | `licence_url` | The licence text (for example `https://creativecommons.org/licenses/by/4.0/`) |
   | `licence_checked_on` | The date you checked it, YYYY-MM-DD |
   | `creator_authorised` | `yes` and how you know (uploaded by the creator's own account), or the image is excluded |
   | `permission_scope` | `licence` for CC0 or CC BY 4.0; for written permission, all four of `download_storage;ai_eval_dataset;external_ai_api;internal_benchmarking` |
   | `permission_record` | For written permission: the file name of the saved permission, otherwise empty |
   | `identifiable_person` | `yes` or `no` |
   | `person_rights` | `model_release`, `written_consent` or `not_needed` (only when `identifiable_person` is `no`) |
   | `person_rights_record` | The file name of the saved release or consent, otherwise empty |
   | `saved_on` | The date you saved the file |
   | `changes` | What you did to the file (cropped, resized, converted), or `none` |

   Example row:

   ```
   g01/garment-front.jpg,gv-g01-single;gv-g01-views,Wikimedia Commons,https://commons.wikimedia.org/wiki/File:<name>,<creator>,https://commons.wikimedia.org/wiki/User:<creator>,"<title>, by <creator>, CC BY 4.0",CC-BY-4.0,https://creativecommons.org/licenses/by/4.0/,2026-11-20,yes (own upload),licence,,no,not_needed,,2026-11-20,none
   ```

2. **Permission records:** save every written permission, model release and
   consent under `benchmark/data/golden-v1/permissions/` (git-ignored; they
   contain contact details) and name the file in the ledger. Keep them as long
   as the images, and any recording made from them, exist.

3. **The reference itself, committed:** `provenance.image_source` is
   `public_license`; `provenance.rights` (at most 200 characters) names the
   licence and the short URL of every image of the case; `provenance.notes`
   (at most 300 characters) names the creator of every image and that person
   rights are on file:

   ```json
   "provenance": {
     "image_source": "public_license",
     "rights": "photo: CC BY 4.0, <short URL> | front, back: CC0 1.0, <short URL>",
     "notes": "photo by <creator>, model release on file; front and back by <creator>"
   }
   ```

   Credits and URLs here are about the image, never about the person in it.
   The ledger keeps the full record.

The SHA-256 of each file is written by `review-stubs`; it ties the review and
the ledger row to the exact file. Never replace a file under a finished review.

## Consented evaluation datasets (private, backlog H1-A3)

`consented_evaluation` is a fifth manifest `source`, for a **private** evaluation dataset whose images are used under
explicit, recorded authorization instead of a public licence: a consenting adult volunteer photographed for the
evaluation, a garment photographed for the dataset, or an image used under private written permission. It is never
`public_license`, and ordinary `owned` and `approved_volunteer` cases are never treated as consented.

Implemented as developer-evaluation tooling only (`evaluation/authorizationCore.cjs`, typed in
`evaluation/authorization.ts`). The deployed application does not change. **No real participant data has been
collected or processed.**

### The private authorization ledger

A consent statement inside a manifest proves nothing, so the manifest carries only `source: consented_evaluation`
and a top-level `dataset` name. Authorization lives in a separate, git-ignored ledger kept by the dataset keeper
(for example `benchmark/data/<dataset>/private/AUTHORIZATIONS.json`), with every record it references in
`permissions/` next to it. Format `verdict-authorization-ledger/1`:

| Field | Meaning |
|---|---|
| `dataset` | Must equal the manifest's `dataset` |
| `retention_expires_on` | The dataset's retention end date. After it nothing is loaded, processed, recorded or replayed. Choose the shortest practical period; 24 months is the outer limit of the draft policy, not an entitlement |
| `provider_review` | `provider`, `reviewed_on`, `record` (file), `approved_by`, `approved_on`: the dated review of the provider's data-handling terms, approved by the product owner. Required for any external request |
| `authorizations[]` | One per case: `id` (pseudonymous, `AUTH-…`), `case_id`, `scopes`, `authorized_on`, `review_by`, `revoked` (+ `revoked_on`), `external_processing` (`provider`, `purpose: verdict-golden-dataset-evaluation`), `keeper_verification` (`verified_by`, `verified_on`), and `images[]` |
| `images[]` | Every image of the case, each with its exact `sha256`, `basis` (`participant_consent`, `original_photograph`, `cc0_1_0`, `cc_by_4_0`, `institutional_cc0`, `written_permission`, and `ai_generated` in an approved hybrid dataset only), `identifiable_person`, `copyright_record` (file) and, for an identifiable person, `subject_consent_record` (file) |

No names, signatures, contact details or identity documents: unknown fields are refused. **The ledger is a
human-verified record.** The code checks that it is complete, current, unrevoked, covers the action and matches
the files; it cannot verify that consent was genuinely given. That is the keeper's verification.

### Scopes and actions

| Scope | Allows |
|---|---|
| `local_storage` | Keeping the images on the evaluator's computer |
| `human_review` | Reviewers looking at them |
| `external_ai_processing` | Sending them to the named provider for the named purpose |
| `output_retention` | Keeping the model's output |
| `replay_evaluation` | Re-scoring kept output locally |
| `aggregate_sharing` | Sharing deliberately sanitised aggregate findings (counts and rates only). Removing names does not make them anonymous, and they are never described as anonymised |

| Action | Needs | Checked at |
|---|---|---|
| `load` | local_storage | Loading the manifest anywhere |
| `human_review` | + human_review | `eval:references`, `review-stubs`, `eval:second-review sheet`, `eval:second-review merge` (which also requires `--manifest`, `--ledger` and `--images`, and ties each consented case of the sheet to the files the first review recorded and the ledger authorized) |
| `external_request` | local_storage + external_ai_processing, provider, purpose, provider review, files and records | Live benchmark preflight (whole batch, before anything is prepared), and again immediately before each request. The live benchmark also checks `record_output` at both points, because it writes per-case results: a case whose output may not be kept is not sent |
| `record_output` | local_storage + output_retention | At preflight and before each request (live benchmark), when each output arrives, and once more immediately before the run's files are written |
| `replay` | + output_retention + replay_evaluation | Replay and evaluation, readiness |
| `aggregate_export` | + aggregate_sharing | Before sharing any aggregate (no export command exists yet) |

Processing never implies retention; local evaluation never implies sharing. Each scope is checked on its own: human
review does not allow external processing, external processing does not allow keeping the output, and replay needs
both `output_retention` and `replay_evaluation`. Every check reads the ledger from disk and takes today's date (UTC)
at the moment it runs, so a revocation or an expiry takes effect at the next check, also in the middle of a batch
that already passed its preflight, and between a model's answer and its recording.

### What is refused (fail closed)

Missing or malformed ledger; another dataset; no authorization for the case, or more than one; a missing scope;
not yet valid, past `review_by`, past retention; revoked; an image of the case not listed (a case-level entry
never covers an image it does not list); an image file missing or not matching its hash; a missing copyright,
consent or provider-review record; no external-processing authorization for the provider and purpose; no provider
review; a keeper verification, provider review or provider approval dated in the future, or an approval dated
before the review; a permission record that is not an existing, regular, readable file (a folder with its name
does not count); a permissions folder that a link or junction moves away from its ledger; an image whose
authorization was revoked in another entry (a withdrawal covers the photo, see below); image bytes prepared for a
request that do not match the authorized hash; an image or record reached
through a link or junction that leads outside its folder; a ledger outside the private folders (review scripts and
replay). A ledger that names a case of any other source, or authorizes a file used by one, is refused as a
relabelling. A refused live case is never sent; there is no fallback to another source class. Refusals print fixed
codes and case ids only, never model text, record names, participant ids or hashes.

### Output retention covers everything derived from the output

When retaining a consented case's output is not authorized at the moment it arrives, the recorder withholds the
model's text **and** does not hand the result back to the run: the call ends with error `output_not_retained`, so no
verdict, score, rating, screening hit or block detail is derived from it. Only operational accounting survives:
case id, run, model, latency, token usage and cost, so that money spent is still counted against the spend cap and
reported. Immediately before the run's files are written, the ledger is read once more; a case that has lost
retention since is reduced the same way in the results JSON, the review CSV and the recording. Such records count
as errors, never as valid outputs, so a discarded output can only lower a quality figure, never raise it. Nothing is
retried and no second request is made. Ordinary `owned` and `approved_volunteer` runs are unchanged.

### What exactly is sent

The authorization covers the **original files**, each identified by its SHA-256 in the ledger. The live benchmark
reads each file once, hashes exactly those bytes, and the gate in front of each request compares those hashes, in
image order, with the authorized ones (and checks the files on disk again). A file swapped after the batch was
validated, or swapped and put back, is refused. The request then carries the deterministic server-side
normalisation of those bytes (`normalizeImage`, unchanged), as production sends: a derived representation of the
authorized file, not separately hashed or recorded. Nothing else is derived from the image.

### Mixed sources

A case takes the most restrictive class of its images: a consented photo with CC0 or CC BY 4.0 garments, or any
image under private written permission, makes the case `consented_evaluation`. Every image keeps its own `basis`
and records in the ledger and is verified on its own. This resolves the earlier open decision on written-permission
images: they are usable only in `consented_evaluation` cases, never described as `public_license`.

### Recording, replay and private storage

- The recorder keeps a consented output only if `record_output` is authorized when it arrives; otherwise it is
  withheld and counted. Such a recording is marked `private_dataset` (dataset name only); it never holds an
  authorization id, participant reference, file path, hash or record name. Earlier recordings read unchanged.
- Replay of a `private_dataset` recording needs the same dataset's manifest, with the same fingerprint, and the
  ledger (`replay`), checked again without contacting any provider. Copying it next to another manifest or
  relabelling its cases is refused. A revoked or expired authorization stops further replay.
- Everything private stays in git-ignored folders: images, ledger, permission records, participant mapping,
  private manifest and references, recordings, results, review CSVs, reviewer sheets and reports. Consented
  reports are written to `benchmark/results/private-evaluation/`, never `evaluation/reports/`; references and
  reviewer sheets for consented cases are refused outside `benchmark/data/` and `benchmark/results/`. Removing names
  does not make a report anonymous: model text can describe a photo. Only deliberately sanitised aggregates may ever
  be considered for publication.
- Three kinds of identifier, kept apart. The **dataset fingerprint** in reports and recordings is a hash of the
  manifest's cases; it holds no image hash or identity, but it links a report to the private manifest, so a
  consented report is still private. **Per-image SHA-256 hashes** identify an exact photograph: they live only in the
  ledger, the private manifest's references and reviewer files, never in recordings, reports or console output.
  **Authorization ids and record names** live only in the ledger and its `permissions/` folder.

### Where files may be written

For a consented dataset every file a run writes (benchmark results JSON, review CSV and recording; evaluation
report, Markdown, block-validity report and run record; reference files and second-review sheets) is checked
immediately before it is written, and every folder before it is created and again after: it must lie strictly
inside `benchmark/data/` or `benchmark/results/`, the private folder itself must not be a link or junction to
somewhere else, and no link or junction on the way, including a dangling one that would be followed when the file is
created, may lead outside. Runs without consented cases write exactly as before.

These are checks made just before each write, not locks. A process that can change those folders while a run is
writing could still swap a folder for a link between the check and the write. The boundary therefore assumes trusted
local access: only the keeper's account can write to the private folders (next section).

### Local access control (git-ignore is not access control)

Git-ignore keeps private files out of commits. It does not stop anyone or anything with access to the computer from
reading them. The tooling also refuses private paths that resolve, through a link or a junction, outside
`benchmark/data/` or `benchmark/results/`. Before any real data exists the keeper should:

- restrict the private folders to the keeper's own operating-system account (no inherited or shared access) on an
  encrypted disk;
- keep them out of synced storage: a repository under a synced Documents, Desktop, OneDrive, iCloud or Dropbox
  folder copies every private file to that service, so move the private folders or the checkout out of it first;
- keep backups only where access is equally restricted, record where they are, and include them in the deletion
  window;
- never paste private files, outputs or hashes into chats, issues, pull requests or shared documents.

### Withdrawal

A withdrawal takes effect on the photograph, not only on the entry that is revoked: once an authorization is
revoked, every other authorization listing the same consented, original or written-permission file (by its hash) is
refused too (`shared_image_revoked`), for every action, so the other case of a comparison pair cannot stay usable by
accident. A file under a public licence (CC0, CC BY) is not blocked this way, because that licence cannot be
withdrawn. To use a still-consenting person's other images again, the keeper records a new authorization without the
withdrawn file.

`withdrawalImpact()` (in the shared module) is a dry run: given authorization ids, it lists every affected case,
including cases that share a photo (comparison pairs), the image files, the recordings to rewrite or delete and the
references to remove, and names what must be checked by hand (private reports and run records, results and review
CSVs, reviewer sheets, backups). It deletes nothing, and nothing is deleted automatically. The procedure: mark the authorization `revoked` (immediately stops
processing, recording and replay), run the impact check, then within 30 days remove the local files, references and
recordings it lists, bump `dataset_version` and record the resulting invalidation. Earlier reports are not silently
rewritten; they are marked superseded. Copies already processed by the provider cannot be recalled. Backups follow
the same deletion window where they exist; document where they are and who can access them.

### Provider boundary

Requests set `store: false` (unchanged). That is a request, not proof of zero retention. Before any live run on
consented data, a dated review of the provider's applicable terms is recorded in `provider_review` and approved by
the product owner separately, covering API storage controls, abuse-monitoring retention, account-level data
controls, endpoint- and feature-specific retention, and the limits of external deletion. Eligibility for special
retention controls is not assumed. The live benchmark's opt-in and spend cap are unchanged.

### Hybrid evaluation datasets (AI-generated garment renderings, H1-A4)

A hybrid evaluation dataset combines **real photographs of consenting adults** with **garment images rendered by an
image generator** for the evaluation. It is a separate, private `consented_evaluation` dataset, never part of
golden-v1. The approved list is in `evaluation/authorizationCore.cjs` (`HYBRID_DATASETS`); today it holds only
`hybrid-golden-v1-pilot` (three cases). Adding a dataset to it is a reviewed code change.

- **The real person keeps every requirement.** The personal photo needs participant consent and photographer
  permission exactly as above; every scope, date, revocation, record, hash and private-storage check applies. A
  generated garment never stands in for the person: the tooling refuses `ai_generated` for a case's personal photo
  (`generated_personal_photo`). Each case stays `consented_evaluation`, the most restrictive class of its images.
- **Generated garments:** `basis: ai_generated`, `identifiable_person: false` (required), and `copyright_record` naming
  the **generation-provenance and output-rights record**: generator and date, the original generation context,
  content-credential findings, the SHA-256 of the file as used, the applicable output terms, and the keeper's
  verification. A missing record is refused like any other (`permission_record_missing`). The basis is refused in
  every dataset not on the list, golden-v1 copies included. It is never recorded as an original photograph or as a
  public-licence image. A generated rendering is not withdrawable the way a person's photo is (no third party can
  withdraw it), but its entry can be revoked like any other.
- **What the code cannot check:** whether a generated image shows, or resembles, a real person. That is the keeper's
  verification, recorded in the provenance record and in `keeper_verification`.
- **Output rights:** OpenAI's Terms of Use (effective 1 January 2026) say that, "as between you and OpenAI, and to the
  extent permitted by applicable law", the user owns the Output and OpenAI assigns its rights "if any". This is not a
  guarantee of exclusive copyright: output may not be unique, and the assignment does not cover other users' similar
  output.
- **Keep the generated files as they are.** Use the original files (PNG stays PNG; the benchmark takes the type from
  the extension), so that their SHA-256 and content credentials stay intact. Normalisation drops metadata only in the
  request, never on disk.
- **What a human review means here:** reviewers rate the **rendered garments as shown**, and are told that the garment
  images are AI-generated. Views of "one garment" are renderings of an intended single fictional design, not
  verified identity of a physical garment; differences between views are documented, not corrected.
- **Reporting:** hybrid results stay separate from golden-v1: own dataset name, manifest fingerprint and reference
  set, never pooled with or counted towards golden-v1. They say nothing about real garment photographs, real fabric,
  physical garment identity or real-world accuracy, and three cases give no statistically reliable conclusion (every
  figure stays "too few to conclude").

The 45-case golden-v1 plan and its sourcing rules are unchanged.

## What your reviews make measurable

| Reviewed cases | What a report can then say |
|---|---|
| 0 | `Unavailable: insufficient human-reviewed ground truth` |
| 1 to 9 | Figures are shown and marked "too few to conclude". No regression is ever declared from them |
| 10 or more | Per-dimension exact agreement, agreement within one band and mean absolute error count as measured |
| 10 or more cases that state a confidence level | That level's agreement counts as measured. The confidence gap and the ordering need this for each level they compare |
| 10 or more cases of one garment mode | The figures for that mode count as measured. The plan has 21 single, 12 multi-view and 12 outfit cases for this reason |
| 10 or more cases of one Style DNA condition behind a figure | That figure is also reported for the condition on its own. With fewer it is unavailable for that condition, and only the figure labelled pooled exists |
| 10 or more outfit cases | Garment type accuracy and outfit note completeness count as measured |
| 10 or more comparison groups | One photo against several counts as measured |
| 10 or more cases with a second review | Agreement between reviewers, and the model's position within their range, count as measured |
| 10 or more cases that send Style DNA and return ratings | Shopping Advisor availability counts as measured. The mistargeted figure needs ten such cases with a usable block and a dimension below Excellent; the unrequested figure counts cases without Style DNA |

Every count is a count of cases. Running a case three times, or an outfit of
three items, does not add to it. An abstaining case (no person, no garment)
produces no ratings, so it adds to validity and abstention figures and not to
agreement.

The minimum is ten units per figure, and a difference between two reports counts
only when it exceeds the noise margin (`evaluation/README.md`). Thirty to fifty
cases spread over the three garment modes is a sensible first target; ten cases
of one kind tell you about that kind only.

## Keeping it honest

- A reference is changed only to correct a mistake in the review. Say what
  changed in `review_notes` and bump `dataset_version`. Never adjust a rating
  because the model disagreed, and never because another reviewer did.
- A rating is not ground truth in the sense a measurement is. Report agreement
  as "agreement with the reviewer", next to how far reviewers agree with each
  other, and never as "accuracy" without that context.
- An image is never swapped under a finished review. The validator, and a
  replay given `--images`, refuse a file whose hash changed; review it again.
  The hash ties the review to the image file. It does not tie a recording to
  it: run the live benchmark on the same files that were reviewed, and validate
  with `--images` right before it.
- A reference set that fails validation stops the evaluation. Nothing is skipped
  quietly.
- None of these rules can stop someone from typing a false review. They make
  sure it has to be a deliberate, attributable one: a named reviewer, a date and
  the hash of the file.

## Decisions

### Decided: only public-licence cases are scored, for now

Decided on 2026-11-17. Model output for `owned` and `approved_volunteer` photos
stays withheld from recordings, because the text describes a real person. Those
cases are counted as withheld and are not scored. The first golden dataset is
therefore built from `public_license` images: CC0 1.0 or CC BY 4.0, creator
authorised, with separate person rights for every identifiable person (decided
on 2026-11-19, see [Image rights and licences](#image-rights-and-licences)).
Site licences such as Unsplash's and Pexels' are not accepted on their own.

Nothing in the code needs to change for this: it is how the recorder already
behaves. Two alternatives were considered and not taken. Either would be a
privacy change and needs its own decision:

- store only the enumerated values for those cases (ratings, confidence, outfit
  garment types) and no text, so that ratings could be scored and grounding
  could not;
- keep full outputs for your own photos, locally, by explicit choice.

### Decided: images used under written permission (resolved by backlog H1-A3)

Written permission from a creator is not a public licence and is never recorded as `public_license`. An image
used under private written permission makes its case `consented_evaluation`, with the permission recorded per
image (`basis: written_permission`) in the private authorization ledger. See
[Consented evaluation datasets](#consented-evaluation-datasets-private-backlog-h1-a3).
