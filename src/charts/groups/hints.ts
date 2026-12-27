import type { NumberFormat } from '@core/format/numbers';
import { formatPLabel } from '@core/format/numbers';
import { plainText } from '@core/text/rich';
import type { GroupsResult } from './compute';
import type { GroupsSpec, TestFamily } from './spec';

// What the settings panel says about tests: their names for the data at hand,
// and plain-language remarks on their assumptions.

export interface TestOption {
  value: TestFamily;
  label: string;
  note?: string;
}

/** Tests that suit the data: the same families have other names for two groups, for more, and for pairs. */
export function testOptions(result: GroupsResult, spec: GroupsSpec): TestOption[] {
  const { groups, subgroups, pairing } = result;
  const clustered = subgroups.length > 1;
  const several = clustered || groups.length > 2;
  const repeated = clustered ? pairing.groups || pairing.subgroups : pairing.groups;
  const raw = spec.input !== 'summary';
  const none: TestOption = { value: 'none', label: 'No test' };
  const auto = (label: string): TestOption => ({ value: 'auto', label: `Automatic: ${label}` });
  if (clustered) {
    const anova = pairing.groups && pairing.subgroups ? 'Two-way repeated-measures ANOVA' : repeated ? 'Mixed ANOVA' : 'Two-way ANOVA';
    return [
      auto(anova.replace(/^[A-Z]/, (c) => c.toLowerCase())),
      ...(repeated ? [] : [
        { value: 'pooled' as const, label: `${anova}, equal spread`, note: 'Comparisons use Student’s t test with the pooled SD of all groups.' },
        { value: 'welch' as const, label: `${anova}, unequal spread`, note: 'Comparisons use Welch’s t test, which allows different SDs.' }
      ]),
      ...(raw ? [{ value: 'rank' as const, label: 'Rank tests only', note: 'For skewed or ordinal values. There is no two-way version, so only pairs are compared.' }] : []), none
    ];
  }
  if (repeated) {
    return [
      auto(several ? 'repeated-measures ANOVA' : 'paired t test'),
      several ? { value: 'rank', label: 'Friedman test', note: 'For ordinal values or odd distributions.' }
        : { value: 'rank', label: 'Wilcoxon signed-rank test', note: 'For skewed changes or ordinal values.' }, none
    ];
  }
  return [
    auto(several ? 'one-way ANOVA' : 'Welch’s t test'),
    ...(several ? [
      { value: 'pooled' as const, label: 'One-way ANOVA', note: 'Compares means; assumes similar spread in all groups.' },
      { value: 'welch' as const, label: 'Welch’s ANOVA', note: 'Compares means and allows different spread.' },
      ...(raw ? [{ value: 'rank' as const, label: 'Kruskal–Wallis test', note: 'For skewed or ordinal values.' }] : [])
    ] : [
      { value: 'welch' as const, label: 'Welch’s t test', note: 'Compares means and allows different spread. Safe as a default.' },
      { value: 'pooled' as const, label: 'Student’s t test', note: 'Compares means; assumes equal spread.' },
      ...(raw ? [{ value: 'rank' as const, label: 'Mann–Whitney test', note: 'For skewed or ordinal values; also called Wilcoxon rank-sum.' }] : [])
    ]), none
  ];
}

/** Ways to adjust for making several comparisons, or none when there is only one. */
export function adjustOptions(result: GroupsResult, spec: GroupsSpec): { value: GroupsSpec['adjust']; label: string; note?: string }[] {
  const { groups, subgroups, pairing, analysis } = result;
  if (analysis.comparisons.length < 2) return [];
  const rank = spec.test === 'rank' && spec.input !== 'summary';
  const joint = subgroups.length > 1 || groups.length < 3 ? null
    : pairing.groups ? (rank ? 'Nemenyi test' : null)
      : rank ? null
        : spec.test === 'welch' ? (spec.compare === 'control' ? null : 'Games–Howell test')
          : spec.compare === 'control' ? 'Dunnett’s test' : 'Tukey’s test';
  const base = subgroups.length > 1 || groups.length < 3 ? '' : pairing.groups ? (rank ? 'Conover’s test, ' : 'Paired t tests, ') : rank ? 'Dunn’s test, ' : 't tests, ';
  const automatic = joint && spec.compare !== 'chosen' ? joint : 'Holm';
  return [
    { value: 'auto', label: `Automatic: ${automatic}` },
    ...(joint ? [{ value: 'joint' as const, label: joint, note: 'Made for exactly this set of comparisons.' }] : []),
    { value: 'holm', label: `${base}Holm`, note: 'Never weaker than Bonferroni.' },
    { value: 'bonferroni', label: `${base}Bonferroni`, note: 'Simple and strict.' },
    { value: 'none', label: `${base}not adjusted`, note: 'Only for comparisons planned beforehand; say so in the paper.' }
  ];
}

/** One or two sentences when the data sit uneasily with the test. */
export function assumptionHint(result: GroupsResult, spec: GroupsSpec, format: NumberFormat): string | null {
  const { analysis, cells, geometric } = result;
  if (!analysis.method || spec.test === 'rank') return null;
  const p = (v: number) => plainText(formatPLabel(v, format));
  const out: string[] = [];
  const tests = analysis.paired ? analysis.comparisons.map((c) => ({ test: c.normality, n: c.pairs ?? 0 })) : cells.map((c) => ({ test: c.normality, n: c.n }));
  const odd = tests.filter((t) => t.test && t.test.p < 0.05 / tests.length);
  if (odd.length) {
    const lowest = Math.min(...odd.map((t) => t.test!.p));
    out.push(`${analysis.paired ? 'The changes' : 'The values'} do not follow a normal distribution (Shapiro–Wilk ${p(lowest)}). ${
      Math.min(...odd.map((t) => t.n)) >= 30 ? 'With 30 or more in a group, tests of means cope well with that.'
        : geometric ? 'A rank test is an alternative.' : 'A rank test, or a logarithmic axis for skewed values, may suit them better.'}`);
  }
  if (analysis.spread && analysis.spread.p < 0.05 && ['tukey', 'dunnett', 'pooledT', 'student'].includes(analysis.method)) {
    out.push(`The groups differ in spread (Brown–Forsythe ${p(analysis.spread.p)}); Welch’s version of the test allows for that.`);
  }
  return out.length ? out.join(' ') : null;
}
