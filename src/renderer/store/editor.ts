import { applyPatches, type Draft, enablePatches, type Patch, produceWithPatches } from 'immer';
import { create } from 'zustand';
import { chartFor } from '@charts/registry';
import type { Panel } from '@core/chart/contract';
import type { Dataset } from '@core/data/dataset';
import type { Figure, Project } from '@core/figure/types';

enablePatches();

// The open project and everything that changes it. All changes go through
// edit(), which records how to undo them; nothing else may write a project.

interface Step {
  label: string;
  redo: Patch[];
  undo: Patch[];
  key: string | null;
  time: number;
  /** Where the user was, so that undo returns them to what changed. */
  figureId: string;
  panelId: string;
}

/** What the settings panel shows and where the last click pointed. */
export interface Focus {
  tab: 'graph' | 'style' | 'page' | 'results';
  target: string | null;
  /** Changes on every click, so clicking the same thing twice works. */
  nonce: number;
}

export interface EditorState {
  project: Project | null;
  /** File or figure name shown in the title bar. */
  name: string;
  /** Whether the project has a file of its own. */
  hasFile: boolean;
  figureId: string;
  panelId: string;
  past: Step[];
  future: Step[];
  /** Position in the history that matches the file on disk. */
  savedAt: number | null;
  focus: Focus;
}

const EMPTY: EditorState = {
  project: null, name: '', hasFile: false, figureId: '', panelId: '', past: [], future: [], savedAt: 0,
  focus: { tab: 'graph', target: null, nonce: 0 }
};

export const useEditor = create<EditorState>(() => EMPTY);

const MAX_STEPS = 300;
/** Edits of one setting this close together count as one step. */
const MERGE_MS = 900;

export interface EditOptions {
  /** Consecutive edits with the same key are undone together. */
  key?: string;
}

export function edit(label: string, recipe: (draft: Draft<Project>) => void, { key }: EditOptions = {}): void {
  const state = useEditor.getState();
  if (!state.project) return;
  const [project, redo, undo] = produceWithPatches(state.project, recipe);
  if (!redo.length) return;
  const now = Date.now();
  const last = state.past.at(-1);
  const merge = key !== undefined && last?.key === key && now - last.time < MERGE_MS && state.savedAt !== state.past.length;
  const step: Step = merge
    ? { ...last, redo: [...last.redo, ...redo], undo: [...undo, ...last.undo], time: now }
    : { label, redo, undo, key: key ?? null, time: now, figureId: state.figureId, panelId: state.panelId };
  let past = merge ? [...state.past.slice(0, -1), step] : [...state.past, step];
  let { savedAt } = state;
  // Saved state lost to a new branch of history can no longer be returned to.
  if (savedAt !== null && savedAt > state.past.length) savedAt = null;
  if (past.length > MAX_STEPS) {
    past = past.slice(1);
    savedAt = savedAt === null || savedAt === 0 ? null : savedAt - 1;
  }
  useEditor.setState({ project, past, future: [], savedAt, ...validIds(project, state) });
}

/** Points the selection at something that still exists. */
function validIds(project: Project, state: Pick<EditorState, 'figureId' | 'panelId'>) {
  const figure = project.figures.find((f) => f.id === state.figureId) ?? project.figures[0]!;
  const panel = figure.panels.find((p) => p.id === state.panelId) ?? figure.panels[0];
  return { figureId: figure.id, panelId: panel?.id ?? '' };
}

export function undo(): string | null {
  const state = useEditor.getState();
  const step = state.past.at(-1);
  if (!step || !state.project) return null;
  const project = applyPatches(state.project, step.undo) as Project;
  useEditor.setState({
    project, past: state.past.slice(0, -1), future: [{ ...step, key: null }, ...state.future], ...validIds(project, step)
  });
  return step.label;
}

export function redo(): string | null {
  const state = useEditor.getState();
  const step = state.future[0];
  if (!step || !state.project) return null;
  const project = applyPatches(state.project, step.redo) as Project;
  useEditor.setState({ project, past: [...state.past, step], future: state.future.slice(1), ...validIds(project, step) });
  return step.label;
}

export function openInEditor(project: Project, name: string, { hasFile = false, dirty = false } = {}): void {
  const figure = project.figures[0]!;
  useEditor.setState({
    ...EMPTY, project, name, hasFile, figureId: figure.id, panelId: figure.panels[0]?.id ?? '', savedAt: dirty ? null : 0,
    focus: { tab: 'graph', target: null, nonce: 0 }
  });
}

export const closeProject = (): void => { useEditor.setState(EMPTY); };

export const markSaved = (name: string): void => {
  useEditor.setState((s) => ({ name, hasFile: true, savedAt: s.past.length }));
};

export const isDirty = (s: EditorState): boolean => s.project !== null && s.savedAt !== s.past.length;

export const selectPanel = (panelId: string): void => { useEditor.setState({ panelId }); };
export const selectFigure = (figureId: string): void => {
  useEditor.setState((s) => ({ figureId, panelId: s.project?.figures.find((f) => f.id === figureId)?.panels[0]?.id ?? '' }));
};

export const showTab = (tab: Focus['tab']): void => { useEditor.setState((s) => ({ focus: { tab, target: null, nonce: s.focus.nonce + 1 } })); };
export const focusTarget = (tab: Focus['tab'], target: string | null): void => {
  useEditor.setState((s) => ({ focus: { tab, target, nonce: s.focus.nonce + 1 } }));
};

// ----------------------------------------------------------------- selectors

export const currentFigure = (s: EditorState): Figure | null => s.project?.figures.find((f) => f.id === s.figureId) ?? null;
export const currentPanel = (s: EditorState): Panel | null => currentFigure(s)?.panels.find((p) => p.id === s.panelId) ?? null;
export const currentDataset = (s: EditorState): Dataset | null => {
  const id = currentPanel(s)?.datasetId;
  return s.project?.datasets.find((d) => d.id === id) ?? null;
};

// ---------------------------------------------------------- targeted editing

export const editFigure = (label: string, recipe: (figure: Draft<Figure>) => void, options?: EditOptions): void => {
  const { figureId } = useEditor.getState();
  edit(label, (p) => { const f = p.figures.find((x) => x.id === figureId); if (f) recipe(f); }, options);
};

export const editPanel = (label: string, recipe: (panel: Draft<Panel>) => void, options?: EditOptions, id?: string): void => {
  const panelId = id ?? useEditor.getState().panelId;
  editFigure(label, (f) => { const panel = f.panels.find((x) => x.id === panelId); if (panel) recipe(panel); }, options);
};

/** Changes settings of the current graph. Values pass the chart's own schema. */
export function editSpec(patch: Record<string, unknown>, id?: string): void {
  const panelId = id ?? useEditor.getState().panelId;
  const panel = currentFigure(useEditor.getState())?.panels.find((p) => p.id === panelId);
  if (!panel) return;
  const next = chartFor(panel.type).spec.read({ ...(panel.spec as object), ...patch }) as Record<string, unknown>;
  editPanel('Change settings', (draft) => {
    const spec = draft.spec as Record<string, unknown>;
    for (const key of Object.keys(patch)) {
      if (JSON.stringify(spec[key]) !== JSON.stringify(next[key])) spec[key] = next[key];
    }
  }, { key: `spec:${panelId}:${Object.keys(patch).join()}` }, panelId);
}

export const editDataset = (label: string, recipe: (dataset: Draft<Dataset>) => void, options?: EditOptions, id?: string): void => {
  const datasetId = id ?? currentPanel(useEditor.getState())?.datasetId;
  edit(label, (p) => { const d = p.datasets.find((x) => x.id === datasetId); if (d) recipe(d); }, options);
};
