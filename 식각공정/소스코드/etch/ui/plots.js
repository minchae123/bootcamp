/* 식각 전용 그래프: 깊이 곡선, 종점(OES) 신호, 위치별 깊이, 49점 속도 지도 */
import { el, fmt, cssVar, Plot, ticks, tip } from '../../common/ui/kit.js';

function card(host, title, tag, cls = '') {
  const now = el('span', { class: 'now num' }), plot = el('div', { class: 'plot', tabindex: 0, role: 'img', 'aria-label': title }); const root = el('section', { class: `trend ${cls}` }, el('div', { class: 'cap' }, el('h3', { text: title }), tag ? el('span', { class: 'tag', text: tag }) : null, now), plot); host.append(root); return { root, now, plot };
}
const at = (a, x) => { let r = null; for (const p of a) if (p[0] <= x + .01) r = p; return r; };
const lerpAt = (a, x) => { for (let i = 1; i < a.length; i++) if (x <= a[i][0]) { const [p, q] = [a[i - 1], a[i]]; return p[1] + (q[1] - p[1]) * (x - p[0]) / (q[0] - p[0] || 1); } return a.at(-1)?.[1] ?? null; };

/* 가로축이 '식각 시간(초)' 인 그래프의 공통 부분 */
class ByTime extends Plot {
  constructor(host, title, tag) {
    const c = card(host, title, tag); super(c.plot); this.now = c.now;
    c.plot.addEventListener('pointermove', (e) => { const b = this.b; if (!b || !this.p) return; this.hx = Math.max(0, Math.min(b.max, (e.offsetX - b.x) / b.w * b.max)); this.draw(); tip(e.clientX, e.clientY, `식각 ${fmt(this.hx, 0)}초`, this.rows(this.hx)); });
    c.plot.addEventListener('pointerleave', () => { this.hx = null; tip(); this.draw(); });
  }
  frame(hi, pad = 46) {
    const o = this.begin(); if (!o) return null; const { g, w, h } = o, c = this.theme(); const max = Math.max(this.p.theory.at(-1)[0], this.p.etchSec, 1); const b = this.b = { x: pad, y: 8, w: w - pad - 14, h: h - 29, max }; if (b.h < 20) return null; const X = (v) => b.x + b.w * v / max, Y = (v) => b.y + b.h * (1 - v / hi); this.yAxis(g, w, b, 0, hi); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = c.ink2; for (const v of ticks(0, max, Math.max(2, b.w / 70)).out) g.fillText(`${v}초`, Math.min(X(v), w - 18), h - 6); return { g, w, h, c, b, X, Y };
  }
  line(f, a, col, lw) { if (a.length < 2) return; const { g, X, Y } = f; g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); a.forEach((q, i) => (i ? g.lineTo(X(q[0]), Y(q[1])) : g.moveTo(X(q[0]), Y(q[1])))); g.stroke(); }
  end(f, e, col) { if (!e) return; const { g, X, Y, c } = f; g.fillStyle = c.surf; g.beginPath(); g.arc(X(e[0]), Y(e[1]), 6, 0, 7); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(X(e[0]), Y(e[1]), 4, 0, 7); g.fill(); }
  cross(f) { if (this.hx == null) return; const { g, X, b, c } = f; g.strokeStyle = c.ink2; g.lineWidth = 1; g.beginPath(); g.moveTo(X(this.hx), b.y); g.lineTo(X(this.hx), b.y + b.h); g.stroke(); }
}

export class Depth extends ByTime {
  constructor(host, title = '식각 깊이 곡선') { super(host, title, 'DT-503'); }
  rows(x) { const m = x <= (this.p.curve.at(-1)?.[0] ?? -1) + 1 ? at(this.p.curve, x) : null; return [m ? { color: cssVar('--s1'), value: `${fmt(m[1], 1)} nm`, name: '실제' } : null, { color: cssVar('--ink-3'), value: `${fmt(lerpAt(this.p.theory, x), 1)} nm`, name: '이론' }].filter(Boolean); }
  update(p) { this.p = p; this.now.replaceChildren(fmt(p.mid, 1), el('small', { text: 'nm' })); this.draw(); }
  draw() {
    if (!this.p) return; const { theory, curve, recipe } = this.p; const f = this.frame(Math.max(recipe.target, theory.at(-1)[1], ...curve.map((q) => q[1])) * 1.14); if (!f) return; const { g, X, Y, b, c } = f, s1 = cssVar('--s1');
    g.lineWidth = 1.5; g.setLineDash([6, 4]); g.strokeStyle = c.ink2; g.beginPath(); g.moveTo(b.x, Y(recipe.target)); g.lineTo(b.x + b.w, Y(recipe.target)); g.stroke(); g.setLineDash([]); g.textAlign = 'left'; g.fillStyle = c.ink2; g.fillText(`목표 ${recipe.target} nm`, b.x + 6, Y(recipe.target) - 5);
    this.line(f, theory, c.ink3, 2); this.line(f, curve, s1, 2.5); this.end(f, curve.at(-1), s1); let kx = b.x + b.w - 96; const yk = b.y + b.h - 8; for (const [n, col] of [['이론', c.ink3], ['실제', s1]]) { g.fillStyle = col; g.fillRect(kx, yk - 5, 14, 2.5); g.fillStyle = c.ink2; g.textAlign = 'left'; g.fillText(n, kx + 18, yk); kx += 50; } this.cross(f);
  }
}

/* 막이 다 뚫리면 반응 생성물 빛이 줄어든다 → 그 순간이 종점 */
export class Endpoint extends ByTime {
  constructor(host, title = '종점 신호 (OES)') { super(host, title, 'AT-501'); }
  rows(x) { const m = x <= (this.p.oes.at(-1)?.[0] ?? -1) + 1 ? at(this.p.oes, x) : null; return m ? [{ color: cssVar('--s1'), value: `${fmt(m[1], 0)} a.u.`, name: this.p.recipe.line }] : [{ value: '–', name: '아직 재지 않음' }]; }
  update(p) { this.p = p; this.now.replaceChildren(p.ep ? fmt(p.ep, 0) : fmt(p.v['AT-501'], 0), el('small', { text: p.ep ? '초에 종점' : 'a.u.' })); this.draw(); }
  draw() {
    if (!this.p) return; const { oes, ep, recipe } = this.p; const f = this.frame(Math.max(700, ...oes.map((q) => q[1])) * 1.1); if (!f) return; const { g, X, b, c } = f, s1 = cssVar('--s1'); this.line(f, oes, s1, 2.5); this.end(f, oes.at(-1), s1); g.fillStyle = c.ink2; g.textAlign = 'left'; g.fillText(recipe.line, b.x + 6, b.y + b.h - 8);
    if (ep) { const x = X(ep); g.strokeStyle = c.ink; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(x, b.y + 14); g.lineTo(x, b.y + b.h); g.stroke(); g.setLineDash([]); g.fillStyle = c.ink; g.font = "600 11.5px 'IBM Plex Sans KR'"; g.textAlign = 'right'; g.fillText(`종점 ${fmt(ep, 0)}초`, Math.max(b.x + 62, x - 5), b.y + 22); } else if (!oes.length) { g.textAlign = 'center'; g.fillText('주 식각이 시작되면 그려집니다', b.x + b.w / 2, b.y + b.h / 2); } this.cross(f);
  }
}

/* 웨이퍼 지름을 따라 25곳의 깊이. 작은 차이를 보려고 점으로 그린다 */
export class Across extends Plot {
  constructor(host, cls = '', title = '웨이퍼 위치별 깊이') { const c = card(host, title, '', cls); super(c.plot); this.now = c.now; c.plot.addEventListener('pointermove', (e) => { const b = this.b; if (!b || !this.p) return; const i = Math.max(0, Math.min(24, Math.round((e.offsetX - b.x) / b.w * 25 - .5))); this.h = i; this.draw(); tip(e.clientX, e.clientY, `중심에서 ${fmt((i - 12) * 12, 0)} mm`, [{ color: cssVar('--s1'), value: `${fmt(this.p.film[i], 1)} nm`, name: '깊이' }]); }); c.plot.addEventListener('pointerleave', () => { this.h = null; tip(); this.draw(); }); }
  update(p) { this.p = p; const f = p.film, a = f.reduce((x, y) => x + y, 0) / f.length; this.now.replaceChildren(a > 1 ? `±${fmt(100 * (Math.max(...f) - Math.min(...f)) / 2 / a, 2)}` : '–', el('small', { text: '% 편차' })); this.draw(); }
  draw() {
    if (!this.p) return; const o = this.begin(); if (!o) return; const { g, w, h } = o, c = this.theme(), f = this.p.film; if (Math.max(...f) < .5) { this.b = null; g.fillStyle = c.ink2; g.textAlign = 'center'; g.fillText('주 식각이 시작되면 그려집니다', w / 2, h / 2); return; } const a = f.reduce((x, y) => x + y, 0) / f.length; const r = Math.max(a * .04, (Math.max(...f) - Math.min(...f)) * .75, 2); const lo = Math.max(0, a - r), hi = a + r; const b = this.b = { x: 50, y: 8, w: w - 62, h: h - 29 }; if (b.h < 20) return; const X = (i) => b.x + b.w * (i + .5) / 25, Y = (v) => b.y + b.h * (1 - (v - lo) / (hi - lo));
    this.yAxis(g, w, b, lo, hi); g.textBaseline = 'alphabetic'; g.fillStyle = c.ink2; for (const [i, t, al] of [[0, '왼쪽 끝', 'left'], [12, '중심', 'center'], [24, '오른쪽 끝', 'right']]) { g.textAlign = al; g.fillText(t, i === 0 ? b.x : i === 24 ? b.x + b.w : X(12), h - 6); }
    g.strokeStyle = c.ink2; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(b.x, Y(a)); g.lineTo(b.x + b.w, Y(a)); g.stroke(); g.setLineDash([]); g.textAlign = 'right'; g.fillText(`점선 = 평균 ${fmt(a, 1)}`, b.x + b.w, b.y + 11);
    f.forEach((v, i) => { g.fillStyle = c.surf; g.beginPath(); g.arc(X(i), Y(v), i === this.h ? 7.5 : 6, 0, 7); g.fill(); g.fillStyle = cssVar('--s1'); g.beginPath(); g.arc(X(i), Y(v), i === this.h ? 5.5 : 4, 0, 7); g.fill(); });
  }
}

export class RateMap extends Plot {
  constructor(host) { const plot = el('div', { class: 'plot', role: 'img', 'aria-label': '49점 식각 속도 지도' }); host.append(plot); super(plot); plot.addEventListener('pointermove', (e) => { const s = this.s; if (!s || !this.res) return; let best = null, d = 26; for (const p of this.res.pts) { const q = Math.hypot(s.cx + p[0] * s.r - e.offsetX, s.cy - p[1] * s.r - e.offsetY); if (q < d) { d = q; best = p; } } this.hp = best; this.draw(); best ? tip(e.clientX, e.clientY, '측정점', [{ value: `${fmt(best[2], 1)} nm/분`, name: `평균 대비 ${best[2] >= this.res.avg ? '+' : ''}${fmt(best[2] - this.res.avg, 1)}` }]) : tip(); }); plot.addEventListener('pointerleave', () => { this.hp = null; tip(); this.draw(); }); }
  set(res) { this.res = res; this.draw(); }
  draw() {
    const o = this.begin(); if (!o) return; const { g, w, h } = o, c = this.theme(); const r = Math.min(w, h - 54) / 2 - 18; if (r < 30) return; const s = this.s = { cx: w / 2, cy: r + 16, r }, res = this.res;
    if (!res) { g.strokeStyle = c.ink3; g.setLineDash([6, 5]); g.lineWidth = 2; g.beginPath(); g.arc(s.cx, s.cy, r, 0, 7); g.stroke(); g.setLineDash([]); g.fillStyle = c.ink2; g.font = "13px 'IBM Plex Sans KR'"; g.textAlign = 'center'; g.fillText('웨이퍼 한 장이 끝나고 측정하면', s.cx, s.cy - 6); g.fillText('여기에 49점 결과가 나옵니다', s.cx, s.cy + 14); return; }
    const v = res.pts.map((p) => p[2]), m = Math.max(...v.map((x) => Math.abs(x - res.avg))) || 1; const tone = (x) => { const k = Math.max(-1, Math.min(1, x / m)), a = [56, 56, 56], b = k < 0 ? [51, 140, 237] : [235, 98, 99], q = Math.abs(k); return `rgb(${a.map((z, i) => Math.round(z + (b[i] - z) * q)).join()})`; };
    const key = `${res.avg}|${res.uni}|${Math.round(r)}`; if (this.img?.key !== key) { const n = 150, cv = document.createElement('canvas'); cv.width = cv.height = n; const q = cv.getContext('2d'); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const x = (i + .5) / n * 2 - 1, y = 1 - (j + .5) / n * 2; if (x * x + y * y > 1.03) continue; let sw = 0, sv = 0; for (const p of res.pts) { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2 + .025, k = 1 / (d * d); sw += k; sv += k * p[2]; } q.fillStyle = tone(sv / sw - res.avg); q.fillRect(i, j, 1, 1); } this.img = { cv, key }; }
    g.save(); g.beginPath(); g.arc(s.cx, s.cy, r, 0, 7); g.clip(); g.imageSmoothingQuality = 'high'; g.drawImage(this.img.cv, s.cx - r, s.cy - r, r * 2, r * 2); g.restore(); g.strokeStyle = c.ink2; g.lineWidth = 2; g.beginPath(); g.arc(s.cx, s.cy, r, 0, 7); g.stroke(); for (const p of res.pts) { g.fillStyle = c.ink; g.beginPath(); g.arc(s.cx + p[0] * r, s.cy - p[1] * r, p === this.hp ? 6 : 2.6, 0, 7); g.fill(); }
    const bw = Math.min(260, w - 80), bx = s.cx - bw / 2, by = h - 34; for (let i = 0; i < bw; i++) { g.fillStyle = tone((i / bw * 2 - 1) * m); g.fillRect(bx + i, by, 1.5, 9); } g.fillStyle = c.ink2; g.font = "11.5px 'IBM Plex Sans KR'"; g.textAlign = 'left'; g.fillText(`${fmt(res.avg - m, 0)} nm/분 느림`, bx, by + 24); g.textAlign = 'right'; g.fillText(`빠름 ${fmt(res.avg + m, 0)} nm/분`, bx + bw, by + 24);
  }
}
