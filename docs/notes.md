# 開發備忘（特定任務才需要讀）

## AutoCAD
- 頁面在 `127.0.0.1`／`localhost`（由 `PumpPiping.bat` 提供）時，「送到 AutoCAD」`POST /draw`；橋接服務也提供 `js/`、`css/`、`vendor/` 靜態檔。
- 在 GitHub Pages（https）上瀏覽器會擋 https → 本機位址，改「下載圖元檔」`pumppipe_plan.txt`，在 AutoCAD 載入 `PUMPPIPE.lsp` 後輸入 `PP_FILE` 選檔。格式與橋接服務寫的資料檔相同（`planToDataText` ＝ PowerShell `ConvertTo-DataLines`，格式見 `PUMPPIPE.lsp` 檔頭）。
- **改圖元格式時，JS（`main.js` `planToDataText`、`plan.js` `planSvg`）、PowerShell、LSP 三邊要一起改**。圖元格式（L/P/C/A/T/D）與圖層 `PP_*` 定義在 `plan.js` 檔頭註解。
- 靜態檔服務的 PowerShell 修改尚未在 Windows 上實測。

## RouteBuilder 要點（`route.js`）
- piece 共通欄位：`kind`（pipe/flange/elbow/tee/reducer/valve/tstrainer/strainer/olet/gauge/cap）、`nps`、`pts`、`dir`、`conn`（`fl`／`bw`）、`zone`（`pump` 算進佔用空間／`ext` 外部管段）。
- `flex()` = 長度未定的直管，由下一個座標條件（`turn`/`tee`/`endAt`/`tStrainerTurn`）決定長度，之後的構件整批平移。**同一段只能有一個 flex**。
- 法蘭自動補：對焊件接法蘭件之間自動插焊頸法蘭（`atFace` 追蹤游標是否在法蘭面上）。新構件要正確呼叫 `_weldEnd()` / `_flangeFace()`。
- 空間不足（構件重疊）由 `_resolve` 發出 warning，不要吞掉。
