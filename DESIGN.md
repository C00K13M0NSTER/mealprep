---
name: Mealprep
description: Family meal planner. The dish of the day beside the week, in forest green and lime.
colors:
  forest-950: "#0a2018"
  forest-900: "#12372a"
  forest-800: "#1a4a39"
  forest-700: "#24604a"
  forest-600: "#2f7a5f"
  forest-200: "#c4d9cd"
  forest-100: "#dde9e2"
  forest-50: "#eef4f0"
  accent: "#c6eb5a"
  accent-strong: "#afd93a"
  accent-soft: "#eaf7c4"
  danger: "#b42318"
  danger-soft: "#fdecea"
  warn: "#7a5200"
  warn-soft: "#fff4d6"
  white: "#ffffff"
  ink: "#13241c"
  muted: "#55665d"
  line: "#e2e6dd"
typography:
  display:
    fontFamily: "Gabarito, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Gabarito, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Gabarito, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.556
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Gabarito, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label-lg:
    fontFamily: "Gabarito, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.5
  label:
    fontFamily: "Gabarito, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.429
  label-sm:
    fontFamily: "Gabarito, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.333
  figure:
    fontFamily: "Gabarito, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.4
    fontFeature: "'tnum'"
rounded:
  lg: "0.5rem"
  xl: "0.75rem"
  "2xl": "1rem"
  card: "1rem"
  "3xl": "1.5rem"
  full: "9999px"
spacing:
  "1": "0.25rem"
  "2": "0.5rem"
  "3": "0.75rem"
  "4": "1rem"
  "5": "1.25rem"
  "6": "1.5rem"
  touch: "2.75rem"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.forest-950}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.full}"
    padding: "0 1.25rem"
    height: "3rem"
  button-primary-hover:
    backgroundColor: "{colors.accent-strong}"
  button-dark:
    backgroundColor: "{colors.forest-900}"
    textColor: "{colors.white}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.full}"
    padding: "0 1.25rem"
    height: "3rem"
  button-dark-hover:
    backgroundColor: "{colors.forest-800}"
  button-dark-active:
    backgroundColor: "{colors.forest-950}"
  button-secondary:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.full}"
    padding: "0 1.25rem"
    height: "3rem"
  button-secondary-hover:
    backgroundColor: "{colors.forest-50}"
  button-secondary-active:
    backgroundColor: "{colors.forest-100}"
  button-ghost:
    textColor: "{colors.forest-900}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.full}"
    padding: "0 1.25rem"
    height: "3rem"
  button-ghost-hover:
    backgroundColor: "{colors.forest-100}"
  button-ghost-active:
    backgroundColor: "{colors.forest-200}"
  button-danger:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.full}"
    padding: "0 1.25rem"
    height: "3rem"
  button-sm:
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0 0.875rem"
    height: "{spacing.touch}"
  button-lg:
    rounded: "{rounded.full}"
    padding: "0 1.75rem"
    height: "3.5rem"
  icon-button:
    textColor: "{colors.forest-900}"
    rounded: "{rounded.full}"
    size: "{spacing.touch}"
  icon-button-hover:
    backgroundColor: "{colors.forest-100}"
  icon-button-active:
    backgroundColor: "{colors.forest-900}"
    textColor: "{colors.white}"
  chip:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    padding: "0 1rem"
    height: "{spacing.touch}"
  chip-hover:
    backgroundColor: "{colors.forest-50}"
  chip-selected:
    backgroundColor: "{colors.forest-900}"
    textColor: "{colors.white}"
  badge-neutral:
    backgroundColor: "{colors.forest-50}"
    textColor: "{colors.forest-900}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.full}"
    padding: "0.25rem 0.625rem"
  badge-accent:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.forest-900}"
  badge-dark:
    backgroundColor: "{colors.forest-900}"
    textColor: "{colors.white}"
  badge-warn:
    backgroundColor: "{colors.warn-soft}"
    textColor: "{colors.warn}"
  input:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.xl}"
    padding: "0.5rem 0.875rem"
    height: "{spacing.touch}"
  card:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "{spacing.5}"
  top-bar:
    backgroundColor: "{colors.forest-900}"
    textColor: "{colors.white}"
    padding: "0 1.25rem"
    height: "3.75rem"
  nav-link:
    textColor: "{colors.forest-50}"
    typography: "{typography.label-lg}"
    rounded: "{rounded.full}"
    padding: "0 1rem"
    height: "{spacing.touch}"
  nav-link-hover:
    backgroundColor: "{colors.forest-800}"
  nav-link-active:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.forest-950}"
  tab-bar:
    backgroundColor: "{colors.white}"
    textColor: "{colors.muted}"
    height: "3.5rem"
  tab-bar-active:
    textColor: "{colors.forest-900}"
  week-column:
    backgroundColor: "{colors.forest-50}"
    textColor: "{colors.ink}"
    width: "24.75rem"
  week-row:
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "0.25rem 0.5rem"
    height: "3.5rem"
  week-row-hover:
    backgroundColor: "{colors.forest-100}"
  week-row-active:
    backgroundColor: "{colors.forest-900}"
    textColor: "{colors.white}"
  notice-info:
    backgroundColor: "{colors.forest-50}"
    textColor: "{colors.forest-900}"
    rounded: "{rounded.2xl}"
    padding: "0.75rem 1rem"
  notice-warn:
    backgroundColor: "{colors.warn-soft}"
    textColor: "{colors.warn}"
  notice-error:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
  notice-success:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.forest-900}"
  dialog:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.3xl}"
  toast:
    backgroundColor: "{colors.forest-900}"
    textColor: "{colors.white}"
    rounded: "{rounded.full}"
    padding: "0.75rem 1.25rem"
  toast-error:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.white}"
---

# Design System: Mealprep

## Overview

**Creative North Star: "The Cookbook Page with a Contents Column"**

Mealprep looks like an open cookbook that knows what day it is. The page is white, a forest green bar runs across the top, and the food carries the screen: one photo edge to edge, one title in heavy type, the facts between two hairlines. Beside it a pale green column lists the week like a table of contents. Controls stay quiet, white pills with a hairline, until one of them is the next step, and that one is lime.

The system is flat and bright on purpose. It is read on an iPad standing on the kitchen counter, from arm's length, with wet hands: text is large, numbers line up, every control is at least 44 px high, and hover only tints a ground or underlines a link. Depth comes from ground colour (white, pale green, forest) and hairlines; shadows are kept for things that float above the page.

This file records the build as of 2026-12-06. The app shell and the week page ("Woche") were redesigned and are the reference for the world. Recipes, shopping, pantry, fitness, settings and onboarding inherit the shell, the tokens and the shared components but were not individually redesigned: they still lay out as bordered white cards in a centred column. Three full-screen dark surfaces exist: PIN login and the "Wir planen deine Woche" screen on forest green, cook mode on the darkest forest.

**Key Characteristics:**
- Three grounds: white page, forest green top bar, pale green side column.
- One typeface, Gabarito, served from the app itself; weight does the work of hierarchy.
- Lime is a signal: a fill that carries dark text, never text or a line on white.
- Pills for actions, filters and status; rounded rectangles for things that hold content; a square-cornered, full-bleed photo for the dish.
- Hairlines and ground colour instead of shadows.
- Every control is at least 44 px high.
- Tabular figures for minutes, prices, kcal and portions.

## Colors

One green hue family from near-black to near-white, one lime accent, two status colours. Hex is the canonical format; the tokens are declared in `@theme` in `src/web/styles/app.css` and reach the page as `--color-*` custom properties.

### Primary
- **Forest Green** (`forest-900`, #12372a): the brand ground. Top bar, dark buttons ("Plan bestätigen"), the chosen row in the week column, selected chips, "Favorit" and "Gesperrt" badges, toasts, the login and planning screens.
- **Night Forest** (`forest-950`, #0a2018): the text on every lime fill; pressed state of dark buttons; ground of cook mode; dialog backdrop at 55 % opacity.
- **Deep Fir** (`forest-800`, #1a4a39): hover on forest surfaces; link text and "hinzufügen" rows on pale green; toggle on-state; accent colour of range sliders and checkboxes; onboarding progress fill.
- **Fir Green** (`forest-700`, #24604a): focus outline on light grounds, budget bar fill, page spinner, text caret.
- **Moss** (`forest-600`, #2f7a5f): rare (four uses), for example the pressed PIN key.
- **Sage Line** (`forest-200`, #c4d9cd): hairline and bar track on pale green, toggle off-state, secondary text on forest grounds.
- **Pale Sage** (`forest-100`, #dde9e2): hover on pale green and for ghost and icon buttons, secondary text inside the chosen week row, progress track.
- **Pale Green** (`forest-50`, #eef4f0): ground of the week column, hover of white pills, neutral badges, info notices.

### Secondary
- **Lime** (`accent`, #c6eb5a): the signal. Primary buttons ("Jetzt kochen", "Woche planen", "Weiter"), the current destination in both navigations, the tick in a selected chip, the logo tile, text selection. On forest grounds it also serves as text and as focus outline.
- **Pressed Lime** (`accent-strong`, #afd93a): hover and pressed state of lime fills, nothing else.
- **Lime Wash** (`accent-soft`, #eaf7c4): the quiet positive tint: "Neu für euch" and "Gekocht" badges, success notices.

### Tertiary
Status only; neither colour is used for decoration.
- **Tomato Red** (`danger`, #b42318) on **Tomato Wash** (`danger-soft`, #fdecea): errors, the over-budget figure and bar, the destructive button. Error toasts invert it: white on Tomato Red.
- **Burnt Amber** (`warn`, #7a5200) on **Butter Wash** (`warn-soft`, #fff4d6): warnings, plan notices, the "Reste vom Vortag" badge.

### Neutral
- **Page White** (`white`, #ffffff): page ground, cards, inputs, secondary pills, dialogs, the bottom tab bar. This is Tailwind's built-in white; the project declares no token for it.
- **Forest Ink** (`ink`, #13241c): body text and titles.
- **Lichen Grey** (`muted`, #55665d): secondary text, the most used colour in the code: day lines, fact labels, hints, descriptions, inactive tabs.
- **Parchment Hairline** (`line`, #e2e6dd): 1 px borders and dividers on white.

Measured contrast (WCAG 2): Forest Ink on white 16.2:1; Lichen Grey 6.1:1 on white, 5.5:1 on Pale Green, 4.9:1 on Pale Sage; white on Forest Green 13.1:1; Night Forest on Lime 12.5:1 and on Pressed Lime 10.4:1; Pale Sage on Forest Green 10.5:1; Tomato Red on its wash 5.8:1; Burnt Amber on its wash 6.3:1. Lime on white is 1.36:1.

### Named Rules
**The Lime Signal Rule.** Lime is a fill that says "act here", "you are here", "done" or "this many": the primary button, the current destination, the tick, the count. It always carries Night Forest text. It is never text, icon or line on white or pale green; as text it appears only on forest grounds.

**The One Lime Button Rule.** In a group of actions at most one is lime, and it is the next step. Its neighbours are white pills.

**The Forest Selection Rule.** A chosen item in a set is filled Forest Green with white text: the selected chip, the chosen week row, the active icon button. Navigation is the one exception, where the current destination is lime.

**Not settled:** the tinted notices and the danger button borrow four Tailwind palette colours that are not project tokens (`amber-200`, `red-200`, `lime-200` as notice borders, `red-100` as danger hover). The logo and the planning illustration repeat token hexes as literals. Onboarding tiles and the fitness option buttons mark selection with a 2 px Deep Fir border instead of a forest fill. The PIN login and the planning screen keep the Fir Green focus outline on Forest Green (about 1.8:1), where the top bar and cook mode switch it to Lime.

## Typography

**Display Font:** Gabarito (variable, weights 400 to 900; fallback `ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`)
**Body Font:** Gabarito (the same family)
**Label/Mono Font:** none distinct

**Character:** One friendly geometric sans for everything, so a recipe title, a price and a button read as one voice. Hierarchy comes from weight (400, 600, 700, 800) and size, not from a second family, colour or capitals.

Gabarito is self-hosted: two woff2 subsets (`gabarito-latin.woff2`, `gabarito-latin-ext.woff2`) in `src/web/assets/fonts/` with `font-display: swap` and the SIL OFL 1.1 licence beside them. Nothing is fetched from a font host, so the type also works offline. The font ships tabular figures (`tnum`).

### Hierarchy
- **Display** (800, 2.25rem from 640 px, 1.875rem below, line-height 1.05, letter-spacing -0.025em): the title of the dish on the week page. Onboarding step titles use the same two sizes at 700.
- **Headline** (700, 1.875rem from 640 px, 1.5rem below, line-height 1.2, -0.025em): the page title of the inherited pages; the empty-day message at 800.
- **Title** (700, 1.125rem, line-height 1.556, -0.025em): section and dialog headings. "Die Woche" and empty-state headings step up to 1.25rem.
- **Body** (400, 1rem, line-height 1.5): running text. The reason and description on the week page are capped at 65ch. Form controls are fixed at 1rem so iOS does not zoom on focus.
- **Label large** (600, 1rem): default buttons, top navigation, the day line under the dish title.
- **Label** (600, 0.875rem, line-height 1.429, sentence case, no letter-spacing): form labels, the muted headings over figures ("Budget", "Nährwerte"), small buttons, meta lines.
- **Label small** (700, 0.75rem): badges and counts; bottom tab labels use the same size at 600.
- **Figure** (700, 1.25rem, tabular): the facts of a dish (time, price, energy, protein). Week totals and the portion stepper use 1.125rem; the cook-mode timer goes up to 3.75rem at 800.

All `h1` to `h3` are bold, tightened by -0.025em and set with `text-wrap: balance`.

### Named Rules
**The One Family Rule.** Gabarito is the only typeface. Weight carries the hierarchy: 400 reads, 600 labels and acts, 700 heads and counts, 800 is reserved for the dish title, "Die Woche" and the wordmark.

**The Tabular Figures Rule.** Numbers that are compared or that change in place (minutes, prices, kcal, grams, portions, counts, timers) are set with `tabular-nums`, so they do not jump.

**Not settled:** two off-scale sizes exist, 0.95rem (chip, notice, toast) and 1.05rem (recipe card title, recipe step text). Weight 500 occurs once (cook-mode step text). The meta row of recipe cards (time, portions, price, kcal) does not yet use tabular figures.

## Layout

**Shell.** From 1024 px (`lg`) a forest top bar of 60 px (3.75rem) holds the wordmark, five destinations ("Woche", "Rezepte", "Einkauf", "Fitness", "Profil") and the household name; the content sits below it. Under 1024 px the bar is gone and a fixed white tab bar with a hairline on top carries the same five destinations (tabs 56 px high, plus a bottom padding of 0.5rem or the safe-area inset, whichever is larger). The pantry ("Vorrat") has no destination of its own: it sits inside "Einkauf", where a two-part switch ("Einkaufsliste", "Vorrat") leads the page and "Einkauf" stays lit on both. A skip link "Zum Inhalt springen" is the first focusable element.

**Week page.** From 1024 px the page fills the viewport below the bar (`100dvh - 3.75rem`, max width 94rem) and nothing scrolls as a whole. One tool row (week switcher left; plan tools, confirm and shopping list right) sits above a two-column grid: dish and week share the width 11 to 9, so the week reads as an equal half and not as a side note. In the dish column the photo takes 38 % of the height (at least 10rem; 32 % when the screen is under 760 px high), the text scrolls on its own, and the action row stays pinned at the bottom. In the week column only the list of days scrolls; the totals stay at the foot. On a low landscape screen (1024 px wide and under 900 px high) the description and the "Inspiriert von" line are left out, so the essentials fit. From 768 px to 1024 px (a tablet in portrait) the two columns share the width half and half, the week column runs down to the bottom tab bar, and the page scrolls as a whole. Under 768 px they stack: the dish is kept short (a 3:1 photo, title, the facts on one line with the portion stepper below, the reason in two lines; the description waits in the recipe) so the week starts on the first screen; the secondary actions are icon-only, and choosing a day scrolls the dish back into view. On a phone the week switcher spans the screen with the week in the middle, and the tool row below it fills the width.

**Inherited pages.** A centred column of at most 72rem with 1rem side padding (1.5rem from 640 px), 1.25rem above and 7rem below to clear the tab bar (2.5rem from 1024 px). Content is grouped in bordered white cards with 1.25rem padding (1.5rem from 640 px). Onboarding, cook mode and the wide dialog use a narrower 48rem measure.

**Breakpoints.** Tailwind's defaults: 640 px (`sm`, padding and type steps), 1024 px (`lg`, the structural switch between tab bar and top bar, stacked and side by side). 768 px and 1280 px appear only a few times for grids.

**Spacing rhythm.** A 0.25rem base. Gaps between controls are 0.5rem, between related blocks 0.75rem, between cards and grid cells 1rem to 1.25rem. Side padding is 1rem on phones and 1.5rem from 640 px (1.75rem for the dish text). Rows in the week column sit 0.125rem apart, so the list reads as one block.

### Named Rules
**The 44 Rule.** Every control is at least 2.75rem (44 px) high: small buttons, icon buttons, chips, inputs and list rows at 44 px, default buttons at 48 px, large buttons at 56 px, week rows at 80 px (56 px on a screen under 760 px high).

**Not settled:** the toggle track is 32 px high inside a 44 px row (its label toggles it too).

## Elevation & Depth

Flat. Surfaces are told apart by their ground (white, Pale Green, Forest Green) and by 1 px hairlines (`line` on white, `forest-200` on pale green). The dish photo, the cards, the bars and the week rows carry no shadow. A shadow is used only where something floats above the page.

### Shadow Vocabulary
- **Dialog** (`box-shadow: 0 25px 50px -12px rgb(0 0 0 / 0.25)`): the modal dialog, over a backdrop of `rgb(10 32 24 / 0.55)` with a 2 px blur.
- **Toast** (`box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)`): the toast pill above the content.
- **Knob** (`box-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)`): the toggle knob, and a remove button that sits on top of an imported photo.

### Named Rules
**The Flat Page Rule.** Whatever sits in the page flow is flat; grounds and hairlines separate it. A shadow means "this floats above the page".

**Not settled:** a token `--shadow-card` (`0 1px 2px rgb(19 36 28 / 0.05), 0 8px 24px -12px rgb(19 36 28 / 0.18)`) is declared, but `.card` does not use it. It appears only on the selected tiles in onboarding.

## Shapes

Three kinds of corner. **Pills** (fully round) for everything that acts, filters or labels: buttons, icon buttons, chips, badges, navigation items, toasts, progress bars, the count on the shopping link. **Rounded rectangles** for things that hold content, growing with the size of the thing: 0.75rem for inputs, week rows and their thumbnails, 1rem for cards, notices and boxed options, 1.5rem for the dialog and the large choice tiles (rating, PIN keys, onboarding tiles). **Square corners** for the dish photo on the week page, which runs edge to edge without frame, radius or shadow.

Borders are 1 px hairlines. A 2 px border appears only on choice tiles and option buttons, on the PIN dots and on the outlined controls of cook mode. The keyboard focus is a 3 px solid outline with 2 px offset (flush on inputs), Fir Green on light grounds and Lime in the top bar and in cook mode.

Icons are one outline set drawn on a 24 px grid with a 2 px stroke, round caps and joins, in the current text colour (`src/web/components/icons.tsx`). Sizes in use: 16 px in small buttons, 18 px in default buttons and chips, 20 px in icon buttons and category headings, 22 px in the tab bar, 30 px in the round ground of an empty state, 36 px on the kitchen tiles. Emoji are not used anywhere: options, categories, kitchen devices and empty states carry a drawn icon from the set, and a person is shown as their initial on one of eight soft round grounds (`src/web/components/member.tsx`). The wordmark is a 30 px Lime tile with rounded corners holding a Forest Green pot, followed by "Mealprep" at weight 800.

**Not settled:** the 1rem radius has two names (`--radius-card` and Tailwind's `rounded-2xl`).

## Components

Quiet and tactile: controls are white pills that tint on hover and press, with one lime pill per group for the next step.

### Buttons
- **Shape:** full pill, weight 600, icon left of the label. Three sizes: small (44 px high, 0.875rem side padding, 0.875rem text, 16 px icon), default (48 px, 1.25rem, 1rem text, 18 px icon), large (56 px, 1.75rem, 1.125rem text).
- **Primary:** Lime with Night Forest text; hover and press Pressed Lime. The next step: "Jetzt kochen", "Woche planen", "Weiter", "Auswählen".
- **Dark:** Forest Green with white text; hover Deep Fir, press Night Forest. A commitment: "Plan bestätigen", "Vorschläge anpassen".
- **Secondary (the default):** white, Forest Ink, 1 px hairline; hover Pale Green, press Pale Sage. Everything else: "Tauschen", "Sperren", "Gekocht".
- **Ghost:** no ground, Forest Green text; hover Pale Sage, press Sage Line.
- **Danger:** Tomato Wash with Tomato Red text.
- **States:** colour transitions take 150 ms. Disabled is 50 % opacity. Loading replaces the icon with a spinner and disables the button. Focus is the global 3 px outline.
- **Icon button:** a 44 px circle with a 20 px icon and an accessible name; Forest Green icon, hover Pale Sage; when active, Forest Green fill with a white icon. With a hairline and white ground it forms the plus and minus of the portion stepper.
- **Not settled:** the tool links in the week header and the "Kochen" link repeat the secondary and primary button styles by hand, because they are links.

### Chips
- **Style:** pill, 44 px high, 1rem side padding, 0.95rem at weight 600; white with a hairline, hover Pale Green.
- **State:** selected is Forest Green with white text and a 20 px Lime disc holding a Night Forest tick in front of the label. Chips are toggles (`aria-pressed`).

### Badges
- **Style:** pill, 0.75rem at weight 700, padding 0.25rem by 0.625rem, optional 12 to 13 px icon, never wraps.
- **Tones:** neutral (Pale Green, source names and tags), accent (Lime Wash: "Neu für euch", "Gekocht"), dark (Forest Green: "Favorit · KptnCook", "Gesperrt"), warn (Butter Wash: "Reste vom Vortag").

### Cards / Containers
- **Corner Style:** 1rem.
- **Background:** white.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Border:** 1 px hairline.
- **Internal Padding:** 1.25rem, 1.5rem from 640 px. Recipe cards have a 4:3 image flush to the top, 1rem padding below it and an optional footer behind a hairline.
- **Use:** the grouping device of the inherited pages, the empty state and the recipe grid. The redesigned week view uses none: the dish and the week sit directly on their grounds. Cards still appear there in the empty state and in the swap dialog.

### Inputs / Fields
- **Style:** white, 1 px hairline, 0.75rem radius, at least 44 px high, padding 0.5rem by 0.875rem, 1rem text; placeholder is Lichen Grey.
- **Label:** above the field, 0.875rem at weight 600, 0.375rem gap. Hint below in Lichen Grey, 0.875rem.
- **Focus:** the 3 px Fir Green outline, flush with the border.
- **Error:** the hint line is replaced by the message in Tomato Red; the field itself does not change colour.
- **Toggle:** a 56 by 32 px pill track, Sage Line when off and Deep Fir when on, with a 24 px white knob.
- **Stepper:** two bordered white icon buttons around a 1.125rem bold tabular value.
- **Native controls:** range sliders and checkboxes take Deep Fir as accent colour; a range is 44 px high.

### Navigation
- **Top bar (from 1024 px):** Forest Green, 60 px high, 1.25rem side padding. Destinations are pills, 44 px high, 1rem side padding, 1rem at weight 600; Pale Green text at rest, Deep Fir ground on hover, Lime with Night Forest text when current. The household name sits right in Sage Line at 0.875rem. Focus outlines inside the bar are Lime.
- **Tab bar (under 1024 px):** fixed to the bottom, white, hairline on top, five equal tabs at least 56 px high with a 22 px icon over a 0.75rem label at weight 600. Inactive tabs are Lichen Grey; the current tab is Forest Green with a Lime pill behind its icon.
- **Week switcher:** two icon buttons around a centred block with the week name in bold and the date range below in Lichen Grey.

### Notices, Toasts, Dialog
- **Notice:** a tinted box with 1rem radius, a 1 px border in a slightly darker tint, padding 0.75rem by 1rem, 0.95rem text, a leading 20 px icon and an optional action on the right. Tones: info (Pale Green), warn (Butter Wash), error (Tomato Wash), success (Lime Wash).
- **Toast:** a Forest Green pill with white text at weight 600 and an 18 px icon, centred near the bottom (above the tab bar on phones). It fades up in 0.35 s and leaves after 3.5 s; errors are Tomato Red and stay 6 s. At most three at once.
- **Dialog:** the native `<dialog>`, white, 1.5rem radius, up to 32rem wide (48rem when wide), at most 92 % of the viewport height. A header with the title at 1.125rem and a close icon button, a scrolling body, an optional footer with right-aligned buttons; hairlines between the three. A click on the backdrop closes it.

### The Dish Panel (signature)
The left side of the week page: the dish of the chosen day.
- **Photo:** full width, square corners, no frame; it is a link to the recipe.
- **Title:** Display type, linked, underlined on hover.
- **Day line:** "Heute, Mittwoch, 2. Dez" in Lichen Grey at weight 600, followed by badges for origin, lock and cooked.
- **Facts:** a definition list between two hairlines. Each fact is a Lichen Grey label at 0.875rem over a bold tabular figure at 1.25rem: "Zeit", "Portionen" (as a stepper), "Preis", "Energie je Portion", "Eiweiß".
- **Reason:** "Warum dieses Gericht?" in weight 600, the answer in Lichen Grey, capped at 65ch.
- **Actions:** one row behind a hairline, pinned at the bottom from 1024 px: the Lime "Jetzt kochen" (48 px), then small secondary pills ("Gekocht", "Tauschen", "Sperren"), and a trash icon button pushed to the right.
- **Empty day:** a centred message in Headline type with one Lime "hinzufügen" button on a cook day and a white one on a rest day.

### The Week Column (signature)
The right side of the week page: all seven days as a contents list on Pale Green.
- **Heading:** "Die Woche" at 1.5rem and weight 800, with a plus icon button.
- **Day row:** a full-width button with 0.75rem radius, at least 80 px high: an 88 by 64 px thumbnail (104 by 72 px when the column is wider than 32rem), then a meta line (day, minutes, "ca." price; 0.875rem at weight 600, tabular, Lichen Grey) over the title (1rem bold, 1.125rem when the column is wider than 28rem; at most two lines), then a tick for cooked or a lock for locked. Hover is Pale Sage. The row of the dish shown on the left is Forest Green with white text and Pale Sage meta.
- **Open slot:** a row in Deep Fir at weight 600 with a plus icon, "Do 3. · Abendessen hinzufügen".
- **Rest day:** a 44 px row, "Sa 5. · kein Kochtag", in Lichen Grey.
- **Totals:** at the foot behind a Sage Line hairline, a two-column grid of "Budget" (amount left, a 6 px bar in Fir Green on Sage Line, Tomato Red when over), "Nährwerte" (links to the nutrition page), "Supermarkt" (logo and branch) and "Plan" (draft or confirmed). Each starts with a Lichen Grey label at 0.875rem; the figures below are bold, tabular and 1.125rem.

### Recipe Images and Store Logos
- **Recipe image:** always covers its box. Until a photo or generated picture has loaded, the box shows a pastel ground chosen by dish category (ten fixed colours in `src/web/components/recipe.tsx`); the picture then fades in over 500 ms.
- **Store logos:** the original marks of ten supermarket chains (SVG, from Wikimedia Commons, sources listed in `src/web/assets/stores/README.md`), scaled to fit a box set by the caller (48 by 32 px in the week column) and never recoloured.

### Dark Surfaces
PIN login and the planning screen sit on Forest Green, cook mode on Night Forest. Text is white, secondary text Pale Sage or Sage Line, status text Lime. Controls are translucent white fills (10 %) or 2 px white outlines (40 %); the PIN keys are Deep Fir tiles with 1.5rem radius and the confirm key is Lime.

### Motion
State changes are colour transitions of 150 ms. Entrances (toast, onboarding step) fade up 8 px in 0.35 s. The planning screen loops a steaming, wobbling pot. With `prefers-reduced-motion: reduce` every animation and transition is cut to a single instant frame.

## Do's and Don'ts

### Do:
- **Do** keep the forest green and lime family; it is a binding project commitment (CLAUDE.md §6.4).
- **Do** follow The Lime Signal Rule and The One Lime Button Rule: one Lime pill per group of actions, with Night Forest text on it.
- **Do** mark a chosen chip, row or icon button with a Forest Green fill and white text.
- **Do** set every control at least 2.75rem (44 px) high and give icon-only controls an accessible name.
- **Do** set minutes, prices, kcal, portions and counts in tabular figures.
- **Do** separate surfaces with a ground colour or a 1 px hairline (`line` on white, `forest-200` on pale green).
- **Do** use the shared components in `src/web/components/ui.tsx` and the icons in `icons.tsx` before writing a new control.
- **Do** keep the focus outline 3 px solid with 2 px offset: Fir Green on light grounds, Lime on forest grounds as in the top bar and cook mode.
- **Do** size controls with a minimum height, not a fixed one, so German labels can wrap; long dish titles clamp to two lines in a row.

### Don't:
- **Don't** use Lime as text, icon or line on white or pale green; its contrast there is 1.36:1.
- **Don't** add a second typeface, and don't load fonts from a font host; Gabarito is served from the app.
- **Don't** put a shadow on cards, rows, bars or the dish photo. Shadows are for the dialog, the toast and the knob.
- **Don't** frame, round or shade the dish photo on the week page.
- **Don't** recolour or redraw the supermarket logos.
- **Don't** make anything essential depend on hover; hover only tints a ground or underlines a link.
- **Don't** colour controls, text or surfaces from Tailwind's default palette; interface colour comes from the tokens. Photos, the ten placeholder grounds and the store logos bring their own colours.
- **Don't** drop below 1rem for text in inputs, selects and textareas.
