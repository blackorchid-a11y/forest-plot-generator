import { Component, type ErrorInfo, type ReactNode, useEffect, useState } from 'react';
import { Tooltip } from 'radix-ui';
import { writeProject } from '@core/project/format';
import { listenForCommands } from './commands';
import { Dialogs } from './shell/Dialogs';
import { StartScreen } from './shell/StartScreen';
import { Workspace } from './shell/Workspace';
import { openDropped, openWaiting, restoreRecovery } from './store/actions';
import { startAutosave } from './store/autosave';
import { currentPanel, undo, useEditor } from './store/editor';
import { reportError, toast } from './store/toasts';
import { openDialog, useUi } from './store/ui';
import { Button, Toasts } from '@ui/index';

const DATA_FILE = /\.(csv|tsv|txt|xlsx|xls|xlsm|xlsb|ods)$/i;

export function App() {
  const open = useEditor((s) => s.project !== null);
  const [info, setInfo] = useState({ name: 'Forest Plot Generator', version: '' });
  const [over, setOver] = useState(false);

  useEffect(() => {
    window.app.info().then(setInfo).catch(reportError);
    void openWaiting().then(async (opened) => {
      // The start screen offers unsaved work itself. A project opened from the desktop goes past it.
      const found = opened ? await window.app.recovery() : null;
      if (found) toast(`“${found.name || 'Untitled'}” from last time was not saved.`, { seconds: 60, action: { label: 'Restore it', run: () => void restoreRecovery() } });
    }).catch(reportError);
    const off = [startAutosave(), listenForCommands(), window.app.onFileWaiting(() => void openWaiting())];
    return () => off.forEach((f) => f());
  }, []);

  // Files can be dropped anywhere: projects open, data goes to import.
  useEffect(() => {
    let depth = 0;
    const has = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => { if (has(e)) { depth += 1; setOver(true); } };
    const leave = (e: DragEvent) => { if (has(e)) { depth -= 1; if (depth <= 0) setOver(false); } };
    const dragOver = (e: DragEvent) => { if (has(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      depth = 0;
      setOver(false);
      if (!has(e) || e.defaultPrevented) return;
      e.preventDefault();
      const file = e.dataTransfer!.files[0];
      if (!file) return;
      if (DATA_FILE.test(file.name)) {
        if (!currentPanel(useEditor.getState())) {
          toast('Choose a graph first, then drop your data on it.');
          return;
        }
        window.app.readDroppedData(file).then((data) => openDialog({ kind: 'import', source: data })).catch(reportError);
      } else void openDropped(file);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', dragOver);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', dragOver);
      window.removeEventListener('drop', drop);
    };
  }, []);

  return (
    <Tooltip.Provider delayDuration={400} skipDelayDuration={200}>
      <Guard>
        {open ? <Workspace /> : <StartScreen appName={info.name} />}
        <Dialogs info={info} />
      </Guard>
      {over && <div className="drop-hint" aria-hidden>{open ? 'Drop data or a project here' : 'Drop a project here'}</div>}
      <Toasts />
    </Tooltip.Provider>
  );
}

/** Catches a drawing failure and offers a way back that keeps the work. */
class Guard extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) { return { error }; }

  override componentDidCatch(error: Error, info: ErrorInfo) { console.error('The window could not be drawn:', error, info.componentStack); }

  override render() {
    if (!this.state.error) return this.props.children;
    const retry = () => { useUi.setState({ dialog: null, question: null, prompt: null }); this.setState({ error: null }); };
    const { project, name, past } = useEditor.getState();
    return (
      <div className="crash" role="alert">
        <h1>Something went wrong</h1>
        <p>Your work is still here. Undoing the last change usually helps.</p>
        <p className="field-help">{this.state.error.message}</p>
        <div>
          {past.length > 0 && <Button variant="primary" onClick={() => { undo(); retry(); }}>Undo the last change</Button>}
          <Button onClick={retry}>Try again</Button>
          {project && <Button onClick={() => { window.app.saveProject({ text: writeProject(project), suggestedName: name, saveAs: true }).catch(reportError); }}>Save a copy…</Button>}
        </div>
      </div>
    );
  }
}
