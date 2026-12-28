import { expect, test } from 'vitest';
import * as d from '@core/stats/distributions';
import reference from '../reference/distributions.json';
import { expectClose } from './close';

const near = (actual: number, expected: number, label: string, tolerance = 1e-9) => expectClose(actual, expected, tolerance, label);

test('normal distribution matches R', () => {
  for (const r of reference.normalUpper) near(d.normalUpper(r.z), r.p, `z=${r.z}`);
  for (const r of reference.normalQuantile) near(d.normalQuantile(r.p), r.z, `p=${r.p}`);
});

test('chi-square distribution matches R', () => {
  for (const r of reference.chiSquareUpper) near(d.chiSquareUpper(r.x, r.df), r.p, `x=${r.x} df=${r.df}`);
  for (const r of reference.chiSquareQuantile) near(d.chiSquareQuantile(r.p, r.df), r.x, `p=${r.p} df=${r.df}`);
});

test('t and F distributions match R', () => {
  for (const r of reference.tTwoSided) near(d.tTwoSided(r.t, r.df), r.p, `t=${r.t} df=${r.df}`);
  for (const r of reference.tQuantile) near(d.tQuantile(r.p, r.df), r.t, `p=${r.p} df=${r.df}`);
  for (const r of reference.fUpper) near(d.fUpper(r.f, r.df1, r.df2), r.p, `F=${r.f} (${r.df1}, ${r.df2})`);
});

test('beta quantiles match R', () => {
  for (const r of reference.betaQuantile) near(d.betaQuantile(r.p, r.a, r.b), r.x, `beta(${r.a}, ${r.b}) at ${r.p}`, 1e-8);
});

test('the studentised range matches R', () => {
  for (const r of reference.tukeyUpper) near(d.tukeyUpper(r.q, r.k, r.df), r.p, `q=${r.q} k=${r.k} df=${r.df}`, 1e-6);
});

test('the seeded generator repeats itself and stays in [0, 1)', () => {
  const a = d.seededRandom(7);
  const b = d.seededRandom(7);
  const values = Array.from({ length: 1000 }, a);
  expect(values).toEqual(Array.from({ length: 1000 }, b));
  expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
});
