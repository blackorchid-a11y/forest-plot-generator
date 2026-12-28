import type { InspectorProps } from '@charts/inspector';
import { withoutUnit } from '@core/format/units';
import { LEGEND_POSITIONS } from '@core/legend';
import { seriesColor } from '@core/style';
import { plainText } from '@core/text/rich';
import { AxisFields, ChoiceField, ColorField, Hint, NumberField, Section, SelectField, SeriesList, SliderField, SwitchField, TextField } from '@ui/index';
import type { AgreementResult } from './compute';
import type { AgreementSpec } from './spec';
import { axisTitles } from './text';

const LEVELS = [{ value: 0.9, label: '90%' }, { value: 0.95, label: '95%' }, { value: 0.99, label: '99%' }] as const;

const VERDICT = {
  good: 'The limits and their intervals lie within it.',
  limits: 'The limits lie within it, but not their intervals.',
  outside: 'The limits go beyond it.',
  unknown: 'The limits lie within it, but there are too few measurements for their confidence intervals.'
};

export function AgreementInspector({ spec, set, result, style, dataset, mapping }: InspectorProps<AgreementSpec, AgreementResult>) {
  const heading = (role: string) => plainText(withoutUnit(dataset.columns.find((c) => c.id === mapping[role]?.[0])?.name ?? ''));
  const [a, b] = [plainText(result.a), plainText(result.b)];
  const titles = axisTitles(result, spec);
  const ratio = spec.difference === 'ratio';
  const suffix = spec.difference === 'percent' ? '%' : undefined;
  const grouped = result.names.length > 0;

  return (
    <>
      <Section title="Methods" targets={['agreement.data']}>
        <TextField label="Method A" value={spec.nameA} placeholder={heading('x') || 'Method A'} onChange={(nameA) => set({ nameA })} />
        <TextField label="Method B" value={spec.nameB} placeholder={heading('y') || 'Method B'} onChange={(nameB) => set({ nameB })} />
        <TextField label="Unit" value={spec.unit} placeholder={result.unit && !spec.unit ? result.unit : 'None'} onChange={(unit) => set({ unit })} />
        <SelectField label="Difference as" value={spec.difference} onChange={(difference) => {
          // Whatever was typed in the old unit means nothing in the new one.
          if (difference !== spec.difference) set({ difference, acceptLow: null, acceptHigh: null, y: { ...spec.y, min: null, max: null, ticks: [] } });
        }} options={[
          { value: 'absolute', label: 'Measured' }, { value: 'percent', label: 'Percentage', note: 'When differences grow in step with the measurement.' },
          { value: 'ratio', label: 'Ratio', note: 'The same, worked out on the log scale.' }
        ]} />
        <SelectField label="Direction" value={spec.order} onChange={(order) => set({ order })} options={ratio
          ? [{ value: 'aMinusB', label: `${a} / ${b}` }, { value: 'bMinusA', label: `${b} / ${a}` }]
          : [{ value: 'aMinusB', label: `${a} − ${b}` }, { value: 'bMinusA', label: `${b} − ${a}` }]} />
        <SelectField label="Plotted against" value={spec.against} onChange={(against) => set({ against })} options={[
          { value: 'mean', label: 'Mean of both', note: 'The usual choice.' }, { value: 'a', label: a }, { value: 'b', label: b }
        ]} help={spec.against === 'mean' ? undefined : 'Only for a reference method with hardly any error of its own: otherwise a slope appears where there is none.'} />
        {result.repeats && (
          <SelectField label="Repeats" value={result.repeats} onChange={(repeats) => set({ repeats })} options={[
            { value: 'varying', label: 'Pairs, true value changes', note: 'Both methods were used at the same moments.' },
            { value: 'constant', label: 'True value stays the same', note: 'Each method was simply repeated; rows are not pairs.', disabled: spec.difference === 'percent' }
          ]} help="Subjects were measured more than once, which the limits take into account." />
        )}
      </Section>

      <Section title="Limits of agreement" targets={['agreement.limits', 'agreement.bands', 'agreement.trend', 'agreement.zero']}>
        {result.repeats === null && (
          <SelectField label="Type" value={spec.limits} onChange={(limits) => set({ limits })} options={[
            { value: 'constant', label: 'Mean ± SD', note: 'The usual limits, for normally distributed differences.' },
            { value: 'regression', label: 'Sloping', note: 'When the difference changes with the size of the measurement.' },
            { value: 'percentile', label: 'Centiles', note: 'Without assuming a distribution. Needs many pairs.' }
          ]} />
        )}
        {result.method === 'regression' && (
          <SelectField label="Scatter" value={spec.spread} onChange={(spread) => set({ spread })} options={[
            { value: 'auto', label: `Automatic (${result.trend?.varying ? 'changes' : 'the same'})`, note: 'Changes with size if a test says so (P < 0.05).' },
            { value: 'constant', label: 'The same everywhere' }, { value: 'varying', label: 'Changes with size' }
          ]} />
        )}
        <ChoiceField label="Cover" value={spec.coverage} options={LEVELS} onChange={(coverage) => set({ coverage })} help="Share of the differences that the limits hold." />
        <SwitchField label="Confidence intervals" checked={spec.bands} onChange={(bands) => set({ bands })} />
        {(spec.bands || spec.labelInterval) && <ChoiceField label="Confidence level" value={spec.level} options={LEVELS} onChange={(level) => set({ level })} />}
        {result.method === 'constant' && result.repeats === null && (
          <ChoiceField label="Method" value={spec.interval} onChange={(interval) => set({ interval })}
            options={[{ value: 'exact', label: 'Exact' }, { value: 'approximate', label: 'Approximate' }]}
            help={spec.interval === 'approximate' ? 'As published by Bland and Altman; misleading with few pairs.' : undefined} />
        )}
        {result.method !== 'regression' && <SwitchField label="Regression line" checked={spec.trend} onChange={(trend) => set({ trend })} help="Shows whether the difference changes with the size of the measurement." />}
        <SwitchField label={ratio ? 'Line at a ratio of 1' : 'Line at no difference'} checked={spec.zero} onChange={(zero) => set({ zero })} />
      </Section>

      <Section title="Acceptable difference" targets={['agreement.accept']}>
        <NumberField label="From" auto="None" suffix={suffix} step={ratio ? 0.05 : 1} value={spec.acceptLow} onChange={(acceptLow) => set({ acceptLow })} />
        <NumberField label="To" auto="None" suffix={suffix} step={ratio ? 0.05 : 1} value={spec.acceptHigh} onChange={(acceptHigh) => set({ acceptHigh })} />
        <Hint>{result.acceptance ? VERDICT[result.acceptance.verdict] : 'The largest difference that would not matter to patients, decided before the study. One number counts both ways.'}</Hint>
      </Section>

      <Section title="Values beside the lines" targets={['agreement.labels']}>
        <SelectField label="Label" value={spec.labels} onChange={(labels) => set({ labels })} options={[
          { value: 'words', label: 'Upper limit, mean, lower limit' }, { value: 'sd', label: result.method === 'percentile' ? 'Centiles' : '+1.96 SD, mean, −1.96 SD' },
          { value: 'value', label: 'Values only' }, { value: 'none', label: 'None' }
        ]} />
        {spec.labels !== 'none' && result.method !== 'regression' && <SwitchField label="With confidence intervals" checked={spec.labelInterval} onChange={(labelInterval) => set({ labelInterval })} />}
        <NumberField label="Decimals" auto="Auto" min={0} max={6} value={spec.decimals} onChange={(decimals) => set({ decimals })} />
      </Section>

      <Section title="Points" targets={['row', 'series', 'legend']}>
        <ChoiceField label="Style" value={spec.points} onChange={(points) => set({ points })} options={[{ value: 'filled', label: 'Filled' }, { value: 'open', label: 'Open' }]} />
        <SliderField label="Size" min={0.4} max={2.5} step={0.05} value={spec.pointSize} format={(v) => `${v.toFixed(2)}×`} onChange={(pointSize) => set({ pointSize })} />
        <NumberField label="Opacity" auto="Auto" suffix="%" min={5} max={100} step={5} value={spec.opacity === null ? null : Math.round(spec.opacity * 100)}
          onChange={(v) => set({ opacity: v === null ? null : v / 100 })} help="Lower it when many points overlap." />
        {grouped ? (
          <>
            <SeriesList names={result.names} value={spec.groups} style={style} onChange={(groups) => set({ groups })} />
            <Hint>The limits are those of all groups shown, taken together.</Hint>
            <SelectField label="Legend" value={spec.legend} options={LEGEND_POSITIONS} onChange={(legend) => set({ legend })} />
          </>
        ) : <ColorField label="Colour" value={spec.color} automatic={seriesColor(style, 0)} onChange={(color) => set({ color })} />}
      </Section>

      <Section title="Axes" targets={['axis']}>
        <SwitchField label="Box around the graph" checked={spec.box} onChange={(box) => set({ box })} />
        <h4>Horizontal</h4>
        <AxisFields value={spec.x} onChange={(x) => set({ x })} automaticTitle={plainText(titles.x)} />
        <h4>Vertical</h4>
        <AxisFields value={spec.y} onChange={(y) => set({ y })} automaticTitle={plainText(titles.y)} allowLog={false} />
      </Section>
    </>
  );
}
