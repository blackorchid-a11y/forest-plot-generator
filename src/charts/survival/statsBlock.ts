import type { LayoutContext } from '@core/chart/contract';
import type { Series } from '@core/chart/series';
import { formatFixed, formatPlain, type NumberFormat } from '@core/format/numbers';
import { text } from '@core/scene/build';
import type { SceneNode } from '@core/scene/types';
import { centreShift, lineHeight, measureText, wrapText } from '@core/text/measure';
import { type Estimate, pointAt } from '@core/stats/survival';
import { type Outcome, shownRatios, type SurvivalResult } from './compute';
import type { SurvivalSpec } from './spec';
import {
  capital, causeLabel, estimateText, HAZARD_NAMES, intervalText, medianName, NOT_REACHED, percentLevel, testLabel, timeDecimals, trendLabel, unitName
} from './wording';

// The results printed inside the graph: a small table with a row per group
// when there is something to say about each, and lines of text under it.

interface Column {
  name: string;
  /** What the numbers count: "months", or "%". */
  unit: string;
  /** Whether each number has an interval. */
  interval: boolean;
  cells: string[];
}

export interface Block {
  /** Names of the groups; empty when there is just one. */
  names: string[];
  columns: Column[];
  lines: string[];
  /** "95% CI" */
  interval: string;
}

/** The part of a curve at a time, as a probability of being event-free or of the event. */
export function valueAt(outcome: Outcome, g: number, time: number, result: SurvivalResult, spec: SurvivalSpec): Estimate {
  if (time > result.groups[g]!.last) return { value: NaN, low: NaN, high: NaN };
  const rising = spec.kind === 'competing';
  const point = pointAt(outcome.curves[g]!, time) ?? { value: rising ? 0 : 1, low: NaN, high: NaN, se: 0 };
  // Before the first event the variance is 0, which is not a certain result but an unknown one.
  if (!(Number.isFinite(point.se) && point.se! > 0) && (point.value === 0 || point.value === 1)) return { value: rising || spec.direction === 'survival' ? point.value : 1 - point.value, low: NaN, high: NaN };
  if (rising || spec.direction === 'survival') return point;
  return { value: 1 - point.value, low: 1 - point.high, high: 1 - point.low };
}

export const percentText = (e: Estimate, format: NumberFormat, missing = NOT_REACHED): string =>
  estimateText({ value: e.value * 100, low: e.low * 100, high: e.high * 100 }, 1, format, missing);

/** "12-month survival" */
export function timeName(time: number, result: SurvivalResult, spec: SurvivalSpec, format: NumberFormat): string {
  const what = spec.kind === 'competing' ? 'incidence' : spec.direction === 'survival' ? 'survival' : 'risk';
  return result.unit ? `${formatPlain(time, format)}-${unitName(result.unit, 1)} ${what}` : `${capital(what)} at ${formatPlain(time, format)}`;
}

export const meanName = (result: SurvivalResult, format: NumberFormat): string =>
  `Restricted mean to ${formatPlain(Number(result.meanUntil.toPrecision(4)), format)}${result.unit ? ` ${result.unit}` : ''}`;

export const usedTimes = (spec: SurvivalSpec): number[] => [...new Set(spec.times)].filter((t) => Number.isFinite(t) && t >= 0).sort((a, b) => a - b);

export function statsBlock(result: SurvivalResult, spec: SurvivalSpec, groups: readonly Series[], causes: readonly Series[], format: NumberFormat): Block {
  const main = result.outcomes[0]!;
  const interval = `${percentLevel(spec)}% CI`;
  const unit = result.unit ?? '';
  const decimals = timeDecimals(Math.max(...result.groups.map((g) => g.last)));
  const hazardDecimals = spec.decimals ?? 2;
  const several = groups.length > 1;
  const columns: Column[] = [];
  const lines: string[] = [];

  if (spec.showCounts) columns.push({ name: 'Events / patients', unit: '', interval: false, cells: result.groups.map((g) => `${g.events} / ${g.n}`) });
  if (spec.showMedian && spec.kind === 'survival') {
    columns.push({ name: medianName(spec.quantile), unit, interval: true, cells: result.groups.map((g) => estimateText(g.quantile!, decimals, format)) });
  }
  if (spec.showTimes) {
    for (const time of usedTimes(spec)) {
      columns.push({
        name: timeName(time, result, spec, format), unit: '%', interval: true,
        cells: result.groups.map((_, g) => percentText(valueAt(main, g, time, result, spec), format, NOTHING))
      });
    }
  }
  if (spec.showMean && spec.kind === 'survival' && result.groups.some((g) => g.mean)) {
    columns.push({ name: meanName(result, format), unit: '', interval: true, cells: result.groups.map((g) => (g.mean ? estimateText(g.mean, decimals, format) : NOTHING)) });
  }

  const outcomes = spec.allCauses ? result.outcomes : [main];
  const { short } = HAZARD_NAMES[result.hazard];
  if (several) for (const outcome of outcomes) {
    const ratios = spec.showHazard ? shownRatios(outcome, result)?.ratios ?? [] : [];
    const own: string[] = [];
    const cause = outcomes.length > 1 ? `${causeLabel(causes[result.outcomes.indexOf(outcome)]!)}: ` : '';
    if (ratios.length && groups.length === 2) {
      own.push(`${short} ${formatFixed(ratios[0]!.ratio, hazardDecimals, format)} (${interval} ${intervalText(ratios[0]!, hazardDecimals, format)})`);
    } else if (ratios.length) {
      columns.push({
        name: `${cause}${short}`, unit: '', interval: true,
        cells: result.groups.map((_, g) => {
          const r = ratios.find((x) => x.group === g);
          return g === result.reference ? REFERENCE : r ? estimateText({ value: r.ratio, low: r.low, high: r.high }, hazardDecimals, format) : NOTHING;
        })
      });
    }
    if (spec.showTest && outcome.test) own.push(testLabel(outcome.test, result, format));
    if (spec.showTest && outcome.trend) own.push(trendLabel(outcome.trend, format));
    // With several kinds of event, each has one line of its own.
    if (cause && own.length) lines.push(`${cause}${own.join('; ')}`); else lines.push(...own);
  }
  return { names: several ? groups.map((g) => g.label) : [], columns, lines, interval };
}

const NOTHING = '–';
const REFERENCE = 'Reference';

/** One group needs no table: each result is a line of its own. */
function singleLines({ columns, lines, interval }: Block): string[] {
  return [...columns.map((c) => {
    const [value, range] = c.cells[0]!.split(' (');
    const unit = !c.unit || value === NOT_REACHED || value === NOTHING ? '' : c.unit === '%' ? '%' : ` ${c.unit}`;
    return `${c.name}: ${value}${unit}${range ? ` (${interval} ${range}` : ''}`;
  }), ...lines];
}

const heading = (c: Column, interval: string): string => `${c.name}${c.unit ? `, ${c.unit}` : ''}${c.interval ? ` (${interval.replace(' ', FIXED)})` : ''}`;

/** A space where a line must not break. */
const FIXED = '\u00A0';
/** Keeps "P = 0.03", "HR 0.62" and "(95% CI" together when a line is broken. */
const together = (line: string): string => line.replace(/(\S) (=|<|>) (?=\S)/g, `$1${FIXED}$2${FIXED}`).replace(/% CI (?=\S)/g, `%${FIXED}CI${FIXED}`)
  .replace(/(HR|\d%?) (?=[\d(])/g, `$1${FIXED}`);

export interface MeasuredBlock {
  width: number;
  height: number;
  draw: (x: number, y: number, side: 'left' | 'right') => SceneNode[];
}

const TARGET = 'survival.numbers';

/** Lays the block out in at most `room` points of width, wrapping headings and names. */
export function measureBlock(block: Block, room: number, ctx: LayoutContext): MeasuredBlock | null {
  const { sizes, style } = ctx;
  const size = sizes.small;
  const font = { family: style.font, size };
  const bold = { ...font, bold: true };
  const step = lineHeight(size) * 1.06;
  const shift = centreShift(font);
  const gap = size * 1.3;
  if (isEmpty(block)) return null;

  const single = !block.names.length;
  const lines = single ? singleLines(block) : block.lines;
  const [header, ...rows] = single || !block.columns.length ? []
    : [['', ...block.columns.map((c) => heading(c, block.interval))], ...block.names.map((name, g) => [name, ...block.columns.map((c) => c.cells[g]!)])];
  let widths: number[] = [];
  let heads: string[][] = [];
  let names: string[][] = [];
  if (header) {
    const cells = header.slice(1).map((_, c) => Math.max(...rows.map((r) => measureText(r[c + 1]!, font))));
    const nameWidth = Math.max(...rows.map((r) => measureText(r[0]!, font)));
    const spare = room - cells.reduce((a, w) => a + w + gap, 0);
    if (spare < size * 4) return null;
    const first = Math.min(nameWidth, spare);
    // Headings take the width of their numbers and wrap over a few lines.
    widths = [first, ...header.slice(1).map((title, c) => {
      const word = Math.max(...title.split(' ').map((w) => measureText(w, bold)));
      return Math.max(cells[c]!, word, Math.min(measureText(title, bold) / 3 + size, cells[c]! * 1.5));
    })];
    if (widths.reduce((a, w) => a + w + gap, -gap) > room) return null;
    heads = header.map((title, c) => (title ? wrapText(title, bold, widths[c]! + 0.01) : []));
    names = rows.map((r) => wrapText(r[0]!, font, first + 0.01));
  }
  const tableWidth = widths.length ? widths.reduce((a, w) => a + w + gap, -gap) : 0;
  // A line that is too long breaks between results first.
  const parts = lines.flatMap((l) => (measureText(l, font) <= room ? [l] : l.split(/(?<=;) /)));
  const wrapped = parts.flatMap((l) => wrapText(together(l), font, room));
  const headLines = Math.max(0, ...heads.map((h) => h.length));
  const width = Math.max(tableWidth, ...wrapped.map((l) => measureText(l, font)));
  const rowHeights = names.map((n) => step * n.length);
  const tableHeight = header ? headLines * step + size * 0.25 + rowHeights.reduce((a, h) => a + h, 0) + (wrapped.length ? size * 0.4 : 0) : 0;
  return {
    width, height: tableHeight + wrapped.length * step,
    draw: (x0, y0, side) => {
      const nodes: SceneNode[] = [];
      const start = side === 'right' ? x0 + width - tableWidth : x0;
      const left = (c: number) => start + widths.slice(0, c).reduce((a, w) => a + w + gap, 0);
      heads.forEach((head, c) => head.forEach((value, i) => {
        nodes.push(text(left(c) + widths[c]! / 2, y0 + (headLines - head.length + i + 0.5) * step + shift, value, size, { bold: true, anchor: 'middle', target: TARGET }));
      }));
      let y = y0 + headLines * step + (header ? size * 0.25 : 0);
      rows.forEach((row, r) => {
        names[r]!.forEach((value, i) => nodes.push(text(start, y + (i + 0.5) * step + shift, value, size, { target: TARGET })));
        row.slice(1).forEach((value, c) => nodes.push(text(left(c + 1) + widths[c + 1]! / 2, y + rowHeights[r]! / 2 + shift, value, size, { anchor: 'middle', target: TARGET })));
        y += rowHeights[r]!;
      });
      y = y0 + tableHeight;
      wrapped.forEach((value, i) => nodes.push(text(side === 'right' ? x0 + width : x0, y + (i + 0.5) * step + shift, value, size, {
        anchor: side === 'right' ? 'end' : 'start', target: TARGET
      })));
      return nodes;
    }
  };
}

export const isEmpty = (block: Block): boolean => !block.columns.length && !block.lines.length;

/** The same results as running text, for the space under the graph. */
export function blockNotes(block: Block): string[] {
  if (!block.names.length) return singleLines(block).map((l) => `${together(l)}.`);
  const table = block.columns.map((c) => {
    const reference = c.cells.indexOf(REFERENCE);
    const title = reference < 0 ? heading(c, block.interval) : `${c.name} vs ${block.names[reference]!} (${block.interval.replace(' ', FIXED)})`;
    const cells = c.cells.flatMap((cell, g) => (g === reference ? [] : [`${block.names[g]!}${FIXED}${cell.replace(/ /g, FIXED)}`]));
    return `${title}: ${cells.join('; ')}.`;
  });
  return [...table, ...(block.lines.length ? [`${together(block.lines.join('; '))}.`] : [])];
}
