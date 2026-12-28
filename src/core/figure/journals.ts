// Figure sizes journals ask for, each read from the publisher's own page (the
// link is kept so the app can show it). Journals change these and individual
// titles can differ, so the app presents them as a starting point.

export interface PageSize {
  id: string;
  label: string;
  widthMm: number;
}

export interface JournalPreset {
  id: string;
  name: string;
  sizes: PageSize[];
  maxHeightMm?: number;
  /** Text size range at final size, in points. */
  minTextPt?: number;
  maxTextPt?: number;
  /** For line drawings such as these graphs. */
  dpi: number;
  note?: string;
  source: string;
}

const size = (id: string, label: string, widthMm: number): PageSize => ({ id, label, widthMm });

export const JOURNALS: JournalPreset[] = [
  {
    id: 'aha', name: 'AHA journals (Circulation, Stroke…)', dpi: 1200, minTextPt: 8, maxTextPt: 10,
    sizes: [size('1', '1 column', 82.5), size('1.5', '1½ columns', 127), size('2', '2 columns', 172.7)],
    source: 'https://www.ahajournals.org/figure-guidelines'
  },
  {
    id: 'bmc', name: 'BMC (BioMed Central)', dpi: 300, maxHeightMm: 225,
    sizes: [size('1', 'Half page', 85), size('2', 'Full page', 170)],
    source: 'https://bmcmedimaging.biomedcentral.com/submission-guidelines/preparing-your-manuscript'
  },
  {
    id: 'cell', name: 'Cell Press', dpi: 1000, minTextPt: 6, maxTextPt: 8, maxHeightMm: 200,
    sizes: [size('1', '1 column', 85), size('1.5', '1½ columns', 114), size('2', 'Full width', 174)],
    source: 'https://www.cell.com/information-for-authors/figure-guidelines'
  },
  {
    id: 'elsevier', name: 'Elsevier journals', dpi: 1000, minTextPt: 7,
    sizes: [size('1', '1 column', 90), size('1.5', '1½ columns', 140), size('2', '2 columns', 190)],
    source: 'https://www.elsevier.com/authors/policies-and-guidelines/artwork-and-media-instructions/artwork-sizing'
  },
  {
    id: 'frontiers', name: 'Frontiers', dpi: 300, minTextPt: 8,
    sizes: [size('1', '1 column', 85), size('2', '2 columns', 180)],
    source: 'https://www.frontiersin.org/guidelines/author-guidelines'
  },
  {
    id: 'jama', name: 'JAMA Network', dpi: 600,
    sizes: [size('min', 'Minimum width', 127), size('2', 'Wide', 178)],
    note: 'Asks for figures at least 5 inches (127 mm) wide, in Arial, and redraws many graphs itself.',
    source: 'https://jamanetwork.com/DocumentLibrary/InstructionsForAuthors/TechnicalRequirementsforFigures.pdf'
  },
  {
    id: 'nature', name: 'Nature', dpi: 300, minTextPt: 5, maxTextPt: 7, maxHeightMm: 170,
    sizes: [size('1', '1 column', 89), size('1.5', '1½ columns', 120), size('2', '2 columns', 183)],
    source: 'https://www.nature.com/nature/for-authors/final-submission'
  },
  {
    id: 'plos', name: 'PLOS', dpi: 300, minTextPt: 8, maxTextPt: 12, maxHeightMm: 222,
    sizes: [size('text', 'Text column', 132), size('2', 'Full width', 190.5)],
    note: 'Accepts TIFF or EPS, in Arial, Times or Symbol.',
    source: 'https://journals.plos.org/plosmedicine/s/figures'
  },
  {
    id: 'pnas', name: 'PNAS', dpi: 1000, minTextPt: 6, maxTextPt: 12, maxHeightMm: 225,
    sizes: [size('1', '1 column', 87), size('1.5', '1½ columns', 114), size('2', '2 columns', 178)],
    source: 'https://www.pnas.org/pb-assets/authors/digitalart-1675347574760.pdf'
  },
  {
    id: 'science', name: 'Science', dpi: 300, maxHeightMm: 227,
    sizes: [size('1', '1 column', 90), size('2', '2 columns', 184)],
    source: 'https://www.science.org/content/page/instructions-authors-revised-research-articles'
  },
  {
    id: 'springer', name: 'Springer journals', dpi: 1200, minTextPt: 8, maxTextPt: 12, maxHeightMm: 234,
    sizes: [size('1', '1 column', 84), size('1.5', '1½ columns', 129), size('2', '2 columns', 174)],
    source: 'https://www.springer.com/gp/authors-editors/journal-author/journal-author-helpdesk/preparation/1276'
  }
];

/** Sizes that do not belong to a journal. */
export const GENERAL_SIZES: PageSize[] = [
  size('column', 'One column', 85), size('page', 'Page width', 174), size('a4', 'A4 portrait', 210), size('slide', 'Slide, 16:9', 254)
];

/** "nature:2" -> its journal and size. */
export function findPreset(id: string): { journal: JournalPreset; size: PageSize } | null {
  const [journalId, sizeId] = id.split(':');
  const journal = JOURNALS.find((j) => j.id === journalId);
  const found = journal?.sizes.find((s) => s.id === sizeId);
  return journal && found ? { journal, size: found } : null;
}
