import type { ChartModule } from '@core/chart/contract';
import type { Recognised } from '@core/data/recognise';
import { adoptStudies } from '@core/meta/adopt';
import { recogniseStudies } from '@core/meta/recognise';
import { type ForestResult, forestCompute } from './compute';
import { forestDescribe } from './describe';
import { forestLayout } from './layout';
import { forestGallery } from './samples';
import { type ForestSpec, INPUTS, forestRoles, forestSpec } from './spec';

export const forest: ChartModule<ForestSpec, ForestResult> = {
  type: 'forest',
  name: 'Forest plot',
  spec: forestSpec,
  gallery: forestGallery,
  roles: forestRoles,
  recognise: (headers, body, spec) => recogniseStudies(headers, body, spec, INPUTS) as Recognised<ForestSpec>,
  compute: forestCompute,
  layout: forestLayout,
  describe: forestDescribe,
  editText: (spec, path, value) => {
    const key = path.replace(/^column\./, '');
    const known = spec.columns.find((c) => c.key === key);
    const columns = known
      ? spec.columns.map((c) => (c === known ? { ...c, title: value } : c))
      : [...spec.columns, { key, side: isLeft(key) ? 'left' as const : 'right' as const, title: value, show: true }];
    return { ...spec, columns };
  },
  adopt: (from) => adoptStudies(from) as Partial<ForestSpec>
};

const isLeft = (key: string): boolean => !['estimate', 'p', 'weight', 'interaction'].includes(key);
