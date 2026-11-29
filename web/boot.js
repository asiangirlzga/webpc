'use strict';
/* ===== Build the desktop, Start menu, sync indicator, offline lock, and the startup screen ===== */
(function () {
  applyPrefs(W.prefs);
  const OFF = window.OFF && !window.OFF.disabled ? window.OFF : null;
  const cachedShell = !!window.__SHELL_CACHED;

  const icons = $('#icons'), menu = $('#startmenu');
  APPS.filter(a => a.desktop).forEach(a => {
    const i = el('div', 'icon', `<span class="e">${a.icon}</span><span class="l">${esc(a.name)}</span>`);
    i.onclick = () => a.open(); icons.appendChild(i);
  });

  const ORDER = ['Office', 'Internet', 'Creative', 'Learn', 'System'];
  menu.innerHTML = `<div class="mhead"><span class="av">${esc((W.me.display[0] || '?').toUpperCase())}</span><div><b>${esc(W.me.display)}</b><small>@${esc(W.me.username)}${W.me.admin ? ' · admin' : ''}</small></div></div>
    <input class="msearch" placeholder="Search apps…"><div class="mlist"></div>
    <div class="mfoot"><button class="rs">🔄 Restart</button><button class="lo">🔒 Log out</button></div>`;
  const list = $('.mlist', menu);
  function drawMenu(q = '') {
    list.innerHTML = '';
    const groups = {};
    APPS.filter(a => a.name.toLowerCase().includes(q.toLowerCase())).forEach(a => (groups[a.group] = groups[a.group] || []).push(a));
    Object.keys(groups).sort((x, y) => (ORDER.indexOf(x) + 1 || 99) - (ORDER.indexOf(y) + 1 || 99)).forEach(g => {
      list.appendChild(el('div', 'mgroup', esc(g)));
      groups[g].forEach(a => { const bt = el('button', '', `${a.icon} ${esc(a.name)}`); bt.onclick = () => { menu.classList.add('hide'); a.open(); }; list.appendChild(bt); });
    });
  }
  drawMenu();
  $('.msearch', menu).oninput = e => drawMenu(e.target.value);
  $('.rs', menu).onclick = () => location.reload();
  // Offline there is no server to sign out of: just lock the screen again (the password is needed to get back in).
  $('.lo', menu).onclick = () => { if (navigator.onLine === false || cachedShell) location.reload(); else location.href = 'index.php?logout=1'; };
  $('#startbtn').onclick = ev => { ev.stopPropagation(); menu.classList.toggle('hide'); if (!menu.classList.contains('hide')) { $('.msearch', menu).value = ''; drawMenu(); $('.msearch', menu).focus(); } };
  document.addEventListener('pointerdown', ev => { if (!ev.target.closest('#startmenu') && !ev.target.closest('#startbtn')) menu.classList.add('hide'); });

  const clock = $('#clock');
  const tick = () => { const d = new Date(); clock.textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); clock.title = d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }); };
  tick(); setInterval(tick, 20000);

  /* ----- sync indicator ----- */
  const sb = $('#syncbtn');
  if (!OFF) sb.classList.add('hide');
  else {
    const ICON = { synced: '☁️', syncing: '🔄', pending: '⏳', offline: '📴', auth: '🔑', error: '⚠️' };
    const paint = () => {
      const s = OFF.state;
      const status = (navigator.onLine === false && s.status !== 'pending') ? 'offline' : s.status;
      sb.textContent = ICON[status] + (s.pending ? ' ' + s.pending : '');
      sb.title = (SYNC_TEXT[status] || '') + (s.lastError ? ' (' + s.lastError + ')' : '') + (s.lastSync ? ' · last sync ' + new Date(s.lastSync * 1000).toLocaleTimeString() : '');
      sb.classList.toggle('warn', status === 'auth' || status === 'error');
      sb.classList.toggle('spin', status === 'syncing');
    };
    OFF.on(paint); paint();
    window.addEventListener('offline', paint);
    window.addEventListener('online', () => { paint(); if (cachedShell) toast('Back online. Tap the cloud button to reconnect.'); });
    sb.onclick = async () => {
      if (OFF.state.status === 'auth' || (cachedShell && navigator.onLine !== false)) { location.reload(); return; }
      toast('Syncing…');
      const r = await OFF.sync();
      toast(r && r.ok ? 'All changes saved' : r && r.offline ? 'You are offline. Changes are saved on this device.' : 'Could not sync: ' + ((r && r.error) || 'try again'));
    };
  }

  /* ----- Android back button / Escape: close the menu, then the top window ----- */
  window.__webpcBack = () => {
    if (!menu.classList.contains('hide')) { menu.classList.add('hide'); return true; }
    const wins = $$('.win:not(.hide)').sort((a, b) => (+b.style.zIndex || 0) - (+a.style.zIndex || 0));
    if (!wins.length) return false;
    $('.bt [data-a=x]', wins[0]).click();
    return true;
  };

  function welcome() {
    if (W.prefs.welcomed) return;
    openWin('Welcome', '👋', 400, 310, (b) => {
      b.innerHTML = `<h2 style="margin:4px 0">Hello, ${esc(W.me.display)}! 👋</h2>
        <div>This is <b>your own computer</b>, right in the browser. Your files are saved to your account and also kept on this device, so your apps keep working <b>without internet</b>. Changes sync when you are back online.</div>
        <div>📄 Write documents &nbsp; 📊 Use spreadsheets &nbsp; 🌐 Browse the web<br>🎨 Draw &nbsp; 🐢 Learn to code &nbsp; 📁 Organise folders</div>
        <div class="dim" style="font-size:13px">Tip: open the <b>🚀 Start</b> menu to see every app. The ☁️ button shows your sync status.</div>`;
    });
    api('prefs', {}, { welcomed: true }); W.prefs.welcomed = true;
  }

  function startup() {
    const boot = $('#boot');
    if (!boot) { welcome(); return; }
    const msgs = ['Starting up…', 'Waking up the CPU…', 'Loading your apps…', 'Almost ready…'];
    const fill = $('.bootfill', boot), msg = $('.bootmsg', boot);
    let done = false, p = 0, t = null;
    const finish = () => {
      if (done) return; done = true; clearInterval(t);
      boot.classList.add('fade');
      setTimeout(() => { boot.remove(); welcome(); }, 600);
    };
    t = setInterval(() => {
      p += 2 + Math.random() * 3;
      fill.style.width = Math.min(p, 100) + '%';
      msg.textContent = p >= 100 ? 'Welcome, ' + W.me.display + '! 👋' : msgs[Math.min(3, Math.floor(p / 26))];
      if (p >= 112) finish();
    }, 90);
    boot.addEventListener('pointerdown', finish);
    document.addEventListener('keydown', finish, { once: true });
  }

  /* ----- offline password lock: only when the desktop was opened from the saved copy (no server) ----- */
  function lockScreen(done) {
    const U = W.me.username, has = OFF.lock.has(U);
    const d = el('div', 'lockscreen', `<div class="avatar">${esc((W.me.display[0] || '?').toUpperCase())}</div><h2>Welcome back, ${esc(W.me.display)}</h2>` + (has
      ? `<p>You are working offline from this device.<br>Enter your password to open your computer.</p><input type="password" class="lpw" placeholder="Password" autocomplete="current-password"><button class="pri lgo">Unlock</button><div class="lerr"></div><button class="lre">Try to reconnect</button>`
      : `<p>Offline unlock is not set up on this device yet.<br>Connect to the internet and sign in once.</p><button class="pri lre">Try again</button>`));
    document.body.appendChild(d);
    $('.lre', d).onclick = () => location.reload();
    if (!has) return;
    const pw = $('.lpw', d), err = $('.lerr', d);
    let busy = false;
    const go = async () => {
      if (busy) return;
      busy = true; err.textContent = '';
      try {
        if (await OFF.lock.verify(U, pw.value)) { d.remove(); done(); }
        else { err.textContent = 'Wrong password.'; pw.value = ''; pw.focus(); }
      } finally { busy = false; }
    };
    $('.lgo', d).onclick = go;
    pw.onkeydown = e => { if (e.key === 'Enter') go(); };
    pw.focus();
  }

  if (cachedShell && OFF) lockScreen(startup); else startup();
})();
