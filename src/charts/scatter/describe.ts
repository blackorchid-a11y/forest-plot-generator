import type { Description, LayoutContext, StatTable } from '@core/chart/contract';
import { formatCount, formatFixed, formatInterval, formatPLabel, formatPValue, formatSignificant, type NumberFormat } from '@core/format/numbers';
import { seriesStyle } from '@core/chart/series';
import type { Interval } from '@core/stats/summary';
import { plainText } from '@core/text/rich';
import type { PointSet, ScatterResult } from './compute';
import { comparisonOf, type Curve } from './fit';
import type { FitShape, ScatterSpec } from './spec';
import { coefficient, CORRELATION_NAMES, equation, SYMBOLS } from './text';

const FIT_METHOD: Record<FitShape, string> = {
  linear: 'Least-squares linear regression', quadratic: 'Least-squares quadratic regression', cubic: 'Least-squares cubic regression',
  loess: 'Local regression (LOESS)', deming: 'Deming regression', passing: 'Passing–Bablok regression'
};
const TERMS = ['Intercept', 'x', 'x²', 'x³'];

/** Four significant digits for a value, and as many decimals for its interval. */
function withInterval(value: number, interval: Interval, format: NumberFormat): string {
  const size = Math.max(Math.abs(value), (interval.high - interval.low) / 4 || 0);
  const decimals = size > 0 ? Math.min(8, Math.max(0, 2 - Math.floor(Math.log10(size)))) : 2;
  const range = Number.isFinite(interval.low) && Number.isFinite(interval.high) ? ` ${formatInterval(interval.low, interval.high, { decimals }, format)}` : '';
  return `${formatFixed(value, decimals, format)}${range}`;
}

export function scatterDescribe(result: ScatterResult, spec: ScatterSpec, ctx: Pick<LayoutContext, 'style'>): Description {
  const format = ctx.style.numbers;
  const percent = Math.round(spec.level * 100);
  const label = (set: PointSet) => (set.group === null ? 'All points' : seriesStyle(spec.groups, set.group).label || set.group);
  const sets = [...result.sets, ...(result.overall ? [result.overall] : [])];
  const xName = plainText(spec.x.title || result.names.x);
  const yName = plainText(spec.y.title || result.names.y);
  const tables: StatTable[] = [];
  const n = result.points.length;

  const correlated = sets.filter((s) => s.correlation);
  if (correlated.length) {
    const { method } = correlated[0]!.correlation!;
    tables.push({
      title: CORRELATION_NAMES[method], columns: ['', 'n', `${plainText(SYMBOLS[method])} (${percent}% CI)`, 'P'],
      rows: correlated.map((s) => {
        const c = s.correlation!;
        const interval = Number.isFinite(c.low) ? ` ${formatInterval(c.low, c.high, { decimals: 2 }, format)}` : '';
        return [label(s), formatCount(s.n), `${coefficient(c.r, format)}${interval}`, formatPValue(c.p, format)];
      }),
      note: method === 'pearson' ? 'Interval by Fisher’s z transformation.'
        : `P is ${correlated.every((s) => s.correlation!.exact) ? 'exact' : correlated.some((s) => s.correlation!.exact) ? 'exact for small groups without ties, otherwise approximate' : 'approximate'}. Interval by Fisher’s z transformation with the standard error of ${
          method === 'spearman' ? 'Bonett and Wright' : 'Fieller, Hartley and Pearson'}.`
    });
  }
  if (result.partial) {
    const { test, names } = result.partial;
    tables.push({
      title: 'Partial correlation', columns: ['Adjusted for', 'n', `r (${percent}% CI)`, 'P'],
      rows: [[names.join(', '), formatCount(test.n), `${coefficient(test.r, format)}${Number.isFinite(test.low) ? ` ${formatInterval(test.low, test.high, { decimals: 2 }, format)}` : ''}`, formatPValue(test.p, format)]]
    });
  }

  const fitted = sets.filter((s): s is PointSet & { curve: Curve } => s.curve !== null);
  const polynomial = fitted.filter((s) => s.curve.polynomial);
  if (polynomial.length) {
    tables.push({
      title: `${FIT_METHOD[polynomial[0]!.curve.shape]}${result.weighted ? ', weighted' : ''}`,
      columns: ['', 'Term', `Coefficient (${percent}% CI)`, 'SE', 'P'],
      rows: polynomial.flatMap((s) => s.curve.polynomial!.coefficients.map((c, i) => [
        i ? '' : label(s), TERMS[i]!.replace('x', result.logX ? '(log₁₀ x)' : 'x'), withInterval(c.value, c, format), formatSignificant(c.se, 3, format), formatPValue(c.p, format)
      ])),
      note: [result.logX && 'x', result.logY && 'y'].filter(Boolean).length ? `Fitted on the base-10 logarithm of ${[result.logX && 'x', result.logY && 'y'].filter(Boolean).join(' and ')}, as the axis is logarithmic.` : undefined
    });
    tables.push({
      title: 'Fit', columns: ['', 'Equation', 'R²', 'Adjusted R²', 'Residual SD', 'F (df)', 'P'],
      rows: polynomial.map((s) => {
        const p = s.curve.polynomial!;
        return [label(s), plainText(equation(s.curve, result, format)!).replaceAll('log10', 'log₁₀'), coefficient(p.r2, format), coefficient(p.adjustedR2, format), formatSignificant(p.sigma, 3, format),
          `${formatFixed(p.f, 2, format)} (${p.coefficients.length - 1}, ${p.df})`, formatPValue(p.p, format)];
      })
    });
  }
  const compared = fitted.filter((s) => comparisonOf(s.curve));
  if (compared.length) {
    tables.push({
      title: FIT_METHOD[compared[0]!.curve.shape], columns: ['', 'n', `Slope (${percent}% CI)`, `Intercept (${percent}% CI)`, ...(spec.fit === 'passing' ? ['P, linearity'] : [])],
      rows: compared.map((s) => {
        const line = comparisonOf(s.curve)!;
        return [label(s), formatCount(s.n), withInterval(line.slope, line.slopeCi, format), withInterval(line.intercept, line.interceptCi, format),
          ...(s.curve.passing ? [formatPValue(s.curve.passing.linearity.p, format)] : [])];
      }),
      note: `${spec.fit === 'passing' ? 'Linearity by the cusum test; a small P means a straight line does not fit.' : `Ratio of the error variances (y to x): ${formatSignificant(spec.errorRatio, 3, format)}. Intervals by the jackknife.`
      } The methods agree when the interval of the slope includes 1 and that of the intercept includes 0.`
    });
  }
  const smooth = fitted.filter((s) => s.curve.loess);
  if (smooth.length) {
    tables.push({
      title: 'LOESS', columns: ['', 'n', 'Span', 'Degree', 'Effective parameters', 'Residual SD'],
      rows: smooth.map((s) => {
        const l = s.curve.loess!;
        return [label(s), formatCount(s.n), formatFixed(l.span, 2, format), String(l.degree), formatFixed(l.parameters, 1, format), formatSignificant(l.sigma, 3, format)];
      })
    });
  }
  if (result.comparison) {
    const { slopes, levels } = result.comparison;
    const row = (name: string, t: typeof slopes) => [name, `${formatFixed(t.f, 2, format)} (${t.df1}, ${t.df2})`, formatPValue(t.p, format)];
    tables.push({
      title: 'Comparison of the lines', columns: ['', 'F (df)', 'P'], rows: [row('Slopes', slopes), row('Heights, if the slopes are equal', levels)],
      note: 'Analysis of covariance. The second test only makes sense when the slopes do not differ.'
    });
  }

  // ---------------------------------------------------------------- methods
  const methods: string[] = [];
  const logs = [result.logX && xName, result.logY && yName].filter((v): v is string => Boolean(v));
  const separate = result.sets.some((s) => s.group !== null) ? ', separately for each group' : '';
  if (spec.correlation !== 'none') methods.push(`The association between ${xName} and ${yName} was assessed with ${CORRELATION_NAMES[spec.correlation]}${separate}.`);
  if (result.partial) methods.push(`A partial correlation (Pearson) was adjusted for ${result.partial.names.join(', ')}.`);
  if (spec.fit !== 'none' && fitted.length) {
    methods.push(`${FIT_METHOD[spec.fit]}${spec.fit === 'loess' ? ` with a span of ${formatFixed(spec.span, 2, format)} and local ${spec.loessDegree === 2 ? 'quadratic' : 'linear'} curves` : ''}${
      spec.fit === 'deming' ? `, with a ratio of error variances of ${formatSignificant(spec.errorRatio, 3, format)} and jackknife confidence intervals,` : ''}${
      result.weighted ? `, weighted by ${result.names.size},` : ''} was used to ${
      spec.fit === 'deming' || spec.fit === 'passing' ? `compare ${yName} with ${xName}${separate}` : `fit ${separate ? 'a line for each group' : 'the line'}`}.`);
  }
  if (logs.length && (spec.correlation === 'pearson' || fitted.length)) methods.push(`${logs.join(' and ')} ${logs.length > 1 ? 'were' : 'was'} log-transformed before the analysis.`);
  if (result.comparison) methods.push('Slopes were compared between groups by analysis of covariance (interaction between group and x).');

  // ----------------------------------------------------------------- legend
  const legend = [`Scatter plot of ${yName} against ${xName} (n = ${formatCount(n)}).`];
  if (result.names.size) legend.push(`The area of each circle is proportional to ${result.names.size}.`);
  if (fitted.length) {
    legend.push(`The ${result.sets.length > 1 ? 'lines show' : 'line shows'} ${spec.fit === 'loess' ? 'the LOESS curve' : `the ${FIT_METHOD[spec.fit as FitShape].replace(/^Least-squares /, '').replace(/^L/, 'l')}`}${result.weighted ? `, weighted by ${result.names.size}` : ''}${result.sets.length > 1 ? ', one for each group' : ''}.`);
    const has = (key: 'confidence' | 'prediction') => fitted[0]!.curve.at(fitted[0]!.from, spec.level)[key] !== null;
    if ((spec.band === 'confidence' || spec.band === 'both') && has('confidence')) legend.push(`Shading shows the ${percent}% confidence band.`);
    if ((spec.band === 'prediction' || spec.band === 'both') && has('prediction')) legend.push(`Fine dashed lines enclose the ${percent}% prediction band, where a new observation is expected.`);
  }
  if (spec.identity) legend.push('The grey dashed line is the line of identity.');
  const c = result.sets.length === 1 ? result.sets[0]!.correlation : null;
  if (c && (spec.text.r || spec.text.p)) legend.push(`${plainText(SYMBOLS[c.method])}, ${CORRELATION_NAMES[c.method].replace('’s correlation', '’s correlation coefficient')}.`);

  // -------------------------------------------------------------------- alt
  const facts = result.sets.filter((s) => s.correlation).slice(0, 4).map((s) => {
    const { r, p, method } = s.correlation!;
    const strength = Math.abs(r) < 0.1 ? 'almost no' : `a ${Math.abs(r) < 0.3 ? 'weak' : Math.abs(r) < 0.6 ? 'moderate' : 'strong'} ${r > 0 ? 'positive' : 'negative'}`;
    return `${s.group === null ? 'There is' : `${label(s)}:`} ${strength} association (${plainText(SYMBOLS[method])} = ${coefficient(r, format)}, ${plainText(formatPLabel(p, format))}).`;
  });
  for (const s of result.sets.slice(0, 4)) {
    const line = s.curve && comparisonOf(s.curve);
    if (line) facts.push(`${s.group === null ? 'The' : `${label(s)}: the`} fitted line has a slope of ${formatSignificant(line.slope, 3, format)} and an intercept of ${formatSignificant(line.intercept, 3, format)}.`);
  }
  const alt = [`Scatter plot of ${yName} against ${xName} with ${formatCount(n)} ${n === 1 ? 'point' : 'points'}${result.groups.length > 1 ? ` in ${new Set(result.points.map((p) => p.group)).size} groups` : ''}.`, ...facts];
  return { tables, methods: methods.join(' '), legend: legend.join(' '), alt: alt.join(' ') };
}
