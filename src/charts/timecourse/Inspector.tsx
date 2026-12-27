import { Plus, X } from 'lucide-react';
import type { InspectorProps } from '@charts/inspector';
import type { Centre } from '@charts/shared/centre';
import { lower } from '@charts/shared/wording';
import { resolveSeries } from '@core/chart/series';
import { LEGEND_POSITIONS } from '@core/legend';
import { plainText } from '@core/text/rich';
import {
  AxisFields, Button, ChoiceField, ColorField, Hint, NumberField, Section, SelectField, SeriesList, SliderField, SwitchField, TextField
} from '@ui/index';
import type { TimeResult } from './compute';
import { testChoice, testOptions, usedTests } from './hints';
import type { TimeSpec } from './spec';
import { baselineName, timeTitle, valueTitle } from './wording';

type Props = InspectorProps<TimeSpec, TimeResult>;

const INPUTS = [
  { value: 'long', label: 'One row for each value', note: 'Columns with the time, the value, the group and the subject.' },
  { value: 'wide', label: 'A column for each time', note: 'One row for each subject.' },
  { value: 'summary', label: 'Mean, SD and N', note: 'When you do not have the individual values.' }
] as const;

const CENTRES: { value: Centre; label: string; note?: string }[] = [
  { value: 'meanSem', label: 'Mean and SEM', note: 'How precise the mean is. Say so in the legend.' },
  { value: 'meanCi', label: 'Mean and confidence interval', note: 'Precision too, and easier to read than SEM.' },
  { value: 'meanSd', label: 'Mean and SD', note: 'How much the values vary.' },
  { value: 'mean', label: 'Mean only' },
  { value: 'medianIqr', label: 'Median and quartiles', note: 'For skewed values.' },
  { value: 'medianRange', label: 'Median and range' },
  { value: 'median', label: 'Median only' }
];

const LEVELS = [{ value: 0.9, label: '90%' }, { value: 0.95, label: '95%' }, { value: 0.99, label: '99%' }] as const;

const times = (v: number) => `${v.toFixed(2)}×`;

export function TimeInspector({ spec, set, result, style, mapping }: Props) {
  const raw = spec.input !== 'summary';
  const several = result.groups.length > 1;
  const middle = result.centre !== 'none';
  const spread = !['mean', 'median', 'none'].includes(result.centre);
  const names = result.course.times.map((t) => t.name);
  const canFollow = result.followed && names.length > 1;
  return (
    <>
      <Section title="Data" targets={['time.data']}>
        <SelectField label="I have" value={spec.input} options={INPUTS} onChange={(input) => set({ input })} />
        {!raw && (
          <ChoiceField label="Spread is" value={spec.spread} onChange={(next) => set({ spread: next })}
            options={[{ value: 'sd', label: 'SD' }, { value: 'sem', label: 'SEM' }, { value: 'ci', label: 'CI' }]}
            help={spec.spread === 'ci' ? 'The interval is taken to be at the level set below.' : undefined} />
        )}
        {canFollow && (
          <SelectField label="Show" value={spec.change} onChange={(change) => set({ change })} options={[
            { value: 'none', label: 'The values' }, { value: 'difference', label: 'Change from baseline', note: 'Each subject’s value minus their own at baseline.' },
            { value: 'percent', label: 'Change from baseline in %' }
          ]} />
        )}
        {canFollow && (spec.change !== 'none' || spec.within || spec.auc === 'incremental') && (
          <SelectField label="Baseline" value={names[result.baseline] ?? ''} options={names.map((n) => ({ value: n, label: n }))} onChange={(baseline) => set({ baseline })} />
        )}
        {spec.input === 'long' && !mapping.id?.length && <Hint>With a column that names the subjects, changes from baseline and the whole course can be tested as well.</Hint>}
        {result.crossover && (
          <ChoiceField label="Same subjects" value={spec.paired} onChange={(paired) => set({ paired })}
            options={[{ value: 'auto', label: 'In every group' }, { value: 'no', label: 'No' }]}
            help="The same names appear in several groups, as in a crossover trial, so tests are paired. If they stand for different people, choose “No”." />
        )}
      </Section>

      <Tests spec={spec} set={set} result={result} style={style} />

      <Section title="Graph" targets={['time.errors', 'time.subjects', 'time.counts']}>
        <SelectField label="Lines show" value={result.centre} onChange={(centre) => set({ centre })} options={[
          ...CENTRES.filter((c) => raw || c.value.startsWith('mean')).map((c) => (result.geometric ? { ...c, label: c.label.replace('Mean', 'Geometric mean') } : c)),
          ...(raw && spec.subjects ? [{ value: 'none' as const, label: 'Only single subjects' }] : [])
        ]} />
        {spread && (
          <ChoiceField label="Drawn as" value={spec.errors} onChange={(errors) => set({ errors })}
            options={[{ value: 'bars', label: 'Bars' }, { value: 'band', label: 'Band' }, { value: 'none', label: 'Hidden' }]} />
        )}
        {spread && several && spec.errors === 'bars' && <SwitchField label="Set groups side by side" checked={spec.dodge} onChange={(dodge) => set({ dodge })} help="Keeps error bars from hiding one another." />}
        {raw && result.followed && <SwitchField label="A thin line for every subject" checked={spec.subjects} onChange={(subjects) => set({ subjects, ...(!subjects && spec.centre === 'none' ? { centre: 'meanSem' as const } : {}) })} />}
        <SwitchField label="Number measured under the axis" checked={spec.showN} onChange={(showN) => set({ showN })} />
        {middle && <SwitchField label="Markers" checked={spec.markers} onChange={(markers) => set({ markers })} />}
        {middle && spec.markers && <SliderField label="Marker size" min={0.4} max={2.5} step={0.05} value={spec.markerSize} format={times} onChange={(markerSize) => set({ markerSize })} />}
        {middle && <SliderField label="Line width" min={0.4} max={3} step={0.05} value={spec.lineWidth} format={times} onChange={(lineWidth) => set({ lineWidth })} />}
      </Section>

      {(result.allGroups.length > 1 || result.allGroups[0]) && (
        <Section title={plainText(result.groupName) === 'Group' ? 'Groups' : `Groups: ${plainText(result.groupName)}`} targets={['series', 'legend']}>
          <SeriesList names={result.allGroups} value={spec.groups} style={style} onChange={(groups) => set({ groups })} />
          {several && middle && (
            <ChoiceField label="Names" value={spec.direct ? 'direct' : 'legend'} onChange={(where) => set({ direct: where === 'direct' })}
              options={[{ value: 'legend', label: 'In a legend' }, { value: 'direct', label: 'Beside the lines' }]} />
          )}
          {several && !(spec.direct && middle) && <SelectField label="Legend" value={spec.legend} options={LEGEND_POSITIONS} onChange={(legend) => set({ legend })} />}
        </Section>
      )}

      <Section title="Time axis" targets={['axis.x']}>
        <SelectField label="Spacing" value={spec.spacing} onChange={(spacing) => set({ spacing })} options={[
          { value: 'auto', label: 'Automatic', note: 'True to scale for numbers, even for names.' },
          { value: 'scale', label: 'True to scale', note: 'Also works for names such as “Week 4”.' }, { value: 'even', label: 'Even', note: 'Every time takes the same space.' }
        ]} />
        {result.even
          ? <TextField label="Title" value={spec.x.title} placeholder={timeTitle(result, { ...spec, x: { ...spec.x, title: '' } }) || 'None'} onChange={(title) => set({ x: { ...spec.x, title } })} stacked />
          : <AxisFields value={spec.x} onChange={(x) => set({ x })} automaticTitle={timeTitle(result, { ...spec, x: { ...spec.x, title: '' } }) || undefined} allowLog={false} />}
      </Section>

      <Section title="Value axis" targets={['axis.y']}>
        <AxisFields value={spec.y} onChange={(y) => set({ y })} automaticTitle={valueTitle(result, { ...spec, y: { ...spec.y, title: '' } }) || undefined} allowLog={result.change === 'none'} />
        {result.scale === 'log' && raw && (
          <SwitchField label="Geometric means" checked={spec.geometric} onChange={(geometric) => set({ geometric })}
            help="Statistics on the logarithms, which suits data that need this axis. Differences become ratios." />
        )}
      </Section>

      <Section title="Lines and periods" targets={['time.reference', 'time.periods']}>
        <NumberField label="Horizontal line at" auto="None" value={spec.reference} onChange={(reference) => set({ reference })} />
        {spec.reference !== null && <TextField label="Its name" value={spec.referenceLabel} placeholder="None" onChange={(referenceLabel) => set({ referenceLabel })} />}
        <Periods spec={spec} set={set} example={names} ink={style.ink} />
      </Section>
    </>
  );
}

function Periods({ spec, set, example, ink }: Pick<Props, 'spec' | 'set'> & { example: readonly string[]; ink: string }) {
  const change = (at: number, patch: Partial<TimeSpec['periods'][number]>) => set({ periods: spec.periods.map((p, i) => (i === at ? { ...p, ...patch } : p)) });
  const last = spec.periods.at(-1);
  // The first one covers the first interval, and each other one starts where the last one ended.
  const next = last ? { from: last.to, to: example.at(-1) ?? '', label: 'Follow-up', color: null } : { from: example[0] ?? '', to: example[1] ?? '', label: 'Treatment', color: null };
  return (
    <>
      {spec.periods.map((p, i) => (
        <div key={i} role="group" style={{ display: 'contents' }} aria-label={`Shaded period ${i + 1}`}>
          <TextField label="From" value={p.from} placeholder="Start" onChange={(from) => change(i, { from })} />
          <TextField label="To" value={p.to} placeholder="End" onChange={(to) => change(i, { to })} />
          <TextField label="Name" value={p.label} placeholder="None" onChange={(label) => change(i, { label })} />
          <ColorField label="Colour" value={p.color} automatic={ink} onChange={(color) => change(i, { color })} />
          <Button onClick={() => set({ periods: spec.periods.filter((_, j) => j !== i) })}><X size={13} /> Remove this period</Button>
        </div>
      ))}
      {spec.periods.length < 6 && (
        <Button onClick={() => set({ periods: [...spec.periods, next] })}><Plus size={13} /> Shade a period</Button>
      )}
      {spec.periods.length > 0 && <Hint>Write times as in the table{example.length ? `, such as “${example.at(-1)}”` : ''}. The same time twice draws a line.</Hint>}
    </>
  );
}

function Tests({ spec, set, result, style }: Pick<Props, 'spec' | 'set' | 'result' | 'style'>) {
  const { analysis, groups, followed } = result;
  const several = groups.length > 1;
  const enough = result.course.times.length > 1;
  const names = resolveSeries(result.allGroups, spec.groups, style).filter((s) => !s.hidden).map((s) => ({ value: s.name, label: plainText(s.label) }));
  const test = testChoice(result, spec);
  const { overall } = analysis;
  const marks = analysis.between.length + analysis.within.length > 0;
  const used = usedTests(result);
  const from = baselineName(result);
  if (!enough || (!several && !followed)) {
    return <Section title="Tests" targets={['time.signs', 'notes']}><Hint>Tests need two groups, or subjects who were measured more than once.</Hint></Section>;
  }
  return (
    <Section title="Tests" targets={['time.signs', 'notes']}>
      <SelectField label={several ? 'At each time' : 'Test'} value={test} options={testOptions(result, spec)} onChange={(next) => set({ test: next })} />
      {test !== 'none' && (
        <>
          {groups.length > 2 && (
            <ChoiceField label="Compare" value={spec.versus} onChange={(versus) => set({ versus })} options={[{ value: 'all', label: 'All at once' }, { value: 'control', label: 'With a control' }]} />
          )}
          {groups.length > 2 && spec.versus === 'control' && (
            <SelectField label="Control" value={groups.includes(spec.control) ? spec.control : groups[0]!} options={names} onChange={(control) => set({ control })} />
          )}
          {several && result.change === 'none' && (
            <SwitchField label={`Test ${from} too`} checked={spec.testBaseline} onChange={(testBaseline) => set({ testBaseline })}
              help="In a randomised trial, differences at baseline are due to chance, so testing them says nothing." />
          )}
        </>
      )}
      {followed && test !== 'none' && (
        <SwitchField label={`Compare each time with ${from}`} checked={spec.within} onChange={(within) => set({ within })}
          help={several ? 'Within each group. A change in one group and not in the other does not show that the groups differ.' : undefined} />
      )}
      {marks && (
        <SelectField label="Several tests" value={spec.adjust} onChange={(adjust) => set({ adjust })} options={[
          { value: 'holm', label: 'Holm', note: 'Never weaker than Bonferroni.' }, { value: 'bonferroni', label: 'Bonferroni', note: 'Simple and strict.' },
          { value: 'none', label: 'Not adjusted', note: 'Only for comparisons planned beforehand; say so in the paper.' }
        ]} help="The more times, the more chance findings; this corrects for it." />
      )}
      {followed && !(several && spec.test === 'rank') && (
        <SwitchField label="Test the whole course" checked={spec.overall} onChange={(next) => set({ overall: next })}
          help={several ? 'Analysis of variance with repeated measures: do the groups change differently?' : 'Does the value change over time at all?'} />
      )}
      {followed && several && spec.test === 'rank' && <Hint>There is no usual rank test for groups and times together, so the whole course is not tested.</Hint>}
      {overall && overall.incomplete > 0 && (
        <SelectField label="Missing values" value={spec.missing} onChange={(missing) => set({ missing })} options={[
          { value: 'stop', label: 'Do not test the whole course' }, { value: 'complete', label: 'Leave out incomplete subjects' }
        ]} help={`${overall.incomplete} of ${overall.incomplete + overall.used} subjects were not measured every time. Leaving them out can bias the result when they differ from the rest.`} />
      )}
      {overall?.terms.some((t) => t.epsilon) && (
        <SelectField label="Correction" value={spec.sphericity} onChange={(sphericity) => set({ sphericity })} options={[
          { value: 'gg', label: 'Greenhouse–Geisser', note: 'For repeated measures that do not all vary alike. The usual choice.' },
          { value: 'hf', label: 'Huynh–Feldt', note: 'A little less strict.' }, { value: 'none', label: 'None', note: 'Assumes sphericity.' }
        ]} />
      )}
      {followed && (
        <SelectField label="Area under the curve" value={spec.auc} onChange={(auc) => set({ auc })} options={[
          { value: 'none', label: 'Not calculated' }, { value: 'total', label: 'Whole area' }, { value: 'incremental', label: `Area above ${lower(from)}` }
        ]} help={spec.auc === 'none' ? undefined : 'One number for each subject; see the Results tab.'} />
      )}
      {used && <Hint>Used: {used}. The Results tab has every number.</Hint>}
      {marks && (
        <>
          <SelectField label="Signs above times" value={spec.marks} onChange={(next) => set({ marks: next })} options={[
            { value: 'stars', label: 'Stars', note: '* below 0.05, ** 0.01, *** 0.001, **** 0.0001.' }, { value: 'value', label: 'P values' }, { value: 'none', label: 'None' }
          ]} />
          {spec.marks !== 'none' && <SwitchField label="Also when not significant" checked={spec.markAll} onChange={(markAll) => set({ markAll })} />}
        </>
      )}
      {used && <SwitchField label="Name the tests under the graph" checked={spec.showTest} onChange={(showTest) => set({ showTest })} />}
      <ChoiceField label="Confidence level" value={spec.level} options={LEVELS} onChange={(level) => set({ level })} />
      <NumberField label="Decimals in results" auto="Automatic" min={0} max={6} value={spec.decimals} onChange={(decimals) => set({ decimals })} />
    </Section>
  );
}
