// Units in column headings: "Troponin (ng/L)" is troponin, in ng/L.

const BRACKETS = /[([]([^()[\]]{1,14})[)\]]\s*$/;
const UNIT = new RegExp([
  '[/%°‰]', `^(${[
    '[kmcµμn]?m[²³23]?', 'k?g|mg|[µμ]g|ng|pg', '[mdcµμ]?L', '[mkh]?Pa', 'mm ?Hg|cm ?H2O|cm ?H₂O|bar', '[mµμnp]?mol|[mµμnp]M|mEq|m?Osm', '[munkµμ]?IU|[ku]?U',
    'm?s|sec|min|h|hours?|days?|weeks?|months?|years?', 'k?cal|kJ|kW|[mµμ]V|[mµμ]A|k?Hz|bpm|dB|HU|m?Gy|m?Sv', 'points?|steps|cells|copies'
  ].join('|')})$`
].join('|'), 'i');

/** What stands in brackets at the end of a heading, if it looks like a unit and not like any remark. */
export const unitOf = (heading: string): string => {
  const inside = BRACKETS.exec(heading)?.[1]?.trim() ?? '';
  // Other single letters are more often names, as in "Reader (A)"; D is the dioptre.
  return UNIT.test(inside) || inside === 'D' ? inside : '';
};

export const withoutUnit = (heading: string): string => (unitOf(heading) ? heading.replace(BRACKETS, '').trim() : heading.trim());
