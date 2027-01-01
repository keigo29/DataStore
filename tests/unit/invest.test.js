// 資産運用の計算（app/invest.js）
// invest-golden.json（架空の株価）：want は元のアプリ（keigo29/kabuka）のコードの答え（合図・重み・点数は今も同じ）。
// now は、変えたあとの式の答え。Ray（Python）も同じ答えになることを、あちらのテストで確かめる
const test = require('node:test');
const assert = require('node:assert/strict');
const Invest = require('../../app/invest.js');
const GOLD = require('./invest-golden.json');

const near = (a, b, m) => (b == null ? assert.equal(a, b, m) : assert.ok(Math.abs(a - b) < 1e-9, `${m}: ${a} と ${b}`));

for (const g of GOLD) {
  test(`合図・重み・点数は元のアプリと同じ、判定は変えたあとの式：${g.name}`, () => {
    for (const h of [1, 5]) {
      const p = Invest.predict(g, h), w = g.want['h' + h], now = g.now['h' + h];
      assert.deepEqual([p.score, p.max, p.parts.map(x => x.w), p.parts.map(x => x.s)], [w.score, w.max, w.w, w.sig], `${h}日先`);
      assert.deepEqual([p.test.w, p.test.total], [w.test.w, w.test.total]);
      assert.deepEqual([p.judge, p.test.taken], [now.judge, now.taken]);
      for (const k of ['acc', 'base', 'gain', 'hold']) near(p.test[k], now[k], k);
    }
    const l = Invest.longTerm(g), w = g.want.long;
    assert.deepEqual(l.parts.map(x => x.s), w.sig);
    assert.deepEqual([l.score, l.max, l.judge], [g.now.long.score, g.now.long.max, g.now.long.judge]);
    near(l.test.above, w.above, 'above'); near(l.test.below, w.below, 'below');
  });
}

test('点数が満点の半分に届かなければ様子見。正解率は、予測を出した日だけを手で数えたものと同じ', () => {
  for (const g of GOLD) for (const h of [1, 5]) {
    const p = Invest.predict(g, h), c = g.close, T = p.test, most = T.w.reduce((a, x) => a + x, 0), I = Invest.indicators(g);
    assert.equal(p.dir, Math.abs(p.score) < p.max / 2 ? 0 : Math.sign(p.score));
    const from = g.dates.indexOf(T.from); let n = 0, ok = 0, up = 0, eq = 1, pos = false;
    const dir = t => {
      const s = [Math.sign(c[t] - I.ma20[t]), Math.sign(I.ma20[t] - I.ma60[t]), Math.sign(I.macd[t] - I.sig[t]), I.rsi[t] < 30 ? 1 : I.rsi[t] > 70 ? -1 : 0, Math.abs(c[t] - I.ma20[t]) > 2 * I.sd20[t] ? Math.sign(I.ma20[t] - c[t]) : 0];
      const v = s.reduce((a, x, i) => a + x * T.w[i], 0); return Math.abs(v) < most / 2 ? 0 : Math.sign(v);
    };
    for (let t = from; t + h < c.length; t++) { const d = dir(t); if (d) { n++; if (c[t + h] > c[t]) up++; if ((c[t + h] > c[t]) === (d > 0)) ok++; } }
    for (let t = from; t + h < c.length; t += h) { const buy = dir(t) > 0; if (buy !== pos) eq *= 0.999; pos = buy; if (buy) eq *= c[t + h] / c[t]; }   // h 日ごとに決めて h 日持つ
    assert.equal(T.taken, n); near(T.acc, n ? ok / n : null, 'acc'); near(T.base, n ? up / n : null, 'base'); near(T.gain, eq - 1, 'gain');
  }
});

test('指数（会社の数字なし）は流れの向きだけ。数字のないルールは満点に入れない', () => {
  const up = { ...GOLD[0], fund: null, close: GOLD[0].close.map((v, i) => 1000 + i) }, down = { ...up, close: up.close.map((v, i) => 3000 - i) };
  assert.deepEqual([Invest.longTerm(up).judge, Invest.longTerm(up).max, Invest.longTerm(up).trend], ['流れは上向き', 1, true]);
  assert.equal(Invest.longTerm(down).judge, '流れは下向き');
  const F = { roe: 0.2, per: 10, pbr: 2, eqRatio: 0.05, sector: 'Financial Services', roeHist: [] };   // 配当・ROE の推移なし、金融なので自己資本比率も使わない
  const l = Invest.longTerm({ ...up, fund: F });
  assert.deepEqual([l.score, l.max, l.judge], [4, 5, '長く持つ候補']);
  assert.equal(Invest.longTerm({ ...up, fund: { per: 10 } }).judge, '様子見', '数字が半分もそろわなければ決めつけない');
});

test('値動きの幅は終値をはさみ、5日先のほうが広い', () => {
  const g = GOLD[0], c = g.close[g.close.length - 1], a = Invest.predict(g, 1).range, b = Invest.predict(g, 5).range;
  assert.ok(b[0] < a[0] && a[0] < c && c < a[1] && a[1] < b[1]);
});

test('短い・こわれたデータは使わない', () => {
  const g = GOLD[0];
  assert.equal(Invest.valid(g), true);
  assert.equal(Invest.valid({ ...g, close: g.close.slice(0, 100), dates: g.dates.slice(0, 100) }), false);
  assert.equal(Invest.valid({ ...g, close: g.close.map((v, i) => (i === 5 ? null : v)) }), false);
  assert.equal(Invest.valid({ ...g, dates: g.dates.slice(1) }), false);
  assert.equal(Invest.valid(null), false);
});

test('見本の銘柄も計算できる', () => {
  const d = Invest.demo('2027-01-01');
  assert.equal(d.stocks.every(Invest.valid), true);
  d.stocks.forEach(s => { Invest.predict(s, 1); Invest.longTerm(s); });
});
