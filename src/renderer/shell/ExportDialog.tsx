import { CircleCheck, ClipboardCopy, Download, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ComposedFigure } from '@core/figure/compose';
import { findPreset } from '@core/figure/journals';
import type { Figure } from '@core/figure/types';
import { toMm } from '@core/scene/types';
import { copyFigure, type ExportFormat, FORMATS, pixelSize, renderFile, tooLarge } from '@app/export/render';
import { exportChecks } from '@app/store/figure';
import { useEditor } from '@app/store/editor';
import { reportError, toast } from '@app/store/toasts';
import { chartFor } from '@charts/registry';
import { plainText } from '@core/text/rich';
import { Button, ChoiceField, Modal, NumberField, SwitchField } from '@ui/index';
import { Picture } from './Gallery';

let lastFormat: ExportFormat = 'pdf';
let lastDpi: number | null = null;

export function ExportDialog({ figure, composed, onClose }: { figure: Figure; composed: ComposedFigure; onClose: () => void }) {
  const preset = findPreset(figure.page.preset);
  const [format, setFormat] = useState<ExportFormat>(lastFormat);
  const [dpi, setDpi] = useState(lastDpi ?? preset?.journal.dpi ?? 600);
  const [transparent, setTransparent] = useState(figure.style.background === 'none');
  const [busy, setBusy] = useState(false);
  const name = useEditor((s) => s.name);
  const figures = useEditor((s) => s.project!.figures.length);
  const info = FORMATS.find((f) => f.id === format)!;
  const checks = useMemo(() => exportChecks(figure, composed), [figure, composed]);
  const { scene } = composed;
  const pixels = pixelSize(scene, dpi);
  const large = info.raster && tooLarge(scene, dpi);
  const empty = !figure.panels.length || figure.panels.every((p) => composed.results.get(p.id)?.empty);

  /** The scene with a description, which PDF and SVG carry for screen readers. */
  const described = () => ({
    ...scene, title: figure.title || figure.name,
    description: figure.panels.map((p) => {
      const result = composed.results.get(p.id);
      return result && !result.empty ? plainText(chartFor(p.type).describe(result, p.spec, { style: figure.style }).alt) : '';
    }).filter(Boolean).join(' ')
  });

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    // Let the button show that something is happening before the hard work.
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    try {
      await work();
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };

  const save = () => run(async () => {
    lastFormat = format;
    lastDpi = dpi;
    const bytes = await renderFile(described(), format, { dpi, transparent });
    const suggestedName = (figures > 1 ? `${name} - ${figure.name}` : name === 'Untitled' ? figure.name : name).replace(/ \(example\)$/, '');
    const saved = await window.app.exportFile({ bytes, suggestedName, extension: format === 'tiff' ? 'tif' : format, description: info.name });
    if (!saved) return;
    toast(`Exported “${saved.name}”.`, { kind: 'success', seconds: 8, action: { label: 'Show in folder', run: () => void window.app.showExported() } });
    onClose();
  });

  return (
    <Modal open wide onClose={onClose} title="Export figure" footer={(
      <>
        <Button icon={<ClipboardCopy size={14} />} disabled={busy || empty} onClick={() => run(async () => { await copyFigure(described()); toast('Figure copied. Paste it into Word or PowerPoint.', { kind: 'success' }); })}>Copy as a picture</Button>
        <span className="spacer" />
        <Button variant="primary" icon={<Download size={14} />} disabled={busy || large || empty} onClick={() => void save()}>{busy ? 'Exporting…' : `Export ${info.name}…`}</Button>
      </>
    )}>
      <div className="export">
        <div className={`export-picture ${transparent && format === 'png' ? 'page-clear' : ''}`}><Picture scene={scene} id="export" /></div>
        <div className="export-options">
          <div className="formats" role="radiogroup" aria-label="File type">
            {FORMATS.map((f) => (
              <button key={f.id} type="button" role="radio" aria-checked={format === f.id} onClick={() => setFormat(f.id)}><strong>{f.name}</strong><span>{f.note}</span></button>
            ))}
          </div>
          {info.raster && (
            <>
              <ChoiceField label="Resolution" value={[300, 600, 1000, 1200].includes(dpi) ? dpi : 0} onChange={(v) => { if (v) setDpi(v); }}
                options={[300, 600, 1000, 1200].map((v) => ({ value: v, label: String(v) }))} />
              <NumberField label="dpi" min={36} max={2400} step={50} value={dpi} onChange={(v) => { if (v) setDpi(Math.round(v)); }}
                help={large ? 'Too large for an image file at this size. Choose a lower resolution, or PDF.' : preset ? `${preset.journal.name} asks for ${preset.journal.dpi} dpi.` : undefined} />
            </>
          )}
          {format === 'png' && <SwitchField label="No background" checked={transparent} onChange={setTransparent} />}
          <p className="export-size">
            {Number(figure.page.widthMm.toFixed(1))} × {toMm(scene.height).toFixed(1)} mm{info.raster && `, ${pixels.width.toLocaleString()} × ${pixels.height.toLocaleString()} pixels`}
          </p>
          <div className="checks">
            {empty ? <p className="check check-warning"><TriangleAlert size={14} aria-hidden /> There is nothing to export yet: the graph has no data.</p>
              : checks.length === 0 ? <p className="check check-good"><CircleCheck size={14} aria-hidden /> Text size, line widths and layout look right{preset ? ` for ${preset.journal.name}` : ''}.</p>
                : checks.map((c, i) => <p key={i} className={`check check-${c.severity}`}><TriangleAlert size={14} aria-hidden /> {c.message}</p>)}
          </div>
        </div>
      </div>
    </Modal>
  );
}
