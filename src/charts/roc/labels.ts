import type { Point } from '@core/scene/build';
import type { Rect } from '@core/scene/types';

// Finding room for the labels of marked cut-offs among curves, legend and
// each other.

export interface LabelRequest {
  at: Point;
  width: number;
  height: number;
}

export interface PlacedLabel extends Rect {
  /** Where a line from the point to the label should end; null when it stands right beside it. */
  leader: Point | null;
}

export const overlaps = (a: Rect, b: Rect, gap = 0): boolean =>
  a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;

/** The part of a segment inside a box, as fractions of its length (Liang and Barsky). */
function within([x1, y1]: Point, [x2, y2]: Point, box: Rect): [number, number] | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let from = 0;
  let to = 1;
  for (const [p, q] of [[-dx, x1 - box.x], [dx, box.x + box.width - x1], [-dy, y1 - box.y], [dy, box.y + box.height - y1]] as const) {
    if (p === 0) {
      if (q < 0) return null;
    } else if (p < 0) from = Math.max(from, q / p);
    else to = Math.min(to, q / p);
  }
  return to > from ? [from, to] : null;
}

const along = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** What is left of a line where text stands in its way. */
export function interrupted(a: Point, b: Point, boxes: readonly Rect[]): [Point, Point][] {
  const gaps = boxes.map((box) => within(a, b, box)).filter((g) => g !== null).sort((p, q) => p[0] - q[0]);
  const out: [Point, Point][] = [];
  let at = 0;
  for (const [from, to] of [...gaps, [1, 1] as const]) {
    if (from - at > 1e-6) out.push([along(a, b, at), along(a, b, from)]);
    at = Math.max(at, to);
  }
  return out;
}

export const crossing = (line: readonly Point[], box: Rect): number => {
  let total = 0;
  for (let i = 1; i < line.length; i += 1) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const part = within(a, b, box);
    if (part) total += (part[1] - part[0]) * Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return total;
};

/** Directions to try around a point, best first: below the curve and to the right there is usually room. */
const DIRECTIONS: Point[] = [[1, 0.35], [1, 1], [1, 0], [0.3, 1], [1, -0.5], [-1, -1], [-1, 0], [0, -1], [-1, 1], [0, 1]];

/**
 * Places each label near its point: never on another label, a marker, the
 * legend or outside the plot, and on as little of the lines as possible. Null
 * when there is no room at all.
 */
export function placeLabels(requests: readonly LabelRequest[], { plot, blocked, lines, gap }: {
  plot: Rect;
  blocked: readonly Rect[];
  /** Lines to keep off, the more so the greater their weight. */
  lines: readonly { points: readonly Point[]; weight: number }[];
  gap: number;
}): (PlacedLabel | null)[] {
  const taken: Rect[] = [...blocked, ...requests.map(({ at }) => ({ x: at[0] - gap * 0.7, y: at[1] - gap * 0.7, width: gap * 1.4, height: gap * 1.4 }))];
  const inner = { x: plot.x + 1.5, y: plot.y + 1.5, right: plot.x + plot.width - 1.5, bottom: plot.y + plot.height - 1.5 };
  return requests.map(({ at, width, height }) => {
    let best: PlacedLabel | null = null;
    let lowest = Infinity;
    for (const reach of [1, 2.2, 3.6, 5.5, 8, 11]) {
      DIRECTIONS.forEach(([dx, dy], preference) => {
        const x = at[0] + dx * gap * reach - (dx < 0 ? width : dx === 0 ? width / 2 : 0);
        const y = at[1] + dy * gap * reach - (dy < 0 ? height : Math.abs(dy) < 0.5 ? height / 2 : 0);
        const box = { x, y, width, height };
        if (x < inner.x || y < inner.y || x + width > inner.right || y + height > inner.bottom) return;
        if (taken.some((other) => overlaps(box, other, 1))) return;
        const near = { x: x - 2, y: y - 1.5, width: width + 4, height: height + 3 };
        const end: Point = [Math.min(Math.max(at[0], x), x + width), Math.min(Math.max(at[1], y + height * 0.2), y + height * 0.8)];
        const distance = Math.hypot(end[0] - at[0], end[1] - at[1]);
        const leader = distance > gap * 2.4 ? along(at, end, 1 - 2.5 / distance) : null;
        // A leader that runs over another point or label would seem to belong to it.
        const astray = leader ? taken.filter((other) => within(at, leader, other) && !overlaps(other, { x: at[0], y: at[1], width: 0, height: 0 })).length : 0;
        const cost = lines.reduce((sum, l) => sum + crossing(l.points, near) * l.weight, 0) + reach * gap * 1.6 + preference * 0.8 + astray * gap * 8;
        if (cost >= lowest) return;
        lowest = cost;
        best = { ...box, leader };
      });
    }
    if (best) taken.push(best);
    return best;
  });
}
