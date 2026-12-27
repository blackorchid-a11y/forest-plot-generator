// Units in column headings: "Troponin (ng/L)" is troponin, in ng/L.

const BRACKETS = /[([]([^()[\]]{1,14})[)\]]\s*$/;
const UNIT = /[/%°]|^(k?g|mg|[µμ]g|ng|pg|[mkcµμ]?m|mmHg|m?mol|[munµμ]?IU|[ku]?U|m?s|min|h|days?|weeks?|months?|years?|points?|m?L|dB|HU|bpm)$/i;

/** What stands in brackets at the end of a heading, if it looks like a unit and not like any remark. */
export const unitOf = (heading: string): string => {
  const inside = BRACKETS.exec(heading)?.[1]?.trim() ?? '';
  return UNIT.test(inside) ? inside : '';
};

export const withoutUnit = (heading: string): string => (unitOf(heading) ? heading.replace(BRACKETS, '').trim() : heading.trim());
