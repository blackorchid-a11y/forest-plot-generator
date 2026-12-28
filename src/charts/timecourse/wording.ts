import { isSignificant, lower, pTogether, starKey, stars, statisticText, together } from '@charts/shared/wording';
import { formatPValue, type NumberFormat } from '@core/format/numbers';
import { plainText } from '@core/text/rich';
import type { OverallId, OverallTerm, PointTest, TestId } from './analysis';
import type { TimeResult } from './compute';
import type { TimeSpec } from './spec';

// Names of tests and short texts that the figure, the Results tab and the
// settings all use.

export const TEST_NAMES: Record<TestId, string> = {
  welch: 'Welch’s *t* test', student: 'Student’s *t* test', mannWhitney: 'Mann–Whitney test', pairedT: 'Paired *t* test', signedRank: 'Wilcoxon signed-rank test',
  anova: 'One-way ANOVA', welchAnova: 'Welch’s ANOVA', kruskal: 'Kruskal–Wallis test', rmAnova: 'Repeated-measures ANOVA', friedman: 'Friedman test'
};

export const OVERALL_NAMES: Record<OverallId, string> = {
  mixed: 'Mixed ANOVA', crossed: 'Two-way repeated-measures ANOVA', oneGroup: 'Repeated-measures ANOVA', friedman: 'Friedman test'
};

/** Names of tests that start with a person keep their capital. */
export const sentenceName = (name: string): string => (/^(One|Two|Repeated|Mixed|Paired)/.test(name) ? lower(name) : name);

export const ADJUST_NAMES = { holm: 'Holm', bonferroni: 'Bonferroni', none: '' } as const;

export const termName = (term: OverallTerm['term'], result: TimeResult): string =>
  ({ group: result.groupName, time: 'Time', interaction: `${result.groupName} by time` })[term];

/** What a blank title of the value axis becomes. */
export function valueTitle(result: TimeResult, spec: TimeSpec): string {
  if (spec.y.title || !result.valueName) return spec.y.title || (result.change === 'none' ? '' : `Change from ${baselineName(result)}${result.change === 'percent' ? ' (%)' : ''}`);
  if (result.change === 'none') return result.valueName;
  const name = lower(result.change === 'percent' ? result.valueName.replace(/\s*\([^()]*\)\s*$/, '') : result.valueName);
  return `Change in ${name} from ${baselineName(result)}${result.change === 'percent' ? ' (%)' : ''}`;
}

export function timeTitle(result: TimeResult, spec: TimeSpec): string {
  if (spec.x.title) return spec.x.title;
  if (result.course.numeric) return result.timeName || 'Time';
  return result.even ? '' : result.course.unit;
}

export function baselineName({ course, baseline }: TimeResult): string {
  const name = course.times[baseline]?.name ?? '';
  if (baseline === 0) return 'baseline';
  return course.numeric ? `time ${name}` : lower(name);
}

/** "At week 4", "at time 4", "at baseline": a time inside a sentence. */
export function timeInText(result: TimeResult, time: number): string {
  const { name } = result.course.times[time]!;
  if (!result.course.numeric) return lower(name);
  return /^[a-z]+$/i.test(result.timeName) && !/^time$/i.test(result.timeName) ? `${lower(result.timeName).replace(/s$/, '')} ${name}` : `time ${name}`;
}

// ------------------------------------------------- signs above the time points

/** Signs of one kind, which share a symbol. */
export interface MarkRow {
  tests: PointTest[];
  /** Blank when a P value needs no symbol to say what it is about. */
  symbol: string;
  kind: 'between' | 'within';
  /** Null for all groups together, or the only two. */
  group: number | null;
}

const SYMBOLS = ['*', '†', '‡', '§', '¶', '#', ...'abcdefghijklmnopqrstuvwxyz'];

const isMarked = (p: number, spec: TimeSpec): boolean =>
  spec.markAll || (isSignificant(p, spec.level) && (spec.marks === 'value' || stars(p) !== 'ns'));

/** Everything that gets a sign, one row for each question that was asked. */
export function markRows(result: TimeResult, spec: TimeSpec): MarkRow[] {
  if (spec.marks === 'none') return [];
  const { between, within } = result.analysis;
  const rows: Omit<MarkRow, 'symbol'>[] = [];
  const add = (kind: MarkRow['kind'], tests: readonly PointTest[]) => {
    const groups = [...new Set(tests.map((t) => t.group))].sort((a, b) => (a ?? 0) - (b ?? 0));
    for (const group of groups) rows.push({ kind, group: kind === 'between' && groups.length === 1 ? null : group, tests: tests.filter((t) => t.group === group) });
  };
  add('between', between);
  add('within', within);
  const shown = rows.map((row) => ({ ...row, tests: row.tests.filter((t) => isMarked(t.p, spec)) })).filter((row) => row.tests.length);
  return shown.map((row, i) => ({
    ...row, symbol: spec.marks === 'stars' ? SYMBOLS[i % SYMBOLS.length]! : shown.length > 1 ? SYMBOLS[(i + 1) % SYMBOLS.length]! : ''
  }));
}

export function markText(p: number, row: MarkRow, spec: TimeSpec, format: NumberFormat): string {
  if (spec.marks === 'value') return `${formatPValue(p, format)}${row.symbol ? `^${row.symbol}^` : ''}`;
  const text = stars(p, row.symbol);
  return text === 'ns' && row.symbol !== '*' ? `ns^${row.symbol}^` : text;
}

/** "Drug A vs placebo" or "Drug A vs baseline", for a row of signs. */
export function rowMeaning(row: MarkRow, result: TimeResult, labels: readonly string[]): string {
  const name = (i: number | null) => (i === null ? '' : plainText(labels[i] ?? ''));
  if (row.kind === 'within') return `${name(row.group) ? `${name(row.group)} ` : ''}vs ${baselineName(result)}`;
  const { group, against } = row.tests[0]!;
  return group === null ? 'between groups' : `${name(group)} vs ${name(against)}`;
}

/** One line for under the figure: which tests, and the result for the whole course. */
export function testLine(result: TimeResult, spec: TimeSpec, labels: readonly string[], format: NumberFormat): string {
  const { overall, between, within } = result.analysis;
  const out: string[] = [];
  if (overall?.terms.length) {
    const terms = overall.terms.map((t) => `${overall.terms.length > 1 ? `${lower(termName(t.term, result))} ` : ''}${together(statisticText(t, format))}, ${pTogether(t.p, format)}`);
    out.push(`${OVERALL_NAMES[overall.id]}: ${terms.join('; ')}.`);
  }
  const names = [...new Set([...between, ...within].map((t) => TEST_NAMES[t.id]))];
  if (names.length) {
    const adjusted = spec.adjust !== 'none' && Math.max(between.length, within.length) > 1;
    out.push(`${names.map((n, i) => (i ? sentenceName(n) : n)).join(' and ')} at each time${adjusted ? `, ${ADJUST_NAMES[spec.adjust]}-adjusted` : ''}.`);
  }
  const rows = markRows(result, spec);
  if (rows.length && (rows.length > 1 || rows[0]!.kind === 'within')) out.push(`${rows.map((r) => `${r.symbol}${r.symbol ? ' ' : ''}${rowMeaning(r, result, labels)}`).join('; ')}.`);
  if (rows.length && spec.marks === 'stars') out.push(`${starKey(format, rows[0]!.symbol)}.`);
  return out.join(' ');
}
