# Adding a graph type

The app knows nothing about any particular graph. Each one is a folder in
`src/charts/<type>/` that implements the contract in
`src/core/chart/contract.ts`. `src/charts/forest/` is the reference example.

```
data table ──► compute ──► layout ──► Scene ──► screen, SVG, PDF, PNG, TIFF
(cells as      (numbers,    (shapes and text
 typed text)    issues)      in points)
```

| File | Holds | May import |
|---|---|---|
| `spec.ts` | settings (built from the fields in `core/spec.ts`) and the columns it reads | `core` |
| `compute.ts` | `(table, spec) → result`: all statistics, no drawing | `core` |
| `layout.ts` | `(result, spec, ctx) → PanelLayout`: all drawing, no statistics | `core` |
| `describe.ts` | tables, methods sentence, legend and alt text for the Results tab | `core` |
| `samples.ts` | start-screen cards with example data | `core` |
| `index.ts` | the `ChartModule` | the files above |
| `Inspector.tsx` | the settings panel | also React and `@ui/index` |

What several graphs share but `core` has no use for is in `src/charts/shared/`
(reading measurements, kinds of centre and spread, wording of tests and stars, room for
brackets).

Register the module in `src/charts/registry.ts` and the panel in
`src/charts/inspectors.ts`. Statistics that are not tied to one graph live in
`src/core/stats/`, with a file per topic. ESLint stops `core` and the pure chart
files from importing React, Node or the app.

## Rules

**Data.** Cells are the text the user typed. Read them with
`readNumber(row, 'role')` → `{ value, problem }` (`core/data/read.ts`; `parseCount` for
whole numbers), `row.text('role')`, `parseBinary` (`core/data/parse.ts`).
"<5" is not 5: only P values may have a bound (`row.number`). An empty cell is missing data; a cell that cannot be
read is an `Issue` with `rowId` and `role` (the table flags the cell) and is
left out: never guess, never throw. If nothing can be drawn, set
`result.empty` to one sentence that says what to do next. Anything a reader or
statistician should know (rows left out, too few observations, an assumption
broken) is an issue with severity `warning` or `info`.

One table can feed several graphs, and columns keep their part when the graph
type changes, so use the same role keys for the same thing: `label` (name of a
row), `group`, `value`, `time`, `event`, `id` (patient or subject), `x`, `y`,
`stratum`, `outcome`, `subgroup`, `mean`, `sd`, `n`, `estimate`, `low`, `high`. Give every role the
header names people really use as `aliases` (lower case, letters and digits
only).

**Speed.** `compute` runs after every edit and every change of a setting, and has
to stay under about 20 ms for 2,000 rows. Cache anything slower (bootstraps,
permutations) by the data it depends on, and make it repeatable with
`seededRandom`.

**Statistics.** Match an R package and say which in a comment. Keep the numbers
at full precision in the result; format only in `layout` and `describe`.
When a quantity is not defined (n = 1, no events, all values equal), show it as
missing and explain why; do not print `NaN` or a made-up number.

**Settings.** `spec` must be plain JSON. Every field needs a default and must
survive `spec.read(anything)`. Use `null` or `''` for "automatic". Settings that
no longer apply are ignored, not deleted, so switching back restores them.

**Drawing.** Use only `ctx.style` and `ctx.sizes` for fonts, line widths and
colours: every graph has to look like part of one figure. Measure text with
`measureText`; never assume a width. Nothing may leave `ctx.width`, overlap, or
be cut off, from 40 to 260 mm wide, with long names and extreme values. If
something has to give, wrap, thin out or drop it, and say so in `warnings`.
Text may use `*italic*`, `^super^`, `~sub~` and `**bold**` (`core/text/rich.ts`);
statistical symbols are italic (*P*, *n*, *r*).
X-y graphs use `layoutFrame` (`core/chart/frame.ts`), which handles axes,
titles, legend, notes, panel alignment and the space below the axis. It repeats
until sizes settle, so what you pass must depend only on the width and height it
gives you. Check what it had to give up and say so: `namesCut` (category names
shortened), `categorySize` (their size), `legendMoved` (use `LEGEND_MOVED`). Wrap the
layout in `withClearLegend`, so that a legend inside the plot never lies over data.

**Editing in the figure.** Give shapes a `target` (`axis.x`, `legend`,
`series:<name>`, `row:<id>` or a name of your own, such as `roc.cutoff`): clicking
the shape opens every inspector `Section` that lists it in `targets`. Give text
an `edit` path so that double-clicking edits it: `spec.<key>` for a text
setting, `cell.<rowId>.<role>` for a table cell, or your own path handled by
`editText`. An axis title is `spec.x.title`.

**Groups.** Use `seriesField`, `resolveSeries` and `seriesLegend`
(`core/chart/series.ts`) with `<SeriesList>` in the inspector. A group's colour
belongs to its name and does not change when groups are reordered or hidden; list
the names in `coloured`, so that it is also the same in every graph of a figure.
Hidden groups are left out of the drawing *and* the tests. Rows without a group
are left out with a warning where groups are compared, and shown as "No group"
(`nameGroups`) where every point is drawn.

**Words.** British spelling, sentence case, plain words: the reader is a
clinician, not a statistician or a programmer. Controls say what they do
("Show the number at risk"), help lines say when to use it. No jargon without a
gloss. Explain the choice between tests in one line where it is made.

**Examples.** A card's `spec` holds settings that make this kind of graph and `wording`
those that belong to the example only. With "Start with my data" the table gets
the roles' own labels as headings; give a column a `blank` name if that reads badly.

## Tests

- `test/reference/<topic>.R` prints expected values as JSON; the `.json` is
  committed. `test/stats/<topic>.test.ts` compares with `expectClose`: 6
  significant digits for closed forms, 4 for iterative or simulated results.
  Include awkward data: ties, zero cells, n of 1 or 2, all values equal, empty
  groups.
- `test/charts/<type>.test.ts` uses the helpers in `test/support/figures.ts`:
  what the figure says for known data, bad cells, empty data, and a loop over at
  least 200 generated figures (random settings, sizes and labels) checked with
  `expectClean`, which fails on any overlapping or cut-off text.
- `node tools/gallery.mjs <name> --out <dir> --width 84,174` draws the examples to
  PNG. Look at them, at single- and double-column width, with `--grey`, and with
  other settings through `--spec`.
