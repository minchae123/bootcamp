'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Scanner, RECIPES, FAULTS, FIELDS, nominal } = require('../photo/plc/scanner');
const { cdAt, dof, contrast } = require('../photo/plc/physics');

const run = (f, sec, each) => { let p; let t = f.now; for (let i = 0; i < sec; i++) { t += 1000; p = f.tick(t); if (each && each(p, i) === 'stop') break; } return p; };
const one = (opt = {}, before) => { const f = new Scanner({ seed: 3, autostart: false, ...opt }); f.command({ type: 'auto', on: false }); before?.(f); f.command({ type: 'start' }); return f; };
const finish = (f) => run(f, 900, (q) => { assert.notEqual(q.state, 'HOLD', q.trip); return q.state === 'READY' ? 'stop' : null; });

test('노광 필드가 웨이퍼 안에 들고 겹치지 않는다', () => { assert.ok(FIELDS.length >= 56 && FIELDS.length <= 80); assert.equal(new Set(FIELDS.map(String)).size, FIELDS.length); for (const [x, y] of FIELDS) assert.ok(Math.hypot(x, y) < 1); });
test('기준 조건의 선폭이 목표와 같다', () => { for (const r of RECIPES) assert.ok(Math.abs(nominal(r).cd - r.cd) < 0.05, `${r.id} ${nominal(r).cd}`); });
test('물리 관계: 노광량·베이크 온도를 올리면 가늘어지고, 초점이 벗어나면 무늬가 흐려진다', () => {
  for (const r of RECIPES) { assert.ok(cdAt(r, { dose: r.dose * 1.1 }) < r.cd - 3 && cdAt(r, { dose: r.dose * 0.9 }) > r.cd + 3, r.id); assert.ok(cdAt(r, { peb: 97 }) < r.cd - 2); assert.ok(contrast(r, 80).c1 < contrast(r).c1 && cdAt(r, { z: 80 }) < r.cd - 0.5); assert.ok(Math.abs(cdAt(r, { z: 80 }) - cdAt(r, { z: -80 })) < 1e-6); }
  assert.ok(dof(RECIPES[0]) < dof(RECIPES[2]), '렌즈 구경이 크면 초점이 맞는 깊이가 얕다');
});

for (const r of RECIPES) test(`${r.name}: 경보 없이 끝나고 선폭이 목표에 맞는다`, () => {
  const f = one({}, (x) => assert.ok(x.command({ type: 'recipe', id: r.id }).ok)); const bad = [], seen = new Set();
  const p = run(f, 900, (q) => { seen.add(q.steps[q.step].id); for (const [k, v] of Object.entries(q.v)) assert.ok(Number.isFinite(v), `${k}=${v}`); for (const [k, v] of Object.entries(q.lv)) if (v > 0) bad.push(`${q.steps[q.step].name}@${q.stepSec} ${k}=${q.v[k]} [${q.lim[k]}]`); assert.notEqual(q.state, 'HOLD', q.trip); return q.state === 'READY' ? 'stop' : null; });
  const d = p.done[0]; assert.equal(seen.size, 8); assert.ok(d.ok, JSON.stringify(d)); assert.ok(Math.abs(d.cd - r.cd) < r.cd * 0.03, `선폭 ${d.cd}`); assert.ok(d.cdu > 0.3 && d.cdu < r.cd * 0.08, `3σ ${d.cdu}`); assert.ok(d.ovl > 0.5 && d.ovl < 4); assert.ok(bad.length <= 1, bad.slice(0, 8).join('\n'));
});

test('도포 두께는 회전수로 정해지고, 현상하면 빛 받은 곳만 사라진다', () => { const f = one(); let thk = 0, left0 = 0; const p = run(f, 900, (q) => { const id = q.steps[q.step].id; if (id === 'move') thk = q.thk; if (id === 'dev') left0 = Math.max(left0, q.left); return id === 'meas' ? 'stop' : null; }); assert.ok(Math.abs(thk - 100) < 2, `두께 ${thk}`); assert.ok(left0 > 95); assert.equal(p.left, 0); assert.equal(p.rec.length, FIELDS.length); });

test('노광량을 바꾸면 결과 선폭이 이론대로 따라간다', () => {
  for (const [dose, focus] of [[27, 0], [23.5, 0], [25, 60]]) { const f = one({ seed: 5 }, (x) => x.command({ type: 'recipe', id: 'gate', dose, focus })); const d = finish(f).done[0]; const want = nominal({ ...RECIPES[0], dose, focus }).cd; assert.ok(Math.abs(d.cd - want) < 1, `${dose}/${focus}: ${d.cd} vs ${want}`); }
  const far = finish(one({ seed: 6 }, (x) => x.command({ type: 'recipe', id: 'gate', dose: 19 }))).done[0]; assert.equal(far.ok, false); assert.equal(far.why, '선폭');
});

test('배속이 달라도 결과가 같다', () => { const out = [1, 2, 5, 10].map((v) => finish(one({ seed: 4 }, (f) => f.command({ type: 'speed', value: v }))).done[0].cd); assert.ok(Math.max(...out) - Math.min(...out) < 0.8, JSON.stringify(out)); });

test('이상 시험 4가지: 경보 → 자동 정지 → 해제·리셋 뒤 이어서 끝난다', () => {
  for (const fault of FAULTS) {
    const f = one({ seed: 8 }); const at = fault.id === 'plate' ? 'soft' : 'expose'; run(f, 300, (q) => (q.steps[q.step].id === at && (at === 'soft' || q.shot > 14) ? 'stop' : null)); f.command({ type: 'fault', id: fault.id, on: true });
    let p = run(f, 60, (q) => (q.state === 'HOLD' ? 'stop' : null)); assert.equal(p.state, 'HOLD', `${fault.name} 정지 안 됨`); assert.ok(p.alarms.some((a) => a.level === 2)); const shot = p.shot; p = run(f, 10); assert.equal(p.shot, shot, '정지 중에는 찍지 않는다'); assert.ok(p.v['JT-101'] < 0.2);
    assert.equal(f.command({ type: 'reset' }).ok, false); f.command({ type: 'fault', id: fault.id, on: false }); run(f, 15); assert.ok(f.command({ type: 'reset' }).ok); p = run(f, 400, (q) => { assert.notEqual(q.state, 'HOLD', `${fault.name} 재개 뒤 다시 섬: ${q.trip}`); return q.state === 'READY' ? 'stop' : null; }); assert.equal(p.done.length, 1, fault.name);
  }
});

test('레이저가 약했던 필드만 선폭 지도에서 굵게 나온다', () => {
  const f = one({ seed: 9 }); run(f, 300, (q) => (q.shot > 20 ? 'stop' : null)); f.command({ type: 'fault', id: 'laser', on: true }); run(f, 60, (q) => (q.state === 'HOLD' ? 'stop' : null)); const n = Math.floor(f.shot); f.command({ type: 'fault', id: 'laser', on: false }); run(f, 12); f.command({ type: 'reset' }); let r; run(f, 400, (q) => { r = q.result ?? r; return q.state === 'READY' ? 'stop' : null; });
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length; assert.ok(n > 24, `${n}`); assert.ok(mean(r.cd.slice(23, n)) > mean(r.cd.slice(0, 20)) + 3 && Math.abs(mean(r.cd.slice(n + 2)) - 45) < 1.5, JSON.stringify(r.cd)); assert.equal(r.ok, false); assert.equal(r.why, '일부 필드 선폭');
});

test('레시피 값은 범위로 잘리고 잘못된 명령은 거절한다', () => { const f = new Scanner({ seed: 5, autostart: false }); assert.ok(f.command({ type: 'recipe', id: 'gate', dose: 999 }).clamped); assert.equal(f.next.dose, 32); for (const c of [{ type: 'recipe', id: 'x' }, { type: 'speed', value: 3 }, { type: 'recipe', id: 'gate', dose: 'a' }, { type: 'reset' }, { type: 'abort' }, { type: '?' }]) assert.equal(f.command(c).ok, false, JSON.stringify(c)); });
test('이어서 시작하면 웨이퍼 번호가 올라가고 모두 합격한다', () => { const f = new Scanner({ seed: 6 }); f.command({ type: 'speed', value: 10 }); const p = run(f, 600, (q) => assert.notEqual(q.state, 'HOLD', q.trip)); assert.ok(p.runs >= 27, `runs ${p.runs}`); assert.equal(p.good, p.runs); assert.ok(f.lotNo >= 2); });

for (const speed of [1, 2, 5, 10]) test(`${speed}배속에서도 이상 4가지가 모두 다음 장 안에 자동 정지로 이어진다`, () => {
  for (const r of RECIPES) for (const fault of FAULTS) { const f = new Scanner({ seed: 5, autostart: false }); f.command({ type: 'recipe', id: r.id }); f.command({ type: 'start' }); f.command({ type: 'speed', value: speed }); run(f, 3); f.command({ type: 'fault', id: fault.id, on: true }); const p = run(f, Math.ceil(200 / speed), (q) => (q.state === 'HOLD' ? 'stop' : null)); assert.equal(p.state, 'HOLD', `${r.id} ${fault.name}`); assert.equal(p.runs, 0, `${r.id} ${fault.name}: 불량이 그대로 끝남`); }
});
