import type { Description, LayoutContext, StatTable } from '@core/chart/contract';
import { formatCount, formatFixed, formatInterval, formatPLabel, formatPValue, formatSignificant } from '@core/format/numbers';
import { measureLong, measureShort } from '@core/meta/studies';
import type { AsymmetryTest } from '@core/stats/bias';
import type { Pooled, PoolingMethod } from '@core/stats/meta';
import { plainText } from '@core/text/rich';
import type { FunnelResult, UsedTest } from './compute';
import type { FunnelSpec } from './spec';
import { estimateText, fillText, TEST_NAMES } from './text';

const MODEL: Record<PoolingMethod, string> = {
  reml: 'random-effects model (REML)', dl: 'random-effects model (DerSimonian–Laird)', pm: 'random-effects model (Paule–Mandel)',
  fixed: 'common-effect model (inverse variance)', mh: 'common-effect model (Mantel–Haenszel)', peto: 'common-effect model (Peto)'
};

const TEST_METHOD: Record<UsedTest, string> = {
  egger: 'Egger’s test (linear regression of the effect on its standard error, weighted by the inverse of the variance)',
  mixed: 'Egger’s test in a random-effects meta-regression on the standard error',
  begg: 'the rank correlation test of Begg and Mazumdar (Kendall’s τ between the standardised effect and its variance)',
  harbord: 'Harbord’s test (regression of the efficient score of the log odds ratio on the square root of its variance)',
  peters: 'Peters’ test (regression of the log odds ratio on the inverse of the sample size, weighted by the numbers of events and non-events)'
};

const lower = (value: string): string => (/^[A-Z][a-z]/.test(value) ? value[0]!.toLowerCase() + value.slice(1) : value);

export function funnelDescribe(result: FunnelResult, spec: FunnelSpec, ctx: Pick<LayoutContext, 'style'>): Description {
  const format = ctx.style.numbers;
  const percent = Math.round(spec.level * 100);
  const { studies, pooled, test, fill, pet, peese } = result;
  const k = studies.length;
  const long = plainText(measureLong(spec));
  const short = plainText(measureShort(spec));
  const scale = result.ratio ? `log ${short}` : lower(long);
  const estimate = (x: { y: number; low: number; high: number }) => estimateText(result, x, format);
  const asLimit = (t: AsymmetryTest) => estimate({ y: t.limit, low: t.limitLow, high: t.limitHigh });
  const tables: StatTable[] = [];

  if (pooled) {
    const row = (name: string, count: string, p: Pooled) => {
      const h = p.heterogeneity;
      return [name, estimate(p), formatPValue(p.p, format), count, h ? `${formatFixed(h.i2 * 100, 1, format)}%` : '', h ? (h.tau2 ? formatSignificant(h.tau2, 3, format) : '0') : ''];
    };
    tables.push({
      title: 'Pooled estimate', columns: ['', `${short} (${percent}% CI)`, 'P', 'Studies', 'I²', 'τ²'],
      rows: [row('All studies', String(k), pooled), ...(fill ? [row('With trim-and-fill', `${k} + ${fill.k0}`, fill.adjusted)] : [])],
      note: `${MODEL[pooled.method][0]!.toUpperCase()}${MODEL[pooled.method].slice(1)}${pooled.hartungKnapp ? ', with the Hartung–Knapp adjustment' : ''}.`
        + (fill ? ` Trim-and-fill (${fill.side} side, estimator ${spec.estimator}): ${fillText(result)} (standard error ${formatFixed(fill.se, 1, format)}).${
          result.method === 'mh' ? ' Filled-in studies have no counts, so this estimate uses inverse-variance weights.' : ''}` : '')
    });
  }
  if (test?.kind === 'regression') {
    const t = test.result;
    tables.push({
      title: 'Test for asymmetry',
      columns: ['', `Slope (${percent}% CI)`, 'SE', Number.isFinite(t.df) ? 't' : 'z', ...(Number.isFinite(t.df) ? ['df'] : []), 'P'],
      rows: [[TEST_NAMES[test.key], `${formatFixed(t.bias, 2, format)} ${formatInterval(t.low, t.high, { decimals: 2 }, format)}`, formatFixed(t.se, 2, format),
        formatFixed(t.statistic, 2, format), ...(Number.isFinite(t.df) ? [String(t.df)] : []), formatPValue(t.p, format)]],
      note: test.key === 'peters' ? 'Slope per 1/N; 0 when small and large studies agree.' : 'Slope per unit of standard error; 0 when small and large studies agree.'
    });
  } else if (test) {
    tables.push({
      title: 'Test for asymmetry', columns: ['', 'Kendall’s τ', 'P'],
      rows: [[TEST_NAMES[test.key], formatFixed(test.tau, 2, format), formatPValue(test.p, format)]],
      note: `P is ${k < 50 ? 'exact unless effects or variances are tied' : 'from the normal approximation'}.`
    });
  }
  if (pet && peese) {
    const better = pet.limitP < 0.05 ? 'PEESE' : 'PET';
    tables.push({
      title: 'Estimate for a study of unlimited size', columns: ['', `${short} (${percent}% CI)`, 'P'],
      rows: [['PET', asLimit(pet), formatPValue(pet.limitP, format)], ['PEESE', asLimit(peese), formatPValue(peese.limitP, format)]],
      note: `By regression on the standard error (PET) or variance (PEESE). By the usual rule ${better} is the one to report here, because PET ${
        better === 'PEESE' ? 'differs' : 'does not differ'} from no effect (P ${better === 'PEESE' ? '<' : '≥'} 0.05).`
    });
  }
  const withN = studies.some((s) => s.n !== null);
  const withGroups = result.groups.length > 1;
  tables.push({
    title: 'Studies',
    columns: ['Study', short, `SE${result.ratio ? ` of ${scale}` : ''}`, ...(withN ? ['N'] : []), ...(withGroups ? ['Group'] : []), 'Outside the funnel'],
    rows: studies.map((s) => [s.label, formatFixed(s.x, result.decimals, format), formatSignificant(s.se, 3, format), ...(withN ? [s.n === null ? '' : formatCount(s.n)] : []),
      ...(withGroups ? [s.group] : []), s.outside ? 'Yes' : 'No'])
  });

  // ---------------------------------------------------------------- methods
  const methods: string[] = [];
  const against = spec.yShows === 'n' ? 'number of participants' : spec.yShows === 'precision' ? 'precision (the inverse of its standard error)' : 'standard error';
  methods.push(`Small-study effects, including possible publication bias, were examined with a funnel plot of the ${lower(long)} against its ${against}.`.replace('its number', 'the number'));
  if (pooled) methods.push(`Studies were pooled with a ${MODEL[pooled.method]}${pooled.hartungKnapp ? ' and Hartung–Knapp confidence intervals' : ''}.`);
  if (test) methods.push(`Asymmetry was tested with ${TEST_METHOD[test.key]}.`);
  if (fill) {
    methods.push(`The trim-and-fill method (estimator ${spec.estimator}, ${spec.side === 'auto' ? 'side chosen from the slope of the regression test' : `missing studies assumed on the ${fill.side}`}) was used to estimate the number of missing studies and an adjusted pooled estimate.`);
  }
  if (pet) methods.push('The effect expected in a study of unlimited size was estimated by regression on the standard error (PET) and on the variance (PEESE).');

  // ----------------------------------------------------------------- legend
  const withLimits = spec.limits && spec.yShows !== 'n';
  const withContours = spec.contours && spec.yShows !== 'n';
  const middle = fill?.k0 ? 'adjusted' : 'pooled';
  const legend = [`Funnel plot of ${k} ${k === 1 ? 'study' : 'studies'}: ${lower(long)} against ${against.replace(/ its /, ' the ')}.`, `Each ${withGroups ? 'marker' : 'filled circle'} is a study.`];
  if (fill?.k0) legend.push(`Open ${withGroups ? 'markers' : 'circles'} are studies filled in by the trim-and-fill method.`);
  if (spec.pooledLine) legend.push(fill?.k0 ? 'The solid line marks the pooled estimate and the dashed vertical line the estimate adjusted by trim-and-fill.' : 'The solid line marks the pooled estimate.');
  if (spec.showNull) legend.push('The grey line marks no effect.');
  if (withLimits) {
    legend.push(`The dashed lines enclose the region in which ${percent}% of studies would lie around the ${middle} estimate if ${
      result.extra ? 'studies differed only by chance and by the estimated variance between them' : 'they differed only by chance (pseudo-confidence limits)'}.`);
  }
  if (withContours) legend.push('Shading shows the statistical significance that a study at that point has by itself.');
  if (spec.showTest && test) legend.push(`${plainText(formatPLabel(test.kind === 'rank' ? test.p : test.result.p, format))} by ${TEST_NAMES[test.key]} for asymmetry.`);
  const terms = [...(short !== long && spec.measure !== 'BETA' && !spec.measureLabel ? [`${short}, ${lower(long)}`] : []), ...(spec.showEstimate ? ['CI, confidence interval'] : []),
    ...(spec.yShows === 'precision' ? ['SE, standard error'] : [])].sort((a, b) => a.localeCompare(b));
  if (terms.length && (result.ratio || spec.showEstimate || spec.yShows === 'precision')) legend.push(`${terms.join('; ')}.`);

  // -------------------------------------------------------------------- alt
  const outside = studies.filter((s) => s.outside).length;
  let alt = `Funnel plot of ${k} ${k === 1 ? 'study' : 'studies'}.`;
  if (pooled) alt += ` Pooled ${short} ${estimate(pooled)}.`;
  if (withLimits) alt += ` ${outside === 0 ? 'No study lies' : outside === 1 ? 'One study lies' : `${outside} studies lie`} outside the ${percent}% limits.`;
  if (test) alt += ` ${TEST_NAMES[test.key]} for asymmetry: ${plainText(formatPLabel(test.kind === 'rank' ? test.p : test.result.p, format))}.`;
  if (fill) alt += ` With trim-and-fill, ${fillText(result)}${fill.k0 ? `, giving ${short} ${estimate(fill.adjusted)}` : ''}.`;
  return { tables, methods: methods.join(' '), legend: legend.join(' '), alt };
}
