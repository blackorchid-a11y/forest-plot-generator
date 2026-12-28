import { ArrowRight, Search } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { allCharts, allGalleryEntries, type AnyGalleryEntry, chartFor, panelFromGallery } from '@charts/registry';
import { composeFigure } from '@core/figure/compose';
import { DEFAULT_PAGE } from '@core/figure/types';
import { fontStack, sceneMarkup } from '@core/scene/svg';
import type { Scene } from '@core/scene/types';
import { DEFAULT_STYLE } from '@core/style';
import { addGraphOfSameData, startFrom } from '@app/store/actions';
import { currentPanel, useEditor } from '@app/store/editor';
import { lookup } from '@app/store/figure';
import { Button, Modal } from '@ui/index';

// Every kind of graph, drawn by the same code that draws the user's own.

const scenes = new Map<string, Scene>();
const sceneKey = (entry: AnyGalleryEntry, widthMm: number) => `${entry.id}|${widthMm}`;
const CARD_MM = 110;

function exampleScene(entry: AnyGalleryEntry, widthMm: number): Scene {
  const key = sceneKey(entry, widthMm);
  let scene = scenes.get(key);
  if (!scene) {
    const { panel, dataset } = panelFromGallery(entry, { example: true });
    scene = composeFigure({
      id: 'example', name: entry.name, title: '', page: { ...DEFAULT_PAGE, widthMm, marginMm: 1 }, style: DEFAULT_STYLE, panels: [panel]
    }, [dataset], lookup).scene;
    scenes.set(key, scene);
  }
  return scene;
}

// Pictures are drawn one after the other between other work, so that the start
// screen is there at once however many graphs there are.
const waiting: (() => void)[] = [];
let drawing = false;
function next(): void {
  const work = waiting.shift();
  drawing = work !== undefined;
  if (!work) return;
  work();
  setTimeout(next);
}

function CardPicture({ entry }: { entry: AnyGalleryEntry }) {
  const [scene, setScene] = useState(() => scenes.get(sceneKey(entry, CARD_MM)));
  useEffect(() => {
    if (scene) return undefined;
    const work = () => setScene(exampleScene(entry, CARD_MM));
    waiting.push(work);
    if (!drawing) {
      drawing = true;
      setTimeout(next);
    }
    return () => {
      const at = waiting.indexOf(work);
      if (at >= 0) waiting.splice(at, 1);
    };
  }, [entry, scene]);
  return scene ? <Picture scene={scene} id={entry.id} /> : null;
}

export function Picture({ scene, id }: { scene: Scene; id: string }) {
  const markup = useMemo(() => sceneMarkup(scene, { idPrefix: `${id}-` }), [scene, id]);
  return (
    <svg viewBox={`0 0 ${scene.width} ${scene.height}`} fontFamily={fontStack(scene.family, 'embedded')} aria-hidden xmlSpace="preserve"
      preserveAspectRatio="xMidYMid meet" dangerouslySetInnerHTML={{ __html: markup }} />
  );
}

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function Gallery({ onChoose }: { onChoose: (entry: AnyGalleryEntry) => void }) {
  const [search, setSearch] = useState('');
  const query = useDeferredValue(plain(search).split(/\s+/).filter(Boolean));
  const entries = useMemo(() => allGalleryEntries(), []);
  const found = entries.filter((e) => {
    const text = plain(`${e.name} ${e.blurb} ${e.keywords} ${chartFor(e.type).name}`);
    return query.every((w) => text.includes(w));
  });
  return (
    <div className="gallery">
      <label className="search">
        <Search size={15} aria-hidden />
        <input type="search" placeholder="Search: meta-analysis, survival, bar chart, AUC…" aria-label="Search graphs" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      {found.length === 0 && <p className="gallery-none">No graph matches “{search}”.</p>}
      {allCharts().map((chart) => {
        const own = found.filter((e) => e.type === chart.type);
        if (!own.length) return null;
        return (
          <section key={chart.type}>
            <h2>{chart.name}</h2>
            <div className="cards">
              {own.map((entry) => (
                <button key={entry.id} type="button" className="card" onClick={() => onChoose(entry)}>
                  <span className="card-picture"><CardPicture entry={entry} /></span>
                  <strong>{entry.name}</strong>
                  <span>{entry.blurb}</span>
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** What a graph looks like, what it needs, and how to start. */
export function StartFromDialog({ entry, add, onClose, onStarted }: {
  entry: AnyGalleryEntry | null; add: 'panel' | 'figure' | null; onClose: () => void; onStarted: () => void;
}) {
  const panel = useEditor(currentPanel);
  if (!entry) return null;
  const chart = chartFor(entry.type);
  const spec = chart.spec.read({ ...chart.spec.default(), ...entry.sample.spec, ...entry.sample.wording });
  const used = new Set(entry.sample.columns.map((c) => c.role));
  const roles = chart.roles(spec);
  const needed = roles.filter((r) => r.required);
  const optional = roles.filter((r) => !r.required && used.has(r.key));
  const start = (example: boolean) => { void startFrom(entry, { example, add: add ?? undefined }).then((ok) => { if (ok) onStarted(); }); };
  // Offered when the data on screen already has what this graph needs.
  const reuse = add === 'panel' && panel && needed.every((r) => panel.mapping[r.key]?.length);
  return (
    <Modal open wide onClose={onClose} title={entry.name} description={entry.blurb} footer={(
      <>
        <Button onClick={() => start(true)}>Open the example</Button>
        <span className="spacer" />
        {reuse && <Button onClick={() => { addGraphOfSameData(entry); onStarted(); }}>Use the data on screen</Button>}
        <Button variant="primary" autoFocus onClick={() => start(false)}>Start with my data <ArrowRight size={14} /></Button>
      </>
    )}>
      <div className="start-from">
        <div className="start-picture"><Picture scene={exampleScene(entry, 150)} id={`${entry.id}-large`} /></div>
        <p className="start-needs">
          <b>Columns you need:</b> {needed.map((r) => r.label).join(' · ')}
          {optional.length > 0 && <><br /><b>Optional:</b> {optional.map((r) => r.label).join(' · ')}</>}
        </p>
      </div>
    </Modal>
  );
}
