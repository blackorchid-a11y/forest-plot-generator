import { expect, it } from 'vitest';
import { unitOf, withoutUnit } from '@core/format/units';

it('finds the unit at the end of a heading', () => {
  const cases: [string, string, string][] = [
    ['Troponin (ng/L)', 'Troponin', 'ng/L'], ['Weight [kg] ', 'Weight', 'kg'], ['Saturation (%)', 'Saturation', '%'], ['Systolic (mmHg)', 'Systolic', 'mmHg'],
    ['Score (corrected)', 'Score (corrected)', ''], ['Model (2)', 'Model (2)', ''], ['Age', 'Age', ''], ['', '', '']
  ];
  for (const [heading, name, unit] of cases) expect([withoutUnit(heading), unitOf(heading)]).toEqual([name, unit]);
});
