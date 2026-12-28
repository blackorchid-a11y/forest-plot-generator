import { seriesStyle } from '@core/chart/series';
import type { BaseResult, Issue } from '@core/chart/contract';
import type { TableView } from '@core/data/dataset';
import { cumulativeIncidence, fineGray, grayTest } from '@core/stats/competing';
import { coxGroups, type CoxFit } from '@core/stats/cox';
import { normalQuantile, normalTwoSided } from '@core/stats/distributions';
import { eventTable, rankTest } from '@core/stats/logrank';
import { bonferroni, holm } from '@core/stats/summary';
import {
  type CurvePoint, type Estimate, kaplanMeier, type Patient, restrictedMean, type RestrictedMean, reversed, survivalQuantile
} from '@core/stats/survival';
import { type EventCode, readPatients } from './read';
import type { SurvivalSpec, TimeUnit } from './spec';

export interface Group {
  /** As in the table; '' when there is only one group. */
  name: string;
  patients: Patient[];
  n: number;
  events: number;
  /** Events of other kinds, with competing risks. */
  competing: number;
  censored: number;
  /** End of the longest follow-up. */
  last: number;
  /** Where the curve stops being drawn, because too few patients are left. */
  end: number;
  /** Time by which the chosen percentage has had the event. Not for competing risks. */
  quantile: Estimate | null;
  quartiles: { proportion: number; estimate: Estimate }[];
  followUp: Estimate;
  mean: RestrictedMean | null;
}

export interface GroupTest {
  chi2: number;
  df: number;
  p: number;
  observed?: number[];
  expected?: number[];
}

interface PairTest {
  a: number;
  b: number;
  p: number;
  adjusted: number;
}

/** One kind of event with the curves and comparisons that belong to it. */
export interface Outcome {
  /** Kind of event as in the table; '' without competing risks. */
  name: string;
  /** Per group: survival, or cumulative incidence with competing risks. */
  curves: CurvePoint[][];
  /** Events of this kind per group. */
  events: number[];
  test: GroupTest | null;
  trend: GroupTest | null;
  pairs: PairTest[];
  /** Ordinary hazard ratios; cause-specific ones with competing risks. */
  cox: CoxFit | null;
  subdistribution: Pick<CoxFit, 'reference' | 'ratios' | 'missing'> | null;
}

interface MeanDifference extends Estimate {
  /** Group compared with the reference. */
  group: number;
  p: number;
}

export interface SurvivalResult extends BaseResult {
  groups: Group[];
  allGroups: string[];
  allCauses: string[];
  codes: EventCode[];
  unit: TimeUnit | null;
  headingUnit: TimeUnit | null;
  /** All outcomes, the one of interest first. */
  outcomes: Outcome[];
  /** Index of the group the ratios compare with. */
  reference: number;
  /** Number of strata in use; 1 when the analysis is not stratified. */
  strata: number;
  lateEntry: boolean;
  /** End of the period for restricted mean survival. */
  meanUntil: number;
  meanDifferences: MeanDifference[];
  /** Tests in use, which can differ from the ones asked for. */
  test: SurvivalSpec['test'] | 'gray';
  hazard: 'cox' | 'subdistribution' | 'cause';
}

const MOST_GROUPS = 12;

const CONTROL = /placebo|control|standard|usual|convention|sham|untreated|no treatment|not treated|observation|watchful|^no\b|^none$|^without|^low/i;

/** The group that ratios compare with: the user's choice, a control group by its name, or the first. */
export function referenceGroup(groups: readonly string[], chosen: string): number {
  const own = groups.indexOf(chosen);
  if (chosen && own >= 0) return own;
  return Math.max(0, groups.findIndex((g) => CONTROL.test(g)));
}

const list = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

export function survivalCompute(table: TableView, spec: SurvivalSpec): SurvivalResult {
  const read = readPatients(table, spec);
  const { patients, issues, lateEntry } = read;
  const competing = spec.kind === 'competing';
  const result: SurvivalResult = {
    issues, groups: [], allGroups: read.allGroups, allCauses: competing ? read.causes : [], codes: read.codes, unit: read.unit, headingUnit: read.headingUnit,
    outcomes: [], reference: referenceGroup(read.groups, spec.reference), strata: read.strata.length, lateEntry, meanUntil: NaN, meanDifferences: [],
    test: competing && spec.competingTest === 'gray' && !lateEntry ? 'gray' : spec.test,
    hazard: !competing ? 'cox' : spec.hazard === 'cause' || lateEntry ? 'cause' : 'subdistribution'
  };
  if (!table.rows.length) result.empty = 'Type or paste your data in the table below, one row per patient, or import a file.';
  else if (!table.has('time') || !table.has('event')) result.empty = 'Choose which columns hold the time and the event: use the menus under the column names.';
  else if (read.allGroups.length > MOST_GROUPS) {
    result.empty = `The group column has ${read.allGroups.length} different values. Choose a column that puts patients in ${MOST_GROUPS} groups at most.`;
  } else if (!patients.length) result.empty = 'No row has a usable time and event yet. The table below marks what is missing.';
  if (result.empty) return result;

  // The event of interest leads; the others follow as they were found.
  const chosen = Math.max(0, read.causes.indexOf(spec.cause));
  const kinds = [chosen, ...read.causes.map((_, i) => i).filter((i) => i !== chosen)].map((i) => ({ name: read.causes[i]!, kind: i + 1 }));
  const interval = { level: spec.level, type: spec.intervalType };
  const byGroup = read.groups.map((_, g) => patients.filter((p) => p.group === g));
  const survival = competing ? null : byGroup.map((own) => kaplanMeier(own, interval));
  const lastTimes = byGroup.map((own) => own.reduce((a, p) => Math.max(a, p.time), 0));

  if (survival) result.meanUntil = spec.meanUntil ?? Math.min(...lastTimes);
  result.groups = byGroup.map((own, g): Group => {
    const last = lastTimes[g]!;
    const curve = survival?.[g] ?? cumulativeIncidence(own, kinds[0]!.kind, interval);
    const enough = spec.minAtRisk === null ? last : curve.findLast((p) => p.atRisk >= spec.minAtRisk!)?.time ?? 0;
    const main = own.filter((p) => p.event === kinds[0]!.kind).length;
    const all = own.filter((p) => p.event > 0).length;
    return {
      name: read.groups[g]!, patients: own, n: own.length, events: main, competing: all - main, censored: own.length - all, last, end: Math.min(last, enough),
      quantile: survival && survivalQuantile(curve, spec.quantile / 100),
      quartiles: survival ? [0.25, 0.5, 0.75].map((proportion) => ({ proportion, estimate: survivalQuantile(curve, proportion) })) : [],
      followUp: survivalQuantile(kaplanMeier(reversed(own), interval)),
      mean: survival && result.meanUntil > 0 && result.meanUntil <= last ? restrictedMean(curve, result.meanUntil, spec.level) : null
    };
  });

  const compare = byGroup.length > 1;
  result.outcomes = kinds.map(({ name, kind }): Outcome => ({
    name,
    curves: survival ?? byGroup.map((own) => cumulativeIncidence(own, kind, interval)),
    events: byGroup.map((own) => own.filter((p) => p.event === kind).length),
    ...(compare ? comparisons(patients, byGroup.length, kind, result, spec) : { test: null, trend: null, pairs: [], cox: null, subdistribution: null })
  }));
  if (survival && compare) result.meanDifferences = meanDifferences(result, spec.level);
  addNotes(result, spec, issues);
  return result;
}

function comparisons(patients: Patient[], groups: number, kind: number, result: SurvivalResult, spec: SurvivalSpec): Omit<Outcome, 'name' | 'curves' | 'events'> {
  const competing = spec.kind === 'competing';
  // For one kind of event, the others end follow-up.
  const own = competing ? patients.map((p) => ({ ...p, event: p.event === kind ? 1 : 0 })) : patients;
  const table = eventTable(own, groups);
  const test = (among: number[]): GroupTest | null => {
    const few = among.length < groups;
    if (result.test === 'gray') return grayTest(few ? pick(patients, among) : patients, among.length, kind);
    return rankTest(few ? eventTable(pick(own, among), among.length) : table, result.test);
  };
  const everyone = Array.from({ length: groups }, (_, g) => g);
  const pairs = groups < 3 ? [] : everyone.flatMap((a) => everyone.slice(a + 1).map((b) => ({ a, b, p: test([a, b])?.p ?? NaN })));
  const raw = pairs.map((x) => x.p);
  const adjusted = spec.pairAdjust === 'holm' ? holm(raw) : spec.pairAdjust === 'bonferroni' ? bonferroni(raw) : raw;
  const options = { reference: result.reference, level: spec.level };
  return {
    test: test(everyone),
    trend: spec.trend && groups > 2 && result.test !== 'gray' ? rankTest(table, result.test, everyone.map((g) => g + 1)) : null,
    pairs: pairs.map((x, i) => ({ ...x, adjusted: adjusted[i]! })),
    cox: coxGroups(own, groups, { ...options, ties: spec.ties }),
    subdistribution: competing && !result.lateEntry ? fineGray(patients, groups, kind, options) : null
  };
}

const pick = (patients: readonly Patient[], among: readonly number[]): Patient[] =>
  patients.filter((p) => among.includes(p.group)).map((p) => ({ ...p, group: among.indexOf(p.group) }));

function meanDifferences({ groups, reference }: SurvivalResult, level: number): MeanDifference[] {
  const base = groups[reference]!.mean;
  const z = normalQuantile((1 + level) / 2);
  return groups.flatMap((g, i) => {
    if (i === reference || !base || !g.mean) return [];
    const value = g.mean.value - base.value;
    // A group without events has an unknown error, not none.
    const se = g.mean.se > 0 && base.se > 0 ? Math.hypot(g.mean.se, base.se) : NaN;
    return [{ group: i, value, low: value - z * se, high: value + z * se, p: se > 0 ? normalTwoSided(value / se) : NaN }];
  });
}

/** The ratios the figure shows for an outcome. */
export const shownRatios = (outcome: Outcome, result: SurvivalResult): Pick<CoxFit, 'reference' | 'ratios' | 'missing'> | null =>
  (result.hazard === 'subdistribution' ? outcome.subdistribution : outcome.cox);

/** What a careful statistician would point out. */
function addNotes(result: SurvivalResult, spec: SurvivalSpec, issues: Issue[]): void {
  const { groups, outcomes } = result;
  const competing = spec.kind === 'competing';
  const main = outcomes[0]!;
  const info = (message: string) => issues.push({ severity: 'info', message });
  const warn = (message: string) => issues.push({ severity: 'warning', message });
  const label = (g: number) => `“${seriesStyle(spec.groups, groups[g]!.name).label || groups[g]!.name}”`;
  const events = main.events.reduce((a, b) => a + b, 0);

  if (events === 0) info('No patient had the event, so the curve stays flat and nothing can be tested.');
  if (competing && result.allCauses.length === 1) {
    info('There is only one kind of event. With competing risks each kind needs its own code, such as 1 for relapse and 2 for death.');
  }
  if (groups.length > 8) warn('More than 8 groups are hard to tell apart. Consider hiding some or splitting the figure.');
  if (result.lateEntry && competing) {
    info('Some patients joined late. Gray’s test and the Fine–Gray model do not allow for that, so the log-rank test and hazard ratios for this event alone are shown.');
  }
  if (result.lateEntry && groups.some((g) => g.quantile && firstRiskSet(g) < 10)) {
    warn('Fewer than 10 patients were under observation when the first event happened in one of the groups, which makes the whole curve uncertain. With late entry, consider starting later.');
  }
  if (groups.length < 2) return;

  if (events > 0) {
    const shown = shownRatios(main, result);
    const wanted = spec.showHazard && shown?.missing.length ? shown.missing : [];
    if (wanted.length) {
      warn(`No hazard ratio can be given for ${list(wanted.map(label))} against ${label(result.reference)}: ${
        wanted.concat(result.reference).some((g) => main.events[g] === 0) ? 'a group without events would make it 0 or infinite' : 'their events never overlapped in time'}.`);
    }
    if (!main.test) warn('The groups cannot be compared, because they were never at risk at the same time.');
    const small = main.events.map((e, g) => ({ e, g })).filter(({ e }) => e < 5);
    if (main.test && small.length) info(`${small.length === 1 ? `Group ${label(small[0]!.g)} has` : 'Some groups have'} fewer than 5 events. Tests and hazard ratios are only rough guides then.`);
  }
  const check = result.hazard === 'subdistribution' ? null : main.cox?.proportional;
  if (spec.showHazard && check && check.p < 0.05) {
    warn(`The hazard ratio seems to change during follow-up (test for proportional hazards, P ${check.p < 0.001 ? '< 0.001' : `= ${check.p.toFixed(3)}`}). One number then only gives an average over time. Look at the curves, and consider restricted mean survival instead.`);
  }
  if (spec.showMean && groups.some((g) => !g.mean)) {
    warn('Restricted mean survival is shown only for groups followed up until the chosen time. Choose an earlier time under “Analysis”.');
  }
  if (spec.x.max !== null && groups.some((g) => g.last > spec.x.max!)) info('The time axis ends before the last follow-up. All calculations still use the whole follow-up.');
}

const firstRiskSet = (g: Group): number => {
  const first = g.patients.reduce((a, p) => (p.event > 0 ? Math.min(a, p.time) : a), Infinity);
  return first === Infinity ? Infinity : g.patients.filter((p) => p.start < first && p.time >= first).length;
};
