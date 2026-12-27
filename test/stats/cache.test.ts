import { describe, expect, it } from 'vitest';
import { fingerprint, remember } from '@core/stats/cache';

describe('remembering slow results', () => {
  it('works a result out once, and again only for another key', () => {
    let runs = 0;
    const make = () => { runs += 1; return { runs }; };
    const first = remember('cache test a', make);
    expect(remember('cache test a', make)).toBe(first);
    expect(remember('cache test b', make)).not.toBe(first);
    expect(runs).toBe(2);
  });

  it('forgets what has not been used for longest', () => {
    let runs = 0;
    const make = () => (runs += 1);
    remember('cache test old', make);
    for (let i = 0; i < 200; i += 1) remember(`cache test ${i}`, () => i);
    remember('cache test old', make);
    expect(runs).toBe(2);
  });

  it('tells lists of numbers apart', () => {
    const lists = [[], [0], [0, 0], [1, 2, 3], [3, 2, 1], [1, 2, 3.0000001], [NaN], [1e300, -1e300]];
    expect(new Set(lists.map((l) => fingerprint(l))).size).toBe(lists.length);
    expect(fingerprint([1, 2, 3])).toBe(fingerprint(Float64Array.from([1, 2, 3])));
  });
});
