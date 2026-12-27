import { CENTRES } from '@charts/shared/centre';
import { SPREADS } from '@charts/shared/reading';
import { seriesField } from '@core/chart/series';
import type { RoleDef } from '@core/data/dataset';
import { LEGEND_POSITIONS } from '@core/legend';
import { axisField, bool, type Infer, list, num, object, oneOf, optionalColor, optionalNum, str } from '@core/spec';

export const INPUTS = ['long', 'wide', 'summary'] as const;
export const TESTS = ['auto', 'welch', 'pooled', 'rank', 'none'] as const;
export const SHOW_ERRORS = ['bars', 'band', 'none'] as const;

export type TimeInput = (typeof INPUTS)[number];
export type TimeTest = (typeof TESTS)[number];

export const timeSpec = object({
  input: oneOf(INPUTS, 'long'),
  spread: oneOf(SPREADS, 'sd'),
  /** auto: true to scale when the times are numbers, evenly spaced when they are names. */
  spacing: oneOf(['auto', 'scale', 'even'] as const, 'auto'),
  /** Show how far each subject has moved from the first time. */
  change: oneOf(['none', 'difference', 'percent'] as const, 'none'),
  /** Time that changes are counted from; blank for the first. */
  baseline: str(),

  centre: oneOf(CENTRES, 'meanSem'),
  errors: oneOf(SHOW_ERRORS, 'bars'),
  /** On a log axis, use geometric means and compare ratios. */
  geometric: bool(true),
  /** A thin line for every subject. */
  subjects: bool(false),
  markers: bool(true),
  markerSize: num(1, { min: 0.4, max: 2.5 }),
  lineWidth: num(1, { min: 0.4, max: 3 }),
  /** Move groups a little sideways so that their error bars do not hide each other. */
  dodge: bool(true),

  /** Family of tests for the groups at each time, as in the group comparison graph. */
  test: oneOf(TESTS, 'auto'),
  /** The same subjects were measured in every group, as in a crossover trial. */
  paired: oneOf(['auto', 'yes', 'no'] as const, 'auto'),
  /** With three or more groups: one test of all, or each against a control. */
  versus: oneOf(['all', 'control'] as const, 'all'),
  control: str(),
  /** Baseline differences in a randomised trial are chance, so they are not tested unless asked for. */
  testBaseline: bool(false),
  /** Compare every time with the baseline inside each group. */
  within: bool(false),
  adjust: oneOf(['holm', 'bonferroni', 'none'] as const, 'holm'),
  /** Repeated-measures analysis of variance of the whole course. */
  overall: bool(true),
  missing: oneOf(['stop', 'complete'] as const, 'stop'),
  sphericity: oneOf(['gg', 'hf', 'none'] as const, 'gg'),
  /** Area under the curve of each subject, whole or above their own baseline. */
  auc: oneOf(['none', 'total', 'incremental'] as const, 'none'),
  level: oneOf([0.9, 0.95, 0.99] as const, 0.95),
  decimals: optionalNum({ min: 0, max: 6, integer: true }),

  marks: oneOf(['stars', 'value', 'none'] as const, 'stars'),
  markAll: bool(false),
  showTest: bool(false),
  showN: bool(false),
  reference: optionalNum(),
  referenceLabel: str(),
  periods: list(object({ from: str(), to: str(), label: str(), color: optionalColor() }), () => [], 6),

  x: axisField(),
  y: axisField(),
  groups: seriesField(),
  /** Write the names at the end of the lines instead of in a legend. */
  direct: bool(false),
  legend: oneOf(LEGEND_POSITIONS.map((p) => p.value), 'top')
});
export type TimeSpec = Infer<typeof timeSpec>;

const TIME: RoleDef = {
  key: 'time', label: 'Time', kind: 'category', required: true, width: 'narrow',
  aliases: ['time', 'week', 'weeks', 'day', 'days', 'month', 'months', 'hour', 'hours', 'minute', 'minutes', 'year', 'years', 'visit', 'timepoint', 'point',
    'followup', 'tiempo', 'semana', 'dia', 'mes', 'visita'],
  help: 'Numbers such as 0, 4, 12, or names such as “Baseline” and “Week 4”.'
};
const GROUP: RoleDef = {
  key: 'group', label: 'Group', kind: 'category',
  aliases: ['group', 'arm', 'treatment', 'treatmentgroup', 'condition', 'cohort', 'allocation', 'intervention', 'drug', 'dose', 'genotype', 'grupo'],
  help: 'Optional. Every group gets a line.'
};
const ID: RoleDef = {
  key: 'id', label: 'Subject', kind: 'text',
  aliases: ['id', 'subject', 'patient', 'subjectid', 'patientid', 'participant', 'participantid', 'studyid', 'animal', 'mouse', 'paciente'],
  help: 'Who was measured. Needed to follow each subject over time.'
};
const number = (key: string, label: string, aliases: string[], rest: Partial<RoleDef> = {}): RoleDef =>
  ({ key, label, kind: 'number', required: true, width: 'narrow', aliases, ...rest });

export function timeRoles(spec: TimeSpec): RoleDef[] {
  if (spec.input === 'wide') {
    return [
      ID, GROUP,
      {
        key: 'value', label: 'Value at a time', kind: 'number', required: true, multiple: true, aliases: [],
        help: 'One column for each time, named by its heading, such as “Week 4”.'
      }
    ];
  }
  if (spec.input === 'summary') {
    return [
      TIME, GROUP,
      number('mean', 'Mean', ['mean', 'average', 'avg', 'm', 'media']),
      ...(spec.spread === 'sd' ? [number('sd', 'SD', ['sd', 'stddev', 'standarddeviation', 'stdev', 'std', 'de'])]
        : spec.spread === 'sem' ? [number('sem', 'SEM', ['sem', 'se', 'stderr', 'standarderror', 'ee'])]
          : [
            number('low', 'Lower CI', ['low', 'lower', 'lowerci', 'cilower', 'lcl', 'lowerlimit', 'll']),
            number('high', 'Upper CI', ['high', 'upper', 'upperci', 'ciupper', 'ucl', 'upperlimit', 'ul'])
          ]),
      number('n', 'N', ['n', 'number', 'count', 'samplesize', 'size', 'patients', 'participants', 'subjects', 'total'])
    ];
  }
  return [
    TIME,
    number('value', 'Value', ['value', 'result', 'measurement', 'outcome', 'score', 'level', 'concentration', 'y', 'response', 'valor'], {
      help: 'The measurement, one per row.'
    }),
    GROUP, ID
  ];
}
