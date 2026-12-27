# Forest Plot Generator

A desktop app for making publication-quality medical figures. Paste or import your
data, pick a graph, and export a file at the size and resolution a journal asks for.
It works without an internet connection, and your data never leaves your computer.

![A meta-analysis in the app: the figure above, its data table below, settings on the right](docs/images/app.png)

## Graphs

| Graph | For |
|---|---|
| **Forest plot** | Meta-analysis from events, from means or from published estimates; risk factors and regression results; trial subgroups |
| **Funnel plot** | Small-study effects and publication bias: Egger, Begg, Harbord and Peters tests, trim-and-fill, significance contours |
| **Kaplan-Meier curve** | Survival and time to event, with the number at risk, log-rank test, hazard ratio and medians; cumulative incidence with competing risks |
| **ROC curve** | How well a test or model discriminates, the best cut-off, and comparing several (DeLong) |
| **Group comparison** | Bars, boxes, violins, dots, and before–after lines, with tests between groups |
| **Category bars** | Percentages and counts, grouped or stacked, including ordered scales and survey answers |
| **Time course** | Means or medians over time, by group, with tests at each time and repeated-measures analysis |
| **Scatter plot** | Correlation, regression, smooth curves, bubbles, and method comparison (Deming, Passing–Bablok) |
| **Bland-Altman plot** | Agreement between two methods, with one or several measurements per person |

Each comes with example data. Every number the app calculates is in the *Results* tab,
with a methods sentence and a figure legend to copy into your manuscript.

## Install

Download the installer from the [latest release](../../releases/latest).

- **Windows** 10 or later, 64-bit: the `.exe`. The app is not signed, so Windows may show
  “Windows protected your PC”; choose *More info*, then *Run anyway*.
- **macOS** 13 or later: the `.dmg` ending in `arm64` for Apple silicon, the other one for
  Intel. The first time, allow it under *System Settings → Privacy & Security → Open Anyway*.

## Using it

1. Choose a graph on the start screen, and start with your own data or with the example.
2. Fill in the table: type, paste from Excel, or use *Import…* for CSV, Excel and
   OpenDocument files. Columns are matched by their headings, and you can change what each one means.
   Cells the app cannot read stay as they are and are marked; nothing is guessed.
3. Click any part of the figure to open its settings. Double-click a text to change it.
4. Choose your journal or page size under *Page*, then *Export* to PDF, SVG, PNG or TIFF.

A few things that save time:

- `1.52 (1.20–1.90)` typed in an estimate column fills the interval too, and `<0.001` works as a P value.
- *Add a graph* puts several graphs on one page as panels A, B, C. They can share one data table.
- Right-click a row to leave it out of the analysis without deleting it, or to colour it.
- Everything can be undone (Ctrl/⌘ Z). Unsaved work is kept if the app or the computer stops.
- A style you like can be saved and used for every new figure.

Projects are saved as `.medfig` files. **Projects from versions 2 and 3** (`.json`) open too, with
the same data and numbers and the new look. The old files are never changed.

## The statistics

Results are checked against R (metafor, meta, survival, cmprsk, pROC, multcomp, DescTools and
base R) every time the app is built. The scripts and expected values are in
[`test/reference`](test/reference). The methods sentence in the *Results* tab names the exact
method used. New meta-analyses use a random-effects model (REML) unless you change it.

The app calculates what you ask for; whether a test suits your study is still yours to judge.

## Fonts

Figures use Arimo, Tinos and Carlito, which have the same widths as Arial, Times New Roman and
Calibri, so nothing moves if a journal replaces them. In SVG files the text stays editable and
asks for the real font first.

## Development

```bash
npm install
npm start          # build and run
npm test           # unit tests and statistics
npm run test:e2e   # tests that drive the real app
npm run build      # Windows installer (npm run build-mac on a Mac)
```

[`CLAUDE.md`](CLAUDE.md) describes how the project is organised, and
[`docs/adding-a-chart.md`](docs/adding-a-chart.md) how to add a graph type.
Changes in each version are in [`CHANGELOG.md`](CHANGELOG.md).

## Licence

Copyright © 2025–2026 Forest Plot Generator. All rights reserved. The bundled fonts are
under the SIL Open Font License; see [`src/assets/fonts`](src/assets/fonts/LICENSES.md).
