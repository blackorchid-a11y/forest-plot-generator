import type { LayoutContext, PanelLayout } from '@core/chart/contract';
import { type CategoricalAxis, type Frame, type FrameSpec, layoutFrame, type NumericAxis } from '@core/chart/frame';
import { resolveSeries, seriesStyle, seriesTarget } from '@core/chart/series';
import { layoutFrameWithText, type Mark } from '@core/chart/statText';
import { formatCount } from '@core/format/numbers';
import { LEGEND_MOVED, type LegendEntry } from '@core/legend';
import { line, text } from '@core/scene/build';
import { nodeBounds } from '@core/scene/bounds';
import type { Rect, SceneNode } from '@core/scene/types';
import { inkOn, seriesColor } from '@core/style';
import { centreShift, lineHeight, measureText } from '@core/text/measure';
import { plainText } from '@core/text/rich';
import { type Drawn, drawGrouped, drawStacked, type Segment, stackStart, valueOf } from './bars';
import { type Bracket, drawBrackets } from './brackets';
import { categoryPaints, type Paint, paintOf } from './colours';
import type { CategoriesResult, GroupTest } from './compute';
import type { CategoriesSpec } from './spec';
import { makeStage, type Stage } from './stage';
import { EFFECT_NAMES, effectLine, effectText, overallForms, pForms, testLine, valueTitle } from './text';

/** `target` and `edit` of a category; groups use those of every graph with groups. */
export const categoryTarget = (name: string): string => `category:${name}`;

/** Where the results of the comparison go in this figure. */
export type Placement = 'line' | 'brackets' | 'columns' | 'none';

export function placementOf(result: CategoriesResult, spec: CategoriesSpec): Placement {
  if (result.groups.length < 2 || !result.tests.some((t) => t.outcome) || spec.showP === 'none') return 'none';
  // One comparison for the whole graph: a line of text, or brackets between the bars of the groups.
  if (result.exclusive || result.alongGroups) return spec.showP === 'pairs' && result.alongGroups && result.tests.length === 1 ? 'brackets' : 'line';
  return spec.showP === 'overall' && spec.direction === 'horizontal' ? 'columns' : 'brackets';
}

/** Whether the difference or ratio of two groups can be shown, and how. */
export function effectPlacement(result: CategoriesResult, spec: CategoriesSpec): 'line' | 'columns' | 'none' {
  if (result.groups.length !== 2 || !result.effects.length) return 'none';
  if (result.effects.length === 1) return 'line';
  return !result.exclusive && !result.alongGroups && spec.direction === 'horizontal' ? 'columns' : 'none';
}

export function categoriesLayout(result: CategoriesResult, spec: CategoriesSpec, ctx: LayoutContext): PanelLayout {
  const { style, sizes } = ctx;
  const { cells, alongGroups, display, measure } = result;
  const vertical = spec.direction === 'vertical';
  const stacked = display !== 'grouped';

  // ------------------------------------------------------ names and colours
  const categoryStyles = new Map(resolveSeries(result.allCategories, spec.categories, style).map((s) => [s.name, s]));
  const groupStyles = new Map(resolveSeries(result.allGroups, spec.groups, style).map((s) => [s.name, s]));
  const paints = categoryPaints(result, spec, style);
  const single: Paint = { fill: spec.color ?? seriesColor(style, 0), hatch: 0 };
  const alone = result.allGroups.length < 2;
  const series = alongGroups ? result.categories : result.groups;
  const slots = alongGroups ? result.groups : result.categories;
  const paintFor = (category: string, group: string): Paint => {
    if (alongGroups) return series.length > 1 || alone ? (result.allCategories.length > 1 ? paints.get(category)! : single) : paintOf(groupStyles.get(group)!, style);
    return alone ? single : paintOf(groupStyles.get(group)!, style);
  };
  const segments: Segment[][] = slots.map((_, i) => series.map((__, k): Segment => {
    const [c, g] = alongGroups ? [k, i] : [i, k];
    const [category, group] = [result.categories[c]!, result.groups[g]!];
    return {
      cell: cells[c]![g]!, paint: paintFor(category, group),
      target: alongGroups && (series.length > 1 || alone) ? categoryTarget(category) : alone ? 'bars' : seriesTarget(group)
    };
  }));
  const groupN = (k: number) => (spec.showN && result.groupTotals[k] !== null ? `*n*\u00A0=\u00A0${formatCount(result.groupTotals[k]!)}` : '');

  // ------------------------------------------------------------------ frame
  const placement = placementOf(result, spec);
  const effect = spec.effect !== 'none' ? effectPlacement(result, spec) : 'none';
  const warnings: string[] = [];
  const columns = placement === 'columns' || effect === 'columns' ? resultColumns(result, spec, ctx, placement === 'columns', effect === 'columns') : [];
  const columnsWidth = () => columns.reduce((sum, c) => sum + c.width + sizes.body * 1.1, 0);
  const dropColumn = () => warnings.push(`There is no room for “${plainText(columns.shift()!.title)}” beside the bars. Make the graph wider.`);
  // The bars and their names keep more than half of the width.
  while (columns.length && columnsWidth() > ctx.width * 0.46) dropColumn();
  const values = segments.map((s) => s.map((x) => valueOf(x.cell, measure)));
  const lowest = display === 'diverging' ? values.map((v) => stackStart(v, true)) : [0];
  const highest = display === 'grouped'
    ? segments.flat().map((s) => (s.cell.interval && measure !== 'count' ? 100 * s.cell.interval.high : valueOf(s.cell, measure)))
    : values.map((v, i) => (lowest[i] ?? 0) + v.reduce((a, b) => a + b, 0));
  const full = display === 'full' && result.categories.length + result.groups.length > 1;
  const { valueAxis } = spec;
  // More ticks than on other axes, because the axis ends at one and should not end far beyond the bars.
  const length = vertical ? (ctx.height ?? ctx.width * 0.72) - 60 : (ctx.width - columnsWidth()) * 0.55;
  const valueAxisSpec: NumericAxis = {
    kind: 'number', title: valueAxis.title || valueTitle(result), grid: valueAxis.grid, edit: 'spec.valueAxis.title', target: 'axis.value', absolute: display === 'diverging',
    count: Math.max(3, Math.min(8, Math.round(length / (vertical ? 24 : 34)))),
    request: {
      values: full ? [0, 100] : [...lowest, ...highest], options: { ...valueAxis, scale: 'linear', min: null }, includeZero: true, padding: 0.02,
      bounds: measure === 'count' ? [0, null] : display === 'diverging' ? [-100, 100] : [0, 100]
    }
  };
  // Few patients: no ticks at half a patient.
  const wholeTicks = () => {
    const end = Math.ceil(Math.max(...valueAxisSpec.request.values));
    if (measure !== 'count' || valueAxis.ticks.length || valueAxis.max !== null || end > 4) return;
    valueAxisSpec.request = { ...valueAxisSpec.request, padding: 0, options: { ...valueAxisSpec.request.options, ticks: Array.from({ length: Math.max(1, end) + 1 }, (_, i) => i) } };
  };
  wholeTicks();
  const namesOf = alongGroups ? groupStyles : categoryStyles;
  // The names of one stand along the axis, those of the other in the legend.
  const titles = [
    { title: spec.categoryTitle, edit: 'spec.categoryTitle', target: 'category' }, { title: spec.groupTitle, edit: 'spec.groupTitle', target: 'series' }
  ] as const;
  const [names, colours] = alongGroups ? [titles[1], titles[0]] : titles;
  const nameAxisSpec: CategoricalAxis = {
    kind: 'category', labels: slots.map((name) => namesOf.get(name)!.label), sublabels: alongGroups && !alone ? slots.map((_, i) => groupN(i)) : undefined,
    title: names.title, edit: names.edit, target: names.target, hideLine: display === 'diverging',
    labelEdit: (i) => (slots[i] ? (alongGroups ? seriesTarget(slots[i]) : categoryTarget(slots[i])) : undefined),
    rowHeight: sizes.body * (stacked ? 2.7 : 1.35 + 1.45 * series.length)
  };
  const entries = series.length > 1 ? series.map((name, k): LegendEntry => {
    const own = (alongGroups ? categoryStyles : groupStyles).get(name)!;
    const paint = segments[0]![k]!.paint;
    const target = alongGroups ? categoryTarget(name) : seriesTarget(name);
    return { key: 'swatch', label: own.label, small: alongGroups || !groupN(k) ? undefined : `(${groupN(k)})`, color: paint.fill, hatch: { pattern: paint.hatch, stroke: inkOn(paint.fill) }, target, edit: target };
  }) : [];
  // Beside an upright stack the names read in the same order as its parts.
  if (stacked && vertical && !['top', 'bottom'].includes(spec.legend)) entries.reverse();
  if (entries.length && colours.title.trim()) entries.unshift({ key: 'title', label: colours.title, color: style.ink, edit: colours.edit, target: colours.target });
  const base: FrameSpec = {
    ...(vertical ? { x: nameAxisSpec, y: valueAxisSpec } : { x: valueAxisSpec, y: nameAxisSpec }),
    legend: { entries, position: spec.legend }, boxed: spec.boxed, aspect: 0.72
  };

  // ------------------------------------------------- bars and what is beyond
  // What is beyond the bars never takes more than this from them.
  const most = vertical ? (ctx.height === null ? ctx.width * 0.6 : ctx.height * 0.45) : ctx.width * 0.55 - columnsWidth();
  let withBrackets = placement === 'brackets';
  const draw = (frame: Frame) => {
    const stage = makeStage(frame, ctx, vertical);
    const drawn = stacked ? drawStacked(segments, stage, result, spec, ctx) : drawGrouped(segments, stage, result, spec, ctx, vertical ? Infinity : Math.min(ctx.width * 0.26, most));
    const brackets = withBrackets ? drawBrackets(bracketsFor(result, spec, stage, drawn, ctx), stage, ctx) : null;
    return { drawn, brackets, beyond: [...drawn.nodes, ...(brackets?.nodes ?? [])] };
  };
  const header = columns.length ? lineHeight(sizes.small) + 3 : 0;
  /** Room that labels and brackets need past the end of the axis. */
  const beyondOf = (frame: Frame): number => {
    const boxes = draw(frame).beyond.flatMap((n) => nodeBounds(n, style.font) ?? []);
    return Math.max(0, ...boxes.map((b) => (vertical ? frame.plot.y - b.y : b.x + b.width - frame.plot.x - frame.plot.width)));
  };
  const reserve = (room: number): FrameSpec => (vertical ? { ...base, headroom: room ? room + 2 : 0, aspect: 0.72 + Math.max(0, room - 24) / ctx.width }
    : { ...base, headroom: header, marginRight: (room ? room + 2 : 0) + columnsWidth() });
  let room = 0;
  /** The room depends on the size of the bars and the other way round. */
  const settle = (): Frame => {
    for (let pass = 0; ; pass += 1) {
      const frame = layoutFrame(reserve(room), ctx);
      const needed = beyondOf(frame);
      if (Math.abs(needed - room) < 0.5 || pass === 5) return frame;
      room = pass > 2 ? Math.max(room, needed) : needed;
    }
  };
  let stretched = false;
  // Brackets go first when the bars would become too small, then columns.
  for (;;) {
    const { plot } = settle();
    const flat = vertical && ctx.height !== null && plot.height < ctx.height * 0.3;
    const narrow = !vertical && plot.width < ctx.width * 0.24;
    // A box around the graph also goes around what stands at the ends of the bars, where the axis can be longer.
    if (spec.boxed && room > 0 && !stretched) {
      const length = vertical ? plot.height : plot.width;
      const longest = Math.max(...highest);
      valueAxisSpec.request.values = [...valueAxisSpec.request.values, longest / Math.max(0.4, 1 - (room + 4) / length)];
      stretched = true;
      wholeTicks();
      room = 0;
      continue;
    }
    if (withBrackets && (room > most || flat || narrow)) withBrackets = false;
    else if (columns.length && narrow) dropColumn();
    else break;
    room = 0;
  }

  const lines = textLines(result, spec, ctx, placement === 'line', effect === 'line');
  const { frame, nodes: written, box: textBox } = layoutFrameWithText(reserve(room), ctx, {
    lines, place: spec.textPlace, target: 'stats', clear: true, marks: (f) => draw(f).beyond.flatMap((n) => marksOver(n, style.font))
  });
  const { drawn, brackets, beyond } = draw(frame);
  const { plot, legendBox: key } = frame;
  // Bars seldom leave room for a legend: on top of them it would be unreadable.
  if (key && beyond.some((n) => overlaps(key, nodeBounds(n, style.font)))) {
    const moved = categoriesLayout(result, { ...spec, legend: 'top' }, ctx);
    return { ...moved, warnings: [LEGEND_MOVED, ...(moved.warnings ?? [])] };
  }

  // --------------------------------------------------------------- assembly
  warnings.push(...(frame.legendMoved ? [LEGEND_MOVED] : []), ...drawn.warnings);
  if (placement === 'brackets' && (!withBrackets || brackets?.dropped)) {
    warnings.push(`The P values do not fit ${vertical ? 'above' : 'beside'} the bars. Make the graph larger${spec.stars ? '' : ', show stars instead'}${spec.showP === 'pairs' ? ', or show one P for all groups' : ''}.`);
  }
  if (lines.length && !textBox && spec.textPlace !== 'auto' && spec.textPlace !== 'above') warnings.push('There is no room for the results in that corner, so they stand above the graph.');
  if (effect === 'line' && spec.effect !== 'none' && !result.effects[0]![spec.effect]) {
    warnings.push(`The ${EFFECT_NAMES[spec.effect].toLowerCase()} cannot be worked out, because the event happened to nobody or to everybody in a group.`);
  }
  if (frame.namesCut) warnings.push(`There is no room for all names. ${vertical ? 'Let the bars run sideways, or make the graph wider' : 'Make the graph higher'}.`);
  if (highest.some((v) => v > (vertical ? frame.y : frame.x).max + 1e-9)) warnings.push('Some bars are longer than the axis you set.');
  const under: SceneNode[] = display === 'diverging'
    ? [vertical ? line(plot.x, frame.y.at(0), plot.x + plot.width, frame.y.at(0), zeroLine(ctx)) : line(frame.x.at(0), plot.y, frame.x.at(0), plot.y + plot.height, zeroLine(ctx))] : [];
  const over = [...drawColumns(columns, frame, plot.x + plot.width + (room ? room + 2 : 0), ctx), ...(brackets?.nodes ?? []), ...written];
  return { ...frame.finish(under, [...drawn.nodes, ...over]), warnings };
}

const overlaps = (a: Rect, b: Rect | null): boolean => b !== null && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const zeroLine = (ctx: LayoutContext) => ({ stroke: ctx.style.ink, strokeWidth: ctx.style.axisWidth, target: 'axis.value' });

/** Points spread over a shape, so that text can keep clear of it. */
function marksOver(node: SceneNode, family: LayoutContext['style']['font']): Mark[] {
  const box = nodeBounds(node, family);
  if (!box) return [];
  const [columns, rows] = [Math.ceil(box.width / 5), Math.ceil(box.height / 5)];
  return Array.from({ length: (columns + 1) * (rows + 1) }, (_, i) => ({
    x: box.x + (box.width * (i % (columns + 1))) / Math.max(1, columns), y: box.y + (box.height * Math.floor(i / (columns + 1))) / Math.max(1, rows), r: 1
  }));
}

function bracketsFor(result: CategoriesResult, spec: CategoriesSpec, stage: Stage, drawn: Drawn, ctx: LayoutContext): Bracket[] {
  const numbers = ctx.style.numbers;
  const make = (test: GroupTest, bars: { across: number; reach: number }[], within: [number, number]): Bracket[] => {
    const own = test.members.map((k) => bars[k]!);
    const bracket = (a: number, b: number, p: number, overall = false): Bracket => ({
      overall,
      from: own[a]!.across, to: own[b]!.across, over: bars.filter((x) => x.across >= own[a]!.across - 0.01 && x.across <= own[b]!.across + 0.01), forms: (overall ? overallForms : pForms)(p, spec.stars, numbers), within
    });
    const pairs = spec.showP === 'pairs' && test.pairs.length ? test.pairs.map((p) => bracket(p.a, p.b, p.adjusted)) : null;
    const p = (i: number) => (pairs ? test.pairs[i]!.adjusted : test.p!);
    const all = pairs ?? (test.p !== null && own.length > 1 ? [bracket(0, own.length - 1, test.p, own.length > 2)] : []);
    return spec.significantOnly ? all.filter((_, i) => p(i) < 0.05) : all;
  };
  // Between the groups along the axis, or within the bars of each outcome.
  const { centres, band } = stage;
  if (result.alongGroups) return make(result.tests[0]!, drawn.bars.map((b, i) => ({ across: centres[i]!, reach: Math.max(...b.map((x) => x.reach)) })), [centres[0]! - band / 2, centres.at(-1)! + band / 2]);
  return result.tests.flatMap((test, i) => make(test, drawn.bars[i]!, [centres[i]! - band / 2, centres[i]! + band / 2]));
}

function textLines(result: CategoriesResult, spec: CategoriesSpec, ctx: LayoutContext, withTest: boolean, withEffect: boolean): string[] {
  const { numbers } = ctx.style;
  const lines: string[] = [];
  if (withTest) {
    for (const t of result.tests) {
      if (!t.outcome || t.p === null) continue;
      const name = t.category === null || result.tests.length === 1 ? '' : `${seriesStyle(spec.categories, t.category).label || t.category}, `;
      lines.push(name + testLine(t.outcome, t.p, t.members.length, spec, numbers));
    }
  }
  const [effect] = result.effects;
  if (withEffect && effect && spec.effect !== 'none') {
    const line = effectLine(effect, spec.effect, spec.level, numbers);
    const label = (settings: CategoriesSpec['groups'], name: string) => seriesStyle(settings, name).label || name;
    if (line) lines.push(line, `${result.exclusive ? `for ${label(spec.categories, effect.category)}, ` : ''}${label(spec.groups, effect.group)} vs ${label(spec.groups, effect.reference)}`);
  }
  return lines;
}

interface ResultColumn {
  title: string;
  cells: string[];
  width: number;
}

/** Results beside horizontal bars, one line per outcome. */
function resultColumns(result: CategoriesResult, spec: CategoriesSpec, ctx: LayoutContext, withP: boolean, withEffect: boolean): ResultColumn[] {
  const { numbers, font } = ctx.style;
  const small = { family: font, size: ctx.sizes.small };
  const column = (title: string, cells: string[]): ResultColumn => ({ title, cells, width: Math.max(...[title, ...cells].map((c) => measureText(c, small))) });
  const out: ResultColumn[] = [];
  if (withEffect && spec.effect !== 'none') {
    const kind = spec.effect;
    const byCategory = new Map(result.effects.map((e) => [e.category, e]));
    out.push(column(`${{ difference: 'Difference, %', riskRatio: 'RR', oddsRatio: 'OR' }[kind]} (${Math.round(spec.level * 100)}% CI)`,
      result.categories.map((c) => (byCategory.has(c) ? effectText(byCategory.get(c)!, kind, numbers) : ''))));
  }
  if (withP) out.push(column(numbers.pSymbol, result.tests.map((t) => (t.p === null ? '' : pForms(t.p, spec.stars, numbers).at(-1)!))));
  return out;
}

function drawColumns(columns: readonly ResultColumn[], frame: Frame, from: number, ctx: LayoutContext): SceneNode[] {
  const { sizes, style } = ctx;
  const shift = centreShift({ family: style.font, size: sizes.small });
  const nodes: SceneNode[] = [];
  let left = from;
  for (const { title, cells, width } of columns) {
    left += sizes.body * 1.1;
    nodes.push(text(left, frame.plot.y - 3, title, sizes.small, { target: 'stats' }));
    cells.forEach((value, i) => { if (value) nodes.push(text(left, frame.centres[i]! + shift, value, sizes.small, { target: 'stats' })); });
    left += width;
  }
  return nodes;
}
