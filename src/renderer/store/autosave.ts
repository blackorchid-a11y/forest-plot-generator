import { writeProject } from '@core/project/format';
import { isDirty, useEditor } from './editor';

// Keeps a copy of unsaved work, so a crash or power cut costs seconds.

const IDLE_MS = 2000;
const LONGEST_MS = 10000;

export function startAutosave(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waitingSince = 0;
  let shown = '';

  const write = () => {
    waitingSince = 0;
    const state = useEditor.getState();
    if (!state.project || !isDirty(state)) return;
    window.app.autosave({ name: state.name, text: writeProject(state.project) }).catch((error: unknown) => { console.error('Autosave failed:', error); });
  };

  const off = useEditor.subscribe((state, before) => {
    const dirty = isDirty(state);
    const key = `${state.name}|${dirty}`;
    if (key !== shown) {
      shown = key;
      window.app.setDocument({ name: state.name, dirty });
    }
    if (state.project === before.project && state.savedAt === before.savedAt) return;
    clearTimeout(timer);
    if (!dirty) {
      waitingSince = 0;
      // The start screen offers a recovery copy itself, so opening it must
      // not throw that copy away: only saved or discarded work does.
      if (before.project) void window.app.autosave(null).catch(() => {});
      return;
    }
    waitingSince ||= Date.now();
    timer = setTimeout(write, Math.max(0, Math.min(IDLE_MS, waitingSince + LONGEST_MS - Date.now())));
  });
  return () => { off(); clearTimeout(timer); };
}
