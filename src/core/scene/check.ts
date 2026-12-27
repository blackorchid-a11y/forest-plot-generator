import { collectText, nodeBounds, outlinesOverlap } from './bounds';
import type { Scene, SceneNode } from './types';

export interface SceneProblem {
  kind: 'overlap' | 'cut-off' | 'small-text' | 'not-a-number';
  message: string;
  target?: string;
}

const isBad = (value: unknown): boolean => typeof value === 'number' && !Number.isFinite(value);

function hasBadNumber(node: SceneNode): boolean {
  for (const [key, value] of Object.entries(node)) {
    if (key === 'children') {
      if ((value as SceneNode[]).some(hasBadNumber)) return true;
    } else if (key === 'd') {
      if ((value as unknown[][]).some((command) => command.some(isBad))) return true;
    } else if (isBad(value)) {
      return true;
    }
  }
  return false;
}

/**
 * Finds the faults a reviewer or a journal would: text over text, anything cut
 * off by the page edge, and text below the minimum size. The tests run it over
 * hundreds of generated figures, and the export dialog runs it on the real one.
 */
export function checkScene(scene: Scene, { minTextSize = 0 } = {}): SceneProblem[] {
  const problems: SceneProblem[] = [];
  const texts = collectText(scene.nodes, scene.family);

  for (const node of scene.nodes) {
    if (hasBadNumber(node)) {
      problems.push({ kind: 'not-a-number', message: 'A shape has an invalid position.', target: node.target });
      continue;
    }
    const box = nodeBounds(node, scene.family);
    if (!box || node.kind === 'text') continue;
    if (box.x < -0.6 || box.y < -0.6 || box.x + box.width > scene.width + 0.6 || box.y + box.height > scene.height + 0.6) {
      problems.push({ kind: 'cut-off', message: 'Part of the figure falls outside the page.', target: node.target });
    }
  }

  for (const { node, box } of texts) {
    if (box.x < -0.5 || box.y < -0.5 || box.x + box.width > scene.width + 0.5 || box.y + box.height > scene.height + 0.5) {
      problems.push({ kind: 'cut-off', message: `“${node.text}” is cut off by the page edge.`, target: node.target });
    }
    if (node.size < minTextSize - 1e-6) {
      problems.push({
        kind: 'small-text',
        message: `“${node.text}” is ${node.size.toFixed(1)} pt, below ${minTextSize} pt.`,
        target: node.target
      });
    }
  }

  // Sweep from left to right so that only neighbours are compared.
  const sorted = texts.filter((t) => !t.node.mayOverlap).sort((a, b) => a.box.x - b.box.x);
  for (let i = 0; i < sorted.length; i += 1) {
    const a = sorted[i]!;
    for (let j = i + 1; j < sorted.length; j += 1) {
      const b = sorted[j]!;
      if (b.box.x >= a.box.x + a.box.width) break;
      if (b.box.y >= a.box.y + a.box.height || a.box.y >= b.box.y + b.box.height) continue;
      if (outlinesOverlap(a.corners, b.corners, 0.4)) {
        problems.push({ kind: 'overlap', message: `“${a.node.text}” overlaps “${b.node.text}”.`, target: a.node.target });
      }
    }
  }
  return problems;
}
