/* Tiny spreadsheet formula engine (no eval). Works in the browser and in Node for testing. */
(function (root) {
  'use strict';
  function colName(n) { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  function colIndex(s) { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }
  function parseKey(k) { const m = /^([A-Za-z]{1,2})(\d{1,4})$/.exec(String(k)); return m ? [colIndex(m[1]), parseInt(m[2], 10) - 1] : null; }
  const E = code => ({ code });
  const isErr = v => typeof v === 'string' && /^#[A-Z0-9\/!?]+$/.test(v) && v.length > 1;
  function toNum(v) {
    if (isErr(v)) throw E(v);
    if (typeof v === 'number') return v;
    if (v === '' || v === null || v === undefined) return 0;
    const n = Number(v); if (isNaN(n)) throw E('#VALUE!'); return n;
  }
  function fmt(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 1e10) / 1e10) : '#NUM!';
    return String(v === undefined || v === null ? '' : v);
  }
  function compare(a, b, o) {
    let x = a, y = b;
    if (!(typeof a === 'number' && typeof b === 'number')) { x = String(a).toLowerCase(); y = String(b).toLowerCase(); }
    switch (o) { case '<': return x < y; case '>': return x > y; case '=': return x === y; case '<=': return x <= y; case '>=': return x >= y; case '<>': return x !== y; }
    return false;
  }

  class SheetEngine {
    constructor(cells) { this.cells = cells; this.cache = {}; }
    recalc() { this.cache = {}; }
    value(key, stack) {
      key = String(key).toUpperCase(); stack = stack || [];
      if (Object.prototype.hasOwnProperty.call(this.cache, key)) return this.cache[key];
      if (stack.indexOf(key) >= 0) return '#CIRC';
      const raw = String(this.cells[key] === undefined ? '' : this.cells[key]);
      let v;
      if (raw[0] === '=') { try { v = this.formula(raw.slice(1), stack.concat(key)); } catch (e) { v = (e && e.code) || '#ERR'; } }
      else if (raw.trim() !== '' && !isNaN(Number(raw))) v = Number(raw);
      else v = raw;
      this.cache[key] = v; return v;
    }
    range(a, stack) {
      const p = a.split(':'), A = parseKey(p[0]), B = parseKey(p[1]);
      if (!A || !B) throw E('#REF!');
      const c1 = Math.min(A[0], B[0]), c2 = Math.max(A[0], B[0]), r1 = Math.min(A[1], B[1]), r2 = Math.max(A[1], B[1]);
      if ((c2 - c1 + 1) * (r2 - r1 + 1) > 5000) throw E('#REF!');
      const out = [];
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push(this.value(colName(c) + (r + 1), stack));
      return out;
    }
    formula(src, stack) {
      const self = this, T = [];
      const re = /\s*(?:(\d+\.?\d*|\.\d+)|([A-Za-z]{1,2}\d{1,4}:[A-Za-z]{1,2}\d{1,4})|([A-Za-z]{1,2}\d{1,4})(?![A-Za-z0-9(])|([A-Za-z][A-Za-z0-9]*)(?=\()|(<=|>=|<>|[-+*\/^(),<>=&])|"([^"]*)")/y;
      let pos = 0;
      while (pos < src.length) {
        re.lastIndex = pos; const m = re.exec(src);
        if (!m) { if (/^\s*$/.test(src.slice(pos))) break; throw E('#ERR'); }
        pos = re.lastIndex;
        if (m[1] !== undefined) T.push({ t: 'num', v: parseFloat(m[1]) });
        else if (m[2]) T.push({ t: 'range', v: m[2] });
        else if (m[3]) T.push({ t: 'cell', v: m[3] });
        else if (m[4]) T.push({ t: 'fn', v: m[4].toUpperCase() });
        else if (m[5]) T.push({ t: 'op', v: m[5] });
        else if (m[6] !== undefined) T.push({ t: 'str', v: m[6] });
      }
      let i = 0;
      const isOp = (...vs) => T[i] && T[i].t === 'op' && vs.indexOf(T[i].v) >= 0;
      const cellVal = k => { const v = self.value(k, stack); if (isErr(v)) throw E(v); return v; };
      const nums = args => {
        const out = [];
        args.forEach(a => {
          if (Array.isArray(a)) a.forEach(v => { if (isErr(v)) throw E(v); if (typeof v === 'number') out.push(v); });
          else out.push(toNum(a));
        });
        return out;
      };
      function callFn(name, args) {
        switch (name) {
          case 'SUM': return nums(args).reduce((s, x) => s + x, 0);
          case 'PRODUCT': return nums(args).reduce((s, x) => s * x, 1);
          case 'AVERAGE': case 'AVG': { const n = nums(args); if (!n.length) throw E('#DIV/0!'); return n.reduce((s, x) => s + x, 0) / n.length; }
          case 'MIN': { const n = nums(args); return n.length ? Math.min.apply(null, n) : 0; }
          case 'MAX': { const n = nums(args); return n.length ? Math.max.apply(null, n) : 0; }
          case 'COUNT': return nums(args).length;
          case 'ROUND': { const f = Math.pow(10, args[1] === undefined ? 0 : toNum(args[1])); return Math.round(toNum(args[0]) * f) / f; }
          case 'ABS': return Math.abs(toNum(args[0]));
          case 'SQRT': { const x = toNum(args[0]); if (x < 0) throw E('#VALUE!'); return Math.sqrt(x); }
          case 'POWER': return Math.pow(toNum(args[0]), toNum(args[1]));
          case 'IF': { const c = args[0]; const t = typeof c === 'number' ? c !== 0 : (c !== '' && c !== undefined); const r = t ? args[1] : args[2]; return r === undefined ? '' : r; }
          default: throw E('#NAME?');
        }
      }
      function parseArgs() {
        const args = [];
        if (isOp(')')) { i++; return args; }
        for (;;) {
          if (T[i] && T[i].t === 'range' && T[i + 1] && T[i + 1].t === 'op' && (T[i + 1].v === ',' || T[i + 1].v === ')')) { args.push(self.range(T[i].v, stack)); i++; }
          else args.push(cmp());
          if (isOp(',')) { i++; continue; }
          if (isOp(')')) { i++; return args; }
          throw E('#ERR');
        }
      }
      function primary() {
        const t = T[i++]; if (!t) throw E('#ERR');
        if (t.t === 'num' || t.t === 'str') return t.v;
        if (t.t === 'cell') return cellVal(t.v);
        if (t.t === 'range') throw E('#VALUE!');
        if (t.t === 'fn') { if (!isOp('(')) throw E('#ERR'); i++; return callFn(t.v, parseArgs()); }
        if (t.t === 'op' && t.v === '(') { const v = cmp(); if (!isOp(')')) throw E('#ERR'); i++; return v; }
        throw E('#ERR');
      }
      function unary() { if (isOp('-')) { i++; return -toNum(unary()); } if (isOp('+')) { i++; return toNum(unary()); } return primary(); }
      function pow() { const a = unary(); if (isOp('^')) { i++; const b = pow(); return Math.pow(toNum(a), toNum(b)); } return a; }
      function term() {
        let a = pow();
        while (isOp('*', '/')) {
          const o = T[i++].v, b = pow();
          if (o === '*') a = toNum(a) * toNum(b);
          else { const d = toNum(b); if (d === 0) throw E('#DIV/0!'); a = toNum(a) / d; }
        }
        return a;
      }
      function add() {
        let a = term();
        while (isOp('+', '-', '&')) {
          const o = T[i++].v, b = term();
          if (o === '&') a = fmt(a) + fmt(b); else a = o === '+' ? toNum(a) + toNum(b) : toNum(a) - toNum(b);
        }
        return a;
      }
      function cmp() {
        let a = add();
        while (isOp('<', '>', '=', '<=', '>=', '<>')) { const o = T[i++].v, b = add(); a = compare(a, b, o) ? 1 : 0; }
        return a;
      }
      const out = cmp();
      if (i < T.length) throw E('#ERR');
      return out;
    }
  }
  const api = { SheetEngine, sheetFmt: fmt, sheetColName: colName, sheetParseKey: parseKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  Object.assign(root, api);
})(typeof window !== 'undefined' ? window : globalThis);
