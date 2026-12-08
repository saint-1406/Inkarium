// The website: the page the iPhone app holds, put on GitHub Pages, so it can be opened in Safari and
// added to the Home Screen, with no Apple ID and nothing to renew. out/web gets index.html (with what
// Safari needs to install it: the manifest, the Home Screen icon, the offline copy), dist/ as the
// iPhone app has it, the icons and web/ (manifest, web.css, web.js, sw.js). Run after `npm run build`;
// CI publishes out/web with each release (.github/workflows/release.yml).
//
//   node scripts/web-assets.mjs [out-dir]

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, 'out', 'web'));
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

for (const built of ['app.js', 'reader.js', 'styles.css', 'bergamot-worker.js']) {
  if (!fs.existsSync(path.join(ROOT, 'dist', built))) {
    console.error(`Нет dist/${built}: сначала npm run build`);
    process.exit(1);
  }
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });

// dist/translate.js (the opus-mt translator of the Windows app) stays out, as in the phone apps
const translatorCode = path.join(ROOT, 'dist', 'translate.js');
fs.cpSync(path.join(ROOT, 'dist'), path.join(OUT, 'dist'), { recursive: true, filter: (src) => path.resolve(src) !== translatorCode });
fs.copyFileSync(path.join(ROOT, 'assets', 'icon.png'), path.join(OUT, 'assets', 'icon.png'));
execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'make-icon.mjs'), '--web', path.join(OUT, 'icons')], { stdio: 'inherit' });
for (const file of ['manifest.webmanifest', 'web.css', 'web.js']) fs.copyFileSync(path.join(ROOT, 'web', file), path.join(OUT, file));
// GitHub Pages serves the files as they are (no Jekyll)
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

// index.html: the same page, told it may fill the screen, with what makes it an app on the Home Screen
const swap = (text, from, to) => {
  if (!text.includes(from)) throw new Error(`index.html: не нашлось ${from}`);
  return text.replace(from, to);
};
let page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
page = swap(page, 'content="width=device-width, initial-scale=1"', 'content="width=device-width, initial-scale=1, viewport-fit=cover"');
// the offline copy is a worker of the site's own (sw.js)
page = swap(page, 'worker-src blob:;', "worker-src 'self' blob:;");
page = swap(
  page,
  '<link rel="icon" href="assets/icon.png">',
  [
    '<link rel="icon" href="assets/icon.png">',
    '<link rel="manifest" href="manifest.webmanifest">',
    '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">',
    '<meta name="theme-color" content="#131314">',
    '<meta name="mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-title" content="Inkarium">',
    '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
  ].join('\n  '),
);
page = swap(page, '<link rel="stylesheet" href="dist/styles.css">', '<link rel="stylesheet" href="dist/styles.css">\n  <link rel="stylesheet" href="web.css">');
page = swap(page, '<script src="dist/app.js"></script>', '<script src="dist/app.js"></script>\n  <script src="web.js"></script>');
fs.writeFileSync(path.join(OUT, 'index.html'), page);

// The offline copy keeps every file but the .woff fallbacks (every Safari since iOS 10 reads .woff2)
const files = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? files(full) : [path.relative(OUT, full).split(path.sep).join('/')];
  });
const kept = ['./', ...files(OUT).filter((file) => !file.endsWith('.woff') && !file.startsWith('.') && file !== 'index.html')];
// the cache is named by the version and what the files hold: a site published again with the same
// version but other files still reaches every phone
const hash = crypto.createHash('sha256');
for (const file of kept) hash.update(file === './' ? page : fs.readFileSync(path.join(OUT, file)));
const worker = fs
  .readFileSync(path.join(ROOT, 'web', 'sw.js'), 'utf8')
  .replace('__VERSION__', `${version}-${hash.digest('hex').slice(0, 10)}`)
  .replace('__FILES__', JSON.stringify(kept, null, 2));
fs.writeFileSync(path.join(OUT, 'sw.js'), worker);

const size = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
console.log(`сайт ${version} в ${OUT} — ${(size(OUT) / 1024 / 1024).toFixed(1)} МБ, в офлайн-копии ${kept.length} файлов`);
