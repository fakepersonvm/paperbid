---
name: Paperbid
description: Paper trading for paid media, sold as a 1960s long-copy print campaign laid on Genesist Labs black.
colors:
  table-black: "#09090b"
  on-black: "#e8e6e3"
  on-black-muted: "#a8a4b0"
  coated-cream: "#f2ede2"
  cream-shade: "#e6dfcf"
  ink: "#131116"
  ink-copy: "#36323c"
  ink-quiet: "#5c5763"
  page-rule: "#c8bfac"
  house-violet: "#6a4bec"
  house-violet-deep: "#5638d6"
  house-violet-on-black: "#a592ff"
  button-paper: "#fbf9f4"
typography:
  display:
    fontFamily: "Libre Caslon Display, Iowan Old Style, Georgia, serif"
    fontSize: "clamp(2.5rem, 5.6vw, 4.5rem)"
    fontWeight: 400
    lineHeight: 1.02
    letterSpacing: "-0.012em"
  headline:
    fontFamily: "Libre Caslon Display, Iowan Old Style, Georgia, serif"
    fontSize: "clamp(2.2rem, 4.4vw, 3.6rem)"
    fontWeight: 400
    lineHeight: 1.02
    letterSpacing: "-0.012em"
  title:
    fontFamily: "Libre Caslon Display, Iowan Old Style, Georgia, serif"
    fontSize: "1.75rem"
    fontWeight: 400
    lineHeight: 1.02
    letterSpacing: "-0.012em"
  body:
    fontFamily: "Libre Caslon Text, Iowan Old Style, Georgia, serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.6
    fontFeature: "'lnum' 1"
  run-in:
    fontFamily: "Libre Caslon Text, Iowan Old Style, Georgia, serif"
    fontSize: "1.0625rem"
    fontWeight: 700
    lineHeight: 1.6
  caption:
    fontFamily: "Libre Caslon Text, Iowan Old Style, Georgia, serif"
    fontSize: "0.88rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Work Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0.28em"
  button:
    fontFamily: "Work Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "0.22em"
  wordmark:
    fontFamily: "Work Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "1.05rem"
    fontWeight: 300
    lineHeight: 1.2
    letterSpacing: "0.42em"
  figures:
    fontFamily: "Libre Caslon Text, Iowan Old Style, Georgia, serif"
    fontSize: "0.95rem"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "'tnum' 1, 'lnum' 1"
  code:
    fontFamily: "Fragment Mono, ui-monospace, monospace"
    fontSize: "0.86rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  none: "0px"
spacing:
  page-gutter-phone: "20px"
  page-gutter: "48px"
  page-padding-block-phone: "32px"
  page-padding-block: "48px"
  table-margin-phone: "12px"
  table-margin: "24px"
  page-gap-phone: "40px"
  page-gap: "64px"
  page-width: "70rem"
  masthead-width: "76rem"
  legal-width: "52rem"
  measure: "68ch"
components:
  button-primary:
    backgroundColor: "{colors.house-violet}"
    textColor: "{colors.button-paper}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: "0 22.4px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.house-violet-deep}"
    textColor: "{colors.button-paper}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: "0 22.4px"
    height: "48px"
  button-secondary-hover:
    backgroundColor: "{colors.cream-shade}"
    textColor: "{colors.ink}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.on-black}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: "0 22.4px"
    height: "48px"
  ad-page:
    backgroundColor: "{colors.coated-cream}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "48px"
  masthead:
    backgroundColor: "{colors.table-black}"
    textColor: "{colors.on-black}"
    padding: "16px 32px"
  coupon:
    backgroundColor: "{colors.coated-cream}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "28px 32px 24px"
---

# Design System: Paperbid

## Overview

**Creative North Star: "The Long-Copy Campaign"**

Paperbid's public pages (the landing page at `/`, `/privacy` and `/terms`) are sold the way Madison Avenue sold things in the 1960s: an honest, self-aware long-copy print campaign. Every section is one full-page advertisement in the same campaign, a sheet of coated cream magazine stock printed in near-black ink, lying on a Genesist Labs black table. Headlines are set in Caslon display, copy runs long in Caslon text with drop caps and bold run-in subheads, and the house voice (wordmark, navigation, folios, buttons) is Work Sans in thin, wide-tracked capitals. Photography is black-and-white halftone made from real captures. GL violet appears only as the house mark.

The density is a magazine's: generous margins, centred headlines under wide plates, copy in two or three justified-feeling columns, a hairline-ruled folio ("Paperbid / Advertisement No. n") at the foot of every page, and a signature block bottom right on the opening ad. Pages are separate sheets stacked down the black table with real gaps between them. The legal pages are the campaign's small print: one cream sheet at a narrow measure with a ruled section index.

**Scope.** This world governs the public marketing and legal pages only. It is scoped under the `.ad` root class with `--ad-*` custom properties in `src/components/marketing/ad.css`, and applied by the `Campaign` wrapper in `src/components/marketing/chrome.tsx`. The simulator app keeps its own `--ps-*` theme in `src/app/globals.css` (with its own light and dark modes) and its de-branded simulated Meta and Google themes. Do not apply `--ad-*` tokens or `.ad-*` classes inside the app, and do not use this file to restyle it.

**Key Characteristics:**
- Light cream pages (`color-scheme: light`) on a dark black table (`color-scheme: dark`), on purpose.
- Caslon Display headlines, Caslon Text long copy, Work Sans thin tracked caps for the house voice.
- One accent, used as a mark: the violet headline rule, the primary action, link underlines, focus, small-control hover, and the real-money total.
- Black-and-white halftone plates from real app captures or owner-supplied photos.
- Square corners everywhere; depth only from the page lying on the table.
- Tabular lining figures for every number in a table or list.

## Colors

A two-surface palette: an ink-on-cream page and a light-on-black table, with one violet house mark shared between them.

### Primary
- **House Violet** (`house-violet`): the Genesist Labs mark on cream. The 3rem headline rule, the primary button fill, link underlines and the focus ring. Text on it is `button-paper` (5.2:1).
- **House Violet Deep** (`house-violet-deep`): primary button hover only.
- **House Violet on Black** (`house-violet-on-black`): the violet's table form, for focus rings and selection on black (7.7:1 on the table).

### Neutral
- **Table Black** (`table-black`): Genesist Labs black. The masthead, the colophon, the closing band and the table between pages.
- **On Black** (`on-black`): wordmark, headline and link text on the table.
- **On Black Muted** (`on-black-muted`): navigation at rest, disclaimers and secondary lines on the table (8.2:1).
- **Coated Cream** (`coated-cream`): the magazine stock every ad page and the coupon are printed on.
- **Cream Shade** (`cream-shade`): the secondary button's hover fill; a slightly darker patch of the same stock.
- **Ink** (`ink`): headlines, drop caps, bold run-ins, table heads and totals, the secondary button outline and the coupon's dashed border.
- **Ink Copy** (`ink-copy`): long body copy (10.7:1 on cream).
- **Ink Quiet** (`ink-quiet`): italic captions, folios, the real-money column and scenario metadata (6.0:1 on cream).
- **Page Rule** (`page-rule`): hairlines between table rows, list items, folios and the legal index. Decorative only; never carries text.

### Named Rules
**The House Mark Rule.** Violet is the house mark, not a highlight colour. It appears only as the short headline rule, the primary action, a link's underline, the focus ring, the hover state of small text controls (the coupon's Copy, the colophon's links), and one figure: the real-money total in the demonstration table, the number the whole campaign is about. If a violet element is none of those, it is wrong.

**The Two Surfaces Rule.** Ink tokens live on cream; on-black tokens live on the table. Never set ink on black or on-black text on cream.

## Typography

**Display Font:** Libre Caslon Display (with Iowan Old Style, Georgia)
**Body Font:** Libre Caslon Text, 400 and 700, roman and italic (with Iowan Old Style, Georgia)
**Label Font:** Work Sans 300 to 600 (with Helvetica Neue, Arial)
**Code Font:** Fragment Mono (coupon commands only)

**Character:** The faces of 1960s print advertising set a calm, literate argument; Work Sans in thin wide-tracked caps is Brayden Cruz's Genesist Labs voice, the signature on the campaign.

### Hierarchy
- **Display** (400, `clamp(2.5rem, 5.6vw, 4.5rem)`, 1.02, balanced): the opening ad's centred headline only.
- **Headline** (400, `clamp(2.2rem, 4.4vw, 3.6rem)`, 1.02): each later ad's headline, followed by the violet rule. The closing band uses `clamp(2.4rem, 5vw, 4rem)` in on-black.
- **Title** (400, 1.75rem): legal section headings. Scenario numerals use the display face at 2rem with tabular figures.
- **Body** (400, 1.0625rem, 1.6, pretty wrap, auto hyphens): long copy at no more than 68ch, opened by a four-line Caslon Display drop cap.
- **Run-in** (700, body size, in ink): bold lead-in phrases that open a paragraph, the period-correct subhead.
- **Caption** (italic, 0.8 to 0.9rem, ink-quiet): plate captions, metadata lines, side notes.
- **Label** (Work Sans 400, 0.56 to 0.6875rem, 0.28em tracking, uppercase): navigation, folios, table heads, the coupon instruction.
- **Button** (Work Sans 500, 0.75rem, 0.22em tracking, uppercase).
- **Wordmark** (Work Sans 300, 0.42em tracking, uppercase, with a matching negative right margin so it centres optically).

### Named Rules
**The Drop Cap Rule.** The first paragraph of each ad's body copy opens with a Caslon Display drop cap (4.1em, ink). One per ad, never on captions or lists.

**The Run-In Rule.** Sub-points are bold run-in phrases inside the paragraph, never separate small headings or labels above a heading.

**The Figures Rule.** Every number in a table or numbered list uses tabular lining figures; running copy uses lining figures.

## Layout

Each ad is a cream sheet up to 70rem wide, centred on the black table, padded 20px by 32px on phones and 48px on both axes from 640px. Sheets are stacked with 40px gaps on phones and 64px from 640px, with a 12px (phone) or 24px table margin at the sides. The masthead and colophon run to 76rem; legal pages use a 52rem sheet with copy at 68ch.

The opening ad is a grid: the halftone plate across the full width, the headline centred beneath, the violet rule, three columns of copy from 768px, and at the foot the actions (left) and the PAPERBID signature (right) over an ink rule. On phones the order is plate, headline, rule, actions, copy, signature, so the actions follow the headline. Later ads pair copy with an object (the live table, the coupon, the portrait) in two columns from 1024px, or run copy in two newspaper columns from 768px. Every ad ends in a folio over a page-rule hairline.

Breakpoints are Tailwind's: 640px, 768px, 1024px. Navigation items drop out progressively below 1024px and 768px; the primary action stays in the masthead at every width.

## Elevation & Depth

Depth comes from one physical fact: a sheet of paper lying on a black table. Each ad page carries a soft, deep drop shadow and a faint top highlight; nothing else in the world is elevated. Buttons, coupons, tables and plates are printed flat on the page.

### Shadow Vocabulary
- **Page on the table** (`box-shadow: 0 1px 0 rgb(255 255 255 / 0.04), 0 28px 60px -28px rgb(0 0 0 / 0.9), 0 8px 20px -12px rgb(0 0 0 / 0.6)`): every `.ad-page` sheet, only.

### Named Rules
**The Printed Flat Rule.** Nothing on a page lifts off the page. The only shadow belongs to the sheet itself.

## Shapes

Square corners throughout (`rounded.none`): sheets, buttons, the coupon, plates. Form comes from print devices: 1px hairlines in page-rule, 2px ink rules above and below table heads and totals, an ink rule above the opening ad's actions and signature, a 3rem by 2px violet rule under headlines, dotted rules between coupon lines, and the coupon's 2px dashed ink border with a scissors mark breaking its top edge.

## Components

### Buttons
Square, Work Sans caps, quietly confident.
- **Shape:** square corners, 48px minimum height, 22.4px side padding (the masthead copy is compact at 40px).
- **Primary:** house-violet fill, button-paper text. Used for "Open the simulator" (or "Back to the simulator" once a workspace exists) and the LinkedIn DM.
- **Secondary:** transparent with a 1px inset ink outline; hover fills with cream-shade. Used for "Run it locally", "Run another day", "See every scenario".
- **Ghost (on black):** on-black text with a 35% on-black inset outline that turns solid on hover. The closing band only.
- **Hover / Focus:** 180ms colour and outline transitions on `cubic-bezier(0.16, 1, 0.3, 1)`; a 2px violet outline offset 3px for focus (violet-on-black on the table). No transitions under reduced motion.
- Lucide line icons (15px, 1.75 stroke) may lead a secondary button's label.

### Links
- Inherit the text colour with a 1px violet underline offset 0.2em, thickening to 2px on hover. Footer and navigation links are Work Sans caps without underline, brightening on hover.

### Ad Page
- **Background:** coated-cream, ink text, `color-scheme: light`.
- **Shadow:** page on the table (see Elevation).
- **Padding:** 20px by 32px on phones, 48px from 640px.
- **Anatomy:** headline, violet rule, drop-capped copy, object, folio.

### Navigation (Masthead)
- A black band: the wordmark in Work Sans 300 with "Presented by Brayden Cruz" in caps beneath (640px and up), then caps nav links in on-black-muted that brighten to on-black, a GitHub link, and the primary action. Links hide progressively on smaller screens; the action never does.

### Colophon
- A black footer over a 10% white hairline: wordmark, violet rule, credit line, the paper-money and non-affiliation disclaimers in on-black-muted, and a two-column grid of caps links (legal, source, licence, issues, DM).

### Halftone Plate
- Black-and-white 45-degree round-dot halftone on light ground, produced by `scripts/halftone.mjs` from a real Paperbid capture (via `tests/e2e/browser/site-plates.spec.ts`) or an owner-supplied photo, saved as `.webp` in `public/site/` with a `.webp.json` provenance sidecar naming the origin, crop and parameters. Captioned in italic beneath. The opening ad swaps a phone-legible crop below 640px via `<picture>`.

### Demonstration Table
- A live ledger in tabular figures: caps caption above, 2px ink rules framing head and totals, page-rule hairlines between rows, a real-money column in ink-quiet that never moves. A newly run day is typeset in left to right (620ms clip and blur reveal), disabled under reduced motion; the body is an `aria-live` region.

### Coupon
- The clip-out coupon: cream, 2px dashed ink border, a Lucide scissors mark interrupting the top edge, a caps instruction, then each command (Fragment Mono) under an italic label with a caps Copy control, separated by dotted page-rule lines. Clipboard failure shows a plain-language status line.

### Signature
- The opening ad signs off bottom right with PAPERBID in the wordmark style at 1.5rem and "Presented by Brayden Cruz" in caps; the about ad closes with the name in Caslon Display italic.

## Do's and Don'ts

### Do:
- **Do** scope every rule under `.ad` and use the `--ad-*` properties; leave the app's `--ps-*` theme in `src/app/globals.css` untouched.
- **Do** build each new section as one full ad page: headline, violet rule, drop-capped long copy, and a folio reading "Advertisement No. n".
- **Do** keep pages `color-scheme: light` and the table `color-scheme: dark`; text tokens follow their surface.
- **Do** make every halftone plate from a real app capture or an owner-supplied photo run through `scripts/halftone.mjs`, and ship its provenance sidecar beside it.
- **Do** self-host every face through `next/font` (`src/components/marketing/fonts.ts`); the CSP allows no third-party font origin.
- **Do** set table and list numbers in tabular lining figures.
- **Do** keep the paper-money and non-affiliation disclaimers in the colophon of every page.

### Don't:
- **Don't** use Meta or Google logos, brand colours or marks anywhere; name the platforms in words only.
- **Don't** put eyebrow or kicker labels above headings; the headline opens the ad.
- **Don't** use violet for anything but the headline rule, the primary action, link underlines and focus.
- **Don't** round corners or add shadows to anything printed on a page.
- **Don't** use colour photography, illustration, generated imagery or raw screenshots; plates are halftone from real sources.
- **Don't** load fonts from a CDN or use a system face for display type.
- **Don't** fall back to the dev-tool pattern of hero over screenshot and feature-card grid.
