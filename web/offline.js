/* ===== WebPC offline layer =====
   Files live in a local database on the device (IndexedDB). The apps read and write that local copy, so they work with no
   internet. Whenever a connection is available the changes are sent to the server and new server changes are downloaded.
   This file also works in Node (for tests): see the bottom. */
(function (root) {
  'use strict';
  const EXTS = ['txt', 'png', 'code', 'doc', 'sheet'];
  const SEG = /^[A-Za-z0-9][A-Za-z0-9 _.\-]{0,59}$/;
  const MAX_BYTES = 3000000;
  const cleanBaseName = n => String(n).replace(/\.(txt|png|code|doc|sheet)$/i, '').replace(/[^A-Za-z0-9 _\-]/g, '').trim().slice(0, 50) || 'Untitled';
  const parentOf = p => p.split('/').slice(0, -1).join('/');
  const leafOf = p => p.split('/').pop();
  const joinPath = (d, n) => d ? d + '/' + n : n;
  const fkey = (dir, name) => dir + '|' + name;
  const normDir = d => String(d || '').replace(/^\/+|\/+$/g, '');
  const segOk = s => SEG.test(s) && !/[. ]$/.test(s);
  const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
  const clone = v => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));

  /* ---------- storage backends ---------- */
  function memBackend() {
    const S = { files: new Map(), dirs: new Map(), meta: new Map() };
    return {
      async get(s, k) { const v = S[s].get(k); return v === undefined ? undefined : clone(v); },
      async put(s, k, v) { S[s].set(k, Object.assign(clone(v), { k })); },
      async del(s, k) { S[s].delete(k); },
      async all(s) { return [...S[s].values()].map(clone); },
      async clear() { Object.keys(S).forEach(s => S[s].clear()); }
    };
  }
  function idbBackend(name) {
    let dbp = null;
    const STORES = ['files', 'dirs', 'meta'];
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const rq = indexedDB.open(name, 1);
      rq.onupgradeneeded = () => { STORES.forEach(s => rq.result.createObjectStore(s, { keyPath: 'k' })); };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    }));
    const tx = async (s, mode, fn) => {
      const db = await open();
      return new Promise((res, rej) => {
        const t = db.transaction(s, mode); const rq = fn(t.objectStore(s));
        t.oncomplete = () => res(rq && rq.result);
        t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
      });
    };
    return {
      get: (s, k) => tx(s, 'readonly', st => st.get(k)),
      put: (s, k, v) => tx(s, 'readwrite', st => st.put(Object.assign({}, v, { k }))),
      del: (s, k) => tx(s, 'readwrite', st => st.delete(k)),
      all: s => tx(s, 'readonly', st => st.getAll()),
      clear: async () => {
        const db = await open();
        await new Promise((res, rej) => { const t = db.transaction(STORES, 'readwrite'); STORES.forEach(s => t.objectStore(s).clear()); t.oncomplete = res; t.onerror = () => rej(t.error); });
      }
    };
  }

  /* ---------- the offline engine ---------- */
  function createOffline(opts) {
    const rawApi = opts.rawApi, B = opts.backend;
    const online = opts.online || (() => true);
    const now = opts.now || (() => Math.floor(Date.now() / 1000));
    const toast = opts.toast || (() => {});
    const fire = opts.fire || (() => {});
    const st = { status: 'synced', pending: 0, lastSync: 0, lastError: '' };
    const listeners = [];
    function setStatus(s, extra) { Object.assign(st, { status: s }, extra || {}); listeners.forEach(f => { try { f(st); } catch (e) { /* ignore */ } }); }

    const getMeta = async () => (await B.get('meta', 'state')) || { synced: false };
    const setMeta = async patch => { const m = await getMeta(); await B.put('meta', 'state', Object.assign(m, patch)); };

    async function refreshPending() {
      const [f, d, m] = await Promise.all([B.all('files'), B.all('dirs'), getMeta()]);
      st.pending = f.filter(x => x.dirty || x.deleted).length + d.filter(x => x.pending).length + (m.prefs ? 1 : 0);
      return st.pending;
    }

    /* ----- local operations (what the apps call) ----- */
    async function dirExists(path) { if (path === '') return true; const d = await B.get('dirs', path); return !!d && d.pending !== 'delete'; }

    async function ensureDirs(dir) {
      if (!dir) return;
      let acc = '';
      for (const seg of dir.split('/')) {
        acc = joinPath(acc, seg);
        const d = await B.get('dirs', acc);
        if (!d) await B.put('dirs', acc, { path: acc, pending: 'create' });
        else if (d.pending === 'delete') await B.put('dirs', acc, { path: acc, pending: 'create' });
      }
    }

    async function opList(dir) {
      dir = normDir(dir);
      if (!(await dirExists(dir))) return { error: 'Folder not found.' };
      const [ds, fs] = await Promise.all([B.all('dirs'), B.all('files')]);
      const dirs = ds.filter(d => d.pending !== 'delete' && parentOf(d.path) === dir).map(d => leafOf(d.path)).sort(byName);
      const files = fs.filter(f => !f.deleted && f.dir === dir).sort((a, b) => byName(a.name, b.name))
        .map(f => ({ name: f.name, ext: f.ext, size: f.size || 0, time: f.lt || f.mtime || 0 }));
      return { dirs, files };
    }

    async function opRead(dir, name) {
      dir = normDir(dir);
      const f = await B.get('files', fkey(dir, name));
      if (!f || f.deleted) return { error: 'File not found.' };
      if (f.content == null) {
        if (!online()) return { error: 'This file has not been downloaded to this device yet. Connect to the internet once.' };
        const r = await rawApi('read', { dir, name }, null, { quiet: true });
        if (r.error) return r;
        const cur = await B.get('files', f.k);
        if (cur && !cur.dirty && cur.content == null) { cur.content = r.content; await B.put('files', cur.k, cur); }
        return { content: r.content };
      }
      return { content: f.content };
    }

    async function opSave(b) {
      const dir = normDir(b.dir);
      if (dir && (dir.split('/').length > 8 || !dir.split('/').every(segOk))) return { error: 'Bad folder.' };
      const ext = String(b.ext || '');
      if (!EXTS.includes(ext)) return { error: 'Unknown file type.' };
      const name = cleanBaseName(b.name || '') + '.' + ext;
      const content = String(b.content == null ? '' : b.content);
      if (ext === 'png' && !/^data:image\/png;base64,/.test(content)) return { error: 'Bad picture.' };
      const size = ext === 'png' ? Math.floor(content.length * 3 / 4) : content.length;
      if (size > MAX_BYTES) return { error: 'That file is too big (3 MB max).' };
      await ensureDirs(dir);
      const k = fkey(dir, name), old = await B.get('files', k);
      await B.put('files', k, {
        dir, name, ext, content, size, ssz: old ? old.ssz : undefined,
        mtime: old ? old.mtime : null, dirty: true, deleted: false, lt: now()
      });
      schedulePush();
      return { ok: true, name };
    }

    async function opMkdir(b) {
      const dir = normDir(b.dir), n = String(b.name || '').trim();
      if (!segOk(n)) return { error: 'Use letters, numbers, spaces, - or _ for folder names.' };
      if (!(await dirExists(dir)) || dir.split('/').length >= 8) return { error: 'Bad folder.' };
      const path = joinPath(dir, n), ex = await B.get('dirs', path);
      if (ex && ex.pending !== 'delete') return { error: 'That name already exists.' };
      await B.put('dirs', path, { path, pending: 'create' });
      schedulePush();
      return { ok: true };
    }

    async function dropFile(f) {
      if (f.mtime === null || f.mtime === undefined) await B.del('files', f.k);          // never reached the server
      else await B.put('files', f.k, Object.assign(f, { deleted: true, dirty: false, content: null }));   // tell the server later
    }

    async function opDelete(b) {
      const dir = normDir(b.dir);
      if (b.isDir) {
        const path = joinPath(dir, String(b.name || '')), d = await B.get('dirs', path);
        if (!d || d.pending === 'delete') return { error: 'Folder not found.' };
        const prefix = path + '/';
        for (const f of await B.all('files')) if (f.dir === path || f.dir.startsWith(prefix)) await dropFile(f);
        for (const x of await B.all('dirs')) {
          if (x.path === path || x.path.startsWith(prefix)) {
            if (x.pending === 'create') await B.del('dirs', x.path); else await B.put('dirs', x.path, Object.assign(x, { pending: 'delete' }));
          }
        }
        schedulePush(); return { ok: true };
      }
      const f = await B.get('files', fkey(dir, b.name));
      if (!f || f.deleted) return { error: 'File not found.' };
      await dropFile(f);
      schedulePush(); return { ok: true };
    }

    async function opRename(b) {
      const dir = normDir(b.dir);
      if (b.isDir) {
        if (!online()) return { error: 'Please rename folders while you are online.' };
        await sync();
        const r = await rawApi('rename', {}, { dir, name: b.name, newname: b.newname, isDir: true }, { quiet: true });
        if (r.error) return r;
        await sync();
        return r;
      }
      const f = await B.get('files', fkey(dir, b.name));
      if (!f || f.deleted) return { error: 'File not found.' };
      const nn = cleanBaseName(b.newname || '') + '.' + f.ext;
      if (nn === f.name) return { ok: true, name: nn };
      const ex = await B.get('files', fkey(dir, nn));
      if (ex && !ex.deleted) return { error: 'That name already exists.' };
      let content = f.content;
      if (content == null) { const r = await opRead(dir, f.name); if (r.error) return r; content = r.content; }
      await B.put('files', fkey(dir, nn), { dir, name: nn, ext: f.ext, content, size: f.size, mtime: ex ? ex.mtime : null, dirty: true, deleted: false, lt: now() });
      await dropFile(await B.get('files', f.k));
      schedulePush();
      return { ok: true, name: nn };
    }

    async function handlePrefs(patch) {
      if (online()) { const r = await rawApi('prefs', {}, patch, { quiet: true }); if (!r.error) return r; }
      const m = await getMeta(); m.prefs = Object.assign(m.prefs || {}, patch); await B.put('meta', 'state', m);
      refreshPending().then(() => setStatus(st.status));
      return { ok: true, offline: true };
    }

    /* ----- sync: send local changes, then fetch server changes ----- */
    async function resolveConflict(f) {
      const base = f.name.replace(/\.[^.]+$/, '');
      let n = 1, nn;
      for (;;) {
        const suffix = n === 1 ? ' - offline copy' : ' - offline copy ' + n;
        nn = base.slice(0, 50 - suffix.length) + suffix + '.' + f.ext;
        if (!(await B.get('files', fkey(f.dir, nn)))) break;
        n++;
      }
      await B.put('files', fkey(f.dir, nn), { dir: f.dir, name: nn, ext: f.ext, content: f.content, size: f.size, mtime: null, dirty: true, deleted: false, lt: now() });
      await B.put('files', f.k, Object.assign({}, f, { dirty: false, content: null, mtime: 0 }));   // the server copy will be downloaded
      toast('"' + f.name + '" was changed on another device. Your version was kept as "' + nn + '".');
    }

    async function push() {
      const m = await getMeta();
      if (m.prefs) {
        const r = await rawApi('prefs', {}, m.prefs, { quiet: true });
        if (r.net || r.auth) return r;
        if (!r.error) { const m2 = await getMeta(); delete m2.prefs; await B.put('meta', 'state', m2); }
      }
      const files = await B.all('files'), dirs = await B.all('dirs');
      const depth = p => p.split('/').length;
      for (const d of dirs.filter(x => x.pending === 'create').sort((a, b) => depth(a.path) - depth(b.path))) {
        const r = await rawApi('mkdir', {}, { dir: parentOf(d.path), name: leafOf(d.path), exist_ok: true }, { quiet: true });
        if (r.net || r.auth) return r;
        if (r.error) { st.lastError = r.error; continue; }
        await B.put('dirs', d.path, Object.assign(d, { pending: null }));
      }
      for (const f of files.filter(x => x.deleted)) {
        const r = await rawApi('delete', {}, { dir: f.dir, name: f.name, idem: true }, { quiet: true });
        if (r.net || r.auth) return r;
        if (r.error) { st.lastError = r.error; continue; }
        await B.del('files', f.k);
      }
      for (let pass = 0; pass < 3; pass++) {        // a second pass uploads the "offline copy" files made by conflicts
        let conflicted = false;
        for (const f0 of (await B.all('files')).filter(x => x.dirty && !x.deleted)) {
          const f = await B.get('files', f0.k);
          if (!f || !f.dirty || f.deleted) continue;
          const snap = f.lt;
          const r = await rawApi('save', {}, { dir: f.dir, name: f.name, ext: f.ext, content: f.content, base: f.mtime == null ? null : f.mtime }, { quiet: true });
          if (r.net || r.auth) return r;
          if (r.conflict) { await resolveConflict(f); conflicted = true; continue; }
          if (r.error) { st.lastError = f.name + ': ' + r.error; toast('Could not sync "' + f.name + '": ' + r.error); continue; }
          const cur = await B.get('files', f.k);
          if (cur) {
            cur.mtime = r.time || now(); cur.ssz = r.size;
            if (cur.lt === snap) cur.dirty = false;      // edited again while uploading? stay dirty
            await B.put('files', cur.k, cur);
          }
        }
        if (!conflicted) break;
      }
      for (const d of dirs.filter(x => x.pending === 'delete').sort((a, b) => depth(b.path) - depth(a.path))) {
        const r = await rawApi('delete', {}, { dir: parentOf(d.path), name: leafOf(d.path), isDir: true, idem: true }, { quiet: true });
        if (r.net || r.auth) return r;
        if (r.error) { st.lastError = r.error; continue; }
        await B.del('dirs', d.path);
      }
      return { ok: true };
    }

    async function pull() {
      const t = await rawApi('tree', {}, null, { quiet: true });
      if (t.error) return t;
      const sFiles = new Map(t.files.map(f => [fkey(f.dir, f.name), f]));
      const sDirs = new Set(t.dirs);
      const files = await B.all('files'), dirs = await B.all('dirs');
      const lDirs = new Map(dirs.map(d => [d.path, d]));
      const lFiles = new Map(files.map(f => [f.k, f]));
      const dirtyFiles = files.filter(f => f.dirty && !f.deleted);
      const newDirs = dirs.filter(d => d.pending === 'create').map(d => d.path);

      for (const p of sDirs) if (!lDirs.has(p)) await B.put('dirs', p, { path: p, pending: null });
      for (const d of dirs) {
        if (!d.pending && !sDirs.has(d.path)) {                    // removed on another device
          const prefix = d.path + '/';
          const hasLocalWork = dirtyFiles.some(f => f.dir === d.path || f.dir.startsWith(prefix)) || newDirs.some(x => x.startsWith(prefix));
          if (hasLocalWork) await B.put('dirs', d.path, Object.assign(d, { pending: 'create' }));   // keep my new work: recreate it
          else await B.del('dirs', d.path);
        }
      }
      for (const [k, s] of sFiles) {
        const l = lFiles.get(k);
        if (!l) { await B.put('files', k, { dir: s.dir, name: s.name, ext: s.ext, content: null, size: s.size, ssz: s.size, mtime: s.time, dirty: false, deleted: false, lt: s.time }); continue; }
        if (l.dirty || l.deleted) continue;
        if (s.time > (l.mtime || 0) || (l.ssz !== undefined && s.size !== l.ssz)) {
          await B.put('files', k, Object.assign(l, { content: null, mtime: s.time, size: s.size, ssz: s.size, lt: s.time }));
        }
      }
      for (const l of files) {
        if (!sFiles.has(l.k) && !l.dirty && !l.deleted && l.mtime !== null) await B.del('files', l.k);   // removed on another device
      }
      return { ok: true };
    }

    async function prefetch() {
      const todo = (await B.all('files')).filter(f => !f.deleted && !f.dirty && f.content == null).slice(0, 60);
      for (const f of todo) {
        if (!online()) break;
        const r = await rawApi('read', { dir: f.dir, name: f.name }, null, { quiet: true });
        if (r.net || r.auth) return r;
        if (r.error) continue;
        const cur = await B.get('files', f.k);
        if (cur && !cur.dirty && !cur.deleted && cur.content == null && cur.mtime === f.mtime) { cur.content = r.content; await B.put('files', cur.k, cur); }
      }
      return { ok: true };
    }

    let syncP = null;
    function sync() {
      if (syncP) return syncP;
      const fail = r => {
        if (r.auth) setStatus('auth'); else if (r.net) setStatus('offline'); else setStatus('error', { lastError: r.error || 'Sync problem' });
        return r;
      };
      syncP = (async () => {
        if (!online()) { await refreshPending(); setStatus(st.pending ? 'pending' : 'offline'); return { offline: true }; }
        setStatus('syncing');
        try {
          st.lastError = '';
          for (const step of [push, pull, prefetch]) { const r = await step(); if (r && r.error) return fail(r); }
          await setMeta({ synced: true, lastSync: now() });
          await refreshPending();
          setStatus(st.pending ? 'pending' : 'synced', { lastSync: now() });
          fire('sync');
          return { ok: true };
        } catch (e) { setStatus('error', { lastError: String((e && e.message) || e) }); return { error: String(e) }; }
      })().finally(() => { syncP = null; });
      return syncP;
    }

    let timer = null;
    function schedulePush() {
      refreshPending().then(() => setStatus(online() ? 'pending' : 'pending'));
      clearTimeout(timer);
      timer = setTimeout(() => { if (online()) sync(); }, 1200);
    }

    async function ready() {
      const m = await getMeta();
      if (m.synced) return true;
      if (!online()) return false;
      await sync();
      return !!(await getMeta()).synced;
    }

    const FILE_ACTIONS = ['list', 'read', 'save', 'mkdir', 'delete', 'rename'];
    return {
      state: st,
      on(fn) { listeners.push(fn); },
      handles(a, body) { return FILE_ACTIONS.includes(a) || (a === 'prefs' && !!body); },
      async handle(a, p, b) {
        if (a === 'prefs') return handlePrefs(b);
        if (!(await ready())) return { error: 'Connect to the internet once to download your files to this device.' };
        switch (a) {
          case 'list': return opList(p.dir);
          case 'read': return opRead(p.dir, p.name);
          case 'save': return opSave(b || {});
          case 'mkdir': return opMkdir(b || {});
          case 'delete': return opDelete(b || {});
          case 'rename': return opRename(b || {});
        }
        return { error: 'Unknown action.' };
      },
      sync, ready, refreshPending,
      getMeta,
      clearAll: () => B.clear(),
      counts: async () => ({ files: (await B.all('files')).filter(f => !f.deleted).length, cached: (await B.all('files')).filter(f => !f.deleted && f.content != null).length })
    };
  }

  /* ---------- password lock for offline use (browser only) ---------- */
  function makeLock() {
    const key = u => 'webpc_lock_' + u;
    const hex = a => Array.prototype.map.call(new Uint8Array(a), x => ('0' + x.toString(16)).slice(-2)).join('');
    const unhex = s => new Uint8Array((s.match(/../g) || []).map(h => parseInt(h, 16)));
    async function derive(pw, saltHex, iter) {
      const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
      return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unhex(saltHex), iterations: iter, hash: 'SHA-256' }, k, 256));
    }
    return {
      has(u) { try { return !!localStorage.getItem(key(u)); } catch (e) { return false; } },
      async verify(u, pw) {
        try { const v = JSON.parse(localStorage.getItem(key(u)) || 'null'); if (!v) return false; return (await derive(pw, v.salt, v.iter)) === v.hash; }
        catch (e) { return false; }
      },
      /* The sign-in page stores a fingerprint of the password you just typed; once the server accepted it we keep it for offline unlocking. */
      adoptPending(u) {
        try {
          const p = JSON.parse(sessionStorage.getItem('webpc_pw_pending') || 'null');
          sessionStorage.removeItem('webpc_pw_pending');
          if (p && p.u === u && p.hash) localStorage.setItem(key(u), JSON.stringify({ salt: p.salt, iter: p.iter, hash: p.hash }));
        } catch (e) { /* ignore */ }
      },
      async set(u, pw) {      // used after the password is changed in Settings
        try {
          const salt = crypto.getRandomValues(new Uint8Array(16)), s = hex(salt), iter = 150000;
          localStorage.setItem(key(u), JSON.stringify({ salt: s, iter, hash: await derive(pw, s, iter) }));
        } catch (e) { /* ignore */ }
      },
      forget(u) { try { localStorage.removeItem(key(u)); } catch (e) { /* ignore */ } }
    };
  }

  const api = { createOffline, memBackend, idbBackend, cleanBaseName };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  /* ---------- start it in the browser ---------- */
  if (!root.WEBPC || typeof root.rawApi !== 'function' || !root.indexedDB) return;
  const W = root.WEBPC, U = W.me.username;
  const OFF = createOffline({
    rawApi: (...a) => root.rawApi(...a),
    backend: idbBackend('webpc-' + U),
    online: () => root.navigator.onLine !== false,
    toast: m => root.toast(m),
    fire: n => root.dispatchEvent(new Event('webpc-' + n))
  });
  OFF.lock = makeLock();
  OFF.cachedShell = !!root.__SHELL_CACHED;
  OFF.forgetDevice = async () => {
    await OFF.clearAll(); OFF.lock.forget(U);
    try { if (root.caches) await root.caches.delete('webpc-pages-v1'); } catch (e) { /* ignore */ }
  };
  root.OFF = OFF;
  if (!OFF.cachedShell) OFF.lock.adoptPending(U);

  const kick = () => { if (root.navigator.onLine !== false) OFF.sync(); };
  root.addEventListener('online', kick);
  root.addEventListener('webpc-resume', kick);
  root.document.addEventListener('visibilitychange', () => { if (!root.document.hidden) kick(); });
  setInterval(() => { if (!root.document.hidden) kick(); }, 45000);
  OFF.refreshPending().then(() => { if (root.navigator.onLine !== false && !OFF.cachedShell) OFF.sync(); else OFF.sync(); });
})(typeof window !== 'undefined' ? window : globalThis);
