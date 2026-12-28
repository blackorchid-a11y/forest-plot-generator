import { ArrowLeft, ArrowLeftRight, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import type { InspectorProps } from '@charts/inspector';
import { seriesColor } from '@core/style';
import { plainText } from '@core/text/rich';
import {
  AxisFields, Button, ChoiceField, ColorField, Hint, IconButton, NumberField, Section, SelectField, SliderField, SwitchField, TextField
} from '@ui/index';
import { forestColumns } from './columns';
import type { ForestResult } from './compute';
import { overallLabel } from './layout';
import {
  type ForestAnalysis, type ForestInput, type ForestMeasure, type ForestSpec, isRatioMeasure, MEASURE_NAMES, measureLong, MEASURES_FOR
} from './spec';

const INPUT_OPTIONS = [
  { value: 'estimates', label: 'Estimates with intervals', note: 'OR, RR, HR, differences or coefficients you already have.' },
  { value: 'counts', label: 'Events and totals', note: 'Two groups; the ratio or difference is calculated.' },
  { value: 'means', label: 'Means, SDs and numbers', note: 'Two groups; the mean difference is calculated.' }
] as const;

const ANALYSIS_OPTIONS = [
  { value: 'none', label: 'None', note: 'Show the rows as they are.' },
  { value: 'pool', label: 'Meta-analysis', note: 'Pool the rows into a summary estimate.' },
  { value: 'leaveOneOut', label: 'Leave one out', note: 'The pooled estimate without each study in turn.' },
  { value: 'cumulative', label: 'Cumulative', note: 'The pooled estimate as each study is added.' }
] as const;

const METHOD_OPTIONS = {
  reml: { value: 'reml', label: 'Random effects, REML', note: 'The usual choice when studies differ.' },
  dl: { value: 'dl', label: 'Random effects, DerSimonian–Laird', note: 'The older standard, as in RevMan 5.' },
  pm: { value: 'pm', label: 'Random effects, Paule–Mandel' },
  fixed: { value: 'fixed', label: 'Common effect, inverse variance', note: 'Assumes one true effect in every study.' },
  mh: { value: 'mh', label: 'Common effect, Mantel–Haenszel', note: 'Better than inverse variance when events are few.' }
} as const;

export function ForestInspector({ spec, set, result, style }: InspectorProps<ForestSpec, ForestResult>) {
  const pooling = spec.analysis !== 'none';
  const random = ['reml', 'dl', 'pm'].includes(result.method);
  const named = result.sections.filter((s) => s.name).length;
  const ratio = isRatioMeasure(spec.measure);
  const methods = spec.measure === 'PETO'
    ? [{ value: 'fixed', label: 'Common effect, Peto' } as const, METHOD_OPTIONS.reml, METHOD_OPTIONS.dl]
    : [METHOD_OPTIONS.reml, METHOD_OPTIONS.dl, METHOD_OPTIONS.pm, METHOD_OPTIONS.fixed, ...(spec.input === 'counts' ? [METHOD_OPTIONS.mh] : [])];

  const chooseInput = (input: ForestInput) => {
    const allowed = MEASURES_FOR[input];
    const measure = allowed.includes(spec.measure) ? spec.measure : allowed[0]!;
    set({ input, measure });
  };

  return (
    <>
      <Section title="Data and measure" targets={['forest.data']}>
        <SelectField label="I have" value={spec.input} options={INPUT_OPTIONS} onChange={chooseInput} />
        <SelectField<ForestMeasure> label="Measure" value={spec.measure}
          options={MEASURES_FOR[spec.input].map((m) => ({ value: m, label: MEASURE_NAMES[m].long }))} onChange={(measure) => set({ measure })} />
        <TextField label="Name in figure" value={spec.measureLabel} placeholder={plainText(MEASURE_NAMES[spec.measure].short)} onChange={(measureLabel) => set({ measureLabel })} />
        {spec.input !== 'estimates' && (
          <>
            <TextField label="Group 1" value={spec.arm1} onChange={(arm1) => set({ arm1 })} />
            <TextField label="Group 2" value={spec.arm2} onChange={(arm2) => set({ arm2 })} />
          </>
        )}
        {spec.input === 'estimates' && (
          <ChoiceField label="Intervals you typed" value={spec.typedLevel} onChange={(typedLevel) => set({ typedLevel, level: typedLevel })}
            options={[{ value: 0.9, label: '90%' }, { value: 0.95, label: '95%' }, { value: 0.99, label: '99%' }]} />
        )}
        <ChoiceField label="Confidence level" value={spec.level} onChange={(level) => set({ level })}
          help={spec.input === 'estimates' && spec.level !== spec.typedLevel ? 'Your intervals are converted to this level.' : undefined}
          options={[{ value: 0.9, label: '90%' }, { value: 0.95, label: '95%' }, { value: 0.99, label: '99%' }]} />
        <NumberField label="Decimals" auto="Automatic" min={0} max={5} value={spec.decimals} onChange={(decimals) => set({ decimals })} />
      </Section>

      <Section title="Analysis" targets={['forest.analysis']}>
        <SelectField<ForestAnalysis> label="Type" value={spec.analysis} options={ANALYSIS_OPTIONS} onChange={(analysis) => set({ analysis })} />
        {pooling && (
          <>
            <SelectField label="Model" value={result.method} options={methods} onChange={(method) => set({ method })} />
            <TextField label="Label" value={spec.overallLabel} placeholder={overallLabel({ ...spec, overallLabel: '' }, result)} onChange={(v) => set({ overallLabel: v })} />
            {random && <SwitchField label="Hartung–Knapp intervals" checked={spec.hartungKnapp} onChange={(hartungKnapp) => set({ hartungKnapp })} help="Wider, and more reliable with few studies." />}
            {random && <SwitchField label="Prediction interval" checked={spec.prediction} onChange={(prediction) => set({ prediction })} help="Where the effect in a new study is likely to lie." />}
            <SwitchField label="Heterogeneity" checked={spec.showHeterogeneity} onChange={(showHeterogeneity) => set({ showHeterogeneity })} />
            <SwitchField label="Test for overall effect" checked={spec.showOverallTest} onChange={(showOverallTest) => set({ showOverallTest })} />
            <SwitchField label="Line at the overall estimate" checked={spec.pooledLine} onChange={(pooledLine) => set({ pooledLine })} />
          </>
        )}
        {!pooling && named === 0 && <Hint>Give rows a section in the table to group them under headings.</Hint>}
      </Section>

      {(named > 0 || spec.interaction) && (
        <Section title="Sections" targets={['forest.sections']}>
          {pooling && spec.analysis === 'pool' && (
            <>
              <SwitchField label="Subtotal for each section" checked={spec.poolSubgroups} onChange={(poolSubgroups) => set({ poolSubgroups })} />
              <SwitchField label="Overall estimate" checked={spec.showOverall} onChange={(showOverall) => set({ showOverall })} />
              {spec.poolSubgroups && <SwitchField label="Test for differences" checked={spec.subgroupTest} onChange={(subgroupTest) => set({ subgroupTest })} />}
            </>
          )}
          <SwitchField label="P for interaction" checked={spec.interaction} onChange={(interaction) => set({ interaction })}
            help="From a “P for interaction” column, or calculated from the rows of each section." />
          <SwitchField label="Indent rows under headings" checked={spec.indent} onChange={(indent) => set({ indent })} />
        </Section>
      )}

      <Section title="Columns" targets={['forest.columns']}>
        <Columns spec={spec} result={result} set={set} />
      </Section>

      <Section title="Axis" targets={['axis.x']}>
        <AxisFields value={spec.axis} onChange={(axis) => set({ axis })} allowLog={ratio} automaticTitle={plainText(`${measureLong(spec)} (${Math.round(spec.level * 100)}% CI)`)} />
        <SwitchField label="Show the axis title" checked={spec.showAxisTitle} onChange={(showAxisTitle) => set({ showAxisTitle })} />
        <SwitchField label="Line of no effect" checked={spec.showNull} onChange={(showNull) => set({ showNull })} />
        <NumberField label="No effect is at" auto={ratio ? '1' : '0'} step={0.1} value={spec.nullValue} onChange={(nullValue) => set({ nullValue })}
          help="Change it only for a non-inferiority margin or similar." />
      </Section>

      <Section title="Direction labels" targets={['forest.favours']}>
        <TextField label="Left side" value={spec.favoursLeft} placeholder="Favours treatment" onChange={(favoursLeft) => set({ favoursLeft })} />
        <TextField label="Right side" value={spec.favoursRight} placeholder="Favours control" onChange={(favoursRight) => set({ favoursRight })} />
        <Button variant="quiet" icon={<ArrowLeftRight size={14} />} disabled={!spec.favoursLeft && !spec.favoursRight}
          onClick={() => set({ favoursLeft: spec.favoursRight, favoursRight: spec.favoursLeft })}>Swap sides</Button>
      </Section>

      <Section title="Rows" targets={['row']}>
        <SelectField label="Order" value={spec.sort} onChange={(sort) => set({ sort })} options={[
          { value: 'table', label: 'As in the table' }, { value: 'label', label: 'Name' }, { value: 'estimate', label: 'Estimate' }, { value: 'weight', label: 'Precision' }
        ]} />
        {spec.sort !== 'table' && <SwitchField label="Largest first" checked={spec.sortDescending} onChange={(sortDescending) => set({ sortDescending })} />}
        <SliderField label="Row spacing" min={0.7} max={2.5} step={0.05} value={spec.rowSpacing} format={(v) => `${v.toFixed(2)}×`} onChange={(rowSpacing) => set({ rowSpacing })} />
        <SwitchField label="Shade every other row" checked={spec.stripes} onChange={(stripes) => set({ stripes })} />
        <SwitchField label="Line under the headings" checked={spec.rules} onChange={(rules) => set({ rules })} />
      </Section>

      <Section title="Markers and colour" targets={['row']}>
        <ChoiceField label="Shape" value={spec.marker} onChange={(marker) => set({ marker })}
          options={[{ value: 'square', label: 'Square' }, { value: 'circle', label: 'Circle' }, { value: 'diamond', label: 'Diamond' }]} />
        <ChoiceField label="Size shows" value={spec.sizeMode} onChange={(sizeMode) => set({ sizeMode })}
          options={[{ value: 'weight', label: pooling ? 'Weight' : 'Precision' }, { value: 'equal', label: 'Nothing' }]} />
        <SliderField label="Marker size" min={0.4} max={2.5} step={0.05} value={spec.markerScale} format={(v) => `${v.toFixed(2)}×`} onChange={(markerScale) => set({ markerScale })} />
        <SwitchField label="Caps on the intervals" checked={spec.caps} onChange={(caps) => set({ caps })} />
        <SelectField label="Colour" value={spec.colorMode} onChange={(colorMode) => set({ colorMode })} options={[
          { value: 'single', label: 'One colour' },
          { value: 'significance', label: 'By significance', note: 'Intervals that cross the line of no effect are greyed.' },
          { value: 'subgroup', label: 'By section' }
        ]} help="To colour a single row, right-click it in the table." />
        {spec.colorMode !== 'subgroup' && <ColorField label={spec.colorMode === 'significance' ? 'Significant' : 'Rows'} value={spec.color} automatic={seriesColor(style, 0)} onChange={(color) => set({ color })} />}
        {spec.colorMode === 'significance' && <ColorField label="Not significant" value={spec.mutedColor} onChange={(c) => { if (c) set({ mutedColor: c }); }} />}
        {pooling && <ColorField label="Summary" value={spec.summaryColor} automatic={style.ink} onChange={(summaryColor) => set({ summaryColor })} />}
      </Section>
    </>
  );
}

function Columns({ spec, result, set }: Pick<InspectorProps<ForestSpec, ForestResult>, 'spec' | 'result' | 'set'>) {
  const [selected, setSelected] = useState<string | null>(null);
  const columns = forestColumns(spec, result);
  const write = (next: typeof columns) => set({
    columns: next.map((c) => ({ key: c.key, side: c.side, title: c.title === c.heading ? '' : c.title, show: c.show }))
  });
  const change = (key: string, patch: Partial<(typeof columns)[number]>) => write(columns.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  const move = (key: string, by: 1 | -1) => {
    const own = columns.find((c) => c.key === key)!;
    const same = columns.filter((c) => c.side === own.side);
    const other = same[same.indexOf(own) + by];
    if (!other) return;
    const next = [...columns];
    const [a, b] = [next.indexOf(own), next.indexOf(other)];
    [next[a], next[b]] = [next[b]!, next[a]!];
    write(next);
  };
  const list = (side: 'left' | 'right') => {
    const own = columns.filter((c) => c.side === side);
    return own.map((c, i) => (
      <li key={c.key} className={`item-row ${c.show ? '' : 'item-off'} ${selected === c.key ? 'item-selected' : ''}`}>
        <button type="button" className="item-name" aria-expanded={selected === c.key} onClick={() => setSelected(selected === c.key ? null : c.key)}>{plainText(c.name)}</button>
        <IconButton label="Move left" icon={<ArrowLeft size={13} />} disabled={i === 0} onClick={() => move(c.key, -1)} />
        <IconButton label="Move right" icon={<ArrowRight size={13} />} disabled={i === own.length - 1} onClick={() => move(c.key, 1)} />
        <IconButton label={c.show ? 'Hide' : 'Show'} icon={c.show ? <Eye size={14} /> : <EyeOff size={14} />} disabled={c.key === 'label'} onClick={() => change(c.key, { show: !c.show })} />
        {selected === c.key && (
          <div className="item-details">
            <TextField label="Heading" value={c.title === c.heading ? '' : c.title} placeholder={plainText(c.heading.replace('\n', ', '))} onChange={(title) => change(c.key, { title: title || c.heading })} />
            {c.key !== 'label' && <ChoiceField label="Side" value={c.side} options={[{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} onChange={(s) => change(c.key, { side: s })} />}
          </div>
        )}
      </li>
    ));
  };
  return (
    <>
      <h4>Left of the plot</h4>
      <ul className="item-list">{list('left')}</ul>
      <h4>Right of the plot</h4>
      <ul className="item-list">{list('right')}</ul>
      <Hint>To add your own column, use a table column as “Text column”.</Hint>
    </>
  );
}
