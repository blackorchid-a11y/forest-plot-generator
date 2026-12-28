import { decimalsFor, DEFAULT_NUMBER_FORMAT, formatCount, formatFixed, formatPlain, type NumberFormat } from '../format/numbers';

export type ScaleType = 'linear' | 'log';

/** What the user can set on a numeric axis. Null means "work it out". */
export interface AxisOptions {
  title: string;
  scale: ScaleType;
  min: number | null;
  max: number | null;
  /** Explicit tick positions; empty for automatic. */
  ticks: number[];
  grid: boolean;
}

export const axisOptions = (rest: Partial<AxisOptions> = {}): AxisOptions =>
  ({ title: '', scale: 'linear', min: null, max: null, ticks: [], grid: false, ...rest });

export interface Domain {
  type: ScaleType;
  min: number;
  max: number;
  ticks: number[];
  /** Write each tick as it is (0.5, 1, 24) instead of with equal decimals. */
  plain?: boolean;
  /** Labels without a minus sign, for bars that run both ways from a middle. */
  absolute?: boolean;
  /** Shown next to the axis when the user's own limits could not be used. */
  problem?: string;
}

const clean = (value: number): number => Number(value.toPrecision(12));

const STEPS = [1, 2, 2.5, 5, 10];

/** The tick step from the 1, 2, 2.5, 5 series that gives about `count` intervals. */
export function niceStep(range: number, count: number): number {
  if (!(range > 0) || !Number.isFinite(range)) return 1;
  const raw = range / Math.max(1, count);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const factor = STEPS.find((s) => s * magnitude >= raw * (1 - 1e-9)) ?? 10;
  return clean(factor * magnitude);
}

const MAX_TICKS = 200;

/** Multiples of `step` inside [min, max], counted from zero so 0 is always one. */
export function linearTicks(min: number, max: number, step: number): number[] {
  if (!(max > min) || !(step > 0)) return [];
  const first = Math.ceil(min / step - 1e-9);
  const last = Math.floor(max / step + 1e-9);
  const ticks: number[] = [];
  for (let k = first; k <= last && ticks.length < MAX_TICKS; k += 1) ticks.push(clean(k * step));
  return ticks;
}

// Tick sets for a log axis, from sparse to dense, as multiples within a decade.
const LOG_SETS = [
  [1],
  [1, 3],
  [1, 2, 5],
  [1, 1.5, 2, 3, 5, 7],
  [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8]
];

function decadeTicks(min: number, max: number, multiples: readonly number[]): number[] {
  const ticks: number[] = [];
  for (let e = Math.floor(Math.log10(min)) - 1; e <= Math.ceil(Math.log10(max)) && ticks.length < MAX_TICKS; e += 1) {
    for (const m of multiples) {
      const value = clean(m * 10 ** e);
      if (value >= min * (1 - 1e-9) && value <= max * (1 + 1e-9)) ticks.push(value);
    }
  }
  return ticks;
}

/**
 * Ticks for a log axis. `reference` (1 for a ratio) always gets one, and the
 * set whose size is closest to `count` wins, so a narrow axis is not left with
 * a single label and a wide one is not crowded.
 */
export function logTicks(min: number, max: number, count: number, reference?: number): number[] {
  if (!(min > 0) || !(max > min)) return [];
  const keep = (ticks: number[]) => {
    if (reference === undefined || reference < min || reference > max || ticks.includes(reference)) return ticks;
    return [...ticks, reference].sort((a, b) => a - b);
  };
  const decades = Math.log10(max / min);
  if (decades > 6) {
    const every = Math.ceil(decades / count);
    return keep(decadeTicks(min, max, [1]).filter((t) => Math.round(Math.log10(t)) % every === 0));
  }
  const candidates = LOG_SETS.map((set) => keep(decadeTicks(min, max, set)));
  // Under a third of a decade, evenly spaced values read better than multiples.
  if (max / min < 2.2) candidates.push(keep(linearTicks(min, max, niceStep(max - min, count))));
  return candidates.reduce((best, ticks) => {
    const score = (t: number[]) => Math.abs(t.length - count) + (t.length < 3 ? 4 : 0);
    return score(ticks) < score(best) ? ticks : best;
  });
}

/** Ticks at round numbers. An axis that does not end on ticks still gets two or three, or it could not be read. */
function automaticTicks(low: number, high: number, count: number): number[] {
  for (let wanted = count; ; wanted *= 1.3) {
    const ticks = linearTicks(low, high, niceStep(high - low, wanted));
    if (ticks.length >= Math.min(3, count) || wanted > 12) return ticks;
  }
}

export interface DomainRequest {
  /** Data values that must be visible. */
  values: readonly number[];
  options: Pick<AxisOptions, 'scale' | 'min' | 'max' | 'ticks'>;
  /** Wanted number of ticks; depends on how long the axis is. */
  count?: number;
  /** A value that is always shown and labelled: 0, or 1 for a ratio. */
  reference?: number;
  /** Start at zero, as bars must. */
  includeZero?: boolean;
  /** Hard limits of the quantity, e.g. [0, 1] for a proportion. */
  bounds?: readonly [number | null, number | null];
  /** Room beyond the data as a fraction of the range. */
  padding?: number;
  /** End the axis on ticks (usual for y axes). */
  toTicks?: boolean;
  /** See Domain. */
  plain?: boolean;
}

/** Works out the limits and ticks of a numeric axis. */
export function resolveDomain(request: DomainRequest): Domain {
  const { options, count = 5, reference, includeZero, bounds, padding = 0.04, toTicks = true } = request;
  const log = options.scale === 'log';
  const usable = (v: number) => Number.isFinite(v) && (!log || v > 0);
  const values = request.values.filter(usable);
  if (reference !== undefined && usable(reference)) values.push(reference);
  if (includeZero && !log) values.push(0);

  let low = values.length ? values.reduce((a, b) => Math.min(a, b)) : log ? 0.1 : 0;
  let high = values.length ? values.reduce((a, b) => Math.max(a, b)) : log ? 10 : 1;
  if (log) {
    if (high / low < 1.05) { low /= 1.5; high *= 1.5; }
    const pad = (high / low) ** padding;
    low /= pad;
    high *= pad;
  } else {
    if (high - low < 1e-12 * Math.max(1, Math.abs(high))) {
      const spread = Math.abs(high) * 0.1 || 1;
      low -= spread;
      high += spread;
    }
    const pad = (high - low) * padding;
    if (!(includeZero && low === 0)) low -= pad;
    if (!(includeZero && high === 0)) high += pad;
  }
  // Ticks the user asked for are shown, so the axis has to reach them.
  const asked = options.ticks.filter(usable);
  low = Math.min(low, ...asked);
  high = Math.max(high, ...asked);
  if (bounds?.[0] !== null && bounds?.[0] !== undefined) low = Math.max(low, bounds[0]);
  if (bounds?.[1] !== null && bounds?.[1] !== undefined) high = Math.min(high, bounds[1]);

  let problem: string | undefined;
  let fixedLow = options.min !== null && Number.isFinite(options.min) ? options.min : null;
  let fixedHigh = options.max !== null && Number.isFinite(options.max) ? options.max : null;
  if (log && ((fixedLow !== null && fixedLow <= 0) || (fixedHigh !== null && fixedHigh <= 0))) {
    problem = 'A log axis needs limits above 0, so automatic limits are shown.';
    if (fixedLow !== null && fixedLow <= 0) fixedLow = null;
    if (fixedHigh !== null && fixedHigh <= 0) fixedHigh = null;
  }
  if ((fixedLow ?? low) >= (fixedHigh ?? high)) {
    problem = 'The minimum has to be below the maximum, so automatic limits are shown.';
    fixedLow = null;
    fixedHigh = null;
  }
  low = fixedLow ?? low;
  high = fixedHigh ?? high;

  if (!log && toTicks && !asked.length) {
    // Reaching for the next tick can make the range so wide that a larger step
    // suits it; without a second look the axis would end between two ticks.
    let step = 0;
    for (let pass = 0; pass < 3 && step !== niceStep(high - low, count); pass += 1) {
      step = niceStep(high - low, count);
      if (fixedLow === null) low = Math.max(clean(Math.floor(low / step + 1e-6) * step), bounds?.[0] ?? -Infinity);
      if (fixedHigh === null) high = Math.min(clean(Math.ceil(high / step - 1e-6) * step), bounds?.[1] ?? Infinity);
    }
  }
  if (log && toTicks && !asked.length) {
    // Extend to the next tick when that costs little width.
    const ticks = logTicks(low / 3, high * 3, count + 3);
    const reach = Math.log(high / low) * 0.12;
    const below = ticks.filter((t) => t <= low * (1 + 1e-9)).pop();
    const above = ticks.find((t) => t >= high * (1 - 1e-9));
    if (fixedLow === null && below !== undefined && Math.log(low / below) <= reach) low = below;
    if (fixedHigh === null && above !== undefined && Math.log(above / high) <= reach) high = above;
  }

  const custom = asked.filter((t) => t >= low - 1e-12 && t <= high + 1e-12);
  const ticks = custom.length
    ? [...new Set(custom)].sort((a, b) => a - b)
    : log ? logTicks(low, high, count, reference) : automaticTicks(low, high, count);
  return { type: options.scale, min: low, max: high, ticks, ...(request.plain ? { plain: true } : {}), ...(problem ? { problem } : {}) };
}

export interface Scale extends Domain {
  /** Position in points. Values outside the domain land outside the range. */
  at: (value: number) => number;
  /** As `at`, pinned to the ends of the axis. */
  clamp: (value: number) => number;
  invert: (position: number) => number;
  contains: (value: number) => boolean;
  from: number;
  to: number;
}

export function makeScale(domain: Domain, from: number, to: number): Scale {
  const f = domain.type === 'log' ? Math.log : (v: number) => v;
  const g = domain.type === 'log' ? Math.exp : (v: number) => v;
  const a = f(domain.min);
  const span = f(domain.max) - a || 1;
  const at = (value: number) => from + ((f(value) - a) / span) * (to - from);
  return {
    ...domain,
    from,
    to,
    at,
    clamp: (value) => {
      if (value <= domain.min) return from;
      if (value >= domain.max) return to;
      return at(value);
    },
    invert: (position) => g(a + ((position - from) / (to - from || 1)) * span),
    contains: (value) => value >= domain.min - 1e-12 && value <= domain.max + 1e-12
  };
}

/**
 * Labels for a set of ticks. A linear axis uses the same number of decimals
 * throughout (0.0, 0.5, 1.0); a log axis writes each value as it is.
 */
export function tickLabels(domain: Domain, format: NumberFormat = DEFAULT_NUMBER_FORMAT): string[] {
  const plain = (t: number) => (Number.isInteger(t) && Math.abs(t) < 1e9 ? formatCount(t) : formatPlain(t, format));
  if (domain.type === 'log' || domain.plain) return domain.ticks.map(plain);
  const largest = Math.max(0, ...domain.ticks.map(Math.abs));
  if (largest >= 1e9 || (largest > 0 && largest < 1e-5)) return domain.ticks.map((t) => formatPlain(t, format));
  const decimals = Math.max(0, ...domain.ticks.map((t) => decimalsFor(t)));
  return domain.ticks.map((t) => (domain.absolute ? Math.abs(t) : t)).map((t) => (decimals ? formatFixed(t, decimals, format) : plain(t)));
}
