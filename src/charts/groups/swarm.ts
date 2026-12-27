import { seededRandom } from '@core/stats/distributions';

// Placing single values side by side so that none hides another. The place
// along the value axis is never touched; only the free direction is used.

/**
 * Beeswarm: every dot goes as close to the middle as its neighbours allow.
 * Dots are taken from the middle of the data outwards, which keeps the shape
 * even on both sides. Returns the offset of each dot from the middle.
 */
export function swarm(positions: readonly number[], diameter: number): number[] {
  const order = positions.map((_, i) => i).sort((a, b) => positions[a]! - positions[b]!);
  const offsets = new Array<number>(positions.length).fill(0);
  const placed: { at: number; offset: number }[] = [];
  let from = 0;
  let side = 1;
  for (const i of order) {
    const at = positions[i]!;
    while (from < placed.length && at - placed[from]!.at >= diameter) from += 1;
    const near = placed.slice(from).map((p) => {
      const gap = at - p.at;
      return { offset: p.offset, reach: Math.sqrt(Math.max(0, diameter * diameter - gap * gap)) };
    });
    const free = (x: number) => near.every((p) => Math.abs(x - p.offset) >= p.reach - 1e-9);
    // The best place touches a neighbour, or is the middle itself.
    let best = 0;
    if (!free(0)) {
      best = Infinity;
      for (const p of near) {
        for (const x of [p.offset + p.reach * side, p.offset - p.reach * side]) {
          if (Math.abs(x) < Math.abs(best) - 1e-6 && free(x)) best = x;
        }
      }
      // Take turns, so that a pair does not always lean to the same side.
      side = -side;
    }
    offsets[i] = best;
    placed.push({ at, offset: best });
  }
  // Slide rows that lean to one side back to the middle.
  return centreRows(order, positions, offsets, diameter);
}

/** Values that are exactly equal form a row; a row on its own is centred. */
function centreRows(order: readonly number[], positions: readonly number[], offsets: number[], diameter: number): number[] {
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && positions[order[j + 1]!]! - positions[order[i]!]! < 1e-6) j += 1;
    const before = i > 0 ? positions[order[i]!]! - positions[order[i - 1]!]! : Infinity;
    const after = j + 1 < order.length ? positions[order[j + 1]!]! - positions[order[j]!]! : Infinity;
    if (before >= diameter && after >= diameter) {
      for (let k = i; k <= j; k += 1) offsets[order[k]!] = (k - (i + j) / 2) * diameter;
    }
    i = j + 1;
  }
  return offsets;
}

/** Random offsets within ±half, the same every time. */
export function jitter(count: number, half: number, seed: number): number[] {
  const next = seededRandom(seed + 1);
  return Array.from({ length: count }, () => (next() * 2 - 1) * half);
}

/**
 * A dot size at which every swarm fits its width, and the offsets. Dots shrink
 * to 45% before they are allowed to overlap.
 */
export function fitSwarms(sets: readonly (readonly number[])[], widths: readonly number[], size: number, gap = 1.08): { size: number; offsets: number[][] } {
  let tried = size;
  for (;;) {
    const offsets = sets.map((s) => swarm(s, tried * gap));
    const widest = offsets.map((o, i) => o.reduce((most, x) => Math.max(most, Math.abs(x)), 0) / Math.max(1e-6, widths[i]! / 2 - tried / 2));
    const excess = Math.max(0, ...widest);
    if (excess <= 1) return { size: tried, offsets };
    if (tried <= size * 0.45) return { size: tried, offsets: offsets.map((o, i) => (widest[i]! > 1 ? o.map((x) => x / widest[i]!) : o)) };
    tried = Math.max(size * 0.45, tried * Math.min(0.96, Math.max(0.8, 1 / Math.sqrt(excess))));
  }
}
