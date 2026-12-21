// ヘルスのタブ：デイリーノートの体重・ヘルスケアの CSV・筋トレの CSV を読む／体重を書く
const { test, expect } = require('@playwright/test');
const { PC, PHONE, watchErrors, mockGitHub, openApp, openTab, today } = require('./helpers');

const dayPath = k => `${k.replace(/-/g, '/')}/デイリー.md`;
const addDays = (k, n) => { const d = new Date(k + 'T00:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test('見本のデータで表示できる（スマホ）', async ({ browser }) => {
  const ctx = await browser.newContext(PHONE); const page = await ctx.newPage();
  const errs = watchErrors(page);
  await openApp(page); await openTab(page, 'health');
  await expect(page.locator('.hKpis .fKpi')).toHaveCount(6);
  expect(await page.locator('.hDots i').count()).toBeGreaterThan(5);
  expect(await page.locator('.fRec').count()).toBeGreaterThan(0);
  expect(errs).toEqual([]);
  await ctx.close();
});

test('ノートと CSV から数字を出し、体重をデイリーノートに書く', async ({ browser }) => {
  const ctx = await browser.newContext(PC); const page = await ctx.newPage();
  const t = today(), y = addDays(t, -1);
  const files = {
    [dayPath(y)]: '---\ntags: [日誌]\n---\n## やること\n\n## メモ\n- 体重 71.0kg [[減量]]\n',
    'Projects/減量.md': '---\ncolor: "#ff7a1a"\n---\n- 仮の目標：**67kg（2027-02-28）**\n',
    'Templates/デイリー.md': '## やること\n- \n## メモ\n- \n',
    'Data/health/health.csv': `date,weight_kg,body_fat_pct,sleep_min,steps,resting_hr,active_kcal\n${y},,,420,9000,58,300\n`,
    'Data/kintore/sets.csv': `date,start,session_id,effort,exercise,muscle_group,bodyweight,set_no,kind,weight_kg,reps,rir,assisted,e1rm_kg,volume_kg,note\n${y},19:00,a,,ベンチプレス,胸,0,1,normal,75,5,,0,87.5,375,"メモ, カンマあり"\n${y},19:00,a,,ベンチプレス,胸,0,2,normal,70,5,,0,81.7,350,\n`,
  };
  const gh = await mockGitHub(ctx, files);
  const errs = watchErrors(page);
  await openApp(page, { connect: true });
  await page.waitForTimeout(800);
  await openTab(page, 'health');
  await expect(page.locator('.fKpi:has-text("体重") .fVal')).toContainText('71.0');
  await expect(page.locator('.fKpi:has-text("目標まで") .fVal')).toContainText('4.0');
  await expect(page.locator('.fKpi:has-text("歩数") .fVal')).toContainText('9,000');
  await expect(page.locator('.fCat:has-text("ベンチプレス")')).toContainText('1RM 87.5kg');
  await expect(page.locator('.fRec').first()).toContainText('725kg');
  // 体重を書く → 今日のデイリーノート（テンプレートから作る）の「メモ」に入る
  await page.click('.fBar button:has-text("体重を書く")');
  await page.fill('#sheetIn .inp >> nth=0', '70.4');
  await page.click('#sheetIn .shBtns .btn.primary');
  await expect.poll(() => gh.remote.get(dayPath(t))?.text || '').toContain('## メモ\n- 体重 70.4kg [[減量]]');
  expect(gh.remote.get(dayPath(t)).text).not.toMatch(/## メモ\n- 体重 70.4kg \[\[減量\]\]\n- \n/);
  await expect(page.locator('.fKpi:has-text("体重") .fVal')).toContainText('70.7');   // 2日の平均
  // 同じ日にもう一度書くと、行を書きかえる
  await page.click('.fBar button:has-text("体重を書く")');
  await page.fill('#sheetIn .inp >> nth=0', '70.2');
  await page.click('#sheetIn .shBtns .btn.primary');
  await expect.poll(() => gh.remote.get(dayPath(t))?.text || '').toContain('- 体重 70.2kg');
  expect((gh.remote.get(dayPath(t)).text.match(/体重/g) || []).length).toBe(1);
  expect(errs).toEqual([]);
  await ctx.close();
});

test('睡眠の質：内訳から点数を出す・時間帯に切りかえる', async ({ browser }) => {
  const ctx = await browser.newContext(PC); const page = await ctx.newPage();
  const t = today(), D = n => addDays(t, -n);
  const head = 'date,weight_kg,body_fat_pct,sleep_min,steps,resting_hr,active_kcal,sleep_deep_min,sleep_core_min,sleep_rem_min,sleep_awake_min,bed_time,wake_time';
  const good = d => `${d},,,420,,,,70,250,100,10,23:00,06:10`;
  const csv = [head, good(D(4)), good(D(3)), good(D(2)), `${D(1)},,,300,,,,30,240,30,40,23:00,04:40`, good(D(0))].join('\n') + '\n';
  await mockGitHub(ctx, { 'Inbox.md': '# Inbox\n', 'Data/health/health.csv': csv });
  const errs = watchErrors(page);
  await openApp(page, { connect: true });
  await page.waitForTimeout(800);
  await openTab(page, 'health');
  const card = page.locator('.sCard');
  await expect(card.locator('.sDetail .sBig')).toContainText('100');          // 今朝：7時間・深い17%・レム24%・10分・いつもどおり
  await expect(card.locator('.sStat:has-text("寝た時刻") b')).toHaveText('23:00');
  await expect(card.locator('.sPlot.line path.sL')).toHaveCount(4);              // はじめは1日ごとの線（深い・ノンレム・レム・途中で起きた）
  await expect(card.locator('.sLegend')).toContainText('ノンレム');
  await card.locator('.hSeg button:has-text("積み上げ")').click();
  await card.locator('.sCol').nth(-2).click();                                // きのうの朝：5時間・深い10%・レム10%・40分
  await expect(card.locator('.sDetail .sBig')).toContainText('24');
  await expect(card.locator('.sWhy')).toContainText('7時間まで あと 2:00');
  await card.locator('.hSeg button:has-text("時間帯")').click();
  await expect(page.locator('.sCard .sRange')).toHaveCount(5);
  expect(errs).toEqual([]);
  await ctx.close();
});

test('睡眠の1晩の流れ：sleep.csv から段ごとのブロックを出す・前の晩へ', async ({ browser }) => {
  const ctx = await browser.newContext(PHONE); const page = await ctx.newPage();
  const t = today(), y = addDays(t, -1), yy = addDays(t, -2);
  const night = (d, p) => [`${d},${p}T23:30,${d}T00:30,core`, `${d},${d}T00:30,${d}T01:30,deep`, `${d},${d}T01:30,${d}T02:00,rem`, `${d},${d}T02:00,${d}T02:10,awake`, `${d},${d}T02:10,${d}T06:30,core`];
  const head = 'date,weight_kg,body_fat_pct,sleep_min,steps,resting_hr,active_kcal,sleep_deep_min,sleep_core_min,sleep_rem_min,sleep_awake_min,bed_time,wake_time';
  await mockGitHub(ctx, {
    'Inbox.md': '# Inbox\n',
    'Data/health/health.csv': [head, `${y},,,410,,,,60,320,30,10,23:30,06:30`, `${t},,,410,,,,60,320,30,10,23:30,06:30`].join('\n') + '\n',
    'Data/health/sleep.csv': ['date,start,end,stage', ...night(y, yy), ...night(t, y)].join('\n') + '\n',
  });
  const errs = watchErrors(page);
  await openApp(page, { connect: true });
  await page.waitForTimeout(800);
  await openTab(page, 'health');
  const card = page.locator('.sCard');
  await expect(card.locator('.sSeg')).toHaveCount(5);                       // はじめから「1晩」
  await expect(card.locator('.sNavT b')).toHaveText('6時間50分');
  await expect(card.locator('.sHAx span').first()).toHaveText('23:00');
  await expect(card.locator('.sNavB').nth(1)).toBeDisabled();
  await card.locator('.sNavB').first().click();                             // 前の晩
  await expect(card.locator('.sNavB').first()).toBeDisabled();
  await expect(card.locator('.sSeg')).toHaveCount(5);
  await card.locator('.hSeg button:has-text("線")').click();
  await expect(card.locator('.sPlot.line')).toBeVisible();
  expect(errs).toEqual([]);
  await ctx.close();
});

test('気分：ホームの顔で書く・ひとことつきで書く・TEDDY が書いた行も読む', async ({ browser }) => {
  const ctx = await browser.newContext(PHONE); const page = await ctx.newPage();
  const t = today(), y = addDays(t, -1);
  const gh = await mockGitHub(ctx, {
    'Inbox.md': '# Inbox\n',
    'Templates/デイリー.md': '## やること\n- \n## メモ\n- \n',
    [`${y.replace(/-/g, '/')}/TEDDY メモ.md`]: '---\ntags: [日誌]\n---\n- 気分 2/5 寝不足\n- 気分：4\n',
  });
  const errs = watchErrors(page);
  await openApp(page, { connect: true });
  await page.waitForTimeout(800);
  await page.locator('.mdW .mdF').nth(3).click();                          // 🙂 良い
  await expect.poll(() => gh.remote.get(dayPath(t))?.text || '').toContain('## メモ\n- 気分 4/5\n');
  await expect(page.locator('.mdW .mdF.on')).toHaveCount(1);
  await openTab(page, 'health');
  await page.click('.fBar button:has-text("気分を書く")');
  await page.locator('#sheetIn .mdF').nth(4).click();
  await page.fill('#sheetIn .inp', '散歩した');
  await page.click('#sheetIn .shBtns .btn.primary');
  await expect.poll(() => gh.remote.get(dayPath(t))?.text || '').toContain('- 気分 4/5\n- 気分 5/5 散歩した');
  await expect(page.locator('.fKpi:has-text("気分") .fVal')).toContainText('3.8');   // きのう 3.0・今日 4.5
  await expect(page.locator('.mdRec').first()).toContainText('散歩した');
  await expect(page.locator('.mdRec:has-text("寝不足")')).toHaveCount(1);
  expect(errs).toEqual([]);
  await ctx.close();
});

test('頭痛：頭痛予測アプリが書いた「- 頭痛：あり／なし」を読む', async ({ browser }) => {
  const ctx = await browser.newContext(PHONE); const page = await ctx.newPage();
  const t = today(), D = n => addDays(t, -n);
  const files = { 'Inbox.md': '# Inbox\n' };
  [['あり', 300], ['なし', 450], ['あり', 330], ['なし', 480]].forEach(([v, sl], i) => { files[dayPath(D(i))] = `## やること\n\n## メモ\n- 頭痛：${v}\n`; });
  files['Notes/頭痛の調べもの.md'] = '- 頭痛：あり\n';   // その日のノートでなければ数えない
  files['Data/health/health.csv'] = 'date,weight_kg,body_fat_pct,sleep_min,steps,resting_hr,active_kcal\n' + [300, 450, 330, 480].map((sl, i) => `${D(i)},,,${sl},,,`).join('\n') + '\n';
  await mockGitHub(ctx, files);
  const errs = watchErrors(page);
  await openApp(page, { connect: true });
  await page.waitForTimeout(800);
  await openTab(page, 'health');
  const card = page.locator('.hdCard');
  await expect(card.locator('.hdStrip .yes')).toHaveCount(2);
  await expect(card.locator('.hdStrip .no')).toHaveCount(2);
  await expect(card.locator('.hMini')).toContainText('2日 / 記録 4日');
  await expect(card.locator('.hMini')).toContainText('50%');
  await expect(card.locator('.mdCmp:has-text("睡眠")')).toContainText('あり 5:15');
  await expect(card.locator('.mdCmp:has-text("睡眠")')).toContainText('なし 7:45');
  await expect(card.locator('.hdRec')).toHaveCount(2);
  await expect(card.locator('.hdF:has-text("睡眠が6時間未満") .hdTag')).toHaveText('まだ日数が足りません');   // 2日ずつしかない
  expect(errs).toEqual([]);
  await ctx.close();
});

test('頭痛の要因・トリガー分析：気圧の下がりを読み、差の大きい順に出す', async ({ browser }) => {
  const ctx = await browser.newContext(PC); const page = await ctx.newPage();
  const t = today(), D = n => addDays(t, -n);
  const files = { 'Inbox.md': '# Inbox\n' };
  // 気圧が大きく下がった4日は3日が頭痛、ほかの6日は1日だけ
  const rows = [[2.4, 'あり'], [0.3, 'なし'], [1.8, 'あり'], [0.2, 'なし'], [0.5, 'あり'], [2.0, 'あり'], [0.1, 'なし'], [1.6, 'なし'], [0.4, 'なし'], [0.6, 'なし']];
  rows.forEach(([pd, v], i) => { files[dayPath(D(i))] = `## メモ\n- 頭痛：${v}（気圧の下がり ${pd}hPa・リスク ${Math.round(pd * 20)}）\n`; });
  await mockGitHub(ctx, files);
  const errs = watchErrors(page);
  await openApp(page, { connect: true });
  await page.waitForTimeout(800);
  await openTab(page, 'health');
  const top = page.locator('.hdCard .hdF').first();
  await expect(top).toContainText('気圧が3時間で1.5hPa以上下がった');
  await expect(top).toContainText('頭痛 3 / 4日（75%）');
  await expect(top).toContainText('頭痛 1 / 6日（17%）');
  await expect(top.locator('.hdTag')).toHaveText('トリガーの可能性が高い');
  await expect(page.locator('.hdCard')).toContainText('記録が 10日 なので、まだ目安です');
  expect(errs).toEqual([]);
  await ctx.close();
});

test('頭痛の強さと薬：頭痛予測アプリの行から読んで、ます目の濃さ・まとめ・最近の頭痛に出す', async ({ browser }) => {
  const ctx = await browser.newContext(PC); const page = await ctx.newPage();
  const t = today(), D = n => addDays(t, -n);
  await mockGitHub(ctx, {
    'Inbox.md': '# Inbox\n',
    [dayPath(D(0))]: '## メモ\n- 頭痛：あり（強さ 強い・14:00から・薬 効いた・気圧の下がり 2.1hPa・リスク 42）\n',
    [dayPath(D(1))]: '## メモ\n- 頭痛：あり（強さ 軽い・薬 効かなかった）\n',
    [dayPath(D(2))]: '## メモ\n- 頭痛：あり（強さ ふつう・薬なし）\n',
    [dayPath(D(3))]: '## メモ\n- 頭痛：あり\n',                       // 前の版（強さなし）
    [dayPath(D(4))]: '## メモ\n- 頭痛：なし（気圧の下がり 0.3hPa・リスク 6）\n',
  });
  const errs = watchErrors(page);
  await openApp(page, { connect: true });
  await page.waitForTimeout(800);
  await openTab(page, 'health');
  const card = page.locator('.hdCard');
  await expect(card.locator('.hdStrip .yes.lv3')).toHaveCount(1);
  await expect(card.locator('.hdStrip .yes.lv1')).toHaveCount(1);
  await expect(card.locator('.hdLv')).toContainText('軽い 1日');
  await expect(card.locator('.hdLv')).toContainText('強い 1日');
  await expect(card.locator('.hdLv')).toContainText('強さの記録なし 1日');
  await expect(card.locator('.hdMed')).toContainText('薬を飲んだ 2日のうち、効いた 1日・効かなかった 1日（効いた割合 50%）');
  await expect(card.locator('.hdRec').first()).toContainText('頭痛あり・強い・14:00から・薬 効いた');
  expect(errs).toEqual([]);
  await ctx.close();
});

test('体組成：Data/bodycomp.json を読んで、標準範囲・部位ごと・前回との差を出す', async ({ browser }) => {
  const ctx = await browser.newContext(PC); const page = await ctx.newPage();
  const rec = (date, w, fat, mus) => ({ date, time: '18:00', device: 'テスト機', weight_kg: w, body_fat_pct: fat, muscle_mass_kg: mus, bmr_kcal: 1600, visceral_fat_level: 4,
    muscle_by_part: { trunk_kg: 25.0, left_arm_kg: 2.8, right_arm_kg: 2.9, left_leg_kg: 10.0, right_leg_kg: 10.1 }, muscle_score_by_part: { trunk: 0, left_arm: 1, right_arm: 1, left_leg: 2, right_leg: 2 },
    fat_by_part: { trunk_pct: 15.0, trunk_kg: 5.0 }, fat_score_by_part: { trunk: -1 },
    standard_ranges: { weight_kg: [55, 75], body_fat_pct: [11, 22], muscle_mass_kg: [48, 58] }, body_type: '見本の判定', note: '見本のメモ' });
  await mockGitHub(ctx, { 'Inbox.md': '# Inbox\n', 'Data/bodycomp.json': JSON.stringify({ version: 1, records: [rec('2026-01-10', 66.0, 15.0, 52.0), rec('2026-01-01', 65.0, 16.0, 51.5)] }) });
  const errs = watchErrors(page);
  await openApp(page, { connect: true });
  await page.waitForTimeout(800);
  await openTab(page, 'health');
  const c = page.locator('.bcCard');
  await expect(c).toContainText('2回目の測定');
  await expect(c.locator('.bcRow:has-text("体重")')).toContainText('66.0 kg +1.0');
  await expect(c.locator('.bcRow:has-text("体脂肪率")')).toContainText('標準のまん中');
  await expect(c.locator('.bcRow:has-text("体脂肪率")')).toContainText('−1.0');
  await expect(c.locator('.bcParts')).toContainText('左脚');
  await expect(c.locator('.bcParts')).toContainText('（+2）');
  await expect(c.locator('.bcParts')).toContainText('15.0%・5.0kg（-1）');
  await expect(c).toContainText('1,600kcal');
  await expect(c).toContainText('見本のメモ');
  await expect(c.locator('.bcTrend > div')).toHaveCount(3);
  expect(errs).toEqual([]);
  await ctx.close();
});

test('体組成：評価が文字（InBody の「標準」「低」）・部位の脂肪が kg だけ・2けたの kg でも出す', async ({ browser }) => {
  const ctx = await browser.newContext(PC); const page = await ctx.newPage();
  await mockGitHub(ctx, { 'Inbox.md': '# Inbox\n', 'Data/bodycomp.json': JSON.stringify({ version: 1, records: [{ date: '2026-02-01', weight_kg: 66, muscle_by_part: { left_arm_kg: 3.65, trunk_kg: 28.6 }, muscle_score_by_part: { left_arm: '標準' }, fat_by_part: { left_arm_kg: 0.4 }, fat_score_by_part: { left_arm: '低' } }] }) });
  const errs = watchErrors(page);
  await openApp(page, { connect: true });
  await page.waitForTimeout(800);
  await openTab(page, 'health');
  const t = page.locator('.bcCard .bcParts');
  await expect(t).toContainText('3.65kg（標準）');
  await expect(t).toContainText('28.6kg');
  await expect(t).toContainText('0.4kg（低）');
  expect(errs).toEqual([]);
  await ctx.close();
});

test('体組成：機械がちがう前回とは、体重だけ差を出す', async ({ browser }) => {
  const ctx = await browser.newContext(PC); const page = await ctx.newPage();
  await mockGitHub(ctx, { 'Inbox.md': '# Inbox\n', 'Data/bodycomp.json': JSON.stringify({ version: 1, records: [
    { date: '2026-01-01', device: '機械A', weight_kg: 70, muscle_mass_kg: 60 }, { date: '2026-02-01', device: '機械B', weight_kg: 68, muscle_mass_kg: 57 }] }) });
  await openApp(page, { connect: true });
  await page.waitForTimeout(800);
  await openTab(page, 'health');
  const c = page.locator('.bcCard');
  await expect(c.locator('.bcRow:has-text("体重")')).toContainText('−2.0');
  await expect(c.locator('.bcRow:has-text("筋肉量")')).toContainText('57.0 kg');
  await expect(c.locator('.bcRow:has-text("筋肉量")')).not.toContainText('−3.0');
  await ctx.close();
});

test('健康診断：Data/checkup.json を読んで、判定・基準から外れた項目・前回との差を出す', async ({ browser }) => {
  const ctx = await browser.newContext(PC); const page = await ctx.newPage();
  const rec = (date, ldl) => ({ date, kind: '一般健診', groups: [
    { name: '脂質代謝', grade: 'C', items: [{ name: 'LDLコレステロール', value: ldl, unit: 'mg/dL', low: 60, high: 119, ref: '60〜119' }, { name: 'HDLコレステロール', value: 70, unit: 'mg/dL', low: 40, ref: '40〜' }] },
    { name: '糖代謝', grade: 'A', items: [{ name: '尿糖', text: '−', ref: '−' }] },
    { name: '胸部X線', grade: 'A', items: [] }] });
  await mockGitHub(ctx, { 'Inbox.md': '# Inbox\n', 'Data/checkup.json': JSON.stringify({ version: 1, records: [rec('2026-03-01', 150), rec('2025-03-01', 140)] }) });
  const errs = watchErrors(page);
  await openApp(page, { connect: true });
  await page.waitForTimeout(800);
  await openTab(page, 'health');
  const c = page.locator('.ckCard');
  await expect(c).toContainText('2回目');
  await expect(c.locator('.ckSum')).toContainText('基準から外れた項目 1つ（2項目中）');
  await expect(c.locator('.ckGroup:has-text("脂質代謝") .ckGrade')).toContainText('C 経過観察');
  await expect(c.locator('.ckRow:has-text("LDL")')).toContainText('前回から +10');
  await expect(c.locator('.ckRow:has-text("LDL")')).toContainText('基準より高い');
  await expect(c.locator('.ckRow:has-text("HDL")')).toContainText('基準の中');
  await expect(c.locator('.ckRow:has-text("尿糖")')).toContainText('−');
  await expect(c.locator('.ckGroup:has-text("胸部X線")')).toContainText('判定だけ');
  expect(errs).toEqual([]);
  await ctx.close();
});
