// 資産運用のタブの計算（株の予測帳 keigo29/kabuka と同じ式）。画面には触らない
// ・テクニカル指標の5つのルール × 重み（過去の株価で242通りを試して選ぶ）で、上がりそうか下がりそうかを点数にする
// ・長く持つ場合は、会社の数字（ROE・PER など）と200日平均の7つのルール
// ・Ray（actionwithvoice の desk/ray/kabu.py）にも同じ式がある。変えるときは両方直す（tests/unit/invest-golden.json で同じ答えかを確かめる）
// ds: { code, name, unit, dates: ['YYYY-MM-DD'…], close: [数…], fund: {…}|null }
const Invest = (() => {
  const BASE = 'https://raw.githubusercontent.com/keigo29/kabuka/main/site/data/';
  const FIRST = 60, MIN_DAYS = 200, FEE = 0.1;   // FEE：売り買い1回の手数料（%）

  // ---------- 指標 ----------
  function sma(c, k) { const o = Array(c.length).fill(null); let s = 0; for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= k) s -= c[i - k]; if (i >= k - 1) o[i] = s / k; } return o; }
  function ema(a, k) { const o = Array(a.length).fill(null), al = 2 / (k + 1); let e = null; for (let i = 0; i < a.length; i++) { if (a[i] == null) continue; e = e == null ? a[i] : al * a[i] + (1 - al) * e; o[i] = e; } return o; }
  function indicators(c) {
    const n = c.length, ma20 = sma(c, 20), ma60 = sma(c, 60), ma200 = sma(c, 200), e12 = ema(c, 12), e26 = ema(c, 26);
    const macd = c.map((_, i) => (i >= 25 ? e12[i] - e26[i] : null)), sig = ema(macd, 9);
    const rsi = Array(n).fill(null), sd20 = Array(n).fill(null), vol = Array(n).fill(null);
    for (let t = 20; t < n; t++) {
      let g = 0, l = 0; for (let i = t - 13; i <= t; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; } rsi[t] = g + l === 0 ? 50 : 100 * g / (g + l);
      let v = 0; for (let i = t - 19; i <= t; i++) v += (c[i] - ma20[t]) ** 2; sd20[t] = Math.sqrt(v / 20);
      const rs = []; let m = 0; for (let i = t - 19; i <= t; i++) { const x = Math.log(c[i] / c[i - 1]); rs.push(x); m += x; } m /= 20;
      let q = 0; rs.forEach(x => { q += (x - m) ** 2; }); vol[t] = Math.sqrt(q / 19);
    }
    return { ma20, ma60, ma200, macd, sig, rsi, sd20, vol };
  }

  // ---------- 表示の形 ----------
  function price(v, unit) {
    if (unit === 'ドル') return v.toLocaleString('ja-JP', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return v >= 1000 ? Math.round(v).toLocaleString('ja-JP') : v.toLocaleString('ja-JP', { maximumFractionDigits: 1 });
  }
  const pct = (v, d = 1) => (v == null ? '–' : (v * 100).toFixed(d) + '%');
  const times = v => (v == null ? '–' : v.toFixed(2) + '倍');

  // ---------- 短期の5つのルール ----------
  const cmp = (a, b) => (a > b ? 1 : a < b ? -1 : 0);
  const RULES = [
    { key: 'trend', name: '終値と20日平均', why: '終値が平均より上なら上がる流れ',
      sig: (c, I, t) => cmp(c[t], I.ma20[t]), show: (c, I, t, p) => `終値 ${p(c[t])}・20日平均 ${p(I.ma20[t])}` },
    { key: 'cross', name: '20日平均と60日平均', why: '短い平均が長い平均より上なら中期で上向き',
      sig: (c, I, t) => cmp(I.ma20[t], I.ma60[t]), show: (c, I, t, p) => `20日 ${p(I.ma20[t])}・60日 ${p(I.ma60[t])}` },
    { key: 'macd', name: 'MACD とシグナル', why: 'MACD がシグナルより上なら勢いが上向き',
      sig: (c, I, t) => cmp(I.macd[t], I.sig[t]), show: (c, I, t) => `MACD ${I.macd[t].toFixed(1)}・シグナル ${I.sig[t].toFixed(1)}` },
    { key: 'rsi', name: 'RSI（14日）', why: '30未満は売られすぎで戻りやすい、70超は買われすぎで下がりやすい',
      sig: (c, I, t) => (I.rsi[t] < 30 ? 1 : I.rsi[t] > 70 ? -1 : 0), show: (c, I, t) => `RSI ${I.rsi[t].toFixed(1)}` },
    { key: 'bb', name: 'ボリンジャーバンド', why: '下のバンドより下なら戻りやすい、上のバンドより上なら下がりやすい',
      sig: (c, I, t) => (c[t] < I.ma20[t] - 2 * I.sd20[t] ? 1 : c[t] > I.ma20[t] + 2 * I.sd20[t] ? -1 : 0),
      show: (c, I, t, p) => `下 ${p(I.ma20[t] - 2 * I.sd20[t])}・上 ${p(I.ma20[t] + 2 * I.sd20[t])}` },
  ];

  // ---------- 長く持つ場合の7つのルール ----------
  const NOF = 'データなし';
  const isFin = F => !!(F && F.sector && /financial/i.test(F.sector));
  function roeTrend(F) {
    const h = ((F && F.roeHist) || []).filter(x => x.roe != null);
    if (h.length < 2) return null;
    const prev = h.slice(0, -1), avg = prev.reduce((a, x) => a + x.roe, 0) / prev.length, last = h[h.length - 1].roe;
    return { last, avg, diff: last - avg };
  }
  const has = (F, k) => !!F && F[k] != null;
  const LRULES = [
    { key: 'roe', w: 2, name: 'ROE の水準', why: '株主のお金で稼ぐ力。10%以上なら合格、5%未満なら弱い',
      sig: F => (!has(F, 'roe') ? 0 : F.roe >= 0.10 ? 1 : F.roe < 0.05 ? -1 : 0), show: F => (has(F, 'roe') ? `ROE ${pct(F.roe)}` : NOF) },
    { key: 'roeTrend', w: 1, name: 'ROE の推移', why: '直近の決算期を、それより前の期の平均と比べる（2ポイント以上の差で±1）',
      sig: F => { const r = roeTrend(F); return !r ? 0 : r.diff >= 0.02 ? 1 : r.diff <= -0.02 ? -1 : 0; },
      show: F => { const r = roeTrend(F); return r ? `直近 ${pct(r.last)}・前の平均 ${pct(r.avg)}` : NOF; } },
    { key: 'per', w: 1, name: 'PER（株価収益率）', why: '利益の何年分の株価か。15倍以下は割安、30倍超か赤字は割高',
      sig: F => (!has(F, 'per') ? 0 : F.per <= 0 ? -1 : F.per <= 15 ? 1 : F.per > 30 ? -1 : 0), show: F => (has(F, 'per') ? `PER ${times(F.per)}` : NOF) },
    { key: 'pbr', w: 1, name: 'PBR（株価純資産倍率）', why: '会社の純資産の何倍の株価か。1倍割れは割安、5倍超は割高',
      sig: F => (!has(F, 'pbr') ? 0 : F.pbr < 1 ? 1 : F.pbr > 5 ? -1 : 0), show: F => (has(F, 'pbr') ? `PBR ${times(F.pbr)}` : NOF) },
    { key: 'div', w: 1, name: '配当利回り', why: '持っているだけで入るお金。3%以上で＋1（配当がなくても減点はしない）',
      sig: F => (has(F, 'divYield') && F.divYield >= 0.03 ? 1 : 0), show: F => (has(F, 'divYield') ? `配当利回り ${pct(F.divYield, 2)}` : NOF) },
    { key: 'eq', w: 1, name: '自己資本比率', why: '借金に頼りすぎていないか。40%以上で＋1、20%未満で−1（金融の会社では使わない）',
      sig: F => (!has(F, 'eqRatio') || isFin(F) ? 0 : F.eqRatio >= 0.4 ? 1 : F.eqRatio < 0.2 ? -1 : 0),
      show: F => (has(F, 'eqRatio') ? `自己資本比率 ${pct(F.eqRatio)}${isFin(F) ? '（金融なので使わない）' : ''}` : NOF) },
    { key: 'ma200', w: 1, name: '終値と200日平均', why: '長い目で見た株価の流れ。平均より上なら上向き',
      sig: (F, c, I) => cmp(c[c.length - 1], I.ma200[c.length - 1]),
      show: (F, c, I, p) => `終値 ${p(c[c.length - 1])}・200日平均 ${p(I.ma200[c.length - 1])}` },
  ];

  // ---------- 1銘柄ごとの計算は1回だけ（同じ ds なら使い回す） ----------
  const memo = new WeakMap();
  function once(ds, k, f) { let m = memo.get(ds); if (!m) memo.set(ds, m = new Map()); if (!m.has(k)) m.set(k, f()); return m.get(k); }
  const ind = ds => once(ds, 'ind', () => indicators(ds.close));
  const sigs = ds => once(ds, 'sigs', () => { const I = ind(ds), c = ds.close; return c.map((_, t) => (t < FIRST ? null : RULES.map(r => r.sig(c, I, t)))); });
  const dot = (w, s) => w.reduce((a, x, i) => a + x * s[i], 0);
  const sum = w => w.reduce((a, x) => a + x, 0);

  // 重み（0〜2）の組み合わせを全部試す。end より前に答え（h 日後の終値）が出ている日だけで選ぶ
  const COMBOS = [];
  for (let i = 1; i < 243; i++) { const w = []; let x = i; for (let j = 0; j < 5; j++) { w.push(x % 3); x = Math.floor(x / 3); } COMBOS.push(w); }
  function fitWeights(ds, h, end) {
    const S = sigs(ds), c = ds.close, tally = new Map();   // 同じ合図の日をまとめて数える（上がった日 − 上がらなかった日）
    for (let t = FIRST; t + h < end; t++) { const k = S[t].join(); const e = tally.get(k) || { s: S[t], n: 0 }; e.n += c[t + h] > c[t] ? 1 : -1; tally.set(k, e); }
    let best = null;
    for (const w of COMBOS) {
      let net = 0; for (const e of tally.values()) net += Math.sign(dot(w, e.s)) * e.n;
      const s = sum(w);
      if (!best || net > best.net || (net === best.net && s < best.s)) best = { w, net, s };
    }
    return best.w;
  }
  const splitAt = (ds, h) => FIRST + Math.floor((ds.close.length - 1 - h - FIRST) * 0.7);

  // 前の7割で重みを決めて、まだ見ていない後ろの3割で試す
  function backtest(ds, h) {
    return once(ds, 'bt' + h, () => {
      const c = ds.close, n = c.length, start = splitAt(ds, h), w = fitWeights(ds, h, start), S = sigs(ds);
      let hit = 0, taken = 0, up = 0, total = 0, eq = 1, bh = 1, pos = 0, trades = 0;
      for (let t = start; t + h <= n - 1; t++) {
        const y = c[t + h] > c[t], sc = dot(w, S[t]);
        total++; if (y) up++;
        if (sc !== 0) { taken++; if ((sc > 0) === y) hit++; }
        const np = sc > 0 ? 1 : 0; if (np !== pos) { eq *= 1 - FEE / 100; trades++; pos = np; }
        const r = c[t + 1] / c[t] - 1; eq *= 1 + pos * r; bh *= 1 + r;
      }
      return { from: ds.dates[start], total, taken, skip: total - taken, acc: taken ? hit / taken : 0, base: total ? up / total : 0, gain: eq - 1, hold: bh - 1, trades, w };
    });
  }
  // h 営業日先（1 か 5）の予測
  function predict(ds, h) {
    return once(ds, 'pr' + h, () => {
      const c = ds.close, t = c.length - 1, I = ind(ds), w = fitWeights(ds, h, c.length), s = sigs(ds)[t];
      const p = v => price(v, ds.unit);
      const score = dot(w, s), sd = I.vol[t] * Math.sqrt(h);
      return {
        score, max: sum(w), dir: Math.sign(score), judge: score > 0 ? '上がりそう' : score < 0 ? '下がりそう' : '様子見',
        parts: RULES.map((r, i) => ({ key: r.key, name: r.name, why: r.why, s: s[i], w: w[i], now: r.show(c, I, t, p) })),
        range: [c[t] * Math.exp(-sd), c[t] * Math.exp(sd)], wide: [c[t] * Math.exp(-2 * sd), c[t] * Math.exp(2 * sd)], test: backtest(ds, h),
      };
    });
  }
  // 200日平均より上の日に買って1年（250営業日）持ったら、上がっていたか
  function trendTest(ds) {
    const c = ds.close, m = ind(ds).ma200; let a = 0, au = 0, b = 0, bu = 0;
    for (let t = 199; t + 250 < c.length; t++) { const up = c[t + 250] > c[t]; if (c[t] > m[t]) { a++; if (up) au++; } else { b++; if (up) bu++; } }
    return { above: a ? au / a : null, below: b ? bu / b : null, all: a + b ? (au + bu) / (a + b) : null, days: a + b };
  }
  // 長く持つ場合
  function longTerm(ds) {
    return once(ds, 'long', () => {
      const F = ds.fund || null, c = ds.close, I = ind(ds), p = v => price(v, ds.unit);
      const parts = LRULES.map(r => ({ key: r.key, name: r.name, why: r.why, w: r.w, s: r.sig(F, c, I), now: r.show(F, c, I, p) }));
      const score = parts.reduce((a, x) => a + x.w * x.s, 0), max = parts.reduce((a, x) => a + x.w, 0), ratio = score / max;
      const dir = ratio >= 0.3 ? 1 : ratio <= -0.3 ? -1 : 0;
      return { score, max, dir, judge: dir > 0 ? '長く持つ候補' : dir < 0 ? '見送り' : '様子見', parts, test: trendTest(ds), fund: F };
    });
  }

  // ---------- 読み込み（公開されている株価を取りに行くだけ。こちらのデータは送らない） ----------
  function valid(d) {
    return !!(d && typeof d.code === 'string' && Array.isArray(d.close) && Array.isArray(d.dates) && d.close.length === d.dates.length
      && d.close.length >= MIN_DAYS && d.close.every(v => typeof v === 'number' && v > 0));
  }
  async function load() {
    const get = async f => { const r = await fetch(BASE + encodeURIComponent(f), { cache: 'no-cache', credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
    const idx = await get('index.json');
    const got = await Promise.all(idx.stocks.map(s => get(s.file).catch(() => null)));
    const stocks = got.filter(valid).map(d => ({ code: d.code, name: String(d.name || d.code), unit: d.unit || '円', dates: d.dates, close: d.close, fund: d.fund || null }));
    if (!stocks.length) throw new Error('株価がありません');
    return { updated: idx.updated || null, missing: idx.stocks.length - stocks.length, stocks };
  }

  // お試しの銘柄（架空。つないでいないときだけ）
  function demo(end) {
    const make = (code, name, unit, seed, start, mu, sg, fund) => {
      let a = seed; const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
      const dates = [], d = new Date(end + 'T00:00:00Z');
      while (dates.length < 780) { const w = d.getUTCDay(); if (w && w !== 6) dates.unshift(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() - 1); }
      const close = [start]; for (let i = 1; i < 780; i++) close.push(Math.round(close[i - 1] * Math.exp(mu + sg * (rnd() + rnd() + rnd() + rnd() - 2) * 1.7) * 10) / 10);
      return { code, name, unit, dates, close, fund };
    };
    const roe = (...v) => v.map((x, i) => ({ end: `${2023 + i}-03`, roe: x }));
    return { updated: null, missing: 0, stocks: [
      make('DEMO1', '見本の自動車（架空）', '円', 11, 2850, 0.0003, 0.016, { roe: 0.12, roeHist: roe(0.08, 0.09, 0.12), per: 11, pbr: 0.9, divYield: 0.031, eqRatio: 0.42, sector: 'Consumer Cyclical', asOf: end }),
      make('DEMO2', '見本の半導体（架空）', '円', 29, 6400, 0.0005, 0.026, { roe: 0.22, roeHist: roe(0.24, 0.23, 0.18), per: 42, pbr: 8.1, divYield: 0.004, eqRatio: 0.66, sector: 'Technology', asOf: end }),
      make('DEMO3', '見本の銀行（架空）', '円', 7, 1180, 0.0002, 0.013, { roe: 0.07, roeHist: roe(0.06, 0.07, 0.07), per: 12, pbr: 0.7, divYield: 0.038, eqRatio: 0.05, sector: 'Financial Services', asOf: end }),
    ] };
  }
  return { BASE, load, valid, demo, predict, longTerm, indicators: ind, price, pct };
})();
if (typeof module !== 'undefined') module.exports = Invest;
