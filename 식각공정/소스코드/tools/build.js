'use strict';
/* out/<앱>/ 에 실행 가능한 앱 폴더를 만든다. node tools/build.js [wafer|oxidation] */
const esbuild = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const APPS = {
  wafer: { name: 'wafer-line', product: '웨이퍼제조공정', title: '웨이퍼 제조 공정' },
  oxidation: { name: 'oxidation-furnace', product: '산화공정', title: '산화 공정' },
  photo: { name: 'photo-scanner', product: '포토공정', title: '포토 공정' },
  etch: { name: 'etch-chamber', product: '식각공정', title: '식각 공정' },
};

/** 이 폴더에 소스가 들어 있는 앱만 */
const present = () => Object.keys(APPS).filter((id) => fs.existsSync(path.join(root, id, 'main.js')));

function fonts(out) {
  fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });
  let css = '';
  const take = (pkg, file) => {
    const dir = path.join(root, 'node_modules', '@fontsource', pkg);
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    css += src.replace(/url\(\.\/files\/([^)]+\.woff2)\) format\('woff2'\), url\([^)]+\.woff\) format\('woff'\)/g, (_m, f) => {
      const to = path.join(out, 'fonts', f);
      if (!fs.existsSync(to)) fs.copyFileSync(path.join(dir, 'files', f), to);
      return `url(./fonts/${f}) format('woff2')`;
    });
  };
  for (const w of [400, 500, 600]) take('ibm-plex-sans-kr', `${w}.css`);
  for (const w of [400, 500]) take('ibm-plex-mono', `latin-${w}.css`);
  fs.writeFileSync(path.join(out, 'fonts.css'), css);
}

async function build(id) {
  const a = APPS[id]; const out = path.join(root, 'out', id); const src = path.join(root, id);
  fs.mkdirSync(out, { recursive: true });
  await Promise.all([
    esbuild.build({ entryPoints: [path.join(src, 'main.js')], bundle: true, platform: 'node', target: 'node22', external: ['electron'], outfile: path.join(out, 'main.js') }),
    esbuild.build({ entryPoints: [path.join(root, 'common/main/preload.js')], bundle: true, platform: 'node', external: ['electron'], outfile: path.join(out, 'preload.js') }),
    esbuild.build({ entryPoints: [path.join(src, 'ui/app.js')], bundle: true, format: 'iife', target: 'chrome140', minify: true, outfile: path.join(out, 'app.js') }),
    esbuild.build({ entryPoints: [path.join(src, 'ui/app.css')], bundle: true, minify: true, outfile: path.join(out, 'app.css') }),
  ]);
  fs.copyFileSync(path.join(src, 'ui/index.html'), path.join(out, 'index.html'));
  const icon = path.join(src, 'icon.png'); if (fs.existsSync(icon)) fs.copyFileSync(icon, path.join(out, 'icon.png'));
  fonts(out);
  fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify({ name: a.name, productName: a.product, version: '1.0.0', description: a.title, main: 'main.js', author: 'Fab HMI', license: 'UNLICENSED', private: true }, null, 2));
  return out;
}
module.exports = { build, APPS, present };
if (require.main === module) {
  const ids = process.argv[2] ? [process.argv[2]] : present();
  Promise.all(ids.map(build)).then((o) => console.log('built', o.map((p) => path.basename(p)).join(', '))).catch((e) => { console.error(e.message); process.exit(1); });
}
