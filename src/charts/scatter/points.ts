import { circle, marker, type MarkerShape, path } from '@core/scene/build';
import type { PathCommand, SceneNode } from '@core/scene/types';

export interface Dot {
  id: string;
  x: number;
  y: number;
  /** Diameter. */
  size: number;
  color: string;
  shape: MarkerShape;
}

/** Above this many points they are drawn as a few large shapes, which keeps the editor and the file quick. */
const BUNDLE_FROM = 2500;
const LAYERS = 10;

/** How large and how solid markers are, so that many points still show where they are dense. */
export function dotLook(count: number, body: number): { size: number; opacity: number } {
  return {
    size: Math.max(1.5, body * 0.72 * Math.min(1, (70 / count) ** 0.24)),
    opacity: Math.max(0.22, Math.min(0.85, 0.85 * (90 / count) ** 0.3))
  };
}

export function drawDots(dots: readonly Dot[], opacity: number, outline: boolean): SceneNode[] {
  if (dots.length > BUNDLE_FROM) return bundle(dots, opacity);
  return dots.map((d) => {
    const target = `row:${d.id}`;
    // A light rim separates markers that touch, as long as they are few and solid.
    return marker(d.shape, d.x, d.y, d.size, {
      fill: d.color, fillOpacity: opacity, stroke: outline ? '#FFFFFF' : undefined, strokeWidth: outline ? 0.35 : undefined, target
    });
  });
}

/**
 * Points as sub-paths of a few paths. One path is painted at once, so points on
 * top of each other go to different layers, where their opacity adds up.
 */
function bundle(dots: readonly Dot[], opacity: number): SceneNode[] {
  const layers = new Map<string, { dot: Dot; d: PathCommand[] }>();
  const seen = new Map<string, number>();
  for (const dot of dots) {
    const cell = Math.max(0.5, dot.size * 0.7);
    const place = `${dot.color}${Math.round(dot.x / cell)},${Math.round(dot.y / cell)}`;
    const layer = (seen.get(place) ?? -1) + 1;
    seen.set(place, layer);
    if (layer >= LAYERS) continue;
    const key = `${layer}${dot.color}${dot.shape}${dot.size}`;
    let target = layers.get(key);
    if (!target) layers.set(key, (target = { dot, d: [] }));
    // The end cap of a very short line is a dot.
    if (dot.shape === 'circle') target.d.push(['M', dot.x, dot.y], ['L', dot.x + 0.01, dot.y]);
    else {
      const shape = marker(dot.shape, dot.x, dot.y, dot.size, { fill: dot.color });
      if (shape.kind === 'path') target.d.push(...shape.d);
      else if (shape.kind === 'rect') {
        target.d.push(['M', shape.x, shape.y], ['L', shape.x + shape.width, shape.y], ['L', shape.x + shape.width, shape.y + shape.height], ['L', shape.x, shape.y + shape.height], ['Z']);
      }
    }
  }
  return [...layers.values()].map(({ dot, d }) => {
    const open = dot.shape === 'plus' || dot.shape === 'cross';
    if (dot.shape === 'circle' || open) {
      return path(d, { stroke: dot.color, strokeWidth: open ? dot.size * 0.22 : dot.size, cap: 'round', opacity, target: 'points' });
    }
    return path(d, { fill: dot.color, fillOpacity: opacity, target: 'points' });
  });
}

/** Bubbles, large ones first so that they never hide small ones. */
export const drawBubbles = (dots: readonly Dot[], opacity: number): SceneNode[] =>
  [...dots].sort((a, b) => b.size - a.size).map((d) =>
    circle(d.x, d.y, d.size / 2, { fill: d.color, fillOpacity: opacity, stroke: d.color, strokeWidth: 0.6, target: `row:${d.id}` }));

/** Two or three round values for the key of the bubbles. */
export function keySizes(largest: number, smallest: number): number[] {
  const round = (v: number) => {
    const magnitude = 10 ** Math.floor(Math.log10(v));
    return Number(([5, 2, 1].find((s) => s * magnitude <= v * (1 + 1e-9)) ?? 1) * magnitude);
  };
  const top = round(largest);
  const values = [top, round(top / 4), round(top / 20)].filter((v) => v >= smallest * 0.5);
  return [...new Set(values)].reverse();
}
