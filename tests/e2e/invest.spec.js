// 資産運用のタブ：公開されている株価（ここでは架空の株価）を読んで、予測を出す
const { test, expect } = require('@playwright/test');
const { PC, PHONE, watchErrors, mockGitHub, openApp, openTab } = require('./helpers');
const GOLD = require('../unit/invest-golden.json');

const HOST = 'https://raw.githubusercontent.com/keigo29/kabuka/**';
// 株価のふり。opt.down が true の間はつながらない
async function mockStocks(ctx, opt = {}) {
  const seen = [];
  await ctx.route(HOST, route => {
    const req = route.request(), f = decodeURIComponent(req.url().split('/').pop());
    seen.push({ method: req.method(), headers: req.headers(), body: req.postData() });
    if (opt.down) return route.abort();
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (f === 'index.json') return route.fulfill({ headers, json: { updated: new Date().toISOString(), stocks: GOLD.map(g => ({ code: g.code, name: g.name, file: g.code + '.json' })) } });
    const { want, ...d } = GOLD.find(g => g.code + '.json' === f);
    return opt.broken === d.code ? route.fulfill({ status: 404, headers, body: '' }) : route.fulfill({ headers, json: d });
  });
  return seen;
}

for (const [name, opt] of [['PC', PC], ['スマホ', PHONE]]) {
  test(`見本では架空の銘柄を出し、外へ取りに行かない（${name}）`, async ({ browser }) => {
    const ctx = await browser.newContext(opt); const page = await ctx.newPage();
    const errs = watchErrors(page), seen = await mockStocks(ctx);
    await openApp(page); await openTab(page, 'invest');
    await expect(page.locator('#title')).toHaveText('資産運用');
    await expect(page.locator('.ivStock')).toHaveCount(3);
    await expect(page.locator('.fLast')).toContainText('架空');
    expect(seen).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errs).toEqual([]);
    await ctx.close();
  });
}

test('株価を読んで、点数と判定を出す。銘柄と期間を切りかえられる', async ({ browser }) => {
  const ctx = await browser.newContext(PC); const page = await ctx.newPage();
  await mockGitHub(ctx, { 'Inbox.md': '# Inbox\n', 'Data/kakei.json': '{"accounts":[],"txs":[]}' });
  const errs = watchErrors(page), seen = await mockStocks(ctx);
  await openApp(page, { connect: true }); await openTab(page, 'invest');
  await expect(page.locator('.ivStock')).toHaveCount(3);
  await expect(page.locator('.ivJudge .ivTag')).toHaveText('様子見');   // −1 / 5：合図が弱い
  await expect(page.locator('.ivJudge')).toContainText('±3 以上');
  await expect(page.locator('.ivEnds b')).toHaveText('点数 −1');
  await page.click('.ivMode button:has-text("長く持つ")');
  await expect(page.locator('.ivEnds b')).toHaveText('点数 +2');
  await expect(page.locator('.ivRule')).toHaveCount(7);
  await page.click('.ivMode button:has-text("5日先")');
  await page.click('.ivStock:has-text("サンプルB")');
  await expect(page.locator('.ivJudge .ivTag')).toHaveText('様子見');
  await expect(page.locator('.ivTest')).toContainText('5日ごとに決めて5日持つ');
  await expect(page.locator('.ivRule')).toHaveCount(5);
  await expect(page.locator('.ivStock.on')).toContainText('サンプルB');
  await page.click('.ivMode button:has-text("次の営業日")');
  await page.click('.ivStock:has-text("サンプルC")');
  await expect(page.locator('.ivJudge .ivTag')).toHaveText('下がりそう');
  await page.click('.ivMode button:has-text("長く持つ")');   // 会社の数字なし
  await expect(page.locator('.ivJudge .ivTag')).toHaveText('流れは下向き');
  await expect(page.locator('.ivRule:has-text("使わない")')).toHaveCount(6);
  await expect(page.locator('.ivWarn')).toContainText('2026-10-16 で止まっています');
  // こちらのものは何も送らない
  expect(seen.every(r => r.method === 'GET' && !r.body && !r.headers.authorization && !r.headers.referer && !r.headers.cookie)).toBe(true);
  expect(errs).toEqual([]);
  await ctx.close();
});

test('つながらないとき：はじめは読み直しのボタン、2回目からは前の株価を出す', async ({ browser }) => {
  const ctx = await browser.newContext(PC); const page = await ctx.newPage();
  await mockGitHub(ctx, { 'Inbox.md': '# Inbox\n' });
  const opt = { down: true, broken: 'T2' }; await mockStocks(ctx, opt);
  await openApp(page, { connect: true }); await openTab(page, 'invest');
  await expect(page.locator('#view')).toContainText('株価を読めませんでした');
  opt.down = false;
  await page.click('#view button:has-text("読み直す")');
  await expect(page.locator('.ivStock')).toHaveCount(2);
  await expect(page.locator('#view')).toContainText('1銘柄は株価を読めなかった');
  opt.down = true;
  await page.reload(); await page.waitForTimeout(400); await openTab(page, 'invest');
  await expect(page.locator('.ivStock')).toHaveCount(2);
  await expect(page.locator('#view')).toContainText('前に読んだものを出しています');
  await ctx.close();
});

test('スマホ：右のほうの銘柄を押しても、横の位置がはじめに戻らない', async ({ browser }) => {
  const ctx = await browser.newContext(PHONE); const page = await ctx.newPage();
  await openApp(page); await openTab(page, 'invest');
  await page.locator('.ivStock').last().scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.locator('.ivStock').last().click();
  await expect(page.locator('.ivStock.on')).toContainText('見本の銀行');
  await expect(page.locator('.ivStock').last()).toBeInViewport({ ratio: 0.9 });
  await ctx.close();
});
