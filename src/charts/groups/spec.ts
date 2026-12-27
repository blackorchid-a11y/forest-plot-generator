import { seriesField } from '@core/chart/series';
import type { RoleDef } from '@core/data/dataset';
import { LEGEND_POSITIONS } from '@core/legend';
import { axisField, bool, type Infer, list, num, object, oneOf, optionalColor, optionalNum, str } from '@core/spec';

export const INPUTS = ['long', 'wide', 'summary'] as const;
export const DISPLAYS = ['bar', 'box', 'violin', 'dots', 'mean', 'lines'] as const;
/** The spread that comes with a published mean. */
export const SPREADS = ['sd', 'sem', 'ci'] as const;
/** What is shown for a group: its centre and the error bars around it. */
export const CENTRES = ['meanSd', 'meanSem', 'meanCi', 'mean', 'medianIqr', 'medianRange', 'median', 'none'] as const;
/**
 * Families of tests. Each has a version for two groups, for more, and for
 * paired data, so the choice holds when groups are added or hidden.
 */
export const TESTS = ['auto', 'welch', 'pooled', 'rank', 'none'] as const;
/** joint: the method made for the comparison, such as Tukey's or Dunnett's. */
export const ADJUSTS = ['auto', 'joint', 'holm', 'bonferroni', 'none'] as const;

export type GroupsInput = (typeof INPUTS)[number];
export type Display = (typeof DISPLAYS)[number];
export type Centre = (typeof CENTRES)[number];
export type TestFamily = (typeof TESTS)[number];
export type Adjust = (typeof ADJUSTS)[number];

/** One group, or one subgroup of a group. */
const cellField = object({ group: str(), subgroup: str() });

export const groupsSpec = object({
  input: oneOf(INPUTS, 'long'),
  spread: oneOf(SPREADS, 'sd'),
  display: oneOf(DISPLAYS, 'bar'),

  test: oneOf(TESTS, 'auto'),
  paired: oneOf(['auto', 'yes', 'no'] as const, 'auto'),
  compare: oneOf(['all', 'control', 'chosen'] as const, 'all'),
  /** Group the others are compared with; blank for the first. */
  control: str(),
  pairs: list(object({ a: cellField, b: cellField }), () => [], 60),
  adjust: oneOf(ADJUSTS, 'auto'),
  /** With subgroups: compare them within each group, or the groups within each subgroup. */
  within: oneOf(['subgroups', 'groups'] as const, 'subgroups'),
  sumOfSquares: oneOf([3, 2] as const, 3),
  sphericity: oneOf(['gg', 'hf', 'none'] as const, 'gg'),
  /** On a log axis, use geometric means and compare ratios. */
  geometric: bool(true),
  level: oneOf([0.9, 0.95, 0.99] as const, 0.95),

  centre: oneOf(CENTRES, 'meanSd'),
  errors: oneOf(['auto', 'both', 'up'] as const, 'auto'),
  whiskers: oneOf(['tukey', 'range', 'p5'] as const, 'tukey'),
  outliers: bool(true),
  meanMarker: bool(false),
  bandwidth: oneOf(['nrd0', 'sj'] as const, 'nrd0'),
  smoothing: num(1, { min: 0.3, max: 3 }),
  trim: bool(true),
  violinWidth: oneOf(['same', 'area'] as const, 'same'),
  inner: oneOf(['box', 'quartiles', 'none'] as const, 'box'),
  points: bool(false),
  pointLayout: oneOf(['swarm', 'jitter'] as const, 'swarm'),
  pointSize: num(1, { min: 0.4, max: 2.5 }),
  lineColor: oneOf(['group', 'grey', 'direction'] as const, 'grey'),
  showN: bool(false),

  /** letters: groups that share no letter differ. */
  brackets: oneOf(['auto', 'all', 'significant', 'letters', 'none'] as const, 'auto'),
  bracketLabel: oneOf(['p', 'value', 'stars'] as const, 'p'),
  showTest: bool(false),
  decimals: optionalNum({ min: 0, max: 6, integer: true }),

  orientation: oneOf(['vertical', 'horizontal'] as const, 'vertical'),
  x: axisField(),
  y: axisField(),
  groups: seriesField(),
  subgroups: seriesField(),
  colorBy: oneOf(['group', 'one'] as const, 'group'),
  color: optionalColor(),
  fill: oneOf(['auto', 'solid', 'light', 'outline'] as const, 'auto'),
  barWidth: num(1, { min: 0.4, max: 1.4 }),
  legend: oneOf(LEGEND_POSITIONS.map((p) => p.value), 'top')
});
export type GroupsSpec = Infer<typeof groupsSpec>;

const GROUP: RoleDef = {
  key: 'group', label: 'Group', kind: 'category', required: true, width: 'wide',
  aliases: ['group', 'arm', 'treatment', 'treatmentgroup', 'condition', 'category', 'cohort', 'allocation', 'intervention', 'drug', 'dose', 'grupo',
    'timepoint', 'visit'],
  help: 'The groups to compare, one name per row.'
};
const SUBGROUP: RoleDef = {
  key: 'subgroup', label: 'Subgroup', kind: 'category',
  aliases: ['subgroup', 'sex', 'gender', 'genotype', 'stratum', 'factor2', 'secondfactor', 'factor', 'subgrupo', 'sexo'],
  help: 'Optional second factor, drawn side by side within each group.'
};
const ID: RoleDef = {
  key: 'id', label: 'Subject', kind: 'text',
  aliases: ['id', 'subject', 'patient', 'subjectid', 'patientid', 'participant', 'participantid', 'studyid', 'animal', 'pair', 'mouse', 'paciente'],
  help: 'Who was measured. The same name in several groups makes the data paired.'
};
const number = (key: string, label: string, aliases: string[], rest: Partial<RoleDef> = {}): RoleDef =>
  ({ key, label, kind: 'number', required: true, width: 'narrow', aliases, ...rest });

export function groupsRoles(spec: GroupsSpec): RoleDef[] {
  if (spec.input === 'wide') {
    return [
      { ...ID, help: 'Optional. Every row is one subject; naming them makes the data paired.' },
      {
        key: 'value', label: 'Group of values', kind: 'number', required: true, multiple: true, aliases: [],
        help: 'One column for each group, named by its heading.'
      },
      { ...SUBGROUP, aliases: [...SUBGROUP.aliases, 'group', 'arm', 'treatment'] }
    ];
  }
  if (spec.input === 'summary') {
    return [
      GROUP, SUBGROUP,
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
    GROUP,
    {
      key: 'value', label: 'Value', kind: 'number', required: true,
      aliases: ['value', 'result', 'measurement', 'outcome', 'score', 'level', 'concentration', 'y', 'response', 'change', 'valor'],
      help: 'The measurement, one per row.'
    },
    SUBGROUP, ID
  ];
}
