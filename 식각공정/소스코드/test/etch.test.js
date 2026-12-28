'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Chamber, RECIPES, FAULTS, nominal } = require('../etch/plc/chamber');

const run = (f, sec, each) => { let p; let t = f.now; for (let i = 0; i < sec; i++) { t += 1000; p = f.tick(t); if (each && each(p, i) === 'stop') break; } return p; };
const one = (opt = {}, before) => { const f = new Chamber({ seed: 3, autostart: false, ...opt }); f.command({ type: 'auto', on: false }); before?.(f); f.command({ type: 'start' }); return f; };

test('기준 조건의 식각 속도가 레시피 값과 같다', () => { for (const r of RECIPES) assert.ok(Math.abs(nominal(r).rate - r.rate) / r.rate < 0.001, `${r.id} ${nominal(r).rate}`); });

for (const r of RECIPES) {
  test(`${r.name}: 경보 없이 끝나고 목표 깊이까지 뚫린다`, () => {
    const f = one({}, (x) => assert.ok(x.command({ type: 'recipe', id: r.id }).ok)); const bad = [];
    const p = run(f, 900, (q) => {
      for (const [k, v] of Object.entries(q.v)) assert.ok(Number.isFinite(v), `${k}=${v}`);
      for (const [k, v] of Object.entries(q.lv)) if (v > 0) bad.push(`${q.steps[q.step].name}@${q.stepSec} ${k}=${q.v[k]} [${q.lim[k]}]`);
      assert.notEqual(q.state, 'HOLD', q.trip); return q.state === 'READY' ? 'stop' : null;
    });
    assert.equal(p.done.length, 1); const d = p.done[0];
    assert.ok(d.ok, JSON.stringify(d)); assert.ok(d.depth >= r.target && d.depth < r.target * 1.06, `깊이 ${d.depth}`); assert.ok(d.ep > 5, `종점 ${d.ep}`);
    assert.ok(bad.length <= 2, bad.slice(0, 10).join('\n'));
  });
}

test('종점은 OES 신호가 떨어질 때 잡힌다', () => {
  const f = one(); let peak = 0, at = null;
  run(f, 900, (q) => { if (q.steps[q.step].id === 'main') peak = Math.max(peak, q.v['AT-501']); if (q.ep && at === null) at = q.v['AT-501']; return q.state === 'READY' ? 'stop' : null; });
  assert.ok(peak > 550 && at < peak * 0.7, `peak ${peak} at ${at}`);
});

test('배속이 달라도 결과가 같다', () => {
  const out = [1, 2, 5, 10].map((v) => run(one({ seed: 4 }, (f) => f.command({ type: 'speed', value: v })), 900, (q) => (q.state === 'READY' ? 'stop' : null)).done[0]);
  assert.ok(Math.max(...out.map((d) => d.depth)) - Math.min(...out.map((d) => d.depth)) < 2, JSON.stringify(out.map((d) => d.depth)));
  assert.ok(Math.max(...out.map((d) => d.ep)) - Math.min(...out.map((d) => d.ep)) < 2);
});

test('물리 관계: 바이어스를 올리면 빨라지고, 압력을 올리면 벽이 눕는다', () => {
  const r = RECIPES[0]; const a = nominal(r), b = nominal({ ...r, bias: 2300 }), c = nominal({ ...r, press: 65 });
  assert.ok(b.rate > a.rate * 1.05 && b.selM < a.selM); assert.ok(c.swa < a.swa - 0.5);
});

test('이상 시험 4가지: 경보 → 자동 정지 → 해제·리셋 뒤 이어서 끝난다', () => {
  for (const fault of FAULTS) {
    const f = one({ seed: 8 }); run(f, 200, (q) => (q.steps[q.step].id === 'main' && q.stepSec > 12 ? 'stop' : null));
    f.command({ type: 'fault', id: fault.id, on: true });
    let p = run(f, 90, (q) => (q.state === 'HOLD' ? 'stop' : null)); assert.equal(p.state, 'HOLD', `${fault.name} 정지 안 됨`); assert.ok(p.alarms.some((a) => a.level === 2));
    const deep = p.mid; p = run(f, 10); assert.ok(p.v['JT-101'] < 20 && Math.abs(p.mid - deep) < 0.5, '정지 중에는 파이지 않는다');
    assert.equal(f.command({ type: 'reset' }).ok, false); f.command({ type: 'fault', id: fault.id, on: false }); run(f, 15); assert.ok(f.command({ type: 'reset' }).ok);
    p = run(f, 400, (q) => { assert.notEqual(q.state, 'HOLD', `${fault.name} 재개 뒤 다시 섬: ${q.trip}`); return q.state === 'READY' ? 'stop' : null; });
    assert.equal(p.done.length, 1, fault.name); assert.ok(p.done[0].depth >= 500, `${fault.name} ${p.done[0].depth}`);
  }
});

test('He 가 새면 웨이퍼가 뜨거워지고 마스크가 더 닳는다', () => {
  const at = (on) => { const f = one({ seed: 9 }); f.quiet = true; if (on) f.command({ type: 'fault', id: 'he', on: true }); let t = 0; const p = run(f, 400, (q) => { t = Math.max(t, q.v['TT-402']); return q.steps[q.step].id === 'purge' ? 'stop' : null; }); return { t, m: p.maskLeft }; };
  const a = at(false), b = at(true); assert.ok(b.t > a.t + 40 && b.m < a.m - 20, JSON.stringify([a, b]));
});

test('레시피 값은 범위로 잘리고, 마스크가 모자란 조건은 거절한다', () => {
  const f = new Chamber({ seed: 5, autostart: false }); assert.ok(f.command({ type: 'recipe', id: 'oxide', press: 999 }).clamped); assert.equal(f.next.press, 70);
  assert.equal(f.command({ type: 'recipe', id: 'nitride', target: 9999 }).ok, false, '질화막 350 nm 는 마스크 120 nm 로 부족');
  assert.equal(f.command({ type: 'recipe', id: 'x' }).ok, false); assert.equal(f.command({ type: 'speed', value: 3 }).ok, false); assert.equal(f.command({ type: 'recipe', id: 'oxide', bias: 'a' }).ok, false);
});

test('이어서 시작하면 웨이퍼 번호가 올라가고 여러 장이 모두 합격한다', () => {
  const f = new Chamber({ seed: 6 }); f.command({ type: 'speed', value: 10 }); const p = run(f, 600, (q) => assert.notEqual(q.state, 'HOLD', q.trip));
  assert.ok(p.runs >= 27, `runs ${p.runs}`); assert.equal(p.good, p.runs); assert.ok(f.lotNo >= 2, '25장이 끝나면 다음 로트');
});

for (const speed of [1, 2, 5, 10]) test(`${speed}배속에서도 이상 4가지가 모두 다음 장 안에 자동 정지로 이어진다`, () => {
  for (const r of RECIPES) for (const fault of FAULTS) { const f = new Chamber({ seed: 5, autostart: false }); f.command({ type: 'recipe', id: r.id }); f.command({ type: 'start' }); f.command({ type: 'speed', value: speed }); run(f, 3); f.command({ type: 'fault', id: fault.id, on: true }); const p = run(f, Math.ceil(200 / speed), (q) => (q.state === 'HOLD' ? 'stop' : null)); assert.equal(p.state, 'HOLD', `${r.id} ${fault.name}`); assert.equal(p.runs, 0, `${r.id} ${fault.name}: 불량이 그대로 끝남`); }
});
