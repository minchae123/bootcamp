# SemiSim 웹 공정 대시보드

Finalv1.exe의 웨이퍼 제조~패키징 **8대 공정**을 웹 관제 대시보드로 재구성했습니다. 사용자 제공 Godot 실행 파일의 PCK 데이터를 검사하고, 원본 내장 공정 미리보기 WebP와 해설 JSON을 추출하여 사용합니다. Windows 실행 파일 자체를 실행하거나 동일 물리 엔진을 이식한 것은 아닙니다.

## 로컬 실행
```bash
cd /Users/alsco/Documents/GitHub/bootcamp/semisim-web
npm run dev
```
브라우저에서 http://localhost:3000/dashboard 접속. 다른 포트는 `PORT=3187 npm run dev`처럼 설정. Node.js 20.11 이상, 외부 npm 의존성 없음. npm install 불필요.

## Vercel 배포
기존 bootcamp 저장소에서 새 Vercel 프로젝트로 Import하고 Root Directory를 `semisim-web`으로 선택합니다. Framework Preset은 Other, Build Command는 `npm run build`, Output Directory는 `dist`입니다. `vercel.json`에서 /dashboard 및 하위 경로의 SPA 라우팅을 구성했습니다. 원본 EXE는 배포에 포함되지 않습니다. 실제 원격 배포는 아직 수행하지 않았습니다.

## 기능
- 공장 전체: 8개 공정 카드(원본 EXE 이미지), 진행 로트, 누적 양품률, 실시간 경보.
- 공정 상세: 26대 대표 가상 설비, 41채널 센서, 16비트 RAW 및 공학단위, 1초 갱신 그래프, 조건 변경 및 가상 이상치 주입; 3개 난이도의 내장 해설.
- 로트 추적: 25장 단위의 건식/습식 투입, 순차 공정 이동, 공정 이상 발생 시 양품 감소, 완료 이력 및 CSV.
- 설비 예지보전: 교체 주기별 열화 샘플로 OLS 회귀 및 t 판정, 잔여 운전시간, 가상 교체 기록. 1초당 0.25 가상 운전시간 × 배속.
- 브라우저 DB: IndexedDB에 최근 1,800개 배치와 설정/로트/정비 이력 저장, 각 배치 저장 후 DB 재조회. 같은 브라우저·주소에서 새로고침해도 유지. 서버 공유 DB가 아니며 탭이 닫힌 동안 생성되지 않습니다. 동시 탭 사용은 피하세요.
- 레시피/측정값 간의 교육용 상관 모델은 일부 센서 입력이 최종 품질 지표에 영향을 주도록 구성했습니다. 실제 제조사 규격, 장비 물리식 또는 제어 기준이 아님.

## 검증
```bash
npm test
npm run build
```
단위 테스트: 8공정/센서/RAW, 로트 이동·이상 기록·품질, 회귀·교체 주기, 조건-품질 연동. Chrome에서 실제 대시보드 로딩, 로트 투입, 공정 상세 및 원시값, 이상 주입·해제, 예지보전 화면 확인.

## 구성
- index.html, style.css, app.js: 웹 화면 및 조작
- model.js: 가상 PLC/로트/회귀 모델
- db.js: IndexedDB
- assets/, guides/: 원본 EXE에서 추출한 8대 공정 이미지 및 자료
- extract_assets.py: PCK 자산 추출 도구
- dist/: 정적 배포 산출물 (npm run build로 재생성)
