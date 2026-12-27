import { useEffect, useState } from 'react';
import type { AnyGalleryEntry } from '@charts/registry';
import { currentDataset, currentFigure, currentPanel, useEditor } from '@app/store/editor';
import { useComposed } from '@app/store/figure';
import { closeDialog, useUi } from '@app/store/ui';
import { Button, Modal, TextField } from '@ui/index';
import { shortcut } from '../shortcuts';
import { ExportDialog } from './ExportDialog';
import { Gallery, StartFromDialog } from './Gallery';
import { ImportDialog } from './ImportDialog';

export function Dialogs({ info }: { info: { name: string; version: string } }) {
  const dialog = useUi((s) => s.dialog);
  const panel = useEditor(currentPanel);
  const dataset = useEditor(currentDataset);
  return (
    <>
      {dialog?.kind === 'import' && panel && dataset && <ImportDialog panel={panel} dataset={dataset} source={dialog.source} onClose={closeDialog} />}
      {dialog?.kind === 'export' && <Export />}
      {dialog?.kind === 'gallery' && <GalleryDialog add={dialog.add} />}
      {dialog?.kind === 'shortcuts' && <Shortcuts />}
      {dialog?.kind === 'about' && <About info={info} />}
      <QuestionDialog />
      <PromptDialog />
    </>
  );
}

function Export() {
  const figure = useEditor(currentFigure);
  const composed = useComposed();
  return figure && composed ? <ExportDialog figure={figure} composed={composed} onClose={closeDialog} /> : null;
}

function GalleryDialog({ add }: { add: 'panel' | 'figure' | null }) {
  const [chosen, setChosen] = useState<AnyGalleryEntry | null>(null);
  const title = add === 'panel' ? 'Add a graph to this figure' : add === 'figure' ? 'New figure in this project' : 'New project';
  return (
    <>
      <Modal open={!chosen} wide onClose={closeDialog} title={title}><Gallery onChoose={setChosen} /></Modal>
      <StartFromDialog entry={chosen} add={add} onClose={() => setChosen(null)} onStarted={closeDialog} />
    </>
  );
}

function QuestionDialog() {
  const question = useUi((s) => s.question);
  if (!question) return null;
  return (
    <Modal open onClose={() => question.answer('cancel')} title={question.title} description={question.message} footer={(
      <>
        <span className="spacer" />
        {[...question.options].reverse().map((o) => (
          <Button key={o.id} variant={o.danger ? 'danger' : o.primary ? 'primary' : 'plain'} autoFocus={o.primary} onClick={() => question.answer(o.id)}>{o.label}</Button>
        ))}
      </>
    )}>{null}</Modal>
  );
}

function PromptDialog() {
  const prompt = useUi((s) => s.prompt);
  return prompt ? <PromptBody key={prompt.title + prompt.value} prompt={prompt} /> : null;
}

function PromptBody({ prompt }: { prompt: NonNullable<ReturnType<typeof useUi.getState>['prompt']> }) {
  const [value, setValue] = useState(prompt.value);
  useEffect(() => { document.querySelector<HTMLInputElement>('.prompt input')?.select(); }, []);
  return (
    <Modal open onClose={() => prompt.answer(null)} title={prompt.title} footer={(
      <>
        <span className="spacer" />
        <Button onClick={() => prompt.answer(null)}>Cancel</Button>
        <Button variant="primary" disabled={!value.trim()} onClick={() => prompt.answer(value)}>OK</Button>
      </>
    )}>
      <form className="prompt" onSubmit={(e) => { e.preventDefault(); if (value.trim()) prompt.answer(value); }}>
        <TextField label={prompt.label} value={value} onChange={setValue} />
      </form>
    </Modal>
  );
}

function Shortcuts() {
  const redo = window.app.platform === 'mac' ? shortcut('Z', 'shift') : shortcut('Y');
  const groups: [string, [string, string][]][] = [
    ['Everywhere', [
      ['Undo', shortcut('Z')], ['Redo', redo], ['Save', shortcut('S')], ['Open', shortcut('O')], ['New', shortcut('N')], ['Import data', shortcut('I')], ['Export', shortcut('E')],
      ['Zoom', `${shortcut('+')} / ${shortcut('-')}`], ['Fit in the window', shortcut('0')]
    ]],
    ['In the table', [
      ['Move', 'Arrow keys, Tab, Enter'], ['Jump to the end of the data', shortcut('Arrow')], ['Select more', 'Shift+Arrow'], ['Select everything', shortcut('A')],
      ['Edit a cell', 'F2, or just type'], ['Fill down', shortcut('D')], ['Move rows', `${shortcut('↑', 'alt')} / ${shortcut('↓', 'alt')}`], ['Clear cells', 'Delete']
    ]],
    ['In the figure', [['Open the settings of a part', 'Click it'], ['Edit any text', 'Double-click it'], ['Zoom', window.app.platform === 'mac' ? '⌘ + scroll' : 'Ctrl + scroll']]]
  ];
  return (
    <Modal open wide onClose={closeDialog} title="Keyboard and mouse">
      <div className="shortcuts">
        {groups.map(([title, rows]) => (
          <section key={title}><h3>{title}</h3><dl>{rows.map(([what, keys]) => <div key={what}><dt>{what}</dt><dd>{keys}</dd></div>)}</dl></section>
        ))}
      </div>
    </Modal>
  );
}

function About({ info }: { info: { name: string; version: string } }) {
  return (
    <Modal open onClose={closeDialog} title={info.name}>
      <div className="about">
        <p>Version {info.version}</p>
        <p>Makes medical figures for publication. Everything stays on this computer: the app never sends your data anywhere.</p>
        <p>The statistics are checked against R: metafor, survival, cmprsk, pROC, multcomp and DescTools.</p>
        <p className="field-help">Figure fonts: Arimo, Tinos and Carlito, which match Arial, Times New Roman and Calibri, and Source Sans 3. SIL Open Font License.</p>
      </div>
    </Modal>
  );
}
