import { limitText, lower, starKey } from '@charts/shared/wording';
import type { Description, LayoutContext, StatTable } from '@core/chart/contract';
import { distinct, seriesStyle } from '@core/chart/series';
import { formatCount, formatFixed, formatInterval, formatPercent, formatPLabel, formatPValue, formatSignificant, type NumberFormat } from '@core/format/numbers';
import { checkExpected, cramersV } from '@core/stats/contingency';
import { exactInterval, wilson } from '@core/stats/proportion';
import { plainText } from '@core/text/rich';
import type { CategoriesResult, GroupTest } from './compute';
import { effectPlacement, placementOf } from './layout';
import type { CategoriesSpec } from './spec';
import type { TestKind } from './tests';
import { EFFECT_NAMES, effectText, share, statisticText, testName, valueTitle } from './text';

const list = (items: readonly string[]): string => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

export function categoriesDescribe(result: CategoriesResult, spec: CategoriesSpec, ctx: Pick<LayoutContext, 'style'>): Description {
  const format = ctx.style.numbers;
  const level = Math.round(spec.level * 100);
  const category = (name: string) => seriesStyle(spec.categories, name).label || name || 'All';
  const group = (name: string) => seriesStyle(spec.groups, name).label || name || 'All';
  const { exclusive, groups, categories } = result;
  const tables: StatTable[] = [countTable(result, spec, category, group, format, level)];

  // ------------------------------------------------------------------ tests
  const tested = result.tests.filter((t) => t.outcome);
  if (tested.length) {
    tables.push({
      title: tested.length > 1 ? 'Comparison of the groups, by outcome' : 'Comparison of the groups',
      columns: [...(exclusive ? [] : ['Outcome']), 'Test', 'Statistic', 'P', ...(spec.adjust && !exclusive ? ['Adjusted P'] : []), ...(result.paired ? [] : ['Smallest expected number', 'Cramér’s V'])],
      rows: tested.map((t) => {
        const o = t.outcome!;
        const { counts } = t.comparison;
        return [
          ...(exclusive ? [] : [category(t.category!)]), testName(o.kind, t.members.length), plainText(statisticText(o, format)) || '–', formatPValue(o.p, format),
          ...(spec.adjust && !exclusive ? [formatPValue(t.p!, format)] : []),
          ...(result.paired ? [] : [formatFixed(checkExpected(counts).smallest, 1, format), Number.isFinite(cramersV(counts)) ? formatFixed(cramersV(counts), 2, format) : '–'])
        ];
      }),
      note: testNotes(tested, spec, format)
    });
  }
  const odds = tested.find((t) => t.outcome!.odds)?.outcome!.odds;
  if (odds) {
    const { comparison } = tested.find((t) => t.outcome!.odds)!;
    const [base, other] = [groups[comparison.reference]!, groups[1 - comparison.reference]!];
    tables.push({
      title: 'Common odds ratio over the strata', columns: ['', `OR (${level}% CI)`],
      rows: [[`${group(other)} against ${group(base)}`, `${formatFixed(odds.or, 2, format)} ${formatInterval(odds.low, odds.high, { decimals: 2 }, format)}`]], note: `Mantel–Haenszel estimate. The event is “${category(result.event!)}”.`
    });
  }
  if (result.effects.length) {
    tables.push({
      title: `Compared with ${group(result.effects[0]!.reference)}`,
      columns: [...(result.event === null || !exclusive ? [exclusive ? 'Category' : 'Outcome'] : []), 'Group', `Risk difference, % (${level}% CI)`, `Risk ratio (${level}% CI)`, `Odds ratio (${level}% CI)`],
      rows: result.effects.map((e) => [
        ...(result.event === null || !exclusive ? [category(e.category)] : []), group(e.group), effectText(e, 'difference', format), effectText(e, 'riskRatio', format), effectText(e, 'oddsRatio', format)
      ]),
      note: `${result.event !== null ? `The event is “${category(result.event)}”. ` : exclusive ? 'Each category against all others. ' : ''}Interval of the difference by Newcombe’s method, of the ratios by the normal approximation on the log scale. A dash means that a group had no patients, or only patients, with the event.`
    });
  }
  const pairs = result.tests.flatMap((t) => t.pairs.map((p) => ({ t, p })));
  if (pairs.length) {
    tables.push({
      title: 'Every two groups', columns: [...(exclusive ? [] : ['Outcome']), 'Groups', 'P', 'Adjusted P'],
      rows: pairs.map(({ t, p }) => [
        ...(exclusive ? [] : [category(t.category!)]), `${group(groups[t.members[p.a]!]!)} – ${group(groups[t.members[p.b]!]!)}`, formatPValue(p.p, format), formatPValue(p.adjusted, format)
      ]),
      note: `${list(distinct(pairs.map(({ p }) => testName(p.kind, 2))))}; adjusted by Holm’s method${exclusive ? '' : ' within each outcome'}.${simulatedNote(pairs.flatMap(({ p }) => (p.error === undefined ? [] : [p.error])), format)}`
    });
  }

  // ---------------------------------------------------------------- wording
  const placement = placementOf(result, spec);
  const kinds = distinct(tested.map((t) => testName(t.outcome!.kind, t.members.length)));
  const interval = spec.interval !== 'none' && result.measure !== 'count' && result.display === 'grouped';
  const methods: string[] = [];
  if (kinds.length) {
    methods.push(`${result.paired ? 'Paired results were compared' : exclusive ? 'The distribution of categories was compared between groups' : 'Percentages were compared between groups'} with ${
      kinds.length > 1 && spec.test === 'auto' ? 'the χ² test, or Fisher’s exact test when expected numbers were small' : list(kinds.map(article))}.`);
    if (tested.some((t) => t.outcome!.simulated)) methods.push('P was obtained by simulation where the exact calculation was too large.');
    if (spec.adjust && !exclusive && tested.length > 1) methods.push('P values were adjusted for the number of outcomes by Holm’s method.');
  }
  if (placement === 'brackets' && spec.showP === 'pairs' && pairs.length) methods.push(`Pairs of groups were compared with ${list(distinct(pairs.map(({ p }) => article(testName(p.kind, 2)))))}, with Holm’s adjustment.`);
  if (interval) methods.push(`Confidence intervals of percentages were calculated with ${spec.interval === 'exact' ? 'the exact (Clopper–Pearson)' : 'Wilson’s'} method.`);

  const valueName = plainText(spec.valueAxis.title || valueTitle(result));
  const people = exclusive && result.groupTotals.every((n) => n !== null) ? ` (${groups.length > 1 ? groups.map((g, i) => `${group(g)}, n = ${formatCount(result.groupTotals[i]!)}`).join('; ') : `n = ${formatCount(result.groupTotals[0]!)}`})` : '';
  const legend = [`${valueName} ${exclusive ? 'in each category' : `with ${categories.length === 1 && !categories[0] ? 'the outcome' : 'each outcome'}`}${groups.length > 1 ? ' by group' : ''}${people}.`];
  if (result.display === 'diverging') legend.push(`Bars are centred on ${categories.length % 2 ? `“${category(categories[(categories.length - 1) / 2]!)}”` : 'the middle of the scale'}.`);
  if (interval) legend.push(`Error bars show ${level}% confidence intervals.`);
  if (placement !== 'none' && kinds.length) {
    const withPairs = placement === 'brackets' && spec.showP === 'pairs' && pairs.length > 0;
    legend.push(`P values: ${list(withPairs ? distinct(pairs.map(({ p }) => testName(p.kind, 2))) : kinds.map((k) => `${inSentence(k)}${groups.length > 2 ? ` across the ${groups.length} groups` : ''}`))}${withPairs ? ', adjusted by Holm’s method' : spec.adjust && tested.length > 1 ? ', adjusted by Holm’s method' : ''}.`);
    if (spec.stars && placement !== 'line') legend.push(`ns, not significant (${limitText('≥', 0.05, format)}); ${starKey(format)}.`);
  }
  if (spec.effect !== 'none' && effectPlacement(result, spec) !== 'none') {
    const { group: other, reference } = result.effects[0]!;
    const name = lower(EFFECT_NAMES[spec.effect]);
    legend.push(`The ${name} is ${result.event !== null && exclusive ? `for “${category(result.event)}”, ` : ''}${group(other)} against ${group(reference)}, with its ${level}% confidence interval.`);
    methods.push(`Confidence intervals of the ${name} were calculated ${spec.effect === 'difference' ? 'by Newcombe’s method' : 'with the normal approximation on the log scale'}.`);
  }

  const most = groups.map((g, j) => {
    const best = categories.reduce((a, _, i) => (share(result.cells[i]![j]!) > share(result.cells[a]![j]!) ? i : a), 0);
    const cell = result.cells[best]![j]!;
    return `${groups.length > 1 ? `${group(g)}: ` : ''}${category(categories[best]!)} ${result.measure === 'count' ? `(${formatCount(cell.count)})` : `(${formatPercent(share(cell), 0, format)})`}`;
  });
  const first = tested.length === 1 ? ` ${testName(tested[0]!.outcome!.kind, tested[0]!.members.length)}: ${plainText(formatPLabel(tested[0]!.outcome!.p, format))}.` : '';
  const shape = result.display === 'grouped' ? 'Bar chart' : result.display === 'diverging' ? 'Diverging bar chart' : 'Stacked bar chart';
  const alt = `${shape} of ${valueName.charAt(0).toLowerCase()}${valueName.slice(1)} for ${categories.length} ${exclusive ? (categories.length === 1 ? 'category' : 'categories') : categories.length === 1 ? 'outcome' : 'outcomes'}${
    groups.length > 1 ? ` in ${groups.length} groups` : ''}. ${categories.length > 1 ? 'Most frequent' : 'Values'}: ${most.slice(0, 6).join('; ')}.${first}`;
  return { tables, methods: methods.join(' '), legend: legend.join(' '), alt };
}

/** Test names inside a sentence. */
const inSentence = (name: string): string => name.replace(/^(Linear|Exact)/, (w) => w.toLowerCase());
const article = (name: string): string => (/^(χ|Kruskal|Mann|Cochran–|Linear|Exact)/.test(name) ? `the ${inSentence(name)}` : name);

function countTable(
  result: CategoriesResult, spec: CategoriesSpec, category: (name: string) => string, group: (name: string) => string, format: NumberFormat, level: number
): StatTable {
  const { categories, groups, cells, exclusive, measure } = result;
  const method = spec.interval === 'exact' ? exactInterval : wilson;
  const text = (count: number, of: number) => {
    if (!of) return '–';
    const ci = method(count, of, spec.level);
    return `${formatCount(count)}${exclusive ? '' : `/${formatCount(of)}`} (${formatPercent(count / of, 1, format)}; ${formatInterval(ci.low * 100, ci.high * 100, { decimals: 1, brackets: 'none' }, format)})`;
  };
  const totals = result.groupTotals;
  return {
    title: exclusive ? 'Patients in each category' : 'Patients with each outcome',
    columns: [exclusive ? 'Category' : 'Outcome', ...groups.map((g, j) => `${groups.length > 1 || g ? group(g) : 'n'}${totals[j] === null ? '' : ` (n = ${formatCount(totals[j]!)})`}`)],
    rows: categories.map((c, i) => [category(c), ...cells[i]!.map((cell) => text(cell.count, measure === 'count' ? totals[cells[i]!.indexOf(cell)] ?? cell.of : cell.of))]),
    note: `n (%; ${level}% confidence interval of the percentage by ${spec.interval === 'exact' ? 'the exact' : 'Wilson’s'} method). Percentages are of ${
      measure === 'category' ? 'all patients in the category' : measure === 'total' ? 'all patients' : 'the group'}.`
  };
}

function simulatedNote(errors: readonly number[], format: NumberFormat): string {
  return errors.length ? ` ${errors.length === 1 ? 'One P is' : `${errors.length} P values are`} simulated, with a standard error of ${errors.length === 1 ? '' : 'at most '}${formatSignificant(Math.max(...errors), 1, format)}.` : '';
}

function testNotes(tested: readonly GroupTest[], spec: CategoriesSpec, format: NumberFormat): string {
  const notes: string[] = [];
  const has = (kind: TestKind) => tested.some((t) => t.outcome!.kind === kind);
  if (has('chi')) notes.push('χ² without continuity correction.');
  if (spec.test === 'auto' && has('fisher')) notes.push('Fisher’s test because expected numbers are small.');
  if (has('chi') && spec.test === 'chi' && tested.some((t) => !checkExpected(t.comparison.counts).enough)) notes.push('Some expected numbers are small, so the χ² test is unreliable; Fisher’s exact test is safer.');
  const simulated = tested.flatMap((t) => (t.outcome!.simulated ? [t.outcome!.simulated] : []));
  if (simulated.length) notes.push(`P from ${formatCount(simulated[0]!.tables)} simulated tables; its standard error is ${formatSignificant(Math.max(...simulated.map((s) => s.error)), 1, format)}.`);
  if (has('trend')) notes.push('Groups are scored by their own numbers when their names are numbers, otherwise 1, 2, 3… in the order shown.');
  if (has('linear')) notes.push('Categories and groups are scored by their own numbers when their names are numbers, otherwise 1, 2, 3… in the order shown.');
  if (has('ordered')) notes.push(`Uses the order of the categories, with a correction for ties.${tested.some((t) => t.outcome!.kind === 'ordered' && t.members.length === 2) ? ' With two groups the Kruskal–Wallis test is the Mann–Whitney test; z is given without its sign and without continuity correction.' : ''}`);
  const pair = tested.find((t) => t.outcome!.discordant)?.outcome!.discordant;
  if (pair) notes.push(`${formatCount(pair[0] + pair[1])} patients changed: ${formatCount(pair[0])} one way and ${formatCount(pair[1])} the other.`);
  return notes.join(' ');
}
