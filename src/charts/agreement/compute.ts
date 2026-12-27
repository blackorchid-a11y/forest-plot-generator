import { readNumber } from '@core/data/read';
import type { BaseResult, Issue } from '@core/chart/contract';
import { distinct, nameGroups, seriesStyle } from '@core/chart/series';
import type { TableView } from '@core/data/dataset';
import { typedDecimals } from '@core/data/parse';
import { unitOf, withoutUnit } from '@core/format/units';
import { differenceLimits, type Estimate, type Limits, type LimitsAt, pairedT, percentileLimits, type RegressionLimits, regressionLimits } from '@core/stats/agreement';
import { constantLimits, repeatability, varyingLimits, type Within, withinSubjects } from '@core/stats/agreementRepeats';
import { fingerprint, remember } from '@core/stats/cache';
import { type NormalityTest, shapiroWilk } from '@core/stats/normality';
import { type Concordance, concordance, type Icc, intraclass } from '@core/stats/reliability';
import { mean } from '@core/stats/summary';
import { analysisScale, type Scaling } from './scaling';
import type { AgreementSpec } from './spec';

export interface AgreementPoint {
  /** Table row; for a subject's mean, the first of its rows. */
  rowId: string;
  /** A blank name when there are no groups. */
  group: string;
  subject: string;
  a: number;
  b: number;
  /** As drawn. */
  x: number;
  difference: number;
}

export interface Acceptance {
  low: number;
  high: number;
  /** Share of the points between the two. */
  within: number;
  /** good: the limits and their intervals lie inside; limits: only the limits do. */
  verdict: 'good' | 'limits' | 'unknown' | 'outside';
}

export interface Repeatability {
  a: Estimate;
  b: Estimate;
  withinA: Within;
  withinB: Within;
}

export interface AgreementResult extends BaseResult {
  a: string;
  b: string;
  unit: string;
  /** Groups in the data, hidden ones included. */
  names: string[];
  points: AgreementPoint[];
  /** What the limits are in the end; some choices do not go together. */
  method: AgreementSpec['limits'];
  repeats: AgreementSpec['repeats'] | null;
  subjects: number;
  pairs: number;
  missing: number;
  /** Level lines, on the scale of the figure. Null for sloping ones. */
  limits: Limits | null;
  /** Sloping lines, from the lowest to the highest x. */
  curve: LimitsAt[] | null;
  /** Whether the difference, or its scatter, changes with the size of the measurement. */
  trend: RegressionLimits | null;
  /** Mean components when subjects have repeated measurements. */
  components: { within: number; between: number } | null;
  /** Of the differences as analysed: on the log scale for a ratio. */
  sd: number;
  normality: NormalityTest | null;
  test: { t: number; df: number; p: number } | null;
  icc: Icc | null;
  concordance: Concordance | null;
  repeatability: Repeatability | null;
  /** The same, reading both columns as measurements by one method. */
  asOneMethod: Estimate | null;
  acceptance: Acceptance | null;
  byGroup: { name: string; pairs: number; limits: Limits }[];
  decimals: number;
}

/** Fewer pairs than this give no limits worth the name. */
const FEWEST = 3;
const STEPS = 40;

interface Measured {
  rowId: string;
  row: number;
  subject: string;
  group: string;
  a: number | null;
  b: number | null;
}

export function agreementCompute(table: TableView, spec: AgreementSpec): AgreementResult {
  const issues: Issue[] = [];
  const groupCells = nameGroups(table.rows.map((r) => r.text('group')));
  const note = (message: string) => issues.push({ severity: 'info', message });
  const heading = (role: string, fallback: string) => table.columns(role)[0]?.name.trim() || fallback;
  const [headA, headB] = [heading('x', 'Method A'), heading('y', 'Method B')];
  const shared = unitOf(headA) === unitOf(headB) ? unitOf(headA) : '';
  const plain = (name: string) => (shared ? withoutUnit(name) : name);
  const result: AgreementResult = {
    issues, a: spec.nameA.trim() || plain(headA), b: spec.nameB.trim() || plain(headB), unit: spec.unit.trim() || shared,
    names: distinct(groupCells).filter(Boolean), points: [], method: spec.limits, repeats: null, subjects: 0, pairs: 0, missing: 0,
    limits: null, curve: null, trend: null, components: null, sd: NaN, normality: null, test: null, icc: null, concordance: null, repeatability: null, asOneMethod: null,
    acceptance: null, byGroup: [], decimals: 2
  };
  if (!table.rows.length || !table.has('x') || !table.has('y')) {
    result.empty = table.rows.length ? 'This graph compares two columns: one for each method.'
      : 'Type or paste your data in the table below, or import a file: one row per patient, with the value from each of the two methods.';
    return result;
  }

  // ------------------------------------------------------------- the values
  const all: Measured[] = table.rows.map((row, i) => {
    const read = (role: 'x' | 'y') => {
      const cell = readNumber(row, role);
      if (cell.problem) issues.push({ severity: 'warning', message: `Row ${row.index + 1}: ${cell.problem}`, rowId: row.id, role });
      return cell.value;
    };
    // A row without a subject is somebody else.
    return { rowId: row.id, row: row.index, subject: row.text('id') || `row ${row.id}`, group: groupCells[i]!, a: read('x'), b: read('y') };
  });
  const measured = all.filter((m) => !m.group || !seriesStyle(spec.groups, m.group).hidden);
  const subjects = groupBy(measured.filter((m) => m.a !== null || m.b !== null));
  const pairsOf = (list: readonly Measured[]) => list.filter((m) => m.a !== null && m.b !== null);
  const repeated = table.has('id') && [...subjects.values()].some((s) => pairsOf(s).length > 1 || values(s, 'a').length > 1 || values(s, 'b').length > 1);
  let repeats = repeated ? spec.repeats : null;
  if (repeats === 'constant' && spec.difference === 'percent') {
    repeats = 'varying';
    note('Percentages need pairs, so measurements in the same row are compared, as for a changing true value.');
  }
  if (repeats === 'varying' && ![...subjects.values()].some((s) => pairsOf(s).length > 1)) repeats = null;

  // Without pairs, a value alone still tells how well a method repeats itself.
  const alone = measured.filter((m) => (m.a === null) !== (m.b === null) && !(repeats === 'constant' && both(subjects.get(m.subject) ?? [])));
  for (const m of alone) issues.push({ severity: 'warning', message: `Row ${m.row + 1} has only one of the two measurements and is left out.`, rowId: m.rowId, role: m.a === null ? 'x' : 'y' });
  result.missing = alone.length;

  const scale = analysisScale(spec);
  const usable = (m: Measured) => {
    const problem = scale.problem(m.a, m.b);
    if (problem) issues.push({ severity: 'warning', message: `Row ${m.row + 1}: ${problem}`, rowId: m.rowId, role: 'x' });
    return !problem;
  };
  const sets = [...subjects.values()].map((s) => (repeats === 'constant' ? s : pairsOf(s)).filter(usable)).filter((s) => s.length && both(s));
  const pairs = sets.flat().filter((m): m is Measured & { a: number; b: number } => m.a !== null && m.b !== null);
  const point = (first: Measured, a: number, b: number): AgreementPoint =>
    ({ rowId: first.rowId, group: first.group, subject: first.subject, a, b, x: scale.x(a, b), difference: scale.show(scale.difference(a, b)) });
  result.points = repeats === 'constant'
    ? sets.map((s) => point(s[0]!, scale.average(values(s, 'a')), scale.average(values(s, 'b')))) : pairs.map((m) => point(m, m.a, m.b));
  result.subjects = sets.length;
  result.pairs = repeats === 'constant' ? sets.flat().length : pairs.length;
  result.repeats = repeats;
  const units = repeats ? sets.length : pairs.length;
  if (units < FEWEST) {
    result.empty = `Limits of agreement need at least ${FEWEST} ${repeats ? 'subjects' : 'pairs of measurements'}${units ? `; so far there ${units === 1 ? 'is 1' : `are ${units}`}` : ''}.`;
    return result;
  }
  const options = { coverage: spec.coverage, level: spec.level };
  const typed = table.rows.reduce((most, row) => Math.max(most, typedDecimals(row.text('x')), typedDecimals(row.text('y'))), 0);

  // -------------------------------------------- one value for each subject
  const differencesOf = (s: readonly Measured[]) => s.map((m) => scale.difference(m.a!, m.b!));
  const single = repeats === null ? pairs.map((m) => scale.difference(m.a, m.b)) : repeats === 'varying' ? sets.map((s) => mean(differencesOf(s)))
    : result.points.map((p) => scale.difference(p.a, p.b));
  const sizes = repeats === 'varying' ? sets.map((s) => mean(s.map((m) => scale.position(m.a!, m.b!)))) : result.points.map((p) => scale.position(p.a, p.b));
  result.test = pairedT(single);
  const [from, to] = [sizes.reduce((a, b) => Math.min(a, b)), sizes.reduce((a, b) => Math.max(a, b))];
  const places = Array.from({ length: STEPS + 1 }, (_, i) => from + ((to - from) * i) / STEPS);
  // The trend is always looked at, but its limits only cost time when they are drawn.
  const sloping = spec.limits === 'regression' && !repeats;
  result.trend = remember(`agreement ${fingerprint(sizes)} ${fingerprint(single)} ${JSON.stringify([options, spec.spread, sloping])}`,
    () => ({ fit: regressionLimits(sizes, single, sloping ? places : [], { ...options, spread: sloping ? spec.spread : 'constant' }) })).fit;

  // ------------------------------------------------------------- the limits
  if (repeats && spec.limits !== 'constant') {
    result.method = 'constant';
    note(`${spec.limits === 'regression' ? 'Sloping' : 'Centile'} limits are only worked out for one pair per subject, so constant limits are shown.`);
  } else if (sloping && !result.trend) {
    result.method = 'constant';
    note('Sloping limits need more than three pairs of different size, so constant limits are shown.');
  }
  result.normality = shapiroWilk(result.method === 'regression' ? standardised(result.trend!, sizes, single) : single);
  const analysed = repeats === 'varying' ? varyingLimits(sets.map(differencesOf), options)
    : repeats === 'constant' ? constantLimits(sets.map((s) => scale.analysed(values(s, 'a'))), sets.map((s) => scale.analysed(values(s, 'b'))), options) : null;
  if (analysed && 'between' in analysed) result.components = { within: analysed.within, between: analysed.between };
  const level = (d: readonly number[]) => (result.method === 'percentile' ? percentileLimits(d, options) : differenceLimits(d, { ...options, exact: spec.interval === 'exact' }));
  const limits = analysed && repeats === 'constant' && scale.sign < 0 ? reversed(analysed) : analysed ?? level(single);
  result.sd = limits.sd;
  if (result.method === 'regression') result.curve = result.trend!.at.map((at) => ({ x: scale.unposition(at.x), ...onFigure(at, scale) }));
  else result.limits = { sd: limits.sd, ...onFigure(limits, scale) };

  // -------------------------------------------------- what else there is to say
  if (!repeats) {
    result.icc = intraclass(pairs.map((m) => m.a), pairs.map((m) => m.b), spec.level);
    result.concordance = concordance(pairs.map((m) => m.a), pairs.map((m) => m.b), spec.level);
    if (spec.difference === 'absolute') result.asOneMethod = repeatability({ variance: mean(single.map((d) => d * d)) / 2, df: single.length }, options);
  } else {
    const within = (key: 'a' | 'b') => withinSubjects(sets.map((s) => values(s, key)));
    const [withinA, withinB] = [within('a'), within('b')];
    if (repeats === 'constant') result.repeatability = { withinA, withinB, a: repeatability(withinA, options), b: repeatability(withinB, options) };
  }
  const groups = result.names.filter((name) => result.points.some((p) => p.group === name));
  if (!repeats && groups.length > 1) {
    result.byGroup = groups.map((name) => ({ name, d: pairs.filter((m) => m.group === name).map((m) => scale.difference(m.a, m.b)) })).filter((g) => g.d.length >= FEWEST)
      .map(({ name, d }) => { const own = differenceLimits(d, { ...options, exact: spec.interval === 'exact' }); return { name, pairs: d.length, limits: { sd: own.sd, ...onFigure(own, scale) } }; });
  }
  result.acceptance = accept(result, spec);
  result.decimals = spec.decimals ?? scale.decimals(limits.sd, typed);
  advise(result, spec, units, note);
  return result;
}

const groupBy = (list: readonly Measured[]): Map<string, Measured[]> => {
  const out = new Map<string, Measured[]>();
  for (const m of list) {
    const known = out.get(m.subject);
    if (known) known.push(m); else out.set(m.subject, [m]);
  }
  return out;
};
const values = (list: readonly Measured[], key: 'a' | 'b'): number[] => list.map((m) => m[key]).filter((v) => v !== null);
const both = (list: readonly Measured[]): boolean => list.some((m) => m.a !== null) && list.some((m) => m.b !== null);

/** Distances from sloping limits' own line, in units of the scatter expected there. */
const standardised = ({ line, spread, varying }: RegressionLimits, sizes: readonly number[], d: readonly number[]): number[] => sizes.flatMap((x, i) => {
  const scatter = varying ? spread.intercept + spread.slope * x : 1;
  return scatter > 0 ? [(d[i]! - line.intercept - line.slope * x) / scatter] : [];
});

type Lines = Pick<Limits, 'bias' | 'lower' | 'upper'>;
const onFigure = ({ bias, lower, upper }: Lines, scale: Scaling): Lines => {
  const show = (e: Estimate): Estimate => ({ value: scale.show(e.value), low: scale.show(e.low), high: scale.show(e.high) });
  return { bias: show(bias), lower: show(lower), upper: show(upper) };
};
/** For B − A, when the statistics were worked out for A − B. */
const reversed = (l: Limits): Limits => {
  const turn = (e: Estimate): Estimate => ({ value: -e.value, low: -e.high, high: -e.low });
  return { sd: l.sd, bias: turn(l.bias), lower: turn(l.upper), upper: turn(l.lower) };
};

function accept(result: AgreementResult, spec: AgreementSpec): Acceptance | null {
  if (spec.acceptLow === null && spec.acceptHigh === null) return null;
  const mirror = (v: number) => (spec.difference === 'ratio' ? 1 / v : -v);
  const ends = [spec.acceptLow ?? mirror(spec.acceptHigh!), spec.acceptHigh ?? mirror(spec.acceptLow!)].sort((a, b) => a - b);
  const [low, high] = [ends[0]!, ends[1]!];
  if (!Number.isFinite(low) || !Number.isFinite(high) || low === high || (spec.difference === 'ratio' && low <= 0)) {
    result.issues.push({ severity: 'warning', message: spec.difference === 'ratio' ? 'The acceptable ratios have to be above 0 and on both sides of 1.' : 'The acceptable difference has to be more than 0.' });
    return null;
  }
  const lines = result.curve ?? [result.limits!];
  const inside = (low_: number, high_: number) => low_ >= low && high_ <= high;
  const limits = lines.every((l) => inside(l.lower.value, l.upper.value));
  // Without an interval there is no certainty to claim.
  const good = lines.every((l) => inside(l.lower.low, l.upper.high));
  const known = lines.every((l) => Number.isFinite(l.lower.low) && Number.isFinite(l.upper.high));
  return { low, high, within: result.points.filter((p) => inside(p.difference, p.difference)).length / result.points.length, verdict: good ? 'good' : !limits ? 'outside' : known ? 'limits' : 'unknown' };
}

/** Hints on whether these limits suit these data. */
function advise(result: AgreementResult, spec: AgreementSpec, n: number, note: (message: string) => void): void {
  const { trend, normality, method } = result;
  if (n < 30) note(`With only ${n} ${result.repeats ? 'subjects' : 'pairs'} the limits are uncertain; look at their confidence intervals.`);
  if (method === 'percentile' && Number.isNaN(result.limits!.lower.low)) note('There are too few pairs for confidence intervals of these centiles.');
  if (method !== 'constant') return;
  const [one, many] = spec.difference === 'ratio' ? ['ratio', 'ratios'] : ['difference', 'differences'];
  const other = spec.difference === 'absolute' ? 'Percentages, a ratio or sloping limits may fit better.' : 'Sloping limits may fit better.';
  const options = result.repeats ? (spec.difference === 'absolute' ? 'Percentages or a ratio may fit better.' : '') : other;
  if (trend && trend.line.pSlope < 0.05) note(`The ${one} changes with the size of the measurement. ${options}`.trim());
  else if (trend && trend.spread.pSlope < 0.05) note(`The ${many} scatter ${trend.spread.slope > 0 ? 'more' : 'less'} at higher values. ${options}`.trim());
  else if (normality && normality.p < 0.05) {
    note(n >= 300 ? `The ${many} are not quite normally distributed. With this many pairs that is often harmless, but look for outliers.`
      : `The ${many} do not look normally distributed, which the limits assume. Look for outliers${result.repeats ? '' : ', or use centiles as limits'}.`);
  }
}
