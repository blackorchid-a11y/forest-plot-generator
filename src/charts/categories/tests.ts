import {
  checkExpected, chiSquareTest, cochranQ, columnSums, type Counts, dropEmpty, linearTest, mantelHaenszelTest, mcnemarTest, orderedTest, orderScores,
  pairwiseTests, type PairTest, trendTest
} from '@core/stats/contingency';
import { fisherTest } from '@core/stats/fisher';
import { sum } from '@core/stats/summary';
import type { TestChoice } from './spec';

export type TestKind = Exclude<TestChoice, 'auto' | 'none'> | 'bowker' | 'cochranQ';

export interface TestOutcome {
  kind: TestKind;
  p: number;
  statistic?: number;
  df?: number;
  /** Fisher's test by simulation: tables drawn and the standard error of P. */
  simulated?: { tables: number; error: number };
  /** Patients whose paired results differ. */
  discordant?: [number, number];
  /** Common odds ratio over the strata, of the other group against the reference. */
  odds?: { or: number; low: number; high: number };
}

/** A comparison between groups, ready to be tested. Rows and columns are in display order. */
export interface Comparison {
  counts: number[][];
  categories: string[];
  groups: string[];
  /** Row that holds the event, when there are two rows. */
  event: number;
  /** Column that the others are compared with. */
  reference: number;
  pairs: { picks: number[]; n: number }[] | null;
  strata: number[][][] | null;
  level: number;
}

const isSmall = (c: Comparison): boolean => {
  const t = dropEmpty(c.counts);
  return t.length === 2 && t[0]!.length === 2;
};

/** Tests that fit these data, in the order to offer them. */
export function possibleTests(c: Comparison): Exclude<TestChoice, 'auto' | 'none'>[] {
  if (c.groups.length < 2 || c.counts.length < 2) return [];
  const binary = c.counts.length === 2;
  if (c.pairs) return c.groups.length === 2 && binary ? ['mcnemar', 'mcnemarCorrected', 'mcnemarExact'] : c.groups.length === 2 || binary ? ['mcnemar'] : [];
  return [
    'chi', ...(isSmall(c) ? ['yates'] as const : []), 'fisher', ...(binary && c.groups.length > 2 ? ['trend'] as const : []),
    ...(binary ? [] : ['ordered', 'linear'] as const), ...(c.strata && binary && c.groups.length === 2 ? ['cmh'] as const : [])
  ];
}

export function runTest(choice: TestChoice, c: Comparison): TestOutcome | null {
  if (choice === 'none' || c.groups.length < 2) return null;
  if (c.pairs) return pairedTest(choice, c);
  const { counts } = c;
  // Who gives a stratum wants it taken into account.
  if (choice === 'auto' && possibleTests(c).includes('cmh')) return runTest('cmh', c);
  if (choice === 'auto') return runTest(checkExpected(counts).enough ? 'chi' : 'fisher', c);
  if (choice === 'fisher') {
    const f = fisherTest(counts);
    return f && { kind: 'fisher', p: f.p, ...(f.simulated ? { simulated: f.simulated } : {}) };
  }
  if (choice === 'trend') {
    const t = counts.length === 2 ? trendTest(counts[c.event]!, columnSums(counts), orderScores(c.groups)) : null;
    return t && { kind: 'trend', p: t.p, statistic: t.z };
  }
  if (choice === 'cmh') {
    const usable = c.strata && counts.length === 2 && c.groups.length === 2;
    const turned = (t: number[][]) => (c.reference === 0 ? t.map((row) => [...row].reverse()) : t);
    const m = usable ? mantelHaenszelTest(c.strata!.map((t) => turned(c.event === 0 ? t : [...t].reverse())), { level: c.level }) : null;
    return m && { kind: 'cmh', p: m.p, statistic: m.statistic, df: m.df, odds: m };
  }
  const test = choice === 'linear' ? linearTest(counts, orderScores(c.categories), orderScores(c.groups))
    : choice === 'ordered' ? orderedTest(counts)
      : choice === 'yates' && isSmall(c) ? chiSquareTest(counts, { yates: true }) : chiSquareTest(counts);
  const kind = choice === 'linear' || choice === 'ordered' || (choice === 'yates' && isSmall(c)) ? choice : 'chi';
  return test && { kind, p: test.p, statistic: test.statistic, df: test.df };
}

function pairedTest(choice: TestChoice, c: Comparison): TestOutcome | null {
  const pairs = c.pairs!;
  const k = c.categories.length;
  if (c.groups.length > 2) {
    if (k !== 2) return null;
    const q = cochranQ(pairs.flatMap(({ picks, n }) => Array.from({ length: n }, () => picks.map((p) => p === c.event))));
    return q && { kind: 'cochranQ', ...q };
  }
  const square = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  for (const { picks, n } of pairs) square[picks[0]!]![picks[1]!]! += n;
  const m = mcnemarTest(square, { corrected: choice === 'mcnemarCorrected' });
  if (!m) return null;
  if (k > 2) return { kind: 'bowker', p: m.p, statistic: m.statistic, df: m.df };
  const discordant = m.discordant!;
  // The chi-square version needs about 25 patients who changed.
  if (choice === 'mcnemarExact' || (choice !== 'mcnemar' && choice !== 'mcnemarCorrected' && sum(discordant) < 25)) return { kind: 'mcnemarExact', p: m.exact!, discordant };
  return { kind: choice === 'mcnemarCorrected' ? 'mcnemarCorrected' : 'mcnemar', p: m.p, statistic: m.statistic, df: m.df, discordant };
}

export interface PairOutcome extends PairTest {
  kind: 'chi' | 'fisher' | 'ordered';
}

/** Every two groups, by the same kind of test as the whole, with Holm's adjustment. */
export function runPairs(kind: TestKind, c: Comparison): PairOutcome[] {
  if (c.pairs || c.groups.length < 3) return [];
  const small = () => c.groups.some((_, a) => c.groups.some((__, b) => a < b && !checkExpected(c.counts.map((r) => [r[a]!, r[b]!])).enough));
  const test = kind === 'ordered' ? 'ordered' : kind === 'fisher' || small() ? 'fisher' : 'chi';
  return pairwiseTests(c.counts as Counts, test).filter((p) => Number.isFinite(p.p)).map((p) => ({ ...p, kind: test }));
}
