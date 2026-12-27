import type { DrawContext } from '../axis/draw';
import type { Dataset, Mapping, RoleDef, TableView } from '../data/dataset';
import type { Recognised } from '../data/recognise';
import type { TextTable } from '../data/table';
import type { Rect, SceneNode } from '../scene/types';
import type { Field } from '../spec';

// What a graph type has to provide. The app knows nothing about any particular
// graph beyond this; docs/adding-a-chart.md walks through writing one.

export const CHART_TYPES = [
  'forest', 'funnel', 'survival', 'roc', 'groups', 'categories', 'timecourse', 'scatter', 'agreement'
] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export interface Issue {
  /** error: something could not be drawn. warning: read this. info: a note. */
  severity: 'error' | 'warning' | 'info';
  message: string;
  rowId?: string;
  role?: string;
}

export interface BaseResult {
  issues: Issue[];
  /** Set when there is nothing to draw yet: what the user should do next. */
  empty?: string;
}

/** Space between the panel's edges and its plotting area. */
export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface LayoutContext extends DrawContext {
  /** Points available. A chart must not draw outside its width. */
  width: number;
  /** Fixed height, or null to use the chart's natural height. */
  height: number | null;
  /** Smallest insets to use, so that neighbouring panels line up. */
  minInsets?: Partial<Insets>;
}

export interface PanelLayout {
  /** A legend inside the plotting area lies over data. */
  legendCovers?: boolean;
  width: number;
  height: number;
  nodes: SceneNode[];
  /** Null for charts without a rectangular plotting area to line up. */
  insets: Insets | null;
  plot?: Rect;
  /** Compromises made to fit the space, worth telling the user about. */
  warnings?: string[];
}

export interface StatTable {
  title: string;
  columns: string[];
  rows: string[][];
  note?: string;
}

/** Everything the Results tab shows. */
export interface Description {
  tables: StatTable[];
  /** Sentence(s) for the statistical methods section. */
  methods: string;
  /** Figure legend. */
  legend: string;
  /** One or two sentences for readers who cannot see the figure. */
  alt: string;
}

export interface Sample<S> {
  /** Settings that make this kind of graph, used with or without the example. */
  spec?: Partial<S>;
  /** Settings that only suit the example data, such as titles and group names. */
  wording?: Partial<S>;
  /** `blank` is the heading in a new, empty table; by default the role's own label. Nothing of the example may stay behind there. */
  columns: { role: string; name: string; blank?: string }[];
  rows: (string | number)[][];
}

/** A card on the start screen. A graph type may have several (bar, box...). */
export interface GalleryEntry<S> {
  id: string;
  name: string;
  /** One line: when to use it. */
  blurb: string;
  /** Extra words the search box should find it by. */
  keywords: string;
  /** Realistic example data, clearly fictional. */
  sample: Sample<S>;
}

export interface ChartModule<S, R extends BaseResult> {
  type: ChartType;
  name: string;
  spec: Field<S>;
  gallery: GalleryEntry<S>[];
  /** Reads best at the width of one journal column when it stands alone. */
  compact?: boolean;
  /** The columns this chart reads, which can depend on the settings. */
  roles: (spec: S) => RoleDef[];
  /** Settings that a table pasted or imported makes clear, such as how its columns are arranged. */
  recognise?: (headers: readonly string[], body: TextTable, spec: S) => Recognised<S>;
  /** Pure. Bad cells become issues; this never throws because of data. */
  compute: (table: TableView, spec: S) => R;
  /** Names of the groups that have a colour each, in data order. A figure gives the same name the same colour in all its graphs. */
  coloured?: (result: R, spec: S) => readonly string[];
  /** Pure. */
  layout: (result: R, spec: S, ctx: LayoutContext) => PanelLayout;
  describe: (result: R, spec: S, ctx: Pick<DrawContext, 'style'>) => Description;
  /**
   * Applies text typed straight into the figure, for `edit` paths of this
   * chart's own. "spec.*" and "cell.*" paths are handled by the app.
   */
  editText?: (spec: S, path: string, value: string) => S;
  /**
   * Settings worth keeping when this chart is made from the data of another,
   * such as the measure when a funnel plot follows a forest plot.
   */
  adopt?: (from: Panel) => Partial<S>;
}

// The registry holds modules of many settings types; `any` stands for "the
// settings that go with this module", which callers never look inside.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyChart = ChartModule<any, any>;

export interface Panel {
  id: string;
  type: ChartType;
  title: string;
  /** Small print under the graph. */
  note: string;
  datasetId: string;
  mapping: Mapping;
  spec: unknown;
  /** Columns of the figure grid it covers. */
  span: number;
  /** Null for the natural height. */
  heightMm: number | null;
}

export type { Dataset, Mapping, RoleDef, TableView };
