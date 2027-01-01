// 資産運用の計算（app/invest.js）。invest-golden.json は、元のアプリ（keigo29/kabuka）のコードに架空の株価を入れて出した答え
const test = require('node:test');
const assert = require('node:assert/strict');
const Invest = require('../../app/invest.js');
const GOLD = require('./invest-golden.json');

const near = (a, b, m) => (b == null ? assert.equal(a, b, m) : assert.ok(Math.abs(a - b) < 1e-9, `${m}: ${a} と ${b}`));

for (const g of GOLD) {
  test(`元のアプリと同じ答え：${g.name}`, () => {
    for (const h of [1, 5]) {
      const p = Invest.predict(g, h), w = g.want['h' + h];
      assert.deepEqual([p.score, p.max, p.parts.map(x => x.w), p.parts.map(x => x.s)], [w.score, w.max, w.w, w.sig], `${h}日先`);
      assert.deepEqual([p.test.w, p.test.total, p.test.taken, p.test.trades], [w.test.w, w.test.total, w.test.taken, w.test.trades]);
      for (const k of ['acc', 'base', 'gain', 'hold']) near(p.test[k], w.test[k], k);
    }
    const l = Invest.longTerm(g), w = g.want.long;
    assert.deepEqual([l.score, l.max, l.judge, l.parts.map(x => x.s)], [w.score, w.max, w.judge, w.sig]);
    near(l.test.above, w.above, 'above'); near(l.test.below, w.below, 'below');
  });
}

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
