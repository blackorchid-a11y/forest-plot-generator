import type { RoleDef } from '@core/data/dataset';
import {
  axisField, bool, color, type Infer, list, num, object, oneOf, optionalColor, optionalNum, str
} from '@core/spec';
import { isRatio } from '@core/stats/meta';

export const INPUTS = ['estimates', 'counts', 'means'] as const;
export const MEASURES = ['OR', 'RR', 'HR', 'IRR', 'RD', 'PETO', 'MD', 'SMD', 'BETA', 'CUSTOM_RATIO', 'CUSTOM_DIFF'] as const;
export const ANALYSES = ['none', 'pool', 'leaveOneOut', 'cumulative'] as const;
export const METHODS = ['reml', 'dl', 'pm', 'fixed', 'mh', 'peto'] as const;
export const SORTS = ['table', 'label', 'estimate', 'weight'] as const;
export const COLOR_MODES = ['single', 'significance', 'subgroup'] as const;
export const SIZE_MODES = ['weight', 'equal'] as const;

export type ForestInput = (typeof INPUTS)[number];
export type ForestMeasure = (typeof MEASURES)[number];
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

export const isRatioMeasure = (measure: ForestMeasure): boolean =>
  measure === 'CUSTOM_RATIO' || (measure !== 'BETA' && measure !== 'CUSTOM_DIFF' && isRatio(measure));

export const MEASURE_NAMES: Record<ForestMeasure, { short: string; long: string }> = {
  OR: { short: 'OR', long: 'Odds ratio' },
  RR: { short: 'RR', long: 'Risk ratio' },
  HR: { short: 'HR', long: 'Hazard ratio' },
  IRR: { short: 'IRR', long: 'Incidence rate ratio' },
  RD: { short: 'RD', long: 'Risk difference' },
  PETO: { short: 'Peto OR', long: 'Peto odds ratio' },
  MD: { short: 'MD', long: 'Mean difference' },
  SMD: { short: 'SMD', long: 'Standardised mean difference' },
  BETA: { short: '*β*', long: 'Regression coefficient' },
  CUSTOM_RATIO: { short: 'Ratio', long: 'Ratio' },
  CUSTOM_DIFF: { short: 'Difference', long: 'Difference' }
};

/** Measures that make sense for each kind of input. */
export const MEASURES_FOR: Record<ForestInput, ForestMeasure[]> = {
  estimates: ['OR', 'RR', 'HR', 'IRR', 'RD', 'MD', 'SMD', 'BETA', 'CUSTOM_RATIO', 'CUSTOM_DIFF'],
  counts: ['OR', 'RR', 'RD', 'PETO'],
  means: ['MD', 'SMD']
};

export const measureShort = (spec: ForestSpec): string => spec.measureLabel.trim() || MEASURE_NAMES[spec.measure].short;
export const measureLong = (spec: ForestSpec): string => spec.measureLabel.trim() || MEASURE_NAMES[spec.measure].long;

const LABEL: RoleDef = {
  key: 'label', label: 'Name', kind: 'text', required: true, width: 'wide',
  aliases: ['study', 'variable', 'studyname', 'name', 'label', 'outcome', 'trial', 'author', 'studyid', 'factor', 'predictor',
    'covariate', 'characteristic', 'term', 'parameter', 'estudio'],
  help: 'Study, risk factor or subgroup shown at the start of the row.'
};
const SUBGROUP: RoleDef = {
  key: 'subgroup', label: 'Section', kind: 'category',
  aliases: ['group', 'section', 'subgroup', 'category', 'class', 'heading', 'domain', 'grupo'],
  help: 'Rows with the same section are listed together under its name.'
};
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

const countRole = (key: string, label: string, aliases: string[]): RoleDef =>
  ({ key, label, kind: 'number', required: true, width: 'narrow', aliases });

export function forestRoles(spec: ForestSpec): RoleDef[] {
  if (spec.input === 'counts') {
    return [
      LABEL,
      countRole('e1', `Events, ${spec.arm1}`, ['events1', 'eventstreatment', 'eventst', 'eventse', 'tpos', 'ai', 'evente', 'eventsintervention',
        'treatmentevents', 'interventionevents', 'eventsexperimental', 'e1']),
      countRole('n1', `Total, ${spec.arm1}`, ['total1', 'totaltreatment', 'n1', 'n1i', 'ne', 'nt', 'totalintervention', 'treatmenttotal',
        'interventiontotal', 'ntreatment', 'totalexperimental', 'nexperimental']),
      countRole('e2', `Events, ${spec.arm2}`, ['events2', 'eventscontrol', 'eventsc', 'cpos', 'ci', 'eventc', 'controlevents', 'e2',
        'eventsplacebo']),
      countRole('n2', `Total, ${spec.arm2}`, ['total2', 'totalcontrol', 'n2', 'n2i', 'nc', 'controltotal', 'ncontrol', 'totalplacebo']),
      SUBGROUP, INTERACTION, EXTRA
    ];
  }
  if (spec.input === 'means') {
    return [
      LABEL,
      countRole('m1', `Mean, ${spec.arm1}`, ['mean1', 'meantreatment', 'm1', 'm1i', 'meane', 'meant', 'treatmentmean', 'meanintervention']),
      countRole('sd1', `SD, ${spec.arm1}`, ['sd1', 'sdtreatment', 'sd1i', 'sde', 'sdt', 'treatmentsd', 'sdintervention']),
      countRole('n1', `N, ${spec.arm1}`, ['n1', 'ntreatment', 'n1i', 'ne', 'nt', 'treatmentn', 'nintervention', 'total1']),
      countRole('m2', `Mean, ${spec.arm2}`, ['mean2', 'meancontrol', 'm2', 'm2i', 'meanc', 'controlmean', 'meanplacebo']),
      countRole('sd2', `SD, ${spec.arm2}`, ['sd2', 'sdcontrol', 'sd2i', 'sdc', 'controlsd', 'sdplacebo']),
      countRole('n2', `N, ${spec.arm2}`, ['n2', 'ncontrol', 'n2i', 'nc', 'controln', 'nplacebo', 'total2']),
      SUBGROUP, INTERACTION, EXTRA
    ];
  }
  return [
    LABEL,
    {
      key: 'estimate', label: 'Estimate', kind: 'number', required: true, interval: ['low', 'high'],
      aliases: ['or', 'oddsratio', 'rr', 'riskratio', 'relativerisk', 'hr', 'hazardratio', 'irr', 'estimate', 'effect', 'effectsize', 'point',
        'pointestimate', 'es', 'md', 'smd', 'rd', 'beta', 'b', 'coef', 'coefficient', 'expb', 'expcoef', 'aor', 'ahr', 'arr'],
      help: 'OR, RR, HR, mean difference and so on. “1.52 (1.20–1.90)” fills all three columns.'
    },
    {
      key: 'low', label: 'Lower CI', kind: 'number', required: true,
      aliases: ['lower', 'lowerci', 'cilower', 'lcl', 'lci', 'lower95', 'l95', 'ci95lower', 'lowerlimit', 'lowerbound', 'll', 'lb', 'low',
        'cilow', 'lowci', 'lower95ci', '95cilower', 'lower95cl', 'conflow', '25', 'infci']
    },
    {
      key: 'high', label: 'Upper CI', kind: 'number', required: true,
      aliases: ['upper', 'upperci', 'ciupper', 'ucl', 'uci', 'upper95', 'u95', 'ci95upper', 'upperlimit', 'upperbound', 'ul', 'ub', 'high',
        'cihigh', 'highci', 'cihi', 'upper95ci', '95ciupper', 'upper95cl', 'confhigh', '975', 'supci']
    },
    P,
    { key: 'n', label: 'N', kind: 'number', aliases: ['n', 'samplesize', 'sample', 'size', 'participants', 'patients', 'total', 'ntotal'], width: 'narrow',
      help: 'Number of participants, shown as its own column.' },
    SUBGROUP, INTERACTION, EXTRA
  ];
}
