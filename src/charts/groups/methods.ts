import { lower, thresholdText } from '@charts/shared/wording';
import { formatFixed, type NumberFormat } from '@core/format/numbers';
import type { GroupsResult } from './compute';
import type { GroupsSpec } from './spec';

// The paragraph for the statistical methods section.

/** `control` is the name of the group the others were compared with. */
export function groupsMethods(result: GroupsResult, spec: GroupsSpec, control: string, format: NumberFormat): string {
  const { overall, method, unpaired, adjust, comparisons, complete } = result.analysis;
  const out: string[] = [];
  const percent = Math.round(spec.level * 100);
  const factor = { groups: lower(result.factors.groups), subgroups: lower(result.factors.subgroups) };
  const ranked = method === 'mannWhitney' || method === 'signedRank';
  const what = !result.geometric ? '' : `Values were compared after logarithmic transformation; ${
    ranked ? 'differences are given as ratios' : 'results are shown as geometric means and their ratios'}.`;
  if (spec.input === 'summary') out.push('All results were calculated from the published mean, spread and number of each group.');
  if (what && (overall || method)) out.push(what);

  if (overall) {
    const term = overall.terms.find((t) => t.epsilon);
    const correction = !term?.epsilon ? '' : term.epsilon.used === 'gg' ? ', with the Greenhouse–Geisser correction for departures from sphericity'
      : term.epsilon.used === 'hf' ? ', with the Huynh–Feldt correction for departures from sphericity' : ', without a correction for departures from sphericity';
    out.push({
      anova: 'Groups were compared with one-way analysis of variance (ANOVA).',
      welchAnova: 'Groups were compared with Welch’s analysis of variance (ANOVA), which does not assume equal standard deviations.',
      kruskal: 'Groups were compared with the Kruskal–Wallis test, corrected for ties.',
      rmAnova: `Groups were compared with repeated-measures analysis of variance (ANOVA)${correction}.`,
      friedman: 'Groups were compared with the Friedman test, corrected for ties.',
      twoWay: `The effects of ${factor.groups}, ${factor.subgroups} and their interaction were tested with two-way analysis of variance (ANOVA, type ${spec.sumOfSquares === 3 ? 'III' : 'II'} sums of squares).`,
      mixed: `The effects of ${factor.groups}, ${factor.subgroups} and their interaction were tested with a mixed analysis of variance (ANOVA, type III sums of squares) in which ${
        result.pairing.groups ? factor.groups : factor.subgroups} varied within subjects${correction}.`,
      crossed: `The effects of ${factor.groups}, ${factor.subgroups} and their interaction were tested with two-way repeated-measures analysis of variance (ANOVA)${correction}.`
    }[overall.id]);
  }

  if (method && comparisons.length) {
    const several = comparisons.length > 1;
    const adjusted = adjust === 'holm' ? ', adjusted for multiple comparisons by Holm’s method' : adjust === 'bonferroni' ? ', adjusted for multiple comparisons by the Bonferroni method'
      : several && adjust === 'none' ? ', without adjustment for multiple comparisons' : '';
    const exact = comparisons.some((c) => c.exact);
    const rough = comparisons.some((c) => !c.exact);
    const precision = exact && rough ? 'exact P values for small groups without ties and otherwise a normal approximation corrected for ties and continuity'
      : exact ? 'exact P values' : 'a normal approximation corrected for ties and continuity';
    const who = !several ? 'The two groups were compared' : spec.compare === 'control' ? `Each ${factor[result.clustered && spec.within === 'subgroups' ? 'subgroups' : 'groups']} was compared with ${control}` : spec.compare === 'chosen' ? 'Selected pairs were compared' : 'Pairs were compared';
    out.push({
      welch: `${who} with Welch’s t test${adjusted}.`,
      student: `${who} with Student’s t test${adjusted}.`,
      pooledT: `${who} with t tests that used the pooled standard deviation of all groups${adjusted}.`,
      mannWhitney: `${who} with the Mann–Whitney test (${precision})${adjusted}; ${result.geometric ? 'ratios' : 'differences'} are Hodges–Lehmann estimates.`,
      pairedT: `${unpaired ? 'Pairs of values of the same subjects were compared' : several ? who : 'The paired values were compared'} with ${several ? 'paired t tests' : 'the paired t test'}${adjusted}.`,
      signedRank: `${unpaired ? 'Pairs of values of the same subjects were compared' : several ? who : 'The paired values were compared'} with the Wilcoxon signed-rank test (${precision})${adjusted}; ${result.geometric ? 'ratios' : 'differences'} are Hodges–Lehmann estimates.`,
      tukey: `${who} with Tukey’s test${new Set(result.cells.map((c) => c.n)).size > 1 ? ' (Tukey–Kramer for unequal group sizes)' : ''}, which adjusts for multiple comparisons.`,
      gamesHowell: `${who} with the Games–Howell test, which adjusts for multiple comparisons and allows unequal standard deviations.`,
      dunnett: `${who} with Dunnett’s test, which adjusts for multiple comparisons.`,
      dunn: `${who} with Dunn’s test${adjusted}.`,
      nemenyi: `${who} with the Nemenyi test, which adjusts for multiple comparisons.`,
      conover: `${who} with Conover’s test${adjusted}.`
    }[method]);
    if (unpaired) out.push(`Pairs of different subjects were compared with ${unpaired === 'mannWhitney' ? 'the Mann–Whitney test' : unpaired === 'student' ? 'Student’s t test' : 'Welch’s t test'}; the adjustment covers all pairs together.`);
    if (complete?.dropped) {
      out.push(`${complete.dropped} ${complete.dropped === 1 ? 'subject' : 'subjects'} with missing values ${complete.dropped === 1 ? 'was' : 'were'} left out of the ${
        result.clustered && overall ? 'analysis of variance; each comparison used all values available for it' : 'paired analysis'}.`);
    }
    out.push(`Tests were two-sided, and ${thresholdText(spec.level, format)} was considered significant.`);
    if (comparisons.some((c) => c.low !== null)) out.push(`Estimates are given with ${percent}% confidence intervals.`);
  }
  if (result.display === 'violin' && result.cells.some((c) => c.violin)) {
    out.push(`Violins are Gaussian kernel density estimates with a bandwidth chosen by ${spec.bandwidth === 'sj' ? 'the Sheather–Jones method' : 'Silverman’s rule of thumb'}${
      spec.smoothing === 1 ? '' : ` and multiplied by ${formatFixed(spec.smoothing, 2, format)}`}.`);
  }
  return out.join(' ');
}
