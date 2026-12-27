// Draws every example graph to PNG and SVG, to look at while working on one.
//   node tools/gallery.mjs [name-filter] [--out dir] [--width 174] [--grey] [--font tinos]
//     [--spec '{"level":0.9}'] (settings to change) [--name suffix] [--patterns]
// Each picture is checked for overlapping or cut-off text as well.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? fallback : args.splice(at, 2)[1];
};
const flag = (name) => {
  const at = args.indexOf(`--${name}`);
  if (at >= 0) args.splice(at, 1);
  return at >= 0;
};
const out = resolve(option('out', 'gallery-output'));
const widths = option('width', '174').split(',').map(Number);
const font = option('font', 'arimo');
const grey = flag('grey');
const patterns = flag('patterns');
const changes = JSON.parse(option('spec', '{}'));
const suffix = option('name', '');
const filter = args[0] ?? '';

const core = resolve('src/core');
const server = await createServer({
  configFile: false,
  logLevel: 'warn',
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  resolve: { alias: { '@core': core, '@charts': resolve('src/charts') } }
});
const load = (path) => server.ssrLoadModule(path);
const { allGalleryEntries, chartFor, panelFromGallery } = await load('/src/charts/registry.ts');
const { composeFigure } = await load('/src/core/figure/compose.ts');
const { DEFAULT_PAGE } = await load('/src/core/figure/types.ts');
const { DEFAULT_STYLE } = await load('/src/core/style.ts');
const { sceneToSvg } = await load('/src/core/scene/svg.ts');
const { checkScene } = await load('/src/core/scene/check.ts');

const face = (weight, style, file) => `@font-face{font-family:figure-${font};font-weight:${weight};font-style:${style};src:url(data:font/woff2;base64,${
  readFileSync(resolve('src/assets/fonts', `${font}-${file}.woff2`)).toString('base64')})}`;
const fontCss = [face(400, 'normal', '400'), face(700, 'normal', '700'), face(400, 'italic', '400i'), face(700, 'italic', '700i')].join('');

mkdirSync(out, { recursive: true });
// CHROMIUM lets a machine that already has a browser skip Playwright's download.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const page = await browser.newPage({ deviceScaleFactor: 2 });
for (const entry of allGalleryEntries().filter((e) => e.id.includes(filter))) {
  for (const widthMm of widths) {
    const { panel, dataset } = panelFromGallery(entry, { example: true });
    panel.spec = chartFor(panel.type).spec.read({ ...panel.spec, ...changes });
    const figure = {
      id: 'f', name: entry.name, title: '', page: { ...DEFAULT_PAGE, widthMm },
      style: { ...DEFAULT_STYLE, font, patterns, ...(grey ? { palette: 'grey' } : {}) }, panels: [panel]
    };
    const composed = composeFigure(figure, [dataset], chartFor);
    const svg = sceneToSvg(composed.scene, { fonts: 'embedded', fontCss });
    const name = `${entry.id}-${widthMm}${grey ? '-grey' : ''}${suffix && `-${suffix}`}`;
    writeFileSync(resolve(out, `${name}.svg`), svg);
    const scale = 96 / 72;
    await page.setViewportSize({ width: Math.ceil(composed.scene.width * scale), height: Math.ceil(composed.scene.height * scale) });
    await page.setContent(`<body style="margin:0">${svg}</body>`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: resolve(out, `${name}.png`) });
    const result = composed.results.get(panel.id);
    console.log(`${name}: ${result.empty ?? 'ok'}`, ...result.issues.map((i) => `\n  issue: ${i.message}`),
      ...composed.warnings.get(panel.id).map((w) => `\n  warning: ${w}`), ...checkScene(composed.scene).map((p) => `\n  PROBLEM: ${p.message}`));
    if (flag('describe') || process.env.DESCRIBE) console.log(chartFor(panel.type).describe(result, panel.spec, { style: figure.style }));
  }
}
await browser.close();
await server.close();
