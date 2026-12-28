import type { ChartModule } from '@core/chart/contract';
import { recogniseLayout } from '@core/data/recognise';
import { editSeries, styleSeries } from '@core/chart/series';
import { groupsCompute, type GroupsResult } from './compute';
import { groupsDescribe } from './describe';
import { groupsLayout } from './layout';
import { groupsGallery } from './samples';
import { GROUP, groupsRoles, type GroupsSpec, groupsSpec } from './spec';

export const groups: ChartModule<GroupsSpec, GroupsResult> = {
  type: 'groups',
  name: 'Group comparison',
  spec: groupsSpec,
  gallery: groupsGallery,
  roles: groupsRoles,
  recognise: (headers, body, spec) => recogniseLayout(headers, body, spec, { long: GROUP, label: 'A column for each group', anyCategory: true }),
  compute: groupsCompute,
  coloured: (r) => (r.clustered ? r.allSubgroups : r.allGroups),
  layout: groupsLayout,
  describe: groupsDescribe,
  editText: (spec, path, value) => {
    const named = editSeries(spec.groups, path, value);
    if (named) return { ...spec, groups: named };
    const name = path.replace(/^sub:/, '');
    return { ...spec, subgroups: styleSeries(spec.subgroups, name, { label: value === name ? '' : value }) };
  },
  // The same data as bars, boxes or violins: only the way it is drawn changes.
  adopt: (from) => {
    if (from.type !== 'groups') return {};
    const {
      input, spread, groups: names, subgroups, x, y, paired, test, compare, control, pairs, adjust, within, sumOfSquares, sphericity, geometric, level,
      decimals, brackets, bracketLabel, orientation, colorBy, color, legend
    } = groupsSpec.read(from.spec);
    return {
      input, spread, groups: names, subgroups, x, y, paired, test, compare, control, pairs, adjust, within, sumOfSquares, sphericity, geometric, level,
      decimals, brackets, bracketLabel, orientation, colorBy, color, legend
    };
  }
};
