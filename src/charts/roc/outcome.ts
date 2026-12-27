import type { Issue } from '@core/chart/contract';
import type { TableView } from '@core/data/dataset';
import { parseBinary, parseNumber } from '@core/data/parse';

// Reading who has the disease. Most tables say 1 and 0 or yes and no; others
// name the two diagnoses, and then one of the names has to stand for disease.

export interface OutcomeClass {
  /** As first written in the table. */
  name: string;
  count: number;
}

export interface Outcomes {
  /** For each row: disease, no disease, or null when it cannot be told. */
  disease: (boolean | null)[];
  classes: OutcomeClass[];
  /** The class that counts as disease, and what the rest are called. */
  positive: string;
  negative: string;
  /** The classes are names, not yes and no. */
  named: boolean;
  blank: number;
  /** Set when the column cannot be used: what to do next. */
  problem?: string;
}

const HEALTHY = /^(no|non|not|without|normal|benign|healthy|control|absent|absence|good|favou?rable|low|survived|survivor|alive|unaffected|sin)\b/i;

const keyOf = (text: string): string => text.toLowerCase().replace(/[.,]0+$/, '');
const isMissing = (text: string): boolean => {
  const cell = parseNumber(text);
  return cell.value === null && !cell.bad;
};

/** The class to call disease when nobody said: a word that says so, else the last in order, as pROC does. */
function guess(a: string, b: string): string {
  for (const [one, other] of [[a, b], [b, a]] as const) {
    if (parseBinary(one) === true && !/^\d/.test(one)) return one;
    if (parseBinary(one) === false || HEALTHY.test(one)) return other;
  }
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }) > 0 ? a : b;
}

export function readOutcomes(table: TableView, wanted: string, issues: Issue[]): Outcomes {
  const texts = table.rows.map((row) => row.text('outcome'));
  const found = new Map<string, OutcomeClass>();
  let blank = 0;
  for (const text of texts) {
    if (isMissing(text)) { blank += 1; continue; }
    const known = found.get(keyOf(text));
    if (known) known.count += 1; else found.set(keyOf(text), { name: text, count: 1 });
  }
  const classes = [...found.values()];
  const out: Outcomes = { disease: texts.map(() => null), classes, positive: '', negative: '', named: true, blank };
  const assign = (test: (text: string) => boolean | null) => {
    out.disease = texts.map((text) => (isMissing(text) ? null : test(text)));
  };

  const chosen = found.get(keyOf(wanted.trim()));
  if (chosen && classes.length > 1) {
    const others = classes.filter((c) => c !== chosen);
    out.positive = chosen.name;
    out.negative = others.length === 1 ? others[0]!.name : `not ${chosen.name}`;
    assign((text) => keyOf(text) === keyOf(chosen.name));
    if (others.length > 1) {
      issues.push({ severity: 'info', message: `“${chosen.name}” is compared with all other patients (${others.map((c) => c.name).join(', ')}).` });
    }
    return out;
  }

  const readings = classes.map((c) => parseBinary(c.name));
  if (readings.includes(true) && readings.includes(false)) {
    out.named = false;
    out.positive = classes[readings.indexOf(true)]!.name;
    out.negative = classes[readings.indexOf(false)]!.name;
    assign(parseBinary);
    table.rows.forEach((row, i) => {
      if (out.disease[i] === null && !isMissing(texts[i]!)) {
        issues.push({ severity: 'warning', message: `Row ${row.index + 1}: “${texts[i]}” does not say whether the patient has the disease.`, rowId: row.id, role: 'outcome' });
      }
    });
    return out;
  }
  if (classes.length === 2) {
    out.positive = guess(classes[0]!.name, classes[1]!.name);
    out.negative = classes.find((c) => c.name !== out.positive)!.name;
    assign((text) => keyOf(text) === keyOf(out.positive));
    issues.push({
      severity: 'info',
      message: `“${out.positive}” is taken as the disease and “${out.negative}” as no disease. Change “Disease is” in the settings if it is the other way round.`
    });
    return out;
  }
  if (classes.length === 1) {
    out.problem = `Every patient has the same outcome (${classes[0]!.name}). A curve needs patients with and without the disease.`;
  } else if (classes.length) {
    out.problem = `The disease column has ${classes.length} different values. Choose which one means disease in the settings.`;
  }
  return out;
}
