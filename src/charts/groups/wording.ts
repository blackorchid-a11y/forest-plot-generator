import { formatFixed, formatPLabel, formatPValue, type NumberFormat } from '@core/format/numbers';
import { plainText } from '@core/text/rich';
import type { Analysis, Comparison, MethodId, OverallId, TermId } from './analysis';
import type { GroupsResult } from './compute';
import type { GroupsSpec } from './spec';

// Names of tests and short texts that the figure, the Results tab and the
// settings all use.

export const OVERALL_NAMES: Record<OverallId, string> = {
  anova: 'One-way ANOVA', welchAnova: 'Welch’s ANOVA', kruskal: 'Kruskal–Wallis test', rmAnova: 'Repeated-measures ANOVA', friedman: 'Friedman test',
  twoWay: 'Two-way ANOVA', mixed: 'Mixed ANOVA', crossed: 'Two-way repeated-measures ANOVA'
};

export const METHOD_NAMES: Record<MethodId, string> = {
  welch: 'Welch’s *t* test', student: 'Student’s *t* test', mannWhitney: 'Mann–Whitney test', pairedT: 'Paired *t* test', signedRank: 'Wilcoxon signed-rank test',
  tukey: 'Tukey’s test', gamesHowell: 'Games–Howell test', dunnett: 'Dunnett’s test', pooledT: '*t* tests with a pooled SD', dunn: 'Dunn’s test',
  nemenyi: 'Nemenyi test', conover: 'Conover’s test'
};

export const ADJUST_NAMES = { holm: 'Holm', bonferroni: 'Bonferroni', none: 'unadjusted', joint: '' } as const;

/** Stars as most journals use them. */
export const stars = (p: number): string => (p < 0.0001 ? '****' : p < 0.001 ? '***' : p < 0.01 ? '**' : p < 0.05 ? '*' : 'ns');
/** "P < 0.05" as plain text, in the journal's style. */
export const limitText = (relation: '<' | '≥', limit: number, format: NumberFormat): string => {
  const value = String(limit).replace(format.leadingZeroP ? /^$/ : /^0/, '').replace('.', format.decimalMark);
  return `${plainText(format.pSymbol)} ${relation} ${value}`;
};

/** What the stars mean. */
export const starKey = (format: NumberFormat): string =>
  [`ns, not significant (${limitText('≥', 0.05, format)})`, ...[0.05, 0.01, 0.001, 0.0001].map((v, i) => `${'*'.repeat(i + 1)} ${limitText('<', v, format)}`)].join('; ');

/** Significant at the level of the intervals: 0.05 for 95%. */
export const isSignificant = (p: number, spec: GroupsSpec): boolean => p < 1 - spec.level - 1e-12;

/** More brackets than this hide what they are about. */
const MOST_BRACKETS = 10;

/** Letters instead of brackets. They need every pair to have been compared. */
export function lettered({ comparisons }: Analysis, spec: GroupsSpec): boolean {
  if (spec.compare !== 'all' || comparisons.length < 2) return false;
  return spec.brackets === 'letters' || (spec.brackets === 'auto' && comparisons.filter((c) => isSignificant(c.p, spec)).length > MOST_BRACKETS);
}

/** Comparisons that get a bracket. */
export function bracketed(analysis: Analysis, spec: GroupsSpec): Comparison[] {
  const { comparisons } = analysis;
  if (spec.brackets === 'none' || lettered(analysis, spec)) return [];
  if (spec.brackets === 'all' || (spec.brackets !== 'significant' && (comparisons.length <= 3 || spec.compare === 'chosen'))) return comparisons;
  return comparisons.filter((c) => isSignificant(c.p, spec));
}

export const bracketText = (p: number, spec: GroupsSpec, format: NumberFormat): string =>
  (spec.bracketLabel === 'stars' ? stars(p) : spec.bracketLabel === 'value' ? formatPValue(p, format) : formatPLabel(p, format));

/** "*F*(2, 57) = 8.21" or "χ²(2) = 9.3". */
export const statisticText = (t: { statistic: number; df1: number; df2: number | null }, format: NumberFormat): string => {
  const df = (v: number) => formatFixed(v, Math.abs(v - Math.round(v)) < 1e-9 ? 0 : 1, format);
  const mark = format.decimalMark === ',' ? ';' : ',';
  return `${t.df2 === null ? `χ²(${df(t.df1)})` : `*F*(${df(t.df1)}${mark} ${df(t.df2)})`} = ${formatFixed(t.statistic, 2, format)}`;
};

export const methodName = ({ method, adjust }: Analysis): string =>
  (method === null ? '' : METHOD_NAMES[method] + (adjust === 'joint' || adjust === 'none' ? '' : `, ${ADJUST_NAMES[adjust]}-adjusted`));

/** "Dose" in the middle of a sentence is "dose", but "CKD stage" stays. */
export const lower = (value: string): string => (/^[A-Z][^A-Z]/.test(value) || /^[A-Z]$/.test(value) ? value[0]!.toLowerCase() + value.slice(1) : value);

export const termName = (term: TermId, { factors }: GroupsResult): string => (term === 'interaction' ? 'Interaction' : factors[term]);

/** Keeps "*P* < 0.001" on one line. */
const together = (text: string): string => text.replace(/ /g, '\u00A0');

/** One line for under the figure: which tests, and the overall result. */
export function testLine(result: GroupsResult, format: NumberFormat): string {
  const { overall, method, comparisons } = result.analysis;
  if (overall) {
    const terms = overall.terms.map((t) => `${overall.terms.length > 1 ? `${lower(termName(t.term, result))} ` : ''}${
      together(statisticText(t, format))}, ${together(formatPLabel(t.p, format))}`);
    return `${OVERALL_NAMES[overall.id]}: ${terms.join('; ')}.${method && comparisons.length ? ` Brackets: ${methodName(result.analysis)}.` : ''}`;
  }
  if (!method || !comparisons.length) return '';
  return comparisons.length === 1 ? `${METHOD_NAMES[method]}, ${together(formatPLabel(comparisons[0]!.p, format))}.` : `${methodName(result.analysis)}.`;
}
