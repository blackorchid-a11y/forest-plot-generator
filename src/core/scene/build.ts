import type {
  CircleNode, GroupNode, LineNode, PathCommand, PathNode, Rect, RectNode, SceneNode, Stroke, TextNode
} from './types';

// Shorthands that keep the layout code readable.

export const text = (x: number, y: number, value: string, size: number, rest: Partial<TextNode> = {}): TextNode =>
  ({ kind: 'text', x, y, text: value, size, ...rest });

export const line = (x1: number, y1: number, x2: number, y2: number, rest: Partial<LineNode> = {}): LineNode =>
  ({ kind: 'line', x1, y1, x2, y2, ...rest });

export const rect = (x: number, y: number, width: number, height: number, rest: Partial<RectNode> = {}): RectNode =>
  ({ kind: 'rect', x, y, width, height, ...rest });

export const circle = (cx: number, cy: number, r: number, rest: Partial<CircleNode> = {}): CircleNode =>
  ({ kind: 'circle', cx, cy, r, ...rest });

export const path = (d: PathCommand[], rest: Partial<PathNode> = {}): PathNode => ({ kind: 'path', d, ...rest });

export const group = (children: SceneNode[], rest: Partial<GroupNode> = {}): GroupNode =>
  ({ kind: 'group', children, ...rest });

export type Point = readonly [number, number];

export const polyline = (points: readonly Point[], closed = false): PathCommand[] => {
  const d: PathCommand[] = points.map(([x, y], i) => (i === 0 ? ['M', x, y] : ['L', x, y]));
  if (closed && d.length) d.push(['Z']);
  return d;
};

/** The area between two lines that run over the same x values. */
export const band = (upper: readonly Point[], lower: readonly Point[]): PathCommand[] =>
  polyline([...upper, ...[...lower].reverse()], true);

/** Points of a step function: horizontal to the next x, then vertical. */
export const steps = (points: readonly Point[]): Point[] => {
  const out: Point[] = [];
  points.forEach((point, i) => {
    const previous = points[i - 1];
    if (previous) out.push([point[0], previous[1]]);
    out.push(point);
  });
  return out;
};

export type MarkerShape = 'circle' | 'square' | 'diamond' | 'triangle' | 'triangleDown' | 'plus' | 'cross';

export const MARKER_SHAPES: MarkerShape[] = ['circle', 'square', 'triangle', 'diamond', 'triangleDown', 'plus', 'cross'];

/** A data marker. `size` is its width; shapes are scaled to look equally big. */
export function marker(
  shape: MarkerShape, x: number, y: number, size: number,
  style: Stroke & { fill?: string; fillOpacity?: number; target?: string; opacity?: number } = {}
): SceneNode {
  const r = size / 2;
  switch (shape) {
    case 'circle':
      return circle(x, y, r, style);
    case 'square': {
      const s = r * 0.89;
      return rect(x - s, y - s, s * 2, s * 2, style);
    }
    case 'diamond': {
      const d = r * 1.25;
      return path(polyline([[x, y - d], [x + d, y], [x, y + d], [x - d, y]], true), style);
    }
    case 'triangle':
    case 'triangleDown': {
      const t = r * 1.2;
      const up = shape === 'triangle' ? 1 : -1;
      return path(polyline([[x, y - t * up], [x + t * 0.95, y + t * 0.65 * up], [x - t * 0.95, y + t * 0.65 * up]], true), style);
    }
    case 'plus':
    case 'cross': {
      const c = shape === 'plus' ? r : r * 0.8;
      const d: PathCommand[] = shape === 'plus'
        ? [['M', x - c, y], ['L', x + c, y], ['M', x, y - c], ['L', x, y + c]]
        : [['M', x - c, y - c], ['L', x + c, y + c], ['M', x - c, y + c], ['L', x + c, y - c]];
      return path(d, {
        ...style, fill: 'none', stroke: style.stroke ?? style.fill, strokeWidth: Math.max(style.strokeWidth ?? 0, size * 0.22)
      });
    }
  }
}

/** Horizontal diamond for a pooled estimate: its tips are the interval. */
export const diamond = (left: number, centre: number, right: number, y: number, halfHeight: number): PathCommand[] =>
  polyline([[left, y], [centre, y - halfHeight], [right, y], [centre, y + halfHeight]], true);

export const inset = (box: Rect, left: number, top = left, right = left, bottom = top): Rect => ({
  x: box.x + left,
  y: box.y + top,
  width: Math.max(0, box.width - left - right),
  height: Math.max(0, box.height - top - bottom)
});
