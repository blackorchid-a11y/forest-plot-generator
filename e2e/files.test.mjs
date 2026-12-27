import assert from 'node:assert/strict';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { launch, workFolder } from './support.mjs';

test('saving, opening and recovering', async (t) => {
  const folder = await workFolder(t);
  const saved = join(folder, 'My figure.medfig');
  let d = await launch(folder);

  await t.test('saves, marks the project clean, and saves again without asking', async () => {
    await d.example('Meta-analysis from published results');
    await d.type(0, 0, 'Edited 2020');
    await d.page.locator('[title="Unsaved changes"]').waitFor();
    await d.saveAs(saved);
    await d.page.keyboard.press('ControlOrMeta+s');
    await d.page.locator('[title="Unsaved changes"]').waitFor({ state: 'detached' });
    assert.match(await readFile(saved, 'utf8'), /Edited 2020/);
    await d.saveAs(null);
    await d.type(1, 0, 'Second edit');
    await d.page.keyboard.press('ControlOrMeta+s');
    await d.until(async () => (await readFile(saved, 'utf8')).includes('Second edit'), 'the second save');
    // The file is there a moment before the window hears of it.
    await d.until(async () => (await d.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle())) === 'My figure – Forest Plot Generator', 'a title without the mark');
  });

  await t.test('asks before leaving unsaved work', async () => {
    await d.type(2, 0, 'Not saved');
    await d.page.getByRole('button', { name: 'Start screen' }).click();
    await d.page.getByText('Save changes to “My figure”?').waitFor();
    await d.page.getByRole('button', { name: 'Cancel' }).click();
    assert.equal(await d.text(2, 0), 'Not saved');
    await d.page.getByRole('button', { name: 'Start screen' }).click();
    await d.page.getByRole('button', { name: 'Don’t save' }).click();
    await d.page.waitForSelector('.start');
    assert.doesNotMatch(await readFile(saved, 'utf8'), /Not saved/);
  });

  await t.test('opens it again from the recent files', async () => {
    await d.page.getByRole('button', { name: /^My figure/ }).click();
    await d.page.waitForSelector('.workspace');
    assert.equal(await d.text(1, 0), 'Second edit');
  });

  await t.test('offers unsaved work back after a crash', async () => {
    await d.type(0, 0, 'Before the crash');
    const copy = join(folder, 'profile', 'recovery.json');
    await d.until(async () => (await readFile(copy, 'utf8').catch(() => '')).includes('Before the crash'), 'the recovery copy');
    d.app.process().kill('SIGKILL');
    await d.app.close().catch(() => {});
    d = await launch(folder);
    await d.page.getByText('Your last work was not saved.').waitFor();
    await d.page.getByRole('button', { name: 'Restore it' }).click();
    await d.page.waitForSelector('.workspace');
    assert.equal(await d.text(0, 0), 'Before the crash');
    await d.page.locator('[title="Unsaved changes"]').waitFor();
    await d.saveAs(join(folder, 'restored'));
    await d.page.keyboard.press('ControlOrMeta+s');
    await d.page.locator('[title="Unsaved changes"]').waitFor({ state: 'detached' });
    assert.ok((await stat(join(folder, 'restored.medfig'))).size > 100);
    await d.until(async () => !(await readFile(copy, 'utf8').catch(() => '')), 'the recovery copy to go');
  });
  await d.close();

  await t.test('opens version 3 projects without touching them', async () => {
    const old = join(folder, 'old.json');
    const text = JSON.stringify({
      version: '2.0', globalSettings: { mainTitle: 'Near one', layout: 'vertical', plotWidth: 800, plotHeight: 600 },
      plots: [{
        id: 1, title: 'Plot 1', settings: {}, data: [
          { id: 1, variable: 'Row A', or: 0.97, lowerCI: 0.95, upperCI: 0.99, group: 'Section', color: 'auto', position: 1 },
          { id: 2, variable: 'Row B', or: 1.0, lowerCI: 0.97, upperCI: 1.03, group: 'Section', color: 'auto', position: 2 }
        ]
      }]
    });
    await writeFile(old, text);
    // Given on the command line, as when a file is double-clicked.
    d = await launch(folder, { profile: 'other', files: [old] });
    await d.page.waitForSelector('.workspace');
    await d.page.getByText('Opened from an earlier version').waitFor();
    assert.match(await d.figure(), /Near one[\s\S]*Row A[\s\S]*0\.97 \(0\.95–0\.99\)/);
    await d.type(0, 0, 'Changed');
    await d.saveAs(join(folder, 'converted.medfig'));
    await d.page.keyboard.press('ControlOrMeta+s');
    await d.until(() => stat(join(folder, 'converted.medfig')).then(() => true, () => false), 'the new file');
    // The file is there a moment before the window hears of it, and until then leaving asks a question.
    await d.page.locator('[title="Unsaved changes"]').waitFor({ state: 'detached' });
    assert.equal(await readFile(old, 'utf8'), text);
  });

  await t.test('says what is wrong with a file it cannot open', async () => {
    const broken = join(folder, 'broken.medfig');
    await writeFile(broken, '{"plots": [');
    await d.choose(broken);
    await d.page.keyboard.press('ControlOrMeta+o');
    await d.page.getByText('This file is damaged').waitFor();
    assert.equal(await d.text(0, 0), 'Changed');
  });
  await d.close();
});
