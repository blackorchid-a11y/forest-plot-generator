import { insideLegend, type Obstacle } from '@charts/shared/room';
import type { LayoutContext } from '@core/chart/contract';
import type { Frame } from '@core/chart/frame';
import type { LegendEntry } from '@core/legend';
import { text } from '@core/scene/build';
import type { SceneNode } from '@core/scene/types';
import { lineMetrics, measureText } from '@core/text/measure';
import { readable } from './beside';
import type { TimeResult } from './compute';
import type { TimeSpec } from './spec';
import { type MarkRow, markRows, markText } from './wording';

// Stars, other symbols or P values above the time points. Their room is worked
// out first, as it decides the size of the plot. Heights are in points above
// the time axis.

interface Sign {
  time: number;
  p: number;
  label: string;
  row: MarkRow;
  width: number;
  size: number;
  /** Stars sit high on their line, so they take less room and move down. */
  height: number;
  drop: number;
}

export interface SignPlan {
  /** Room wanted beyond the end of the value axis. */
  need: number;
  placed: { sign: Sign; x: number; height: number }[];
  turned: boolean;
}

/** Half the width of a placed sign, and how tall it stands. */
export const signSize = ({ sign }: SignPlan['placed'][number], turned: boolean): { half: number; tall: number } =>
  (turned ? { half: sign.height / 2, tall: sign.width } : { half: sign.width / 2, tall: sign.height });

export interface Signs {
  count: number;
  plan: (frame: Frame, xOf: (time: number) => number, tops: readonly Obstacle[], lines: readonly number[], room: number) => SignPlan;
  draw: (plan: SignPlan, frame: Frame, colors: readonly string[]) => SceneNode[];
}

export function makeSigns(result: TimeResult, spec: TimeSpec, ctx: LayoutContext, legend: LegendEntry[]): Signs {
  const { style, sizes } = ctx;
  const all: Sign[] = markRows(result, spec).flatMap((row) => row.tests.map((test) => {
    const label = markText(test.p, row, spec, style.numbers);
    const starry = /^\*+$/.test(label);
    const size = spec.marks === 'stars' && !label.startsWith('ns') ? sizes.body : sizes.small;
    const font = { family: style.font, size };
    const { ascent, capHeight } = lineMetrics(font);
    return {
      time: test.time, p: test.p, label, row, size, width: measureText(label, font),
      height: starry ? size * 0.46 : ascent * 0.86, drop: starry ? capHeight * 0.34 : 0
    };
  }));
  const gap = sizes.body * 0.22;

  return {
    count: all.length,

    plan(frame, xOf, tops, lines, room) {
      const { plot } = frame;
      const seen = all.filter((s) => xOf(s.time) >= plot.x - 0.5 && xOf(s.time) <= plot.x + plot.width + 0.5);
      const obstacles = [...tops];
      if (spec.legend.startsWith('inside')) obstacles.push(insideLegend(frame, legend, ctx, spec.legend));
      const times = [...new Set(seen.map((s) => s.time))].sort((a, b) => a - b);
      const across = (sign: Sign, turned: boolean) => (turned ? sign.height + sign.size * 0.25 : sign.width);
      const widest = (time: number, list: readonly Sign[], turned: boolean) => Math.max(0, ...list.filter((s) => s.time === time).map((s) => across(s, turned)));
      const clash = (a: number, b: number, list: readonly Sign[], turned: boolean) => xOf(b) - xOf(a) < (widest(a, list, turned) + widest(b, list, turned)) / 2 + sizes.small * 0.25;
      // Signs that do not fit beside one another are turned, and if that is not enough the least important ones go.
      const turned = times.some((t, i) => i > 0 && clash(times[i - 1]!, t, seen, false));
      let kept = seen;
      if (turned) {
        const best = (time: number) => Math.min(...kept.filter((s) => s.time === time).map((s) => s.p));
        for (let left = [...times]; ;) {
          const at = left.findIndex((t, i) => i > 0 && clash(left[i - 1]!, t, kept, true));
          if (at < 1) break;
          const gone = best(left[at]!) > best(left[at - 1]!) ? left[at]! : left[at - 1]!;
          kept = kept.filter((s) => s.time !== gone);
          left = left.filter((t) => t !== gone);
        }
      }
      const stack = (list: readonly Sign[]): SignPlan => {
        const placed: SignPlan['placed'] = [];
        for (const time of times) {
          const own = list.filter((s) => s.time === time);
          if (!own.length) continue;
          const x = Math.max(plot.x + 0.5 + widest(time, own, turned) / 2, Math.min(frame.width - 0.5 - widest(time, own, turned) / 2, xOf(time)));
          const half = widest(time, own, turned) / 2;
          let height = Math.max(0, ...obstacles.filter((o) => o.from < x + half && o.to > x - half).map((o) => o.height)) + gap;
          for (const sign of own) {
            const tall = turned ? sign.width : sign.height;
            // A line across the plot would strike the text out.
            for (const h of lines) if (height - 1 < h && height + tall + 1 > h) height = h + 1.5;
            placed.push({ sign, x, height });
            height += tall + gap;
          }
        }
        const highest = Math.max(0, ...placed.map(({ sign, height }) => height + (turned ? sign.width : sign.height)));
        return { placed, turned, need: placed.length ? Math.max(0, highest - plot.height + 1.5) : 0 };
      };
      let plan = stack(kept);
      const byP = [...kept].sort((a, b) => a.p - b.p);
      while (plan.need > room && byP.length) {
        byP.splice(Math.floor(byP.length * 0.8));
        plan = stack(kept.filter((s) => byP.includes(s)));
      }
      return plan;
    },

    draw(plan, frame, colors) {
      const base = frame.plot.y + frame.plot.height;
      return plan.placed.map(({ sign, x, height }) => {
        const color = sign.row.group === null || colors.length < 2 ? undefined : readable(colors[sign.row.group]!);
        const rest = { color, target: 'time.signs' };
        return plan.turned ? text(x + sign.height / 2 + sign.drop, base - height, sign.label, sign.size, { ...rest, rotate: -90 })
          : text(x, base - height + sign.drop, sign.label, sign.size, { ...rest, anchor: 'middle' });
      });
    }
  };
}
