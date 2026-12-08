# TODO — 目前狀態

用途：給新 session 快速接手。標記：【直接做】點名就能動手／【先討論】改架構、輸出格式或方向未定，先分析不改程式／【使用者】需使用者自己操作。維護規則見 `CLAUDE.md`「TODO 維護規則」。

## 目前狀態
- 端吸頂吐（End-Top）配管規則完整；頂吸頂吐（Top-Top）與樣式庫（`styles.html`）已加，在 PR #3（`claude/affectionate-keller-9f5af9`）等使用者 review。
- 頂吸頂吐的配管規則是依實務推出的暫定規則，未經使用者確認（`design-parameters.md` 第 9 節）。
- 下一步：使用者確認頂吸規則 → 補頂吸排放口與管支撐。冒煙測試 72 組全過。

## 待辦
1. 【使用者】Review／合併 PR #3；確認頂吸頂吐規則：吸入／吐出口前後順序、立管閥件順序與閥桿方向、`TT_FOUNDATION_GAP`（600，估計值）、集管高度算法。
2. 【先討論】頂吸頂吐排放口：吸入落管低點、吐出立管。改 `layouts.js` `buildLayoutTopTop`（可仿 `layout.js` 的 `mkDrain`）；管帽底離地 ≥ 50，不足時加高泵軸心並寫 note；驗證跑 `node tools/smoke-test.js`。
3. 【先討論】頂吸頂吐管支撐：立管與高處吸入集管目前直接由泵管口承載。需使用者給支撐方式，再改 `layouts.js` supports 與 `design-parameters.md` 第 5、9 節。
4. 【使用者】Windows 實測 `Start-PumpBridge.ps1` 的靜態檔服務與「送到 AutoCAD」（頂吸頂吐的平面圖也要試一次）。
5. 【直接做】樣式庫預覽範圍框（`plan.js` `planBox`）與 3D 頁虛線框一致：把三通外延 500 mm 納入；改完比對 `index.html?style=…` 平面圖尺寸。

## 已知問題／限制
- 頂吸頂吐：泵外形（管口中心距、泵殼厚、管口高）為估算，非廠商資料；`sucLayout='vertical'` 會被忽略並寫 note。
- 頂吸頂吐預設參數下儲槽出口高度會自動加高（note），因吸入集管比泵管口高。
- 樣式庫預覽的範圍框為簡化版，僅供預覽。
- `main.js` 約 1340 行，未再拆分（需要時先 grep `// ------` 區段標記）。

## 想法
- 樣式庫：管徑／壓力等級快速切換、自訂樣式存檔、並排比較。
- 樣式卡片加等角縮圖。
- 頂吸頂吐加「吸入／吐出口前後順序」選項。
