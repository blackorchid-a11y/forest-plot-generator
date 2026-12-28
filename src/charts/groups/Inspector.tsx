import { X } from 'lucide-react';
import { useState } from 'react';
import type { InspectorProps } from '@charts/inspector';
import type { Centre } from '@charts/shared/centre';
import { lower } from '@charts/shared/wording';
import { resolveSeries } from '@core/chart/series';
import { LEGEND_POSITIONS } from '@core/legend';
import { seriesColor } from '@core/style';
import { plainText } from '@core/text/rich';
import {
  AxisFields, Button, ChoiceField, ColorField, Hint, IconButton, NumberField, Section, SelectField, SeriesList, SliderField, SwitchField, TextField
} from '@ui/index';
import type { GroupsResult } from './compute';
import { adjustOptions, assumptionHint, testOptions } from './hints';
import { linesKeepColor } from './lines';
import type { Display, GroupsSpec } from './spec';
import { lettered, methodName, OVERALL_NAMES } from './wording';

type Props = InspectorProps<GroupsSpec, GroupsResult>;
type Part = Pick<Props, 'spec' | 'set' | 'result'>;

const INPUTS = [
  { value: 'long', label: 'One row for each value', note: 'A column with the groups and one with the values.' },
  { value: 'wide', label: 'A column for each group', note: 'As in GraphPad Prism. Rows are subjects when the data are paired.' },
  { value: 'summary', label: 'Mean, SD and N', note: 'When you do not have the individual values.' }
] as const;

const DISPLAYS: { value: Display; label: string; note?: string }[] = [
  { value: 'bar', label: 'Bars', note: 'For quantities that start at 0.' },
  { value: 'box', label: 'Boxes', note: 'Median, quartiles and range.' },
  { value: 'violin', label: 'Violins', note: 'The shape of the distribution; from about 30 values a group.' },
  { value: 'dots', label: 'Dots', note: 'Every value; best for small groups.' },
  { value: 'mean', label: 'Mean markers', note: 'Only the mean and its error bars.' },
  { value: 'lines', label: 'Before–after lines', note: 'Joins the values of each subject.' }
];

const CENTRES: { value: Centre; label: string; note?: string }[] = [
  { value: 'meanSd', label: 'Mean and SD', note: 'How much the values vary.' },
  { value: 'meanSem', label: 'Mean and SEM', note: 'How precise the mean is. Say so in the legend.' },
  { value: 'meanCi', label: 'Mean and confidence interval', note: 'Precision too, and easier to read than SEM.' },
  { value: 'mean', label: 'Mean only' },
  { value: 'medianIqr', label: 'Median and quartiles', note: 'For skewed values.' },
  { value: 'medianRange', label: 'Median and range' },
  { value: 'median', label: 'Median only' }
];

const LEVELS = [{ value: 0.9, label: '90%' }, { value: 0.95, label: '95%' }, { value: 0.99, label: '99%' }] as const;

export function GroupsInspector({ spec, set, result, style, mapping }: Props) {
  const raw = spec.input !== 'summary';
  const { clustered, display } = result;
  const swarms = raw && (display === 'dots' || (spec.points && display !== 'lines'));
  const withErrors = display !== 'box' && display !== 'violin';
  const oneColor = !clustered && spec.colorBy === 'one';
  return (
    <>
      <Section title="Data" targets={['groups.data']}>
        <SelectField label="I have" value={spec.input} options={INPUTS} onChange={(input) => set({ input })} />
        {!raw && (
          <ChoiceField label="Spread is" value={spec.spread} onChange={(spread) => set({ spread })}
            options={[{ value: 'sd', label: 'SD' }, { value: 'sem', label: 'SEM' }, { value: 'ci', label: 'CI' }]}
            help={spec.spread === 'ci' ? 'The interval is taken to be at the level set below.' : undefined} />
        )}
        {raw && (spec.input === 'wide' || Boolean(mapping.id?.length)) && (
          <ChoiceField label="Same subjects" value={spec.paired} onChange={(paired) => set({ paired })}
            options={[{ value: 'auto', label: 'Auto' }, { value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]}
            help={result.pairing.groups || result.pairing.subgroups ? `The same subjects appear in several ${
              [result.pairing.groups ? 'groups' : '', result.pairing.subgroups ? 'subgroups' : ''].filter(Boolean).join(' and several ')
            }, so tests are paired. If the same numbers stand for different people, choose “No”.`
              : spec.input === 'wide' && !mapping.id?.length ? 'Choose “Yes” when every row is one subject, measured in each group.'
                : 'Auto: tests are paired when the same subject is found in several groups.'} />
        )}
      </Section>

      <Tests spec={spec} set={set} result={result} style={style} />

      <Section title="Graph" targets={['groups.errors', 'groups.lines']}>
        <SelectField label="Show" value={spec.display} options={raw ? DISPLAYS : DISPLAYS.filter((d) => d.value === 'bar' || d.value === 'mean')} onChange={(next) => set({ display: next })} />
        {withErrors && (
          <>
            <SelectField label={display === 'bar' || display === 'mean' ? `${display === 'bar' ? 'Bars' : 'Markers'} show` : 'Summary'} value={result.centre}
              options={[
                ...CENTRES.filter((c) => raw || c.value.startsWith('mean')).map((c) => (result.geometric ? { ...c, label: c.label.replace('Mean', 'Geometric mean') } : c)),
                ...(display === 'dots' || display === 'lines' ? [{ value: 'none' as const, label: 'Nothing' }] : [])
              ]} onChange={(centre) => set({ centre })} />
            {!['mean', 'median', 'none'].includes(result.centre) && (
              <SelectField label="Error bars" value={spec.errors} onChange={(errors) => set({ errors })} options={[
                { value: 'auto', label: 'Automatic', note: 'Outwards on solid bars, otherwise in both directions.' },
                { value: 'both', label: 'In both directions' }, { value: 'up', label: 'Outwards only' }
              ]} />
            )}
          </>
        )}
        {display === 'violin' && (
          <>
            <SelectField label="Inside" value={spec.inner} onChange={(inner) => set({ inner })}
              options={[{ value: 'box', label: 'Small box' }, { value: 'quartiles', label: 'Median and quartile lines' }, { value: 'none', label: 'Nothing' }]} />
            <SelectField label="Bandwidth" value={spec.bandwidth} onChange={(bandwidth) => set({ bandwidth })} options={[
              { value: 'nrd0', label: 'Silverman', note: 'The usual rule; smooth.' }, { value: 'sj', label: 'Sheather–Jones', note: 'Shows separate peaks better.' }
            ]} />
            <SliderField label="Smoothing" min={0.3} max={3} step={0.05} value={spec.smoothing} format={(v) => `${v.toFixed(2)}×`} onChange={(smoothing) => set({ smoothing })} />
            <SwitchField label="End at the extreme values" checked={spec.trim} onChange={(trim) => set({ trim })} help="Otherwise the tails taper off beyond the data." />
            <ChoiceField label="Width" value={spec.violinWidth} onChange={(violinWidth) => set({ violinWidth })}
              options={[{ value: 'same', label: 'All the same' }, { value: 'area', label: 'Same area' }]} />
          </>
        )}
        {(display === 'box' || (display === 'violin' && spec.inner === 'box')) && (
          <SelectField label="Whiskers" value={spec.whiskers} onChange={(whiskers) => set({ whiskers })} options={[
            { value: 'tukey', label: 'Tukey', note: 'Up to 1.5 times the interquartile range from the box.' },
            { value: 'range', label: 'Smallest to largest' }, { value: 'p5', label: '5th to 95th percentile' }
          ]} />
        )}
        {display === 'box' && !spec.points && spec.whiskers !== 'range' && <SwitchField label="Values beyond the whiskers" checked={spec.outliers} onChange={(outliers) => set({ outliers })} />}
        {(display === 'box' || display === 'violin') && <SwitchField label="Mark the mean" checked={spec.meanMarker} onChange={(meanMarker) => set({ meanMarker })} />}
        {raw && display !== 'dots' && display !== 'lines' && <SwitchField label="Every value as a dot" checked={spec.points} onChange={(points) => set({ points })} help="Many journals ask for this in small groups." />}
        {swarms && (
          <ChoiceField label="Dots" value={spec.pointLayout} onChange={(pointLayout) => set({ pointLayout })}
            options={[{ value: 'swarm', label: 'Side by side' }, { value: 'jitter', label: 'Scattered' }]} />
        )}
        {(swarms || display === 'lines' || (display === 'box' && spec.outliers)) && (
          <SliderField label="Dot size" min={0.4} max={2.5} step={0.05} value={spec.pointSize} format={(v) => `${v.toFixed(2)}×`} onChange={(pointSize) => set({ pointSize })} />
        )}
        {display === 'lines' && (
          <SelectField label="Line colour" value={spec.lineColor === 'group' && !linesKeepColor(result, spec) ? 'grey' : spec.lineColor} onChange={(lineColor) => set({ lineColor })} options={[
            { value: 'grey', label: 'Grey' }, ...(linesKeepColor(result, spec) ? [{ value: 'group' as const, label: 'As the subgroup' }] : []),
            { value: 'direction', label: 'By direction', note: 'One colour for increases and one for decreases.' }
          ]} />
        )}
      </Section>

      <Section title={result.factors.groups === 'Group' ? 'Groups' : `Groups: ${plainText(result.factors.groups)}`} targets={['series', 'axis.x']}>
        <SeriesList names={result.allGroups} value={spec.groups} style={style} colors={!clustered && !oneColor} onChange={(groups) => set({ groups })} />
        <TextField label="Axis title" value={spec.x.title} placeholder="None" onChange={(title) => set({ x: { ...spec.x, title } })} />
        <SwitchField label="Number under each name" checked={spec.showN} onChange={(showN) => set({ showN })} />
      </Section>

      {clustered && (
        <Section title={result.factors.subgroups === 'Subgroup' ? 'Subgroups' : `Subgroups: ${plainText(result.factors.subgroups)}`} targets={['sub', 'legend']}>
          <SeriesList names={result.allSubgroups} value={spec.subgroups} style={style} onChange={(subgroups) => set({ subgroups })} />
          <SelectField label="Legend" value={spec.legend} options={LEGEND_POSITIONS} onChange={(legend) => set({ legend })} />
        </Section>
      )}

      <Section title="Value axis" targets={['axis.y']}>
        <AxisFields value={spec.y} onChange={(y) => set({ y })} automaticTitle={result.valueName || undefined} />
        {spec.y.scale === 'log' && raw && (
          <SwitchField label="Geometric means" checked={spec.geometric} onChange={(geometric) => set({ geometric })}
            help="Statistics on the logarithms, which suits data that need this axis. Differences become ratios." />
        )}
      </Section>

      <Section title="Look" targets={['series', 'sub']}>
        <ChoiceField label="Direction" value={spec.orientation} onChange={(orientation) => set({ orientation })}
          options={[{ value: 'vertical', label: 'Upright' }, { value: 'horizontal', label: 'Sideways' }]} help={spec.orientation === 'vertical' ? 'A sideways graph leaves room for long names.' : undefined} />
        {!clustered && (
          <ChoiceField label="Colour" value={spec.colorBy} onChange={(colorBy) => set({ colorBy })}
            options={[{ value: 'group', label: 'Each group' }, { value: 'one', label: 'All the same' }]} />
        )}
        {oneColor && <ColorField label="Colour of all" value={spec.color} automatic={seriesColor(style, 0)} onChange={(color) => set({ color })} />}
        <SelectField label="Fill" value={spec.fill} onChange={(fill) => set({ fill })}
          options={[{ value: 'auto', label: 'Automatic' }, { value: 'solid', label: 'Solid' }, { value: 'light', label: 'Light' }, { value: 'outline', label: 'Outline only' }]} />
        {(display !== 'lines' || clustered) && <SliderField label="Width" min={0.4} max={1.4} step={0.05} value={spec.barWidth} format={(v) => `${v.toFixed(2)}×`} onChange={(barWidth) => set({ barWidth })} />}
      </Section>
    </>
  );
}

function Tests({ spec, set, result, style }: Part & Pick<Props, 'style'>) {
  const { analysis, clustered, pairing } = result;
  const shown = (names: string[], settings: GroupsSpec['groups']) => resolveSeries(names, settings, style).filter((s) => !s.hidden);
  const groups = shown(result.allGroups, spec.groups);
  const subgroups = clustered ? shown(result.allSubgroups, spec.subgroups) : [];
  const options = testOptions(result, spec);
  const adjusts = adjustOptions(result, spec);
  const test = options.find((o) => o.value === spec.test) ? spec.test : 'auto';
  const factor = clustered && spec.within === 'subgroups' ? subgroups : groups;
  const several = factor.length > 2 || (clustered && groups.length * subgroups.length > 2);
  const hint = assumptionHint(result, spec, style.numbers);
  const sphericity = analysis.overall?.terms.some((t) => t.epsilon);
  if (result.cells.length < 2) {
    return <Section title="Tests" targets={['groups.brackets', 'notes']}><Hint>With two or more groups, the tests that compare them are chosen here.</Hint></Section>;
  }
  return (
    <Section title="Tests" targets={['groups.brackets', 'notes']}>
      <SelectField label="Test" value={test} options={options} onChange={(next) => set({ test: next })} />
      {test !== 'none' && (
        <>
          {clustered && (
            <SelectField label="Compare" value={spec.within} onChange={(within) => set({ within })} options={[
              { value: 'subgroups', label: `${plainText(result.factors.subgroups)} within each ${lower(plainText(result.factors.groups))}` },
              { value: 'groups', label: `${plainText(result.factors.groups)} within each ${lower(plainText(result.factors.subgroups))}` }
            ]} />
          )}
          {several && (
            <ChoiceField label="Pairs" value={spec.compare} onChange={(compare) => set({ compare })}
              options={[{ value: 'all', label: 'All' }, { value: 'control', label: 'With a control' }, { value: 'chosen', label: 'Chosen' }]} />
          )}
          {several && spec.compare === 'control' && factor.length > 0 && (
            <SelectField label="Control" value={factor.find((g) => g.name === spec.control)?.name ?? factor[0]!.name}
              options={factor.map((g) => ({ value: g.name, label: plainText(g.label) }))} onChange={(control) => set({ control })} />
          )}
          {several && spec.compare === 'chosen' && <Pairs spec={spec} set={set} result={result} groups={groups} subgroups={subgroups} />}
          {adjusts.length > 0 && (
            <SelectField label="Several tests" value={adjusts.some((o) => o.value === spec.adjust) ? spec.adjust : 'auto'} options={adjusts} onChange={(adjust) => set({ adjust })}
              help="The more comparisons, the more chance findings; this corrects for it." />
          )}
          {analysis.overall?.id === 'twoWay' && (
            <ChoiceField label="Sums of squares" value={spec.sumOfSquares} onChange={(sumOfSquares) => set({ sumOfSquares })}
              options={[{ value: 3, label: 'Type III' }, { value: 2, label: 'Type II' }]} help="They differ only when group sizes do. SPSS uses type III." />
          )}
          {sphericity && (
            <SelectField label="Correction" value={spec.sphericity} onChange={(next) => set({ sphericity: next })} options={[
              { value: 'gg', label: 'Greenhouse–Geisser', note: 'For repeated measures that do not all vary alike. The usual choice.' },
              { value: 'hf', label: 'Huynh–Feldt', note: 'A little less strict.' }, { value: 'none', label: 'None', note: 'Assumes sphericity.' }
            ]} />
          )}
          {(analysis.overall || analysis.method) && (
            <Hint>
              Used: {[analysis.overall ? OVERALL_NAMES[analysis.overall.id] : '', analysis.comparisons.length ? plainText(methodName(analysis)) : ''].filter(Boolean).join(', then ')}
              {pairing.groups || pairing.subgroups ? (analysis.paired ? ' (same subjects)' : '') : ''}. The Results tab has every number.
            </Hint>
          )}
          {hint && <Hint>{hint}</Hint>}
          <SelectField label="Brackets" value={spec.brackets} onChange={(brackets) => set({ brackets })} options={[
            { value: 'auto', label: 'Automatic', note: 'All up to three comparisons, then the significant ones, then letters.' },
            { value: 'all', label: 'All comparisons' }, { value: 'significant', label: 'Only significant ones' },
            ...(spec.compare === 'all' && analysis.comparisons.length > 1
              ? [{ value: 'letters' as const, label: 'Letters', note: 'Groups that share no letter differ. Tidy with many groups.' }] : []),
            { value: 'none', label: 'None' }
          ]} />
          {spec.brackets !== 'none' && !lettered(analysis, spec) && (
            <SelectField label="Written as" value={spec.bracketLabel} onChange={(bracketLabel) => set({ bracketLabel })} options={[
              { value: 'p', label: 'P = 0.012' }, { value: 'value', label: '0.012' }, { value: 'stars', label: 'Stars', note: '* below 0.05, ** 0.01, *** 0.001, **** 0.0001.' }
            ]} />
          )}
          <SwitchField label="Name the test under the graph" checked={spec.showTest} onChange={(showTest) => set({ showTest })} />
        </>
      )}
      <ChoiceField label="Confidence level" value={spec.level} options={LEVELS} onChange={(level) => set({ level })} />
      <NumberField label="Decimals in results" auto="Automatic" min={0} max={6} value={spec.decimals} onChange={(decimals) => set({ decimals })} />
    </Section>
  );
}

interface Named { name: string; label: string }

/** The user's own list of comparisons. */
function Pairs({ spec, set, result, groups, subgroups }: Part & { groups: Named[]; subgroups: Named[] }) {
  const cells = groups.flatMap((g) => (result.clustered ? subgroups : [{ name: '', label: '' }]).map((s) => ({
    group: g.name, subgroup: s.name, label: [g.label, s.label].filter(Boolean).map(plainText).join(', ')
  })));
  const [first, setFirst] = useState(0);
  const [second, setSecond] = useState(1);
  const label = (c: { group: string; subgroup: string }) =>
    cells.find((x) => x.group === c.group && x.subgroup === (result.clustered ? c.subgroup : ''))?.label ?? [c.group, c.subgroup].filter(Boolean).join(', ');
  const [a, b] = [cells[first], cells[second]];
  const same = (x: { group: string; subgroup: string }, y?: { group: string; subgroup: string }) => x.group === y?.group && x.subgroup === y.subgroup;
  const known = spec.pairs.some((p) => (same(p.a, a) && same(p.b, b)) || (same(p.a, b) && same(p.b, a)));
  const options = cells.map((c, i) => ({ value: i, label: c.label }));
  return (
    <>
      <ul className="item-list">
        {spec.pairs.map((p, i) => (
          <li key={`${label(p.a)}|${label(p.b)}`} className="item-row">
            <span className="item-name">{label(p.a)} and {label(p.b)}</span>
            <IconButton label="Remove" icon={<X size={13} />} onClick={() => set({ pairs: spec.pairs.filter((_, j) => j !== i) })} />
          </li>
        ))}
      </ul>
      {!spec.pairs.length && <Hint>Choose two groups and add them to the list.</Hint>}
      <SelectField label="First" value={first} options={options} onChange={setFirst} />
      <SelectField label="Second" value={second} options={options} onChange={setSecond} />
      <Button disabled={!a || !b || first === second || known} onClick={() => {
        set({ pairs: [...spec.pairs, { a: { group: a!.group, subgroup: a!.subgroup }, b: { group: b!.group, subgroup: b!.subgroup } }] });
      }}>Add this pair</Button>
    </>
  );
}
