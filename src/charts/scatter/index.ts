import type { ChartModule } from '@core/chart/contract';
import { editSeries } from '@core/chart/series';
import { type ScatterResult, scatterCompute } from './compute';
import { scatterDescribe } from './describe';
import { scatterLayout } from './layout';
import { scatterGallery } from './samples';
import { scatterRoles, type ScatterSpec, scatterSpec } from './spec';

export const scatter: ChartModule<ScatterSpec, ScatterResult> = {
  type: 'scatter',
  name: 'Scatter plot',
  spec: scatterSpec,
  gallery: scatterGallery,
  roles: scatterRoles,
  compute: scatterCompute,
  compact: true,
  coloured: (r) => r.groups,
  layout: scatterLayout,
  describe: scatterDescribe,
  editText: (spec, path, value) => ({ ...spec, groups: editSeries(spec.groups, path, value) ?? spec.groups })
};
