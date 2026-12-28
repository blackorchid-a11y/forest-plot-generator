import { create } from 'zustand';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
  action?: { label: string; run: () => void };
  /** A newer message with the same key takes the place of this one. */
  key?: string;
}

export const useToasts = create<{ toasts: Toast[] }>(() => ({ toasts: [] }));

let next = 1;

export function toast(message: string, { kind = 'info', action, seconds, key }: { kind?: Toast['kind']; action?: Toast['action']; seconds?: number; key?: string } = {}): void {
  const id = next++;
  useToasts.setState((s) => ({ toasts: [...s.toasts.filter((t) => t.message !== message && (!key || t.key !== key)).slice(-2), { id, kind, message, action, key }] }));
  // Errors stay long enough to be read twice.
  setTimeout(() => dismiss(id), (seconds ?? (kind === 'error' ? 12 : 5)) * 1000);
}

export const dismiss = (id: number): void => { useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })); };

/** Messages about one project mean nothing in the next. */
export const clearToasts = (): void => { useToasts.setState({ toasts: [] }); };

export const reportError = (error: unknown): void => { toast(error instanceof Error ? error.message : String(error), { kind: 'error' }); };
