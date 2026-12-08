# CLAUDE.md — 泵浦配管模型（Pump Piping Model）

兩台並聯的臥式端吸頂吐泵（End-suction / Top-discharge，P-101A/B）＋儲槽的**參數化 3D 配管模型**。
改參數（壓力等級、管徑、過濾器型式、吸入配置…）→ 依配管規則自動排管 → 顯示 3D 實體／單線圖、MTO、最小佔用空間，並可把平面單線圖送進 AutoCAD。

使用者熟悉 ASME 管件標準與配管實務。**用繁體中文溝通**，配管術語可以直接用（BOP、PI、5D、LR 彎頭、偏心異徑管頂平…），不用解釋。

**所有參數、常數、推導公式都整理在 [`docs/design-parameters.md`](docs/design-parameters.md)**。查數值看那份；改了程式裡的常數或公式，同一次修改要更新那份文件。

---

## 1. 檔案與部署

### 現況：單一 `index.html`
- 雙擊即可開啟，不需要伺服器、不需要網路。
- 檔案約 1.2 MB，其中約 1 MB 是 `<script type="importmap">` 內以 **base64 data URI 內嵌的 three.js r169** 及 addons（OrbitControls、CSS2DRenderer、RoomEnvironment、Line2 系列、lil-gui 0.17、Pass/FullScreenQuad）。
  - **絕對不要整檔 Read，也不要 Read / cat / grep 輸出 importmap 那幾行**（單行就有 900 KB）。
  - 讀程式碼時先 `grep -n` 找區段，再用 Read 的 `offset`/`limit` 只讀需要的部分。
  - 修改用 Edit 的精確字串比對，**不要動 importmap 區塊**。
- 應用程式碼全部在檔尾那個 `<script type="module">` 裡（約 3,700 行）。

### 未來：改用 GitHub Pages
遷移時要處理的事（細節動手前先跟使用者確認）：
- **拆檔**：把 module 依第 2 節的區段拆成多個 `.js`，three.js 改成 repo 內的 vendor 檔或 CDN（版本鎖在 r169）。是否還要保留可離線雙擊的單檔版，需要使用者決定。
- **AutoCAD 橋接**：現在頁面是 `POST /draw`（相對路徑，由本機橋接服務提供頁面）。放到 `github.io` 後要改成明確的 `http://127.0.0.1:<port>/draw`，橋接服務要回 CORS 標頭，還要注意瀏覽器對 https 頁面呼叫本機位址（Private Network Access）的限制；替代方案是讓頁面下載圖元 JSON，再由 AutoCAD 端讀檔。
- **公開範圍**：GitHub Pages 的 repo 通常是公開的。**不可 commit 公司標準圖、專案資料或任何工作檔**；放什麼進 repo 由使用者決定。
- 遷移完成後更新本節與第 6 節的驗證方式（改成用 http 開啟）。

### 外部配套（不在此檔，但程式有依賴）
- `PumpPiping.bat` → 啟動 PowerShell 橋接服務（本機 HTTP），用 http 開啟本頁；頁面 `POST /draw` 把圖元 JSON 交給它。
- `PUMPPIPE.lsp` → AutoCAD LISP，讀圖元並在 AutoCAD 繪圖（AutoCAD 指令 `PUMPPIPE`）。
- 以 `file://` 直接開啟時，「送到 AutoCAD」會被擋並提示改用 bat。**改 `/draw` 的 JSON 格式時，三邊（JS、PowerShell、LSP）要一起改**；手上沒有 bat/lsp 原始檔時，先問使用者要。

---

## 2. 程式架構

區段以 `// ════` 分隔線 + 名稱標示，用 `grep -n '^// [a-zA-Z]' index.html` 找位置：

| 區段 | 內容 |
|---|---|
| `pipeSpec` | 尺寸表與尺寸函式：`spec(nps)`、`elbowR`、`fiveD`、`npsLabel`、過濾器表 |
| `route` | `PipeLine`（一條管線 = 依序的 `pieces`）與 `RouteBuilder`（烏龜繪圖式排管） |
| `layout` | `DEFAULTS`、`pumpGeom`、`buildLayout(params)` —— **所有配管規則都在這裡** |
| `solid` | `Solid` 類別、`buildSolids`：3D 實體、螺栓 InstancedMesh、銲道環、閥門操作空間 |
| `singleLine` | `buildSingleLine`：ISO 風格單線圖，符號是繞管軸轉的看板（`updateBillboards`） |
| `equipment` | 泵、馬達、底座、基礎、儲槽 |
| `info` | `pieceName`/`pieceSize`/`describe`（點選資訊）、`buildMTO` |
| `main` | 場景、描邊 `OutlineRenderer`、`rebuild()`、最小佔用空間框、量測、平面圖 → AutoCAD、面板、淨距警告、hover 尺寸、lil-gui 參數 |

### 資料流（核心設計，必須維持）
```
params ──► buildLayout() ──► layout { lines[].pieces, supports, warnings, notes, design, ... }
                                  │
             ┌────────────────────┼─────────────────────┬──────────────┐
        buildSolids        buildSingleLine         buildMTO      buildPlanDrawing
```
- **實體、單線、MTO、AutoCAD 平面圖全部由同一份 `pieces` 產生**，不可在任何一個顯示層另外算幾何，否則各視圖會不一致。
- `buildLayout` 是**純函式**（除了 `setRating` 設定全域 `RATING`）：不碰 DOM、不碰 scene。新規則加在這裡。
- `rebuild()` 會整個重建場景；參數變動走 `scheduleRebuild()`（同一幀合併）。改管徑類參數走 `onSizeChange()`（先把泵間距重設為新的 `Smin`）。
- 平面圖 SVG 預覽與送到 AutoCAD 的是**同一份** `cadPlan`。圖元格式（L/P/C/A/T/D）與圖層 `PP_*` 定義在 `buildPlanDrawing` 上方的註解。

### RouteBuilder 要點
- piece 共通欄位：`kind`（pipe/flange/elbow/tee/reducer/valve/tstrainer/strainer/olet/gauge/cap）、`nps`、`pts`（Vector3 點）、`dir`、`conn`（`fl` 法蘭面／`bw` 對焊）、`zone`（`pump` 算進佔用空間／`ext` 外部管段）。
- `flex()` = 長度未定的直管，由下一個座標條件（`turn`/`tee`/`endAt`/`tStrainerTurn`）決定長度，之後的構件整批平移。**同一段只能有一個 flex**。
- 法蘭自動補：對焊件接法蘭件之間自動插焊頸法蘭（`atFace` 追蹤游標是否在法蘭面上）。新構件要正確呼叫 `_weldEnd()` / `_flangeFace()`。
- 空間不足（構件重疊）由 `_resolve` 發出 warning，不要吞掉。

### 座標與單位
- 單位一律 **mm**；管徑用英吋 NPS（`0.75, 1, 1.5, 2, …, 12`），顯示用 `npsLabel()`。
- 3D：**X** = 兩台泵並排方向（A 在 −S/2、B 在 +S/2），**Y** = 高程 EL，**Z** = 泵軸方向（+Z 馬達側、−Z 往儲槽），泵殼中心 Z = 0。
- 顯示座標：`E = X`、`N = −Z`（往儲槽為北）、`EL = Y`。AutoCAD 平面圖：圖面 Y = −模型 z，佔用空間框左下角為 (0,0)。

---

## 3. 配管規則的處理原則

具體規則與數值見 `docs/design-parameters.md`。這裡只列處理原則。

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
- 新增 GUI 參數：加到 `DEFAULTS` → lil-gui 對應資料夾 → 決定走 `scheduleRebuild` 還是 `onSizeChange` → 更新 `docs/design-parameters.md` 第 1 節。
- 數字顯示用 `fmt()`（千分位、四捨五入到 mm）。
- `window.__pump` 是除錯入口（`params`、`layout`、`rebuild`、`setView`、`setMode`），保留它。

---

## 5. 驗證

沒有測試框架。改完至少做：

1. **無 console 錯誤**：頁面能載入、`window.__pump.layout` 存在。
2. **參數矩陣無 warning**：CL150/300 × 水平/垂直吸入 × T/Y/籃式 × 吐出 4"/6"/8"/12"（共 48 組），每組 `pumpSpacing` 設 0 讓它自動回到 `Smin`，`layout.warnings` 應全為空。
3. 動到幾何時，截圖等角／平面視角目視檢查；動到 AutoCAD 匯出時檢查 SVG 預覽。

環境裡有 Playwright 時用 `tools/smoke-test.js`：

```bash
node tools/smoke-test.js /absolute/path/to/index.html
# 輸出 { errs: [], cases: 48, warn: [] } 且 exit code 0 才算通過
```

沒有 Node/Playwright 時，請使用者用瀏覽器開啟，在 DevTools console 跑同樣的迴圈。

---

## 6. 工作方式提醒

- 公司規定工作檔不可上傳給 AI 服務：**標準圖、審查意見原檔不會提供**，規則以使用者口述 + 程式註解為準；不確定時問，不要猜。
- 會改變排管結果的修改（規則、尺寸表、最小值算法），先用一兩句話說明影響範圍（哪些配置、哪些管徑）再動手。
- 單純的 UI／顯示修改可以直接做。

- ## Git 規則
1. 回覆聊天室用繁體中文；commit 訊息用英文。
2. 每完成一個獨立的修改就 commit。commit 訊息第一行簡述改了什麼，需要時空一行補充原因。
3. 需要了解過去的修改時，用 `git log` 查詢。

## Commit 後的回報規則
每次 commit 並 push 後，回覆必須包含以下三段：
1. **已改善項目／問題**：這次 commit 完成了什麼。
2. **尚待改善項目／問題、已知問題**：還沒做完的、發現但未處理的問題、已知限制。
3. **建議改善方向或功能**：之後可以考慮的改進或新功能。
