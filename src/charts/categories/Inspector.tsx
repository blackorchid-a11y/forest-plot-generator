import type { InspectorProps } from '@charts/inspector';
import { type SeriesSettings, seriesStyle } from '@core/chart/series';
import { TEXT_PLACE_OPTIONS } from '@core/chart/statText';
import { LEGEND_POSITIONS } from '@core/legend';
import { seriesColor } from '@core/style';
import { AxisFields, ChoiceField, ColorField, Hint, Section, SelectField, SeriesList, SliderField, SwitchField, TextField } from '@ui/index';
import type { CategoriesResult } from './compute';
import { effectPlacement, placementOf } from './layout';
import type { CategoriesSpec } from './spec';
import { testName, valueTitle } from './text';

const INPUT_OPTIONS = [
  { value: 'raw', label: 'One row per patient', note: 'The category of each patient, and their group.' },
  { value: 'counts', label: 'Counts in rows', note: 'Category, group and number of patients.' },
  { value: 'table', label: 'A table of counts', note: 'Categories in rows and groups in columns.' },
  { value: 'events', label: 'Events and totals', note: 'Outcomes that one patient can have several of, such as adverse events.' }
] as const;

const DISPLAY_OPTIONS = [
  { value: 'grouped', label: 'Side by side' },
  { value: 'stacked', label: 'Stacked' },
  { value: 'full', label: 'Stacked to 100%', note: 'Compares how patients are spread in groups of different sizes.' },
  { value: 'diverging', label: 'Stacked from the middle', note: 'For answers from “disagree” to “agree”.' }
] as const;

const MEASURE_OPTIONS = {
  percent: { value: 'percent', label: 'Percentage of the group' },
  count: { value: 'count', label: 'Number of patients' },
  category: { value: 'category', label: 'Percentage of the category' },
  total: { value: 'total', label: 'Percentage of all patients' }
} as const;

const SORT_OPTIONS = [
  { value: 'data', label: 'As in the list below' }, { value: 'size', label: 'Most frequent first' }, { value: 'name', label: 'Alphabetical' }
] as const;

const VALUE_OPTIONS = [
  { value: 'auto', label: 'Where they fit' }, { value: 'none', label: 'None' }, { value: 'n', label: 'n' }, { value: 'percent', label: '%' }, { value: 'both', label: 'n (%)' }, { value: 'fraction', label: 'n/N' }
] as const;

type Set = InspectorProps<CategoriesSpec, CategoriesResult>['set'];
type Props = { spec: CategoriesSpec; set: Set; result: CategoriesResult };

export function CategoriesInspector({ spec, set, result, style }: InspectorProps<CategoriesSpec, CategoriesResult>) {
  const { exclusive, display, alongGroups } = result;
  const grouped = result.allGroups.length > 1;
  const several = result.allCategories.length > 1;
  const measures = !exclusive ? ['percent', 'count'] as const
    : display === 'stacked' && !alongGroups ? ['count', 'category', 'total'] as const
      : display === 'stacked' ? ['count', 'total'] as const
        : grouped ? ['percent', 'count', 'category', 'total'] as const : ['percent', 'count'] as const;
  // Moving a name by hand means that the list decides about the order.
  const setCategories = (categories: SeriesSettings) => set({ categories, ...(categories.order === spec.categories.order ? {} : { sort: 'data' as const }) });
  const oneSeries = (alongGroups ? result.categories : result.groups).length < 2 && !(alongGroups && grouped);
  const colouredCategories = alongGroups && (result.categories.length > 1 || !grouped);
  // A title stands along the axis or in the legend, if there is one.
  const titled = (of: 'categories' | 'groups') => (of === 'groups') === alongGroups || (spec.legend !== 'none' && result[of].length > 1);
  const valuesOnBars = display === 'grouped' ? (spec.direction === 'vertical' ? 'above' : 'beside') : 'inside';

  return (
    <>
      <Section title="Data">
        <SelectField label="I have" value={spec.input} options={INPUT_OPTIONS} onChange={(input) => set({ input })} />
        {spec.input === 'table' && <SwitchField label="Same patients twice" checked={spec.paired} onChange={(paired) => set({ paired })} help={spec.paired ? 'Rows hold the first result and columns the second, with the same names.' : undefined} />}
        {spec.input === 'table' && !spec.paired && (
          <ChoiceField label="Columns are" value={spec.transposed ? 'categories' : 'groups'} onChange={(v) => set({ transposed: v === 'categories' })}
            options={[{ value: 'groups', label: 'Groups' }, { value: 'categories', label: 'Categories' }]} />
        )}
      </Section>

      <Section title="Bars" targets={['bars']}>
        {exclusive && <SelectField label="Show" value={spec.display} options={DISPLAY_OPTIONS} onChange={(next) => set({ display: next })} />}
        {(display === 'grouped' || display === 'stacked') && <SelectField label="Length" value={result.measure} options={measures.map((m) => MEASURE_OPTIONS[m])} onChange={(measure) => set({ measure })} />}
        <ChoiceField label="Direction" value={spec.direction} onChange={(direction) => set({ direction })} options={[{ value: 'vertical', label: 'Upright' }, { value: 'horizontal', label: 'Sideways' }]} />
        {grouped && several && display !== 'diverging' && (
          <ChoiceField label="Along the axis" value={alongGroups ? 'groups' : 'categories'} onChange={(along) => set({ along })}
            options={[{ value: 'categories', label: exclusive ? 'Categories' : 'Outcomes' }, { value: 'groups', label: 'Groups' }]} />
        )}
        {display === 'grouped' && result.measure !== 'count' && (
          <SelectField label="Interval" value={spec.interval} onChange={(interval) => set({ interval })}
            options={[{ value: 'none', label: 'None' }, { value: 'wilson', label: 'Wilson', note: 'The usual choice for a percentage.' }, { value: 'exact', label: 'Exact', note: 'Clopper–Pearson; somewhat wider.' }]} />
        )}
        {result.cells.some((row) => row.some((c) => c.interval)) && display === 'grouped' && <Confidence spec={spec} set={set} />}
        <SelectField label={`Numbers ${valuesOnBars} the bars`} value={spec.values} options={VALUE_OPTIONS} onChange={(values) => set({ values })} />
        {spec.values !== 'none' && spec.values !== 'n' && spec.values !== 'fraction' && !(spec.values === 'auto' && result.measure === 'count') && (
          <ChoiceField label="Decimals of %" value={spec.valueDecimals} onChange={(valueDecimals) => set({ valueDecimals })} options={[{ value: 0, label: '0' }, { value: 1, label: '1' }, { value: 2, label: '2' }]} />
        )}
        {display !== 'grouped' && (alongGroups ? result.groups : result.categories).length > 1 && <SwitchField label="Join the parts with lines" checked={spec.connect} onChange={(connect) => set({ connect })} />}
        <SliderField label="Bar width" min={0.2} max={1} step={0.02} value={spec.barWidth} format={(v) => `${Math.round(v * 100)}%`} onChange={(barWidth) => set({ barWidth })} />
        {oneSeries && !colouredCategories && <ColorField label="Colour" value={spec.color} automatic={seriesColor(style, 0)} onChange={(color) => set({ color })} />}
      </Section>

      {result.groups.length > 1 && <Comparison spec={spec} set={set} result={result} />}

      <Section title={exclusive ? 'Categories' : 'Outcomes'} targets={['category']}>
        {titled('categories') && <TextField label="Title" value={spec.categoryTitle} placeholder="None" onChange={(categoryTitle) => set({ categoryTitle })} stacked />}
        <SelectField label="Order" value={spec.sort} options={SORT_OPTIONS} onChange={(sort) => set({ sort })} />
        {colouredCategories && several && (
          <SelectField label="Colours" value={spec.shades} onChange={(shades) => set({ shades })}
            options={[{ value: 'distinct', label: 'Different colours' }, { value: 'ordered', label: 'Shades of one colour', note: 'For ordered categories, such as grades.' }, { value: 'diverging', label: 'Two colours from the middle', note: 'For answers from “disagree” to “agree”.' }]} />
        )}
        {colouredCategories && spec.shades !== 'distinct' && (
          <>
            <ColorField label="Main colour" value={spec.color} automatic={seriesColor(style, 0)} onChange={(color) => set({ color })} />
            <SwitchField label="The other way round" checked={spec.reverseShades} onChange={(reverseShades) => set({ reverseShades })} />
          </>
        )}
        {several && <SeriesList names={result.allCategories} value={spec.categories} style={style} onChange={setCategories} colors={colouredCategories && spec.shades === 'distinct'} />}
        {several && <Hint>{exclusive ? 'Hidden categories still count in the percentages and the test.' : 'Hidden outcomes are left out altogether.'}</Hint>}
      </Section>
      {grouped && (
        <Section title="Groups" targets={['series']}>
          {titled('groups') && <TextField label="Title" value={spec.groupTitle} placeholder="None" onChange={(groupTitle) => set({ groupTitle })} stacked />}
          <SeriesList names={result.allGroups} value={spec.groups} style={style} onChange={(groups) => set({ groups })} colors={!alongGroups || result.categories.length < 2} />
          <SwitchField label="Number of patients" checked={spec.showN} onChange={(showN) => set({ showN })} />
          <Hint>Hidden groups are left out of the comparison as well.</Hint>
        </Section>
      )}

      <Section title="Axis and legend" targets={['axis.value', 'legend']}>
        <AxisFields value={spec.valueAxis} onChange={(valueAxis) => set({ valueAxis })} automaticTitle={valueTitle(result)} allowLog={false} fromZero />
        {(alongGroups ? result.categories : result.groups).length > 1 && <SelectField label="Legend" value={spec.legend} options={LEGEND_POSITIONS} onChange={(legend) => set({ legend })} />}
        <SwitchField label="Box around the graph" checked={spec.boxed} onChange={(boxed) => set({ boxed })} />
      </Section>
    </>
  );
}

const Confidence = ({ spec, set }: Pick<Props, 'spec' | 'set'>) => (
  <ChoiceField label="Confidence level" value={spec.level} onChange={(level) => set({ level })} options={[{ value: 0.9, label: '90%' }, { value: 0.95, label: '95%' }, { value: 0.99, label: '99%' }]} />
);

const TEST_NOTES: Partial<Record<CategoriesSpec['test'], string>> = {
  chi: 'Pearson’s test without continuity correction.', yates: 'More cautious; for 2×2 tables.', fisher: 'For small numbers.', trend: 'For groups with an order, such as doses.',
  ordered: 'For categories with an order, such as grades.', linear: 'For categories and groups that both have an order.', cmh: 'Adjusted for the stratum.', mcnemarExact: 'For fewer than about 25 patients who changed.'
};

function Comparison({ spec, set, result }: Props) {
  const { possible, tests, exclusive, display } = result;
  const chosen = tests.find((t) => t.outcome);
  const none = !chosen && spec.test === 'none';
  const placement = placementOf(result, spec);
  const single = result.exclusive || result.alongGroups;
  // Brackets between groups need the groups along the axis, or bars of the groups side by side.
  const canPair = !single || (result.alongGroups && tests.length === 1);
  const options = [
    { value: 'auto' as const, label: 'Automatic', note: chosen && spec.test === 'auto' ? `Now: ${tests.length > 1 ? 'χ² or Fisher’s exact test, by outcome' : testName(chosen.outcome!.kind, chosen.members.length)}.` : undefined },
    ...possible.map((value) => ({ value, label: testName(value, result.groups.length), note: TEST_NOTES[value] })), { value: 'none' as const, label: 'None' }
  ];
  const effects = result.effects.length > 0;
  return (
    <Section title="Comparison" targets={['stats']}>
      <SelectField label="Test" value={(possible as readonly string[]).includes(spec.test) || spec.test === 'none' ? spec.test : 'auto'} options={options} onChange={(test) => set({ test })} />
      {!none && (
        <SelectField label="P values" value={spec.showP === 'pairs' && !canPair ? 'overall' : spec.showP} onChange={(showP) => set({ showP })}
          options={[
            { value: 'none', label: 'Only in the results' }, { value: 'overall', label: tests.length > 1 ? 'For each outcome' : 'In the graph' },
            ...(canPair ? [{ value: 'pairs' as const, label: 'Between groups', note: 'With brackets; adjusted by Holm’s method for three groups or more.' }] : [])
          ]} />
      )}
      {placement === 'line' && <SwitchField label="Show the statistic" checked={spec.showStatistic} onChange={(showStatistic) => set({ showStatistic })} />}
      {placement === 'brackets' && <SwitchField label="Only if P < 0.05" checked={spec.significantOnly} onChange={(significantOnly) => set({ significantOnly })} />}
      {(placement === 'brackets' || placement === 'columns') && <SwitchField label="Stars instead of P" checked={spec.stars} onChange={(stars) => set({ stars })} help={spec.stars ? 'Many journals ask for the exact P value.' : undefined} />}
      {!exclusive && tests.length > 1 && !none && <SwitchField label="Adjust for the number of outcomes" checked={spec.adjust} onChange={(adjust) => set({ adjust })} />}
      {effectPlacement(result, spec) !== 'none' && (
        <SelectField label="Also show" value={spec.effect} onChange={(effect) => set({ effect })}
          options={[{ value: 'none', label: 'Nothing' }, { value: 'difference', label: 'Risk difference' }, { value: 'riskRatio', label: 'Risk ratio' }, { value: 'oddsRatio', label: 'Odds ratio' }]} />
      )}
      {exclusive && result.event !== null && result.groups.length > 1 && (
        <SelectField label="Event" value={result.event} options={result.allCategories.map((value) => ({ value, label: seriesStyle(spec.categories, value).label || value }))} onChange={(event) => set({ event })} />
      )}
      {effects && (
        <SelectField label="Compared with" value={result.effects[0]!.reference} options={result.groups.map((value) => ({ value, label: seriesStyle(spec.groups, value).label || value }))} onChange={(reference) => set({ reference })} />
      )}
      {effects && (display !== 'grouped' || spec.interval === 'none' || result.measure === 'count') && <Confidence spec={spec} set={set} />}
      {(placement === 'line' || (spec.effect !== 'none' && effectPlacement(result, spec) === 'line')) && <SelectField label="Place" value={spec.textPlace} options={TEXT_PLACE_OPTIONS} onChange={(textPlace) => set({ textPlace })} />}
    </Section>
  );
}
