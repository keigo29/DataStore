const { test, expect } = require('@playwright/test');
const { watchErrors, mockGitHub } = require('./helpers');

// 通知のまね：出した中身を window.__sent にためる
const fakeNotification = () => {
  window.__sent = [];
  window.Notification = class { constructor(title, o) { window.__sent.push({ title, body: o.body }); } static permission = 'granted'; static requestPermission() { return Promise.resolve('granted'); } };
};

test('予定の10分前に1回だけ通知する', async ({ page, context }) => {
  const errs = watchErrors(page);
  await page.clock.install({ time: new Date('2026-11-10T09:00:00+09:00') });
  await page.addInitScript(fakeNotification);
  await mockGitHub(context, { '2026-11-10.md': '## 予定\n- 10:00-11:00 朝会\n- 15:00 面談\n' });
  await page.goto('./');
  await page.evaluate(() => localStorage.setItem('ws-notes.config', JSON.stringify({ owner: 'me', repo: 'notes', token: 'test', notify: true })));
  await page.reload();
  await page.clock.runFor(60_000);
  expect(await page.evaluate(() => window.__sent)).toEqual([]);
  await page.clock.fastForward('50:00');
  await page.clock.runFor(120_000);
  const sent = await page.evaluate(() => window.__sent);
  expect(sent.map(s => s.title)).toEqual(['朝会']);
  expect(sent[0].body).toContain('10:00〜11:00');
  expect(errs).toEqual([]);
});
