import type { RoleDef } from './dataset';
import { type ColumnFacts, columnFacts } from './facts';
import { type TextTable } from './table';

// What a new table itself says about the settings of a graph: how its columns
// are arranged and which measure they hold. Each graph decides with these.

export interface Recognised<S> {
  spec: Partial<S>;
  /** What was decided, to tell the user. */
  notes: string[];
}

export const tableFacts = (headers: readonly string[], body: TextTable): ColumnFacts[] =>
  headers.map((h, i) => columnFacts(h, body.slice(0, 500).map((row) => row[i] ?? '')));

/** Whether a heading names a role, by its label, an alias or its pattern. */
export const isNamed = (facts: readonly ColumnFacts[], role: RoleDef): boolean =>
  facts.some((f) => role.aliases.includes(f.name) || role.aliases.includes(f.bare) || (f.numeric && role.pattern?.test(f.name)));

type Input = 'long' | 'wide' | 'summary';
interface Layout {
  input: Input;
  spread: 'sd' | 'sem' | 'ci';
}

/**
 * For measurements in groups or over time: one row for each value, a column
 * for each group or time, or means with their spread. `anyCategory`: a column
 * of names that come back is enough to know that the rows hold single values.
 */
export function recogniseLayout<S extends Layout>(
  headers: readonly string[], body: TextTable, spec: S, across: { long: RoleDef; label: string; anyCategory?: boolean }
): Recognised<Layout> {
  const facts = tableFacts(headers, body);
  const has = (...names: string[]) => facts.some((f) => f.numeric && (names.includes(f.name) || names.includes(f.bare)));
  const matches = (pattern: RegExp) => facts.some((f) => f.numeric && pattern.test(f.name));
  const say = (input: Input, spread: Layout['spread'], label: string): Recognised<Layout> =>
    ({ spec: input === 'summary' ? { input, spread } : { input }, notes: input === spec.input ? [] : [`The table was read as “${label}”.`] });

  if (has('mean', 'average', 'avg', 'media')) {
    const spread = has('sd', 'stddev', 'standarddeviation', 'stdev', 'std', 'de') ? 'sd' : has('sem', 'se', 'stderr', 'standarderror', 'ee') ? 'sem'
      : matches(/lower|^ll$/) && matches(/upper|^ul$/) ? 'ci' : null;
    if (spread) return say('summary', spread, 'Mean, SD and N');
  }
  const measured = facts.filter((f) => f.numeric && !f.counter);
  const named = facts.some((f) => f.repeats && (across.long.aliases.includes(f.name) || across.long.aliases.includes(f.bare)));
  const groups = across.anyCategory && facts.some((f) => !f.numeric && !f.empty && f.repeats && !f.counter);
  if (named || (groups && spec.input !== 'wide')) return say('long', spec.spread, 'One row for each value');
  if (measured.length >= 2) return say('wide', spec.spread, across.label);
  return { spec: {}, notes: [] };
}
