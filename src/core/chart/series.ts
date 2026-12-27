import type { LegendEntry } from '../legend';
import { MARKER_SHAPES, type MarkerShape } from '../scene/build';
import { bool, type Infer, list, object, optionalColor, record, str } from '../spec';
import { type FigureStyle, seriesColor, seriesDash, usesPatterns } from '../style';

// The groups of a graph (arms, curves, categories): what they are called, their
// colours and their order. Every graph with groups keeps them the same way, so
// they are edited the same way.

export const seriesField = () => object({
  /** Names in the order wanted; names missing here follow in data order. */
  order: list(str()),
  styles: record(object({ label: str(), color: optionalColor(), hidden: bool(false) }))
});
export type SeriesSettings = Infer<ReturnType<typeof seriesField>>;

export interface Series {
  /** The group as written in the table. */
  name: string;
  /** What the figure calls it. */
  label: string;
  /** Place in the data: colour and pattern hang on it, so they survive reordering and hiding. */
  slot: number;
  color: string;
  dash: number[];
  shape: MarkerShape;
  hidden: boolean;
}

/** Distinct names in the order in which they first appear. */
export const distinct = (names: Iterable<string>): string[] => [...new Set(names)];

/**
 * Group cells as names, for graphs that show every point: blanks become "No group",
 * unless no row has a group at all. Graphs that compare groups leave such rows out.
 */
export const nameGroups = (cells: readonly string[]): string[] =>
  (cells.some(Boolean) ? cells.map((c) => c || 'No group') : [...cells]);

/** What was chosen for one group, or the defaults. */
export const seriesStyle = (settings: SeriesSettings, name: string): SeriesSettings['styles'][string] =>
  (Object.hasOwn(settings.styles, name) ? settings.styles[name]! : { label: '', color: null, hidden: false });

/** All groups in display order, hidden ones included. */
export function resolveSeries(names: readonly string[], settings: SeriesSettings, style: FigureStyle): Series[] {
  const all = distinct(names);
  const place = (name: string) => {
    const at = settings.order.indexOf(name);
    return at < 0 ? settings.order.length + all.indexOf(name) : at;
  };
  return all.map((name, i) => {
    const slot = style.slots?.get(name) ?? i;
    const own = seriesStyle(settings, name);
    return {
      name, slot,
      label: own.label || name,
      color: own.color ?? seriesColor(style, slot),
      dash: seriesDash(style, slot),
      shape: usesPatterns(style) ? MARKER_SHAPES[slot % 5]! : 'circle',
      hidden: own.hidden
    };
  }).sort((a, b) => place(a.name) - place(b.name));
}

/**
 * Gives each group of a figure one colour place, whatever graph it is in. A graph
 * that shares no group with those before it starts from the first colour again.
 */
export function shareSlots(panels: readonly (readonly string[])[]): Map<string, number> {
  const slots = new Map<string, number>();
  for (const names of panels) {
    const known = names.some((n) => slots.has(n));
    const used = new Set(slots.values());
    distinct(names).forEach((name, i) => {
      if (slots.has(name)) return;
      let slot = i;
      if (known) while (used.has(slot)) slot += 1;
      used.add(slot);
      slots.set(name, slot);
    });
  }
  return slots;
}

/** Changes how one group looks or what it is called. */
export function styleSeries(settings: SeriesSettings, name: string, patch: Partial<SeriesSettings['styles'][string]>): SeriesSettings {
  return { ...settings, styles: { ...settings.styles, [name]: { ...seriesStyle(settings, name), ...patch } } };
}

/** `target` and `edit` for shapes and labels that belong to a group. */
export const seriesTarget = (name: string): string => `series:${name}`;

/** For a chart's `editText`: the new settings when `path` is a group's label, else null. */
export const editSeries = (settings: SeriesSettings, path: string, value: string): SeriesSettings | null =>
  (path.startsWith('series:') ? styleSeries(settings, path.slice(7), { label: value === path.slice(7) ? '' : value }) : null);

export const seriesLegend = (series: Series, key: LegendEntry['key'], rest: Partial<LegendEntry> = {}): LegendEntry => ({
  key, label: series.label, color: series.color, dash: series.dash, shape: series.shape,
  target: seriesTarget(series.name), edit: seriesTarget(series.name), ...rest
});
