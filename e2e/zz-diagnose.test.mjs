// Temporary: finds out why dragging a row fails on Windows. To be removed.
import { test } from 'node:test';
import { launch, workFolder } from './support.mjs';

test('diagnosis', { skip: process.platform === 'darwin' }, async (t) => {
  const d = await launch(await workFolder(t));
  const { page } = d;
  const state = async (label) => {
    const inside = await page.evaluate(() => {
      const heads = [...document.querySelectorAll('[data-row-head]')].slice(0, 4).map((e) => Math.round(e.getBoundingClientRect().y));
      const events = window.seen ?? [];
      window.seen = [];
      const grid = document.querySelector('[data-row-head]').closest('.grid');
      const box = grid.getBoundingClientRect();
      const under = document.elementFromPoint(12, heads[0] + 14);
      const undo = [...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? '').filter((l) => /^(Undo|Redo)/.test(l));
      return { heads, grid: [box.top, box.bottom, grid.scrollTop], under: `${under?.tagName} ${under?.className}`, undo, active: document.activeElement?.className, events };
    });
    const order = await Promise.all([0, 1, 2, 3].map((i) => d.text(i, 0)));
    console.error(`DIAG ${label} ${JSON.stringify({ ...inside, order })}`);
  };
  const drag = async (pause) => {
    const from = await page.locator('[data-row-head]').nth(0).boundingBox();
    const to = await page.locator('[data-row-head]').nth(2).boundingBox();
    const wait = () => (pause ? page.waitForTimeout(pause) : null);
    await page.mouse.move(from.x + 12, from.y + 14); await wait();
    await page.mouse.down(); await wait();
    await page.mouse.move(to.x + 12, to.y + 5, { steps: 4 }); await wait();
    await page.mouse.move(to.x + 12, to.y + to.height - 2, { steps: 4 }); await wait();
    await page.mouse.up();
  };
  await d.example('Meta-analysis from events');
  await page.evaluate(() => {
    window.seen = [];
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'gotpointercapture', 'dragstart', 'blur', 'focus', 'resize', 'keydown', 'keyup', 'scroll', 'contextmenu']) {
      window.addEventListener(type, (e) => window.seen.push([type, e.key ?? e.buttons ?? '', Math.round(e.clientX ?? 0), Math.round(e.clientY ?? 0), e.target?.className?.toString?.().slice(0, 20) ?? 'window'].join(' ')), true);
    }
  });
  const steps = async (pause) => {
    const wait = () => (pause ? page.waitForTimeout(pause) : null);
    await d.type(1, 1, 'abc'); await wait(); await state('typed abc');
    await d.figure();
    await page.locator('.notice-button').click();
    await page.getByText('“abc” is not a number').waitFor(); await wait();
    await page.keyboard.press('Escape'); await wait(); await state('notice closed');
    await d.cell(5, 5).click(); await wait(); await state('clicked 5,5');
    await page.keyboard.press('ControlOrMeta+z'); await wait(); await state('undone abc');
    await d.cell(0, 0).click(); await wait(); await state('clicked 0,0');
    await page.keyboard.press('Alt+ArrowDown'); await wait(); await state('Alt+Down');
    await page.keyboard.press('ControlOrMeta+z'); await wait();
    if (pause !== 1) await state('undone');
    await drag(0); await state('DRAGGED'); await page.waitForTimeout(300); await state('a moment later');
    await page.keyboard.press('ControlOrMeta+z');
  };
  for (const pause of [0, 1, 300, 0]) { console.error(`DIAG ======== pause ${pause}`); await steps(pause); }
  await d.close();
});
