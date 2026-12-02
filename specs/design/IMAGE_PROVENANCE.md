# Homepage image provenance

The homepage hero uses two files. Both come from one AI-generated image.

| File | Purpose | Size |
| --- | --- | --- |
| `public/images/verdict-hero.webp` | Main hero portrait inside the arched frame (`app/page.tsx`) | 1122 × 1402, 62,752 bytes |
| `public/images/verdict-hero-detail.webp` | Garment-detail inset: gold front button, cuff buttons and bracelet | 400 × 400, 16,636 bytes |

## Source

- **What it is.** An editorial fashion portrait: a model in a camel tailored suit, an ivory silk shirt, gold hoop earrings, a gold chain and a gold bracelet, standing against a warm brown background.
- **Original file.** `Warm Gold Tailoring Portrait.webp`, supplied by the project owner on 2026-12-03.
  - Despite its `.webp` name, the file is a PNG: 1122 × 1402 pixels, 2,015,901 bytes.
  - SHA-256: `0501fd0f89412b1116a5282acb649267c8fabf5e63d62c5f8e3b4624beb8b3fb`.
  - A WebP copy of the same picture was also supplied: 125,980 bytes, SHA-256 `52b189085a615f8efa2a95399487dff319182ca06f16ef54bb5d3b71d3ee9283`. It is not the source of these files.
- **Content Credentials.** The original carries one C2PA manifest. Read from its text, it records:
  - Claim generator: "OpenAI Media Service API".
  - Software agent: "ChatGPT", version "gpt-image".
  - Digital source type: `trainedAlgorithmicMedia`, which is the IPTC term for content created by a generative model.
  - Actions: created, converted, and an unbound watermark.
  - Creation time: 2026-12-02T21:25:45Z (UTC).

  The signature was not cryptographically verified here.
- **Generation process.** On 2026-12-03 the project owner confirmed that the image was generated in a fresh ChatGPT conversation using only a text prompt. No reference photograph was attached.

  The file itself cannot show this. Its manifest lists no ingredient or input image, but the manifest of the previous, reference-based image did not list one either. This record therefore rests on the owner's confirmation, not on the metadata.

## Processing

The image was built from the lossless original, so the photograph went through one lossy encode, and nothing was upscaled. The script lives outside the repository, in `Verdict_UI_Redesign_Screenshots/final-asset/hero-image-build-script.cjs`.

- **Hero.** The full picture at its original 1122 × 1402, with no crop and no resize. It was saved as WebP at quality 82.
  - The picture is 4:5 to within 0.04%, the same shape as the hero frame, so `object-cover` shows all of it without distortion.
- **Detail.** A crop of the original at x 722, y 840, 400 × 400, showing the gold front button, cuff buttons and bracelet. It was saved as WebP at quality 85.
- **Not changed.** Nothing was retouched, recoloured or mirrored. The page applies no CSS filter or darkening overlay to either file.
- **Metadata.** WebP encoding removes the C2PA manifest and all other metadata. Keep the original file, with its credentials, outside the repository as the record of origin.
- **Placement.**
  - The face lies within about 56% to 72% of the picture's width and 13% to 28% of its height.
  - The example verdict card therefore sits at the upper left of the composition, over plain background.
  - `e2e/homepage.spec.ts` checks that neither the card nor the detail inset covers that region, at widths from 320 to 2560 px.
- **Unoptimised serving.** The project serves images unoptimised (`images.unoptimized` in `next.config.js`). The hero is about 2.8 times the widest frame it fills (about 400 CSS px), so it stays sharp at high pixel densities.

## Rights: remaining limitations

This document does not claim that the image is copyright-free.

- **Intended use.** On 2026-12-03 the project owner confirmed that the applicable account terms permit the intended use: the Verdict homepage hero.
- **Terms of use.** OpenAI's terms assign output to the user, subject to those terms and the law of each jurisdiction. Whether AI-generated output can be protected by copyright, and who would hold it, differs between jurisdictions.
- **Resemblance.** Any generated image can unintentionally resemble a real person, an existing photograph, or a commercial garment or jewellery design. No similarity search has been run.
- **Disclosure.** The alt text states that the image is AI-generated. A caption under the image states that it is editorial and that the example verdict is for a separate sample garment.

The project owner has approved the image for release with these general limitations recorded.

## Previous imagery

- **Previous AI-generated image.** "Editorial Portrait in Beige Pinstripes" was generated with an existing fashion photograph as visual inspiration. That photograph's rights were not verified, so the image was restricted to internal development. It has been replaced and is no longer in the repository.
- **Earlier Unsplash photographs.** `photo-1574015974293-817f0ebebb74` and `photo-1497997092403-f091fcf5b6c4` are no longer referenced by the homepage. `next.config.js` still allows `images.unsplash.com`; that setting has not been changed.
