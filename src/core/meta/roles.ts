import type { RoleDef } from '../data/dataset';
import type { StudyInput } from './studies';

// The table columns that hold a study's numbers, by kind of input.

export const LABEL_ROLE: RoleDef = {
  key: 'label', label: 'Name', kind: 'text', required: true, width: 'wide',
  aliases: ['study', 'variable', 'studyname', 'name', 'label', 'outcome', 'trial', 'author', 'studyid', 'factor', 'predictor',
    'covariate', 'characteristic', 'term', 'parameter', 'estudio'],
  help: 'Study, risk factor or subgroup shown at the start of the row.'
};
export const SUBGROUP_ROLE: RoleDef = {
  key: 'subgroup', label: 'Section', kind: 'category',
  aliases: ['group', 'section', 'subgroup', 'category', 'class', 'heading', 'domain', 'grupo'],
  help: 'Rows with the same section are listed together under its name.'
};

// "Events (drug)", "Total, placebo", "Mean exercise": the first such column is group 1.
export const EVENTS = /event|death|died|cases|respon|relapse/;
export const TOTAL = /total|^n|randomi|samplesize|patients|participants/;
export const MEAN = /mean|average|^avg/;
export const SD = /^sd|sd$|standarddev|stdev/;
export const LOWER = /lower|^ll|inferior/;
export const UPPER = /upper|^ul|superior/;

const N_ROLE: RoleDef = {
  key: 'n', label: 'N', kind: 'number', aliases: ['n', 'samplesize', 'sample', 'size', 'participants', 'patients', 'total', 'ntotal', 'ni'], width: 'narrow',
  help: 'Number of participants.'
};

const countRole = (key: string, label: string, aliases: string[], pattern: RegExp): RoleDef =>
  ({ key, label, kind: 'number', required: true, width: 'narrow', aliases, pattern });

/** Columns for the numbers of each study; the name and the rest are up to the graph. */
export function numberRoles({ input, arm1, arm2 }: { input: StudyInput; arm1: string; arm2: string }): RoleDef[] {
  if (input === 'counts') {
    return [
      countRole('e1', `Events, ${arm1}`, ['events1', 'eventstreatment', 'eventst', 'eventse', 'tpos', 'ai', 'evente', 'eventsintervention',
        'treatmentevents', 'interventionevents', 'eventsexperimental', 'e1'], EVENTS),
      countRole('n1', `Total, ${arm1}`, ['total1', 'totaltreatment', 'n1', 'n1i', 'ne', 'nt', 'totalintervention', 'treatmenttotal',
        'interventiontotal', 'ntreatment', 'totalexperimental', 'nexperimental'], TOTAL),
      countRole('e2', `Events, ${arm2}`, ['events2', 'eventscontrol', 'eventsc', 'cpos', 'ci', 'eventc', 'controlevents', 'e2',
        'eventsplacebo'], EVENTS),
      countRole('n2', `Total, ${arm2}`, ['total2', 'totalcontrol', 'n2', 'n2i', 'nc', 'controltotal', 'ncontrol', 'totalplacebo'], TOTAL)
    ];
  }
  if (input === 'means') {
    return [
      countRole('m1', `Mean, ${arm1}`, ['mean1', 'meantreatment', 'm1', 'm1i', 'meane', 'meant', 'treatmentmean', 'meanintervention'], MEAN),
      countRole('sd1', `SD, ${arm1}`, ['sd1', 'sdtreatment', 'sd1i', 'sde', 'sdt', 'treatmentsd', 'sdintervention'], SD),
      countRole('n1', `N, ${arm1}`, ['n1', 'ntreatment', 'n1i', 'ne', 'nt', 'treatmentn', 'nintervention', 'total1'], TOTAL),
      countRole('m2', `Mean, ${arm2}`, ['mean2', 'meancontrol', 'm2', 'm2i', 'meanc', 'controlmean', 'meanplacebo'], MEAN),
      countRole('sd2', `SD, ${arm2}`, ['sd2', 'sdcontrol', 'sd2i', 'sdc', 'controlsd', 'sdplacebo'], SD),
      countRole('n2', `N, ${arm2}`, ['n2', 'ncontrol', 'n2i', 'nc', 'controln', 'nplacebo', 'total2'], TOTAL)
    ];
  }
  const estimate: RoleDef = {
    key: 'estimate', label: 'Estimate', kind: 'number', required: true, interval: ['low', 'high'],
    aliases: ['or', 'oddsratio', 'rr', 'riskratio', 'relativerisk', 'hr', 'hazardratio', 'irr', 'estimate', 'effect', 'effectsize', 'point',
      'pointestimate', 'es', 'md', 'smd', 'rd', 'beta', 'b', 'coef', 'coefficient', 'expb', 'expcoef', 'aor', 'ahr', 'arr'],
    help: 'OR, RR, HR, mean difference and so on. “1.52 (1.20–1.90)” fills all three columns.'
  };
  if (input === 'se') {
    return [
      { ...estimate, interval: undefined, help: 'OR, RR, HR, mean difference and so on.' },
      {
        key: 'se', label: 'Standard error', kind: 'number', required: true,
        aliases: ['se', 'sei', 'stderr', 'stderror', 'standarderror', 'sete', 'selogor', 'selogrr', 'seloghr', 'selog', 'errorestandar'],
        help: 'For a ratio, the standard error of its logarithm.'
      },
      N_ROLE
    ];
  }
  return [
    estimate,
    {
      key: 'low', label: 'Lower CI', kind: 'number', required: true,
      aliases: ['lower', 'lowerci', 'cilower', 'lcl', 'lci', 'lower95', 'l95', 'ci95lower', 'lowerlimit', 'lowerbound', 'll', 'lb', 'low',
        'cilow', 'lowci', 'lower95ci', '95cilower', 'lower95cl', 'conflow', '25', 'infci'],
      pattern: LOWER
    },
    {
      key: 'high', label: 'Upper CI', kind: 'number', required: true,
      aliases: ['upper', 'upperci', 'ciupper', 'ucl', 'uci', 'upper95', 'u95', 'ci95upper', 'upperlimit', 'upperbound', 'ul', 'ub', 'high',
        'cihigh', 'highci', 'cihi', 'upper95ci', '95ciupper', 'upper95cl', 'confhigh', '975', 'supci'],
      pattern: UPPER
    },
    N_ROLE
  ];
}
