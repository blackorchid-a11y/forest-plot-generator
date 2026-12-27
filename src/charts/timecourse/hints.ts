import type { TimeResult } from './compute';
import type { TimeSpec, TimeTest } from './spec';
import { OVERALL_NAMES, TEST_NAMES } from './wording';

// What the settings offer, in words that fit the data.

/** Ways to compare the groups at each time. */
export function testOptions(result: TimeResult, spec: TimeSpec): { value: TimeTest; label: string; note?: string }[] {
  const { groups, analysis } = result;
  const raw = spec.input !== 'summary';
  const all = groups.length > 2 && spec.versus === 'all';
  const none = { value: 'none' as const, label: 'No tests' };
  if (groups.length < 2) {
    return [
      { value: 'auto', label: 't tests (automatic)', note: 'For paired values, analysis of variance for the whole course.' },
      ...(raw ? [{ value: 'rank' as const, label: 'Rank tests', note: 'Wilcoxon and Friedman, for skewed values.' }] : []), none
    ];
  }
  if (analysis.paired) {
    return [
      { value: 'auto', label: all ? 'Repeated-measures ANOVA (automatic)' : 'Paired t test (automatic)' },
      { value: 'rank', label: all ? 'Friedman test' : 'Wilcoxon signed-rank test', note: 'Uses ranks; for skewed values.' }, none
    ];
  }
  return [
    all ? { value: 'auto', label: 'One-way ANOVA (automatic)' } : { value: 'auto', label: 'Welch’s t test (automatic)', note: 'Does not assume equal spread.' },
    all ? { value: 'welch', label: 'Welch’s ANOVA', note: 'Does not assume equal spread.' } : { value: 'pooled', label: 'Student’s t test', note: 'Assumes equal spread.' },
    ...(raw ? [{ value: 'rank' as const, label: all ? 'Kruskal–Wallis test' : 'Mann–Whitney test', note: 'Uses ranks; for skewed values.' }] : []), none
  ];
}

/** The choice as offered: a test that means the same as another here is shown as that one. */
export const testChoice = (result: TimeResult, spec: TimeSpec): TimeTest => (testOptions(result, spec).some((o) => o.value === spec.test) ? spec.test : 'auto');

/** "Welch’s t test at each time; mixed ANOVA", or nothing when nothing was tested. */
export function usedTests({ analysis }: TimeResult): string {
  const plain = (name: string) => name.replace(/\*/g, '');
  const each = [...new Set([...analysis.between, ...analysis.within].map((t) => plain(TEST_NAMES[t.id])))];
  return [
    each.length ? `${each.join(' and ')} at each time` : '', analysis.overall?.terms.length ? `${OVERALL_NAMES[analysis.overall.id]} for the whole course` : ''
  ].filter(Boolean).join('; ');
}
