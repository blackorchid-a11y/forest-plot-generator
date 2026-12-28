import type { ChartModule } from '@core/chart/contract';
import { editSeries } from '@core/chart/series';
import { agreementCompute, type AgreementResult } from './compute';
import { agreementDescribe } from './describe';
import { agreementLayout } from './layout';
import { agreementGallery } from './samples';
import { agreementRoles, type AgreementSpec, agreementSpec } from './spec';

export const agreement: ChartModule<AgreementSpec, AgreementResult> = {
  type: 'agreement',
  name: 'Bland–Altman plot',
  spec: agreementSpec,
  gallery: agreementGallery,
  roles: agreementRoles,
  compute: agreementCompute,
  compact: true,
  coloured: (r) => r.names,
  layout: agreementLayout,
  describe: agreementDescribe,
  editText: (spec, path, value) => {
    const groups = editSeries(spec.groups, path, value);
    return groups ? { ...spec, groups } : spec;
  }
};
