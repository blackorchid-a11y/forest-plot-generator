import { seriesField } from '@core/chart/series';
import type { RoleDef } from '@core/data/dataset';
import { LEGEND_POSITIONS } from '@core/legend';
import { axisField, bool, type Infer, num, object, oneOf, optionalColor, optionalNum, str } from '@core/spec';

export const agreementSpec = object({
  /** Blank for the headings of the columns, and for the unit they share. */
  nameA: str(''),
  nameB: str(''),
  unit: str(''),
  order: oneOf(['aMinusB', 'bMinusA'] as const, 'aMinusB'),
  difference: oneOf(['absolute', 'percent', 'ratio'] as const, 'absolute'),
  against: oneOf(['mean', 'a', 'b'] as const, 'mean'),
  /** How repeated measurements of a subject relate; used when a subject column shows there are any. */
  repeats: oneOf(['varying', 'constant'] as const, 'varying'),

  limits: oneOf(['constant', 'regression', 'percentile'] as const, 'constant'),
  spread: oneOf(['auto', 'constant', 'varying'] as const, 'auto'),
  coverage: oneOf([0.9, 0.95, 0.99] as const, 0.95),
  level: oneOf([0.9, 0.95, 0.99] as const, 0.95),
  interval: oneOf(['exact', 'approximate'] as const, 'exact'),

  /** Largest differences that do not matter in practice. One alone counts both ways. */
  acceptLow: optionalNum(),
  acceptHigh: optionalNum(),

  bands: bool(true),
  zero: bool(true),
  trend: bool(false),
  labels: oneOf(['words', 'sd', 'value', 'none'] as const, 'words'),
  labelInterval: bool(false),
  decimals: optionalNum({ min: 0, max: 6, integer: true }),

  points: oneOf(['filled', 'open'] as const, 'filled'),
  pointSize: num(1, { min: 0.4, max: 2.5 }),
  /** Null for less ink the more points there are. */
  opacity: optionalNum({ min: 0.05, max: 1 }),
  color: optionalColor(),
  legend: oneOf(LEGEND_POSITIONS.map((p) => p.value), 'top'),
  x: axisField(),
  y: axisField(),
  box: bool(false),
  groups: seriesField()
});
export type AgreementSpec = Infer<typeof agreementSpec>;

const method = (key: 'x' | 'y', letter: string, aliases: string[]): RoleDef => ({
  key, label: `Method ${letter}`, kind: 'number', required: true, aliases,
  help: `What ${letter === 'A' ? 'one' : 'the other'} method, device or observer measured. The heading names it in the figure.`
});

const roles: RoleDef[] = [
  method('x', 'A', ['x', 'methoda', 'method1', 'a', 'observer1', 'rater1', 'reader1', 'device1', 'devicea', 'measurement1', 'm1', 'new', 'newmethod', 'test', 'first', 'metodo1', 'metodoa']),
  method('y', 'B', ['y', 'methodb', 'method2', 'b', 'observer2', 'rater2', 'reader2', 'device2', 'deviceb', 'measurement2', 'm2', 'reference', 'goldstandard', 'standard', 'second', 'metodo2', 'metodob']),
  {
    key: 'id', label: 'Subject', kind: 'category', aliases: ['id', 'subject', 'patient', 'subjectid', 'patientid', 'participant', 'case', 'paciente', 'sujeto'],
    help: 'Only needed when people were measured more than once: the same number or name in each of their rows.'
  },
  { key: 'group', label: 'Group', kind: 'category', aliases: ['group', 'sex', 'gender', 'centre', 'center', 'site', 'cohort', 'arm', 'grupo'], help: 'Optional. Colours the points.' }
];
export const agreementRoles = (): RoleDef[] => roles;
