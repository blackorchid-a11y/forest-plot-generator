import type { GalleryEntry } from '@core/chart/contract';
import type { ForestSpec } from './spec';

// Example data. The studies and patients are invented.

export const forestGallery: GalleryEntry<ForestSpec>[] = [
  {
    id: 'forest-counts',
    name: 'Meta-analysis from events',
    blurb: 'Pool trials from the number of events and patients in each arm.',
    keywords: 'forest plot meta-analysis systematic review events 2x2 binary dichotomous odds ratio risk ratio risk difference mantel haenszel peto counts',
    sample: {
      spec: { input: 'counts', measure: 'RR', analysis: 'pool', method: 'reml', prediction: true },
      wording: { arm1: 'Drug', arm2: 'Placebo', favoursLeft: 'Favours drug', favoursRight: 'Favours placebo' },
      columns: [
        { role: 'label', name: 'Study', blank: 'Study' }, { role: 'e1', name: 'Events (drug)' }, { role: 'n1', name: 'Total (drug)' },
        { role: 'e2', name: 'Events (placebo)' }, { role: 'n2', name: 'Total (placebo)' }, { role: 'subgroup', name: 'Follow-up' }
      ],
      rows: [
        ['Aldana 2009', 21, 148, 34, 151, 'Up to 12 months'],
        ['Berg 2012', 14, 96, 17, 94, 'Up to 12 months'],
        ['Castellano 2014', 48, 402, 71, 398, 'Up to 12 months'],
        ['Duarte 2015', 9, 77, 16, 80, 'Up to 12 months'],
        ['Eriksen 2017', 63, 511, 88, 509, 'Over 12 months'],
        ['Fujita 2018', 27, 233, 29, 229, 'Over 12 months'],
        ['Galloway 2020', 112, 1204, 149, 1198, 'Over 12 months'],
        ['Hosseini 2022', 18, 165, 31, 170, 'Over 12 months']
      ]
    }
  },
  {
    id: 'forest-published',
    name: 'Meta-analysis from published results',
    blurb: 'Pool hazard ratios, odds ratios or differences with their intervals.',
    keywords: 'forest plot meta-analysis hazard ratio generic inverse variance published estimates confidence interval pooled random effects',
    sample: {
      spec: { input: 'estimates', measure: 'HR', analysis: 'pool', method: 'reml', prediction: true },
      wording: { favoursLeft: 'Favours surgery', favoursRight: 'Favours watchful waiting' },
      columns: [
        { role: 'label', name: 'Study', blank: 'Study' }, { role: 'extra', name: 'Country' }, { role: 'n', name: 'N' }, { role: 'estimate', name: 'HR', blank: 'HR' },
        { role: 'low', name: 'Lower CI' }, { role: 'high', name: 'Upper CI' }
      ],
      rows: [
        ['Ivanova 2008', 'Bulgaria', 212, '0.71', '0.48', '1.05'],
        ['Jensen 2011', 'Denmark', 640, '0.82', '0.66', '1.02'],
        ['Kaplan 2013', 'Turkey', 188, '0.55', '0.33', '0.92'],
        ['Lindqvist 2016', 'Sweden', 1031, '0.88', '0.74', '1.05'],
        ['Moreau 2017', 'France', 455, '0.64', '0.47', '0.87'],
        ['Nakamura 2019', 'Japan', 305, '0.93', '0.63', '1.37'],
        ['Oliveira 2021', 'Brazil', 720, '0.69', '0.55', '0.86']
      ]
    }
  },
  {
    id: 'forest-means',
    name: 'Meta-analysis from means',
    blurb: 'Pool trials from the mean, SD and number of patients in each arm.',
    keywords: 'forest plot meta-analysis continuous mean difference standardised smd md hedges cohen sd',
    sample: {
      spec: { input: 'means', measure: 'MD', analysis: 'pool', method: 'reml' },
      wording: {
        arm1: 'Exercise', arm2: 'Usual care',
        axis: { title: 'Mean difference in systolic pressure, mmHg (95% CI)', scale: 'log', min: null, max: null, ticks: [], grid: false },
        favoursLeft: 'Favours exercise', favoursRight: 'Favours usual care'
      },
      columns: [
        { role: 'label', name: 'Study', blank: 'Study' }, { role: 'm1', name: 'Mean (exercise)' }, { role: 'sd1', name: 'SD (exercise)' },
        { role: 'n1', name: 'N (exercise)' }, { role: 'm2', name: 'Mean (usual care)' }, { role: 'sd2', name: 'SD (usual care)' },
        { role: 'n2', name: 'N (usual care)' }
      ],
      rows: [
        ['Petrov 2010', '131.2', '11.8', 45, '136.9', '12.4', 44],
        ['Quintero 2013', '128.4', '10.1', 60, '131.0', '10.9', 58],
        ['Rasmussen 2015', '134.8', '13.6', 112, '139.5', '13.1', 109],
        ['Silva 2018', '126.9', '9.7', 38, '133.8', '10.5', 40],
        ['Tanaka 2020', '129.5', '12.2', 85, '130.7', '11.6', 87],
        ['Usman 2023', '132.0', '11.1', 150, '135.6', '12.0', 148]
      ]
    }
  },
  {
    id: 'forest-regression',
    name: 'Risk factors or regression results',
    blurb: 'Show odds ratios, hazard ratios or coefficients you already have.',
    keywords: 'forest plot regression logistic cox odds ratio multivariable adjusted risk factors predictors coefficients beta univariable',
    sample: {
      spec: { input: 'estimates', measure: 'OR', analysis: 'none', colorMode: 'significance', sizeMode: 'equal' },
      wording: {
        axis: { title: 'Adjusted odds ratio for readmission (95% CI)', scale: 'log', min: null, max: null, ticks: [], grid: false },
        favoursLeft: 'Lower risk', favoursRight: 'Higher risk'
      },
      columns: [
        { role: 'label', name: 'Variable', blank: 'Variable' }, { role: 'estimate', name: 'OR', blank: 'OR' }, { role: 'low', name: 'Lower CI' },
        { role: 'high', name: 'Upper CI' }, { role: 'p', name: 'P value' }, { role: 'subgroup', name: 'Section' }
      ],
      rows: [
        ['Age, per 10 years', '1.18', '1.05', '1.33', '0.006', 'Demographics'],
        ['Female sex', '0.87', '0.69', '1.10', '0.24', 'Demographics'],
        ['Lives alone', '1.41', '1.09', '1.82', '0.009', 'Demographics'],
        ['Diabetes', '1.52', '1.20', '1.93', '<0.001', 'Medical history'],
        ['Chronic kidney disease', '1.88', '1.41', '2.51', '<0.001', 'Medical history'],
        ['Previous heart failure', '2.24', '1.63', '3.08', '<0.001', 'Medical history'],
        ['Hypertension', '1.07', '0.84', '1.36', '0.58', 'Medical history'],
        ['Follow-up visit within 7 days', '0.61', '0.46', '0.81', '<0.001', 'Discharge care'],
        ['Discharged at the weekend', '1.12', '0.88', '1.43', '0.36', 'Discharge care'],
        ['Medication review', '0.74', '0.58', '0.95', '0.018', 'Discharge care']
      ]
    }
  },
  {
    id: 'forest-subgroups',
    name: 'Trial subgroup analysis',
    blurb: 'The treatment effect in each subgroup, with P for interaction.',
    keywords: 'forest plot subgroup analysis interaction randomised trial hazard ratio heterogeneity of treatment effect',
    sample: {
      spec: {
        input: 'estimates', measure: 'HR', analysis: 'none', interaction: true, stripes: true, sizeMode: 'weight',
        columns: [{ key: 'p', side: 'right', title: '', show: false }]
      },
      wording: { favoursLeft: 'Favours new drug', favoursRight: 'Favours standard care' },
      columns: [
        { role: 'label', name: 'Subgroup', blank: 'Subgroup' }, { role: 'extra', name: 'New drug n/N', blank: 'Treatment n/N' }, { role: 'extra', name: 'Standard care n/N', blank: 'Control n/N' },
        { role: 'estimate', name: 'HR', blank: 'HR' }, { role: 'low', name: 'Lower CI' }, { role: 'high', name: 'Upper CI' }, { role: 'subgroup', name: 'Section' }
      ],
      rows: [
        ['Overall', '214/1520', '281/1515', '0.74', '0.62', '0.88', ''],
        ['<65 years', '88/742', '124/735', '0.68', '0.52', '0.89', 'Age'],
        ['≥65 years', '126/778', '157/780', '0.79', '0.62', '1.00', 'Age'],
        ['Women', '92/701', '109/690', '0.82', '0.62', '1.08', 'Sex'],
        ['Men', '122/819', '172/825', '0.69', '0.55', '0.87', 'Sex'],
        ['Yes', '97/498', '141/502', '0.66', '0.51', '0.86', 'Diabetes'],
        ['No', '117/1022', '140/1013', '0.82', '0.64', '1.05', 'Diabetes'],
        ['<60 mL/min/1.73 m²', '101/455', '139/461', '0.71', '0.55', '0.92', 'Kidney function (eGFR)'],
        ['≥60 mL/min/1.73 m²', '113/1065', '142/1054', '0.77', '0.60', '0.99', 'Kidney function (eGFR)']
      ]
    }
  }
];
