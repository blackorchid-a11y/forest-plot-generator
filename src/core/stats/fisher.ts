import { logFactorial, seededRandom } from './distributions';
import { sum } from './summary';

// Fisher's exact test for tables of any size. Small tables are worked out in
// full with a network algorithm (after Mehta and Patel 1983); larger ones are
// simulated. The two agree with fisher.test in R.

export interface FisherTest {
  p: number;
  /** Set when P was simulated: how many tables, and the standard error of P. */
  simulated: { tables: number; error: number } | null;
}

/** As fisher.test: tables this close to the observed one count as equally likely. */
const SLACK = 1e-7;
/** Steps after which the exact calculation gives up; about 150 ms. */
export const STEP_LIMIT = 4e6;
const SIMULATIONS = 10000;

const cache = new Map<string, FisherTest>();

/** Two-sided P for a table given as rows of counts, simulated when it takes more than `limit` steps. Null when a margin leaves nothing to compare. */
export function fisherTest(table: readonly (readonly number[])[], limit = STEP_LIMIT): FisherTest | null {
  const rows = table.filter((r) => sum(r) > 0);
  const columns = (rows[0] ?? []).map((_, j) => rows.map((r) => r[j]!)).filter((c) => sum(c) > 0);
  if (rows.length < 2 || columns.length < 2) return null;
  // The shorter side makes the states of the network, the longer its stages.
  const sides = rows.length <= columns.length ? columns : columns[0]!.map((_, i) => columns.map((c) => c[i]!));
  const key = `${limit}:${JSON.stringify(sides)}`;
  const known = cache.get(key);
  if (known) return known;
  const p = exactP(sides, limit);
  const result: FisherTest = p === null ? simulatedP(sides) : { p, simulated: null };
  if (cache.size > 500) cache.clear();
  cache.set(key, result);
  return result;
}

function logFactorials(most: number): Float64Array {
  const lf = new Float64Array(most + 1);
  for (let i = 0; i <= most; i += 1) lf[i] = logFactorial(i);
  return lf;
}

interface Path {
  log: number;
  weight: number;
}

interface Node {
  /** What is left of the other margin. */
  rest: number[];
  /** The paths that lead here, by their log weight in billionths. */
  past: Map<number, Path>;
}

/**
 * Stages are the lines of the table, filled one after another. Paths whose every
 * ending is, or none is, as unlikely as the observed table are settled at once;
 * only the rest are followed. Null when it takes too long.
 */
function exactP(lines: readonly number[][], limit: number): number | null {
  const margin = lines[0]!.map((_, i) => sum(lines.map((l) => l[i]!))).sort((a, b) => a - b);
  const width = margin.length;
  // Large lines first keeps the number of nodes down.
  const totals = lines.map(sum).sort((a, b) => b - a);
  const last = totals.length - 1;
  const lf = logFactorials(sum(totals));
  const logCells = (cells: readonly number[]) => {
    let log = 0;
    for (let i = 0; i < cells.length; i += 1) log -= lf[cells[i]!]!;
    return log;
  };
  const cut = sum(lines.map(logCells)) + Math.log(1 + SLACK);
  let steps = 0;

  // Every way to fill one line within what is left of the margin.
  const fillings = (rest: readonly number[], total: number, cost: number, visit: (cells: number[]) => void): void => {
    const cells = new Array<number>(width).fill(0);
    const after = new Array<number>(width).fill(0);
    for (let i = width - 2; i >= 0; i -= 1) after[i] = after[i + 1]! + rest[i + 1]!;
    const place = (i: number, left: number): void => {
      if (steps > limit) return;
      if (i === width - 1) {
        cells[i] = left;
        steps += cost;
        visit(cells);
        return;
      }
      for (let c = Math.max(0, left - after[i]!); c <= Math.min(rest[i]!, left); c += 1) {
        cells[i] = c;
        place(i + 1, left - c);
      }
    };
    place(0, total);
  };
  const next = (rest: readonly number[], cells: readonly number[]) => rest.map((r, i) => r - cells[i]!).sort((a, b) => a - b);
  /** Both the last two lines at once: the last takes what the other leaves. */
  const lastTwo = (rest: readonly number[], cells: readonly number[]) => {
    let log = 0;
    for (let i = 0; i < width; i += 1) log -= lf[cells[i]!]! + lf[rest[i]! - cells[i]!]!;
    return log;
  };

  // Least likely and likeliest way to finish from a node.
  const bounds = totals.map(() => new Map<string, [number, number]>());
  const bound = (stage: number, rest: number[]): [number, number] => {
    const key = rest.join();
    const known = bounds[stage]!.get(key);
    if (known) return known;
    const range: [number, number] = [Infinity, -Infinity];
    if (stage === last - 1) {
      fillings(rest, totals[stage]!, 1, (cells) => {
        const log = lastTwo(rest, cells);
        if (log < range[0]) range[0] = log;
        if (log > range[1]) range[1] = log;
      });
    } else {
      fillings(rest, totals[stage]!, 10, (cells) => {
        const own = logCells(cells);
        const [low, high] = bound(stage + 1, next(rest, cells));
        range[0] = Math.min(range[0], own + low);
        range[1] = Math.max(range[1], own + high);
      });
    }
    bounds[stage]!.set(key, range);
    return range;
  };

  // All ways to finish together, by the multinomial theorem.
  const everything = (stage: number, rest: readonly number[]) => lf[sum(rest)]! + logCells(rest) + logCells(totals.slice(stage));
  const all = everything(0, margin);

  let p = 0;
  let nodes = new Map<string, Node>([['', { rest: margin, past: new Map([[0, { log: 0, weight: 1 }]]) }]]);
  for (let stage = 0; stage < last; stage += 1) {
    const following = new Map<string, Node>();
    for (const { rest, past } of nodes.values()) {
      const [low, high] = bound(stage, rest);
      if (steps > limit) return null;
      const open: Path[] = [];
      for (const path of past.values()) {
        if (path.log + high <= cut) p += path.weight * Math.exp(path.log + everything(stage, rest) - all);
        else if (path.log + low <= cut) open.push(path);
      }
      if (!open.length) continue;
      if (stage === last - 1) {
        fillings(rest, totals[stage]!, open.length, (cells) => {
          const log = lastTwo(rest, cells);
          for (const path of open) if (path.log + log <= cut) p += path.weight * Math.exp(path.log + log - all);
        });
      } else {
        fillings(rest, totals[stage]!, 10 + 8 * open.length, (cells) => {
          const left = next(rest, cells);
          const key = left.join();
          let target = following.get(key);
          if (!target) following.set(key, (target = { rest: left, past: new Map() }));
          const own = logCells(cells);
          for (const path of open) {
            const log = path.log + own;
            const name = Math.round(log * 1e9);
            const same = target.past.get(name);
            if (same) same.weight += path.weight;
            else target.past.set(name, { log, weight: path.weight });
          }
        });
      }
      if (steps > limit) return null;
    }
    nodes = following;
  }
  return Math.min(1, p);
}

/** Random tables with the same margins, always the same ones for the same data. The time does not depend on the number of patients. */
function simulatedP(lines: readonly number[][]): FisherTest {
  const totals = lines.map(sum);
  const margin = lines[0]!.map((_, i) => sum(lines.map((l) => l[i]!)));
  const lf = logFactorials(sum(totals));
  const observed = sum(lines.map((l) => l.reduce((s, c) => s - lf[c]!, 0))) + SLACK;
  const random = seededRandom(20240607);
  let extreme = 0;
  for (let b = 0; b < SIMULATIONS; b += 1) {
    const rest = [...margin];
    let all = lf.length - 1;
    let log = 0;
    for (const total of totals) {
      let left = total;
      let others = all;
      for (let i = 0; i < rest.length; i += 1) {
        others -= rest[i]!;
        const cell = drawCell(rest[i]!, others, left, lf, random);
        rest[i]! -= cell;
        left -= cell;
        log -= lf[cell]!;
      }
      all -= total;
    }
    if (log <= observed) extreme += 1;
  }
  const p = (extreme + 1) / (SIMULATIONS + 1);
  return { p, simulated: { tables: SIMULATIONS, error: Math.sqrt((p * (1 - p)) / SIMULATIONS) } };
}

/** How many of `draws` patients come from the first `own` and not from the `others`: one hypergeometric draw, searched outwards from the likeliest value. */
function drawCell(own: number, others: number, draws: number, lf: Float64Array, random: () => number): number {
  const least = Math.max(0, draws - others);
  const most = Math.min(own, draws);
  if (least === most) return least;
  const mode = Math.max(least, Math.min(most, Math.floor(((own + 1) * (draws + 1)) / (own + others + 2))));
  const ways = (n: number, k: number) => lf[n]! - lf[k]! - lf[n - k]!;
  const peak = Math.exp(ways(own, mode) + ways(others, draws - mode) - ways(own + others, draws));
  let u = random() - peak;
  let [low, high, down, up] = [mode, mode, peak, peak];
  while (u > 0 && (low > least || high < most)) {
    if (low > least) {
      down *= (low * (others - draws + low)) / ((own - low + 1) * (draws - low + 1));
      low -= 1;
      u -= down;
      if (u <= 0) return low;
    }
    if (high < most) {
      up *= ((own - high) * (draws - high)) / ((high + 1) * (others - draws + high + 1));
      high += 1;
      u -= up;
      if (u <= 0) return high;
    }
    // Rounding can leave a crumb that no value takes up.
    if (down + up < 1e-18) break;
  }
  return mode;
}
