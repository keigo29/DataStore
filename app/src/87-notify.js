  // ================= 予定の通知 =================
  // 時刻のある予定（と時刻つきのやること）を、始まる少し前に知らせる。
  // サーバーは使わないので、知らせるのはアプリを開いている間だけ（PWA は裏に回ると止まることがある）
  const NT_SENT = 'ws-notes.notified';
  const NT_LEADS = [0, 5, 10, 30, 60];
  const alLead = () => (NT_LEADS.includes(cfg.notifyLead) ? cfg.notifyLead : 10);
  const alAllowed = () => 'Notification' in window && Notification.permission === 'granted';

  async function alShow(title, body, tag) {
    const opt = { body, tag, icon: 'icons/icon-192.png' };
    // スマホの PWA は Service Worker からしか出せない。Mac 版（file:）は Service Worker がないので直接出す
    const reg = 'serviceWorker' in navigator && location.protocol.startsWith('http') ? await navigator.serviceWorker.getRegistration() : null;
    if (reg?.active) return reg.showNotification(title, opt);
    const n = new Notification(title, opt);
    n.onclick = () => window.focus();
  }

  let alBusy = false;
  async function alCheck() {
    if (alBusy || !cfg.notify || !alAllowed() || !connected()) return;
    alBusy = true;
    try {
      let sent = {};
      try { sent = JSON.parse(localStorage.getItem(NT_SENT)) || {}; } catch {}
      const now = Date.now(), lead = alLead() * 60000;
      for (const k of Object.keys(sent)) if (now - sent[k] > 2 * 86400000) delete sent[k];
      for (const i of items) {
        if (!i.time || !i.date || i.done || (i.type !== 'event' && i.type !== 'todo')) continue;
        const start = new Date(`${i.date}T${i.time}:00`).getTime();
        // 知らせる時刻から、始まって1分後まで（少し遅れて開いても届く。過ぎた予定は出さない）
        if (!(now >= start - lead && now < start + 60000)) continue;
        const key = `${i.date} ${i.time} ${i.title}`;
        if (sent[key]) continue;
        const left = Math.ceil((start - now) / 60000);
        await alShow(i.title, `${i.time}${i.endTime ? `〜${i.endTime}` : ''} ・ ${left > 0 ? `あと${left}分` : '始まる時間です'}`, key);
        sent[key] = now;
        try { localStorage.setItem(NT_SENT, JSON.stringify(sent)); } catch {}
      }
    } catch {} finally { alBusy = false; }
  }
  function alSetup() {
    setInterval(alCheck, 20000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') alCheck(); });
  }

  // 「同期」タブの通知の設定
  function notifyPanel() {
    const p = panel();
    p.append(panelHead('calendar', '予定の通知'));
    if (!('Notification' in window)) {
      p.append(noData('この画面では通知を使えません。iPhone は、Safari の共有から「ホーム画面に追加」したアプリで開いてください。'));
      return p;
    }
    const row = el('label', 'setRow');
    const cb = el('input'); cb.type = 'checkbox'; cb.className = 'swt'; cb.checked = !!cfg.notify && alAllowed();
    cb.addEventListener('change', async () => {
      if (cb.checked && !alAllowed() && (await Notification.requestPermission()) !== 'granted') toast('通知が許可されていません。端末の設定で許可してください', 'warn');
      cfg.notify = cb.checked && alAllowed(); saveCfg(); render(); alCheck();
    });
    row.append(el('span', '', '予定を知らせる'), cb);
    p.append(row);
    const seg = el('div', 'seg');
    NT_LEADS.forEach(m => seg.append(btn(alLead() === m ? 'on' : '', m ? `${m}分前` : '時刻に', () => { cfg.notifyLead = m; saveCfg(); render(); alCheck(); })));
    p.append(seg);
    p.append(el('p', 'hint sub', '時刻のある予定とやることを知らせます。届くのはアプリを開いている間だけです。閉じていると届きません。'));
    return p;
  }

