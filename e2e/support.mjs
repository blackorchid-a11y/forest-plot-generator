// Drives the built app in a real window. On a machine without a display run
// the tests under `xvfb-run -a`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright';

const APP = resolve(import.meta.dirname, '..');
/** Set to an installed or packaged app to test that instead of the build in out/. */
const PACKAGED = process.env.E2E_APP;

/** A folder for one test file, removed when it ends. */
export async function workFolder(t) {
  const folder = await mkdtemp(join(tmpdir(), 'figure-app-'));
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));
  return folder;
}

/**
 * Starts the app with a profile of its own. Anything the page logs as an
 * error fails the test when the app is closed.
 */
export async function launch(folder, { profile = 'profile', files = [] } = {}) {
  const args = ['--no-sandbox', `--user-data-dir=${join(folder, profile)}`];
  const app = await _electron.launch(PACKAGED ? { executablePath: PACKAGED, args: [...args, ...files] } : { args: [...args, APP, ...files] });
  const page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.stack ?? String(e)));
  await page.waitForSelector('.start, .workspace');

  const cell = (row, column) => page.locator(`#cell-${row}-${column}`);
  const driver = {
    app, page, problems, cell,
    text: async (row, column) => (await cell(row, column).textContent()) ?? '',
    /** All text in the figure, in drawing order. */
    figure: async () => (await page.locator('.page svg text').allTextContents()).join(' '),
    figureText: (text) => page.locator('.page svg text', { hasText: text }).first(),
    /** The next save dialog answers with this path. */
    saveAs: (path) => app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: !filePath, filePath }); }, path),
    choose: (path) => app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: !file, filePaths: file ? [file] : [] }); }, path),
    copy: (text) => app.evaluate(({ clipboard }, value) => clipboard.writeText(value), text),
    async example(name) {
      await page.locator('.card', { hasText: name }).click();
      await page.getByRole('button', { name: 'Open the example' }).click();
      await page.waitForSelector('.workspace');
    },
    async blank(name) {
      await page.locator('.card', { hasText: name }).click();
      await page.getByRole('button', { name: 'Start with my data' }).click();
      await page.waitForSelector('.workspace');
    },
    async type(row, column, value) {
      await cell(row, column).click();
      await page.keyboard.type(value);
      await page.keyboard.press('Enter');
    },
    /** Waits until something holds, for effects that take a moment. */
    async until(check, what) {
      const end = Date.now() + 10000;
      for (;;) {
        if (await check()) return;
        if (Date.now() > end) assert.fail(`Never happened: ${what}`);
        await new Promise((r) => { setTimeout(r, 40); });
      }
    },
    /** Ends the app at once, as a crash or a power cut does. */
    async crash() {
      const process_ = app.process();
      const gone = new Promise((r) => { process_.once('exit', r); });
      // On Windows only the process itself would be killed, not the ones it started.
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(process_.pid), '/T', '/F']);
      else process_.kill('SIGKILL');
      await gone;
      await Promise.race([app.close().catch(() => {}), new Promise((r) => { setTimeout(r, 3000); })]);
    },
    async close({ expectProblems = false } = {}) {
      // exit() skips the question about unsaved work.
      await app.evaluate(({ app: a }) => { a.exit(0); }).catch(() => {});
      await app.close().catch(() => {});
      if (!expectProblems) assert.deepEqual(problems, []);
    }
  };
  return driver;
}
