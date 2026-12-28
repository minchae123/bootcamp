/* 2차원 설비 도면의 바탕: 그림 좌표계, 값 보간, 값 상자, 배관. 설비마다 이 클래스를 이어받아 draw(dt) 를 채운다. */
import { cssVar, fmt } from './kit.js';

export const TAU = Math.PI * 2;
export const mix = (a, b, k) => a + (b - a) * k;
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const ease = (k) => { const q = clamp(k); return q * q * (3 - 2 * q); };
export const near = (cur, goal, dt, tau) => goal + (cur - goal) * Math.exp(-dt / tau);

export class Board {
  constructor(host, { W, H, label }) {
    this.host = host; this.W = W; this.H = H; this.cv = document.createElement('canvas'); this.cv.setAttribute('role', 'img'); this.cv.setAttribute('aria-label', label); host.prepend(this.cv); this.g = this.cv.getContext('2d'); this.t = 0;
    this.col = Object.fromEntries([['ink', '--ink'], ['ink2', '--ink-2'], ['ink3', '--ink-3'], ['warn', '--warn'], ['crit', '--crit'], ['good', '--good'], ['accent', '--accent'], ['s1', '--s1'], ['s2', '--s2'], ['s3', '--s3'], ['s4', '--s4']].map(([k, v]) => [k, cssVar(v)]));
    new ResizeObserver(() => this._size()).observe(host); this._size(); this.last = performance.now(); const loop = () => { this._frame(); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  }
  _size() { const w = this.host.clientWidth, h = this.host.clientHeight, d = Math.min(2, devicePixelRatio || 1); if (!w || !h) return; this.cv.width = Math.round(w * d); this.cv.height = Math.round(h * d); const s = Math.min(w / this.W, h / this.H); this.k = s * d; this.ox = (w - this.W * s) / 2 * d; this.oy = (h - this.H * s) / 2 * d; this.fs = clamp(1 / s, 1, 1.3); }
  packet(p) { this.prev = this.cur ?? p; this.cur = p; this.at = performance.now(); }
  /* 패킷 사이를 이어 그리기 위한 값. 표시 숫자는 패킷 값을 그대로 쓴다 */
  v(tag) { return mix(this.prev.v[tag], this.cur.v[tag], this.f); }
  _frame() {
    const now = performance.now(), dt = Math.min(.1, (now - this.last) / 1000); this.last = now; if (!this.cur || document.hidden || !this.k || this.host.offsetParent === null) return; this.t += dt; this.f = Math.min(1, (now - this.at) / 1000);
    const { g } = this; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.cv.width, this.cv.height); g.setTransform(this.k, 0, 0, this.k, this.ox, this.oy); this.draw(dt); this.frames = (this.frames ?? 0) + 1;
  }

  font(px, w = 400, mono) { this.g.font = `${w} ${px * this.fs}px ${mono ? "'IBM Plex Mono'" : "'IBM Plex Sans KR'"}, sans-serif`; }
  text(s, x, y, px, w, c, align = 'left') { const { g } = this; this.font(px, w); g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillStyle = c; g.fillText(s, x, y); return g.measureText(s).width; }
  rect(x, y, w, h, fill, stroke, lw = 1.5, r = 0) { const { g } = this; g.beginPath(); if (r) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); } }
  poly(pts, fill) { const { g } = this; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.fillStyle = fill; g.fill(); }

  /* 값 상자: 이름, 태그(자리가 있을 때만), 값, 단위 */
  box(x, y, w, name, tag, dec, unit, h = 44) {
    const { g, col } = this; const lv = this.cur.lv[tag]; this.rect(x, y, w, h, lv === 2 ? '#4c1f1f' : lv === 1 ? '#44360f' : '#212528', lv === 2 ? col.crit : lv === 1 ? col.warn : '#454d52', lv > 0 ? 2 : 1);
    const nw = this.text(name, x + 8, y + 16, 11, 400, col.ink2); this.font(9.5, 400, 1); if (nw + g.measureText(tag).width < w - 21) { g.textAlign = 'right'; g.fillStyle = col.ink3; g.fillText(tag, x + w - 7, y + 15.5); }
    const tw = this.text(fmt(this.cur.v[tag], dec), x + 8, y + 36, 16, 600, col.ink); this.text(unit, x + 12 + tw, y + 36, 10.5, 400, col.ink2);
  }
  pipe(pts, on, c, w = 9) {
    const { g } = this; g.lineJoin = 'round'; g.lineCap = 'butt'; const path = () => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); };
    path(); g.strokeStyle = '#646e74'; g.lineWidth = w; g.stroke(); path(); g.strokeStyle = '#2a2f33'; g.lineWidth = w - 3.4; g.stroke(); if (on <= .02) return;
    path(); g.globalAlpha = .34; g.strokeStyle = c; g.lineWidth = w - 3.4; g.stroke(); g.globalAlpha = 1; path(); g.strokeStyle = c; g.lineWidth = 3; g.setLineDash([7, 12]); g.lineDashOffset = -this.t * clamp(on * 90, 16, 110); g.stroke(); g.setLineDash([]);
  }
}
