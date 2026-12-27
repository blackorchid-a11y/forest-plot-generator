import type { ChartType } from '@core/chart/contract';
import { AgreementInspector } from './agreement/Inspector';
import { CategoriesInspector } from './categories/Inspector';
import { ForestInspector } from './forest/Inspector';
import { FunnelInspector } from './funnel/Inspector';
import { GroupsInspector } from './groups/Inspector';
import type { AnyInspector } from './inspector';
import { RocInspector } from './roc/Inspector';
import { ScatterInspector } from './scatter/Inspector';
import { SurvivalInspector } from './survival/Inspector';
import { TimeInspector } from './timecourse/Inspector';

// Settings panels, kept apart from the registry so that the drawing code can
// run and be tested without any interface.
export const inspectors: Partial<Record<ChartType, AnyInspector>> = {
  forest: ForestInspector, funnel: FunnelInspector, survival: SurvivalInspector, roc: RocInspector, groups: GroupsInspector, categories: CategoriesInspector, timecourse: TimeInspector, scatter: ScatterInspector, agreement: AgreementInspector
};
