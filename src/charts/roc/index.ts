import type { ChartModule } from '@core/chart/contract';
import { editSeries } from '@core/chart/series';
import { rocCompute, type RocResult } from './compute';
import { rocDescribe } from './describe';
import { rocLayout } from './layout';
import { rocGallery } from './samples';
import { rocRoles, type RocSpec, rocSpec } from './spec';

export const roc: ChartModule<RocSpec, RocResult> = {
  type: 'roc',
  name: 'ROC curve',
  spec: rocSpec,
  gallery: rocGallery,
  roles: rocRoles,
  compute: rocCompute,
  compact: true,
  coloured: (r) => r.names,
  layout: rocLayout,
  describe: rocDescribe,
  editText: (spec, path, value) => {
    const groups = editSeries(spec.groups, path, value);
    return groups ? { ...spec, groups } : spec;
  }
};
