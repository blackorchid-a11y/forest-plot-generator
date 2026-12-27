import type { ChartType } from '@core/chart/contract';
import { CategoriesInspector } from './categories/Inspector';
import { ForestInspector } from './forest/Inspector';
import { FunnelInspector } from './funnel/Inspector';
import type { AnyInspector } from './inspector';
import { ScatterInspector } from './scatter/Inspector';

// Settings panels, kept apart from the registry so that the drawing code can
// run and be tested without any interface.
export const inspectors: Partial<Record<ChartType, AnyInspector>> = {
  forest: ForestInspector,
  funnel: FunnelInspector,
  scatter: ScatterInspector,
  categories: CategoriesInspector
};
