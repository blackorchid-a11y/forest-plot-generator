import { linearTicks, niceStep } from '@core/axis/scale';
import type { TimeUnit } from './spec';

// Ticks for follow-up time. Readers think of months in twelves and of weeks in
// fifty-twos, so the usual 1-2-5 steps are only a fallback.

/** Steps people use for each unit, with a penalty for the less usual ones. */
const STEPS: Record<TimeUnit, [step: number, penalty: number][]> = {
  hours: [[1, 0], [2, 0], [4, 0.02], [6, 0], [12, 0], [24, 0], [48, 0], [72, 0.02], [96, 0.03], [120, 0.03], [168, 0.01]],
  days: [[1, 0], [2, 0], [5, 0], [7, 0.02], [10, 0.01], [14, 0.03], [20, 0.04], [30, 0], [60, 0], [90, 0], [100, 0.03], [180, 0.01], [200, 0.05],
    [365, 0], [500, 0.03], [730, 0.02], [1000, 0.02], [1095, 0.02], [1825, 0.02], [2000, 0.04]],
  weeks: [[1, 0], [2, 0], [4, 0], [8, 0.01], [10, 0.05], [12, 0.02], [13, 0.03], [20, 0.06], [26, 0], [52, 0], [104, 0], [156, 0.03], [260, 0.02]],
  months: [[1, 0], [2, 0.02], [3, 0], [4, 0.05], [5, 0.06], [6, 0], [10, 0.06], [12, 0], [18, 0.05], [20, 0.08], [24, 0], [30, 0.06], [36, 0.02], [48, 0.03],
    [60, 0.01], [120, 0.01]],
  years: [[0.5, 0.02], [1, 0], [2, 0], [3, 0.04], [4, 0.05], [5, 0], [10, 0], [20, 0], [25, 0.04]]
};

const generic = (end: number): [number, number][] => [3, 4, 5, 6, 8, 10].map((n) => [niceStep(end, n), 0.01]);

export interface TimeTicks {
  end: number;
  ticks: number[];
}

/** Where the axis ends for a given step: at a tick, unless follow-up goes only just beyond one. */
function endAt(last: number, step: number): number {
  const below = Math.floor(last / step + 1e-9) * step;
  if (last - below < 1e-9 * step) return below;
  return below > 0 && last - below < step * 0.25 ? last : below + step;
}

/** The end of the axis and its ticks, leaving as little empty space as is compatible with round numbers. */
export function timeTicks(last: number, unit: TimeUnit | null, most: number): TimeTicks {
  if (!(last > 0)) return { end: 1, ticks: [0, 1] };
  const known = unit ? STEPS[unit].filter(([step]) => last / step >= 1.5) : [];
  const ideal = Math.min(most, 7);
  const candidates = [...known, ...(known.length && last / known.at(-1)![0] <= most ? [] : generic(last))];
  let best: (TimeTicks & { score: number }) | null = null;
  for (const [step, penalty] of candidates) {
    const end = endAt(last, step);
    const ticks = linearTicks(0, end, step);
    if (ticks.length > Math.max(most, 2)) continue;
    const score = ((end - last) / end) * 1.4 + penalty + Math.abs(ticks.length - ideal) * 0.035 + (ticks.length < 4 ? 0.12 : 0);
    if (!best || score < best.score - 1e-12) best = { end, ticks, score };
  }
  if (best) return { end: best.end, ticks: best.ticks };
  // In a very narrow graph the axis may end beyond its last tick.
  const step = Math.min(...candidates.map(([s]) => s).filter((s) => last / s < Math.max(most, 2)), last);
  return { end: last, ticks: linearTicks(0, last, step) };
}
