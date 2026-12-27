import { betaQuantile, normalQuantile } from './distributions';
import type { Interval } from './summary';

/** Wilson's score interval: the usual choice for a proportion. */
export function wilson(events: number, n: number, level = 0.95): Interval {
  if (!(n > 0)) return { low: NaN, high: NaN };
  const z = normalQuantile((1 + level) / 2);
  const p = events / n;
  const centre = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z / (1 + (z * z) / n)) * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return { low: events === 0 ? 0 : Math.max(0, centre - half), high: events === n ? 1 : Math.min(1, centre + half) };
}

/** Clopper and Pearson's exact interval: never covers less than it claims. */
export function exactInterval(events: number, n: number, level = 0.95): Interval {
  if (!(n > 0)) return { low: NaN, high: NaN };
  const tail = (1 - level) / 2;
  return {
    low: events === 0 ? 0 : betaQuantile(tail, events, n - events + 1),
    high: events === n ? 1 : betaQuantile(1 - tail, events + 1, n - events)
  };
}
