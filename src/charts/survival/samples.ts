import type { GalleryEntry } from '@core/chart/contract';
import { seededRandom } from '@core/stats/distributions';
import type { SurvivalSpec } from './spec';

// Example data: invented patients, drawn from known distributions with a fixed
// seed, so that the figures look the same every time.

interface Arm {
  name: string;
  n: number;
  /** Mean time to each kind of event, if nothing else came first. */
  scales: number[];
  /** Below 1 most events come early, above 1 late. */
  shape: number;
}

/** Patients recruited over a period and followed to the end of the study, some of them lost on the way. */
function cohort(seed: number, arms: Arm[], { recruit, end, lost, digits, codes }: { recruit: number; end: number; lost: number; digits: number; codes: (string | number)[] }) {
  const random = seededRandom(seed);
  const wait = (scale: number, shape = 1) => scale * (-Math.log(1 - random())) ** (1 / shape);
  const rows = arms.flatMap(({ name, n, scales, shape }) => Array.from({ length: n }, (): (string | number)[] => {
    const outcomes = [Math.min(end - recruit * random(), wait(lost)), ...scales.map((s) => wait(s, shape))];
    const time = Math.min(...outcomes);
    const least = 10 ** -digits;
    return [name, Math.max(least, Number(time.toFixed(digits))), codes[outcomes.indexOf(time)]!];
  }));
  // Arms alternate, as they would in a trial's own list of patients. The first
  // patients keep their place, so that the groups stay in order.
  const first = new Set(arms.map(({ name }) => rows.findIndex((row) => row[0] === name)));
  return rows.map((row, i) => ({ row, at: first.has(i) ? -1 : random() })).sort((a, b) => a.at - b.at).map(({ row }) => row);
}

export const survivalGallery: GalleryEntry<SurvivalSpec>[] = [
  {
    id: 'kaplan-meier',
    name: 'Kaplan-Meier curve',
    blurb: 'Survival over time in one or more groups, with numbers at risk, log-rank test and hazard ratio.',
    keywords: 'kaplan meier km survival curve time to event overall progression free logrank log-rank cox hazard ratio hr median number at risk censored',
    sample: {
      spec: { kind: 'survival' },
      columns: [{ role: 'group', name: 'Treatment' }, { role: 'time', name: 'Follow-up (months)' }, { role: 'event', name: 'Death' }],
      rows: cohort(19, [{ name: 'Drug', n: 142, scales: [52], shape: 1.15 }, { name: 'Placebo', n: 139, scales: [31], shape: 1.1 }],
        { recruit: 30, end: 60, lost: 260, digits: 1, codes: [0, 1] })
    }
  },
  {
    id: 'survival-groups',
    name: 'Survival in several groups',
    blurb: 'One curve per stage, dose or risk group, with a test for trend.',
    keywords: 'kaplan meier km survival stage risk group several multiple curves trend ordered pairwise time to event',
    sample: {
      spec: { kind: 'survival', trend: true, showHazard: false },
      columns: [{ role: 'group', name: 'Stage' }, { role: 'time', name: 'Time (years)' }, { role: 'event', name: 'Status' }],
      rows: cohort(17, [
        { name: 'Stage I', n: 118, scales: [24], shape: 1.2 }, { name: 'Stage II', n: 134, scales: [12], shape: 1.1 },
        { name: 'Stage III', n: 126, scales: [5.4], shape: 1.05 }, { name: 'Stage IV', n: 87, scales: [2], shape: 1 }
      ], { recruit: 5, end: 10, lost: 45, digits: 2, codes: ['Alive', 'Dead'] })
    }
  },
  {
    id: 'cumulative-events',
    name: 'Cumulative events curve',
    blurb: 'The rising curve that suits rare events, such as those of a prevention trial.',
    keywords: 'kaplan meier failure curve one minus survival cumulative events risk incidence time to first event cardiovascular prevention trial',
    sample: {
      spec: { kind: 'survival', direction: 'events', marks: 'none' },
      wording: { showIn: 'years', y: { title: 'Admission or death (%)', scale: 'linear', min: null, max: null, ticks: [], grid: false } },
      columns: [{ role: 'group', name: 'Group' }, { role: 'time', name: 'Time (days)' }, { role: 'event', name: 'Event' }],
      rows: cohort(13, [{ name: 'Intervention', n: 420, scales: [10200], shape: 1 }, { name: 'Usual care', n: 415, scales: [6400], shape: 1 }],
        { recruit: 550, end: 1826, lost: 21000, digits: 0, codes: ['No', 'Yes'] })
    }
  },
  {
    id: 'competing-risks',
    name: 'Cumulative incidence (competing risks)',
    blurb: 'When another event, such as death, can come first. With Gray’s test and the Fine–Gray model.',
    keywords: 'cumulative incidence function cif competing risks aalen johansen gray test fine gray subdistribution hazard cause specific relapse',
    sample: {
      spec: { kind: 'competing' },
      wording: { cause: 'Relapse' },
      columns: [{ role: 'group', name: 'Conditioning' }, { role: 'time', name: 'Time (months)' }, { role: 'event', name: 'First event' }],
      rows: cohort(18, [{ name: 'Reduced intensity', n: 156, scales: [62, 105], shape: 0.8 }, { name: 'Full intensity', n: 149, scales: [150, 58], shape: 0.8 }],
        { recruit: 24, end: 60, lost: 320, digits: 1, codes: ['Censored', 'Relapse', 'Death without relapse'] })
    }
  }
];
