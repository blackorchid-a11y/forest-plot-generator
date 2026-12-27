import type { Issue } from '@core/chart/contract';
import { distinct, resolveSeries } from '@core/chart/series';
import type { TableView } from '@core/data/dataset';
import { parseBinary } from '@core/data/parse';
import type { Patient } from '@core/stats/survival';
import { DEFAULT_STYLE } from '@core/style';
import { type SurvivalSpec, type TimeUnit, unitFactor, unitInHeading } from './spec';

// From table rows to patients: times, what the event codes mean, and groups.

export type Meaning = 'event' | 'censored' | 'unknown';

/** One value found in the event column. */
export interface EventCode {
  key: string;
  /** As first typed. */
  text: string;
  count: number;
  meaning: Meaning;
  /** What it would mean without the user's own choice. */
  automatic: Meaning;
}

export interface Reading {
  patients: Patient[];
  /** Groups drawn, in display order; a patient's `group` is a place in this list. */
  groups: string[];
  /** All groups in the data, in data order, for the settings. */
  allGroups: string[];
  strata: string[];
  /** Kinds of event in order; event 1 is causes[0]. Just one, unnamed, without competing risks. */
  causes: string[];
  codes: EventCode[];
  unit: TimeUnit | null;
  /** Unit found in the column heading. */
  headingUnit: TimeUnit | null;
  lateEntry: boolean;
  issues: Issue[];
}

const codeKey = (text: string): string => text.trim().toLowerCase().replace(/\s+/g, ' ').replace(/^(\d+)[.,]0+$/, '$1');
const CENSORED = /^(cens(ored|or|oring)?|lost( to follow[ -]?up)?|ltfu|withdrawn|withdrew|event[ -]?free|no event|end of (study|follow[ -]?up)|administrative.*)$/;

/** Messages about single rows beyond this many are summed up in one. */
const MOST_ROW_ISSUES = 60;

function readCodes(texts: string[], spec: SurvivalSpec): { codes: EventCode[]; oneTwo: boolean } {
  const found = new Map<string, EventCode>();
  for (const text of texts) {
    const key = codeKey(text);
    const code = found.get(key);
    if (code) code.count += 1;
    else {
      const binary = CENSORED.test(key) ? false : parseBinary(key);
      const automatic: Meaning = binary === false ? 'censored' : binary === true || spec.kind === 'competing' ? 'event' : 'unknown';
      found.set(key, { key, text, count: 1, automatic, meaning: automatic });
    }
  }
  const codes = [...found.values()].sort((a, b) => {
    const [x, y] = [Number(a.key), Number(b.key)];
    return Number.isNaN(x) || Number.isNaN(y) ? (Number.isNaN(x) ? 1 : 0) - (Number.isNaN(y) ? 1 : 0) : x - y;
  });
  // A column with only the values 1 and 2 is read as R's Surv() reads it, 1 for
  // censored and 2 for the event, and the user is told.
  const oneTwo = spec.kind === 'survival' && codes.length === 2 && codes[0]!.key === '1' && codes[1]!.key === '2';
  if (oneTwo) {
    codes[0]!.automatic = 'censored';
    codes[1]!.automatic = 'event';
  }
  for (const code of codes) code.meaning = Object.hasOwn(spec.codes, code.key) ? spec.codes[code.key]! : code.automatic;
  return { codes, oneTwo: oneTwo && codes.some((c) => !Object.hasOwn(spec.codes, c.key)) };
}

export function readPatients(table: TableView, spec: SurvivalSpec): Reading {
  const issues: Issue[] = [];
  let unspoken = 0;
  let speaking = 0;
  const complain = (row: { id: string; index: number }, message: string, role: string, severity: Issue['severity'] = 'warning') => {
    if (speaking >= MOST_ROW_ISSUES) { unspoken += 1; return; }
    speaking += 1;
    issues.push({ severity, message: `Row ${row.index + 1}: ${message}`, rowId: row.id, role });
  };

  // Units come from the heading, so that "Time (days)" needs no setting.
  const headingUnit = unitInHeading(table.columns('time')[0]?.name ?? '');
  const from = spec.unit === 'auto' ? headingUnit : spec.unit === 'none' ? null : spec.unit;
  const unit = from && spec.showIn !== 'same' ? spec.showIn : from;
  const factor = from && unit ? unitFactor(from, unit) : 1;
  if (!from && spec.showIn !== 'same') issues.push({ severity: 'warning', message: 'Say which unit the times in the table are in, so that they can be converted.' });

  const { codes, oneTwo } = readCodes(table.rows.map((r) => r.text('event')).filter(Boolean), spec);
  if (oneTwo) {
    issues.push({ severity: 'warning', message: 'The event column has the values 1 and 2, which were read as 1 = censored and 2 = event. If that is wrong, change it under “Data”.' });
  }
  const byKey = new Map(codes.map((c) => [c.key, c]));
  for (const code of codes.filter((c) => c.meaning === 'unknown')) {
    const row = table.rows.find((r) => codeKey(r.text('event')) === code.key)!;
    issues.push({
      severity: 'error', rowId: row.id, role: 'event',
      message: `“${code.text}” could mean an event or not, so ${code.count === 1 ? 'its row is' : `its ${code.count} rows are`} left out. Say what it means under “Data”${
        codes.filter((c) => c.automatic !== 'censored').length > 1 ? ', or use “Competing risks” if there are several kinds of event' : ''}.`
    });
  }
  const causes = spec.kind === 'competing' ? codes.filter((c) => c.meaning === 'event').map((c) => c.text) : [''];

  const hasGroup = table.has('group');
  const allGroups = hasGroup ? distinct(table.rows.map((r) => r.text('group')).filter(Boolean)) : [''];
  const groups = resolveSeries(allGroups, spec.groups, DEFAULT_STYLE).filter((s) => !s.hidden).map((s) => s.name);
  const stratified = table.has('stratum') && spec.stratify;
  const strata = stratified ? distinct(table.rows.map((r) => r.text('stratum')).filter(Boolean)) : [''];
  const place = { group: new Map(groups.map((g, i) => [g, i])), stratum: new Map(strata.map((s, i) => [s, i])), cause: new Map(causes.map((c, i) => [codeKey(c), i + 1])) };

  const patients: Patient[] = [];
  let zero = 0;
  let zeroRow: string | undefined;
  for (const row of table.rows) {
    const time = row.number('time');
    const eventText = row.text('event');
    const group = hasGroup ? row.text('group') : '';
    const stratum = stratified ? row.text('stratum') : '';
    if (time.bad || time.bound) { complain(row, `“${row.text('time')}” is not a time.`, 'time'); continue; }
    if (time.value === null) { complain(row, 'has no time and is left out.', 'time'); continue; }
    if (time.value < 0) { complain(row, 'has a time below 0 and is left out.', 'time'); continue; }
    if (!eventText) { complain(row, 'does not say whether the event happened, so it is left out.', 'event'); continue; }
    if (hasGroup && !group) { complain(row, 'has no group and is left out.', 'group'); continue; }
    if (stratified && !stratum) { complain(row, 'has no stratum and is left out. A stratified analysis needs one for every patient.', 'stratum'); continue; }
    const code = byKey.get(codeKey(eventText))!;
    if (code.meaning === 'unknown' || !place.group.has(group)) continue;
    let start = -Infinity;
    if (table.has('start')) {
      const joined = row.number('start');
      if (joined.bad) { complain(row, `“${row.text('start')}” is not a time.`, 'start'); continue; }
      if (joined.value !== null && joined.value >= time.value) { complain(row, 'joined at or after the end of their own follow-up, so it is left out.', 'start'); continue; }
      if (joined.value !== null && joined.value > 0) start = joined.value * factor;
    }
    if (time.value === 0) { zero += 1; zeroRow ??= row.id; }
    patients.push({
      time: time.value * factor, start, event: code.meaning === 'censored' ? 0 : spec.kind === 'competing' ? place.cause.get(code.key)! : 1,
      group: place.group.get(group)!, stratum: place.stratum.get(stratum)!
    });
  }
  if (unspoken) issues.push({ severity: 'warning', message: `${unspoken} more ${unspoken === 1 ? 'row was' : 'rows were'} left out for similar reasons.` });
  if (zero) {
    issues.push({
      severity: 'info', rowId: zeroRow, role: 'time',
      message: `${zero === 1 ? 'One patient has' : `${zero} patients have`} a time of 0. They count at the start only; check that this is not a missing value.`
    });
  }
  // A group whose rows all had to be left out is not drawn or tested.
  const filled = groups.filter((_, i) => patients.some((p) => p.group === i));
  const usable = filled.length === groups.length ? patients : patients.map((p) => ({ ...p, group: filled.indexOf(groups[p.group]!) }));
  return {
    patients: usable, groups: filled, allGroups, strata, causes: causes.length ? causes : [''], codes, unit, headingUnit,
    lateEntry: patients.some((p) => p.start > 0), issues
  };
}
