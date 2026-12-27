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
const LINE_COST = 3;
/** A label that would cover two points or more is left out. */
const TOO_MUCH = 40;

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

  /** How bad it is to cover this area: points weigh more than lines. */
  cost(box: Rect, except: Mark): number {
    let found = 0;
    const { reach } = this;
    for (let i = Math.floor((box.x - reach) / CELL); i <= Math.floor((box.x + box.width + reach) / CELL); i += 1) {
      for (let j = Math.floor((box.y - reach) / CELL); j <= Math.floor((box.y + box.height + reach) / CELL); j += 1) {
        for (const m of this.cells.get(`${i},${j}`) ?? []) {
          if ((m.x === except.x && m.y === except.y) || m.x + m.r <= box.x || m.x - m.r >= box.x + box.width || m.y + m.r <= box.y || m.y - m.r >= box.y + box.height) continue;
          found += m.r > 1 ? POINT_COST : LINE_COST;
          if (found >= TOO_MUCH) return found;
        }
      }
    }
    return found;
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
  const taken: Rect[] = [...blocked];
  const leaders: Mark[] = [];
  const placed: PlacedLabel[] = [];
  let dropped = 0;
  const holds = (box: Rect, m: Mark) => m.x > box.x - 1 && m.x < box.x + box.width + 1 && m.y > box.y - 1 && m.y < box.y + box.height + 1;

  requests.forEach((point, index) => {
    if (!point.label) return;
    const width = measureText(point.label, font);
    let best: { cost: number; box: Rect; anchor: PlacedLabel['anchor']; x: number; leader: PlacedLabel['leader'] } | null = null;
    for (const distance of [0, font.size * 1.1, font.size * 2.2]) {
      for (const [k, [dx, dy]] of DIRECTIONS.entries()) {
        const gap = point.r + 1.6 + distance;
        const diagonal = dx && dy ? 0.72 : 1;
        const cx = point.x + dx * (gap * diagonal + width / 2);
        const cy = point.y + dy * (gap * diagonal + height / 2);
        const box = { x: cx - width / 2, y: cy - height / 2, width, height };
        if (box.x < plot.x + 1 || box.x + width > plot.x + plot.width - 1 || box.y < plot.y + 0.5 || box.y + height > plot.y + plot.height - 0.5) continue;
        if (taken.some((t) => box.x < t.x + t.width + 1.2 && t.x < box.x + width + 1.2 && box.y < t.y + t.height + 0.4 && t.y < box.y + height + 0.4)) continue;
        if (leaders.some((m) => holds(box, m))) continue;
        const x = dx > 0 ? box.x : dx < 0 ? box.x + width : cx;
        const leader: PlacedLabel['leader'] = distance
          ? [point.x + dx * point.r * diagonal, point.y + dy * point.r * diagonal, dx ? x - dx * 1.2 : x, dx ? cy : cy - (dy * height) / 2] : null;
        if (leader && taken.some((t) => along(leader).some((m) => holds(t, m)))) continue;
        const cost = grid.cost(box, point) + k * 0.4 + distance * 0.7;
        if (!best || cost < best.cost) best = { cost, box, anchor: dx > 0 ? 'start' : dx < 0 ? 'end' : 'middle', x, leader };
      }
      // Moving away only helps when something is in the way here.
      if (best && best.cost < POINT_COST / 2) break;
    }
    if (!best || best.cost >= TOO_MUCH) {
      dropped += 1;
      return;
    }
    const { box, anchor, x, leader } = best;
    taken.push(box);
    if (leader) leaders.push(...along(leader));
    placed.push({ index, anchor, x, y: box.y + height / 2 + shift, leader });
  });
  return { placed, dropped };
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
