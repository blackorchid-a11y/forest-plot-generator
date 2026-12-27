import { own } from '@core/spec';
import type { InspectorProps } from '@charts/inspector';
import type { AxisOptions } from '@core/axis/scale';
import { seriesStyle, styleSeries } from '@core/chart/series';
import { LEGEND_POSITIONS } from '@core/legend';
import { seriesColor } from '@core/style';
import { plainText } from '@core/text/rich';
import { AxisFields, ChoiceField, ColorField, Hint, NumberField, Section, SelectField, SeriesList, SwitchField } from '@ui/index';
import type { RocResult } from './compute';
import { axisTitles } from './layout';
import type { RocSpec } from './spec';

const LEVELS = [{ value: 0.9, label: '90%' }, { value: 0.95, label: '95%' }, { value: 0.99, label: '99%' }] as const;

const CUTOFF_OPTIONS = [
  { value: 'none', label: 'None' },
  { value: 'youden', label: 'Highest Youden index', note: 'Sensitivity + specificity − 1. The usual choice.' },
  { value: 'topleft', label: 'Closest to the top left', note: 'The point nearest to a perfect test.' },
  { value: 'sensitivity', label: 'For a sensitivity of', note: 'To rule a disease out: the best specificity at that sensitivity.' },
  { value: 'specificity', label: 'For a specificity of', note: 'To rule a disease in: the best sensitivity at that specificity.' },
  { value: 'value', label: 'A value I type', note: 'A cut-off chosen before the study.' }
] as const;

const percentOf = (fraction: number): number => Math.round(fraction * 1e6) / 1e4;

/** Typed limits and ticks, carried over between 0 to 1 and 0 to 100%. */
const rescaled = (axis: AxisOptions, toPercent: boolean): AxisOptions => {
  const turn = (v: number) => (toPercent ? percentOf(v) : v / 100);
  return { ...axis, min: axis.min === null ? null : turn(axis.min), max: axis.max === null ? null : turn(axis.max), ticks: axis.ticks.map(turn) };
};

/** A fraction, typed as a percentage. */
function PercentField({ label, value, onChange, help, min = 0, max = 100 }: {
  label: string; value: number; onChange: (value: number) => void; help?: string; min?: number; max?: number;
}) {
  return <NumberField label={label} help={help} suffix="%" min={min} max={max} value={percentOf(value)} onChange={(v) => { if (v !== null) onChange(v / 100); }} />;
}

export function RocInspector({ spec, set, result, style }: InspectorProps<RocSpec, RocResult>) {
  const { curves, markers, groupNames, names } = result;
  const several = names.length > 1;
  const only = several ? undefined : names[0];
  const whichCurve = (all: string) => [{ value: '', label: all }, ...names.map((name) => ({ value: name, label: plainText(name) }))];
  const known = (name: string) => (names.includes(name) ? name : '');
  const typed = [...new Set(curves.map((c) => c.data.marker))];
  const titles = axisTitles(spec);
  const incomplete = curves.some((c) => c.missing > 0) || spec.completeOnly;

  return (
    <>
      <Section title="Data" targets={['roc.data']}>
        {result.empty && <Hint>The menus under the column names say which column holds the disease and which the test results.</Hint>}
        {result.classes.length >= 2 && (
          <SelectField label="Disease is" value={result.positive} onChange={(positive) => set({ positive })}
            options={result.classes.slice(0, 12).map((c) => ({ value: c.name, label: c.name, note: `${c.count} ${c.count === 1 ? 'patient' : 'patients'}` }))} />
        )}
        {groupNames.length > 0 && markers.length > 0 && (
          <SelectField label="A curve for" value={result.by} onChange={(curvesBy) => set({ curvesBy })} options={[
            { value: 'markers', label: 'Each test' }, { value: 'groups', label: 'Each group', note: 'One test in different patients.' },
            { value: 'both', label: 'Each test in each group' }
          ]} />
        )}
        {result.by === 'groups' && markers.length > 1 && (
          <SelectField label="Test" value={markers.includes(spec.marker) ? spec.marker : markers[0]!} options={markers.map((m) => ({ value: m, label: plainText(m) }))} onChange={(marker) => set({ marker })} />
        )}
        {result.directions.map((d) => (
          <SelectField key={d.marker} label={result.directions.length > 1 ? plainText(d.marker) : 'Disease gives'} value={own(spec.directions, d.marker) ?? 'auto'}
            onChange={(direction) => set({ directions: { ...spec.directions, [d.marker]: direction } })}
            options={[
              { value: 'auto', label: d.automatic ? `Automatic (${d.direction} values)` : 'Automatic', note: 'From the medians with and without disease.' },
              { value: 'higher', label: 'Higher values' }, { value: 'lower', label: 'Lower values' }
            ]} />
        ))}
        {incomplete && markers.length > 1 && result.by !== 'groups' && (
          <SwitchField label="Only patients with every test" checked={spec.completeOnly} onChange={(completeOnly) => set({ completeOnly })}
            help="Otherwise each curve uses all it can, and comparisons the patients with both." />
        )}
      </Section>

      <Section title="Curve and area" targets={only === undefined ? ['roc.area'] : ['roc.area', 'series']}>
        <ChoiceField label="Curve" value={spec.curve} onChange={(curve) => set({ curve })} options={[{ value: 'empirical', label: 'Observed' }, { value: 'smooth', label: 'Smooth' }]}
          help={spec.curve === 'smooth' ? 'Fitted as if the test were normally distributed, on some scale, in both groups (binormal).' : undefined} />
        {spec.curve === 'smooth' && <SwitchField label="Observed steps behind it" checked={spec.showSteps} onChange={(showSteps) => set({ showSteps })} />}
        {only !== undefined && (
          <ColorField label="Colour" value={seriesStyle(spec.groups, only).color} automatic={seriesColor(style, 0)}
            onChange={(color) => set({ groups: styleSeries(spec.groups, only, { color }) })} />
        )}
        <ChoiceField label="Area" value={spec.area} onChange={(area) => set({ area })} options={[{ value: 'full', label: 'Whole' }, { value: 'partial', label: 'Part of it' }]}
          help={spec.area === 'partial' ? 'For a test that is only useful where false positives, or missed patients, are few.' : undefined} />
        {spec.area === 'partial' && (
          <>
            <ChoiceField label="Between" value={spec.partialAxis} onChange={(partialAxis) => set({ partialAxis })}
              options={[{ value: 'specificity', label: 'Specificities' }, { value: 'sensitivity', label: 'Sensitivities' }]} />
            <PercentField label="From" value={spec.partialFrom} onChange={(partialFrom) => set({ partialFrom })} />
            <PercentField label="To" value={spec.partialTo} onChange={(partialTo) => set({ partialTo })} help={spec.partialFrom >= spec.partialTo ? 'This has to be above the start.' : undefined} />
            <SwitchField label="Rescale from 0.5 to 1" checked={spec.partialCorrected} onChange={(partialCorrected) => set({ partialCorrected })}
              help="McClish’s correction: 0.5 is then no better than chance and 1 is perfect." />
          </>
        )}
        <ChoiceField label="Confidence level" value={spec.level} options={LEVELS} onChange={(level) => set({ level })} />
        {spec.curve === 'empirical' && spec.area === 'full' ? (
          <SelectField label="Interval" value={spec.interval} onChange={(interval) => set({ interval })} options={[
            { value: 'delong', label: 'DeLong', note: 'The usual choice.' },
            { value: 'logit', label: 'DeLong, logit scale', note: 'Stays below 1: better for areas above 0.95 or few patients.' },
            { value: 'hanley', label: 'Hanley and McNeil', note: 'The older formula, from the area and the numbers alone.' },
            { value: 'bootstrap', label: 'Bootstrap', note: 'By drawing patients again and again.' }
          ]} />
        ) : <Hint>The interval comes from bootstrap samples: no formula exists for this area.</Hint>}
        <SwitchField label="Shade the area" checked={spec.shade} onChange={(shade) => set({ shade })} />
        {spec.shade && several && <SelectField label="Under" value={known(spec.shadeFor)} options={whichCurve('The first curve')} onChange={(shadeFor) => set({ shadeFor })} />}
      </Section>

      {several && (
        <Section title="Comparison" targets={['roc.comparison']}>
          <SelectField label="Compare" value={spec.comparison} onChange={(comparison) => set({ comparison })} options={[
            { value: 'none', label: 'Nothing' },
            { value: 'overall', label: curves.length > 2 ? 'All curves together' : 'The two curves', note: curves.length > 2 ? 'One test: do any of the areas differ?' : undefined },
            ...(curves.length > 2 ? [
              { value: 'reference', label: 'Each with the first', note: 'Move the standard test to the top of the list of curves.' } as const,
              { value: 'pairs', label: 'Every pair' } as const
            ] : spec.comparison === 'reference' || spec.comparison === 'pairs' ? [{ value: spec.comparison, label: 'The two curves' } as const] : [])
          ]} help={spec.comparison === 'none' ? undefined : curves.length > 2 && spec.comparison !== 'overall'
            ? 'P values are corrected for the number of comparisons (Holm).' : 'DeLong’s test, paired when the same patients had both tests.'} />
        </Section>
      )}

      <Section title="Cut-off" targets={['roc.cutoff']}>
        <SelectField label="Mark" value={spec.cutoff} options={CUTOFF_OPTIONS} onChange={(cutoff) => set({ cutoff })} />
        {(spec.cutoff === 'sensitivity' || spec.cutoff === 'specificity') && (
          <PercentField label="At least" value={spec.cutoffTarget} onChange={(cutoffTarget) => set({ cutoffTarget })} />
        )}
        {spec.cutoff === 'value' && typed.map((marker) => (
          <NumberField key={marker} label={typed.length > 1 ? plainText(marker) : 'Value'} auto="None" value={own(spec.cutoffValues, marker) ?? null}
            onChange={(v) => set({ cutoffValues: { ...spec.cutoffValues, [marker]: v } })} />
        ))}
        {spec.cutoff !== 'none' && (
          <>
            {several && <SelectField label="On" value={known(spec.cutoffFor)} options={whichCurve('Every curve')} onChange={(cutoffFor) => set({ cutoffFor })} />}
            <SelectField label="Label" value={spec.cutoffLabel} onChange={(cutoffLabel) => set({ cutoffLabel })} options={[
              { value: 'words', label: 'Value, sensitivity, specificity' }, { value: 'short', label: 'Value (specificity, sensitivity)', note: 'On one line.' },
              { value: 'value', label: 'Value' }, { value: 'none', label: 'None' }
            ]} />
            <SwitchField label="Lines to the axes" checked={spec.crosshair} onChange={(crosshair) => set({ crosshair })} />
            <NumberField label="Prevalence" auto="As here" suffix="%" min={0} max={100} value={spec.prevalence === null ? null : percentOf(spec.prevalence)}
              onChange={(v) => set({ prevalence: v === null ? null : v / 100 })} help="How common the disease is where the test will be used, for the predictive values in the results." />
            <ChoiceField label="Intervals" value={spec.proportions} onChange={(proportions) => set({ proportions })}
              options={[{ value: 'wilson', label: 'Wilson' }, { value: 'exact', label: 'Exact' }]} help="For sensitivity, specificity and the other proportions. Exact ones are wider." />
          </>
        )}
      </Section>

      {several && (
        <Section title="Curves" targets={['series']}>
          <SeriesList names={names} value={spec.groups} style={style} onChange={(groups) => set({ groups })} />
        </Section>
      )}

      <Section title="Shown in the graph" targets={['roc.band', 'roc.diagonal', 'legend']}>
        <SwitchField label="Confidence band" checked={spec.band} onChange={(band) => set({ band })} help={spec.band ? 'For the sensitivity at each specificity, from bootstrap samples.' : undefined} />
        {spec.band && several && <SelectField label="Around" value={known(spec.bandFor)} options={whichCurve('Every curve')} onChange={(bandFor) => set({ bandFor })} />}
        <SwitchField label="Diagonal of a useless test" checked={spec.diagonal} onChange={(diagonal) => set({ diagonal })} />
        <SwitchField label="Area" checked={spec.showArea} onChange={(showArea) => set({ showArea })} />
        {spec.showArea && <SwitchField label="Interval of the area" checked={spec.showInterval} onChange={(showInterval) => set({ showInterval })} />}
        {(curves.length > 1 ? spec.comparison !== 'reference' || curves.length < 3 : spec.showArea) && (
          <SwitchField label="P against chance" checked={spec.showAreaP} onChange={(showAreaP) => set({ showAreaP })} help={spec.showAreaP ? 'Tests whether the area differs from 0.5. Rarely the question.' : undefined} />
        )}
        <NumberField label="Decimals" auto="Auto" min={1} max={4} value={spec.decimals} onChange={(decimals) => set({ decimals })} />
        <SelectField label="Legend" value={spec.legend} options={LEGEND_POSITIONS} onChange={(legend) => set({ legend })} />
      </Section>

      <Section title="Axes" targets={['axis']}>
        <ChoiceField label="Across" value={spec.axis} onChange={(axis) => set({ axis })}
          options={[{ value: 'falsePositive', label: '1 − specificity' }, { value: 'specificity', label: 'Specificity' }]} />
        <ChoiceField label="Numbers" value={spec.percent ? 'percent' : 'fraction'} onChange={(v) => { if ((v === 'percent') !== spec.percent) set({ percent: !spec.percent, x: rescaled(spec.x, !spec.percent), y: rescaled(spec.y, !spec.percent) }); }}
          options={[{ value: 'fraction', label: '0 to 1' }, { value: 'percent', label: '0 to 100%' }]} />
        <SwitchField label="Box around the graph" checked={spec.box} onChange={(box) => set({ box })} />
        <h4>Horizontal</h4>
        <AxisFields value={spec.x} onChange={(x) => set({ x })} automaticTitle={titles.x} allowLog={false} />
        <h4>Vertical</h4>
        <AxisFields value={spec.y} onChange={(y) => set({ y })} automaticTitle={titles.y} allowLog={false} />
      </Section>
    </>
  );
}
