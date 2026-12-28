'use strict';
/*
 * 개발용: 만들어진 앱을 화면 밖에서 띄워 조작하고 그림을 남긴다.
 *   electron tools/drive.js <wafer|oxidation> <시나리오.json> <출력 폴더> [가로x세로]
 * 시나리오: [{ "wait": ms } | { "js": "식" } | { "shot": "이름" } | { "until": "식", "max": ms }]
 */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'); const path = require('node:path');
const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith('drive.js')) + 1);
const [id, scenario, outDir, size = '1920x1032'] = args;
const [W, H] = size.split('x').map(Number);
app.setPath('userData', path.join(require('node:os').tmpdir(), `hmi-drive-${id}-${process.pid}`));
const steps = JSON.parse(fs.readFileSync(scenario, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (process.env.HMI_PERIOD) globalThis.__HMI_PERIOD = Number(process.env.HMI_PERIOD);
const t0 = Date.now(); const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
require('electron').dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(outDir, `${id}.csv`) });
BrowserWindow.prototype.maximize = function () {};
BrowserWindow.prototype.show = function () { this.showInactive(); };
app.on('browser-window-created', (_e, win) => {
  win.setMinimumSize(300, 300); win.setBounds({ x: -W - 200, y: 0, width: W, height: H }); win.setContentSize(W, H);
  win.webContents.setBackgroundThrottling(false);
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') log('CONSOLE', e.level, e.message, (e.sourceId || '').split('/').pop(), e.lineNumber); });
  win.webContents.once('did-finish-load', async () => {
    try {
      for (const s of steps) {
        if (s.wait) await sleep(s.wait);
        if (s.js) { const r = await win.webContents.executeJavaScript(`(async()=>{${s.js.includes('return') || s.js.includes(';') ? s.js : `return (${s.js})`}})()`); if (r !== undefined && r !== null) log('JS', typeof r === 'string' ? r : JSON.stringify(r)); }
        if (s.until) { const end = Date.now() + (s.max ?? 30000); let ok = false; while (Date.now() < end && !(ok = await win.webContents.executeJavaScript(`!!(${s.until})`))) await sleep(100); log('UNTIL', ok ? 'ok' : 'TIMEOUT', s.until.slice(0, 60)); }
        if (s.shot) { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(outDir, `${s.shot}.png`), img.toPNG()); log('SHOT', s.shot, img.getSize()); }
      }
    } catch (err) { log('FAIL', err.message); process.exitCode = 1; }
    app.exit(process.exitCode ?? 0);
  });
});
require(path.join(__dirname, '..', 'out', id, 'main.js'));
