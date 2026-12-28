import type { GalleryEntry } from '@core/chart/contract';
import type { FunnelSpec } from './spec';

// Example data. The studies are invented.

export const funnelGallery: GalleryEntry<FunnelSpec>[] = [
  {
    id: 'funnel',
    name: 'Funnel plot',
    blurb: 'Check a meta-analysis for small-study effects and publication bias.',
    keywords: 'funnel plot publication bias small-study effects asymmetry egger begg meta-analysis systematic review',
    sample: {
      spec: { input: 'estimates', measure: 'HR' },
      columns: [{ role: 'label', name: 'Study', blank: 'Study' }, { role: 'estimate', name: 'HR', blank: 'HR' }, { role: 'low', name: 'Lower CI' }, { role: 'high', name: 'Upper CI' }],
      rows: [
        ['Aalto 2004', '0.42', '0.20', '0.91'], ['Bianchi 2006', '0.68', '0.38', '1.23'], ['Costa 2007', '0.49', '0.25', '0.93'],
        ['Dimitrov 2009', '0.89', '0.59', '1.34'], ['Engström 2010', '0.63', '0.42', '0.92'], ['Fischer 2011', '0.70', '0.51', '0.95'],
        ['Grant 2012', '0.90', '0.72', '1.14'], ['Hansen 2013', '0.79', '0.66', '0.94'], ['Ishikawa 2014', '0.58', '0.37', '0.89'],
        ['Janssen 2015', '0.88', '0.75', '1.03'], ['Kowalski 2016', '0.98', '0.74', '1.29'], ['Laurent 2017', '0.84', '0.75', '0.95'],
        ['Mbeki 2018', '0.90', '0.46', '1.76'], ['Novak 2019', '0.54', '0.32', '0.91'], ['Okafor 2020', '0.73', '0.60', '0.89'],
        ['Pereira 2021', '0.52', '0.29', '0.91'], ['Quinn 2022', '0.82', '0.66', '1.02'], ['Rossi 2023', '1.05', '0.75', '1.47']
      ]
    }
  },
  {
    id: 'funnel-contours',
    name: 'Contour-enhanced funnel plot',
    blurb: 'Funnel plot with regions of significance and trim-and-fill.',
    keywords: 'funnel plot contour enhanced significance trim and fill duval tweedie publication bias peters harbord odds ratio events counts',
    sample: {
      spec: { input: 'counts', measure: 'OR', contours: true, limits: false, trimFill: true },
      wording: { arm1: 'Drug', arm2: 'Placebo' },
      columns: [
        { role: 'label', name: 'Study', blank: 'Study' }, { role: 'e1', name: 'Events (drug)' }, { role: 'n1', name: 'Total (drug)' },
        { role: 'e2', name: 'Events (placebo)' }, { role: 'n2', name: 'Total (placebo)' }
      ],
      rows: [
        ['Abadi 2003', 3, 34, 11, 33], ['Brandt 2005', 6, 52, 15, 50], ['Chen 2006', 9, 61, 17, 60], ['Davies 2008', 5, 40, 13, 42],
        ['Escobar 2009', 14, 98, 25, 101], ['Farouk 2011', 21, 160, 34, 158], ['Gustafsson 2012', 41, 310, 55, 305], ['Hoang 2013', 8, 47, 16, 45],
        ['Iyer 2015', 66, 602, 79, 598], ['Jovanovic 2016', 19, 140, 27, 138], ['Kimura 2017', 104, 1011, 121, 1008], ['Lopes 2019', 33, 255, 40, 251],
        ['Marsh 2021', 12, 88, 22, 90], ['Nilsen 2022', 52, 480, 58, 477]
      ]
    }
  }
];
