import { path } from './build';
import type { PathCommand, PathNode, Rect } from './types';

// Line patterns for filled areas, for figures that must work without colour.

/** Patterns to choose from; 0 is a plain fill. */
export const HATCHES = 5;
const SPACING = 3.4;

/** One slanted line, `offset` below the top left corner (or above the bottom left one), cut off at the box. */
function diagonal(box: Rect, offset: number, s: 1 | -1): PathCommand[] {
  const { x, y, width, height } = box;
  const start = s === 1 ? y + offset : y + height - offset;
  const from = Math.max(0, -offset);
  const to = Math.min(width, height - offset);
  return to - from > 0.05 ? [['M', x + from, start + s * from], ['L', x + to, start + s * to]] : [];
}

/** The lines of a pattern over a rectangle, cut off at its edges. Null for a plain fill. */
export function hatch(box: Rect, kind: number, stroke: string, target?: string): PathNode | null {
  const pattern = ((kind % HATCHES) + HATCHES) % HATCHES;
  if (!pattern || box.width < 0.5 || box.height < 0.5) return null;
  const d: PathCommand[] = [];
  const lines = (s: 1 | -1) => {
    const step = SPACING * Math.SQRT2;
    for (let offset = -Math.floor(box.width / step) * step; offset < box.height; offset += step) d.push(...diagonal(box, offset, s));
  };
  if (pattern === 1 || pattern === 3) lines(-1);
  if (pattern === 2 || pattern === 3) lines(1);
  if (pattern === 4) {
    for (let y = box.y + SPACING / 2; y < box.y + box.height; y += SPACING) d.push(['M', box.x, y], ['L', box.x + box.width, y]);
  }
  return d.length ? path(d, { stroke, strokeWidth: 0.7, target }) : null;
}
