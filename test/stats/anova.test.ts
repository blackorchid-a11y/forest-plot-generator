import { describe, expect, it } from 'vitest';
import { contrasts, crossedAnova, mixedAnova, repeatedAnova, type Term, twoWayAnova, type WithinTerm } from '@core/stats/anova';
import { momentsOf } from '@core/stats/compare';
import reference from '../reference/anova.json';
import { expectClose } from './close';

type Expected = Record<'f' | 'df1' | 'df2' | 'p' | 'gg' | 'hf' | 'pGG' | 'pHF' | 'eta2', number>;
const KEYS = ['f', 'df1', 'df2', 'p', 'gg', 'hf', 'pGG', 'pHF', 'eta2'] as const;
const checkWithin = (t: WithinTerm | null, r: Expected, label: string) => KEYS.forEach((key) => expectClose(t![key], r[key], 1e-6, `${label} ${key}`));
const checkTerm = (t: Term, r: { f: number; p: number; eta2: number }, label: string) =>
  (['f', 'p', 'eta2'] as const).forEach((key) => expectClose(t[key], r[key], 1e-6, `${label} ${key}`));

describe('two factors', () => {
  for (const [name, r] of Object.entries(reference.twoWay)) {
    it(`match drop1 (type III) and nested models (type II): ${name}`, () => {
      const cells = r.cells.map((row) => row.map(momentsOf));
      const three = twoWayAnova(cells, 3)!;
      checkTerm(three.a, r.III.a, 'a');
      checkTerm(three.b, r.III.b, 'b');
      checkTerm(three.interaction, r.III.ab, 'interaction');
      expectClose(three.mse, r.mse);
      expect(three.dfError).toBe(r.dfError);
      const two = twoWayAnova(cells, 2)!;
      checkTerm(two.a, r.II.a, 'a II');
      checkTerm(two.b, r.II.b, 'b II');
    });
  }
  it('need every combination and something left to judge the error by', () => {
    const cell = momentsOf([1, 2, 3]);
    expect(twoWayAnova([[cell, cell], [cell, momentsOf([])]])).toBeNull();
    expect(twoWayAnova([[momentsOf([1]), momentsOf([2])], [momentsOf([3]), momentsOf([5])]])).toBeNull();
  });
});

describe('repeated measures', () => {
  for (const [name, r] of Object.entries(reference.repeated)) {
    it(`match anova.mlm and mauchly.test: ${name}`, () => {
      const test = repeatedAnova(r.rows)!;
      checkWithin(test, r, name);
      if (r.rows[0]!.length > 2) {
        expectClose(test.mauchly!.w, r.w, 1e-6, 'W');
        expectClose(test.mauchly!.p, r.pMauchly, 1e-6, 'Mauchly P');
      } else expect(test.mauchly).toBeNull();
    });
  }
  for (const [name, r] of Object.entries(reference.mixed)) {
    it(`match aov and type III tests with groups: ${name}`, () => {
      const test = mixedAnova(r.parts)!;
      checkTerm(test.group, r.group, 'group');
      checkWithin(test.time, r.time, 'time');
      checkWithin(test.interaction, r.interaction, 'interaction');
    });
  }
  it('match aov with two factors within subjects', () => {
    const test = crossedAnova(reference.crossed.rows, 2, 3)!;
    checkWithin(test.a, reference.crossed.a, 'a');
    checkWithin(test.b, reference.crossed.b, 'b');
    checkWithin(test.interaction, reference.crossed.ab, 'interaction');
  });
  it('are not defined when nothing varies', () => {
    expect(repeatedAnova([[1, 2, 3], [2, 3, 4]])).toBeNull();
    expect(repeatedAnova([[1, 2]])).toBeNull();
    expect(mixedAnova([[[1, 2]], [[2, 3]]])).toBeNull();
  });
});

it('contrasts are orthonormal and add up to nothing', () => {
  const c = contrasts(5);
  c.forEach((p, i) => {
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(0, 12);
    c.forEach((q, j) => expect(p.reduce((a, v, k) => a + v * q[k]!, 0)).toBeCloseTo(i === j ? 1 : 0, 12));
  });
});
