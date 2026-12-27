import { isSignificant, lower, pTogether, stars, statisticText, together } from '@charts/shared/wording';
import { formatPLabel, formatPValue, type NumberFormat } from '@core/format/numbers';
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

/** More brackets than this hide what they are about. */
const MOST_BRACKETS = 10;

/** Letters instead of brackets. They need every pair to have been compared. */
export function lettered({ comparisons }: Analysis, spec: GroupsSpec): boolean {
  if (spec.compare !== 'all' || comparisons.length < 2) return false;
  return spec.brackets === 'letters' || (spec.brackets === 'auto' && comparisons.filter((c) => isSignificant(c.p, spec.level)).length > MOST_BRACKETS);
}

/** Comparisons that get a bracket. */
export function bracketed(analysis: Analysis, spec: GroupsSpec): Comparison[] {
  const { comparisons } = analysis;
  if (spec.brackets === 'none' || lettered(analysis, spec)) return [];
  if (spec.brackets === 'all' || (spec.brackets !== 'significant' && (comparisons.length <= 3 || spec.compare === 'chosen'))) return comparisons;
  return comparisons.filter((c) => isSignificant(c.p, spec.level));
}

export const bracketText = (p: number, spec: GroupsSpec, format: NumberFormat): string =>
  (spec.bracketLabel === 'stars' ? stars(p) : spec.bracketLabel === 'value' ? formatPValue(p, format) : formatPLabel(p, format));

export const methodName = ({ method, unpaired, adjust }: Analysis): string =>
  (method === null ? '' : METHOD_NAMES[method] + (unpaired ? ` or ${METHOD_NAMES[unpaired]}` : '') + (adjust === 'joint' || adjust === 'none' ? '' : `, ${ADJUST_NAMES[adjust]}-adjusted`));

export const termName = (term: TermId, { factors }: GroupsResult): string => (term === 'interaction' ? 'Interaction' : factors[term]);

/** One line for under the figure: which tests, and the overall result. */
export function testLine(result: GroupsResult, format: NumberFormat): string {
  const { overall, method, comparisons } = result.analysis;
  if (overall) {
    const terms = overall.terms.map((t) => `${overall.terms.length > 1 ? `${lower(termName(t.term, result))} ` : ''}${
      together(statisticText(t, format))}, ${pTogether(t.p, format)}`);
    return `${OVERALL_NAMES[overall.id]}: ${terms.join('; ')}.${method && comparisons.length ? ` Brackets: ${methodName(result.analysis)}.` : ''}`;
  }
  if (!method || !comparisons.length) return '';
  return comparisons.length === 1 ? `${METHOD_NAMES[method]}, ${pTogether(comparisons[0]!.p, format)}.` : `${methodName(result.analysis)}.`;
}
