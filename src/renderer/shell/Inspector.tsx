import { Copy, Link2, Plus, Star, Trash2 } from 'lucide-react';
import { Tabs } from 'radix-ui';
import { type ReactNode, useMemo, useState } from 'react';
import { inspectors } from '@charts/inspectors';
import { chartFor } from '@charts/registry';
import type { BaseResult, Description, Panel, StatTable } from '@core/chart/contract';
import { type ComposedFigure, panelLetter } from '@core/figure/compose';
import { findPreset, GENERAL_SIZES, JOURNALS } from '@core/figure/journals';
import type { Figure } from '@core/figure/types';
import type { NumberFormat } from '@core/format/numbers';
import { formatInterval, formatPLabel } from '@core/format/numbers';
import { type FigureStyle, type PaletteId, PALETTES, textSizes, usesPatterns } from '@core/style';
import { FONT_FAMILIES, FONTS } from '@core/text/fonts';
import { plainText } from '@core/text/rich';
import { duplicatePanel, removePanel } from '@app/store/actions';
import { currentDataset, currentPanel, editFigure, editPanel, editSpec, type Focus, selectPanel, showTab, useEditor } from '@app/store/editor';
import { deleteStyle, preferStyle, saveStyle, useStyles } from '@app/store/styles';
import { reportError, toast } from '@app/store/toasts';
import { askText, openDialog } from '@app/store/ui';
import {
  Button, ChoiceField, ColorField, ColorInput, FocusProvider, Hint, IconButton, NumberField, Section, SelectField, SwitchField, TextField
} from '@ui/index';

const TABS: { id: Focus['tab']; label: string }[] = [
  { id: 'graph', label: 'Graph' }, { id: 'style', label: 'Style' }, { id: 'page', label: 'Page' }, { id: 'results', label: 'Results' }
];

export function Inspector({ figure, composed, onResize }: { figure: Figure; composed: ComposedFigure; onResize: (width: number) => void }) {
  const focus = useEditor((s) => s.focus);
  const panel = useEditor(currentPanel);
  const drag = (e: React.PointerEvent) => {
    e.preventDefault();
    const move = (event: PointerEvent) => onResize(Math.max(280, window.innerWidth - event.clientX));
    const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };
  return (
    <aside className="inspector" aria-label="Settings">
      <div className="side-handle" onPointerDown={drag} onDoubleClick={() => onResize(0)} />
      <Tabs.Root value={focus.tab} onValueChange={(v) => showTab(v as Focus['tab'])}>
        <Tabs.List className="tabs" aria-label="Settings">
          {TABS.map((t) => <Tabs.Trigger key={t.id} value={t.id}>{t.label}</Tabs.Trigger>)}
        </Tabs.List>
        <FocusProvider value={focus}>
          <Tabs.Content value="graph" className="tab">{panel ? <GraphTab panel={panel} result={composed.results.get(panel.id)} style={composed.style} /> : <Nothing />}</Tabs.Content>
          <Tabs.Content value="style" className="tab"><StyleTab figure={figure} /></Tabs.Content>
          <Tabs.Content value="page" className="tab"><PageTab figure={figure} /></Tabs.Content>
          <Tabs.Content value="results" className="tab">{panel ? <ResultsTab key={panel.id} panel={panel} result={composed.results.get(panel.id)} style={figure.style} /> : <Nothing />}</Tabs.Content>
        </FocusProvider>
      </Tabs.Root>
    </aside>
  );
}

function Nothing() {
  return (
    <div className="nothing">
      <p>This figure has no graphs yet.</p>
      <Button variant="primary" icon={<Plus size={14} />} onClick={() => openDialog({ kind: 'gallery', add: 'panel' })}>Add a graph</Button>
    </div>
  );
}

function GraphTab({ panel, result, style }: { panel: Panel; result: BaseResult | undefined; style: FigureStyle }) {
  const chart = chartFor(panel.type);
  const Panel = inspectors[panel.type];
  const dataset = useEditor(currentDataset);
  if (!Panel || !result || !dataset) return null;
  return (
    <div key={panel.id} data-long>
      <div className="tab-title"><h2>{chart.name}</h2></div>
      <Panel spec={panel.spec} set={(patch: object) => editSpec(patch as Record<string, unknown>, panel.id)} result={result} style={style} dataset={dataset} mapping={panel.mapping} chart={chart} />
      <Section title="Title and note" targets={['panel']} defaultOpen={false}>
        <TextField label="Title" value={panel.title} placeholder="None" onChange={(title) => editPanel('Edit title', (p) => { p.title = title; }, { key: `title:${panel.id}` }, panel.id)} stacked />
        <TextField label="Note below" multiline value={panel.note} placeholder="None" onChange={(note) => editPanel('Edit note', (p) => { p.note = note; }, { key: `note:${panel.id}` }, panel.id)} />
        <Hint>In any text: *italic*, **bold**, ^superscript^, ~subscript~.</Hint>
      </Section>
    </div>
  );
}

// --------------------------------------------------------------------- style

function StyleTab({ figure }: { figure: Figure }) {
  const { style } = figure;
  const { styles, preferred } = useStyles();
  const set = (patch: Partial<FigureStyle>) => editFigure('Change style', (f) => { Object.assign(f.style, patch); }, { key: `style:${Object.keys(patch).join()}` });
  const numbers = (patch: Partial<NumberFormat>) => set({ numbers: { ...style.numbers, ...patch } });
  const { colors } = PALETTES[style.palette];
  return (
    <>
      <Hint>These settings apply to every graph in the figure.</Hint>
      <Section title="Text">
        <SelectField label="Font" value={style.font} onChange={(font) => set({ font })} options={FONT_FAMILIES.map((f) => ({ value: f, label: FONTS[f].label, note: FONTS[f].note }))} />
        <NumberField label="Size" suffix="pt" min={4} max={40} step={0.5} value={style.fontSize} onChange={(v) => { if (v !== null) set({ fontSize: v }); }} help="At the figure’s printed size. Titles and small print follow it." />
        <ColorField label="Colour" value={style.ink} onChange={(ink) => { if (ink) set({ ink }); }} />
      </Section>
      <Section title="Colours" targets={['legend']}>
        <div className="palettes" role="radiogroup" aria-label="Palette">
          {(Object.keys(PALETTES) as PaletteId[]).map((id) => (
            <button key={id} type="button" role="radio" aria-checked={style.palette === id} className="palette" onClick={() => set({ palette: id, colors: [] })}>
              <span className="palette-colors">{PALETTES[id].colors.slice(0, 6).map((c) => <i key={c} style={{ background: c }} />)}</span>
              <span>{PALETTES[id].label}<small>{PALETTES[id].note}</small></span>
            </button>
          ))}
        </div>
        <h4>Change single colours</h4>
        <div className="palette-slots">
          {colors.slice(0, 8).map((c, i) => (
            <ColorInput key={i} ariaLabel={`Colour ${i + 1}`} value={style.colors[i] ?? null} automatic={c} onChange={(v) => {
              const next = Array.from({ length: 8 }, (_, k) => style.colors[k] ?? null);
              next[i] = v;
              set({ colors: next.every((x) => x === null) ? [] : next });
            }} />
          ))}
        </div>
        <SwitchField label="Line and marker patterns" checked={usesPatterns(style)} disabled={style.palette === 'grey'} onChange={(patterns) => set({ patterns })}
          help="Tells groups apart without colour." />
      </Section>
      <Section title="Lines">
        <NumberField label="Axes" suffix="pt" min={0.1} max={6} step={0.1} value={style.axisWidth} onChange={(v) => { if (v !== null) set({ axisWidth: v }); }} />
        <NumberField label="Data" suffix="pt" min={0.1} max={10} step={0.1} value={style.dataWidth} onChange={(v) => { if (v !== null) set({ dataWidth: v }); }} />
        <NumberField label="Tick marks" suffix="pt" min={0} max={20} step={0.5} value={style.tickLength} onChange={(v) => { if (v !== null) set({ tickLength: v }); }} />
      </Section>
      <Section title="Numbers">
        <ChoiceField label="Decimal mark" value={style.numbers.decimalMark} onChange={(decimalMark) => numbers({ decimalMark })}
          options={[{ value: '.', label: '1.5' }, { value: ',', label: '1,5' }, { value: '·', label: '1·5' }]} />
        <SelectField label="Intervals" value={style.numbers.interval} onChange={(interval) => numbers({ interval })}
          options={(['dash', 'to', 'comma'] as const).map((v) => ({ value: v, label: formatInterval(1.2, 1.9, { decimals: 2 }, { ...style.numbers, interval: v }) }))} />
        <SelectField label="P values" value={`${style.numbers.pSymbol}|${style.numbers.leadingZeroP}`} onChange={(v) => numbers({ pSymbol: v.split('|')[0]!, leadingZeroP: v.endsWith('true') })}
          options={(['*P*', 'P', '*p*', 'p'] as const).flatMap((pSymbol) => [true, false].map((leadingZeroP) => ({
            value: `${pSymbol}|${leadingZeroP}`,
            label: `${plainText(formatPLabel(0.032, { ...style.numbers, pSymbol, leadingZeroP }))}${pSymbol.startsWith('*') ? ' (italic)' : ''}`
          })))} />
      </Section>
      <Section title="Figure">
        <SelectField label="Panel letters" value={style.panelLetters} onChange={(panelLetters) => set({ panelLetters })}
          options={[{ value: 'upper', label: 'A, B, C' }, { value: 'lower', label: 'a, b, c' }, { value: 'paren', label: '(a), (b), (c)' }, { value: 'none', label: 'None' }]} help="Shown when a figure has more than one graph." />
        <ChoiceField label="Background" value={style.background} onChange={(background) => set({ background })} options={[{ value: 'white', label: 'White' }, { value: 'none', label: 'None' }]} />
      </Section>
      <Section title="Saved styles">
        {styles.length === 0 && <Hint>Save this look to use it again in other figures.</Hint>}
        <ul className="item-list">
          {styles.map((s) => (
            <li key={s.id} className="item-row">
              <button type="button" className="item-name" onClick={() => { set(structuredClone(s.style)); toast(`Using “${s.name}”.`, { seconds: 3 }); }}>{s.name}</button>
              <IconButton label={preferred === s.id ? 'Used for new figures' : 'Use for new figures'} className={preferred === s.id ? 'icon-on' : ''}
                icon={<Star size={14} fill={preferred === s.id ? 'currentColor' : 'none'} />} onClick={() => preferStyle(preferred === s.id ? null : s.id)} />
              <IconButton label="Delete" icon={<Trash2 size={14} />} onClick={() => deleteStyle(s.id)} />
            </li>
          ))}
        </ul>
        <Button onClick={() => { void askText('Save this style', 'Name', '').then((name) => { if (name) saveStyle(name, style); }); }}>Save this style…</Button>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------- page

function PageTab({ figure }: { figure: Figure }) {
  const { page } = figure;
  const preset = findPreset(page.preset);
  const panelId = useEditor((s) => s.panelId);
  const set = (patch: Partial<Figure['page']>) => editFigure('Change page', (f) => { Object.assign(f.page, patch); }, { key: `page:${Object.keys(patch).join()}` });
  const move = (id: string, by: 1 | -1) => editFigure('Move graph', (f) => {
    const at = f.panels.findIndex((p) => p.id === id);
    const [moved] = f.panels.splice(at, 1);
    if (moved) f.panels.splice(at + by, 0, moved);
  });
  const { style } = figure;
  // Notes and tick labels are smaller than the rest, and they have to meet the rules as well.
  const least = preset?.journal.minTextPt;
  const fits = least && textSizes(style).small < least ? Math.ceil((least / 0.9) * 2) / 2 : null;
  const options = [
    ...GENERAL_SIZES.map((s) => ({ value: `general:${s.id}`, label: `${s.label}, ${s.widthMm} mm` })),
    ...JOURNALS.flatMap((j) => j.sizes.map((s) => ({ value: `${j.id}:${s.id}`, label: `${j.name}: ${s.label}, ${s.widthMm} mm` }))),
    { value: 'custom', label: 'Custom width' }
  ];
  return (
    <>
      <Section title="Size" targets={['page']}>
        <SelectField label="For" value={options.some((o) => o.value === page.preset) ? page.preset : 'custom'} options={options} onChange={(id) => {
          const found = findPreset(id)?.size ?? GENERAL_SIZES.find((s) => `general:${s.id}` === id);
          set(found ? { preset: id, widthMm: found.widthMm } : { preset: 'custom' });
        }} />
        <NumberField label="Width" suffix="mm" min={20} max={1200} step={1} value={page.widthMm} onChange={(v) => { if (v !== null) set({ widthMm: v, preset: 'custom' }); }} />
        {fits !== null && fits > style.fontSize && (
          <div className="field-row"><Button onClick={() => editFigure('Change text size', (f) => { f.style.fontSize = fits; })}>Set text to {fits} pt</Button></div>
        )}
        {preset && (
          <div className="journal">
            <p>
              {[
                preset.journal.minTextPt && `text from ${preset.journal.minTextPt}${preset.journal.maxTextPt ? ` to ${preset.journal.maxTextPt}` : ''} pt`,
                `${preset.journal.dpi} dpi for image files`, preset.journal.maxHeightMm && `at most ${preset.journal.maxHeightMm} mm high`
              ].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase())}.
              {preset.journal.note && ` ${preset.journal.note}`}
            </p>
            <a href={preset.journal.source} target="_blank" rel="noreferrer"><Link2 size={12} /> {preset.journal.name} rules</a>
          </div>
        )}
        <NumberField label="Margin" suffix="mm" min={0} max={60} step={0.5} value={page.marginMm} onChange={(v) => { if (v !== null) set({ marginMm: v }); }} />
      </Section>
      <Section title="Figure title" targets={['figure']}>
        <TextField label="Title" value={figure.title} placeholder="None" onChange={(title) => editFigure('Edit title', (f) => { f.title = title; }, { key: 'figure-title' })} stacked
          help="Most journals want the title in the legend, not in the figure." />
      </Section>
      <Section title="Graphs in this figure">
        <ul className="item-list">
          {figure.panels.map((p, i) => (
            <li key={p.id} className={`item-row ${p.id === panelId ? 'item-selected' : ''}`}>
              <button type="button" className="item-name" onClick={() => selectPanel(p.id)}>
                {figure.panels.length > 1 && <b>{panelLetter(i, 'upper')} </b>}{plainText(p.title) || chartFor(p.type).name}
              </button>
              <IconButton label="Earlier" icon={<span className="glyph">↑</span>} disabled={i === 0} onClick={() => move(p.id, -1)} />
              <IconButton label="Later" icon={<span className="glyph">↓</span>} disabled={i === figure.panels.length - 1} onClick={() => move(p.id, 1)} />
              <IconButton label="Duplicate" icon={<Copy size={13} />} onClick={() => duplicatePanel(p.id)} />
              <IconButton label="Remove" icon={<Trash2 size={13} />} onClick={() => removePanel(p.id)} />
              {p.id === panelId && (
                <div className="item-details">
                  <NumberField label="Height" suffix="mm" auto="Automatic" min={15} max={1200} step={5} value={p.heightMm} onChange={(v) => editPanel('Change height', (x) => { x.heightMm = v; }, { key: `height:${p.id}` }, p.id)} />
                  {page.columns > 1 && <NumberField label="Columns wide" min={1} max={page.columns} value={Math.min(p.span, page.columns)} onChange={(v) => { if (v !== null) editPanel('Change width', (x) => { x.span = v; }, {}, p.id); }} />}
                </div>
              )}
            </li>
          ))}
        </ul>
        <Button icon={<Plus size={14} />} onClick={() => openDialog({ kind: 'gallery', add: 'panel' })}>Add a graph</Button>
        {figure.panels.length > 1 && (
          <>
            <ChoiceField label="Side by side" value={page.columns} onChange={(columns) => set({ columns })} options={[1, 2, 3, 4].map((n) => ({ value: n, label: String(n) }))} />
            <NumberField label="Space between" suffix="mm" min={0} max={60} step={1} value={page.gapMm} onChange={(v) => { if (v !== null) set({ gapMm: v }); }} />
          </>
        )}
      </Section>
    </>
  );
}

// ------------------------------------------------------------------- results

const copy = (text: string, what: string) => { window.app.copyText(text).then(() => toast(`${what} copied.`, { seconds: 3 })).catch(reportError); };

function ResultsTab({ panel, result, style }: { panel: Panel; result: BaseResult | undefined; style: FigureStyle }) {
  const description = useMemo((): Description | null => {
    if (!result || result.empty) return null;
    try {
      return chartFor(panel.type).describe(result, panel.spec, { style });
    } catch (error) {
      console.error('Results could not be described:', error);
      return null;
    }
  }, [panel.type, panel.spec, result, style]);
  if (!description) return <div className="nothing"><p>Results appear here once the graph has data.</p></div>;
  return (
    <div className="results">
      <Prose title="For the methods section" text={plainText(description.methods)} />
      <Prose title="Figure legend" text={plainText(description.legend)} />
      {description.tables.map((t, i) => <ResultTable key={`${t.title}${i}`} table={t} />)}
      <Prose title="Text alternative" text={plainText(description.alt)} note="Describes the figure to readers who cannot see it." />
      <Hint>Check any text before you use it. It describes what the app did, not your study.</Hint>
    </div>
  );
}

const ROWS_SHOWN = 10;

function ResultTable({ table: t }: { table: StatTable }) {
  const [all, setAll] = useState(false);
  // One or two rows more are not worth a button.
  const long = t.rows.length > ROWS_SHOWN + 2;
  // A single row is easier to read upright, and fits without scrolling.
  const upright = t.rows.length === 1 && t.columns.length > 3 && t.columns.slice(1).every(Boolean);
  const rows = upright ? t.columns.slice(1).map((c, k) => [c, t.rows[0]![k + 1] ?? '']) : long && !all ? t.rows.slice(0, ROWS_SHOWN) : t.rows;
  return (
    <section className="result-table">
      <header><h3>{plainText(t.title)}</h3><IconButton label="Copy table" side="left" icon={<Copy size={13} />} onClick={() => copy([t.columns, ...t.rows].map((r) => r.map(plainText).join('\t')).join('\n'), 'Table')} /></header>
      <div className="table-scroll">
        <table>
          {!upright && t.columns.some(Boolean) && <thead><tr>{t.columns.map((c, k) => <th key={k} scope="col">{plainText(c)}</th>)}</tr></thead>}
          <tbody>{rows.map((r, k) => <tr key={k}>{r.map((c, n) => (n === 0 ? <th key={n} scope="row">{plainText(c)}</th> : <td key={n}>{plainText(c)}</td>))}</tr>)}</tbody>
        </table>
      </div>
      {long && <Button variant="quiet" onClick={() => setAll(!all)}>{all ? 'Show fewer rows' : `Show all ${t.rows.length} rows`}</Button>}
      {t.note && <p className="field-help">{plainText(t.note)}</p>}
    </section>
  );
}

function Prose({ title, text, note }: { title: string; text: string; note?: ReactNode }) {
  if (!text) return null;
  return (
    <section className="prose">
      <header><h3>{title}</h3><IconButton label="Copy" side="left" icon={<Copy size={13} />} onClick={() => copy(text, title)} /></header>
      <p>{text}</p>
      {note && <p className="field-help">{note}</p>}
    </section>
  );
}

