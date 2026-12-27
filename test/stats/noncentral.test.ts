import { describe, expect, it } from 'vitest';
import { noncentralTCdf, noncentralTQuantile } from '@core/stats/noncentral';
import reference from '../reference/agreement.json';
import { expectClose } from './close';

describe('noncentral t', () => {
  it('has the probabilities of pt', () => {
    for (const { t, df, ncp, p } of reference.nctCdf) expectClose(noncentralTCdf(t, df, ncp), p, 1e-9, `t ${t}, df ${df}, ncp ${ncp}`);
  });

  it('has the quantiles of qt, also where qt gives up precision', () => {
    for (const { p, df, ncp, q } of reference.nct) {
      expectClose(noncentralTQuantile(p, df, ncp), q, 1e-8, `p ${p}, df ${df}, ncp ${ncp}`);
      expectClose(noncentralTCdf(noncentralTQuantile(p, df, ncp), df, ncp), p, 1e-9);
    }
  });

  it('has no quantile outside 0 to 1', () => {
    expect(noncentralTQuantile(0, 5, 1)).toBeNaN();
    expect(noncentralTQuantile(1, 5, 1)).toBeNaN();
  });
});
