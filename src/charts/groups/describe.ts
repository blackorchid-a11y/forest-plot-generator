import type { Description, LayoutContext, StatTable } from '@core/chart/contract';
import {
  formatCount, formatEstimate, formatFixed, formatInterval, formatPLabel, formatPValue, type NumberFormat
} from '@core/format/numbers';
import { plainText } from '@core/text/rich';
import type { Comparison } from './analysis';
import type { CellResult, GroupsResult } from './compute';
import { type Looks, looksOf, valueTitle } from './layout';
import { groupsMethods } from './methods';
import type { Centre, GroupsSpec } from './spec';
import { bracketed, lettered, limitText, lower, METHOD_NAMES, methodName, OVERALL_NAMES, starKey, termName } from './wording';

const CENTRE_TEXT: Record<Centre, string> = {
  meanSd: 'mean and standard deviation', meanSem: 'mean and standard error', meanCi: 'mean and # confidence interval', mean: 'mean',
  medianIqr: 'median and interquartile range', medianRange: 'median and range', median: 'median', none: ''
};

export function groupsDescribe(result: GroupsResult, spec: GroupsSpec, ctx: Pick<LayoutContext, 'style'>): Description {
  const format = ctx.style.numbers;
  const looks = looksOf(result, spec, ctx);
  const drawn = result.cells.filter((c) => c.n > 0 || c.typed);
  return {
    tables: [groupTable(result, spec, looks, format), ...testTables(result, spec, looks, format), ...checkTables(result, spec, looks, format)],
    methods: groupsMethods(result, spec, controlName(result, spec, looks), format),
    legend: legendText(result, spec, drawn, looks, format),
    alt: altText(result, spec, looks, format)
  };
}

/** The group that the others are compared with. */
export function controlName(result: GroupsResult, spec: GroupsSpec, looks: Looks): string {
  const names = result.clustered && spec.within === 'subgroups' ? looks.subgroups : looks.groups;
  return plainText((names.find((s) => s.name === spec.control) ?? names[0])?.label ?? '');
}

/** "Low dose, Men" for a cell, by the names shown in the figure. */
export function cellName(index: number, result: GroupsResult, looks: Looks): string {
  const width = result.subgroups.length;
  return [looks.groups[Math.floor(index / width)]?.label, looks.subgroups[index % width]?.label].filter(Boolean).map((v) => plainText(v!)).join(', ');
}

/** "Men vs Women in Low dose": the second group first, as differences are second minus first. */
export function comparisonName({ a, b }: Pick<Comparison, 'a' | 'b'>, result: GroupsResult, looks: Looks): string {
  const width = result.subgroups.length;
  const group = (i: number) => plainText(looks.groups[Math.floor(i / width)]?.label ?? '');
  const subgroup = (i: number) => plainText(looks.subgroups[i % width]?.label ?? '');
  if (width === 1) return `${group(b)} vs ${group(a)}`;
  if (group(a) === group(b)) return `${group(a)}: ${subgroup(b)} vs ${subgroup(a)}`;
  if (subgroup(a) === subgroup(b)) return `${subgroup(a)}: ${group(b)} vs ${group(a)}`;
  return `${cellName(b, result, looks)} vs ${cellName(a, result, looks)}`;
}

function groupTable(result: GroupsResult, spec: GroupsSpec, looks: Looks, format: NumberFormat): StatTable {
  const decimals = result.valueDecimals;
  const percent = Math.round(spec.level * 100);
  const f = (v: number | undefined | null) => (v === undefined || v === null || Number.isNaN(v) ? '' : formatFixed(v, decimals, format));
  const raw = spec.input !== 'summary';
  const join = (low: number, high: number) => formatInterval(low, high, { decimals, brackets: 'none' }, format);
  const width = result.subgroups.length;
  return {
    title: 'Groups',
    columns: [
      result.factors.groups, ...(result.clustered ? [result.factors.subgroups] : []), 'n', 'Mean', 'SD', 'SEM', `${percent}% CI of the mean`,
      ...(raw ? ['Median', 'Quartiles', 'Range'] : []), ...(result.geometric ? [`Geometric mean (${percent}% CI)`, 'Geometric SD'] : [])
    ],
    rows: result.cells.map((c, i) => [
      plainText(looks.groups[Math.floor(i / width)]?.label ?? ''), ...(result.clustered ? [plainText(looks.subgroups[i % width]?.label ?? '')] : []),
      Number.isNaN(c.n) ? '' : formatCount(c.n), f(c.moments?.mean), f(c.moments?.sd),
      c.moments && c.n > 1 && c.moments.sd >= 0 ? formatFixed(c.moments.sd / Math.sqrt(c.n), Math.min(6, decimals + 1), format) : '',
      c.interval ? join(c.interval.low, c.interval.high) : '',
      ...(raw ? (c.five ? [f(c.five[2]), join(c.five[1], c.five[3]), join(c.five[0], c.five[4])] : ['', '', '']) : []),
      ...(result.geometric ? (c.geometric ? [
        c.n > 1 ? formatEstimate(c.geometric.mean, c.geometric.low, c.geometric.high, { decimals }, format) : f(c.geometric.mean),
        c.n > 1 ? formatFixed(c.geometric.sd, 2, format) : ''
      ] : ['', '']) : [])
    ]),
    note: spec.input === 'summary' && spec.spread !== 'sd' ? 'SDs were calculated from what you typed.' : undefined
  };
}

function testTables(result: GroupsResult, spec: GroupsSpec, looks: Looks, format: NumberFormat): StatTable[] {
  const { overall, method, comparisons, adjust } = result.analysis;
  const percent = Math.round(spec.level * 100);
  const tables: StatTable[] = [];
  const df = (v: number) => formatFixed(v, Math.abs(v - Math.round(v)) < 1e-9 ? 0 : 2, format);
  if (overall) {
    const ranks = overall.terms[0]!.df2 === null;
    const epsilon = overall.terms.some((t) => t.epsilon);
    const effect = overall.terms.some((t) => t.effect !== null);
    tables.push({
      title: plainText(OVERALL_NAMES[overall.id]),
      columns: ['', ranks ? 'χ²' : 'F', 'df', 'P', ...(effect ? [overall.id === 'kruskal' ? 'ε²' : ranks ? 'Kendall’s W' : overall.terms.length > 1 ? 'Partial η²' : 'η²'] : []),
        ...(epsilon ? ['ε, Greenhouse–Geisser', 'ε, Huynh–Feldt', 'Mauchly’s test, P'] : [])],
      rows: overall.terms.map((t) => [
        termName(t.term, result), formatFixed(t.statistic, 2, format), t.df2 === null ? df(t.df1) : `${df(t.df1)} and ${df(t.df2)}`, formatPValue(t.p, format),
        ...(effect ? [t.effect === null ? '' : formatFixed(t.effect, 3, format)] : []),
        ...(epsilon ? (t.epsilon ? [formatFixed(t.epsilon.gg, 3, format), formatFixed(t.epsilon.hf, 3, format), t.epsilon.mauchly === null ? '' : formatPValue(t.epsilon.mauchly, format)] : ['', '', '']) : [])
      ])
    });
  }
  if (method && comparisons.length) {
    const ratio = result.geometric;
    const estimates = comparisons.some((c) => c.difference !== null);
    const decimals = ratio ? 2 : result.valueDecimals;
    const statistic = method === 'mannWhitney' ? 'U' : method === 'signedRank' ? 'V' : method === 'tukey' || method === 'gamesHowell' || method === 'nemenyi' ? 'q'
      : method === 'dunn' ? 'z' : 't';
    const ranked = method === 'mannWhitney' || method === 'signedRank';
    const effects = comparisons.some((c) => c.effect);
    const name = ranked ? (ratio ? 'Median ratio' : 'Median difference') : ratio ? 'Ratio of geometric means' : 'Difference';
    const side = (v: number | null) => (v === null ? '' : formatFixed(v, decimals, format));
    tables.push({
      title: comparisons.length > 1 ? 'Comparisons' : plainText(METHOD_NAMES[method]),
      columns: ['', ...(estimates ? [`${name} (${percent}% CI)`] : []), statistic, ...(comparisons.some((c) => c.df !== null) ? ['df'] : []),
        adjust === 'none' ? 'P' : 'Adjusted P', ...(effects ? [ranked ? 'Rank-biserial r' : method === 'pairedT' ? 'Cohen’s d of the changes' : 'Hedges’ g'] : []),
        ...(comparisons.some((c) => c.pairs !== null) ? ['Pairs'] : [])],
      rows: comparisons.map((c) => [
        comparisonName(c, result, looks),
        ...(estimates ? [c.difference === null ? '' : c.low === null || c.high === null ? side(c.difference) : formatEstimate(c.difference, c.low, c.high, { decimals }, format)] : []),
        formatFixed(c.statistic, ranked && Number.isInteger(c.statistic) ? 0 : 2, format), ...(comparisons.some((x) => x.df !== null) ? [c.df === null ? '' : df(c.df)] : []),
        formatPValue(c.p, format),
        ...(effects ? [!c.effect ? '' : c.effect.low === null || c.effect.high === null ? formatFixed(c.effect.value, 2, format)
          : formatEstimate(c.effect.value, c.effect.low, c.effect.high, { decimals: 2 }, format)] : []),
        ...(comparisons.some((x) => x.pairs !== null) ? [c.pairs === null ? '' : String(c.pairs)] : [])
      ]),
      note: [
        comparisons.length > 1 ? `${plainText(methodName(result.analysis))}.` : '',
        estimates ? (ratio ? 'Each ratio is the first group named divided by the second.' : 'Each difference is the first group named minus the second.') : '',
        estimates && adjust === 'holm' ? 'P values are adjusted by Holm’s method; the intervals are not.' : ''
      ].filter(Boolean).join(' ')
    });
  }
  return tables;
}

function checkTables(result: GroupsResult, spec: GroupsSpec, looks: Looks, format: NumberFormat): StatTable[] {
  const { spread, paired, comparisons } = result.analysis;
  // Paired tests rest on the changes and not on the values.
  const known = paired ? comparisons.map((c) => ({ name: `Change, ${comparisonName(c, result, looks)}`, test: c.normality }))
    : result.cells.map((c, i) => ({ name: cellName(i, result, looks), test: c.normality }));
  const rows = known.filter((k) => k.test).map(({ name, test }) => [name, 'Normal distribution', `W = ${formatFixed(test!.w, 3, format)}`, formatPValue(test!.p, format)]);
  if (!rows.length) return [];
  if (spread) rows.push(['All groups', 'Equal spread', `F = ${formatFixed(spread.f, 2, format)}`, formatPValue(spread.p, format)]);
  return [{
    title: 'Checks', columns: ['', 'Question', 'Statistic', 'P'], rows,
    note: `Shapiro–Wilk test${spec.y.scale === 'log' && result.geometric ? ' of the logarithms' : ''}${spread ? ' and Brown–Forsythe test' : ''
    }. A small P value speaks against the assumption. In large groups harmless deviations give small P values, and in small groups serious ones can be missed, so look at the data as well.`
  }];
}

function legendText(result: GroupsResult, spec: GroupsSpec, drawn: readonly CellResult[], looks: Looks, format: NumberFormat): string {
  const { display, centre } = result;
  const percent = Math.round(spec.level * 100);
  const title = plainText(valueTitle(result, spec)).trim();
  const by = `${result.groups.length > 1 ? ` by ${lower(result.factors.groups)}` : ''}${result.clustered ? ` and ${lower(result.factors.subgroups)}` : ''}`;
  const out = [`${title ? title[0]!.toUpperCase() + title.slice(1) : 'Values'}${by}.`];
  const middle = CENTRE_TEXT[centre].replace('#', `${percent}%`).replace('mean', result.geometric && centre.startsWith('mean') ? 'geometric mean' : 'mean');
  const bars = result.cells.some((c) => c.shown?.low !== null && c.shown);
  if (display === 'bar' || display === 'mean') out.push(`${display === 'bar' ? 'Bars' : 'Markers'}${bars && middle.includes(' and ') ? ' and error bars' : ''} show the ${middle}.`);
  if (display === 'box') {
    out.push(`Boxes show the median and quartiles, and whiskers ${{
      tukey: 'the most extreme values within 1.5 times the interquartile range of the box', range: 'the smallest and largest value', p5: 'the 5th and 95th percentiles'
    }[spec.whiskers]}.${spec.outliers && !spec.points && drawn.some((c) => c.box?.outliers.length) ? ' Open circles are values beyond the whiskers.' : ''}`);
  }
  if (display === 'violin') {
    out.push(`Violins show the distribution of the values (kernel density estimate).${spec.inner === 'box' ? ' White dots mark the median, thick bars the interquartile range and thin lines the most extreme values within 1.5 times that range.'
      : spec.inner === 'quartiles' ? ' Solid lines mark the median and dashed lines the quartiles.' : ''}`);
  }
  if ((display === 'box' || display === 'violin') && spec.meanMarker) out.push(`White diamonds mark the ${result.geometric ? 'geometric ' : ''}mean.`);
  if (display === 'dots') out.push(`Each dot is one value.${middle ? ` Lines show the ${middle}.` : ''}`);
  else if (display === 'lines') out.push(`Each line is one subject.${middle ? ` Large markers show the ${middle}.` : ''}`);
  else if (spec.points && spec.input !== 'summary') out.push('Dots are single values.');
  const sizes = result.cells.map((c, i) => (Number.isNaN(c.n) ? '' : `${cellName(i, result, looks)} ${formatCount(c.n)}`)).filter(Boolean);
  const same = drawn.length > 1 && drawn.every((c) => c.n === drawn[0]!.n);
  if (sizes.length) out.push(same ? `n = ${formatCount(drawn[0]!.n)} in each group.` : `n: ${sizes.join('; ')}.`);

  const { method, comparisons, overall } = result.analysis;
  const shown = bracketed(result.analysis, spec);
  if (method && comparisons.length) {
    const after = overall ? ` after ${sentenceName(OVERALL_NAMES[overall.id])}` : '';
    out.push(`P values: ${sentenceName(plainText(methodName(result.analysis)))}${after}.`);
    if (shown.length && shown.length < comparisons.length) out.push('Only significant differences are marked.');
    if (lettered(result.analysis, spec)) {
      const where = result.clustered ? `Within each ${lower(result.factors[spec.within === 'subgroups' ? 'groups' : 'subgroups'])}, groups` : 'Groups';
      out.push(`${where} that share no letter differ significantly (${limitText('<', Number((1 - spec.level).toFixed(2)), format)}).`);
    }
    if (shown.length && spec.bracketLabel === 'stars') out.push(`${starKey(format)}.`);
  }
  if (method && overall && /ANOVA/.test(OVERALL_NAMES[overall.id])) out.push('ANOVA, analysis of variance.');
  return out.join(' ');
}

/** Names of tests that start with a person keep their capital. */
const sentenceName = (name: string): string => (/^(One|Two|Repeated|Mixed|Paired)/.test(name) ? lower(name) : name);

function altText(result: GroupsResult, spec: GroupsSpec, looks: Looks, format: NumberFormat): string {
  const { display, cells } = result;
  const kind = { bar: 'Bar chart', box: 'Box plot', violin: 'Violin plot', dots: 'Dot plot', mean: 'Plot of means', lines: 'Before-and-after plot' }[display];
  const median = display === 'box' || display === 'violin' || result.centre.startsWith('median');
  const title = plainText(valueTitle(result, spec)).trim();
  const values = cells.map((c, i) => {
    const v = median && c.five ? c.five[2] : c.geometric?.mean ?? c.moments?.mean;
    return v === undefined ? '' : `${cellName(i, result, looks)} ${formatFixed(v, result.valueDecimals, format)}`;
  }).filter(Boolean);
  const listed = values.slice(0, 12);
  const { overall, comparisons } = result.analysis;
  const p = overall ? overall.terms.map((t) => `${plainText(OVERALL_NAMES[overall.id])}${overall.terms.length > 1 ? `, ${lower(termName(t.term, result))}` : ''}: ${plainText(formatPLabel(t.p, format))}`).join('; ')
    : comparisons.length === 1 ? `${comparisonName(comparisons[0]!, result, looks)}: ${plainText(formatPLabel(comparisons[0]!.p, format))}` : '';
  return `${kind}${title ? ` of ${title}` : ''} in ${result.groups.length} ${result.groups.length === 1 ? 'group' : 'groups'}. ${
    median ? 'Medians' : result.geometric ? 'Geometric means' : 'Means'}: ${listed.join('; ')}${values.length > listed.length ? '; and others' : ''}.${p ? ` ${p}.` : ''}`;
}
