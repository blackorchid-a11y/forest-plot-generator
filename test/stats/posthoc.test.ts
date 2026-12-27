import { describe, expect, it } from 'vitest';
import { momentsOf, oneWayAnova, welchT } from '@core/stats/compare';
import { tukeyQuantile } from '@core/stats/distributions';
import { adjust, allPairs, conover, dunn, dunnett, dunnettCdf, gamesHowell, nemenyi, pooledT, tukey } from '@core/stats/posthoc';
import { friedman, kruskalWallis } from '@core/stats/ranks';
import reference from '../reference/posthoc.json';
import { expectClose } from './close';

describe('comparisons after ANOVA and Kruskal-Wallis', () => {
  for (const [name, r] of Object.entries(reference.oneWay)) {
    const values = Object.values(r.groups);
    const groups = values.map(momentsOf);
    const pairs = allPairs(groups.length);
    const { mse, df2 } = oneWayAnova(groups)!;
    it(`Tukey and Games-Howell match TukeyHSD and ptukey: ${name}`, () => {
      tukey(groups).forEach((t, i) => [t!.difference, t!.low, t!.high, t!.p].forEach((v, j) => expectClose(v, r.tukey[i]![j]!, 1e-6, `Tukey ${i} ${j}`)));
      // ptukey and qtukey are only good to about 1 in 10,000 for the few degrees of freedom of a small group.
      gamesHowell(groups).forEach((t, i) => [t!.difference, t!.low, t!.high, t!.p].forEach((v, j) => expectClose(v, r.games[i]![j]!, 1e-4, `Games ${i} ${j}`)));
    });
    it(`Dunnett matches its integral, and multcomp as far as that is exact: ${name}`, () => {
      const cdf = dunnettCdf(groups.map((g) => g.n), 0, df2);
      expectClose(cdf(r.dunnett.q), 0.95, 1e-7);
      dunnett(groups, 0).forEach((t, i) => {
        expectClose(t!.statistic, r.dunnett.t[i]!);
        expectClose(t!.p, r.dunnett.p[i]!, 1e-6, `Dunnett ${i}`);
        expect(Math.abs(t!.p - r.dunnett.multcomp[i]!)).toBeLessThan(1e-5);
        expect(Math.abs(t!.p - r.dunnett.desctools[i]!)).toBeLessThan(5e-4);
        expectClose((t!.high! - t!.low!) / 2 / (t!.difference! / t!.statistic), r.dunnett.q, 1e-6, 'critical value');
      });
    });
    it(`pairwise t tests match pairwise.t.test: ${name}`, () => {
      pooledT(groups, mse, df2, pairs, 'holm').forEach((t, i) => expectClose(t!.p, r.pooledHolm[i]!, 1e-6, `Holm ${i}`));
      pooledT(groups, mse, df2, pairs, 'none').forEach((t, i) => expectClose(t!.p, r.pooled[i]!, 1e-6, `plain ${i}`));
      adjust(pairs.map(([a, b]) => welchT(groups[a]!, groups[b]!)!.p), 'bonferroni').forEach((p, i) => expectClose(p, r.welchBonferroni[i]!, 1e-6, `Welch ${i}`));
    });
    it(`Dunn matches dunn.test and DunnTest: ${name}`, () => {
      const test = kruskalWallis(values)!;
      const sizes = values.map((v) => v.length);
      dunn(test, sizes, pairs, 'none').forEach((t, i) => {
        expectClose(Math.abs(t.statistic), Math.abs(r.dunnZ[i]!), 1e-6, `z ${i}`);
        expectClose(t.p, r.dunnP[i]!, 1e-6, `P ${i}`);
      });
      dunn(test, sizes, pairs, 'holm').forEach((t, i) => expectClose(t.p, r.dunnHolm[i]!, 1e-6, `Holm ${i}`));
      dunn(test, sizes, pairs, 'bonferroni').forEach((t, i) => expectClose(t.p, r.dunnBonferroni[i]!, 1e-6, `Bonferroni ${i}`));
    });
  }
  it('with one comparison Dunnett is the t test', () => {
    const groups = [[1, 2, 4, 3], [3, 5, 4, 7, 6]].map(momentsOf);
    expectClose(dunnett(groups, 0)[0]!.p, oneWayAnova(groups)!.p, 1e-6);
    expect(tukey([momentsOf([1, 1]), momentsOf([2, 2])])).toEqual([null]);
  });
});

describe('Friedman', () => {
  for (const [name, r] of Object.entries(reference.friedman)) {
    it(`matches friedman.test, Nemenyi and Conover: ${name}`, () => {
      const test = friedman(r.rows)!;
      expectClose(test.chi2, r.chi2);
      expectClose(test.p, r.p);
      expectClose(test.effect, r.w);
      const pairs = allPairs(r.rows[0]!.length);
      nemenyi(test, pairs).forEach((t, i) => expectClose(t.p, r.nemenyi[i]!, 1e-6, `Nemenyi ${i}`));
      conover(test, pairs, 'none').forEach((t, i) => expectClose(t!.p, r.conover[i]!, 1e-6, `Conover ${i}`));
    });
  }
  it('needs ranks that differ', () => {
    expect(friedman([[1, 1, 1], [2, 2, 2]])).toBeNull();
    expect(friedman([[1, 2, 3]])).toBeNull();
  });
});

it('quantiles of the studentised range match its definition', () => {
  for (const r of reference.tukeyQuantile) expectClose(tukeyQuantile(r.p, r.k, r.df < 0 ? Infinity : r.df), r.q, 1e-6, JSON.stringify(r));
});
