import type { ChartType } from '@core/chart/contract';
import { AgreementInspector } from './agreement/Inspector';
import { ForestInspector } from './forest/Inspector';
import type { AnyInspector } from './inspector';
import { RocInspector } from './roc/Inspector';
import { SurvivalInspector } from './survival/Inspector';

// Settings panels, kept apart from the registry so that the drawing code can
// run and be tested without any interface.
export const inspectors: Partial<Record<ChartType, AnyInspector>> = { forest: ForestInspector, survival: SurvivalInspector, roc: RocInspector, agreement: AgreementInspector };
