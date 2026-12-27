import { chartFor, type AnyGalleryEntry, panelFromGallery } from '@charts/registry';
import type { Panel } from '@core/chart/contract';
import { type Dataset, newId } from '@core/data/dataset';
import { DEFAULT_PAGE, type Figure } from '@core/figure/types';
import { readProject, writeProject } from '@core/project/format';
import { isKnownChart } from '@charts/registry';
import { DEFAULT_STYLE, type FigureStyle } from '@core/style';
import type { OpenedFile } from '../../shared/bridge';
import {
  closeProject, currentFigure, currentPanel, edit, editFigure, isDirty, markSaved, openInEditor, selectFigure, selectPanel, undo, useEditor
} from './editor';
import { preferredStyle } from './styles';
import { reportError, toast } from './toasts';
import { ask } from './ui';

// What the buttons, menus and shortcuts do.

const lookup = (type: Panel['type']) => (isKnownChart(type) ? chartFor(type) : null);

const newFigure = (name: string, panels: Panel[], style: FigureStyle = preferredStyle()): Figure =>
  ({ id: newId('f'), name, title: '', page: { ...DEFAULT_PAGE }, style, panels });

/** False when the user decided to stay. */
export async function safeToLeave(): Promise<boolean> {
  const state = useEditor.getState();
  if (!isDirty(state)) return true;
  const answer = await ask({
    title: `Save changes to “${state.name}”?`, message: 'Your changes will be lost if you don’t save them.',
    options: [{ id: 'save', label: 'Save', primary: true }, { id: 'discard', label: 'Don’t save' }, { id: 'cancel', label: 'Cancel' }]
  });
  if (answer === 'save') return save();
  return answer === 'discard';
}

/** A new project from the start screen, or a new graph for the open one. */
export async function startFrom(entry: AnyGalleryEntry, { example, add }: { example: boolean; add?: 'panel' | 'figure' }): Promise<boolean> {
  const { panel, dataset } = panelFromGallery(entry, { example });
  if (add && useEditor.getState().project) {
    addPanel(panel, dataset, add);
    return true;
  }
  if (!(await safeToLeave())) return false;
  await window.app.forgetFile();
  openInEditor({ datasets: [dataset], figures: [newFigure('Figure 1', [panel])] }, example ? `${entry.name} (example)` : 'Untitled');
  return true;
}

function addPanel(panel: Panel, dataset: Dataset | null, where: 'panel' | 'figure'): void {
  if (where === 'panel') {
    edit('Add a graph', (p) => {
      if (dataset) p.datasets.push(dataset);
      const figure = p.figures.find((f) => f.id === useEditor.getState().figureId);
      if (!figure) return;
      figure.panels.push(panel);
      // Two graphs side by side is what most people add a second one for.
      if (figure.panels.length === 2 && figure.page.columns === 1) figure.page.columns = panel.type === 'forest' || figure.panels[0]!.type === 'forest' ? 1 : 2;
    });
    selectPanel(panel.id);
    return;
  }
  const style = currentFigure(useEditor.getState())?.style;
  const figure = newFigure(`Figure ${useEditor.getState().project!.figures.length + 1}`, [panel], style);
  edit('Add a figure', (p) => {
    if (dataset) p.datasets.push(dataset);
    p.figures.push(figure);
  });
  selectFigure(figure.id);
}

/** Another graph of the data on screen, e.g. a funnel plot next to a forest plot. */
export function addGraphOfSameData(entry: AnyGalleryEntry): void {
  const state = useEditor.getState();
  const from = currentPanel(state);
  if (!from) return;
  const chart = chartFor(entry.type);
  const spec = chart.spec.read({ ...(chart.spec.default() as object), ...entry.sample.spec, ...chart.adopt?.(from) });
  const known = new Set(chart.roles(spec).map((r) => r.key));
  const mapping = Object.fromEntries(Object.entries(from.mapping).filter(([role]) => known.has(role)));
  addPanel({ id: newId('p'), type: entry.type, title: '', note: '', datasetId: from.datasetId, mapping, spec, span: 1, heightMm: null }, null, 'panel');
}

export const duplicatePanel = (id: string): void => {
  const copyId = newId('p');
  editFigure('Duplicate graph', (f) => {
    const at = f.panels.findIndex((p) => p.id === id);
    if (at >= 0) f.panels.splice(at + 1, 0, { ...structuredClone(currentPlain(f.panels[at]!)), id: copyId });
  });
  selectPanel(copyId);
};

const currentPlain = <T>(draft: T): T => JSON.parse(JSON.stringify(draft)) as T;

export const removePanel = (id: string): void => {
  editFigure('Remove graph', (f) => { f.panels = f.panels.filter((p) => p.id !== id); });
  toast('Graph removed.', { action: { label: 'Undo', run: () => { undo(); } } });
};

export function duplicateFigure(id: string): void {
  const copyId = newId('f');
  edit('Duplicate figure', (p) => {
    const at = p.figures.findIndex((f) => f.id === id);
    if (at < 0) return;
    const copy = currentPlain(p.figures[at]!);
    copy.id = copyId;
    copy.name = `${copy.name} copy`;
    copy.panels.forEach((panel) => { panel.id = newId('p'); });
    p.figures.splice(at + 1, 0, copy);
  });
  selectFigure(copyId);
}

export function removeFigure(id: string): void {
  if ((useEditor.getState().project?.figures.length ?? 0) < 2) return;
  edit('Delete figure', (p) => { p.figures = p.figures.filter((f) => f.id !== id); });
}

// --------------------------------------------------------------------- files

function show(file: OpenedFile): void {
  const opened = readProject(file.text, lookup);
  const name = file.name.replace(/\.(medfig|json)$/i, '');
  openInEditor(opened.project, name, { hasFile: file.canOverwrite && !opened.converted });
  if (opened.converted || !file.canOverwrite) void window.app.forgetFile();
  for (const note of opened.notes) toast(note, { seconds: 10 });
}

/** Opens a project from any source, after dealing with unsaved work. */
async function openFrom(source: () => Promise<OpenedFile | null>): Promise<boolean> {
  try {
    if (!(await safeToLeave())) return false;
    const file = await source();
    if (!file) return false;
    show(file);
    return true;
  } catch (error) {
    reportError(error);
    return false;
  }
}

export const openProject = () => openFrom(() => window.app.openProject());
export const openRecent = (id: string) => openFrom(() => window.app.openRecent(id));
export const openDropped = (file: File) => openFrom(() => window.app.openDropped(file));
export const openWaiting = () => openFrom(() => window.app.waitingFile());

export async function save({ saveAs = false } = {}): Promise<boolean> {
  const state = useEditor.getState();
  if (!state.project) return false;
  try {
    const saved = await window.app.saveProject({ text: writeProject(state.project), suggestedName: state.name, saveAs: saveAs || !state.hasFile });
    if (!saved) return false;
    markSaved(saved.name.replace(/\.medfig$/i, ''));
    toast(`Saved “${saved.name}”.`, { kind: 'success', seconds: 3 });
    return true;
  } catch (error) {
    reportError(error);
    return false;
  }
}

export async function restoreRecovery(): Promise<void> {
  try {
    const found = await window.app.recovery();
    if (!found) return;
    openInEditor(readProject(found.text, lookup).project, found.name, { dirty: true });
    await window.app.forgetFile();
    toast('Your unsaved work is back. Save it to keep it.', { seconds: 8 });
  } catch (error) {
    reportError(error);
  }
}

export async function goHome(): Promise<void> {
  if (!(await safeToLeave())) return;
  await window.app.forgetFile();
  closeProject();
}

export const defaultStyle = DEFAULT_STYLE;
