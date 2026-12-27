import type { GalleryEntry } from '@core/chart/contract';
import type { CategoriesSpec } from './spec';

// Example data. The trials, patients and answers are invented.

const REASONS = [
  ['Chest pain', 21], ['Shortness of breath', 17], ['Abdominal pain', 14], ['Fall or injury', 12], ['Infection or fever', 9], ['Stroke or weakness', 6], ['Other', 5]
] as const;

/** One row per patient, in a mixed order as in a real list. */
const admissions = (): string[][] => {
  const all = REASONS.flatMap(([reason, n]) => Array.from({ length: n }, () => reason as string));
  return all.map((_, i) => [`P${String(i + 1).padStart(3, '0')}`, all[(i * 37 + 11) % all.length]!]);
};

export const categoriesGallery: GalleryEntry<CategoriesSpec>[] = [
  {
    id: 'categories',
    name: 'Percentages by group',
    blurb: 'Events and totals as bars side by side, with intervals and P values.',
    keywords: 'bar chart grouped bars percentages proportions response rate events chi square fisher confidence interval clustered column compare',
    sample: {
      spec: { input: 'events', display: 'grouped', direction: 'vertical', showP: 'overall' },
      columns: [{ role: 'label', name: 'Outcome' }, { role: 'group', name: 'Group' }, { role: 'events', name: 'With event' }, { role: 'n', name: 'Total' }],
      rows: [
        ['Clinical response', 'Placebo', 41, 124], ['Clinical response', '15 mg', 66, 121], ['Clinical response', '30 mg', 83, 126],
        ['Remission', 'Placebo', 15, 124], ['Remission', '15 mg', 29, 121], ['Remission', '30 mg', 42, 126],
        ['Mucosal healing', 'Placebo', 22, 124], ['Mucosal healing', '15 mg', 33, 121], ['Mucosal healing', '30 mg', 47, 126]
      ]
    }
  },
  {
    id: 'categories-stacked',
    name: 'Stacked percentages',
    blurb: 'How an ordered outcome is spread in each group, as in a stroke trial.',
    keywords: 'stacked bar chart 100% percent modified rankin scale grotta bars shift ordinal outcome distribution grades horizontal',
    sample: {
      spec: { input: 'table', display: 'full', direction: 'horizontal', shades: 'ordered', test: 'ordered', connect: true, barWidth: 0.62 },
      wording: { categoryTitle: 'Modified Rankin scale' },
      columns: [{ role: 'label', name: 'Rankin score' }, { role: 'count', name: 'Thrombectomy', blank: 'Group' }, { role: 'count', name: 'Medical treatment', blank: 'Group' }],
      rows: [['0', 21, 9], ['1', 32, 17], ['2', 35, 24], ['3', 29, 31], ['4', 22, 36], ['5', 9, 17], ['6', 17, 28]]
    }
  },
  {
    id: 'categories-counts',
    name: 'Counts by category',
    blurb: 'How many patients fall in each category, counted from a list.',
    keywords: 'bar chart counts frequency horizontal bars number of patients reasons diagnoses histogram of categories',
    sample: {
      spec: { input: 'raw', display: 'grouped', measure: 'count', direction: 'horizontal', sort: 'size', values: 'both' },
      columns: [{ role: 'id', name: 'Patient' }, { role: 'category', name: 'Reason for admission' }],
      rows: admissions()
    }
  },
  {
    id: 'categories-events',
    name: 'Adverse events',
    blurb: 'Two groups, one line per event, with the risk ratio and P beside it.',
    keywords: 'adverse events safety horizontal bars risk ratio side effects incidence two arms table',
    sample: {
      spec: { input: 'events', display: 'grouped', direction: 'horizontal', effect: 'riskRatio', interval: 'none', values: 'both', sort: 'size' },
      columns: [{ role: 'label', name: 'Event' }, { role: 'group', name: 'Group' }, { role: 'events', name: 'With event' }, { role: 'n', name: 'Total' }],
      rows: [
        ['Nausea', 'Placebo', 31, 208], ['Nausea', 'Active', 62, 211], ['Headache', 'Placebo', 38, 208], ['Headache', 'Active', 41, 211],
        ['Diarrhoea', 'Placebo', 19, 208], ['Diarrhoea', 'Active', 35, 211], ['Upper respiratory tract infection', 'Placebo', 27, 208], ['Upper respiratory tract infection', 'Active', 24, 211],
        ['Raised liver enzymes', 'Placebo', 4, 208], ['Raised liver enzymes', 'Active', 13, 211], ['Stopped treatment because of an event', 'Placebo', 7, 208], ['Stopped treatment because of an event', 'Active', 16, 211]
      ]
    }
  },
  {
    id: 'categories-survey',
    name: 'Survey answers',
    blurb: 'Answers from disagree to agree, centred on the neutral one.',
    keywords: 'likert scale survey questionnaire diverging stacked bars agree disagree satisfaction opinion',
    sample: {
      spec: { input: 'table', transposed: true, display: 'diverging', direction: 'horizontal', shades: 'diverging', test: 'none', showN: false },
      wording: { valueAxis: { title: 'Answers (%)', scale: 'linear', min: null, max: null, ticks: [], grid: false } },
      columns: [
        { role: 'label', name: 'Statement', blank: 'Statement' }, { role: 'count', name: 'Strongly disagree', blank: 'Answer' }, { role: 'count', name: 'Disagree', blank: 'Answer' }, { role: 'count', name: 'Neutral', blank: 'Answer' },
        { role: 'count', name: 'Agree', blank: 'Answer' }, { role: 'count', name: 'Strongly agree', blank: 'Answer' }
      ],
      rows: [
        ['The information before surgery was clear', 4, 9, 18, 52, 37], ['I knew whom to call after discharge', 11, 21, 25, 41, 22],
        ['My pain was controlled well', 7, 16, 21, 49, 27], ['I would choose this hospital again', 3, 6, 23, 46, 42]
      ]
    }
  }
];
