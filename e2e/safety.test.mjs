// Ways to lose work, each of which has to be impossible.
import assert from 'node:assert/strict';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { launch, workFolder } from './support.mjs';

const EXAMPLE = 'Meta-analysis from published results';
const save = (d) => d.page.keyboard.press('ControlOrMeta+s');
const isDirty = async (d) => (await d.page.locator('[title="Unsaved changes"]').count()) > 0;
const read = (path) => readFile(path, 'utf8').catch(() => '');

async function saved(d, path) {
  await d.saveAs(path);
  await save(d);
  await d.until(async () => (await read(path)) && !(await isDirty(d)), 'the save');
  await d.saveAs(null);
}

/** Closes the window as the user does. Answers the question about unsaved work with this button. */
const closeWindow = (d, answer) => d.app.evaluate(({ BrowserWindow, dialog }, response) => new Promise((done) => {
  let asked = false;
  dialog.showMessageBox = async () => { asked = true; return { response }; };
  const [window] = BrowserWindow.getAllWindows();
  window.once('closed', () => done({ asked, closed: true }));
  setTimeout(() => done({ asked, closed: false }), 4000);
  window.close();
}), answer);

test('work is never lost', async (t) => {
  await t.test('a file that cannot be opened is not saved over', async (s) => {
    const folder = await workFolder(s);
    const [a, b] = [join(folder, 'a.medfig'), join(folder, 'b.medfig')];
    const d = await launch(folder);
    await d.example(EXAMPLE);
    await d.type(0, 0, 'Project A');
    await saved(d, a);
    const damaged = (await read(a)).slice(0, -20);
    await writeFile(b, damaged);
    await d.choose(b);
    await d.page.keyboard.press('ControlOrMeta+o');
    await d.page.getByText('This file is damaged').waitFor();
    await d.type(1, 0, 'More work on A');
    await save(d);
    await d.until(async () => (await read(a)).includes('More work on A'), 'the save');
    assert.equal(await read(b), damaged);
    await d.close();
  });

  await t.test('a cell still being typed is saved, and asked about', async (s) => {
    const folder = await workFolder(s);
    const file = join(folder, 'a.medfig');
    const d = await launch(folder);
    await d.example(EXAMPLE);
    await saved(d, file);
    await d.cell(2, 0).click();
    await d.page.keyboard.type('Half typed');
    await save(d);
    await d.until(async () => (await read(file)).includes('Half typed'), 'the save');
    await d.cell(3, 0).click();
    await d.page.keyboard.type('Also typed');
    assert.deepEqual(await closeWindow(d, 2), { asked: true, closed: false });
    assert.equal(await d.text(3, 0), 'Also typed');
    await d.close();
  });

  await t.test('closes without a question when everything is saved', async (s) => {
    const folder = await workFolder(s);
    const d = await launch(folder);
    await d.example(EXAMPLE);
    await saved(d, join(folder, 'a.medfig'));
    const answer = await closeWindow(d, 2).catch(() => ({ asked: false, closed: true }));
    assert.deepEqual(answer, { asked: false, closed: true });
    await d.close();
  });

  await t.test('edits made while a save runs stay unsaved', async (s) => {
    const folder = await workFolder(s);
    const file = join(folder, 'a.medfig');
    const d = await launch(folder);
    await d.example(EXAMPLE);
    await d.type(0, 0, 'First');
    await d.app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = () => new Promise((done) => { setTimeout(() => done({ canceled: false, filePath }), 1500); });
    }, file);
    await save(d);
    await d.type(3, 0, 'Typed meanwhile');
    await d.until(async () => read(file), 'the save');
    await d.page.getByText('Saved “a.medfig”.').waitFor();
    assert.doesNotMatch(await read(file), /Typed meanwhile/);
    assert.ok(await isDirty(d));
    await d.close();
  });

  await t.test('unsaved work of a crash is kept until answered', async (s) => {
    const folder = await workFolder(s);
    const file = join(folder, 'a.medfig');
    const copy = join(folder, 'profile', 'recovery.json');
    let d = await launch(folder);
    await d.example(EXAMPLE);
    await saved(d, file);
    await d.type(0, 0, 'Lost work');
    await d.until(async () => (await read(copy)).includes('Lost work'), 'the recovery copy');
    d.app.process().kill('SIGKILL');
    await d.app.close().catch(() => {});

    // Opening another file goes past the start screen, which offers it.
    d = await launch(folder, { files: [file] });
    await d.page.getByText('from last time was not saved').waitFor();
    await d.type(4, 0, 'A new edit');
    await d.until(async () => (await read(copy)).includes('A new edit'), 'the new recovery copy');
    await d.page.getByRole('button', { name: 'Restore it' }).click();
    await d.page.getByRole('button', { name: 'Don’t save' }).click();
    await d.until(async () => (await d.text(0, 0)) === 'Lost work', 'the lost work');
    await d.close();
  });

  await t.test('comes back after the page itself crashes', async (s) => {
    const folder = await workFolder(s);
    const d = await launch(folder);
    await d.example(EXAMPLE);
    await d.type(0, 0, 'Before');
    await d.until(async () => (await read(join(folder, 'profile', 'recovery.json'))).includes('Before'), 'the recovery copy');
    const title = await d.app.evaluate(({ BrowserWindow }) => new Promise((done) => {
      const [window] = BrowserWindow.getAllWindows();
      window.webContents.once('did-finish-load', () => { setTimeout(async () => {
        const text = await window.webContents.executeJavaScript('document.body.innerText');
        done({ title: window.getTitle(), offered: text.includes('Your last work was not saved.') });
      }, 1500); });
      window.webContents.forcefullyCrashRenderer();
    }));
    assert.deepEqual(title, { title: 'Forest Plot Generator', offered: true });
    await d.close({ expectProblems: true });
  });

  await t.test('a project from a newer version keeps its file', async (s) => {
    const folder = await workFolder(s);
    const [a, b] = [join(folder, 'a.medfig'), join(folder, 'b.medfig')];
    const d = await launch(folder);
    await d.example(EXAMPLE);
    await saved(d, a);
    const newer = JSON.stringify({ ...JSON.parse(await read(a)), version: 99 });
    await writeFile(a, newer);
    await d.choose(a);
    await d.page.keyboard.press('ControlOrMeta+o');
    await d.page.getByText('saved by a newer version').waitFor();
    await d.type(0, 0, 'Edited');
    await saved(d, b);
    assert.equal(await read(a), newer);
    assert.match(await read(b), /Edited/);
    await d.close();
  });

  await t.test('putting a removed graph back keeps later edits, and dialogs close with their project', async (s) => {
    const folder = await workFolder(s);
    const file = join(folder, 'a.medfig');
    const d = await launch(folder);
    const { page } = d;
    await d.example(EXAMPLE);
    await page.getByRole('button', { name: 'Add a graph' }).click();
    await page.locator('.dialog .card', { hasText: 'Meta-analysis from means' }).click();
    await page.getByRole('button', { name: 'Open the example' }).click();
    const graphs = () => page.locator('.page g[data-target^="panel:"]').count();
    await d.until(async () => (await graphs()) === 2, 'the second graph');
    await page.getByRole('tab', { name: 'Page' }).click();
    await page.getByRole('button', { name: 'Remove' }).nth(1).click();
    await d.type(0, 0, 'Kept edit');
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
    await d.until(async () => (await graphs()) === 2, 'the graph to come back');
    await page.locator('.page g[data-target^="panel:"]').first().click({ position: { x: 5, y: 5 }, force: true });
    await d.until(async () => /Kept edit/.test(await d.figure()), 'the later edit');
    await saved(d, file);
    assert.ok((await stat(file)).size > 100);
    await d.close();
  });
});
