import { formatCount, formatEstimate, formatFixed, formatInterval, formatPercent, formatPLabel, formatPValue, type NumberFormat } from '@core/format/numbers';
import { stars } from '@charts/shared/wording';
import type { CategoriesResult, Cell, Effect } from './compute';
import type { CategoriesSpec } from './spec';
import type { TestKind, TestOutcome } from './tests';

export const TEST_NAMES: Record<TestKind, string> = {
  chi: 'χ² test', yates: 'χ² test with Yates’s correction', fisher: 'Fisher’s exact test', trend: 'Cochran–Armitage test for trend', linear: 'Linear-by-linear association test',
  ordered: 'Kruskal–Wallis test', mcnemar: 'McNemar’s test', mcnemarCorrected: 'McNemar’s test with continuity correction', mcnemarExact: 'Exact McNemar test',
  bowker: 'Bowker’s test of symmetry', cochranQ: 'Cochran’s Q test', cmh: 'Cochran–Mantel–Haenszel test'
};

/** Short enough for the figure. */
const SHORT: Partial<Record<TestKind, string>> = {
  yates: 'χ² test', trend: 'Trend', linear: 'Trend', mcnemarCorrected: 'McNemar’s test', mcnemarExact: 'McNemar’s test', bowker: 'Bowker’s test', cochranQ: 'Cochran’s Q', cmh: 'Stratified test'
};

/** With two groups, the Kruskal-Wallis test is the Mann-Whitney test. */
export const testName = (kind: TestKind, groups: number): string => (kind === 'ordered' && groups === 2 ? 'Mann–Whitney test' : TEST_NAMES[kind]);
const shortName = (kind: TestKind, groups: number): string => SHORT[kind] ?? testName(kind, groups);

/** "χ²(2) = 6.77". With two groups the Kruskal-Wallis statistic is the square of the Mann-Whitney z. */
export function statisticText({ kind, statistic, df }: TestOutcome, format: NumberFormat): string {
  if (statistic === undefined) return '';
  const symbol = kind === 'trend' ? '*z*' : kind === 'ordered' ? (df === 1 ? '*z*' : `*H*(${df})`) : kind === 'cochranQ' ? `*Q*(${df})` : `χ²(${df})`;
  return `${symbol} = ${formatFixed(kind === 'ordered' && df === 1 ? Math.sqrt(statistic) : statistic, 2, format)}`;
}

export function testLine(outcome: TestOutcome, p: number, groups: number, spec: CategoriesSpec, format: NumberFormat): string {
  const statistic = spec.showStatistic ? statisticText(outcome, format) : '';
  // "χ²(2) = 6.77" names its test already.
  const name = statistic && outcome.kind === 'chi' ? '' : `${shortName(outcome.kind, groups)}: `;
  return `${name}${statistic ? `${statistic}${format.decimalMark === ',' ? ';' : ','} ` : ''}${formatPLabel(p, format)}`;
}

/** Ways to write P above bars, the fullest first. */
export const pForms = (p: number, withStars: boolean, format: NumberFormat): string[] => (withStars ? [stars(p)] : [formatPLabel(p, format), formatPValue(p, format)]);
/** The same for one test of several groups, which says so. */
export const overallForms = (p: number, withStars: boolean, format: NumberFormat): string[] =>
  (withStars ? [stars(p)] : [formatPLabel(p, format, `Overall ${format.pSymbol}`), formatPLabel(p, format), formatPValue(p, format)]);

export const share = (cell: Cell): number => (cell.of > 0 ? cell.count / cell.of : 0);

/** What is written on a bar; the forms after the first take less room. */
export function valueForms(cell: Cell, result: CategoriesResult, spec: CategoriesSpec, format: NumberFormat): string[][] {
  const n = formatCount(cell.count);
  const percent = formatPercent(share(cell), spec.valueDecimals, format);
  const choice = spec.values === 'auto' ? (result.measure === 'count' ? 'n' : 'percent') : spec.values;
  if (choice === 'none') return [];
  if (choice === 'n' || !cell.of) return [[n]];
  if (choice === 'percent') return [[percent]];
  if (choice === 'fraction') return [[`${n}/${formatCount(cell.of)}`], [`${n}/`, formatCount(cell.of)]];
  return [[`${n} (${percent})`], [n, `(${percent})`]];
}

export const EFFECT_NAMES = { difference: 'Risk difference', riskRatio: 'Risk ratio', oddsRatio: 'Odds ratio' } as const;
export type EffectKind = keyof typeof EFFECT_NAMES;

/** "1.45 (1.10–1.90)"; a difference is in percentage points. */
export function effectText(effect: Effect, kind: EffectKind, format: NumberFormat): string {
  const value = effect[kind];
  if (!value) return '–';
  const scale = kind === 'difference' ? 100 : 1;
  return formatEstimate(value.value * scale, value.low * scale, value.high * scale, { decimals: kind === 'difference' ? 1 : 2 }, format);
}

/** "Risk ratio 1.45 (95% CI 1.10–1.90)"; null when it cannot be worked out. */
export function effectLine(effect: Effect, kind: EffectKind, level: number, format: NumberFormat): string | null {
  const value = effect[kind];
  if (!value) return null;
  const [scale, decimals, unit] = kind === 'difference' ? [100, 1, '%'] : [1, 2, ''];
  const interval = formatInterval(value.low * scale, value.high * scale, { decimals, brackets: 'none' }, format);
  return `${EFFECT_NAMES[kind]} ${formatFixed(value.value * scale, decimals, format)}${unit} (${Math.round(level * 100)}%\u00A0CI\u00A0${interval})`;
}

const MEASURE_TITLES: Record<CategoriesResult['measure'], string> = {
  percent: 'Patients (%)', count: 'Number of patients', category: 'Patients in category (%)', total: 'All patients (%)'
};

export const valueTitle = ({ measure }: Pick<CategoriesResult, 'measure'>): string => MEASURE_TITLES[measure];
