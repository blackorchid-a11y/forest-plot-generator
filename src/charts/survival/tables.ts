import type { StatTable } from '@core/chart/contract';
import type { Series } from '@core/chart/series';
import { formatCount, formatFixed, formatPlain, formatPValue, type NumberFormat } from '@core/format/numbers';
import type { CoxFit, GlobalTest } from '@core/stats/cox';
import { type Estimate, numberAtRisk } from '@core/stats/survival';
import type { Outcome, SurvivalResult } from './compute';
import type { SurvivalSpec } from './spec';
import { meanName, percentText, usedTimes, valueAt } from './statsBlock';
import { timeTicks } from './timeAxis';
import { capital, causeLabel, estimateText, HAZARD_NAMES, NOT_REACHED, percentLevel, TEST_NAMES, timeDecimals, unitName } from './wording';

// Every number behind the figure, for the Results tab.

/** Times worth a column: the ones asked for, or round ones across the follow-up. */
export function reportTimes(result: SurvivalResult, spec: SurvivalSpec): number[] {
  const own = usedTimes(spec);
  if (own.length) return own;
  return timeTicks(Math.max(...result.groups.map((g) => g.last)), result.unit, 7).ticks.filter((t) => t > 0);
}

export const groupName = (series: Pick<Series, 'label'>): string => series.label || 'All patients';

export function survivalTables(result: SurvivalResult, spec: SurvivalSpec, groups: readonly Series[], causes: readonly Series[], format: NumberFormat): StatTable[] {
  const competing = spec.kind === 'competing';
  const ci = `${percentLevel(spec)}% CI`;
  const decimals = timeDecimals(Math.max(...result.groups.map((g) => g.last)));
  const ratioDecimals = Math.max(2, spec.decimals ?? 2);
  const unit = result.unit ? ` (${result.unit})` : '';
  const names = groups.map(groupName);
  const several = groups.length > 1;
  const estimate = (e: Estimate, missing = NOT_REACHED) => estimateText(e, decimals, format, missing);
  const time = (t: number) => `${formatPlain(t, format)}${result.unit ? ` ${unitName(result.unit, t === 1 ? 1 : 2)}` : ''}`;
  const tables: StatTable[] = [];
  const of = (o: Outcome) => (competing ? causeLabel(causes[result.outcomes.indexOf(o)]!) : '');
  const titled = (title: string, o: Outcome) => (competing ? `${title}: ${of(o)}` : title);

  tables.push({
    title: 'Patients and follow-up',
    columns: ['Group', 'Patients', ...(competing ? result.outcomes.map(of) : ['Events']), 'Censored', ...(competing ? [] : [`Median time${unit} (${ci})`]), `Median follow-up${unit} (${ci})`],
    rows: result.groups.map((g, i) => [
      names[i]!, formatCount(g.n), ...result.outcomes.map((o) => formatCount(o.events[i]!)), formatCount(g.censored),
      ...(competing ? [] : [estimate(g.quartiles[1]!.estimate)]), estimate(g.followUp)
    ]),
    note: `${competing ? '' : 'NR, not reached. '}Median follow-up by the reverse Kaplan–Meier method.`
  });

  const times = reportTimes(result, spec);
  for (const outcome of result.outcomes) {
    tables.push({
      title: competing ? titled('Cumulative incidence, %', outcome) : spec.direction === 'survival' ? 'Survival, %' : 'Patients with the event, %',
      columns: ['Group', ...times.map((t) => `${time(t)} (${ci})`)],
      rows: names.map((name, g) => [name, ...times.map((t) => percentText(valueAt(outcome, g, t, result, spec), format, '–'))])
    });
  }

  if (several) for (const outcome of result.outcomes) tables.push(...comparison(outcome));
  if (several && !competing && result.groups.some((g) => g.mean)) {
    tables.push({
      title: `${meanName(result, format)}`,
      columns: ['Group', `Mean${unit} (${ci})`, `Difference (${ci})`, 'P'],
      rows: names.map((name, g) => {
        const d = result.meanDifferences.find((x) => x.group === g);
        const { mean } = result.groups[g]!;
        return [name, mean ? estimate(mean) : '–', g === result.reference ? 'Reference' : d ? estimate(d) : '–', d ? formatPValue(d.p, format) : ''];
      }),
      note: 'The area under the curve up to that time: how long patients lived without the event, on average, within that period.'
    });
  } else if (!competing && result.groups[0]!.mean) {
    tables.push({ title: meanName(result, format), columns: ['Group', `Mean${unit} (${ci})`], rows: [[names[0]!, estimate(result.groups[0]!.mean)]] });
  }
  if (!competing) {
    const own = [25, 50, 75].includes(spec.quantile) ? [] : [spec.quantile];
    tables.push({
      title: `Time by which a percentage of patients had the event${unit}`,
      columns: ['Group', ...['25%', '50% (median)', '75%', ...own.map((q) => `${q}%`)].map((c) => `${c} (${ci})`)],
      rows: result.groups.map((g, i) => [names[i]!, ...g.quartiles.map((q) => estimate(q.estimate)), ...own.map(() => estimate(g.quantile!))]),
      note: 'NR, not reached.'
    });
  }
  const last = Math.max(...result.groups.map((g) => g.last));
  const columns = [0, ...times.filter((t) => t > 0 && t <= last)];
  tables.push({
    title: 'Number at risk', columns: ['Group', ...columns.map(time)],
    rows: result.groups.map((g, i) => [names[i]!, ...columns.map((t) => formatCount(numberAtRisk(g.patients, t)))])
  });
  return tables;

  function comparison(outcome: Outcome): StatTable[] {
    const out: StatTable[] = [];
    const { test, trend, pairs, cox, subdistribution } = outcome;
    const name = TEST_NAMES[result.test].long;
    const chi = (t: GlobalTest) => [formatFixed(t.chi2, 2, format), String(t.df), formatPValue(t.p, format)];
    if (test) {
      out.push({
        title: titled('Comparison of the groups', outcome), columns: ['Test', 'χ²', 'df', 'P'],
        rows: [[capital(`${result.strata > 1 ? 'stratified ' : ''}${name}`), ...chi(test)],
          ...(trend ? [['Test for trend', ...chi(trend)]] : [])],
        note: trend ? 'The test for trend gives the groups the scores 1, 2, 3… in the order shown.' : undefined
      });
      if (test.observed && test.expected) {
        out.push({
          title: titled('Observed and expected events', outcome), columns: ['Group', 'Observed', 'Expected'],
          rows: names.map((n, g) => [n, formatFixed(test.observed![g]!, result.test === 'logrank' ? 0 : 1, format), formatFixed(test.expected![g]!, 1, format)]),
          note: result.test === 'logrank' ? 'Expected if the groups did not differ.' : 'Weighted as in the test above; expected if the groups did not differ.'
        });
      }
    }
    if (pairs.length) {
      const adjusted = spec.pairAdjust === 'none' ? null : spec.pairAdjust === 'holm' ? 'Holm' : 'Bonferroni';
      out.push({
        title: titled('Pairs of groups', outcome), columns: ['Groups', 'P', ...(adjusted ? [`Adjusted P (${adjusted})`] : [])],
        rows: pairs.map((x) => [`${names[x.a]!} vs ${names[x.b]!}`, formatPValue(x.p, format) || '–', ...(adjusted ? [formatPValue(x.adjusted, format) || '–'] : [])]),
        note: `Each pair by the ${name}${result.strata > 1 ? ', stratified' : ''}.${adjusted ? '' : ' Not adjusted for the number of comparisons.'}`
      });
    }
    const fits: [string, Pick<CoxFit, 'reference' | 'ratios' | 'missing'> | null][] = competing
      ? [[HAZARD_NAMES.subdistribution.long, subdistribution], [HAZARD_NAMES.cause.long, cox]] : [[HAZARD_NAMES.cox.long, cox]];
    for (const [title, fit] of fits) if (fit && (fit.ratios.length || fit.missing.length)) {
      const isCox = fit === cox;
      const check = isCox && cox.ratios.some((r) => r.proportional);
      out.push({
        title: titled(capital(title), outcome),
        columns: ['Group', `Ratio (${ci})`, 'P', ...(check ? ['P for proportional hazards'] : [])],
        rows: names.map((n, g) => {
          const r = fit.ratios.find((x) => x.group === g);
          return [n, r ? estimateText({ value: r.ratio, low: r.low, high: r.high }, ratioDecimals, format) : g === fit.reference ? '1 (reference)' : 'Not estimable',
            r ? formatPValue(r.p, format) : '', ...(check ? [r?.proportional ? formatPValue(r.proportional.p, format) : ''] : [])];
        }),
        note: isCox ? coxNote(cox) : 'Fine–Gray model. The ratio describes the effect on the cumulative incidence.'
      });
    }
    return out;
  }

  function coxNote(cox: CoxFit): string {
    const p = (t: GlobalTest) => `χ² = ${formatFixed(t.chi2, 2, format)}, df ${t.df}, P ${formatPValue(t.p, format).replace(/^(?=[\d.])/, '= ').replace(/^([<>])/, '$1 ')}`;
    return [
      `Cox model, ${spec.ties === 'efron' ? 'Efron' : 'Breslow'} method for ties${result.strata > 1 ? ', stratified' : ''}${competing ? '; other events count as censored' : ''}.`,
      cox.tests ? `Likelihood ratio test ${p(cox.tests.likelihood)}; Wald ${p(cox.tests.wald)}; score ${p(cox.tests.score)}.` : '',
      cox.proportional ? `Proportional hazards (Schoenfeld residuals): ${p(cox.proportional)}.` : ''
    ].filter(Boolean).join(' ');
  }
}
