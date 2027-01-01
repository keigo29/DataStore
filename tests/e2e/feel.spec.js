// さわり心地：下のメニュー・見ていた位置・押せる範囲
const { test, expect } = require('@playwright/test');
const { TABS, PC, PHONE, watchErrors, openApp, openTab } = require('./helpers');

const pos = page => page.evaluate(() => (document.documentElement.classList.contains('wide') ? document.querySelector('#view').scrollTop : window.scrollY));
const scroll = (page, y) => page.evaluate(v => { if (document.documentElement.classList.contains('wide')) document.querySelector('#view').scrollTop = v; else window.scrollTo(0, v); }, y);

for (const [name, opt] of [['PC', PC], ['スマホ', PHONE]]) {
  test.describe(name, () => {
    test.use(opt);
    test('資産運用で期間・見方・銘柄を切りかえても、見ていた位置のまま', async ({ page }) => {
      const errs = watchErrors(page);
      await openApp(page); await openTab(page, 'invest');
      for (const sel of ['.ivRange button:first-child', '.ivMode button:nth-child(2)', '.ivMode button:last-child', '.ivStock:nth-child(2)']) {
        await scroll(page, 200);
        await page.evaluate(s => document.querySelector(s).click(), sel);   // 位置を動かさずに押す
        await page.waitForTimeout(100);
        expect(await pos(page), sel).toBe(200);
      }
      expect(errs).toEqual([]);
    });
    test('タブを移って戻ると前の位置、今のタブをもう一度押すと上', async ({ page }) => {
      await openApp(page); await openTab(page, 'invest');
      await scroll(page, 200);
      await openTab(page, 'habits');
      expect(await pos(page)).toBe(0);   // はじめて開くタブは上から
      await openTab(page, 'invest');
      expect(await pos(page)).toBe(200);
      await openTab(page, 'invest');
      expect(await pos(page)).toBe(0);
    });
  });
}

test.describe('スマホの下のメニュー', () => {
  test.use(PHONE);
  test('名前が見えて、横にずらさずにどのタブも開ける', async ({ page }) => {
    await openApp(page);
    await expect(page.locator('#tabs button b')).toHaveText(['ホーム', 'やること', 'カレンダー', 'ノート', 'その他']);
    for (const w of [320, 390]) {
      await page.setViewportSize({ width: w, height: 700 });
      const bad = await page.evaluate(() => [...document.querySelectorAll('#tabs button')].filter(b => { const r = b.getBoundingClientRect(), t = b.querySelector('b').getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.height < 44 || t.width > r.width || t.height < 10; }).length);
      expect(bad).toBe(0);
    }
    await page.click('#tabMore');
    const more = page.locator('.moreTabs button');
    const shown = await page.evaluate(() => [...document.querySelectorAll('#tabs [data-tab], .moreTabs [data-tab]')].map(b => b.dataset.tab).sort());
    expect(shown).toEqual([...TABS, 'sync'].sort());   // 抜けているタブがない
    for (const b of await more.all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.click('.moreTabs [data-tab="money"]');
    await expect(page.locator('#sheet')).toBeHidden();
    await expect(page.locator('#title')).toHaveText('お金');
    await expect(page.locator('#tabMore')).toHaveClass(/on/);
    await page.click('#tabs [data-tab="todo"]');
    await expect(page.locator('#tabMore')).not.toHaveClass(/on/);
  });

  test('やることの丸は、まわり44pxのどこを押しても反応し、となりの行は反応しない', async ({ page }) => {
    await openApp(page); await openTab(page, 'todo');
    const bad = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll('#view .trow .tchk').forEach((c, i) => {
        c.scrollIntoView({ block: 'center' });
        const r = c.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        for (const [dx, dy] of [[-21, 0], [21, 0], [0, -21], [0, 21], [-21, -21], [21, 21]]) if (document.elementFromPoint(x + dx, y + dy) !== c) out.push([i, dx, dy]);
      });
      return out;
    });
    expect(bad).toEqual([]);
    const c = page.locator('#view .trow:not(.done) .tchk').first(), n = await page.locator('#view .trow').count();
    await c.scrollIntoViewIfNeeded();
    const b = await c.boundingBox();
    await page.touchscreen.tap(b.x - 6, b.y + b.height / 2);   // 丸の少し外
    await expect(page.locator('#view .trow')).not.toHaveCount(n);
  });
});
