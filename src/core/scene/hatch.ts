import { path, type Point } from './build';
import type { PathCommand, SceneNode } from './types';

// Line patterns for filled shapes, so that bars can be told apart without
// colour. They are drawn as plain lines cut to the outline, which every export
// format and printer handles.

/** Directions of the lines in each pattern, in degrees. The first is plain. */
const PATTERNS: readonly (readonly number[])[] = [[], [45], [0], [45, -45], [90], [-45], [0, 90]];

const cuts = (outline: readonly Point[], angle: number, spacing: number): PathCommand[] => {
  const cos = Math.cos((angle * Math.PI) / 180);
  const sin = Math.sin((angle * Math.PI) / 180);
  // Turn the shape so that the lines are horizontal, cut it, and turn back.
  const turned = outline.map(([x, y]) => [x * cos + y * sin, y * cos - x * sin] as const);
  const ys = turned.map((p) => p[1]);
  const out: PathCommand[] = [];
  const last = Math.max(...ys);
  for (let k = Math.ceil(Math.min(...ys) / spacing); k * spacing < last; k += 1) {
    const y = k * spacing;
    const crossings: number[] = [];
    turned.forEach(([x1, y1], i) => {
      const [x2, y2] = turned[(i + 1) % turned.length]!;
      if ((y1 <= y) !== (y2 <= y)) crossings.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    });
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const [from, to] = [crossings[i]!, crossings[i + 1]!];
      if (to - from < 0.2) continue;
      out.push(['M', from * cos - y * sin, y * cos + from * sin], ['L', to * cos - y * sin, y * cos + to * sin]);
    }
  }
  return out;
};

/** Pattern number `index` inside a closed outline; nothing for a plain one. */
export function hatch(outline: readonly Point[], index: number, { spacing, stroke, strokeWidth, target }: {
  spacing: number; stroke: string; strokeWidth: number; target?: string;
}): SceneNode[] {
  const lines = PATTERNS[index % PATTERNS.length]!.flatMap((angle) => cuts(outline, angle, spacing));
  return lines.length ? [path(lines, { stroke, strokeWidth, target })] : [];
}

export const corners = (x: number, y: number, width: number, height: number): Point[] =>
  [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
