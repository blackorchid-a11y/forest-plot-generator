import { create } from 'zustand';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
  action?: { label: string; run: () => void };
}

export const useToasts = create<{ toasts: Toast[] }>(() => ({ toasts: [] }));

let next = 1;

export function toast(message: string, { kind = 'info', action, seconds }: { kind?: Toast['kind']; action?: Toast['action']; seconds?: number } = {}): void {
  const id = next++;
  useToasts.setState((s) => ({ toasts: [...s.toasts.filter((t) => t.message !== message).slice(-3), { id, kind, message, action }] }));
  // Errors stay long enough to be read twice.
  setTimeout(() => dismiss(id), (seconds ?? (kind === 'error' ? 12 : 5)) * 1000);
}

export const dismiss = (id: number): void => { useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })); };

export const reportError = (error: unknown): void => { toast(error instanceof Error ? error.message : String(error), { kind: 'error' }); };
