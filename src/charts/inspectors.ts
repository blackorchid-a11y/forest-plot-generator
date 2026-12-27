import type { ChartType } from '@core/chart/contract';
import { CategoriesInspector } from './categories/Inspector';
import { AgreementInspector } from './agreement/Inspector';
import { ForestInspector } from './forest/Inspector';
import { FunnelInspector } from './funnel/Inspector';
import type { AnyInspector } from './inspector';
import { ScatterInspector } from './scatter/Inspector';
import { RocInspector } from './roc/Inspector';
import { SurvivalInspector } from './survival/Inspector';

// Settings panels, kept apart from the registry so that the drawing code can
// run and be tested without any interface.
export const inspectors: Partial<Record<ChartType, AnyInspector>> = {
  forest: ForestInspector, funnel: FunnelInspector, survival: SurvivalInspector, roc: RocInspector, categories: CategoriesInspector, scatter: ScatterInspector, agreement: AgreementInspector
};
