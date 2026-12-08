# 設計參數總表

泵浦配管模型所有參數、常數與推導公式的整理。單位一律 mm，管徑為英吋 NPS。

- **數值以 `js/*.js` 程式碼為準**；本文件說明意義、出處與公式。改了程式中的常數或公式，**同一次修改要更新本文件**。
- 符號：`r(n)` = n" 管外徑 / 2；`R(n)` = LR 彎頭半徑；`hubY`、`gate`、`check`、`teeC`、`redH`、`fT` 取自尺寸表（見第 8 節）；`ceilN(v)` = 無條件進位到 N 的倍數。
- 「出處」欄的 comment01/001、END-TOP… 等是使用者的標準圖／審查意見編號（不在 repo 內）。

---

## 1. 使用者輸入參數（`DEFAULTS` ＋ lil-gui）

| 參數 | 預設 | GUI 範圍／選項 | 改變時 | 說明 |
|---|---|---|---|---|
| `pumpType` 泵型式 | `end-top` | 端吸頂吐 / 頂吸頂吐 | onSizeChange | 頂吸頂吐規則見第 9 節（**未經使用者確認**）；選頂吸頂吐時隱藏 `sucLayout`、`riserOwnGap`、`lowRunBOP`、`lowRunClear` |
| `rating` 壓力等級 | 150 | CL150 / CL300 | onSizeChange | 決定法蘭、閥、過濾器尺寸 |
| `sucNps` 吸入管徑 | 8 | 2, 3, 4, 6, 8, 10, 12 | onSizeChange | |
| `sucNozzle` 泵吸入口 | 6 | 2, 3, 4, 6, 8, 10, 12 | onSizeChange | 泵外形比例跟著變 |
| `sucLayout` 吸入配置 | `horizontal` | 水平集管 / 垂直落管（上方集管） | onSizeChange | comment01 / SuctionLine |
| `strainerType` 過濾器 | `T` | T 型 / Y 型 / Bucket 籃式 | onSizeChange | |
| `disNps` 吐出管徑 | 6 | 3, 4, 6, 8, 10, 12 | onSizeChange | 3"～6" 立管型；≥ 8" 繞回落地型 |
| `disNozzle` 泵吐出口 | 4 | 2, 3, 4, 6, 8, 10 | onSizeChange | 大於吐出管時自動改為吐出管徑（note） |
| `pumpSpacing` 泵間距 | 2350 | 1500～6000，step 50；下限動態 = `Smin` | scheduleRebuild | 小於 `Smin` 自動拉回 |
| `shaftHeight` 泵軸心高 | 750 | 500～1200，step 10 | scheduleRebuild | 可能被自動加高（第 3 節） |
| `disHeaderElev` 吐出集管高度 | 3000 | 2200～5000，step 50 | scheduleRebuild | 中心線高程，下限 2200 |
| `riserOwnGap` 3"～6" 立管支撐 ↔ 自己基礎 | 600 | 300～1500，step 10 | onSizeChange | 只在 3"～6" 顯示 |
| `lowRunBOP` ≥ 8" 落地段 BOP | 500 | 200～1500，step 10 | scheduleRebuild | 只在 ≥ 8" 顯示，會被夾在上下限內 |
| `lowRunClear` ≥ 8" 落地段管外壁 ↔ 基礎 | 150 | 50～600，step 10 | onSizeChange | 只在 ≥ 8" 顯示（over 8in 平面圖） |
| `tankDist` 儲槽中心 ↔ 泵殼中心 (Z) | 9000 | 7000～16000，step 100 | scheduleRebuild | 不夠時自動加大 |
| `tankDia` 儲槽直徑 | 6000 | 3000～10000，step 100 | scheduleRebuild | |
| `tankNozzleOffset` 儲槽出口 X 偏移 | 1200 | −2000～2000，step 50 | scheduleRebuild | 垂直吸入時不用 |
| `tankNozzleElev` 儲槽出口高度 | 1500 | 900～3000，step 50 | scheduleRebuild | 不夠時自動加大 |

`onSizeChange`：先把 `pumpSpacing` 重設成新的 `Smin` 再重建。

樣式庫（`styles.html`、`js/styles.js`）：每個樣式是一組套在 `DEFAULTS` 上的參數；3D 頁以 `?style=<id>` 套用，泵間距直接取 `Smin`。

---

## 2. 固定規則常數

| 常數 | 值 | 意義 | 出處 |
|---|---|---|---|
| `NEIGHBOR_GAP` | 600 | 吐出管 ↔ **鄰泵**基礎淨距（沿 X）下限。3"～6" 量到立管彎頭支撐中心；≥ 8" 量到落地段管外壁。**固定值，不是參數** | comment01/001、comment_02、comment_03（使用者確認） |
| `BIG_DISCHARGE` | 8 | 吐出管 ≥ 8" 改用繞回落地型 | END-TOP 3in-6in / over 8in |
| 吐出集管高度下限 | 2200 | 中心線高程 | 圖面要求 |
| `DRAIN_SPOOL` | 300 | ≥ 8" 逆止閥出口 → 立管彎頭的直管，中間開排放口 | comment_01 |
| `DRAIN_NPS` | 1-1/2" | 排放管徑 | |
| `TO_PROCESS_STUB` | 500 | 吐出集管三通往上短管，末端 = 往製程區界區接點 | |
| `straightAfterTs` | 350 | 過濾器後直管 | |
| 泵吸入口前直管 | 5D（泵吸入口管徑） | `fiveD(n) = 5 × n × 25.4` | |
| 吐出斜走段短管 `spool` | 250 | 彎頭後短管，壓力計接在中點 | |
| 排放管帽底離地 | ≥ 50 | | |
| `DASH_MARGIN` | 500 | 最小佔用空間框：泵組管線外框外擴 | |
| `DASH_TEE` | 500 | 最小佔用空間框：分支三通往外部管線延伸 | |
| 儲槽基座高 `tankBase` | 500 | | |
| `EPS` | 0.5 | 排管長度容許誤差 | |

---

## 3. 推導值與自動修正

自動修正會寫入 `notes`（藍色）；無法修正的寫 `warnings`（紅色）。

### 3.1 泵軸心高 `Hs`
- 先取 `max(shaftHeight, baseTop + Rv + 60)`（泵殼放得下底座）。
- 再取下列需求的最大值，`ceil10`：
  - ≥ 8" 吐出：`bopMin + r(dis) + 2·R(dis) + 50 − runOff`（往下段與排放閥放得下）
  - 垂直吸入 + T 型：`50 + drainDrop + 2·r(suc) − r(sucNozzle)`（吸入排放閥放得下）
- `drainDrop = 40 + 60 + 0.7·gate(1-1/2") + 40 + max(25, 1.6·r(1-1/2"))`（主管管底 → 排放管帽底）
- `bopMin = ceil10(50 + drainDrop)`

### 3.2 吸入側
- 吸入管中心高 `yS = Hs − (r(sucNps) − r(sucNozzle))`（偏心異徑管頂平）
- 支管長 `branchLen = cornerLen + strainerLen + 350 + [redH(max)] + 5D(sucNozzle) + hubY(sucNozzle)`
  - `cornerLen`：T 型 = `teeC`；Y/籃式 = `R(suc)`
  - `strainerLen`：T 型 = 0；Y/籃式 = `hubY + A(面對面) + hubY`
- 吸入集管中心線 `zH = zSuc − branchLen`（最小值，支管沒有多餘直管）
- 垂直吸入 + T 型：落管偏移 `dropOff = Lin + R(suc)`；其他 = 0
- 垂直落管最小高度 `dropMin = yS + R + hubY + gate + hubY + R + 100`

### 3.3 吐出側
- 斜走段中心高 `runY = Hd + hubY(disNozzle) + [redH(max)] + R(dis)`
- 斜走方向：3"～6" 往 (−X, −Z)（吸入側）；≥ 8" 往 (−X, +Z)（馬達側）
- 立管偏移 `off`（立管中心相對泵中心往 −X）：
  - **3"～6"**：二分法解「立管彎頭支撐中心 ↔ 自己基礎最近邊／角 = `riserOwnGap`」；下限 `(R + 250 + hubY + check + hubY + R + 50)·√½`（放得下逆止閥）
  - **≥ 8"**：`off = fHalf + lowRunClear + r(dis)`；下限 `(2R + 250 + 50)·√½`
- ≥ 8" 落地段 BOP 夾在 `[bopMin, bopMax]`，`bopMax = floor10(runY − r − (2R + 50))`
- 吐出集管高度 `Edh = max(disHeaderElev, 2200, riserMin, [垂直吸入] dropMin)`
  - `riserMin = (≥8": lowY ／ 3"～6": runY) + R + hubY + gate + hubY + R + 100`
- 往製程區三通 X：盡量在 0，夾在 `[xRA + teeGap, xRB − teeGap]`，`teeGap = R(dis) + teeC + 50`

### 3.4 最小泵間距 `Smin = ceil50(max(①, ②, ③))`
1. 吸入集管放得下：
   - 垂直：`2·(teeC + 50 + R)`
   - 水平 T 型：`2·(teeC + 50 + hubY + gate + hubY + Lin)`
   - 水平 Y/籃式：`2·(teeC + 50 + hubY + gate + hubY + R)`
2. 鄰泵淨距：`off + (≥8": r(dis) ／ 3"～6": 0) + fHalf + 600`
3. 吐出集管兩立管間放得下彎頭 + 三通：`2·(R(dis) + teeC + 50)`

### 3.5 儲槽
- 出口 X `xN = clamp(tankNozzleOffset, ±(Rt − 500))`；垂直吸入時 = `dropOff`
- 出口沿 +Z 需要長度 `needZ`：
  - 水平：`gate + hubY + 300 + 2R + [|xN| > 1: 300 + 2R] + teeC + 100`
  - 垂直：`gate + hubY + R + 100`
- `tankDistMin = needZ + 250 + shellDz − zH`，不足時 `tankDist = ceil100(tankDistMin)`（`shellDz = √(Rt² − xN²)`，管口伸出殼 250）
- 出口高度 `En = max(tankNozzleElev, tankBase + 300)`，再取 `EnMin`（`ceil50`）：
  - 水平：`yS + 2R + 100`；垂直：`Edh + R + teeC + 100`
- 儲槽高 `H = max(5000, 1.2·tankDia)`

---

## 4. 構件細節長度與方向

| 位置 | 組成 | 備註 |
|---|---|---|
| 儲槽出口 | 閘閥直接鎖在管口（閥桿朝上）→ 水平：300 直管後往下、在 `yS` 轉 +Z；有 X 偏移時再 300 後橫移 | 到三通前屬 `ext` |
| 水平吸入支管 | 中央三通 → 閘閥（閥桿朝上）→ 轉角 → 支管 | 閘閥：T、Y 緊靠轉角；籃式緊靠中央三通（SuctionPipe_BucketStrainer） |
| 垂直吸入支管 | 集管 → 落管頂彎頭 → 閘閥在落管底部（閥桿朝 −Z）→ 底部彎頭 | T 型：底部彎頭轉 −X 接過濾器（蓋板朝 −X） |
| 過濾器後 350 直管 | 垂直 + T：壓力計在離過濾器 1/3（朝上）、排放在 2/3（朝下）；Y/籃式：壓力計在中點 | |
| 3"～6" 吐出 | 吐出口 → [擴徑] → 彎頭轉 45° 斜走 → 250 短管（PI）→ 逆止閥（閥蓋朝上）→ 彎頭朝上 → 立管閘閥（閥桿朝 −Z）→ 集管 | |
| ≥ 8" 吐出 | … 250 短管（PI）→ 彎頭往下 → 彎頭轉 −Z（BOP 水平段）→ 逆止閥 → 300 直管（中點往下排放）→ 彎頭朝上 → 立管閘閥（閥桿朝 −Z） | comment_01 |
| 壓力計 PI | 3/4" olet → 80 直管 → 根部閥 → 60 直管 → 壓力計（長 60） | 吐出 PI 方向垂直斜走段、閥桿朝上；吸入 PI 閥桿朝 −X |
| 排放 | 1-1/2" olet → 60 直管 → 閘閥（閥桿朝 −X）→ 40 直管 → 管帽 | 管帽長 `max(25, 1.6·r)` ≈ B16.9 E 值 |
| olet | 高度 = `r(主管) + 40` | |
| 小口徑閥（< 2"） | 承插焊端，長度 = `0.7 × gate` | ≥ 2" 為法蘭端 |

---

## 5. 管支撐

- **立柱**（低處水平直管）：管徑 ≥ 2"、水平、長度 ≥ 300、高程 < 2000 的直管才放。
  - 每 3500 一支（`ceil(len / 3500)`），依序試 0.5、0.35、0.65、0.2、0.8 位置，第一個不碰撞的就放；都不行就不放。
  - 立柱半徑 `max(45, 0.35·r)`；與其他構件淨距 50；不可落在泵基礎範圍。
- **彎頭支撐**：吐出立管底部彎頭（水平 → 往上）、≥ 8" 落地段底部彎頭（往下 → 水平）、垂直吸入落管底部彎頭。立柱頂到彎頭外弧，位置在垂直段中心線正下方。
- 高處吐出集管、上方吸入集管**不放直立支撐**（comment01/001）。

---

## 6. 空間框

| 項目 | 規則 |
|---|---|
| 最小佔用空間框 | 泵組（`zone = 'pump'`）管線外框四周外擴 500 ∪ 泵與基礎 ∪ 泵組支撐 ∪ 分支三通沿外部管線 500 的點（只撐平面範圍） |
| 馬達維修空間 | X：±(motorR + 450)；高 2300；Z：`zMot0 − 100` ～ `zEnd + 1500` |
| 閘閥操作空間 | 法蘭閘閥：從管外壁沿閥桿到 `valveStemH + 450` 的圓錐，頂半徑 `handwheelD/2 + 250` |
| 籃式濾籃抽出空間 | 頂蓋上方，高 `B + C`、直徑 `F` |

---

## 7. 泵／設備外形估算（`pumpGeom`，非廠商資料）

- 比例 `k = max(0.7, OD(sucNozzle)/168.3, OD(disNozzle)/114.3)`（以 6" 吸入 / 4" 吐出為 1.0），`ks = √k`
- 長度類 ∝ k：泵殼半徑 `Rv = 286k`、厚 `Wv = 160k`、馬達半徑 `272k`、軸承架 `520k`、聯軸器 `220k`、馬達長 `3.4·motorR`
- 高度／邊距類 ∝ √k：基礎高 `250ks`、鋼底座厚 `120ks`、基礎每邊外擴 `150ks`
- 吸入口法蘭面 `zSuc = −(Wv/2 + 270k)`；吐出口法蘭面高程 `Hd = Hs + Rv + 1.2·OD(disNozzle)`
- 頂吸頂吐（估計）：管口中心距 `nzC = max((fOD(sucNozzle)+fOD(disNozzle))/2 + 150, r(sucNps) + fOD(disNps)/2 + 100)`；泵殼厚 `Wv = max(160k, nzC + 1.2·max(OD))`；吸入口中心 `zSuc = −nzC/2`、吐出口中心 `zDis = +nzC/2`；兩口法蘭面同高 `Hd = Hs + Rv + 1.2·max(OD(sucNozzle), OD(disNozzle))`
- 底座半寬 `max(Rv, motorR) + 120ks`；Z 範圍 `−Wv/2 − 260ks` ～ `zEnd + 120ks`

其他估算公式：
- LR 彎頭半徑 `R(n) = 1.5 × n × 25.4`
- 閥桿全開高 `valveStemH(n) = 150 + 4 × n × 25.4`；手輪直徑 `handwheelD(n) = max(120, 150 + 25n)`
- 異徑管長度 = 大端管徑的 `redH`
- Y 型過濾器濾網腳：水平偏移 `min(B, 0.45A)`，角度迭代求解（約 40°～60°）使蓋最低點落在管中心下 B

---

## 8. 尺寸表涵蓋範圍

| 表 | 內容 | 標準 | 涵蓋 |
|---|---|---|---|
| `BASE` | OD、teeC、redH | B36.10、B16.9 | 3/4"～12" |
| `RATED` | fOD、fT、hubY、bc、nb、bd、gate、check | B16.5、B16.10 | CL150、CL300 × 3/4"～12" |
| `T_STRAINER` | [L1, L3] | Reference/Strainer T_01、T_03 | 2"～12" |
| `Y_STRAINER` | [A, B] | Y_01 | 2"～12"；**估計值**：CL150 12"、CL300 8"～12"（`Y_ESTIMATED`） |
| `BUCKET_STRAINER` | [A, B, C, F, G, P] | Bucket_01、Bucket_02 | 2"～12"；本體法蘭 P 到 24" |
| `BIG_FLANGE` | 14"、18"、24" 法蘭 | B16.5 | 只給籃式本體法蘭用 |
| `BUCKET_GASKET` | 3 | | 籃式頂蓋墊片厚 |

Y 型估計值推算：CL150 12" 由 8"、10" 外推；CL300 8"～12" = CL150 的 A + 2 × 兩級法蘭厚差，B 同 CL150。
所有尺寸「只用來畫圖與排管，不是採購規格」。

---

## 9. 頂吸頂吐（Top-Top）排管規則 —— 建議規則，**未經使用者確認**（`layouts.js` `buildLayoutTopTop`）

使用者只指定要新增此泵型式，沒有提供標準圖；以下依一般配管實務推出，確認或修改前請當作暫定。

| 項目 | 規則 |
|---|---|
| 吸入管口 / 吐出管口 | 都朝上；吸入口在 −Z（儲槽側）、吐出口在 +Z（馬達側），中心距 `nzC`（第 7 節） |
| 吸入支管 | 集管（沿 X）→ 閘閥 → 轉角（T 型兼當；Y、籃式用彎頭）→ 350 直管（壓力計）→ 100 可撓管 → 沿 +Z 走到吸入口正上方 → 彎頭往下 → 100 可撓管 → 同心異徑管 → `5D(sucNozzle)` 直管 → 法蘭 → 吸入口。過濾器、閘閥位置規則同端吸水平集管 |
| 吸入集管高度 `yS` | `Hd + R(sucNps) + 100 + redH + 5D + hubY(sucNozzle)`（落管放得下，最小值，不是參數） |
| 吸入集管距離 | `zH = zSuc − (cornerLen + strainerLen + 350 + 100 + R(sucNps))`（支管沒有多餘直管，最小值） |
| 吐出立管 | 吐出口 →（放大異徑管）→ 逆止閥 → 閘閥（閥桿朝 −X）→ 焊頸法蘭 → 250 短管（壓力計）→ 100 可撓管 → 彎頭 → 吐出集管。立管在泵正上方，沒有斜走段，不分 3"～6"／≥ 8" |
| 吐出集管高度 `Edh` | `max(disHeaderElev, 2200, riserMin)`，`riserMin = Hd + [hubY + redH + hubY] + check + gate + hubY + 250 + 100 + R(disNps)`；不足時自動加高並寫 note |
| 儲槽出口高度 | 下限 `yS + 2R(sucNps) + 100`（集管比泵管口高，儲槽出口要更高才落得下來；不足時自動加大並寫 note） |
| 最小泵間距 `Smin` | `max(吸入集管左右放得下, 2·fHalf + TT_FOUNDATION_GAP, 吐出集管彎頭+三通)`，進位 50 |
| `TT_FOUNDATION_GAP` | 600，兩基礎之間通道。**估計值**；端吸的 `NEIGHBOR_GAP`（使用者確認）量的是吐出管彎頭支撐，頂吸沒有彎頭支撐，不能直接套用 |
| 吸入配置 `sucLayout` | 只有水平集管；選 `vertical` 時忽略並寫 note |
| 還沒做 | 排放口（吸入落管、吐出立管）、管支撐（立管與高處吸入集管目前直接由泵管口承載）、`riserOwnGap` 類參數不適用 |
