/* 노광기와 도포·현상 유닛의 2차원 단면. 정면에서 똑바로 본 그림이며, 모든 움직임은 PLC 값으로 정해진다. */
import { Board, TAU, mix, clamp, ease, near } from '../../common/ui/board.js';

const W = 1500, H = 620;
const AX = 690, WY = 408, WW = 190;                       // 빛의 축, 웨이퍼 높이, 웨이퍼 폭
const HOUSE = { x0: 380, x1: 1020, y0: 126, y1: 560 };     // 노광기 틀
const UNIT = { x0: 1030, x1: 1480, y0: 96, y1: 482 };      // 도포·현상 유닛
const CUP = 1150, HOT = 1372, PARK = 882, UP = 342;        // 회전컵, 열판, 웨이퍼를 주고받는 자리, 옮기는 높이
const UV = '150,112,255', PR = '#b0608f', LIT = '#e2a9ca', DEV = '#6fb6de', DIW = '#bfe4f5';
const seg = (k, a, b) => clamp((k - a) / (b - a));

export class ScannerView extends Board {
  constructor(host, defs) { super(host, { W, H, label: '노광기 단면: 레이저, 마스크, 렌즈, 웨이퍼 스테이지와 도포·현상 유닛' }); this.defs = defs; this.sx = 0; this.lid = 1; this.nz = [0, 0, 0]; this.head = 0; this.drops = []; this.cols = [...new Set(defs.fields.map((f) => f[0]))].sort((a, b) => a - b); }

  draw(dt) {
    const { cur, prev } = this; const run = cur.state === 'RUN', idle = cur.state === 'READY', id = idle ? null : cur.steps[cur.step].id; const same = prev.wafer === cur.wafer && prev.step === cur.step;
    this.id = id; this.run = run; this.ts = same ? mix(prev.stepSec, cur.stepSec, this.f) : cur.stepSec * this.f; this.shot = same ? mix(prev.shot, cur.shot, this.f) : cur.shot; this.on = run && id === 'expose' ? clamp(this.v('ET-102') / cur.recipe.dose, 0, 1.2) : 0;
    this._place(dt); this._left(); this._house(); this._optics(); this._stage(); this._unit(dt); this._wafer(dt); this._labels();
  }

  /* 웨이퍼와 스테이지의 자리 */
  _place(dt) {
    const { id, ts: t, cur } = this; const F = this.defs.fields; let x = null, y = WY, st = 0, carry = false; const lift = (k, xa, xb) => { carry = k > 0 && k < 1; return [mix(xa, xb, ease(seg(k, .18, .82))), mix(WY, UP, ease(k < .5 ? seg(k, 0, .18) : 1 - seg(k, .82, 1)))]; };
    if (id === 'coat') { if (t < 3) { const k = t / 3; carry = true; x = mix(1600, CUP, ease(seg(k, 0, .75))); y = mix(UP, WY, ease(seg(k, .78, 1))); } else x = CUP; } else if (id === 'soft') [x, y] = lift(clamp(t / 3.2), CUP, HOT); else if (id === 'move') { if (t < 5.6) { [x, y] = lift(clamp(t / 5.4), HOT, PARK); st = PARK - AX; } else { st = (PARK - AX) * (1 - ease(seg(t, 5.7, 7.8))); x = AX + st; } } else if (id === 'align') { const q = seg(t, 0, 9); st = Math.sin(q * TAU) * 62; x = AX + st; } else if (id === 'expose') { const i = Math.min(F.length - 1, Math.floor(this.shot)); st = -F[i][0] * WW / 2; } else if (id === 'peb') { if (t < 1.1) { st = (PARK - AX) * ease(t / 1.05); x = AX + st; } else { st = PARK - AX; [x, y] = lift(clamp((t - 1.1) / 2.3), PARK, HOT); } } else if (id === 'dev') [x, y] = lift(clamp(t / 3.2), HOT, CUP); else if (id === 'meas') { const end = cur.steps[cur.step].sec; x = CUP; if (t > end - 2.4) { const k = (t - end + 2.4) / 2.4; carry = true; y = mix(WY, UP, ease(seg(k, 0, .22))); x = mix(CUP, 1600, ease(seg(k, .24, 1))); } }
    this.sx = id === 'expose' ? near(this.sx, st, dt, .09) : near(this.sx, st, dt, .05); if (id === 'expose') x = AX + this.sx; if (cur.state === 'HOLD' && ['soft', 'peb'].includes(id) && x === HOT) y -= 18; this.w = { x, y, carry };
  }

  /* 왼쪽: 센서값과 레이저 */
  _left() {
    const { col } = this; const T = (s, y) => this.text(s, 24, y, 13.5, 600, col.ink); T('빛', 38); this.rect(24, 52, 170, 52, '#23282b', '#7b868c', 1.5, 5); this.text('ArF 레이저', 40, 75, 13, 600, col.ink); this.text('파장 193 nm', 40, 94, 11.5, 400, col.ink2); this.rect(172, 70, 12, 16, this.on ? `rgb(${UV})` : '#39424a');
    const g2 = [24, 174]; const put = (y, list) => list.forEach(([n, tag, d, u], i) => this.box(g2[i % 2], y + Math.floor(i / 2) * 50, 142, n, tag, d, u)); put(118, [['펄스 에너지', 'JT-101', 2, 'mJ'], ['노광량', 'ET-102', 2, 'mJ/cm²'], ['조명 불균일', 'AT-103', 2, '%']]);
    T('렌즈와 액침수', 250); put(262, [['초점 위치', 'ZT-204', 0, 'nm'], ['렌즈 온도', 'TT-201', 3, '℃'], ['액침수 유량', 'FT-202', 2, 'L/min'], ['액침수 온도', 'TT-203', 3, '℃']]); T('웨이퍼 스테이지', 394); put(406, [['스캔 속도', 'ST-301', 0, 'mm/s'], ['흔들림', 'VT-302', 1, 'nm'], ['정렬 오차', 'NT-303', 2, 'nm'], ['노광한 필드', 'CT-305', 0, '개']]);
    let x = 24; const y = 556; const { g } = this; for (const [c, n] of [[`rgb(${UV})`, '노광 빛'], ['#4be38b', '정렬 빛'], [PR, '감광막'], [LIT, '빛 받은 곳']]) { g.fillStyle = c; g.fillRect(x, y - 9, 13, 10); x += 19 + this.text(n, x + 18, y, 11.5, 400, col.ink2) + 14; }
  }

  _house() {
    const { g, col } = this; const { x0, x1, y0, y1 } = HOUSE, t = 14; this.rect(x0 + t, y0 + t, x1 - x0 - 2 * t, y1 - y0 - 2 * t, '#14130f'); g.fillStyle = '#59605f'; g.beginPath(); g.rect(x0, y0, x1 - x0, t); g.rect(x0, y1 - t, x1 - x0, t); g.rect(x0, y0, t, y1 - y0); g.rect(x1 - t, y0, t, 296 - y0); g.rect(x1 - t, 384, t, y1 - 384); g.fill(); g.strokeStyle = '#8b979e'; g.lineWidth = 1.4; g.strokeRect(x0, y0, x1 - x0, y1 - y0); this.text('노광기', x0, y0 - 11, 13.5, 600, col.ink);
    // 바닥 정반과 방진 받침
    this.rect(420, 486, 560, 34, '#4b5357', '#6d777c'); for (const x of [450, 640, 740, 930]) { g.strokeStyle = '#a9b3b8'; g.lineWidth = 2.4; g.beginPath(); for (let i = 0; i <= 6; i++) g.lineTo(x + (i % 2 ? 9 : -9), 520 + i * 4.2); g.stroke(); }
    this.pipe([[316, 334], [346, 334], [346, 394], [654, 394]], clamp(this.v('FT-202') / 3, .1, 1), DEV, 7);   // 액침수는 렌즈 바로 아래로 들어간다
    // 계측 틀: 렌즈를 붙잡는 판
    this.rect(HOUSE.x0 + t, 286, 214, 12, '#7b868c'); this.rect(792, 286, HOUSE.x1 - t - 792, 12, '#7b868c');
  }

  /* 조명 → 마스크 → 렌즈 → 액침수 */
  _optics() {
    const { g, col, on } = this; const a = on * (.86 + .14 * Math.sin(this.t * 46)); const mx = this.run && this.id === 'expose' ? Math.sin(this.shot * Math.PI) * 26 : 0; this.mx = near(this.mx ?? 0, mx, .016, .05);
    // 레이저 관과 거울
    this.rect(194, 70, AX - 194 + 24, 16, '#2a2f33', '#646e74', 1.5); if (a > .01) { g.fillStyle = `rgba(${UV},${.35 + .5 * a})`; g.fillRect(194, 74, AX - 194, 8); } this.rect(AX - 34, 58, 68, 78, '#2c3438', '#8b979e', 1.6, 4); g.save(); g.translate(AX, 78); g.rotate(-Math.PI / 4); g.fillStyle = '#d6e2e8'; g.fillRect(-20, -3, 40, 6); g.restore();
    this.rect(AX - 62, 136, 124, 42, '#39434a', '#8b979e', 1.6, 4); this.text('조명', AX + 72, 162, 11, 500, col.ink2);
    // 렌즈 경통(잘라 본 모습)
    const shell = [[AX - 98, 236], [AX + 98, 236], [AX + 98, 330], [AX + 60, 372], [AX + 34, 400], [AX - 34, 400], [AX - 60, 372], [AX - 98, 330]]; this.poly(shell, '#77838a'); this.poly([[AX - 86, 236], [AX + 86, 236], [AX + 86, 326], [AX + 50, 366], [AX + 25, 396], [AX - 25, 396], [AX - 50, 366], [AX - 86, 326]], '#1c2124');
    if (a > .01) { // 빛의 길
      const q = `rgba(${UV},${.36 * a})`; this.poly([[AX - 10, 84], [AX + 10, 84], [AX + 40, 178], [AX - 40, 178]], q); this.poly([[AX - 40, 178], [AX + 40, 178], [AX + 46, 204], [AX - 46, 204]], q);
      for (let i = -3; i <= 3; i++) { const x = i * 12.5; this.poly([[AX + x - 3, 211], [AX + x + 3, 211], [AX + x * 1.7 + 4, 262], [AX + x * 1.7 - 4, 262]], `rgba(${UV},${.6 * a})`); } this.poly([[AX - 70, 262], [AX + 70, 262], [AX + 74, 308], [AX - 74, 308]], q); this.poly([[AX - 74, 308], [AX + 74, 308], [AX + 34, 356], [AX - 34, 356]], q); this.poly([[AX - 34, 356], [AX + 34, 356], [AX + 9, WY], [AX - 9, WY]], `rgba(${UV},${.62 * a})`);
    }
    const lens = (y, w, h) => { g.beginPath(); g.ellipse(AX, y, w, h, 0, 0, TAU); g.fillStyle = 'rgba(170,205,222,.34)'; g.fill(); g.strokeStyle = 'rgba(214,234,243,.8)'; g.lineWidth = 1.4; g.stroke(); }; lens(258, 76, 9); lens(290, 82, 8); lens(318, 78, 10); lens(350, 50, 9); lens(378, 28, 7); this.text('투영 렌즈', AX + 108, 262, 11, 500, col.ink2); this.text('(1/4로 줄임)', AX + 108, 278, 10.5, 400, col.ink3);
    // 마스크와 마스크 스테이지
    const m = AX + this.mx; this.rect(m - 106, 212, 212, 12, '#46545e', '#8b979e', 1.2, 2); g.fillStyle = '#14130f'; g.fillRect(m - 54, 212, 108, 12); this.rect(m - 60, 203, 120, 9, '#c9dfe9'); g.fillStyle = '#20262f'; for (let i = -4; i <= 4; i++) g.fillRect(m + i * 12.5 - 9.4, 209, 6.4, 4); if (a > .01) { g.fillStyle = `rgba(${UV},${.5 * a})`; g.fillRect(AX - 46, 203, 92, 6); } this.text('마스크', AX - 116, 220, 11, 500, col.ink2, 'right');
    // 액침수
    const f = clamp(this.v('FT-202') / 3); if (f > .1 && this.under()) { g.fillStyle = `rgba(111,182,222,${.35 + .45 * f})`; g.beginPath(); g.moveTo(AX - 32, 400); g.lineTo(AX + 32, 400); g.quadraticCurveTo(AX + 42, 404, AX + 38, WY); g.lineTo(AX - 38, WY); g.quadraticCurveTo(AX - 42, 404, AX - 32, 400); g.fill(); }
    // 정렬 센서와 높이 측정 빛
    const al = this.run && this.id === 'align' ? .55 + .45 * Math.sin(this.t * 12) : 0; for (const s of [-1, 1]) { this.rect(AX + s * 84 - 11, 336, 22, 40, '#3c464b', '#8b979e', 1.3, 3); if (al > .05) { g.strokeStyle = `rgba(75,227,139,${al})`; g.lineWidth = 2.4; g.beginPath(); g.moveTo(AX + s * 84, 376); g.lineTo(AX + s * 84, WY); g.stroke(); } } if (al > .05) { g.strokeStyle = `rgba(75,227,139,${al * .7})`; g.lineWidth = 1.5; g.beginPath(); g.moveTo(AX - 180, 330); g.lineTo(AX, WY); g.lineTo(AX + 180, 330); g.stroke(); }
  }
  under() { return this.w.x !== null && this.w.y === WY && Math.abs(this.w.x - AX) < WW / 2 && !['coat', 'dev', 'meas'].includes(this.id); }

  _stage() {
    const { g, col } = this; const vb = this.id === 'expose' ? (this.v('VT-302') - 1.5) * .22 : 0, x = AX + this.sx + Math.sin(this.t * 61) * clamp(vb, 0, 2.6), y = WY + 7; this.stx = x;
    this.rect(x - 108, y + 5, 216, 40, '#3f5a6d', '#7fa0b5', 1.4, 3); this.text('웨이퍼 스테이지', x, y + 30, 11, 500, '#dbe7ee', 'center'); this.rect(x - 98, y, 196, 6, '#c9c2b0'); this.rect(x - 84, y + 45, 168, 12, '#2b3f4d'); g.fillStyle = 'rgba(160,205,230,.5)'; for (let i = -3; i <= 3; i++) g.fillRect(x + i * 24 - 5, y + 59, 10, 3 + Math.sin(this.t * 9 + i) * 1.2); this.rect(420, 478, 560, 6, '#2a3034'); for (let i = 0; i < 28; i++) { g.fillStyle = i % 2 ? '#8a5a3a' : '#5d676c'; g.fillRect(424 + i * 20, 479, 16, 4); }
    // 간섭계: 스테이지 위치를 재는 빛
    this.rect(394, 424, 30, 26, '#3c464b', '#8b979e', 1.2, 2); g.strokeStyle = 'rgba(255,92,80,.85)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(424, 437); g.lineTo(x - 108, 437); g.stroke(); this.text('위치 측정', 398, 418, 10.5, 400, col.ink2);
  }

  _unit(dt) {
    const { g, col, id, ts: t, run } = this; const { x0, x1, y0, y1 } = UNIT; this.rect(x0, y0, x1 - x0, y1 - y0, '#1b1a16', '#6a7378', 1.6); g.fillStyle = '#1b1a16'; g.fillRect(x0 - 12, 298, 14, 84); this.text('도포·현상 유닛', x0 + 14, y0 + 24, 13.5, 600, col.ink); g.strokeStyle = '#4c555a'; g.lineWidth = 3; g.beginPath(); g.moveTo(PARK, UP + 26); g.lineTo(x1, UP + 26); g.stroke();
    const spin = this.v('ST-401'); // 회전컵
    this.rect(CUP - 9, WY + 14, 18, 52, '#8b979e'); this.rect(CUP - 26, WY + 46, 52, 26, '#2f5d86', '#7fa0b5', 1.2, 3); this.rect(CUP - 46, WY + 7, 92, 8, '#59636a'); for (const s of [-1, 1]) this.poly([[CUP + s * 60, WY + 40], [CUP + s * 110, WY + 40], [CUP + s * 115, WY + 6], [CUP + s * 104, WY - 24], [CUP + s * 99, WY - 21], [CUP + s * 107, WY + 6], [CUP + s * 102, WY + 31], [CUP + s * 60, WY + 31]], '#aeb8bd'); if (spin > 5) { g.strokeStyle = '#eef0f1'; g.lineWidth = 2; const q = this.t * Math.min(spin, 260) / 60 * TAU; for (let i = 0; i < 3; i++) { const x = CUP + Math.sin(q + i * TAU / 3) * 9; g.globalAlpha = .4 + .5 * Math.max(0, Math.cos(q + i * TAU / 3)); g.beginPath(); g.moveTo(x, WY + 17); g.lineTo(x, WY + 45); g.stroke(); } g.globalAlpha = 1; } this.text('회전컵', CUP - 72, y1 - 8, 11, 500, col.ink2, 'center');
    // 노즐 3개: 감광액, 현상액, 초순수
    const use = [run && id === 'coat' && t > 3 && t < 8.2, this.v('FT-406') > .1, this.v('FT-408') > .1]; [[PR, '감광액', -62], [DEV, '현상액', 0], [DIW, '초순수', 62]].forEach(([c, n, dx], i) => { this.nz[i] = near(this.nz[i], use[i] ? 1 : 0, dt, .22); const k = this.nz[i], x = CUP + dx * (1 - k), y = mix(212, 330, k); g.strokeStyle = '#6d777c'; g.lineWidth = 3; g.beginPath(); g.moveTo(CUP + dx, 162); g.lineTo(CUP + dx, 190); g.lineTo(x, y - 22); g.stroke(); this.rect(CUP + dx - 25, 136, 50, 26, c, null, 0, 4); this.text(n, CUP + dx, 153.5, 10.5, 600, i === 0 ? '#fff' : '#14181a', 'center'); this.poly([[x - 7, y - 24], [x + 7, y - 24], [x + 7, y - 6], [x + 2.6, y], [x - 2.6, y], [x - 7, y - 6]], '#c9d2d7'); if (use[i] && k > .85) { g.strokeStyle = c; g.lineWidth = 4; g.beginPath(); g.moveTo(x, y); g.lineTo(x, WY - 1); g.stroke(); } });
    // 열판과 덮개
    const T = this.v('TT-404'), hot = clamp((T - 60) / 60); this.lid = near(this.lid, run && ['soft', 'peb'].includes(id) && t > 3.4 && t < this.cur.steps[this.cur.step].sec - 1.2 ? 0 : 1, dt, .3); this.rect(HOT - 100, WY + 7, 200, 24, `rgb(${Math.round(86 + 80 * hot)},${Math.round(84 - 14 * hot)},${Math.round(82 - 30 * hot)})`, '#8b979e', 1.2, 2); for (let i = -4; i <= 4; i++) { g.fillStyle = `rgb(255,${Math.round(120 + 40 * hot)},60)`; g.globalAlpha = .25 + .7 * hot; g.beginPath(); g.arc(HOT + i * 21, WY + 19, 4.4, 0, TAU); g.fill(); } g.globalAlpha = 1; this.rect(HOT - 88, WY + 31, 12, 35, '#59636a'); this.rect(HOT + 76, WY + 31, 12, 35, '#59636a'); const ly = mix(WY - 34, WY - 134, this.lid); this.rect(HOT - 102, ly, 204, 12, '#8b979e', '#b8c3c9', 1.2, 3); this.rect(HOT - 102, ly + 12, 7, 18, '#8b979e'); this.rect(HOT + 95, ly + 12, 7, 18, '#8b979e'); this.rect(HOT - 5, 150, 10, ly - 150, '#59636a'); this.text('열판', HOT, y1 - 5, 11, 500, col.ink2, 'center');
    if (this.lid < .3) { g.strokeStyle = 'rgba(255,190,120,.7)'; g.lineWidth = 1.8; for (let i = -3; i <= 3; i++) { const u = (this.t * .7 + i * .31) % 1; g.globalAlpha = Math.sin(Math.PI * ((u + 1) % 1)) * .8; const x = HOT + i * 26, y = WY - 4 - ((u + 1) % 1) * 16; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 5, y - 4, x, y - 8); g.stroke(); } g.globalAlpha = 1; }
  }

  /* 웨이퍼: 위에 얹힌 막의 모습이 단계마다 다르다 */
  _wafer(dt) {
    const { g, cur, id, ts: t } = this; const { x, y, carry } = this.w; const L = this.drops; for (let i = L.length - 1; i >= 0; i--) { const p = L[i]; p.vy += 420 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.a -= dt * 2.2; if (p.a <= 0 || Math.abs(p.x - CUP) > 103) { L.splice(i, 1); continue; } g.globalAlpha = p.a; g.fillStyle = p.c; g.beginPath(); g.arc(p.x, p.y, 2.2, 0, TAU); g.fill(); } g.globalAlpha = 1; if (x === null || x > 1580) return;
    const vibX = id === 'expose' ? this.stx - AX - this.sx : 0, l = x - WW / 2 + vibX; g.save(); g.beginPath(); g.rect(HOUSE.x0, 0, UNIT.x1 - HOUSE.x0, H); g.clip(); if (carry) { this.rect(l + 26, y + 8, WW - 52, 5, '#c9d2d7'); this.rect(l + WW / 2 - 9, y + 13, 18, UP + 24 - y > 13 ? UP + 24 - y - 0 : 13, '#59636a'); }
    const T = this.v('TT-405'), heat = clamp((T - 45) / 90); g.fillStyle = '#8c9ba6'; g.fillRect(l, y, WW, 7); g.fillStyle = `rgba(255,96,40,${heat * .7})`; g.fillRect(l, y, WW, 7); const thk = this.v('DT-403'); const spun = id === 'coat' ? clamp((t - 3.4) / 3.4) : 1; const fh = clamp(3 + thk / 380, 0, 9);
    if (thk > 1 && spun > 0) {
      const w = WW * spun, a = l + (WW - w) / 2; const dev = id === 'dev' ? clamp(1 - this.v('DT-501') / Math.max(1, cur.thk)) : id === 'meas' ? 1 : 0; const opened = (id === 'dev' && t > 5 ? dev : id === 'meas' ? 1 : 0); const n = cur.rec.length / this.defs.fields.length;
      if (opened < .97) { g.globalAlpha = 1; g.fillStyle = PR; g.fillRect(a, y - fh, w, fh); if (n > 0) { const seen = new Map(); this.defs.fields.forEach((f, i) => { const q = seen.get(f[0]) ?? [0, 0]; q[1]++; if (i < cur.rec.length) q[0]++; seen.set(f[0], q); }); g.fillStyle = LIT; for (const [fx, [k, m]] of seen) { g.globalAlpha = .85 * k / m; g.fillRect(l + WW / 2 + fx * WW / 2 - 7.4, y - fh, 14.8, fh); } g.globalAlpha = 1; } }
      if (opened > .02) { g.globalAlpha = opened; g.fillStyle = '#14181a'; g.fillRect(a, y - fh, w, fh); g.fillStyle = PR; for (let i = 0; i < 38; i++) g.fillRect(a + i * 5 + 1.2, y - fh, 2.6, fh); g.globalAlpha = 1; }
    }
    const pud = id === 'dev' ? (t < 9 ? clamp((t - 4.2) / 4) : t < 20 ? 1 : t < 27 ? .7 : 1 - clamp((t - 27) / 1.5)) : 0; if (pud > 0) { g.fillStyle = t < 20 ? 'rgba(111,182,222,.62)' : 'rgba(191,228,245,.6)'; g.beginPath(); const w = WW * clamp(pud * 1.2); g.ellipse(l + WW / 2, y - 3, w / 2, 9 * pud + 2, 0, Math.PI, TAU); g.lineTo(l + WW / 2 + w / 2, y); g.lineTo(l + WW / 2 - w / 2, y); g.fill(); }
    g.restore(); const fling = this.run && ((id === 'coat' && t > 8 && t < 14) ? PR : (id === 'dev' && t > 20 && t < 29) ? DIW : null); if (fling && L.length < 60 && Math.random() < dt * 60) { const s = Math.random() < .5 ? -1 : 1; L.push({ x: CUP + s * WW / 2, y: y - 3, vx: s * (90 + Math.random() * 120), vy: -30 - Math.random() * 50, a: 1, c: fling }); }
    // 측정 머리
    this.head = near(this.head, this.run && id === 'meas' && t < cur.steps[cur.step].sec - 2.8 ? 1 : 0, dt, .25); if (this.head > .02) { const hx = CUP + Math.sin(this.t * 1.3) * 62 * this.head, hy = mix(150, 300, this.head); this.rect(hx - 40, hy, 80, 30, '#c9d2d7', null, 0, 4); this.text('선폭 측정', hx, hy + 20, 11, 600, '#171a1c', 'center'); if (this.head > .9) { g.strokeStyle = '#4be38b'; g.lineWidth = 2; g.beginPath(); g.moveTo(hx - 12, hy + 30); g.lineTo(hx, WY - 6); g.lineTo(hx + 12, hy + 30); g.stroke(); } }
  }

  _labels() {
    const { cur, col, id } = this; const x = [1040, 1190, 1340]; [['스핀 회전', 'ST-401', 0, 'rpm'], ['감광액 온도', 'TT-402', 2, '℃'], ['감광막 두께', 'DT-403', 0, 'nm'], ['열판 온도', 'TT-404', 1, '℃'], ['웨이퍼 온도', 'TT-405', 1, '℃'], ['현상액 농도', 'AT-407', 3, '%']].forEach(([n, t, d, u], i) => this.box(x[i % 3], 496 + Math.floor(i / 3) * 50, 140, n, t, d, u));
    const say = cur.state === 'HOLD' ? '정지: 빛을 막았습니다' : cur.state === 'READY' ? '대기' : { coat: '감광막 바르는 중', soft: '용매 날리는 중', move: '웨이퍼 들어오는 중', align: '앞 층 무늬에 맞추는 중', expose: `${Math.min(this.defs.fields.length, Math.floor(this.shot) + 1)}번째 필드 찍는 중`, peb: '반응 퍼뜨리는 중', dev: '빛 받은 곳 녹이는 중', meas: '선폭 재는 중' }[id]; this.text(say, HOUSE.x0 + 62 * this.fs, HOUSE.y0 - 11, 12.5, 500, cur.state === 'HOLD' ? '#ffb1ab' : col.accent);
    if (cur.lot) this.text(`${cur.lot} · ${cur.waferNo}/${this.defs.lot}번 웨이퍼`, UNIT.x1 - 12, UNIT.y0 + 24, 11.5, 400, col.ink2, 'right');
  }
}
