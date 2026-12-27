import type { LayoutContext } from '@core/chart/contract';
import { rect } from '@core/scene/build';
import { corners, hatch } from '@core/scene/hatch';
import type { Rect, SceneNode } from '@core/scene/types';
import { inkOn } from '@core/style';
import type { Paint } from './colours';
import type { CategoriesResult, Cell } from './compute';
import type { CategoriesSpec } from './spec';
import { insideLabel, type Stage } from './stage';
import { share, valueForms } from './text';

/** One bar, or one part of a stacked bar. */
export interface Segment {
  cell: Cell;
  paint: Paint;
  target: string;
}

export interface Drawn {
  nodes: SceneNode[];
  /** How far out each slot is taken up. */
  reach: number[];
  /** Middle and outer end of every bar, by slot. */
  bars: { across: number; reach: number }[][];
  warnings: string[];
}

/** Thickest bar: beyond this, few bars in a wide graph look like blocks. */
const THICKEST = { vertical: 40, horizontal: 20 };

export const valueOf = (cell: Cell, measure: CategoriesResult['measure']): number => (measure === 'count' ? cell.count : 100 * share(cell));

const fillBar = (box: Rect, { paint, target }: Segment): SceneNode[] => {
  const { x, y, width, height } = box;
  return [rect(x, y, width, height, { fill: paint.fill, target }), ...hatch(corners(x, y, width, height), paint.hatch, { spacing: 3.6, stroke: inkOn(paint.fill), strokeWidth: 0.6, target })];
};

/** Bars side by side, with intervals and values beyond their ends; values longer than `longest` are left out. */
export function drawGrouped(slots: Segment[][], stage: Stage, result: CategoriesResult, spec: CategoriesSpec, ctx: LayoutContext, longest: number): Drawn {
  const { style, sizes } = ctx;
  const { measure } = result;
  const width = Math.max(1, ...slots.map((s) => s.length));
  const pitch = Math.min((stage.band * spec.barWidth) / width, stage.vertical ? THICKEST.vertical : THICKEST.horizontal);
  const thickness = width > 1 ? pitch - Math.min(1.2, pitch * 0.08) : pitch;
  const zero = stage.out(0);
  const place = (i: number, k: number) => stage.centres[i]! + pitch * (k - (slots[i]!.length - 1) / 2);
  const intervalShown = (cell: Cell) => cell.interval !== null && measure !== 'count';
  const reachOf = (cell: Cell) => Math.min(stage.end, stage.out(intervalShown(cell) ? 100 * cell.interval!.high : valueOf(cell, measure)));

  // One form of the values for the whole graph, the fullest that fits every bar.
  const cells = slots.flat().map((s) => s.cell).filter((c) => c.of > 0 || c.count > 0);
  const room = width === 1 ? stage.band * 0.98 : pitch * 0.98;
  const forms = Math.max(0, ...cells.map((c) => valueForms(c, result, spec, style.numbers).length));
  const fitting = Array.from({ length: forms }, (_, f) => f).find((f) => cells.every((c) => {
    const size = stage.size(valueForms(c, result, spec, style.numbers)[f]!);
    return size.across <= room && size.out <= longest;
  }));

  const nodes: SceneNode[] = [];
  const bars = slots.map((segments, i) => segments.map((segment, k) => {
    const { cell, target } = segment;
    const across = place(i, k);
    if (!cell.of && !cell.count) return { across, reach: zero };
    const end = Math.min(stage.end, stage.out(valueOf(cell, measure)));
    if (end > zero) nodes.push(...fillBar(stage.bar(across, thickness, zero, end), segment));
    let reach = reachOf(cell);
    if (intervalShown(cell)) {
      const low = stage.out(100 * cell.interval!.low);
      const cap = Math.min(thickness * 0.22, 3);
      const stroke = { strokeWidth: style.dataWidth * 0.8, target };
      // The part of the interval that lies on the bar is drawn in a colour that shows there.
      const onBar = inkOn(segment.paint.fill);
      if (low < end) {
        // On a pattern, a band of the plain colour keeps the lines apart.
        const band = { strokeWidth: stroke.strokeWidth + 2.4, stroke: segment.paint.fill, target };
        for (const look of segment.paint.hatch ? [band, { ...stroke, stroke: onBar }] : [{ ...stroke, stroke: onBar }]) {
          nodes.push(stage.line(across, low, across, end, look), stage.line(across - cap, low, across + cap, low, look));
        }
      }
      if (reach > end) nodes.push(stage.line(across, end, across, reach, { ...stroke, stroke: style.ink }));
      if (stage.out(100 * cell.interval!.high) <= stage.end + 0.01) nodes.push(stage.line(across - cap, reach, across + cap, reach, { ...stroke, stroke: style.ink }));
    }
    if (fitting !== undefined) {
      const lines = valueForms(cell, result, spec, style.numbers)[fitting]!;
      reach += stage.vertical ? 1.2 : 2.6;
      nodes.push(...stage.label(across, reach, lines, { target }));
      reach += stage.size(lines).out;
    }
    return { across, reach };
  }));
  const asked = spec.values !== 'auto' && spec.values !== 'none';
  return {
    nodes, bars, reach: bars.map((b) => Math.max(zero, ...b.map((x) => x.reach))),
    warnings: asked && fitting === undefined && cells.length
      ? [`The numbers do not fit ${stage.vertical ? 'above' : 'beside'} the bars at ${sizes.small.toFixed(1)} pt. Make the graph larger, or show only n or %.`] : []
  };
}

/** Bars built from parts, on one side of zero or, when diverging, on both. */
export function drawStacked(slots: Segment[][], stage: Stage, result: CategoriesResult, spec: CategoriesSpec, ctx: LayoutContext): Drawn {
  const { style, sizes } = ctx;
  const { measure } = result;
  const thickness = Math.min(stage.band * spec.barWidth, stage.vertical ? THICKEST.vertical * 1.6 : THICKEST.horizontal * 1.6);
  const nodes: SceneNode[] = [];
  const edges: number[][] = [];
  let missing = 0;
  slots.forEach((segments, i) => {
    const values = segments.map((s) => valueOf(s.cell, measure));
    let at = stackStart(values, result.display === 'diverging');
    edges.push([at]);
    segments.forEach((segment, k) => {
      const [from, to] = [stage.out(at), stage.out(at + values[k]!)];
      at += values[k]!;
      edges[i]!.push(at);
      if (to - from < 0.05) return;
      // A hairline of background between the parts keeps similar shades apart.
      const gap = to - from > 1.6 ? 0.3 : 0;
      const box = stage.bar(stage.centres[i]!, thickness, from + (k ? gap : 0), to - (k < segments.length - 1 ? gap : 0));
      nodes.push(...fillBar(box, segment));
      const [value] = valueForms(segment.cell, result, spec, style.numbers)[0] ?? [];
      if (!value) return;
      const need = stage.size([value]);
      const fits = stage.vertical ? need.across <= thickness - 2 && sizes.small * 1.12 <= to - from : need.out <= to - from - 2 && sizes.small * 1.12 <= thickness;
      if (fits) nodes.push(...insideLabel(box, value, ctx, inkOn(segment.paint.fill), segment.paint.hatch ? segment.paint.fill : null, segment.target));
      else missing += 1;
    });
  });
  if (spec.connect) {
    for (let i = 1; i < slots.length; i += 1) {
      const [left, right] = [stage.centres[i - 1]! + thickness / 2 + 0.6, stage.centres[i]! - thickness / 2 - 0.6];
      if (right - left < 1) continue;
      for (let k = 1; k < slots[i]!.length; k += 1) {
        nodes.push(stage.line(left, stage.out(edges[i - 1]![k]!), right, stage.out(edges[i]![k]!), { stroke: '#8F8F8F', strokeWidth: 0.5, target: 'bars' }));
      }
    }
  }
  const asked = spec.values !== 'auto' && spec.values !== 'none';
  const reach = edges.map((e) => Math.min(stage.end, stage.out(e.at(-1)!)));
  return {
    nodes, reach, bars: reach.map((r, i) => [{ across: stage.centres[i]!, reach: r }]),
    warnings: missing && (asked || nodes.some((n) => n.kind === 'text')) ? [`${missing} ${missing === 1 ? 'part is' : 'parts are'} too small for ${missing === 1 ? 'its' : 'their'} number.`] : []
  };
}

/** Where a stack begins: at 0, or so far below it that the middle of an odd number of parts is centred on 0. */
export function stackStart(values: readonly number[], diverging: boolean): number {
  if (!diverging) return 0;
  const half = Math.floor(values.length / 2);
  return -values.slice(0, half).reduce((a, b) => a + b, 0) - (values.length % 2 ? values[half]! / 2 : 0);
}
