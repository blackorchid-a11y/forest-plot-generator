import type { Panel } from '../chart/contract';
import type { Dataset } from '../data/dataset';
import type { FigureStyle } from '../style';

export interface FigurePage {
  /** Journal preset the width came from, or "custom". */
  preset: string;
  widthMm: number;
  /** Panels side by side. */
  columns: number;
  gapMm: number;
  marginMm: number;
}

export interface Figure {
  id: string;
  name: string;
  /** Printed above the panels. Journals usually want it in the legend instead. */
  title: string;
  page: FigurePage;
  style: FigureStyle;
  panels: Panel[];
}

export interface Project {
  datasets: Dataset[];
  figures: Figure[];
}

export const DEFAULT_PAGE: FigurePage = { preset: 'general:page', widthMm: 174, columns: 1, gapMm: 6, marginMm: 2 };
