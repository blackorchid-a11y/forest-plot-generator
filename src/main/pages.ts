import { randomUUID } from 'node:crypto';
import { join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { net, protocol } from 'electron';

// The app's own pages are served from app:// rather than file://, which gives
// them a real origin: workers, fonts and the content security policy all work
// as on the web, and nothing on disk outside the app folder can be reached.

export const APP_ORIGIN = 'app://window';
const PRINT_HOST = 'print';
const printPages = new Map<string, string>();

export const registerScheme = () => protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

export function serveApp() {
  const root = join(import.meta.dirname, '../renderer');
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    if (url.host === PRINT_HOST) {
      const html = printPages.get(url.pathname.slice(1));
      return html ? new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }) : new Response(null, { status: 404 });
    }
    const path = normalize(join(root, decodeURIComponent(url.pathname)));
    if (url.host !== 'window' || !path.startsWith(root + sep)) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(path).href);
  });
}

/** Makes a page available for one print. */
export function printPage(html: string): { url: string; done: () => void } {
  const id = randomUUID();
  printPages.set(id, html);
  return { url: `app://${PRINT_HOST}/${id}`, done: () => { printPages.delete(id); } };
}
