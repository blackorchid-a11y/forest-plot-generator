import type { LayoutContext } from '@core/chart/contract';
import { path, type Point, polyline } from '@core/scene/build';
import type { SceneNode } from '@core/scene/types';
import { seriesColor } from '@core/style';
import type { GroupsResult } from './compute';
import { dots, meanMark, type Pen, type Slot } from './marks';
import type { GroupsSpec } from './spec';

// Before-and-after plots: a line for every subject across the groups in which
// they were measured, with the means beside or on top.

export const LINE_GREY = '#A0A0A0';

export const directionColors = (ctx: Pick<LayoutContext, 'style'>) => ({ up: seriesColor(ctx.style, 1), down: seriesColor(ctx.style, 0) });

/** Runs of cells that lines go through: over the groups, or over the subgroups inside each group. */
export function lineRuns(result: GroupsResult, spec: GroupsSpec): number[][] {
  const { pairing, groups, subgroups } = result;
  const width = subgroups.length;
  const inside = pairing.subgroups && width > 1 && (!pairing.groups || spec.within === 'subgroups');
  return inside ? groups.map((_, g) => subgroups.map((__, s) => g * width + s)) : subgroups.map((_, s) => groups.map((__, g) => g * width + s));
}

/** Lines have the colour of their group only when they stay within one. */
export const linesKeepColor = (result: GroupsResult, spec: GroupsSpec): boolean =>
  result.subgroups.length > 1 && lineRuns(result, spec).every((run) => new Set(run.map((c) => c % result.subgroups.length)).size === 1);

/** −1, 0 or 1: did a subject go down or up between the first and the last time they were measured? */
export function direction(values: readonly (number | null)[], run: readonly number[]): number {
  const known = run.map((c) => values[c]).filter((v): v is number => v !== null && v !== undefined);
  return Math.sign(known.at(-1)! - known[0]!) || 0;
}

export function beforeAfter(pen: Pen, slots: readonly Slot[], result: GroupsResult, spec: GroupsSpec, side: 'both' | 'up', ctx: LayoutContext): SceneNode[] {
  const { cells, pairing } = result;
  const { style, sizes } = ctx;
  const back: SceneNode[] = [];
  const front: SceneNode[] = [];
  const size = sizes.body * 0.42 * spec.pointSize;
  const colors = directionColors(ctx);
  const runs = lineRuns(result, spec);
  const kept = linesKeepColor(result, spec);
  for (const run of runs) {
    for (const subject of pairing.subjects) {
      const known = run.filter((c) => subject.values[c] !== null);
      if (known.length < 2) continue;
      const way = direction(subject.values, run);
      const stroke = spec.lineColor === 'direction' ? (way > 0 ? colors.up : way < 0 ? colors.down : LINE_GREY)
        : spec.lineColor === 'group' && kept ? slots[run[0]!]!.paint.color : LINE_GREY;
      const points = known.map((c): Point => pen.point(slots[c]!.centre, pen.free(subject.values[c]!)));
      back.push(path(polyline(points), { stroke, strokeWidth: style.dataWidth * 0.6, opacity: 0.75, join: 'round', target: 'groups.lines' }));
    }
    const shown = run.filter((c) => cells[c]!.shown);
    if (run.length === 2) {
      // Two columns leave room beside the lines.
      run.forEach((c, i) => {
        const slot = slots[c]!;
        const away = (i === 0) === (slots[run[0]!]!.centre < slots[run[1]!]!.centre) ? -1 : 1;
        front.push(...meanMark(pen, slot, cells[c]!, side, ctx, slot.centre + away * Math.min(slot.width * 0.42, sizes.body * 1.6)));
      });
    } else if (shown.length) {
      const points = shown.map((c): Point => pen.point(slots[c]!.centre, pen.at(cells[c]!.shown!.value)));
      const color = kept ? slots[run[0]!]!.paint.color : style.ink;
      front.push(path(polyline(points), { stroke: color, strokeWidth: style.dataWidth * 1.6, join: 'round', target: 'groups.errors' }));
      shown.forEach((c) => front.push(...meanMark(pen, slots[c]!, cells[c]!, side, ctx)));
    }
  }
  cells.forEach((cell, i) => {
    const values = cell.values.map((v) => v.value);
    back.push(...dots(pen, slots[i]!, values, values.map(() => 0), size, 'nothing', ctx));
  });
  return [...back, ...front];
}
