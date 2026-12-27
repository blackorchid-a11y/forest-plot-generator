import type { AnyChart, Panel } from '@core/chart/contract';
import { type Dataset, datasetFromRoles, type Mapping, type RoleDef } from '@core/data/dataset';
import { isEmptyDataset } from '@core/data/edit';
import { matchColumns, type PreparedTable, prepareTable, type TextTable } from '@core/data/table';
import { chartFor, panelFromGallery } from './registry';

// What happens to a graph when its data changes shape: a table is pasted or
// imported, or a setting asks for other columns.

type Settings = Record<string, unknown>;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export interface Incoming {
  ready: PreparedTable;
  roles: RoleDef[];
  /** The settings of the graph once it has this table. */
  spec: Settings;
  notes: string[];
}

/** Titles and names that belong to example data must not stay behind on the user's own. */
function withoutExample(chart: AnyChart, spec: Settings): Settings {
  const fresh = chart.spec.default() as Settings;
  const out = { ...spec };
  for (const { sample } of chart.gallery) {
    for (const [key, value] of Object.entries((chart.spec.read({ ...fresh, ...sample.wording }) as Settings))) {
      if (sample.wording && key in sample.wording && same(out[key], value)) out[key] = fresh[key];
    }
  }
  return out;
}

/** Matches a table to a graph, with the settings its headings make clear. */
export function readIncoming(panel: Pick<Panel, 'type' | 'spec'>, rows: TextTable, headerRow: number | null, { example = false } = {}): Incoming {
  const chart = chartFor(panel.type);
  const before = example ? withoutExample(chart, panel.spec as Settings) : panel.spec as Settings;
  const headers = headerRow === null ? [] : rows[headerRow] ?? [];
  const found = headers.length ? chart.recognise?.(headers, rows.slice(headerRow! + 1), before) : undefined;
  const spec = chart.spec.read({ ...before, ...found?.spec }) as Settings;
  const roles = chart.roles(spec);
  return { ready: prepareTable(rows, roles, headerRow), roles, spec, notes: found?.notes ?? [] };
}

const shape = (roles: readonly RoleDef[]): string => roles.map((r) => `${r.key}${r.multiple ? '*' : ''}${r.required ? '!' : ''}`).sort().join();

/**
 * The columns again, after a change of settings that asks for other ones, such
 * as "A column for each group". Null when the change asks for nothing new.
 */
export function refit(type: Panel['type'], before: unknown, after: unknown, dataset: Dataset, mapping: Mapping): { mapping: Mapping; columns?: Dataset['columns'] } | null {
  const chart = chartFor(type);
  const roles = chart.roles(after);
  if (shape(chart.roles(before)) === shape(roles)) return null;
  if (isEmptyDataset(dataset)) {
    // Nothing typed yet: the empty table gets the headings this kind of data needs.
    const { input } = after as { input?: unknown };
    const entry = chart.gallery.find((g) => {
      const spec = chart.spec.read({ ...chart.spec.default(), ...g.sample.spec }) as { input?: unknown };
      return spec.input === input && shape(chart.roles(spec)) === shape(roles);
    });
    if (entry) {
      const made = panelFromGallery({ ...entry, type }, { example: false });
      return { mapping: made.panel.mapping, columns: made.dataset.columns };
    }
    const wanted = roles.filter((r) => r.required || r.key === 'group')
      .flatMap((r) => (r.multiple ? [1, 2, 3].map((n) => ({ role: r.key, name: `${r.label} ${n}` })) : [{ role: r.key, name: r.label }]));
    const made = datasetFromRoles('', wanted, []);
    return { mapping: made.mapping, columns: made.dataset.columns };
  }
  const body = dataset.rows.slice(0, 500).map((r) => dataset.columns.map((c) => r.cells[c.id] ?? ''));
  const match = matchColumns(dataset.columns.map((c) => c.name), body, roles);
  const out: Mapping = {};
  match.roles.forEach((role, i) => { if (role) (out[role] ??= []).push(dataset.columns[i]!.id); });
  // What the user had chosen stays where the new match has nothing.
  const used = new Set(Object.values(out).flat());
  for (const role of roles) {
    const kept = (mapping[role.key] ?? []).filter((id) => !used.has(id));
    if (!out[role.key] && kept.length) out[role.key] = role.multiple ? kept : kept.slice(0, 1);
  }
  return { mapping: out };
}
