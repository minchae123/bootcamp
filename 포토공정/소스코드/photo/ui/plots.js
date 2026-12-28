/* 포토 전용 그림: 확대 단면, 빛 세기 분포, 노광 지도, 노광량·초점 창, 선폭·겹침 지도, 웨이퍼별 선폭 */
import { el, fmt, cssVar, clock, Plot, ticks, tip } from '../../common/ui/kit.js';
import { base, cdAt, contrast, dof, intensity, threshold, wall } from '../plc/physics.js';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => a + (b - a) * k;
const hash = (i) => { const x = Math.sin(i * 127.1) * 43758.5453; return x - Math.floor(x); };
export function card(host, title, tag, cls = '') { const now = el('span', { class: 'now num' }), plot = el('div', { class: 'plot', role: 'img', 'aria-label': title }); host.append(el('section', { class: `trend ${cls}` }, el('div', { class: 'cap' }, el('h3', { text: title }), tag ? el('span', { class: 'tag', text: tag }) : null, now), plot)); return { now, plot }; }
const set = (n, v, u) => n.replaceChildren(v, el('small', { text: u }));

/* 지금 빛의 조건: 노광 중이면 센서값, 아니면 레시피 값 */
export const light = (p) => { const live = p.state === 'RUN' && p.steps[p.step].id === 'expose' && p.v['ET-102'] > p.recipe.dose * .5; return live ? { live, dose: p.v['ET-102'], z: p.v['ZT-204'], vib: p.v['VT-302'] } : { live, dose: p.recipe.dose, z: p.recipe.focus, vib: 2 }; };

/* ── 감광막 확대 단면 ── */
const C = { si: '#6d7981', pr: '#b0608f', lit: '#e2a9ca', open: '#1a1814', uv: '150,112,255', water: '#6fb6de', solvent: '#f0a13a', mask: '#0f1216' };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), P0 = rgb(C.pr), P1 = rgb(C.lit);
export class ProfileView {
  constructor(plot) { this.plot = plot; this.cv = el('canvas', { role: 'img', 'aria-label': '감광막 확대 단면' }); plot.append(this.cv); this.g = this.cv.getContext('2d'); this.t = 0; this.last = performance.now(); const loop = () => { this._frame(); requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
  packet(p) { this.prev = this.cur ?? p; this.cur = p; this.at = performance.now(); }
  _frame() {
    const now = performance.now(), dt = Math.min(.1, (now - this.last) / 1000); this.last = now; const w = this.plot.clientWidth, h = this.plot.clientHeight, d = devicePixelRatio || 1; if (!this.cur || !w || !h || document.hidden) return; if (this.cv.width !== Math.round(w * d) || this.cv.height !== Math.round(h * d)) { this.cv.width = Math.round(w * d); this.cv.height = Math.round(h * d); } this.t += dt;
    const { g, cur, prev, t } = this, R = cur.recipe, B = base(R.id); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); const k = clamp((now - this.at) / 1000), same = prev.wafer === cur.wafer && prev.step === cur.step; const v = (tag) => (same ? mix(prev.v[tag], cur.v[tag], k) : cur.v[tag]), run = cur.state === 'RUN', idle = cur.state === 'READY', id = idle ? null : cur.steps[cur.step].id, ts = same ? mix(prev.stepSec, cur.stepSec, k) : cur.stepSec;
    const x0 = 10, x1 = w - 10, wd = x1 - x0, yS = h - Math.max(26, h * .16), Hf = Math.max(34, h * .36), n = 3, pit = wd / n; const past = (a) => ['coat', 'soft', 'move', 'align', 'expose', 'peb', 'dev', 'meas'].indexOf(id) >= ['coat', 'soft', 'move', 'align', 'expose', 'peb', 'dev', 'meas'].indexOf(a);
    g.fillStyle = C.si; g.fillRect(x0, yS, wd, h - yS - 2); g.save(); g.beginPath(); g.rect(x0, 0, wd, h); g.clip(); const each = (fn) => { for (let i = 0; i < n; i++) fn(x0 + (i + .5) * pit, i); };
    const thk = v('DT-403'), T = threshold(B), li = light(cur); const lit = cur.rec.length ? [cur.rec.at(-1)[0], cur.rec.at(-1)[1]] : [li.dose, li.z]; const cond = { dose: id === 'expose' ? li.dose : lit[0], z: id === 'expose' ? li.z : lit[1], vib: li.vib }; const q = contrast(B, cond.z, cond.vib), eff = cond.dose / B.dose; const shown = past('peb') ? 1 : id === 'expose' ? clamp(cur.shot / 4) : 0; const hh = id === 'coat' ? clamp(Hf * Math.sqrt(thk / 106), 0, yS - 6) : Hf;
    let label = '';
    if (!idle && !past('dev') && thk > 1) { // 아직 막이 이어져 있다: 빛을 받은 정도를 색으로 보인다
      const sharp = id === 'peb' ? cur.prot : 0; for (let x = x0; x < x1; x += 2) { const th = ((x - x0) / pit - .5) * 2 * Math.PI; const a = eff * intensity(q, th); const s = clamp(mix(clamp((a - .35) / 1.2), clamp((a - T) * 9 + .5), sharp)) * shown; g.fillStyle = `rgb(${P0.map((c, i) => Math.round(mix(c, P1[i], s))).join()})`; g.fillRect(x, yS - hh, 2.4, hh); }
    }
    if (past('dev')) { // 녹아 나간 뒤 남은 무늬
      const cd = cur.cdNow ?? cdAt(R, cond), lw = pit * clamp(cd / (2 * B.cd), 0, 1), lean = Math.min(pit * .2, Hf / Math.tan(wall(R, cond.z, cond.vib) * Math.PI / 180) * 1.5), left = Hf * clamp(v('DT-501') / Math.max(1, cur.thk)); const wet = id === 'dev' && ts > 4.5 && ts < 28; if (wet) { g.fillStyle = 'rgba(111,182,222,.34)'; g.fillRect(x0, yS - Hf - 16, wd, Hf + 16); }
      if (left > .5) { g.fillStyle = C.lit; g.fillRect(x0, yS - left, wd, left); } g.fillStyle = C.pr; for (let i = 0; i <= n; i++) { const c = x0 + i * pit; g.beginPath(); g.moveTo(c - lw / 2, yS); g.lineTo(c - lw / 2 + lean, yS - Hf); g.lineTo(c + lw / 2 - lean, yS - Hf); g.lineTo(c + lw / 2, yS); g.fill(); }
      if (wet && left > 1 && run) { g.fillStyle = C.lit; for (let i = 0; i < 22; i++) { const u = (t * .5 + hash(i)) % 1; g.globalAlpha = 1 - u; g.beginPath(); g.arc(x0 + (Math.floor(hash(i + 3) * n) + .5 + (hash(i + 8) - .5) * .4) * pit, yS - left - u * 30, 2.4, 0, 7); g.fill(); } g.globalAlpha = 1; }
      if (id === 'meas') { const c = x0 + pit, y = yS - Hf - 13; g.strokeStyle = cssVar('--ink'); g.lineWidth = 1.4; g.beginPath(); for (const s of [-1, 1]) { g.moveTo(c + s * lw / 2, y - 5); g.lineTo(c + s * lw / 2, y + 8); } g.moveTo(c - lw / 2, y); g.lineTo(c + lw / 2, y); g.stroke(); } label = id === 'meas' ? `선폭 ${fmt(cd, 1)} nm` : ts < 4.5 ? '현상 전' : left > 1 ? `빛 받은 곳 ${fmt(cur.v['DT-501'], 0)} nm 남음` : '무늬가 드러났습니다';
    } else if (id === 'coat') { label = thk < 1 ? '맨 실리콘 표면' : `막 두께 ${fmt(cur.v['DT-403'], 0)} nm`; if (run && ts > 8 && ts < 20) { g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 2; for (let i = 0; i < 3; i++) { const u = (t * 1.3 + i / 3) % 1; g.globalAlpha = 1 - u; for (const s of [-1, 1]) { const x = w / 2 + s * u * wd / 2, y = yS - hh / 2; g.beginPath(); g.moveTo(x - 7 * s, y - 6); g.lineTo(x, y); g.lineTo(x - 7 * s, y + 6); g.stroke(); } } g.globalAlpha = 1; } } else if (id === 'soft') {
      const s = 1 - clamp((ts - 4) / 13); g.fillStyle = C.solvent; for (let i = 0; i < 40; i++) if (hash(i + 20) < s * .9 + .1) { g.beginPath(); g.arc(x0 + hash(i) * wd, yS - 5 - hash(i + 7) * (Hf - 9), 2.3, 0, 7); g.fill(); } if (run && s < 1 && s > 0) for (let i = 0; i < 12; i++) { const u = (t * .6 + hash(i + 2)) % 1; g.globalAlpha = (1 - u) * clamp(s * 2); g.beginPath(); g.arc(x0 + hash(i + 11) * wd, yS - Hf - u * 34, 2.3, 0, 7); g.fill(); } g.globalAlpha = 1; label = '용매가 날아갑니다';
    } else if (id === 'move' || id === 'align') label = `굳은 감광막 ${fmt(thk, 0)} nm`; else if (id === 'expose') {
      const my = 14; g.fillStyle = '#c9dfe9'; g.fillRect(x0, my - 8, wd, 7); g.fillStyle = C.mask; for (let i = 0; i <= n; i++) g.fillRect(x0 + i * pit - pit / 4, my - 1, pit / 2, 7); if (li.live) for (let x = x0; x < x1; x += 3) { const a = li.dose / B.dose * intensity(q, ((x - x0) / pit - .5) * 2 * Math.PI); const y0 = my + 6; const gr = g.createLinearGradient(0, y0, 0, yS - Hf); gr.addColorStop(0, `rgba(${C.uv},${Math.abs(((x - x0) / pit % 1) - .5) < .25 ? .62 : .02})`); gr.addColorStop(1, `rgba(${C.uv},${clamp(a * .36)})`); g.fillStyle = gr; g.fillRect(x, y0, 3, yS - Hf - y0); } label = li.live ? '마스크가 뚫린 곳만 빛을 받습니다' : cur.state === 'HOLD' ? '빛을 막았습니다' : '빛을 켜는 중';
    } else if (id === 'peb') label = `반응 ${fmt(cur.prot * 100, 0)}%`; else label = '웨이퍼를 기다립니다';
    g.restore(); g.textBaseline = 'middle'; const lab = (s, x, y, al = 'left') => { g.font = "600 11.5px 'IBM Plex Sans KR'"; const tw = g.measureText(s).width, l = al === 'left' ? x : x - tw - 10; g.fillStyle = 'rgba(18,17,14,.84)'; g.fillRect(l, y - 9, tw + 10, 18); g.fillStyle = '#eef0f1'; g.textAlign = 'left'; g.fillText(s, l + 5, y + .5); }; lab('실리콘', x0 + 5, (yS + h) / 2 - 1); if (!idle && thk > 1 && hh > 20) lab('감광막', x0 + 5, yS - 12); if (label) lab(label, x1 - 4, id === 'expose' ? 34 : 12, 'right');
  }
}

/* ── 웨이퍼 면에 닿는 빛의 세기 ── */
export class Aerial extends Plot {
  constructor(host) {
    const c = card(host, '빛 세기 분포', 'mJ/cm²'); super(c.plot); this.now = c.now;
    c.plot.addEventListener('pointermove', (e) => { const b = this.b; if (!b || !this.p) return; this.hx = clamp((e.offsetX - b.x) / b.w) * 2 - 1; this.draw(); const { q, r, li } = this._c(), th = this.hx * 2 * Math.PI; tip(e.clientX, e.clientY, `가운데에서 ${fmt(this.hx * 2 * r.cd, 0)} nm`, [{ color: cssVar('--s1'), value: `${fmt(li.dose * intensity(q, th), 1)} mJ/cm²`, name: li.live ? '지금' : '설정값' }, { value: li.dose * intensity(q, th) > threshold(r) * r.dose ? '녹는다' : '남는다', name: '현상하면' }]); }); c.plot.addEventListener('pointerleave', () => { this.hx = null; tip(); this.draw(); });
  }
  _c() { const r = base(this.p.recipe.id), li = light(this.p); return { r, li, q: contrast(r, li.z, li.vib) }; }
  update(p) { this.p = p; const { q } = this._c(); set(this.now, fmt(100 * q.c1, 0), '% 선명도'); this.draw(); }
  draw() {
    if (!this.p) return; const o = this.begin(); if (!o) return; const { g, w, h } = o, c = this.theme(), { r, li, q } = this._c(), s1 = cssVar('--s1'); const hi = Math.max(r.lim.dose[1], li.dose) * 1.75, b = this.b = { x: 34, y: 8, w: w - 46, h: h - 29 }; if (b.h < 24) return; const X = (u) => b.x + b.w * (u + 1) / 2, Y = (v) => b.y + b.h * (1 - v / hi), Th = threshold(r) * r.dose; this.yAxis(g, w, b, 0, hi);
    const line = (dose, k, col, lw) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); for (let i = 0; i <= 90; i++) { const u = i / 45 - 1; const y = Y(dose * intensity(k, u * 2 * Math.PI)); i ? g.lineTo(X(u), y) : g.moveTo(X(u), y); } g.stroke(); };
    g.fillStyle = s1; g.globalAlpha = .2; for (let i = 0; i < 180; i++) { const u = i / 90 - 1, a = li.dose * intensity(q, u * 2 * Math.PI); if (a > Th) g.fillRect(X(u), Y(a), b.w / 180 + .6, Y(Th) - Y(a)); } g.globalAlpha = 1; line(r.dose, contrast(r), c.ink3, 2); line(li.dose, q, s1, 2.5);
    g.strokeStyle = c.ink2; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(b.x, Y(Th)); g.lineTo(b.x + b.w, Y(Th)); g.stroke(); g.setLineDash([]); g.textBaseline = 'alphabetic'; g.fillStyle = c.ink2; g.textAlign = 'left'; g.lineWidth = 4; g.strokeStyle = c.surf; g.lineJoin = 'round'; g.strokeText('이보다 세면 녹는다', b.x + 4, Y(Th) - 6); g.fillText('이보다 세면 녹는다', b.x + 4, Y(Th) - 6); g.textAlign = 'center'; for (const u of [-.5, 0, .5]) g.fillText(u ? `${fmt(u * 2 * r.cd, 0)}` : '0 nm', X(u), h - 6);
    let kx = b.x + b.w - 100; for (const [n, col] of [['기준', c.ink3], [li.live ? '지금' : '설정', s1]]) { g.fillStyle = col; g.fillRect(kx, b.y + 6, 14, 2.5); g.fillStyle = c.ink2; g.textAlign = 'left'; g.fillText(n, kx + 18, b.y + 11); kx += 50; } if (this.hx != null) { g.strokeStyle = c.ink2; g.lineWidth = 1; g.beginPath(); g.moveTo(X(this.hx), b.y); g.lineTo(X(this.hx), b.y + b.h); g.stroke(); }
  }
}

/* ── 웨이퍼 지도 ── */
const LOW = [51, 140, 237], MID = [64, 64, 62], HIGH = [235, 98, 99]; const tone = (k) => { const q = clamp(k, -1, 1), b = q < 0 ? LOW : HIGH; return `rgb(${MID.map((v, i) => Math.round(v + (b[i] - v) * Math.abs(q))).join()})`; };
function drawFields(g, cx, cy, r, defs, color, hot = -1) {
  g.fillStyle = '#2b2a25'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); const w = defs.field.w * r, h = defs.field.h * r; defs.fields.forEach(([x, y], i) => { g.fillStyle = color(i); g.fillRect(cx + x * r - w / 2 + 1, cy - y * r - h / 2 + 1, w - 2, h - 2); if (i === hot) { g.strokeStyle = cssVar('--ink'); g.lineWidth = 2; g.strokeRect(cx + x * r - w / 2 + 1, cy - y * r - h / 2 + 1, w - 2, h - 2); } });
  g.strokeStyle = cssVar('--ink-3'); g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke(); g.fillStyle = cssVar('--ink-2'); g.fillRect(cx - 4, cy + r - 3, 8, 5);
}
class FieldPlot extends Plot {
  constructor(plot, defs, foot) { super(plot); this.defs = defs; this.foot = foot; this.hot = -1; plot.addEventListener('pointermove', (e) => { const s = this.s; if (!s) return; const i = defs.fields.findIndex(([x, y]) => Math.abs(s.cx + x * s.r - e.offsetX) < defs.field.w * s.r / 2 && Math.abs(s.cy - y * s.r - e.offsetY) < defs.field.h * s.r / 2); if (i !== this.hot) { this.hot = i; this.draw(); } const rows = i < 0 ? null : this.rows(i); rows ? tip(e.clientX, e.clientY, `${i + 1}번째 필드`, rows) : tip(); }); plot.addEventListener('pointerleave', () => { this.hot = -1; tip(); this.draw(); }); }
  frame() { const o = this.begin(); if (!o) return null; const { g, w, h } = o; const r = Math.min(w / 2 - 12, (h - this.foot - 12) / 2); if (r < 24) return null; this.s = { cx: w / 2, cy: r + 5, r }; return { g, w, h, c: this.theme(), ...this.s }; }
}
/* 찍은 필드. 노광량이 벗어난 필드는 빗금으로도 구분한다 */
export class ShotMap extends FieldPlot {
  constructor(host, defs) { const c = card(host, '노광 지도', 'CT-305'); super(c.plot, defs, 0); this.now = c.now; }
  rows(i) { const q = this.p?.rec[i]; return q ? [{ value: `${fmt(q[0], 2)} mJ/cm²`, name: '받은 빛' }, { value: `${fmt(q[1], 0)} nm`, name: '초점' }] : [{ value: '–', name: '아직 찍지 않음' }]; }
  update(p) { this.p = p; set(this.now, fmt(p.rec.length, 0), `/ ${this.defs.fields.length}`); this.draw(); }
  draw() { const f = this.frame(); if (!f || !this.p) return; const { g, cx, cy, r } = f, { rec, recipe, state, step, steps } = this.p; const bad = (q) => Math.abs(q[0] - recipe.dose) > .8 || Math.abs(q[1] - recipe.focus) > 22; drawFields(g, cx, cy, r, this.defs, (i) => (rec[i] ? (bad(rec[i]) ? cssVar('--crit') : '#8a70e6') : '#45443d'), state !== 'READY' && steps[step].id === 'expose' ? rec.length : this.hot); const w = this.defs.field.w * r, h = this.defs.field.h * r; g.strokeStyle = '#fff'; g.lineWidth = 1.4; rec.forEach((q, i) => { if (!bad(q)) return; const [x, y] = this.defs.fields[i]; g.beginPath(); g.moveTo(cx + x * r - w / 2 + 3, cy - y * r + h / 2 - 3); g.lineTo(cx + x * r + w / 2 - 3, cy - y * r - h / 2 + 3); g.stroke(); }); }
}
export class CdMap extends FieldPlot {
  constructor(plot, defs) { super(plot, defs, 44); }
  set(m) { this.m = m; this.draw(); }
  rows(i) { if (!this.m) return null; const d = this.m.cd[i] - this.m.target; return [{ value: `${fmt(this.m.cd[i], 2)} nm`, name: `목표 대비 ${d >= 0 ? '+' : ''}${fmt(d, 2)}` }]; }
  draw() { const f = this.frame(); if (!f) return; const { g, w, h, c, cx, cy, r } = f, m = this.m; drawFields(g, cx, cy, r, this.defs, (i) => (m ? tone((m.cd[i] - m.target) / m.tol) : '#45443d'), this.hot); if (!m) return empty(g, c, cx, cy); const bw = Math.min(280, w - 50), bx = cx - bw / 2, by = h - 34; for (let i = 0; i < bw; i++) { g.fillStyle = tone(i / bw * 2 - 1); g.fillRect(bx + i, by, 1.5, 9); } g.fillStyle = c.ink2; g.font = "11.5px 'IBM Plex Sans KR'"; g.textBaseline = 'alphabetic'; for (const [t, x, al] of [[`${fmt(m.target - m.tol, 1)} nm 가늚`, bx, 'left'], [`목표 ${m.target}`, cx, 'center'], [`굵음 ${fmt(m.target + m.tol, 1)} nm`, bx + bw, 'right']]) { g.textAlign = al; g.fillText(t, x, by + 24); } }
}
const empty = (g, c, cx, cy) => { g.font = "13px 'IBM Plex Sans KR'"; g.textAlign = 'center'; g.textBaseline = 'middle'; const s = '측정이 끝나면 여기에 나옵니다', w = g.measureText(s).width; g.fillStyle = 'rgba(18,17,14,.86)'; g.fillRect(cx - w / 2 - 10, cy - 14, w + 20, 28); g.fillStyle = c.ink; g.fillText(s, cx, cy); };
/* 화살표: 앞 층 무늬에서 어긋난 방향과 크기 */
export class OvlMap extends FieldPlot {
  constructor(plot, defs) { super(plot, defs, 44); }
  set(m) { this.m = m; this.draw(); }
  rows(i) { if (!this.m) return null; const [x, y] = this.m.ov[i]; return [{ value: `${fmt(Math.hypot(x, y), 2)} nm`, name: `가로 ${fmt(x, 2)} · 세로 ${fmt(y, 2)}` }]; }
  draw() {
    const f = this.frame(); if (!f) return; const { g, h, c, cx, cy, r } = f, m = this.m; drawFields(g, cx, cy, r, this.defs, () => '#3a3933', this.hot); if (!m) return empty(g, c, cx, cy); const S = this.defs.field.h * r / Math.max(4.2, m.ovl * 1.25); const arrow = (x, y, dx, dy, col) => { const l = Math.hypot(dx, dy); if (l < 1) return; const a = Math.atan2(dy, dx), q = Math.min(6, 2.5 + l * .22); g.strokeStyle = g.fillStyle = col; g.lineWidth = 1.8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx - Math.cos(a) * q, y + dy - Math.sin(a) * q); g.stroke(); g.beginPath(); g.moveTo(x + dx, y + dy); g.lineTo(x + dx - q * 1.5 * Math.cos(a - .5), y + dy - q * 1.5 * Math.sin(a - .5)); g.lineTo(x + dx - q * 1.5 * Math.cos(a + .5), y + dy - q * 1.5 * Math.sin(a + .5)); g.fill(); };
    this.defs.fields.forEach(([x, y], i) => { const [ox, oy] = m.ov[i]; arrow(cx + x * r - ox * S / 2, cy - y * r + oy * S / 2, ox * S, -oy * S, cssVar('--s1')); }); const by = h - 22; arrow(cx - 60, by, 2 * S, 0, cssVar('--ink')); g.fillStyle = c.ink2; g.font = "11.5px 'IBM Plex Sans KR'"; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillText('이 길이가 2 nm', cx - 60 + 2 * S + 10, by + 4);
  }
}

/* ── 노광량·초점에 따른 이론 선폭 + 실제로 잰 점 ── */
const DOSES = [[.92, '--s2'], [1, '--s1'], [1.08, '--s3']];
export class Window extends Plot {
  constructor(plot, defs) { super(plot); this.defs = defs; plot.addEventListener('pointermove', (e) => { const b = this.b; if (!b) return; this.hz = clamp((e.offsetX - b.x) / b.w) * 2 * b.z - b.z; this.draw(); const r = base(this.p.recipe.id); tip(e.clientX, e.clientY, `초점 ${fmt(this.hz, 0)} nm`, DOSES.map(([k, c]) => ({ color: cssVar(c), value: `${fmt(cdAt(r, { dose: r.dose * k, z: this.hz }), 1)} nm`, name: `${fmt(r.dose * k, 1)} mJ/cm²` }))); }); plot.addEventListener('pointerleave', () => { this.hz = null; tip(); this.draw(); }); }
  update(p, res) { this.p = p; this.res = res; this.draw(); }
  draw() {
    if (!this.p) return; const o = this.begin(); if (!o) return; const { g, w, h } = o, c = this.theme(), r = base(this.p.recipe.id), tol = r.cd * .08; const z = Math.round(dof(r) * .6 / 10) * 10, lo = r.cd * .72, hi = r.cd * 1.2, b = this.b = { x: 44, y: 10, w: w - 118, h: h - 36, z }; if (b.h < 30) return; const X = (q) => b.x + b.w * (q + z) / (2 * z), Y = (v) => b.y + b.h * (1 - (v - lo) / (hi - lo)); this.yAxis(g, w, b, lo, hi); g.textBaseline = 'alphabetic'; g.textAlign = 'center'; g.fillStyle = c.ink2; for (const q of ticks(-z, z, 6).out) g.fillText(`${q}${q === 0 ? ' nm (초점)' : ''}`, X(q), h - 8);
    g.save(); g.beginPath(); g.rect(b.x, b.y, w - b.x, b.h); g.clip(); g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(b.x, Y(r.cd + tol), b.w, Y(r.cd - tol) - Y(r.cd + tol)); g.strokeStyle = c.ink2; g.setLineDash([6, 4]); g.lineWidth = 1.3; for (const v of [r.cd - tol, r.cd + tol]) { g.beginPath(); g.moveTo(b.x, Y(v)); g.lineTo(b.x + b.w, Y(v)); g.stroke(); } g.setLineDash([]); g.textAlign = 'left'; g.fillStyle = c.ink2; g.fillText('합격 범위', b.x + 6, Y(r.cd + tol) + 14);
    for (const [k, col] of DOSES) { g.strokeStyle = cssVar(col); g.lineWidth = 2.2; g.beginPath(); for (let i = 0; i <= 60; i++) { const q = -z + 2 * z * i / 60, y = Y(cdAt(r, { dose: r.dose * k, z: q })); i ? g.lineTo(X(q), y) : g.moveTo(X(q), y); } g.stroke(); g.fillStyle = cssVar(col); const ye = Y(cdAt(r, { dose: r.dose * k, z })); g.fillRect(b.x + b.w + 6, ye - 2, 8, 3); g.fillStyle = c.ink2; g.textAlign = 'left'; g.fillText(`${fmt(r.dose * k, 1)} mJ`, b.x + b.w + 18, ye + 4); }
    const dot = (q, v, fill, r2) => { g.fillStyle = c.surf; g.beginPath(); g.arc(X(clamp(q, -z, z)), Y(clamp(v, lo, hi)), r2 + 2, 0, 7); g.fill(); g.beginPath(); g.arc(X(clamp(q, -z, z)), Y(clamp(v, lo, hi)), r2, 0, 7); if (fill) { g.fillStyle = c.ink; g.fill(); } else { g.strokeStyle = c.ink; g.lineWidth = 2; g.stroke(); } }; dot(this.p.recipe.focus, cdAt(r, { dose: this.p.recipe.dose, z: this.p.recipe.focus }), false, 6); if (this.res && this.res.recipe.id === r.id) dot(this.res.z, this.res.avg, true, 5); if (this.hz != null) { g.strokeStyle = c.ink2; g.lineWidth = 1; g.beginPath(); g.moveTo(X(this.hz), b.y); g.lineTo(X(this.hz), b.y + b.h); g.stroke(); } g.restore();
  }
}
/* ── 최근 웨이퍼의 선폭(목표 대비 %) ── */
export class CdRun extends Plot {
  constructor(plot) { super(plot); plot.addEventListener('pointermove', (e) => { const b = this.b; if (!b || !this.a?.length) return; const i = Math.max(0, Math.min(this.a.length - 1, Math.round((e.offsetX - b.x) / b.w * b.n - .5))); this.hot = i; this.draw(); const x = this.a[i]; tip(e.clientX, e.clientY, `${x.id} · ${clock(x.t)}`, [{ color: cssVar('--s1'), value: `${fmt(x.cd, 2)} nm`, name: `목표 ${x.target}` }, { value: x.ok ? '합격' : `재작업: ${x.why}`, name: x.recipe }]); }); plot.addEventListener('pointerleave', () => { this.hot = null; tip(); this.draw(); }); }
  set(list) { this.a = [...list].reverse(); this.draw(); }
  draw() {
    const o = this.begin(); if (!o || !this.a) return; const { g, w, h } = o, c = this.theme(), a = this.a, dev = (x) => 100 * (x.cd - x.target) / x.target; if (!a.length) { this.b = null; g.fillStyle = c.ink2; g.font = "13px 'IBM Plex Sans KR'"; g.textAlign = 'center'; g.fillText('웨이퍼 한 장이 끝나면 여기에 점이 찍힙니다', w / 2, h / 2); return; } const n = Math.max(10, a.length), m = Math.max(10, ...a.map((x) => Math.abs(dev(x)) + 2)), b = this.b = { x: 44, y: 10, w: w - 58, h: h - 34, n }; if (b.h < 20) return; const X = (i) => b.x + b.w * (i + .5) / n, Y = (v) => b.y + b.h * (1 - (v + m) / (2 * m)); this.yAxis(g, w, b, -m, m); g.textBaseline = 'alphabetic';
    for (const [v, s, dash] of [[8, '합격 상한 +8%', [6, 4]], [0, '목표', []], [-8, '합격 하한 -8%', [6, 4]]]) { g.setLineDash(dash); g.strokeStyle = c.ink2; g.lineWidth = 1.3; g.beginPath(); g.moveTo(b.x, Y(v)); g.lineTo(b.x + b.w, Y(v)); g.stroke(); g.setLineDash([]); g.fillStyle = c.ink2; g.textAlign = 'right'; g.fillText(s, b.x + b.w, Y(v) - 4); }
    const s1 = cssVar('--s1'); g.strokeStyle = s1; g.lineWidth = 2; g.beginPath(); a.forEach((x, i) => (i ? g.lineTo(X(i), Y(dev(x))) : g.moveTo(X(i), Y(dev(x))))); g.stroke(); a.forEach((x, i) => { const r = i === this.hot ? 6 : 4.5; g.fillStyle = c.surf; g.beginPath(); g.arc(X(i), Y(dev(x)), r + 2, 0, 7); g.fill(); g.fillStyle = x.ok ? s1 : cssVar('--crit'); g.beginPath(); if (x.ok) g.arc(X(i), Y(dev(x)), r, 0, 7); else g.rect(X(i) - r, Y(dev(x)) - r, r * 2, r * 2); g.fill(); }); g.fillStyle = c.ink2; g.textAlign = 'left'; g.fillText('먼저 끝난 웨이퍼 → 최근', b.x, h - 7);
  }
}
