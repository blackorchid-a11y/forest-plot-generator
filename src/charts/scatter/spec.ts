import { seriesField } from '@core/chart/series';
import { TEXT_PLACES } from '@core/chart/statText';
import type { RoleDef } from '@core/data/dataset';
import { legendField } from '@core/legend';
import { axisField, bool, type Infer, num, object, oneOf, optionalColor, optionalNum, str } from '@core/spec';

export const CORRELATIONS = ['none', 'pearson', 'spearman', 'kendall'] as const;
export const FITS = ['none', 'linear', 'quadratic', 'cubic', 'loess', 'deming', 'passing'] as const;
export const BANDS = ['none', 'confidence', 'prediction', 'both'] as const;

export type FitShape = Exclude<(typeof FITS)[number], 'none'>;

export const scatterSpec = object({
  correlation: oneOf(CORRELATIONS, 'pearson'),
  fit: oneOf(FITS, 'linear'),
  /** LOESS: share of the points used at each place, and the curve fitted there. */
  span: num(0.75, { min: 0.2, max: 1 }),
  loessDegree: oneOf([1, 2] as const, 2),
  /** Deming: error variance of y divided by that of x. */
  errorRatio: num(1, { min: 0.01, max: 100 }),
  /** Use the size column as weights in the regression. */
  weighted: bool(false),
  /** A line for each group, or one for all points together. */
  perGroup: bool(true),
  level: oneOf([0.9, 0.95, 0.99] as const, 0.95),

  band: oneOf(BANDS, 'confidence'),
  /** Draw the line across the whole axis instead of only over the data. */
  extend: bool(false),
  identity: bool(false),
  /** Positions of reference lines, as typed. */
  refX: str(''),
  refY: str(''),
  rug: bool(false),
  labels: bool(true),

  text: object({
    r: bool(true), p: bool(true), ci: bool(false), equation: bool(false), r2: bool(false), n: bool(false), slopes: bool(true)
  }),
  textPlace: oneOf(TEXT_PLACES, 'auto'),

  x: axisField(),
  y: axisField(),
  /** The same scale and limits on both axes. */
  equal: bool(false),
  boxed: bool(false),

  groups: seriesField(),
  legend: legendField('bottom'),
  color: optionalColor(),
  /** Marker shapes as well as colours tell groups apart. */
  shapes: bool(true),
  markerScale: num(1, { min: 0.3, max: 3 }),
  /** Blank: fewer points are drawn more solid. */
  opacity: optionalNum({ min: 0.05, max: 1 }),
  sizeKey: bool(true)
});
export type ScatterSpec = Infer<typeof scatterSpec>;

export const scatterRoles = (): RoleDef[] => [
  {
    key: 'x', label: 'X', kind: 'number', required: true,
    aliases: ['x', 'xvalue', 'independent', 'predictor', 'exposure', 'reference', 'referencemethod', 'method1', 'dose', 'concentration', 'age'],
    help: 'The value along the horizontal axis.'
  },
  {
    key: 'y', label: 'Y', kind: 'number', required: true,
    aliases: ['y', 'yvalue', 'dependent', 'outcome', 'response', 'result', 'method2', 'newmethod', 'test'],
    help: 'The value along the vertical axis.'
  },
  {
    key: 'group', label: 'Group', kind: 'category',
    aliases: ['group', 'arm', 'treatment', 'sex', 'cohort', 'category', 'class', 'region', 'grupo'],
    help: 'Optional. Gives each group its own colour and line.'
  },
  {
    key: 'label', label: 'Name', kind: 'text', aliases: ['label', 'name', 'country', 'site', 'centre', 'center', 'hospital'],
    help: 'Optional. Written beside the point.'
  },
  {
    key: 'size', label: 'Size', kind: 'number', aliases: ['size', 'weight', 'population', 'n', 'samplesize', 'bubble'],
    help: 'Optional. Sets the area of the circle, and can weight the regression.'
  },
  {
    key: 'covariate', label: 'Adjust for', kind: 'number', multiple: true, aliases: ['covariate', 'confounder', 'adjustment'],
    help: 'Optional. For a partial correlation, listed under Results.'
  }
];
