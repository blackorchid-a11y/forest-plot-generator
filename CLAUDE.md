# Forest Plot Generator: project context

An offline desktop app (Electron) that makes publication-quality medical figures:
forest, funnel, Kaplan-Meier, ROC, group comparison, category bar, time course,
scatter and Bland-Altman plots. The name is historical.

The people who use it are clinicians and researchers. Two things matter above all:
the numbers have to be right, and the figure has to be good enough to submit.

## Stack
TypeScript, React 19, `electron-vite` (Vite), Electron, Radix UI, Zustand + Immer,
PapaParse (CSV), SheetJS (Excel). Everything is bundled: **nothing may be fetched at
run time**, no CDN, no telemetry. All packages are `devDependencies`; the installer
contains only `out/` and Electron.

SheetJS comes from the npm alias `xlsx` → `@e965/xlsx`, because SheetJS publishes 0.20.x
only on its own CDN. Do not go back to npm's `xlsx@0.18.5`, which has known CVEs.

## Where things are
```
src/main/       window, menus, files, recent list, crash recovery, PDF printing
src/preload/    the only bridge between the page and the main process
src/shared/     types of that bridge
src/worker/     separate process that reads one spreadsheet (SheetJS)
src/core/       pure code: stats/, data/ (tables, parsing, import), scene/, axis/,
                text/ (font metrics), figure/ (panels, journal sizes), project/
                (file format, old projects), raster/ (PNG and TIFF writers)
src/charts/     one folder per graph type; registry.ts, inspectors.ts
src/renderer/   the interface: shell/, grid/, ui/ (controls), store/, export/
src/assets/     bundled fonts and their measurements (tools/build-fonts.py)
test/           vitest: core/, stats/ (against R), charts/, reference/ (R scripts + JSON)
e2e/            tests that drive the real app
tools/          gallery.mjs draws every example graph to PNG
docs/adding-a-chart.md   the contract every graph type follows. Read it before touching a graph.
```

## How a figure is made
`data table → compute → layout → Scene → screen / SVG / PDF / PNG / TIFF`

- Cells stay the text the user typed. A cell that cannot be read is flagged, never guessed.
- `compute` does all statistics and no drawing; `layout` all drawing and no statistics. Both are pure.
- A `Scene` is a flat list of shapes and text in points. Screen and every export draw the
  same scene, so they cannot differ. Do not draw anything outside it.
- Text is measured with the bundled fonts' real widths. Never estimate a width.
- `src/core` and the pure chart files may not import React, Node or Electron (ESLint checks this).

## Commands
```bash
npm install          # Node 22.12 or later
npm start            # build and run
npm run dev          # run with live reload
npm run typecheck
npm run lint
npm test             # unit tests, statistics against R, generated figures
npm run test:e2e     # drives the real app; needs a display
npm run gallery      # draw every example to gallery-output/, to look at
npm run build        # Windows installer
npm run build-mac    # macOS disk image
```
On a machine without a display: `xvfb-run -a npm run test:e2e`. Set `E2E_APP` to an
executable to test a packaged app.

Before calling a change finished: `typecheck`, `lint` and `test`; `test:e2e` as well if it
touches the interface, files or export; and look at the figures it affects.

## Rules worth knowing
- **Statistics** are compared with R in `test/stats`. The expected values come from the
  scripts in `test/reference`; change the script and run it again, never the JSON.
- **Old projects must keep opening** (`src/core/project`). `.medfig` files carry a format
  number: raise it and add a migration when the format changes. `.json` projects of
  versions 2 and 3 are converted, and never written to.
- **Settings** are read through fields with defaults, so a missing or damaged one cannot
  break a project. Everything the user can change goes through `edit…` in
  `store/editor.ts`, which is what makes undo work.
- **Security**: the page is sandboxed (`contextIsolation`, no Node), has a strict CSP, may
  not navigate, and can only write files the user picked in a dialog. Keep it so.
- **Journal sizes** (`core/figure/journals.ts`) only from the publisher's own page, with its link.
- **Fonts** are metric twins of Arial, Times New Roman and Calibri (Arimo, Tinos, Carlito).
  SVG files name the real font first; PDF and bitmaps use the bundled one.
- **Interface text**: British spelling, sentence case, plain words, no alerts.

## Git and releases
Work on a branch and open a pull request to `main`; `.github/workflows/build.yml` runs all
checks, then builds and tests both installers.

To release: set `version` in `package.json`, date the entry in `CHANGELOG.md`, merge to
`main`, and publish a GitHub Release with a new tag `vX.Y.Z` on `main`. The workflow builds
the tag and attaches both installers. If attaching fails, run the workflow by hand with
`release_tag` set to the tag. Installers are not signed with a
certificate; the macOS app has an ad-hoc signature (`identity: "-"`), without which macOS calls it
damaged. Never commit installers or `dist/`.
