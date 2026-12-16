# UI overhaul checklist (from the UI/UX consistency review, 2026-12-16)

Screenshots are on branch `pr-screenshots/review-ui`, folder `overhaul/`:
https://github.com/vycdev/Kromacut/tree/pr-screenshots/review-ui/overhaul

1. **Phone width is unusable.** There is no responsive layout. At 390 px the sidebar is about 115 px wide next to the canvas, and the canvas toolbar wraps over the image caption. Tool panels such as Border run off the left edge. (`en-dark-390-02-2d.png`, `en-dark-390-04-border.png`)
2. **Dialogs look and behave differently.** Settings blurs the page behind it; Calibration and Nozzle preview only dim it. The Calibration dialog changes width between tabs (about 670 → 1150 px). Footers use Close in some dialogs and Cancel in others. Tool panels confirm with icon-only red ✕ / green ✓ buttons, dialogs with text buttons. (`en-dark-1440-09-settings.png`, `en-dark-1440-14-calibrate.png`, `en-dark-1440-14-calibrate-tab1.png`, `en-dark-1440-07-nozzle.png`, `en-dark-1440-04-border.png`)
3. **Title Case and sentence case are mixed.** Title Case: 3D Print Settings, Smooth Meshing, Build 3D Model, Print Instructions, Add Filament, Calibrate Filaments, Layer Preview, Resize Image, Quantization Settings, Max Height, and docs headings such as "Two Ways To Paint". Sentence case: Image colors, Color thresholds, Nozzle size preview, Base layer, Hidden material, Save project. (`en-dark-1440-10b-3d-profile.png`)
4. **Number formatting is inconsistent.** Number inputs follow the OS region (`0,42` on a Romanian-region Mac in English), while labels and headings in the same dialog use `0.42`. German results show `12.3 % des Bildes`: German spacing with an English decimal point. (`en-dark-1440-07-nozzle.png`, `de-dark-1440-11-autopaint-base-section.png`)
5. **Action colors have no rule.** Green is used for Apply and Build 3D Model; blue for Merge, Merge narrow regions and Open Palette Proof. This is already parked as "app-wide color consistency, discuss later". (`en-dark-1440-03b-merge-small.png`)
6. **German mixes formal and informal address.** The landing page, calibration and messages use "Sie"; the workspace and docs use "du"; printing strings are split half and half. (`pg-de-dark-390-landing.png`, `pg-de-dark-390-docs.png`, `de-dark-1440-03-swatches.png`)
7. **Product names are translated differently per locale.** German keeps "Flat Paint" and "Palette Proof" in English; Japanese and Chinese translate them. (`de-dark-1440-11-autopaint-base-section.png`, `ja-light-1440-10b-3d-profile.png`)
8. **Filament name fields shrink to a few characters** once a profile loads ("Filament #000(", "フィラメント #"). This is a known leftover from the November redesign. (`en-dark-1440-13b-built.png`, `ja-light-1440-10b-3d-profile.png`)
9. **The canvas caption is covered by the toolbar** at tablet width ("Image: 1024×102"). (`en-light-820-02-2d.png`)
10. **Merge small colors counts don't add up.** It says "4 colors under the threshold", reports 0 kept as not similar and 0 kept as thin lines, then offers "Merge 3 colors". The panel also stays open on Escape. (`en-dark-1440-03b-merge-small.png`)
11. **Tool status lines are worded differently.** Border says "Pixels changed: 18,488."; Round edges says "Removes 48 px, fills 28 px." (`en-dark-1440-04-border.png`, `en-dark-1440-05-round.png`)
12. **The empty state and the keyboard start are weak.** Before an image is loaded, the Adjustments sliders can take focus and the Apply button looks enabled. Choose image comes after the whole sidebar in Tab order. (`kbd-dark-start-focus.png`)
13. **Some controls have no screen-reader name.** The filament HD inputs and the 3D per-color height sliders need new strings in all 12 languages, so they were not part of the small-fix PR.
14. **Light theme is hard to read in places.** The dimmed Optimizer group at 40% opacity is very faint, and the "1 imported" status is tiny text in a blue box. (`en-light-1440-11-autopaint-filler-section.png`)
15. **Minor:**
    - Palette Proof writes `44 x 68 mm`; elsewhere the app uses `×`.
    - Stack Matrix splits its label into "Max color thickness" and "(mm)" on two lines. (`en-dark-1440-14-calibrate-tab2.png`)

## Questions: these look deliberate, so they were left alone

- The FILLER section label sits above a control called "Hidden material". Should the label and the control share one name?
- The Calibration tab says "Hiding Distance", while filament chips and menus say "HD". Is that the intended split?
- The Print Instructions **Copy** button is a filled button, unlike other card headers. It was kept on purpose in the December decision.

## Decisions (2026-12-16, from the now/proposed mockups in `mockups/`)

| # | Item | Decision |
|---|---|---|
| 1 | Phone layout: canvas on top, controls below | Approved |
| 2 | Dialogs: one backdrop, one Calibration width | Use the Settings blur backdrop for every dialog; one Calibration width |
| 3 | Sentence case for labels and docs headings | Approved (feature names keep capitals) |
| 4 | Numbers follow the app language | Approved |
| 5 | Primary actions blue (no green buttons) | Approved |
| 6 | German form of address | "du" everywhere; Privacy and Terms keep "Sie" |
| 7 | Feature names | Translate them in every language, German included |
| 8 | Two-line filament rows | Rejected |
| 9 | Image caption at the bottom-left of the canvas | Approved |
| 10 | Merge small colors: "grew past the threshold" count + Escape closes | Approved |
| 11 | "Changes N px" status in Border and Round edges | Approved |
| 12 | Empty state: dim 2D controls, focus on Choose image | Approved |
| 13 | Screen-reader names for HD fields and height sliders | Approved |
| 14 | Readability | Faded groups only; the blue "1 imported" box stays |
