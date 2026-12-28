'use strict';
/*
 * 가상 PLC 공통 부품.
 * - Signal  : 센서 1개. 목표값을 1차 지연으로 따라가고, 시간 상관이 있는 잡음이 얹힌다.
 * - Alarms  : 경보 발생 / 확인 / 해제 기록.
 * - History : 1초 표본 보관(그래프 첫 화면, CSV 저장).
 * 실제 장비를 붙일 때는 이 폴더와 각 프로그램의 plc/ 만 바꾸면 된다. 화면은 패킷만 본다.
 */

class Rng {
  constructor(seed = Date.now()) { this.s = seed >>> 0; this.spare = null; }
  next() {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  normal() {
    if (this.spare !== null) { const v = this.spare; this.spare = null; return v; }
    let u, v, r;
    do { u = this.next() * 2 - 1; v = this.next() * 2 - 1; r = u * u + v * v; } while (r === 0 || r >= 1);
    const k = Math.sqrt(-2 * Math.log(r) / r);
    this.spare = v * k;
    return u * k;
  }
  range(a, b) { return a + (b - a) * this.next(); }
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/*
 * def: { tag, name, unit, dec, range:[lo,hi], sp?, spRange?, spStep?, tau, noise, warn?, crit?, lim?, kind? }
 *  warn / crit : 설정값 기준 편차 [-아래, +위] (null 이면 그쪽은 보지 않음)
 *  lim         : 절대 한계 [LL, L, H, HH]
 *  kind 'calc' : 물리 모델이 직접 값을 넣는 신호(잡음만 얹는다)
 */
class Signal {
  constructor(def, rng) {
    this.def = def;
    this.rng = rng;
    this.sp = def.sp ?? null;
    this.v = def.init ?? def.sp ?? 0;
    this.target = this.v;
    this.ou = 0;
    this.offset = 0;       // 이상·외란이 더하는 값
    this.gain = 1;         // 이상이 곱하는 값
    this.shown = this.v;
    this.checked = false;
  }

  step(dt) {
    const d = this.def;
    const goal = this.target * this.gain + this.offset;
    if (d.kind === 'calc') this.v = goal;
    else this.v += (goal - this.v) * (1 - Math.exp(-dt / Math.max(0.05, d.tau ?? 2)));
    const tn = 3;
    this.ou += -this.ou * Math.min(1, dt / tn) + (d.noise ?? 0) * Math.sqrt(Math.min(1, 2 * dt / tn)) * this.rng.normal();
  }

  /* 멈춘 축은 잡음도 없어야 하므로 값이 0 근처이면 잡음을 줄인다 */
  sample() {
    const d = this.def;
    const ref = Math.abs(d.sp ?? (d.range ? d.range[1] : 1)) || 1;
    const k = d.quietAtZero === false ? 1 : clamp(Math.abs(this.v) / (ref * 0.08), 0, 1);
    let v = this.v + this.ou * k;
    if (d.floor !== undefined) v = Math.max(d.floor, v);
    if (d.ceil !== undefined) v = Math.min(d.ceil, v);
    const p = 10 ** (d.dec ?? 1);
    this.shown = Math.round(v * p) / p;
    if (Object.is(this.shown, -0)) this.shown = 0;
    return this.shown;
  }

  limits() {
    const d = this.def;
    if (d.lim) return d.lim;
    if (this.sp === null || !d.warn) return null;
    const at = (o) => (o === null || o === undefined ? null : +(this.sp + o).toFixed(4));
    const c = d.crit ?? [null, null];
    // 0 아래로 내려갈 수 없는 값은 하한이 0 이하이면 보지 않는다
    const low = (o) => { const v = at(o); return v !== null && d.floor !== undefined && v <= d.floor ? null : v; };
    return [low(c[0]), low(d.warn[0]), at(d.warn[1]), at(c[1])];
  }

  /* 0 정상, 1 주의, 2 이상 */
  level(v = this.shown) {
    const l = this.limits();
    if (!l) return 0;
    if ((l[0] !== null && v <= l[0]) || (l[3] !== null && v >= l[3])) return 2;
    if ((l[1] !== null && v <= l[1]) || (l[2] !== null && v >= l[2])) return 1;
    return 0;
  }

  side(v = this.shown) {
    const l = this.limits();
    if (!l) return '';
    if ((l[1] !== null && v <= l[1]) || (l[0] !== null && v <= l[0])) return 'L';
    return 'H';
  }
}

class Alarms {
  constructor(max = 400) { this.max = max; this.log = []; this.active = new Map(); this.seq = 0; }

  raise(key, info, t) {
    const cur = this.active.get(key);
    if (cur) {
      if (info.level > cur.level) {
        cur.level = info.level; cur.text = info.text; cur.value = info.value; cur.acked = false; cur.upAt = t;
      }
      return cur;
    }
    const a = { id: ++this.seq, key, t, clearedAt: null, acked: false, ...info };
    this.active.set(key, a);
    this.log.unshift(a);
    if (this.log.length > this.max) this.log.length = this.max;
    return a;
  }
  clear(key, t) {
    const a = this.active.get(key);
    if (!a) return;
    a.clearedAt = t;
    this.active.delete(key);
  }
  ack(id) { for (const a of this.log) if (id === 'all' || a.id === id) a.acked = true; }
  note(text, src, t) {
    this.log.unshift({ id: ++this.seq, key: null, t, clearedAt: t, acked: true, level: 0, text, src });
    if (this.log.length > this.max) this.log.length = this.max;
  }
  snapshot(n = 120) { return this.log.slice(0, n).map((a) => ({ ...a })); }
}

class History {
  constructor(tags, cap = 3600) { this.tags = tags; this.cap = cap; this.rows = []; }
  push(t, values, extra = {}) {
    this.rows.push({ t, v: this.tags.map((k) => values[k] ?? null), ...extra });
    if (this.rows.length > this.cap) this.rows.shift();
  }
  last(n) { return this.rows.slice(-n); }
}

module.exports = { Rng, Signal, Alarms, History, clamp };
