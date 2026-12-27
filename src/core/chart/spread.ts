export interface Spreadable {
  /** Where the middle of the label would like to be. */
  at: number;
  height: number;
}

/**
 * Middles of labels that stand above each other: each as close to its place as
 * the others allow, in the order of those places, and within the bounds. Null
 * when they cannot all fit.
 */
export function spreadLabels(labels: readonly Spreadable[], top: number, bottom: number): number[] | null {
  const order = labels.map((_, i) => i).sort((a, b) => labels[a]!.at - labels[b]!.at || a - b);
  const total = labels.reduce((s, l) => s + l.height, 0);
  if (total > bottom - top + 1e-6) return null;
  // Labels that touch move as one block, to the mean of where they want to be.
  interface Block { start: number; height: number; members: number[] }
  const blocks: Block[] = [];
  const settle = (members: number[]): Block => {
    const height = members.reduce((s, i) => s + labels[i]!.height, 0);
    let above = 0;
    let wish = 0;
    for (const i of members) {
      wish += labels[i]!.at - labels[i]!.height / 2 - above;
      above += labels[i]!.height;
    }
    return { start: Math.min(Math.max(wish / members.length, top), bottom - height), height, members };
  };
  for (const i of order) {
    let block = settle([i]);
    for (let last = blocks.at(-1); last && last.start + last.height > block.start; last = blocks.at(-1)) {
      blocks.pop();
      block = settle([...last.members, ...block.members]);
    }
    blocks.push(block);
  }
  const out = new Array<number>(labels.length);
  for (const { start, members } of blocks) {
    let y = start;
    for (const i of members) {
      out[i] = y + labels[i]!.height / 2;
      y += labels[i]!.height;
    }
  }
  return out;
}
