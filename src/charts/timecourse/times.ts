// Points in time as people write them: 0, "Baseline", "Week 4", "4 wk", "D28".

export interface Time {
  /** As written in the table. */
  name: string;
  /** Place on a time axis, or null when it cannot be told from the name. */
  at: number | null;
}

export interface Course {
  times: Time[];
  /** "Weeks" when the names say so, '' for bare numbers. */
  unit: string;
  /** Every time is a plain number. */
  numeric: boolean;
  /** Every time has a place on the axis, so distances between them are known. */
  measurable: boolean;
}

interface Unit { name: string; days: number; words: string }

const UNITS: Unit[] = [
  { name: 'Seconds', days: 1 / 86400, words: 's|secs?|seconds?|segundos?' },
  { name: 'Minutes', days: 1 / 1440, words: 'min|mins|minutes?|minutos?' },
  { name: 'Hours', days: 1 / 24, words: 'h|hrs?|hours?|horas?' },
  { name: 'Days', days: 1, words: 'd|days?|d[ií]as?' },
  { name: 'Weeks', days: 7, words: 'w|wks?|weeks?|semanas?' },
  { name: 'Months', days: 30.4375, words: 'm|mo|mos|mths?|months?|mes|meses' },
  { name: 'Years', days: 365.25, words: 'y|yrs?|years?|años?' }
];
const NUMBER = '[-+−–]?\\s*\\d+(?:[.,]\\d+)?';
const PATTERNS = UNITS.map(({ words }) => new RegExp(`^(?:(?:${words})\\s*(${NUMBER})|(${NUMBER})\\s*(?:${words}))$`, 'i'));
const START = /^(baseline|basal|before|start|pre|pre-?(dose|treatment|op|operative|intervention)?|enrol?ment|randomi[sz]ation|admission|inicio|antes)$/i;

const toNumber = (text: string): number => Number(text.replace(/\s+/g, '').replace(/[−–]/, '-').replace(',', '.'));

/** A number with its unit (null for a bare number or a word for the start), or null. */
export function parseTime(text: string): { value: number; unit: number | null } | null {
  const trimmed = text.trim();
  if (new RegExp(`^${NUMBER}$`).test(trimmed)) return { value: toNumber(trimmed), unit: null };
  if (START.test(trimmed)) return { value: 0, unit: null };
  for (let unit = 0; unit < UNITS.length; unit += 1) {
    const found = PATTERNS[unit]!.exec(trimmed);
    if (found) return { value: toNumber((found[1] ?? found[2])!), unit };
  }
  return null;
}

/** Times in their order: by time when that can be read from the names, otherwise as in the table. */
export function readTimes(names: readonly string[]): Course {
  const parsed = names.map(parseTime);
  const measurable = names.length > 0 && parsed.every((p) => p !== null);
  const numeric = measurable && names.every((n) => new RegExp(`^${NUMBER}$`).test(n.trim()));
  if (!measurable) return { times: names.map((name) => ({ name, at: null })), unit: '', numeric: false, measurable: false };
  // With several units, everything is counted in the largest: "Day 7" and "Month 3" in months.
  const units = parsed.map((p) => p!.unit).filter((u): u is number => u !== null);
  const largest = units.length ? Math.max(...units) : null;
  const times = names.map((name, i): Time => {
    const { value, unit } = parsed[i]!;
    return { name, at: unit === null || largest === null ? value : (value * UNITS[unit]!.days) / UNITS[largest]!.days };
  });
  // Two names for one moment, such as "Baseline" and "Week 0", keep the order of the table.
  times.sort((a, b) => a.at! - b.at!);
  return { times, unit: largest === null ? '' : UNITS[largest]!.name, numeric, measurable: new Set(times.map((t) => t.at)).size === times.length };
}

/** A time typed by the user, such as the start of a shaded period, in the unit of the course. */
export function findTime(text: string, course: Course): number | null {
  if (!course.measurable) return null;
  const known = placeOf(text, course);
  if (known >= 0) return course.times[known]!.at;
  const parsed = parseTime(text);
  if (!parsed) return null;
  const at = UNITS.findIndex((u) => u.name === course.unit);
  return parsed.unit === null || at < 0 ? parsed.value : (parsed.value * UNITS[parsed.unit]!.days) / UNITS[at]!.days;
}

/** The time with this name, or −1. */
const placeOf = (text: string, { times }: Course): number =>
  times.findIndex((t) => t.name.trim().toLowerCase() === text.trim().toLowerCase());

/**
 * Where a typed time stands on the axis: in the unit of the course when it is
 * true to scale, else counted in times from 0. Null when it means nothing here.
 */
export function axisPlace(text: string, course: Course, even: boolean): number | null {
  if (!even) return findTime(text, course);
  const known = placeOf(text, course);
  if (known >= 0) return known;
  const at = findTime(text, course);
  if (at === null) return null;
  const { times } = course;
  const next = times.findIndex((t) => t.at! >= at);
  if (next < 0) return times.length - 0.5;
  if (next === 0) return -0.5;
  const before = times[next - 1]!.at!;
  return next - 1 + (at - before) / (times[next]!.at! - before);
}
