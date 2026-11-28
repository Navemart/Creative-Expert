# Creative Expert Design System v3 - "Studio after dark"

The single source of truth for anything visual built for Nave Branding / Creative Expert: websites, landing pages, one-pagers, decks, documents.

- v2 (2026-11-25): extracted from the live site code.
- v3 (2026-11-25): Nave's review applied. Fewer colours, two fonts, one radius, new buttons, icon and illustration system, no wings.
- v9 (2026-11-26): section-y 70, eyebrow → title 14, line-heights 0.8 / 1.25 / 1.5, dial labels all at one distance on the diagonals with a bold score under each name, no dotted outer ring, spacing lab with 6 sample sections.
- v11 (2026-11-27): nav is a full-width glass bar from the very top edge (no floating card, hairline under it, sticky). The registration strip has no background of its own; the hero glow and grid start at the top of the page, behind the nav and the strip.
- v10 (2026-11-26): headline line-height 0.9. Site components (section 16): countdown digits larger with no boxes; glass nav floats with a frosted border and top sheen; engine wheel labels sit outside the nodes; chat and Slack mocks match the real apps (real screenshot first, faithful mock when none); video play button round with halo (the one exception to radius 8); phase cards carry phase colours orange / yellow / green as small marks only.
- v8 (2026-11-26): headline B is the default (C sometimes), dial 3 is the dial (bars refill in a loop, no scan line), table A with centred columns and bigger text, grain 10% with neutral grey noise, wide glows, bold row titles and bigger titles in before/after, metric label under the number in the same colour.
- v7 (2026-11-25): headline → lead 12px, play icon button removed, dials 1 and 3 shown live (scan line, bars brighten as it passes, next empty bar breathes).
- v6 (2026-11-25): Nave's new spacing values, grain no longer lightens blocks (15%), highlight never wraps, Latin text in RAG Sans, icon buttons navy-light with white icon, 4 bar dials, no green in charts, grouped comparison table + number bars, cleaner before/after.
- v5 (2026-11-25): Nave's spacing and line-height values, `₪12,000` money format, 3-word last line, filled buttons don't change colour on hover, yellow outline button, white icon buttons, two score dials, rebuilt charts, comparison columns instead of a table, grain control.
- v4 (2026-11-25): status colours, white and disabled buttons, inverted icons (mostly yellow), animated illustrations, data and proof components (inspired by the Scale20 Brand Audit), charts, comparison tables, motion catalogue, drag-to-edit spacing in `index.html`.

Files in this folder:
- `DESIGN-SYSTEM.md`: the rules (this file)
- `tokens.css`: every value, ready to paste into a project
- `index.html`: the visual reference page, open it in a browser
- `fonts/`: RAG Sans Black, FB Alfi Regular, FB Alfi Bold (desktop licences, for local use)

**[TODO]** marks a decision Nave still needs to make.

---

## 1. Concept

A boutique studio with the lights low and one yellow lamp on. Dark navy everywhere, huge heavy Hebrew headlines, calm readable text, one yellow phrase per headline. Precise like a spec, warm like a person.

- Navy is the ground. Never black, never a light section.
- Yellow is a lamp, not a wall.
- Everything is subtle: glow, grain and motion are felt, not seen.
- Hebrew, RTL, plural address (אתם).

---

## 2. Colour: 2 primary + 3 secondary

| Role | Token | Hex | Use |
|---|---|---|---|
| Primary | `--navy` | `#1C1D2E` | The ground of every page |
| Primary | `--yellow` | `#FDD324` | Primary button, highlight words, one accent per icon or illustration |
| Secondary | `--white` | `#FFFFFF` | Headlines, strong text, button text on navy |
| Secondary | `--gray` | `#B4B5C6` | Body text, meta, the second line of a grey headline, quiet strokes |
| Secondary | `--navy-light` | `#2C2E43` | Cards, panels, inputs, fills inside illustrations |

Derived, not new colours: `--line` (white 10%) for hairlines and card borders, `--line-strong` (white 22%) for secondary button borders.

### Status colours (small marks only)

| Token | Hex | Meaning |
|---|---|---|
| `--st-good` | `#63CC59` | Done, open, live, good |
| `--st-mid` | `#FDD324` | In progress |
| `--st-warn` | `#FF9227` | Behind, needs attention |
| `--st-bad` | `#EF4F40` | Missing, closed, bad |

Used only for: 8px dots in chips, progress and benchmark bars, check / x circles (at 15% fill with the colour as the mark), and the 4-step progress scale red → orange → yellow → green. Never running text, never a large fill.

Rules:
- No other colours. Purple is gone.
- Text on yellow is always navy. Never white on yellow.
- Yellow never covers a large area. Largest yellow thing on a page = the primary button.
- Navy-light is a surface, not text.

---

## 3. Typography: two fonts

| Role | Font | Weights |
|---|---|---|
| Headlines, big numbers | **RAG Sans Black** | 900 only |
| Running text, UI, buttons | **FB Alfi** | Regular 400 + Bold 700 |

### Scale

| Style | Font | Size | Line height | Use |
|---|---|---|---|---|
| Hero | RAG Sans | `clamp(44px, 7vw, 96px)` | 0.9 | One per page |
| H2 | RAG Sans | `clamp(40px, 5.6vw, 80px)` | 0.9 | Section headlines |
| Stat | RAG Sans | `clamp(64px, 9vw, 128px)` | 0.9 | Big numbers |
| H3 | FB Alfi Bold | `clamp(24px, 2.4vw, 32px)` | 1.15 | Card and item titles |
| Lead | FB Alfi Regular | `clamp(18px, 1.6vw, 22px)` | 1.25 | Under a section headline |
| Body | FB Alfi Regular | 17px | 1.5 | Running text |
| Small | FB Alfi Regular | 15px | 1.6 | Nav, chips, secondary UI |
| Caption | FB Alfi Regular | 13px | 1.5 | Notes under buttons, image captions |
| Eyebrow | FB Alfi Bold | 15px | 1 | Yellow, a short noun: הבעיה, השיטה |

Rules:
- Bold = FB Alfi Bold. Never italic, never synthesised bold.
- **FB Alfi has no Latin letters.** Any English (K, Q1, PDF, Brand Audit, %) is set in RAG Sans (`.lat`). Prefer Hebrew where possible ("מעבר עכבר", not "hover").
- Line length for running text: max 62 characters.
- Numbers tabular. **Money: `₪12,000`** (shekel sign first), wrapped in an LTR span inside Hebrew so the sign stays on the left. Also `50+`, `100+`, `+38%` go in LTR spans.
- No em-dashes or en-dashes. Straight quotes.
- **The last line of a paragraph holds at least 3 words**, at any width. Join the last 3 words with non-breaking spaces (a `noWidow` helper does it in `index.html`), plus `text-wrap: pretty`. Two words alone only when there's no other way. Headlines break by hand.
- A paragraph that opens with a short punch sentence can put it on its own line (`<br>`), then the rest.

---

## 4. Spacing (8px grid)

Scale: `8 · 16 · 24 · 32 · 48 · 64 · 96 · 128`

| Where | Value |
|---|---|
| Between sections (top and bottom padding) | **70px**, plus a 1px `--line` divider |
| Eyebrow → headline | **14px** |
| Headline → lead | **12px** |
| Lead → content (cards, grid, media) | **36px** |
| Paragraph → paragraph | **18px** |
| Section hairline → eyebrow row | 16px |
| Card title → card text | **2px** |
| Icon → card title | 12px |
| Text → button | **28px** |
| Between cards in a grid | **18px** |
| Inside a card | **22px** |
| Button group gap | 12px; note under a button: 12px |

Line spacing inside text: display 0.85, H3 1.15, lead 1.2, body 1.4 (Nave, 25.11, set in the values panel).

Cards: 22px padding, 18px between cards.

The `index.html` spacing section shows two real sections with a values panel beside them: change a number and the whole page updates. Changes are copied out with the comments.

Layout: container 1240px with 24px gutters. Running text never wider than 62ch. Grids are 2 columns by default, 3 for short cards.

---

## 5. Shape and depth

- **One radius: 8px** for everything: buttons, cards, chips, images, inputs, video.
- Circles only for status dots and avatars.
- One shadow: `0 24px 48px -28px rgba(0,0,0,.55)`, on hover lift only.
- Card hover: lifts 4px, border goes from `--line` to `--line-strong`.

---

## 6. Section headline rule

Every section opens the same way: hairline, eyebrow (right) + folio `07 / 12` (left), two-line H2, optional lead.

**Hierarchy (Nave 26.11):**
- **B, the default:** a small gray opener in Alfi Bold (a question, 20-26px), then a big two-line RAG statement with the yellow highlight on line 2.
- **C, sometimes:** one RAG line with a yellow highlight word, then one white sub-line in Alfi.
- Option A (small gray RAG second line) is retired.

**The two lines:**
- Line 1 is always **the same length or longer** than line 2. Never a short line on top of a long one.
- Split by word count: roughly equal. If they can't be equal, line 2 gets fewer words.
- Never one word alone on a line. Minimum 2 words per line.
- **The yellow highlight always stays inside one line.** It never starts on one line and continues on the next (`white-space: nowrap` on the highlight, `.hl`).
- No "huge number + normal line" headlines (Nave 25.11).
- Line 2 is either **yellow** (the key sections) or **gray** (the rest). Never both in one headline.
- Break lines by hand, with two spans, so the split is the same on every screen. On mobile, if a line has to wrap, it still must not leave one word alone.

Examples:
- Good: `מה מקבלים בפנים` / `ומה זה נותן לכם` (4/4)
- Good: `ככה נראה העבודה איתי` / `צעד אחרי צעד` (4/3)
- Bad: `תוצאות` / `של אנשים שכבר עשו את זה` (1/5)

---

## 7. Components

### Buttons

All buttons: FB Alfi Bold 17px, `line-height: 1`, `display: inline-flex; align-items: center; justify-content: center`, 8px radius, a small arrow icon (16px, 2px stroke, round caps) at the inline end. Text and arrow are optically centred: equal inline padding, no negative margins.

| Variant | Look | Hover | Use |
|---|---|---|---|
| Primary | Yellow fill, navy text + navy arrow | **No colour change.** Grows 3%, arrow slides 4px | The one main action on a screen |
| White | White fill, navy text + navy arrow | **No colour change.** Grows 3%, arrow slides | CTA cards, or when yellow is already used on that screen |
| Yellow outline | Transparent, yellow border, yellow text | Fills solid yellow, text turns navy | A strong second action |
| White outline | Transparent, `--line-strong` border, white text | Fills solid white, text turns navy | Second action, action rows (share, download, copy link) |
| Disabled | Navy-light fill, gray text, faded arrow | None | Closed enrolment, "coming soon" |
| Text link | No box, white text, yellow arrow | Underline appears | Inside text |
| Icon button | 48x48, **navy-light fill with a white icon** (active) / same fill with a faded gray icon (disabled) | Grows 6% | Play, carousel arrows |

Sizes: Large 56px high / 28px padding (hero, final CTA), Medium 48px / 24px (default), Small 40px / 16px, 15px text (cards, nav).

States: hover (as above, arrow slides 4px toward the reading end), pressed (1px down), focus (2px yellow ring with 2px offset), disabled (navy-light, no motion).

On mobile, a hero or final CTA button goes full width.

### Cards
Navy-light fill, 1px `--line` border, 8px radius, 32px padding. Optional number `01` in caption gray above the title. An icon in a card is a bare line icon (36px), **no square behind it**.

### Status chip
8px radius, `--line-strong` border, **13px** text, an 8px status dot. Small chip (28px high, 12px) for labels on top of cards. "ההרשמה פתוחה" gets a green dot with a ping.

### Numbered list
Divider rows, big yellow RAG number + FB Alfi Bold title + gray text. (Timeline and focus-card variants were tried and parked, Nave 25.11.)

### Data and proof components (from the Scale20 Brand Audit reference)
- **Score dial (Nave's pick: the meter):** 4 quadrants (תהליך, הוכחה, מזומן, שיחות), each scored out of 6 and coloured by its score (5-6 green, 4 yellow, 3 orange, 0-2 red). 6 bars per quadrant that get longer like a meter, one label per quadrant on its diagonal, all at the same distance from the bars (never touching them), the name in Alfi Bold and the score `x/6` bold in RAG and the quadrant colour right under it, no dotted outer ring, the total counting up in the middle. A 120px mini version sits inside cards (colour or yellow only). **Live state:** the coloured bars empty and fill again bar by bar every 6.5s while the number recounts, and the next empty bar in each quadrant breathes in its quadrant colour. No scan line. Off when the user prefers reduced motion.
- **Score card:** two-line RAG headline (white / gray), lead, status chips, a 4-colour phase bar with a white knob that slides into place.
- **"What's missing" list:** a red x in a **32px** circle (14% red fill), the item in RAG at 26-40px, a status chip at the far end, divider lines between rows.
- **Gap card:** chips row, RAG title, gray subtitle, a benchmark track (red / orange / green zones), a glowing marker for "you", a green tick for the target, "you: 45" vs "target: 100+".
- **Stages row:** 4 cards, the current one in navy-light with a yellow dot, the rest gray.
- **Progress vs. gate:** label in **bold** (like a small heading), value `₪12,000 / ₪6,000`, a bar that fills from the right (green = done, orange = not yet), status word under it.
- **Media + text:** a square real photo with a "צפייה" chip, gray paragraph, one white closing line.
- **Checklist:** bordered rows with a green check in a circle.
- **CTA card:** white lead, a large white button, and a row of outline action buttons under it.

### FAQ
Divider rows, FB Alfi Bold question, a 32px icon button with a `+` that rotates 45° when open.

### Removed
- The stage panel with yellow corner brackets.
- The wings.

---

## 8. Icons (line)

- 24px grid, 2px safe padding.
- Stroke 1.5px, round caps, round joins, no fills.
- Colour: **mostly yellow, with one white element** (the tick, the dot, the hands of the clock, the base line).
- Geometric and simple: built from straight lines, circles and 90° or 45° angles. No perspective, no shading.
- Sizes: 16 (in buttons), 20 (in text), 24 (default), 32 / 48 (feature cards, keep stroke at 1.5px scaled visually, not thicker).
- No background square. The icon stands on its own.
- Starter set in `index.html`. For anything missing, use Tabler Icons (outline) at stroke 1.5, it matches this style.

## 9. Illustrations (line)

- The same language as the icons, made bigger: 2px strokes, round caps, no fills except `--navy-light` panels.
- Gray or white-40% lines, **one yellow element** that carries the point (the rising line, the active segment, the button).
- Built from UI pieces and simple shapes: browser windows, cards, charts, chat bubbles, circles, arrows.
- Dashed lines for connections and flow.
- No gradients, no 3D, no people. Real people only in real photos of Nave.
- **Illustrations move.** The yellow element is the one that moves, and it glows while it moves (a blurred copy of itself behind it at 40-60%). Everything else stays still or turns very slowly.
- Motion patterns: a line draws in and a glowing dot runs along it · the active segment of a ring hops from step to step · a cursor travels to a glowing button · messages arrive one by one and a glowing tick closes the loop.
- Loops are slow (5-8s) and pause on the finished state before restarting.

## 9b. Charts

- Every chart card opens with: a gray label, a big RAG number that counts up, and a neutral **delta chip** (outline, white up-arrow + number in RAG) at the far end.
- **No green next to yellow in charts.** Targets are dashed white at 35%.
- **The number that matters is yellow**, everything else is quiet: gray bars at 16% (filled, rounded 4px tops, no outlines), the latest bar yellow with a soft glow and its value above it.
- Line chart: yellow 2.5px line with a faint yellow area under it (16% → 0), last year as a dashed gray line, a glowing end dot with a small yellow value chip (`₪48K`, 11px RAG), a legend under the chart.
- Targets as a dashed white line with a small gray "יעד" label.
- Grid lines dashed at white 7%, value labels 11px gray, no axis boxes.
- **Time runs left to right** (LTR) on every chart, even on a Hebrew page.
- Percentage ring: 24 thick radial ticks that light up yellow one by one, the number in the middle. Beside it: a bold H3 title + one gray sentence (no repeated number).
- Horizontal comparison: thick 12px tracks, "us" in yellow with glow, "them" in gray, big RAG values at the end.
- Charts build when they scroll into view (line draws, bars grow, ticks light up).

## 9c. Comparisons

- **A. Grouped table, the default** (Nave 26.11): one bordered block, 30px RAG column titles, the two value columns **centred**, the row label on the right in white 17px, cell text 20px. The "us" column tinted yellow 5% inside the grid (8% in the header with a 3px yellow top bar), never a card floating over the table. Rows grouped under small muted group rows (כסף, תהליך, זמן), a hairline between rows.
- **B. Number bars** (when the comparison is numbers): per row a bold label and two thin bars, us in yellow, them in gray, values in RAG at the end, a small legend on top.
- Check = green tick in a 15% green circle, x = red x in a 15% red circle.
- **Before / after:** two full cards side by side, no arrow between them. Each has a small status chip, a 36-48px RAG title, 3 rows (icon + **bold** 18px line + a gray explanation line), and a metric block at the bottom: a 64px RAG number with its label **directly under it, in the same colour, bold 18px** (`50+` / שעות בשבוע in gray, `30` / שעות בשבוע in yellow + a gray "· פחות 20 שעות"), then a thin bar showing the proportion. Number and label always sit together so they read as one thing. The old way is struck through as it scrolls in.

---

## 10. Atmosphere (all subtle)

1. **Grain** over the whole page (fixed layer, above everything, static SVG noise), **opacity 0.10**, overlay blend. The noise is fully opaque, grey (no colour) and centred exactly on 50% (`color-interpolation-filters='sRGB'`; without it the noise averages 73% and lightens everything). Overlay with a 50% average adds texture **without changing how light a block looks or its colour** (Nave 26.11). Strength adjustable in `index.html` section 14, with a without / with comparison.
2. **Background glow**: a wide, soft wash of yellow across the top of the hero and behind the final CTA, 9% max, spread wider than the screen (`130% 75%`). Never a small focused circle. No purple.
3. **Cursor glow** (desktop): a very soft yellow light, 5%, a wide 1400×900 ellipse that fades out gradually, not a spotlight.
4. **Grid** behind the hero: 3.5% white lines, fading down.

Not used: wings, drifting orbs, stage corners.

---

## 11. Motion

`--ease: cubic-bezier(0.22, 1, 0.36, 1)` · 150 / 250 / 750ms

- Reveal: fade + rise 24px, 750ms, stagger 80ms, once.
- Headline words rise in one by one, 0.06s apart. Hero only: a light blur-in.
- Hover: buttons swap fill, arrow slides 4px, cards lift 4px.
- Counters count up once. "Old way" items get a line drawn through.
- Bars fill from the right (RTL), knobs slide into place, dials fill dot by dot.
- Glow breathe: only on the one important point (2.4s).
- Loops only: wins ticker, live dot, glow breathe, illustrations, slow line-diagram rotation.
- Reduced motion: everything settles instantly.
- Never: bounce, glitch, typewriter, "AI" effects.

---

## 12. Voice

- Plural address (אתם). Spoken Hebrew, not written Hebrew.
- Nave writes the copy. Claude structures and checks, never invents the words.
- The enemy: **מלכודת הפרילנס**.
- The destination: **סטודיו בוטיק קטן ורווחי מאוד**.
- Named IP keeps ™ (Creative Expert 3.0™, מנוע המומחיות).
- Numbers are heroes. Real numbers and real proof only.

---

## 13. Do / Don't

**Do**: navy all the way · 2 primary colours, 3 secondary · RAG headlines + Alfi text · 8px radius on everything · one highlight per headline · line 1 ≥ line 2 · one primary button per screen · line icons and illustrations with one yellow element · real photos and receipts.

**Don't**: any colour outside the five (plus status marks) · black or light sections · white on yellow · yellow areas bigger than a button · radii other than 8 · an orphan word · wings or stage corners · strong glows · stock or AI people · countdowns or "limited offer" · em-dashes.

---

## 14. Open decisions [TODO]


1. Web licences for RAG Sans and FB Alfi. Without them, live websites show Heebo and Assistant.
2. Apply v3 to the live site (colours, radius 8, buttons, Alfi, remove wings and stage)? Not done yet.
