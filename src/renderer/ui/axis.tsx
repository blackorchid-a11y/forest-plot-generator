import { useId, useState } from 'react';
import type { AxisOptions } from '@core/axis/scale';
import { parseNumber } from '@core/data/parse';
import { ChoiceField, NumberInput, SwitchField, TextField } from './controls';

/** Settings of one numeric axis: title, scale, limits, ticks and gridlines. */
export function AxisFields({ value, onChange, automaticTitle, logLabel, allowLog = true, showTitle = true, grid = true, fromZero = false }: {
  value: AxisOptions;
  onChange: (value: AxisOptions) => void;
  /** Shown as the placeholder of the title. */
  automaticTitle?: string;
  logLabel?: string;
  allowLog?: boolean;
  showTitle?: boolean;
  grid?: boolean;
  /** Bars start at 0, so only the end of the axis can be chosen. */
  fromZero?: boolean;
}) {
  const set = (patch: Partial<AxisOptions>) => onChange({ ...value, ...patch });
  const limitsId = useId();
  const wrongOrder = value.min !== null && value.max !== null && value.min >= value.max;
  return (
    <>
      {showTitle && <TextField label="Title" value={value.title} placeholder={automaticTitle ?? 'Automatic'} onChange={(title) => set({ title })} stacked />}
      {allowLog && (
        <ChoiceField label="Scale" value={value.scale} onChange={(scale) => set({ scale, ticks: [] })}
          options={[{ value: 'linear', label: 'Linear' }, { value: 'log', label: logLabel ?? 'Logarithmic' }]} />
      )}
      <div className="field">
        <label id={limitsId}>{fromZero ? 'Up to' : 'From, to'}</label>
        <div className="field-control field-pair" role="group" aria-labelledby={limitsId}>
          {!fromZero && <NumberInput ariaLabel="Axis starts at" auto="Auto" value={value.min} onChange={(min) => set({ min })} step={value.scale === 'log' ? 0.1 : 1} />}
          <NumberInput ariaLabel="Axis ends at" auto="Auto" value={value.max} onChange={(max) => set({ max })} step={value.scale === 'log' ? 0.1 : 1} />
        </div>
        {wrongOrder && <p className="field-help field-problem">The start has to be below the end, so automatic limits are used.</p>}
        {value.scale === 'log' && value.min !== null && value.min <= 0 && <p className="field-help field-problem">A logarithmic axis has to start above 0.</p>}
      </div>
      <NumbersField label="Ticks at" value={value.ticks} onChange={(ticks) => set({ ticks })} />
      {grid && <SwitchField label="Gridlines" checked={value.grid} onChange={(on) => set({ grid: on })} />}
    </>
  );
}

/** Several numbers in one box, with spaces between them. */
export function NumbersField({ label, value, onChange, placeholder = 'Automatic', example = '0.5 1 2' }: {
  label: string; value: number[]; onChange: (value: number[]) => void; placeholder?: string; example?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  const read = (text: string) => text.split(/[;\s]+|,\s+|,(?=\d+[.])/).filter(Boolean).map((t) => parseNumber(t).value);
  const parsed = draft === null ? [] : read(draft);
  const bad = parsed.includes(null);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="field-control">
        <input id={id} type="text" placeholder={placeholder} aria-invalid={bad} value={draft ?? value.join('  ')} onChange={(e) => {
          setDraft(e.target.value);
          const next = read(e.target.value);
          if (!next.includes(null)) onChange(next as number[]);
        }} onBlur={() => setDraft(null)} />
      </div>
      {draft !== null && <p className={`field-help ${bad ? 'field-problem' : ''}`}>{bad ? 'Use numbers with spaces between them.' : `Numbers with spaces between them, such as ${example}.`}</p>}
    </div>
  );
}
