// Temporary: finds out why dragging a row fails on Windows. To be removed.
import { test } from 'node:test';
import { launch, workFolder } from './support.mjs';

test('diagnosis', { skip: process.platform === 'darwin' }, async (t) => {
  const d = await launch(await workFolder(t));
  const { page } = d;
  const state = async (label) => {
    const window = await d.app.evaluate(({ BrowserWindow, screen }) => {
      const w = BrowserWindow.getAllWindows()[0];
      return { menu: w.isMenuBarVisible(), focused: w.isFocused(), maximized: w.isMaximized(), bounds: w.getBounds(), content: w.getContentBounds(), scale: screen.getPrimaryDisplay().scaleFactor, cursor: screen.getCursorScreenPoint() };
    });
    const inside = await page.evaluate(() => {
      const heads = [...document.querySelectorAll('[data-row-head]')].slice(0, 4).map((e) => Math.round(e.getBoundingClientRect().y));
      const events = window.seen ?? [];
      window.seen = [];
      return { size: [innerWidth, innerHeight, devicePixelRatio], heads, events };
    });
    const order = await Promise.all([0, 1, 2, 3].map((i) => d.text(i, 0)));
    console.error(`DIAG ${label} ${JSON.stringify({ window, ...inside, order })}`);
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
  await state('start');
  for (const pause of [0, 150]) {
    await drag(pause); await state(`plain drag, pause ${pause}`);
    await page.waitForTimeout(300); await state('a moment later');
    await page.keyboard.press('ControlOrMeta+z'); await state('undone');
  }
  await d.cell(0, 0).click();
  await page.keyboard.press('Alt+ArrowDown'); await state('Alt+Down');
  await page.keyboard.press('ControlOrMeta+z'); await state('undone');
  await drag(0); await state('drag after Alt'); await page.waitForTimeout(300); await state('a moment later');
  await d.close();
});
