import { ChevronDown, Download, House, Plus, Redo2, Undo2 } from 'lucide-react';
import type { Figure } from '@core/figure/types';
import { duplicateFigure, goHome, openProject, removeFigure, save } from '@app/store/actions';
import { edit, editFigure, isDirty, redo, selectFigure, undo, useEditor } from '@app/store/editor';
import { askText, openDialog } from '@app/store/ui';
import { Button, IconButton, MenuButton } from '@ui/index';
import { shortcut } from '../shortcuts';

export function TopBar({ figure }: { figure: Figure }) {
  const name = useEditor((s) => s.name);
  const dirty = useEditor(isDirty);
  const back = useEditor((s) => s.past.at(-1)?.label);
  const forward = useEditor((s) => s.future[0]?.label);
  const figures = useEditor((s) => s.project!.figures);
  return (
    <header className="topbar">
      <IconButton label="Start screen" icon={<House size={16} />} onClick={() => void goHome()} />
      <MenuButton trigger={<button type="button" className="file-name"><span>{name || 'Untitled'}</span>{dirty && <i aria-label="Unsaved changes" title="Unsaved changes" />}<ChevronDown size={13} /></button>} items={[
        { label: 'New…', shortcut: shortcut('N'), run: () => openDialog({ kind: 'gallery', add: null }) },
        { label: 'Open…', shortcut: shortcut('O'), run: () => void openProject() },
        { kind: 'separator' },
        { label: 'Save', shortcut: shortcut('S'), run: () => void save() },
        { label: 'Save as…', shortcut: shortcut('S', 'shift'), run: () => void save({ saveAs: true }) },
        { kind: 'separator' },
        { label: 'Keyboard shortcuts', run: () => openDialog({ kind: 'shortcuts' }) },
        { label: 'About', run: () => openDialog({ kind: 'about' }) }
      ]} />
      <span className="divider" />
      <IconButton label={back ? `Undo: ${back.toLowerCase()}` : 'Undo'} shortcut={shortcut('Z')} disabled={!back} icon={<Undo2 size={16} />} onClick={() => undo()} />
      <IconButton label={forward ? `Redo: ${forward.toLowerCase()}` : 'Redo'} shortcut={window.app.platform === 'mac' ? shortcut('Z', 'shift') : shortcut('Y')} disabled={!forward} icon={<Redo2 size={16} />} onClick={() => redo()} />
      <span className="divider" />
      <MenuButton trigger={<button type="button" className="figure-name"><span>{figure.name}</span><ChevronDown size={13} /></button>} items={[
        ...(figures.length > 1 ? [
          { kind: 'label' as const, label: 'Figures in this project' },
          ...figures.map((f) => ({ label: f.name, checked: f.id === figure.id, run: () => selectFigure(f.id) })),
          { kind: 'separator' as const }
        ] : []),
        { label: 'New figure…', run: () => openDialog({ kind: 'gallery', add: 'figure' }) },
        { label: 'Duplicate this figure', run: () => duplicateFigure(figure.id) },
        { label: 'Rename…', run: () => { void askText('Rename figure', 'Name', figure.name).then((n) => { if (n) editFigure('Rename figure', (f) => { f.name = n; }); }); } },
        ...(figures.length > 1 ? [
          { label: 'Move earlier', disabled: figures[0]!.id === figure.id, run: () => reorder(figure.id, -1) },
          { label: 'Move later', disabled: figures.at(-1)!.id === figure.id, run: () => reorder(figure.id, 1) },
          { kind: 'separator' as const },
          { label: 'Delete this figure', danger: true, run: () => removeFigure(figure.id) }
        ] : [])
      ]} />
      <span className="spacer" />
      <Button icon={<Plus size={15} />} onClick={() => openDialog({ kind: 'gallery', add: 'panel' })}>Add a graph</Button>
      <Button variant="primary" icon={<Download size={15} />} title={`Export (${shortcut('E')})`} onClick={() => openDialog({ kind: 'export' })}>Export</Button>
    </header>
  );
}

const reorder = (id: string, by: 1 | -1) => edit('Move figure', (p) => {
  const at = p.figures.findIndex((f) => f.id === id);
  const [moved] = p.figures.splice(at, 1);
  if (moved) p.figures.splice(at + by, 0, moved);
});
