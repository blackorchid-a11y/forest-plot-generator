import type { PathNode, Rect, SceneNode } from './types';

type Point = readonly [number, number];

/** Whether a straight line passes through a box. */
export function crosses([x1, y1]: Point, [x2, y2]: Point, box: Rect): boolean {
  let from = 0;
  let to = 1;
  for (const [start, step, low, high] of [[x1, x2 - x1, box.x, box.x + box.width], [y1, y2 - y1, box.y, box.y + box.height]] as const) {
    if (Math.abs(step) < 1e-9) {
      if (start < low || start > high) return false;
      continue;
    }
    const ends = [(low - start) / step, (high - start) / step];
    from = Math.max(from, Math.min(...ends));
    to = Math.min(to, Math.max(...ends));
  }
  return from <= to;
}

function pathCrosses(node: PathNode, box: Rect): boolean {
  const centre: Point = [box.x + box.width / 2, box.y + box.height / 2];
  const solid = Boolean(node.fill) && (node.fillOpacity ?? 1) > 0.4;
  if (!solid && !node.stroke) return false;
  let start: Point | null = null;
  let last: Point | null = null;
  let within = false;
  const go = (to: Point): boolean => {
    const [a, b] = [last!, to];
    // Counts the edges to the right of the centre, to tell inside from outside.
    if ((a[1] > centre[1]) !== (b[1] > centre[1]) && centre[0] < ((b[0] - a[0]) * (centre[1] - a[1])) / (b[1] - a[1]) + a[0]) within = !within;
    last = to;
    return crosses(a, b, box);
  };
  for (const command of node.d) {
    if (command[0] === 'Z') {
      if (start && last && go(start)) return true;
    } else {
      const to: Point = [command.at(-2) as number, command.at(-1) as number];
      if (command[0] === 'M') start = last = to;
      else if (last && go(to)) return true;
    }
  }
  return solid && within;
}

/**
 * Whether data lies in a box: marks, curves, solid areas and words. Light areas
 * and straight lines from one side of the plotting area to the other do not count.
 */
export function inkIn(nodes: readonly SceneNode[], box: Rect, plot: Rect): boolean {
  const meets = (x: number, y: number, width: number, height: number) =>
    x < box.x + box.width && box.x < x + width && y < box.y + box.height && box.y < y + height;
  return nodes.some((node) => {
    switch (node.kind) {
      case 'group': {
        const [dx, dy] = [node.dx ?? 0, node.dy ?? 0];
        return inkIn(node.children, { ...box, x: box.x - dx, y: box.y - dy }, { ...plot, x: plot.x - dx, y: plot.y - dy });
      }
      case 'line': {
        const across = Math.abs(node.x2 - node.x1) >= plot.width * 0.98 || Math.abs(node.y2 - node.y1) >= plot.height * 0.98;
        const straight = node.x1 === node.x2 || node.y1 === node.y2;
        return !(across && straight) && crosses([node.x1, node.y1], [node.x2, node.y2], box);
      }
      case 'circle':
        return Boolean(node.stroke || node.fill) && meets(node.cx - node.r, node.cy - node.r, node.r * 2, node.r * 2);
      case 'rect':
        return Boolean(node.stroke || (node.fill && (node.fillOpacity ?? 1) > 0.4)) && meets(node.x, node.y, node.width, node.height);
      case 'text':
        return Boolean(node.text) && meets(node.x - (node.anchor === 'middle' ? node.size : node.anchor === 'end' ? node.size * 2 : 0), node.y - node.size * 0.75, node.size * 2, node.size);
      case 'path':
        return pathCrosses(node, box);
    }
  });
}
