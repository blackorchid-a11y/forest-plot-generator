import { describe, expect, it } from 'vitest';
import { spreadLabels } from '@core/chart/spread';
import { random } from '../support/figures';

describe('labels above each other', () => {
  it('stay where they want to be when there is room', () => {
    expect(spreadLabels([{ at: 80, height: 10 }, { at: 20, height: 10 }], 0, 100)).toEqual([80, 20]);
  });

  it('share the space around their middle when they collide', () => {
    expect(spreadLabels([{ at: 50, height: 10 }, { at: 50, height: 10 }], 0, 100)).toEqual([45, 55]);
  });

  it('that share one wish keep the order of their places', () => {
    expect(spreadLabels([99, 98, 97].map((at) => ({ at, height: 10 })), 0, 100)).toEqual([95, 85, 75]);
  });

  it('are kept within the bounds, or given up', () => {
    expect(spreadLabels([{ at: 2, height: 10 }, { at: 99, height: 10 }], 0, 100)).toEqual([5, 95]);
    expect(spreadLabels([{ at: 2, height: 60 }, { at: 99, height: 60 }], 0, 100)).toBeNull();
    expect(spreadLabels([], 0, 100)).toEqual([]);
  });

  it('never overlap and keep their order', () => {
    const rng = random(8);
    for (let round = 0; round < 300; round += 1) {
      const labels = Array.from({ length: rng.int(1, 8) }, () => ({ at: rng.next() * 120 - 10, height: rng.int(3, 16) }));
      const placed = spreadLabels(labels, 0, 100);
      if (!placed) continue;
      const sorted = labels.map((l, i) => ({ ...l, y: placed[i]! })).sort((a, b) => a.y - b.y);
      sorted.forEach((l, i) => {
        const before = sorted[i - 1];
        expect(l.y - l.height / 2).toBeGreaterThanOrEqual((before ? before.y + before.height / 2 : 0) - 1e-9);
        if (before) expect(l.at).toBeGreaterThanOrEqual(before.at);
        expect(l.y + l.height / 2).toBeLessThanOrEqual(100 + 1e-9);
      });
    }
  });
});
