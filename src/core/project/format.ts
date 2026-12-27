import { type AnyChart, CHART_TYPES, type ChartType, type Panel } from '../chart/contract';
import { type Dataset, type Mapping, newId, type Row } from '../data/dataset';
import { DEFAULT_PAGE, type Figure, type FigurePage, type Project } from '../figure/types';
import { bool, color, type Infer, isObject, list, num, object, oneOf, optionalNum, str } from '../spec';
import { DEFAULT_STYLE, type FigureStyle, normaliseHex, PALETTES, type PaletteId } from '../style';
import { FONT_FAMILIES } from '../text/fonts';
import { convertLegacy, isLegacy } from './legacy';

// The .medfig file: JSON with every table and figure. Files are edited by
// hand, sent by e-mail and written by other versions, so reading one never
// trusts it: wrong values fall back to defaults and nothing can crash the app.

export const FORMAT = 'medfig';
export const FORMAT_VERSION = 1;

export interface OpenedProject {
  project: Project;
  /** Things the user should know, such as settings that could not be kept. */
  notes: string[];
  /** Converted from version 2 or 3; saving must not overwrite the old file. */
  converted: boolean;
  /** Something in the file is not in the project, so saving must not overwrite it either. */
  partial: boolean;
}

export type ChartLookup = (type: ChartType) => AnyChart | null;

const styleField = object({
  font: oneOf(FONT_FAMILIES, DEFAULT_STYLE.font),
  fontSize: num(DEFAULT_STYLE.fontSize, { min: 4, max: 40 }),
  ink: color(DEFAULT_STYLE.ink),
  axisWidth: num(DEFAULT_STYLE.axisWidth, { min: 0.1, max: 6 }),
  dataWidth: num(DEFAULT_STYLE.dataWidth, { min: 0.1, max: 10 }),
  palette: oneOf(Object.keys(PALETTES) as PaletteId[], DEFAULT_STYLE.palette),
  colors: {
    default: () => [],
    read: (raw: unknown) => (Array.isArray(raw) ? raw.slice(0, 16).map((v) => (typeof v === 'string' ? normaliseHex(v) : null)) : [])
  },
  patterns: bool(DEFAULT_STYLE.patterns),
  tickLength: num(DEFAULT_STYLE.tickLength, { min: 0, max: 20 }),
  numbers: object({
    decimalMark: oneOf(['.', ',', '·'] as const, '.'),
    leadingZeroP: bool(DEFAULT_STYLE.numbers.leadingZeroP),
    pSymbol: str(DEFAULT_STYLE.numbers.pSymbol),
    interval: oneOf(['dash', 'to', 'comma'] as const, DEFAULT_STYLE.numbers.interval)
  }),
  panelLetters: oneOf(['upper', 'lower', 'paren', 'none'] as const, DEFAULT_STYLE.panelLetters),
  background: oneOf(['white', 'none'] as const, DEFAULT_STYLE.background)
});

export const readStyle = (raw: unknown): FigureStyle => styleField.read(raw) satisfies Infer<typeof styleField>;

const pageField = object({
  preset: str(DEFAULT_PAGE.preset),
  widthMm: num(DEFAULT_PAGE.widthMm, { min: 20, max: 1200 }),
  columns: num(DEFAULT_PAGE.columns, { min: 1, max: 6, integer: true }),
  gapMm: num(DEFAULT_PAGE.gapMm, { min: 0, max: 60 }),
  marginMm: num(DEFAULT_PAGE.marginMm, { min: 0, max: 60 })
});

export const readPage = (raw: unknown): FigurePage => pageField.read(raw);

const text = (raw: unknown, fallback = ''): string =>
  (typeof raw === 'string' ? raw : typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : fallback);

/** Keeps usable ids and replaces missing or repeated ones. */
const uniqueIds = (prefix: string) => {
  const seen = new Set<string>();
  return (raw: unknown): string => {
    const id = text(raw);
    const result = /^[\w-]{1,64}$/.test(id) && !seen.has(id) && !(id in Object.prototype) ? id : newId(prefix);
    seen.add(result);
    return result;
  };
};

function readDataset(raw: unknown, id: string): Dataset {
  const source = isObject(raw) ? raw : {};
  const columnId = uniqueIds('c');
  const columns = list({ default: () => ({}), read: (c) => c })
    .read(source.columns)
    .slice(0, 256)
    .map((c) => ({ id: columnId(isObject(c) ? c.id : null), name: text(isObject(c) ? c.name : null) }));
  const rowId = uniqueIds('r');
  const rows = (Array.isArray(source.rows) ? source.rows.slice(0, 50000) : []).map((entry): Row => {
    const row = isObject(entry) ? entry : {};
    const cells = isObject(row.cells) ? row.cells : {};
    const format = isObject(row.format) ? row.format : {};
    const kept: Row['format'] = {
      ...(typeof format.color === 'string' && normaliseHex(format.color) ? { color: normaliseHex(format.color)! } : {}),
      ...(format.bold === true ? { bold: true } : {}),
      ...(format.excluded === true ? { excluded: true } : {}),
      ...(format.summary === true ? { summary: true } : {})
    };
    return {
      id: rowId(row.id),
      cells: Object.fromEntries(columns.flatMap((c) => {
        const value = Object.hasOwn(cells, c.id) ? text(cells[c.id]) : '';
        return value ? [[c.id, value]] : [];
      })),
      ...(Object.keys(kept).length ? { format: kept } : {})
    };
  });
  return { id, name: text(source.name, 'Data') || 'Data', columns, rows };
}

/** Reads the text of a project file. Throws only when it is not one at all. */
export function readProject(source: string, charts: ChartLookup): OpenedProject {
  let raw: unknown;
  try {
    raw = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('This file is damaged or is not a project file.');
  }
  if (!isObject(raw)) throw new Error('This file does not contain a project.');
  if (isLegacy(raw)) return { ...convertLegacy(raw, charts), converted: true, partial: false };
  if (raw.format !== FORMAT) throw new Error('This file is not a project from this app.');

  const notes: string[] = [];
  const newer = typeof raw.version === 'number' && raw.version > FORMAT_VERSION;
  if (newer) {
    notes.push('This project was saved by a newer version of the app. Some settings may be missing.');
  }
  const datasetId = uniqueIds('d');
  const datasets = (Array.isArray(raw.datasets) ? raw.datasets : []).slice(0, 200)
    .map((d) => readDataset(d, datasetId(isObject(d) ? d.id : null)));
  const figureId = uniqueIds('f');
  const panelId = uniqueIds('p');
  let dropped = 0;

  const figures = (Array.isArray(raw.figures) ? raw.figures : []).slice(0, 200).filter(isObject).map((f): Figure => ({
    id: figureId(f.id),
    name: text(f.name, 'Figure') || 'Figure',
    title: text(f.title),
    page: readPage(f.page),
    style: readStyle(f.style),
    panels: (Array.isArray(f.panels) ? f.panels : []).slice(0, 60).flatMap((p): Panel[] => {
      const type = isObject(p) ? CHART_TYPES.find((t) => t === p.type) : undefined;
      const chart = type ? charts(type) : null;
      const dataset = isObject(p) ? datasets.find((d) => d.id === p.datasetId) : undefined;
      if (!isObject(p) || !type || !chart || !dataset) {
        dropped += 1;
        return [];
      }
      return [{
        id: panelId(p.id), type, title: text(p.title), note: text(p.note), datasetId: dataset.id,
        mapping: readMapping(p.mapping, dataset),
        spec: chart.spec.read(p.spec),
        span: num(1, { min: 1, max: 6, integer: true }).read(p.span),
        heightMm: optionalNum({ min: 15, max: 1200 }).read(p.heightMm)
      }];
    })
  }));
  if (dropped) notes.push(`${dropped === 1 ? 'One graph' : `${dropped} graphs`} could not be read and ${dropped === 1 ? 'was' : 'were'} left out.`);
  const partial = newer || dropped > 0;
  if (partial) notes.push('To keep the file as it is, saving will ask for a new name.');
  if (!figures.length) throw new Error('This project contains no figures.');
  return { project: { datasets, figures }, notes, converted: false, partial };
}

function readMapping(raw: unknown, dataset: Dataset): Mapping {
  const known = new Set(dataset.columns.map((c) => c.id));
  const out: Mapping = {};
  if (!isObject(raw)) return out;
  for (const [role, ids] of Object.entries(raw)) {
    if (!/^\w{1,40}$/.test(role) || role in Object.prototype || !Array.isArray(ids)) continue;
    const kept = ids.filter((id): id is string => typeof id === 'string' && known.has(id));
    if (kept.length) out[role] = kept;
  }
  return out;
}

export const writeProject = (project: Project): string => JSON.stringify({
  format: FORMAT,
  version: FORMAT_VERSION,
  // Tables no figure uses any more would only grow the file.
  datasets: project.datasets.filter((d) => project.figures.some((f) => f.panels.some((p) => p.datasetId === d.id))),
  figures: project.figures
}, null, 1);
