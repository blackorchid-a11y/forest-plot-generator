import type { LayoutContext } from '@core/chart/contract';
import { circle, line, marker, type MarkerShape, path, type Point, polyline, rect } from '@core/scene/build';
import { corners, hatch } from '@core/scene/hatch';
import type { SceneNode, Stroke } from '@core/scene/types';
import { inkOn, tint } from '@core/style';
import type { CellResult } from './compute';
import type { GroupsSpec } from './spec';

// The marks of one group. Everything is drawn through a Pen, which knows
// whether the graph stands or lies: `along` is a place on the group axis and
// `value` one on the value axis, both in points.

export interface Pen {
  /** Position of a value, kept within the axis. */
  at: (value: number) => number;
  /** Position without that limit. */
  free: (value: number) => number;
  point: (along: number, value: number) => Point;
  /** +1 when higher values have larger coordinates (a lying graph), else −1. */
  up: 1 | -1;
}

export interface Paint {
  color: string;
  fill: string;
  /** Lines on top of the fill, such as the median. */
  detail: string;
  solid: boolean;
  pattern: number;
  shape: MarkerShape;
}

export interface Slot {
  /** Middle of the mark on the group axis, and its width. */
  centre: number;
  width: number;
  paint: Paint;
  target: string;
}

export const paintFor = (color: string, fill: 'solid' | 'light' | 'outline', ctx: LayoutContext, pattern: number, shape: MarkerShape): Paint => ({
  color, solid: fill === 'solid', pattern, shape,
  fill: fill === 'solid' ? color : fill === 'light' ? tint(color, 0.74) : ctx.style.background === 'none' ? 'none' : '#FFFFFF',
  detail: fill === 'solid' ? inkOn(color) : color
});

const segment = (pen: Pen, a1: number, v1: number, a2: number, v2: number, rest: Stroke & { target?: string }): SceneNode =>
  line(...pen.point(a1, v1), ...pen.point(a2, v2), rest);

/** A box between two values, with its line pattern. A bar has no line at its foot, where the axis is. */
function block(pen: Pen, slot: Slot, v1: number, v2: number, width: number, ctx: LayoutContext, open = false): SceneNode[] {
  const { paint, target, centre } = slot;
  const [x1, y1] = pen.point(centre - width / 2, v1);
  const [x2, y2] = pen.point(centre + width / 2, v2);
  const [x, y, w, h] = [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)];
  return [
    rect(x, y, w, h, { fill: paint.fill, target }),
    ...hatch(corners(x, y, w, h), paint.pattern, { spacing: ctx.sizes.body * 0.5, stroke: paint.solid ? paint.detail : paint.color, strokeWidth: ctx.style.axisWidth, target }),
    path(open ? polyline([[-1, v1], [-1, v2], [1, v2], [1, v1]].map(([side, v]) => pen.point(centre + (side! * width) / 2, v!))) : polyline(corners(x, y, w, h), true),
      { stroke: paint.color, strokeWidth: ctx.style.dataWidth * 0.85, target })
  ];
}

export const capWidth = (width: number, ctx: LayoutContext): number => Math.min(width * 0.45, ctx.sizes.body * 1.05);

/** Error bars; `side` limits them to one direction. */
export function errorBars(
  pen: Pen, slot: Slot, low: number, high: number, middle: number, side: 'both' | 'up' | 'down', color: string, ctx: LayoutContext, centre = slot.centre
): SceneNode[] {
  const stroke = { stroke: color, strokeWidth: ctx.style.dataWidth * 0.85, target: 'groups.errors' };
  const cap = capWidth(slot.width, ctx) / 2;
  const bottom = side === 'up' ? middle : low;
  const top = side === 'down' ? middle : high;
  if (Math.abs(pen.at(top) - pen.at(bottom)) < 0.05) return [];
  const nodes = [segment(pen, centre, pen.at(bottom), centre, pen.at(top), stroke)];
  // A bar that runs off the axis has no cap there.
  const inside = (v: number) => Math.abs(pen.free(v) - pen.at(v)) < 0.01;
  if (side !== 'down' && inside(high)) nodes.push(segment(pen, centre - cap, pen.at(high), centre + cap, pen.at(high), stroke));
  if (side !== 'up' && inside(low)) nodes.push(segment(pen, centre - cap, pen.at(low), centre + cap, pen.at(low), stroke));
  return nodes;
}

export const bar = (pen: Pen, slot: Slot, value: number, base: number, ctx: LayoutContext): SceneNode[] =>
  block(pen, slot, base, pen.at(value), slot.width, ctx, true);

export function boxMark(pen: Pen, slot: Slot, cell: CellResult, spec: GroupsSpec, ctx: LayoutContext, withOutliers: boolean): SceneNode[] {
  const { box } = cell;
  if (!box) return [];
  const { style, sizes } = ctx;
  const { paint, centre, width, target } = slot;
  const stroke = { stroke: paint.color, strokeWidth: style.dataWidth * 0.85, target };
  const cap = capWidth(width, ctx) / 2;
  const nodes: SceneNode[] = [];
  for (const [end, side] of [[box.low, box.q1], [box.high, box.q3]] as const) {
    if (Math.abs(pen.at(end) - pen.at(side)) < 0.05) continue;
    nodes.push(segment(pen, centre, pen.at(side), centre, pen.at(end), stroke), segment(pen, centre - cap, pen.at(end), centre + cap, pen.at(end), stroke));
  }
  nodes.push(...block(pen, slot, pen.at(box.q1), pen.at(box.q3), width, ctx));
  nodes.push(segment(pen, centre - width / 2, pen.at(box.median), centre + width / 2, pen.at(box.median), {
    stroke: paint.detail, strokeWidth: style.dataWidth * 1.7, target
  }));
  if (withOutliers) {
    const r = Math.min(sizes.body * 0.19 * spec.pointSize, width * 0.3);
    for (const v of box.outliers) {
      const [x, y] = pen.point(centre, pen.free(v));
      nodes.push(circle(x, y, r, { fill: '#FFFFFF', stroke: paint.color, strokeWidth: style.dataWidth * 0.6, target }));
    }
  }
  if (spec.meanMarker && cell.shown) nodes.push(meanCross(pen, slot, cell.shown.value, ctx));
  return nodes;
}

/** Marks the mean where the median already has a line. */
function meanCross(pen: Pen, slot: Slot, value: number, ctx: LayoutContext): SceneNode {
  const [x, y] = pen.point(slot.centre, pen.at(value));
  return marker('diamond', x, y, Math.min(ctx.sizes.body * 0.5, slot.width * 0.5), {
    fill: '#FFFFFF', stroke: slot.paint.solid ? ctx.style.ink : slot.paint.color, strokeWidth: ctx.style.dataWidth * 0.75, target: slot.target
  });
}

export function violinMark(pen: Pen, slot: Slot, cell: CellResult, spec: GroupsSpec, ctx: LayoutContext, highest: number): SceneNode[] {
  const { violin, box, shown } = cell;
  if (!violin) return [];
  const { style } = ctx;
  const { paint, centre, width, target } = slot;
  const half = violin.density.map((d) => (d / highest) * (width / 2));
  const side = (sign: 1 | -1) => violin.at.map((v, i): Point => pen.point(centre + sign * half[i]!, pen.free(v)));
  const outline = [...side(1), ...side(-1).reverse()];
  const shape = polyline(outline, true);
  const nodes: SceneNode[] = [
    path(shape, { fill: paint.fill, target }),
    ...hatch(outline, paint.pattern, { spacing: ctx.sizes.body * 0.5, stroke: paint.solid ? paint.detail : paint.color, strokeWidth: style.axisWidth, target }),
    path(shape, { stroke: paint.color, strokeWidth: style.dataWidth * 0.85, join: 'round', target })
  ];
  /** Half width of the violin at a value. */
  const reach = (v: number) => {
    const i = violin.at.findIndex((x) => x >= v);
    if (i <= 0) return half[Math.max(0, i)] ?? 0;
    const t = (v - violin.at[i - 1]!) / (violin.at[i]! - violin.at[i - 1]! || 1);
    return half[i - 1]! + t * (half[i]! - half[i - 1]!);
  };
  if (box && spec.inner === 'quartiles') {
    for (const v of [box.q1, box.median, box.q3]) {
      const r = Math.max(0, reach(v) - style.dataWidth * 0.4);
      nodes.push(segment(pen, centre - r, pen.at(v), centre + r, pen.at(v), {
        stroke: paint.detail, strokeWidth: style.dataWidth * (v === box.median ? 1.4 : 0.8), dash: v === box.median ? undefined : [2.2, 1.6], target
      }));
    }
  } else if (box && spec.inner === 'box') {
    const w = Math.max(2, Math.min(width * 0.13, ctx.sizes.body * 0.6));
    const color = paint.solid ? paint.detail : paint.color;
    nodes.push(segment(pen, centre, pen.at(box.low), centre, pen.at(box.high), { stroke: color, strokeWidth: style.dataWidth * 0.85, target }));
    const [x1, y1] = pen.point(centre - w / 2, pen.at(box.q1));
    const [x2, y2] = pen.point(centre + w / 2, pen.at(box.q3));
    nodes.push(rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1), { fill: color, target }));
    const [x, y] = pen.point(centre, pen.at(box.median));
    nodes.push(circle(x, y, w * 0.42, { fill: paint.solid ? paint.color : '#FFFFFF', target }));
  }
  if (spec.meanMarker && shown) nodes.push(meanCross(pen, slot, shown.value, ctx));
  return nodes;
}

/** Centre line across the dots, with error bars. */
export function centreLine(pen: Pen, slot: Slot, cell: CellResult, side: 'both' | 'up', ctx: LayoutContext): SceneNode[] {
  if (!cell.shown) return [];
  const { value, low, high } = cell.shown;
  const { ink, dataWidth } = ctx.style;
  const half = Math.min(slot.width * 0.38, ctx.sizes.body * 1.7);
  return [
    ...(low !== null && high !== null ? errorBars(pen, slot, low, high, value, side, ink, ctx) : []),
    segment(pen, slot.centre - half, pen.at(value), slot.centre + half, pen.at(value), { stroke: ink, strokeWidth: dataWidth * 1.5, target: 'groups.errors' })
  ];
}

/** A marker at the mean with its error bars. */
export function meanMark(pen: Pen, slot: Slot, cell: CellResult, side: 'both' | 'up', ctx: LayoutContext, centre = slot.centre): SceneNode[] {
  if (!cell.shown) return [];
  const { value, low, high } = cell.shown;
  const [x, y] = pen.point(centre, pen.at(value));
  const { paint } = slot;
  return [
    ...(low !== null && high !== null ? errorBars(pen, slot, low, high, value, side, paint.color, ctx, centre) : []),
    marker(paint.shape, x, y, Math.min(ctx.sizes.body * 0.85, slot.width), {
      fill: paint.solid ? paint.color : paint.fill === 'none' ? '#FFFFFF' : paint.fill, stroke: paint.color, strokeWidth: ctx.style.dataWidth, target: slot.target
    })
  ];
}

/** Single values, already spread out sideways. */
export function dots(
  pen: Pen, slot: Slot, values: readonly number[], offsets: readonly number[], size: number, over: 'solid' | 'light' | 'nothing', ctx: LayoutContext
): SceneNode[] {
  const { paint, centre, target } = slot;
  const look = over === 'solid'
    ? { fill: '#FFFFFF', stroke: ctx.style.ink, strokeWidth: ctx.style.dataWidth * 0.5 }
    : over === 'light' ? { fill: paint.color, stroke: '#FFFFFF', strokeWidth: size * 0.09 }
      : { fill: paint.solid ? paint.color : paint.fill === 'none' ? '#FFFFFF' : paint.fill, stroke: paint.color, strokeWidth: ctx.style.dataWidth * 0.6 };
  return values.map((v, i) => {
    const [x, y] = pen.point(centre + offsets[i]!, pen.free(v));
    return marker(paint.shape, x, y, size, { ...look, target });
  });
}
