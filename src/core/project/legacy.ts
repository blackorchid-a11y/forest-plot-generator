import type { AnyChart, ChartType, Panel } from '../chart/contract';
import { datasetFromRoles, newId } from '../data/dataset';
import { parseNumber } from '../data/parse';
import { DEFAULT_PAGE, type Figure, type Project } from '../figure/types';
import { isObject } from '../spec';
import { DEFAULT_STYLE, normaliseHex } from '../style';
import type { FontFamily } from '../text/fonts';

// Opens projects saved by versions 2 and 3 (.json). Data, order, sections,
// colours, titles, axis and pooling model are kept, so the numbers do not
// change; spacing and sizes follow the new layout.

type Raw = Record<string, unknown>;

export const isLegacy = (raw: Raw): boolean =>
  raw.format === undefined && (Array.isArray(raw.plots) || Array.isArray(raw.data));

const text = (value: unknown): string =>
  (typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '');

const number = (value: unknown): number | null =>
  (typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' ? parseNumber(value).value : null);

const FONTS: Record<string, FontFamily> = {
  arial: 'arimo', helvetica: 'arimo', 'times new roman': 'tinos', georgia: 'tinos', calibri: 'carlito', verdana: 'arimo', comfortaa: 'arimo'
};
/** Fonts with no equivalent in the new set. */
const REPLACED = ['georgia', 'verdana', 'comfortaa'];

interface LegacyRow {
  cells: string[];
  color: string | null;
  position: number;
  order: number;
  section: string;
}

function readRow(raw: unknown, index: number, where: string): LegacyRow {
  if (!isObject(raw)) throw new Error(`${where}, row ${index + 1} is not a valid data row.`);
  // A number as typed; anything that cannot be read stays visible as text.
  const cell = (key: string) => text(raw[key]);
  const group = text(raw.group);
  const color = typeof raw.color === 'string' ? normaliseHex(raw.color.slice(0, 7)) : null;
  const id = number(raw.id) ?? index + 1;
  return {
    cells: [text(raw.variable) || `Variable ${index + 1}`, cell('or'), cell('lowerCI'), cell('upperCI'), cell('pValue'), cell('sampleSize'),
      group.trim() === 'Ungrouped' ? '' : group],
    color, position: number(raw.position) ?? id, order: id, section: group || 'Ungrouped'
  };
}

/** The old order: sections by their first row, rows by position, ties by id. */
function ordered(rows: LegacyRow[]): LegacyRow[] {
  const first = new Map<string, number>();
  for (const row of rows) first.set(row.section, Math.min(first.get(row.section) ?? Infinity, row.position));
  const sections = [...first.keys()].sort((a, b) => first.get(a)! - first.get(b)!);
  return sections.flatMap((section) => rows.filter((r) => r.section === section)
    .sort((a, b) => a.position - b.position || a.order - b.order));
}

export function convertLegacy(raw: Raw, charts: (type: ChartType) => AnyChart | null): { project: Project; notes: string[] } {
  const chart = charts('forest');
  if (!chart) throw new Error('Forest plots are not available.');
  const notes = new Set<string>(['Opened from an earlier version. Data, order, colours, titles and analysis were kept; the layout is new.']);
  const old = Array.isArray(raw.plots)
    ? raw.plots.map((p: unknown, i: number) => {
      const where = `Plot ${i + 1}`;
      if (!isObject(p)) throw new Error(`${where} is not valid.`);
      if (!Array.isArray(p.data)) throw new Error(`${where} is missing its data rows.`);
      return { title: text(p.title), data: p.data, settings: isObject(p.settings) ? p.settings : {}, where };
    })
    : [{ title: '', data: raw.data as unknown[], settings: isObject(raw.settings) ? raw.settings : {}, where: 'The project' }];
  if (!old.length) throw new Error('This project contains no plots.');

  const global = isObject(raw.globalSettings) ? raw.globalSettings : {};
  const datasets: Project['datasets'] = [];
  const panels: Panel[] = old.map(({ title, data, settings, where }, i) => {
    const rows = ordered(data.map((r, n) => readRow(r, n, where)));
    const heading = text(settings.title) || title;
    const { dataset, mapping } = datasetFromRoles(heading || `Plot ${i + 1}`, [
      { role: 'label', name: 'Variable' }, { role: 'estimate', name: 'OR' }, { role: 'low', name: 'Lower CI' },
      { role: 'high', name: 'Upper CI' }, { role: 'p', name: 'P value' }, { role: 'n', name: 'N' }, { role: 'subgroup', name: 'Section' }
    ], rows.map((r) => r.cells));
    dataset.rows.forEach((row, n) => { if (rows[n]!.color) row.format = { color: rows[n]!.color! }; });
    datasets.push(dataset);

    const manual = settings.xAxisMode === 'manual';
    const pooled = settings.metaAnalysis === true;
    return {
      // The old default used the same words for both titles.
      id: newId('p'), type: 'forest', title: old.length === 1 && heading === text(global.mainTitle) ? '' : heading, note: text(settings.footnote), datasetId: dataset.id, mapping, span: 1, heightMm: null,
      spec: chart.spec.read({
        input: 'estimates', measure: 'OR', analysis: pooled ? 'pool' : 'none', method: settings.poolingModel === 'random' ? 'dl' : 'fixed',
        poolSubgroups: false, colorMode: 'significance', color: '#111111', mutedColor: '#808080', sizeMode: 'equal',
        columns: [
          { key: 'n', side: 'left', title: '', show: false },
          { key: 'p', side: 'right', title: '', show: settings.showPValues === true }
        ],
        axis: {
          title: '', scale: settings.scale === 'log' ? 'log' : 'linear', grid: settings.showGridlines === true,
          min: manual ? number(settings.xAxisMin) : null, max: manual ? number(settings.xAxisMax) : null,
          ticks: manual ? text(settings.xAxisTicks).split(',').map((v) => parseFloat(v)).filter(Number.isFinite) : []
        }
      })
    };
  });

  const wanted = text(old[0]!.settings.font).toLowerCase().trim();
  if (REPLACED.includes(wanted)) notes.add(`The font ${text(old[0]!.settings.font)} is no longer offered, so a similar one is used.`);
  const side = global.layout === 'horizontal';
  const figure: Figure = {
    id: newId('f'), name: text(global.mainTitle) || 'Figure 1', title: text(global.mainTitle),
    page: { ...DEFAULT_PAGE, columns: side ? Math.min(Math.max(1, panels.length), 3) : 1 },
    style: { ...DEFAULT_STYLE, font: FONTS[wanted] ?? 'arimo', panelLetters: 'none' },
    panels
  };
  return { project: { datasets, figures: [figure] }, notes: [...notes] };
}
