import { type AnyChart, CHART_TYPES, type ChartType, type GalleryEntry, type Panel } from '@core/chart/contract';
import { type Dataset, datasetFromRoles, newId } from '@core/data/dataset';
import { categories } from './categories';
import { funnel } from './funnel';
import { scatter } from './scatter';
import { agreement } from './agreement';
import { forest } from './forest';
import { roc } from './roc';
import { survival } from './survival';

// Every graph the app knows. Adding one here is all it takes for it to appear
// on the start screen; docs/adding-a-chart.md has the details.

const modules: Partial<Record<ChartType, AnyChart>> = {
  forest, funnel, survival, roc, categories, scatter, agreement
};

export const chartFor = (type: ChartType): AnyChart => {
  const found = modules[type];
  if (!found) throw new Error(`Unknown graph type: ${type}`);
  return found;
};

export const isKnownChart = (type: unknown): type is ChartType => CHART_TYPES.includes(type as ChartType) && Boolean(modules[type as ChartType]);

export const allCharts = (): AnyChart[] => CHART_TYPES.flatMap((type) => modules[type] ?? []);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGalleryEntry = GalleryEntry<any> & { type: ChartType };

export const allGalleryEntries = (): AnyGalleryEntry[] =>
  allCharts().flatMap((chart) => chart.gallery.map((entry) => ({ ...entry, type: chart.type })));

/** A new panel with its own data table: the example, or an empty table with the same columns. */
export function panelFromGallery(
  entry: AnyGalleryEntry, { example }: { example: boolean }
): { panel: Panel; dataset: Dataset } {
  const chart = chartFor(entry.type);
  const spec = chart.spec.read({ ...chart.spec.default(), ...entry.sample.spec, ...(example ? entry.sample.wording : {}) });
  const rows = example ? entry.sample.rows.map((row) => row.map(String)) : [];
  const { dataset, mapping } = datasetFromRoles(example ? 'Example data' : 'Data', entry.sample.columns, rows);
  return {
    dataset,
    panel: { id: newId('p'), type: entry.type, title: '', note: '', datasetId: dataset.id, mapping, spec, span: 1, heightMm: null }
  };
}
