import { ChevronDown, FileUp, MoreHorizontal, Table2 } from 'lucide-react';
import { readIncoming } from '@charts/incoming';
import { chartFor, EXAMPLE_NAME } from '@charts/registry';
import type { BaseResult, Panel } from '@core/chart/contract';
import { type Dataset, newId } from '@core/data/dataset';
import { isEmptyDataset, trimEnd } from '@core/data/edit';
import { buildDataset, prepareTable, type TextTable, toDelimited } from '@core/data/table';
import { DataGrid } from '@app/grid/DataGrid';
import { edit, editDataset, editPanel, useEditor } from '@app/store/editor';
import { reportError, toast } from '@app/store/toasts';
import { ask, askText, openDialog, useUi } from '@app/store/ui';
import { Button, IconButton, type MenuEntry, MenuButton } from '@ui/index';

/** Replaces the data behind a graph and points its roles at the new columns. */
export function useNewData(panel: Panel) {
  return (name: string, headers: string[], body: TextTable, roles: (string | null)[], spec: unknown) => {
    const { dataset, mapping } = buildDataset(name, headers, body, roles);
    edit('Import data', (p) => {
      p.datasets.push(dataset);
      const figure = p.figures.find((f) => f.panels.some((x) => x.id === panel.id));
      const target = figure?.panels.find((x) => x.id === panel.id);
      if (!target) return;
      const old = target.datasetId;
      target.datasetId = dataset.id;
      target.mapping = mapping;
      target.spec = spec;
      // The table that was replaced goes, unless another graph still uses it.
      if (!p.figures.some((f) => f.panels.some((x) => x.datasetId === old))) p.datasets = p.datasets.filter((d) => d.id !== old);
    });
  };
}

export function DataPane({ panel, dataset, result }: { panel: Panel; dataset: Dataset; result: BaseResult | undefined }) {
  const chart = chartFor(panel.type);
  const roles = chart.roles(panel.spec);
  const datasets = useEditor((s) => s.project?.datasets) ?? [];
  const reveal = useUi((s) => s.reveal);
  const sharedBy = useEditor((s) => s.project?.figures.reduce((n, f) => n + f.panels.filter((p) => p.datasetId === dataset.id).length, 0) ?? 1);
  const newData = useNewData(panel);
  const excluded = dataset.rows.filter((r) => r.format?.excluded).length;

  const pasteTable = async (rows: TextTable, inPlace: () => void) => {
    const replace = isEmptyDataset(dataset) ? 'replace' : await ask({
      title: 'Replace the table?', message: 'What you copied looks like a whole table with headings.',
      options: [{ id: 'replace', label: 'Replace the table', primary: true }, { id: 'cells', label: 'Paste into the cells' }, { id: 'cancel', label: 'Cancel' }]
    });
    if (replace === 'cells') inPlace();
    if (replace !== 'replace') return;
    const { ready, spec, roles: wanted, notes } = readIncoming(panel, rows, 0, { example: dataset.name === EXAMPLE_NAME });
    newData('Pasted data', ready.headers, ready.body, ready.match.roles, spec);
    const missing = wanted.filter((r) => r.required && !ready.match.roles.includes(r.key));
    const check = missing.length ? ` No column was found for ${missing.map((r) => `“${r.label}”`).join(', ')}: choose it in the menus under the headings.`
      : ready.match.guessed ? ' Some headings were not recognised, so check the menus under them.' : '';
    toast([`Pasted ${ready.body.length} rows.`, ...notes].join(' ') + check, { kind: check ? 'info' : 'success', seconds: check || notes.length ? 10 : 5, key: 'paste' });
  };

  const switchTo = (id: string) => {
    const next = datasets.find((d) => d.id === id);
    if (!next || id === dataset.id) return;
    editPanel('Change data', (p) => {
      p.datasetId = id;
      const ready = prepareTable([next.columns.map((c) => c.name), ...next.rows.slice(0, 200).map((r) => next.columns.map((c) => r.cells[c.id] ?? ''))], roles, 0);
      p.mapping = {};
      if (ready.split.length) return;
      ready.match.roles.forEach((role, i) => { if (role) (p.mapping[role] ??= []).push(next.columns[i]!.id); });
    });
  };

  const items: MenuEntry[] = [
    { kind: 'label', label: 'Table for this graph' },
    ...datasets.map((d): MenuEntry => ({ label: d.name, checked: d.id === dataset.id, run: () => switchTo(d.id) })),
    { kind: 'separator' },
    {
      label: 'New copy of this table', run: () => {
        const id = newId('d');
        edit('Copy table', (p) => {
          p.datasets.push({ ...(JSON.parse(JSON.stringify(dataset)) as Dataset), id, name: `${dataset.name} copy` });
          for (const f of p.figures) for (const x of f.panels) if (x.id === panel.id) x.datasetId = id;
        });
      }
    }
  ];

  const more: MenuEntry[] = [
    {
      label: 'Rename table…', run: () => {
        void askText('Rename table', 'Name', dataset.name).then((name) => { if (name) editDataset('Rename table', (d) => { d.name = name; }, {}, dataset.id); });
      }
    },
    { label: 'Copy the whole table', run: () => { void window.app.copyText(toDelimited([dataset.columns.map((c) => c.name), ...dataset.rows.map((r) => dataset.columns.map((c) => r.cells[c.id] ?? ''))])).then(() => toast('Table copied.', { seconds: 3 })); } },
    { label: 'Save as CSV…', run: () => {
      const text = toDelimited([dataset.columns.map((c) => c.name), ...dataset.rows.map((r) => dataset.columns.map((c) => r.cells[c.id] ?? ''))], ',');
      void window.app.exportFile({ bytes: new TextEncoder().encode(`\uFEFF${text}`), suggestedName: dataset.name, extension: 'csv', description: 'CSV table' })
        .then((saved) => { if (saved) toast(`Saved “${saved.name}”.`, { kind: 'success' }); }).catch(reportError);
    } },
    { kind: 'separator' },
    { label: 'Clear all cells', danger: true, disabled: isEmptyDataset(dataset), run: () => editDataset('Clear table', (d) => { for (const row of d.rows) { row.cells = {}; delete row.format; } trimEnd(d); }) }
  ];

  return (
    <section className="data-pane" aria-label="Data">
      <header>
        <MenuButton items={items} trigger={<button type="button" className="data-name"><Table2 size={14} /><span>{dataset.name}</span><ChevronDown size={13} /></button>} />
        <span className="data-count">
          {dataset.rows.length ? `${dataset.rows.length} ${dataset.rows.length === 1 ? 'row' : 'rows'}` : 'Empty'}{excluded > 0 && `, ${excluded} left out`}{sharedBy > 1 && ` · used by ${sharedBy} graphs`}
        </span>
        <span className="spacer" />
        <span className="data-tip">Paste from Excel, or type</span>
        <Button icon={<FileUp size={14} />} onClick={() => openDialog({ kind: 'import', source: null })}>Import…</Button>
        <MenuButton align="end" items={more} trigger={<IconButton label="More" icon={<MoreHorizontal size={16} />} />} />
      </header>
      <DataGrid key={dataset.id} dataset={dataset} panel={panel} roles={roles} issues={result?.issues ?? []} reveal={reveal} onPasteTable={(rows, inPlace) => void pasteTable(rows, inPlace)} />
    </section>
  );
}
