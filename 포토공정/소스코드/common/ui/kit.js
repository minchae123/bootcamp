/* 화면 공통 부품: 센서 저장소, 실시간 그래프, 경보줄, 이력 표 */

export const $ = (s, r = document) => r.querySelector(s);
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') n.style.cssText = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c);
  return n;
}
/* 값이 바뀔 때만 글자를 바꾼다 */
export function put(node, text) { const s = String(text); if (node.textContent !== s) node.textContent = s; }
export const fmt = (v, dec = 1) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : v.toLocaleString('ko-KR', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
const p2 = (n) => String(n).padStart(2, '0');
export const clock = (t) => { const d = new Date(t); return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
export const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/* ── 센서 저장소: PLC 가 보낸 값만 담는다 ── */
export class Store {
  constructor(tags, cap = 1800) { this.tags = tags; this.cap = cap; this.t = []; this.v = new Map(tags.map((k) => [k, []])); }
  load({ tags, rows }) { for (const r of rows) { this.t.push(r.t); tags.forEach((k, i) => this.v.get(k)?.push(r.v[i])); } }
  push(t, values) {
    this.t.push(t);
    for (const k of this.tags) this.v.get(k).push(values[k] ?? null);
    if (this.t.length > this.cap) { this.t.shift(); for (const k of this.tags) this.v.get(k).shift(); }
  }
  from(sec) { const end = this.t[this.t.length - 1] ?? 0; const t0 = end - sec * 1000; let i = this.t.length; while (i > 0 && this.t[i - 1] >= t0) i--; return i; }
  stats(tag, sec) {
    const a = this.v.get(tag); let lo = Infinity, hi = -Infinity, s = 0, n = 0;
    for (let i = this.from(sec); i < a.length; i++) { const v = a[i]; if (v === null) continue; if (v < lo) lo = v; if (v > hi) hi = v; s += v; n++; }
    return n ? { lo, hi, avg: s / n } : { lo: null, hi: null, avg: null };
  }
}

/* ── 눈금 ── */
function ticks(lo, hi, n) {
  const span = hi - lo || 1; const raw = span / Math.max(1, n); const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const out = []; for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10));
  const dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)); return { out, dec: step / mag === 2.5 ? dec + 1 : dec };
}

let tipBox = null;
export function tip(x, y, head, rows) {
  if (!tipBox) { tipBox = el('div', { class: 'tip' }); document.body.append(tipBox); }
  if (!rows) { tipBox.hidden = true; return; }
  tipBox.hidden = false; tipBox.replaceChildren(
    el('time', { text: head }),
    ...rows.map((r) => el('div', {}, r.color ? el('i', { style: `background:${r.color}` }) : null, el('b', { text: r.value }), el('span', { text: r.name }))),
  );
  const w = tipBox.offsetWidth, h = tipBox.offsetHeight;
  tipBox.style.left = `${Math.min(innerWidth - w - 6, x + 14)}px`;
  tipBox.style.top = `${Math.max(6, Math.min(innerHeight - h - 6, y - h - 10))}px`;
}

/* 같은 묶음의 그래프는 세로선이 함께 움직인다 */
export class HoverGroup { constructor() { this.t = null; this.list = new Set(); } set(t) { this.t = t; for (const c of this.list) c.draw(); } }

class Plot {
  constructor(host) {
    this.plot = host; this.cv = el('canvas'); host.append(this.cv); this.g = this.cv.getContext('2d');
    this.ro = new ResizeObserver(() => this.draw()); this.ro.observe(host);
  }
  begin() {
    const w = this.plot.clientWidth, h = this.plot.clientHeight, d = devicePixelRatio || 1;
    if (!w || !h) return null;
    if (this.cv.width !== Math.round(w * d) || this.cv.height !== Math.round(h * d)) { this.cv.width = Math.round(w * d); this.cv.height = Math.round(h * d); }
    const g = this.g; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    g.font = "11px 'IBM Plex Sans KR', sans-serif"; g.lineJoin = g.lineCap = 'round';
    return { g, w, h };
  }
  theme() {
    if (!this.c) this.c = { ink: cssVar('--ink'), ink2: cssVar('--ink-2'), ink3: cssVar('--ink-3'), grid: cssVar('--grid'), surf: cssVar('--chart'), warn: cssVar('--warn'), crit: cssVar('--crit') };
    return this.c;
  }
  yAxis(g, w, box, lo, hi) {
    const c = this.theme(); const { out, dec } = ticks(lo, hi, Math.max(2, Math.floor(box.h / 34)));
    g.textAlign = 'right'; g.textBaseline = 'middle'; g.lineWidth = 1;
    for (const v of out) {
      const y = Math.round(box.y + box.h * (1 - (v - lo) / (hi - lo))) + 0.5;
      g.strokeStyle = c.grid; g.beginPath(); g.moveTo(box.x, y); g.lineTo(box.x + box.w, y); g.stroke();
      g.fillStyle = c.ink2; g.fillText(v.toLocaleString('ko-KR', { minimumFractionDigits: dec, maximumFractionDigits: dec }), box.x - 6, y);
    }
  }
}

/* ── 시간축 그래프 ──
 * series: [{ tag, name, color(var 이름), dec }], unit, limits 는 한 계열일 때만 그린다 */
export class Trend extends Plot {
  constructor(host, store, { title, tag, unit, dec = 1, series, sec = 120, group, floor0, view, minSpan }) {
    const root = el('section', { class: 'trend' });
    const now = el('span', { class: 'now num' }), flag = el('span', { class: 'flag' });
    const keys = el('div', { class: 'keys' });
    const single = series.length === 1;
    const cap = el('div', { class: 'cap' }, el('h3', { text: title }), tag ? el('span', { class: 'tag', text: tag }) : null, single ? flag : el('span', { class: 'tag', text: unit }), single ? now : null);
    const plot = el('div', { class: 'plot', tabindex: 0, role: 'img', 'aria-label': `${title} 추세 그래프` });
    root.append(cap, ...(single ? [] : [keys]), plot); host.append(root);
    super(plot);
    Object.assign(this, { root, store, unit, dec, series, sec, group, now, flag, single, floor0, view, minSpan, limits: null, sp: null, level: 0 });
    for (const s of series) { s.hex = cssVar(s.color); if (!single) { s.val = el('b'); keys.append(el('span', {}, el('i', { style: `background:${s.hex}` }), s.name, s.val)); } }
    group?.list.add(this);
    plot.addEventListener('pointermove', (e) => this._hover(e.offsetX, e.clientX, e.clientY));
    plot.addEventListener('pointerleave', () => { tip(); this.group ? this.group.set(null) : (this.ht = null, this.draw()); });
    plot.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const a = this.store.t; if (!a.length) return;
      const cur = (this.group ? this.group.t : this.ht) ?? a[a.length - 1];
      const x = this._x(cur + (e.key === 'ArrowLeft' ? -1000 : 1000)); const r = plot.getBoundingClientRect(); this._hover(x, r.left + x, r.top + 24); e.preventDefault();
    });
    plot.addEventListener('blur', () => { tip(); this.group ? this.group.set(null) : (this.ht = null, this.draw()); });
  }
  destroy() { this.ro.disconnect(); this.group?.list.delete(this); this.root.remove(); }
  _x(t) { const b = this.box; return b ? b.x + b.w * (1 - (this.end - t) / (this.sec * 1000)) : 0; }
  _hover(px, cx, cy) {
    const b = this.box, a = this.store.t; if (!b || !a.length) return;
    const t = this.end - (1 - (px - b.x) / b.w) * this.sec * 1000; const i0 = this.store.from(this.sec);
    let best = -1, bd = Infinity; for (let i = i0; i < a.length; i++) { const d = Math.abs(a[i] - t); if (d < bd) { bd = d; best = i; } }
    if (best < 0) return;
    if (this.group) this.group.set(a[best]); else { this.ht = a[best]; this.draw(); }
    const rows = this.series.map((s) => ({ color: s.hex, value: `${fmt(this.store.v.get(s.tag)[best], this.dec)} ${this.unit}`, name: this.single ? '' : s.name }));
    if (this.single && this.limits) { const [, l, h] = this.limits; if (h !== null) rows.push({ value: fmt(h, this.dec), name: '주의 상한' }); if (l !== null) rows.push({ value: fmt(l, this.dec), name: '주의 하한' }); }
    tip(cx, cy, clock(a[best]), rows);
  }
  update({ limits, sp, level } = {}) {
    this.limits = limits ?? null; this.sp = sp ?? null; this.level = level ?? 0;
    const n = this.store.t.length - 1;
    if (this.single) {
      const v = this.store.v.get(this.series[0].tag)[n];
      this.now.replaceChildren(fmt(v, this.dec), el('small', { text: this.unit }));
      this.flag.replaceChildren(...(this.level > 0 ? [el('i', { class: `lamp ${this.level === 2 ? 'hold' : 'warn'}` }), this.level === 2 ? '이상' : '주의'] : []));
    } else for (const s of this.series) put(s.val, fmt(this.store.v.get(s.tag)[n], this.dec));
    this.draw();
  }
  draw() {
    const o = this.begin(); if (!o) return; const { g, w, h } = o; const c = this.theme(); const st = this.store;
    const N = st.t.length; if (!N) return;
    const i0 = st.from(this.sec); this.end = st.t[N - 1];
    let lo = Infinity, hi = -Infinity;
    for (const s of this.series) { const a = st.v.get(s.tag); for (let i = i0; i < N; i++) { const v = a[i]; if (v === null) continue; if (v < lo) lo = v; if (v > hi) hi = v; } }
    if (!Number.isFinite(lo)) return;
    if (this.single && this.limits) { for (const k of [1, 2]) { const v = this.limits[k]; if (v !== null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } } }
    if (this.floor0) lo = Math.min(0, lo);
    const min = this.minSpan ?? 10 ** -this.dec * 6; if (hi - lo < min) { if (this.floor0 && lo >= 0) hi = lo + min; else { const m = (hi + lo) / 2; lo = m - min / 2; hi = m + min / 2; } }
    if (this.view) [lo, hi] = this.view; else { const pad = (hi - lo) * 0.1; const neg = lo < 0; lo -= pad; hi += pad; if (!neg && lo < 0) lo = 0; }
    const { out, dec } = ticks(lo, hi, 4); const wide = Math.max(...out.map((v) => g.measureText(v.toLocaleString('ko-KR', { minimumFractionDigits: dec, maximumFractionDigits: dec })).width), 18);
    const b = this.box = { x: Math.ceil(wide) + 16, y: 8, w: 0, h: h - 8 - 21 }; b.w = w - b.x - 12; if (b.h < 20 || b.w < 40) return;
    const Y = (v) => b.y + b.h * (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)); const X = (t) => this._x(t);
    this.yAxis(g, w, b, lo, hi);
    // 시간 눈금
    const stepS = [10, 20, 30, 60, 120, 300, 600].find((s) => (b.w * s) / this.sec > 74) ?? 600;
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = c.ink2;
    const off = new Date(this.end).getTimezoneOffset() * 60000;
    for (let t = Math.floor((this.end - off) / (stepS * 1000)) * stepS * 1000 + off; t > this.end - this.sec * 1000; t -= stepS * 1000) {
      const x = X(t); if (x < b.x + 20 || x > b.x + b.w - 14) continue; g.fillText(stepS < 60 ? clock(t) : clock(t).slice(0, 5), x, h - 6);
      g.strokeStyle = c.grid; g.beginPath(); g.moveTo(Math.round(x) + .5, b.y + b.h); g.lineTo(Math.round(x) + .5, b.y + b.h + 4); g.stroke();
    }
    // 한계선(계열이 하나일 때만)
    if (this.single && this.limits) {
      g.lineWidth = 1.5; g.setLineDash([6, 4]); g.strokeStyle = c.ink3;
      for (const [k, name] of [[1, '하한'], [2, '상한']]) {
        const v = this.limits[k]; if (v === null) continue; const y = Y(v); if (y < b.y - 1 || y > b.y + b.h + 1) continue;
        g.beginPath(); g.moveTo(b.x, y); g.lineTo(b.x + b.w, y); g.stroke();
        g.fillStyle = c.ink2; g.textAlign = 'left'; g.textBaseline = k === 1 ? 'top' : 'bottom'; const lab = `${name} ${fmt(v, this.dec)}`;
        g.save(); g.setLineDash([]); g.lineWidth = 3; g.strokeStyle = c.surf; g.strokeText(lab, b.x + 5, y + (k === 1 ? 3 : -2)); g.fillText(lab, b.x + 5, y + (k === 1 ? 3 : -2)); g.restore();
      }
      g.setLineDash([]);
    }
    g.save(); g.beginPath(); g.rect(b.x, 0, b.w + 8, h); g.clip();
    for (const s of this.series) {
      const a = st.v.get(s.tag); g.strokeStyle = s.hex; g.lineWidth = 2; g.beginPath(); let pen = false; let x0 = null, xl = null;
      for (let i = Math.max(0, i0 - 1); i < N; i++) { if (a[i] === null) { pen = false; continue; } const x = X(st.t[i]), y = Y(a[i]); pen ? g.lineTo(x, y) : g.moveTo(x, y); pen = true; x0 ??= x; xl = x; }
      g.stroke();
      if (this.single && x0 !== null) { g.lineTo(xl, b.y + b.h); g.lineTo(x0, b.y + b.h); g.closePath(); g.globalAlpha = .09; g.fillStyle = s.hex; g.fill(); g.globalAlpha = 1; }
    }
    g.restore();
    for (const s of this.series) { const v = st.v.get(s.tag)[N - 1]; if (v === null) continue; g.fillStyle = c.surf; g.beginPath(); g.arc(X(this.end), Y(v), 6, 0, 7); g.fill(); g.fillStyle = this.single && this.level > 0 ? (this.level === 2 ? c.crit : c.warn) : s.hex; g.beginPath(); g.arc(X(this.end), Y(v), 4, 0, 7); g.fill(); }
    const ht = this.group ? this.group.t : this.ht;
    if (ht && ht >= this.end - this.sec * 1000) {
      const i = st.t.indexOf(ht); const x = Math.round(X(ht)) + .5; g.strokeStyle = c.ink2; g.lineWidth = 1; g.beginPath(); g.moveTo(x, b.y); g.lineTo(x, b.y + b.h); g.stroke();
      if (i >= 0) for (const s of this.series) { const v = st.v.get(s.tag)[i]; if (v === null) continue; g.fillStyle = c.surf; g.beginPath(); g.arc(x, Y(v), 5.5, 0, 7); g.fill(); g.fillStyle = s.hex; g.beginPath(); g.arc(x, Y(v), 3.5, 0, 7); g.fill(); }
    }
  }
}
export { Plot, ticks };

/* ── 머리띠 통신 표시 ── */
export class Link {
  constructor(root) {
    this.root = root; this.beat = el('i', { class: 'beat' }); this.a = el('b'); this.b = el('span', { class: 'num' });
    root.append(this.beat, el('div', {}, this.a, this.b)); this.last = 0;
    setInterval(() => this.tick(), 500);
  }
  packet(p) { this.last = performance.now(); this.seq = p.seq; put(this.a, clock(p.t)); this.beat.classList.remove('on'); void this.beat.offsetWidth; this.beat.classList.add('on'); this.tick(); }
  tick() { const lost = performance.now() - this.last > 3500; this.root.classList.toggle('lost', lost); put(this.b, lost ? '수신 끊김' : `1초 수신 · ${this.seq}회`); }
}

/* ── 바닥 경보줄 ── */
export class AlarmBar {
  constructor(root, { onAck, onOpen }) {
    this.root = root; this.lamp = el('i', { class: 'lamp' }); this.time = el('time'); this.txt = el('span', { class: 'txt' }); this.more = el('span', { class: 'num' });
    this.ack = el('button', { class: 'btn', text: '경보 확인', onclick: () => onAck() });
    root.append(el('div', { class: 'msg', role: 'status' }, this.lamp, this.time, this.txt), el('span', { class: 'fill' }), this.more, this.ack, el('button', { class: 'btn', text: '이력 보기', onclick: () => onOpen() }));
  }
  update(list) {
    const act = list.filter((a) => a.key && !a.clearedAt).sort((a, b) => (a.acked - b.acked) || (b.level - a.level) || (b.t - a.t));
    const open = list.filter((a) => a.key && !a.acked); const top = act[0] ?? open[0];
    const lv = act[0]?.level ?? 0;
    this.root.className = `foot l${lv}${act.some((a) => a.level === 2 && !a.acked) ? ' new' : ''}`;
    this.lamp.className = `lamp ${lv === 2 ? 'hold' : lv === 1 ? 'warn' : 'run'}`;
    if (top) { put(this.time, clock(top.t)); put(this.txt, `${top.src} · ${top.text}${top.clearedAt ? ' — 정상으로 돌아옴' : ''}`); } else { put(this.time, ''); put(this.txt, '발생한 경보가 없습니다'); }
    put(this.more, act.length > 1 ? `진행 중 ${act.length}건` : ''); this.ack.disabled = !open.length;
  }
}

/* ── 이력 표 ── */
export function alarmRows(tbody, list) {
  const sig = list.map((a) => `${a.id}:${a.clearedAt ?? ''}:${a.acked}:${a.level}`).join();
  if (tbody.dataset.sig === sig) return; tbody.dataset.sig = sig;
  tbody.replaceChildren(...list.map((a) => el('tr', {},
    el('td', {}, el('time', { text: clock(a.t) })),
    el('td', {}, el('span', { class: 'state' }, el('i', { class: `lamp ${a.level === 2 ? 'hold' : a.level === 1 ? 'warn' : 'idle'}` }), a.level === 2 ? '이상' : a.level === 1 ? '주의' : '기록')),
    el('td', {}, el('span', { text: a.src })),
    el('td', { class: 'wide', text: a.text }),
    el('td', { text: !a.key ? '' : a.clearedAt ? `해제 ${clock(a.clearedAt)}` : '진행 중' }),
    el('td', { text: !a.key ? '' : a.acked ? '확인함' : '미확인' }),
  )));
}

let toastT;
export function toast(msg) { let t = $('.toast'); if (!t) { t = el('div', { class: 'toast', role: 'status' }); document.body.append(t); } t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3600); }

/* ── 증감 입력 ── */
export function stepper({ value, step, min, max, dec, label, onset }) {
  const inp = el('input', { type: 'text', inputmode: 'decimal', 'aria-label': label });
  let cur = value; const show = () => { inp.value = cur.toFixed(dec); };
  const send = async (v) => { if (!Number.isFinite(v)) { show(); toast('숫자를 넣어 주세요.'); return; } const n = Math.min(max, Math.max(min, v)); if (n !== v) toast(`${label}: ${min}~${max} 범위에서 넣을 수 있습니다.`); cur = n; show(); await onset(n); };
  const bump = (d) => send(+(cur + d * step).toFixed(6));
  inp.addEventListener('change', () => send(parseFloat(inp.value.replace(/,/g, ''))));
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); if (e.key === 'ArrowUp') { bump(1); e.preventDefault(); } if (e.key === 'ArrowDown') { bump(-1); e.preventDefault(); } });
  const root = el('span', { class: 'step' }, el('button', { type: 'button', 'aria-label': `${label} 내리기`, text: '−', onclick: () => bump(-1) }), inp, el('button', { type: 'button', 'aria-label': `${label} 올리기`, text: '+', onclick: () => bump(1) }));
  show(); return { root, sync: (v) => { if (document.activeElement !== inp && v !== cur) { cur = v; show(); } } };
}

export function tabs(nav, views, onchange) {
  const go = (id) => { for (const b of nav.querySelectorAll('button')) b.setAttribute('aria-selected', String(b.dataset.view === id)); for (const v of views) v.hidden = v.id !== `v-${id}`; onchange?.(id); };
  nav.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go(b.dataset.view); });
  return go;
}
