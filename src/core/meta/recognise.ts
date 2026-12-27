import type { Issue } from '../chart/contract';
import type { TableView } from '../data/dataset';
import { normaliseHeader } from '../data/facts';
import { isNamed, type Recognised, tableFacts } from '../data/recognise';
import type { TextTable } from '../data/table';
import { EVENTS, LOWER, MEAN, numberRoles, SD, TOTAL, UPPER } from './roles';
import { type Measure, MEASURE_NAMES, MEASURES_FOR, type StudyInput } from './studies';

// A table of studies says in its headings what it holds: the measure, the
// kind of numbers, and often the names of the two groups.

interface StudySettings {
  input: StudyInput;
  measure: Measure;
  measureLabel: string;
  arm1: string;
  arm2: string;
}

const HEADINGS: [RegExp, Measure][] = [
  [/^(or|oddsratios?|expb)$/, 'OR'], [/^(rr|riskratios?|relativerisks?|relrisk)$/, 'RR'], [/^(s?hr|(subdistribution)?hazardratios?)$/, 'HR'],
  [/^(irr|(incidence)?rateratios?)$/, 'IRR'], [/^(rd|riskdifferences?|absoluteriskdifference)$/, 'RD'], [/^(w?md|(weighted)?meandifferences?)$/, 'MD'],
  [/^(smd|standardi[sz]edmeandifferences?|cohensd|hedgesg)$/, 'SMD'], [/^(b|beta|coef|coefficients?|regressioncoefficients?)$/, 'BETA']
];

/** The measure a heading such as "Adjusted OR (95% CI)" or "logHR" names. */
export function measureFromHeading(heading: string): { measure: Measure; logged: boolean } | null {
  const plain = normaliseHeader(heading.replace(/[([{].*$/, '').replace(/9\d(\.\d)?\s*%.*$/, ''));
  const name = plain.replace(/^(multivariable|multivariate|univariable|univariate|unadjusted|adjusted|adj|crude|pooled)/, '');
  const find = (text: string) => HEADINGS.find(([pattern]) => pattern.test(text))?.[1];
  const direct = find(name) ?? (/^[au](or|hr|irr)$/.test(name) ? find(name.slice(1)) : undefined);
  if (direct) return { measure: direct, logged: false };
  const log = /^(log|ln)(.+)$/.exec(name);
  const inner = log && find(log[2]!);
  return inner ? { measure: inner, logged: true } : null;
}

/** A warning when a heading names another measure than the graph shows: a wrong name would end up in print. */
export function measureMismatch(table: TableView, spec: Pick<StudySettings, 'input' | 'measure' | 'measureLabel'>): Issue[] {
  if ((spec.input !== 'estimates' && spec.input !== 'se') || spec.measureLabel.trim()) return [];
  const heading = table.columns('estimate')[0]?.name ?? '';
  const named = measureFromHeading(heading)?.measure;
  if (!named || named === spec.measure || (named === 'OR' && spec.measure === 'PETO')) return [];
  return [{
    severity: 'warning', role: 'estimate',
    message: `The column is called “${heading}”, but the graph says ${MEASURE_NAMES[spec.measure].long.toLowerCase()}. Choose the right one next to “Measure”.`
  }];
}

const GENERIC = /\b(no|number|of|events?|deaths?|cases|responders|totals?|means?|average|sds?|standard deviation|n|with|in|the|group|arm|patients|participants|randomi[sz]ed|sample|size)\b/gi;
const armName = (heading: string): string => {
  const rest = heading.replace(/[_()[\]{}.,;:/–-]+/g, ' ').replace(GENERIC, ' ').replace(/\s+/g, ' ').trim();
  return rest.length < 3 ? '' : rest[0]!.toUpperCase() + rest.slice(1);
};

export function recogniseStudies<S extends StudySettings>(
  headers: readonly string[], body: TextTable, spec: S, inputs: readonly StudyInput[]
): Recognised<StudySettings & { logged: boolean }> {
  const facts = tableFacts(headers, body);
  const columns = (pattern: RegExp) => headers.filter((_, i) => facts[i]!.numeric && pattern.test(facts[i]!.name));
  const measured = headers.map((h, i) => (facts[i]!.numeric ? measureFromHeading(h) : null)).find((m) => m !== null) ?? null;
  const roles = (input: StudyInput) => numberRoles({ ...spec, input }).filter((r) => r.required);
  const limits = columns(LOWER).length > 0 && columns(UPPER).length > 0;
  const intervals = body.some((row) => row.some((cell) => /\d\s*[([]\s*[-−+]?[\d.,]+.*[\d.,]\s*[)\]]/.test(cell)));
  const allNamed = (input: StudyInput) => roles(input).every((r) => isNamed(facts, r));
  const holds: Record<StudyInput, boolean> = {
    counts: allNamed('counts') || (columns(EVENTS).length > 1 && columns(TOTAL).length > 1),
    means: allNamed('means') || (columns(MEAN).length > 1 && columns(SD).length > 1),
    estimates: measured !== null && (limits || intervals),
    se: isNamed(facts, roles('se').find((r) => r.key === 'se')!) && !limits
  };
  const input = holds[spec.input] ? spec.input : inputs.find((i) => holds[i]) ?? spec.input;
  const out: Partial<StudySettings & { logged: boolean }> = {};
  const notes: string[] = [];
  if (input !== spec.input) out.input = input;

  const allowed = MEASURES_FOR[input];
  const measure = (input === 'estimates' || input === 'se') && measured ? measured.measure : allowed.includes(spec.measure) ? spec.measure : allowed[0]!;
  if (measure !== spec.measure) {
    out.measure = measure;
    out.measureLabel = '';
    if (measured) notes.push(`The measure is now ${MEASURE_NAMES[measure].long.toLowerCase()}, as the heading says.`);
  }
  if (input === 'se' && measured) out.logged = measured.logged;

  if (input === 'counts' || input === 'means') {
    const [first, second] = [input === 'counts' ? EVENTS : MEAN, input === 'counts' ? TOTAL : SD].map((p) => columns(p).slice(0, 2).map(armName));
    if (first?.[0] && first[1] && first[0] !== first[1] && first[0] === second?.[0] && first[1] === second[1]) {
      [out.arm1, out.arm2] = [first[0], first[1]];
      notes.push(`The groups are called ${first[0]} and ${first[1]}, as in the headings.`);
    }
  }
  return { spec: out, notes };
}
