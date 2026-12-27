import type { Description, LayoutContext, StatTable } from '@core/chart/contract';
import { resolveSeries } from '@core/chart/series';
import { formatCount, formatEstimate, formatFixed, formatPLabel, formatPValue, type NumberFormat } from '@core/format/numbers';
import { withoutUnit } from '@core/format/units';
import type { Measured } from '@core/stats/diagnostic';
import type { RocPoint } from '@core/stats/roc';
import { DEFAULT_STYLE } from '@core/style';
import { plainText } from '@core/text/rich';
import type { RocCurveResult, RocResult } from './compute';
import { plainLabel } from './legend';
import { partialRange } from './resample';
import type { RocSpec } from './spec';
import { areaDecimals, cutoffText, fraction, levelText } from './text';

/** Rows of a cut-off table that a screen can still show without a wait. */
const MAX_ROWS = 400;

const INTERVAL_TEXT: Record<RocSpec['interval'], string> = {
  delong: 'by DeLong’s method',
  logit: 'by DeLong’s method on the logit scale',
  hanley: 'from the standard error of Hanley and McNeil',
  bootstrap: ''
};

export const CUTOFF_TEXT: Record<RocSpec['cutoff'], string> = {
  none: '',
  youden: 'the one with the highest Youden index (sensitivity + specificity − 1)',
  topleft: 'the one closest to the top left corner of the plot',
  sensitivity: '', specificity: '',
  value: 'a value chosen beforehand'
};

const list = (items: readonly string[]): string =>
  (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

export function rocDescribe(result: RocResult, spec: RocSpec, ctx: Pick<LayoutContext, 'style'>): Description {
  const format: NumberFormat = ctx.style.numbers;
  const series = resolveSeries(result.names, spec.groups, DEFAULT_STYLE);
  const name = (curve: string) => plainLabel(series, curve);
  const spoken = (curve: string) => withoutUnit(name(curve));
  const { curves, comparisons } = result;
  const partial = partialRange(spec);
  const smooth = curves.some((c) => c.fit);
  const percent = Math.round(spec.level * 100);
  const decimals = Math.max(3, areaDecimals(spec));
  const area = (value: number, low: number, high: number, places = decimals) =>
    (Number.isNaN(value) ? 'Not defined' : Number.isNaN(low) ? formatFixed(value, places, format) : formatEstimate(value, low, high, { decimals: places }, format));
  const range = partial && `${partial.axis} from ${formatFixed(partial.from * 100, 0, format)}% to ${formatFixed(partial.to * 100, 0, format)}%`;
  const several = curves.length > 1;
  const tables: StatTable[] = [];

  // ------------------------------------------------------------------ areas
  const missing = curves.some((c) => c.missing > 0);
  tables.push({
    title: partial ? 'Partial area under the curve' : 'Area under the curve',
    columns: ['', `${partial ? 'Partial AUC' : 'AUC'} (${levelText(spec)})`, 'Standard error', 'P', ...(partial || smooth ? ['Whole observed AUC'] : []),
      'With disease', 'Without disease', 'Positive when', ...(missing ? ['No value'] : [])],
    rows: curves.map((c) => [
      name(c.name), area(c.area.value, c.area.low, c.area.high), c.area.se > 0 ? formatFixed(c.area.se, 4, format) : '', formatPValue(c.area.p, format),
      ...(partial || smooth ? [formatFixed(c.auc, decimals, format)] : []),
      formatCount(c.roc.cases), formatCount(c.roc.controls), c.data.direction === 'higher' ? 'High' : 'Low', ...(missing ? [formatCount(c.missing)] : [])
    ]),
    note: [
      'P tests whether the area differs from that of a test no better than chance.',
      partial ? `Measured over ${range}${partial.corrected ? ', rescaled so that 0.5 is no better than chance and 1 is perfect (McClish)' : ''}.` : '',
      smooth ? 'Areas and intervals are those of the smooth curve.' : '',
      curves.some((c) => Number.isNaN(c.area.low) && c.auc === 1) ? 'A perfect curve has no confidence interval: its standard error is 0.' : ''
    ].filter(Boolean).join(' ')
  });

  if (comparisons) {
    const t = comparisons.pairs.some((p) => Number.isFinite(p.test.df));
    const many = comparisons.pairs.length > 1;
    const three = areaDecimals(spec) + 1;
    tables.push({
      title: 'Comparison of curves',
      columns: ['', `Difference in area (${levelText(spec)})`, t ? 't or z' : 'z', ...(t ? ['df'] : []), 'P', ...(many ? ['P, Holm'] : [])],
      rows: comparisons.pairs.map((p) => [
        `${name(p.a)} vs ${name(p.b)}`, area(p.test.difference, p.test.low, p.test.high, Math.max(3, three)), formatFixed(p.test.statistic, 2, format),
        ...(t ? [Number.isFinite(p.test.df) ? formatFixed(p.test.df, 1, format) : ''] : []), formatPValue(p.test.p, format), ...(many ? [formatPValue(p.adjusted, format)] : [])
      ]),
      note: [
        curves.length > 2 && comparisons.overall?.chi2 !== null && comparisons.overall
          ? `All curves together: χ² = ${formatFixed(comparisons.overall.chi2!, 2, format)}, df = ${comparisons.overall.df}, ${plainText(formatPLabel(comparisons.overall.p, format))}.` : '',
        comparisons.leftOut ? `${comparisons.used} patients had every test; ${comparisons.leftOut} had not.` : ''
      ].filter(Boolean).join(' ') || undefined
    });
  }

  // --------------------------------------------------------------- cut-offs
  const marked = curves.filter((c) => c.cutoff);
  if (marked.length) tables.push(accuracyTable(marked, spec, format, name));
  for (const c of curves) tables.push(cutoffTable(c, several ? name(c.name) : '', format));

  return { tables, methods: methodsText(result, spec, { smooth, percent, range, marked }), legend: legendText(result, spec, spoken, { smooth, range, marked }), alt: altText(result, spec, format, name) };
}

function accuracyTable(marked: readonly RocCurveResult[], spec: RocSpec, format: NumberFormat, name: (curve: string) => string): StatTable {
  const share = (m: Measured) => (Number.isNaN(m.value) ? '' : Number.isNaN(m.low) ? formatFixed(m.value * 100, 1, format)
    : formatEstimate(m.value * 100, m.low * 100, m.high * 100, { decimals: 1 }, format));
  const ratio = (m: Measured) => (Number.isNaN(m.value) ? '' : Number.isNaN(m.low) ? formatFixed(m.value, 2, format)
    : formatEstimate(m.value, m.low, m.high, { decimals: 2 }, format));
  const at = spec.prevalence !== null && spec.prevalence > 0 && spec.prevalence < 1 ? ` at ${formatFixed(spec.prevalence * 100, 1, format).replace(/[.,·]0$/, '')}% prevalence` : '';
  const rows: [string, (c: RocCurveResult) => string][] = [
    ['Cut-off', (c) => cutoffText(c, format)],
    ['True positives', (c) => formatCount(c.cutoff!.tp)], ['False positives', (c) => formatCount(c.cutoff!.fp)],
    ['False negatives', (c) => formatCount(c.cutoff!.fn)], ['True negatives', (c) => formatCount(c.cutoff!.tn)],
    ['Sensitivity, %', (c) => share(c.cutoff!.accuracy.sensitivity)], ['Specificity, %', (c) => share(c.cutoff!.accuracy.specificity)],
    [`Positive predictive value${at}, %`, (c) => share(c.cutoff!.accuracy.ppv)], [`Negative predictive value${at}, %`, (c) => share(c.cutoff!.accuracy.npv)],
    ['Accuracy, %', (c) => share(c.cutoff!.accuracy.accuracy)],
    ['Positive likelihood ratio', (c) => ratio(c.cutoff!.accuracy.lrPositive)], ['Negative likelihood ratio', (c) => ratio(c.cutoff!.accuracy.lrNegative)],
    ['Diagnostic odds ratio', (c) => ratio(c.cutoff!.accuracy.oddsRatio)], ['Youden index', (c) => formatFixed(c.cutoff!.accuracy.youden, 3, format)]
  ];
  const chosenHere = spec.cutoff !== 'value';
  return {
    title: 'At the cut-off',
    columns: ['', ...marked.map((c) => (marked.length > 1 ? name(c.name) : `Value (${levelText(spec)})`))],
    rows: rows.map(([label, value]) => [label, ...marked.map(value)]),
    note: [
      at ? '' : 'Predictive values hold only where the disease is as common as in these patients; type a prevalence for others.',
      chosenHere ? 'A cut-off chosen in the same patients looks better than it will be in new ones.' : '',
      marked.some((c) => Number.isNaN(c.cutoff!.accuracy.oddsRatio.low)) ? 'A ratio has no interval when one of its counts is 0.' : ''
    ].filter(Boolean).join(' ')
  };
}

function cutoffTable(curve: RocCurveResult, name: string, format: NumberFormat): StatTable {
  const { roc } = curve;
  const all = roc.points.slice(1);
  // The cut-offs worth choosing are the corners of the curve: at any other,
  // one kind of error could be reduced without more of the other.
  const useful = all.filter((p, i) => {
    const before = all[i - 1];
    const after = all[i + 1];
    return p.tp > (before?.tp ?? 0) && (!after || after.fp > p.fp);
  });
  const shortened = all.length > MAX_ROWS;
  const every = Math.ceil(useful.length / MAX_ROWS);
  const rows = shortened ? useful.filter((_, i) => i % every === 0) : all;
  const percent = (x: number) => formatFixed(x * 100, 1, format);
  const ratio = (x: number) => (Number.isNaN(x) ? '' : formatFixed(x, 2, format));
  const typed = (p: RocPoint) => `${curve.data.direction === 'higher' ? '≥' : '≤'}${formatFixed(p.value, curve.decimals, format)}`;
  return {
    title: `All cut-offs${name && `: ${name}`}`,
    columns: ['Positive when', 'Sensitivity, %', 'Specificity, %', 'LR+', 'LR−', 'Youden', 'TP', 'FP', 'FN', 'TN'],
    rows: rows.map((p) => [
      typed(p), percent(p.sensitivity), percent(p.specificity), ratio(p.sensitivity / (1 - p.specificity)), ratio((1 - p.sensitivity) / p.specificity),
      formatFixed(p.sensitivity + p.specificity - 1, 3, format), formatCount(p.tp), formatCount(p.fp), formatCount(roc.cases - p.tp), formatCount(roc.controls - p.fp)
    ]),
    note: shortened ? `Of ${formatCount(all.length)} cut-offs, only ${every > 1 ? 'some of those' : 'those'} at a corner of the curve are listed; the others are no better on either count.` : undefined
  };
}

interface Wording {
  smooth: boolean;
  range: string | null;
  marked: readonly RocCurveResult[];
}

/** "sepsis", or "Malignant (against Benign)" when the table names the classes. */
const diseaseText = (result: RocResult): string => (result.named ? `${plainText(result.positive)} (against ${plainText(result.negative)})` : result.disease);

function methodsText(result: RocResult, spec: RocSpec, { smooth, percent, range, marked }: Wording & { percent: number }): string {
  const { comparisons, curves } = result;
  const out: string[] = [];
  const partial = partialRange(spec);
  const drawn = (count: number | null) => `${formatCount(count ?? 0)} stratified bootstrap samples`;
  const what = curves.length > 1 ? 'Receiver operating characteristic (ROC) curves were' : 'A receiver operating characteristic (ROC) curve was';
  out.push(`${what} drawn to show how well ${curves.length > 1 && result.by !== 'groups' ? 'each test' : 'the test'} tells patients with ${result.named ? plainText(result.positive) : result.disease} from ${result.named ? `those with ${plainText(result.negative)}` : 'those without'}${
    smooth ? ', smoothed with a binormal model fitted by least squares to the empirical points' : ''}.`);
  const resampled = smooth || partial !== null || spec.interval === 'bootstrap';
  out.push(`The ${partial ? `partial area under the curve (${range}${partial.corrected ? ', with McClish’s correction' : ''})` : 'area under the curve (AUC)'} is given with a ${percent}% confidence interval ${
    resampled ? `from the percentiles of ${drawn(result.replicates)}` : INTERVAL_TEXT[spec.interval]}.`);
  const low = result.directions.filter((d) => d.direction === 'lower').map((d) => plainText(d.marker));
  if (low.length) out.push(`Low values of ${list(low)} were taken to indicate disease.`);
  if (curves.some((c) => c.band)) out.push(`The ${percent}% confidence band gives the sensitivity at each specificity, from ${drawn(result.replicates)}.`);
  if (comparisons) {
    const paired = comparisons.pairs.some((p) => p.paired);
    const independent = comparisons.pairs.some((p) => !p.paired);
    const kind = paired && independent ? 'paired and unpaired' : paired ? 'paired' : 'unpaired';
    out.push(comparisons.method === 'delong'
      ? `${curves.length > 2 ? 'Areas' : 'The two areas'} were compared with DeLong’s test for ${kind} curves${
        curves.length > 2 && spec.comparison !== 'reference' ? ` (chi-square test over all curves${comparisons.pairs.length > 1 ? ', then pairwise with Holm’s correction' : ''})` : curves.length > 2 ? ', each against the first, with Holm’s correction' : ''}.`
      : `${curves.length > 2 ? 'Areas' : 'The two areas'} were compared with a z test whose standard error came from ${drawn(comparisons.replicates)} (${kind} curves)${
        comparisons.pairs.length > 1 ? ', with Holm’s correction for pairwise tests' : ''}.`);
    if (comparisons.leftOut) out.push('Patients with a missing value were left out of the comparisons they had no result for.');
  }
  if (marked.length) {
    const rule = spec.cutoff === 'sensitivity' ? `the one with the highest specificity among those with a sensitivity of at least ${Math.round(spec.cutoffTarget * 1000) / 10}%`
      : spec.cutoff === 'specificity' ? `the one with the highest sensitivity among those with a specificity of at least ${Math.round(spec.cutoffTarget * 1000) / 10}%` : CUTOFF_TEXT[spec.cutoff];
    out.push(`The cut-off was ${rule}. Proportions are given with ${spec.proportions === 'wilson' ? 'Wilson score' : 'exact (Clopper–Pearson)'} intervals and likelihood ratios with intervals calculated on the log scale.`);
    if (spec.prevalence !== null && spec.prevalence > 0 && spec.prevalence < 1) {
      out.push(`Predictive values were calculated with Bayes’ theorem for a prevalence of ${Math.round(spec.prevalence * 1000) / 10}%, with logit intervals.`);
    }
  }
  return out.join(' ');
}

function legendText(result: RocResult, spec: RocSpec, name: (curve: string) => string, { smooth, range, marked }: Wording): string {
  const { curves } = result;
  const first = curves[0]!;
  const out: string[] = [];
  const subject = result.by === 'groups' ? `of ${withoutUnit(plainText(first.data.marker))} for ${diseaseText(result)} in ${list(curves.map((c) => name(c.name)))}`
    : `of ${list(curves.map((c) => name(c.name)))} for ${diseaseText(result)}`;
  out.push(`${smooth ? 'Smoothed receiver' : 'Receiver'} operating characteristic ${curves.length > 1 ? 'curves' : 'curve'} ${subject}.`);
  const same = curves.every((c) => c.roc.cases === first.roc.cases && c.roc.controls === first.roc.controls);
  const count = (c: RocCurveResult) => (result.named ? `${formatCount(c.roc.cases)} patients classed as ${plainText(result.positive)} and ${formatCount(c.roc.controls)} as ${plainText(result.negative)}`
    : `${formatCount(c.roc.cases)} patients with and ${formatCount(c.roc.controls)} without ${result.disease}`);
  out.push(same && (result.by === 'markers' || curves.length === 1) ? `Based on ${count(first)}.`
    : `Based on ${curves.map((c) => `${count(c)} (${name(c.name)})`).join('; ')}.`);
  if (spec.diagonal) out.push('The dashed diagonal is a test that is no better than chance.');
  if (smooth && spec.showSteps) out.push('Thin lines are the observed curves.');
  if (curves.some((c) => c.band)) out.push(`Shaded bands are ${Math.round(spec.level * 100)}% confidence intervals of the sensitivity.`);
  if (range) out.push(`The partial area covers ${range}${spec.shade ? ' (shaded)' : ''}.`);
  if (marked.length) {
    const label = spec.cutoffLabel === 'short' ? `, labelled with its value and (specificity, sensitivity)` : spec.cutoffLabel === 'none' ? '' : spec.cutoffLabel === 'words' ? ', labelled with its value, sensitivity and specificity' : ', labelled with its value';
    const rule = spec.cutoff === 'value' ? 'the chosen cut-off' : spec.cutoff === 'youden' ? 'the cut-off with the highest Youden index'
      : spec.cutoff === 'topleft' ? 'the cut-off closest to the top left corner' : `the cut-off chosen for a ${spec.cutoff} of at least ${Math.round(spec.cutoffTarget * 1000) / 10}%`;
    out.push(`${marked.length > 1 ? 'Points mark' : 'The point marks'} ${rule}${smooth ? ' on the observed curve' : ''}${label}.`);
  }
  const { comparisons } = result;
  if (comparisons) {
    const test = comparisons.method === 'delong' ? 'DeLong’s test' : 'a bootstrap test';
    out.push(comparisons.pairs.length > 1 && spec.comparison !== 'overall' ? `P values are from ${test}, with Holm’s correction.` : `The P value is from ${test}.`);
  }
  if (spec.showArea) out.push('AUC, area under the curve; CI, confidence interval.');
  return out.filter(Boolean).join(' ');
}

function altText(result: RocResult, spec: RocSpec, format: NumberFormat, name: (curve: string) => string): string {
  const { curves, comparisons } = result;
  const size = (c: RocCurveResult) => {
    const { value, low, high } = c.area;
    const decimals = areaDecimals(spec);
    return Number.isNaN(value) ? 'not defined' : Number.isNaN(low) ? formatFixed(value, decimals, format) : formatEstimate(value, low, high, { decimals }, format);
  };
  const what = spec.area === 'partial' && partialRange(spec) ? 'Partial area' : 'Area';
  let out = `ROC ${curves.length > 1 ? `plot with ${curves.length} curves` : 'curve'}. ${what} under the curve (${levelText(spec)}): ${curves.map((c) => `${name(c.name)} ${size(c)}`).join('; ')}.`;
  const marked = curves.filter((c) => c.cutoff);
  if (marked.length === 1) {
    const { sensitivity, specificity } = marked[0]!.cutoff!;
    out += ` The marked cut-off ${plainText(cutoffText(marked[0]!, format))} has a sensitivity of ${fraction(sensitivity, spec, format)} and a specificity of ${fraction(specificity, spec, format)}.`;
  }
  if (comparisons?.overall) out += ` ${curves.length > 2 ? 'Overall difference' : 'Difference between the curves'}: ${plainText(formatPLabel(comparisons.overall.p, format))}.`;
  return out;
}
