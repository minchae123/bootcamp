'use strict';
/* 앱을 각각 설치 없이 실행되는 exe 하나로 묶는다. node tools/dist.js [wafer|oxidation|photo|etch] */
const path = require('node:path'); const builder = require('electron-builder'); const { build, APPS, present } = require('./build');
const root = path.join(__dirname, '..');
async function dist(id) {
  const a = APPS[id]; const app = await build(id);
  const files = await builder.build({
    projectDir: app, targets: builder.Platform.WINDOWS.createTarget('portable', builder.Arch.x64), publish: 'never',
    config: { appId: `kr.local.${a.name}`, productName: a.product, electronVersion: '45.0.0', npmRebuild: false, directories: { output: path.join(root, 'dist', id), buildResources: path.join(root, id) }, files: ['**/*'], electronLanguages: ['ko', 'en-US'],
      win: { icon: path.join(root, id, 'icon.png') }, portable: { artifactName: `${a.product}.exe`, splashImage: path.join(root, id, 'splash.bmp') } },
  });
  console.log('done', files.join(', '));
}
const ids = process.argv[2] ? [process.argv[2]] : present();
(async () => { for (const id of ids) await dist(id); })().catch((e) => { console.error(e.message); process.exit(1); });
