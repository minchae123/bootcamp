'use strict';
/*
 * 포토 공정(노광기 1대 + 도포·현상 유닛) 가상 PLC. tick() 을 1초마다 부르면 센서 패킷 하나가 나온다.
 * 웨이퍼 한 장이 도포 → 노광 → 현상을 거치는 과정을 따라간다. 배속 1 은 실제 속도에 가깝다(한 장에 약 3분).
 */
const { Rng, Signal, Alarms, History, clamp } = require('../../common/plc/core');
const { RECIPES, FIELDS, FIELD, base, rpmOf, cdAt, wall } = require('./physics');

const N = FIELDS.length, LOT = 25, SUB = 0.25, SETTLE = 6, TRIP_SEC = 4, SHOTS = 1.75;   // SHOTS: 600 mm/s 에서 1초에 찍는 필드 수
const lag = (v, goal, dt, tau) => v + (goal - v) * (1 - Math.exp(-dt / tau));

const S = (tag, key, name, unit, dec, range, on, o = {}) => ({ tag, key, name, unit, dec, range, on, ...o });
/* on: 이 값을 감시하는 단계 */
const SENSORS = [
  S('JT-101', 'laser', '레이저 펄스 에너지', 'mJ', 2, [0, 18], ['expose'], { group: '빛', tau: 0.5, noise: 0.03, init: 0, floor: 0, lim: [null, null, 14.5, 16] }),
  S('ET-102', 'dose', '노광량', 'mJ/cm²', 2, [0, 45], ['expose'], { group: '빛', sp: 25, warn: [-0.8, 0.8], crit: [-2.2, 2.2], tau: 0.5, noise: 0.03, init: 0, floor: 0 }),
  S('AT-103', 'uni', '조명 불균일', '%', 2, [0, 3], ['expose'], { group: '빛', tau: 3, noise: 0.008, init: 0.35, floor: 0, lim: [null, null, 0.8, 1.4] }),
  S('TT-201', 'lensT', '렌즈 온도', '℃', 3, [21.8, 22.2], ['align', 'expose'], { group: '렌즈', sp: 22, warn: [-0.02, 0.02], crit: [-0.07, 0.07], tau: 8, noise: 0.0015, quietAtZero: false }),
  S('FT-202', 'imm', '액침수 유량', 'L/min', 2, [0, 5], ['expose'], { group: '렌즈', sp: 3, warn: [-0.3, 0.3], crit: [-0.9, 0.9], tau: 0.8, noise: 0.012, init: 0.8, floor: 0 }),
  S('TT-203', 'immT', '액침수 온도', '℃', 3, [21.8, 22.2], ['expose'], { group: '렌즈', sp: 22, warn: [-0.02, 0.02], crit: [-0.07, 0.07], tau: 5, noise: 0.002, quietAtZero: false }),
  S('ZT-204', 'focus', '초점 위치', 'nm', 0, [-200, 200], ['expose'], { group: '렌즈', sp: 0, warn: [-22, 22], crit: [-45, 45], tau: 0.8, noise: 2.2, quietAtZero: false }),
  S('ST-301', 'scan', '스캔 속도', 'mm/s', 0, [0, 900], ['expose'], { group: '스테이지', sp: 600, warn: [-40, 40], crit: [-120, 120], tau: 0.5, noise: 1.5, init: 0, floor: 0 }),
  S('VT-302', 'vib', '스테이지 흔들림', 'nm', 1, [0, 25], ['expose'], { group: '스테이지', tau: 1, noise: 0.12, init: 0.6, floor: 0, lim: [null, null, 5, 9] }),
  S('NT-303', 'ovl', '정렬 오차', 'nm', 2, [0, 15], ['expose'], { group: '스테이지', tau: 1.2, noise: 0.05, init: 1.6, floor: 0, lim: [null, null, 4, 7] }),
  S('XT-304', 'pos', '스테이지 좌우 위치', 'mm', 0, [-150, 150], [], { group: '스테이지', kind: 'calc', noise: 0, init: 0 }),
  S('CT-305', 'shot', '노광한 필드', '개', 0, [0, 60], [], { group: '스테이지', kind: 'calc', noise: 0, init: 0 }),
  S('ST-401', 'spin', '스핀 회전', 'rpm', 0, [0, 3000], [], { group: '도포·현상', tau: 0.7, noise: 2, init: 0, floor: 0 }),
  S('TT-402', 'prT', '감광액 온도', '℃', 2, [20, 27], ['coat'], { group: '도포·현상', sp: 23, warn: [-0.4, 0.4], crit: [-1, 1], tau: 4, noise: 0.012, quietAtZero: false }),
  S('DT-403', 'thk', '감광막 두께', 'nm', 1, [0, 3000], [], { group: '도포·현상', kind: 'calc', noise: 0, init: 0, floor: 0 }),
  S('TT-404', 'plate', '열판 온도', '℃', 1, [80, 130], ['soft', 'peb'], { group: '도포·현상', sp: 110, warn: [-1.5, 1.5], crit: [-4, 4], tau: 5, noise: 0.05 }),
  S('TT-405', 'wafT', '웨이퍼 온도', '℃', 1, [20, 130], [], { group: '도포·현상', kind: 'calc', noise: 0.05, init: 23 }),
  S('FT-406', 'dev', '현상액 유량', 'L/min', 2, [0, 1], [], { group: '도포·현상', tau: 0.4, noise: 0.004, init: 0, floor: 0 }),
  S('AT-407', 'conc', '현상액 농도', '%', 3, [2.2, 2.5], ['dev'], { group: '도포·현상', sp: 2.38, warn: [-0.015, 0.015], crit: [-0.045, 0.045], tau: 4, noise: 0.0008, quietAtZero: false }),
  S('FT-408', 'diw', '초순수 유량', 'L/min', 2, [0, 3], [], { group: '도포·현상', tau: 0.5, noise: 0.008, init: 0, floor: 0 }),
  S('DT-501', 'left', '빛 받은 곳 남은 막', 'nm', 1, [0, 160], [], { group: '무늬', kind: 'calc', noise: 0, init: 0, floor: 0 }),
  S('CT-502', 'cd', '선폭 (평균)', 'nm', 1, [0, 120], [], { group: '무늬', kind: 'calc', noise: 0, init: 0, floor: 0 }),
  S('HT-503', 'room', '방 습도', '%', 1, [30, 60], ['coat', 'soft', 'move', 'align', 'expose', 'peb', 'dev', 'meas'], { group: '무늬', sp: 45, warn: [-2, 2], crit: [-6, 6], tau: 15, noise: 0.12, quietAtZero: false }),
];
const FAULTS = [
  { id: 'laser', name: '레이저 출력 저하', hint: '스캔 노광 때 빛이 모자라 선이 굵어집니다.' },
  { id: 'focus', name: '초점 센서 어긋남', hint: '스캔 노광 때 빛 무늬가 흐려지고 벽이 눕습니다.' },
  { id: 'vib', name: '스테이지 흔들림', hint: '스캔 노광 때 앞 층 무늬와 어긋납니다.' },
  { id: 'plate', name: '열판 온도 저하', hint: '베이크 때 반응이 모자라 덜 녹고 선이 굵어집니다.' },
];

const exposeSec = (r) => 2 + N / (SHOTS * r.scan / 600);
const plan = (r) => [['coat', '감광막 도포', 24], ['soft', '소프트 베이크', 20], ['move', '노광기로 이동', 8], ['align', '정렬·높이 측정', 10], ['expose', '스캔 노광', exposeSec(r)], ['peb', '노광 후 베이크', 26], ['dev', '현상·린스', 32], ['meas', '선폭·겹침 측정', 12]].map(([id, name, sec]) => ({ id, name, sec: +sec.toFixed(1) }));
/* 이론 결과: 정한 조건이 그대로 지켜졌을 때의 선폭 */
const nominal = (r) => ({ cd: cdAt(r, { dose: r.dose, z: r.focus }), swa: wall(r, r.focus) });

class Scanner {
  constructor({ seed, now = Date.now(), autostart = true, prime = 90 } = {}) {
    this.rng = new Rng(seed ?? now); this.now = now; this.seq = 0; this.speed = 1; this.quiet = true;
    this.sig = {}; for (const d of SENSORS) this.sig[d.key] = new Signal(d, this.rng);
    this.alarms = new Alarms(); this.tags = SENSORS.map((s) => s.tag); this.history = new History(this.tags);
    this.next = { ...RECIPES[0] }; this.auto = true; this.faults = {}; this.waferNo = 0; this.lotNo = 1; this.done = []; this.runs = 0; this.good = 0; this.over = {}; this.critT = 0; this.trip = null; this.state = 'READY';
    this._load(); for (let i = 0; i < prime; i++) this.tick(now - (prime - i) * 1000);
    this.now = now; this.seq = 0; this.quiet = false; if (autostart) this._begin();
  }

  defs() { return { sensors: SENSORS.map(({ kind, on, ...s }) => ({ ...s, calc: kind === 'calc' })), tags: this.tags, recipes: RECIPES, faults: FAULTS, lot: LOT, fields: FIELDS, field: FIELD }; }

  _load() {
    this.recipe = { ...this.next }; this.steps = plan(this.recipe); this.step = 0; this.stepSec = 0; this.since = 0; this.runSec = 0;
    this.thk = 0; this.wafT = 23; this.shot = 0; this.warm = 2; this.acc = null; this.rec = []; this.pebSum = 0; this.pebT = 0; this.prot = 0; this.left = 0; this.concSum = 0; this.concT = 0; this.cds = null; this.result = null;
    const R = this.rng; this.sys = { a: R.range(0, 6.283), rot: R.range(-0.5, 0.5), mag: R.range(-0.5, 0.5), tilt: R.range(0, 6.283) };
  }
  _begin() {
    this._load(); this.waferNo += 1; if (this.waferNo > LOT) { this.waferNo = 1; this.lotNo += 1; } const d = new Date(this.now), p = (v) => String(v).padStart(2, '0');
    this.lot = `PH${p(d.getMonth() + 1)}${p(d.getDate())}-${p(this.lotNo)}`; this.wafer = `${this.lot} #${p(this.waferNo)}`; this.state = 'RUN'; this.over = {}; this.trip = null; this.critT = 0; this._note(`${this.wafer} 시작 · ${this.recipe.name} / 목표 선폭 ${this.recipe.cd} nm`, '레시피');
  }
  _note(text, src) { if (!this.quiet) this.alarms.note(text, src, this.now); }

  /* 센서 판독과 이상 감시는 공정 시간 1초마다 한다. 배속으로 돌려도 정지 조건이 똑같이 걸린다 */
  tick(now = Date.now()) {
    this.now = now; const n = Math.round(this.speed / SUB); const values = {};
    for (let i = 1; i <= n; i++) { this._sub(SUB); if (i % (1 / SUB) === 0) { for (const s of Object.values(this.sig)) values[s.def.tag] = s.sample(); this._check(now); } } this.seq += 1;
    this.history.push(now, values, { step: this.state === 'RUN' ? this.steps[this.step].name : this.state === 'HOLD' ? '정지' : '대기' }); return this.packet(now, values);
  }

  _sub(dt) {
    const g = this.sig, r = this.recipe, run = this.state === 'RUN', id = run ? this.steps[this.step].id : null, t = this.stepSec, F = this.faults; const is = (...a) => a.includes(id);
    const lit = is('expose'); let spin = 0, dev = 0, diw = 0, onPlate = false;

    /* 도포·현상 유닛 */
    g.prT.target = 23; g.conc.target = 2.38; g.room.target = 45;
    if (id === 'coat') {
      spin = t < 3 ? 0 : t < 8 ? 600 : t < 20.5 ? rpmOf(r) : 0; if (t >= 3.5 && t < 8) this.thk = lag(this.thk, 2600, dt, 2.5);
      if (t >= 8 && t < 20.5) this.thk = lag(this.thk, 106 * Math.sqrt(2400 / Math.max(250, g.spin.v)) * (1 + 0.035 * (g.prT.v - 23)), dt, 1.6); this.wet = this.thk;
    }
    if (is('soft', 'peb')) { onPlate = t > 3.5 && t < this.steps[this.step].sec - 1.5; if (onPlate && id === 'soft') this.thk = lag(this.thk, this.wet * (100 / 106), dt * clamp((this.wafT - 50) / 50, 0, 1.2), 3); }
    if (id === 'peb' && onPlate && this.wafT > 60) { this.pebSum += g.plate.v * dt; this.pebT += dt; this.prot = lag(this.prot, 1, dt, 5); }
    if (id === 'dev') {
      spin = t < 4 ? 0 : t < 9 ? 40 : t < 20 ? 15 : t < 27 ? 900 : t < 31 ? 2200 : 0; dev = t >= 4 && t < 9 ? 0.6 : 0; diw = t >= 20 && t < 27 ? 1.5 : 0; if (t < 4) this.left = this.thk;
      if (t >= 5 && t < 22) { this.left = Math.max(0, this.left - this.thk / 10 * (1 + 6 * (g.conc.v - 2.38)) * dt); this.concSum += g.conc.v * dt; this.concT += dt; } if (!this.cds && this.left <= 0) this._develop();
    }
    g.spin.target = spin; g.dev.target = dev; g.diw.target = diw; g.plate.sp = is('move', 'align', 'expose', 'peb') ? 95 : 110; g.plate.offset = F.plate ? -7 : 0; g.plate.target = g.plate.sp;
    this.wafT = lag(this.wafT, onPlate ? g.plate.v - 0.4 : lit || is('align') ? 22 : 23, dt, onPlate ? 3 : 2.4); g.wafT.target = this.wafT; g.thk.target = this.thk; g.left.target = this.left; g.cd.target = this.cds ? this.cds.reduce((a, b) => a + b, 0) / N : 0;

    /* 노광기 */
    g.dose.sp = r.dose; g.dose.gain = F.laser ? 0.86 : 1; g.dose.target = lit ? r.dose : 0; g.laser.gain = g.dose.gain; g.scan.sp = r.scan; g.scan.target = lit ? r.scan : 0;
    g.laser.target = lit ? 10 * (r.dose / 25) * (r.scan / 600) : 0;                 // 같은 노광량을 더 빨리 훑으려면 펄스가 세야 한다
    g.uni.target = 0.35; g.lensT.target = 22 + (lit ? 0.004 : 0); g.immT.target = 22; g.imm.target = lit ? 3 : 0.8; g.focus.sp = r.focus; g.focus.offset = F.focus ? 62 : 0; g.focus.target = r.focus;
    g.vib.offset = F.vib && lit ? 9.5 : 0; g.vib.target = lit ? 1.2 + 0.8 * (g.scan.v / 600) ** 2 : id === 'align' ? 1 : 0.6; g.ovl.target = 1.3 + 0.28 * g.vib.v + 30 * Math.abs(g.lensT.v - 22);
    if (lit) this._expose(dt);
    g.shot.target = Math.floor(this.shot); const f = FIELDS[Math.min(N - 1, Math.floor(this.shot))]; g.pos.target = lit ? Math.round(-f[0] * 150) : 0;
    for (const s of Object.values(g)) s.step(dt);
    if (run) { this.stepSec += dt; this.since += dt; this.runSec += dt; if (lit ? this.shot >= N : this.stepSec >= this.steps[this.step].sec) this._advance(); }
  }

  /* 필드마다 그때의 노광량·초점·흔들림·정렬 오차를 적어 둔다 → 나중에 필드별 선폭이 된다 */
  _expose(dt) {
    if (this.warm > 0) { this.warm -= dt; return; } const g = this.sig; this.acc ??= { d: 0, z: 0, v: 0, o: 0, t: 0 }; const a = this.acc; a.d += g.dose.v * dt; a.z += g.focus.v * dt; a.v += g.vib.v * dt; a.o += g.ovl.v * dt; a.t += dt;
    const was = Math.floor(this.shot); this.shot = Math.min(N, this.shot + dt * SHOTS * g.scan.v / 600); if (Math.floor(this.shot) > was) { for (let i = was; i < Math.floor(this.shot); i++) this.rec[i] = { d: a.d / a.t, z: a.z / a.t, v: a.v / a.t, o: a.o / a.t }; this.acc = null; }
  }
  _develop() {
    const R = this.rng, s = this.sys, peb = this.pebT ? this.pebSum / this.pebT : 95, conc = this.concT ? this.concSum / this.concT : 2.38;
    this.cds = FIELDS.map(([x, y], i) => { const q = this.rec[i]; const local = 0.012 * (x * x + y * y - 0.4) + 0.007 * (x * Math.cos(s.tilt) + y * Math.sin(s.tilt)) + 0.0045 * R.normal(); return +cdAt(this.recipe, { dose: q.d * (1 + local), z: q.z, vib: q.v, peb, conc, thk: this.thk }).toFixed(2); });
  }

  _advance() {
    if (this.step < this.steps.length - 1) { this.step += 1; this.stepSec = 0; this.since = 0; this.over = {}; const s = this.steps[this.step]; if (s.id === 'expose') this.warm = 2; if (s.id === 'meas') this._measure(); this._note(`${s.name} 시작 · ${s.sec.toFixed(0)}초`, this.wafer); return; }
    const r = this.result; this.runs += 1; if (r.ok) this.good += 1; this.done.unshift({ id: this.wafer, t: this.now, recipe: this.recipe.name, target: this.recipe.cd, cd: r.avg, cdu: r.cdu, ovl: r.ovl, swa: r.swa, out: r.out, ok: r.ok, why: r.why }); if (this.done.length > 60) this.done.length = 60;
    this._note(`${this.wafer} 완료 · 선폭 ${r.avg} nm · 겹침 ${r.ovl} nm · ${r.ok ? '합격' : `재작업(${r.why})`}`, '레시피'); this.state = 'READY'; if (this.auto) this._begin(); else this._load();
  }

  _measure() {
    if (!this.cds) this._develop(); const T = this.recipe.cd, tol = +(T * 0.08).toFixed(1), v = this.cds, s = this.sys, R = this.rng; const avg = v.reduce((a, b) => a + b, 0) / N, cdu = 3 * Math.sqrt(v.reduce((a, b) => a + (b - avg) ** 2, 0) / N);
    const raw = FIELDS.map(([x, y]) => [0.7 * Math.cos(s.a) + s.mag * x - s.rot * y + 0.16 * R.normal(), 0.7 * Math.sin(s.a) + s.mag * y + s.rot * x + 0.16 * R.normal()]); const top = Math.max(...raw.map((q) => Math.hypot(...q))); const ov = raw.map((q, i) => q.map((z) => +(z / top * this.rec[i].o).toFixed(2)));
    const ovl = Math.max(...ov.map((q) => Math.hypot(...q))), out = v.filter((x) => Math.abs(x - T) > tol).length, swa = this.rec.reduce((a, q) => a + wall(this.recipe, q.z, q.v), 0) / N; const why = Math.abs(avg - T) > tol ? '선폭' : out > 3 ? '일부 필드 선폭' : ovl > 6 ? '겹침' : swa < 86 ? '측벽' : '';
    this.result = { id: this.wafer, cd: v, ov, avg: +avg.toFixed(2), cdu: +cdu.toFixed(2), ovl: +ovl.toFixed(2), swa: +swa.toFixed(1), out, tol, target: T, dose: +(this.rec.reduce((a, q) => a + q.d, 0) / N).toFixed(2), z: +(this.rec.reduce((a, q) => a + q.z, 0) / N).toFixed(1), recipe: this.recipe, ok: !why, why };
  }

  _hold(why) { this.state = 'HOLD'; this.critT = 0; this.trip = why; this.alarms.raise('HOLD', { level: 2, src: '노광 제어', tag: null, text: '공정 자동 정지 · 빛을 막고 웨이퍼를 열판에서 뗍니다' }, this.now); }

  _check(now) {
    const run = this.state === 'RUN', id = this.steps[this.step].id; let worst = 0;
    for (const s of Object.values(this.sig)) {
      const watch = run && s.def.on.includes(id) && this.since > SETTLE && !!s.limits(); s.checked = watch; const lv = watch ? s.level() : 0, tag = s.def.tag; s.lv = lv; if (this.state === 'HOLD') continue; this.over[tag] = lv ? (this.over[tag] ?? 0) + 1 : 0;
      if (lv && this.over[tag] >= 2) { worst = Math.max(worst, lv); if (!this.quiet) this.alarms.raise(tag, { level: lv, src: tag, tag, value: s.shown, unit: s.def.unit, text: `${s.def.name} ${lv === 2 ? '이상' : '주의'} · ${s.side() === 'H' ? '상한 초과' : '하한 미달'} (${s.shown.toFixed(s.def.dec)} ${s.def.unit})` }, now); } else if (!lv) this.alarms.clear(tag, now);
    }
    this.critT = worst === 2 ? this.critT + 1 : 0; if (run && this.critT >= TRIP_SEC && !this.quiet) { const a = [...this.alarms.active.values()].find((x) => x.level === 2); this._hold(a ? a.text : '센서 이상'); }
  }

  command(c = {}) {
    switch (c.type) {
      case 'start': if (this.state !== 'READY') return { ok: false, msg: '이미 웨이퍼를 처리하고 있습니다.' }; this._begin(); return { ok: true };
      case 'abort': if (this.state === 'READY') return { ok: false, msg: '진행 중인 웨이퍼가 없습니다.' }; this._note(`${this.wafer} 중단`, '운전'); this._clear(); this.state = 'READY'; this.auto = false; this._load(); return { ok: true };
      case 'auto': this.auto = !!c.on; return { ok: true };
      case 'recipe': {
        const b = base(c.id); if (!b) return { ok: false, msg: '레시피가 없습니다.' }; const out = { ...b }; let cut = false; for (const k of ['dose', 'focus', 'scan']) { const v = Number(c[k] ?? b[k]); if (!Number.isFinite(v)) return { ok: false, msg: '숫자를 넣어 주세요.' }; out[k] = +clamp(v, ...b.lim[k]).toFixed(k === 'dose' ? 1 : 0); cut ||= out[k] !== v; }
        this.next = out; if (this.state === 'READY') this._load(); this._note(`다음 웨이퍼 레시피 · ${out.name} / ${out.dose} mJ/cm² · 초점 ${out.focus} nm · ${out.scan} mm/s`, '레시피'); return { ok: true, clamped: cut, applied: this.state === 'READY' ? 'now' : 'next' };
      }
      case 'speed': if (![1, 2, 5, 10].includes(c.value)) return { ok: false, msg: '지원하지 않는 배속입니다.' }; this.speed = c.value; return { ok: true };
      case 'fault': { const f = FAULTS.find((x) => x.id === c.id); if (!f) return { ok: false, msg: '항목이 없습니다.' }; if (c.on) this.faults[f.id] = true; else delete this.faults[f.id]; this._note(`이상 시험 ${c.on ? '시작' : '해제'} · ${f.name}`, '시험'); return { ok: true }; }
      case 'reset': if (this.state !== 'HOLD') return { ok: false, msg: '정지 상태가 아닙니다.' }; if (Object.keys(this.faults).length) return { ok: false, msg: '이상 시험이 켜져 있습니다. 먼저 해제하세요.' }; this._clear(); this.state = 'RUN'; this.since = -8; this.warm = 3; this.acc = null; this._note('리셋 후 이어서 진행', '운전'); return { ok: true };
      case 'ack': this.alarms.ack(c.id ?? 'all'); return { ok: true };
      default: return { ok: false, msg: '알 수 없는 명령입니다.' };
    }
  }
  _clear() { for (const a of [...this.alarms.active.values()]) this.alarms.clear(a.key, this.now); this.trip = null; this.over = {}; this.critT = 0; }

  packet(now, values) {
    const lv = {}, lim = {}, sp = {}; for (const s of Object.values(this.sig)) { lv[s.def.tag] = s.checked ? s.lv ?? 0 : -1; const l = s.limits(); if (l) lim[s.def.tag] = l; if (s.sp !== null) sp[s.def.tag] = s.sp; }
    return {
      seq: this.seq, t: now, speed: this.speed, state: this.state, trip: this.trip, auto: this.auto, wafer: this.wafer ?? null, waferNo: this.waferNo, lot: this.lot ?? null, recipe: this.recipe, next: this.next, steps: this.steps, step: this.step, stepSec: +this.stepSec.toFixed(2), runSec: +this.runSec.toFixed(1),
      v: values, lv, lim, sp, thk: +this.thk.toFixed(1), shot: +this.shot.toFixed(3), rec: this.rec.map((q) => [+q.d.toFixed(2), Math.round(q.z)]), prot: +this.prot.toFixed(3), left: +this.left.toFixed(1), cdNow: this.cds ? +(this.cds.reduce((a, b) => a + b, 0) / N).toFixed(2) : null,
      result: this.result, faults: Object.keys(this.faults), done: this.done.slice(0, 25), runs: this.runs, good: this.good, alarms: this.alarms.snapshot(120),
    };
  }
}

module.exports = { Scanner, RECIPES, FAULTS, FIELDS, plan, nominal };
