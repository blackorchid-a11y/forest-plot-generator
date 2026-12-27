import { type FontFamily } from '../text/fonts';
import { lineMetrics, measureText } from '../text/measure';
import type { Rect, SceneNode, TextNode } from './types';

export type Corner = readonly [number, number];

/** The four corners of the ink box of a text node, allowing for rotation. */
export function textCorners(node: TextNode, family: FontFamily): Corner[] {
  const style = { family, size: node.size, bold: node.bold, italic: node.italic };
  const width = measureText(node.text, style);
  const { capHeight } = lineMetrics(style);
  const left = node.anchor === 'middle' ? -width / 2 : node.anchor === 'end' ? -width : 0;
  // Ink box: accents rise a little above the capitals, descenders fall below.
  const top = -capHeight * 1.04;
  const bottom = /[gjpqy,;()[\]{}|_Q]/.test(node.text) ? node.size * 0.21 : 0;
  const angle = ((node.rotate ?? 0) * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return ([[left, top], [left + width, top], [left + width, bottom], [left, bottom]] as const)
    .map(([x, y]) => [node.x + x * cos - y * sin, node.y + x * sin + y * cos]);
}

const boxOf = (points: readonly Corner[]): Rect => {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
};

export function nodeBounds(node: SceneNode, family: FontFamily): Rect | null {
  switch (node.kind) {
    case 'text':
      return node.text ? boxOf(textCorners(node, family)) : null;
    case 'line':
      return boxOf([[node.x1, node.y1], [node.x2, node.y2]]);
    case 'rect':
      return { x: node.x, y: node.y, width: node.width, height: node.height };
    case 'circle':
      return { x: node.cx - node.r, y: node.cy - node.r, width: node.r * 2, height: node.r * 2 };
    case 'path': {
      const points: Corner[] = [];
      for (const command of node.d) {
        for (let i = 1; i < command.length; i += 2) points.push([command[i] as number, command[i + 1] as number]);
      }
      return points.length ? boxOf(points) : null;
    }
    case 'group': {
      const boxes = node.children.map((child) => nodeBounds(child, family)).filter((b): b is Rect => b !== null);
      let box = unionAll(boxes);
      if (!box) return null;
      if (node.clip) box = intersect(box, node.clip);
      return box && { ...box, x: box.x + (node.dx ?? 0), y: box.y + (node.dy ?? 0) };
    }
  }
}

export const unionAll = (boxes: readonly Rect[]): Rect | null => {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y
  };
};

const intersect = (a: Rect, b: Rect): Rect | null => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return right >= x && bottom >= y ? { x, y, width: right - x, height: bottom - y } : null;
};

export interface PlacedText {
  node: TextNode;
  corners: Corner[];
  box: Rect;
}

/** Every text node in page coordinates. */
export function collectText(nodes: readonly SceneNode[], family: FontFamily, dx = 0, dy = 0): PlacedText[] {
  const out: PlacedText[] = [];
  for (const node of nodes) {
    if (node.kind === 'group') {
      out.push(...collectText(node.children, family, dx + (node.dx ?? 0), dy + (node.dy ?? 0)));
    } else if (node.kind === 'text' && node.text.trim()) {
      const corners = textCorners(node, family).map(([x, y]) => [x + dx, y + dy] as const);
      out.push({ node, corners, box: boxOf(corners) });
    }
  }
  return out;
}

/** Whether two convex outlines overlap by more than `slack` points. */
export function outlinesOverlap(a: readonly Corner[], b: readonly Corner[], slack: number): boolean {
  for (const shape of [a, b]) {
    for (let i = 0; i < shape.length; i += 1) {
      const p = shape[i]!;
      const q = shape[(i + 1) % shape.length]!;
      const nx = q[1] - p[1];
      const ny = p[0] - q[0];
      const length = Math.hypot(nx, ny);
      if (length < 1e-9) continue;
      const project = (points: readonly Corner[]) => {
        const values = points.map(([x, y]) => (x * nx + y * ny) / length);
        return [Math.min(...values), Math.max(...values)] as const;
      };
      const [minA, maxA] = project(a);
      const [minB, maxB] = project(b);
      if (Math.min(maxA, maxB) - Math.max(minA, minB) <= slack) return false;
    }
  }
  return true;
}
