import type { GalleryEntry } from '@core/chart/contract';
import type { ScatterSpec } from './spec';

// Example data. The patients, hospitals and measurements are invented.

/** "8.1 7.2; 6.4 6.0" as rows; a third part may hold spaces. */
const rowsOf = (text: string): string[][] => text.split('; ').map((row) => {
  const [x, y, ...rest] = row.split(' ');
  return [x!, y!, ...(rest.length ? [rest.join(' ')] : [])];
});

export const scatterGallery: GalleryEntry<ScatterSpec>[] = [
  {
    id: 'scatter',
    name: 'Scatter plot with regression line',
    blurb: 'How two measurements go together, with correlation and a fitted line.',
    keywords: 'scatter plot correlation pearson spearman linear regression line confidence band r squared xy association loess',
    sample: {
      spec: { correlation: 'pearson', fit: 'linear', perGroup: false },
      wording: { x: axis('Fasting glucose (mmol/L)'), y: axis('HbA~1c~ (%)') },
      columns: [{ role: 'x', name: 'Fasting glucose' }, { role: 'y', name: 'HbA1c' }],
      rows: rowsOf(
        '8.3 7.5; 7.1 6.8; 10.3 8.5; 11.8 8.5; 8.4 6.8; 6.4 6.1; 8.7 7.7; 9.4 9.2; 10.2 7.2; 8.7 7.0; 7.0 7.4; 7.7 5.7; 8.9 7.4; 5.5 5.2; 6.8 6.4; ' +
        '7.2 6.7; 12.4 8.9; 6.3 6.0; 10.7 8.0; 11.5 8.1; 5.8 5.9; 6.2 5.7; 9.2 8.2; 8.5 7.1; 11.3 9.0; 7.7 7.6; 6.1 6.2; 9.7 7.9; 6.9 6.7; 7.0 6.1; ' +
        '5.8 6.7; 6.9 7.2; 9.1 7.5; 9.7 8.1; 8.5 6.5; 8.4 7.8; 9.3 8.4; 11.6 9.2; 12.7 8.6; 7.6 5.3; 10.1 8.2; 12.1 9.0; 4.4 6.0; 5.1 4.8; 7.8 7.3; ' +
        '7.0 6.7'
      )
    }
  },
  {
    id: 'scatter-groups',
    name: 'Scatter plot by group',
    blurb: 'A line for each group, and a test of whether their slopes differ.',
    keywords: 'scatter plot groups regression lines ancova interaction slopes analysis of covariance correlation compare',
    sample: {
      spec: { correlation: 'pearson', fit: 'linear', perGroup: true },
      wording: { x: axis('Gestational age (weeks)'), y: axis('Birth weight (g)') },
      columns: [{ role: 'x', name: 'Gestational age' }, { role: 'y', name: 'Birth weight' }, { role: 'group', name: 'Mother' }],
      rows: rowsOf(
        '35.2 3150 Non-smoker; 38.5 3260 Non-smoker; 39.7 3490 Non-smoker; 39.0 3030 Non-smoker; 38.4 3340 Non-smoker; 40.5 3550 Non-smoker; ' +
        '38.8 3375 Non-smoker; 39.6 3495 Non-smoker; 38.1 3010 Non-smoker; 40.6 3700 Non-smoker; 38.6 4295 Non-smoker; 40.2 3790 Non-smoker; ' +
        '38.9 2990 Non-smoker; 40.6 3590 Non-smoker; 38.7 3570 Non-smoker; 40.4 3650 Non-smoker; 38.6 3880 Non-smoker; 39.6 3125 Non-smoker; ' +
        '40.0 3535 Non-smoker; 38.7 3460 Non-smoker; 39.0 3925 Non-smoker; 39.0 3390 Non-smoker; 40.7 3455 Non-smoker; 40.4 3560 Non-smoker; ' +
        '40.7 3380 Non-smoker; 39.4 2905 Non-smoker; 37.8 3105 Non-smoker; 39.5 4000 Non-smoker; 41.6 3390 Non-smoker; 37.2 3375 Non-smoker; ' +
        '39.4 2980 Non-smoker; 39.5 3065 Non-smoker; 37.1 2585 Non-smoker; 38.1 3835 Non-smoker; 39.3 3070 Smoker; 41.6 3310 Smoker; ' +
        '38.3 2880 Smoker; 39.4 3020 Smoker; 41.2 3305 Smoker; 39.6 3220 Smoker; 37.1 2475 Smoker; 38.5 2300 Smoker; 38.6 3030 Smoker; ' +
        '38.9 3015 Smoker; 39.2 2990 Smoker; 39.8 2685 Smoker; 40.2 2980 Smoker; 39.5 2990 Smoker; 37.8 2650 Smoker; 41.0 3035 Smoker; ' +
        '36.4 2740 Smoker; 39.1 3085 Smoker; 36.9 2545 Smoker; 40.2 2935 Smoker; 39.7 3385 Smoker; 38.8 2675 Smoker; 41.6 3490 Smoker; ' +
        '39.0 2940 Smoker; 36.9 2665 Smoker; 39.0 2800 Smoker; 38.8 3375 Smoker; 39.4 3090 Smoker'
      )
    }
  },
  {
    id: 'scatter-methods',
    name: 'Method comparison',
    blurb: 'Two ways to measure the same thing: Passing–Bablok or Deming regression.',
    keywords: 'method comparison passing bablok deming regression agreement laboratory assay line of identity equal scales',
    sample: {
      spec: { correlation: 'none', fit: 'passing', identity: true, equal: true, extend: true, perGroup: false, text: { r: false, p: false, ci: false, equation: true, r2: false, n: true, slopes: false } },
      wording: { x: axis('Venous glucose, laboratory (mmol/L)'), y: axis('Capillary glucose, meter (mmol/L)') },
      columns: [{ role: 'x', name: 'Laboratory' }, { role: 'y', name: 'Meter' }],
      rows: rowsOf(
        '12.5 14.0; 11.6 11.9; 3.1 3.7; 7.6 8.1; 9.4 9.9; 5.4 6.8; 3.4 4.1; 12.3 14.3; 8.4 9.3; 4.7 5.2; 2.8 3.0; 7.3 7.9; 5.8 6.9; 3.4 3.8; ' +
        '6.1 6.6; 7.6 9.2; 4.4 5.4; 14.9 15.8; 5.5 5.4; 4.8 6.2; 3.2 3.8; 5.2 6.6; 8.7 8.6; 5.7 6.3; 7.9 8.0; 6.4 6.8; 9.4 10.3; 8.3 8.6; 11.0 11.4; ' +
        '4.9 5.2; 6.3 6.7; 3.6 4.4; 10.1 11.6; 6.1 7.0; 8.2 8.8; 18.1 18.8; 9.9 9.6; 9.8 10.4; 4.5 4.7; 2.6 2.7; 8.1 7.3; 12.7 14.2; 5.1 5.0; ' +
        '3.7 3.6; 5.1 6.5; 4.2 5.0; 13.8 14.1; 6.5 7.4; 5.3 6.4; 21.6 22.9; 4.9 5.7; 8.8 9.0'
      )
    }
  },
  {
    id: 'scatter-bubble',
    name: 'Bubble plot',
    blurb: 'A third measurement as the size of each circle, with names beside them.',
    keywords: 'bubble plot size weights hospitals countries volume outcome labels names scatter',
    sample: {
      spec: { correlation: 'spearman', fit: 'none' },
      wording: { x: axis('Operations per year', 'log'), y: axis('30-day mortality (%)') },
      columns: [{ role: 'x', name: 'Operations per year' }, { role: 'y', name: '30-day mortality' }, { role: 'size', name: 'Beds' }, { role: 'label', name: 'Hospital' }],
      rows: [
        [24, '6.9', 180, 'Ashford'], [31, '5.8', 240, 'Brookside'], [46, '6.1', 310, 'Calder'], [58, '4.4', 150, 'Dunmore'], [73, '5.2', 420, 'Eastgate'],
        [95, '4.1', 520, 'Fairview'], [110, '4.7', 390, 'Glenhead'], [142, '3.2', 610, 'Harbour'], [168, '3.9', 760, 'Inverbrook'], [205, '2.9', 480, 'Kingsmere'],
        [260, '3.3', 940, 'Lakeside'], [330, '2.4', 1120, 'Mountview'], [415, '2.7', 1350, 'Northfield'], [540, '2.0', 1580, 'Oakhurst']
      ]
    }
  }
];

function axis(title: string, scale: 'linear' | 'log' = 'linear'): ScatterSpec['x'] {
  return { title, scale, min: null, max: null, ticks: [], grid: false };
}
