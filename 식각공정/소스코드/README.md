# 식각 공정

플라즈마 식각 챔버에서 막을 깎아 무늬를 새기는 과정을 2차원 단면으로 보여 주는 Windows 프로그램입니다.
센서값은 실제 장비가 아니라 프로그램 안의 가상 PLC 가 만든 가정값이며, 1초마다 갱신됩니다.

완성된 exe 와 사용법은 한 단계 위 폴더에 있습니다.

## 실행과 빌드

Node.js 22 이상이 필요합니다. 이 폴더에서 실행하세요.

```
npm install
npm start        # 바로 실행
npm test         # 공정 모델 시험
npm run dist     # dist/etch/식각공정.exe 만들기 (Windows)
```

## 구조

| 위치 | 내용 |
|---|---|
| `etch/plc/physics.js` | 플라즈마 밀도, 이온 에너지, 식각 속도, 선택비 계산 |
| `etch/plc/chamber.js` | 센서 23개, 반입부터 측정까지 8단계, 레시피 3종, 종점 검출, 경보와 자동 정지 |
| `etch/ui/mimic.js` | 식각 챔버 단면과 무늬 확대 그림 (캔버스) |
| `etch/ui/plots.js` | 깊이 곡선, 종점 신호, 웨이퍼 지도 |
| `etch/ui/app.js` | 화면 구성, 그래프, 레시피 입력 |
| `common/plc/core.js` | 센서 신호(지연·잡음·한계), 경보, 기록 |
| `common/main/` | Electron 메인(1초 주기, CSV 저장), preload |
| `common/ui/` | 공통 CSS, 추세 그래프, 경보줄, 2차원 도면 바탕 |
| `tools/` | 빌드, exe 묶기, 아이콘, 화면 시험 |

## 데이터 흐름

가상 PLC `tick()` (1초) → IPC `plc:packet` → 화면. 화면은 받은 값만 그립니다.

실제 센서로 바꾸려면 `etch/main.js` 의 `createPlc` 가 돌려주는 객체를 `defs() / tick(now) / command(c) / history` 모양에 맞춰 바꾸면 됩니다.
