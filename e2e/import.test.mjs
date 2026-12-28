import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import * as XLSX from 'xlsx';
import { launch, workFolder } from './support.mjs';

const ROWS = [
  ['Study', 'Lower CI', 'Odds Ratio', 'Upper CI', 'P-value', 'N', 'Group'],
  ['Trial A', 1.2, 1.5, 1.9, 0.001, 120, 'Adults'],
  ['Trial B', 0.9, 1.1, 1.4, 0.21, 80, 'Adults'],
  ['Trial C', 'N/A', '', 2.0, 'ns', 40, 'Children']
];

test('bringing data in', async (t) => {
  const folder = await workFolder(t);
  const at = (name) => join(folder, name);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Notes about this file']]), 'Read me');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['My review, 2024'], [], ...ROWS]), 'Data');
  await writeFile(at('sheet.xlsx'), XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
  await writeFile(at('swapped.csv'), 'Study;Lower CI;OR;Upper CI\nTrial Ñ;1,2;1,5;1,9\nTrial B;0,9;1,1;1,4\n');
  await writeFile(at('latin.csv'), Buffer.from('Study,OR (95% CI)\nMuñoz 2010,1.52 (1.20-1.90)\n', 'latin1'));
  // An OLE2 header followed by junk, which SheetJS rejects.
  await writeFile(at('corrupt.xls'), Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array(600).fill(7)]));

  const d = await launch(folder);
  const { page } = d;
  await d.blank('Risk factors or regression results');
  const start = async (file) => {
    await d.choose(at(file));
    await page.getByRole('button', { name: 'Import…' }).click();
    await page.locator('.drop-zone').click();
  };
  const finish = () => page.locator('.dialog footer .button-primary').click();

  await t.test('a CSV with other separators and another column order', async () => {
    await start('swapped.csv');
    await page.getByText('Check which column is which').waitFor();
    await finish();
    await d.until(async () => (await d.text(0, 0)) === 'Trial Ñ', 'the rows');
    assert.match(await d.figure(), /Trial Ñ[\s\S]*1\.5 \(1\.2–1\.9\)/);
  });

  await t.test('a workbook: choosing a sheet, skipping its title, keeping bad cells', async () => {
    await start('sheet.xlsx');
    // The sheet with the data is found by itself; the notes can still be chosen.
    await page.locator('.preview').getByText('Trial B').waitFor();
    await page.getByRole('combobox', { name: 'Sheet' }).click();
    await page.getByRole('option', { name: 'Read me' }).click();
    await page.locator('.preview').getByText('Notes about this file').waitFor();
    await page.getByRole('combobox', { name: 'Sheet' }).click();
    await page.getByRole('option', { name: 'Data' }).click();
    await page.locator('.preview').getByText('Trial B').waitFor();
    assert.equal(await page.getByLabel('Table starts in row').inputValue(), '3');
    assert.match(await page.locator('.dialog footer').innerText(), /Import 3 rows/);
    await finish();
    await d.until(async () => (await d.text(2, 0)) === 'Trial C', 'the rows');
    assert.equal(await d.text(2, 4), 'ns');
    assert.equal(await d.cell(2, 4).getAttribute('aria-invalid'), 'true');
    assert.match(await d.figure(), /Adults[\s\S]*Trial A[\s\S]*1\.5 \(1\.2–1\.9\)/);
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await d.text(0, 0), 'Trial Ñ');
  });

  await t.test('intervals in one column and an old text encoding', async () => {
    await start('latin.csv');
    await page.getByText('was split into the estimate').waitFor();
    await finish();
    await d.until(async () => (await d.text(0, 0)) === 'Muñoz 2010', 'the rows');
    assert.match(await d.figure(), /1\.52 \(1\.20–1\.90\)/);
  });

  await t.test('a file that cannot be read is explained and changes nothing', async () => {
    await start('corrupt.xls');
    await page.locator('.toast-error').waitFor();
    assert.match(await page.locator('.toast-error').innerText(), /Could not read “corrupt.xls”/);
    await page.keyboard.press('Escape');
    assert.equal(await d.text(0, 0), 'Muñoz 2010');
  });

  await t.test('pasting a whole table from a spreadsheet', async () => {
    await d.copy('Name\tHR\tLower\tUpper\r\nAge\t1.10\t1.02\t1.19\r\nSex\t0.95\t0.70\t1.30\r\n');
    await d.cell(0, 0).click();
    await page.keyboard.press('ControlOrMeta+v');
    await page.getByRole('button', { name: 'Replace the table' }).click();
    await d.until(async () => (await d.text(1, 0)) === 'Sex', 'the pasted table');
    assert.match(await d.figure(), /1\.10 \(1\.02–1\.19\)/);
  });

  await t.test('choosing what a column means', async () => {
    await page.locator('.grid-role').nth(1).click();
    await page.getByRole('menuitemcheckbox', { name: 'Not used in the graph' }).click();
    await page.getByText('Choose the column for').waitFor();
    await page.keyboard.press('ControlOrMeta+z');
    await page.getByText('Choose the column for').waitFor({ state: 'detached' });
  });
  await d.close();
});
