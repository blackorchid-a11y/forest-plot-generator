import { describe, expect, it } from 'vitest';
import { shapiroWilk } from '@core/stats/normality';
import reference from '../reference/normality.json';
import { expectClose } from './close';

describe('Shapiro-Wilk test', () => {
  it.each(Object.entries(reference))('matches shapiro.test: %s', (_, { x, w, p }) => {
    const own = shapiroWilk(x)!;
    expectClose(own.w, w, 1e-9, 'W');
    expectClose(own.p, p, 1e-6, 'P');
  });

  it('does not depend on order, place or scale', () => {
    const x = reference.eleven.x;
    const { w } = shapiroWilk(x)!;
    expectClose(shapiroWilk([...x].reverse())!.w, w, 1e-12);
    expectClose(shapiroWilk(x.map((v) => 1e6 + v * 1e-3))!.w, w, 1e-6);
    expectClose(shapiroWilk(x.map((v) => -v))!.w, w, 1e-12);
  });

  it('is not defined for two values, equal values or more than 5,000', () => {
    expect(shapiroWilk([1, 2])).toBeNull();
    expect(shapiroWilk([3, 3, 3, 3])).toBeNull();
    expect(shapiroWilk(Array.from({ length: 5001 }, (_, i) => i))).toBeNull();
  });
});
