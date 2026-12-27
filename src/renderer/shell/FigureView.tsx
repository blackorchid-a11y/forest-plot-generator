import { AlertTriangle, CircleAlert, Info, Maximize, Minus, Plus } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { chartFor } from '@charts/registry';
import type { ComposedFigure } from '@core/figure/compose';
import type { Figure } from '@core/figure/types';
import { type Rect, toMm } from '@core/scene/types';
import { fontStack } from '@core/scene/svg';
import { editDataset, editFigure, editPanel, focusTarget, selectPanel, useEditor } from '@app/store/editor';
import { type Notice, notices } from '@app/store/figure';
import { revealCell, setZoom, useUi } from '@app/store/ui';
import { Button, IconButton } from '@ui/index';
import { shortcut } from '../shortcuts';
import { SceneContent } from './SceneContent';

/** CSS pixels per point at 100%. */
const PX = 96 / 72;
const RULER = 18;

export function FigureView({ figure, composed }: { figure: Figure; composed: ComposedFigure }) {
  const { scene } = composed;
  const pane = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 800, height: 500 });
  const [hover, setHover] = useState<Rect | null>(null);
  const [typing, setTyping] = useState<{ box: Rect; path: string; panelId: string | null; value: string; anchor: string; size: number; bold: boolean } | null>(null);
  const panelId = useEditor((s) => s.panelId);
  const zoom = useUi((s) => s.zoom);

  useLayoutEffect(() => {
    const node = pane.current!;
    const measure = () => setRoom({ width: node.clientWidth, height: node.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, []);

  // "Fit" shows the whole figure when that keeps it legible, else its width.
  const across = (room.width - RULER - 56) / (scene.width * PX);
  const down = (room.height - RULER - 48) / (scene.height * PX);
  const fit = Math.max(0.2, Math.min(across, down >= 0.85 ? down : Math.max(0.85, down), 2));
  const scale = (zoom === 'fit' ? fit : zoom) * PX;

  useEffect(() => {
    const node = pane.current!;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const now = useUi.getState().zoom;
      setZoom(Math.min(6, Math.max(0.2, (now === 'fit' ? fit : now) * Math.exp(-e.deltaY / 400))));
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }, [fit]);

  const toPage = (r: DOMRect): Rect => {
    const origin = page.current!.getBoundingClientRect();
    return { x: r.x - origin.x, y: r.y - origin.y, width: r.width, height: r.height };
  };

  /** What was clicked: the shape's name and the panel it belongs to. */
  const resolve = (element: Element | null) => {
    const own = element?.closest('[data-target]');
    if (!own || !page.current?.contains(own)) return null;
    const holder = own.closest('[data-target^="panel:"]');
    const inChart = own.closest('[data-target^="chart:"]');
    return {
      element: own, target: own.getAttribute('data-target')!, panelId: holder?.getAttribute('data-target')?.slice(6) ?? null,
      scope: inChart ?? holder ?? page.current
    };
  };

  const pointAt = (e: React.PointerEvent) => {
    const hit = resolve(e.target as Element);
    if (!hit || /^(panel|chart):/.test(hit.target)) {
      setHover(null);
      return;
    }
    const all = hit.scope.querySelectorAll(`[data-target="${CSS.escape(hit.target)}"]`);
    const boxes = (all.length > 80 ? [hit.element] : [...all]).map((n) => n.getBoundingClientRect()).filter((r) => r.width || r.height);
    if (!boxes.length) return;
    const left = Math.min(...boxes.map((b) => b.left));
    const top = Math.min(...boxes.map((b) => b.top));
    const box = toPage(new DOMRect(left, top, Math.max(...boxes.map((b) => b.right)) - left, Math.max(...boxes.map((b) => b.bottom)) - top));
    setHover((old) => (old && Math.abs(old.x - box.x) + Math.abs(old.y - box.y) + Math.abs(old.width - box.width) < 0.5 ? old : box));
  };

  const click = (e: React.MouseEvent) => {
    if (typing) return;
    const hit = resolve(e.target as Element);
    if (!hit) return;
    if (hit.panelId) selectPanel(hit.panelId);
    if (hit.target === 'figure') focusTarget('page', 'figure');
    else if (hit.target.startsWith('row:')) {
      focusTarget('graph', 'row');
      revealCell(hit.target.slice(4));
    } else if (hit.target.startsWith('panel:')) focusTarget('graph', (e.target as Element).closest('text') ? 'panel' : null);
    else if (!hit.target.startsWith('chart:')) focusTarget('graph', hit.target);
  };

  const doubleClick = (e: React.MouseEvent) => {
    const node = (e.target as Element).closest<SVGTextElement>('text[data-edit]');
    if (!node) return;
    e.preventDefault();
    window.getSelection()?.removeAllRanges();
    const holder = node.closest('[data-target^="panel:"]');
    setHover(null);
    setTyping({
      box: toPage(node.getBoundingClientRect()), path: node.getAttribute('data-edit')!, panelId: holder?.getAttribute('data-target')?.slice(6) ?? null,
      value: node.getAttribute('data-text') ?? '', anchor: node.getAttribute('text-anchor') ?? 'start',
      size: Number(node.getAttribute('font-size')) * scale, bold: node.getAttribute('font-weight') === '700'
    });
  };

  const width = scene.width * scale;
  const height = scene.height * scale;
  const many = figure.panels.length > 1;
  const chosen = many ? composed.panels.find((p) => p.id === panelId) : undefined;

  return (
    <div className="figure-pane">
      <div className="figure-scroll" ref={pane}>
        <div className="figure-stage" style={{ width: Math.max(width + RULER + 56, room.width), minHeight: height + RULER + 48 }}>
          <div className="figure-frame" style={{ width: width + RULER, height: height + RULER }}>
            <Ruler length={scene.width} scale={scale} />
            <Ruler length={scene.height} scale={scale} vertical />
            <div ref={page} className={`page ${scene.background ? '' : 'page-clear'}`} style={{ width, height, left: RULER, top: RULER }}
              onPointerMove={pointAt} onPointerLeave={() => setHover(null)} onClick={click} onDoubleClick={doubleClick}>
              <svg width={width} height={height} viewBox={`0 0 ${scene.width} ${scene.height}`} fontFamily={fontStack(scene.family, 'embedded')} role="img"
                aria-label={`${scene.title ?? 'Figure'}. Its numbers are in the Results tab.`} xmlSpace="preserve"><SceneContent scene={scene} /></svg>
              {chosen && <div className="page-selected" style={{ left: chosen.x * scale - 5, top: chosen.y * scale - 5, width: chosen.width * scale + 10, height: chosen.height * scale + 10 }} />}
              {hover && !typing && <div className="page-hover" style={{ left: hover.x - 3, top: hover.y - 3, width: hover.width + 6, height: hover.height + 6 }} />}
              {typing && <TextEditor {...typing} family={fontStack(scene.family, 'embedded')} onDone={() => setTyping(null)} />}
            </div>
          </div>
        </div>
      </div>
      <div className="figure-status">
        <span className="figure-size" title="Size of the exported figure">{round(figure.page.widthMm)} × {Math.round(toMm(scene.height))} mm</span>
        <Notices list={notices(figure, composed)} many={many} figure={figure} />
        <span className="spacer" />
        <IconButton label="Zoom out" shortcut={shortcut('-')} side="top" icon={<Minus size={14} />} onClick={() => setZoom(Math.max(0.2, (zoom === 'fit' ? fit : zoom) / 1.2))} />
        <button type="button" className="zoom-value" title="Show at printed size" onClick={() => setZoom(1)}>{Math.round((scale / PX) * 100)}%</button>
        <IconButton label="Zoom in" shortcut={shortcut('+')} side="top" icon={<Plus size={14} />} onClick={() => setZoom(Math.min(6, (zoom === 'fit' ? fit : zoom) * 1.2))} />
        <IconButton label="Fit in the window" shortcut={shortcut('0')} side="top" className={zoom === 'fit' ? 'icon-on' : ''} icon={<Maximize size={14} />} onClick={() => setZoom('fit')} />
      </div>
    </div>
  );
}

const round = (v: number) => Number(v.toFixed(1));

/** Millimetres along the page edge. */
function Ruler({ length, scale, vertical }: { length: number; scale: number; vertical?: boolean }) {
  const total = toMm(length);
  const perMm = (scale * 72) / 25.4;
  const labels = perMm * 10 < 26 ? 50 : 10;
  const step = perMm >= 3 ? 1 : perMm >= 1.2 ? 5 : 10;
  const ticks = Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step);
  const size = length * scale;
  return (
    <svg className={`ruler ${vertical ? 'ruler-down' : 'ruler-across'}`} aria-hidden width={vertical ? RULER : size} height={vertical ? size : RULER}
      style={vertical ? { top: RULER, left: 0 } : { left: RULER, top: 0 }}>
      {ticks.map((t) => {
        const at = t * perMm;
        const tall = t % 10 === 0 ? 7 : t % 5 === 0 ? 5 : 3;
        return vertical ? <line key={t} x1={RULER - tall} x2={RULER} y1={at} y2={at} /> : <line key={t} y1={RULER - tall} y2={RULER} x1={at} x2={at} />;
      })}
      {ticks.filter((t) => t % labels === 0 && t > 0 && t < total - 3).map((t) => (vertical
        ? <text key={t} transform={`translate(8 ${t * perMm}) rotate(-90)`} textAnchor="middle">{t}</text>
        : <text key={t} x={t * perMm} y={8} textAnchor="middle">{t}</text>))}
    </svg>
  );
}

/** Edits a piece of figure text where it stands. */
function TextEditor({ box, path, panelId, value, anchor, size, bold, family, onDone }: {
  box: Rect; path: string; panelId: string | null; value: string; anchor: string; size: number; bold: boolean; family: string; onDone: () => void;
}) {
  const [text, setText] = useState(value);
  const done = useRef(false);
  const finish = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    if (keep && text !== value) applyText(path, panelId, text.trim());
    onDone();
  };
  const width = Math.max(box.width + size * 3, 140);
  const left = anchor === 'middle' ? box.x + box.width / 2 - width / 2 : anchor === 'end' ? box.x + box.width - width + 6 : box.x - 6;
  return (
    <input
      autoFocus className="text-editor" aria-label="Edit text" value={text} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)}
      onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onBlur={() => finish(true)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
      }}
      style={{
        left, top: box.y + box.height / 2 - (Math.max(size, 12) * 1.7) / 2, width, height: Math.max(size, 12) * 1.7, fontSize: Math.max(size, 12), fontFamily: family,
        fontWeight: bold ? 700 : 400, textAlign: anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left'
      }}
    />
  );
}

function applyText(path: string, panelId: string | null, value: string): void {
  if (path === 'figure:title') {
    editFigure('Edit title', (f) => { f.title = value; });
    return;
  }
  const { project, figureId } = useEditor.getState();
  const panel = project?.figures.find((f) => f.id === figureId)?.panels.find((p) => p.id === panelId);
  if (!panel) return;
  if (path.startsWith('panel:')) {
    const field = path.endsWith(':note') ? 'note' : 'title';
    editPanel('Edit text', (p) => { p[field] = value; }, {}, panel.id);
  } else if (path.startsWith('cell.')) {
    const [, rowId, role] = path.split('.');
    const columnId = panel.mapping[role ?? '']?.[0];
    if (columnId) {
      editDataset('Edit cell', (d) => {
        const row = d.rows.find((r) => r.id === rowId);
        if (row) row.cells[columnId] = value;
      }, {}, panel.datasetId);
    }
  } else if (path.startsWith('spec.')) {
    const keys = path.slice(5).split('.');
    editPanel('Edit text', (p) => {
      let at = p.spec as Record<string, unknown>;
      for (const key of keys.slice(0, -1)) at = at[key] as Record<string, unknown>;
      at[keys.at(-1)!] = value;
    }, {}, panel.id);
  } else {
    const next = chartFor(panel.type).editText?.(panel.spec, path, value);
    if (next) editPanel('Edit text', (p) => { p.spec = next; }, {}, panel.id);
  }
}

function Notices({ list, many, figure }: { list: Notice[]; many: boolean; figure: Figure }) {
  if (!list.length) return null;
  const serious = list.filter((n) => n.severity !== 'info').length;
  const icon = { error: <CircleAlert size={14} />, warning: <AlertTriangle size={14} />, info: <Info size={14} /> };
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className={`notice-button ${serious ? 'notice-warning' : ''}`}>
          {serious ? icon.warning : icon.info}
          {serious ? `${serious} ${serious === 1 ? 'thing' : 'things'} to check` : `${list.length} ${list.length === 1 ? 'note' : 'notes'}`}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover notice-list" side="top" align="start" sideOffset={8} collisionPadding={8}>
          <ul>
            {list.slice(0, 60).map((n, i) => (
              <li key={i} className={`notice notice-${n.severity}`}>
                {icon[n.severity]}
                <p>{many && n.panelId ? <b>{figure.panels.find((p) => p.id === n.panelId)?.title || `Graph ${figure.panels.findIndex((p) => p.id === n.panelId) + 1}`}: </b> : null}{n.message}</p>
                {n.rowId && <Button variant="quiet" onClick={() => { if (n.panelId) selectPanel(n.panelId); revealCell(n.rowId!, n.role); }}>Show</Button>}
              </li>
            ))}
          </ul>
          {list.length > 60 && <p>…and {list.length - 60} more.</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
