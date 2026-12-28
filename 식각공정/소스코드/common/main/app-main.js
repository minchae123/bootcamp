'use strict';
/* 두 프로그램이 함께 쓰는 Electron 메인. 가상 PLC 를 돌리고 1초마다 센서 패킷을 화면으로 보낸다. */
const { app, BrowserWindow, Menu, ipcMain, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

const PERIOD = globalThis.__HMI_PERIOD ?? 1000;   // 개발 도구(tools/drive.js)만 바꾼다

module.exports = function startApp({ appId, title, background, gpu, createPlc, csvName, csvExtra }) {
  if (gpu) app.commandLine.appendSwitch('force_high_performance_gpu');
  app.setAppUserModelId(appId);
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }

  let win = null, plc = null, last = null, timer = null;

  function loop(next) {
    timer = setTimeout(() => {
      const now = Date.now();
      try {
        last = plc.tick(now);
        if (win && !win.isDestroyed()) win.webContents.send('plc:packet', last);
      } catch (err) { console.error('[plc]', err); }
      // 밀린 만큼 다음 간격을 줄여 1초 주기를 지킨다(절전 뒤에는 새로 맞춘다)
      const due = next + PERIOD;
      loop(due < now - PERIOD * 3 ? now + PERIOD : due);
    }, Math.max(5, next - Date.now()));
  }

  function createWindow() {
    win = new BrowserWindow({
      width: 1600, height: 900, minWidth: 1180, minHeight: 700, show: false, title, backgroundColor: background,
      icon: path.join(__dirname, 'icon.png'),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
    });
    win.once('ready-to-show', () => { win.maximize(); win.show(); });
    win.webContents.on('before-input-event', (e, k) => {
      if (k.type === 'keyDown' && k.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit' && !win.isDestroyed()) win.reload(); });
    win.on('closed', () => { win = null; });
    win.loadFile(path.join(__dirname, 'index.html'));
  }

  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
  const cell = (s) => (/[",\n]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : String(s));

  function csv() {
    const defs = plc.defs();
    const list = defs.sensors ?? [...defs.stations.flatMap((s) => s.sensors.map((x) => ({ ...x, name: `${s.name} ${x.name}` }))), ...defs.env];
    const byTag = new Map(list.map((s) => [s.tag, s]));
    const head = ['시각', ...(csvExtra ? [csvExtra.label] : []), ...plc.history.tags.map((t) => `${t} ${byTag.get(t).name} (${byTag.get(t).unit})`)];
    const rows = plc.history.rows.map((r) => [stamp(r.t), ...(csvExtra ? [r[csvExtra.key] ?? ''] : []), ...r.v.map((v) => (v === null ? '' : v))]);
    return '\ufeff' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  ipcMain.handle('plc:hello', () => ({ defs: plc.defs(), history: { tags: plc.history.tags, rows: plc.history.last(1800) }, packet: last }));
  ipcMain.handle('plc:cmd', (_e, c) => plc.command(c));
  ipcMain.handle('file:csv', async () => {
    const d = new Date();
    const name = `${csvName}_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.csv`;
    const r = await dialog.showSaveDialog(win, { title: '센서 기록 저장', defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    try { await fs.writeFile(r.filePath, csv(), 'utf8'); return { ok: true, path: r.filePath, rows: plc.history.rows.length }; } catch (err) { return { ok: false, msg: `저장하지 못했습니다. ${err.message}` }; }
  });

  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => { clearTimeout(timer); app.quit(); });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    plc = createPlc();
    last = plc.tick(Date.now());
    createWindow();
    loop(Date.now() + PERIOD);
  });

  return { csv: () => csv() };
};
