import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil } from 'lucide-react';
import { useState } from 'react';
import { resolveSeries, type SeriesSettings, seriesStyle, styleSeries } from '@core/chart/series';
import { type FigureStyle, seriesColor } from '@core/style';
import { ColorInput, IconButton, TextField } from './controls';

/** The groups of a graph: order, colour, wording, and whether they are shown. */
export function SeriesList({ names, value, style, onChange, colors = true, hide = true }: {
  /** Groups found in the data, in data order. */
  names: readonly string[];
  value: SeriesSettings;
  style: FigureStyle;
  onChange: (value: SeriesSettings) => void;
  /** Leave out the colour buttons where groups are not told apart by colour. */
  colors?: boolean;
  hide?: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const all = resolveSeries(names, value, style);
  const shown = all.filter((s) => !s.hidden).length;
  const move = (from: number, by: 1 | -1) => {
    const order = all.map((s) => s.name);
    [order[from], order[from + by]] = [order[from + by]!, order[from]!];
    onChange({ ...value, order });
  };
  return (
    <ul className="item-list">
      {all.map((s, i) => (
        <li key={s.name} className={`item-row ${s.hidden ? 'item-off' : ''} ${selected === s.name ? 'item-selected' : ''}`}>
          {colors && (
            <span className="item-color">
              <ColorInput ariaLabel={`Colour of ${s.label}`} value={seriesStyle(value, s.name).color} automatic={seriesColor(style, s.slot)}
                onChange={(color) => onChange(styleSeries(value, s.name, { color }))} />
            </span>
          )}
          <button type="button" className="item-name" aria-expanded={selected === s.name} onClick={() => setSelected(selected === s.name ? null : s.name)}>{s.label}</button>
          <IconButton label="Rename" icon={<Pencil size={13} />} onClick={() => setSelected(selected === s.name ? null : s.name)} />
          <IconButton label="Move up" icon={<ArrowUp size={13} />} disabled={i === 0} onClick={() => move(i, -1)} />
          <IconButton label="Move down" icon={<ArrowDown size={13} />} disabled={i === all.length - 1} onClick={() => move(i, 1)} />
          {hide && (
            <IconButton label={s.hidden ? 'Show' : 'Hide'} icon={s.hidden ? <EyeOff size={14} /> : <Eye size={14} />} disabled={!s.hidden && shown === 1}
              onClick={() => onChange(styleSeries(value, s.name, { hidden: !s.hidden }))} />
          )}
          {selected === s.name && (
            <div className="item-details">
              <TextField label="Name in figure" value={seriesStyle(value, s.name).label} placeholder={s.name} onChange={(label) => onChange(styleSeries(value, s.name, { label }))} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
