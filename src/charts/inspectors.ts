import type { ChartType } from '@core/chart/contract';
import { ForestInspector } from './forest/Inspector';
import { GroupsInspector } from './groups/Inspector';
import type { AnyInspector } from './inspector';
import { TimeInspector } from './timecourse/Inspector';

// Settings panels, kept apart from the registry so that the drawing code can
// run and be tested without any interface.
export const inspectors: Partial<Record<ChartType, AnyInspector>> = { forest: ForestInspector, groups: GroupsInspector, timecourse: TimeInspector };
