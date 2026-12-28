'use strict';
/*
 * 포토 공정 간이 모델. 193 nm 액침 노광, 빛 받은 곳이 녹는 양성 감광막.
 * 마스크 무늬는 렌즈를 지나며 부드러운 물결 모양 빛이 되고, 빛이 '녹는 기준'을 넘은 곳만 현상액에 녹는다.
 * 화면의 빛 세기 그래프와 PLC 의 선폭 계산이 이 파일을 같이 쓴다.
 */
const LAMBDA = 193, WATER = 1.44, C2 = 0.1;        // 파장(nm), 물의 굴절률, 무늬 모서리를 세우는 성분
const RECIPES = [
  { id: 'gate', name: '게이트 층', use: '트랜지스터 게이트가 될 45 nm 선을 새깁니다.', shape: '선', cd: 45, na: 1.35, thk: 100, dose: 25, focus: 0, scan: 600, c: 0.62, lim: { dose: [18, 32], focus: [-90, 90], scan: [400, 800] } },
  { id: 'metal', name: '금속 배선 층', use: '소자끼리 잇는 65 nm 배선 무늬를 새깁니다.', shape: '선', cd: 65, na: 1.2, thk: 130, dose: 28, focus: 0, scan: 560, c: 0.72, lim: { dose: [20, 36], focus: [-110, 110], scan: [400, 760] } },
  { id: 'contact', name: '콘택 층', use: '위아래 층을 잇는 자리의 90 nm 무늬를 새깁니다.', shape: '구멍', cd: 90, na: 1.0, thk: 150, dose: 32, focus: 0, scan: 500, c: 0.8, lim: { dose: [23, 41], focus: [-150, 150], scan: [360, 680] } },
];
const base = (id) => RECIPES.find((r) => r.id === id);
/* 초점이 맞는 깊이(nm)와 회전수: 막 두께는 회전수의 제곱근에 반비례 */
const dof = (r) => WATER * LAMBDA / (r.na * r.na);
const rpmOf = (r) => Math.round(2400 * (100 / r.thk) ** 2);

/* 빛 무늬의 선명도. 초점이 벗어나거나 스테이지가 떨면 흐려진다 */
function contrast(r, z = 0, vib = 2) {
  const d = (z / dof(r)) ** 2, s = 2 * (Math.PI * vib / (2 * r.cd)) ** 2; return { c1: r.c * Math.exp(-1.1 * d - s), c2: C2 * Math.exp(-4.4 * d - 4 * s) };
}
/* 무늬 위 위치 th(0 = 빛 받는 곳 가운데, π = 가려진 곳 가운데)의 빛 세기. 평균이 1 */
const intensity = (k, th) => 1 + k.c1 * Math.cos(th) + k.c2 * Math.cos(2 * th);
/* 녹는 기준: 기준 조건에서 선폭이 목표와 같아지는 값 */
const threshold = (r) => intensity(contrast(r), Math.PI / 2);

/* 선폭(nm). now: { dose, z, vib, peb(℃), conc(%), thk(nm) } */
function cdAt(r, now = {}) {
  const b = base(r.id); const { dose = b.dose, z = 0, vib = 2, peb = 95, conc = 2.38, thk = b.thk } = now; const k = contrast(b, z, vib);
  const eff = dose / b.dose * (1 + 0.035 * (peb - 95)) * (1 + 1.2 * (conc - 2.38)) * (1 - 0.003 * (thk - b.thk)); const T = threshold(b);
  let lo = 0, hi = Math.PI; if (eff * intensity(k, 0) <= T) return 2 * b.cd; if (eff * intensity(k, Math.PI) >= T) return 0;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (eff * intensity(k, m) > T) lo = m; else hi = m; } return 2 * b.cd * (1 - lo / Math.PI);
}
/* 측벽 각도: 초점이 벗어나면 벽이 눕는다 */
const wall = (r, z = 0, vib = 2) => Math.max(70, 88.8 - 14 * (z / dof(r)) ** 2 - 6 * Math.max(0, 1 - contrast(r, 0, vib).c1 / contrast(r).c1));

/* 300 mm 웨이퍼 안에 온전히 들어가는 26×33 mm 노광 필드. 지그재그로 찍는다. 좌표는 반지름 1 기준 */
const FIELD = { w: 26 / 150, h: 33 / 150 };
const FIELDS = (() => {
  const out = []; for (let j = 0; j < 9; j++) { const row = [], y = (j - 4) * 33; for (let i = 0; i < 12; i++) { const x = (i - 5.5) * 26; if (Math.hypot(Math.abs(x) + 13, Math.abs(y) + 16.5) <= 149) row.push([+(x / 150).toFixed(4), +(y / 150).toFixed(4)]); } out.push(...(j % 2 ? row.reverse() : row)); } return out;
})();

module.exports = { RECIPES, FIELDS, FIELD, base, dof, rpmOf, contrast, intensity, threshold, cdAt, wall, LAMBDA };
