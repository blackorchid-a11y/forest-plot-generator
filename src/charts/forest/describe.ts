import type { Description, LayoutContext, StatTable } from '@core/chart/contract';
import {
  formatCount, formatEstimate, formatFixed, formatInterval, formatPLabel, formatPValue, formatSignificant, type NumberFormat
} from '@core/format/numbers';
import { plainText } from '@core/text/rich';
import type { ForestResult, ForestRow, Interval, PooledRow } from './compute';
import { overallLabel } from './layout';
import { type ForestSpec, measureLong, measureShort } from './spec';

const METHOD_TEXT: Record<ForestResult['method'], string> = {
  reml: 'a random-effects model (inverse-variance weights, restricted maximum likelihood estimate of τ²)',
  dl: 'a random-effects model (inverse-variance weights, DerSimonian–Laird estimate of τ²)',
  pm: 'a random-effects model (inverse-variance weights, Paule–Mandel estimate of τ²)',
  fixed: 'a common-effect model (inverse-variance weights)',
  mh: 'a common-effect model (Mantel–Haenszel method)',
  peto: 'a common-effect model (Peto method)'
};

const MODEL_NAME: Record<ForestResult['method'], string> = {
  reml: 'Random effects (REML)', dl: 'Random effects (DerSimonian–Laird)', pm: 'Random effects (Paule–Mandel)',
  fixed: 'Common effect (inverse variance)', mh: 'Common effect (Mantel–Haenszel)', peto: 'Common effect (Peto)'
};

const lower = (value: string): string => (/^[A-Z][a-z]/.test(value) ? value[0]!.toLowerCase() + value.slice(1) : value);

export function forestDescribe(result: ForestResult, spec: ForestSpec, ctx: Pick<LayoutContext, 'style'>): Description {
  const format: NumberFormat = ctx.style.numbers;
  const percent = Math.round(spec.level * 100);
  const { decimals } = result;
  const estimate = (i: Interval) => formatEstimate(i.value, i.low, i.high, { decimals }, format);
  const interval = (low: number, high: number) => formatInterval(low, high, { decimals }, format);
  const long = plainText(measureLong(spec));
  const short = plainText(measureShort(spec));
  const pooling = spec.analysis !== 'none';
  const rows = result.sections.flatMap((s) => s.rows);
  const drawn = rows.filter((r) => r.interval);
  const tables: StatTable[] = [];

  // ----------------------------------------------------------------- pooled
  const summaries: [string, PooledRow][] = [
    ...result.sections.filter((s) => s.pooled).map((s): [string, PooledRow] => [s.name, s.pooled!]),
    ...(result.overall ? [[plainText(overallLabel(spec, result)), result.overall] as [string, PooledRow]] : [])
  ];
  if (summaries.length) {
    tables.push({
      title: 'Pooled estimates',
      columns: ['', `${short} (${percent}% CI)`, 'P', 'Studies', ...(summaries.some(([, s]) => s.n !== null) ? ['Participants'] : []),
        ...(summaries.some(([, s]) => s.prediction) ? ['Prediction interval'] : []), summaries.some(([, s]) => s.pooled.hartungKnapp) ? 't' : 'z'],
      rows: summaries.map(([name, s]) => [
        name, estimate(s.interval), formatPValue(s.pooled.p, format), String(s.pooled.k),
        ...(summaries.some(([, x]) => x.n !== null) ? [s.n === null ? '' : formatCount(s.n)] : []),
        ...(summaries.some(([, x]) => x.prediction) ? [s.prediction ? interval(s.prediction.low, s.prediction.high) : ''] : []),
        formatFixed(s.pooled.statistic, 2, format)
      ]),
      note: MODEL_NAME[result.method] + (summaries.some(([, s]) => s.pooled.hartungKnapp) ? ', with the Hartung–Knapp adjustment.' : '.')
    });
    const mixed = summaries.filter(([, s]) => s.pooled.heterogeneity);
    if (mixed.length) {
      tables.push({
        title: 'Heterogeneity',
        columns: ['', `I² (${percent}% CI)`, 'P', 'Q', 'df', `τ² (${percent}% CI)`, 'τ'],
        rows: mixed.map(([name, s]) => {
          const h = s.pooled.heterogeneity!;
          const pc = (x: number) => formatFixed(x * 100, 1, format);
          const t = (x: number) => (x === 0 ? '0' : formatSignificant(x, 3, format));
          return [
            name, `${pc(h.i2)}% (${pc(h.i2Low)} to ${pc(h.i2High)})`, formatPValue(h.p, format), formatFixed(h.q, 2, format), String(h.df),
            `${t(h.tau2)} (${t(h.tau2Low)} to ${t(h.tau2High)})`, t(Math.sqrt(h.tau2))
          ];
        }),
        note: 'I² = (Q − df)/Q. The interval of τ² is by the Q-profile method, and that of I² follows from it.'
      });
    }
  }
  if (result.subgroupTest) {
    const { q, df, p } = result.subgroupTest;
    tables.push({
      title: 'Difference between subgroups', columns: ['χ²', 'df', 'P'],
      rows: [[formatFixed(q, 2, format), String(df), formatPValue(p, format)]]
    });
  }
  const interactions = result.sections.filter((s) => s.interaction);
  if (interactions.length) {
    tables.push({
      title: 'Interaction tests', columns: ['Subgroup', 'χ²', 'df', 'P'],
      rows: interactions.map((s) => [
        s.name, s.interaction!.test ? formatFixed(s.interaction!.test.q, 2, format) : '',
        s.interaction!.test ? String(s.interaction!.test.df) : '', formatPValue(s.interaction!.p, format)
      ]),
      note: interactions.some((s) => s.interaction!.test)
        ? 'Calculated from the estimates in each section, treated as independent. A model with an interaction term is preferable when you have the original data.'
        : undefined
    });
  }

  // --------------------------------------------------------------- each row
  const withP = drawn.some((r) => r.p !== null);
  const weights = pooling && spec.analysis === 'pool';
  const named = result.sections.some((s) => s.name);
  tables.push({
    title: spec.analysis === 'leaveOneOut' ? 'Pooled estimate leaving out each study'
      : spec.analysis === 'cumulative' ? 'Pooled estimate after adding each study' : 'Rows',
    columns: ['Name', `${short} (${percent}% CI)`, ...(withP ? ['P'] : []), ...(weights ? ['Weight (%)'] : []), ...(named ? ['Section'] : [])],
    rows: result.sections.flatMap((s) => s.rows.map((r: ForestRow) => [
      r.label, r.interval ? estimate(r.interval) : r.reference ? 'Reference' : 'Not estimable',
      ...(withP ? [r.p === null ? '' : r.pBound ? `${r.pBound}${formatSignificant(r.p, 2, format)}` : formatPValue(r.p, format)] : []),
      ...(weights ? [r.weight === null || r.summary ? '' : formatFixed(r.weight, 2, format)] : []),
      ...(named ? [s.name] : [])
    ])),
    note: spec.input === 'estimates' && withP ? 'P values you left blank were calculated from the interval.' : undefined
  });

  // ---------------------------------------------------------------- methods
  const methods: string[] = [];
  if (spec.input === 'counts') {
    methods.push(`${long}s with ${percent}% confidence intervals were calculated from the number of events and participants in each group.`);
    const none = rows.filter((r) => r.counts && !r.effect).length;
    if (rows.some((r) => r.counts && r.effect && [r.counts.e1, r.counts.e2, r.counts.n1 - r.counts.e1, r.counts.n2 - r.counts.e2].includes(0)) && spec.measure !== 'PETO') {
      methods.push(`A continuity correction of 0.5 was applied to ${pooling && result.method === 'mh' ? 'the estimates of single studies with an empty cell; pooling used the original numbers' : 'studies with an empty cell'}.`);
    }
    if (none) methods.push(`${none} ${none === 1 ? 'study' : 'studies'} without events, or with events in everybody, ${none === 1 ? 'gives' : 'give'} no estimate and ${none === 1 ? 'was' : 'were'} not pooled.`);
  } else if (spec.input === 'means') {
    methods.push(spec.measure === 'SMD'
      ? `Standardised mean differences (Hedges’ g) with ${percent}% confidence intervals were calculated from the mean, standard deviation and sample size of each group.`
      : `Mean differences with ${percent}% confidence intervals were calculated from the mean, standard deviation and sample size of each group.`);
  }
  if (spec.input === 'estimates' && spec.typedLevel !== spec.level) {
    methods.push(`The published ${Math.round(spec.typedLevel * 100)}% confidence intervals were converted to ${percent}%, assuming a normal distribution${result.ratio ? ' on the log scale' : ''}.`);
  }
  if (pooling && result.overall) {
    methods.push(`Study estimates were pooled with ${METHOD_TEXT[result.method]}${result.overall.pooled.hartungKnapp ? ' and Hartung–Knapp confidence intervals' : ''}.`);
    methods.push('Heterogeneity was assessed with Cochran’s Q and quantified with I², calculated as (Q − df)/Q, and τ².');
    if (result.overall.prediction) methods.push(`A ${percent}% prediction interval shows the range in which the effect of a new, similar study is expected to lie (t distribution with ${result.overall.pooled.k - (result.overall.pooled.hartungKnapp ? 1 : 2)} degrees of freedom).`);
    if (result.subgroupTest) methods.push('Subgroups were compared with a χ² test for the difference between their pooled estimates.');
    if (spec.analysis === 'leaveOneOut') methods.push('In a leave-one-out analysis the pooled estimate was recalculated omitting one study at a time.');
    if (spec.analysis === 'cumulative') methods.push('In a cumulative analysis studies were added one at a time in the order shown.');
  } else if (interactions.some((s) => s.interaction!.test)) {
    methods.push('Interaction was tested by comparing the estimates within each subgroup with a χ² test.');
  }

  // ----------------------------------------------------------------- legend
  const marker = spec.marker === 'square' ? 'Squares' : spec.marker === 'circle' ? 'Circles' : 'Diamonds';
  const legend: string[] = [];
  legend.push(`Forest plot of ${lower(long)}s.`.replace(/ss\.$/, 's.').replace(/ors\.$/, 'ors.'));
  legend.push(`${marker} show the ${spec.analysis === 'leaveOneOut' ? 'pooled estimate without the study named'
    : spec.analysis === 'cumulative' ? 'pooled estimate up to and including the study named' : 'estimate'} and horizontal lines its ${percent}% confidence interval${
    spec.sizeMode === 'weight' && spec.analysis !== 'leaveOneOut' && spec.analysis !== 'cumulative'
      ? `; the area of each ${marker.toLowerCase().slice(0, -1)} is proportional to ${pooling ? 'the weight of the study' : 'its precision'}` : ''}.`);
  if (summaries.length || rows.some((r) => r.summary)) {
    legend.push(`${spec.marker === 'diamond' ? 'Wide diamonds' : 'Diamonds'} show ${summaries.length ? 'pooled' : 'summary'} estimates.`);
  }
  if (result.overall?.prediction) legend.push('The solid bar is the prediction interval.');
  if (spec.showNull) legend.push('The vertical line marks no effect.');
  if (spec.pooledLine && result.overall) legend.push('The dashed line marks the overall estimate.');
  const abbreviations = [
    'CI, confidence interval', ...(short !== long && spec.measure !== 'BETA' && !spec.measureLabel ? [`${short}, ${lower(long)}`] : []),
    ...(spec.input === 'means' ? ['SD, standard deviation'] : [])
  ].sort((a, b) => a.localeCompare(b));
  legend.push(`${abbreviations.join('; ')}.`);

  // -------------------------------------------------------------------- alt
  let alt = `Forest plot with ${drawn.length} ${pooling ? (drawn.length === 1 ? 'study' : 'studies') : (drawn.length === 1 ? 'estimate' : 'estimates')} of ${lower(long)}.`;
  if (result.overall) {
    alt += ` Pooled ${short} ${estimate(result.overall.interval)}, ${plainText(formatPLabel(result.overall.pooled.p, format))}.`;
  } else {
    const above = drawn.filter((r) => r.interval!.low > result.nullValue).length;
    const below = drawn.filter((r) => r.interval!.high < result.nullValue).length;
    alt += ` ${above} ${above === 1 ? 'interval lies' : 'intervals lie'} entirely above ${result.nullValue} and ${below} entirely below.`;
  }
  return { tables, methods: methods.join(' '), legend: legend.join(' '), alt };
}
