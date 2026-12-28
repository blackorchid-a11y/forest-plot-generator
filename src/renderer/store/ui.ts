import { create } from 'zustand';
import type { TextTable } from '@core/data/table';
import type { DataFile } from '../../shared/bridge';

/** Dialogs and requests that several parts of the window share. */

export interface Question {
  title: string;
  message: string;
  options: { id: string; label: string; primary?: boolean; danger?: boolean }[];
}

export type DialogState =
  | { kind: 'import'; source: { name: string; rows: TextTable } | DataFile | null }
  | { kind: 'export' }
  | { kind: 'gallery'; add: 'panel' | 'figure' | null }
  | { kind: 'shortcuts' }
  | { kind: 'about' };

interface UiState {
  dialog: DialogState | null;
  question: (Question & { answer: (id: string) => void }) | null;
  prompt: { title: string; label: string; value: string; answer: (value: string | null) => void } | null;
  reveal: { rowId: string; role?: string; nonce: number } | null;
  zoom: number | 'fit';
}

export const useUi = create<UiState>(() => ({ dialog: null, question: null, prompt: null, reveal: null, zoom: 'fit' }));

export const openDialog = (dialog: DialogState): void => { useUi.setState({ dialog }); };
export const closeDialog = (): void => { useUi.setState({ dialog: null }); };

/** Asks something in the window. Closing it answers "cancel". */
export const ask = (question: Question): Promise<string> => new Promise((resolve) => {
  useUi.getState().question?.answer('cancel');
  useUi.setState({ question: { ...question, answer: (id) => { useUi.setState({ question: null }); resolve(id); } } });
});

/** Asks for a short text, such as a name. Null when cancelled. */
export const askText = (title: string, label: string, value: string): Promise<string | null> => new Promise((resolve) => {
  useUi.getState().prompt?.answer(null);
  useUi.setState({ prompt: { title, label, value, answer: (text) => { useUi.setState({ prompt: null }); resolve(text?.trim() || null); } } });
});

let nonce = 0;
export const revealCell = (rowId: string, role?: string): void => { nonce += 1; useUi.setState({ reveal: { rowId, role, nonce } }); };
export const setZoom = (zoom: number | 'fit'): void => { useUi.setState({ zoom }); };
