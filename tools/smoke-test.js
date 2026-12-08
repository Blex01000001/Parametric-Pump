// 冒煙測試：以本機 http 伺服器開啟 index.html（ES module 不支援 file://），
// 檢查 console 無錯誤，並跑 48 組參數矩陣確認 layout.warnings 全為空。
// 用法：node tools/smoke-test.js [專案根目錄，預設為本檔上一層]
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const dir = fs.existsSync(path.join(root, 'index.html')) ? root : path.dirname(root);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

const server = http.createServer((req, res) => {
  const p = path.join(dir, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!p.startsWith(dir) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/index.html`;
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(url);
  await page.waitForTimeout(3000); if (errs.length) { console.log(JSON.stringify({ errs })); process.exit(1); }
  await page.waitForFunction(() => window.__pump && window.__pump.layout, null, { timeout: 30000 });
  const out = await page.evaluate(() => {
    const P = window.__pump, warn = [];
    let cases = 0;
    for (const rating of [150, 300]) for (const sucLayout of ['horizontal', 'vertical'])
      for (const strainerType of ['T', 'Y', 'basket']) for (const disNps of [4, 6, 8, 12]) {
        Object.assign(P.params, { rating, sucLayout, strainerType, disNps, pumpSpacing: 0 });
        P.rebuild(); cases++;
        const w = P.layout.warnings;
        if (w.length) warn.push({ rating, sucLayout, strainerType, disNps, w });
      }
    return { cases, warn };
  });
  // AutoCAD 圖元檔下載：開預覽 → 下載 → 檢查格式
  await page.evaluate(() => { Object.assign(window.__pump.params, { rating: 150, sucLayout: 'horizontal', strainerType: 'T', disNps: 6, pumpSpacing: 0 }); window.__pump.rebuild(); });
  await page.evaluate(() => window.__pump.openCadPreview());
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#cadDownload')]);
  const txt = fs.readFileSync(await dl.path(), 'utf8');
  const bad = txt.split(/\r?\n/).filter((l) => l && !/^(#|S\||[LPCATD]\|PP_[A-Z]+\|)/.test(l) || /[^\x20-\x7e]/.test(l.replace(/\r/g, '')));
  if (bad.length || !/^S\|/m.test(txt)) errs.push('圖元檔格式不符：' + bad.slice(0, 3).join(' / '));
  out.cadLines = txt.split(/\r?\n/).length;
  await browser.close(); server.close();
  const res = { errs, ...out };
  console.log(JSON.stringify(res));
  process.exit(errs.length || out.warn.length || out.cases !== 48 ? 1 : 0);
})();
