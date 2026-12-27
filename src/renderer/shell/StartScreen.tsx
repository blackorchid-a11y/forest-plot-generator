import { FileText, FolderOpen, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AnyGalleryEntry } from '@charts/registry';
import type { RecentFile, Recovery } from '../../shared/bridge';
import { openProject, openRecent, restoreRecovery } from '@app/store/actions';
import { reportError } from '@app/store/toasts';
import { Button } from '@ui/index';
import { Gallery, StartFromDialog } from './Gallery';

const when = (time: number): string => {
  const days = Math.floor((Date.now() - time) / 86400000);
  if (days < 1 && new Date(time).getDate() === new Date().getDate()) return new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return days < 1 ? 'yesterday' : days < 7 ? `${days + 1} days ago` : new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

export function StartScreen({ appName }: { appName: string }) {
  const [recent, setRecent] = useState<RecentFile[]>([]);
  const [lost, setLost] = useState<Recovery | null>(null);
  const [chosen, setChosen] = useState<AnyGalleryEntry | null>(null);
  useEffect(() => {
    window.app.recentFiles().then(setRecent).catch(reportError);
    window.app.recovery().then(setLost).catch(reportError);
  }, []);
  return (
    <div className="start">
      <aside>
        <h1>{appName}</h1>
        <Button icon={<FolderOpen size={15} />} onClick={() => void openProject()}>Open a project…</Button>
        {recent.length > 0 && (
          <>
            <h2>Recent</h2>
            <ul>
              {recent.map((f) => (
                <li key={f.id}>
                  <button type="button" title={`${f.folder}\n${f.name}`} onClick={() => void openRecent(f.id)}>
                    <FileText size={14} aria-hidden /><span>{f.name.replace(/\.medfig$/i, '')}<small>{when(f.openedAt)}</small></span>
                  </button>
                  <button type="button" className="icon-button" aria-label={`Remove ${f.name} from this list`}
                    onClick={() => { void window.app.removeRecent(f.id); setRecent((r) => r.filter((x) => x.id !== f.id)); }}><X size={13} /></button>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="start-tip">Projects from earlier versions (.json) open here too.</p>
      </aside>
      <main>
        {lost && (
          <div className="recovery" role="alert">
            <p><b>Your last work was not saved.</b> “{lost.name || 'Untitled'}”, from {new Date(lost.savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.</p>
            <Button variant="primary" onClick={() => void restoreRecovery()}>Restore it</Button>
            <Button variant="quiet" onClick={() => { void window.app.discardRecovery(lost.id).then(() => window.app.recovery()).then(setLost).catch(reportError); }}>Discard</Button>
          </div>
        )}
        <h2 className="start-question">What do you want to make?</h2>
        <Gallery onChoose={setChosen} />
      </main>
      <StartFromDialog entry={chosen} add={null} onClose={() => setChosen(null)} onStarted={() => setChosen(null)} />
    </div>
  );
}
