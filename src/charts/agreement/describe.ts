import type { Description, LayoutContext, StatTable } from '@core/chart/contract';
import { resolveSeries } from '@core/chart/series';
import { formatCount, formatEstimate, formatFixed, formatPLabel, formatPValue, formatPercent, type NumberFormat } from '@core/format/numbers';
import type { Estimate } from '@core/stats/agreement';
import { LINE_REPLICATES } from '@core/stats/agreement';
import { DEFAULT_STYLE } from '@core/style';
import { plainText } from '@core/text/rich';
import type { AgreementResult } from './compute';
import type { AgreementSpec } from './spec';
import { acceptText, axisTitles, differenceText, equation, lineNames, multiple, subtraction } from './text';

const VERDICT = {
  good: 'The limits of agreement and their confidence intervals lie within the acceptable difference.',
  limits: 'The limits of agreement lie within the acceptable difference, but their confidence intervals do not: more measurements are needed to be sure.',
  unknown: 'The limits of agreement lie within the acceptable difference, but there are too few measurements for their confidence intervals.',
  outside: 'The limits of agreement go beyond the acceptable difference.'
};

export function agreementDescribe(result: AgreementResult, spec: AgreementSpec, ctx: Pick<LayoutContext, 'style'>): Description {
  const format: NumberFormat = ctx.style.numbers;
  const ratio = spec.difference === 'ratio';
  const [a, b] = [plainText(result.a), plainText(result.b)];
  const suffix = spec.difference === 'percent' ? ', %' : ratio ? '' : result.unit ? `, ${result.unit}` : '';
  // One more decimal than in the figure, unless it already has enough.
  const places = result.decimals + (spec.decimals === null && result.decimals < 2 ? 1 : 0);
  const show = (e: Estimate, decimals = places): string => (Number.isNaN(e.value) ? '' : Number.isNaN(e.low) ? formatFixed(e.value, decimals, format)
    : formatEstimate(e.value, e.low, e.high, { decimals }, format));
  const interval = `${Math.round(spec.level * 100)}% CI`;
  const names = lineNames(result, { ...spec, labels: 'words' }, format);
  const mean = names.bias === 'Median' ? 'Median difference' : ratio ? 'Mean ratio' : 'Mean difference';
  const tables: StatTable[] = [];

  // ----------------------------------------------------------------- limits
  const rows: string[][] = [];
  const line = (label: string, value: string) => { if (value) rows.push([label, value]); };
  if (result.limits) {
    line(`${mean}${suffix}`, show(result.limits.bias));
    line(`Lower limit of agreement${suffix}`, show(result.limits.lower));
    line(`Upper limit of agreement${suffix}`, show(result.limits.upper));
    line(ratio ? 'SD of the log ratios' : `SD of the differences${suffix}`, formatFixed(result.sd, ratio ? Math.max(3, places) : places, format));
  }
  if (result.components) {
    line(ratio ? 'SD of log ratios within subjects' : `SD within subjects${suffix}`, formatFixed(Math.sqrt(result.components.within), places, format));
    line(ratio ? 'SD of log ratios between subjects' : `SD between subjects${suffix}`, formatFixed(Math.sqrt(result.components.between), places, format));
  }
  if (result.test) line(ratio ? 'P for a ratio of 1' : 'P for no difference', formatPValue(result.test.p, format));
  if (result.repeats) line('Subjects', formatCount(result.subjects));
  line(result.repeats === 'constant' ? 'Rows' : 'Pairs', formatCount(result.pairs));
  if (result.missing) line('Left out, one value missing', formatCount(result.missing));
  tables.push({ title: `Agreement: ${plainText(subtraction(result, spec))}`, columns: ['', `Value (${interval})`], rows });
  if (result.curve) tables.push(slopingTable(result, spec, format, show, interval, `${plainText(axisTitles(result, spec).x)}`));

  const { acceptance, trend, normality } = result;
  if (acceptance) {
    tables.push({
      title: 'Against the acceptable difference', columns: ['', ''],
      rows: [['Acceptable', `${acceptText(acceptance.low, result, spec, format)} to ${acceptText(acceptance.high, result, spec, format)}`], ['Points within it', formatPercent(acceptance.within, 1, format)]],
      note: VERDICT[acceptance.verdict]
    });
  }

  // ---------------------------------------------------------------- checks
  const checks: string[][] = [];
  const significant = (value: number) => formatFixed(value, Math.min(6, Math.max(2, 2 - Math.floor(Math.log10(Math.abs(value) || 1)))), format);
  if (trend) {
    checks.push([ratio ? 'Ratio changes with size' : 'Difference changes with size', `Slope ${significant(trend.line.slope)}`, formatPValue(trend.line.pSlope, format)]);
    checks.push(['Scatter changes with size', `Slope ${significant(trend.spread.slope)}`, formatPValue(trend.spread.pSlope, format)]);
  }
  if (normality) checks.push([result.method === 'regression' ? 'Residuals are normal' : ratio ? 'Log ratios are normal' : 'Differences are normal', `W = ${formatFixed(normality.w, 3, format)}`, formatPValue(normality.p, format)]);
  if (checks.length) {
    const instead = result.repeats ? 'consider a percentage or a ratio' : result.method === 'regression' ? 'consider a ratio or centiles' : 'use a percentage, a ratio, sloping limits or centiles instead';
    tables.push({
      title: 'Checks of the assumptions', columns: ['', 'Result', 'P'], rows: checks,
      note: `Slopes are from linear regression of the ${ratio ? 'log ratio, and of its absolute residuals, on the log of the size' : 'difference, and of its absolute residuals, on size'}; normality is by the Shapiro–Wilk test${
        result.repeats ? '. All use one mean per subject' : ''}. ${result.method === 'regression' ? 'If P is small for the residuals,' : 'A small P speaks against constant limits:'} ${instead}.`
    });
  }

  // ----------------------------------------------------------- other measures
  const { icc, concordance, repeatability, asOneMethod } = result;
  const other: string[][] = [];
  if (icc) other.push(['Intraclass correlation, absolute agreement, ICC(2,1)', show(icc.agreement, 3)], ['Intraclass correlation, consistency, ICC(3,1)', show(icc.consistency, 3)]);
  if (concordance) other.push(['Lin’s concordance correlation', show(concordance, 3)], ['Pearson’s correlation', formatFixed(concordance.r, 3, format)]);
  const unit = ratio ? ' (as a ratio)' : result.unit ? `, ${result.unit}` : '';
  const repeat = (e: Estimate) => show(ratio ? { value: Math.exp(e.value), low: Math.exp(e.low), high: Math.exp(e.high) } : e);
  if (repeatability) other.push([`Repeatability coefficient of ${a}${unit}`, repeat(repeatability.a)], [`Repeatability coefficient of ${b}${unit}`, repeat(repeatability.b)]);
  if (asOneMethod) other.push([`Repeatability coefficient${unit}, if both columns are the same method`, show(asOneMethod)]);
  if (other.some(([, value]) => value)) {
    tables.push({
      title: 'Reliability', columns: ['', `Value (${interval})`], rows: other.filter(([, value]) => value),
      note: icc ? 'Correlations rise with the differences between patients, so a high one does not mean that the methods agree.'
        : `Two measurements by the same method in one subject differ by less than its repeatability coefficient in ${Math.round(spec.coverage * 100)}% of cases.`
    });
  }
  if (result.byGroup.length) {
    const series = resolveSeries(result.names, spec.groups, DEFAULT_STYLE);
    tables.push({
      title: 'By group', columns: ['', 'Pairs', `${mean}${suffix}`, 'Lower limit', 'Upper limit'],
      rows: result.byGroup.map((g) => [plainText(series.find((s) => s.name === g.name)?.label ?? g.name), formatCount(g.pairs), show(g.limits.bias), show(g.limits.lower), show(g.limits.upper)]),
      note: 'The figure shows the limits of all groups together.'
    });
  }
  return { tables, methods: methodsText(result, spec, format, a, b), legend: legendText(result, spec, format), alt: altText(result, spec, format, a, b, interval) };
}

function slopingTable(result: AgreementResult, spec: AgreementSpec, format: NumberFormat, show: (e: Estimate) => string, interval: string, title: string): StatTable {
  const curve = result.curve!;
  const [first, last] = [curve[0]!, curve.at(-1)!];
  const at = [first, curve[Math.round((curve.length - 1) / 2)]!, last];
  const ratio = spec.difference === 'ratio';
  const line = (key: 'bias' | 'lower' | 'upper') => {
    const [x0, x1] = ratio ? [Math.log(first.x), Math.log(last.x)] : [first.x, last.x];
    const [y0, y1] = ratio ? [Math.log(first[key].value), Math.log(last[key].value)] : [first[key].value, last[key].value];
    const slope = (y1 - y0) / (x1 - x0);
    return plainText(equation(y0 - slope * x0, slope, Math.max(result.decimals, 2), format));
  };
  const xDecimals = Math.max(0, Math.min(6, 2 - Math.floor(Math.log10(Math.abs(last.x) || 1))));
  return {
    title: 'Limits that change with the measurement',
    columns: [title, 'Lower limit', 'Mean', 'Upper limit'],
    rows: [...at.map((l) => [formatFixed(l.x, xDecimals, format), show(l.lower), show(l.bias), show(l.upper)]),
      [ratio ? 'Equation (x and result as logarithms)' : 'Equation', line('lower'), line('bias'), line('upper')]],
    note: `Values with their ${interval}. ${result.trend!.varying ? 'The scatter was allowed to change with the measurement.' : 'The scatter was taken to be the same everywhere.'}`
  };
}

function methodsText(result: AgreementResult, spec: AgreementSpec, format: NumberFormat, a: string, b: string): string {
  const share = Math.round(spec.coverage * 100);
  const level = Math.round(spec.level * 100);
  const z = multiple(spec, format);
  const out: string[] = [];
  const base = spec.against === 'mean' ? 'their mean' : plainText(spec.against === 'a' ? result.a : result.b);
  const what = { absolute: 'differences between them', percent: `differences between them as a percentage of ${base}`, ratio: 'ratio of one to the other' }[spec.difference];
  const log = spec.difference === 'ratio' ? ', worked out on the log scale and turned back' : '';
  out.push(`Agreement between ${a} and ${b} was assessed with the method of Bland and Altman, using the ${what}.`);
  if (result.method === 'percentile') {
    const known = Number.isFinite(result.limits!.lower.low) && Number.isFinite(result.limits!.upper.high);
    out.push(`The limits of agreement are the centiles between which ${share}% of the differences lie, ${known ? `with ${level}% confidence intervals from the order of the values` : 'without confidence intervals, for which there are too few values'}; the centre is the median.`);
  } else if (result.method === 'regression') {
    out.push(`The mean difference was modelled as a straight line on the size of the measurement${log}, and the ${share}% limits of agreement as that line ± ${z} standard deviations of the residuals${
      result.trend!.varying ? `, which were themselves modelled as a straight line on size (from the absolute residuals). Their ${level}% confidence intervals come from ${formatCount(LINE_REPLICATES)} bootstrap samples.`
        : `, with exact ${level}% confidence intervals (noncentral t distribution).`}`);
  } else if (result.repeats) {
    out.push(`Subjects were measured repeatedly, so the standard deviation includes the variation within and between subjects, with a ${
      result.repeats === 'varying' ? 'true value that changes between measurements' : 'true value that stays constant within a subject'} (Bland and Altman 2007). The ${share}% limits of agreement are the mean ± ${z} standard deviations${log}, with ${level}% confidence intervals by Zou’s method.`);
  } else {
    out.push(`The ${share}% limits of agreement are the mean ± ${z} standard deviations${log}, with ${spec.interval === 'exact' ? 'exact' : 'approximate'} ${level}% confidence intervals${
      spec.interval === 'exact' ? ' (Carkeet, from the noncentral t distribution)' : ' (Bland and Altman 1999)'}.`);
  }
  if (result.test) out.push(`The mean difference was tested with a paired t test${result.repeats ? ' on the subjects’ means' : ''}${spec.difference === 'ratio' ? ' of the logarithms' : ''}.`);
  if (result.normality) out.push(`Normality of the ${result.repeats ? 'subjects’ mean ' : ''}${result.method === 'regression' ? 'residuals' : spec.difference === 'ratio' ? 'log ratios' : 'differences'} was checked with the Shapiro–Wilk test, and a change with the size of the measurement by linear regression.`);
  if (result.icc) out.push('Intraclass correlations are for a single measurement, from a two-way model: ICC(2,1) for absolute agreement and ICC(3,1) for consistency. Lin’s concordance correlation has a z-transformed interval.');
  if (result.repeatability) out.push(`Repeatability coefficients are ${z} × √2 times the standard deviation within subjects.`);
  if (result.missing) out.push(`${formatCount(result.missing)} ${result.missing === 1 ? 'row' : 'rows'} with only one of the two measurements ${result.missing === 1 ? 'was' : 'were'} left out.`);
  return out.join(' ');
}

const countText = (result: AgreementResult): string => (result.repeats === 'constant' ? `${formatCount(result.subjects)} subjects, each measured several times and shown as one point`
  : result.repeats ? `${formatCount(result.pairs)} pairs of measurements in ${formatCount(result.subjects)} subjects` : `${formatCount(result.pairs)} pairs of measurements`);

function legendText(result: AgreementResult, spec: AgreementSpec, format: NumberFormat): string {
  const [a, b] = [plainText(result.a), plainText(result.b)];
  const out: string[] = [`Bland–Altman plot of ${a} and ${b}: ${countText(result)}.`];
  const share = Math.round(spec.coverage * 100);
  const middle = result.method === 'percentile' ? 'median difference' : spec.difference === 'ratio' ? 'mean ratio' : 'mean difference';
  const sds = result.method === 'percentile' ? `the centiles that hold ${share}% of the differences` : `mean ± ${multiple(spec, format)} SD`;
  out.push(`The solid line is the ${middle} and dashed lines are the ${share}% limits of agreement (${sds}).`);
  if (spec.bands && (result.curve || Number.isFinite(result.limits!.lower.low) || Number.isFinite(result.limits!.bias.low))) out.push(`Shaded bands are ${Math.round(spec.level * 100)}% confidence intervals.`);
  if (spec.zero) out.push(spec.difference === 'ratio' ? 'The thin grey line marks a ratio of 1.' : 'The thin grey line marks no difference.');
  if (spec.trend && !result.curve && result.trend) out.push('The shorter solid line is the regression of the difference on the size of the measurement.');
  if (result.acceptance) {
    out.push(`The area between the dash-dotted lines is the difference taken as acceptable beforehand, ${acceptText(result.acceptance.low, result, spec, format)} to ${acceptText(result.acceptance.high, result, spec, format)}.`);
  }
  const abbreviations = [result.method === 'percentile' ? '' : 'SD, standard deviation', spec.labelInterval ? 'CI, confidence interval' : ''].filter(Boolean).join('; ');
  if (abbreviations) out.push(`${abbreviations}.`);
  return out.join(' ');
}

function altText(result: AgreementResult, spec: AgreementSpec, format: NumberFormat, a: string, b: string, interval: string): string {
  const unit = result.unit && spec.difference === 'absolute' ? ` ${plainText(result.unit)}` : '';
  const say = (e: Estimate) => `${differenceText(e.value, result, spec, format)}${unit}`;
  const base = `Bland–Altman plot comparing ${a} and ${b}, ${countText(result)}.`;
  const verdict = result.acceptance ? ` ${VERDICT[result.acceptance.verdict]}` : '';
  if (result.limits) {
    const { bias, lower, upper } = result.limits;
    const around = Number.isNaN(bias.low) ? '' : ` (${interval} ${differenceText(bias.low, result, spec, format)} to ${differenceText(bias.high, result, spec, format)})`;
    return `${base} ${result.method === 'percentile' ? 'Median' : 'Mean'} ${spec.difference === 'ratio' ? 'ratio' : 'difference'} ${say(bias)}${around}, limits of agreement ${say(lower)} to ${say(upper)}.${verdict}`;
  }
  const [first, last] = [result.curve![0]!, result.curve!.at(-1)!];
  return `${base} The mean difference goes from ${say(first.bias)} at the lowest values to ${say(last.bias)} at the highest (${plainText(formatPLabel(result.trend!.line.pSlope, format))}); the limits of agreement from ${
    say(first.lower)} to ${say(first.upper)} and from ${say(last.lower)} to ${say(last.upper)}.${verdict}`;
}
