import type { ComponentType } from 'react';
import type { AnyChart, BaseResult, Mapping } from '@core/chart/contract';
import type { Dataset } from '@core/data/dataset';
import type { FigureStyle } from '@core/style';

/** What a graph's settings panel is given. */
export interface InspectorProps<S, R extends BaseResult = BaseResult> {
  spec: S;
  /** Changes settings; undo and redraw take care of themselves. */
  set: (patch: Partial<S>) => void;
  result: R;
  style: FigureStyle;
  dataset: Dataset;
  mapping: Mapping;
  chart: AnyChart;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each graph has its own settings type
export type AnyInspector = ComponentType<InspectorProps<any, any>>;
