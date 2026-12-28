import type { Description, LayoutContext } from '@core/chart/contract';
import { formatFixed, formatPlain, formatPLabel, type NumberFormat } from '@core/format/numbers';
import { plainText } from '@core/text/rich';
import { shownRatios, type SurvivalResult } from './compute';
import { shownCauses, shownGroups } from './curves';
import { tableTitle } from './riskTable';
import type { SurvivalSpec } from './spec';
import { percentText, timeName, usedTimes, valueAt } from './statsBlock';
import { groupName, reportTimes, survivalTables } from './tables';
import {
  capital, causeLabel, estimateText, HAZARD_NAMES, intervalText, lower, percentLevel, TEST_NAMES, timeDecimals, unitName
} from './wording';

const list = (items: string[]): string => (items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

const INTERVALS: Record<SurvivalSpec['intervalType'], string> = {
  loglog: 'log–log transformation', log: 'log transformation', plain: 'no transformation'
};

export function survivalDescribe(result: SurvivalResult, spec: SurvivalSpec, ctx: Pick<LayoutContext, 'style'>): Description {
  if (!result.groups.length) return { tables: [], methods: '', legend: '', alt: '' };
  const format = ctx.style.numbers;
  const groups = shownGroups(result, spec, ctx);
  const causes = shownCauses(result, spec, ctx);
  return {
    tables: survivalTables(result, spec, groups, causes, format),
    methods: methods(result, spec, format),
    legend: legend(result, spec, groups.map(groupName), causes.map(causeLabel), format),
    alt: alternative(result, spec, groups.map(groupName), causes.map(causeLabel), format)
  };
}

function methods(result: SurvivalResult, spec: SurvivalSpec, format: NumberFormat): string {
  const competing = spec.kind === 'competing';
  const several = result.groups.length > 1;
  const percent = percentLevel(spec);
  const stratified = result.strata > 1;
  const out: string[] = [];
  if (competing) {
    out.push(`The cumulative incidence of ${result.outcomes.length > 1 ? 'each type of event' : 'the event'} was estimated with the Aalen–Johansen estimator, which treats other events as competing risks, with ${percent}% confidence intervals (${INTERVALS[spec.intervalType]}).`);
  } else {
    out.push(`${spec.direction === 'survival' ? 'Survival' : 'The cumulative probability of the event'} was estimated with the Kaplan–Meier method${spec.direction === 'events' ? ' (1 − survival)' : ''}, with ${percent}% confidence intervals from Greenwood’s variance (${INTERVALS[spec.intervalType]}).`);
    out.push('The interval of the median was found with the method of Brookmeyer and Crowley.');
  }
  if (result.lateEntry) out.push('Patients who came under observation after time 0 were counted as at risk only from then on (left truncation).');
  if (several && result.outcomes.some((o) => o.test)) {
    const name = `${stratified ? 'stratified ' : ''}${TEST_NAMES[result.test].long}`;
    out.push(`Groups were compared with ${result.test === 'gray' && !stratified ? '' : 'the '}${name}${competing && result.test !== 'gray' ? ', other events counting as censored' : ''}.`);
    if (result.outcomes[0]!.trend) out.push('A trend across the ordered groups was tested with equally spaced scores.');
    if (result.outcomes[0]!.pairs.length) {
      out.push(spec.pairAdjust === 'none' ? 'Pairs of groups were compared with the same test, without adjustment for multiple comparisons.'
        : `Pairs of groups were compared with the same test, and P values were adjusted with the ${spec.pairAdjust === 'holm' ? 'Holm' : 'Bonferroni'} method.`);
    }
  }
  // Every ratio in the tables is explained, also those that the figure leaves out.
  const main = result.outcomes[0]!;
  if (several && result.hazard === 'subdistribution' && shownRatios(main, result)?.ratios.length) {
    out.push(`Subdistribution hazard ratios were estimated with the Fine–Gray model${stratified ? ', stratified' : ''}.`);
  }
  if (several && main.cox?.ratios.length) {
    out.push(`${competing ? 'Cause-specific hazard' : 'Hazard'} ratios were estimated with a ${stratified ? 'stratified ' : ''}Cox proportional hazards model (${spec.ties === 'efron' ? 'Efron' : 'Breslow'} method for ties)${competing ? ', in which other events count as censored' : ''}.`);
    if (main.cox.proportional) out.push('The assumption of proportional hazards was tested with scaled Schoenfeld residuals.');
  }
  if (!competing && result.groups.some((g) => g.mean)) {
    out.push(`Restricted mean survival time was calculated as the area under the survival curve up to ${formatPlain(Number(result.meanUntil.toPrecision(4)), format)}${result.unit ? ` ${result.unit}` : ''}.`);
  }
  out.push('Median follow-up was estimated with the reverse Kaplan–Meier method.');
  return out.join(' ');
}

function legend(result: SurvivalResult, spec: SurvivalSpec, groups: string[], causes: string[], format: NumberFormat): string {
  const competing = spec.kind === 'competing';
  const several = groups.length > 1;
  const percent = percentLevel(spec);
  const both = spec.allCauses && competing && causes.length > 1;
  const out: string[] = [];
  const among = several ? ` in ${groups.length} groups (${list(groups)})` : '';
  const what = competing ? `Cumulative incidence of ${both ? list(causes.map(lower)) : lower(causes[0]!)}`
    : spec.direction === 'survival' ? 'Kaplan–Meier estimates of survival' : 'Cumulative probability of the event (Kaplan–Meier)';
  out.push(`${what}${among}; n = ${result.groups.reduce((a, g) => a + g.n, 0)}.`);
  if (both && several) out.push('Colours show the groups and line patterns the types of event.');
  const curves = groups.length * (both ? causes.length : 1);
  const intervals = spec.ci === 'auto' ? (curves <= 3 ? 'band' : 'none') : spec.ci;
  if (intervals !== 'none') out.push(`${intervals === 'band' ? 'Shaded bands' : 'Dotted lines'} show ${percent}% confidence intervals.`);
  if (spec.marks !== 'none' && result.groups.some((g) => g.censored)) out.push(`${spec.marks === 'tick' ? 'Tick marks' : 'Crosses'} show censored patients.`);
  if (spec.medianLines && !competing && result.groups.some((g) => !Number.isNaN(g.quantile!.value))) {
    out.push(`Dashed lines mark ${spec.quantile === 50 ? 'the median' : `the time by which ${spec.quantile}% had the event`}.`);
  }
  const times = usedTimes(spec);
  if (spec.timeLines && times.length) {
    out.push(`${times.length === 1 ? 'The vertical dashed line marks' : 'Vertical dashed lines mark'} ${list(times.map((t) => formatPlain(t, format)))}${result.unit ? ` ${unitName(result.unit, times.length === 1 && times[0] === 1 ? 1 : 2)}` : ''}.`);
  }
  if (spec.table !== 'none') {
    const extra = spec.table === 'events' ? ', with cumulative events in brackets' : spec.table === 'censored' ? ', with the cumulative number censored in brackets'
      : spec.table === 'full' ? ', the cumulative events and the cumulative number censored' : '';
    out.push(`The table gives the ${lower(plainText(tableTitle(spec)).replace(/ \(.*\)$/, ''))}${extra}.`);
  }
  if (spec.minAtRisk !== null) out.push(`Curves stop when fewer than ${spec.minAtRisk} patients were at risk.`);
  const results = resultSentence(result, spec, groups, causes, format);
  if (results) out.push(results);
  const short = new Map<string, string>();
  if (intervals !== 'none' || (several && spec.showHazard)) short.set('CI', 'confidence interval');
  if (several && spec.showHazard && shownRatios(result.outcomes[0]!, result)?.ratios.length) short.set(HAZARD_NAMES[result.hazard].short, HAZARD_NAMES[result.hazard].long);
  if (!competing && spec.showMedian && result.groups.some((g) => Object.values(g.quantile!).some(Number.isNaN))) short.set('NR', 'not reached');
  if (short.size) out.push(`${[...short].sort(([a], [b]) => a.localeCompare(b)).map(([a, b]) => `${a}, ${b}`).join('; ')}.`);
  return out.join(' ');
}

/** The main comparison in words, if the figure shows it. */
function resultSentence(result: SurvivalResult, spec: SurvivalSpec, groups: string[], causes: string[], format: NumberFormat): string {
  if (groups.length < 2) return '';
  const main = result.outcomes[0]!;
  const parts: string[] = [];
  const ratio = shownRatios(main, result)?.ratios[0];
  const decimals = Math.max(2, spec.decimals ?? 2);
  if (spec.showHazard && ratio && groups.length === 2) {
    parts.push(`${HAZARD_NAMES[result.hazard].long} ${formatFixed(ratio.ratio, decimals, format)} (${percentLevel(spec)}% CI ${intervalText(ratio, decimals, format)}) for ${groups[ratio.group]!} against ${groups[result.reference]!}`);
  }
  if (spec.showTest && main.test) parts.push(`${result.strata > 1 ? 'stratified ' : ''}${TEST_NAMES[result.test].long} ${plainText(formatPLabel(main.test.p, format))}`);
  if (!parts.length) return '';
  const text = `${spec.kind === 'competing' && causes.length > 1 ? `For ${lower(causes[0]!)}: ` : ''}${parts.join('; ')}.`;
  return capital(text);
}

function alternative(result: SurvivalResult, spec: SurvivalSpec, groups: string[], causes: string[], format: NumberFormat): string {
  const competing = spec.kind === 'competing';
  const main = result.outcomes[0]!;
  const single = groups.length === 1;
  const kind = competing ? `Cumulative incidence curves of ${lower(causes[0]!)}` : spec.direction === 'survival' ? 'Kaplan–Meier survival curves' : 'Cumulative event curves';
  // The last of the reported times that every group reached, where the curves say most.
  const reached = Math.min(...result.groups.map((g) => g.last));
  const time = reportTimes(result, spec).findLast((t) => t <= reached);
  const at = (g: number) => percentText(valueAt(main, g, time!, result, spec), format).replace(/ \(.*$/, '%');
  const decimals = timeDecimals(Math.max(...result.groups.map((g) => g.last)));
  const medians = competing || result.groups.every((g) => Number.isNaN(g.quantile!.value)) ? '' : ` ${spec.quantile === 50 ? 'Median' : `Time to ${spec.quantile}%`}: ${
    result.groups.map((g, i) => `${single ? '' : `${groups[i]} `}${estimateText(g.quantile!, decimals, format, 'not reached').replace(/ \(.*$/, '')}`).join(', ')}${result.unit ? ` (${result.unit})` : ''}.`;
  const results = resultSentence(result, { ...spec, showTest: true, showHazard: true }, groups, causes, format);
  return `${single ? kind.replace('curves', 'curve') : `${kind} for ${list(groups)}`}.${
    time ? ` ${timeName(time, result, spec, format)}: ${groups.map((n, g) => `${single ? '' : `${n} `}${at(g)}`).join(', ')}.` : ''}${medians}${results ? ` ${results}` : ''}`;
}

