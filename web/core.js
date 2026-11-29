'use strict';
/* ===== WebPC core: helpers, window manager, app registry, Save-As dialog ===== */
const W = window.WEBPC;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (t, c, h) => { const e = document.createElement(t); if (c) e.className = c; if (h !== undefined) e.innerHTML = h; return e; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Talks to the server directly. opts.quiet = do not reload the page when the session has expired. */
async function rawApi(a, params = {}, body = null, opts = {}) {
  const q = new URLSearchParams({ a, ...params });
  const opt = { headers: { 'X-CSRF': W.csrf } };
  if (body) { opt.method = 'POST'; opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  try {
    const r = await fetch('api.php?' + q, opt);
    if (r.status === 401) { if (opts.quiet) return { error: 'login', auth: true }; location.reload(); return {}; }
    return await r.json();
  } catch (e) { return { error: 'You are offline, or the server cannot be reached.', net: true }; }
}
/* What the apps call. File actions go through the offline layer (offline.js) when it is available. */
async function api(a, params = {}, body = null) {
  if (window.OFF && !window.OFF.disabled && window.OFF.handles(a, body)) {
    try { return await window.OFF.handle(a, params, body); }
    catch (e) { window.OFF.disabled = true; console.warn('Offline storage unavailable, using the server directly.', e); }
  }
  return rawApi(a, params, body);
}

/* Save a file made in the browser. Uses the Android app's save dialog when running inside the app. */
function downloadBlob(blob, filename) {
  if (window.WebPCNative && window.WebPCNative.saveFile) {
    const fr = new FileReader();
    fr.onloadend = () => window.WebPCNative.saveFile(window.__webpcToken || '', filename, blob.type || 'application/octet-stream', String(fr.result).split(',')[1] || '');
    fr.readAsDataURL(blob); return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function printHtml(html) {
  if (window.WebPCNative && window.WebPCNative.printHtml) { window.WebPCNative.printHtml(window.__webpcToken || '', html); return; }
  const win = window.open('', '_blank'); if (!win) { toast('Allow pop-ups to print'); return; }
  win.document.write('<!doctype html><title>Print</title><body style="font:16px/1.5 sans-serif;margin:30px">' + html + '</body>');
  win.document.close(); win.focus(); setTimeout(() => win.print(), 300);
}
async function pluginApi(id, params = {}, body = null) {   // for plug-in apps: calls apps/<id>/server.php
  const q = new URLSearchParams({ app: id, ...params });
  const opt = { headers: { 'X-CSRF': W.csrf } };
  if (body) { opt.method = 'POST'; opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  try { const r = await fetch('app.php?' + q, opt); if (r.status === 401) { location.reload(); return {}; } return await r.json(); }
  catch (e) { return { error: 'Could not reach the server' }; }
}
function toast(m) {
  const t = el('div', 'toast', esc(m)); document.body.appendChild(t);
  setTimeout(() => t.classList.add('out'), 2200); setTimeout(() => t.remove(), 2700);
}
function fmtSize(n) { return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; }

/* ---------- appearance ---------- */
const WALLPAPERS = [
  'linear-gradient(135deg,#4facfe,#7f5af0 60%,#f093fb)', 'linear-gradient(135deg,#0f2027,#203a43,#2c5364)',
  'linear-gradient(135deg,#ff9a9e,#fad0c4)', 'linear-gradient(135deg,#11998e,#38ef7d)',
  'linear-gradient(135deg,#232526,#414345)', 'linear-gradient(135deg,#f6d365,#fda085)',
  'linear-gradient(135deg,#667eea,#764ba2)', 'radial-gradient(circle at 30% 20%,#fbc2eb,#a6c1ee)'
];
function applyPrefs(p) {
  document.documentElement.dataset.theme = p.theme === 'dark' ? 'dark' : 'light';
  document.documentElement.style.setProperty('--accent', p.accent || '#6c5ce7');
  document.body.style.background = WALLPAPERS[p.wallpaper] || WALLPAPERS[0];
}

/* ---------- app registry ---------- */
const APPS = [];
function registerApp(def) {
  if (APPS.some(a => a.id === def.id)) return;
  APPS.push(Object.assign({ group: 'Other', desktop: true }, def));
}
function launch(id, arg) { const a = APPS.find(x => x.id === id); if (a) a.open(arg); }
const FILE_OPENERS = { txt: 'notepad', doc: 'word', sheet: 'sheets', png: 'viewer', code: 'turtle' };
function openFile(dir, f) { launch(FILE_OPENERS[f.ext], { dir, name: f.name }); }

/* ---------- window manager ---------- */
const desk = $('#desk'), tasks = $('#tasks');
let zTop = 10, openCount = 0;

function focusWin(w) {
  w.el.style.zIndex = ++zTop;
  w.el.classList.remove('hide');
  $$('.tbtn').forEach(b => b.classList.remove('on'));
  w.btn.classList.add('on');
}

function openWin(title, icon, width, height, build) {
  const w = { dirty: false };
  const e = el('div', 'win');
  const off = (openCount++ % 8) * 26;
  const Wd = Math.min(width, innerWidth - 10), Ht = Math.min(height, innerHeight - 60);
  e.style.cssText = `width:${Wd}px;height:${Ht}px;left:${Math.max(0, Math.min(90 + off, innerWidth - Wd))}px;top:${20 + off}px`;
  e.innerHTML = `<div class="tb"><span class="tt"></span><span class="bt"><button data-a="min" title="Minimize">–</button><button data-a="max" title="Maximize">▢</button><button data-a="x" title="Close">✕</button></span></div><div class="body"></div>`;
  const btn = el('button', 'tbtn');
  w.el = e; w.btn = btn; w.body = $('.body', e);
  w.setTitle = t => { $('.tt', e).textContent = icon + ' ' + t; btn.textContent = icon + ' ' + t; };
  w.setTitle(title);
  w.close = (force) => {
    if (!force && w.dirty && !confirm('You have unsaved changes. Close anyway?')) return;
    if (w.onclose) w.onclose();
    e.remove(); btn.remove();
  };
  if (innerWidth < 700) e.classList.add('max');

  const tb = $('.tb', e);
  let dx = 0, dy = 0, drag = false;
  tb.addEventListener('pointerdown', ev => {
    focusWin(w);
    if (ev.target.closest('button') || e.classList.contains('max')) return;
    drag = true; dx = ev.clientX - e.offsetLeft; dy = ev.clientY - e.offsetTop;
    tb.setPointerCapture(ev.pointerId);
  });
  tb.addEventListener('pointermove', ev => {
    if (!drag) return;
    e.style.left = Math.max(-100, ev.clientX - dx) + 'px';
    e.style.top = Math.max(0, Math.min(innerHeight - 90, ev.clientY - dy)) + 'px';
  });
  tb.addEventListener('pointerup', () => drag = false);
  tb.addEventListener('dblclick', ev => { if (!ev.target.closest('button')) e.classList.toggle('max'); });
  e.addEventListener('pointerdown', () => focusWin(w));
  $('.bt', e).addEventListener('click', ev => {
    const a = ev.target.dataset.a;
    if (a === 'x') w.close();
    if (a === 'min') { e.classList.add('hide'); btn.classList.remove('on'); }
    if (a === 'max') e.classList.toggle('max');
  });
  btn.onclick = () => {
    if (e.classList.contains('hide') || !btn.classList.contains('on')) focusWin(w);
    else { e.classList.add('hide'); btn.classList.remove('on'); }
  };
  desk.appendChild(e); tasks.appendChild(btn);
  build(w.body, w);
  focusWin(w);
  return w;
}

/* ---------- folders + Save As ---------- */
function crumbs(box, dir, go) {
  box.innerHTML = '';
  const mk = (label, path) => { const s = el('span', 'crumb'); s.textContent = label; s.onclick = () => go(path); box.appendChild(s); };
  mk('💻 This PC', '');
  let acc = '';
  (dir ? dir.split('/') : []).forEach(p => { acc = acc ? acc + '/' + p : p; const path = acc; box.appendChild(el('span', 'sep', '›')); mk(p, path); });
}
async function putFile(dir, name, ext, content) { return api('save', {}, { dir, name, ext, content }); }
const EXT_RE = /\.(txt|png|code|doc|sheet)$/i;
const cleanBase = n => (n.replace(EXT_RE, '').replace(/[^A-Za-z0-9 _\-]/g, '').trim().slice(0, 50)) || 'Untitled';

function saveAs({ ext, name = '', dir = '', getContent, done }) {
  openWin('Save as', '💾', 440, 440, (b, w) => {
    let cd = dir, existing = [];
    b.innerHTML = `<div class="bar crumbs"></div><div class="flist dl"></div>
      <div class="bar"><input class="fn" maxlength="50" placeholder="File name"><b>.${ext}</b></div>
      <div class="bar"><button class="nf">📁 New folder</button><span style="flex:1"></span><button class="ok pri">💾 Save</button><button class="cn">Cancel</button></div><div class="msg"></div>`;
    const list = $('.dl', b), msg = $('.msg', b), fn = $('.fn', b);
    fn.value = name.replace(EXT_RE, '');
    async function draw() {
      const r = await api('list', { dir: cd });
      if (r.error && cd !== '') { cd = ''; return draw(); }
      crumbs($('.crumbs', b), cd, p => { cd = p; draw(); });
      list.innerHTML = '';
      if (r.error) { list.textContent = r.error; return; }
      existing = r.files.filter(f => f.ext === ext).map(f => f.name);
      r.dirs.forEach(d => { const row = el('div', 'frow', '<span>📁</span><span class="nm"></span>'); $('.nm', row).textContent = d; row.onclick = () => { cd = cd ? cd + '/' + d : d; draw(); }; list.appendChild(row); });
      r.files.filter(f => f.ext === ext).forEach(f => { const row = el('div', 'frow dim', '<span>📄</span><span class="nm"></span>'); $('.nm', row).textContent = f.name; row.onclick = () => { fn.value = f.name.replace(EXT_RE, ''); }; list.appendChild(row); });
      if (!r.dirs.length && !existing.length) list.innerHTML = '<div class="center dim">This folder is empty.</div>';
    }
    $('.nf', b).onclick = async () => {
      const n = prompt('New folder name:'); if (!n) return;
      const r = await api('mkdir', {}, { dir: cd, name: n.trim() });
      if (r.error) msg.textContent = '⚠️ ' + r.error; else draw();
    };
    $('.cn', b).onclick = () => w.close(true);
    $('.ok', b).onclick = async () => {
      const base = cleanBase(fn.value), full = base + '.' + ext;
      if (existing.includes(full) && !confirm('Replace ' + full + '?')) return;
      const r = await putFile(cd, base, ext, getContent());
      if (r.ok) { w.close(true); toast('Saved ' + r.name); done && done(cd, r.name); }
      else msg.textContent = '⚠️ ' + (r.error || 'Could not save');
    };
    fn.onkeydown = ev => { if (ev.key === 'Enter') $('.ok', b).click(); };
    draw();
  });
}

/* Shared Save / Save As behaviour for document-style apps */
function makeDocIO(w, { ext, defDir, label, getContent }) {
  const st = { dir: null, name: null };
  const io = {
    set(dir, name) { st.dir = dir; st.name = name; w.setTitle(name); },
    async save() {
      if (!st.name) return io.saveAs();
      const r = await putFile(st.dir, st.name, ext, getContent());
      if (r.ok) { w.dirty = false; toast('Saved ' + r.name); } else toast('⚠️ ' + (r.error || 'Could not save'));
    },
    saveAs() {
      saveAs({ ext, name: st.name || label, dir: st.dir === null ? defDir : st.dir, getContent, done: (dir, name) => { io.set(dir, name); w.dirty = false; } });
    }
  };
  return io;
}
