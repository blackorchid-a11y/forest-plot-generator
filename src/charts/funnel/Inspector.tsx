import type { InspectorProps } from '@charts/inspector';
import { TEXT_PLACE_OPTIONS } from '@core/chart/statText';
import { LEGEND_POSITIONS } from '@core/legend';
import { MEASURE_NAMES, MEASURES_FOR, type Measure, type StudyInput } from '@core/meta/studies';
import { seriesColor } from '@core/style';
import { plainText } from '@core/text/rich';
import { AxisFields, ChoiceField, ColorField, Hint, NumberField, Section, SelectField, SeriesList, SliderField, SwitchField, TextField } from '@ui/index';
import { allowsCountTests, type FunnelResult } from './compute';
import { xTitle, yTitle } from './layout';
import type { FunnelSpec, FunnelTest } from './spec';

const INPUT_OPTIONS = [
  { value: 'estimates', label: 'Estimates with intervals', note: 'OR, RR, HR or differences with their confidence interval.' },
  { value: 'se', label: 'Estimates with standard errors' },
  { value: 'counts', label: 'Events and totals', note: 'Two groups; the ratio or difference is calculated.' },
  { value: 'means', label: 'Means, SDs and numbers', note: 'Two groups; the mean difference is calculated.' }
] as const;

const METHODS = {
  reml: { value: 'reml', label: 'Random effects, REML', note: 'The usual choice when studies differ.' },
  dl: { value: 'dl', label: 'Random effects, DerSimonian–Laird' },
  pm: { value: 'pm', label: 'Random effects, Paule–Mandel' },
  fixed: { value: 'fixed', label: 'Common effect, inverse variance' },
  mh: { value: 'mh', label: 'Common effect, Mantel–Haenszel' }
} as const;

const EGGER = { value: 'egger', label: 'Egger', note: 'The usual test: the effect against its standard error.' } as const;
const MIXED = { value: 'mixed', label: 'Egger, random effects', note: 'Allows for other differences between studies.' } as const;
const BEGG = { value: 'begg', label: 'Begg and Mazumdar', note: 'Rank correlation; has less power than Egger’s test.' } as const;
const HARBORD = { value: 'harbord', label: 'Harbord', note: 'For odds ratios; fewer false alarms than Egger’s test.' } as const;
const PETERS = { value: 'peters', label: 'Peters', note: 'For odds ratios; the effect against 1/N.' } as const;

export function FunnelInspector({ spec, set, result, style }: InspectorProps<FunnelSpec, FunnelResult>) {
  const { ratio } = result;
  const random = ['reml', 'dl', 'pm'].includes(result.method);
  const canLimit = spec.yShows !== 'n';
  const grouped = result.groups.length > 1;
  const chooseInput = (input: StudyInput) => {
    const allowed = MEASURES_FOR[input];
    set({ input, measure: allowed.includes(spec.measure) ? spec.measure : allowed[0]! });
  };
  const tests = [{ value: 'none', label: 'None' } as const, EGGER, MIXED, ...(allowsCountTests(spec) ? [HARBORD, PETERS] : []), BEGG];

  return (
    <>
      <Section title="Data and measure">
        <SelectField label="I have" value={spec.input} options={INPUT_OPTIONS} onChange={chooseInput} />
        <SelectField<Measure> label="Measure" value={spec.measure}
          options={MEASURES_FOR[spec.input].map((m) => ({ value: m, label: plainText(MEASURE_NAMES[m].long) }))} onChange={(measure) => set({ measure })} />
        <TextField label="Name in figure" value={spec.measureLabel} placeholder={plainText(MEASURE_NAMES[spec.measure].short)} onChange={(measureLabel) => set({ measureLabel })} />
        {spec.input === 'se' && ratio && (
          <SwitchField label="Estimates are logarithms" checked={spec.logged} onChange={(logged) => set({ logged })} help="The standard error always belongs to the logarithm of a ratio." />
        )}
        {(spec.input === 'counts' || spec.input === 'means') && (
          <>
            <TextField label="Group 1" value={spec.arm1} onChange={(arm1) => set({ arm1 })} />
            <TextField label="Group 2" value={spec.arm2} onChange={(arm2) => set({ arm2 })} />
          </>
        )}
        {spec.input === 'estimates' && (
          <ChoiceField label="Intervals you typed" value={spec.typedLevel} onChange={(typedLevel) => set({ typedLevel })}
            options={[{ value: 0.9, label: '90%' }, { value: 0.95, label: '95%' }, { value: 0.99, label: '99%' }]} />
        )}
        <ChoiceField label="Confidence level" value={spec.level} onChange={(level) => set({ level })} help="Of the pooled result and of the limits in the graph."
          options={[{ value: 0.9, label: '90%' }, { value: 0.95, label: '95%' }, { value: 0.99, label: '99%' }]} />
      </Section>

      <Section title="Analysis" targets={['stats', 'funnel.fill']}>
        <SelectField label="Model" value={result.method === 'peto' ? 'fixed' : result.method} onChange={(method) => set({ method })}
          options={[METHODS.reml, METHODS.dl, METHODS.pm, METHODS.fixed, ...(spec.input === 'counts' && spec.measure !== 'PETO' ? [METHODS.mh] : [])]} />
        {random && <SwitchField label="Hartung–Knapp intervals" checked={spec.hartungKnapp} onChange={(hartungKnapp) => set({ hartungKnapp })} />}
        <SelectField<FunnelTest> label="Test for asymmetry" value={result.chosen ?? 'none'} options={tests} onChange={(test) => set({ test })}
          help={spec.measure === 'SMD' && (result.chosen === 'egger' || result.chosen === 'mixed') ? 'With standardised mean differences this test gives too many false alarms.' : undefined} />
        <SwitchField label="Trim-and-fill" checked={spec.trimFill} onChange={(trimFill) => set({ trimFill })} help="Adds the studies that seem to be missing and pools again." />
        {spec.trimFill && (
          <>
            <ChoiceField label="Missing on the" value={spec.side} onChange={(side) => set({ side })}
              options={[{ value: 'auto', label: 'Automatic' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} />
            <ChoiceField label="Estimator" value={spec.estimator} onChange={(estimator) => set({ estimator })} options={[{ value: 'L0', label: 'L0' }, { value: 'R0', label: 'R0' }]} />
          </>
        )}
        <SwitchField label="PET-PEESE" checked={spec.petPeese} onChange={(petPeese) => set({ petPeese })} help="The effect expected in a very large study, listed under Results." />
      </Section>

      <Section title="Funnel and lines" targets={['funnel.regions']}>
        {canLimit && (
          <>
            <SwitchField label={`${Math.round(spec.level * 100)}% limits`} checked={spec.limits} onChange={(limits) => set({ limits })} />
            {spec.limits && !spec.contours && <SwitchField label="Shade the funnel" checked={spec.shade} onChange={(shade) => set({ shade })} />}
            {spec.limits && <SwitchField label="Include differences between studies" checked={spec.limitsTau} onChange={(limitsTau) => set({ limitsTau })} help="Widens the limits by the estimated τ²." />}
            <SwitchField label="Regions of significance" checked={spec.contours} onChange={(contours) => set({ contours })} help="Asymmetry with studies missing where P is above 0.05 suggests publication bias." />
          </>
        )}
        {!canLimit && <Hint>Limits and regions need the standard error or the precision on the vertical axis.</Hint>}
        <SwitchField label="Line at the pooled estimate" checked={spec.pooledLine} onChange={(pooledLine) => set({ pooledLine })} />
        <SwitchField label="Line of no effect" checked={spec.showNull} onChange={(showNull) => set({ showNull })} />
      </Section>

      <Section title="Text in the graph" targets={['stats', 'funnel.labels']}>
        <SwitchField label="Test for asymmetry" checked={spec.showTest} disabled={!result.chosen} onChange={(showTest) => set({ showTest })} />
        <SwitchField label="Pooled estimate" checked={spec.showEstimate} onChange={(showEstimate) => set({ showEstimate })} />
        {(spec.showTest || spec.showEstimate) && <SelectField label="Place" value={spec.textPlace} options={TEXT_PLACE_OPTIONS} onChange={(textPlace) => set({ textPlace })} />}
        {spec.showEstimate && <NumberField label="Decimals" auto="Automatic" min={0} max={5} value={spec.decimals} onChange={(decimals) => set({ decimals })} />}
        <SelectField label="Study names" value={spec.labels} onChange={(labels) => set({ labels })} options={[
          { value: 'none', label: 'None' }, { value: 'outside', label: 'Outside the funnel' }, { value: 'all', label: 'All that fit' }
        ]} />
      </Section>

      <Section title="Horizontal axis" targets={['axis.x']}>
        <AxisFields value={spec.x} onChange={(x) => set({ x })} allowLog={ratio} automaticTitle={plainText(xTitle(spec))} />
      </Section>
      <Section title="Vertical axis" targets={['axis.y']}>
        <SelectField label="Shows" value={spec.yShows} onChange={(yShows) => set({ yShows, y: { ...spec.y, title: '', min: null, max: null, ticks: [] } })} options={[
          { value: 'se', label: 'Standard error', note: 'Recommended; large studies are at the top.' },
          { value: 'precision', label: 'Precision', note: 'One divided by the standard error.' },
          { value: 'n', label: 'Number of participants' }
        ]} />
        <AxisFields value={spec.y} onChange={(y) => set({ y })} allowLog={spec.yShows === 'n'} automaticTitle={plainText(yTitle(spec, ratio))} />
      </Section>

      {grouped && (
        <Section title="Groups" targets={['series', 'legend']}>
          <SeriesList names={result.groups} value={spec.groups} style={style} onChange={(groups) => set({ groups })} />
          <Hint>Hidden groups are left out of the pooled estimate and the tests as well.</Hint>
        </Section>
      )}
      <Section title="Markers and legend" targets={['row', 'legend']}>
        {!grouped && <ColorField label="Colour" value={spec.color} automatic={seriesColor(style, 0)} onChange={(color) => set({ color })} />}
        <SliderField label="Marker size" min={0.4} max={2.5} step={0.05} value={spec.markerScale} format={(v) => `${v.toFixed(2)}×`} onChange={(markerScale) => set({ markerScale })} />
        {(grouped || result.fill?.k0 || (canLimit && spec.contours)) && <SelectField label="Legend" value={spec.legend} options={LEGEND_POSITIONS} onChange={(legend) => set({ legend })} />}
      </Section>
    </>
  );
}
