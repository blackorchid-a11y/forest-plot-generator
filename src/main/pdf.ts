import { BrowserWindow } from 'electron';
import { printPage } from './pages';

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Prints one figure to a PDF page of exactly its own size, with its fonts embedded. */
export async function makePdf(
  { svg, fontCss, title, widthPt, heightPt }: { svg: string; fontCss: string; title: string; widthPt: number; heightPt: number }
): Promise<Uint8Array> {
  if (![widthPt, heightPt].every((v) => Number.isFinite(v) && v > 0 && v < 15000)) throw new Error('The page size is not valid.');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:">
<title>${escape(title)}</title><style>${fontCss}
@page{size:${widthPt}pt ${heightPt}pt;margin:0}
html,body{margin:0;padding:0;background:transparent}
svg{display:block;width:${widthPt}pt;height:${heightPt}pt}</style></head><body>${svg}</body></html>`;
  const page = printPage(html);
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try {
    await window.loadURL(page.url);
    // Printing before the fonts are ready would embed the fallback instead.
    await window.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    return await window.webContents.printToPDF({
      preferCSSPageSize: true, printBackground: true, margins: { top: 0, bottom: 0, left: 0, right: 0 },
      pageSize: { width: widthPt / 72, height: heightPt / 72 }, pageRanges: '1'
    });
  } finally {
    page.done();
    window.destroy();
  }
}
