import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown, Diamond, EyeOff, Plus } from 'lucide-react';
import { type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Issue, Panel, RoleDef } from '@core/chart/contract';
import type { Dataset, RowFormat } from '@core/data/dataset';
import {
  cellAt, type CellRange, clearRange, deleteRows, duplicateRows, fillDown, formatRows, insertColumn, insertRows, isEmptyDataset,
  moveRows, parseClipboard, parseListed, pasteBlock, readRange, typeCell
} from '@core/data/edit';
import { parseNumber } from '@core/data/parse';
import { normaliseHeader } from '@core/data/facts';
import { looksLikeHeader, MAX_ROWS, type TextTable, toDelimited } from '@core/data/table';
import { ColorInput, type MenuEntry, MenuButton, RightClickMenu, Tip } from '@ui/index';
import { editDataset, editPanel, removeColumn } from '@app/store/editor';
import { toast } from '@app/store/toasts';
import { shortcut } from '../shortcuts';

const ROW_HEIGHT = 28;
const HEADER_HEIGHT = 50;
const GUTTER = 46;
/** Empty rows shown under the data, ready to type in. */
const SPARE_ROWS = 20;

interface Spot {
  row: number;
  column: number;
}

export interface DataGridProps {
  dataset: Dataset;
  panel: Panel;
  roles: RoleDef[];
  issues: Issue[];
  /** Asked for by another part of the app, e.g. "show this problem". */
  reveal: { rowId: string; role?: string; nonce: number } | null;
  /** A whole table with headings was pasted over existing data. */
  onPasteTable: (rows: TextTable, at: () => void) => void;
  onRowFocus?: (rowId: string | null) => void;
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

export function DataGrid({ dataset, panel, roles, issues, reveal, onPasteTable, onRowFocus }: DataGridProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<Spot>({ row: 0, column: 0 });
  const [anchor, setAnchor] = useState<Spot>({ row: 0, column: 0 });
  const [editing, setEditing] = useState<{ value: string; replace: boolean } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const [resized, setResized] = useState<Record<string, number>>({});
  const input = useRef<HTMLInputElement>(null);
  /** False once a cell's text was kept or dropped, so that losing focus does not keep it again. */
  const typing = useRef(false);
  const dragging = useRef<'cells' | 'rows' | null>(null);
  /** An Alt shortcut was used and Alt is still down. */
  const altUsed = useRef(false);

  const { columns, rows } = dataset;
  const rowCount = rows.length + SPARE_ROWS;
  const lastColumn = Math.max(columns.length - 1, 0);

  const roleOf = useMemo(() => {
    const byKey = new Map(roles.map((r) => [r.key, r]));
    const out = new Map<string, RoleDef>();
    for (const [key, ids] of Object.entries(panel.mapping)) {
      const role = byKey.get(key);
      if (role) for (const id of ids) out.set(id, role);
    }
    return out;
  }, [roles, panel.mapping]);

  const interval = useMemo(() => {
    const role = roles.find((r) => r.interval && panel.mapping[r.key]?.length);
    if (!role) return undefined;
    const [estimate, low, high] = [role.key, ...role.interval!].map((key) => panel.mapping[key]?.[0]);
    return estimate && low && high ? { estimate, low, high } : undefined;
  }, [roles, panel.mapping]);

  const issueAt = useMemo(() => {
    const out = new Map<string, string>();
    for (const issue of issues) {
      if (!issue.rowId) continue;
      const ids = issue.role ? panel.mapping[issue.role] ?? [] : [];
      if (!ids.length) out.set(issue.rowId, [out.get(issue.rowId), issue.message].filter(Boolean).join('\n'));
      for (const id of ids) out.set(`${issue.rowId}:${id}`, issue.message);
    }
    return out;
  }, [issues, panel.mapping]);

  // Widths follow what a column holds, but settle once chosen so the table
  // does not shift while typing.
  const columnKey = `${dataset.id}|${columns.map((c) => c.id).join()}|${rows.length > 0}`;
  const fitted = useMemo(() => Object.fromEntries(columns.map((c) => {
    const longest = rows.slice(0, 200).reduce((n, row) => Math.max(n, (row.cells[c.id] ?? '').length), 0);
    const hint = roleOf.get(c.id)?.width === 'narrow' ? 76 : 92;
    return [c.id, clamp(Math.max(longest * 7.2 + 24, c.name.length * 7.2 + 26, hint), 72, 280)];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deliberately only when the columns change
  })), [columnKey]);
  const widths = columns.map((c) => resized[c.id] ?? fitted[c.id] ?? 92);
  const lefts = widths.reduce<number[]>((out, _w, i) => [...out, i === 0 ? GUTTER : out[i - 1]! + widths[i - 1]!], []);
  const totalWidth = GUTTER + widths.reduce((a, b) => a + b, 0) + 44;

  const virtual = useVirtualizer({
    count: rowCount, getScrollElement: () => scroller.current, estimateSize: () => ROW_HEIGHT, overscan: 12, paddingStart: HEADER_HEIGHT
  });

  const range: CellRange = {
    top: Math.min(active.row, anchor.row), bottom: Math.max(active.row, anchor.row),
    left: Math.min(active.column, anchor.column), right: Math.max(active.column, anchor.column)
  };
  const wholeRows = columns.length > 0 && range.left === 0 && range.right === lastColumn && dragging.current !== 'cells';

  /** Scrolls a row into view. Asks the table itself, because the virtualiser learns of a scroll only a frame later. */
  const showRow = (row: number) => {
    const node = scroller.current;
    if (!node) return;
    const top = row * ROW_HEIGHT;
    const height = node.clientHeight - HEADER_HEIGHT;
    if (top < node.scrollTop) node.scrollTop = top;
    else if (top + ROW_HEIGHT > node.scrollTop + height) node.scrollTop = top + ROW_HEIGHT - height;
  };
  const show = (spot: Spot) => {
    showRow(spot.row);
    const node = scroller.current;
    const left = lefts[spot.column];
    if (!node || left === undefined) return;
    if (left - GUTTER < node.scrollLeft) node.scrollLeft = left - GUTTER;
    else if (left + widths[spot.column]! > node.scrollLeft + node.clientWidth) node.scrollLeft = left + widths[spot.column]! - node.clientWidth + 8;
  };
  const go = (row: number, column: number, extend = false) => {
    const spot = { row: clamp(row, 0, rowCount - 1), column: clamp(column, 0, lastColumn) };
    setActive(spot);
    if (!extend) setAnchor(spot);
    show(spot);
    onRowFocus?.(rows[spot.row]?.id ?? null);
  };
  const select = (r: CellRange) => {
    setAnchor({ row: r.top, column: r.left });
    setActive({ row: r.bottom, column: r.right });
  };

  useEffect(() => {
    if (!reveal) return;
    const row = rows.findIndex((r) => r.id === reveal.rowId);
    if (row < 0) return;
    const id = reveal.role ? panel.mapping[reveal.role]?.[0] : undefined;
    const column = Math.max(0, columns.findIndex((c) => c.id === id));
     
    go(row, column);
    scroller.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request
  }, [reveal?.nonce]);

  // ---------------------------------------------------------------- editing
  const startEditing = (value: string, replace: boolean) => {
    if (!columns.length) return;
    typing.current = true;
    flushSync(() => setEditing({ value, replace }));
    const node = input.current;
    if (!node) return;
    node.focus();
    if (replace) node.select();
    else node.setSelectionRange(value.length, value.length);
  };
  const commit = () => {
    if (!editing || !typing.current) return;
    typing.current = false;
    const before = cellAt(dataset, active.row, active.column);
    setEditing(null);
    if (editing.value.trim() !== before) {
      editDataset('Edit cell', (d) => typeCell(d, active.row, active.column, editing.value.trim(), interval), {}, dataset.id);
    }
  };
  const focusGrid = () => scroller.current?.focus({ preventScroll: true });

  const editorKeys = (e: ReactKeyboardEvent) => {
    // Undo inside a cell being typed belongs to the cell.
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    const move = (row: number, column: number) => { e.preventDefault(); commit(); focusGrid(); go(active.row + row, active.column + column); };
    if (e.key === 'Enter') move(e.shiftKey ? -1 : 1, 0);
    else if (e.key === 'Tab') move(0, e.shiftKey ? -1 : 1);
    else if (e.key === 'Escape') { e.preventDefault(); typing.current = false; setEditing(null); focusGrid(); }
    // Arrow keys leave the cell only when typing replaced its contents.
    else if (editing?.replace && e.key === 'ArrowDown') move(1, 0);
    else if (editing?.replace && e.key === 'ArrowUp') move(-1, 0);
  };

  /** End of the block of filled cells in a direction, as in a spreadsheet. */
  const edge = (row: number, column: number, dr: number, dc: number): Spot => {
    const filled = (r: number, c: number) => cellAt(dataset, r, c) !== '';
    const inside = (r: number, c: number) => r >= 0 && r < Math.max(rows.length, 1) && c >= 0 && c <= lastColumn;
    let [r, c] = [row + dr, column + dc];
    if (!inside(r, c)) return { row, column };
    const through = filled(row, column) && filled(r, c);
    while (inside(r + dr, c + dc) && (through ? filled(r + dr, c + dc) : !filled(r, c))) { r += dr; c += dc; }
    return { row: r, column: c };
  };

  const keys = (e: ReactKeyboardEvent) => {
    if (editing || e.nativeEvent.isComposing || (e.target as HTMLElement).closest('.grid-head')) return;
    const mod = e.ctrlKey || e.metaKey;
    const step = (dr: number, dc: number) => {
      e.preventDefault();
      if (e.altKey && dr) {
        altUsed.current = true;
        moveSelected(dr > 0 ? range.bottom + 2 : range.top - 1);
        return;
      }
      const to = mod ? edge(active.row, active.column, dr, dc) : { row: active.row + dr, column: active.column + dc };
      go(to.row, to.column, e.shiftKey);
    };
    const page = Math.max(1, Math.floor(((scroller.current?.clientHeight ?? 300) - HEADER_HEIGHT) / ROW_HEIGHT) - 1);
    switch (e.key) {
      case 'ArrowDown': return step(1, 0);
      case 'ArrowUp': return step(-1, 0);
      case 'ArrowLeft': return step(0, -1);
      case 'ArrowRight': return step(0, 1);
      case 'PageDown': e.preventDefault(); return go(active.row + page, active.column, e.shiftKey);
      case 'PageUp': e.preventDefault(); return go(active.row - page, active.column, e.shiftKey);
      case 'Home': e.preventDefault(); return go(mod ? 0 : active.row, 0, e.shiftKey);
      case 'End': e.preventDefault(); return go(mod ? Math.max(rows.length - 1, 0) : active.row, lastColumn, e.shiftKey);
      case 'Enter': e.preventDefault(); return startEditing(cellAt(dataset, active.row, active.column), false);
      case 'F2': e.preventDefault(); return startEditing(cellAt(dataset, active.row, active.column), false);
      case 'Tab':
        // Leaving the table by Tab stays possible from its last cell.
        if ((e.shiftKey ? active.column > 0 : active.column < lastColumn)) { e.preventDefault(); go(active.row, active.column + (e.shiftKey ? -1 : 1)); }
        return;
      case 'Delete': case 'Backspace':
        e.preventDefault();
        return editDataset('Clear cells', (d) => clearRange(d, range), {}, dataset.id);
      default:
    }
    const key = e.key.toLowerCase();
    if (mod && key === 'a') {
      e.preventDefault();
      select({ top: 0, left: 0, bottom: Math.max(rows.length - 1, 0), right: lastColumn });
    } else if (mod && key === 'd') {
      e.preventDefault();
      if (range.bottom > range.top) editDataset('Fill down', (d) => fillDown(d, range), {}, dataset.id);
    } else if (!mod && !e.altKey && (e.key.length === 1 || e.key === 'Dead' || e.key === 'Process')) {
      // The input takes focus before the character arrives, so accents and
      // other composed input work as well.
      startEditing('', true);
    }
  };

  /** On Windows, Alt let go on its own shows the menu bar. Not after a shortcut that uses it. */
  const altUp = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Alt') return;
    if (altUsed.current) e.preventDefault();
    altUsed.current = false;
  };

  const moveSelected = (before: number) => {
    const { top, bottom } = range;
    const target = clamp(before, 0, rows.length);
    if (top >= rows.length || (target >= top && target <= bottom + 1)) return;
    let start = top;
    editDataset('Move rows', (d) => { start = moveRows(d, top, Math.min(bottom, d.rows.length - 1), target); }, {}, dataset.id);
    const size = Math.min(bottom, rows.length - 1) - top;
    select({ top: start, bottom: start + size, left: range.left, right: range.right });
    showRow(start);
  };

  // -------------------------------------------------------------- clipboard
  const copy = (e: React.ClipboardEvent, cut: boolean) => {
    if (editing || (e.target as HTMLElement).closest('input')) return;
    e.preventDefault();
    const used = { ...range, bottom: Math.min(range.bottom, Math.max(rows.length - 1, range.top)) };
    e.clipboardData.setData('text/plain', toDelimited(readRange(dataset, used)));
    if (cut) editDataset('Cut cells', (d) => clearRange(d, used), {}, dataset.id);
  };
  const paste = (e: React.ClipboardEvent) => {
    if (editing || (e.target as HTMLElement).closest('input')) return;
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    const block = parseClipboard(text);
    if (!block.length) {
      toast('The clipboard has no text to paste.');
      return;
    }
    const inPlace = () => {
      let covered = range;
      editDataset('Paste', (d) => { covered = pasteBlock(d, block, range, interval); }, {}, dataset.id);
      select(covered);
    };
    if (block.length + range.top > MAX_ROWS) toast(`A table holds at most ${MAX_ROWS.toLocaleString('en')} rows, so the last ones were left out.`, { kind: 'error' });
    const known = new Set(roles.flatMap((r) => [normaliseHeader(r.label), ...r.aliases]));
    const listed = parseListed(text);
    if (listed && listed[0]!.filter((h) => known.has(normaliseHeader(h))).length > 1 && (isEmptyDataset(dataset) || (active.row === 0 && anchor.row === 0))) {
      onPasteTable(listed, inPlace);
      return;
    }
    const isTable = block.length > 1 && block[0]!.length > 1 && looksLikeHeader(block, roles);
    if (isTable && (isEmptyDataset(dataset) || (active.row === 0 && anchor.row === 0))) onPasteTable(block, inPlace);
    else inPlace();
  };

  // ---------------------------------------------------------------- pointer
  const spotAt = (x: number, y: number): Spot | null => {
    const node = scroller.current;
    if (!node) return null;
    const box = node.getBoundingClientRect();
    const px = x - box.left + node.scrollLeft;
    const py = y - box.top + node.scrollTop - HEADER_HEIGHT;
    const column = lefts.findLastIndex((l) => px >= l);
    return { row: clamp(Math.floor(py / ROW_HEIGHT), 0, rowCount - 1), column: clamp(column, 0, lastColumn) };
  };
  const pointerDown = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const head = (e.target as HTMLElement).closest<HTMLElement>('[data-row-head]');
    const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-cell]');
    if (!head && !cell) return;
    if (editing) commit();
    e.preventDefault();
    focusGrid();
    const spot = spotAt(e.clientX, e.clientY)!;
    if (head) {
      const inside = wholeRows && spot.row >= range.top && spot.row <= range.bottom;
      if (e.shiftKey) select({ top: Math.min(anchor.row, spot.row), bottom: Math.max(anchor.row, spot.row), left: 0, right: lastColumn });
      else if (!inside) select({ top: spot.row, bottom: spot.row, left: 0, right: lastColumn });
      onRowFocus?.(rows[spot.row]?.id ?? null);
      if (spot.row < rows.length && !e.shiftKey) dragging.current = 'rows';
    } else {
      go(spot.row, spot.column, e.shiftKey);
      dragging.current = 'cells';
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const pointerMove = (e: ReactPointerEvent) => {
    if (!dragging.current) return;
    const node = scroller.current!;
    const box = node.getBoundingClientRect();
    if (e.clientY > box.bottom - 16) node.scrollTop += 12;
    else if (e.clientY < box.top + HEADER_HEIGHT + 8) node.scrollTop -= 12;
    if (dragging.current === 'cells') {
      const spot = spotAt(e.clientX, e.clientY);
      if (spot && (spot.row !== active.row || spot.column !== active.column)) setActive(spot);
    } else {
      setDrop(dropAt(e.clientY));
    }
  };
  /** Where rows let go at this height would go, or null when that is where they are. */
  const dropAt = (clientY: number) => {
    const node = scroller.current!;
    const y = clientY - node.getBoundingClientRect().top + node.scrollTop - HEADER_HEIGHT;
    const next = clamp(Math.round(y / ROW_HEIGHT), 0, rows.length);
    return next >= range.top && next <= range.bottom + 1 ? null : next;
  };
  const pointerCancel = () => {
    dragging.current = null;
    setDrop(null);
  };
  const pointerUp = (e: ReactPointerEvent) => {
    // From the pointer, because the line on screen can be a moment behind it.
    const to = dragging.current === 'rows' ? dropAt(e.clientY) : null;
    pointerCancel();
    if (to !== null) moveSelected(to);
  };

  const resize = (id: string, e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const start = e.clientX;
    const from = widths[columns.findIndex((c) => c.id === id)]!;
    const move = (event: PointerEvent) => setResized((r) => ({ ...r, [id]: clamp(from + event.clientX - start, 48, 600) }));
    const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };

  // ------------------------------------------------------------------ menus
  const plural = range.bottom > range.top ? `${range.bottom - range.top + 1} rows` : 'row';
  const real = range.top < rows.length;
  const format = rows[range.top]?.format ?? {};
  const setFormat = (label: string, patch: { [K in keyof RowFormat]?: RowFormat[K] | null }) =>
    editDataset(label, (d) => formatRows(d, range.top, range.bottom, patch), { key: `format:${range.top}:${Object.keys(patch).join()}` }, dataset.id);
  const rowMenu: MenuEntry[] = [
    { label: 'Cut', shortcut: shortcut('X'), run: () => { focusGrid(); document.execCommand('cut'); } },
    { label: 'Copy', shortcut: shortcut('C'), run: () => { focusGrid(); document.execCommand('copy'); } },
    { label: 'Paste', shortcut: shortcut('V'), run: () => { focusGrid(); document.execCommand('paste'); } },
    { kind: 'separator' },
    { label: 'Insert row above', run: () => editDataset('Insert row', (d) => insertRows(d, range.top, 1), {}, dataset.id) },
    { label: 'Insert row below', run: () => editDataset('Insert row', (d) => insertRows(d, range.bottom + 1, 1), {}, dataset.id) },
    { label: `Duplicate ${plural}`, disabled: !real, run: () => editDataset('Duplicate rows', (d) => duplicateRows(d, range.top, range.bottom), {}, dataset.id) },
    { label: `Move ${plural} up`, shortcut: shortcut('↑', 'alt'), disabled: !real || range.top === 0, run: () => moveSelected(range.top - 1) },
    { label: `Move ${plural} down`, shortcut: shortcut('↓', 'alt'), disabled: !real || range.bottom >= rows.length - 1, run: () => moveSelected(range.bottom + 2) },
    { label: 'Fill down', shortcut: shortcut('D'), disabled: range.bottom === range.top, run: () => editDataset('Fill down', (d) => fillDown(d, range), {}, dataset.id) },
    { kind: 'separator' },
    { label: format.excluded ? `Include ${plural} again` : `Leave ${plural} out`, disabled: !real, run: () => setFormat('Leave out rows', { excluded: format.excluded ? null : true }) },
    { label: 'Bold', checked: Boolean(format.bold), disabled: !real, run: () => setFormat('Bold rows', { bold: format.bold ? null : true }) },
    ...(panel.type === 'forest' ? [{
      label: 'Summary row (diamond)', checked: Boolean(format.summary), disabled: !real, run: () => setFormat('Summary row', { summary: format.summary ? null : true })
    }] : []),
    {
      kind: 'custom', id: 'color', content: (
        <label className="menu-color">Colour<ColorInput ariaLabel="Row colour" value={format.color ?? null} automatic="#7F8A86" onChange={(color) => setFormat('Row colour', { color })} /></label>
      )
    },
    { kind: 'separator' },
    { label: `Delete ${plural}`, danger: true, disabled: !real, run: () => { editDataset('Delete rows', (d) => deleteRows(d, range.top, range.bottom), {}, dataset.id); go(range.top, range.left); } }
  ];

  const setRole = (columnId: string, key: string | null) => {
    editPanel('Change columns', (p) => {
      const role = roles.find((r) => r.key === key);
      for (const [name, ids] of Object.entries(p.mapping)) {
        const kept = ids.filter((id) => id !== columnId);
        if (kept.length) p.mapping[name] = kept;
        else delete p.mapping[name];
      }
      if (!role) return;
      p.mapping[role.key] = role.multiple ? [...(p.mapping[role.key] ?? []), columnId] : [columnId];
      // Several columns with one role stay in table order.
      const order = new Map(columns.map((c, i) => [c.id, i]));
      p.mapping[role.key]!.sort((a, b) => order.get(a)! - order.get(b)!);
    });
  };
  const columnMenu = (id: string, at: number): MenuEntry[] => {
    const current = roleOf.get(id);
    return [
      { kind: 'label', label: 'Use this column as' },
      ...roles.map((role): MenuEntry => {
        const taken = !role.multiple && role !== current && panel.mapping[role.key]?.length;
        const other = taken ? columns.find((c) => c.id === panel.mapping[role.key]![0])?.name : undefined;
        return { label: other ? `${role.label} (now “${other}”)` : role.label, checked: role === current, run: () => setRole(id, role.key) };
      }),
      { label: 'Not used in the graph', checked: !current, run: () => setRole(id, null) },
      { kind: 'separator' },
      { label: 'Rename…', run: () => setTimeout(() => setRenaming(id), 0) },
      { label: 'Insert column before', run: () => editDataset('Insert column', (d) => { insertColumn(d, at); }, {}, dataset.id) },
      { label: 'Insert column after', run: () => editDataset('Insert column', (d) => { insertColumn(d, at + 1); }, {}, dataset.id) },
      { label: 'Delete column', danger: true, disabled: columns.length <= 1, run: () => removeColumn(dataset.id, id) }
    ];
  };

  const missing = roles.filter((r) => r.required && !panel.mapping[r.key]?.length);

  // ----------------------------------------------------------------- render
  return (
    <div className="grid-wrap">
      {missing.length > 0 && columns.length > 0 && (
        <p className="grid-notice" role="status">
          Choose the column for {missing.map((r) => r.label).join(', ').replace(/, ([^,]*)$/, ' and $1')}: use the menu under a column’s name.
        </p>
      )}
      <RightClickMenu items={rowMenu}>
        <div
          ref={scroller} className="grid" role="grid" tabIndex={0} aria-label={`Data: ${dataset.name}`} aria-rowcount={rowCount + 1} aria-colcount={columns.length}
          aria-activedescendant={`cell-${active.row}-${active.column}`} aria-multiselectable
          onKeyDown={keys} onKeyUp={altUp} onCopy={(e) => copy(e, false)} onCut={(e) => copy(e, true)} onPaste={paste}
          onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerCancel}
          onContextMenu={(e) => {
            const spot = (e.target as HTMLElement).closest('[data-cell],[data-row-head]') ? spotAt(e.clientX, e.clientY) : null;
            if (!spot) return;
            const inside = spot.row >= range.top && spot.row <= range.bottom && spot.column >= range.left && spot.column <= range.right;
            if (!inside) go(spot.row, spot.column);
          }}
          onDoubleClick={(e) => {
            if ((e.target as HTMLElement).closest('[data-cell]')) startEditing(cellAt(dataset, active.row, active.column), false);
          }}
        >
          <div className="grid-canvas" style={{ width: totalWidth, height: virtual.getTotalSize() }}>
            <div className="grid-head" role="row" style={{ height: HEADER_HEIGHT, width: totalWidth }}>
              <div className="grid-corner" style={{ width: GUTTER }} />
              {columns.map((column, i) => {
                const role = roleOf.get(column.id);
                return (
                  <div key={column.id} role="columnheader" className={`grid-column ${role ? '' : 'grid-unused'} ${i >= range.left && i <= range.right ? 'grid-near' : ''}`}
                    style={{ left: lefts[i], width: widths[i] }}>
                    {renaming === column.id
                      ? <input autoFocus aria-label="Column name" defaultValue={column.name} onFocus={(e) => e.target.select()}
                          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(null); e.stopPropagation(); }}
                          onBlur={(e) => {
                            const name = e.target.value.trim();
                            setRenaming(null);
                            if (name && name !== column.name) editDataset('Rename column', (d) => { d.columns.find((c) => c.id === column.id)!.name = name; }, {}, dataset.id);
                          }} />
                      : <span className="grid-name" title={column.name} onDoubleClick={() => setRenaming(column.id)}>{column.name}</span>}
                    <MenuButton items={columnMenu(column.id, i)} trigger={(
                      <button type="button" className="grid-role" aria-label={`${column.name}: ${role ? `used as ${role.label}` : 'not used'}. Change`}>
                        <span>{role ? role.label : 'Not used'}</span><ChevronDown size={11} />
                      </button>
                    )} />
                    <span className="grid-resize" onPointerDown={(e) => resize(column.id, e)} />
                  </div>
                );
              })}
              <div className="grid-add" style={{ left: totalWidth - 44 }}>
                <Tip text="Add a column">
                  <button type="button" className="icon-button" aria-label="Add a column"
                    onClick={() => editDataset('Insert column', (d) => { insertColumn(d, d.columns.length); }, {}, dataset.id)}><Plus size={15} /></button>
                </Tip>
              </div>
            </div>
            {virtual.getVirtualItems().map(({ index, start }) => {
              const row = rows[index];
              const f = row?.format;
              const near = index >= range.top && index <= range.bottom;
              return (
                <div key={index} role="row" aria-rowindex={index + 2} style={{ transform: `translateY(${start}px)`, height: ROW_HEIGHT, width: totalWidth }}
                  className={`grid-row ${row ? '' : 'grid-spare'} ${f?.excluded ? 'grid-excluded' : ''} ${f?.bold || f?.summary ? 'grid-bold' : ''}`}>
                  <div data-row-head className={`grid-row-head ${near ? 'grid-near' : ''}`} style={{ width: GUTTER }}
                    title={row ? issueAt.get(row.id) : undefined}>
                    {f?.excluded ? <EyeOff size={12} aria-label="Left out" /> : f?.summary ? <Diamond size={11} aria-label="Summary row" /> : index + 1}
                    {f?.color && <i style={{ background: f.color }} />}
                    {row && issueAt.has(row.id) && <b className="grid-row-issue" aria-label="Has a problem" />}
                  </div>
                  {columns.map((column, i) => {
                    const value = row?.cells[column.id] ?? '';
                    const role = roleOf.get(column.id);
                    const problem = !row || f?.excluded ? undefined
                      : issueAt.get(`${row.id}:${column.id}`) ?? (role?.kind === 'number' && value && parseNumber(value).bad ? 'This is not a number.' : undefined);
                    const isActive = index === active.row && i === active.column;
                    const selected = near && i >= range.left && i <= range.right;
                    return (
                      <div key={column.id} id={`cell-${index}-${i}`} data-cell role="gridcell" aria-selected={selected} aria-colindex={i + 1} title={problem}
                        aria-invalid={problem ? true : undefined} style={{ left: lefts[i], width: widths[i] }}
                        className={`grid-cell ${role?.kind === 'number' ? 'grid-number' : ''} ${role ? '' : 'grid-unused'} ${selected ? 'grid-selected' : ''} ${isActive ? 'grid-active' : ''} ${problem ? 'grid-problem' : ''}`}>
                        {isActive && editing
                          ? <input ref={input} value={editing.value} aria-label={`${column.name}, row ${index + 1}`} onKeyDown={editorKeys}
                              onChange={(e) => setEditing({ ...editing, value: e.target.value })} onBlur={commit} onPointerDown={(e) => e.stopPropagation()} />
                          : value}
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {drop !== null && <div className="grid-drop" style={{ top: HEADER_HEIGHT + drop * ROW_HEIGHT, width: totalWidth - 44 }} />}
          </div>
        </div>
      </RightClickMenu>
    </div>
  );
}
