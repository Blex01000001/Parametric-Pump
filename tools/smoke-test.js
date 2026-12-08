// 冒煙測試：以本機 http 伺服器開啟 index.html（ES module 不支援 file://），
// 檢查 console 無錯誤，並跑 72 組參數矩陣（端吸 48 + 頂吸 24）確認 layout.warnings 全為空。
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
    for (const pumpType of ['end-top', 'top-top'])
      for (const rating of [150, 300]) for (const sucLayout of pumpType === 'top-top' ? ['horizontal'] : ['horizontal', 'vertical'])
        for (const strainerType of ['T', 'Y', 'basket']) for (const disNps of [4, 6, 8, 12]) {
          Object.assign(P.params, { pumpType, rating, sucLayout, strainerType, disNps, pumpSpacing: 0 });
          P.rebuild(); cases++;
          const w = P.layout.warnings;
          if (w.length) warn.push({ pumpType, rating, sucLayout, strainerType, disNps, w });
        }
    return { cases, warn };
  });
  // AutoCAD 圖元檔下載：開預覽 → 下載 → 檢查格式
  await page.evaluate(() => { Object.assign(window.__pump.params, { pumpType: 'end-top', rating: 150, sucLayout: 'horizontal', strainerType: 'T', disNps: 6, pumpSpacing: 0 }); window.__pump.rebuild(); });
  await page.evaluate(() => window.__pump.openCadPreview());
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#cadDownload')]);
  const txt = fs.readFileSync(await dl.path(), 'utf8');
  const bad = txt.split(/\r?\n/).filter((l) => l && !/^(#|S\||[LPCATD]\|PP_[A-Z]+\|)/.test(l) || /[^\x20-\x7e]/.test(l.replace(/\r/g, '')));
  if (bad.length || !/^S\|/m.test(txt)) errs.push('圖元檔格式不符：' + bad.slice(0, 3).join(' / '));
  out.cadLines = txt.split(/\r?\n/).length;
  // 樣式庫頁面：無錯誤、每個樣式都有俯視圖、無警告；帶 ?style= 進 3D 頁要套用參數
  const gp = await browser.newPage();
  gp.on('pageerror', (e) => errs.push('styles.html: ' + String(e)));
  gp.on('console', (m) => { if (m.type() === 'error') errs.push('styles.html: ' + m.text()); });
  await gp.goto(url.replace('index.html', 'styles.html'));
  await gp.waitForSelector('.card svg', { timeout: 30000 });
  out.gallery = await gp.evaluate(() => ({ cards: document.querySelectorAll('.card').length, svgs: document.querySelectorAll('.card svg').length, bad: window.__styles.items.filter((i) => i.layout.warnings.length).map((i) => i.s.id) }));
  await gp.click('[data-s="Y"]');
  out.galleryY = await gp.evaluate(() => document.querySelectorAll('.card').length);
  if (out.galleryY !== 3) errs.push('樣式庫過濾器篩選異常：Y 型應 3 張，實得 ' + out.galleryY);
  await gp.click('[data-s="all"]');
  if (out.gallery.bad.length || !out.gallery.cards || out.gallery.cards !== out.gallery.svgs) errs.push('樣式庫預覽不完整：' + JSON.stringify(out.gallery));
  const sp = await browser.newPage();
  sp.on('pageerror', (e) => errs.push('style param: ' + String(e)));
  await sp.goto(url + '?style=tt-Y');
  await sp.waitForFunction(() => window.__pump && window.__pump.layout, null, { timeout: 30000 });
  out.styleParam = await sp.evaluate(() => ({ pumpType: window.__pump.params.pumpType, strainerType: window.__pump.params.strainerType }));
  if (out.styleParam.pumpType !== 'top-top' || out.styleParam.strainerType !== 'Y') errs.push('?style= 未套用：' + JSON.stringify(out.styleParam));
  await browser.close(); server.close();
  const res = { errs, ...out };
  console.log(JSON.stringify(res));
  process.exit(errs.length || out.warn.length || out.cases !== 72 ? 1 : 0);
})();
