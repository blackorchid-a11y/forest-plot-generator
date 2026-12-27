import { ClipboardPaste, FileSpreadsheet, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { readIncoming } from '@charts/incoming';
import { chartFor, EXAMPLE_NAME } from '@charts/registry';
import type { Dataset, Panel } from '@core/chart/contract';
import { isEmptyDataset, parseClipboard, parseListed } from '@core/data/edit';
import { looksLikeHeader, MAX_COLUMNS, MAX_ROWS, parseDelimited, type TextTable, tidy } from '@core/data/table';
import type { DataFile } from '../../shared/bridge';
import { reportError, toast } from '@app/store/toasts';
import { Button, Modal, NumberField, SelectInput, SwitchField, TextField } from '@ui/index';
import { useNewData } from './DataPane';

/** Row the table starts in: titles above it are common, so the first well-filled row. */
function tableStart(rows: TextTable): number {
  const width = rows[0]?.length ?? 0;
  const found = rows.slice(0, 12).findIndex((row) => width === 1 || row.filter(Boolean).length >= Math.max(2, width * 0.6));
  return Math.max(0, found);
}

/** The first sheet with what the graph needs, else the first one. */
async function findSheet(file: Extract<DataFile, { kind: 'workbook' }>, panel: Panel): Promise<string | undefined> {
  if (file.sheets.length > 1) {
    for (const sheet of file.sheets.slice(0, 8)) {
      const rows = await window.app.readSheet(file.handle, sheet).then((r) => tidy(r.rows), () => []);
      const table = rows.slice(tableStart(rows));
      if (table.length < 2 || !looksLikeHeader(table, chartFor(panel.type).roles(panel.spec))) continue;
      const { ready: { match }, roles } = readIncoming(panel, table, 0);
      if (!match.guessed && roles.every((r) => !r.required || match.roles.includes(r.key))) return sheet;
    }
  }
  return file.sheets[0];
}

const NONE = '__none';
const TOO_LONG = `Only the first ${MAX_ROWS.toLocaleString('en')} rows and ${MAX_COLUMNS} columns are read. The rest is left out.`;
const PREVIEW_ROWS = 60;

export interface ImportSource {
  name: string;
  rows: TextTable;
}

/** One way in for CSV, Excel and pasted text, with everything visible before it counts. */
export function ImportDialog({ panel, dataset, source, onClose }: { panel: Panel; dataset: Dataset; source: ImportSource | DataFile | null; onClose: () => void }) {
  const example = dataset.name === EXAMPLE_NAME;
  const start = chartFor(panel.type).roles(panel.spec);
  const apply = useNewData(panel);
  const [file, setFile] = useState<DataFile | null>(source && 'kind' in source ? source : null);
  const [sheet, setSheet] = useState('');
  const [table, setTable] = useState<ImportSource | null>(source && !('kind' in source) ? source : null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [pasted, setPasted] = useState('');
  const [header, setHeader] = useState<{ on: boolean; row: number } | null>(null);
  const [chosen, setChosen] = useState<Record<number, string | null>>({});

  const load = (name: string, rows: TextTable, remark = '') => {
    setTable({ name, rows });
    setNote(remark);
    setHeader(null);
    setChosen({});
  };

  useEffect(() => {
    if (!file) return undefined;
    if (file.kind === 'text') {
      const { rows, problems, truncated } = parseDelimited(file.text);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the file the user just chose
      load(file.name.replace(/\.\w+$/, ''), rows, [
        truncated ? TOO_LONG : '', problems ? `${problems} ${problems === 1 ? 'line has' : 'lines have'} unbalanced quotes; check those rows.` : ''
      ].filter(Boolean).join(' '));
      return undefined;
    }
    let current = true;
    void findSheet(file, panel).then((found) => {
      if (!current) return;
      if (found) setSheet(found);
      else setNote('This workbook has no sheets with data.');
    });
    return () => { current = false; void window.app.closeWorkbook(file.handle).catch(() => {}); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the graph cannot change while the dialog is open
  }, [file]);

  useEffect(() => {
    if (file?.kind !== 'workbook' || !sheet) return undefined;
    let current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- shows that the sheet is being read
    setBusy(true);
    window.app.readSheet(file.handle, sheet).then(({ rows, truncated }) => {
      if (!current) return;
      const name = file.name.replace(/\.\w+$/, '');
      load(file.sheets.length > 1 ? `${name}, ${sheet}` : name, tidy(rows), truncated ? TOO_LONG : '');
    }).catch((error) => { if (current) reportError(error); }).finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [file, sheet]);

  const rows = table?.rows ?? [];
  const automatic = useMemo(() => {
    const row = tableStart(rows);
    return { on: looksLikeHeader(rows.slice(row), start), row };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per table
  }, [table]);
  const head = header ?? automatic;
  const from = rows.slice(head.row);
  const incoming = useMemo(() => (from.length ? readIncoming(panel, from, head.on ? 0 : null, { example }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the rows follow from these, and the graph cannot change while the dialog is open
    [table, head.on, head.row]);
  const ready = incoming?.ready ?? null;
  const roles = incoming?.roles ?? start;
  const columnRoles = ready?.headers.map((_, i) => (i in chosen ? chosen[i]! : ready.match.roles[i] ?? null)) ?? [];
  const missing = roles.filter((r) => r.required && !columnRoles.includes(r.key));

  const setRole = (at: number, key: string | null) => {
    const next = { ...chosen, [at]: key };
    const role = roles.find((r) => r.key === key);
    if (role && !role.multiple) columnRoles.forEach((r, i) => { if (i !== at && r === key) next[i] = null; });
    setChosen(next);
  };

  const pick = async () => {
    setBusy(true);
    try {
      const found = await window.app.chooseDataFile();
      if (found) setFile(found);
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };

  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const dropped = e.dataTransfer.files[0];
    if (!dropped) return;
    setBusy(true);
    window.app.readDroppedData(dropped).then(setFile).catch(reportError).finally(() => setBusy(false));
  };

  const finish = () => {
    if (!ready || !table) return;
    apply(table.name, ready.headers, ready.body, columnRoles, incoming!.spec);
    toast(`Imported ${ready.body.length} ${ready.body.length === 1 ? 'row' : 'rows'}.`, { kind: 'success' });
    onClose();
  };

  if (!table) {
    return (
      <Modal open wide onClose={onClose} title="Import data" description="From a CSV, Excel or OpenDocument file, or from text you paste.">
        <div className="import-start" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
          <button type="button" className="drop-zone" disabled={busy} onClick={() => void pick()}>
            <FileSpreadsheet size={28} aria-hidden />
            <strong>{busy ? 'Reading…' : 'Choose a file, or drop one here'}</strong>
            <span>.xlsx, .xls, .ods, .csv, .tsv, .txt</span>
          </button>
          {note && <p className="import-note"><TriangleAlert size={14} aria-hidden /> {note}</p>}
          <TextField label="Or paste a table" multiline value={pasted} placeholder={'Study\tOR\tLower\tUpper'} onChange={setPasted} />
          <Button icon={<ClipboardPaste size={14} />} disabled={!pasted.trim()} onClick={() => load('Pasted data', tidy(parseListed(pasted) ?? parseClipboard(pasted)))}>Use this text</Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open wide onClose={onClose} title={`Import “${table.name}”`} description="Check which column is which, then import." footer={(
      <>
        <Button onClick={() => { setTable(null); setFile(null); }}>Choose another file</Button>
        <span className="spacer" />
        {!isEmptyDataset(dataset) && <span className="footer-note">Replaces the table of this graph. You can undo it.</span>}
        <Button variant="primary" disabled={!ready?.body.length || busy} onClick={finish}>Import {ready?.body.length ?? 0} {ready?.body.length === 1 ? 'row' : 'rows'}</Button>
      </>
    )}>
      <div className="import-options">
        {file?.kind === 'workbook' && file.sheets.length > 1 && (
          <label className="import-sheet">Sheet <SelectInput ariaLabel="Sheet" value={sheet} options={file.sheets.map((s) => ({ value: s, label: s }))} onChange={setSheet} /></label>
        )}
        <SwitchField label="First row has headings" checked={head.on} onChange={(on) => { setHeader({ ...head, on }); setChosen({}); }} />
        <NumberField label="Table starts in row" min={1} max={Math.max(rows.length, 1)} value={head.row + 1} onChange={(v) => { if (v) { setHeader({ ...head, row: v - 1 }); setChosen({}); } }} />
      </div>
      {note && <p className="import-note"><TriangleAlert size={14} aria-hidden /> {note}</p>}
      {ready && ready.split.length > 0 && <p className="import-note">“{ready.split[0]}” was split into the estimate and the two ends of its interval.</p>}
      {incoming?.notes.map((text) => <p key={text} className="import-note">{text}</p>)}
      {ready?.match.guessed && <p className="import-note"><TriangleAlert size={14} aria-hidden /> Some headings were not recognised, so those columns were matched by position. Check them.</p>}
      {missing.length > 0 && <p className="import-note import-missing"><TriangleAlert size={14} aria-hidden /> Not matched yet: {missing.map((r) => r.label).join(', ')}. Choose the column below, or import and do it later.</p>}
      <div className={`preview ${busy ? 'preview-busy' : ''}`}>
        {ready && (
          <table>
            <thead>
              <tr>
                {ready.headers.map((h, i) => (
                  <th key={i} scope="col" className={columnRoles[i] ? 'preview-used' : ''}>
                    <span title={h}>{h}</span>
                    <SelectInput ariaLabel={`Use ${h} as`} value={columnRoles[i] ?? NONE} onChange={(v) => setRole(i, v === NONE ? null : v)}
                      options={[...roles.map((r) => ({ value: r.key, label: r.label })), { value: NONE, label: 'Not used' }]} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ready.body.slice(0, PREVIEW_ROWS).map((row, r) => <tr key={r}>{row.map((c, i) => <td key={i} className={columnRoles[i] ? '' : 'preview-unused'}>{c}</td>)}</tr>)}
            </tbody>
          </table>
        )}
        {ready && ready.body.length > PREVIEW_ROWS && <p className="field-help">…and {ready.body.length - PREVIEW_ROWS} more rows.</p>}
        {!ready?.body.length && !busy && <p className="gallery-none">There are no rows here.</p>}
      </div>
    </Modal>
  );
}
