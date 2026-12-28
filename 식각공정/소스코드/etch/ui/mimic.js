/* 플라즈마 식각 챔버 2차원 단면. 정면에서 똑바로 본 그림이며, 모든 움직임은 PLC 센서값으로 정해진다. */
import { cssVar, fmt } from '../../common/ui/kit.js';
import { Board, TAU, mix, clamp } from '../../common/ui/board.js';

const W = 1500, H = 620;                 // 그림 좌표
const BODY = { x0: 440, x1: 960, y0: 120, y1: 500, t: 20 }; // 챔버 벽
const HEAD = { x0: 540, x1: 860, y0: 150, y1: 192 };        // 샤워헤드(위 전극)
const ESC = { x0: 560, x1: 840, y0: 366, y1: 430 };         // 정전척(아래 전극)
const WAF = { w: 252, y: 358, h: 7, home: 1370, in: 700 };
/* 가스에 따라 플라즈마 빛깔이 다르다 */
export const GLOW = { oxide: [150, 132, 255], poly: [255, 112, 186], nitride: [112, 176, 255] };

/* 입자: 색과 모양을 함께 써서 구분한다 */
export function particle(g, kind, x, y, s, col) {
  const dot = (dx, dy, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x + dx * s, y + dy * s, r * s, 0, TAU); g.fill(); };
  if (kind === 'ion') { dot(0, 0, 1, '#ffffff'); g.strokeStyle = '#2a4f86'; g.lineWidth = .36 * s; g.beginPath(); g.moveTo(x - .55 * s, y); g.lineTo(x + .55 * s, y); g.moveTo(x, y - .55 * s); g.lineTo(x, y + .55 * s); g.stroke(); } else if (kind === 'rad') { dot(0, 0, .9, col.rad); g.strokeStyle = '#ffd9bf'; g.lineWidth = .3 * s; g.beginPath(); g.arc(x, y, .9 * s, 0, TAU); g.stroke(); } else if (kind === 'prod') { dot(-.62, 0, .72, col.prod); dot(.62, 0, .72, col.prod); } else { g.strokeStyle = '#aab4ba'; g.lineWidth = .4 * s; g.beginPath(); g.arc(x, y, .72 * s, 0, TAU); g.stroke(); }
}

export class ChamberView extends Board {
  constructor(host, defs) { super(host, { W, H, label: '식각 챔버 단면: 가스 공급, 샤워헤드, 플라즈마, 정전척, 진공 펌프, 반송 로봇' }); this.defs = defs; this.P = []; this.rob = 0; this.gate = 0; this.glow = 0; Object.assign(this.col, { cf4: this.col.s1, hbr: this.col.s2, o2: this.col.s3, ar: this.col.s4, rad: this.col.s2, prod: this.col.s3 }); }

  /* 전기선: 전력이 흐르면 물결이 지나간다 */
  wire(pts, on, c) {
    const { g } = this; const path = () => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); }; path(); g.lineJoin = 'round'; g.strokeStyle = '#8b6b3a'; g.lineWidth = 6; g.stroke(); path(); g.strokeStyle = on > .02 ? c : '#4b4130'; g.lineWidth = 2.6; g.stroke();
    if (on > .02) { path(); g.strokeStyle = '#fff'; g.lineWidth = 2.6; g.setLineDash([4, 14]); g.lineDashOffset = -this.t * 90; g.stroke(); g.setLineDash([]); }
  }
  valve(x, y, open, c) { const { g } = this; g.fillStyle = open ? c : '#1a1d1f'; g.strokeStyle = open ? c : '#8a959b'; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 12, y - 9); g.lineTo(x + 12, y + 9); g.lineTo(x + 12, y - 9); g.lineTo(x - 12, y + 9); g.closePath(); g.fill(); g.stroke(); g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 14); g.moveTo(x - 7, y - 14); g.lineTo(x + 7, y - 14); g.stroke(); }

  draw(dt) {
    const { cur } = this;
    const same = this.prev.wafer === cur.wafer; const arm = (same ? this.v('ZT-601') : cur.v['ZT-601'] * this.f) / 100; const st = cur.state === 'RUN' ? cur.steps[cur.step].id : cur.state; const wx = mix(WAF.home, WAF.in, arm); const move = st === 'load' || st === 'unload';
    const ease = (k, goal, tau) => k + (goal - k) * (1 - Math.exp(-dt / tau)); this.gate = ease(this.gate, move ? 1 : 0, .25); this.rob = move ? ease(this.rob, 1, .12) : ease(this.rob, 0, .5); const ne = this.v('NT-105') / 9.5; this.glow = ease(this.glow, cur.plasma.lit ? clamp(ne, .15, 1.4) : 0, .18);
    this._gas(); this._transfer(wx, st, arm); this._chamber(); this._plasma(); this._particles(dt, st); this._wafer(wx, arm); this._power(); this._vacuum(); this._readouts(st);
  }

  /* 왼쪽: 가스 4종, He, 냉각 */
  _gas() {
    const { g, col } = this; this.text('가스 공급', 24, 40, 13.5, 600, col.ink); const rows = [['CF₄', 'FT-201', 'cf4', 78], ['HBr', 'FT-202', 'hbr', 144], ['O₂', 'FT-203', 'o2', 210], ['Ar', 'FT-204', 'ar', 276]]; let sum = 0, big = 'ar', top = 0;
    for (const [name, tag, k, y] of rows) { const v = this.v(tag); sum += v; if (v > top) { top = v; big = k; } this.pipe([[62, y], [304, y]], v > .5 ? clamp(v / 120, .2, 1) : 0, col[k]); }
    this.pipe([[304, 280], [304, 88], [620, 88], [620, 150]], sum > 1 ? clamp(sum / 160, .3, 1.2) : 0, col[big], 11);
    for (const [name, tag, k, y] of rows) { const on = this.v(tag) > .5; this._bottle(name, y, col[k]); this.valve(96, y, on, col[k]); this.box(126, y - 22, 142, '유량', tag, 1, 'sccm'); }
    this.text('웨이퍼 온도 조절', 24, 346, 13.5, 600, col.ink); const he = this.v('PT-404'); const y1 = 384, y2 = 450;
    this.pipe([[62, y1], [290, y1], [290, 530], [686, 530], [686, 440]], he > .3 ? clamp(he / 15, .2, 1) : 0, '#e6d36a', 7); this.pipe([[62, y2], [270, y2], [270, 552], [716, 552], [716, 440]], .5, '#4aa6d8', 7);
    this._bottle('He', y1, '#e6d36a'); this.valve(96, y1, he > .3, '#e6d36a'); this.box(126, y1 - 22, 142, '후면 압력', 'PT-404', 1, 'Torr'); this._bottle('칠러', y2, '#4aa6d8', 12); this.valve(96, y2, true, '#4aa6d8'); this.box(126, y2 - 22, 142, '정전척 온도', 'TT-401', 1, '℃');
    this.box(126, 494, 142, 'He 누설', 'FT-405', 2, 'sccm');
    let x = 24; const y = 600; for (const [k, n] of [['ion', '이온'], ['rad', '반응 입자'], ['prod', '반응 생성물'], ['feed', '원료 가스']]) { particle(g, k, x + 7, y - 4, 5.4, col); this.text(n, x + 19, y, 11.5, 400, col.ink2); x += 33 + g.measureText(n).width; }
  }
  _bottle(name, y, c, px = 14) { const { g, col } = this; g.fillStyle = '#212528'; g.strokeStyle = '#596268'; g.lineWidth = 1.5; g.beginPath(); g.roundRect(24, y - 24, 44, 48, 6); g.fill(); g.stroke(); g.fillStyle = c; g.fillRect(24, y + 13, 44, 5); this.text(name, 46, y + 4, px, 600, col.ink, 'center'); }

  /* 오른쪽: 반송 챔버, 로봇, 카세트 */
  _transfer(wx, st, arm) {
    const { g, col, cur } = this; g.fillStyle = '#1d2123'; g.strokeStyle = '#4a5358'; g.lineWidth = 2; g.beginPath(); g.rect(966, 262, 514, 214); g.fill(); g.stroke(); this.text('반송 챔버', 978, 284, 13, 600, col.ink); this.text(`${cur.lot ?? ''} · ${cur.waferNo}/${this.defs.lot}번 웨이퍼`, 978, 304, 11.5, 400, col.ink2);
    // 카세트: 25칸. 끝난 칸은 막이 파인 색, 남은 칸은 원래 색
    g.fillStyle = '#23282b'; g.strokeStyle = '#7b868c'; g.beginPath(); g.rect(1296, 276, 166, 178); g.fill(); g.stroke(); const n = this.defs.lot; for (let i = 0; i < n; i++) { const y = 446 - i * 6.7, now = i + 1 === cur.waferNo, out = now && (arm > .02 || st === 'load'); g.fillStyle = out ? '#171a1c' : i + 1 < cur.waferNo || (now && st === 'meas') ? '#3fae97' : '#8fa2ae'; g.fillRect(1306, y - 3, 146, 3.4); }
    // 로봇
    const reach = this.rob; const tip = mix(1170, wx + 40, reach); g.fillStyle = '#59636a'; g.fillRect(1150, 392, 44, 76); g.fillStyle = '#39424a'; g.fillRect(1136, 456, 72, 14); const y = 378; g.fillStyle = '#8b979e'; g.beginPath(); g.roundRect(Math.min(tip, 1172) - 8, y + 3, Math.abs(1172 - tip) + 22, 11, 5); g.fill(); g.fillStyle = '#aeb9bf'; g.beginPath(); g.roundRect(tip - 128, y - 8, 150, 6, 3); g.fill(); g.fillStyle = '#2f6fa8'; g.beginPath(); g.arc(1172, y + 8, 14, 0, TAU); g.fill(); g.beginPath(); g.arc(tip, y + 4, 8, 0, TAU); g.fill();
    if (cur.state === 'RUN' && st === 'meas') { const x = 1379 + Math.sin(this.t * 1.1) * 54; g.fillStyle = '#c9d2d7'; g.beginPath(); g.roundRect(x - 48, 226, 96, 26, 4); g.fill(); g.strokeStyle = '#8dffa0'; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 22, 252); g.lineTo(x, 274); g.lineTo(x + 22, 252); g.stroke(); this.text('깊이·선폭 측정', x, 243, 11, 600, '#171a1c', 'center'); }
  }

  _chamber() {
    const { g, col } = this; const { x0, x1, y0, y1, t } = BODY; const hot = clamp((this.v('TT-403') - 40) / 60, 0, 1);
    // 벽
    g.fillStyle = '#121517'; g.fillRect(x0 + t, y0 + t, x1 - x0 - 2 * t, y1 - y0 - 2 * t); g.fillStyle = `rgb(${Math.round(74 + hot * 26)},${Math.round(84 + hot * 6)},${Math.round(91 - hot * 6)})`; g.beginPath(); g.rect(x0, y0, x1 - x0, t); g.rect(x0, y1 - t, x1 - x0, t); g.rect(x0, y0, t, y1 - y0); g.rect(x1 - t, y0, t, 332 - y0); g.rect(x1 - t, 388, t, y1 - 388); g.fill(); g.strokeStyle = '#8b979e'; g.lineWidth = 1.5; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    // 샤워헤드: 절연체, 가스 방, 구멍판
    g.fillStyle = '#d8d2c2'; g.fillRect(HEAD.x0 - 14, y0 + 4, HEAD.x1 - HEAD.x0 + 28, HEAD.y0 - y0 - 4); g.fillStyle = '#6f7b82'; g.fillRect(HEAD.x0, HEAD.y0, HEAD.x1 - HEAD.x0, HEAD.y1 - HEAD.y0); g.fillStyle = '#20262a'; g.fillRect(HEAD.x0 + 12, HEAD.y0 + 6, HEAD.x1 - HEAD.x0 - 24, 14); g.fillStyle = '#20262a'; for (let x = HEAD.x0 + 18; x < HEAD.x1 - 10; x += 14) g.fillRect(x, HEAD.y0 + 20, 3, 22);
    // 정전척
    g.fillStyle = '#5d686f'; g.fillRect(ESC.x0, ESC.y0 + 10, ESC.x1 - ESC.x0, ESC.y1 - ESC.y0 - 10); g.fillStyle = '#c9c2b0'; g.fillRect(ESC.x0 + 10, ESC.y0, ESC.x1 - ESC.x0 - 20, 10); g.fillStyle = '#2f6f96'; for (let x = ESC.x0 + 24; x < ESC.x1 - 16; x += 26) { g.beginPath(); g.arc(x, ESC.y0 + 36, 6, 0, TAU); g.fill(); } g.fillStyle = '#434c52'; g.fillRect(666, ESC.y1, 68, y1 - ESC.y1); g.fillStyle = '#9aa49b'; g.fillRect(ESC.x0 - 16, 356, 24, 16); g.fillRect(ESC.x1 - 8, 356, 24, 16);
    const volt = this.v('ET-406'); if (volt > 300) { g.strokeStyle = 'rgba(255,214,120,.9)'; g.lineWidth = 2; g.beginPath(); g.moveTo(ESC.x0 + 24, ESC.y0 + 5); g.lineTo(ESC.x1 - 24, ESC.y0 + 5); g.stroke(); }
    // 배플(가스가 고르게 빠지게 하는 구멍판)
    g.fillStyle = '#78848b'; for (const [a, b] of [[x0 + t, ESC.x0 - 16], [ESC.x1 + 16, x1 - t]]) for (let x = a; x < b - 4; x += 15) g.fillRect(x, 420, 9, 5);
    // 슬릿 밸브: 웨이퍼가 드나들 때만 열린다
    g.fillStyle = '#2f3639'; g.fillRect(x1 - t, 332, t + 6, 56); g.fillStyle = '#b8c3c9'; g.fillRect(x1 - t + 5, 332 + this.gate * 52, 10, 56 - this.gate * 48); this.text('슬릿 밸브', x1 - t + 2, 324, 10.5, 400, '#e4eaed', 'right');
    // OES 창
    g.fillStyle = '#9fd4ea'; g.fillRect(x0 + 4, 262, 12, 30); this.wire([[x0 + 4, 277], [372, 277], [372, 312]], this.cur.plasma.lit ? 1 : 0, '#8fd8ff'); this.box(316, 312, 112, 'OES', 'AT-501', 0, 'a.u.');
    this.text('식각 챔버', x0, y0 - 12, 13.5, 600, col.ink);
  }

  /* 플라즈마: 밀도만큼 밝고, 위아래 전극 가까이는 어둡다(시스) */
  _plasma() {
    const k = this.glow; if (k < .01) return; const { g, cur } = this; const c = GLOW[cur.recipe.id]; const flick = 1 + Math.sin(this.t * 31) * .015 + Math.sin(this.t * 13.7) * .02; const a = clamp(k, 0, 1.3) * flick; const rgba = (q, w = 0) => `rgba(${c.map((z) => Math.round(mix(z, 255, w))).join()},${clamp(q, 0, 1)})`;
    g.save(); g.beginPath(); g.rect(BODY.x0 + BODY.t, HEAD.y1, BODY.x1 - BODY.x0 - 2 * BODY.t, 230); g.clip(); g.globalCompositeOperation = 'lighter';
    g.translate(700, 274); g.scale(1, .43); const r = g.createRadialGradient(0, 0, 0, 0, 0, 245); r.addColorStop(0, rgba(.92 * a, .5)); r.addColorStop(.35, rgba(.72 * a, .28)); r.addColorStop(.62, rgba(.4 * a, .06)); r.addColorStop(.84, rgba(.13 * a)); r.addColorStop(1, rgba(0)); g.fillStyle = r; g.beginPath(); g.arc(0, 0, 245, 0, TAU); g.fill(); g.scale(1, 1 / .43); g.translate(-700, -274);
    const wg = g.createLinearGradient(0, WAF.y - 26, 0, WAF.y); wg.addColorStop(0, rgba(0)); wg.addColorStop(1, rgba(.24 * a * clamp(cur.plasma.energy, 0, 1.4), .5)); if (cur.v['JT-102'] > 20) { g.fillStyle = wg; g.fillRect(574, WAF.y - 26, 252, 26); }
    g.restore();
  }

  _particles(dt, st) {
    const { g, col, cur } = this; const L = this.P, lit = cur.plasma.lit; const flow = ['FT-201', 'FT-202', 'FT-203', 'FT-204'].reduce((a, t) => a + this.v(t), 0); const rate = this.v('KT-502'); const bias = this.v('JT-102') / cur.recipe.bias;
    const cap = { feed: flow > 2 ? (lit ? 12 : 34) : 0, rad: lit ? 30 : 0, ion: lit && bias > .1 ? Math.round(26 * clamp(bias, .3, 1.3)) : 0 }; const n = { feed: 0, rad: 0, ion: 0, prod: 0 }; for (const p of L) n[p.k]++;
    const add = (k, o) => L.push({ k, vx: 0, vy: 0, u: Math.random(), a: 0, ...o }); const hx = () => HEAD.x0 + 20 + Math.random() * 280;
    if (n.feed < cap.feed && Math.random() < dt * 30) add('feed', { x: hx(), y: HEAD.y1 + 2, vy: 46 }); if (n.rad < cap.rad && Math.random() < dt * 34) add('rad', { x: hx(), y: 226 + Math.random() * 70, vy: 26 }); if (n.ion < cap.ion && Math.random() < dt * 90) add('ion', { x: 584 + Math.random() * 232, y: 326 + Math.random() * 8, vy: 40 });
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i]; p.a = Math.min(1, p.a + dt * 5);
      if (p.k === 'ion') { p.vy += dt * 900 * clamp(bias, .3, 1.4); p.y += p.vy * dt; if (p.y >= WAF.y - 2) { L.splice(i, 1); if (rate > 1 && n.prod < 34 && Math.random() < clamp(rate / 900, .06, .5)) add('prod', { x: p.x, y: WAF.y - 5, vy: -34 - Math.random() * 30 }); continue; } g.strokeStyle = 'rgba(214,226,255,.45)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(p.x, p.y - Math.min(16, p.vy * .05)); g.lineTo(p.x, p.y); g.stroke(); } else {
        const side = p.x < 700 ? -1 : 1; if (p.k === 'rad') { p.vx += (Math.random() - .5) * 420 * dt; p.vy += ((Math.random() - .42) * 260 - (p.vy - 24)) * dt; p.vx *= 1 - dt; } else { // 원료와 생성물은 옆으로 흘러 배플을 지나 펌프로 빠진다
          const out = Math.abs(p.x - 700) > 158 + p.u * 26; const gx = out ? 700 + side * (166 + p.u * 62) : 700 + side * 260; p.vx += ((gx - p.x) * (out ? 1.6 : .5) - p.vx * 1.4) * dt * 2; p.vy += ((out ? 78 : p.k === 'feed' && p.y < 300 ? 44 : p.y > 318 - p.u * 78 ? -46 + p.u * 14 : 10) - p.vy) * dt * 2.4; }
        p.x += p.vx * dt; p.y += p.vy * dt; if (p.y < HEAD.y1 + 4) { p.y = HEAD.y1 + 4; p.vy = Math.abs(p.vy); }
        if (p.k === 'rad' && p.y > WAF.y - 5 && p.x > 574 && p.x < 826) { L.splice(i, 1); if (rate > 1 && n.prod < 34) add('prod', { x: p.x, y: WAF.y - 6, vy: -40 }); continue; } if (p.y > 474 || !flow || p.x < 462 || p.x > 938 || (p.k === 'rad' && (!lit || p.y > 372))) { p.d = (p.d ?? 1) - dt * 3; if (p.y > 474 || p.d <= 0) { L.splice(i, 1); continue; } }
      }
      g.globalAlpha = p.a * (p.d ?? 1) * .95; particle(g, p.k, p.x, p.y, p.k === 'ion' ? 3.4 : 3.8, col); g.globalAlpha = 1;
    }
  }

  _wafer(wx, arm) {
    const { g, cur, col } = this; if (cur.state === 'READY') return; const st = cur.steps[cur.step].id; if (cur.state === 'RUN' && st === 'meas') return; const x = wx - WAF.w / 2, small = clamp((wx - 1180) / 190, 0, 1); const w = mix(WAF.w, 146, small), x2 = wx - w / 2; const T = this.v('TT-402'); const heat = clamp((T - 60) / 120, 0, 1);
    g.fillStyle = '#7f929f'; g.fillRect(x2, WAF.y, w, WAF.h); g.fillStyle = `rgba(255,96,40,${heat * .75})`; g.fillRect(x2, WAF.y, w, WAF.h); g.fillStyle = 'rgba(255,255,255,.65)'; g.fillRect(x2, WAF.y, w, 1.4);
    if (arm > .97) { this.text(`웨이퍼 ${fmt(cur.v['TT-402'], 0)}℃`, 700, 450 + 6, 12, 600, heat > .35 ? '#ffb48f' : '#e4eaed', 'center'); }
  }

  _power() {
    const { g, col, cur } = this; const src = this.v('JT-101'), bias = this.v('JT-102'), refl = this.v('JT-103'); this.wire([[820, 60], [820, 150]], src > 20 ? 1 : 0, '#ffb347'); g.fillStyle = refl > 40 ? '#4c1f1f' : '#23282b'; g.strokeStyle = refl > 40 ? col.crit : '#7b868c'; g.lineWidth = 1.5; g.beginPath(); g.rect(786, 76, 68, 26); g.fill(); g.stroke(); this.text('정합기', 820, 93, 12, 500, col.ink, 'center');
    this.box(730, 16, 152, '소스 RF 27 MHz', 'JT-101', 0, 'W'); this.box(890, 16, 128, '반사 전력', 'JT-103', 0, 'W'); this.wire([[620, 590], [700, 590], [700, 500]], bias > 20 ? 1 : 0, '#ffb347'); this.box(462, 568, 158, '바이어스 RF 2 MHz', 'JT-102', 0, 'W');
  }
  _vacuum() {
    const { g, col } = this; const x = 897; g.fillStyle = '#3a4348'; g.fillRect(x - 34, 500, 68, 46); g.fillStyle = '#121517'; g.fillRect(x - 27, 480, 54, 66); const o = this.v('ZT-302') / 100 * Math.PI / 2; g.save(); g.translate(x, 522); g.rotate(o); g.fillStyle = '#c9d2d7'; g.fillRect(-26, -2.5, 52, 5); g.restore(); g.fillStyle = '#8b979e'; g.beginPath(); g.arc(x, 522, 4, 0, TAU); g.fill();
    g.fillStyle = '#2c3438'; g.strokeStyle = '#8b979e'; g.lineWidth = 2; g.beginPath(); g.roundRect(x - 46, 546, 92, 62, 5); g.fill(); g.stroke(); const spin = this.t * this.v('ST-303') * .5; g.strokeStyle = '#7fb6d6'; g.lineWidth = 2.4; for (let i = 0; i < 3; i++) for (let j = 0; j < 7; j++) { const px = ((j / 7 + spin * .13 + i * .07) % 1) * 76 - 38; g.beginPath(); g.moveTo(x + px, 555 + i * 13); g.lineTo(x + px + (i % 2 ? -7 : 7), 563 + i * 13); g.stroke(); } this.text('터보 펌프', x, 602, 10.5, 500, col.ink, 'center');
  }
  _readouts(st) {
    const { col, cur, g } = this; const x = [1040, 1190, 1340], w = 140; this.text('플라즈마와 웨이퍼', x[0], 104, 13.5, 600, col.ink); [['플라즈마 밀도', 'NT-105', 1, '10¹⁰/cm³'], ['셀프 바이어스', 'ET-104', 0, 'V'], ['식각 속도', 'KT-502', 0, 'nm/분']].forEach(([n, t, d, u], i) => this.box(x[i], 114, w, n, t, d, u)); [['웨이퍼 온도', 'TT-402', 1, '℃'], ['벽 온도', 'TT-403', 1, '℃'], ['정전척 전압', 'ET-406', 0, 'V']].forEach(([n, t, d, u], i) => this.box(x[i], 166, w, n, t, d, u));
    this.text('진공', x[0], 506, 13.5, 600, col.ink); [['챔버 압력', 'PT-301', 1, 'mTorr'], ['스로틀 밸브', 'ZT-302', 1, '%'], ['터보 펌프', 'ST-303', 1, 'krpm']].forEach(([n, t, d, u], i) => this.box(x[i], 516, w, n, t, d, u));
    const say = cur.state === 'HOLD' ? 'RF 차단 · Ar 퍼지 중' : cur.state === 'READY' ? '대기' : { load: '웨이퍼 들어오는 중', stab: '가스와 압력 맞추는 중', strike: '플라즈마 켜는 중', main: `${cur.recipe.film} 식각 중`, over: '남은 막 없애는 중', purge: '가스 비우는 중', unload: '웨이퍼 나가는 중', meas: '측정 중' }[st]; this.font(12.5, 600); const tw = g.measureText(say).width; const sx = BODY.x0 + 80 * this.fs; this.text(say, sx + tw < 608 ? sx : 636, BODY.y0 - 12, 12.5, 500, cur.state === 'HOLD' ? '#ffb1ab' : col.accent);
  }
}

/* ── 웨이퍼 표면을 크게 확대한 단면: 마스크, 식각할 막, 아래층 ── */
const TINT = { '감광막': '#b8683f', '하드마스크': '#8573c9', 'SiO₂': '#4f8fbd', 'Poly-Si': '#8b9aa3', 'Si₃N₄': '#4c9f86', Si: '#525b62' };
export class ProfileView {
  constructor(plot) { this.plot = plot; this.cv = document.createElement('canvas'); this.cv.setAttribute('role', 'img'); this.cv.setAttribute('aria-label', '식각 무늬 확대 단면'); plot.append(this.cv); this.g = this.cv.getContext('2d'); this.m = []; this.last = performance.now(); this.col = { rad: cssVar('--s2'), prod: cssVar('--s3') }; this.ink = cssVar('--ink'); this.ink2 = cssVar('--ink-2'); const loop = () => { this._frame(); requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
  packet(p) { this.prev = this.cur ?? p; this.cur = p; this.at = performance.now(); }
  _frame() {
    const now = performance.now(), dt = Math.min(.1, (now - this.last) / 1000); this.last = now; const w = this.plot.clientWidth, h = this.plot.clientHeight, d = devicePixelRatio || 1; if (!this.cur || !w || !h || document.hidden) return; if (this.cv.width !== Math.round(w * d) || this.cv.height !== Math.round(h * d)) { this.cv.width = Math.round(w * d); this.cv.height = Math.round(h * d); }
    const { g, cur, prev } = this, R = cur.recipe; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); const k = Math.min(1, (now - this.at) / 1000), same = prev.wafer === cur.wafer && prev.mid <= cur.mid; const depth = same ? mix(prev.mid, cur.mid, k) : cur.mid, mask = same ? mix(prev.maskLeft, cur.maskLeft, k) : cur.maskLeft;
    const x0 = 12, x1 = w - 92, wd = x1 - x0; const total = R.maskThk + R.target * 1.18; const top = 18, s = (h - top - 10) / total; const yF = top + R.maskThk * s, yU = yF + R.target * s, yB = h - 8, yD = yF + depth * s, yM = yF - mask * s; const n = 3, pit = wd / n, open = pit * .44, nmx = open / R.cd; const shift = Math.min(open * .34, depth / Math.tan(cur.swa * Math.PI / 180) * nmx);
    g.fillStyle = TINT[R.under]; g.fillRect(x0, yU, wd, yB - yU); g.fillStyle = TINT[R.film]; g.fillRect(x0, yF, wd, yU - yF); g.fillStyle = TINT[R.mask]; const cut = open * .16 * (1 - mask / R.maskThk); for (let i = 0; i <= n; i++) { const a = x0 + i * pit - pit / 2 + open / 2, b = a + pit - open; const l = Math.max(x0, a), r = Math.min(x1, b); if (r <= l) continue; g.beginPath(); g.moveTo(l, yF); g.lineTo(l + (a >= x0 ? cut : 0), yM); g.lineTo(r - (b <= x1 ? cut : 0), yM); g.lineTo(r, yF); g.fill(); }
    // 파인 자리
    const lit = cur.plasma.lit; for (let i = 0; i < n; i++) { const c = x0 + (i + .5) * pit; if (depth > .3) { g.fillStyle = '#15181a'; g.beginPath(); g.moveTo(c - open / 2, yF - .5); g.lineTo(c + open / 2, yF - .5); g.lineTo(c + open / 2 - shift, yD); g.lineTo(c - open / 2 + shift, yD); g.fill(); g.strokeStyle = 'rgba(255,240,200,.55)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(c - open / 2, yF); g.lineTo(c - open / 2 + shift, yD); g.moveTo(c + open / 2, yF); g.lineTo(c + open / 2 - shift, yD); g.stroke(); } }
    g.strokeStyle = 'rgba(18,20,21,.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, yU + .5); g.lineTo(x1, yU + .5); g.stroke();
    // 이온은 곧게 떨어지고 생성물은 위로 빠진다
    const act = cur.state === 'RUN' && lit && ['main', 'over'].includes(cur.steps[cur.step].id); if (act && this.m.length < 34 && Math.random() < dt * 46) { const i = Math.floor(Math.random() * n), c = x0 + (i + .5) * pit; const ion = Math.random() < .62; this.m.push({ k: ion ? 'ion' : 'rad', c, x: c + (Math.random() - .5) * (open - 12), y: 4, v: ion ? 210 : 74 }); }
    for (let i = this.m.length - 1; i >= 0; i--) { const p = this.m[i]; p.y += p.v * dt; if (p.k === 'rad' || p.k === 'prod') p.x = clamp(p.x + (Math.random() - .5) * 60 * dt, p.c - open / 2 + 7, p.c + open / 2 - 7); if (p.k !== 'prod' && p.y >= yD - 3) { if (Math.random() < .5) { p.k = 'prod'; p.v = -64; p.y = yD - 5; } else { this.m.splice(i, 1); continue; } } if (p.y < 0 || !act) { this.m.splice(i, 1); continue; } if (p.k === 'ion') { g.strokeStyle = 'rgba(214,226,255,.5)'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(p.x, p.y - 13); g.lineTo(p.x, p.y); g.stroke(); } particle(g, p.k, p.x, p.y, 3.6, this.col); }
    // 치수
    g.textBaseline = 'middle'; g.textAlign = 'left'; const dim = (a, b, name, v) => { if (b - a < 2) return; const x = x1 + 7; g.strokeStyle = this.ink2; g.lineWidth = 1; g.beginPath(); g.moveTo(x - 4, a); g.lineTo(x + 4, a); g.moveTo(x, a); g.lineTo(x, b); g.moveTo(x - 4, b); g.lineTo(x + 4, b); g.stroke(); if (b - a < 25) return; g.fillStyle = this.ink; g.font = "600 13px 'IBM Plex Sans KR'"; g.fillText(`${fmt(v, 0)} nm`, x + 9, (a + b) / 2 - 7); g.fillStyle = this.ink2; g.font = "11px 'IBM Plex Sans KR'"; g.fillText(name, x + 9, (a + b) / 2 + 8); }; dim(yM, yF, '마스크 남음', mask); dim(yF, yD, '깊이', depth);
    const lab = (t, y) => { g.font = "600 11.5px 'IBM Plex Sans KR'"; const tw = g.measureText(t).width; g.fillStyle = 'rgba(18,20,21,.8)'; g.fillRect(x0 + 5, y - 9, tw + 10, 18); g.fillStyle = '#eef0f1'; g.fillText(t, x0 + 10, y + .5); }; if (yF - yM > 19) lab(R.mask, (yM + yF) / 2); lab(R.film, yF + Math.max(12, (yU - yF) * .3)); if (yB - yU > 19) lab(R.under, (yU + yB) / 2);
  }
}
