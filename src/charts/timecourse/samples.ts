import { axisOptions } from '@core/axis/scale';
import type { GalleryEntry } from '@core/chart/contract';
import type { TimeSpec } from './spec';

// Example data. The trials and patients are invented.

const WEEKS = [0, 2, 4, 8, 12, 16];
/** One line for each patient: systolic blood pressure at every visit. */
const PRESSURE: [string, number[][]][] = [
  ['Placebo', [
    [146, 140, 134, 135, 139, 144], [145, 144, 148, 148, 145, 143], [170, 165, 167, 168, 168, 169],
    [158, 155, 146, 150, 145, 148], [137, 137, 149, 143, 144, 138], [149, 148, 147, 142, 146, 144],
    [169, 167, 169, 165, 168, 167], [163, 157, 160, 160, 166, 163], [157, 155, 154, 151, 148, 150],
    [160, 160, 158, 158, 157, 159], [164, 170, 168, 169, 170, 164], [172, 171, 169, 164, 165, 169],
    [161, 163, 157, 160, 163, 161], [139, 139, 143, 136, 136, 139]
  ]],
  ['Drug 5 mg', [
    [154, 160, 159, 151, 148, 151], [172, 169, 162, 164, 158, 165], [160, 150, 136, 132, 131, 144],
    [160, 153, 147, 145, 146, 156], [143, 145, 145, 139, 136, 138], [161, 151, 142, 130, 138, 148],
    [133, 141, 137, 133, 128, 127], [153, 141, 139, 145, 151, 148], [143, 129, 122, 117, 114, 125],
    [169, 157, 150, 143, 143, 149], [143, 135, 133, 127, 121, 131], [143, 136, 137, 138, 137, 148],
    [158, 145, 133, 136, 133, 149], [157, 139, 139, 133, 131, 142]
  ]]
];

export const timeGallery: GalleryEntry<TimeSpec>[] = [
  {
    id: 'timecourse',
    name: 'Change over time',
    blurb: 'Follow the mean or median of one or more groups through time, with tests at every visit.',
    keywords: 'time course line graph longitudinal repeated measures anova follow-up visits weeks spaghetti plot mean sem error bars trend area under the curve auc baseline '
      + 'pharmacokinetics concentration',
    sample: {
      wording: {
        x: axisOptions({ title: 'Weeks since randomisation' }), y: axisOptions({ title: 'Systolic blood pressure (mmHg)' }),
        periods: [{ from: '0', to: '12', label: 'Treatment', color: null }]
      },
      columns: [{ role: 'group', name: 'Group' }, { role: 'id', name: 'Patient' }, { role: 'time', name: 'Week' }, { role: 'value', name: 'Systolic blood pressure' }],
      rows: PRESSURE.flatMap(([group, patients], g) => patients.flatMap((values, i) => values.map((v, t) => [group, `P${String(g * patients.length + i + 1).padStart(2, '0')}`, WEEKS[t]!, v])))
    }
  },
  {
    id: 'timecourse-summary',
    name: 'Change over time from mean and SD',
    blurb: 'When you only have the mean, SD or SEM, and number at each time.',
    keywords: 'summary statistics published time course line graph longitudinal mean sd sem n follow-up trend',
    sample: {
      spec: { input: 'summary', centre: 'meanCi' },
      wording: { x: axisOptions({ title: 'Months after surgery' }), y: axisOptions({ title: 'Knee function score' }), showN: true, direct: true },
      columns: [{ role: 'time', name: 'Month' }, { role: 'group', name: 'Group' }, { role: 'mean', name: 'Mean' }, { role: 'sd', name: 'SD' }, { role: 'n', name: 'N' }],
      rows: [
        [0, 'Exercise', 41.8, 12.4, 64], [1, 'Exercise', 49.6, 13.1, 62], [3, 'Exercise', 63.2, 14.0, 60], [6, 'Exercise', 72.5, 13.6, 57], [12, 'Exercise', 78.9, 12.9, 53],
        [0, 'Usual care', 42.6, 11.9, 63], [1, 'Usual care', 47.1, 12.8, 61], [3, 'Usual care', 55.4, 14.6, 58], [6, 'Usual care', 64.8, 14.9, 55], [12, 'Usual care', 73.7, 14.2, 50]
      ]
    }
  }
];
