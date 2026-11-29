'use strict';
/* ===== Office + Internet + System apps: Word processor, Spreadsheet, Browser, Settings ===== */

/* ---------- Word processor ---------- */
registerApp({ id: 'word', name: 'Word Processor', icon: '📄', group: 'Office', open: a => wordApp(a) });

function cleanHtml(h) {
  const d = new DOMParser().parseFromString(String(h || ''), 'text/html');
  d.querySelectorAll('script,iframe,object,embed,link,meta,style,base,form').forEach(n => n.remove());
  d.querySelectorAll('*').forEach(n => [...n.attributes].forEach(a => {
    if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name);
  }));
  return d.body.innerHTML;
}

function wordApp(file) {
  openWin('Document', '📄', 700, 540, async (b, w) => {
    b.innerHTML = `<div class="wtools">
      <button class="sv" title="Save">💾 Save</button><button class="sa">Save as…</button><button class="op">📂 Open</button><button class="dl" title="Download as .doc (opens in Microsoft Word)">⬇️ .doc</button><button class="pr" title="Print or save as PDF">🖨️ Print</button>
      <span class="sepv"></span>
      <button data-c="undo" title="Undo">↶</button><button data-c="redo" title="Redo">↷</button>
      <span class="sepv"></span>
      <button data-c="bold" title="Bold"><b>B</b></button><button data-c="italic" title="Italic"><i>I</i></button><button data-c="underline" title="Underline"><u>U</u></button><button data-c="strikeThrough" title="Strikethrough"><s>S</s></button>
      <select class="blk" title="Style"><option value="p">Normal</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option></select>
      <select class="fsz" title="Size"><option value="">Size</option><option value="2">Small</option><option value="3">Normal</option><option value="5">Large</option><option value="6">Huge</option></select>
      <input type="color" class="fc" value="#000000" title="Text colour"><input type="color" class="hc" value="#ffff00" title="Highlight">
      <span class="sepv"></span>
      <button data-c="justifyLeft" title="Left">⯇</button><button data-c="justifyCenter" title="Centre">≡</button><button data-c="justifyRight" title="Right">⯈</button>
      <button data-c="insertUnorderedList" title="Bullets">• List</button><button data-c="insertOrderedList" title="Numbers">1. List</button>
      <button data-c="outdent" title="Outdent">⇤</button><button data-c="indent" title="Indent">⇥</button><button data-c="removeFormat" title="Clear formatting">✖ Fmt</button>
    </div><div class="paperwrap"><div class="paper" contenteditable="true" spellcheck="true"></div></div><div class="msg dim status">0 words</div>`;
    const paper = $('.paper', b), status = $('.status', b);
    const io = makeDocIO(w, { ext: 'doc', defDir: 'Documents', label: 'My document', getContent: () => paper.innerHTML });
    const count = () => { const t = paper.innerText.trim(); status.textContent = (t ? t.split(/\s+/).length : 0) + ' words · ' + t.length + ' characters'; };
    const cmd = (c, v) => { paper.focus(); document.execCommand(c, false, v); w.dirty = true; count(); };
    $$('[data-c]', b).forEach(bt => { bt.onmousedown = e => e.preventDefault(); bt.onclick = () => cmd(bt.dataset.c); });
    $('.blk', b).onchange = e => { cmd('formatBlock', e.target.value); };
    $('.fsz', b).onchange = e => { if (e.target.value) cmd('fontSize', e.target.value); e.target.selectedIndex = 0; };
    $('.fc', b).oninput = e => cmd('foreColor', e.target.value);
    $('.hc', b).oninput = e => cmd('hiliteColor', e.target.value);
    paper.addEventListener('input', () => { w.dirty = true; count(); });
    $('.sv', b).onclick = io.save; $('.sa', b).onclick = io.saveAs; $('.op', b).onclick = () => filesApp('Documents');
    $('.dl', b).onclick = () => {
      const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>Document</title></head><body>${paper.innerHTML}</body></html>`;
      downloadBlob(new Blob(['\ufeff', html], { type: 'application/msword' }), (w.docName || 'Document') + '.doc');
    };
    $('.pr', b).onclick = () => printHtml(cleanHtml(paper.innerHTML));
    if (file) {
      const r = await api('read', { dir: file.dir, name: file.name });
      paper.innerHTML = cleanHtml(r.content || ''); io.set(file.dir, file.name); w.docName = file.name.replace(EXT_RE, ''); count();
    } else paper.innerHTML = '<p><br></p>';
    paper.focus();
  });
}

/* ---------- Spreadsheet ---------- */
registerApp({ id: 'sheets', name: 'Spreadsheet', icon: '📊', group: 'Office', open: a => sheetsApp(a) });

function sheetsApp(file) {
  openWin('Spreadsheet', '📊', 780, 540, async (b, w) => {
    const COLS = 12; let rows = 40; const cells = {}; const eng = new SheetEngine(cells); let active = null;
    b.innerHTML = `<div class="bar"><button class="sv">💾 Save</button><button class="sa">Save as…</button><button class="op">📂 Open</button><button class="ar">➕ 20 rows</button><button class="csv">⬇️ CSV</button><button class="cl">🗑️ Clear</button></div>
      <div class="fbar"><span class="cellname">–</span><input class="fx" placeholder="Type a value, or a formula like =SUM(A1:A5)"></div>
      <div class="gridwrap"><table class="grid"></table></div>
      <div class="dim status" style="font-size:12px">Formulas: + − * / ^ ( )   SUM AVERAGE MIN MAX COUNT ROUND ABS SQRT POWER IF   e.g. =SUM(A1:A5)*2</div>`;
    const grid = $('.grid', b), fx = $('.fx', b), cname = $('.cellname', b);
    const io = makeDocIO(w, { ext: 'sheet', defDir: 'Documents', label: 'My spreadsheet', getContent: () => JSON.stringify({ rows, cells }) });

    function refresh() {
      eng.recalc();
      $$('input[data-k]', grid).forEach(inp => {
        if (inp === document.activeElement) return;
        const k = inp.dataset.k, raw = cells[k];
        const isF = raw !== undefined && String(raw)[0] === '=';
        inp.value = raw === undefined || raw === '' ? '' : (isF ? sheetFmt(eng.value(k)) : String(raw));
        inp.classList.toggle('err', isF && inp.value[0] === '#');
      });
    }
    function build() {
      let h = '<thead><tr><th class="corner"></th>';
      for (let c = 0; c < COLS; c++) h += `<th>${sheetColName(c)}</th>`;
      h += '</tr></thead><tbody>';
      for (let r = 1; r <= rows; r++) {
        h += `<tr><th>${r}</th>`;
        for (let c = 0; c < COLS; c++) h += `<td><input data-k="${sheetColName(c)}${r}" autocomplete="off"></td>`;
        h += '</tr>';
      }
      grid.innerHTML = h + '</tbody>'; refresh();
    }
    grid.addEventListener('focusin', e => {
      const i = e.target; if (!i.dataset || !i.dataset.k) return;
      active = i.dataset.k; i.value = cells[active] === undefined ? '' : cells[active]; cname.textContent = active; fx.value = i.value; i.select();
    });
    grid.addEventListener('input', e => {
      const i = e.target, k = i.dataset && i.dataset.k; if (!k) return;
      if (i.value === '') delete cells[k]; else cells[k] = i.value;
      fx.value = i.value; w.dirty = true;
    });
    grid.addEventListener('focusout', () => setTimeout(refresh, 0));
    grid.addEventListener('keydown', e => {
      const i = e.target, k = i.dataset && i.dataset.k; if (!k) return;
      const [c, r] = sheetParseKey(k); let nk = null;
      if (e.key === 'Enter') nk = e.shiftKey ? sheetColName(c) + r : sheetColName(c) + (r + 2);
      else if (e.key === 'ArrowDown') nk = sheetColName(c) + (r + 2);
      else if (e.key === 'ArrowUp') nk = sheetColName(c) + r;
      if (nk) { e.preventDefault(); const n = grid.querySelector(`[data-k="${nk}"]`); if (n) n.focus(); else i.blur(); }
    });
    fx.addEventListener('input', () => {
      if (!active) return;
      if (fx.value === '') delete cells[active]; else cells[active] = fx.value;
      const i = grid.querySelector(`[data-k="${active}"]`); if (i) i.value = fx.value; w.dirty = true;
    });
    fx.addEventListener('blur', () => setTimeout(refresh, 0));
    fx.addEventListener('keydown', e => { if (e.key === 'Enter') fx.blur(); });

    $('.sv', b).onclick = io.save; $('.sa', b).onclick = io.saveAs; $('.op', b).onclick = () => filesApp('Documents');
    $('.ar', b).onclick = () => { if (rows < 500) { rows += 20; build(); } };
    $('.cl', b).onclick = () => { if (confirm('Clear the whole sheet?')) { Object.keys(cells).forEach(k => delete cells[k]); w.dirty = true; refresh(); } };
    $('.csv', b).onclick = () => {
      eng.recalc(); const lines = [];
      for (let r = 1; r <= rows; r++) {
        const row = []; for (let c = 0; c < COLS; c++) row.push('"' + sheetFmt(eng.value(sheetColName(c) + r)).replace(/"/g, '""') + '"');
        lines.push(row.join(','));
      }
      downloadBlob(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv' }), 'spreadsheet.csv');
    };
    if (file) {
      const r = await api('read', { dir: file.dir, name: file.name });
      try { const d = JSON.parse(r.content || '{}'); rows = Math.min(500, Math.max(40, d.rows | 0)); Object.assign(cells, d.cells || {}); } catch (e) { /* new sheet */ }
      io.set(file.dir, file.name);
    }
    build();
  });
}

/* ---------- Web browser ---------- */
registerApp({ id: 'browser', name: 'Web Browser', icon: '🌐', group: 'Internet', open: () => browserApp() });

function browserApp() {
  const B = W.browser;
  const allowedHost = h => B.mode !== 'allowlist' || B.allowed.some(d => h === d || h.endsWith('.' + d));
  const QUICK = [['📖 Wikipedia', 'https://en.wikipedia.org/'], ['📰 BBC News', 'https://www.bbc.com/news'], ['🚀 NASA', 'https://www.nasa.gov/'], ['🌍 NatGeo Kids', 'https://kids.nationalgeographic.com/'], ['🔎 DuckDuckGo', 'https://html.duckduckgo.com/html/']]
    .filter(q => allowedHost(new URL(q[1]).hostname));
  openWin('Web Browser', '🌐', 760, 560, (b, w) => {
    if (B.mode === 'off') { b.innerHTML = '<div class="center" style="margin:30px">🚫 The web browser is turned off by the administrator.</div>'; return; }
    b.innerHTML = `<div class="bar bbar"><button class="bk" title="Back">◀</button><button class="fw" title="Forward">▶</button><button class="rl" title="Reload">🔄</button><button class="hm" title="Home">🏠</button>
      <input class="addr" placeholder="Type a web address or search words" autocapitalize="none" spellcheck="false"><button class="go pri">Go</button>
      <select class="mode" title="How to show pages"><option value="reader">Reader view (works for most sites)</option><option value="live">Live view (full site, some block it)</option></select><button class="nt" title="Open in a new browser tab">↗</button></div>
      <div class="bview"></div><div class="msg dim status"></div>`;
    const addr = $('.addr', b), view = $('.bview', b), status = $('.status', b), modeSel = $('.mode', b);
    let hist = [], idx = -1;

    const home = () => {
      view.innerHTML = '';
      const box = el('div', 'bhome', `<h2>🌐 Web Browser</h2><p>Type a web address or search words in the bar above.</p><div class="quick"></div><p class="dim" style="font-size:13px">${B.mode === 'allowlist' ? 'Only approved websites can be opened here.' : 'Tip: if a site looks broken in Reader view, try Live view or ↗ to open it in a new tab.'}</p>`);
      QUICK.forEach(q => { const bt = el('button', 'pri', esc(q[0])); bt.onclick = () => go(q[1]); $('.quick', box).appendChild(bt); });
      view.appendChild(box); status.textContent = ''; addr.value = '';
    };
    const norm = s => {
      s = s.trim(); if (!s) return '';
      if (/^https?:\/\//i.test(s)) return s;
      if (/^[^\s]+\.[a-z]{2,}([\/?#].*)?$/i.test(s)) return 'https://' + s;
      return 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(s);
    };
    const msgBox = t => { view.innerHTML = ''; view.appendChild(el('div', 'bhome', '<h3>🤔 Could not open that page</h3><p></p>')); $('p', view).textContent = t; status.textContent = ''; };

    async function load(url) {
      addr.value = url; status.textContent = 'Loading…';
      if (!navigator.onLine) return msgBox('You are offline. The web browser needs an internet connection; your other apps keep working.');
      let host = ''; try { host = new URL(url).hostname.toLowerCase(); } catch (e) { return msgBox('That web address does not look right.'); }
      if (!allowedHost(host)) return msgBox('This website is not on the allowed list.');
      if (modeSel.value === 'live') {
        view.innerHTML = '';
        const fr = el('iframe'); fr.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups');
        fr.referrerPolicy = 'no-referrer'; fr.src = url; view.appendChild(fr);
        status.textContent = 'Live view. If the page stays blank, the site does not allow embedding. Switch to Reader view or use ↗.';
        return;
      }
      let r;
      try { r = await (await fetch('reader.php?url=' + encodeURIComponent(url), { headers: { 'X-CSRF': W.csrf } })).json(); }
      catch (e) { r = { error: 'Could not reach the server.' }; }
      if (r.error) return msgBox(r.error);
      const css = 'body{font:16px/1.6 system-ui,sans-serif;max-width:860px;margin:16px auto;padding:0 14px;color:#222;background:#fff;word-wrap:break-word}img{max-width:100%;height:auto}a{color:#1a5fd0}table{border-collapse:collapse;max-width:100%}td,th{border:1px solid #ddd;padding:4px}pre{overflow:auto;background:#f5f5f5;padding:8px}';
      const fr = el('iframe'); fr.setAttribute('sandbox', 'allow-same-origin');   // no scripts allowed; same-origin only so we can catch link clicks
      fr.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src http: https: data:; style-src 'unsafe-inline'"><style>${css}</style></head><body>${r.html}</body></html>`;
      fr.onload = () => {
        try {
          fr.contentDocument.addEventListener('click', ev => {
            const a = ev.target.closest && ev.target.closest('a'); if (!a) return;
            ev.preventDefault(); const hr = a.getAttribute('href'); if (hr && /^https?:/i.test(hr)) go(hr);
          });
        } catch (e) { /* ignore */ }
      };
      view.innerHTML = ''; view.appendChild(fr);
      addr.value = r.url || url; status.textContent = (r.title || '') + (r.title ? ' — ' : '') + (r.url || url);
    }
    function go(input, push = true) {
      const url = norm(input); if (!url) return;
      if (push) { hist = hist.slice(0, idx + 1); hist.push(url); idx = hist.length - 1; }
      load(url);
    }
    $('.go', b).onclick = () => go(addr.value);
    addr.onkeydown = e => { if (e.key === 'Enter') go(addr.value); };
    $('.bk', b).onclick = () => { if (idx > 0) { idx--; load(hist[idx]); } else if (idx === 0) { idx = -1; home(); } };
    $('.fw', b).onclick = () => { if (idx < hist.length - 1) { idx++; load(hist[idx]); } };
    $('.rl', b).onclick = () => { if (idx >= 0) load(hist[idx]); };
    $('.hm', b).onclick = () => { idx = -1; home(); };
    modeSel.onchange = () => { if (idx >= 0) load(hist[idx]); };
    $('.nt', b).onclick = () => { const u = idx >= 0 ? hist[idx] : norm(addr.value); if (u) window.open(u, '_blank', 'noopener'); };
    home();
  });
}

/* ---------- Settings ---------- */
const SYNC_TEXT = { synced: 'All changes saved', syncing: 'Syncing…', pending: 'Changes waiting to upload', offline: 'Offline: working from this device', auth: 'Sign in again to sync', error: 'Sync problem' };
registerApp({ id: 'settings', name: 'Settings', icon: '⚙️', group: 'System', open: a => settingsApp(a) });

function settingsApp(tab = 'display') {
  openWin('Settings', '⚙️', 680, 500, (b, w) => {
    b.innerHTML = '<div class="setwrap"><div class="setnav"></div><div class="setmain"></div></div>';
    const nav = $('.setnav', b), main = $('.setmain', b);
    const tabs = [['display', '🎨 Display'], ['account', '👤 Account'], ['storage', '💾 Storage'], ['about', '🖥️ About this PC']];
    if (W.me.admin) tabs.push(['users', '👥 Users']);
    const savePrefs = patch => { Object.assign(W.prefs, patch); applyPrefs(W.prefs); api('prefs', {}, patch); };

    const views = {
      display() {
        main.innerHTML = `<h3>Theme</h3><div class="bar"><button data-t="light">☀️ Light</button><button data-t="dark">🌙 Dark</button></div>
          <h3>Wallpaper</h3><div class="swatches wps"></div>
          <h3>Accent colour</h3><div class="swatches acc"></div>`;
        $$('[data-t]', main).forEach(bt => { if (bt.dataset.t === W.prefs.theme) bt.classList.add('pri'); bt.onclick = () => { savePrefs({ theme: bt.dataset.t }); views.display(); }; });
        WALLPAPERS.forEach((g, i) => { const d = el('div', 'wp' + (i === W.prefs.wallpaper ? ' sel' : '')); d.style.background = g; d.onclick = () => { savePrefs({ wallpaper: i }); views.display(); }; $('.wps', main).appendChild(d); });
        ['#6c5ce7', '#0984e3', '#00b894', '#e17055', '#d63031', '#e84393', '#2d3436'].forEach(c => {
          const d = el('div', 'wp sw2' + (c === W.prefs.accent ? ' sel' : '')); d.style.background = c; d.onclick = () => { savePrefs({ accent: c }); views.display(); }; $('.acc', main).appendChild(d);
        });
        const ci = el('input'); ci.type = 'color'; ci.value = W.prefs.accent; ci.title = 'Custom colour'; ci.onchange = () => savePrefs({ accent: ci.value }); $('.acc', main).appendChild(ci);
      },
      account() {
        main.innerHTML = `<h3>Profile</h3><div class="bar"><input class="dn" maxlength="30" value="${esc(W.me.display)}"><button class="sdn">Save name</button></div>
          <div class="dim">Username: <b>@${esc(W.me.username)}</b>${W.me.admin ? ' · Administrator' : ''}</div>
          <h3>Change password</h3><div class="form"><input type="password" class="op" placeholder="Current password" autocomplete="current-password"><input type="password" class="np" placeholder="New password (6+ characters)" autocomplete="new-password"><button class="cp pri">Change password</button></div><div class="msg"></div>`;
        const msg = $('.msg', main);
        $('.sdn', main).onclick = async () => { const r = await api('profile', {}, { display: $('.dn', main).value }); if (r.ok) { W.me.display = r.display; msg.textContent = '✅ Name saved. It updates fully next time you start.'; } else msg.textContent = '⚠️ ' + r.error; };
        $('.cp', main).onclick = async () => {
          const newPw = $('.np', main).value;
          const r = await api('password', {}, { old: $('.op', main).value, new: newPw });
          msg.textContent = r.ok ? '✅ Password changed.' : '⚠️ ' + r.error;
          if (r.ok) { if (window.OFF && OFF.lock) await OFF.lock.set(W.me.username, newPw); $('.op', main).value = ''; $('.np', main).value = ''; }
        };
      },
      async storage() {
        main.innerHTML = 'Loading…';
        const r = await api('sysinfo');
        let html = '<h3>Your storage</h3>';
        if (r.error) html += `<p class="dim">${esc(r.error)}</p>`;
        else { const pct = Math.min(100, Math.round(r.used / r.quota * 100)); html += `<div class="sbar"><i style="width:${pct}%"></i></div><p>${fmtSize(r.used)} used of ${fmtSize(r.quota)} (${pct}%)</p><p class="dim">${r.files} file(s) in ${r.folders} folder(s)</p>`; }
        const o = window.OFF;
        if (o && !o.disabled) {
          const c = await o.counts(), s2 = o.state;
          html += `<h3>Offline copy on this device</h3><p>${c.cached} of ${c.files} file(s) are saved on this device and work without internet.</p>
            <p class="dim">${esc(SYNC_TEXT[s2.status] || '')}${s2.lastSync ? ' · last sync ' + esc(new Date(s2.lastSync * 1000).toLocaleString()) : ''}${s2.pending ? ' · ' + s2.pending + ' change(s) waiting to upload' : ''}</p>
            <div class="bar"><button class="sn pri">🔄 Sync now</button><button class="fg">🧹 Remove offline data from this device</button></div><div class="msg"></div>`;
        }
        main.innerHTML = html;
        if (o && !o.disabled) {
          const msg = $('.msg', main);
          $('.sn', main).onclick = async () => { msg.textContent = 'Syncing…'; const x = await o.sync(); msg.textContent = x && x.ok ? '✅ Up to date.' : (x && x.offline ? '📴 You are offline.' : '⚠️ ' + ((x && x.error) || 'Could not sync')); views.storage(); };
          $('.fg', main).onclick = async () => {
            await o.refreshPending();
            const warn = o.state.pending ? '\n\n' + o.state.pending + ' change(s) have NOT been uploaded yet and will be lost.' : '';
            if (!confirm('Remove all offline files and the offline password from this device? Your files stay safe on the server.' + warn)) return;
            await o.forgetDevice(); location.href = 'index.php?logout=1';
          };
        }
      },
      async about() {
        main.innerHTML = 'Loading…'; const r = await api('sysinfo');
        const ua = navigator.userAgent;
        const browser = /Edg\//.test(ua) ? 'Microsoft Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Unknown';
        const os = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || 'Unknown';
        const rows = [
          ['This computer', ''],
          ['Browser', browser], ['Operating system', os], ['Screen', screen.width + ' × ' + screen.height], ['Window size', innerWidth + ' × ' + innerHeight],
          ['Pixel ratio', devicePixelRatio], ['CPU cores', navigator.hardwareConcurrency || 'Unknown'], ['Memory', navigator.deviceMemory ? navigator.deviceMemory + ' GB (approx.)' : 'Unknown'],
          ['Touch screen', (navigator.maxTouchPoints > 0 || 'ontouchstart' in window) ? 'Yes' : 'No'], ['Language', navigator.language], ['Time zone', Intl.DateTimeFormat().resolvedOptions().timeZone], ['Online', navigator.onLine ? 'Yes' : 'No'],
          ['This ' + W.site, ''],
          ['Version', W.version], ['Signed in as', '@' + W.me.username], ['Server PHP', r.php || '?'], ['Server time', r.time ? r.time + ' (' + r.tz + ')' : '?'],
          ['Account created', r.created ? new Date(r.created * 1000).toLocaleDateString() : '?'], ['Apps installed', APPS.length],
          ['Offline mode', ('serviceWorker' in navigator && navigator.serviceWorker.controller) ? 'Ready (opens without internet)' : 'Not ready yet. Open once while online.'],
          ['Files on this device', window.OFF && !window.OFF.disabled ? (c => c.cached + ' of ' + c.files)(await window.OFF.counts()) : 'Not available']
        ];
        main.innerHTML = '<div class="kv"></div>';
        rows.forEach(([k, v]) => { const kv = $('.kv', main); if (v === '') { kv.appendChild(el('h3', 'span2', esc(k))); } else { kv.appendChild(el('b', '', esc(k))); kv.appendChild(el('span', '', esc(v))); } });
      },
      async users() {
        main.innerHTML = 'Loading…'; const r = await api('users'); if (r.error) { main.textContent = r.error; return; }
        main.innerHTML = '<h3>Users</h3><table class="users"><tr><th>Name</th><th>Username</th><th></th></tr></table><div class="msg"></div>';
        const t = $('.users', main), msg = $('.msg', main);
        r.users.forEach(u => {
          const tr = el('tr'); tr.innerHTML = `<td></td><td></td><td></td>`;
          tr.children[0].textContent = u.display + (u.admin ? ' (admin)' : ''); tr.children[1].textContent = '@' + u.username;
          if (u.username !== W.me.username) {
            const rb = el('button', '', '🔑 Reset password'), db = el('button', '', '🗑️ Delete');
            rb.onclick = async () => { const p = prompt('New password for @' + u.username + ' (6+ characters):'); if (!p) return; const x = await api('user_reset', {}, { username: u.username, new: p }); msg.textContent = x.ok ? '✅ Password reset.' : '⚠️ ' + x.error; };
            db.onclick = async () => { if (confirm('Delete @' + u.username + ' and ALL their files? This cannot be undone.')) { const x = await api('user_delete', {}, { username: u.username }); if (x.ok) views.users(); else msg.textContent = '⚠️ ' + x.error; } };
            tr.children[2].append(rb, db);
          }
          t.appendChild(tr);
        });
      }
    };
    const show = t => { tab = t; $$('button', nav).forEach(x => x.classList.toggle('on', x.dataset.t === t)); views[t](); };
    tabs.forEach(([t, l]) => { const bt = el('button', '', l); bt.dataset.t = t; bt.onclick = () => show(t); nav.appendChild(bt); });
    show(tab);
  });
}
