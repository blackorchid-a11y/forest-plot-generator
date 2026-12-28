import { readNumber } from '@core/data/read';
import { own } from '@core/spec';
import type { BaseResult, Issue } from '@core/chart/contract';
import { distinct, resolveSeries } from '@core/chart/series';
import { columnNames, type TableView } from '@core/data/dataset';
import { typedDecimals } from '@core/data/parse';
import { unitOf } from '@core/format/units';
import { type Accuracy, testAccuracy } from '@core/stats/diagnostic';
import { normalTwoSided } from '@core/stats/distributions';
import {
  areaInterval, aucCovariance, automaticDirection, type Binormal, chooseCutoff, type Cutoff, type CutoffRule, type Direction, fitBinormal,
  hanleyMcNeilSe, isPerfect, type Roc
} from '@core/stats/roc';
import { areaOf, bootstrapBand, bootstrapInterval } from '@core/stats/rocBootstrap';
import { sd } from '@core/stats/summary';
import { DEFAULT_STYLE } from '@core/style';
import { compareCurves, type Comparisons } from './compare';
import { type CurveData, curveOver, diseaseName } from './data';
import { type OutcomeClass, readOutcomes } from './outcome';
import { partialRange, resample } from './resample';
import { MAX_CURVES, type RocSpec } from './spec';

export interface AreaEstimate {
  value: number;
  low: number;
  high: number;
  se: number;
  /** Against a test that is no better than chance. */
  p: number;
}

export interface CurveCutoff extends Cutoff {
  fn: number;
  tn: number;
  /** The next observed value away from disease: any cut-off short of it tells the same patients apart. */
  next: number;
  accuracy: Accuracy;
}

export interface RocCurveResult {
  data: CurveData;
  name: string;
  roc: Roc;
  fit: Binormal | null;
  /** Area as asked for: whole or partial, empirical or smooth. */
  area: AreaEstimate;
  /** Area under the whole empirical curve. */
  auc: number;
  missing: number;
  band: { specificity: number; low: number; high: number }[] | null;
  cutoff: CurveCutoff | null;
  /** Decimals of the test result as typed. */
  decimals: number;
  unit: string;
}

export interface RocResult extends BaseResult {
  /** Every curve in the data, hidden ones included. */
  names: string[];
  markers: string[];
  groupNames: string[];
  by: 'markers' | 'groups' | 'both';
  classes: OutcomeClass[];
  positive: string;
  negative: string;
  /** The diagnoses are words, so the text can use them. */
  named: boolean;
  /** What patients have or do not have, when they are not named. */
  disease: string;
  /** Direction in use for each test, and whether it was worked out. */
  directions: { marker: string; direction: Direction; automatic: boolean }[];
  curves: RocCurveResult[];
  comparisons: Comparisons | null;
  /** Bootstrap replicates used, or null when nothing was resampled. */
  replicates: number | null;
}

const BAND = Array.from({ length: 101 }, (_, i) => i / 100);

export function rocCompute(table: TableView, spec: RocSpec): RocResult {
  const issues: Issue[] = [];
  const warn = (message: string) => issues.push({ severity: 'warning', message });
  const note = (message: string) => issues.push({ severity: 'info', message });
  const markers = columnNames(table.columns('value'));
  const outcomes = readOutcomes(table, spec.positive, issues);
  const groupNames = distinct(table.rows.map((r) => r.text('group')).filter(Boolean));
  const by = spec.curvesBy === 'auto' ? (groupNames.length > 1 && markers.length < 2 ? 'groups' : 'markers')
    : spec.curvesBy !== 'markers' && !groupNames.length ? 'markers' : spec.curvesBy;
  const result: RocResult = {
    issues, names: [], markers, groupNames, by, classes: outcomes.classes, positive: outcomes.positive, negative: outcomes.negative,
    named: outcomes.named, disease: diseaseName(table.columns('outcome')[0]?.name ?? ''), directions: [], curves: [], comparisons: null, replicates: null
  };
  if (!table.rows.length || !markers.length || !table.has('outcome')) {
    result.empty = !table.rows.length ? 'Type or paste your data in the table below, or import a file: one row per patient, with the disease (1 or 0) and the test result.'
      : 'This graph needs a column with the disease (1 or 0) and at least one with test results.';
    return result;
  }
  if (outcomes.problem) {
    result.empty = outcomes.problem;
    return result;
  }

  // ------------------------------------------------------------- the values
  const values = markers.map((_, nth) => table.rows.map((row) => {
    const cell = readNumber(row, 'value', { nth });
    if (cell.problem) issues.push({ severity: 'warning', message: `Row ${row.index + 1}: ${cell.problem}`, rowId: row.id, role: 'value' });
    return cell.value;
  }));
  if (outcomes.blank) warn(`${outcomes.blank} ${outcomes.blank === 1 ? 'row does' : 'rows do'} not say whether the patient has the disease and ${outcomes.blank === 1 ? 'is' : 'are'} left out.`);

  const loose = groupNames.length ? table.rows.filter((r) => !r.text('group')).length : 0;
  if (loose && by !== 'markers') warn(`${loose} ${loose === 1 ? 'row has' : 'rows have'} no group and ${loose === 1 ? 'is' : 'are'} left out.`);

  const chosen = Math.max(0, markers.indexOf(spec.marker));
  const definitions = by === 'markers' ? markers.map((marker, m) => ({ name: marker, m, group: '' }))
    : by === 'groups' ? groupNames.map((group) => ({ name: group, m: chosen, group }))
      : markers.flatMap((marker, m) => groupNames.map((group) => ({ name: `${marker}, ${group}`, m, group })));
  result.names = definitions.map((d) => d.name);
  const order = resolveSeries(result.names, spec.groups, DEFAULT_STYLE).filter((s) => !s.hidden).map((s) => definitions[result.names.indexOf(s.name)]!);
  const shown = order.slice(0, MAX_CURVES);
  if (order.length > MAX_CURVES) warn(`Only the first ${MAX_CURVES} of ${order.length} curves are drawn. Hide some to choose which.`);

  const known = table.rows.map((_, i) => i).filter((i) => outcomes.disease[i] !== null);
  const used = distinct(shown.map((d) => String(d.m))).map(Number);
  const complete = spec.completeOnly && used.length > 1 ? known.filter((i) => used.every((m) => values[m]![i] !== null)) : known;
  if (complete.length < known.length) note(`${known.length - complete.length} of ${known.length} patients lack one of the tests and are left out of every curve.`);

  // ------------------------------------------------------------- the curves
  const directionOf = new Map(used.map((m) => {
    const marker = markers[m]!;
    const set = own(spec.directions, marker) ?? 'auto';
    // From all patients, so that the groups of one test are read the same way.
    const pick = (disease: boolean) => complete.filter((i) => outcomes.disease[i] === disease).map((i) => values[m]![i]!).filter((v) => v !== null);
    const direction = set === 'auto' ? automaticDirection(pick(true), pick(false)) : set;
    if (set === 'auto' && direction === 'lower') note(`${marker} is lower in patients with the disease, so low values count as a positive test.`);
    result.directions.push({ marker, direction, automatic: set === 'auto' });
    return [m, direction];
  }));
  const curves: { data: CurveData; roc: Roc; missing: number; m: number }[] = [];
  for (const { name, m, group } of shown) {
    const members = complete.filter((i) => !group || table.rows[i]!.text('group') === group);
    const present = members.filter((i) => values[m]![i] !== null);
    const data: CurveData = {
      name, marker: markers[m]!, group, values: values[m]!, direction: directionOf.get(m)!,
      cases: present.filter((i) => outcomes.disease[i]), controls: present.filter((i) => !outcomes.disease[i])
    };
    const roc = curveOver(data, data.cases, data.controls);
    if (!roc) {
      warn(`${name}: a curve needs patients with and without the disease, so this one is left out.`);
      continue;
    }
    if (present.length < members.length) note(`${name}: ${members.length - present.length} of ${members.length} patients have no value and are left out of this curve.`);
    if (Math.min(roc.cases, roc.controls) < 10) {
      const few = roc.cases < roc.controls ? `${roc.cases} with` : `${roc.controls} without`;
      warn(`${name}: only ${few} the disease, too few for a reliable curve.`);
    }
    if (isPerfect(roc)) note(`${name} separates the patients perfectly. Its standard error is then 0, so no confidence interval can be given.`);
    else if (roc.auc < 0.5) warn(`${name}: the area is below 0.5, worse than chance. Check which values point to disease.`);
    curves.push({ data, roc, missing: members.length - present.length, m });
  }
  if (!curves.length) {
    result.empty = 'No curve can be drawn yet: it needs test results from patients with and without the disease.';
    return result;
  }

  // ------------------------------------------------ areas, bands, cut-offs
  const partial = partialRange(spec);
  if (spec.area === 'partial' && !partial) warn('The part of the curve has to end above where it starts, so the whole area is shown.');
  const fits = spec.curve === 'smooth' ? curves.map((c) => fitBinormal(c.roc)) : curves.map(() => null);
  const smooth = spec.curve === 'smooth' && !fits.includes(null);
  if (spec.curve === 'smooth' && !smooth) warn('A test with few different values cannot be given a smooth curve, so the observed curves are drawn.');
  const settings: RocSpec = smooth ? spec : { ...spec, curve: 'empirical' };
  const resampled = smooth || partial !== null || spec.interval === 'bootstrap';
  const bootstraps = resampled || spec.band ? resample(curves.map((c) => c.roc), curves.map((c) => c.data), settings, spec.band ? BAND : []) : null;
  if (bootstraps) result.replicates = bootstraps.replicates;

  result.curves = curves.map(({ data, roc, missing, m }, i): RocCurveResult => {
    const fit = fits[i] ?? null;
    const own = bootstraps?.of[i];
    const value = areaOf(roc.points, fit, partial, smooth);
    let area: AreaEstimate;
    if (own && resampled && !isPerfect(roc)) {
      const spread = sd(Array.from(own.result.areas[own.index]!).filter((v) => !Number.isNaN(v)));
      const chance = partial && !partial.corrected ? ((1 - partial.from) ** 2 - (1 - partial.to) ** 2) / 2 : 0.5;
      area = { value, se: spread, ...bootstrapInterval(own.result, own.index, spec.level), p: normalTwoSided((value - chance) / spread) };
    } else {
      const se = spec.interval === 'hanley' ? hanleyMcNeilSe(roc.auc, roc.cases, roc.controls) : Math.sqrt(aucCovariance([roc])[0]![0]!);
      area = { value, se, ...areaInterval(roc.auc, se, spec.level, spec.interval === 'logit') };
    }
    if (Number.isNaN(value)) note(`${data.name}: this part of the curve lies below the diagonal, where a corrected partial area is not defined.`);
    const wantsBand = spec.band && (!result.names.includes(spec.bandFor) || spec.bandFor === data.name);
    const typed = table.rows.map((row) => typedDecimals(row.text('value', m)));
    return {
      data, name: data.name, roc, fit, area, auc: roc.auc, missing,
      band: wantsBand && own ? bootstrapBand(own.result, own.index, spec.level).map((b, k) => ({ specificity: BAND[k]!, ...b })) : null,
      cutoff: findCutoff(roc, data, spec, result.names, issues),
      decimals: Math.min(6, typed.reduce((a, b) => Math.max(a, b), 0)), unit: unitOf(data.marker)
    };
  });

  if (spec.comparison !== 'none' && curves.length > 1) {
    result.comparisons = compareCurves(result.curves, settings, partial);
    if (result.comparisons.leftOut) {
      note(`The comparison uses the ${result.comparisons.used} patients with ${curves.length === 2 ? 'both' : 'all'} tests; ${result.comparisons.leftOut} with a missing value ${
        result.comparisons.leftOut === 1 ? 'is' : 'are'} left out.`);
    }
    result.replicates = result.comparisons.replicates ?? result.replicates;
  }
  return result;
}

function findCutoff(roc: Roc, data: CurveData, spec: RocSpec, names: readonly string[], issues: Issue[]): CurveCutoff | null {
  if (spec.cutoff === 'none' || (names.includes(spec.cutoffFor) && spec.cutoffFor !== data.name)) return null;
  let rule: CutoffRule;
  if (spec.cutoff === 'value') {
    const value = own(spec.cutoffValues, data.marker) ?? null;
    if (value === null) return null;
    rule = { method: 'value', value };
  } else if (spec.cutoff === 'sensitivity' || spec.cutoff === 'specificity') rule = { method: spec.cutoff, target: spec.cutoffTarget };
  else rule = { method: spec.cutoff };
  const found = chooseCutoff(roc, rule);
  if (!found) {
    issues.push({ severity: 'warning', message: `${data.name}: no cut-off reaches a ${spec.cutoff} of ${Math.round(spec.cutoffTarget * 1000) / 10}%.` });
    return null;
  }
  if (found.ties.length) {
    issues.push({ severity: 'info', message: `${data.name}: ${found.ties.length + 1} cut-offs do equally well by this rule. The one closest to the top left corner is marked.` });
  }
  const fn = roc.cases - found.tp;
  const tn = roc.controls - found.fp;
  const at = roc.points.findIndex((p) => p.value === found.value);
  return {
    ...found, fn, tn, next: at >= 0 ? roc.points[at + 1]?.value ?? NaN : NaN,
    accuracy: testAccuracy({ tp: found.tp, fp: found.fp, fn, tn }, { level: spec.level, interval: spec.proportions, prevalence: spec.prevalence })
  };
}
