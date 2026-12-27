import { centreText } from '@charts/shared/centre';
import { formatDf, limitText, lower, starKey } from '@charts/shared/wording';
import type { Description, LayoutContext, StatTable } from '@core/chart/contract';
import { formatCount, formatEstimate, formatFixed, formatInterval, formatPLabel, formatPValue, type NumberFormat } from '@core/format/numbers';
import { plainText } from '@core/text/rich';
import type { TestResult } from './analysis';
import type { TimeResult } from './compute';
import { seriesOf } from './layout';
import { timeMethods } from './methods';
import type { TimeSpec } from './spec';
import { baselineName, markRows, OVERALL_NAMES, rowMeaning, sentenceName, termName, TEST_NAMES, timeInText, timeTitle, valueTitle } from './wording';

export function timeDescribe(result: TimeResult, spec: TimeSpec, ctx: Pick<LayoutContext, 'style'>): Description {
  const format = ctx.style.numbers;
  const names = seriesOf(result, spec, ctx).map((s) => plainText(s.label));
  const control = names[Math.max(0, result.groups.indexOf(spec.control))] ?? '';
  return {
    tables: [valueTable(result, spec, names, format), ...overallTable(result, format), ...pointTables(result, spec, names, format), ...areaTables(result, spec, names, format)],
    methods: timeMethods(result, spec, control, format),
    legend: legendText(result, spec, names, format),
    alt: altText(result, spec, names, format)
  };
}

const timeColumn = (result: TimeResult): string => plainText(result.timeName) || 'Time';

function valueTable(result: TimeResult, spec: TimeSpec, names: readonly string[], format: NumberFormat): StatTable {
  const decimals = result.valueDecimals;
  const percent = Math.round(spec.level * 100);
  const several = names.length > 1;
  const raw = spec.input !== 'summary';
  const f = (v: number | null | undefined) => (v === undefined || v === null || Number.isNaN(v) ? '' : formatFixed(v, decimals, format));
  const join = (low: number, high: number) => formatInterval(low, high, { decimals, brackets: 'none' }, format);
  return {
    title: result.change === 'none' ? 'Values over time' : plainText(result.change === 'percent' ? `Change from ${baselineName(result)}, %` : `Change from ${baselineName(result)}`),
    columns: [...(several ? [plainText(result.groupName)] : []), timeColumn(result), 'n', 'Mean', 'SD', 'SEM', `${percent}% CI of the mean`,
      ...(raw ? ['Median', 'Quartiles', 'Range'] : []), ...(result.geometric ? [`Geometric mean (${percent}% CI)`, 'Geometric SD'] : [])],
    rows: result.cells.flatMap((row, g) => row.map((c, t) => [
      ...(several ? [names[g]!] : []), result.course.times[t]!.name, Number.isNaN(c.n) ? '' : formatCount(c.n), f(c.moments?.mean), f(c.moments?.sd),
      c.moments && c.n > 1 && c.moments.sd >= 0 ? formatFixed(c.moments.sd / Math.sqrt(c.n), Math.min(6, decimals + 1), format) : '',
      c.interval ? join(c.interval.low, c.interval.high) : '',
      ...(raw ? (c.five ? [f(c.five[2]), join(c.five[1], c.five[3]), join(c.five[0], c.five[4])] : ['', '', '']) : []),
      ...(result.geometric ? (c.geometric ? [
        c.n > 1 ? formatEstimate(c.geometric.mean, c.geometric.low, c.geometric.high, { decimals }, format) : f(c.geometric.mean),
        c.n > 1 ? formatFixed(c.geometric.sd, 2, format) : ''
      ] : ['', '']) : [])
    ])),
    note: !raw && spec.spread !== 'sd' ? 'SDs were calculated from what you typed.' : undefined
  };
}

function overallTable(result: TimeResult, format: NumberFormat): StatTable[] {
  const { overall } = result.analysis;
  if (!overall?.terms.length) return [];
  const df = (v: number) => formatDf(v, 2, format);
  const ranks = overall.id === 'friedman';
  const epsilon = overall.terms.some((t) => t.epsilon);
  return [{
    title: `Whole course: ${sentenceName(OVERALL_NAMES[overall.id])}`,
    columns: ['', ranks ? 'χ²' : 'F', 'df', 'P', ranks ? 'Kendall’s W' : 'Partial η²', ...(epsilon ? ['ε, Greenhouse–Geisser', 'ε, Huynh–Feldt', 'Mauchly’s test, P'] : [])],
    rows: overall.terms.map((t) => [
      plainText(termName(t.term, result)), formatFixed(t.statistic, 2, format), t.df2 === null ? df(t.df1) : `${df(t.df1)} and ${df(t.df2)}`, formatPValue(t.p, format), formatFixed(t.effect, 3, format),
      ...(epsilon ? (t.epsilon ? [formatFixed(t.epsilon.gg, 3, format), formatFixed(t.epsilon.hf, 3, format), t.epsilon.mauchly === null ? '' : formatPValue(t.epsilon.mauchly, format)] : ['', '', '']) : [])
    ]),
    note: [
      `${overall.used} subjects with complete data${overall.incomplete ? `; ${overall.incomplete} with missing values left out` : ''}.`,
      overall.terms.length > 1 ? 'The interaction tells whether the groups change differently over time.' : ''
    ].filter(Boolean).join(' ')
  }];
}

type Named = TestResult & { first: string[] };

/** One table for each kind of test, as rank tests and t tests have different columns. */
function testTable(title: string, heads: string[], tests: readonly Named[], ratio: boolean, decimals: number, spec: TimeSpec, note: string, format: NumberFormat): StatTable {
  const { id } = tests[0]!;
  const ranked = id === 'mannWhitney' || id === 'signedRank';
  const estimates = tests.some((t) => t.difference !== null);
  const withDf = tests.some((t) => t.df1 !== null);
  const df = (v: number) => formatDf(v, 2, format);
  const statistic = id === 'mannWhitney' ? 'U' : id === 'signedRank' ? 'V' : id === 'kruskal' || id === 'friedman' ? 'χ²' : estimates ? 't' : 'F';
  const name = ranked ? (ratio ? 'Median ratio' : 'Median difference') : ratio ? 'Ratio of geometric means' : 'Difference';
  const adjusted = spec.adjust !== 'none' && tests.length > 1;
  const f = (v: number) => formatFixed(v, ratio ? 2 : decimals, format);
  return {
    title,
    columns: [...heads, ...(estimates ? [`${name} (${Math.round(spec.level * 100)}% CI)`] : []), statistic, ...(withDf ? ['df'] : []), 'P', ...(adjusted ? ['Adjusted P'] : [])],
    rows: tests.map((t) => [
      ...t.first,
      ...(estimates ? [t.difference === null ? '' : t.low === null || t.high === null ? f(t.difference) : formatEstimate(t.difference, t.low, t.high, { decimals: ratio ? 2 : decimals }, format)] : []),
      formatFixed(t.statistic, ranked && Number.isInteger(t.statistic) ? 0 : 2, format),
      ...(withDf ? [t.df1 === null ? '' : t.df2 === null ? df(t.df1) : `${df(t.df1)} and ${df(t.df2)}`] : []),
      formatPValue(t.raw, format), ...(adjusted ? [formatPValue(t.p, format)] : [])
    ]),
    note: [`${plainText(TEST_NAMES[id])}.`, note, adjusted ? `P values are adjusted by ${spec.adjust === 'holm' ? 'Holm’s' : 'the Bonferroni'} method${estimates ? '; the intervals are not' : ''}.` : ''].filter(Boolean).join(' ')
  };
}

function pointTables(result: TimeResult, spec: TimeSpec, names: readonly string[], format: NumberFormat): StatTable[] {
  const { between, within } = result.analysis;
  const out: StatTable[] = [];
  const time = (t: number) => result.course.times[t]!.name;
  const what = result.geometric ? 'divided by' : 'minus';
  if (between.length) {
    const pairs = between[0]!.group !== null;
    out.push(testTable('Groups at each time', [timeColumn(result), ...(pairs ? ['Groups'] : [])],
      between.map((t) => ({ ...t, first: [time(t.time), ...(pairs ? [`${names[t.group!]} vs ${names[t.against!]}`] : [])] })), result.geometric, result.valueDecimals, spec,
      pairs ? `Each ${result.geometric ? 'ratio' : 'difference'} is the first group named ${what} the second.` : '', format));
  }
  result.groups.forEach((_, g) => {
    const own = within.filter((t) => t.group === g);
    if (!own.length) return;
    out.push(testTable(`Compared with ${baselineName(result)}${names.length > 1 ? `: ${names[g]}` : ''}`, [timeColumn(result)], own.map((t) => ({ ...t, first: [time(t.time)] })),
      result.geometric, result.valueDecimals, spec, `Each ${result.geometric ? 'ratio' : 'difference'} is the later time ${what} ${baselineName(result)}, within subjects.`, format));
  });
  return out;
}

function areaTables(result: TimeResult, spec: TimeSpec, names: readonly string[], format: NumberFormat): StatTable[] {
  const { area } = result.analysis;
  if (!area) return [];
  const spreads = area.moments.map((m) => m.sd).filter((v) => v > 0);
  const decimals = spreads.length ? Math.max(0, Math.min(6, 2 - Math.floor(Math.log10(Math.min(...spreads))))) : result.valueDecimals;
  const several = names.length > 1;
  const f = (v: number) => (Number.isNaN(v) ? '' : formatFixed(v, decimals, format));
  const unit = result.course.unit || (result.course.numeric && !/^time$/i.test(result.timeName) ? plainText(result.timeName) : '');
  const out: StatTable[] = [{
    title: spec.auc === 'incremental' ? `Area under the curve above ${baselineName(result)}` : 'Area under the curve',
    columns: [...(several ? [plainText(result.groupName)] : []), 'n', 'Mean', 'SD', 'SEM'],
    rows: area.moments.map((m, g) => [...(several ? [names[g]!] : []), formatCount(m.n), f(m.mean), f(m.sd), f(m.sd / Math.sqrt(m.n))]),
    note: `Trapezoidal rule for each subject, in units of the value${unit ? ` times ${lower(unit)}` : ' times time'}.${area.dropped ? ` ${area.dropped} without a first or last value left out.` : ''}`
  }];
  if (area.tests.length) {
    const pairs = area.tests[0]!.group !== null;
    out.push(testTable('Areas compared', [''], area.tests.map((t) => ({ ...t, first: [pairs ? `${names[t.group!]} vs ${names[t.against!]}` : 'All groups'] })),
      area.geometric, decimals, spec, '', format));
  }
  return out;
}

function legendText(result: TimeResult, spec: TimeSpec, names: readonly string[], format: NumberFormat): string {
  const title = plainText(valueTitle(result, spec)).trim();
  const several = names.length > 1;
  const out = [`${title ? title[0]!.toUpperCase() + title.slice(1) : 'Values'} over time${several ? ` by ${lower(plainText(result.groupName))}` : ''}.`];
  const middle = centreText(result.centre, result.geometric, spec.level);
  const [centre, spread] = middle.split(' and ');
  const hasSpread = result.cells.some((row) => row.some((c) => c.shown?.low != null));
  if (result.centre === 'none') out.push('Each line is one subject.');
  else {
    const drawn = spec.markers ? 'Markers' : 'Lines';
    out.push(spec.errors === 'none' || !spread || !hasSpread ? `${drawn} show the ${centre}.` : `${drawn} show the ${centre}, and ${spec.errors === 'band' ? 'shaded bands' : 'error bars'} the ${spread}.`);
    if (spec.subjects && result.subjects.length) out.push('Thin lines are single subjects.');
  }
  for (const p of result.periods) {
    if (p.label) out.push(p.from !== null && p.from === p.to ? `The dashed vertical line marks: ${lower(plainText(p.label))}.` : `Shading marks: ${lower(plainText(p.label))}.`);
  }
  if (spec.reference !== null) out.push(`The dashed horizontal line is at ${formatFixed(spec.reference, decimalsOf(spec.reference), format)}${spec.referenceLabel.trim() ? ` (${lower(plainText(spec.referenceLabel.trim()))})` : ''}.`);

  const sizes = result.cells.map((row) => row.map((c) => c.n).filter((n) => n > 0));
  const range = (list: readonly number[]) => (Math.min(...list) === Math.max(...list) ? formatCount(list[0]!) : `${formatCount(Math.min(...list))} to ${formatCount(Math.max(...list))}`);
  if (sizes.length && sizes.every((l) => l.length)) {
    const constant = new Set(sizes.map(range)).size === 1;
    out.push(!several || constant ? `n = ${range(sizes[0]!)}${several ? ' in each group' : ''} at each time.` : `n at each time: ${names.map((n, g) => `${n} ${range(sizes[g]!)}`).join('; ')}.`);
  }

  const rows = markRows(result, spec);
  if (rows.length) {
    const tests = [...new Set(rows.map((r) => sentenceName(plainText(TEST_NAMES[r.tests[0]!.id]))))].join(' and ');
    const adjusted = spec.adjust === 'none' ? '' : `, ${spec.adjust === 'holm' ? 'Holm' : 'Bonferroni'}-adjusted`;
    const meaning = rows.map((r) => `${r.symbol && (rows.length > 1 || r.kind === 'within' || r.group !== null) ? `${r.symbol} ` : ''}${rowMeaning(r, result, names)}`);
    const single = rows.length === 1 && rows[0]!.kind === 'between' && result.groups.length === 2 ? `${names[1 - baseGroup(result, spec)]} vs ${names[baseGroup(result, spec)]}` : null;
    out.push(`${spec.marks === 'stars' ? 'Signs above the time points' : 'Numbers above the time points are P values'}: ${single ?? meaning.join('; ')} (${tests}${adjusted}).`);
    if (spec.marks === 'stars') {
      const [first] = rows;
      out.push(`${spec.markAll ? `ns, not significant (${limitText('≥', 0.05, format)}); ` : ''}${starKey(format, first!.symbol)}${rows.length > 1 ? ', and likewise for the other signs' : ''}.`);
    }
  }
  const { overall } = result.analysis;
  if (overall?.terms.length) {
    out.push(`${plainText(OVERALL_NAMES[overall.id])}: ${overall.terms.map((t) => `${overall.terms.length > 1 ? `${lower(plainText(termName(t.term, result)))} ` : ''}${plainText(formatPLabel(t.p, format))}`).join(', ')}.`);
    if (overall.id !== 'friedman') out.push('ANOVA, analysis of variance.');
  }
  return out.join(' ');
}

const baseGroup = (result: TimeResult, spec: TimeSpec): number => Math.max(0, result.groups.indexOf(spec.control));

const decimalsOf = (v: number): number => Math.min(6, (String(v).split('.')[1] ?? '').length);

function altText(result: TimeResult, spec: TimeSpec, names: readonly string[], format: NumberFormat): string {
  const title = plainText(valueTitle(result, spec)).trim();
  const axis = plainText(timeTitle(result, spec));
  const { times } = result.course;
  const middle = result.centre.startsWith('median') ? 'Median' : result.geometric ? 'Geometric mean' : 'Mean';
  const f = (v: number) => formatFixed(v, result.valueDecimals, format);
  const courses = result.cells.slice(0, 8).flatMap((row, g) => {
    const known = row.flatMap((c, t) => {
      const v = middle === 'Median' ? c.five?.[2] : c.geometric?.mean ?? c.moments?.mean;
      return v === undefined ? [] : [{ t, v }];
    });
    if (!known.length) return [];
    const [first, last] = [known[0]!, known.at(-1)!];
    return [`${names[g] ? `${names[g]} ` : ''}${f(first.v)} at ${timeInText(result, first.t)}${first === last ? '' : ` and ${f(last.v)} at ${timeInText(result, last.t)}`}`];
  });
  const { overall } = result.analysis;
  const key = overall?.terms.find((t) => t.term === 'interaction') ?? overall?.terms[0];
  return `Line graph${title ? ` of ${title}` : ''} at ${times.length} ${times.length === 1 ? 'time' : 'times'}${axis ? ` (${lower(axis)})` : ''}${names.length > 1 ? ` in ${names.length} groups` : ''}. ${middle}: ${courses.join('; ')}${
    result.cells.length > 8 ? '; and others' : ''}.${key ? ` ${plainText(termName(key.term, result))}: ${plainText(formatPLabel(key.p, format))}.` : ''}`;
}
