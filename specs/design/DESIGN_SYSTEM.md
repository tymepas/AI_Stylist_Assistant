# Verdict AI design system

Status: released, finalized for the current release (PR #25, merged 2026-12-02; refined in commit `d75eb05`). This document describes what is on `main` at `57492ea`. The tokens in `app/globals.css` and `tailwind.config.js` are the authority: where this document and they disagree, they are right. Superseded design notes: `specs/phase3/09_UI_SPECIFICATION.md` (Phase 3) and the first design section of the PR #25 description (a sage accent that was replaced before merge).

## Principles

- **Editorial and quiet.** A fashion magazine's restraint rather than a dashboard's density: one accent, generous space, serif display type.
- **The verdict is the hero of the report**, and its colour always comes with its name. Colour never carries meaning on its own.
- **Honest states.** Unavailable, limited and example content is labelled as such.
- **Accessible by default.** Visible focus, keyboard paths for every control, reduced motion respected.

## Colour

One dark theme: `:root` and `.dark` define the same values. Values are HSL components, used as `hsl(var(--token))`.

| Role | Token | Value | Use |
|---|---|---|---|
| Background | `--background` | 280 11% 7% | Warm obsidian page surface |
| Text | `--foreground` | 36 55% 90% | Ivory body text |
| Cards and popovers | `--card`, `--popover` | 300 8% 11.5%, 300 8% 13% | Raised plum-charcoal surfaces |
| Secondary, muted, accent | `--secondary`, `--muted`, `--accent` | 300 7% 16% to 18% | Quiet fills |
| Muted text | `--muted-foreground` | 32 14% 72% | Secondary text |
| Borders, inputs | `--border`, `--input` | 300 7% 21%, 27% | Hairlines and fields |
| Brand accent | `--primary`, `--gold` | 37 54% 64% | Champagne gold: primary actions, brand mark, section openers |
| Soft gold | `--gold-soft` | 37 45% 78% | Highlights |
| Focus ring | `--ring` | 37 70% 66% | Keyboard focus |
| Destructive | `--destructive` | 350 70% 64% | Delete actions |
| Decorative only | `--mauve`, `--terracotta` | 285 11% 55%, 12 38% 58% | Never used to say anything about a verdict or rating |

### Verdict tones

From most to least favourable, shared by verdict bands and rating badges through `lib/constants/verdictTones.ts`:

| Band | Token | Value | Hue |
|---|---|---|---|
| Highly Recommended | `--verdict-high` | 152 50% 60% | Emerald |
| Recommended | `--verdict-good` | 184 45% 60% | Teal |
| Consider Alternatives | `--verdict-caution` | 24 92% 66% | Orange |
| Not Recommended | `--verdict-low` | 350 78% 72% | Rose |

The tone classes are composed in `lib/`, so `tailwind.config.js` scans `lib/` as well as `app/` and `components/`; without that the verdict colours disappear from the build. `tests/design/contrast.test.ts` and `tests/design/tailwindContent.test.ts` guard contrast and that scan.

## Typography

- **Display:** Bodoni Moda (variable, with its optical-size axis and italics), class `.font-display`, for headings and the verdict itself; fallbacks Bodoni 72, Didot, Iowan Old Style, Georgia.
- **Text:** Inter, for everything else.
- Both are self-hosted by `next/font` (`app/layout.tsx`): the browser makes no request to a font CDN.
- **Labels:** `.eyebrow` is a 12 px uppercase label; `.eyebrow-gold` is the same in the brand colour, for section openers. Only short badges ("Example", "Optional") go smaller, at 11 px.

## Layout

- **One container.** `.page-shell` is the content container of every app page: up to 1,480 px wide, 1,640 px above a 2,200 px viewport. Readable line lengths come from paragraph widths, not from narrow pages.
- **No sideways scrolling** from 320 px to 2,560 px, checked by `e2e/layout.spec.ts`. Grids that hold truncating content use `grid-cols-1` (a `minmax(0, 1fr)` column) so a card can never widen a phone page.
- **Container queries** size the verdict header (`.verdict-header`) and rating cards (`.rating-card`) by their own width, not the viewport's, so the score and the verdict never overlap at any page width.

## Imagery

- The homepage hero is a local, AI-generated editorial portrait (`public/images/verdict-hero.webp`) with a detail inset (`verdict-hero-detail.webp`). Its alt text says it is AI-generated, and a caption says the example verdict beside it is for a separate sample garment.
- Provenance, processing and the remaining rights limitations are recorded in `specs/design/IMAGE_PROVENANCE.md`. **That record does not claim the image is copyright-free**, and nothing else should.
- Images are served unoptimised (`images.unoptimized` in `next.config.js`); the hero is sized to stay sharp at high pixel densities.

## Motion

- CSS first: entrances, the verdict reveal, meters, skeletons and progress use CSS animations with shared duration tokens (`--duration-fast` 160 ms, `--duration-base` 320 ms, `--duration-slow` 640 ms) and one easing curve. Framer Motion is used for step transitions.
- `prefers-reduced-motion: reduce` switches every CSS animation and transition off in one block in `app/globals.css`, and `MotionConfig reducedMotion="user"` in `app/providers.js` does the same for Framer Motion. No content depends on an animation having run. The hero uses CSS entrances rather than a script, so it is never invisible before hydration.

## Key surfaces

- **Homepage** (`app/page.tsx`): editorial split hero, how a verdict is reached, an example report and a feature overview, each example clearly labelled.
- **Dashboard studio** (`app/dashboard/page.tsx`): a wide feature panel with what to do next beside the profile state, then recent saved summaries, or labelled examples when there are none.
- **Analysis form** (`app/dashboard/analysis/page.tsx`): a step indicator, upload cards with camera and file inputs, the garment-mode selector, the occasion picker and a review step; on wide screens a "Your selections" summary sits beside the form.
- **Searchable occasion picker** (`components/fashion/OccasionPicker.tsx`, Radix Popover and cmdk): a button that opens a dialog, named with the current choice; grouped search results with keyboard support (arrows, Enter, Escape); one-tap common choices and Clear; screen-reader announcements of match counts. The value is always one of the 32 canonical labels.
- **Decision report hierarchy** (`components/fashion/DecisionReport.tsx`):
  1. the verdict header: band, score and the evidence note, beside the occasion context;
  2. the six ratings as a grid of cards, each with its reason, confidence, "Why this rating" evidence and any "Check this explanation" note;
  3. in outfit mode, a note on each outfit item; then what Verdict observed, beside what limited the assessment;
  4. things to consider, paired with what the analysis was based on;
  5. the Shopping Advisor, laid out by the number of suggestions (one wide card, or a row);
  6. the Save Summary panel and the actions.

  Optional sections sit inside `ReportSectionBoundary`, so one failing section does not take down the report.
- **History and Settings**: History lists saved summaries with the automatic-saving switch and states what a summary keeps and never keeps; Settings explains what is stored where. Both use the shared page width.
- **Confirmation dialogs** (`components/fashion/ConfirmDialog.tsx`, Radix AlertDialog): used before anything that cannot be undone, such as deleting saved summaries. Focus is trapped in the dialog and starts on Cancel; Escape cancels; after a deletion, focus returns to the page heading. Dialogs stay centred and on screen at every width.

## Accessibility

- Every interactive element has a visible `.focus-ring`.
- Status changes (saved, removed, could not save, unreadable data) are announced with `role="status"` or `role="alert"`.
- Bands and ratings are always shown as words; colour is supplementary.
- The navigation order is Dashboard, Style profile, New analysis, History, Settings, and is pinned by tests.

## Not in scope

The golden theme is final for the current release; no further redesign is planned. Changes to tokens should be small, reviewed against the contrast test, and recorded in `memory/CHANGELOG.md`.
