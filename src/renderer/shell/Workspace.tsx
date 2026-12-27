import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { currentDataset, currentFigure, currentPanel, useEditor } from '@app/store/editor';
import { useComposed } from '@app/store/figure';
import { DataPane } from './DataPane';
import { FigureView } from './FigureView';
import { Inspector } from './Inspector';
import { TopBar } from './TopBar';

const KEY = 'split';
const clamp = (v: number) => Math.min(0.85, Math.max(0.15, v));

export function Workspace() {
  const figure = useEditor(currentFigure)!;
  const panel = useEditor(currentPanel);
  const dataset = useEditor(currentDataset);
  const composed = useComposed()!;
  const [split, setSplit] = useState(() => clamp(Number(localStorage.getItem(KEY)) || 0.62));
  const [side, setSide] = useState(() => Number(localStorage.getItem('side')) || 0);
  const column = useRef<HTMLDivElement>(null);
  useEffect(() => { localStorage.setItem(KEY, String(split)); }, [split]);
  useEffect(() => { localStorage.setItem('side', String(side)); }, [side]);

  const drag = (e: React.PointerEvent) => {
    e.preventDefault();
    const box = column.current!.getBoundingClientRect();
    const move = (event: PointerEvent) => setSplit(clamp((event.clientY - box.top) / box.height));
    const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };

  return (
    <div className="workspace" style={side ? { '--side': `clamp(280px, ${side}px, 50vw)` } as CSSProperties : undefined}>
      <TopBar figure={figure} />
      <div className="work-column" ref={column} style={{ gridTemplateRows: panel && dataset ? `minmax(0, ${split}fr) 7px minmax(0, ${1 - split}fr)` : 'minmax(0, 1fr)' }}>
        <FigureView figure={figure} composed={composed} />
        {panel && dataset && (
          <>
            <div className="splitter" role="separator" aria-orientation="horizontal" aria-label="Height of the figure and the table" aria-valuenow={Math.round(split * 100)} tabIndex={0}
              onPointerDown={drag} onDoubleClick={() => setSplit(0.62)}
              onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setSplit((s) => clamp(s + (e.key === 'ArrowDown' ? 0.03 : -0.03))); } }} />
            <DataPane panel={panel} dataset={dataset} result={composed.results.get(panel.id)} />
          </>
        )}
      </div>
      <Inspector figure={figure} composed={composed} onResize={setSide} />
    </div>
  );
}
