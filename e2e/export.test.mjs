import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch, workFolder } from './support.mjs';

const MM = 72 / 25.4;

test('exporting', async (t) => {
  const folder = await workFolder(t);
  const d = await launch(folder);
  const { page } = d;
  await d.example('Trial subgroup analysis');
  const [width, height] = (await page.locator('.figure-size').innerText()).match(/[\d.]+/g).map(Number);

  const save = async (kind, file) => {
    await d.saveAs(join(folder, file));
    await page.keyboard.press('ControlOrMeta+e');
    await page.getByRole('radio', { name: new RegExp(`^${kind}`) }).click();
    await page.locator('.dialog footer .button-primary').click();
    await page.getByText(`Exported “${file}”`).waitFor({ timeout: 30000 });
    return readFile(join(folder, file));
  };

  await t.test('PDF: one page of the right size, real text, embedded fonts', async () => {
    const bytes = await save('PDF', 'figure.pdf');
    const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, verbosity: 0 }).promise;
    assert.equal(pdf.numPages, 1);
    const first = await pdf.getPage(1);
    const [, , w, h] = first.view;
    assert.ok(Math.abs(w / MM - width) < 0.3, `${w / MM} mm wide`);
    assert.ok(Math.abs(h / MM - height) < 0.8, `${h / MM} mm high`);
    const text = (await first.getTextContent()).items.map((i) => i.str).join(' ');
    assert.match(text, /Subgroup/);
    assert.match(bytes.toString('latin1'), /\/FontFile2/);
    assert.match(bytes.toString('latin1'), /\+Arimo-Bold/);
    assert.doesNotMatch(bytes.toString('latin1'), /\/Subtype\s*\/Image/);
  });

  await t.test('PNG and TIFF: the pixels and resolution asked for', async () => {
    const png = await save('PNG', 'figure.png');
    const expected = Math.round((width / 25.4) * 600);
    assert.equal(png.readUInt32BE(16), expected);
    const at = png.indexOf('pHYs');
    assert.equal(png.readUInt32BE(at + 4), Math.round(600 / 0.0254));
    const tiff = await save('TIFF', 'figure.tif');
    assert.equal(tiff.toString('latin1', 0, 2), 'II');
    assert.equal(tiff.readUInt32LE(18), expected);
  });

  await t.test('SVG: physical size and the font inside', async () => {
    const svg = (await save('SVG', 'figure.svg')).toString('utf8');
    assert.match(svg, new RegExp(`width="${width}(\\.\\d+)?mm"`));
    assert.match(svg, /@font-face/);
    assert.match(svg, /<title>/);
    assert.doesNotMatch(svg, /data-(target|edit|text)/);
  });

  await t.test('copying puts a picture on the clipboard', async () => {
    await page.keyboard.press('ControlOrMeta+e');
    await page.getByRole('button', { name: 'Copy as a picture' }).click();
    await page.getByText('Figure copied').waitFor();
    const types = await d.app.evaluate(async ({ clipboard }) => (await clipboard.read()).flatMap((item) => item.types));
    assert.ok(types.includes('image/png'), types.join());
    await page.keyboard.press('Escape');
  });

  await t.test('a journal size sets the width and is checked', async () => {
    await page.getByRole('tab', { name: 'Page' }).click();
    await page.getByLabel('For', { exact: true }).click();
    await page.getByRole('option', { name: /^PLOS.*mm/ }).first().click();
    await page.getByText('PLOS rules').waitFor();
    assert.notEqual(await page.locator('.figure-size').innerText(), `${width} × ${height} mm`);
  });
  await d.close();
});
