import type { MenuCommand } from '../shared/bridge';
import { commitEditing, openProject, save } from './store/actions';
import { currentPanel, isDirty, redo, undo, useEditor } from './store/editor';
import { openDialog, setZoom, useUi } from './store/ui';

// One place for what a menu item or a shortcut does. Both can deliver the
// same key press, so a repeat from the other side within a moment is ignored.

type Source = 'menu' | 'keyboard';
let last: { command: MenuCommand; source: Source; time: number } | null = null;

const zoomBy = (factor: number) => {
  const now = useUi.getState().zoom;
  const shown = now === 'fit' ? Number(document.querySelector('.zoom-value')?.textContent?.replace('%', '') ?? 100) / 100 : now;
  setZoom(Math.min(6, Math.max(0.2, shown * factor)));
};

export function runCommand(command: MenuCommand, source: Source): void {
  const now = Date.now();
  if (last && last.command === command && last.source !== source && now - last.time < 50) return;
  last = { command, source, time: now };
  const state = useEditor.getState();
  const open = state.project !== null;
  const { dialog, question, prompt } = useUi.getState();
  const busy = dialog !== null || question !== null || prompt !== null;
  switch (command) {
    case 'new': if (!busy && open) openDialog({ kind: 'gallery', add: null }); break;
    case 'open': if (!busy) void openProject(); break;
    case 'save': void save(); break;
    case 'save-as': void save({ saveAs: true }); break;
    case 'save-and-close': void save().then((saved) => { if (saved) window.app.closeNow(); }); break;
    case 'closing': commitEditing(); window.app.closing(isDirty(useEditor.getState())); break;
    case 'import': if (!busy && currentPanel(state)) openDialog({ kind: 'import', source: null }); break;
    case 'export': if (!busy && open) openDialog({ kind: 'export' }); break;
    case 'undo': case 'redo': {
      // Text being typed has its own history.
      const at = document.activeElement;
      if (at instanceof HTMLElement && at.closest('.grid-cell input, .text-editor')) document.execCommand(command);
      else if (!busy) (command === 'undo' ? undo : redo)();
      break;
    }
    case 'zoom-in': zoomBy(1.2); break;
    case 'zoom-out': zoomBy(1 / 1.2); break;
    case 'zoom-fit': setZoom('fit'); break;
    case 'shortcuts': if (!busy) openDialog({ kind: 'shortcuts' }); break;
    case 'about': if (!busy) openDialog({ kind: 'about' }); break;
    default:
  }
}

const mac = () => window.app.platform === 'mac';

function commandFor(e: KeyboardEvent): MenuCommand | null {
  if (e.altKey || !(mac() ? e.metaKey : e.ctrlKey)) return null;
  const key = e.key.toLowerCase();
  if (e.shiftKey) return key === 's' ? 'save-as' : key === 'z' ? 'redo' : key === '+' ? 'zoom-in' : null;
  const map: Record<string, MenuCommand> = {
    n: 'new', o: 'open', s: 'save', i: 'import', e: 'export', z: 'undo', '=': 'zoom-in', '+': 'zoom-in', '-': 'zoom-out', 0: 'zoom-fit', ...(mac() ? {} : { y: 'redo' })
  };
  return map[key] ?? null;
}

export function listenForCommands(): () => void {
  const onKey = (e: KeyboardEvent) => {
    const command = commandFor(e);
    if (!command) return;
    const editingText = (command === 'undo' || command === 'redo') && (e.target as HTMLElement).closest?.('.grid-cell input, .text-editor');
    if (editingText) return;
    e.preventDefault();
    runCommand(command, 'keyboard');
  };
  window.addEventListener('keydown', onKey, true);
  const off = window.app.onMenu((command) => runCommand(command, 'menu'));
  return () => { window.removeEventListener('keydown', onKey, true); off(); };
}
