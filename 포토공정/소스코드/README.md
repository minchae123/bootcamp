# 포토 공정

노광기에서 감광막에 회로 무늬를 새기는 과정을 2차원 단면으로 보여 주는 Windows 프로그램입니다.
센서값은 실제 장비가 아니라 프로그램 안의 가상 PLC 가 만든 가정값이며, 1초마다 갱신됩니다.

완성된 exe 와 사용법은 한 단계 위 폴더에 있습니다.

## 실행과 빌드

Node.js 22 이상이 필요합니다. 이 폴더에서 실행하세요.

```
npm install
npm start        # 바로 실행
npm test         # 공정 모델 시험
npm run dist     # dist/photo/포토공정.exe 만들기 (Windows)
```

## 구조

| 위치 | 내용 |
|---|---|
| `photo/plc/physics.js` | 빛 세기 분포, 녹는 기준, 선폭과 측벽 계산 (화면도 같은 식을 씀) |
| `photo/plc/scanner.js` | 센서 23개, 도포부터 측정까지 8단계, 레시피 3종, 경보와 자동 정지 |
| `photo/ui/mimic.js` | 노광기와 도포·현상 유닛 단면 (캔버스) |
| `photo/ui/plots.js` | 감광막 확대 단면, 빛 세기 그래프, 선폭·겹침 지도 |
| `photo/ui/app.js` | 화면 구성, 그래프, 레시피 입력 |
| `common/plc/core.js` | 센서 신호(지연·잡음·한계), 경보, 기록 |
| `common/main/` | Electron 메인(1초 주기, CSV 저장), preload |
| `common/ui/` | 공통 CSS, 추세 그래프, 경보줄, 2차원 도면 바탕 |
| `tools/` | 빌드, exe 묶기, 아이콘, 화면 시험 |

## 데이터 흐름

가상 PLC `tick()` (1초) → IPC `plc:packet` → 화면. 화면은 받은 값만 그립니다.

실제 센서로 바꾸려면 `photo/main.js` 의 `createPlc` 가 돌려주는 객체를 `defs() / tick(now) / command(c) / history` 모양에 맞춰 바꾸면 됩니다.
