import type { BaseResult, Issue } from '@core/chart/contract';
import { type SeriesSettings, seriesStyle } from '@core/chart/series';
import type { TableView } from '@core/data/dataset';
import { parseBinary } from '@core/data/parse';
import { type TwoGroupEffects, twoGroupEffects } from '@core/stats/contingency';
import { exactInterval, wilson } from '@core/stats/proportion';
import { holm, type Interval, sum } from '@core/stats/summary';
import { readTally, type Tally } from './read';
import type { BarMeasure, CategoriesSpec } from './spec';
import { type Comparison, type PairOutcome, possibleTests, runPairs, runTest, type TestOutcome } from './tests';

export interface Cell {
  count: number;
  /** What the percentage is of; 0 when nothing is known about this cell. */
  of: number;
  interval: Interval | null;
}

/** The comparison of the groups: one for a whole table, or one per outcome. */
export interface GroupTest {
  /** Null when all categories are tested together. */
  category: string | null;
  comparison: Comparison;
  /** Places of the compared groups among those drawn. */
  members: number[];
  outcome: TestOutcome | null;
  /** P after Holm's adjustment for the number of outcomes, when asked for. */
  p: number | null;
  pairs: PairOutcome[];
}

export interface Effect extends TwoGroupEffects {
  category: string;
  group: string;
  reference: string;
}

export interface CategoriesResult extends BaseResult {
  exclusive: boolean;
  /** All names in data order, for the settings. */
  allCategories: string[];
  allGroups: string[];
  /** Those drawn, in display order. */
  categories: string[];
  groups: string[];
  /** By category, then group, for those drawn. */
  cells: Cell[][];
  /** Patients in each group, when that is one number. */
  groupTotals: (number | null)[];
  display: CategoriesSpec['display'];
  measure: BarMeasure;
  /** The groups stand along the axis and the categories are colours; otherwise the other way round. */
  alongGroups: boolean;
  tests: GroupTest[];
  /** Tests that suit these data. */
  possible: ReturnType<typeof possibleTests>;
  effects: Effect[];
  /** The category counted as the event, when there are two. */
  event: string | null;
  paired: boolean;
}

const EMPTY: Record<CategoriesSpec['input'], string> = {
  raw: 'Type or paste one row per patient in the table below: the category and, if you like, the group.',
  counts: 'Type or paste the number of patients in each category in the table below, one row per category and group.',
  table: 'Type or paste your table of counts below: one row per category, one column per group.',
  events: 'Type or paste the number of patients with each outcome, and the total, in the table below.'
};

/** Names in the order chosen in the settings; the others follow. */
function arrange(names: readonly string[], order: readonly string[]): string[] {
  const place = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length + names.indexOf(name));
  return [...names].sort((a, b) => place(a) - place(b));
}

/** Which of two categories a ratio is about: "Yes" rather than "No", otherwise the first. */
function likelyEvent([first, second]: readonly string[]): string {
  const yes = [first!, second!].map(parseBinary);
  return (yes[1] === true && yes[0] !== true) || (yes[0] === false && yes[1] !== false) || /^(no|not|without|non)\b/i.test(first!) ? second! : first!;
}

const labelOf = (settings: SeriesSettings, name: string) => seriesStyle(settings, name).label || name;

function orderCategories(tally: Tally, spec: CategoriesSpec, columns: readonly number[]): string[] {
  const { categories } = tally;
  if (spec.sort === 'name') {
    return [...categories].sort((a, b) => labelOf(spec.categories, a).localeCompare(labelOf(spec.categories, b), undefined, { numeric: true }));
  }
  if (spec.sort === 'size') {
    const size = (name: string) => {
      const i = categories.indexOf(name);
      const count = sum(columns.map((j) => tally.counts[i]![j]!));
      return tally.exclusive ? count : count / sum(columns.map((j) => tally.totals[i]![j]!));
    };
    return [...categories].sort((a, b) => size(b) - size(a));
  }
  return arrange(categories, spec.categories.order);
}

/** The measure that makes sense for this kind of bar. */
function measureFor(spec: CategoriesSpec, display: CategoriesSpec['display'], alongGroups: boolean, exclusive: boolean): BarMeasure {
  if (!exclusive) return spec.measure === 'count' ? 'count' : 'percent';
  if (display === 'full' || display === 'diverging') return alongGroups ? 'percent' : 'category';
  // Percentages of the group on top of each other are the display "full".
  if (display === 'stacked' && spec.measure === 'percent') return 'count';
  if (display === 'stacked' && alongGroups && spec.measure === 'category') return 'count';
  return spec.measure;
}

export function categoriesCompute(table: TableView, spec: CategoriesSpec): CategoriesResult {
  const issues: Issue[] = [];
  const tally = readTally(table, spec, issues);
  const { exclusive } = tally;
  const groups = arrange(tally.groups, spec.groups.order).filter((g) => tally.groups.length < 2 || !seriesStyle(spec.groups, g).hidden);
  const columns = groups.map((g) => tally.groups.indexOf(g));
  const ordered = orderCategories(tally, spec, columns);
  const categories = ordered.filter((c) => !seriesStyle(spec.categories, c).hidden);
  const display = exclusive ? spec.display : 'grouped';
  const along = display === 'diverging' ? 'groups' : spec.along;
  const alongGroups = along === 'groups' || (along === 'auto' && (display !== 'grouped' || (categories.length === 1 && groups.length > 1)));
  const measure = measureFor(spec, display, alongGroups, exclusive);

  const countAt = (category: string, j: number) => tally.counts[tally.categories.indexOf(category)]![j]!;
  const totalAt = (category: string, j: number) => tally.totals[tally.categories.indexOf(category)]![j]!;
  const everyone = exclusive && tally.categories.length ? sum(columns.map((j) => tally.totals[0]![j]!)) : 0;
  const cells = categories.map((c) => columns.map((j): Cell => {
    const count = countAt(c, j);
    const of = measure === 'category' ? sum(columns.map((k) => countAt(c, k))) : measure === 'total' ? everyone : totalAt(c, j);
    const interval = spec.interval === 'none' || of === 0 || measure === 'count' ? null : (spec.interval === 'exact' ? exactInterval : wilson)(count, of, spec.level);
    return { count, of, interval };
  }));

  const result: CategoriesResult = {
    issues, exclusive, allCategories: tally.categories, allGroups: tally.groups, categories, groups, cells, display, measure, alongGroups,
    groupTotals: columns.map((j) => {
      const own = new Set((exclusive ? tally.categories : categories).map((c) => totalAt(c, j)).filter((n) => n > 0));
      return own.size === 1 ? [...own][0]! : null;
    }),
    tests: [], possible: [], effects: [], event: null, paired: Boolean(tally.pairs)
  };
  if (!cells.length || !groups.length || cells.every((r) => r.every((c) => c.of === 0 && c.count === 0))) {
    result.empty = tally.categories.length && !categories.length ? 'Every category is hidden. Show at least one.' : EMPTY[spec.input];
    return result;
  }

  // --------------------------------------------------- comparing the groups
  const rows = exclusive ? ordered : categories;
  const two = exclusive && rows.length === 2;
  result.event = two ? (rows.includes(spec.event) ? spec.event : likelyEvent(rows)) : null;
  const reference = groups.includes(spec.reference) ? spec.reference : groups[0]!;
  const names = groups.map((g) => labelOf(spec.groups, g));
  const comparisons: Pick<GroupTest, 'category' | 'comparison' | 'members'>[] = exclusive
    ? [{
      category: null, members: groups.map((_, k) => k),
      comparison: {
        counts: rows.map((c) => columns.map((j) => countAt(c, j))), categories: rows.map((c) => labelOf(spec.categories, c)), groups: names, level: spec.level,
        event: result.event === null ? 0 : rows.indexOf(result.event), reference: groups.indexOf(reference),
        pairs: tally.pairs?.map(({ picks, n }) => ({ picks: columns.map((j) => rows.indexOf(tally.categories[picks[j]!]!)), n })) ?? null,
        strata: tally.strata?.map((s) => rows.map((c) => columns.map((j) => s.counts[tally.categories.indexOf(c)]![j]!))) ?? null
      }
    }]
    : rows.map((c) => {
      // Groups without a total for this outcome have nothing to compare.
      const known = columns.filter((j) => totalAt(c, j) > 0);
      return {
        category: c, members: known.map((j) => columns.indexOf(j)),
        comparison: {
          counts: [known.map((j) => countAt(c, j)), known.map((j) => totalAt(c, j) - countAt(c, j))], categories: [labelOf(spec.categories, c), 'without'],
          groups: known.map((j) => names[columns.indexOf(j)]!), event: 0, reference: 0, pairs: null, strata: null, level: spec.level
        }
      };
    });
  result.possible = possibleTests(comparisons[0]!.comparison);
  const fits = (result.possible as readonly string[]).includes(spec.test);
  if (!fits && spec.test !== 'auto' && spec.test !== 'none' && groups.length > 1) {
    issues.push({ severity: 'info', message: 'The chosen test does not suit these data, so the automatic choice is shown.' });
  }
  const choice = fits || spec.test === 'none' ? spec.test : 'auto';
  result.tests = comparisons.map(({ category, comparison, members }) => {
    const outcome = runTest(choice, comparison);
    return { category, comparison, members, outcome, p: outcome?.p ?? null, pairs: outcome ? runPairs(outcome.kind, comparison) : [] };
  });
  if (tally.strata && result.tests.some((t) => t.outcome && t.outcome.kind !== 'cmh')) {
    issues.push({ severity: 'info', message: (result.possible as readonly string[]).includes('cmh')
      ? 'This test ignores the strata. The Cochran–Mantel–Haenszel test takes them into account.'
      : 'The strata are ignored: only two groups with two categories can be compared within strata.' });
  }
  if (tally.pairs && spec.input === 'raw' && result.tests.some((t) => t.outcome)) {
    issues.push({ severity: 'info', message: 'The same patients appear in every group, so they are compared with themselves. If these are different people with the same number, set the patient column to “Not used”.' });
  }
  if (!exclusive && spec.adjust) {
    const adjusted = holm(result.tests.map((t) => t.p ?? NaN));
    result.tests.forEach((t, i) => { t.p = Number.isNaN(adjusted[i]!) ? null : adjusted[i]!; });
  }

  // ------------------------------------------------ differences and ratios
  if (groups.length > 1 && !tally.pairs) {
    const base = columns[groups.indexOf(reference)]!;
    for (const c of result.event === null ? rows : [result.event]) {
      if (exclusive && !categories.includes(c) && result.event === null) continue;
      for (const [k, g] of groups.entries()) {
        const j = columns[k]!;
        if (g === reference || !totalAt(c, j) || !totalAt(c, base)) continue;
        result.effects.push({ category: c, group: g, reference, ...twoGroupEffects(countAt(c, j), totalAt(c, j), countAt(c, base), totalAt(c, base), spec.level) });
      }
    }
  }
  return result;
}
