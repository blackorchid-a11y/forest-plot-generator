import type { Rect } from '../scene/types';
import { centreShift, lineMetrics, measureText, type TextStyle } from '../text/measure';
import type { Mark } from './statText';

// Names beside points, placed so that they do not cover each other or, where
// that can be helped, other points and lines.

export interface LabelRequest extends Mark {
  label: string;
}

export interface PlacedLabel {
  /** Place in the list of requests. */
  index: number;
  x: number;
  /** Baseline. */
  y: number;
  anchor: 'start' | 'middle' | 'end';
  /** Joins a label to its point when it had to move away from it. */
  leader: [number, number, number, number] | null;
}

export interface LabelLayout {
  placed: PlacedLabel[];
  /** Labels for which there was no room. */
  dropped: number;
}

const CELL = 12;
const POINT_COST = 20;
const LINE_COST = 4.5;
/** A name nearer than this to another point could be taken for its name. */
const CLOSE = 4.5;
/** A label that would hide more than this is left out. */
const TOO_MUCH = 30;
const DROPPED_COST = 60;
/** Orders to try; the labels that found no good place go first in the next one. */
const ROUNDS = 6;
/** So many names in a row without a place mean that there is no room for the rest either. */
const FULL = 100;
const DISTANCES = [0, 0.6, 1.2, 1.9, 2.7];

/** Marks by place, so that a box only looks at those near it. */
class Grid {
  private cells = new Map<string, Mark[]>();
  private reach = 0;
  constructor(marks: readonly Mark[]) {
    for (const mark of marks) {
      this.reach = Math.max(this.reach, mark.r);
      const key = `${Math.floor(mark.x / CELL)},${Math.floor(mark.y / CELL)}`;
      const cell = this.cells.get(key);
      if (cell) cell.push(mark); else this.cells.set(key, [mark]);
    }
  }

  private *near(box: Rect, margin: number): Generator<Mark> {
    const by = this.reach + margin;
    for (let i = Math.floor((box.x - by) / CELL); i <= Math.floor((box.x + box.width + by) / CELL); i += 1) {
      for (let j = Math.floor((box.y - by) / CELL); j <= Math.floor((box.y + box.height + by) / CELL); j += 1) yield* this.cells.get(`${i},${j}`) ?? [];
    }
  }

  /** How bad it is to put a name here: points weigh more than lines, and a name close to another point reads as that point's. */
  cost(box: Rect, own: Mark): number {
    let found = 0;
    for (const m of this.near(box, CLOSE)) {
      if (m.x === own.x && m.y === own.y) continue;
      const dx = m.x - Math.max(box.x, Math.min(m.x, box.x + box.width));
      const dy = m.y - Math.max(box.y, Math.min(m.y, box.y + box.height));
      const depth = m.r - Math.hypot(dx, dy);
      if (m.r <= 1) found += depth > 0 ? LINE_COST : 0;
      // On a large bubble a name reads as that bubble's.
      else if (depth > 0.2 && m.r > box.height / 2) return TOO_MUCH;
      else if (depth > 0.2) found += POINT_COST * (0.4 + 0.6 * Math.min(1, depth / Math.min(m.r, box.height / 2)));
      else if (depth > -CLOSE) found += POINT_COST * 0.4 * (1 + depth / CLOSE);
      if (found >= TOO_MUCH) return found;
    }
    return found;
  }

  /** Points that a line to a name would run through. */
  crossed(along: readonly Mark[], own: Mark): number {
    const found = new Set<Mark>();
    for (const at of along) {
      for (const m of this.near({ x: at.x, y: at.y, width: 0, height: 0 }, 0)) {
        if (m.r > 1 && !(m.x === own.x && m.y === own.y) && Math.hypot(m.x - at.x, m.y - at.y) < m.r) found.add(m);
      }
    }
    return found.size * POINT_COST * 0.6;
  }
}

/** Places that are taken, so that a new one is only compared with those near it. */
class Taken {
  private cells = new Map<string, Rect[]>();
  private static readonly SIZE = 24;
  private *keys({ x, y, width, height }: Rect, margin = 0): Generator<string> {
    const at = (v: number) => Math.floor(v / Taken.SIZE);
    for (let i = at(x - margin); i <= at(x + width + margin); i += 1) for (let j = at(y - margin); j <= at(y + height + margin); j += 1) yield `${i},${j}`;
  }

  add(box: Rect): void {
    for (const key of this.keys(box)) {
      const cell = this.cells.get(key);
      if (cell) cell.push(box); else this.cells.set(key, [box]);
    }
  }

  some(box: Rect, margin: number, test: (t: Rect) => boolean): boolean {
    for (const key of this.keys(box, margin)) if (this.cells.get(key)?.some(test)) return true;
    return false;
  }
}

/** Directions to try, best first: right, left, above, below, then the corners. */
const DIRECTIONS: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]];

export function placeLabels(
  requests: readonly LabelRequest[], { plot, font, marks, blocked = [] }: {
    plot: Rect; font: TextStyle;
    /** Points and lines the labels should not cover if possible. */
    marks: readonly Mark[];
    /** Areas that already hold text. */
    blocked?: readonly Rect[];
  }
): LabelLayout {
  const { capHeight } = lineMetrics(font);
  const height = capHeight + font.size * 0.32;
  const shift = centreShift(font);
  const grid = new Grid(marks);
  const holds = (box: Rect, m: { x: number; y: number }) => m.x > box.x - 1 && m.x < box.x + box.width + 1 && m.y > box.y - 1 && m.y < box.y + box.height + 1;

  const attempt = (order: readonly number[]) => {
    const taken = new Taken();
    for (const box of blocked) taken.add(box);
    const leaders = new Taken();
    const placed: PlacedLabel[] = [];
    const costs = new Map<number, number>();
    let failed = 0;
    for (const index of order) {
      // The graph is full, and going on for thousands of names would take seconds.
      if (failed > FULL) {
        costs.set(index, DROPPED_COST);
        continue;
      }
      const point = requests[index]!;
      const width = measureText(point.label, font);
      let best: { cost: number; box: Rect; anchor: PlacedLabel['anchor']; x: number; leader: PlacedLabel['leader'] } | null = null;
      for (const distance of DISTANCES.map((d) => d * font.size)) {
        for (const [k, [dx, dy]] of DIRECTIONS.entries()) {
          const gap = point.r + 1.6 + distance;
          const diagonal = dx && dy ? 0.72 : 1;
          const cx = point.x + dx * (gap * diagonal + width / 2);
          const cy = point.y + dy * (gap * diagonal + height / 2);
          const box = { x: cx - width / 2, y: cy - height / 2, width, height };
          if (box.x < plot.x + 1 || box.x + width > plot.x + plot.width - 1 || box.y < plot.y + 0.5 || box.y + height > plot.y + plot.height - 0.5) continue;
          if (taken.some(box, 1.2, (t) => box.x < t.x + t.width + 1.2 && t.x < box.x + width + 1.2 && box.y < t.y + t.height + 0.4 && t.y < box.y + height + 0.4)) continue;
          if (leaders.some(box, 1, (m) => holds(box, m))) continue;
          const x = dx > 0 ? box.x : dx < 0 ? box.x + width : cx;
          const leader: PlacedLabel['leader'] = distance
            ? [point.x + dx * point.r * diagonal, point.y + dy * point.r * diagonal, dx ? x - dx * 1.2 : x, dx ? cy : cy - (dy * height) / 2] : null;
          const path = leader ? along(leader) : [];
          if (path.some((m) => taken.some({ x: m.x, y: m.y, width: 0, height: 0 }, 1, (t) => holds(t, m)))) continue;
          const cost = grid.cost(box, point) + grid.crossed(path, point) + k * 0.4 + distance * 0.5;
          if (!best || cost < best.cost) best = { cost, box, anchor: dx > 0 ? 'start' : dx < 0 ? 'end' : 'middle', x, leader };
        }
        // Moving away only helps when something is in the way here.
        if (best && best.cost < POINT_COST / 3) break;
      }
      if (!best || best.cost >= TOO_MUCH) {
        costs.set(index, DROPPED_COST);
        failed += 1;
        continue;
      }
      failed = 0;
      costs.set(index, best.cost);
      const { box, anchor, x, leader } = best;
      taken.add(box);
      if (leader) for (const { x: px, y: py } of along(leader)) leaders.add({ x: px, y: py, width: 0, height: 0 });
      placed.push({ index, anchor, x, y: box.y + height / 2 + shift, leader });
    }
    return { placed, costs, total: [...costs.values()].reduce((a, b) => a + b, 0) };
  };

  let order = requests.flatMap((r, i) => (r.label ? [i] : []));
  let best = attempt(order);
  let last = best;
  // Hundreds of labels never all fit, so trying harder is only worth it for a few.
  for (let round = 1; round < ROUNDS && order.length <= 80; round += 1) {
    const poor = order.filter((i) => last.costs.get(i)! >= POINT_COST / 3);
    if (!poor.length) break;
    const first = new Set(poor);
    order = [...poor, ...order.filter((i) => !first.has(i))];
    last = attempt(order);
    if (last.total < best.total) best = last;
  }
  return { placed: best.placed, dropped: best.costs.size - best.placed.length };
}

const along = ([x1, y1, x2, y2]: NonNullable<PlacedLabel['leader']>): Mark[] => alongLine([[x1, y1], [x2, y2]], 3);

/** Points along a line, close enough together to stand for it. */
export function alongLine(points: readonly (readonly [number, number])[], spacing = 6): Mark[] {
  const out: Mark[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const [x1, y1] = points[i - 1]!;
    const [x2, y2] = points[i]!;
    const steps = Math.min(400, Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / spacing)));
    if (!Number.isFinite(steps)) continue;
    for (let k = 0; k <= steps; k += 1) out.push({ x: x1 + ((x2 - x1) * k) / steps, y: y1 + ((y2 - y1) * k) / steps, r: 0.6 });
  }
  return out;
}
