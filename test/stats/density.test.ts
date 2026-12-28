import { expect, it } from 'vitest';
import { kernelDensity, ruleOfThumb, sheatherJones } from '@core/stats/density';
import reference from '../reference/density.json';
import { expectClose } from './close';

for (const [name, r] of Object.entries(reference)) {
  it(`bandwidths and curve match R: ${name}`, () => {
    expectClose(ruleOfThumb(r.x), r.nrd0);
    const sj = sheatherJones(r.x);
    if (r.sj < 0) expect(sj).toBeNull();
    else expectClose(sj, r.sj, 1e-6);
    kernelDensity(r.x, r.nrd0, r.at).forEach((v, i) => expectClose(v, r.y[i]!, 1e-6, `at ${r.at[i]}`));
  });
}
