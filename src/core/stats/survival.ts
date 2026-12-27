import { normalQuantile } from './distributions';

// Survival curves for one group of patients. Everything here matches survfit()
// in R's survival package. "Not defined" is NaN: the interval of a curve that
// has reached 0, or a median that was not reached.

export interface Patient {
  time: number;
  /** When observation began, for patients who joined late; otherwise -Infinity. */
  start: number;
  /** 0 when censored, else the number of the kind of event, from 1. */
  event: number;
  group: number;
  stratum: number;
}

/** How the confidence interval is calculated; "log" is R's default, "loglog" Stata's and SAS's. */
export type IntervalType = 'loglog' | 'log' | 'plain';

export interface IntervalOptions {
  level?: number;
  type?: IntervalType;
}

/** A step of a curve: `value` holds from this time until the next step. */
export interface CurvePoint {
  time: number;
  /** Under observation just before this time. */
  atRisk: number;
  events: number;
  censored: number;
  value: number;
  se: number;
  low: number;
  high: number;
}

export interface TimePoint {
  time: number;
  atRisk: number;
  /** Events of each kind, from 1 at index 0. */
  events: number[];
  censored: number;
}

/** Numbers at risk, with events and censored patients, at every distinct time. */
export function timeline(patients: readonly Patient[], kinds = 1): TimePoint[] {
  const exits = [...patients].sort((a, b) => a.time - b.time);
  const entries = patients.map((p) => p.start).sort((a, b) => a - b);
  const out: TimePoint[] = [];
  let entered = 0;
  for (let i = 0; i < exits.length;) {
    const { time } = exits[i]!;
    while (entered < entries.length && entries[entered]! < time) entered += 1;
    const point: TimePoint = { time, atRisk: entered - i, events: new Array<number>(kinds).fill(0), censored: 0 };
    for (; i < exits.length && exits[i]!.time === time; i += 1) {
      const { event } = exits[i]!;
      if (event > 0) point.events[Math.min(event, kinds) - 1]! += 1;
      else point.censored += 1;
    }
    out.push(point);
  }
  return out;
}

export const zFor = (level: number): number => normalQuantile((1 + level) / 2);

/** Interval of a probability from the standard error of its logarithm. */
export function probabilityInterval(p: number, logSe: number, z: number, type: IntervalType): [number, number] {
  if (logSe === 0) return [p, p];
  if (type === 'plain') {
    const half = p > 0 ? z * logSe * p : NaN;
    return [Math.max(0, p - half), Math.min(1, p + half)];
  }
  if (!(p > 0)) return [NaN, NaN];
  if (type === 'log') return [p * Math.exp(-z * logSe), Math.min(1, p * Math.exp(z * logSe))];
  const half = (z * logSe) / Math.log(p);
  return [p ** Math.exp(-half), p ** Math.exp(half)];
}

/** The Kaplan-Meier estimate with Greenwood's variance. */
export function kaplanMeier(patients: readonly Patient[], { level = 0.95, type = 'loglog' }: IntervalOptions = {}): CurvePoint[] {
  let s = 1;
  let greenwood = 0;
  return timeline(patients).map(({ time, atRisk, events: [events = 0], censored }) => {
    if (events > 0) {
      s = events === atRisk ? 0 : s * (1 - events / atRisk);
      greenwood += events / (atRisk * (atRisk - events));
    }
    const logSe = Math.sqrt(greenwood);
    const [low, high] = probabilityInterval(s, logSe, zFor(level), type);
    return { time, atRisk, events, censored, value: s, se: s > 0 ? s * logSe : NaN, low, high };
  });
}

/** The same patients with events and censoring swapped, for the median follow-up. */
export const reversed = (patients: readonly Patient[]): Patient[] => patients.map((p) => ({ ...p, event: p.event > 0 ? 0 : 1 }));

/** The step of the curve that holds at a time, or null before the first. */
export function pointAt(curve: readonly CurvePoint[], time: number): CurvePoint | null {
  let low = 0;
  let high = curve.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (curve[mid]!.time <= time) low = mid + 1; else high = mid;
  }
  return low > 0 ? curve[low - 1]! : null;
}

const TOLERANCE = 1.5e-8;

/** When a curve first falls to `target`; halfway to the next drop when it stays exactly there for a while. */
function firstReach(curve: readonly CurvePoint[], key: 'value' | 'low' | 'high', target: number): number {
  const at = curve.findIndex((p) => p[key] < target + TOLERANCE);
  if (at < 0) return NaN;
  const { time, [key]: reached } = curve[at]!;
  if (Math.abs(reached - target) >= TOLERANCE) return time;
  const next = curve.find((p, i) => i > at && p[key] < reached);
  return next ? (time + next.time) / 2 : time;
}

export interface Estimate {
  value: number;
  low: number;
  high: number;
}

/**
 * The time by which a proportion of patients has had the event (0.5 for the
 * median), with Brookmeyer and Crowley's interval, as print(survfit) gives it.
 * quantile(survfit) differs in one rare case: when the curve ends exactly at
 * the wanted value it averages with the last follow-up time, which has no
 * meaning for a clinician.
 */
export const survivalQuantile = (curve: readonly CurvePoint[], proportion = 0.5): Estimate => ({
  value: firstReach(curve, 'value', 1 - proportion),
  low: firstReach(curve, 'low', 1 - proportion),
  high: firstReach(curve, 'high', 1 - proportion)
});

export interface RestrictedMean extends Estimate {
  se: number;
}

/** Restricted mean survival time: the area under the curve up to `tau`. */
export function restrictedMean(curve: readonly CurvePoint[], tau: number, level = 0.95): RestrictedMean {
  const used = curve.filter((p) => p.time <= tau && p.events > 0);
  let area = 0;
  let variance = 0;
  let end = tau;
  // From the end backwards, so that `area` is always what lies after a step.
  for (let i = used.length - 1; i >= 0; i -= 1) {
    const { time, atRisk, events, value } = used[i]!;
    area += value * (end - time);
    if (atRisk > events) variance += (area ** 2 * events) / (atRisk * (atRisk - events));
    end = time;
  }
  area += end;
  const se = Math.sqrt(variance);
  // Without events there is no variance to go by.
  const half = se > 0 ? zFor(level) * se : NaN;
  return { value: area, se, low: area - half, high: area + half };
}

/**
 * Patients under observation at a time: those who joined before it and had not
 * left before it. With late entry summary(survfit) can count more, because it
 * gives the risk set of the next time in the data, not of the time asked for.
 */
export const numberAtRisk = (patients: readonly Patient[], time: number): number =>
  patients.reduce((n, p) => n + (p.time >= time && (p.start < time || (time <= 0 && p.start <= time)) ? 1 : 0), 0);
