import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch, workFolder } from './support.mjs';

// Every graph the start screen offers goes through the same visit: open the
// example, take data out, undo, read the results, walk the settings, export.

test('every kind of graph', async (t) => {
  const folder = await workFolder(t);
  const d = await launch(folder);
  const { page } = d;
  const names = await page.locator('.card strong').allInnerTexts();
  assert.ok(names.length >= 9);
  assert.equal(new Set(names).size, names.length, 'two examples share a name');

  for (const [index, name] of names.entries()) {
    await t.test(name, async () => {
      await page.locator('.card', { has: page.getByText(name, { exact: true }) }).click();
      await page.getByRole('button', { name: 'Open the example' }).click();
      await page.waitForSelector('.workspace');
      const before = await d.figure();
      assert.ok(before.length > 20, 'the figure is empty');
      assert.doesNotMatch(before, /NaN|undefined|Infinity|\[object/);

      // The first rows go, and come back.
      await d.cell(0, 0).click();
      await page.keyboard.press('Shift+ArrowDown');
      await page.keyboard.press('Shift+Control+ArrowRight');
      await page.keyboard.press('Delete');
      assert.doesNotMatch(await d.figure(), /NaN|undefined|Infinity/);
      await page.keyboard.press('ControlOrMeta+z');
      await d.until(async () => (await d.figure()) === before, 'the figure as it was before');

      await page.getByRole('tab', { name: 'Results' }).click();
      const results = await page.locator('.results').innerText();
      assert.ok(results.length > 80, 'the results are empty');
      assert.doesNotMatch(results, /NaN|undefined|Infinity|\[object/);
      for (const tab of ['Graph', 'Style', 'Page']) await page.getByRole('tab', { name: tab }).click();

      const file = join(folder, `graph-${index}.pdf`);
      await d.saveAs(file);
      await page.keyboard.press('ControlOrMeta+e');
      await page.getByRole('radio', { name: /^PDF/ }).click();
      await page.locator('.dialog footer .button-primary').click();
      await page.getByText(`Exported “graph-${index}.pdf”`).waitFor({ timeout: 30000 });
      const pdf = await getDocument({ data: new Uint8Array(await readFile(file)), useSystemFonts: false, verbosity: 0 }).promise;
      assert.equal(pdf.numPages, 1);
      const words = (await (await pdf.getPage(1)).getTextContent()).items.map((i) => i.str).join('');
      const plain = (text) => text.replace(/\s/g, '').slice(0, 12);
      assert.ok(words.replace(/\s/g, '').includes(plain(await page.locator('.page svg text').first().textContent())), `missing from the PDF: ${await page.locator('.page svg text').first().textContent()} | ${words.slice(0, 200)}`);

      await page.getByRole('button', { name: 'Start screen' }).click();
      const leave = page.getByRole('button', { name: 'Don’t save' });
      await page.locator('.start').or(leave).first().waitFor();
      if (await leave.isVisible()) await leave.click();
      await page.waitForSelector('.start');
    });
    // Without a way back to the start screen every later graph would fail too.
    if (!(await page.locator('.start').isVisible())) break;
  }
  await d.close();
});
