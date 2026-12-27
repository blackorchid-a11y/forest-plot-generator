import { legendField } from '@core/legend';
import { seriesField } from '@core/chart/series';
import { TEXT_PLACES } from '@core/chart/statText';
import type { RoleDef } from '@core/data/dataset';
import { LABEL_ROLE, numberRoles, SUBGROUP_ROLE } from '@core/meta/roles';
import { MEASURES, METHODS, STUDY_INPUTS } from '@core/meta/studies';
import { axisField, bool, type Infer, num, object, oneOf, optionalColor, optionalNum, str } from '@core/spec';

export const TESTS = ['auto', 'none', 'egger', 'mixed', 'begg', 'harbord', 'peters'] as const;
/** What the vertical axis shows. */
export const PRECISION = ['se', 'precision', 'n'] as const;
export const LABEL_MODES = ['none', 'outside', 'all'] as const;

export type FunnelTest = (typeof TESTS)[number];

export const funnelSpec = object({
  input: oneOf(STUDY_INPUTS, 'estimates'),
  /** With standard errors: ratios are typed as their logarithms. */
  logged: bool(false),
  measure: oneOf(MEASURES, 'OR'),
  measureLabel: str(''),
  level: oneOf([0.9, 0.95, 0.99] as const, 0.95),
  /** Level of the intervals in the table. */
  typedLevel: oneOf([0.9, 0.95, 0.99] as const, 0.95),
  arm1: str('Treatment'),
  arm2: str('Control'),
  method: oneOf(METHODS, 'reml'),
  hartungKnapp: bool(false),

  test: oneOf(TESTS, 'auto'),
  trimFill: bool(false),
  estimator: oneOf(['L0', 'R0'] as const, 'L0'),
  side: oneOf(['auto', 'left', 'right'] as const, 'auto'),
  petPeese: bool(false),

  yShows: oneOf(PRECISION, 'se'),
  limits: bool(true),
  /** Widen the limits by the variance between studies. */
  limitsTau: bool(false),
  shade: bool(true),
  contours: bool(false),
  pooledLine: bool(true),
  showNull: bool(true),

  showTest: bool(true),
  showEstimate: bool(false),
  textPlace: oneOf(TEXT_PLACES, 'auto'),
  labels: oneOf(LABEL_MODES, 'none'),
  decimals: optionalNum({ min: 0, max: 5, integer: true }),

  x: axisField({ scale: 'log' }),
  y: axisField(),
  groups: seriesField(),
  legend: legendField('bottom'),
  color: optionalColor(),
  markerScale: num(1, { min: 0.4, max: 2.5 })
});
export type FunnelSpec = Infer<typeof funnelSpec>;

const GROUP: RoleDef = { ...SUBGROUP_ROLE, label: 'Group', help: 'Optional. Gives the studies of each group their own colour.' };

export function funnelRoles(spec: FunnelSpec): RoleDef[] {
  return [{ ...LABEL_ROLE, label: 'Study', help: 'Name of the study.' }, ...numberRoles(spec), GROUP];
}
