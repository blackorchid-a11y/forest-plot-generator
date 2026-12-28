import type { GalleryEntry } from '@core/chart/contract';
import type { AgreementSpec } from './spec';

// Example data: systolic pressure of 84 people, measured with two monitors. Invented.
const PRESSURE = '79 94, 141 137, 125 127, 138 135, 144 138, 121 122, 132 115, 148 145, 108 109, 136 148, 135 133, 167 169, 139 142, 122 112, ' +
  '109 101, 126 132, 143 136, 117 116, 154 150, 134 127, 147 138, 151 152, 108 107, 164 156, 145 141, 138 119, 129 132, 137 140, ' +
  '138 130, 141 136, 117 108, 102 95, 124 136, 138 144, 132 119, 149 149, 124 107, 128 130, 120 118, 145 151, 139 141, 126 128, ' +
  '152 140, 133 131, 109 110, 124 114, 101 104, 164 143, 111 110, 140 138, 149 147, 137 128, 130 131, 137 139, 154 149, 125 131, ' +
  '116 115, 147 155, 132 129, 129 135, 146 136, 129 130, 159 158, 115 108, 142 132, 113 120, 152 138, 110 118, 162 160, 160 171, ' +
  '120 116, 145 140, 144 140, 124 116, 113 107, 134 136, 156 154, 120 116, 162 154, 152 153, 160 159, 130 128, 134 143, 136 135';

// Cardiac output of 32 patients, measured with two methods at three moments each. Invented.
const OUTPUT = '4.4 4.0, 4.6 4.7, 4.2 3.9; 5.8 6.0, 5.4 5.5, 6.0 5.8; 6.3 6.1, 6.5 6.7, 5.9 6.5; 5.1 5.0, 5.6 5.8, 6.2 6.0; ' +
  '5.4 5.2, 5.3 5.3, 5.0 5.5; 5.7 5.9, 5.6 6.0, 5.2 5.0; 8.0 7.5, 7.9 7.1, 8.1 7.9; 4.9 4.8, 4.5 4.2, 4.8 4.4; ' +
  '5.4 5.4, 5.7 5.2, 4.8 4.9; 4.7 4.0, 3.9 4.0, 3.6 3.6; 4.7 4.3, 5.1 5.2, 5.2 4.8; 5.8 5.2, 4.8 5.2, 4.9 5.2; ' +
  '6.0 5.5, 6.7 6.6, 6.5 6.3; 6.5 6.0, 6.3 6.2, 6.4 6.7; 4.1 3.8, 3.7 3.6, 4.2 3.4; 4.5 4.3, 5.8 5.2, 5.1 4.8; ' +
  '6.6 5.9, 5.7 5.3, 6.6 6.1; 5.1 5.1, 6.0 5.5, 5.0 5.2; 4.2 3.9, 4.6 4.3, 4.0 4.3; 5.9 5.5, 6.6 5.8, 6.7 6.6; ' +
  '5.5 5.4, 6.4 5.7, 6.9 6.6; 5.4 5.0, 5.7 5.6, 6.2 6.1; 5.2 5.5, 6.0 5.4, 5.8 6.0; 8.5 8.2, 7.9 7.1, 8.0 7.7; ' +
  '6.8 6.5, 6.3 5.9, 6.7 6.0; 4.4 4.2, 5.0 4.9, 4.9 4.9; 5.1 5.3, 5.6 5.5, 6.1 5.8; 6.0 6.2, 5.9 5.8, 6.6 6.6; ' +
  '2.8 2.7, 3.8 2.9, 2.9 2.9; 5.5 5.3, 5.7 5.9, 5.2 5.3; 4.8 5.2, 4.6 4.8, 4.5 4.3; 5.7 5.8, 5.7 5.5, 6.1 5.7';

export const agreementGallery: GalleryEntry<AgreementSpec>[] = [
  {
    id: 'bland-altman',
    name: 'Bland–Altman plot',
    blurb: 'How closely two methods, devices or observers agree, with the limits of agreement.',
    keywords: 'bland altman agreement method comparison limits of agreement bias difference repeatability reproducibility observers raters '
      + 'interobserver intraobserver icc intraclass correlation concordance lin ccc tukey mean difference device measurement error',
    sample: {
      spec: {},
      columns: [{ role: 'x', name: 'Wrist monitor (mmHg)' }, { role: 'y', name: 'Arm cuff (mmHg)' }],
      rows: PRESSURE.split(', ').map((pair) => pair.split(' '))
    }
  },
  {
    id: 'bland-altman-repeated',
    name: 'Agreement with repeated measurements',
    blurb: 'Two methods compared several times in each patient, against a difference that is acceptable.',
    keywords: 'bland altman agreement repeated measurements replicates per subject patient cardiac output within subject limits acceptable clinical',
    sample: {
      spec: { acceptHigh: 1, points: 'open' },
      columns: [{ role: 'id', name: 'Patient' }, { role: 'x', name: 'Echocardiography (L/min)' }, { role: 'y', name: 'Thermodilution (L/min)' }],
      rows: OUTPUT.split('; ').flatMap((patient, i) => patient.split(', ').map((pair) => [String(i + 1), ...pair.split(' ')]))
    }
  }
];
