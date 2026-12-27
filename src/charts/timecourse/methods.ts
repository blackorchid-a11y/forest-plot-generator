import { lower, thresholdText } from '@charts/shared/wording';
import type { NumberFormat } from '@core/format/numbers';
import { plainText } from '@core/text/rich';
import type { TestResult } from './analysis';
import type { TimeResult } from './compute';
import type { TimeSpec } from './spec';
import { baselineName } from './wording';

// The paragraph for the statistical methods section.

const adjustText = (spec: TimeSpec, tests: number): string => (tests < 2 ? '' : {
  holm: ', adjusted for multiple comparisons by Holm’s method', bonferroni: ', adjusted for multiple comparisons by the Bonferroni method', none: ', without adjustment for multiple comparisons'
}[spec.adjust]);

/** "Welch’s t test", with how the P value of a rank test was found. */
function testText(tests: readonly TestResult[]): string {
  const exact = tests.some((t) => t.exact);
  const rough = tests.some((t) => !t.exact);
  const precision = exact && rough ? 'exact P values for small groups without ties and otherwise a normal approximation corrected for ties and continuity'
    : exact ? 'exact P values' : 'a normal approximation corrected for ties and continuity';
  return {
    welch: 'Welch’s t test', student: 'Student’s t test', mannWhitney: `the Mann–Whitney test (${precision})`, pairedT: 'the paired t test',
    signedRank: `the Wilcoxon signed-rank test (${precision})`, anova: 'one-way analysis of variance (ANOVA)',
    welchAnova: 'Welch’s analysis of variance (ANOVA), which does not assume equal standard deviations', kruskal: 'the Kruskal–Wallis test, corrected for ties',
    rmAnova: 'repeated-measures analysis of variance (ANOVA) with the Greenhouse–Geisser correction', friedman: 'the Friedman test, corrected for ties'
  }[tests[0]!.id];
}

/** `control` is the name of the group the others were compared with. */
export function timeMethods(result: TimeResult, spec: TimeSpec, control: string, format: NumberFormat): string {
  const { between, within, overall, area } = result.analysis;
  const out: string[] = [];
  const several = result.groups.length > 2;
  const who = several && spec.versus === 'control' ? `Each group was compared with ${control}` : several ? 'The groups were compared' : 'The two groups were compared';
  const from = baselineName(result);
  if (spec.input === 'summary') out.push('All results were calculated from the published mean, spread and number of each group at each time.');
  if (result.change !== 'none') {
    out.push(`Values were analysed as ${result.change === 'percent' ? 'percentage changes' : 'changes'} from each subject’s own value at ${from}.`);
  }
  if (result.geometric) {
    const ranked = [...between, ...within].some((t) => t.id === 'mannWhitney' || t.id === 'signedRank');
    out.push(`Values were analysed after logarithmic transformation; ${ranked ? 'differences are given as ratios' : 'results are shown as geometric means and their ratios'}.`);
  }

  if (overall?.terms.length) {
    const term = overall.terms.find((t) => t.epsilon);
    const correction = !term?.epsilon ? '' : { gg: ', with the Greenhouse–Geisser correction for departures from sphericity', hf: ', with the Huynh–Feldt correction for departures from sphericity', none: ', without a correction for departures from sphericity' }[term.epsilon.used];
    const group = lower(plainText(result.groupName));
    out.push({
      mixed: `The effects of ${group}, time and their interaction were tested with a mixed analysis of variance (ANOVA, type III sums of squares) with repeated measures over time${correction}.`,
      crossed: `The effects of ${group}, time and their interaction were tested with two-way repeated-measures analysis of variance (ANOVA)${correction}.`,
      oneGroup: `The effect of time was tested with repeated-measures analysis of variance (ANOVA)${correction}.`,
      friedman: 'The effect of time was tested with the Friedman test, corrected for ties.'
    }[overall.id]);
    if (result.change !== 'none') out.push('The baseline itself, where every change is 0, was not part of this analysis.');
    if (overall.incomplete) {
      out.push(`This analysis used the ${overall.used} subjects with complete data and left out ${overall.incomplete} with missing values.`);
    }
  }
  if (between.length) out.push(`${who} at each time with ${testText(between)}${adjustText(spec, between.length)}.`);
  if (within.length) {
    const most = Math.max(...result.groups.map((_, g) => within.filter((t) => t.group === g).length));
    out.push(`Each time was compared with ${from}${result.groups.length > 1 ? ' within each group' : ''} with ${testText(within)}${adjustText(spec, most)}${most > 1 && result.groups.length > 1 && spec.adjust !== 'none' ? ' (each group on its own)' : ''}.`);
  }
  if (area) {
    out.push(`The area under the curve of each subject was calculated with the trapezoidal rule${spec.auc === 'incremental' ? `, above that subject’s value at ${from} (areas below it count as negative)` : ''}, bridging missing values between two measurements by a straight line${
      area.dropped ? `; ${area.dropped} ${area.dropped === 1 ? 'subject' : 'subjects'} without a first or last value ${area.dropped === 1 ? 'was' : 'were'} left out` : ''}.${
      area.tests.length ? ` Areas were compared${area.geometric ? ' as ratios of geometric means' : ''} with ${testText(area.tests)}${adjustText(spec, area.tests.length)}.` : ''}`);
  }
  if (between.length || within.length || area?.tests.length || overall?.terms.length) {
    out.push(`Tests were two-sided, and ${thresholdText(spec.level, format)} was considered significant.`);
    const estimates = [...between, ...within, ...(area?.tests ?? [])].filter((t) => t.difference !== null);
    if (estimates.length) {
      const ranked = estimates.some((t) => t.id === 'mannWhitney' || t.id === 'signedRank');
      out.push(`${ranked ? `${result.geometric ? 'Ratios' : 'Differences'} are Hodges–Lehmann estimates, given` : 'Estimates are given'} with ${Math.round(spec.level * 100)}% confidence intervals.`);
    }
  }
  return out.join(' ');
}
