import { type Recognised, tableFacts } from '@core/data/recognise';
import type { TextTable } from '@core/data/table';
import { type CategoriesInput, type CategoriesSpec, GROUP } from './spec';

const LABELS: Record<CategoriesInput, string> = {
  raw: 'One row per patient', counts: 'Counts in rows', table: 'A table of counts', events: 'Events and totals'
};

/** Tells a list of patients from counts, and counts in rows from a table of them. */
export function recogniseCategories(headers: readonly string[], body: TextTable, spec: CategoriesSpec): Recognised<CategoriesSpec> {
  const facts = tableFacts(headers, body);
  const counts = facts.filter((f) => f.whole && !f.counter);
  const named = (names: RegExp) => counts.some((f) => names.test(f.name) || names.test(f.bare));
  const texts = facts.filter((f) => !f.numeric && !f.empty && !f.counter);
  const first = texts[0];
  let input: CategoriesInput | null = null;
  if (named(/^(events?|withevents?|cases|responders|yes|affected)$/) && named(/^(n|total|patients|size|denominator|participants)$/)) input = 'events';
  else if (texts.length > 0 && counts.length === 1 && named(/^(counts?|n|number|patients|frequency|freq)$/)) input = 'counts';
  else if (texts.length === 1 && counts.length > 1 && !first!.repeats) input = 'table';
  else if (!texts.length && counts.length > 2 && facts[0]!.whole && !facts[0]!.repeats) input = 'table';
  else if (texts.some((f) => f.repeats) && !counts.some((f) => /^(counts?|n|total|freq)/.test(f.name))) input = 'raw';
  if (!input) return { spec: {}, notes: [] };
  const out: Partial<CategoriesSpec> = {};
  if (input !== spec.input) out.input = input;
  // Rows called "Treatment" or "Arm" are the groups, so the columns are the categories.
  if (input === 'table' && !spec.paired) {
    const transposed = first !== undefined && (GROUP.includes(first.bare) || /^(question|statement|item)s?$/.test(first.bare));
    if (transposed !== spec.transposed) out.transposed = transposed;
  }
  return { spec: out, notes: out.input ? [`The table was read as “${LABELS[input]}”.`] : [] };
}
