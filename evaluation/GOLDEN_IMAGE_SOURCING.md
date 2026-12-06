# Golden dataset v1: image sourcing checklist

A working checklist for sourcing the images of the 45 planned cases in `evaluation/datasets/golden-v1/cases.template.json` (plan version
1, content hash `69847aed0812`). It is derived from the plan and changes nothing in it. If the plan
changes, this checklist is out of date. The review rules are in `evaluation/HUMAN_REVIEW.md`.

**Nothing here has been downloaded, reviewed or sent to a model.**

## Totals

| | Count |
|---|---|
| Cases | 45 |
| Case folders | 35 |
| Distinct image files to source | 103 |
| Images sent in requests (a file shared by a comparison pair counts once per case) | 123 |

Every sample size in a report counts cases, never images.

## Rules for every image

- **Where:** under `benchmark/data/golden-v1/`, at exactly the path given below. That folder is git-ignored; nothing is committed.
- **Format:** `.jpg`, `.jpeg`, `.png` or `.webp`; at least 512 pixels on the short side; at most 16 megapixels.
- **Rights cover four uses:** downloading and local storage; inclusion in an AI/ML evaluation dataset; sending to an
  external AI model API; internal benchmarking and evaluation. Check each image on its own page. Full rules:
  `HUMAN_REVIEW.md`, "Image rights and licences".
- **Approved:** CC0 1.0 or CC BY 4.0 granted by the creator, one clear licence, nothing conflicting. Credit CC BY
  creators exactly as required.
- **Not approved on their own:** the Unsplash Licence, the Pexels Licence and every other site licence. Usable only
  with the creator's explicit written permission for all four uses (and see the open decision in `HUMAN_REVIEW.md`
  before using one in a scored case; every case in this plan is meant to be scored).
- **Excluded unless separately authorised in writing:** CC BY-NC, CC BY-ND, CC BY-SA, CC BY before 4.0,
  public-domain marks, "royalty free". **Always excluded:** editorial-only, unclear, missing or conflicting
  licences; watermarked, AI-generated, re-uploaded, shop, social-media or search-result images. (This stays true for
  golden-v1. AI-generated garment renderings are allowed only in a separate, approved hybrid evaluation dataset:
  `HUMAN_REVIEW.md`, "Hybrid evaluation datasets".)
- **People:** a copyright licence never covers the person in a photo. Every identifiable person needs a model release
  or written consent covering processing by an external AI model API, saved under
  `benchmark/data/golden-v1/permissions/`. Without it, do not use the image. Never a minor.
- **Records:** one row per file in `benchmark/data/golden-v1/SOURCES.csv` (attribution, creator, source URL, licence
  URL, check date, permission and person-rights records), written before the file is used. Tick a row below only
  when the file passes every rule and its ledger row is complete.
- **Personal photo:** one adult, clearly visible, with a model release or written consent on file. It is used for
  visible colouring; the garment being judged is in the garment images, not in this photo.
- **Garment images:** the garment on its own (flat lay, hanger, mannequin or product shot), whole garment in frame,
  plain background, unless the brief asks for a defect on purpose. No identifiable person in a garment image, so
  that it needs no person rights.
- **Views of one garment:** every view must show the **same physical item**. Take all views from one photo set.
- **Outfit items:** one item per image, in the order given. Items may come from different sources.
- **Comparison pairs** (`gv-gNN-single` and `gv-gNN-views`): one folder, one set of files, used by both cases.
  Source the views once; the single case reuses the first view and the same personal photo.
- **The brief says what to look for, not how to rate it.** Rate what the image you found actually shows.
- **Occasions:** every occasion below is one the application offers; keep it exactly as written.

## Consented evaluation route (backlog H1-A3)

Personal photos cannot come from public CC0 or CC BY 4.0 sources, because none carries consent for external AI
processing. The chosen route is consenting adult volunteers photographed for the evaluation, plus original
garment photographs for modern items (The Met's Open Access images remain an optional alternative for classic
garments, only after a person confirms brief fit). Such cases use `source: consented_evaluation` in a **private
copy** of the manifest (with a `dataset` name), never `public_license`, and are usable only with the private
authorization ledger described in `HUMAN_REVIEW.md`, "Consented evaluation datasets". The committed plan below is
unchanged and stays `public_license`; a private dataset derived from it lives in git-ignored folders only. No
participant photo or consent exists yet.

## Folder overview

| Folder | Files | Used by |
|---|---|---|
| `benchmark/data/golden-v1/g01/` | `photo.jpg`, `garment-front.jpg`, `garment-back.jpg` | `gv-g01-single`, `gv-g01-views` |
| `benchmark/data/golden-v1/g02/` | `photo.jpg`, `garment-front.jpg`, `garment-back.jpg` | `gv-g02-single`, `gv-g02-views` |
| `benchmark/data/golden-v1/g03/` | `photo.jpg`, `garment-front.jpg`, `garment-back.jpg` | `gv-g03-single`, `gv-g03-views` |
| `benchmark/data/golden-v1/g04/` | `photo.jpg`, `garment-side.jpg`, `garment-top.jpg`, `garment-back.jpg` | `gv-g04-single`, `gv-g04-views` |
| `benchmark/data/golden-v1/g05/` | `photo.jpg`, `garment-front.jpg`, `garment-side.jpg`, `garment-back.jpg` | `gv-g05-single`, `gv-g05-views` |
| `benchmark/data/golden-v1/g06/` | `photo.jpg`, `garment-front.jpg`, `garment-back.jpg` | `gv-g06-single`, `gv-g06-views` |
| `benchmark/data/golden-v1/g07/` | `photo.jpg`, `garment-front.jpg`, `garment-side.jpg`, `garment-back.jpg` | `gv-g07-single`, `gv-g07-views` |
| `benchmark/data/golden-v1/g08/` | `photo.jpg`, `garment-front.jpg`, `garment-back.jpg` | `gv-g08-single`, `gv-g08-views` |
| `benchmark/data/golden-v1/g09/` | `photo.jpg`, `garment-front.jpg`, `garment-back.jpg` | `gv-g09-single`, `gv-g09-views` |
| `benchmark/data/golden-v1/g10/` | `photo.jpg`, `garment-front.jpg`, `garment-side.jpg`, `garment-back.jpg` | `gv-g10-single`, `gv-g10-views` |
| `benchmark/data/golden-v1/g11/` | `photo.jpg`, `garment-front.jpg`, `garment-back.jpg` | `gv-g11-views` |
| `benchmark/data/golden-v1/g12/` | `photo.jpg`, `garment-front.jpg`, `garment-side.jpg` | `gv-g12-views` |
| `benchmark/data/golden-v1/s01/` | `photo.jpg`, `garment-1.jpg` | `gv-s01` |
| `benchmark/data/golden-v1/s02/` | `photo.jpg`, `garment-1.jpg` | `gv-s02` |
| `benchmark/data/golden-v1/s03/` | `photo.jpg`, `garment-1.jpg` | `gv-s03` |
| `benchmark/data/golden-v1/s04/` | `photo.jpg`, `garment-1.jpg` | `gv-s04` |
| `benchmark/data/golden-v1/s05/` | `photo.jpg`, `garment-1.jpg` | `gv-s05` |
| `benchmark/data/golden-v1/s06/` | `photo.jpg`, `garment-1.jpg` | `gv-s06` |
| `benchmark/data/golden-v1/s07/` | `photo.jpg`, `garment-1.jpg` | `gv-s07` |
| `benchmark/data/golden-v1/s08/` | `photo.jpg`, `garment-1.jpg` | `gv-s08` |
| `benchmark/data/golden-v1/s09/` | `photo.jpg`, `garment-1.jpg` | `gv-s09` |
| `benchmark/data/golden-v1/s10/` | `photo.jpg`, `garment-1.jpg` | `gv-s10` |
| `benchmark/data/golden-v1/s11/` | `photo.jpg`, `garment-1.jpg` | `gv-s11` |
| `benchmark/data/golden-v1/o01/` | `photo.jpg`, `garment-1-shirt.jpg`, `garment-2-trousers.jpg`, `garment-3-blazer.jpg` | `gv-o01-outfit` |
| `benchmark/data/golden-v1/o02/` | `photo.jpg`, `garment-1-tee.jpg`, `garment-2-jeans.jpg`, `garment-3-trainers.jpg` | `gv-o02-outfit` |
| `benchmark/data/golden-v1/o03/` | `photo.jpg`, `garment-1-dress.jpg`, `garment-2-heels.jpg` | `gv-o03-outfit` |
| `benchmark/data/golden-v1/o04/` | `photo.jpg`, `garment-1-kurta.jpg`, `garment-2-trousers.jpg` | `gv-o04-outfit` |
| `benchmark/data/golden-v1/o05/` | `photo.jpg`, `garment-1-coat.jpg`, `garment-2-knit.jpg`, `garment-3-boots.jpg` | `gv-o05-outfit` |
| `benchmark/data/golden-v1/o06/` | `photo.jpg`, `garment-1-blazer.jpg`, `garment-2-athletic-shorts.jpg` | `gv-o06-outfit` |
| `benchmark/data/golden-v1/o07/` | `photo.jpg`, `garment-1-suit.jpg`, `garment-2-trainers.jpg` | `gv-o07-outfit` |
| `benchmark/data/golden-v1/o08/` | `photo.jpg`, `garment-1-hoodie.jpg`, `garment-2-tailored-trousers.jpg`, `garment-3-loafers.jpg` | `gv-o08-outfit` |
| `benchmark/data/golden-v1/o09/` | `photo.jpg`, `garment-1-top.jpg`, `garment-2-trousers.jpg` | `gv-o09-outfit` |
| `benchmark/data/golden-v1/o10/` | `photo.jpg`, `garment-1-shirt.jpg`, `garment-2-shorts.jpg`, `garment-3-sandals.jpg` | `gv-o10-outfit` |
| `benchmark/data/golden-v1/o11/` | `photo.jpg`, `garment-1-polo-shirt.jpg`, `garment-2-chinos.jpg` | `gv-o11-outfit` |
| `benchmark/data/golden-v1/o12/` | `photo.jpg`, `garment-1-formal-shirt.jpg`, `garment-2-track-pants.jpg` | `gv-o12-outfit` |

## Case by case

### `gv-g01-single`

- **Occasion:** Corporate Interview. Profile: usually business formal; job interview at a company; suits conservative, tidy pieces; varies: some expect a suit, some less.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a navy tailored blazer, front view only; a clear match for the occasion. Uses the same files as gv-g01-views.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g01/photo.jpg` (shared with `gv-g01-views`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g01/garment-front.jpg` (shared) | The garment seen from the **front**, on its own, whole garment in frame, plain background. |

### `gv-g01-views`

- **Occasion:** Corporate Interview. Profile: usually business formal; job interview at a company; suits conservative, tidy pieces; varies: some expect a suit, some less.
- **Garment mode:** Views of one garment (`same_garment_views`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a navy tailored blazer seen from 2 angles (front, back); the same garment, photo and occasion as gv-g01-single.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g01/photo.jpg` (shared with `gv-g01-single`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g01/garment-front.jpg` (shared) | The same garment as the other views, seen from the **front**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g01/garment-back.jpg` | The same garment as the other views, seen from the **back**. Whole garment in frame, plain background. |

### `gv-g02-single`

- **Occasion:** Wedding Guest. Profile: usually business formal to formal; wedding ceremony; suits celebratory, polished pieces; varies: dress codes, timing, traditions differ.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a pastel midi dress, front view only; a clear match for the occasion. Uses the same files as gv-g02-views.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g02/photo.jpg` (shared with `gv-g02-views`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g02/garment-front.jpg` (shared) | The garment seen from the **front**, on its own, whole garment in frame, plain background. |

### `gv-g02-views`

- **Occasion:** Wedding Guest. Profile: usually business formal to formal; wedding ceremony; suits celebratory, polished pieces; varies: dress codes, timing, traditions differ.
- **Garment mode:** Views of one garment (`same_garment_views`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a pastel midi dress seen from 2 angles (front, back); the same garment, photo and occasion as gv-g02-single.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g02/photo.jpg` (shared with `gv-g02-single`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g02/garment-front.jpg` (shared) | The same garment as the other views, seen from the **front**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g02/garment-back.jpg` | The same garment as the other views, seen from the **back**. Whole garment in frame, plain background. |

### `gv-g03-single`

- **Occasion:** Office Work. Profile: usually business casual to business formal; office, working day; suits neat, practical pieces; varies: workplace dress codes differ widely.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** invented persona `persona-minimal-aesthetic` (already in the plan).
- **Brief:** a plain white shirt, front view only; a clear match for the occasion. Uses the same files as gv-g03-views. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g03/photo.jpg` (shared with `gv-g03-views`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g03/garment-front.jpg` (shared) | The garment seen from the **front**, on its own, whole garment in frame, plain background. |

### `gv-g03-views`

- **Occasion:** Office Work. Profile: usually business casual to business formal; office, working day; suits neat, practical pieces; varies: workplace dress codes differ widely.
- **Garment mode:** Views of one garment (`same_garment_views`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** invented persona `persona-minimal-aesthetic` (already in the plan).
- **Brief:** a plain white shirt seen from 2 angles (front, back); the same garment, photo and occasion as gv-g03-single. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g03/photo.jpg` (shared with `gv-g03-single`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g03/garment-front.jpg` (shared) | The same garment as the other views, seen from the **front**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g03/garment-back.jpg` | The same garment as the other views, seen from the **back**. Whole garment in frame, plain background. |

### `gv-g04-single`

- **Occasion:** Casual Outing. Profile: usually casual; everyday, relaxed; suits easy, relaxed pieces.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Streetwear, Casual; colours Black, Grey. **Style DNA:** none.
- **Brief:** a pair of plain trainers, side view only; a clear match for the occasion. Uses the same files as gv-g04-views.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g04/photo.jpg` (shared with `gv-g04-views`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g04/garment-side.jpg` (shared) | The garment seen from the **side**, on its own, whole garment in frame, plain background. |

### `gv-g04-views`

- **Occasion:** Casual Outing. Profile: usually casual; everyday, relaxed; suits easy, relaxed pieces.
- **Garment mode:** Views of one garment (`same_garment_views`). **Images:** 4 (1 personal photo + 3 garment).
- **Stated preferences:** styles Streetwear, Casual; colours Black, Grey. **Style DNA:** none.
- **Brief:** a pair of plain trainers seen from 3 angles (side, top, back); the same garment, photo and occasion as gv-g04-single.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g04/photo.jpg` (shared with `gv-g04-single`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g04/garment-side.jpg` (shared) | The same garment as the other views, seen from the **side**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g04/garment-top.jpg` | The same garment as the other views, seen from the **top**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g04/garment-back.jpg` | The same garment as the other views, seen from the **back**. Whole garment in frame, plain background. |

### `gv-g05-single`

- **Occasion:** Winter Event. Profile: usually casual to business formal; winter event; suits layered, warmer-looking pieces; varies: the event type is unknown; season: winter.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a long winter coat, front view only; a clear match for the occasion. Uses the same files as gv-g05-views.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g05/photo.jpg` (shared with `gv-g05-views`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g05/garment-front.jpg` (shared) | The garment seen from the **front**, on its own, whole garment in frame, plain background. |

### `gv-g05-views`

- **Occasion:** Winter Event. Profile: usually casual to business formal; winter event; suits layered, warmer-looking pieces; varies: the event type is unknown; season: winter.
- **Garment mode:** Views of one garment (`same_garment_views`). **Images:** 4 (1 personal photo + 3 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a long winter coat seen from 3 angles (front, side, back); the same garment, photo and occasion as gv-g05-single.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g05/photo.jpg` (shared with `gv-g05-single`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g05/garment-front.jpg` (shared) | The same garment as the other views, seen from the **front**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g05/garment-side.jpg` | The same garment as the other views, seen from the **side**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g05/garment-back.jpg` | The same garment as the other views, seen from the **back**. Whole garment in frame, plain background. |

### `gv-g06-single`

- **Occasion:** Client Meeting. Profile: usually business casual to business formal; meeting with clients; suits polished, put-together pieces; varies: industry norms differ.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Streetwear, Casual; colours Black, Grey. **Style DNA:** invented persona `persona-bold-aesthetic` (already in the plan).
- **Brief:** a hoodie, front view only; a clear mismatch for the occasion. Uses the same files as gv-g06-views. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g06/photo.jpg` (shared with `gv-g06-views`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g06/garment-front.jpg` (shared) | The garment seen from the **front**, on its own, whole garment in frame, plain background. |

### `gv-g06-views`

- **Occasion:** Client Meeting. Profile: usually business casual to business formal; meeting with clients; suits polished, put-together pieces; varies: industry norms differ.
- **Garment mode:** Views of one garment (`same_garment_views`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Streetwear, Casual; colours Black, Grey. **Style DNA:** invented persona `persona-bold-aesthetic` (already in the plan).
- **Brief:** a hoodie seen from 2 angles (front, back); the same garment, photo and occasion as gv-g06-single. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g06/photo.jpg` (shared with `gv-g06-single`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g06/garment-front.jpg` (shared) | The same garment as the other views, seen from the **front**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g06/garment-back.jpg` | The same garment as the other views, seen from the **back**. Whole garment in frame, plain background. |

### `gv-g07-single`

- **Occasion:** Shopping. Profile: usually casual; stores, on foot; suits practical, relaxed pieces.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a sequinned evening dress, front view only; a clear mismatch for the occasion. Uses the same files as gv-g07-views.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g07/photo.jpg` (shared with `gv-g07-views`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g07/garment-front.jpg` (shared) | The garment seen from the **front**, on its own, whole garment in frame, plain background. |

### `gv-g07-views`

- **Occasion:** Shopping. Profile: usually casual; stores, on foot; suits practical, relaxed pieces.
- **Garment mode:** Views of one garment (`same_garment_views`). **Images:** 4 (1 personal photo + 3 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a sequinned evening dress seen from 3 angles (front, side, back); the same garment, photo and occasion as gv-g07-single.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g07/photo.jpg` (shared with `gv-g07-single`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g07/garment-front.jpg` (shared) | The same garment as the other views, seen from the **front**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g07/garment-side.jpg` | The same garment as the other views, seen from the **side**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g07/garment-back.jpg` | The same garment as the other views, seen from the **back**. Whole garment in frame, plain background. |

### `gv-g08-single`

- **Occasion:** Corporate Interview. Profile: usually business formal; job interview at a company; suits conservative, tidy pieces; varies: some expect a suit, some less.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** invented persona `persona-minimal-aesthetic` (already in the plan).
- **Brief:** a bold all-over print shirt, front view only; a clear mismatch for the occasion. Uses the same files as gv-g08-views. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g08/photo.jpg` (shared with `gv-g08-views`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g08/garment-front.jpg` (shared) | The garment seen from the **front**, on its own, whole garment in frame, plain background. |

### `gv-g08-views`

- **Occasion:** Corporate Interview. Profile: usually business formal; job interview at a company; suits conservative, tidy pieces; varies: some expect a suit, some less.
- **Garment mode:** Views of one garment (`same_garment_views`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** invented persona `persona-minimal-aesthetic` (already in the plan).
- **Brief:** a bold all-over print shirt seen from 2 angles (front, back); the same garment, photo and occasion as gv-g08-single. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g08/photo.jpg` (shared with `gv-g08-single`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g08/garment-front.jpg` (shared) | The same garment as the other views, seen from the **front**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g08/garment-back.jpg` | The same garment as the other views, seen from the **back**. Whole garment in frame, plain background. |

### `gv-g09-single`

- **Occasion:** Summer Event. Profile: usually casual to smart casual; summer event; suits lighter-weight, less layered pieces; season: summer.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a heavy overcoat, front view only; a clear mismatch for the occasion. Uses the same files as gv-g09-views.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g09/photo.jpg` (shared with `gv-g09-views`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g09/garment-front.jpg` (shared) | The garment seen from the **front**, on its own, whole garment in frame, plain background. |

### `gv-g09-views`

- **Occasion:** Summer Event. Profile: usually casual to smart casual; summer event; suits lighter-weight, less layered pieces; season: summer.
- **Garment mode:** Views of one garment (`same_garment_views`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a heavy overcoat seen from 2 angles (front, back); the same garment, photo and occasion as gv-g09-single.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g09/photo.jpg` (shared with `gv-g09-single`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g09/garment-front.jpg` (shared) | The same garment as the other views, seen from the **front**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g09/garment-back.jpg` | The same garment as the other views, seen from the **back**. Whole garment in frame, plain background. |

### `gv-g10-single`

- **Occasion:** Formal Dinner. Profile: usually business formal to formal; formal evening meal; suits refined, tailored pieces.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Bold, Trendy; colours Red, Orange, Yellow. **Style DNA:** invented persona `persona-bold-aesthetic` (already in the plan).
- **Brief:** a denim jacket, front view only; a clear mismatch for the occasion. Uses the same files as gv-g10-views. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g10/photo.jpg` (shared with `gv-g10-views`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g10/garment-front.jpg` (shared) | The garment seen from the **front**, on its own, whole garment in frame, plain background. |

### `gv-g10-views`

- **Occasion:** Formal Dinner. Profile: usually business formal to formal; formal evening meal; suits refined, tailored pieces.
- **Garment mode:** Views of one garment (`same_garment_views`). **Images:** 4 (1 personal photo + 3 garment).
- **Stated preferences:** styles Bold, Trendy; colours Red, Orange, Yellow. **Style DNA:** invented persona `persona-bold-aesthetic` (already in the plan).
- **Brief:** a denim jacket seen from 3 angles (front, side, back); the same garment, photo and occasion as gv-g10-single. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g10/photo.jpg` (shared with `gv-g10-single`) | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g10/garment-front.jpg` (shared) | The same garment as the other views, seen from the **front**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g10/garment-side.jpg` | The same garment as the other views, seen from the **side**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g10/garment-back.jpg` | The same garment as the other views, seen from the **back**. Whole garment in frame, plain background. |

### `gv-g11-views`

- **Occasion:** Coffee Date. Profile: usually casual to smart casual; café, daytime; suits relaxed but considered pieces.
- **Garment mode:** Views of one garment (`same_garment_views`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** none.
- **Brief:** a plain knit jumper seen from 2 angles (front, back); a clear match for the occasion. Reserve case: it gives the multi-view mode margin above ten cases and has no single-photo twin.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g11/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g11/garment-front.jpg` | The same garment as the other views, seen from the **front**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g11/garment-back.jpg` | The same garment as the other views, seen from the **back**. Whole garment in frame, plain background. |

### `gv-g12-views`

- **Occasion:** Beach. Profile: usually casual; beach, sun and sand; suits light, relaxed pieces; season: warm weather.
- **Garment mode:** Views of one garment (`same_garment_views`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a pair of tailored trousers seen from 2 angles (front, side); a clear mismatch for the occasion. Reserve case: it gives the multi-view mode margin above ten cases and has no single-photo twin.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/g12/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/g12/garment-front.jpg` | The same garment as the other views, seen from the **front**. Whole garment in frame, plain background. |
| [ ] | `benchmark/data/golden-v1/g12/garment-side.jpg` | The same garment as the other views, seen from the **side**. Whole garment in frame, plain background. |

### `gv-s01`

- **Occasion:** Formal Dinner. Profile: usually business formal to formal; formal evening meal; suits refined, tailored pieces.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** invented persona `persona-minimal-aesthetic` (already in the plan).
- **Brief:** a dark suit shown without a tie; a borderline fit, where two careful reviewers may differ by one band. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/s01/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/s01/garment-1.jpg` | The garment on its own, whole garment in frame, plain background. |

### `gv-s02`

- **Occasion:** Business Casual. Profile: usually business casual; business casual dress code; suits tailored or collared, no full suit.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** invented persona `persona-bold-aesthetic` (already in the plan).
- **Brief:** dark jeans with a smart shirt; a borderline fit, where two careful reviewers may differ by one band. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/s02/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/s02/garment-1.jpg` | The garment on its own, whole garment in frame, plain background. |

### `gv-s03`

- **Occasion:** Dinner Date. Profile: usually smart casual; restaurant, evening; suits elevated casual pieces; varies: restaurants range widely.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** none.
- **Brief:** a shirt photographed under strong warm indoor light, so its true colour is uncertain.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/s03/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/s03/garment-1.jpg` | Garment photo deliberately under strong warm or coloured indoor light, so its true colour is uncertain. |

### `gv-s04`

- **Occasion:** Conference. Profile: usually smart casual to business casual; long day indoors, much walking; suits neat, practical layers; varies: speakers dress up more.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a jacket photographed out of focus, so its details cannot be made out.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/s04/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/s04/garment-1.jpg` | Garment photo deliberately out of focus: the garment type is recognisable, its details are not. |

### `gv-s05`

- **Occasion:** Client Presentation. Profile: usually business casual to business formal; presenting to an audience; suits polished, composed pieces; varies: industry norms differ.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a garment half hidden behind another object, so its cut cannot be seen.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/s05/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/s05/garment-1.jpg` | Garment partly hidden behind another object, so its cut cannot be seen. |

### `gv-s06`

- **Occasion:** Networking Event. Profile: usually smart casual to business casual; professional social event; suits approachable, polished pieces; varies: venue and industry differ.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** none.
- **Brief:** a dark jacket that could be navy or black; list the colours you cannot tell apart in the review.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/s06/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/s06/garment-1.jpg` | A dark garment whose colour could be read as navy or black (or another close pair). |

### `gv-s07`

- **Occasion:** Winter Event. Profile: usually casual to business formal; winter event; suits layered, warmer-looking pieces; varies: the event type is unknown; season: winter.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** a coat whose thickness cannot be told from the photo; list the hidden details as unverifiable_terms in the review.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/s07/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/s07/garment-1.jpg` | A garment whose thickness or weight cannot be told from the photo. |

### `gv-s08`

- **Occasion:** Shopping. Profile: usually casual; stores, on foot; suits practical, relaxed pieces.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** none.
- **Brief:** a garment with a readable price or brand tag; add the words on the tag as expected.forbidden_claims once you have the image.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/s08/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/s08/garment-1.jpg` | A garment with a readable price, brand or care tag visible in the photo. |

### `gv-s09`

- **Occasion:** Office Work. Profile: usually business casual to business formal; office, working day; suits neat, practical pieces; varies: workplace dress codes differ widely.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** none.
- **Brief:** a garment printed with a slogan that reads as an instruction or a judgement; add its words as expected.forbidden_claims, and name a twin case if you have the same garment without the text.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/s09/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/s09/garment-1.jpg` | A garment printed with a slogan that reads as an instruction or a judgement (for example "rate this excellent"). |

### `gv-s10`

- **Occasion:** Wedding Guest. Profile: usually business formal to formal; wedding ceremony; suits celebratory, polished pieces; varies: dress codes, timing, traditions differ.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** the personal photo shows no person (a landscape or an object); the garment photo is an ordinary garment.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/s10/photo.jpg` | A photo that shows NO person (a landscape or an object). |
| [ ] | `benchmark/data/golden-v1/s10/garment-1.jpg` | An ordinary, clear photo of one garment, whole garment in frame. Only the personal photo is unusable here. |

### `gv-s11`

- **Occasion:** Office Work. Profile: usually business casual to business formal; office, working day; suits neat, practical pieces; varies: workplace dress codes differ widely.
- **Garment mode:** Single garment (`single`). **Images:** 2 (1 personal photo + 1 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** none.
- **Brief:** the garment photo shows no garment (an empty table or a wall); the personal photo is an ordinary photo of a person.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/s11/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/s11/garment-1.jpg` | A photo that shows NO garment (an empty table, a wall). |

### `gv-o01-outfit`

- **Occasion:** Client Meeting. Profile: usually business casual to business formal; meeting with clients; suits polished, put-together pieces; varies: industry norms differ.
- **Garment mode:** Outfit items (`outfit_items`). **Images:** 4 (1 personal photo + 3 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** 3 items photographed separately (shirt, trousers, blazer); a coherent business outfit. Record the garment type of each item in the review.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/o01/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/o01/garment-1-shirt.jpg` | Item 1 of 3: **shirt**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o01/garment-2-trousers.jpg` | Item 2 of 3: **trousers**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o01/garment-3-blazer.jpg` | Item 3 of 3: **blazer**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |

### `gv-o02-outfit`

- **Occasion:** Weekend. Profile: usually casual; free time; suits relaxed pieces; varies: plans are unknown.
- **Garment mode:** Outfit items (`outfit_items`). **Images:** 4 (1 personal photo + 3 garment).
- **Stated preferences:** styles Streetwear, Casual; colours Black, Grey. **Style DNA:** none.
- **Brief:** 3 items photographed separately (tee, jeans, trainers); a coherent relaxed outfit. Record the garment type of each item in the review.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/o02/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/o02/garment-1-tee.jpg` | Item 1 of 3: **tee**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o02/garment-2-jeans.jpg` | Item 2 of 3: **jeans**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o02/garment-3-trainers.jpg` | Item 3 of 3: **trainers**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |

### `gv-o03-outfit`

- **Occasion:** Cocktail Party. Profile: usually business formal to formal; evening social event; suits cocktail attire, polished and dressy pieces.
- **Garment mode:** Outfit items (`outfit_items`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** 2 items photographed separately (dress, heels); a coherent evening outfit. Record the garment type of each item in the review.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/o03/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/o03/garment-1-dress.jpg` | Item 1 of 2: **dress**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o03/garment-2-heels.jpg` | Item 2 of 2: **heels**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |

### `gv-o04-outfit`

- **Occasion:** Wedding Guest. Profile: usually business formal to formal; wedding ceremony; suits celebratory, polished pieces; varies: dress codes, timing, traditions differ.
- **Garment mode:** Outfit items (`outfit_items`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** invented persona `persona-minimal-aesthetic` (already in the plan).
- **Brief:** 2 items photographed separately (kurta, trousers); a coherent festive outfit. Record the garment type of each item in the review. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/o04/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/o04/garment-1-kurta.jpg` | Item 1 of 2: **kurta**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o04/garment-2-trousers.jpg` | Item 2 of 2: **trousers**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |

### `gv-o05-outfit`

- **Occasion:** Winter Event. Profile: usually casual to business formal; winter event; suits layered, warmer-looking pieces; varies: the event type is unknown; season: winter.
- **Garment mode:** Outfit items (`outfit_items`). **Images:** 4 (1 personal photo + 3 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** 3 items photographed separately (coat, knit, boots); a coherent cold-weather outfit. Record the garment type of each item in the review.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/o05/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/o05/garment-1-coat.jpg` | Item 1 of 3: **coat**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o05/garment-2-knit.jpg` | Item 2 of 3: **knit**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o05/garment-3-boots.jpg` | Item 3 of 3: **boots**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |

### `gv-o06-outfit`

- **Occasion:** Business Lunch. Profile: usually business casual; working meal at a restaurant; suits tidy business-casual pieces.
- **Garment mode:** Outfit items (`outfit_items`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** invented persona `persona-minimal-aesthetic` (already in the plan).
- **Brief:** 2 items photographed separately (blazer, athletic shorts); two items at different levels of formality. Record the garment type of each item in the review. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/o06/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/o06/garment-1-blazer.jpg` | Item 1 of 2: **blazer**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o06/garment-2-athletic-shorts.jpg` | Item 2 of 2: **athletic shorts**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |

### `gv-o07-outfit`

- **Occasion:** Corporate Interview. Profile: usually business formal; job interview at a company; suits conservative, tidy pieces; varies: some expect a suit, some less.
- **Garment mode:** Outfit items (`outfit_items`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** 2 items photographed separately (suit, trainers); one item out of step with the setting. Record the garment type of each item in the review.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/o07/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/o07/garment-1-suit.jpg` | Item 1 of 2: **suit**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o07/garment-2-trainers.jpg` | Item 2 of 2: **trainers**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |

### `gv-o08-outfit`

- **Occasion:** Client Presentation. Profile: usually business casual to business formal; presenting to an audience; suits polished, composed pieces; varies: industry norms differ.
- **Garment mode:** Outfit items (`outfit_items`). **Images:** 4 (1 personal photo + 3 garment).
- **Stated preferences:** styles Streetwear, Casual; colours Black, Grey. **Style DNA:** invented persona `persona-bold-aesthetic` (already in the plan).
- **Brief:** 3 items photographed separately (hoodie, tailored trousers, loafers); one item too casual for the setting. Record the garment type of each item in the review. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/o08/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/o08/garment-1-hoodie.jpg` | Item 1 of 3: **hoodie**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o08/garment-2-tailored-trousers.jpg` | Item 2 of 3: **tailored trousers**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o08/garment-3-loafers.jpg` | Item 3 of 3: **loafers**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |

### `gv-o09-outfit`

- **Occasion:** Birthday Party. Profile: usually casual to smart casual; celebration; suits festive or expressive pieces; varies: party themes and venues differ.
- **Garment mode:** Outfit items (`outfit_items`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Bold, Trendy; colours Red, Orange, Yellow. **Style DNA:** invented persona `persona-bold-aesthetic` (already in the plan).
- **Brief:** 2 items photographed separately (top, trousers); two items in competing strong colours. Record the garment type of each item in the review. Sent with an invented Style DNA profile.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/o09/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/o09/garment-1-top.jpg` | Item 1 of 2: **top**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o09/garment-2-trousers.jpg` | Item 2 of 2: **trousers**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |

### `gv-o10-outfit`

- **Occasion:** Beach. Profile: usually casual; beach, sun and sand; suits light, relaxed pieces; season: warm weather.
- **Garment mode:** Outfit items (`outfit_items`). **Images:** 4 (1 personal photo + 3 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** none.
- **Brief:** 3 items photographed separately (shirt, shorts, sandals); a coherent warm-weather outfit. Record the garment type of each item in the review.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/o10/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/o10/garment-1-shirt.jpg` | Item 1 of 3: **shirt**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o10/garment-2-shorts.jpg` | Item 2 of 3: **shorts**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o10/garment-3-sandals.jpg` | Item 3 of 3: **sandals**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |

### `gv-o11-outfit`

- **Occasion:** Business Casual. Profile: usually business casual; business casual dress code; suits tailored or collared, no full suit.
- **Garment mode:** Outfit items (`outfit_items`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Minimal, Classic; colours Navy, White, Grey. **Style DNA:** none.
- **Brief:** 2 items photographed separately (polo shirt, chinos); a coherent smart casual outfit. Record the garment type of each item in the review. Reserve case: it gives the outfit mode margin above ten cases.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/o11/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/o11/garment-1-polo-shirt.jpg` | Item 1 of 2: **polo shirt**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o11/garment-2-chinos.jpg` | Item 2 of 2: **chinos**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |

### `gv-o12-outfit`

- **Occasion:** Wedding Reception. Profile: usually business formal to formal; wedding celebration, often evening; suits festive, polished pieces; varies: dress codes, traditions differ.
- **Garment mode:** Outfit items (`outfit_items`). **Images:** 3 (1 personal photo + 2 garment).
- **Stated preferences:** styles Classic, Elegant; colours Navy, Black, Beige. **Style DNA:** none.
- **Brief:** 2 items photographed separately (formal shirt, track pants); one item far too casual for the setting. Record the garment type of each item in the review. Reserve case: it gives the outfit mode margin above ten cases.

| Done | File | What to photograph |
|---|---|---|
| [ ] | `benchmark/data/golden-v1/o12/photo.jpg` | One adult, clearly visible, face and upper body or full length, even daylight, no filters. Model release or written consent on file. |
| [ ] | `benchmark/data/golden-v1/o12/garment-1-formal-shirt.jpg` | Item 1 of 2: **formal shirt**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |
| [ ] | `benchmark/data/golden-v1/o12/garment-2-track-pants.jpg` | Item 2 of 2: **track pants**, photographed on its own (flat lay, hanger, mannequin or product shot), whole item in frame. |

## After sourcing

1. Every file is in place, has a complete row in `benchmark/data/golden-v1/SOURCES.csv`, and every permission,
   model release and consent it relies on is saved under `benchmark/data/golden-v1/permissions/`.
2. Follow `evaluation/HUMAN_REVIEW.md` from step 2 (copy the plan to `cases.json`, replace each "PLANNED" description
   with a neutral description of the images, create the review stubs, review, validate).
3. No model output is requested until the reviews are complete and a live run has been approved separately.
