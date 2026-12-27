import type { Comparison } from './analysis';

/**
 * Compact letter display: groups that share a letter do not differ
 * significantly. Insert-and-absorb algorithm of Piepho (J Comput Graph Stat
 * 2004;13:456). Cells that were not compared get ''. Cells that were only
 * compared within a set, such as the subgroups of one group, get letters of
 * their own set, starting from "a" again.
 */
export function letters(count: number, comparisons: readonly Comparison[], significant: (c: Comparison) => boolean): string[] {
  const out = new Array<string>(count).fill('');
  for (const set of sets(count, comparisons)) {
    const inside = new Set(set);
    let columns = [new Set(set)];
    for (const c of comparisons) {
      if (!inside.has(c.a) || !significant(c)) continue;
      const next: Set<number>[] = [];
      for (const column of columns) {
        if (!column.has(c.a) || !column.has(c.b)) next.push(column);
        else for (const without of [c.a, c.b]) next.push(new Set([...column].filter((i) => i !== without)));
      }
      // A column that another one contains says nothing new.
      columns = next.filter((column, i) => !next.some((other, j) => i !== j && [...column].every((x) => other.has(x)) && (other.size > column.size || j < i)));
    }
    const first = (column: Set<number>) => set.filter((i) => column.has(i)).map((i) => String(i).padStart(4, '0')).join();
    columns.sort((x, y) => (first(x) < first(y) ? -1 : 1));
    for (const i of set) out[i] = columns.map((column, k) => (column.has(i) ? letter(k) : '')).join('');
  }
  return out;
}

const letter = (k: number): string => String.fromCharCode((k < 26 ? 97 : 65 - 26) + k);

/** Cells that are linked by comparisons, set by set. */
function sets(count: number, comparisons: readonly Comparison[]): number[][] {
  const home = Array.from({ length: count }, (_, i) => i);
  const root = (i: number): number => (home[i] === i ? i : root(home[i]!));
  for (const { a, b } of comparisons) home[Math.max(root(a), root(b))] = Math.min(root(a), root(b));
  const found = new Map<number, number[]>();
  home.forEach((_, i) => found.set(root(i), [...(found.get(root(i)) ?? []), i]));
  return [...found.values()].filter((s) => s.length > 1);
}
