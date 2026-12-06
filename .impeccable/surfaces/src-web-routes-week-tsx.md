---
version: 1
slug: "src-web-routes-week-tsx"
primary_target: "src/web/routes/Week.tsx"
related_targets: ["src/web/components/Layout.tsx","src/web/styles/app.css"]
---

# Wochenplan (src/web/routes/Week.tsx)

Scope: app shell and the week page; visitor mode Operate. Chosen by the user on 2026-12-06 from five drafts: structure 3, "Heute neben Woche", in the cookbook world.

Audience and job: one family. iPad in landscape on the kitchen counter, phone on the go, laptop for planning. Two questions at once: what do we eat today, and how does the whole week look.

Constraints: forest green and lime stay (CLAUDE.md 6.4). German UI. Touch targets 44 px. Fonts self-hosted. No new runtime dependency. All existing plan actions keep working.

Unresolved: move Vorrat into Einkauf on phones; final app name; emoji as icons in onboarding options, empty states and shopping category headings (pages outside this redesign, the option emoji come from the onboarding definition and need a decision of their own).

## Direction contract

THESIS: Today and the week share one screen. The dish of the chosen day gets the large left side, the seven days stay beside it as a list, so nobody switches views to see either. Refuses the category default of a long scroll of equal recipe cards with a row of buttons on each.

OWN-WORLD: White page, forest green top bar, pale green week column. Lime does two jobs and no others: it marks where you are in the navigation and the next step on the page, the cook button. Gabarito for titles and text, tabular figures. The photo runs to the edges of the page column (94rem at most, the top bar shares that width) without frame or shadow; facts sit between two hairlines; pills for actions. No cards on the week page.

STORY: Opening the app answers "what is there today" with picture, title, time and the reason for the dish; one tap starts cooking. The column shows every day with picture, time and price, what is cooked or locked, and what is left of the budget. Tapping a day puts it on the left.

FIRST VIEWPORT: Top bar 60 px with wordmark and six destinations. Below it one row: week switcher on the left, plan tools, confirm and shopping list on the right. Left two thirds: photo across the full width, under it the title at display size, the day line, facts, reason, and the actions pinned at the bottom with "Jetzt kochen" in lime. Right third on a pale green ground: heading "Die Woche", seven day rows with thumbnail, the chosen day filled forest green, and at the foot budget, nutrition, store and plan status.

FORM: Cookbook page with a contents column; candidate 1 of the grounded structure list, dealt in the surface round and chosen by the user. seed:b41a66b83e574eb7

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
