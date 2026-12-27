import type { ChartModule } from '@core/chart/contract';
import { editSeries } from '@core/chart/series';
import { timeCompute, type TimeResult } from './compute';
import { timeDescribe } from './describe';
import { timeLayout } from './layout';
import { timeGallery } from './samples';
import { timeRoles, type TimeSpec, timeSpec } from './spec';

export const timecourse: ChartModule<TimeSpec, TimeResult> = {
  type: 'timecourse',
  name: 'Time course',
  spec: timeSpec,
  gallery: timeGallery,
  roles: timeRoles,
  compute: timeCompute,
  layout: timeLayout,
  describe: timeDescribe,
  editText: (spec, path, value) => {
    const groups = editSeries(spec.groups, path, value);
    return groups ? { ...spec, groups } : spec;
  }
};
