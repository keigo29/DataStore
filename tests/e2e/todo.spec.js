// やること：消す（PC は行の削除ボタン、スマホは押して出る画面の「削除」。どちらも2回押すと消える）
const { test, expect } = require('@playwright/test');
const { PC, PHONE, watchErrors, mockGitHub, openApp, openTab } = require('./helpers');

const files = () => ({ 'Inbox.md': '# Inbox\n\n- [ ] 牛乳を買う\n- [ ] 本を返す\n- [x] 終わったこと\n' });

test('PC：行の削除ボタンを2回押すと、その行がノートから消える', async ({ browser }) => {
  const ctx = await browser.newContext(PC); const page = await ctx.newPage();
  const gh = await mockGitHub(ctx, files());
  const errs = watchErrors(page);
  await openApp(page, { connect: true });
  await page.waitForTimeout(800);
  await openTab(page, 'todo');
  await page.locator('.navCard button:has-text("すべて")').click();   // 日付なしのやることも出す
  const row = page.locator('.task:has-text("牛乳を買う")');
  await row.hover();
  const del = row.locator('.tdel');
  await del.click();
  await expect(del).toHaveText('本当に削除');
  expect(gh.remote.get('Inbox.md').text).toContain('牛乳を買う');        // 1回目では消えない
  await del.click();
  await expect.poll(() => gh.remote.get('Inbox.md').text).toBe('# Inbox\n\n- [ ] 本を返す\n- [x] 終わったこと\n');
  await expect(page.locator('.task:has-text("牛乳を買う")')).toHaveCount(0);
  expect(errs).toEqual([]);
  await ctx.close();
});

test('スマホ：やることを押して出る画面の「削除」で消える', async ({ browser }) => {
  const ctx = await browser.newContext(PHONE); const page = await ctx.newPage();
  const gh = await mockGitHub(ctx, files());
  const errs = watchErrors(page);
  await openApp(page, { connect: true });
  await page.waitForTimeout(800);
  await openTab(page, 'todo');
  await page.locator('.trow:has-text("本を返す") .ttl').click();
  const del = page.locator('#sheetIn .btn.danger');
  await del.click();
  await expect(del).toContainText('本当に削除');
  await del.click();
  await expect.poll(() => gh.remote.get('Inbox.md').text).toBe('# Inbox\n\n- [ ] 牛乳を買う\n- [x] 終わったこと\n');
  await expect(page.locator('.trow:has-text("本を返す")')).toHaveCount(0);
  expect(errs).toEqual([]);
  await ctx.close();
});
