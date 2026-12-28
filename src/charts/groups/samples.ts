import type { GalleryEntry } from '@core/chart/contract';
import type { GroupsSpec } from './spec';

// Example data. The studies and patients are invented.

const long = (groups: [string, number[]][]): (string | number)[][] => groups.flatMap(([name, values]) => values.map((v) => [name, v]));

export const groupsGallery: GalleryEntry<GroupsSpec>[] = [
  {
    id: 'groups-bar',
    name: 'Bar chart of means',
    blurb: 'Compare the mean of two or more groups, with every value on top if you like.',
    keywords: 'bar graph column chart mean sd sem error bars anova t test tukey dunnett groups compare significance stars treatment',
    sample: {
      spec: { display: 'bar', points: true },
      wording: { y: { title: 'Grip strength at 12 weeks (kg)', scale: 'linear', min: null, max: null, ticks: [], grid: false } },
      columns: [{ role: 'group', name: 'Group' }, { role: 'value', name: 'Grip strength' }],
      rows: long([
        ['Placebo', [19.4, 26.1, 28.7, 22.3, 18.9, 24.8, 26.6, 29.8, 19.5, 20.2, 27.7, 24.4, 31.2, 27.9, 23.7, 22.6]],
        ['Drug 10 mg', [35.1, 27.3, 24.4, 22.8, 29.5, 29.9, 26.8, 28.8, 30.6, 32.9, 34.2, 30.1, 19.6, 33.4, 21.3, 28.2]],
        ['Drug 20 mg', [25.9, 33.2, 29.4, 34.6, 42.8, 33.1, 37.7, 26.8, 31.9, 36.7, 32.8, 35.2, 33.7, 28.3, 36.1, 29.2]]
      ])
    }
  },
  {
    id: 'groups-summary',
    name: 'Bar chart from mean and SD',
    blurb: 'When you only have the mean, SD or SEM, and number in each group.',
    keywords: 'summary statistics mean sd sem n published bar graph grouped clustered two factors two-way anova error bars subgroup',
    sample: {
      spec: { input: 'summary', display: 'bar', errors: 'up' },
      wording: { y: { title: 'Fall in systolic blood pressure (mmHg)', scale: 'linear', min: null, max: null, ticks: [], grid: false } },
      columns: [
        { role: 'group', name: 'Treatment' }, { role: 'subgroup', name: 'Sex' }, { role: 'mean', name: 'Mean' }, { role: 'sd', name: 'SD' }, { role: 'n', name: 'N' }
      ],
      rows: [
        ['Placebo', 'Women', 3.1, 6.8, 42], ['Placebo', 'Men', 2.4, 7.1, 45],
        ['Low dose', 'Women', 9.8, 7.4, 44], ['Low dose', 'Men', 6.1, 7.0, 43],
        ['High dose', 'Women', 15.9, 7.9, 41], ['High dose', 'Men', 11.2, 7.6, 46]
      ]
    }
  },
  {
    id: 'groups-box',
    name: 'Box plot',
    blurb: 'Median, quartiles and range of each group; a good choice for skewed data.',
    keywords: 'boxplot box and whisker median quartile iqr outlier kruskal wallis mann whitney distribution tukey whiskers',
    sample: {
      spec: { display: 'box' },
      wording: {
        x: { title: 'Stage of chronic kidney disease', scale: 'linear', min: null, max: null, ticks: [], grid: false },
        y: { title: 'Left ventricular mass index (g/m²)', scale: 'linear', min: null, max: null, ticks: [], grid: false }
      },
      columns: [{ role: 'group', name: 'CKD stage' }, { role: 'value', name: 'LV mass index' }],
      rows: long([
        ['G1–G2', [112, 79, 96, 86, 99, 78, 100, 84, 104, 95, 88, 75, 97, 93, 109, 81, 94, 93, 90, 89, 89, 78, 72, 80]],
        ['G3', [104, 119, 111, 149, 107, 106, 98, 107, 113, 90, 84, 116, 99, 111, 109, 77, 114, 113, 98, 107, 97, 81, 93, 101]],
        ['G4', [128, 121, 109, 132, 94, 122, 128, 103, 86, 92, 112, 118, 136, 90, 108, 120, 105, 65, 123, 150, 126, 91, 101, 112]],
        ['G5', [173, 134, 123, 154, 119, 160, 107, 111, 136, 151, 135, 127, 83, 106, 108, 110, 133, 114, 138, 123, 114, 123, 130, 139]]
      ])
    }
  },
  {
    id: 'groups-violin',
    name: 'Violin plot',
    blurb: 'The whole distribution of each group, for larger samples.',
    keywords: 'violinplot kernel density distribution shape median quartiles groups sina raincloud',
    sample: {
      spec: { display: 'violin' },
      wording: { y: { title: 'Fatigue score (0–52)', scale: 'linear', min: null, max: null, ticks: [], grid: false } },
      columns: [{ role: 'group', name: 'Sleep' }, { role: 'value', name: 'Fatigue score' }],
      rows: long([
        ['Good sleep', [18, 20, 13, 31, 30, 20, 18, 14, 22, 22, 34, 22, 16, 8, 29, 22, 11, 22, 11, 42, 28, 24, 20, 8, 20, 12, 25, 8, 16, 28, 31,
          14, 12, 26, 26, 15, 17, 17, 14, 17, 29, 25, 33, 20, 20, 15, 20, 13]],
        ['Mild insomnia', [14, 31, 36, 32, 35, 28, 21, 27, 23, 18, 14, 16, 26, 27, 23, 36, 27, 30, 35, 20, 12, 31, 21, 35, 28, 33, 31, 11, 31,
          21, 21, 23, 31, 32, 33, 14, 22, 9, 25, 30, 21, 28, 28, 33, 20, 20, 21, 38]],
        ['Severe insomnia', [44, 34, 37, 36, 37, 33, 32, 25, 30, 48, 39, 36, 33, 36, 38, 30, 37, 37, 29, 29, 27, 26, 42, 16, 33, 30, 30, 36, 44,
          36, 34, 30, 34, 42, 32, 26, 25, 26, 24, 44, 38, 33, 47, 30, 41, 41, 23, 23]]
      ])
    }
  },
  {
    id: 'groups-dots',
    name: 'Dot plot of individual values',
    blurb: 'Every patient as a dot, with the mean or median. Best for small groups.',
    keywords: 'scatter dot plot strip plot beeswarm swarm jitter individual values points biomarker log axis geometric mean column scatter',
    sample: {
      spec: { display: 'dots', centre: 'meanCi', compare: 'control' },
      wording: { y: { title: 'Interleukin-6 (pg/mL)', scale: 'log', min: null, max: null, ticks: [], grid: false } },
      columns: [{ role: 'group', name: 'Group' }, { role: 'value', name: 'IL-6' }],
      rows: long([
        ['Healthy', [1.2, 3.1, 3.8, 1, 3.3, 1.6, 1.5, 1.4, 1.6, 0.7, 1.1, 1, 2.5, 5.8, 8.1, 1.6, 0.8, 1.5, 1.2, 5.4, 2.6, 1.3]],
        ['Stable disease', [8.4, 6.5, 1.6, 3.3, 3.9, 4.7, 5, 3.7, 5.2, 3.2, 2.6, 12.2, 5.8, 6.1, 1.7, 4.1, 7.8, 2, 9.3, 3.6, 6, 4.2, 5.3, 10]],
        ['Flare', [12.6, 54.3, 9.5, 8.5, 28.8, 7.7, 12.9, 33.3, 41.7, 4.6, 24.7, 68.8, 41.3, 14.2, 10.9, 13.6, 7.2, 14, 14.8, 15.3, 40.9, 14.3, 5.8]]
      ])
    }
  },
  {
    id: 'groups-paired',
    name: 'Before and after (paired)',
    blurb: 'The same patients measured twice or more, joined by lines.',
    keywords: 'paired data before after pre post matched pairs repeated measures paired t test wilcoxon signed rank slope graph crossover friedman',
    sample: {
      spec: { input: 'wide', display: 'lines', centre: 'meanCi' },
      wording: { y: { title: 'HbA~1c~ (%)', scale: 'linear', min: null, max: null, ticks: [], grid: false } },
      columns: [{ role: 'id', name: 'Patient' }, { role: 'value', name: 'Before', blank: 'Time' }, { role: 'value', name: 'After 6 months', blank: 'Time' }],
      rows: [
        ['P01', 9.5, 9.3], ['P02', 8.2, 7.3], ['P03', 8.3, 8.0], ['P04', 8.4, 6.0], ['P05', 8.1, 7.2], ['P06', 9.6, 8.2], ['P07', 9.3, 7.8],
        ['P08', 6.8, 6.9], ['P09', 8.7, 7.4], ['P10', 9.8, 8.5], ['P11', 8.4, 7.4], ['P12', 8.4, 7.3], ['P13', 9.2, 8.5], ['P14', 7.9, 7.5],
        ['P15', 9.6, 7.8], ['P16', 9.5, 8.0], ['P17', 9.3, 8.4], ['P18', 7.4, 7.7]
      ]
    }
  }
];
