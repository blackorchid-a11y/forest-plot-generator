import type { Rect } from '@core/scene/types';
import type { Corner } from './spec';

// Finds room for text inside the graph. The plotting area is divided into
// small squares that remember what is drawn over them; sums over any rectangle
// then cost the same however many patients there are.

const CELL = 1.5;

export interface Occupancy {
  /** Marks an area as taken: `solid` by lines and text, otherwise by something text may lie on if it must. */
  mark: (area: Rect, solid: boolean) => void;
  /** Squares taken inside an area. */
  taken: (area: Rect) => { solid: number; soft: number };
}

export function occupancy(plot: Rect): Occupancy {
  const columns = Math.max(1, Math.ceil(plot.width / CELL));
  const rows = Math.max(1, Math.ceil(plot.height / CELL));
  const layers = { solid: new Uint8Array(columns * rows), soft: new Uint8Array(columns * rows) };
  let sums: { solid: Uint32Array; soft: Uint32Array } | null = null;
  const span = ({ x, y, width, height }: Rect) => ({
    left: Math.max(0, Math.floor((x - plot.x) / CELL)), right: Math.min(columns, Math.ceil((x + width - plot.x) / CELL)),
    top: Math.max(0, Math.floor((y - plot.y) / CELL)), bottom: Math.min(rows, Math.ceil((y + height - plot.y) / CELL))
  });
  const add = (layer: Uint8Array): Uint32Array => {
    const out = new Uint32Array((columns + 1) * (rows + 1));
    for (let r = 0; r < rows; r += 1) {
      let along = 0;
      for (let c = 0; c < columns; c += 1) {
        along += layer[r * columns + c]!;
        out[(r + 1) * (columns + 1) + c + 1] = out[r * (columns + 1) + c + 1]! + along;
      }
    }
    return out;
  };
  return {
    mark: (area, solid) => {
      const { left, right, top, bottom } = span(area);
      const layer = solid ? layers.solid : layers.soft;
      for (let r = top; r < bottom; r += 1) if (right > left) layer.fill(1, r * columns + left, r * columns + right);
      sums = null;
    },
    taken: (area) => {
      sums ??= { solid: add(layers.solid), soft: add(layers.soft) };
      const { left, right, top, bottom } = span(area);
      if (right <= left || bottom <= top) return { solid: 0, soft: 0 };
      const at = (s: Uint32Array, r: number, c: number) => s[r * (columns + 1) + c]!;
      const total = (s: Uint32Array) => at(s, bottom, right) - at(s, top, right) - at(s, bottom, left) + at(s, top, left);
      return { solid: total(sums.solid), soft: total(sums.soft) };
    }
  };
}

export interface Placed extends Rect {
  /** Side the text lines up with. */
  side: 'left' | 'right';
  covers: boolean;
}

export function atCorner(corner: Corner, plot: Rect, size: { width: number; height: number }, pad: number): Rect {
  const left = corner.endsWith('left');
  const top = corner.startsWith('top');
  return {
    x: left ? plot.x + pad : plot.x + plot.width - size.width - pad * 0.3,
    y: top ? plot.y + pad * 0.3 : plot.y + plot.height - size.height - pad * 0.8,
    ...size
  };
}

const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, width: r.width + 2 * by, height: r.height + 2 * by });

/**
 * The emptiest corner, or failing that the emptiest place anywhere in the
 * plot. Null when a block of this size would cover something wherever it went.
 */
export function findPlace(plot: Rect, size: { width: number; height: number }, taken: Occupancy['taken'], order: readonly Corner[], pad: number): Placed | null {
  if (size.width > plot.width - pad * 1.3 || size.height > plot.height - pad * 1.1) return null;
  const middle = plot.x + plot.width / 2;
  const placed = (r: Rect): Placed => ({ ...r, side: r.x + r.width / 2 < middle ? 'left' : 'right', covers: false });
  const breathing = pad * 0.45;
  const corners = order.map((corner) => ({ corner, area: atCorner(corner, plot, size, pad) }))
    .map((c) => ({ ...c, use: taken(grow(c.area, breathing)) })).filter((c) => c.use.solid === 0);
  const clear = corners.filter((c) => c.use.soft === 0);
  if (clear.length) {
    const space = (area: Rect): number => {
      let by = breathing;
      while (by < 90) {
        const use = taken(grow(area, by + 6));
        if (use.solid + use.soft > 0) break;
        by += 6;
      }
      return by;
    };
    const best = clear.map((c) => ({ ...c, space: space(c.area) })).reduce((a, b) => (b.space > a.space + 5 ? b : a));
    return placed(best.area);
  }
  // Text over a shaded band is readable; text over a line is not.
  let best: { area: Rect; cost: number } | null = null;
  for (const { area, use } of corners) if (!best || use.soft < best.cost) best = { area, cost: use.soft };
  const inner = { x: plot.x + pad, y: plot.y + pad * 0.3, right: plot.x + plot.width - pad * 0.3 - size.width, bottom: plot.y + plot.height - pad * 0.8 - size.height };
  const step = CELL * 3;
  for (let y = inner.y; y <= inner.bottom; y += step) {
    for (let x = inner.x; x <= inner.right; x += step) {
      const area = { x, y, ...size };
      const use = taken(grow(area, breathing));
      if (use.solid > 0) continue;
      // Near an edge looks deliberate; adrift in the middle does not.
      const adrift = Math.min(x - inner.x, inner.right - x) * 0.6 + Math.min(y - inner.y, inner.bottom - y) * 0.6;
      const cost = use.soft + adrift * 4 + 1;
      if (!best || cost < best.cost) best = { area, cost };
    }
  }
  return best && placed(best.area);
}
