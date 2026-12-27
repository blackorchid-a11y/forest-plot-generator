import type { RoleDef } from '@core/data/dataset';
import {
  axisField, bool, color, type Infer, list, num, object, oneOf, optionalColor, optionalNum, str
} from '@core/spec';
import { LABEL_ROLE, numberRoles, SUBGROUP_ROLE } from '@core/meta/roles';
import { type Measure, MEASURES, METHODS } from '@core/meta/studies';

export const INPUTS = ['estimates', 'counts', 'means'] as const;
export const ANALYSES = ['none', 'pool', 'leaveOneOut', 'cumulative'] as const;
export const SORTS = ['table', 'label', 'estimate', 'weight'] as const;
export const COLOR_MODES = ['single', 'significance', 'subgroup'] as const;
export const SIZE_MODES = ['weight', 'equal'] as const;

export type ForestInput = (typeof INPUTS)[number];
export type ForestMeasure = Measure;
export type ForestAnalysis = (typeof ANALYSES)[number];

/** Built-in columns; the user's own are "extra:<column id>". */
export const COLUMN_KEYS = [
  'label', 'events1', 'events2', 'mean1', 'mean2', 'n', 'estimate', 'p', 'weight', 'interaction'
] as const;
export type ColumnKey = (typeof COLUMN_KEYS)[number];

const columnField = object({
  key: str(''),
  side: oneOf(['left', 'right'] as const, 'right'),
  /** Blank for the automatic heading. */
  title: str(''),
  show: bool(true)
});
export type ColumnSetting = Infer<typeof columnField>;

export const forestSpec = object({
  input: oneOf(INPUTS, 'estimates'),
  measure: oneOf(MEASURES, 'OR'),
  measureLabel: str(''),
  level: oneOf([0.9, 0.95, 0.99] as const, 0.95),
  /** Level of the intervals in the table. */
  typedLevel: oneOf([0.9, 0.95, 0.99] as const, 0.95),
  arm1: str('Treatment'),
  arm2: str('Control'),

  analysis: oneOf(ANALYSES, 'none'),
  method: oneOf(METHODS, 'reml'),
  hartungKnapp: bool(false),
  prediction: bool(false),
  showHeterogeneity: bool(true),
  showOverallTest: bool(false),
  poolSubgroups: bool(true),
  showOverall: bool(true),
  subgroupTest: bool(true),
  interaction: bool(false),
  overallLabel: str(''),

  sort: oneOf(SORTS, 'table'),
  sortDescending: bool(false),
  /** Order and settings of the columns the user has touched; others follow. */
  columns: list(columnField, () => [], 60),
  decimals: optionalNum({ min: 0, max: 5, integer: true }),

  axis: axisField({ scale: 'log' }),
  showAxisTitle: bool(true),
  showNull: bool(true),
  nullValue: optionalNum(),
  pooledLine: bool(true),
  favoursLeft: str(''),
  favoursRight: str(''),

  colorMode: oneOf(COLOR_MODES, 'single'),
  color: optionalColor(),
  mutedColor: color('#8A929B'),
  summaryColor: optionalColor(),
  sizeMode: oneOf(SIZE_MODES, 'weight'),
  marker: oneOf(['square', 'circle', 'diamond'] as const, 'square'),
  markerScale: num(1, { min: 0.4, max: 2.5 }),
  caps: bool(false),
  rowSpacing: num(1, { min: 0.7, max: 2.5 }),
  stripes: bool(false),
  rules: bool(true),
  indent: bool(true)
});
export type ForestSpec = Infer<typeof forestSpec>;

export { isRatioMeasure, MEASURE_NAMES, measureLong, MEASURES_FOR, measureShort } from '@core/meta/studies';

const EXTRA: RoleDef = {
  key: 'extra', label: 'Text column', kind: 'text', multiple: true, aliases: [],
  help: 'Shown in the figure exactly as typed.'
};
const INTERACTION: RoleDef = {
  key: 'pInteraction', label: 'P for interaction', kind: 'number',
  aliases: ['pinteraction', 'pforinteraction', 'interaction', 'interactionp', 'pint'],
  help: 'Optional. Calculated from the rows of each section when left out.'
};
const P: RoleDef = {
  key: 'p', label: 'P value', kind: 'number', aliases: ['p', 'pvalue', 'pval', 'sig', 'significance', 'prz', 'pvalor'],
  help: 'Optional. Calculated from the interval when left out.'
};

export function forestRoles(spec: ForestSpec): RoleDef[] {
  const numbers = numberRoles(spec);
  const own = spec.input === 'estimates'
    ? numbers.flatMap((role) => (role.key === 'n' ? [P, { ...role, help: 'Number of participants, shown as its own column.' }] : [role])) : numbers;
  return [LABEL_ROLE, ...own, SUBGROUP_ROLE, INTERACTION, EXTRA];
}
