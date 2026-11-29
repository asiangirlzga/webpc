'use strict';
/* ===== Basic apps: Files, Notepad, Paint, Image viewer, Calculator, Typing, Turtle Coder, Learn ===== */

/* ---------- Files ---------- */
registerApp({ id: 'files', name: 'Files', icon: '📁', group: 'System', open: a => filesApp(a && a.dir || '') });

function filesApp(startDir = '') {
  openWin('Files', '📁', 600, 440, (b, w) => {
    let cd = startDir;
    b.innerHTML = `<div class="bar"><button class="up" title="Up one folder">⬆️</button><div class="crumbs" style="flex:1"></div><button class="nf">📁 New folder</button><button class="rf" title="Refresh">🔄</button></div><div class="flist"></div><div class="msg"></div>`;
    const list = $('.flist', b), msg = $('.msg', b);
    const sub = n => cd ? cd + '/' + n : n;
    async function draw() {
      const r = await api('list', { dir: cd });
      if (r.error && cd !== '') { cd = ''; return draw(); }
      crumbs($('.crumbs', b), cd, p => { cd = p; draw(); });
      list.innerHTML = ''; msg.textContent = '';
      if (r.error) { list.textContent = r.error; return; }
      if (!r.dirs.length && !r.files.length) list.innerHTML = '<div class="center dim">This folder is empty. Create something with the apps in the Start menu!</div>';
      r.dirs.forEach(d => {
        const row = el('div', 'frow', `<span>📁</span><span class="nm"></span><span class="meta">Folder</span><button class="rn" title="Rename">✏️</button><button class="del" title="Delete">🗑️</button>`);
        $('.nm', row).textContent = d;
        $('.nm', row).onclick = () => { cd = sub(d); draw(); };
        $('.rn', row).onclick = async () => { const n = prompt('New folder name:', d); if (!n || n === d) return; const x = await api('rename', {}, { dir: cd, name: d, newname: n.trim(), isDir: true }); if (x.error) msg.textContent = '⚠️ ' + x.error; else draw(); };
        $('.del', row).onclick = async () => { if (confirm('Delete the folder "' + d + '" and everything inside it?')) { const x = await api('delete', {}, { dir: cd, name: d, isDir: true }); if (x.error) msg.textContent = '⚠️ ' + x.error; else draw(); } };
        list.appendChild(row);
      });
      r.files.forEach(f => {
        const icon = { txt: '📝', png: '🖼️', code: '🐢', doc: '📄', sheet: '📊' }[f.ext];
        const row = el('div', 'frow', `<span>${icon}</span><span class="nm"></span><span class="meta">${fmtSize(f.size)} · ${new Date(f.time * 1000).toLocaleDateString()}</span><button class="rn" title="Rename">✏️</button><button class="dlb" title="Download to this device">⬇️</button><button class="del" title="Delete">🗑️</button>`);
        $('.nm', row).textContent = f.name;
        $('.nm', row).onclick = () => openFile(cd, f);
        $('.dlb', row).onclick = async () => { const x = await downloadLocal(cd, f); if (x && x.error) msg.textContent = '⚠️ ' + x.error; };
        $('.rn', row).onclick = async () => { const n = prompt('New name:', f.name.replace(EXT_RE, '')); if (!n) return; const x = await api('rename', {}, { dir: cd, name: f.name, newname: n.trim() }); if (x.error) msg.textContent = '⚠️ ' + x.error; else draw(); };
        $('.del', row).onclick = async () => { if (confirm('Delete ' + f.name + '?')) { await api('delete', {}, { dir: cd, name: f.name }); draw(); } };
        list.appendChild(row);
      });
    }
    $('.up', b).onclick = () => { cd = cd.split('/').slice(0, -1).join('/'); draw(); };
    $('.rf', b).onclick = draw;
    $('.nf', b).onclick = async () => { const n = prompt('Name for the new folder:'); if (!n) return; const x = await api('mkdir', {}, { dir: cd, name: n.trim() }); if (x.error) msg.textContent = '⚠️ ' + x.error; else draw(); };
    const onSync = () => draw();                      // refresh when a sync brings in changes
    window.addEventListener('webpc-sync', onSync);
    w.onclose = () => window.removeEventListener('webpc-sync', onSync);
    draw();
  });
}

/* Save a copy of a file to this device (works offline too). */
async function downloadLocal(dir, f) {
  const r = await api('read', { dir, name: f.name });
  if (r.error) return r;
  let blob;
  if (f.ext === 'png') { blob = await (await fetch(r.content)).blob(); }
  else blob = new Blob([f.ext === 'doc' ? '﻿<html><head><meta charset="utf-8"></head><body>' + r.content + '</body></html>' : r.content],
    { type: { txt: 'text/plain', code: 'text/plain', doc: 'application/msword', sheet: 'application/json' }[f.ext] || 'application/octet-stream' });
  downloadBlob(blob, f.name);
  return { ok: true };
}

/* ---------- Notepad ---------- */
registerApp({ id: 'notepad', name: 'Notepad', icon: '📝', group: 'Office', open: a => notepad(a) });

function notepad(file) {
  openWin('Notepad', '📝', 480, 400, async (b, w) => {
    b.innerHTML = `<div class="bar"><button class="sv">💾 Save</button><button class="sa">Save as…</button><button class="op">📂 Open</button></div><textarea class="ta" placeholder="Start typing…"></textarea><div class="msg dim"></div>`;
    const ta = $('.ta', b);
    const io = makeDocIO(w, { ext: 'txt', defDir: 'Documents', label: 'My note', getContent: () => ta.value });
    ta.oninput = () => { w.dirty = true; $('.msg', b).textContent = ta.value.length + ' characters'; };
    $('.sv', b).onclick = io.save; $('.sa', b).onclick = io.saveAs; $('.op', b).onclick = () => filesApp('Documents');
    if (file) { const r = await api('read', { dir: file.dir, name: file.name }); ta.value = r.content || ''; io.set(file.dir, file.name); }
  });
}

/* ---------- Paint ---------- */
registerApp({ id: 'paint', name: 'Paint', icon: '🎨', group: 'Creative', open: a => paint(a) });

function paint(file) {
  openWin('Paint', '🎨', 590, 510, async (b, w) => {
    b.innerHTML = `<div class="bar"><span class="cols"></span><label>Size <input type="range" class="sz" min="2" max="40" value="6"></label><button class="er">🧽 Eraser</button><button class="cl">🗑️ Clear</button></div>
      <canvas class="cv" width="540" height="320"></canvas>
      <div class="bar"><button class="sv">💾 Save</button><button class="sa">Save as…</button></div>`;
    const cv = $('.cv', b), ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    let color = '#e74c3c', erase = false, down = false;
    const colors = ['#e74c3c', '#e67e22', '#f1c40f', '#2ecc71', '#3498db', '#9b59b6', '#ff69b4', '#8d5524', '#000000'];
    colors.forEach((c, i) => {
      const s = el('button', 'sw' + (i === 0 ? ' sel' : '')); s.style.background = c;
      s.onclick = () => { color = c; erase = false; $$('.sw', b).forEach(x => x.classList.remove('sel')); s.classList.add('sel'); };
      $('.cols', b).appendChild(s);
    });
    $('.er', b).onclick = () => { erase = true; $$('.sw', b).forEach(x => x.classList.remove('sel')); };
    $('.cl', b).onclick = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); w.dirty = true; };
    const pos = ev => { const r = cv.getBoundingClientRect(); return [(ev.clientX - r.left) * cv.width / r.width, (ev.clientY - r.top) * cv.height / r.height]; };
    cv.addEventListener('pointerdown', ev => {
      down = true; w.dirty = true; cv.setPointerCapture(ev.pointerId);
      ctx.strokeStyle = erase ? '#fff' : color; ctx.lineWidth = +$('.sz', b).value;
      ctx.beginPath(); const [x, y] = pos(ev); ctx.moveTo(x, y); ctx.lineTo(x + 0.1, y + 0.1); ctx.stroke();
    });
    cv.addEventListener('pointermove', ev => { if (!down) return; const [x, y] = pos(ev); ctx.lineTo(x, y); ctx.stroke(); });
    cv.addEventListener('pointerup', () => down = false);
    const io = makeDocIO(w, { ext: 'png', defDir: 'Pictures', label: 'My picture', getContent: () => cv.toDataURL('image/png') });
    $('.sv', b).onclick = io.save; $('.sa', b).onclick = io.saveAs;
    if (file) {
      const r = await api('read', { dir: file.dir, name: file.name });
      const img = new Image(); img.onload = () => { ctx.drawImage(img, 0, 0, cv.width, cv.height); w.dirty = false; }; img.src = r.content || '';
      io.set(file.dir, file.name);
    }
  });
}

/* ---------- Image viewer ---------- */
registerApp({ id: 'viewer', name: 'Image Viewer', icon: '🖼️', group: 'Creative', desktop: false, open: a => a && viewer(a) });

function viewer(file) {
  openWin(file.name, '🖼️', 580, 440, async (b) => {
    const r = await api('read', { dir: file.dir, name: file.name });
    b.innerHTML = '<div class="bar"><button class="ed">🎨 Edit in Paint</button></div><div style="overflow:auto"><img class="view"></div>';
    $('.view', b).src = r.content || '';
    $('.ed', b).onclick = () => paint(file);
  });
}

/* ---------- Calculator ---------- */
registerApp({ id: 'calc', name: 'Calculator', icon: '🧮', group: 'Office', open: () => calculator() });

function calculator() {
  openWin('Calculator', '🧮', 300, 430, (b) => {
    b.innerHTML = `<div class="calc"><div class="disp">0</div><div class="grid"></div></div>`;
    const disp = $('.disp', b), grid = $('.grid', b);
    let expr = '';
    ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', '.', 'C', '+', '='].forEach(k => {
      const btn = el('button', k === '=' ? 'eq' : '÷×−+'.includes(k) ? 'op' : '', k);
      if (k === '=') btn.style.gridColumn = 'span 4';
      btn.onclick = () => {
        if (k === 'C') expr = '';
        else if (k === '=') {
          const e = expr.replace(/÷/g, '/').replace(/×/g, '*').replace(/−/g, '-');
          if (/^[0-9+\-*/. ]+$/.test(e)) { try { const v = Function('"use strict";return (' + e + ')')(); expr = Number.isFinite(v) ? String(Math.round(v * 1e9) / 1e9) : 'Oops'; } catch (x) { expr = 'Oops'; } }
        } else { if (expr === 'Oops') expr = ''; expr += k; }
        disp.textContent = expr || '0';
      };
      grid.appendChild(btn);
    });
  });
}

/* ---------- Typing practice ---------- */
registerApp({ id: 'typing', name: 'Typing Practice', icon: '⌨️', group: 'Learn', open: () => typing() });

function typing() {
  const words = ['cat', 'dog', 'sun', 'moon', 'star', 'tree', 'fish', 'bird', 'book', 'game', 'robot', 'house', 'water', 'happy', 'green', 'apple', 'music', 'pizza', 'clouds', 'rocket', 'planet', 'school', 'friend', 'garden', 'monkey', 'dragon', 'keyboard', 'computer', 'rainbow', 'elephant', 'butterfly', 'adventure'];
  openWin('Typing Practice', '⌨️', 440, 330, (b, w) => {
    b.innerHTML = `<div class="center">Type the word and press <b>Enter</b>. You have 60 seconds!</div><div class="big word">Press Start</div><input class="inp" style="font-size:22px;text-align:center" disabled><div class="center"><button class="go">▶ Start</button></div><div class="center msg"></div>`;
    const wordEl = $('.word', b), inp = $('.inp', b), msg = $('.msg', b);
    let score = 0, left = 60, timer = null, cur = '';
    const next = () => { cur = words[Math.floor(Math.random() * words.length)]; wordEl.textContent = cur; inp.value = ''; };
    const stop = () => { clearInterval(timer); timer = null; inp.disabled = true; wordEl.textContent = '🎉 Score: ' + score; msg.textContent = 'Great job! Press Start to play again.'; };
    w.onclose = () => clearInterval(timer);
    $('.go', b).onclick = () => {
      score = 0; left = 60; inp.disabled = false; inp.focus(); next(); msg.textContent = '⏱️ 60s   ⭐ 0';
      clearInterval(timer);
      timer = setInterval(() => { left--; msg.textContent = `⏱️ ${left}s   ⭐ ${score}`; if (left <= 0) stop(); }, 1000);
    };
    inp.onkeydown = ev => {
      if (ev.key !== 'Enter') return;
      if (inp.value.trim().toLowerCase() === cur) { score++; next(); msg.textContent = `⏱️ ${left}s   ⭐ ${score}`; } else inp.value = '';
    };
  });
}

/* ---------- Turtle coder ---------- */
registerApp({ id: 'turtle', name: 'Turtle Coder', icon: '🐢', group: 'Learn', open: a => turtle(a) });

function runTurtle(code, cv) {
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  const toks = code.replace(/\[/g, ' [ ').replace(/\]/g, ' ] ').split(/\s+/).filter(Boolean).map(t => t.toLowerCase());
  let x = cv.width / 2, y = cv.height / 2, ang = -90, pen = true, color = '#3498db', size = 2, steps = 0;
  const LIMIT = 30000;
  const grab = (t, j) => {
    if (t[j] !== '[') throw new Error('Expected [ after repeat number');
    let d = 1; const out = []; j++;
    while (j < t.length) { const k = t[j++]; if (k === '[') d++; else if (k === ']') { d--; if (d === 0) return [out, j]; } out.push(k); }
    throw new Error('Missing ]');
  };
  const move = n => {
    const nx = x + Math.cos(ang * Math.PI / 180) * n, ny = y + Math.sin(ang * Math.PI / 180) * n;
    if (pen) { ctx.strokeStyle = color; ctx.lineWidth = size; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(nx, ny); ctx.stroke(); }
    x = nx; y = ny;
  };
  const num = v => { const n = parseFloat(v); if (isNaN(n)) throw new Error('I need a number, but got "' + (v === undefined ? 'nothing' : v) + '"'); return n; };
  const exec = t => {
    let j = 0;
    while (j < t.length) {
      if (++steps > LIMIT) throw new Error('That is too many steps!');
      const c = t[j++];
      if (c === 'forward' || c === 'fd') move(num(t[j++]));
      else if (c === 'back' || c === 'bk') move(-num(t[j++]));
      else if (c === 'left' || c === 'lt') ang -= num(t[j++]);
      else if (c === 'right' || c === 'rt') ang += num(t[j++]);
      else if (c === 'penup' || c === 'pu') pen = false;
      else if (c === 'pendown' || c === 'pd') pen = true;
      else if (c === 'color') color = t[j++];
      else if (c === 'size') size = Math.max(1, Math.min(30, num(t[j++])));
      else if (c === 'repeat') { const n = Math.min(500, num(t[j++])); let blk; [blk, j] = grab(t, j); for (let i = 0; i < n; i++) exec(blk); }
      else throw new Error('I do not know the word "' + c + '"');
    }
  };
  exec(toks);
}

function turtle(file) {
  openWin('Turtle Coder', '🐢', 640, 450, async (b, w) => {
    b.innerHTML = `<div class="tur"><div class="left">
      <div class="bar"><select class="ex"><option value="">Examples…</option>
        <option value="repeat 4 [ forward 100 right 90 ]">Square</option>
        <option value="color red size 3 repeat 5 [ forward 120 right 144 ]">Star</option>
        <option value="color purple repeat 36 [ right 10 repeat 4 [ forward 60 right 90 ] ]">Flower</option>
        <option value="size 3 repeat 6 [ color orange forward 80 right 60 color green forward 40 ]">Zigzag</option></select></div>
      <textarea class="code" spellcheck="false" placeholder="Try: repeat 4 [ forward 100 right 90 ]"></textarea>
      <div class="bar"><button class="run pri">▶ Run</button><button class="sv">💾 Save</button><button class="sa">Save as…</button></div>
      <div class="msg"></div></div><canvas class="cv" width="280" height="280"></canvas></div>
      <div class="dim" style="font-size:12px">Words: forward, back, left, right, penup, pendown, color, size, repeat 4 [ ... ]</div>`;
    const code = $('.code', b), cv = $('.cv', b), msg = $('.msg', b);
    cv.getContext('2d').fillStyle = '#fff'; cv.getContext('2d').fillRect(0, 0, 280, 280);
    const io = makeDocIO(w, { ext: 'code', defDir: 'Projects', label: 'My code', getContent: () => code.value });
    code.oninput = () => w.dirty = true;
    $('.ex', b).onchange = ev => { if (ev.target.value) { code.value = ev.target.value; w.dirty = true; } ev.target.selectedIndex = 0; };
    $('.run', b).onclick = () => { try { runTurtle(code.value, cv); msg.textContent = '✅ Done!'; } catch (e) { msg.textContent = '🤔 ' + e.message; } };
    $('.sv', b).onclick = io.save; $('.sa', b).onclick = io.saveAs;
    if (file) { const r = await api('read', { dir: file.dir, name: file.name }); code.value = r.content || ''; io.set(file.dir, file.name); }
  });
}

/* ---------- Learn about computers ---------- */
registerApp({ id: 'learn', name: 'Learn Computers', icon: '📚', group: 'Learn', open: () => learn() });

const PARTS = [
  ['🖥️', 'Monitor', 'shows pictures and words'], ['⌨️', 'Keyboard', 'lets you type letters and numbers'],
  ['🖱️', 'Mouse', 'lets you point and click'], ['🧠', 'CPU', 'is the brain that thinks very fast'],
  ['⚡', 'RAM', 'is short-term memory while the computer works'], ['💾', 'Hard drive / SSD', 'stores your files for a long time'],
  ['🔊', 'Speakers', 'play sounds and music'], ['📷', 'Webcam', 'lets others see you in video calls'],
  ['🔌', 'Motherboard', 'connects all the parts together'], ['🔋', 'Power supply', 'gives the computer electricity'],
  ['🌐', 'Internet', 'connects computers all around the world'], ['🖨️', 'Printer', 'puts what is on the screen onto paper']
];
function learn() {
  openWin('Learn Computers', '📚', 560, 480, (b) => {
    b.innerHTML = `<div class="bar"><button class="t1">🔍 Parts</button><button class="t2">❓ Quiz</button></div><div class="pane"></div>`;
    const pane = $('.pane', b);
    const parts = () => {
      pane.innerHTML = '<div class="cards"></div>';
      PARTS.forEach(p => $('.cards', pane).appendChild(el('div', 'card', `<div class="e">${p[0]}</div><b>${p[1]}</b><small>It ${p[2]}.</small>`)));
    };
    let score = 0, asked = 0;
    const quiz = () => {
      const ans = PARTS[Math.floor(Math.random() * PARTS.length)];
      const opts = [ans];
      while (opts.length < 4) { const p = PARTS[Math.floor(Math.random() * PARTS.length)]; if (!opts.includes(p)) opts.push(p); }
      opts.sort(() => Math.random() - 0.5);
      pane.innerHTML = `<div class="center"><b>Score: ${score} / ${asked}</b></div><p class="center">Which one <b>${esc(ans[2])}</b>?</p><div class="opts"></div><div class="center msg"></div>`;
      opts.forEach(o => {
        const bt = el('button', '', `${o[0]} ${esc(o[1])}`);
        bt.onclick = () => {
          asked++; const ok = o === ans; if (ok) score++;
          bt.classList.add(ok ? 'good' : 'bad');
          $('.msg', pane).innerHTML = (ok ? '🎉 Correct!' : `Not quite — it is <b>${esc(ans[1])}</b>.`) + '<br><button class="nx">Next ▶</button>';
          $$('.opts button', pane).forEach(x => x.disabled = true);
          $('.nx', pane).onclick = quiz;
        };
        $('.opts', pane).appendChild(bt);
      });
    };
    $('.t1', b).onclick = parts; $('.t2', b).onclick = quiz; parts();
  });
}
