import { ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react';
import { Popover, Select, Slider, Switch, ToggleGroup, Tooltip } from 'radix-ui';
import {
  type ButtonHTMLAttributes, createContext, type ReactNode, type Ref, useContext, useEffect, useId, useLayoutEffect, useRef, useState
} from 'react';
import { parseNumber } from '@core/data/parse';
import { normaliseHex, PALETTES, seriesColor } from '@core/style';
import { currentFigure, useEditor } from '@app/store/editor';

// The building blocks of every settings panel. Each field is a label and one
// control; charts put them together in their Inspector.

// ------------------------------------------------------------------- buttons

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'plain' | 'quiet' | 'danger';
  icon?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({ variant = 'plain', icon, children, className = '', ...rest }: ButtonProps) {
  return (
    <button type="button" className={`button button-${variant} ${className}`} {...rest}>
      {icon}
      {children !== undefined && <span>{children}</span>}
    </button>
  );
}

/** A button with only an icon; the label is its tooltip and accessible name. */
export function IconButton({ label, shortcut, icon, className = '', side = 'bottom', ...rest }: ButtonProps & {
  label: string; shortcut?: string; side?: 'top' | 'bottom' | 'left' | 'right';
}) {
  return (
    <Tip text={label} shortcut={shortcut} side={side}>
      <button type="button" aria-label={label} className={`icon-button ${className}`} {...rest}>{icon}</button>
    </Tip>
  );
}

export function Tip({ text, shortcut, side = 'bottom', children }: { text: ReactNode; shortcut?: string; side?: 'top' | 'bottom' | 'left' | 'right'; children: ReactNode }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className="tooltip" side={side} sideOffset={6} collisionPadding={8}>
          {text}{shortcut && <kbd>{shortcut}</kbd>}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

// ------------------------------------------------------------------ sections

/** Which part of the figure was clicked, so the matching section can open. */
const FocusContext = createContext<{ target: string | null; nonce: number }>({ target: null, nonce: 0 });
export const FocusProvider = FocusContext.Provider;

export interface SectionProps {
  title: string;
  /**
   * Names of the shapes this section controls. Clicking one in the figure
   * opens the section. "axis" also matches "axis.x".
   */
  targets?: string[];
  defaultOpen?: boolean;
  children: ReactNode;
}

const openSections = new Map<string, boolean>();

const FIRST_OPEN = 3;

export function Section({ title, targets = [], defaultOpen = true, children }: SectionProps) {
  const [open, setOpen] = useState(openSections.get(title) ?? defaultOpen);
  const focus = useContext(FocusContext);
  const ref = useRef<HTMLElement>(null);
  const id = useId();
  const hit = focus.target !== null && targets.some((t) => focus.target === t || focus.target!.startsWith(`${t}.`) || focus.target!.startsWith(`${t}:`));
  const toggle = (next: boolean) => {
    openSections.set(title, next);
    setOpen(next);
  };
  // A long list of settings starts with only its first sections open.
  useLayoutEffect(() => {
    const list = ref.current?.parentElement;
    if (!list?.hasAttribute('data-long') || openSections.has(title)) return;
    const place = [...list.children].filter((c) => c.classList.contains('section')).indexOf(ref.current!);
    if (place >= FIRST_OPEN) setOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the click happened outside React, in the figure
    if (hit) toggle(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per click
  }, [focus.nonce]);
  useEffect(() => {
    if (!hit || !ref.current) return undefined;
    const node = ref.current;
    node.scrollIntoView({ block: 'nearest' });
    node.classList.add('section-flash');
    const timer = setTimeout(() => node.classList.remove('section-flash'), 900);
    return () => { clearTimeout(timer); node.classList.remove('section-flash'); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per click
  }, [focus.nonce]);
  return (
    <section ref={ref} className="section">
      <h3>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => toggle(!open)}>
          {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
          {title}
        </button>
      </h3>
      {open && <div id={id} className="section-body">{children}</div>}
    </section>
  );
}

// -------------------------------------------------------------------- fields

interface FieldBase {
  label: string;
  /** One line under the control, for things the label cannot say. */
  help?: ReactNode;
  disabled?: boolean;
}

function FieldShell({ label, help, children, htmlFor, stacked, labelId }: FieldBase & {
  children: ReactNode; htmlFor?: string; stacked?: boolean; labelId?: string;
}) {
  return (
    <div className={`field ${stacked ? 'field-stacked' : ''}`}>
      <label htmlFor={htmlFor} id={labelId}>{label}</label>
      <div className="field-control">{children}</div>
      {help && <p className="field-help">{help}</p>}
    </div>
  );
}

export function TextField({ label, help, disabled, value, onChange, placeholder, multiline, stacked }: FieldBase & {
  value: string; onChange: (value: string) => void; placeholder?: string; multiline?: boolean; stacked?: boolean;
}) {
  const id = useId();
  return (
    <FieldShell label={label} help={help} htmlFor={id} stacked={stacked ?? multiline}>
      {multiline
        ? <textarea id={id} rows={2} value={value} placeholder={placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
        : <input id={id} type="text" value={value} placeholder={placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)} />}
    </FieldShell>
  );
}

export interface NumberInputProps {
  value: number | null;
  onChange: (value: number | null) => void;
  /** Allow blank, shown as this word. Without it a number is required. */
  auto?: string;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
}

const show = (value: number | null): string => (value === null || !Number.isFinite(value) ? '' : String(Number(value.toPrecision(10))));

export function NumberInput({ value, onChange, auto, min = -Infinity, max = Infinity, step = 1, suffix, disabled, id, ariaLabel }: NumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? show(value);
  const valid = (text: string): number | null | undefined => {
    if (!text.trim()) return auto !== undefined ? null : undefined;
    const n = parseNumber(text).value;
    return n === null || n < min || n > max ? undefined : n;
  };
  const bad = draft !== null && valid(draft) === undefined && draft.trim() !== '';
  const nudge = (direction: 1 | -1) => {
    const from = value ?? (Number.isFinite(min) ? min : 0);
    const next = Math.min(max, Math.max(min, Number((from + direction * step).toPrecision(10))));
    setDraft(null);
    onChange(next);
  };
  return (
    <span className={`number ${bad ? 'number-bad' : ''}`}>
      <input
        id={id} type="text" inputMode="decimal" aria-label={ariaLabel} aria-invalid={bad} value={shown} placeholder={auto} disabled={disabled}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = valid(e.target.value);
          if (n !== undefined && n !== value) onChange(n);
        }}
        onBlur={() => {
          // Out-of-range numbers settle on the nearest allowed one.
          if (draft !== null && valid(draft) === undefined) {
            const n = parseNumber(draft).value;
            if (n !== null) onChange(Math.min(max, Math.max(min, n)));
          }
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            nudge(e.key === 'ArrowUp' ? 1 : -1);
          } else if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      {suffix && <span className="number-suffix">{suffix}</span>}
      <span className="number-steps">
        <button type="button" tabIndex={-1} aria-hidden disabled={disabled} onClick={() => nudge(-1)}><Minus size={11} /></button>
        <button type="button" tabIndex={-1} aria-hidden disabled={disabled} onClick={() => nudge(1)}><Plus size={11} /></button>
      </span>
    </span>
  );
}

export function NumberField({ label, help, ...input }: FieldBase & Omit<NumberInputProps, 'id' | 'ariaLabel'>) {
  const id = useId();
  return <FieldShell label={label} help={help} htmlFor={id}><NumberInput id={id} {...input} /></FieldShell>;
}

export interface Option<V extends string | number> {
  value: V;
  label: string;
  /** Second line in the list: when to choose it. */
  note?: string;
  disabled?: boolean;
}

export function SelectInput<V extends string | number>({ value, options, onChange, id, disabled, ariaLabel, className = '' }: {
  value: V; options: readonly Option<V>[]; onChange: (value: V) => void; id?: string; disabled?: boolean; ariaLabel?: string; className?: string;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <Select.Root value={String(value)} disabled={disabled} onValueChange={(v) => {
      const found = options.find((o) => String(o.value) === v);
      if (found) onChange(found.value);
    }}>
      <Select.Trigger id={id} className={`select ${className}`} aria-label={ariaLabel}>
        <Select.Value>{current?.label ?? ''}</Select.Value>
        <Select.Icon><ChevronDown size={14} /></Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="menu select-menu" position="popper" sideOffset={4} collisionPadding={8}>
          <Select.Viewport>
            {options.map((o) => (
              <Select.Item key={String(o.value)} value={String(o.value)} disabled={o.disabled} className="menu-item">
                <div>
                  <Select.ItemText>{o.label}</Select.ItemText>
                  {o.note && <small>{o.note}</small>}
                </div>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

export function SelectField<V extends string | number>({ label, help, disabled, ...rest }: FieldBase & {
  value: V; options: readonly Option<V>[]; onChange: (value: V) => void;
}) {
  const id = useId();
  return <FieldShell label={label} help={help} htmlFor={id}><SelectInput id={id} disabled={disabled} {...rest} /></FieldShell>;
}

/** For two to four short choices, all visible at once. */
export function ChoiceField<V extends string | number>({ label, help, disabled, value, options, onChange }: FieldBase & {
  value: V; options: readonly Option<V>[]; onChange: (value: V) => void;
}) {
  const id = useId();
  return (
    <FieldShell label={label} help={help} labelId={id}>
      <ToggleGroup.Root type="single" className="choice" aria-labelledby={id} disabled={disabled} value={String(value)}
        onValueChange={(v) => {
          const found = options.find((o) => String(o.value) === v);
          if (found) onChange(found.value);
        }}>
        {options.map((o) => <ToggleGroup.Item key={String(o.value)} value={String(o.value)} disabled={o.disabled}>{o.label}</ToggleGroup.Item>)}
      </ToggleGroup.Root>
    </FieldShell>
  );
}

export function SwitchField({ label, help, disabled, checked, onChange }: FieldBase & { checked: boolean; onChange: (checked: boolean) => void }) {
  const id = useId();
  return (
    <div className="field field-switch">
      <label htmlFor={id}>{label}</label>
      <Switch.Root id={id} className="switch" checked={checked} disabled={disabled} onCheckedChange={onChange}><Switch.Thumb className="switch-thumb" /></Switch.Root>
      {help && <p className="field-help">{help}</p>}
    </div>
  );
}

export function SliderField({ label, help, disabled, value, onChange, min, max, step, format = String }: FieldBase & {
  value: number; onChange: (value: number) => void; min: number; max: number; step: number; format?: (value: number) => string;
}) {
  const id = useId();
  return (
    <FieldShell label={label} help={help} labelId={id}>
      <div className="slider-row">
        <Slider.Root className="slider" min={min} max={max} step={step} value={[value]} disabled={disabled} onValueChange={([v]) => { if (v !== undefined) onChange(v); }}>
          <Slider.Track className="slider-track"><Slider.Range className="slider-range" /></Slider.Track>
          <Slider.Thumb className="slider-thumb" aria-labelledby={id} />
        </Slider.Root>
        <output>{format(value)}</output>
      </div>
    </FieldShell>
  );
}

const NEUTRALS = ['#111111', '#4D4D4D', '#7F7F7F', '#B0B0B0', '#D9D9D9', '#FFFFFF'];

export function ColorInput({ value, automatic, onChange, id, ariaLabel }: {
  value: string | null;
  /** Colour in use when value is null; leave out when a colour is required. */
  automatic?: string;
  onChange: (value: string | null) => void;
  id?: string;
  ariaLabel?: string;
}) {
  const style = useEditor((s) => currentFigure(s)?.style);
  const [draft, setDraft] = useState<string | null>(null);
  const shown = value ?? automatic ?? '#111111';
  const swatches = style ? PALETTES[style.palette].colors.map((_, i) => seriesColor(style, i)) : [];
  return (
    <Popover.Root onOpenChange={() => setDraft(null)}>
      <Popover.Trigger asChild>
        <button type="button" id={id} aria-label={ariaLabel} className="color-button">
          <span className="swatch" style={{ background: shown }} />
          <span>{value === null ? 'Automatic' : value}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover color-popover" sideOffset={6} align="end" collisionPadding={8}>
          <div className="swatches" role="group" aria-label="Palette">
            {swatches.map((c, i) => <Swatch key={`${c}${i}`} color={c} selected={value === c} onPick={onChange} />)}
          </div>
          <div className="swatches" role="group" aria-label="Neutral colours">
            {NEUTRALS.map((c) => <Swatch key={c} color={c} selected={value === c} onPick={onChange} />)}
          </div>
          <div className="color-custom">
            <input type="color" aria-label="Pick any colour" value={shown} onChange={(e) => onChange(e.target.value.toUpperCase())} />
            <input type="text" aria-label="Colour code" value={draft ?? shown} spellCheck={false} onChange={(e) => {
              setDraft(e.target.value);
              const hex = normaliseHex(e.target.value);
              if (hex) onChange(hex);
            }} />
          </div>
          {automatic !== undefined && <Button variant="quiet" disabled={value === null} onClick={() => onChange(null)}>Automatic</Button>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Swatch({ color, selected, onPick }: { color: string; selected: boolean; onPick: (color: string) => void }) {
  return <button type="button" className="swatch swatch-button" aria-label={color} aria-pressed={selected} style={{ background: color }} onClick={() => onPick(color)} />;
}

export function ColorField({ label, help, ...input }: FieldBase & { value: string | null; automatic?: string; onChange: (value: string | null) => void }) {
  const id = useId();
  return <FieldShell label={label} help={help} htmlFor={id}><ColorInput id={id} {...input} /></FieldShell>;
}

/** Fields that only make sense together, side by side. */

/** A short explanation inside a section. */
export const Hint = ({ children }: { children: ReactNode }) => <p className="hint">{children}</p>;
