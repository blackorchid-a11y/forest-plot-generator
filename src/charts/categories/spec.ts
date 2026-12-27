import { seriesField } from '@core/chart/series';
import { TEXT_PLACES } from '@core/chart/statText';
import type { RoleDef } from '@core/data/dataset';
import { legendField } from '@core/legend';
import { axisField, bool, type Infer, num, object, oneOf, optionalColor, str } from '@core/spec';

export const INPUTS = ['raw', 'counts', 'table', 'events'] as const;
export type CategoriesInput = (typeof INPUTS)[number];

export const DISPLAYS = ['grouped', 'stacked', 'full', 'diverging'] as const;
export const MEASURES = ['percent', 'count', 'category', 'total'] as const;
export type BarMeasure = (typeof MEASURES)[number];

export const TESTS = [
  'auto', 'chi', 'yates', 'fisher', 'trend', 'linear', 'ordered', 'mcnemar', 'mcnemarCorrected', 'mcnemarExact', 'cmh', 'none'
] as const;
export type TestChoice = (typeof TESTS)[number];

export const VALUES = ['auto', 'none', 'n', 'percent', 'both', 'fraction'] as const;

/** Names of the two groups when a table compares the same people twice. */
export const PAIR = ['Before', 'After'] as const;

export const categoriesSpec = object({
  input: oneOf(INPUTS, 'raw'),
  /** Table input: rows hold the groups and columns the categories. */
  transposed: bool(false),
  /** Table input: the same people twice, first result in rows and second in columns. */
  paired: bool(false),

  display: oneOf(DISPLAYS, 'grouped'),
  measure: oneOf(MEASURES, 'percent'),
  /** What the bars stand side by side for. */
  along: oneOf(['auto', 'categories', 'groups'] as const, 'auto'),
  direction: oneOf(['vertical', 'horizontal'] as const, 'vertical'),
  sort: oneOf(['data', 'name', 'size'] as const, 'data'),

  interval: oneOf(['none', 'wilson', 'exact'] as const, 'wilson'),
  level: oneOf([0.9, 0.95, 0.99] as const, 0.95),
  test: oneOf(TESTS, 'auto'),
  /** P values for several outcomes: adjusted for their number. */
  adjust: bool(false),
  /** The category that counts as the event, when there are two. Blank: the first. */
  event: str(''),
  /** The group that the others are compared with. Blank: the first. */
  reference: str(''),

  showP: oneOf(['none', 'overall', 'pairs'] as const, 'overall'),
  significantOnly: bool(false),
  stars: bool(false),
  showStatistic: bool(false),
  effect: oneOf(['none', 'difference', 'riskRatio', 'oddsRatio'] as const, 'none'),
  textPlace: oneOf(TEXT_PLACES, 'auto'),

  values: oneOf(VALUES, 'auto'),
  valueDecimals: oneOf([0, 1, 2] as const, 0),
  showN: bool(true),
  /** Lines between stacked bars, from one category to the same one in the next bar. */
  connect: bool(false),

  valueAxis: axisField(),
  barWidth: num(0.78, { min: 0.2, max: 1 }),
  boxed: bool(false),

  groups: seriesField(),
  categories: seriesField(),
  /** How the categories get their colours. */
  shades: oneOf(['distinct', 'ordered', 'diverging'] as const, 'distinct'),
  reverseShades: bool(false),
  /** Colour of the bars when there is only one series. */
  color: optionalColor(),
  legend: legendField('bottom'),
  /** What the categories and the groups are, such as "Dose": the title of the axis or of the legend. */
  categoryTitle: str(''),
  groupTitle: str('')
});
export type CategoriesSpec = Infer<typeof categoriesSpec>;

export const GROUP = ['group', 'arm', 'treatment', 'cohort', 'exposure', 'sex', 'time', 'visit', 'grupo'];
const CATEGORY = ['category', 'outcome', 'response', 'result', 'grade', 'status', 'diagnosis', 'reason', 'answer', 'categoria'];

const stratum = (): RoleDef => ({
  key: 'stratum', label: 'Stratum', kind: 'category', aliases: ['stratum', 'strata', 'centre', 'center', 'site', 'block'],
  help: 'Optional. For a comparison adjusted for, say, the centre (Cochran–Mantel–Haenszel).'
});

export function categoriesRoles({ input, transposed, paired }: Pick<CategoriesSpec, 'input' | 'transposed' | 'paired'>): RoleDef[] {
  if (input === 'raw') {
    return [
      { key: 'category', label: 'Category', kind: 'category', required: true, aliases: CATEGORY, help: 'The result of each patient, such as “Improved”. One row per patient.' },
      { key: 'group', label: 'Group', kind: 'category', aliases: GROUP, help: 'Optional. The groups to compare.' },
      { key: 'id', label: 'Patient', kind: 'text', aliases: ['id', 'patient', 'subject', 'patientid', 'subjectid', 'paciente'], help: 'Only when the same patients are in every group, as before and after: makes the test a paired one.' },
      stratum()
    ];
  }
  if (input === 'counts') {
    return [
      { key: 'category', label: 'Category', kind: 'category', required: true, aliases: CATEGORY },
      { key: 'group', label: 'Group', kind: 'category', aliases: GROUP, help: 'Optional. The groups to compare.' },
      { key: 'count', label: 'Number', kind: 'number', required: true, aliases: ['count', 'n', 'number', 'patients', 'frequency', 'freq'], help: 'How many patients.' },
      stratum()
    ];
  }
  if (input === 'events') {
    return [
      { key: 'label', label: 'Outcome', kind: 'text', aliases: ['label', 'outcome', 'event', 'adverseevent', 'category', 'name'], width: 'wide', help: 'Such as “Nausea”. Leave it out when there is only one.' },
      { key: 'group', label: 'Group', kind: 'category', aliases: GROUP, help: 'Optional. The groups to compare.' },
      { key: 'events', label: 'With event', kind: 'number', required: true, aliases: ['events', 'event', 'count', 'cases', 'responders', 'yes'], help: 'Number of patients with the outcome.' },
      { key: 'n', label: 'Total', kind: 'number', required: true, aliases: ['n', 'total', 'patients', 'size', 'denominator'], help: 'Number of patients in the group.' }
    ];
  }
  return [
    {
      key: 'label', label: paired ? 'First result' : transposed ? 'Group' : 'Category', kind: 'text', required: true, width: 'wide',
      aliases: ['label', 'name', ...(transposed && !paired ? GROUP : CATEGORY)]
    },
    {
      key: 'count', label: 'Number', kind: 'number', required: true, multiple: true, aliases: ['count', 'number'],
      help: paired ? 'One column per second result, with the same names as the rows.' : `One column per ${transposed ? 'category' : 'group'}; its name is used in the graph.`
    }
  ];
}
