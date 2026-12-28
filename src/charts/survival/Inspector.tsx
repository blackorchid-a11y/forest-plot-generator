import { seriesStyle } from '@core/chart/series';
import type { InspectorProps } from '@charts/inspector';
import { LEGEND_POSITIONS } from '@core/legend';
import {
  AxisFields, ChoiceField, Hint, NumberField, NumbersField, Section, SelectField, SeriesList, SliderField, SwitchField, TextField
} from '@ui/index';
import { referenceGroup, type SurvivalResult } from './compute';
import { shownCauses } from './curves';
import { tableTitle } from './riskTable';
import { convertTimes, type SurvivalSpec, UNITS, unitFactor } from './spec';
import { capital, causeLabel, HAZARD_NAMES, medianName, TEST_NAMES, timeTitle, valueTitle } from './wording';

type Props = InspectorProps<SurvivalSpec, SurvivalResult>;

const UNIT_OPTIONS = UNITS.map((value) => ({ value, label: capital(value) }));

const TEST_OPTIONS = [
  { value: 'logrank', label: 'Log-rank', note: 'The usual choice. All events count the same.' },
  { value: 'gehan', label: TEST_NAMES.gehan.short, note: 'Gives early events more weight (generalised Wilcoxon).' },
  { value: 'tarone', label: TEST_NAMES.tarone.short, note: 'Between log-rank and Gehan–Breslow.' },
  { value: 'peto', label: TEST_NAMES.peto.short, note: 'Early events count more; robust when follow-up differs.' }
] as const;

export function SurvivalInspector(props: Props) {
  const { spec, set, result, style } = props;
  const competing = spec.kind === 'competing';
  const several = result.groups.length > 1;
  const causes = shownCauses(result, spec, { style });
  const curves = result.groups.length * (spec.allCauses && competing ? result.outcomes.length : 1);
  const freeY = { ...spec.y, min: null, max: null, ticks: [] };

  return (
    <>
      <DataSection {...props} />
      <AnalysisSection {...props} />
      <ResultsSection {...props} />

      <Section title="Curves" targets={['survival.interval', 'survival.marks', 'survival.median', 'survival.times']}>
        {!competing && (
          <ChoiceField label="Show" value={spec.direction} onChange={(direction) => set({ direction, y: freeY })}
            options={[{ value: 'survival', label: 'Survival' }, { value: 'events', label: 'Events' }]} help="Events rise from 0, which suits events that few patients have." />
        )}
        <SelectField label="Confidence band" value={spec.ci} onChange={(ci) => set({ ci })} options={[
          { value: 'auto', label: 'Automatic', note: 'Shaded for up to 3 curves.' }, { value: 'band', label: 'Shaded' }, { value: 'lines', label: 'Dotted lines' }, { value: 'none', label: 'None' }
        ]} />
        <ChoiceField label="Censored" value={spec.marks} onChange={(marks) => set({ marks })}
          options={[{ value: 'tick', label: 'Tick' }, { value: 'plus', label: 'Plus' }, { value: 'none', label: 'None' }]} />
        {spec.marks !== 'none' && (
          <SliderField label="Mark size" min={0.4} max={3} step={0.05} value={spec.markScale} format={(v) => `${v.toFixed(2)}×`} onChange={(markScale) => set({ markScale })} />
        )}
        {!competing && <SwitchField label={`Lines at the ${medianName(spec.quantile).toLowerCase()}`} checked={spec.medianLines} onChange={(medianLines) => set({ medianLines })} />}
        {spec.times.length > 0 && <SwitchField label="Lines at the chosen times" checked={spec.timeLines} onChange={(timeLines) => set({ timeLines })} />}
        <NumberField label="Stop below" auto="Never" min={1} value={spec.minAtRisk} onChange={(minAtRisk) => set({ minAtRisk })} suffix="at risk"
          help="Ends a curve once fewer patients are left. The calculations do not change." />
      </Section>

      {(several || causes.length > 1) && (
        <Section title="Groups" targets={['series', 'cause', 'legend']}>
          {several && <SeriesList names={result.allGroups} value={spec.groups} style={style} onChange={(groups) => set({ groups })} />}
          {competing && causes.length > 1 && (
            <>
              <h4>Kinds of event</h4>
              <SeriesList names={result.outcomes.map((o) => o.name)} value={spec.causes} style={style} hide={false} colors={!several} onChange={(value) => set({ causes: value })} />
            </>
          )}
          {curves > 1 && (
            <>
              <SelectField label="Names" value={spec.labels} onChange={(labels) => set({ labels })} options={[
                { value: 'auto', label: 'Automatic', note: 'Beside the curves if they fit.' }, { value: 'direct', label: 'Beside the curves' }, { value: 'legend', label: 'In a legend' }
              ]} />
              {spec.labels !== 'direct' && (
                <SelectField label="Legend" value={spec.legend} options={LEGEND_POSITIONS} onChange={(legend) => set({ legend, labels: 'legend' })} />
              )}
            </>
          )}
        </Section>
      )}

      <Section title="Number at risk" targets={['survival.table']}>
        <SelectField label="Table" value={spec.table} onChange={(table) => set({ table })} options={[
          { value: 'none', label: 'None' }, { value: 'standard', label: 'Number at risk' }, { value: 'events', label: 'With events in brackets' },
          { value: 'censored', label: 'With censored in brackets' }, { value: 'full', label: 'Risk, events and censored', note: 'Three tables under each other.' }
        ]} />
        {spec.table !== 'none' && (
          <>
            <TextField label="Title" value={spec.tableTitle} placeholder={tableTitle({ ...spec, tableTitle: '', table: 'standard' })} onChange={(v) => set({ tableTitle: v })} />
            {several && (
              <SelectField label="Groups shown by" value={spec.tableLabels} onChange={(tableLabels) => set({ tableLabels })} options={[
                { value: 'name', label: 'Name' }, { value: 'color', label: 'Name in colour' }, { value: 'key', label: 'Line' }, { value: 'both', label: 'Line and name' }
              ]} />
            )}
          </>
        )}
      </Section>

      <Section title="Time axis" targets={['axis.x']}>
        <NumberField label="A tick every" auto="Automatic" min={0} value={spec.interval} suffix={result.unit ?? undefined}
          onChange={(interval) => set({ interval: interval || null, ...(interval ? { x: { ...spec.x, ticks: [] } } : {}) })} help="The numbers at risk follow the ticks." />
        <AxisFields value={spec.x} onChange={(x) => set({ x })} allowLog={false} automaticTitle={timeTitle(result.unit)} />
      </Section>

      <Section title="Vertical axis" targets={['axis.y']}>
        <ChoiceField label="Numbers" value={spec.percent ? 'percent' : 'proportion'} options={[{ value: 'percent', label: 'Percent' }, { value: 'proportion', label: '0 to 1' }]}
          onChange={(value) => {
            const percent = value === 'percent';
            if (percent === spec.percent) return;
            const convert = (v: number) => Number((percent ? v * 100 : v / 100).toPrecision(6));
            const maybe = (v: number | null) => (v === null ? null : convert(v));
            set({ percent, y: { ...spec.y, min: maybe(spec.y.min), max: maybe(spec.y.max), ticks: spec.y.ticks.map(convert) } });
          }} />
        <AxisFields value={spec.y} onChange={(y) => set({ y })} allowLog={false} automaticTitle={valueTitle(spec, causes)} />
      </Section>
    </>
  );
}

function DataSection({ spec, set, result, style }: Props) {
  const competing = spec.kind === 'competing';
  const causes = shownCauses(result, spec, { style });
  const from = spec.unit === 'auto' ? result.headingUnit : spec.unit === 'none' ? null : spec.unit;
  return (
    <Section title="Data" targets={['survival.data']}>
      <SelectField label="Events" value={spec.kind} onChange={(kind) => set({ kind, y: { ...spec.y, min: null, max: null, ticks: [] } })} options={[
        { value: 'survival', label: 'One kind of event', note: 'Kaplan-Meier: an event such as death, or none.' },
        { value: 'competing', label: 'Competing risks', note: 'Several kinds, where one can prevent another.' }
      ]} />
      {result.codes.length > 12 ? <Hint>The event column has {result.codes.length} different values. Check that it is the right column.</Hint> : result.codes.map((code) => (
        <ChoiceField<'event' | 'censored' | 'unknown'> key={code.key} label={`“${code.text}” means`} value={code.meaning}
          options={[{ value: 'event', label: 'Event' }, { value: 'censored', label: 'Censored' }]} onChange={(meaning) => {
            const codes = { ...spec.codes };
            if (meaning === code.automatic || meaning === 'unknown') delete codes[code.key]; else codes[code.key] = meaning;
            set({ codes });
          }} />
      ))}
      {competing && result.allCauses.length > 1 && (
        <>
          <SelectField label="Main event" value={result.outcomes[0]?.name ?? ''} onChange={(cause) => set({ cause })}
            options={result.allCauses.map((name) => ({ value: name, label: causeLabel(causes.find((c) => c.name === name) ?? { name, label: name }) }))} />
          <SwitchField label="Show every kind of event" checked={spec.allCauses} onChange={(allCauses) => set({ allCauses })} />
        </>
      )}
      <SelectField label="Times are in" value={spec.unit} onChange={(unit) => set({ unit })} options={[
        { value: 'auto', label: `Automatic (${result.headingUnit ?? 'not found'})`, note: 'Read from the name of the column.' }, ...UNIT_OPTIONS, { value: 'none', label: 'Something else' }
      ]} />
      {from && (
        <SelectField label="Show them in" value={spec.showIn} onChange={(showIn) => {
          const next = showIn === 'same' ? from : showIn;
          set({ showIn, ...convertTimes(spec, unitFactor(result.unit ?? from, next)) });
        }} options={[{ value: 'same', label: 'The same unit' }, ...UNIT_OPTIONS.filter((o) => o.value !== from)]} />
      )}
    </Section>
  );
}

function AnalysisSection({ spec, set, result, mapping }: Props) {
  const competing = spec.kind === 'competing';
  const count = result.groups.length;
  const several = count > 1;
  // A list cannot hold an empty value, so the names get a prefix here.
  const names = result.groups.map((g) => ({ value: `=${g.name}`, label: seriesStyle(spec.groups, g.name).label || g.name }));
  const automatic = names[referenceGroup(result.groups.map((g) => g.name), '')]?.label;
  const chosen = names.some((n) => n.value === `=${spec.reference}`) ? `=${spec.reference}` : 'auto';
  return (
    <Section title="Analysis" targets={['survival.analysis']}>
      <ChoiceField label="Confidence level" value={spec.level} onChange={(level) => set({ level })} options={[{ value: 0.9, label: '90%' }, { value: 0.95, label: '95%' }, { value: 0.99, label: '99%' }]} />
      <SelectField label="Interval type" value={spec.intervalType} onChange={(intervalType) => set({ intervalType })} options={[
        { value: 'loglog', label: 'Log–log', note: 'As in Stata and SAS. Best with few patients.' }, { value: 'log', label: 'Log', note: 'As R does it.' }, { value: 'plain', label: 'Plain', note: 'Symmetric.' }
      ]} />
      {several && (
        <>
          {competing && !result.lateEntry && (
            <ChoiceField label="Test" value={spec.competingTest} onChange={(competingTest) => set({ competingTest })} options={[{ value: 'gray', label: 'Gray' }, { value: 'logrank', label: 'Log-rank' }]}
              help={spec.competingTest === 'gray' ? 'Compares the curves themselves.' : 'Compares the rates of this event; other events count as censored.'} />
          )}
          {result.test !== 'gray' && <SelectField label={competing ? 'Weights' : 'Test'} value={spec.test} options={TEST_OPTIONS} onChange={(test) => set({ test })} />}
          {count > 2 && result.test !== 'gray' && (
            <SwitchField label="Test for trend" checked={spec.trend} onChange={(trend) => set({ trend })} help="For groups with a natural order, in the order shown." />
          )}
          {count > 2 && (
            <SelectField label="Pairs of groups" value={spec.pairAdjust} onChange={(pairAdjust) => set({ pairAdjust })} help="Under “Results”."
              options={[{ value: 'holm', label: 'Holm adjustment' }, { value: 'bonferroni', label: 'Bonferroni adjustment' }, { value: 'none', label: 'Not adjusted' }]} />
          )}
          {competing && !result.lateEntry && (
            <SelectField label="Hazard ratio" value={spec.hazard} onChange={(hazard) => set({ hazard })} options={[
              { value: 'subdistribution', label: 'Fine–Gray', note: 'For the effect on the cumulative incidence.' }, { value: 'cause', label: 'Cause-specific', note: 'For the effect on the rate of this event.' }
            ]} />
          )}
          <SelectField label="Compared with" value={chosen} onChange={(value) => set({ reference: value === 'auto' ? '' : value.slice(1) })}
            options={[{ value: 'auto', label: `Automatic (${automatic})` }, ...names]} />
          {result.hazard !== 'subdistribution' && (
            <ChoiceField label="Ties" value={spec.ties} onChange={(ties) => set({ ties })} options={[{ value: 'efron', label: 'Efron' }, { value: 'breslow', label: 'Breslow' }]} />
          )}
          {(mapping.stratum?.length ?? 0) > 0 && <SwitchField label="Stratified" checked={spec.stratify} onChange={(stratify) => set({ stratify })} help="Compares patients only within the same stratum." />}
        </>
      )}
      {!competing && <NumberField label="Time to" min={1} max={99} suffix="% events" value={spec.quantile} onChange={(quantile) => { if (quantile) set({ quantile }); }} help="50% is the median." />}
      <NumbersField label="At times" value={spec.times} placeholder="None" example="12 24 60" onChange={(times) => set({ times })} />
      {!competing && (
        <NumberField label="Mean up to" auto={result.meanUntil > 0 ? String(Number(result.meanUntil.toPrecision(4))) : 'Automatic'} min={0} suffix={result.unit ?? undefined}
          value={spec.meanUntil} onChange={(meanUntil) => set({ meanUntil: meanUntil || null })} help="For restricted mean survival. By default the end of the shortest follow-up." />
      )}
    </Section>
  );
}

function ResultsSection({ spec, set, result }: Props) {
  const competing = spec.kind === 'competing';
  const several = result.groups.length > 1;
  return (
    <Section title="Text in the graph" targets={['survival.numbers', 'notes']}>
      {several && (
        <>
          <SwitchField label="P value" checked={spec.showTest} onChange={(showTest) => set({ showTest })} />
          <SwitchField label={capital(HAZARD_NAMES[result.hazard].long)} checked={spec.showHazard} onChange={(showHazard) => set({ showHazard })} />
        </>
      )}
      {!competing && <SwitchField label={medianName(spec.quantile)} checked={spec.showMedian} onChange={(showMedian) => set({ showMedian })} />}
      <SwitchField label={competing ? 'Incidence at set times' : 'Survival at set times'} checked={spec.showTimes} onChange={(showTimes) => set({ showTimes })}
        help={spec.showTimes && !spec.times.length ? 'Give the times under “Analysis”.' : undefined} />
      {!competing && <SwitchField label="Restricted mean" checked={spec.showMean} onChange={(showMean) => set({ showMean })} />}
      <SwitchField label="Events and patients" checked={spec.showCounts} onChange={(showCounts) => set({ showCounts })} />
      <SelectField label="Place" value={spec.position} onChange={(position) => set({ position })} options={[
        { value: 'auto', label: 'Automatic', note: 'Where it covers nothing.' }, { value: 'top-left', label: 'Top left' }, { value: 'top-right', label: 'Top right' },
        { value: 'bottom-left', label: 'Bottom left' }, { value: 'bottom-right', label: 'Bottom right' }, { value: 'below', label: 'Under the graph' }
      ]} />
      {several && spec.showHazard && <NumberField label="Decimals of the ratio" auto="2" min={0} max={4} value={spec.decimals} onChange={(decimals) => set({ decimals })} />}
    </Section>
  );
}
