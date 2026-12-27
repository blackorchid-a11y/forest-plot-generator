import { seriesField } from '@core/chart/series';
import type { RoleDef } from '@core/data/dataset';
import { LEGEND_POSITIONS } from '@core/legend';
import { axisField, bool, type Infer, num, object, oneOf, optionalNum, record, str } from '@core/spec';

export const CURVES_BY = ['auto', 'markers', 'groups', 'both'] as const;
export const DIRECTIONS = ['auto', 'higher', 'lower'] as const;
export const COMPARISONS = ['none', 'overall', 'reference', 'pairs'] as const;
export const CUTOFFS = ['none', 'youden', 'topleft', 'sensitivity', 'specificity', 'value'] as const;
export const CUTOFF_LABELS = ['words', 'short', 'value', 'none'] as const;
export const INTERVALS = ['delong', 'logit', 'hanley', 'bootstrap'] as const;

/** Curves drawn at most: more than this cannot be told apart. */
export const MAX_CURVES = 8;

const legendPositions = LEGEND_POSITIONS.map((p) => p.value);

export const rocSpec = object({
  /** The outcome that counts as disease, as written in the table; blank for automatic. */
  positive: str(''),
  curvesBy: oneOf(CURVES_BY, 'auto'),
  /** Test to draw when the curves are groups of patients; blank for the first. */
  marker: str(''),
  /** For each test, which values point to disease. */
  directions: record(oneOf(DIRECTIONS, 'auto')),
  completeOnly: bool(false),

  level: oneOf([0.9, 0.95, 0.99] as const, 0.95),
  curve: oneOf(['empirical', 'smooth'] as const, 'empirical'),
  /** The observed steps behind a smooth curve. */
  showSteps: bool(true),
  interval: oneOf(INTERVALS, 'delong'),
  area: oneOf(['full', 'partial'] as const, 'full'),
  partialAxis: oneOf(['specificity', 'sensitivity'] as const, 'specificity'),
  partialFrom: num(0.9, { min: 0, max: 1 }),
  partialTo: num(1, { min: 0, max: 1 }),
  partialCorrected: bool(true),
  comparison: oneOf(COMPARISONS, 'overall'),

  cutoff: oneOf(CUTOFFS, 'none'),
  cutoffTarget: num(0.9, { min: 0, max: 1 }),
  /** Typed cut-offs, by test. */
  cutoffValues: record(optionalNum()),
  /** Curve to mark; blank for every curve. */
  cutoffFor: str(''),
  cutoffLabel: oneOf(CUTOFF_LABELS, 'short'),
  crosshair: bool(false),
  prevalence: optionalNum({ min: 0, max: 1 }),
  proportions: oneOf(['wilson', 'exact'] as const, 'wilson'),

  band: bool(false),
  bandFor: str(''),
  shade: bool(false),
  shadeFor: str(''),
  diagonal: bool(true),
  showArea: bool(true),
  showInterval: bool(true),
  showAreaP: bool(false),
  legend: oneOf(legendPositions, 'inside-bottom-right'),
  decimals: optionalNum({ min: 1, max: 4, integer: true }),

  axis: oneOf(['falsePositive', 'specificity'] as const, 'falsePositive'),
  percent: bool(false),
  x: axisField(),
  y: axisField(),
  box: bool(true),
  groups: seriesField()
});
export type RocSpec = Infer<typeof rocSpec>;

const OUTCOME: RoleDef = {
  key: 'outcome', label: 'Disease', kind: 'event', required: true,
  aliases: ['outcome', 'disease', 'diagnosis', 'status', 'case', 'goldstandard', 'referencestandard', 'reference', 'truth', 'diseasestatus',
    'event', 'death', 'dead', 'class', 'label', 'y', 'target', 'condition', 'response', 'enfermedad', 'diagnostico'],
  help: 'Whether the patient has the disease: 1 and 0, yes and no, or two names such as Malignant and Benign.'
};
const VALUE: RoleDef = {
  key: 'value', label: 'Test result', kind: 'number', required: true, multiple: true,
  aliases: ['value', 'test', 'marker', 'biomarker', 'score', 'result', 'testresult', 'predictor', 'probability', 'predictedprobability',
    'predicted', 'risk', 'riskscore', 'level', 'concentration', 'measurement', 'model', 'model1', 'model2', 'model3', 'x'],
  help: 'A measurement, score or predicted probability. Each column becomes a curve named after its heading.'
};
const GROUP: RoleDef = {
  key: 'group', label: 'Group', kind: 'category',
  aliases: ['group', 'subgroup', 'sex', 'gender', 'cohort', 'centre', 'center', 'site', 'arm', 'grupo'],
  help: 'Optional. Splits the patients, with a curve for each group.'
};

export const rocRoles = (): RoleDef[] => [OUTCOME, VALUE, GROUP];
