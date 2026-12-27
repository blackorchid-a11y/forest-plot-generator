import { describe, expect, it } from 'vitest';
import type { Comparison } from '@charts/groups/analysis';
import { type BracketRequest, stackBrackets } from '@charts/groups/brackets';
import { letters } from '@charts/groups/letters';
import { fitSwarms, jitter, swarm } from '@charts/groups/swarm';
import { allPairs } from '@core/stats/posthoc';
import { random } from '../support/figures';

describe('dots side by side', () => {
  it('never touch, stay on their value and stay near the middle', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const r = random(seed);
      const at = Array.from({ length: 60 }, () => Math.round(r.normal() * 40) / r.pick([1, 2, 4]));
      const offsets = swarm(at, 4);
      for (let i = 0; i < at.length; i += 1) {
        for (let j = 0; j < i; j += 1) expect(Math.hypot(at[i]! - at[j]!, offsets[i]! - offsets[j]!)).toBeGreaterThan(4 - 1e-6);
      }
      expect(Math.abs(offsets.reduce((a, b) => a + b, 0) / at.length)).toBeLessThan(4);
      expect(swarm(at, 4)).toEqual(offsets);
    }
  });
  it('centre equal values', () => {
    expect(swarm([10, 10, 10], 4).sort((a, b) => a - b)).toEqual([-4, 0, 4]);
    expect(swarm([10, 10], 4).sort((a, b) => a - b)).toEqual([-2, 2]);
  });
  it('shrink until they fit, and are squeezed only after that', () => {
    const same = Array.from({ length: 30 }, () => 5);
    const some = fitSwarms([[1, 1, 1]], [30], 5);
    expect(some.size).toBe(5);
    const full = fitSwarms([same], [30], 5);
    expect(full.size).toBeCloseTo(2.25, 9);
    expect(Math.max(...full.offsets[0]!)).toBeLessThanOrEqual(15);
    expect(jitter(50, 3, 1).every((x) => Math.abs(x) <= 3)).toBe(true);
    expect(jitter(5, 3, 1)).toEqual(jitter(5, 3, 1));
  });
});

describe('brackets', () => {
  const options = { tick: 3, gap: 3, labelGap: 1.5, limits: [0, 400] as const };
  it('stay clear of the data and of one another', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const r = random(seed);
      const count = r.int(2, 9);
      const obstacles = Array.from({ length: count }, (_, i) => ({ from: i * 40 + 5, to: i * 40 + 35, height: r.int(0, 100) }));
      const requests: BracketRequest[] = allPairs(count).filter(() => r.next() < 0.6)
        .map(([a, b]) => ({ from: a * 40 + 20, to: b * 40 + 20, labelAlong: r.int(4, 50), labelHeight: 7 }));
      const { placed, top } = stackBrackets(requests, obstacles, options);
      expect(placed).toHaveLength(requests.length);
      placed.forEach((p, i) => {
        for (const o of obstacles) if (o.from < p.to && o.to > p.from) expect(p.height).toBeGreaterThan(o.height + 3);
        expect(p.height + 1.5 + 7).toBeLessThanOrEqual(top + 1e-9);
        for (const q of placed.slice(0, i)) {
          const apart = q.to <= p.from || p.to <= q.from;
          if (!apart) expect(Math.abs(q.height - p.height)).toBeGreaterThan(7);
        }
      });
    }
  });
});

describe('letters', () => {
  const make = (count: number, different: readonly (readonly [number, number])[]) => letters(
    count, allPairs(count).map(([a, b]) => ({ a, b, p: different.some(([x, y]) => x === a && y === b) ? 0.01 : 0.5 }) as Comparison), (c) => c.p < 0.05
  );
  it('are shared exactly by groups that do not differ', () => {
    expect(make(3, [])).toEqual(['a', 'a', 'a']);
    expect(make(3, [[0, 2]])).toEqual(['a', 'ab', 'b']);
    expect(make(4, [[0, 1], [0, 2], [0, 3], [1, 3]])).toEqual(['a', 'b', 'bc', 'c']);
    for (let seed = 1; seed <= 60; seed += 1) {
      const r = random(seed);
      const count = r.int(2, 12);
      const different = allPairs(count).filter(() => r.next() < 0.4);
      const found = make(count, different);
      for (const [a, b] of allPairs(count)) {
        const share = [...found[a]!].some((x) => found[b]!.includes(x));
        expect(share, `${seed}: ${a}, ${b}`).toBe(!different.some(([x, y]) => x === a && y === b));
      }
    }
  });
  it('start again in every set of groups that was compared', () => {
    const c = (a: number, b: number, p: number) => ({ a, b, p }) as Comparison;
    expect(letters(5, [c(0, 1, 0.01), c(2, 3, 0.5)], (x) => x.p < 0.05)).toEqual(['a', 'b', 'a', 'a', '']);
  });
});
