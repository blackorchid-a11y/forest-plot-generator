import type { ChartModule } from '@core/chart/contract';
import { editSeries } from '@core/chart/series';
import { adoptStudies } from '@core/meta/adopt';
import { recogniseStudies } from '@core/meta/recognise';
import { STUDY_INPUTS } from '@core/meta/studies';
import { type FunnelResult, funnelCompute } from './compute';
import { funnelDescribe } from './describe';
import { funnelLayout } from './layout';
import { funnelGallery } from './samples';
import { funnelRoles, type FunnelSpec, funnelSpec } from './spec';

export const funnel: ChartModule<FunnelSpec, FunnelResult> = {
  type: 'funnel',
  name: 'Funnel plot',
  spec: funnelSpec,
  gallery: funnelGallery,
  roles: funnelRoles,
  recognise: (headers, body, spec) => recogniseStudies(headers, body, spec, STUDY_INPUTS),
  compute: funnelCompute,
  compact: true,
  coloured: (r) => r.groups,
  layout: funnelLayout,
  describe: funnelDescribe,
  editText: (spec, path, value) => ({ ...spec, groups: editSeries(spec.groups, path, value) ?? spec.groups }),
  adopt: (from) => adoptStudies(from) as Partial<FunnelSpec>
};
