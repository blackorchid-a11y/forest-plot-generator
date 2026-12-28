import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { launch, workFolder } from './support.mjs';

test('the window is sealed off', async (t) => {
  const folder = await workFolder(t);
  await writeFile(join(folder, 'evil.html'), '<h1>gone</h1>');
  const d = await launch(folder);
  const { page, app } = d;
  await d.example('Meta-analysis from events');

  await t.test('the page has no access to Node or Electron', async () => {
    assert.deepEqual(await page.evaluate(() => [typeof require, typeof process, typeof Buffer, typeof window.app.saveProject]),
      ['undefined', 'undefined', 'undefined', 'function']);
  });
  await t.test('text from data is drawn as text, never as markup', async () => {
    await d.type(0, 0, '<img src=x onerror=alert(1)>');
    assert.match(await d.figure(), /<img src=x/);
    assert.equal(await page.locator('.page img').count(), 0);
  });
  await t.test('it cannot be sent anywhere else', async () => {
    await page.evaluate((url) => { window.location.href = url; }, pathToFileURL(join(folder, 'evil.html')).href);
    await page.evaluate(() => { window.location.href = 'https://example.com/'; });
    await new Promise((r) => { setTimeout(r, 300); });
    assert.equal(page.url(), 'app://window/index.html');
    assert.match(await d.text(0, 0), /img src/);
  });
  await t.test('it cannot reach files outside the app or run injected scripts', async () => {
    const status = (path) => page.evaluate((p) => fetch(p).then((r) => r.status, () => 'blocked'), path);
    assert.equal(await status('app://window/..%2F..%2Fpackage.json'), 404);
    assert.equal(await status('https://example.com/'), 'blocked');
    const ran = await page.evaluate(() => {
      const s = document.createElement('script');
      s.textContent = 'window.injected = true';
      document.body.append(s);
      return Boolean(window.injected);
    });
    assert.equal(ran, false);
  });
  await t.test('no second window opens', async () => {
    await page.evaluate(() => { window.open('about:blank'); });
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  });
  // The refusals above are logged by the browser itself.
  await d.close({ expectProblems: true });
});
