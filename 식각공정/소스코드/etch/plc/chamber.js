'use strict';
/*
 * 식각 공정(용량 결합 플라즈마 챔버) 가상 PLC. tick() 을 1초마다 부르면 센서 패킷 하나가 나온다.
 * 배속 1 은 실제 속도다(웨이퍼 한 장에 약 2~3분).
 */
const { Rng, Signal, Alarms, History, clamp } = require('../../common/plc/core');
const { RECIPES, base, plasma, heating, radial, HE0 } = require('./physics');

const POINTS = 25;                                 // 지름을 따라 늘어놓은 계산 위치
const LOT = 25;                                    // 카세트 한 개의 웨이퍼 수
const SUB = 0.25, SETTLE = 6, TRIP_SEC = 4, OVER = 0.25;
const U = Array.from({ length: POINTS }, (_, i) => ((i + 0.5) / POINTS) * 2 - 1);   // -1(왼쪽 끝) ~ 1(오른쪽 끝)
const AREA = U.map((u) => Math.abs(u)); const AREA_SUM = AREA.reduce((a, b) => a + b, 0);

const S = (tag, key, name, unit, dec, range, o = {}) => ({ tag, key, name, unit, dec, range, ...o });
const SENSORS = [
  S('JT-101', 'src', '소스 출력 (27 MHz)', 'W', 0, [0, 2000], { group: '전력', sp: 0, warn: [-60, 60], crit: [-180, 180], tau: 0.7, noise: 2.5, floor: 0 }),
  S('JT-102', 'bias', '바이어스 출력 (2 MHz)', 'W', 0, [0, 2800], { group: '전력', sp: 0, warn: [-90, 90], crit: [-300, 300], tau: 0.7, noise: 2.5, floor: 0 }),
  S('JT-103', 'refl', '반사 전력', 'W', 0, [0, 300], { group: '전력', tau: 0.8, noise: 0.9, init: 0, lim: [null, null, 40, 90], floor: 0 }),
  S('ET-104', 'vdc', '셀프 바이어스 크기', 'V', 0, [0, 1400], { group: '전력', tau: 0.7, noise: 3, init: 0, floor: 0 }),
  S('NT-105', 'ne', '플라즈마 밀도', '10¹⁰/cm³', 1, [0, 20], { group: '전력', tau: 0.6, noise: 0.05, init: 0, floor: 0 }),
  S('FT-201', 'cf4', 'CF₄ 유량', 'sccm', 1, [0, 100], { group: '가스', sp: 0, warn: [-5, 5], crit: [-16, 16], tau: 1.2, noise: 0.15, floor: 0 }),
  S('FT-202', 'hbr', 'HBr 유량', 'sccm', 1, [0, 250], { group: '가스', sp: 0, warn: [-12, 12], crit: [-40, 40], tau: 1.2, noise: 0.3, floor: 0 }),
  S('FT-203', 'o2', 'O₂ 유량', 'sccm', 1, [0, 50], { group: '가스', sp: 0, warn: [-1.5, 1.5], crit: [-4, 5], tau: 1.2, noise: 0.05, floor: 0 }),
  S('FT-204', 'ar', 'Ar 유량', 'sccm', 1, [0, 300], { group: '가스', sp: 0, warn: [-14, 14], crit: [-50, 50], tau: 1.2, noise: 0.4, floor: 0 }),
  S('PT-301', 'press', '챔버 압력', 'mTorr', 1, [0, 100], { group: '진공', sp: 0.1, tau: 1.6, noise: 0.08, floor: 0.1, quietAtZero: false }),
  S('ZT-302', 'thr', '스로틀 밸브 열림', '%', 1, [0, 100], { group: '진공', tau: 1.4, noise: 0.15, init: 100, floor: 0, ceil: 100 }),
  S('ST-303', 'turbo', '터보 펌프 회전', 'krpm', 1, [0, 40], { group: '진공', sp: 33, warn: [-1.5, 1.5], crit: [-5, 4], tau: 4, noise: 0.03, floor: 0 }),
  S('TT-401', 'esc', '정전척 온도', '℃', 1, [0, 100], { group: '온도', sp: 20, warn: [-2, 2], crit: [-6, 6], tau: 5, noise: 0.06, quietAtZero: false }),
  S('TT-402', 'waf', '웨이퍼 온도', '℃', 1, [0, 250], { group: '온도', tau: 5, noise: 0.15, init: 22, lim: [null, null, 110, 140], quietAtZero: false }),
  S('TT-403', 'wall', '챔버 벽 온도', '℃', 1, [20, 100], { group: '온도', sp: 60, warn: [-3, 3], crit: [-8, 8], tau: 12, noise: 0.08 }),
  S('PT-404', 'he', 'He 후면 압력', 'Torr', 1, [0, 25], { group: '온도', sp: 0, warn: [-1.5, 1.5], crit: [-5, 5], tau: 0.9, noise: 0.04, floor: 0 }),
  S('FT-405', 'leak', 'He 누설', 'sccm', 2, [0, 20], { group: '온도', tau: 1.2, noise: 0.03, init: 0, lim: [null, null, 3, 8], floor: 0 }),
  S('ET-406', 'chuck', '정전척 전압', 'V', 0, [0, 3000], { group: '온도', tau: 0.5, noise: 1.5, init: 0, floor: 0 }),
  S('AT-501', 'oes', 'OES 종점 신호', 'a.u.', 0, [0, 1000], { group: '식각', tau: 0.5, noise: 4, init: 0, floor: 0 }),
  S('KT-502', 'rate', '식각 속도', 'nm/분', 0, [0, 700], { group: '식각', kind: 'calc', noise: 0, init: 0, floor: 0 }),
  S('DT-503', 'depth', '식각 깊이 (중앙)', 'nm', 1, [0, 1000], { group: '식각', kind: 'calc', noise: 0, init: 0 }),
  S('DT-504', 'mask', '마스크 남은 두께', 'nm', 1, [0, 500], { group: '식각', kind: 'calc', noise: 0, init: 0, floor: 0 }),
  S('ZT-601', 'arm', '웨이퍼 반송 위치', '%', 0, [0, 100], { group: '식각', kind: 'calc', noise: 0, init: 0 }),
];
const GASES = ['cf4', 'hbr', 'o2', 'ar'];

const FAULTS = [
  { id: 'match', name: 'RF 정합 불량', hint: '전력이 되돌아와 플라즈마가 약해지고 식각이 느려집니다.' },
  { id: 'he', name: 'He 냉각 누설', hint: '웨이퍼 열이 빠지지 못해 뜨거워지고 마스크가 빨리 닳습니다.' },
  { id: 'gas', name: '식각 가스 유량 저하', hint: '반응할 가스가 모자라 식각이 느려집니다.' },
  { id: 'pump', name: '터보 펌프 저하', hint: '압력이 올라 이온이 흩어지고 벽이 비스듬해집니다.' },
];

/* 이론 속도·시간: 정한 조건이 그대로 지켜졌을 때 */
function nominal(r) {
  const wafT = r.escT + heating(r.src, r.bias, HE0);
  return plasma(r, { src: r.src, bias: r.bias, press: r.press, etchant: r.gas[r.etchant], wafT });
}
function plan(r) {
  const n = nominal(r); const main = r.target / n.rate * 60;
  const off = { src: 0, bias: 0, he: 0, gas: {}, press: 0.1 }; const on = { src: r.src, bias: r.bias, he: HE0, gas: r.gas, press: r.press };
  return [
    { id: 'load', name: '웨이퍼 반입', sec: 12, ...off },
    { id: 'stab', name: '가스·압력 안정화', sec: 14, ...on, src: 0, bias: 0 },
    { id: 'strike', name: '플라즈마 점화', sec: 4, ...on, bias: 0 },
    { id: 'main', name: '주 식각', sec: +main.toFixed(1), ...on },
    { id: 'over', name: '과식각', sec: +Math.max(5, main * OVER).toFixed(1), ...on },
    { id: 'purge', name: '방전·퍼지', sec: 10, ...off, gas: { ar: 150 }, press: 20 },
    { id: 'unload', name: '웨이퍼 반출', sec: 12, ...off },
    { id: 'meas', name: '깊이·선폭 측정', sec: 12, ...off },
  ];
}
/* 이론 곡선 (초, nm): 막이 다 뚫리면 아래층에서는 느려진다 */
function theory(r, steps) {
  const n = nominal(r); const main = steps.find((s) => s.id === 'main').sec, over = steps.find((s) => s.id === 'over').sec;
  return [[0, 0], [main, r.target], [+(main + over).toFixed(1), +(r.target + n.rate / n.selU * over / 60).toFixed(1)]];
}

class Chamber {
  constructor({ seed, now = Date.now(), autostart = true, prime = 90 } = {}) {
    this.rng = new Rng(seed ?? now); this.now = now; this.seq = 0; this.speed = 1; this.quiet = true;
    this.sig = {}; for (const d of SENSORS) this.sig[d.key] = new Signal(d, this.rng);
    this.alarms = new Alarms(); this.tags = SENSORS.map((s) => s.tag); this.history = new History(this.tags);
    this.next = { ...RECIPES[0] }; this.auto = true; this.faults = {}; this.waferNo = 0; this.lotNo = 1; this.done = []; this.runs = 0; this.good = 0;
    this.over = {}; this.critT = 0; this.trip = null; this.state = 'READY';
    this._load();
    for (let i = 0; i < prime; i++) this.tick(now - (prime - i) * 1000);
    this.now = now; this.seq = 0; this.quiet = false;
    if (autostart) this._begin();
  }

  defs() {
    return { sensors: SENSORS.map(({ kind, ...s }) => ({ ...s, calc: kind === 'calc' })), tags: this.tags, recipes: RECIPES, faults: FAULTS, lot: LOT, points: U.map((u) => +u.toFixed(3)) };
  }

  _load() {
    this.recipe = { ...this.next }; this.steps = plan(this.recipe); this.theory = theory(this.recipe, this.steps);
    this.step = 0; this.stepSec = 0; this.etchSec = 0; this.runSec = 0; this.arm = 0;
    // 지름 위 25곳에서 막이 얼마나 파였는지, 아래층이 얼마나 깎였는지 따로 센다
    this.film = U.map(() => 0); this.recess = U.map(() => 0); this.clearAt = U.map(() => null);
    this.maskLeft = this.recipe.maskThk; this.swaSum = 0; this.swaT = 0; this.curve = []; this.oesCurve = []; this.ep = null; this.plateau = 0; this.result = null;
    this.wobble = [this.rng.range(0, 6.28), this.rng.range(0.002, 0.006)];
  }

  _begin() {
    this._load(); this.waferNo += 1; if (this.waferNo > LOT) { this.waferNo = 1; this.lotNo += 1; }
    const d = new Date(this.now), p = (v) => String(v).padStart(2, '0');
    this.lot = `ET${p(d.getMonth() + 1)}${p(d.getDate())}-${p(this.lotNo)}`; this.wafer = `${this.lot} #${p(this.waferNo)}`;
    this.state = 'RUN'; this.over = {}; this.trip = null; this.critT = 0;
    this._note(`${this.wafer} 시작 · ${this.recipe.name} / 목표 ${this.recipe.target} nm`, '레시피');
  }
  _note(text, src) { if (!this.quiet) this.alarms.note(text, src, this.now); }

  /* 센서 판독과 이상 감시는 공정 시간 1초마다 한다. 배속으로 돌려도 정지 조건이 똑같이 걸린다 */
  tick(now = Date.now()) {
    this.now = now; const n = Math.round(this.speed / SUB);
    const values = {};
    for (let i = 1; i <= n; i++) { this._sub(SUB); if (i % (1 / SUB) === 0) { for (const s of Object.values(this.sig)) values[s.def.tag] = s.sample(); this._check(now); } }
    this.seq += 1;
    const step = this.state === 'RUN' ? this.steps[this.step].name : this.state === 'HOLD' ? '정지' : '대기';
    this.history.push(now, values, { step });
    if (this.state === 'RUN' && ['main', 'over'].includes(this.steps[this.step].id)) {
      this.curve.push([+this.etchSec.toFixed(1), +this._mid().toFixed(2)]); this.oesCurve.push([+this.etchSec.toFixed(1), values['AT-501']]);
      if (this.curve.length > 900) { this.curve = this.curve.filter((_, i) => i % 2 === 0); this.oesCurve = this.oesCurve.filter((_, i) => i % 2 === 0); }
    }
    return this.packet(now, values);
  }
  _mid() { return this.film[12] + this.recess[12]; }

  _sub(dt) {
    const g = this.sig, st = this.steps[this.step], run = this.state === 'RUN', hold = this.state === 'HOLD', r = this.recipe;
    const F = this.faults; const want = run ? st : hold ? { src: 0, bias: 0, he: 0, gas: { ar: 150 }, press: 20 } : { src: 0, bias: 0, he: 0, gas: {}, press: 0.1 };

    /* 가스와 압력 */
    for (const k of GASES) { const q = want.gas[k] ?? 0; g[k].sp = q; g[k].target = q; g[k].gain = F.gas && k === r.etchant ? 0.42 : 1; g[k].step(dt); }
    const flow = GASES.reduce((a, k) => a + g[k].v, 0);
    const pn = run && ['stab', 'strike', 'main', 'over'].includes(st.id);
    g.press.sp = want.press; g.press.target = want.press * (F.pump ? 1.75 : 1); g.press.step(dt);
    g.thr.target = F.pump ? 100 : want.press < 1 ? 100 : clamp(3.6 * flow / want.press, 4, 100); g.thr.step(dt);
    g.turbo.target = F.pump ? 24.5 : 33; g.turbo.step(dt);

    /* 정전척·온도 */
    const chucked = pn || (run && st.id === 'purge' && this.stepSec < 5);
    g.chuck.target = chucked ? 2400 : 0; g.chuck.step(dt);
    g.he.sp = want.he; g.he.target = want.he * (F.he ? 0.3 : 1); g.he.step(dt);
    g.leak.target = want.he ? (F.he ? 13 : 0.6) : 0; g.leak.step(dt);
    g.esc.sp = r.escT; g.esc.target = r.escT + (g.bias.v > 100 ? 0.5 : 0); g.esc.step(dt);
    g.wall.target = 60 + (g.src.v > 100 ? 0.6 : 0); g.wall.step(dt);

    /* RF: 점화 순간에는 정합이 맞지 않아 반사 전력이 튄다 */
    const striking = run && st.id === 'strike';
    g.refl.target = want.src ? (F.match ? 150 : striking && this.stepSec < 2 ? 70 : 5) : 0; g.refl.step(dt);
    g.src.sp = want.src; g.src.target = Math.max(0, want.src - (F.match && want.src ? want.src * 0.24 : 0)); g.src.step(dt);
    g.bias.sp = want.bias; g.bias.target = want.bias; g.bias.step(dt);
    const inside = run && !['load', 'unload', 'meas'].includes(st.id) ? 1 : 0;
    g.waf.target = inside ? g.esc.v + heating(g.src.v, g.bias.v, g.he.v) : 23; g.waf.step(dt);

    const lit = g.src.v > 60 && flow > 5 && g.press.v > 2;
    const q = lit ? plasma(r, { src: g.src.v, bias: g.bias.v, press: g.press.v, etchant: g[r.etchant].v, wafT: g.waf.v }) : { ne: 0, energy: 0, rate: 0, selM: r.selM, selU: r.selU, swa: 90, edge: 0 };
    this.lit = lit; this.q = q;
    g.ne.target = q.ne * 9.5; g.ne.step(dt);
    g.vdc.target = 0.42 * Math.sqrt(Math.max(0, g.bias.v) / Math.max(0.4, q.ne)) * Math.sqrt(1800) * (g.bias.v > 20 ? 1 : 0); g.vdc.step(dt);

    /* 식각 */
    const etching = run && (st.id === 'main' || st.id === 'over') && q.rate > 0;
    let open = 0;
    if (etching) {
      const per = q.rate / 60 * dt;
      for (let i = 0; i < POINTS; i++) {
        const k = radial(q.edge, U[i]) + this.wobble[1] * Math.sin(U[i] * 3 + this.wobble[0]); const left = r.target - this.film[i];
        if (left > 0) { this.film[i] = Math.min(r.target, this.film[i] + per * k); if (this.film[i] >= r.target) this.clearAt[i] = this.etchSec; } else this.recess[i] += per * k / q.selU;
      }
      this.maskLeft = Math.max(0, this.maskLeft - per / q.selM); this.etchSec += dt; this.swaSum += q.swa * dt; this.swaT += dt;
    }
    for (let i = 0; i < POINTS; i++) if (this.film[i] < r.target) open += AREA[i];
    open /= AREA_SUM; this.open = open;
    g.rate.target = etching ? (this.film[12] < r.target ? q.rate : q.rate / q.selU) : 0; g.rate.step(dt);
    const b = base(r.id);
    g.oes.target = lit ? 180 * q.ne + (st.id === 'strike' ? 0 : 440 * (q.rate / b.rate) * open) : 0; g.oes.step(dt);
    g.depth.target = this._mid(); g.depth.step(dt); g.mask.target = this.maskLeft; g.mask.step(dt);

    if (run) {
      const f = clamp(this.stepSec / st.sec, 0, 1);
      this.arm = st.id === 'load' ? 100 * f : st.id === 'unload' ? 100 * (1 - f) : st.id === 'meas' ? 0 : 100;
      this.stepSec += dt; this.runSec += dt;
      if (st.id === 'main') this._endpoint(st); else if (this.stepSec >= st.sec) this._advance();
    }
    g.arm.target = this.arm; g.arm.step(dt);
  }

  /* 종점 검출: 막이 뚫려 반응 생성물 빛이 줄면 주 식각을 끝낸다 */
  _endpoint(st) {
    const s = this.sig.oes.v, floor = 180 * this.q.ne;
    if (this.stepSec > 3) this.plateau = Math.max(this.plateau, s - floor);
    const gone = this.open < 0.02 && this.stepSec > 3;
    if (gone || (this.stepSec > 6 && this.plateau > 60 && s - floor < this.plateau * 0.35)) {
      this.ep = +this.etchSec.toFixed(1); this._note(`종점 검출 · 식각 ${this.ep.toFixed(0)}초`, this.wafer); this._advance(); return;
    }
    if (this.stepSec > st.sec * 1.8 + 10 && !this.quiet) this._hold('종점 신호가 나오지 않습니다');
  }

  _advance() {
    if (this.step < this.steps.length - 1) {
      this.step += 1; this.stepSec = 0; this.over = {}; const s = this.steps[this.step];
      if (s.id === 'meas') this._measure();
      this._note(`${s.name} 시작 · ${s.sec.toFixed(0)}초`, this.wafer); return;
    }
    const r = this.result; this.runs += 1; if (r.ok) this.good += 1;
    this.done.unshift({ id: this.wafer, t: this.now, recipe: this.recipe.name, target: this.recipe.target, depth: r.depth, uni: r.uni, swa: r.swa, ep: this.ep, ok: r.ok, why: r.why });
    if (this.done.length > 60) this.done.length = 60;
    this._note(`${this.wafer} 완료 · 깊이 ${r.depth} nm · 측벽 ${r.swa}° · ${r.ok ? '합격' : `불합격(${r.why})`}`, '레시피');
    this.state = 'READY'; if (this.auto) this._begin(); else this._load();
  }

  _measure() {
    const R = this.recipe, n = nominal(R); const at = (u) => { const x = (Math.abs(u) + 1) / 2 * POINTS - 0.5; const i = clamp(Math.floor(x), 0, POINTS - 2); const k = clamp(x - i, 0, 1); const v = (j) => { const t = this.clearAt[j]; return t ? R.target / t * 60 : (this.film[j] / Math.max(1, this.etchSec)) * 60; }; return v(i) + (v(i + 1) - v(i)) * k; };
    const pts = []; const tilt = this.rng.range(0, 6.283);
    for (const [ring, m] of [[0, 1], [1 / 3, 8], [2 / 3, 16], [0.96, 24]]) for (let i = 0; i < m; i++) { const a = i / m * Math.PI * 2, x = ring * Math.cos(a), y = ring * Math.sin(a); pts.push([+x.toFixed(4), +y.toFixed(4), +(at(ring) * (1 + 0.004 * (x * Math.cos(tilt) + y * Math.sin(tilt)) + this.rng.normal() * 0.0014)).toFixed(1)]); }
    const v = pts.map((p) => p[2]); const avg = v.reduce((a, b) => a + b, 0) / v.length; const uni = 100 * (Math.max(...v) - Math.min(...v)) / (2 * avg);
    const depth = this.film.reduce((a, x, i) => a + x + this.recess[i], 0) / POINTS, rec = Math.max(...this.recess), swa = this.swaT ? this.swaSum / this.swaT : 90;
    const bottom = Math.max(0, R.cd - 2 * depth / Math.tan(swa * Math.PI / 180)); const left = 100 * this.maskLeft / R.maskThk; const cleared = Math.min(...this.film) >= R.target - 0.01;
    const why = !cleared ? '막이 남음' : left < 12 ? '마스크 부족' : swa < 86.5 ? '측벽 기울어짐' : uni > 5 ? '균일도' : rec > Math.max(6, R.target * 0.06) ? '아래층 과다 식각' : '';
    this.result = { pts, avg: +avg.toFixed(1), uni: +uni.toFixed(2), depth: +depth.toFixed(1), recess: +rec.toFixed(1), mask: +left.toFixed(0), swa: +swa.toFixed(1), cdTop: R.cd, cdBot: +bottom.toFixed(1), err: +(100 * (avg - n.rate) / n.rate).toFixed(2), ok: !why, why };
  }

  _hold(why) { this.state = 'HOLD'; this.critT = 0; this.trip = why; this.alarms.raise('HOLD', { level: 2, src: '챔버 제어', tag: null, text: '식각 자동 정지 · RF를 끄고 Ar로 퍼지합니다' }, this.now); }

  _check(now) {
    const st = this.steps[this.step], run = this.state === 'RUN'; const etch = run && (st.id === 'main' || st.id === 'over'); const steady = etch && (st.id === 'over' || this.stepSec > SETTLE);
    const always = new Set(['turbo', 'wall']); let worst = 0;
    // 압력 한계는 레시피에 따라 비율로 정한다
    const p = this.sig.press.def, sp = this.recipe.press; p.lim = etch ? [+(sp * 0.7).toFixed(1), +(sp * 0.88).toFixed(1), +(sp * 1.12).toFixed(1), +(sp * 1.35).toFixed(1)] : null;
    for (const s of Object.values(this.sig)) {
      const on = !!s.limits() && (always.has(s.def.key) ? run || this.state === 'READY' : steady); s.checked = on; const lv = on ? s.level() : 0; s.lv = lv; const tag = s.def.tag;
      if (this.state === 'HOLD') continue;
      this.over[tag] = lv ? (this.over[tag] ?? 0) + 1 : 0;
      if (lv && this.over[tag] >= 2) {
        worst = Math.max(worst, lv);
        if (!this.quiet) this.alarms.raise(tag, { level: lv, src: tag, tag, value: s.shown, unit: s.def.unit, text: `${s.def.name} ${lv === 2 ? '이상' : '주의'} · ${s.side() === 'H' ? '상한 초과' : '하한 미달'} (${s.shown.toFixed(s.def.dec)} ${s.def.unit})` }, now);
      } else if (!lv) this.alarms.clear(tag, now);
    }
    this.critT = worst === 2 ? this.critT + 1 : 0;
    if (run && this.critT >= TRIP_SEC && !this.quiet) { const a = [...this.alarms.active.values()].find((x) => x.level === 2); this._hold(a ? a.text : '센서 이상'); }
  }

  command(c = {}) {
    switch (c.type) {
      case 'start': if (this.state !== 'READY') return { ok: false, msg: '이미 웨이퍼를 식각하고 있습니다.' }; this._begin(); return { ok: true };
      case 'abort': if (this.state === 'READY') return { ok: false, msg: '진행 중인 웨이퍼가 없습니다.' }; this._note(`${this.wafer} 중단`, '운전'); this._clear(); this.state = 'READY'; this.auto = false; this._load(); return { ok: true };
      case 'auto': this.auto = !!c.on; return { ok: true };
      case 'recipe': {
        const b = base(c.id); if (!b) return { ok: false, msg: '레시피가 없습니다.' };
        const out = { ...b }; let cut = false;
        for (const k of ['bias', 'press', 'target']) { const v = Number(c[k] ?? b[k]); if (!Number.isFinite(v)) return { ok: false, msg: '숫자를 넣어 주세요.' }; out[k] = Math.round(clamp(v, ...b.lim[k])); cut ||= out[k] !== v; }
        const n = nominal(out); if (out.target * (1 + OVER) / n.selM > out.maskThk * 0.88) return { ok: false, msg: '이 조건이면 막을 다 파기 전에 마스크가 없어집니다. 목표 깊이나 바이어스를 줄이세요.' };
        this.next = out; if (this.state === 'READY') this._load();
        this._note(`다음 웨이퍼 레시피 · ${out.name} / 바이어스 ${out.bias} W · ${out.press} mTorr · ${out.target} nm`, '레시피');
        return { ok: true, clamped: cut, applied: this.state === 'READY' ? 'now' : 'next' };
      }
      case 'speed': if (![1, 2, 5, 10].includes(c.value)) return { ok: false, msg: '지원하지 않는 배속입니다.' }; this.speed = c.value; return { ok: true };
      case 'fault': { const f = FAULTS.find((x) => x.id === c.id); if (!f) return { ok: false, msg: '항목이 없습니다.' }; if (c.on) this.faults[f.id] = true; else delete this.faults[f.id]; this._note(`이상 시험 ${c.on ? '시작' : '해제'} · ${f.name}`, '시험'); return { ok: true }; }
      case 'reset': {
        if (this.state !== 'HOLD') return { ok: false, msg: '정지 상태가 아닙니다.' };
        if (Object.keys(this.faults).length) return { ok: false, msg: '이상 시험이 켜져 있습니다. 먼저 해제하세요.' };
        this._clear(); this.state = 'RUN'; this.critT = -6;
        // RF 를 껐으므로 가스 안정화부터 다시 하고 남은 깊이를 이어서 판다
        if (['strike', 'main', 'over'].includes(this.steps[this.step].id)) { this.step = 1; this.stepSec = 0; this.plateau = 0; }
        this._note('리셋 후 가스 안정화부터 재개', '운전'); return { ok: true };
      }
      case 'ack': this.alarms.ack(c.id ?? 'all'); return { ok: true };
      default: return { ok: false, msg: '알 수 없는 명령입니다.' };
    }
  }
  _clear() { for (const a of [...this.alarms.active.values()]) this.alarms.clear(a.key, this.now); this.trip = null; this.over = {}; this.critT = 0; }

  packet(now, values) {
    const lv = {}, lim = {}, sp = {};
    for (const s of Object.values(this.sig)) { lv[s.def.tag] = s.checked ? s.lv ?? 0 : -1; const l = s.limits(); if (l) lim[s.def.tag] = l; if (s.sp !== null) sp[s.def.tag] = s.sp; }
    return {
      seq: this.seq, t: now, speed: this.speed, state: this.state, trip: this.trip, auto: this.auto, wafer: this.wafer ?? null, waferNo: this.waferNo, lot: this.lot ?? null,
      recipe: this.recipe, next: this.next, steps: this.steps, step: this.step, stepSec: +this.stepSec.toFixed(1), runSec: +this.runSec.toFixed(1), totalSec: +this.steps.reduce((a, s) => a + s.sec, 0).toFixed(1),
      v: values, lv, lim, sp, film: this.film.map((x, i) => +(x + this.recess[i]).toFixed(2)), mid: +this._mid().toFixed(2), recess: +this.recess[12].toFixed(2), maskLeft: +this.maskLeft.toFixed(1), swa: +(this.swaT ? this.swaSum / this.swaT : 89).toFixed(2),
      plasma: { lit: this.lit, ne: +this.q.ne.toFixed(3), energy: +this.q.energy.toFixed(3) }, etchSec: +this.etchSec.toFixed(1), open: +this.open.toFixed(3), ep: this.ep,
      theory: this.theory, curve: this.curve, oes: this.oesCurve, result: this.result, faults: Object.keys(this.faults), done: this.done.slice(0, 25), runs: this.runs, good: this.good, alarms: this.alarms.snapshot(120),
    };
  }
}

module.exports = { Chamber, RECIPES, FAULTS, plan, theory, nominal };
