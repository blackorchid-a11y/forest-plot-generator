import { isSignificant } from '@charts/shared/wording';
import type { LayoutContext } from '@core/chart/contract';
import type { Frame } from '@core/chart/frame';
import { layoutLegend, type LegendEntry } from '@core/legend';
import { line, text } from '@core/scene/build';
import type { SceneNode } from '@core/scene/types';
import { lineMetrics, measureText } from '@core/text/measure';
import type { Comparison } from './analysis';
import { type BracketRequest, type Obstacle, type PlacedBracket, stackBrackets } from './brackets';
import type { CellResult, GroupsResult } from './compute';
import { letters } from './letters';
import type { Pen, Slot } from './marks';
import type { GroupsSpec } from './spec';
import { bracketed, bracketText, lettered } from './wording';

// The signs that say which groups differ: brackets with a P value or stars, or
// letters. First their room is worked out, as it decides the size of the plot,
// and then they are drawn. Heights are in points above the start of the value axis.

export interface SignPlan {
  /** Room wanted beyond the end of the value axis. */
  need: number;
  placed: PlacedBracket[];
  /** Comparisons with a bracket, in the order of `placed[].index`. */
  shown: Comparison[];
  /** Where the letters stand. */
  tops: number[];
}

export interface Signs {
  /** How many brackets are wanted. */
  count: number;
  /** `room` is the most that may go beyond the axis, `most` the largest number of brackets. */
  plan: (frame: Frame, pen: Pen, slots: readonly Slot[], room: number, most: number) => SignPlan;
  draw: (plan: SignPlan, frame: Frame, pen: Pen, slots: readonly Slot[]) => SceneNode[];
  warnings: (plan: SignPlan, slots: readonly Slot[]) => string[];
}

/** Values that the axis has to reach. */
export function reach(cells: readonly CellResult[], result: GroupsResult, spec: GroupsSpec, side: 'both' | 'up'): number[] {
  const out: number[] = [];
  const points = spec.points || result.display === 'dots' || result.display === 'lines';
  for (const c of cells) {
    if (points || (result.display === 'violin' && !c.violin)) out.push(...c.values.map((v) => v.value));
    if (c.box) out.push(c.box.low, c.box.high, ...(result.display === 'box' && spec.outliers ? c.box.outliers : []));
    if (c.violin) out.push(c.violin.at[0]!, c.violin.at.at(-1)!);
    if (c.shown && result.display !== 'box' && result.display !== 'violin') {
      const { value, low, high } = c.shown;
      out.push(value);
      if (high !== null && (side === 'both' || value >= 0)) out.push(high);
      if (low !== null && (side === 'both' || value < 0)) out.push(low);
    }
  }
  return out;
}

export function makeSigns(result: GroupsResult, spec: GroupsSpec, ctx: LayoutContext, side: 'both' | 'up', legend: LegendEntry[]): Signs {
  const { style, sizes } = ctx;
  const { cells } = result;
  const upright = spec.orientation === 'vertical';
  const starry = spec.bracketLabel === 'stars';
  const small = { family: style.font, size: sizes.small };
  const wanted = bracketed(result.analysis, spec);
  const labels = wanted.map((c) => bracketText(c.p, spec, style.numbers));
  const own = lettered(result.analysis, spec) ? letters(cells.length, result.analysis.comparisons, (c) => isSignificant(c.p, spec.level)) : null;
  const letterGap = sizes.body * 0.35;
  const tick = style.tickLength * 0.85;
  /** Space above the highest sign, more when a legend follows. */
  const air = spec.legend === 'top' && legend.length ? sizes.small * 0.5 : 1.5;
  const labelGap = starry && upright ? 1.2 : 1.6;

  // In a lying graph labels stand beside their bracket. They are turned when several brackets side by side would take too much room.
  const deep = Math.max(0, ...cells.map((_, i) => wanted.filter((c) => Math.min(c.a, c.b) <= i && Math.max(c.a, c.b) > i).length));
  const turned = !upright && deep * Math.max(0, ...labels.map((l) => measureText(l, small))) > ctx.width * 0.26;
  const isStars = (label: string) => starry && label !== 'ns';
  const textHeight = (label: string) => (isStars(label) ? sizes.body * 0.46 : lineMetrics(small).ascent * 0.86);

  const lengthOf = (frame: Frame) => (upright ? frame.plot.height : frame.plot.width);
  const startOf = (frame: Frame) => (upright ? frame.plot.y + frame.plot.height : frame.plot.x);

  /** How far the marks of every group reach. */
  const obstaclesIn = (frame: Frame, pen: Pen, slots: readonly Slot[]): Obstacle[] => {
    const length = lengthOf(frame);
    const height = (v: number) => Math.min(length, Math.max(0, Math.abs(pen.at(v) - startOf(frame))));
    return cells.map((cell, i) => {
      const tops = reach([cell], result, spec, side).filter((v) => spec.y.scale !== 'log' || v > 0);
      const { centre, width } = slots[i]!;
      return { from: centre - width / 2, to: centre + width / 2, height: tops.length ? height(Math.max(...tops)) + sizes.body * 0.25 : 0 };
    });
  };

  /** Letters stand up when they are wider than their group, and shrink when groups are very close. */
  const letterStyle = (slots: readonly Slot[]): { size: number; standing: boolean } => {
    const apart = Math.min(...slots.slice(1).map((s, i) => Math.abs(s.centre - slots[i]!.centre)));
    const wide = upright && own!.some((sign) => measureText(sign, small) > apart * 0.94);
    return { size: wide || !upright ? Math.min(sizes.small, apart / 1.15) : sizes.small, standing: wide };
  };

  return {
    count: wanted.length,

    plan(frame, pen, slots, room, most) {
      const length = lengthOf(frame);
      const obstacles = obstaclesIn(frame, pen, slots);
      const legendAt = spec.legend.startsWith('inside') ? insideLegend(frame, legend, ctx, spec.legend, upright) : null;
      if (own) {
        const tops = slots.map(({ centre }, i) => {
          const under = legendAt && legendAt.from < centre + sizes.small && legendAt.to > centre - sizes.small;
          return Math.max(obstacles[i]!.height, under ? legendAt.height : 0) + letterGap;
        });
        const { size, standing } = letterStyle(slots);
        const font = { family: style.font, size };
        const depth = (sign: string) => (upright && !standing ? lineMetrics(font).ascent * 0.8 : measureText(sign, font));
        return { placed: [], shown: [], tops, need: Math.max(0, ...own.map((sign, i) => (sign ? tops[i]! + depth(sign) : 0) - length + air)) };
      }

      if (legendAt) obstacles.push(legendAt);
      const limits: [number, number] = upright ? [frame.plot.x + 1, frame.width] : [frame.plot.y, frame.plot.y + frame.plot.height];
      const stack = (list: readonly Comparison[]) => {
        const requests = list.map((c): BracketRequest => {
          const label = labels[wanted.indexOf(c)]!;
          const wide = measureText(label, isStars(label) ? { family: style.font, size: sizes.body } : small);
          const flat = upright || turned;
          return { from: slots[c.a]!.centre, to: slots[c.b]!.centre, labelAlong: flat ? wide : textHeight(label), labelHeight: flat ? textHeight(label) : wide };
        });
        return stackBrackets(requests, obstacles, { tick, gap: sizes.body * 0.42, labelGap, limits });
      };
      let shown: readonly Comparison[] = wanted;
      let best = stack(shown);
      if (best.top - length > room || most < wanted.length) {
        // Keep as many as fit, the smallest P values first.
        const byP = [...wanted].sort((a, b) => a.p - b.p);
        const first = (count: number) => {
          const some = new Set(byP.slice(0, count));
          return wanted.filter((c) => some.has(c));
        };
        let low = 0;
        let high = Math.min(most, wanted.length) + 1;
        while (high - low > 1) {
          const middle = Math.floor((low + high) / 2);
          if (stack(first(middle)).top - length <= room) low = middle; else high = middle;
        }
        shown = first(low);
        best = stack(shown);
      }
      return { placed: best.placed, shown: [...shown], need: Math.max(0, best.top - length + (shown.length ? air : 0)), tops: [] };
    },

    draw(plan, frame, pen, slots) {
      const at = (height: number) => startOf(frame) + pen.up * height;
      if (own) {
        const { size, standing } = letterStyle(slots);
        const middle = lineMetrics({ family: style.font, size }).capHeight / 2;
        return own.flatMap((sign, i) => {
          if (!sign) return [];
          const [x, y] = pen.point(slots[i]!.centre, at(plan.tops[i]!));
          return [text(standing ? x + middle : x, upright ? y : y + middle, sign, size, {
            anchor: upright && !standing ? 'middle' : 'start', rotate: standing ? -90 : undefined, target: 'groups.brackets'
          })];
        });
      }
      const stroke = { stroke: style.ink, strokeWidth: style.axisWidth, target: 'groups.brackets', cap: 'square' as const };
      return plan.placed.flatMap((b) => {
        const label = labels[wanted.indexOf(plan.shown[b.index]!)]!;
        const seg = (a1: number, h1: number, a2: number, h2: number) => line(...pen.point(a1, at(h1)), ...pen.point(a2, at(h2)), stroke);
        const [x, y] = pen.point(b.labelAt, at(b.height + labelGap));
        const size = isStars(label) ? sizes.body : sizes.small;
        const { capHeight } = lineMetrics({ family: style.font, size });
        // A star sits high on its line, so it is moved down to its bracket.
        const place = upright ? text(x, y + (isStars(label) ? capHeight * 0.34 : 0), label, size, { anchor: 'middle' })
          : turned ? text(x + capHeight, y, label, size, { anchor: 'middle', rotate: -90 })
            : text(x, y + capHeight * (isStars(label) ? 0.8 : 0.5), label, size);
        return [
          seg(b.from, b.height - tick, b.from, b.height), seg(b.from, b.height, b.to, b.height), seg(b.to, b.height, b.to, b.height - tick),
          { ...place, target: 'groups.brackets' }
        ];
      });
    },

    warnings(plan, slots) {
      if (own && letterStyle(slots).size < 4) {
        return ['The groups stand too close for letters to be readable. Make the figure wider, or mark no differences.'];
      }
      if (own || plan.shown.length === wanted.length) return [];
      return [`Only ${plan.shown.length} of ${wanted.length} comparisons fit in the figure, those with the smallest P values. The Results tab lists all.`];
    }
  };
}

/** The legend inside the plot is one more thing that brackets have to clear. */
function insideLegend(frame: Frame, entries: LegendEntry[], ctx: LayoutContext, position: string, upright: boolean): Obstacle {
  const size = layoutLegend(entries, frame.width * 0.6, ctx, { column: true });
  if (!size.height) return { from: -1, to: -1, height: 0 };
  const pad = ctx.sizes.body;
  const { plot } = frame;
  const span = upright ? size.width + pad : size.height + pad;
  const [first, last] = upright ? [plot.x, plot.x + plot.width] : [plot.y, plot.y + plot.height];
  const atStart = upright ? position.endsWith('left') : position.includes('top');
  const highSide = upright ? position.includes('top') : position.endsWith('right');
  return { from: atStart ? first : last - span, to: atStart ? first + span : last, height: highSide ? (upright ? plot.height : plot.width) : upright ? size.height + pad : size.width + pad };
}
