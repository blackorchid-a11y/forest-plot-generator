import type { ChartModule } from '@core/chart/contract';
import { editSeries, styleSeries } from '@core/chart/series';
import { categoriesCompute, type CategoriesResult } from './compute';
import { categoriesDescribe } from './describe';
import { categoriesLayout, categoryTarget } from './layout';
import { recogniseCategories } from './recognise';
import { categoriesGallery } from './samples';
import { categoriesRoles, type CategoriesSpec, categoriesSpec } from './spec';

export const categories: ChartModule<CategoriesSpec, CategoriesResult> = {
  type: 'categories',
  name: 'Category bars',
  spec: categoriesSpec,
  gallery: categoriesGallery,
  roles: categoriesRoles,
  recognise: recogniseCategories,
  compute: categoriesCompute,
  coloured: (r) => (r.alongGroups && r.allCategories.length > 1 ? r.allCategories : r.allGroups),
  layout: categoriesLayout,
  describe: categoriesDescribe,
  editText: (spec, path, value) => {
    const prefix = categoryTarget('');
    if (path.startsWith(prefix)) {
      const name = path.slice(prefix.length);
      return { ...spec, categories: styleSeries(spec.categories, name, { label: value === name ? '' : value }) };
    }
    return { ...spec, groups: editSeries(spec.groups, path, value) ?? spec.groups };
  }
};
