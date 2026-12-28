import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, workFolder } from './support.mjs';

test('working in the table and the figure', async (t) => {
  const d = await launch(await workFolder(t));
  const { page } = d;

  await t.test('the start screen finds graphs by what people call them', async () => {
    await page.getByLabel('Search graphs').fill('hazard ratio');
    assert.ok(await page.locator('.card').count() >= 1);
    await page.getByLabel('Search graphs').fill('zzz');
    await page.getByText('No graph matches').waitFor();
    await page.getByLabel('Search graphs').fill('');
  });

  await t.test('typing redraws the figure, and undo and redo follow', async () => {
    await d.example('Meta-analysis from events');
    await d.type(0, 1, '31');
    assert.equal(await d.text(0, 1), '31');
    assert.match(await d.figure(), /31 ?\/148/);
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await d.text(0, 1), '21');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+y');
    assert.equal(await d.text(0, 1), '31');
    await page.keyboard.press('ControlOrMeta+z');
  });

  await t.test('the first character typed is kept and arrow keys move on', async () => {
    await d.cell(2, 0).click();
    await page.keyboard.type('Zeta');
    await page.keyboard.press('ArrowDown');
    assert.equal(await d.text(2, 0), 'Zeta');
    assert.match(await d.cell(3, 0).getAttribute('class'), /grid-active/);
    await page.keyboard.press('ControlOrMeta+z');
  });

  await t.test('Escape leaves the cell as it was, F2 edits what is there', async () => {
    await d.cell(1, 0).click();
    await page.keyboard.type('nonsense');
    await page.keyboard.press('Escape');
    assert.equal(await d.text(1, 0), 'Berg 2012');
    await page.keyboard.press('F2');
    await page.keyboard.type('b');
    await page.keyboard.press('Tab');
    assert.equal(await d.text(1, 0), 'Berg 2012b');
    await page.keyboard.press('ControlOrMeta+z');
  });

  await t.test('a cell that is not a number is flagged, kept, and explained', async () => {
    await d.type(1, 1, 'abc');
    assert.equal(await d.text(1, 1), 'abc');
    assert.equal(await d.cell(1, 1).getAttribute('aria-invalid'), 'true');
    assert.match(await d.figure(), /Not estimable/);
    await page.locator('.notice-button').click();
    await page.getByText('“abc” is not a number').waitFor();
    await page.keyboard.press('Escape');
    await d.cell(5, 5).click();
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await d.text(1, 1), '14');
  });

  await t.test('the active row is shown whole, also just after a scroll', async () => {
    await d.cell(1, 0).click();
    await page.evaluate(() => new Promise((heard) => {
      document.querySelector('.grid').scrollTop = 23;
      requestAnimationFrame(() => requestAnimationFrame(heard));
    }));
    // Both in one go: the second key must not bring back where the table was before the first.
    const offsets = await page.evaluate(() => {
      const grid = document.querySelector('.grid');
      return ['', 'ArrowUp', 'ArrowDown'].map((key) => {
        if (key) grid.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        return grid.scrollTop;
      });
    });
    assert.deepEqual(offsets, [23, 0, 0]);
    for (let i = 0; i < 25; i += 1) await page.keyboard.press('ArrowDown');
    const [row, grid] = [await d.cell(25, 0).boundingBox(), await page.locator('.grid').boundingBox()];
    assert.ok(row.y >= grid.y + 50 && row.y + row.height <= grid.y + grid.height, 'the row is inside the table');
    await page.keyboard.press('ControlOrMeta+Home');
    await d.until(() => page.evaluate(() => document.querySelector('.grid').scrollTop === 0), 'the top of the table');
  });

  await t.test('rows move with the keyboard and with the mouse', async () => {
    await d.cell(0, 0).click();
    await page.keyboard.press('Alt+ArrowDown');
    assert.equal(await d.text(1, 0), 'Aldana 2009');
    await page.keyboard.press('ControlOrMeta+z');
    const from = await page.locator('[data-row-head]').nth(0).boundingBox();
    const to = await page.locator('[data-row-head]').nth(2).boundingBox();
    await page.mouse.move(from.x + 12, from.y + 14);
    await page.mouse.down();
    await page.mouse.move(to.x + 12, to.y + 5, { steps: 4 });
    await page.mouse.move(to.x + 12, to.y + to.height - 2, { steps: 4 });
    await page.mouse.up();
    assert.equal(await d.text(2, 0), 'Aldana 2009');
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await d.text(0, 0), 'Aldana 2009');
    // Let go in the same moment as the last movement.
    await page.mouse.move(from.x + 12, from.y + 14);
    await page.mouse.down();
    await Promise.all([page.mouse.move(to.x + 12, to.y + to.height - 2), page.mouse.up()]);
    await d.until(async () => (await d.text(2, 0)) === 'Aldana 2009', 'the row in its new place');
    await page.keyboard.press('ControlOrMeta+z');
  });

  await t.test('copy, paste, fill down and clear work on ranges', async () => {
    await d.cell(0, 1).click();
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('ControlOrMeta+c');
    await d.cell(12, 1).click();
    await page.keyboard.press('ControlOrMeta+v');
    await d.until(async () => (await d.text(13, 1)) === '14', 'the pasted cells');
    assert.equal(await d.text(12, 1), '21');
    await page.keyboard.press('ControlOrMeta+d');
    assert.equal(await d.text(13, 1), '21');
    await page.keyboard.press('Delete');
    assert.equal(await d.text(12, 1), '');
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('ControlOrMeta+z');
    assert.match(await page.locator('.data-count').innerText(), /^8 rows/);
  });

  await t.test('leaving a row out takes it out of the analysis', async () => {
    await d.cell(3, 0).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Leave row out' }).click();
    assert.doesNotMatch(await d.figure(), /Duarte 2015/);
    assert.match(await page.locator('.data-count').innerText(), /1 left out/);
    await page.keyboard.press('ControlOrMeta+z');
    assert.match(await d.figure(), /Duarte 2015/);
  });

  await t.test('clicking part of the figure opens its settings', async () => {
    await d.figureText('Favours drug').click();
    const section = page.locator('.section', { hasText: 'Direction labels' });
    await section.getByLabel('Left side').waitFor();
    assert.equal(await section.getByLabel('Left side').inputValue(), 'Favours drug');
  });

  await t.test('double-clicking text edits it in place', async () => {
    await d.figureText('Favours drug').dblclick();
    await page.locator('.text-editor').fill('Drug better');
    await page.keyboard.press('Enter');
    assert.match(await d.figure(), /Drug better/);
    // A study name in the figure is the cell of the table.
    await d.figureText('Aldana 2009').dblclick();
    await page.locator('.text-editor').fill('Aldana 2010');
    await page.keyboard.press('Enter');
    assert.equal(await d.text(0, 0), 'Aldana 2010');
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+z');
    assert.match(await d.figure(), /Favours drug/);
  });

  await t.test('settings change the figure and the results', async () => {
    await page.getByRole('tab', { name: 'Graph' }).click();
    await page.getByLabel('Measure', { exact: true }).click();
    await page.getByRole('option', { name: 'Odds ratio' }).first().click();
    assert.match(await d.figure(), /OR \(95% CI\)/);
    await page.getByRole('tab', { name: 'Results' }).click();
    await page.getByText('For the methods section').waitFor();
    assert.match(await page.locator('.results').innerText(), /restricted maximum likelihood/);
    await page.getByRole('tab', { name: 'Style' }).click();
    await page.getByRole('radio', { name: /Greyscale/ }).click();
    assert.equal(await page.getByRole('radio', { name: /Greyscale/ }).getAttribute('aria-checked'), 'true');
  });

  await t.test('a figure takes several graphs', async () => {
    await page.getByRole('button', { name: 'Add a graph' }).click();
    await page.locator('.dialog .card', { hasText: 'Meta-analysis from means' }).click();
    await page.getByRole('button', { name: 'Open the example' }).click();
    await d.until(async () => (await page.locator('.page g[data-target^="panel:"]').count()) === 2, 'two graphs');
    assert.match(await page.locator('.data-count').innerText(), /6 rows|7 rows|8 rows/);
    await page.keyboard.press('ControlOrMeta+z');
    await d.until(async () => (await page.locator('.page g[data-target^="panel:"]').count()) === 1, 'one graph again');
  });

  await d.close();
});
