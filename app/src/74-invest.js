  // ================= 資産運用（株の予測。計算は app/invest.js） =================
  // 株価は、株の予測帳（keigo29/kabuka）が毎日取り込んで公開しているものを読むだけ。こちらのデータは送らない。
  // 最後に読めた分は IndexedDB に取っておき、つながらないときはそれを出す
  const IV_KEY = 'invest', IV_FRESH = 30 * 60e3, IV_APP = 'https://keigo29.github.io/kabuka/';
  const IV_MODES = [['h1', '次の営業日'], ['h5', '5日先'], ['long', '長く持つ']], IV_RANGES = [[60, '3か月'], [250, '1年'], [0, '全部']];
  const ivPref = (() => { try { return JSON.parse(localStorage.getItem('ws-notes.invest')) || {}; } catch { return {}; } })();
  const ivSave = o => { Object.assign(ivPref, o); try { localStorage.setItem('ws-notes.invest', JSON.stringify(ivPref)); } catch {} render(); };
  let ivData = null, ivAt = 0, ivErr = false, ivBusy = false, ivDemo = null, ivLeft = 0;

  async function ivLoad(force) {
    if (ivBusy || (!force && Date.now() - ivAt < IV_FRESH)) return;
    ivBusy = true;
    if (!ivData) { const c = await DB.get(IV_KEY); if (c?.stocks?.length) ivData = c; }
    try { ivData = await Invest.load(); ivErr = false; DB.set(IV_KEY, ivData); } catch { ivErr = true; }
    ivAt = Date.now(); ivBusy = false;   // 失敗しても、描き直しのたびには取りに行かない（「読み直す」ではすぐ）
    if (tab === 'invest') render();
  }
  const ivSource = () => (connected() ? ivData : (ivDemo = ivDemo || Invest.demo(todayKey())));
  const ivMode = () => (IV_MODES.some(m => m[0] === ivPref.mode) ? ivPref.mode : 'h1');
  const ivJudge = ds => (ivMode() === 'long' ? Invest.longTerm(ds) : Invest.predict(ds, ivMode() === 'h5' ? 5 : 1));
  const ivCur = D => D.stocks.find(s => s.code === ivPref.code) || D.stocks[0];
  const ivSign = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v);
  const ivPct = v => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)}%`;
  const ivChange = ds => ds.close[ds.close.length - 1] / ds.close[ds.close.length - 2] - 1;
  // 向き：色だけにせず、印（Lucide）と言葉もつける
  function ivTag(dir, text) { const s = el('span', 'ivTag ' + (dir > 0 ? 'up' : dir < 0 ? 'down' : '')); s.innerHTML = icon(dir > 0 ? 'trending-up' : dir < 0 ? 'trending-down' : 'minus'); s.append(text); return s; }

  function ivChart(ds, days, lines) {
    const n = ds.close.length, from = days ? Math.max(0, n - days) : 0, keys = ds.dates.slice(from), c = ds.close.slice(from);
    const W = 600, H = 220, vals = [c, ...lines.map(l => l.v.slice(from))].flat().filter(v => v != null);
    let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo || 1) * 0.08; lo -= pad; hi += pad;
    const X = i => (i / (c.length - 1)) * W, Y = v => H - ((v - lo) / (hi - lo)) * H;
    const path = a => { let d = ''; a.forEach((v, i) => { if (v != null) d += `${d ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`; }); return d; };
    const box = el('div', 'fBig ivChart'), ticks = [0.15, 0.5, 0.85].map(r => hi - (hi - lo) * r);
    box.setAttribute('role', 'img'); box.setAttribute('aria-label', `${ds.name}の株価の折れ線グラフ`);
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><g class="fGrid">${ticks.map(t => `<line x1="0" x2="${W}" y1="${Y(t)}" y2="${Y(t)}"/>`).join('')}</g>
      ${lines.map((l, i) => `<path class="ivAvg a${i}" d="${path(l.v.slice(from))}" vector-effect="non-scaling-stroke"/>`).join('')}<path class="ivLine" d="${path(c)}" vector-effect="non-scaling-stroke"/></svg>`;
    const ax = el('div', 'hAxis'); ticks.forEach(t => { const s = el('span', '', Invest.price(t, ds.unit)); s.style.top = (Y(t) / H) * 100 + '%'; ax.append(s); });
    const tip = el('div', 'fTip'), vl = el('i', 'fVline'); tip.hidden = vl.hidden = true;
    box.append(ax, vl, tip);
    const move = e => {
      const r = box.getBoundingClientRect(), i = Math.max(0, Math.min(c.length - 1, Math.round(((e.clientX - r.left) / r.width) * (c.length - 1))));
      const px = (X(i) / W) * r.width, py = (Y(c[i]) / H) * r.height;
      tip.hidden = vl.hidden = false; vl.style.left = px + 'px'; vl.style.top = py + 'px';
      tip.textContent = `${keys[i]}  ${Invest.price(c[i], ds.unit)} ${ds.unit}`;
      tip.style.left = Math.max(80, Math.min(r.width - 80, px)) + 'px'; tip.style.top = Math.max(0, py - 40) + 'px';
    };
    box.addEventListener('pointermove', move); box.addEventListener('pointerdown', move);
    box.addEventListener('pointerleave', () => { tip.hidden = vl.hidden = true; });
    return box;
  }

  const ivCard = (title, sub, cls = '') => { const c = el('div', 'fCard ' + cls); c.append(el('h3', '', title)); if (sub) c.append(el('p', 'fSub', sub)); return c; };
  function ivNums(rows) { const m = el('div', 'hMini ivNums'); rows.forEach(([l, v]) => { const d = el('div'); d.append(el('small', '', l), el('b', '', v)); m.append(d); }); return m; }

  function ivJudgeCard(ds, J, long) {
    const c = ivCard(long ? '長く持つ場合の判定' : ivMode() === 'h5' ? '5営業日先の予測' : '次の営業日の予測', long ? '1年以上持つ前提' : '計算式だけの目安', 'ivJudge');
    const v = el('div', 'fVal'); v.append(ivTag(J.dir, J.judge)); c.append(v);
    const mt = el('div', 'ivMeter'), i = el('i'); i.style.left = `${((J.score + J.max) / (2 * J.max)) * 100}%`; mt.append(i);
    mt.setAttribute('role', 'img'); mt.setAttribute('aria-label', `点数 ${ivSign(J.score)}（−${J.max} から +${J.max} の間）`);
    const ends = el('div', 'ivEnds'); ends.append(el('span', '', `−${J.max}`), el('b', '', `点数 ${ivSign(J.score)}`), el('span', '', `+${J.max}`));
    c.append(mt, ends);
    if (!long) c.append(el('p', 'fSub', J.dir || !J.score ? `点数が ±${J.need} 以上のときだけ、向きを出します` : `合図が弱いので様子見です（±${J.need} 以上で、向きを出します）`));
    if (long) {
      const F = J.fund;
      c.append(F ? ivNums([['ROE', Invest.pct(F.roe)], ['PER', F.per == null ? '–' : F.per.toFixed(1) + '倍'], ['PBR', F.pbr == null ? '–' : F.pbr.toFixed(2) + '倍'], ['配当利回り', Invest.pct(F.divYield, 2)]])
        : el('p', 'fSub', '指数など、会社の数字がない銘柄は、200日平均より上か下か（流れの向き）だけを出します'));
    } else {
      const r = a => `${Invest.price(a[0], ds.unit)}〜${Invest.price(a[1], ds.unit)}`;
      c.append(ivNums([['値動きの幅（約68%）', r(J.range)], ['大きく動いた場合（約95%）', r(J.wide)]]));
    }
    return c;
  }
  function ivTestCard(J, long) {
    const T = J.test, c = ivCard('過去で試した結果', null, 'ivTest');
    const say = (dir, t) => { const p = el('div', 'ivSay'); p.append(ivTag(dir, t)); c.append(p); };
    if (long) {
      if (!T.days) { c.append(el('div', 'fEmpty', '1年後を答え合わせできるだけの株価がまだありません')); return c; }
      const d = T.above != null && T.below != null ? T.above - T.below : 0;
      say(Math.abs(d) > 0.05 ? Math.sign(d) : 0, d > 0.05 ? '流れのルールは効いています' : d < -0.05 ? 'この銘柄では逆に出ています' : '差はほとんどありません');
      c.append(ivNums([['200日平均より上で買う', Invest.pct(T.above, 0)], ['下で買う', Invest.pct(T.below, 0)], ['いつ買っても', Invest.pct(T.all, 0)]]),
        el('p', 'fSub', `買って1年持ったら上がっていた割合（${T.days}日分）。期間が重なっているので、確かさは見た目より低いです`));
      return c;
    }
    if (!T.enough) say(0, `予測を出した日が ${T.taken}日と少なく、判断できません`);
    const d = T.acc - T.base;
    if (T.enough) say(d > 0.01 ? 1 : d < -0.01 ? -1 : 0, d > 0.01 ? '「いつも上がる」より当たりました' : d < -0.01 ? '「いつも上がる」より外れました' : '「いつも上がる」と同じくらい');
    c.append(ivNums([['正解率（予測を出した日）', T.enough ? Invest.pct(T.acc) : '–'], ['同じ日に、いつも「上がる」なら', T.enough ? Invest.pct(T.base) : '–'], ['予測どおり売り買い', ivPct(T.gain)], ['ずっと持つ', ivPct(T.hold)]]),
      el('p', 'fSub', `${T.from} からの ${T.total}日のうち、予測を出したのは ${T.taken}日。それより前の株価だけで重みを決めて試しました。売り買いは${ivMode() === 'h5' ? '5日ごとに決めて5日持つ' : '毎日決める'}形で、手数料は1回 0.1%`));
    return c;
  }
  function ivRulesCard(J, long) {
    const c = ivCard('点数の中身', long ? '会社の数字と、長い流れの7つのルール' : '5つのルール。重みは過去の株価から自動で決めます', 'ivRules');
    for (const p of J.parts) {
      const r = el('div', 'ivRule'), tx = el('div', 'tx');
      tx.append(el('b', '', p.name), el('small', '', p.why), el('small', 'now', p.now));
      const rt = el('div', 'rt');
      if (p.ok === false) rt.append(ivTag(0, '使わない'), el('small', '', '満点に入れない'));
      else rt.append(ivTag(p.s, long ? (p.s > 0 ? '良い' : p.s < 0 ? '悪い' : 'なし') : p.s > 0 ? '上がる合図' : p.s < 0 ? '下がる合図' : '合図なし'), el('small', '', p.w ? `重み ${p.w} → ${ivSign(p.w * p.s)}` : '重み 0（使わない）'));
      r.append(tx, rt); c.append(r);
    }
    return c;
  }

  function renderInvest(main) {
    if (connected()) ivLoad();
    const D = ivSource(), wrap = el('div', 'fin iv'), long = ivMode() === 'long';
    main.append(wrap);
    if (!D) {
      const c = ivCard(ivErr ? '株価を読めませんでした' : '株価を読んでいます…', ivErr ? 'ネットにつながっているか確かめて、もう一度読み直してください' : '', 'fEmptyCard');
      if (ivErr) c.append(btn('btn white', ['refresh-cw', '読み直す'], () => ivLoad(true)));
      wrap.append(c); return;
    }
    const bar = el('div', 'fBar'), seg = el('div', 'seg hSeg ivMode');
    IV_MODES.forEach(([k, l]) => { const b = btn(ivMode() === k ? 'on' : '', l, () => ivSave({ mode: k })); b.setAttribute('aria-pressed', ivMode() === k); seg.append(b); });
    bar.append(seg);
    if (connected()) {
      bar.append(btn('btn small white', ['refresh-cw', '読み直す'], () => ivLoad(true)));
      const u = D.updated ? new Date(D.updated) : null;
      bar.append(el('span', 'fSub fLast', u && !isNaN(u) ? `株価の取り込み：${md(keyOf(u))} ${String(u.getHours()).padStart(2, '0')}:${String(u.getMinutes()).padStart(2, '0')}` : ''));
    } else bar.append(el('span', 'fSub fLast', '架空の銘柄（見本）'));
    wrap.append(bar);
    const warn = t => { const w = el('div', 'ivWarn'); w.innerHTML = icon('triangle-alert'); w.append(t); wrap.append(w); };
    if (connected() && ivErr) warn('新しい株価を読めなかったので、前に読んだものを出しています');
    if (connected() && D.missing) warn(`${D.missing}銘柄は株価を読めなかったので、出していません`);
    const newest = D.stocks.reduce((a, s) => (s.dates[s.dates.length - 1] > a ? s.dates[s.dates.length - 1] : a), '');
    if (newest < addDays(todayKey(), -10)) warn(`株価が ${newest} で止まっています。株の予測帳の取り込みを確かめてください`);

    // 銘柄（押すと下にくわしく）
    const ds = ivCur(D), ks = el('div', 'fKpis ivStocks');
    for (const s of D.stocks) {
      const J = ivJudge(s), ch = ivChange(s), on = s === ds;
      const b = btn('fCard fKpi ivStock' + (on ? ' on' : ''), [], () => ivSave({ code: s.code }), `${s.name}：${J.judge}`);
      b.setAttribute('aria-pressed', on);
      const v = el('span', 'fVal', Invest.price(s.close[s.close.length - 1], s.unit)); v.append(el('small', '', ' ' + s.unit));
      b.append(el('b', 'nm', s.name), v, el('span', 'fDelta', `前の日から ${ivPct(ch)}`), ivTag(J.dir, J.judge));
      ks.append(b);
    }
    wrap.append(ks);
    ks.scrollLeft = ivLeft;   // スマホ：横にずらした位置を、描き直しても保つ
    ks.addEventListener('scroll', () => { ivLeft = ks.scrollLeft; }, { passive: true });

    const J = ivJudge(ds), I = Invest.indicators(ds), row = el('div', 'fRow'), days = ivPref.range ?? 250;
    const ch = ivCard(ds.name, `${ds.dates[ds.dates.length - 1]} の終値まで`, 'fChart');
    const rs = el('div', 'seg hSeg ivRange'); IV_RANGES.forEach(([k, l]) => rs.append(btn(days === k ? 'on' : '', l, () => ivSave({ range: k })))); ch.append(rs);
    ch.append(ivChart(ds, days, long ? [{ v: I.ma200 }] : [{ v: I.ma20 }, { v: I.ma60 }]));
    const lg = el('div', 'ivLegend'); (long ? ['終値', '200日平均'] : ['終値', '20日平均', '60日平均']).forEach((t, i) => { const s = el('span', 'l' + i); s.append(el('i'), t); lg.append(s); }); ch.append(lg);
    row.append(ch, ivJudgeCard(ds, J, long)); wrap.append(row);
    const row2 = el('div', 'fRow'); row2.append(ivRulesCard(J, long), ivTestCard(J, long)); wrap.append(row2);
    wrap.append(el('p', 'fSub ivNote', '計算式だけで出した学習用の目安です。当たることを約束するものでも、売り買いをすすめるものでもありません。'));
  }
  // PC のサイドバー
  function ivSide(sb) {
    const D = ivSource();
    if (D) {
      sb.append(sideTitle('銘柄'));
      const n = el('nav', 'navCard');
      D.stocks.forEach(s => n.append(nav('', s.name, ivJudge(s).judge, s === ivCur(D), () => ivSave({ code: s.code }))));
      sb.append(n);
    }
    const goal = Object.keys(S.files).find(p => nameOf(p) === '資産目標'), n2 = el('nav', 'navCard');
    if (goal) n2.append(nav('target', '資産目標', '', false, () => openNote(goal)));
    n2.append(nav('external-link', '株の予測帳を開く', '', false, () => window.open(IV_APP, '_blank', 'noopener')));
    sb.append(sideTitle('関係するもの'), n2, sideTitle('読むもの'));
    const h = el('div', 'navCard fHelp');
    h.innerHTML = '<p>株価は、株の予測帳（<code>keigo29/kabuka</code>）が平日に取り込んだものを読みます。こちらのノートやお金のデータは送りません</p><p>銘柄を足す・消すのは、株の予測帳の「データ」からできます</p>';
    sb.append(h);
  }
