import { seriesField } from '@core/chart/series';
import type { RoleDef } from '@core/data/dataset';
import { LEGEND_POSITIONS, type LegendPosition } from '@core/legend';
import { axisField, bool, type Infer, list, num, object, oneOf, optionalNum, record, str } from '@core/spec';

export const UNITS = ['hours', 'days', 'weeks', 'months', 'years'] as const;
export type TimeUnit = (typeof UNITS)[number];

const KINDS = ['survival', 'competing'] as const;
const TESTS = ['logrank', 'gehan', 'tarone', 'peto'] as const;
const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type Corner = (typeof CORNERS)[number];

const POSITIONS = LEGEND_POSITIONS.map((p) => p.value) as [LegendPosition, ...LegendPosition[]];

export const survivalSpec = object({
  kind: oneOf(KINDS, 'survival'),
  /** Unit of the times in the table; "auto" reads it from the column heading. */
  unit: oneOf(['auto', ...UNITS, 'none'] as const, 'auto'),
  /** Unit of the figure. */
  showIn: oneOf(['same', ...UNITS] as const, 'same'),
  /** What the values of the event column mean, where the user has said so. */
  codes: record(oneOf(['event', 'censored'] as const, 'event')),
  /** Event of interest with competing risks; blank for the first. */
  cause: str(''),
  allCauses: bool(false),
  groups: seriesField(),
  causes: seriesField(),

  direction: oneOf(['survival', 'events'] as const, 'survival'),
  level: oneOf([0.9, 0.95, 0.99] as const, 0.95),
  intervalType: oneOf(['loglog', 'log', 'plain'] as const, 'loglog'),
  test: oneOf(TESTS, 'logrank'),
  competingTest: oneOf(['gray', 'logrank'] as const, 'gray'),
  trend: bool(false),
  stratify: bool(true),
  hazard: oneOf(['subdistribution', 'cause'] as const, 'subdistribution'),
  ties: oneOf(['efron', 'breslow'] as const, 'efron'),
  /** Group the hazard ratios compare with; blank to look for a control group. */
  reference: str(''),
  pairAdjust: oneOf(['holm', 'bonferroni', 'none'] as const, 'holm'),
  /** Percentage of patients whose time to the event is reported: 50 for the median. */
  quantile: num(50, { min: 1, max: 99 }),
  times: list(num(NaN), () => [], 12),
  meanUntil: optionalNum({ min: 0 }),

  ci: oneOf(['auto', 'band', 'lines', 'none'] as const, 'auto'),
  marks: oneOf(['tick', 'plus', 'none'] as const, 'tick'),
  markScale: num(1, { min: 0.4, max: 3 }),
  medianLines: bool(false),
  timeLines: bool(true),
  minAtRisk: optionalNum({ min: 1, integer: true }),

  showTest: bool(true),
  showHazard: bool(true),
  showMedian: bool(false),
  showTimes: bool(false),
  showMean: bool(false),
  showCounts: bool(false),
  position: oneOf(['auto', ...CORNERS, 'below'] as const, 'auto'),
  decimals: optionalNum({ min: 0, max: 4, integer: true }),

  table: oneOf(['none', 'standard', 'events', 'censored', 'full'] as const, 'standard'),
  tableTitle: str(''),
  tableLabels: oneOf(['name', 'color', 'key', 'both'] as const, 'name'),

  labels: oneOf(['auto', 'direct', 'legend'] as const, 'auto'),
  legend: oneOf(POSITIONS, 'top'),

  x: axisField(),
  /** Distance between the ticks of the time axis. */
  interval: optionalNum({ min: 1e-6 }),
  y: axisField(),
  percent: bool(true)
});
export type SurvivalSpec = Infer<typeof survivalSpec>;

const UNIT_WORDS: Record<TimeUnit, string[]> = {
  hours: ['hours', 'hour', 'hrs', 'hr'],
  days: ['days', 'day', 'dias'],
  weeks: ['weeks', 'week', 'wks', 'wk', 'semanas'],
  months: ['months', 'month', 'mos', 'mo', 'mths', 'mth', 'meses'],
  years: ['years', 'year', 'yrs', 'yr', 'anos']
};

const DAYS: Record<TimeUnit, number> = { hours: 1 / 24, days: 1, weeks: 7, months: 365.25 / 12, years: 365.25 };

/** What to multiply a time by to go from one unit to another; a month is a twelfth of 365.25 days. */
export const unitFactor = (from: TimeUnit, to: TimeUnit): number => (from === to ? 1 : DAYS[from] / DAYS[to]);

/** Settings that hold times, for a figure that changes from one unit to another. */
export function convertTimes(spec: SurvivalSpec, factor: number): Pick<SurvivalSpec, 'x' | 'interval' | 'times' | 'meanUntil'> {
  const convert = (t: number) => Number((t * factor).toPrecision(6));
  const maybe = (t: number | null) => (t === null ? null : convert(t));
  return {
    x: { ...spec.x, min: maybe(spec.x.min), max: maybe(spec.x.max), ticks: spec.x.ticks.map(convert) },
    interval: maybe(spec.interval), times: spec.times.map(convert), meanUntil: maybe(spec.meanUntil)
  };
}

/** Finds the unit in a heading such as "Follow-up (months)" or "os_days". */
export function unitInHeading(heading: string): TimeUnit | null {
  const words = heading.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z]+/);
  return UNITS.find((unit) => UNIT_WORDS[unit].some((w) => words.includes(w))) ?? null;
}

const TIME_NAMES = [
  'time', 'futime', 'ftime', 'survivaltime', 'survtime', 'followup', 'followuptime', 'fu', 'futimes', 'ostime', 'pfstime', 'dfstime', 'rfstime',
  'efstime', 'duration', 'timetoevent', 'timetodeath', 'tte', 'stop', 'tstop', 'time2', 'survival', 'tiempo', 'seguimiento'
];
const withUnits = (names: string[]): string[] => [...names, ...names.flatMap((n) => Object.values(UNIT_WORDS).flat().map((u) => n + u))];

const TIME: RoleDef = {
  key: 'time', label: 'Time', kind: 'number', required: true,
  aliases: [...withUnits(TIME_NAMES), 'days', 'months', 'weeks', 'years', ...withUnits(['os', 'pfs', 'dfs', 'rfs', 'efs']).filter((n) => n.length > 3)],
  help: 'Time from the start until the event or the last follow-up, one row per patient.'
};
const EVENT_NAMES = [
  'event', 'status', 'death', 'died', 'dead', 'deceased', 'fstatus', 'eventstatus', 'vitalstatus', 'survivalstatus', 'osevent', 'pfsevent', 'dfsevent',
  'osstatus', 'pfsstatus', 'relapse', 'recurrence', 'progression', 'outcome', 'os', 'pfs', 'dfs', 'evento', 'muerte'
];
const GROUP: RoleDef = {
  key: 'group', label: 'Group', kind: 'category',
  aliases: ['group', 'arm', 'treatment', 'trt', 'rx', 'treatmentarm', 'treatmentgroup', 'studyarm', 'allocation', 'intervention', 'cohort', 'exposure',
    'stage', 'grupo', 'tratamiento'],
  help: 'One curve is drawn for each group. Leave it out for a single curve.'
};
const STRATUM: RoleDef = {
  key: 'stratum', label: 'Stratum', kind: 'category',
  aliases: ['stratum', 'strata', 'stratification', 'site', 'centre', 'center', 'block', 'estrato'],
  help: 'Optional, for stratified tests and hazard ratios: patients are compared only within their own stratum.'
};
const START: RoleDef = {
  key: 'start', label: 'Joined at', kind: 'number',
  aliases: withUnits(['start', 'entry', 'entrytime', 'starttime', 'tstart', 'timestart', 'delayedentry', 'lateentry', 'lefttruncation', 'time1']),
  help: 'Optional, for patients who came under observation some time after time 0. Blank means from the start.'
};

export function survivalRoles(spec: SurvivalSpec): RoleDef[] {
  const competing = spec.kind === 'competing';
  return [
    TIME,
    {
      pattern: /^(?!time).*(event|death|died|dead|status|relapse|recurrence|progression|censor)/,
      key: 'event', label: competing ? 'Type of event' : 'Event', kind: 'event', required: true,
      aliases: competing ? ['cause', 'eventtype', 'typeofevent', 'causeofdeath', 'failuretype', 'failcode', ...EVENT_NAMES] : [...EVENT_NAMES, 'cause', 'eventtype'],
      help: competing
        ? '0 or “censored” for no event, and a number or name for each kind of event, such as “relapse” and “death”.'
        : '1 or “yes” when the event happened, 0 or “no” when the patient was censored.'
    },
    GROUP, STRATUM, START
  ];
}
