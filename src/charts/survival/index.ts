import type { ChartModule } from '@core/chart/contract';
import { editSeries } from '@core/chart/series';
import { survivalCompute, type SurvivalResult } from './compute';
import { survivalDescribe } from './describe';
import { survivalLayout } from './layout';
import { survivalGallery } from './samples';
import { survivalRoles, type SurvivalSpec, survivalSpec } from './spec';

export const survival: ChartModule<SurvivalSpec, SurvivalResult> = {
  type: 'survival',
  name: 'Survival curve',
  spec: survivalSpec,
  gallery: survivalGallery,
  roles: survivalRoles,
  compute: survivalCompute,
  coloured: (r, s) => (s.kind === 'competing' && r.allGroups.length < 2 ? r.outcomes.map((o) => o.name) : r.allGroups),
  layout: survivalLayout,
  describe: survivalDescribe,
  editText: (spec, path, value) => {
    const groups = editSeries(spec.groups, path, value);
    if (groups) return { ...spec, groups };
    const causes = path.startsWith('cause:') ? editSeries(spec.causes, path.replace('cause:', 'series:'), value) : null;
    return causes ? { ...spec, causes } : spec;
  }
};
