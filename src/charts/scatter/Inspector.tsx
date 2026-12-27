import type { InspectorProps } from '@charts/inspector';
import { TEXT_PLACE_OPTIONS } from '@core/chart/statText';
import { LEGEND_POSITIONS } from '@core/legend';
import { seriesColor } from '@core/style';
import { AxisFields, ChoiceField, ColorField, Hint, NumberField, Section, SelectField, SeriesList, SliderField, SwitchField, TextField } from '@ui/index';
import { readList, type ScatterResult } from './compute';
import type { ScatterSpec } from './spec';

const CORRELATION_OPTIONS = [
  { value: 'none', label: 'None' },
  { value: 'pearson', label: 'Pearson', note: 'For a straight-line relation.' },
  { value: 'spearman', label: 'Spearman', note: 'On ranks; for skewed data, outliers or scores.' },
  { value: 'kendall', label: 'Kendall', note: 'On ranks; for small samples with many ties.' }
] as const;

const FIT_OPTIONS = [
  { value: 'none', label: 'None' },
  { value: 'linear', label: 'Straight line', note: 'Linear regression of y on x.' },
  { value: 'quadratic', label: 'Quadratic curve' },
  { value: 'cubic', label: 'Cubic curve' },
  { value: 'loess', label: 'LOESS', note: 'A smooth curve that follows the data.' },
  { value: 'deming', label: 'Deming', note: 'Comparing methods, when both have error.' },
  { value: 'passing', label: 'Passing–Bablok', note: 'Comparing methods; not affected by outliers.' }
] as const;

export function ScatterInspector({ spec, set, result, style }: InspectorProps<ScatterSpec, ScatterResult>) {
  const { fit, text } = spec;
  const grouped = result.groups.length > 1;
  const polynomial = fit === 'linear' || fit === 'quadratic' || fit === 'cubic';
  const sized = Boolean(result.names.size);
  const setText = (patch: Partial<ScatterSpec['text']>) => set({ text: { ...text, ...patch } });
  const badList = (value: string) => (value.trim() && !readList(value).length ? 'Use numbers with spaces between them.' : undefined);
  // Passing–Bablok lines have no band and Deming lines no prediction band.
  const bands = [
    { value: 'none', label: 'None' }, { value: 'confidence', label: 'Confidence' },
    ...(fit === 'deming' ? [] : [{ value: 'prediction', label: 'Prediction' }, { value: 'both', label: 'Both' }] as const)
  ] as const;
  const withCorrelation = spec.correlation !== 'none';

  return (
    <>
      <Section title="Analysis" targets={['fit']}>
        <SelectField label="Correlation" value={spec.correlation} options={CORRELATION_OPTIONS} onChange={(correlation) => set({ correlation })} />
        <SelectField label="Line" value={fit} options={FIT_OPTIONS} onChange={(next) => set({ fit: next })} />
        {fit === 'loess' && (
          <>
            <SliderField label="Smoothness" min={0.2} max={1} step={0.05} value={spec.span} format={(v) => v.toFixed(2)} onChange={(span) => set({ span })} />
            <ChoiceField label="Local curves" value={spec.loessDegree} onChange={(loessDegree) => set({ loessDegree })} options={[{ value: 1, label: 'Straight' }, { value: 2, label: 'Quadratic' }]} />
          </>
        )}
        {fit === 'deming' && (
          <NumberField label="Error ratio" min={0.01} max={100} step={0.1} value={spec.errorRatio} onChange={(v) => { if (v !== null) set({ errorRatio: v }); }}
            help="Variance of the error in y divided by that in x. 1 when both methods are equally precise." />
        )}
        {grouped && (
          <ChoiceField label="Analyse" value={spec.perGroup ? 'groups' : 'all'} onChange={(v) => set({ perGroup: v === 'groups' })}
            options={[{ value: 'groups', label: 'Each group' }, { value: 'all', label: 'All together' }]} />
        )}
        {sized && polynomial && <SwitchField label="Weight the line by size" checked={spec.weighted} onChange={(weighted) => set({ weighted })} />}
        <ChoiceField label="Confidence level" value={spec.level} onChange={(level) => set({ level })} options={[{ value: 0.9, label: '90%' }, { value: 0.95, label: '95%' }, { value: 0.99, label: '99%' }]} />
        {(result.logX || result.logY) && (fit !== 'none' || spec.correlation === 'pearson') && <Hint>On a logarithmic axis the correlation and the line are worked out on the logarithms.</Hint>}
      </Section>

      <Section title="Lines" targets={['fit', 'lines']}>
        {fit !== 'none' && fit !== 'passing' && (
          <SelectField label="Band" value={bands.some((b) => b.value === spec.band) ? spec.band : 'confidence'} options={bands} onChange={(band) => set({ band })}
            help={spec.band === 'prediction' || spec.band === 'both' ? 'A prediction band shows where a new observation is expected.' : undefined} />
        )}
        {fit !== 'none' && fit !== 'loess' && <SwitchField label="Continue beyond the data" checked={spec.extend} onChange={(extend) => set({ extend })} />}
        <SwitchField label="Line of identity (y = x)" checked={spec.identity} onChange={(identity) => set({ identity })} />
        <TextField label="Vertical lines at" value={spec.refX} placeholder="For example 6.5" onChange={(refX) => set({ refX })} help={badList(spec.refX)} />
        <TextField label="Horizontal lines at" value={spec.refY} placeholder="For example 7 10" onChange={(refY) => set({ refY })} help={badList(spec.refY)} />
      </Section>

      <Section title="Text in the graph" targets={['stats']}>
        {withCorrelation && <SwitchField label="Correlation" checked={text.r} onChange={(r) => setText({ r })} />}
        {withCorrelation && text.r && <SwitchField label="Its confidence interval" checked={text.ci} onChange={(ci) => setText({ ci })} />}
        {(withCorrelation || polynomial) && <SwitchField label="P value" checked={text.p} onChange={(p) => setText({ p })} />}
        {fit !== 'none' && fit !== 'loess' && <SwitchField label="Equation" checked={text.equation} onChange={(equation) => setText({ equation })} />}
        {polynomial && <SwitchField label="R²" checked={text.r2} onChange={(r2) => setText({ r2 })} />}
        <SwitchField label="Number of points" checked={text.n} onChange={(n) => setText({ n })} />
        {result.comparison && <SwitchField label="Test for equal slopes" checked={text.slopes} onChange={(slopes) => setText({ slopes })} />}
        <SelectField label="Place" value={spec.textPlace} options={TEXT_PLACE_OPTIONS} onChange={(textPlace) => set({ textPlace })} />
        {result.points.some((p) => p.label) && <SwitchField label="Names of the points" checked={spec.labels} onChange={(labels) => set({ labels })} />}
      </Section>

      <Section title="Horizontal axis" targets={['axis.x']}>
        <AxisFields value={spec.x} onChange={(x) => set({ x })} automaticTitle={result.names.x} />
      </Section>
      <Section title="Vertical axis" targets={['axis.y']}>
        <SwitchField label="Same scale as the horizontal axis" checked={spec.equal} onChange={(equal) => set({ equal })} help="For two measurements in the same units." />
        {spec.equal
          ? <TextField label="Title" stacked value={spec.y.title} placeholder={result.names.y} onChange={(title) => set({ y: { ...spec.y, title } })} />
          : <AxisFields value={spec.y} onChange={(y) => set({ y })} automaticTitle={result.names.y} />}
      </Section>

      {grouped && (
        <Section title="Groups" targets={['series', 'legend']}>
          <SeriesList names={result.groups} value={spec.groups} style={style} onChange={(groups) => set({ groups })} />
          <Hint>Hidden groups are left out of the analysis as well.</Hint>
          {!sized && <SwitchField label="Different marker shapes" checked={spec.shapes} onChange={(shapes) => set({ shapes })} />}
        </Section>
      )}
      <Section title="Points and legend" targets={['row', 'points', 'legend']}>
        {!grouped && <ColorField label="Colour" value={spec.color} automatic={seriesColor(style, 0)} onChange={(color) => set({ color })} />}
        <SliderField label={sized ? 'Circle size' : 'Marker size'} min={0.3} max={3} step={0.05} value={spec.markerScale} format={(v) => `${v.toFixed(2)}×`} onChange={(markerScale) => set({ markerScale })} />
        <NumberField label="Opacity" auto="Automatic" min={0.05} max={1} step={0.05} value={spec.opacity} onChange={(opacity) => set({ opacity })} help={spec.opacity === null ? 'Many points are drawn smaller and more transparent.' : undefined} />
        <SwitchField label="Marks along the axes" checked={spec.rug} onChange={(rug) => set({ rug })} help="A short line for every point, to show how the values are spread." />
        <SwitchField label="Box around the graph" checked={spec.boxed} onChange={(boxed) => set({ boxed })} />
        {(grouped || spec.identity || sized) && <SelectField label="Legend" value={spec.legend} options={LEGEND_POSITIONS} onChange={(legend) => set({ legend })} />}
        {sized && spec.legend !== 'none' && <SwitchField label="Legend for the circle sizes" checked={spec.sizeKey} onChange={(sizeKey) => set({ sizeKey })} />}
      </Section>
    </>
  );
}
