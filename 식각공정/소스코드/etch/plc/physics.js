'use strict';
/*
 * 건식 식각(플라즈마) 간이 모델.
 * 식각 속도는 '이온이 때리는 힘'과 '반응 가스가 닿는 양' 가운데 모자란 쪽이 정한다.
 * 모든 비율은 레시피의 기준 조건에서 1 이 되도록 나누어 쓴다.
 */
const RECIPES = [
  {
    id: 'oxide', name: '산화막 콘택 식각', film: 'SiO₂', under: 'Si', mask: '감광막', use: '트랜지스터에 닿는 접촉 구멍을 뚫습니다.',
    gas: { cf4: 60, hbr: 0, o2: 8, ar: 200 }, etchant: 'cf4', src: 1200, bias: 1800, press: 40, escT: 20, target: 500, rate: 420, selM: 5, selU: 12, maskThk: 400, cd: 90, line: 'CO 483 nm',
    lim: { bias: [1200, 2400], press: [20, 70], target: [200, 900] },
  },
  {
    id: 'poly', name: '폴리실리콘 게이트 식각', film: 'Poly-Si', under: 'SiO₂', mask: '하드마스크', use: '트랜지스터 게이트 선을 세웁니다.',
    gas: { cf4: 0, hbr: 160, o2: 4, ar: 40 }, etchant: 'hbr', src: 700, bias: 150, press: 15, escT: 60, target: 150, rate: 180, selM: 6, selU: 60, maskThk: 80, cd: 45, line: 'SiBr 505 nm',
    lim: { bias: [90, 220], press: [8, 30], target: [80, 250] },
  },
  {
    id: 'nitride', name: '질화막 하드마스크 식각', film: 'Si₃N₄', under: 'SiO₂', mask: '감광막', use: '다음 식각에 쓸 단단한 가림막을 만듭니다.',
    gas: { cf4: 70, hbr: 0, o2: 20, ar: 100 }, etchant: 'cf4', src: 900, bias: 500, press: 30, escT: 40, target: 120, rate: 200, selM: 3.5, selU: 6, maskThk: 120, cd: 60, line: 'CN 387 nm',
    lim: { bias: [320, 700], press: [15, 50], target: [60, 350] },
  },
];
const base = (id) => RECIPES.find((r) => r.id === id);

const HE0 = 15;                                  // He 후면 압력 기준(Torr)
/* 플라즈마가 웨이퍼를 데우는 정도(℃). He 가 줄면 열이 척으로 빠지지 못한다 */
const heating = (src, bias, he) => (0.008 * src + 0.02 * bias) * (HE0 / Math.max(2.5, he));

/* now: { src, bias, press, etchant(sccm), wafT } → 비율들 */
function plasma(r, now) {
  const b = base(r.id);
  const s = Math.max(0, now.src) / b.src, v = Math.max(0, now.bias) / b.bias, p = Math.max(0.05, now.press / b.press), f = Math.max(0, now.etchant) / b.gas[b.etchant];
  if (s < 0.05) return { ne: 0, energy: 0, rate: 0, selM: b.selM, selU: b.selU, swa: 90, edge: 0 };
  const ne = s ** 0.8 * p ** 0.15;                                   // 플라즈마 밀도
  const energy = v / ne;                                             // 이온 에너지
  const ion = Math.sqrt(ne * v), neutral = f ** 0.7 * p ** 0.5 * s ** 0.3;
  const T0 = b.escT + heating(b.src, b.bias, HE0); const dT = now.wafT - T0;
  const k = ion > 0.01 && neutral > 0.01 ? 2 / (1 / ion + 1 / neutral) : 0;
  return {
    ne, energy, rate: b.rate * k * (1 + 0.002 * dT),
    selM: b.selM * Math.max(0.2, energy) ** -0.35 * Math.exp(-Math.max(-20, dT) / 90),
    selU: b.selU * Math.max(0.2, energy) ** -0.45,
    // 압력이 높으면 이온이 흩어지고, 에너지가 낮으면 벽이 눕는다
    swa: Math.max(74, 88.6 - 1.5 * Math.max(0, p - 1) - 3.2 * Math.max(0, 1 - energy) - 0.02 * Math.max(0, dT)),
    // 가장자리가 가운데보다 빠르거나 느린 정도
    edge: 0.022 + 0.05 * (1 - p) + 0.03 * (s - 1),
  };
}
/* 반지름 u(0~1) 위치의 속도 비율 */
const radial = (edge, u) => 1 + edge * (0.5 - u * u);

module.exports = { RECIPES, base, plasma, heating, radial, HE0 };
