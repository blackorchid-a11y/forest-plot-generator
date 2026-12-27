import type { GalleryEntry } from '@core/chart/contract';
import type { RocSpec } from './spec';

// Example data. The patients are invented.

const numbers = (list: string): string[] => list.split(' ');

const TROPONIN_MI = '189 64.9 91.0 70.7 190 62.1 266 54.6 12.1 113 174 40.1 41.3 383 49.5 27.5 32.6 115 159 37.7 32.9 70.6 27.8 46.1 21.4 59.9 37.0 ' +
  '9.8 189 24.2 8.9 98.8 60.1 63.1 132 27.9 116 56.7 73.2 24.2 25.4 116 71.0 32.7 215 115 29.4 9.8 29.6 2.5 60.2 24.6 74.9 19.1 ' +
  '48.0 214 138 47.5';
const TROPONIN_NO = '22.5 3.7 5.4 11.9 30.4 31.0 12.8 44.0 6.6 12.9 6.8 13.0 6.7 6.3 32.7 13.7 6.5 5.5 44.0 7.8 17.0 4.5 8.3 13.2 6.7 22.2 15.7 13.1 ' +
  '27.1 2.7 34.7 6.5 10.9 3.1 32.2 13.1 6.2 12.2 6.6 13.5 11.6 5.1 6.4 24.4 7.2 2.5 50.7 10.5 26.6 20.3 10.1 17.0 4.9 5.7 6.4 41.9 ' +
  '72.1 5.1 3.6 11.3 10.2 22.4 5.8 10.1 24.0 8.1 5.5 4.4 7.4 16.0 41.8 7.5 21.0 13.9 14.4 26.6 13.0 3.5 3.9 23.6 21.5 31.3 40.1 4.6 ' +
  '16.4 5.4 14.2 6.3 33.4 38.1 2.0 9.1 2.1 2.0 13.4 3.7 7.5 12.8 10.6 24.3 12.3 18.2 16.2 13.6';

// C-reactive protein, procalcitonin and a clinical score of the same patients.
const SEPSIS = '53 0.09 6, 34 1.94 3, 57 0.73 4, 381 2.73 8, 31 2.13 6, 122 1.30 6, 45 6.20 8, 143 2.75 6, 103 4.39 5, 149 53.11 7, 338 4.69 6, ' +
  '315 2.14 8, 131 2.64 7, 35 8.79 5, 101 1.71 6, 168 1.20 9, 84 0.10 9, 53 2.21 4, 67 1.93 9, 88 9.19 7, 155 0.98 5, 638 12.00 8, ' +
  '110 0.20 8, 52 1.07 5, 48 3.57 5, 581 11.90 8, 32 0.98 6, 32 5.20 6, 104 1.21 2, 11 0.08 4, 310 1.51 7, 49 0.71 7, 24 0.17 8, ' +
  '101 8.88 7, 26 15.97 7, 136 2.69 9, 49 1.67 4, 182 4.84 7, 60 11.82 5, 83 4.16 6, 386 2.67 8, 64 2.93 4, 61 21.17 4, 48 1.84 6, ' +
  '106 1.19 2, 200 5.62 9, 74 23.74 8, 118 1.60 9, 107 8.45 10, 284 1.63 8, 117 1.59 4, 39 0.42 7, 93 1.16 8, 115 1.53 9, ' +
  '1155 2.70 7, 384 29.04 8, 337 22.54 5, 194 1.19 4, 477 2.05 4, 31 7.42 4, 119 5.45 8, 378 18.55 6, 43 5.52 7, 70 1.74 3, ' +
  '339 19.70 7, 144 19.71 7, 116 1.23 8, 371 6.67 9, 128 6.77 6, 132 4.16 8, 158 6.86 4, 30 1.95 5';
const NO_SEPSIS = '79 0.27 4, 44 0.64 1, 90 0.18 2, 128 0.09 6, 13 0.21 6, 22 1.09 1, 18 0.19 5, 42 0.41 4, 22 0.06 5, 19 0.10 2, 10 0.84 2, ' +
  '61 0.37 4, 357 0.65 9, 53 0.13 4, 40 0.63 4, 50 0.34 5, 86 2.06 5, 150 4.73 5, 2 0.10 3, 27 3.33 1, 121 12.66 4, 36 0.18 4, ' +
  '8 1.00 1, 43 0.52 8, 36 0.48 5, 34 1.88 3, 46 0.53 7, 27 0.07 5, 58 0.03 1, 22 0.28 2, 6 0.46 3, 53 1.50 5, 29 0.14 5, 30 0.28 5, ' +
  '12 0.10 6, 48 0.21 1, 20 0.50 5, 58 0.05 5, 98 0.20 6, 666 2.20 5, 16 0.03 2, 52 0.17 6, 21 0.21 3, 153 0.15 0, 749 0.18 7, ' +
  '117 0.61 6, 80 0.37 2, 24 0.48 2, 23 1.30 3, 55 0.67 6, 31 0.44 4, 11 1.15 2, 23 0.51 5, 29 0.12 3, 58 0.41 6, 24 0.95 5, ' +
  '84 0.32 4, 31 0.13 3, 45 0.52 4, 22 0.12 5, 42 0.41 5, 34 0.05 4, 53 0.77 10, 225 0.26 5, 217 0.87 4, 56 0.84 6, 77 0.60 9, ' +
  '10 0.36 5, 46 0.29 4, 22 0.06 6, 30 5.13 7, 97 0.23 6, 30 1.59 4, 25 0.28 7, 49 1.39 7, 363 0.31 5, 5 0.31 1, 23 0.08 8, ' +
  '43 0.88 4, 47 0.24 6, 58 2.16 5, 25 0.27 5, 36 0.83 2, 75 0.12 5, 20 0.33 0, 65 0.29 6, 128 0.40 5, 39 0.16 7, 70 0.17 5, ' +
  '25 0.23 3, 42 0.19 2, 93 15.88 7, 52 0.31 2, 26 0.18 3, 10 0.27 5, 12 0.58 0, 59 0.31 1, 15 0.05 4, 24 0.84 5, 35 3.18 7, ' +
  '20 0.34 3, 22 0.06 5, 116 0.21 8, 11 0.07 1, 13 0.13 1, 23 0.02 3, 14 0.02 0, 38 2.98 7, 31 0.22 5, 138 2.24 7, 43 2.83 5, ' +
  '53 0.27 6, 119 0.39 5, 24 0.14 7, 59 0.05 1, 182 0.20 1, 8 0.17 6, 120 0.76 5, 8 0.18 4, 41 0.71 3, 84 0.17 9, 184 0.21 3, ' +
  '13 0.26 6, 48 1.32 6, 131 0.95 5, 22 0.32 5, 211 1.21 7, 74 1.35 3';

const patients = (list: string, outcome: string): string[][] => list.split(', ').map((row) => [outcome, ...numbers(row)]);

export const rocGallery: GalleryEntry<RocSpec>[] = [
  {
    id: 'roc-curve',
    name: 'ROC curve',
    blurb: 'How well a test or score tells patients with a disease from those without.',
    keywords: 'roc receiver operating characteristic auc area under the curve sensitivity specificity cut-off cutoff threshold youden diagnostic accuracy test biomarker likelihood ratio predictive value c statistic',
    sample: {
      spec: { cutoff: 'youden', cutoffLabel: 'words', band: true },
      columns: [{ role: 'outcome', name: 'Myocardial infarction' }, { role: 'value', name: 'Troponin (ng/L)' }],
      rows: [...numbers(TROPONIN_MI).map((v) => ['yes', v]), ...numbers(TROPONIN_NO).map((v) => ['no', v])]
    }
  },
  {
    id: 'roc-compare',
    name: 'Compare ROC curves',
    blurb: 'Several tests or models in the same patients, compared with DeLong’s test.',
    keywords: 'roc curves comparison delong auc difference paired models markers biomarkers prediction model machine learning discrimination c statistic partial auc',
    sample: {
      spec: { comparison: 'overall' },
      wording: { groups: { order: ['Procalcitonin (µg/L)', 'CRP (mg/L)', 'Clinical score'], styles: {
        'Procalcitonin (µg/L)': { label: 'Procalcitonin', color: null, hidden: false }, 'CRP (mg/L)': { label: 'C-reactive protein', color: null, hidden: false }
      } } },
      columns: [
        { role: 'outcome', name: 'Sepsis' }, { role: 'value', name: 'CRP (mg/L)' }, { role: 'value', name: 'Procalcitonin (µg/L)' }, { role: 'value', name: 'Clinical score' }
      ],
      rows: [...patients(SEPSIS, 'yes'), ...patients(NO_SEPSIS, 'no')]
    }
  }
];
