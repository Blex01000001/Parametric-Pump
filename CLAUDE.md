# CLAUDE.md — 泵浦配管模型（Pump Piping Model）

兩台並聯的臥式端吸頂吐泵（End-suction / Top-discharge，P-101A/B）＋儲槽的**參數化 3D 配管模型**。
改參數（壓力等級、管徑、過濾器型式、吸入配置…）→ 依配管規則自動排管 → 顯示 3D 實體／單線圖、MTO、最小佔用空間，並可把平面單線圖送進 AutoCAD。

使用者熟悉 ASME 管件標準與配管實務。**用繁體中文溝通**，配管術語可以直接用（BOP、PI、5D、LR 彎頭、偏心異徑管頂平…），不用解釋。

開始工作前先讀 `docs/TODO.md` 的「目前狀態」；使用者點名待辦時再讀該項。

**所有參數、常數、推導公式都整理在 [`design-parameters.md`](design-parameters.md)**（repo 根目錄）。查數值看那份；改了程式裡的常數或公式，同一次修改要更新那份文件。

---

## 1. 檔案地圖（依任務只讀相關檔案；表上沒有的通常不用動，新增／搬移檔案時同步更新）

| 路徑 | 用途／什麼任務才讀 | 行數 |
|---|---|---|
| `docs/TODO.md` | 目前狀態與待辦；每次 commit 同步更新 | ~35 |
| `docs/notes.md` | AutoCAD 匯出、RouteBuilder 要點；只在動這兩塊時讀 | ~20 |
| `design-parameters.md` | 所有參數／常數／公式；查數值或改規則時讀對應章節 | 200 |
| `js/pipeSpec.js` | 尺寸表與 `spec`/`elbowR`/`fiveD`/`npsLabel`、過濾器表；改尺寸時 | 150 |
| `js/route.js` | `PipeLine`、`RouteBuilder`（烏龜排管）；加新構件時 | 360 |
| `js/layout.js` | `DEFAULTS`、`pumpGeom`、`buildLayoutEndTop`（端吸規則）、`postSupports`；改端吸規則 | 720，先 grep 區段標記 |
| `js/layouts.js` | `buildLayout` 分派、`buildLayoutTopTop`（頂吸頂吐規則，暫定）；改頂吸規則 | 270 |
| `js/plan.js` | 平面圖圖元 `buildPlanDrawing`/`planSvg`/`planBox`（AutoCAD、預覽、樣式庫共用） | 390 |
| `js/styles.js` | 樣式庫的樣式清單；新增樣式只改這裡 | 30 |
| `js/gallery.js`、`styles.html`、`css/gallery.css` | 樣式庫頁面 | 114/37/86 |
| `js/solid.js` / `singleLine.js` / `equipment.js` / `info.js` | 3D 實體／單線圖／泵與儲槽／點選資訊與 MTO；只改顯示時讀 | 460/230/130/120 |
| `js/main.js` | 場景、`rebuild()`、佔用空間框、面板、hover 尺寸、lil-gui；先 grep `// ------` 區段標記再 offset/limit | 1340 |
| `index.html`、`css/style.css` | 3D 頁骨架與樣式 | 117/638 |
| `tools/smoke-test.js` | 冒煙測試（見第 5 節） | 70 |
| `PUMPPIPE.lsp`、`Start-PumpBridge.ps1`、`PumpPiping.bat` | AutoCAD 端；只在改圖元格式時讀 | 293/442/8 |
| `vendor/` | three.js r169、lil-gui 原樣檔，**不要讀、不要改** | — |

- **必須經 http(s) 開啟**（ES module 不支援 `file://`）。本機：`python3 -m http.server` 或 `PumpPiping.bat`；線上：GitHub Pages（從分支根目錄部署，`.nojekyll`）。**不再提供雙擊離線的單檔版**（使用者已決定）。
- 依賴方向 pipeSpec → route → layout → layouts → plan → solid → singleLine/equipment → info → main，**不要讓前面的模組 import 後面的**（避免循環）。
- 公開 repo：**不可 commit 公司標準圖、專案資料或任何工作檔**。
- AutoCAD 細節見 `docs/notes.md`；**改圖元格式時，JS、PowerShell、LSP 三邊要一起改**。

## 2. 程式架構

區段以 `// ════` 分隔線 + 名稱標示，每個區段對應一個 `js/<區段>.js`。

### 資料流（核心設計，必須維持）
```
params ──► buildLayout() ──► layout { lines[].pieces, supports, warnings, notes, design, ... }
                                  │
             ┌────────────────────┼─────────────────────┬──────────────┐
        buildSolids        buildSingleLine         buildMTO      buildPlanDrawing
```
- **實體、單線、MTO、AutoCAD 平面圖全部由同一份 `pieces` 產生**，不可在任何一個顯示層另外算幾何，否則各視圖會不一致。
- `buildLayout`（layouts.js）是**純函式**（除了 `setRating` 設定全域 `RATING`）：不碰 DOM、不碰 scene。新規則加在這裡（端吸：`layout.js`；頂吸頂吐：`layouts.js`）。頂吸頂吐的規則是依實務推出的暫定規則，**尚未經使用者確認**（見 `design-parameters.md` 第 9 節）。
- `rebuild()` 會整個重建場景；參數變動走 `scheduleRebuild()`（同一幀合併）。改管徑類參數走 `onSizeChange()`（先把泵間距重設為新的 `Smin`）。
- 平面圖 SVG 預覽與送到 AutoCAD 的是**同一份** `cadPlan`。圖元格式（L/P/C/A/T/D）與圖層 `PP_*` 定義在 `buildPlanDrawing` 上方的註解。

RouteBuilder 要點見 `docs/notes.md`（`flex()` 同一段只能有一個；新構件要正確呼叫 `_weldEnd()`/`_flangeFace()`；空間不足由 `_resolve` 發 warning，不要吞掉）。

### 座標與單位
- 單位一律 **mm**；管徑用英吋 NPS（`0.75, 1, 1.5, 2, …, 12`），顯示用 `npsLabel()`。
- 3D：**X** = 兩台泵並排方向（A 在 −S/2、B 在 +S/2），**Y** = 高程 EL，**Z** = 泵軸方向（+Z 馬達側、−Z 往儲槽），泵殼中心 Z = 0。
- 顯示座標：`E = X`、`N = −Z`（往儲槽為北）、`EL = Y`。AutoCAD 平面圖：圖面 Y = −模型 z，佔用空間框左下角為 (0,0)。

---

## 3. 配管規則的處理原則

具體規則與數值見 `design-parameters.md`。這裡只列處理原則。

- **標「使用者確認」的規則，不經使用者同意不得更改**。目前有：
  - 吐出管 ↔ 鄰泵基礎淨距 `NEIGHBOR_GAP` 是固定值，不是參數。
  - 過濾器配置：T 型在轉角兼當彎頭；Y 型、籃式轉角用彎頭、過濾器串在支管上。
  - 垂直吸入：集管在上方、與吐出集管同高。
- 吸入集管位置、吐出立管位置、最小泵間距 `Smin` 都是**由規則算出的最小值**，不要改成自由參數。
- 程式註解引用的 `comment01/001`、`END-TOP …`、`SuctionLine/…`、`Reference/Strainer …` 等是使用者手邊的標準圖／審查意見編號，不在 repo 內。新增或修改規則時，**在註解中標出依據的圖號**。
- **warnings 與 notes 的分工**：
  - `notes`：程式自動修正了輸入（「… 自動加大為 …」），藍色。
  - `warnings`：違反規則且無法自動解決（構件重疊、淨距不足…），紅色。
  - 能自動修正的就修正並寫 note；**預設或合理參數下不可出現 warning**。

### 尺寸資料
- 來源為 ASME B36.10 / B16.9 / B16.5 / B16.10 與使用者的過濾器標準圖。定位是「**只用來畫圖與排管，不是採購規格**」。
- 標準表外的值必須標示為估計（例：`Y_ESTIMATED`），並在註解寫明推算方式。**不要憑記憶補尺寸**；新增管徑或壓力等級時，向使用者索取標準值，或明確標示為估計。
- 泵本體外形、手輪高度等是估算值，不是廠商資料。

---

## 4. 撰寫慣例

- 註解、UI 文字、警告訊息用**繁體中文**；識別字用英文。註解要說明「為什麼」與依據的圖號，沿用現有密度。
- 管線編號：`P-1001`/`P-1002` 吸入、`P-2001`/`P-2002` 吐出、`I-xxxx` 壓力計、`D-xxxx` 排放；顏色在 `LINE_COLORS`。
- 畫面風格參考 Plamo（iLLOCA）：米白背景、霧面材質、細黑描邊、選取時黃色外框。新物件沿用 `matte()` 與描邊流程。
- 新增 GUI 參數：加到 `DEFAULTS` → lil-gui 對應資料夾 → 決定走 `scheduleRebuild` 還是 `onSizeChange` → 更新 `design-parameters.md` 第 1 節。
- 數字顯示用 `fmt()`（千分位、四捨五入到 mm）。
- `window.__pump` 是除錯入口（`params`、`layout`、`rebuild`、`setView`、`setMode`），保留它。

---

## 5. 驗證（優先用指令；截圖目視只在改到畫面時才做）

```bash
node tools/smoke-test.js   # 通過 = exit 0 且輸出 {"errs":[],"cases":72,"warn":[],...}
```
- 檢查項：無 console 錯誤、72 組矩陣（端吸 48 ＋ 頂吸頂吐 24，`pumpSpacing` 設 0 回到 `Smin`）`layout.warnings` 全空、AutoCAD 圖元檔格式、樣式庫每個樣式有預覽且無 warning、`?style=` 套用。
- 沒有 Node/Playwright 時，請使用者用 http 開頁面，在 DevTools console 跑同樣的迴圈。動到幾何時才截圖等角／平面視角。

## 6. 常見任務怎麼改
- **新增樣式**：`js/styles.js` 加一筆（參數套在 `DEFAULTS` 上）。驗證 smoke test（樣式庫 bad 為空）。
- **新增 GUI 參數**：`DEFAULTS` → `main.js` lil-gui 對應資料夾 → 選 `scheduleRebuild` 或 `onSizeChange` → 更新 `design-parameters.md` 第 1 節。
- **改配管規則**：端吸改 `layout.js`、頂吸改 `layouts.js`；註解標依據圖號；先說明影響範圍（配置、管徑）；跑 smoke test。
- **新增泵型式**：`pumpGeom`（layout.js）加分支 → `layouts.js` 分派與排管 → `equipment.js` 外形 → `plan.js` 泵外形與標題 → `main.js` 面板／hover 尺寸 → smoke test 矩陣。

## 7. 架構決策（不要改回去；要推翻先提【先討論】）
- 實體／單線／MTO／平面圖全由同一份 `pieces` 產生 — 避免各視圖不一致 — 不要在顯示層另外算幾何。
- 靜態網站、不用 CDN、不提供離線單檔 — 使用者已決定 — 不要加建置工具或 CDN。
- 端吸與頂吸各有獨立的 `buildLayout*`，共用 `pumpGeom`／`postSupports` — 兩者規則差異大 — 不要在端吸函式裡塞 `if (頂吸)` 分支。
- 樣式庫用同一套 `buildLayout` + `plan.js` 畫俯視圖 — 預覽與 3D 一致 — 不要另寫預覽幾何。

## 8. 容易踩的雷
- `main.js` `rebuild()` — `pumpSpacing < Smin` 時自動拉回並重排一次 — 不是 bug，不要移除。
- `layouts.js` `TT_FOUNDATION_GAP` — 頂吸專用估計值 — 不要改用 `NEIGHBOR_GAP`（使用者確認、量的是彎頭支撐）。
- `plan.js` `buildPlanDrawing(layout, box)` — `box` 由 `main.js` `computeFootprint` 傳入，樣式庫用簡化的 `planBox` — 兩者不同是刻意的。
- 頂吸時 `sucLayout='vertical'` 被忽略並寫 note — 不是 bug。

## 9. 工作方式
- **省 token**：先 Grep 再 Read，大檔用 offset/limit；Edit 後不用重讀；長輸出用 `head`/`tail` 限制；回覆不貼整段程式碼或 diff，說明改了哪個檔案、函式、為什麼；只有大範圍搜尋且只需結論時才用 subagent。
- 公司規定工作檔不可上傳給 AI 服務：**標準圖、審查意見原檔不會提供**，規則以使用者口述 + 程式註解為準；不確定時問，不要猜。
- 使用者訊息常分「待處理事項」（直接改）與「待討論事項」（只分析、給建議，不改程式）。需求不明確或會改變排管結果時先問再改，並先用一兩句說明影響範圍；單純 UI／顯示修改可直接做。

## 10. Git 規則
- 不直接在 `main` 上 commit；在開發分支工作。PR 合併後，新工作先從最新 `main` 開新分支。
- 回覆聊天室用繁體中文；**commit 訊息用英文**，每完成一個獨立修改就 commit，第一行簡述，需要時空一行補充原因。
- push 並開 PR，**只開 PR，不要合併**（除非使用者要求）。查歷史用 `git log`／`git log -p -- <檔案>`，不要在文件裡記歷史。

## 11. TODO 維護（`docs/TODO.md`）
- 每次 commit 一併更新：做完的刪掉、新發現的加進去、不適用的刪掉或改寫，並更新「目前狀態」。只記目前狀態，不寫完成紀錄；每項一行為主。
- 使用者說「做待辦 N」時以該檔編號為準；整理時可重新編號。

## 12. Commit 後的回報規則
回覆含三段，內容與 `docs/TODO.md` 一致；第 2、3 段只寫有變動的項目，沒變動寫「其餘見 TODO #編號」：
1. **已改善項目／問題**　2. **尚待改善項目／問題、已知問題**　3. **建議改善方向或功能**

## 13. CLAUDE.md 自身維護
超過約 150 行時，把只有特定任務才用的內容移到 `docs/`，留一行指引；文件與程式不一致時以程式為準並順手修正。不要用 `@路徑` 引用文件（會每次載入）。
