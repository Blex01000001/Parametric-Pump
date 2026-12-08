import * as THREE from 'three';
import { setRating, DISCHARGE_NPS, BIG_DISCHARGE, DRAIN_SPOOL, DRAIN_NPS, TO_PROCESS_STUB, spec, BUCKET_GASKET, flangeSpec, tStrainer, bucketStrainer, strainerFTF, radius, elbowR, valveStemH, handwheelD, fiveD, npsLabel } from './pipeSpec.js';
import { DIR, PipeLine, RouteBuilder } from './route.js';

// ════════════════════════════════════════════════════════════════════
// layout
// ════════════════════════════════════════════════════════════════════

// 座標系（單位 mm）：X = 兩台泵並排的方向，Y = 高程 (EL)，Z = 泵軸方向（+Z 是馬達側，−Z 往儲槽）
// 泵 A 在 X = −間距/2，泵 B 在 X = +間距/2，泵殼中心在 Z = 0。

// 必守規則：吐出管 ↔ 鄰泵基礎淨距（沿 X）至少 600，固定值，不是參數（使用者確認）
//   3"～6" 量到立管彎頭支撐中心（comment01/001、comment_03）；≥ 8" 量到落地段管外壁（comment_02）
export const NEIGHBOR_GAP = 600;

// 吸入集管位置、吐出立管位置都由規則算出最小值，不再是參數（見 buildLayoutEndTop；頂吸頂吐見 layouts.js）
export const DEFAULTS = {
  pumpType: 'end-top', // 泵型式：'end-top' 端吸頂吐（吸入口在殼體端面）／'top-top' 頂吸頂吐（吸入、吐出口都朝上）
  rating: 150, // 壓力等級：150 = CL150、300 = CL300
  sucNps: 8, // 吸入管徑
  sucNozzle: 6, // 泵吸入口
  sucLayout: 'horizontal', // 吸入配置：'horizontal' 水平集管（comment01）／'vertical' 上方集管＋垂直落管（SuctionLine）
  strainerType: 'T', // 過濾器：'T' T 型（轉角）／'Y' Y 型／'basket' 籃式 bucket（Y、籃式串在支管上，轉角用彎頭）
  disNps: 6, // 吐出管徑（這套配管形式只適用 3"～6"）
  disNozzle: 4, // 泵吐出口
  pumpSpacing: 2350, // 泵間距（可調，不能小於最小值；預設 = CL150 預設尺寸的最小值）
  shaftHeight: 750,
  disHeaderElev: 3000, // 吐出集管中心線高程，圖面要求 ≥ 2200
  riserOwnGap: 600, // 3"～6"：立管彎頭支撐中心 ↔ 自己基礎（最近的邊或角）的淨距，決定立管位置。鄰泵淨距固定 NEIGHBOR_GAP
  lowRunBOP: 500, // ≥ 8" 吐出管：落地水平段的管底高程 BOP
  lowRunClear: 150, // ≥ 8" 吐出管：落地水平段管外壁 ↔ 泵基礎側面的淨距（over 8in 平面圖）
  tankDist: 9000, // 儲槽中心到泵殼中心 (Z)
  tankDia: 6000,
  tankNozzleOffset: 1200, // 儲槽出口相對中線的 X 偏移
  tankNozzleElev: 1500,
};

// 配色參考 Plamo（iLLOCA）：柔和但飽和的粉、薄荷綠、橘黃、天藍
export const LINE_COLORS = {
  'P-1001': '#e16bc5', // 儲槽 → 吸入集管 → 泵 B
  'P-1002': '#6dcfa9', // 吸入支管 → 泵 A
  'P-2001': '#e7ac52', // 泵 A 吐出
  'P-2002': '#62bdd5', // 泵 B 吐出 → 集管 → 往製程區
};

// 泵本體與基礎的尺寸由管口大小推算。
// 比例 k：以「6" 吸入口 / 4" 吐出口」的泵為 1.0，取兩個管口中比例較大的那一個（最小 0.7）。
// 長度類（泵殼、軸承架、聯軸器、馬達）跟 k 成正比；高度與邊距類（基礎高、底座厚、外擴）跟 √k，變化比較緩。
export function pumpGeom(P) {
  const ODs = spec(P.sucNozzle).OD;
  const ODd = spec(P.disNozzle).OD;
  const k = Math.max(0.7, ODs / 168.3, ODd / 114.3);
  const ks = Math.sqrt(k);
  const tt = P.pumpType === 'top-top';
  const Rv = 286 * k; // 泵殼（蝸殼）半徑
  // 頂吸頂吐（估計值，非廠商資料）：兩個管口都朝上，沿泵軸前後排。
  //   吸入口在 −Z 側（儲槽側）、吐出口在 +Z 側（馬達側）。管口中心距 = 兩片法蘭半徑相加 + 150 淨距；
  //   吸入管（可能比泵吸入口大）的管壁與吐出管閥件也不能碰，所以取兩者較大值。泵殼 Z 向長度包住兩個管口座
  const nzC = tt ? Math.max((spec(P.sucNozzle).fOD + spec(P.disNozzle).fOD) / 2 + 150, radius(P.sucNps) + spec(P.disNps).fOD / 2 + 100) : 0;
  const Wv = tt ? Math.max(160 * k, nzC + 1.2 * Math.max(ODs, ODd)) : 160 * k; // 泵殼厚度 (Z)
  const foundH = Math.round(250 * ks); // 混凝土基礎高
  const baseH = Math.round(120 * ks); // 鋼底座厚
  const fMargin = Math.round(150 * ks); // 混凝土基礎比鋼底座每邊外擴
  const baseTop = foundH + baseH;
  const Hs = Math.max(P.shaftHeight, baseTop + Rv + 60);
  const motorR = 272 * k;
  // 端吸：吸入口法蘭面的 Z；頂吸：吸入口中心線的 Z
  const zSuc = tt ? -nzC / 2 : -(Wv / 2 + 270 * k);
  const zDis = tt ? nzC / 2 : 0; // 吐出口中心線的 Z
  const Hd = Hs + Rv + 1.2 * (tt ? Math.max(ODs, ODd) : ODd); // 吐出口法蘭面高程（頂吸頂吐：吸入口同高）
  const zBrg0 = Wv / 2;
  const zBrg1 = zBrg0 + 520 * k;
  const zMot0 = zBrg1 + 220 * k;
  const zMot1 = zMot0 + 3.4 * motorR;
  const zEnd = zMot1 + 0.5 * motorR;
  // 鋼底座範圍（混凝土基礎再各邊外擴 fMargin）
  const halfW = Math.max(Rv, motorR) + 120 * ks;
  const baseZ0 = -Wv / 2 - 260 * ks;
  const baseZ1 = zEnd + 120 * ks;
  return { type: tt ? 'top-top' : 'end-top', nzC, zDis, k, ODs, ODd, Rv, Wv, foundH, baseH, baseTop, fMargin, Hs, motorR, zSuc, Hd, zBrg0, zBrg1, zMot0, zMot1, zEnd, halfW, baseZ0, baseZ1 };
}

export const pumpFootprint = (xp, g) => ({
  x0: xp - g.halfW - g.fMargin,
  x1: xp + g.halfW + g.fMargin,
  z0: g.baseZ0 - g.fMargin,
  z1: g.baseZ1 + g.fMargin,
});

// 兩線段最近距離（Ericson, Real-Time Collision Detection 5.1.9）
export function segSegDist(p1, q1, p2, q2) {
  const d1 = q1.clone().sub(p1);
  const d2 = q2.clone().sub(p2);
  const r = p1.clone().sub(p2);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  let s = 0;
  let t = 0;
  if (a < 1e-9 && e < 1e-9) return p1.distanceTo(p2);
  if (a < 1e-9) {
    t = clamp01(f / e);
  } else {
    const c = d1.dot(r);
    if (e < 1e-9) {
      s = clamp01(-c / a);
    } else {
      const b = d1.dot(d2);
      const denom = a * e - b * b;
      s = denom > 1e-9 ? clamp01((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }
  return p1.clone().addScaledVector(d1, s).distanceTo(p2.clone().addScaledVector(d2, t));
}

// 每個構件近似成「線段 + 半徑」的膠囊，用來檢查管支撐立柱有沒有撞到
export function collectObstacles(lines) {
  const out = [];
  const add = (piece, a, b, r) => out.push({ piece, a, b, r });
  for (const l of lines) {
    for (const pc of l.pieces) {
      const { a, b, center } = pc.pts;
      const r = radius(pc.nps);
      switch (pc.kind) {
        case 'elbow':
          add(pc, a, pc.pts.pi, r);
          add(pc, pc.pts.pi, b, r);
          break;
        case 'tee':
          add(pc, a, b, r);
          add(pc, center, pc.pts.br, radius(pc.nps2));
          break;
        case 'flange':
          add(pc, a, b, spec(pc.nps).fOD / 2);
          break;
        case 'valve':
          add(pc, a, b, pc.conn === 'fl' ? spec(pc.nps).fOD / 2 : r * 2);
          if (pc.valveType === 'gate') add(pc, center, center.clone().addScaledVector(pc.stem, valveStemH(pc.nps)), handwheelD(pc.nps) / 2);
          break;
        case 'tstrainer': {
          const fT = spec(pc.nps).fT;
          add(pc, a, pc.pts.cover, r);
          add(pc, pc.pts.cover.clone().addScaledVector(pc.dir, -fT), pc.pts.cover.clone().addScaledVector(pc.dir, fT), spec(pc.nps).fOD / 2);
          add(pc, center, b, r);
          break;
        }
        case 'strainer':
          add(pc, a, b, spec(pc.nps).fOD / 2);
          if (pc.strainerType === 'Y') add(pc, center, pc.pts.leg, r * 1.15);
          else {
            const { F, P } = bucketStrainer(pc.nps);
            const fp = flangeSpec(P);
            add(pc, pc.pts.bottom, pc.pts.top.clone().addScaledVector(DIR.U, BUCKET_GASKET + fp.fT), Math.max(F, fp.fOD) / 2);
          }
          break;
        default:
          add(pc, a, b, r);
      }
    }
  }
  return out;
}

export function postIsClear(x, z, top, postR, self, obstacles, keepOut) {
  for (const k of keepOut) if (x > k.x0 - postR && x < k.x1 + postR && z > k.z0 - postR && z < k.z1 + postR) return false;
  const p = new THREE.Vector3(x, 0, z);
  const q = new THREE.Vector3(x, top - 30, z);
  for (const o of obstacles) {
    const pc = o.piece;
    // 自己和前後相鄰的構件（同一條管線）本來就連在立柱頂上，不算碰撞
    if (pc.line === self.line && Math.abs(pc.index - self.index) <= 1) continue;
    if (segSegDist(p, q, o.a, o.b) < o.r + postR + 50) return false;
  }
  return true;
}

// 低處水平直管（中心高 < 2 m）下方放立柱；先試中點，撞到下方管線或泵基礎就沿管子換位置，都不行就不放。
// 高處的吐出集管不放直立支撐（comment01/001），改由立管底部的彎頭支撐承載。端吸、頂吸兩種泵共用。
export function postSupports(lines, keepOut) {
  const obstacles = collectObstacles(lines);
  const supports = [];
  for (const l of lines) {
    if (l.nps < 2) continue;
    for (const pc of l.pieces) {
      if (pc.kind !== 'pipe' || pc.len < 300 || Math.abs(pc.dir.y) > 0.1) continue;
      if (pc.pts.a.y > 2000) continue;
      const r = radius(l.nps);
      const postR = Math.max(45, r * 0.35);
      const n = Math.max(1, Math.ceil(pc.len / 3500));
      for (let i = 0; i < n; i++) {
        const span = 1 / n;
        for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) {
          const p = pc.pts.a.clone().lerp(pc.pts.b, (i + t) * span);
          const top = p.y - r;
          if (!postIsClear(p.x, p.z, top, postR, pc, obstacles, keepOut)) continue;
          supports.push({ type: 'post', line: l, nps: l.nps, dir: pc.dir.clone(), x: p.x, z: p.z, bottom: 0, top, zone: pc.zone });
          break;
        }
      }
    }
  }
  return supports;
}

export function buildLayoutEndTop(input) {
  setRating(input.rating);
  const warnings = [];
  const notes = [];
  const warn = (m) => warnings.push(m);
  const lines = [];
  const mk = (o) => {
    const l = new PipeLine(o);
    lines.push(l);
    return l;
  };

  // 吐出管 3"～6" 用立管型、≥ 8" 用繞回落地型；泵吐出口不可大於吐出管
  const P = { ...input };
  if (!DISCHARGE_NPS.includes(P.disNps)) {
    warn(`吐出管 ${npsLabel(P.disNps)} 沒有對應的配管形式`);
  }
  if (P.disNozzle > P.disNps) {
    notes.push(`泵吐出口 ${npsLabel(P.disNozzle)} 大於吐出管，改為 ${npsLabel(P.disNps)}`);
    P.disNozzle = P.disNps;
  }

  let g = pumpGeom(P);
  if (g.Hs > P.shaftHeight) notes.push(`泵軸心高自動加大為 ${Math.round(g.Hs)} mm（泵殼放得下底座）`);
  // 構件不重疊、排放管帽不碰地（管帽底離地 ≥ 50）：泵軸心太低時自動加高
  //   ≥ 8" 吐出：斜走段 → 往下兩個彎頭 → 落地段，落地段 BOP 至少要放得下排放閥（bopMin）
  //   垂直吸入配 T 型：過濾器後直管下方的排放閥
  const drainDrop = 40 + 60 + 0.7 * spec(DRAIN_NPS).gate + 40 + Math.max(25, 1.6 * radius(DRAIN_NPS)); // 主管管底 → 排放管帽底
  const bopMin = Math.ceil((50 + drainDrop) / 10) * 10;
  {
    const dN0 = P.disNps;
    const Rd0 = elbowR(dN0);
    const runOff = g.Hd - g.Hs + spec(P.disNozzle).hubY + (dN0 !== P.disNozzle ? spec(Math.max(dN0, P.disNozzle)).redH : 0) + Rd0; // 斜走段中心高 − 泵軸心高
    let need = g.Hs;
    const why = [];
    if (dN0 >= BIG_DISCHARGE) {
      const h = bopMin + radius(dN0) + 2 * Rd0 + 50 - runOff;
      if (h > need) { need = h; why.push('吐出往下段與排放閥放得下'); }
    }
    if (P.sucLayout === 'vertical' && (P.strainerType ?? 'T') === 'T') {
      const h = 50 + drainDrop + 2 * radius(P.sucNps) - radius(P.sucNozzle);
      if (h > need) { need = h; why.push('吸入排放閥放得下'); }
    }
    if (need > g.Hs + 0.5) {
      P.shaftHeight = Math.ceil(need / 10) * 10;
      g = pumpGeom(P);
      notes.push(`泵軸心高自動加大為 ${Math.round(g.Hs)} mm（${why.join('、')}）`);
    }
  }
  const fHalf = g.halfW + g.fMargin; // 混凝土基礎半寬 (X)
  const fz0 = g.baseZ0 - g.fMargin; // 混凝土基礎朝吸入側的那一面 (Z)

  // ---------------- 吐出口幾何（泵間距的最小值要用到，所以先算） ----------------
  const dN = P.disNps;
  const dNz = P.disNozzle;
  const big = dN >= BIG_DISCHARGE;
  const hasDisRed = dN !== dNz;
  const ds = spec(dN);
  const Rd = elbowR(dN);
  const spool = 250; // 彎頭後的短管，用來接壓力計
  const runY = g.Hd + spec(dNz).hubY + (hasDisRed ? spec(Math.max(dN, dNz)).redH : 0) + Rd; // 斜走段中心高
  // 斜走方向：3"～6" 往吸入側 (−X, −Z)；≥ 8" 往馬達側 (−X, +Z)
  const DIAG = new THREE.Vector3(-1, 0, big ? 1 : -1).normalize();

  // off = 立管（≥ 8" 是落地段）中心線相對泵中心往 −X 的距離
  let off;
  let lowY = 0; // ≥ 8"：落地水平段中心高
  let ownGap = null; // 3"～6"：立管彎頭支撐中心 ↔ 自己基礎的實際淨距
  if (!big) {
    // 3"～6"：立管位置的規則（不是 comment01/001 的 600 MIN，那個量的是鄰泵基礎，固定 NEIGHBOR_GAP，見 gapChecks）——
    // 立管彎頭支撐中心離自己的混凝土基礎（最近的邊或角）留 riserOwnGap（可調）。
    // 立管在泵中心的 (−off, −off)；離基礎的距離隨 off 單調變大，用二分法求 off。
    const gapAt = (o) => Math.hypot(Math.max(0, o - fHalf), Math.max(0, o + fz0));
    let lo = 0;
    let hi = 20000;
    for (let i = 0; i < 60; i++) {
      const m = (lo + hi) / 2;
      if (gapAt(m) < P.riserOwnGap) lo = m;
      else hi = m;
    }
    off = hi;
    const offMin = (Rd + spool + ds.hubY + ds.check + ds.hubY + Rd + 50) * Math.SQRT1_2;
    if (off < offMin) {
      off = offMin;
      notes.push(`吐出斜走段要放得下逆止閥，立管外移；立管支撐 ↔ 自己基礎淨距變成 ${Math.round(gapAt(off))} mm`);
    }
    ownGap = gapAt(off);
  } else {
    // ≥ 8"（over 8in 平面圖 + comment_01）：泵頂出口 → 斜走往馬達側 → 沿基礎側面往下
    //   → BOP lowRunBOP 的水平段往吸入側走（逆止閥 + 300 直管含排放）→ 立管（閘閥）上到吐出集管。
    // 落地水平段的管外壁離基礎側面 lowRunClear → 中心線離泵中心 off
    off = fHalf + P.lowRunClear + radius(dN);
    const offMin = (2 * Rd + spool + 50) * Math.SQRT1_2; // 斜走段：彎頭 + 短管(PI) + 彎頭
    if (off < offMin) {
      off = offMin;
      notes.push(`吐出斜走段太短，落地段外移；離基礎淨距變成 ${Math.round(off - fHalf - radius(dN))} mm`);
    }
    const dropNeed = 2 * Rd + 50; // 往下段只有上下兩個彎頭
    // BOP 自動留在放得下的範圍：下限＝排放閥放得下；上限＝往下段放得下兩個彎頭
    const bopMax = Math.floor((runY - radius(dN) - dropNeed) / 10) * 10;
    if (P.lowRunBOP < bopMin) {
      P.lowRunBOP = bopMin;
      notes.push(`落地段 BOP 自動加大為 ${bopMin} mm（排放閥放得下，管帽底離地 ≥ 50）`);
    } else if (P.lowRunBOP > bopMax) {
      P.lowRunBOP = bopMax;
      notes.push(`落地段 BOP 自動降為 ${bopMax} mm（往下段放得下兩個彎頭）`);
    }
    lowY = P.lowRunBOP + radius(dN);
    if (runY - lowY < dropNeed) {
      warn(`吐出管從 EL ${Math.round(runY)} 落到 BOP ${P.lowRunBOP} 只有 ${Math.round(runY - lowY)} mm，放不下兩個彎頭（需要 ${Math.round(dropNeed)} mm）`);
    }
  }

  // ---------------- 吸入側尺寸 ----------------
  const sN = P.sucNps;
  const sNz = P.sucNozzle;
  const hasSucRed = sN !== sNz;
  // 偏心異徑管「頂平」：管頂與泵吸入口管頂齊平，避免積氣 → 管中心比泵軸心低 (r管 − r口)
  const yS = g.Hs - (radius(sN) - radius(sNz));
  const ss = spec(sN);
  // 過濾器（SuctionLine 圖，使用者確認）：
  //   T 型：在轉角兼當彎頭（comment01/002、003）；入口短管、出口支管都是對焊端（Reference/Strainer T_03）
  //   Y 型、籃式：轉角改用 90° 彎頭，過濾器串在支管上（Y 型濾網腳朝下；籃式本體直立、頂蓋朝上）
  // 支管：T 型 → 350 直管；或 彎頭 → 法蘭 → Y／籃式 → 法蘭 → 350 直管。再 → 偏心異徑管 → 5D 直管 → 法蘭 → 泵
  const sType = P.strainerType ?? 'T';
  const isT = sType === 'T';
  const Rs = elbowR(sN);
  const straightAfterTs = 350;
  const fiveDLen = fiveD(sNz);
  const cornerLen = isT ? ss.teeC : Rs; // 轉角中心 → 支管側的對焊端（T 型：三通支管端）
  const strainerLen = isT ? 0 : ss.hubY + strainerFTF(sType, sN) + ss.hubY; // 焊頸法蘭 → Y／籃式 → 焊頸法蘭
  const branchLen = cornerLen + strainerLen + straightAfterTs + (hasSucRed ? spec(Math.max(sN, sNz)).redH : 0) + fiveDLen + spec(sNz).hubY;
  const zH = g.zSuc - branchLen; // 吸入集管中心線 = 最小值（支管沒有多餘直管）

  // 吸入配置（支管都一樣）：
  //   水平：集管與泵吸入口頂平。中央三通 → 閘閥（在集管上）→ 轉角（comment01/003）。
  //         閘閥位置：T、Y 緊靠轉角；籃式緊靠中央三通（SuctionPipe_BucketStrainer）
  //   垂直：集管在上方、與吐出集管同高（SuctionLine/SuctionPipe_Vertical，使用者確認）。
  //         中央三通（進水由上方接入）→ 集管 → 彎頭往下 → 落管（閘閥在底部，閥桿朝 −Z）→ 底部彎頭。
  //         T 型：落管在泵中心線的 +X 側 dropOff，底部彎頭轉 −X 直接焊 T 型過濾器入口短管（蓋板朝 −X）。
  //         Y、籃式：落管在泵中心線上（dropOff＝0），底部彎頭直接轉向泵（兼當轉角）。
  const vert = P.sucLayout === 'vertical';
  const dropOff = vert && isT ? tStrainer(sN).Lin + Rs : 0; // 過濾器中心 → 入口短管端（焊在底部彎頭上）→ 底部彎頭交點
  const dropMin = yS + Rs + ss.hubY + ss.gate + ss.hubY + Rs + 100; // 落管放得下閘閥與上下彎頭

  // 集管高度：吐出立管要放得下閘閥（3"～6" 從斜走段算起；≥ 8" 從落地段算起）；垂直吸入時吸入落管也要放得下
  const riserMin = (big ? lowY : runY) + Rd + ds.hubY + ds.gate + ds.hubY + Rd + 100;
  let Edh = Math.max(P.disHeaderElev, 2200);
  if (Edh < riserMin) {
    Edh = riserMin;
    notes.push(`吐出集管高度自動加大為 ${Math.round(Edh)} mm（放得下立管上的閘閥）`);
  }
  if (vert && Edh < dropMin) {
    Edh = dropMin;
    notes.push(`集管高度自動加大為 ${Math.round(Edh)} mm（吸入落管放得下閘閥）`);
  }

  // ---------------- 泵間距 ----------------
  // 最小值取下面三個條件的最大者，再進位到 50 mm：
  //   1) 吸入集管左右各放得下：水平＝三通 → 閘閥 → 轉角（T 型過濾器或彎頭）；垂直＝三通 → 直管 → 落管頂彎頭
  //   2) 泵 B 的吐出管（在兩台泵之間）↔ 泵 A 基礎，沿 X 的淨距 ≥ NEIGHBOR_GAP（固定 600）
  //        3"～6"：量到立管彎頭支撐中心（comment01/001）
  //        ≥ 8" ：量到落地段的管外壁（over 8in/comment_02）
  //   3) 吐出集管：兩支立管之間放得下彎頭 + 三通
  const sMinHeader = vert
    ? 2 * (ss.teeC + 50 + Rs)
    : isT
      ? 2 * (ss.teeC + 50 + ss.hubY + ss.gate + ss.hubY + tStrainer(sN).Lin) // 閘閥兩側各一片焊頸法蘭，再焊 T 型過濾器入口短管
      : 2 * (ss.teeC + 50 + ss.hubY + ss.gate + ss.hubY + Rs); // 閘閥兩側各一片焊頸法蘭，轉角是彎頭
  const sMinRiser = off + (big ? radius(dN) : 0) + fHalf + NEIGHBOR_GAP;
  const sMinDisTee = 2 * (Rd + ds.teeC + 50);
  const Smin = Math.ceil(Math.max(sMinHeader, sMinRiser, sMinDisTee) / 50) * 50;
  const S = P.pumpSpacing;
  if (S < Smin) warn(`泵間距 ${S} mm 小於最小值 ${Smin} mm`);
  const xA = -S / 2;
  const xB = S / 2;

  // 儲槽（周邊情境）：出口高度與距離不夠接到吸入集管時自動加大（大管徑的彎頭比較大）
  const Rt = P.tankDia / 2;
  const tankBase = 500;
  // 垂直吸入：進水由上方接到集管中央三通（X＝dropOff，兩支落管正中間），儲槽出口對齊三通，不用出口 X 偏移
  const xN = THREE.MathUtils.clamp(vert ? dropOff : P.tankNozzleOffset, -(Rt - 500), Rt - 500);
  if (vert) notes.push(`垂直吸入：儲槽出口對齊吸入集管三通（X ${Math.round(xN)}），不用「出口 X 偏移」`);
  const shellDz = Math.sqrt(Rt * Rt - xN * xN);
  // 儲槽出口 → 吸入集管三通，沿 +Z 要放得下：
  //   水平：閘閥、法蘭、300 直管、往下與往前兩個彎頭、（橫移段）、三通
  //   垂直：閘閥、法蘭、往下的彎頭（交點在集管中心線上）
  const needZ = vert
    ? ss.gate + ss.hubY + Rs + 100
    : ss.gate + ss.hubY + 300 + 2 * Rs + (Math.abs(xN) > 1 ? 300 + 2 * Rs : 0) + ss.teeC + 100;
  let tankDist = P.tankDist;
  const tankDistMin = needZ + 250 + shellDz - zH;
  if (tankDist < tankDistMin) {
    tankDist = Math.ceil(tankDistMin / 100) * 100;
    notes.push(`儲槽距離自動加大為 ${tankDist} mm（儲槽出口管接得到吸入集管）`);
  }
  const zT = -tankDist;
  const zShell = zT + shellDz;
  const zNoz = zShell + 250;
  let En = Math.max(P.tankNozzleElev, tankBase + 300);
  // 水平：往下落到吸入集管高度的兩個彎頭放得下；垂直：在集管上方轉往下，放得下彎頭與三通支管端
  const EnMin = vert ? Edh + Rs + ss.teeC + 100 : yS + 2 * Rs + 100;
  if (En < EnMin) {
    En = Math.ceil(EnMin / 50) * 50;
    notes.push(`儲槽出口高度自動加大為 ${En} mm（${vert ? '從上方接到吸入集管' : '落到吸入集管的兩個彎頭放得下'}）`);
  }
  const tank = { Rt, zT, xN, zShell, zNoz, En, base: tankBase, H: Math.max(5000, 1.2 * P.tankDia) };

  // 「最小佔用空間」面板滑鼠移到項目上時要標尺寸的構件（構件的點在可撓管定長後會一起平移，所以記構件本身）
  const markA = { tag: 'P-101A', xP: xA };
  const markB = { tag: 'P-101B', xP: xB };
  const lastPiece = (b) => b.line.pieces[b.line.pieces.length - 1];

  // 吸入支管（從集管三通往泵）：
  //   水平：閘閥（在集管上，閥桿朝上）→ 轉角 → 支管
  //   垂直：集管 → 落管頂彎頭 → 閘閥（落管底部，閥桿朝 −Z）→ 底部彎頭 → 支管
  //   轉角：T 型過濾器兼當彎頭；Y 型、籃式用彎頭，過濾器串在支管上
  //   350 直管上的小口徑：T 型垂直＝壓力計（朝上）＋排放（朝下）；Y 型、籃式＝壓力計（過濾器本身有排放）
  // 回傳 { pg, drain }：壓力計、排放支管口（沒有時為 null）
  const sucBranch = (b, xp, mark) => {
    let pg = null;
    let drain = null;
    if (!vert) {
      if (sType === 'basket') b.valve('gate', { stem: DIR.U }).flex(); // 籃式：閘閥緊靠中央三通
      else b.flex().valve('gate', { stem: DIR.U }); // T、Y：閘閥緊靠轉角
      if (!isT) b.turn(xp, DIR.S); // 轉角彎頭
    } else {
      b.flex().turn(xp + dropOff, DIR.D);
      mark.dropTop = lastPiece(b);
      b.flex().valve('gate', { stem: DIR.N });
      b.turn(yS, isT ? DIR.W : DIR.S); // T：轉 −X 接過濾器；Y、籃式：直接轉向泵
      mark.dropBottom = lastPiece(b);
    }
    if (isT) b.tStrainerTurn(xp, DIR.S);
    else b.strainer(sType);
    b.pipe(straightAfterTs);
    mark.tsStraight = lastPiece(b);
    if (isT && vert) {
      // 壓力計離過濾器側 1/3、排放離過濾器側 2/3（tap 的距離從直管末端往回量）
      pg = b.tap((straightAfterTs * 2) / 3, DIR.U, 0.75);
      drain = b.tap(straightAfterTs / 3, DIR.D, DRAIN_NPS);
    } else if (!isT) {
      pg = b.tap(straightAfterTs / 2, DIR.U, 0.75);
    }
    if (hasSucRed) b.reducer(sNz, { flat: DIR.U });
    b.pipe(fiveDLen);
    mark.fiveD = lastPiece(b);
    b.endAt(g.zSuc);
    return { pg, drain };
  };

  const L1 = mk({ id: 'P-1001', nps: sN, service: 'suction', color: LINE_COLORS['P-1001'] });
  const b1 = new RouteBuilder(L1, warn).start(new THREE.Vector3(xN, En, zNoz), DIR.S);
  b1.zone = 'ext'; // 儲槽 → 吸入集管這段不算泵組空間
  b1.valve('gate', { stem: DIR.U }); // 儲槽出口隔離閥，直接鎖在儲槽管口上
  let portA;
  if (!vert) {
    b1.turnAfter(300, DIR.D);
    b1.turn(yS, DIR.S);
    if (Math.abs(xN) > 1) {
      b1.turnAfter(300, xN > 0 ? DIR.W : DIR.E);
      b1.turn(0, DIR.S);
    }
    b1.flex(); // 接到三通前的直管仍屬外部管段
    b1.zone = 'pump';
    portA = b1.tee(zH, { mode: 'fromBranch', out: DIR.E });
  } else {
    // 從上方接入：沿 +Z 走到集管上方，往下接中央三通（三通支管口朝上）
    b1.flex().turn(zH, DIR.D);
    b1.flex();
    b1.zone = 'pump';
    portA = b1.tee(Edh, { mode: 'fromBranch', out: DIR.E });
  }
  const sucTapsB = sucBranch(b1, xB, markB);

  const L2 = mk({ id: 'P-1002', nps: sN, service: 'suction', color: LINE_COLORS['P-1002'] });
  const b2 = new RouteBuilder(L2, warn).startAt(portA);
  const sucTapsA = sucBranch(b2, xA, markA);

  // ---------------- 吐出側 ----------------
  // 3"～6"：泵頂吐出口 → 擴徑 → 彎頭轉水平 → 45° 斜走段（短管 PI、逆止閥）→ 彎頭朝上 → 閘閥（立管）→ 吐出集管
  // ≥ 8" ：泵頂吐出口 → 擴徑 → 彎頭轉水平 → 45° 斜走往馬達側（短管 PI）→ 往下
  //        → BOP 500 水平段往吸入側（逆止閥、300 直管 + 排放）→ 立管（閘閥）→ 吐出集管
  // 兩種都往 −X 斜走，兩台泵相同。
  const xRA = xA - off; // 泵 A 立管（外側）
  const xRB = xB - off; // 泵 B 立管（兩台泵之間）
  // 往製程區的三通：盡量放在兩台泵正中間 (X = 0)；放不下就夾在兩支立管之間
  const teeGap = Rd + ds.teeC + 50;
  let xTee = THREE.MathUtils.clamp(0, xRA + teeGap, xRB - teeGap);
  if (xRA + teeGap > xRB - teeGap) {
    xTee = (xRA + xRB) / 2;
    warn('吐出集管：兩支立管太近，彎頭與三通重疊（請加大泵間距）');
  }

  // 壓力計 PI 接在斜走段的短管上，方向與斜走段垂直
  const PI_DIR = new THREE.Vector3(1, 0, big ? 1 : -1).normalize();
  // 回傳 { pi: 壓力計支管口, drain: 排放支管口（只有 ≥ 8"）}
  const disOutlet = (b, xRiser, mark) => {
    if (hasDisRed) b.reducer(dN);
    b.turnAfter(0, DIAG);
    b.pipe(spool);
    const pi = b.tap(spool / 2, PI_DIR, 0.75);
    let drain = null;
    if (!big) {
      // 3"～6"：逆止閥在斜走段（水平，閥蓋朝上）→ 彎頭朝上 → 閘閥在立管（閥桿朝 −Z）
      b.valve('check', { stem: DIR.U });
      b.turn(xRiser, DIR.U);
      mark.riserBottom = lastPiece(b);
      b.valve('gate', { stem: DIR.N });
    } else {
      // ≥ 8"：沿基礎側面往下，落到 BOP 再水平往吸入側走
      b.turn(xRiser, DIR.D);
      b.turn(lowY, DIR.N);
      mark.lowStart = lastPiece(b);
      // 逆止閥在水平段（閥蓋朝上）→ 300 直管，中間往下開 1-1/2" 排放口
      b.valve('check', { stem: DIR.U });
      b.pipe(DRAIN_SPOOL);
      mark.drainSpool = lastPiece(b);
      drain = b.tap(DRAIN_SPOOL / 2, DIR.D, DRAIN_NPS);
      // 立管往上接吐出集管；閘閥在立管（閥桿朝 −Z，與 3"～6" 相同）
      b.turnAfter(0, DIR.U);
      mark.riserBottom = lastPiece(b);
      b.valve('gate', { stem: DIR.N });
    }
    return { pi, drain };
  };

  const L4 = mk({ id: 'P-2002', nps: dN, service: 'discharge', color: LINE_COLORS['P-2002'] });
  const b4 = new RouteBuilder(L4, warn).start(new THREE.Vector3(xB, g.Hd, 0), DIR.U, { nps: dNz });
  const outB = disOutlet(b4, xRB, markB);
  b4.turn(Edh, DIR.W);
  markB.riserTop = lastPiece(b4);
  const portH = b4.tee(xTee, { mode: 'toBranch', out: DIR.U });
  b4.zone = 'ext'; // 三通之後往製程區，不算泵組空間
  // 三通支管往上留一段短管，末端是往製程區的界區接點（不畫管架）
  b4.pipe(TO_PROCESS_STUB);
  const toProcess = b4.end().point;

  const L3 = mk({ id: 'P-2001', nps: dN, service: 'discharge', color: LINE_COLORS['P-2001'] });
  const b3 = new RouteBuilder(L3, warn).start(new THREE.Vector3(xA, g.Hd, 0), DIR.U, { nps: dNz });
  const outA = disOutlet(b3, xRA, markA);
  b3.turn(Edh, DIR.E);
  markA.riserTop = lastPiece(b3);
  b3.endAt(portH.point.x, { flanged: false });

  // 壓力計 (PI)：3/4" 短管 + 根部閥 + 壓力計。等主管線都定位後再畫。
  // 根部閥的閥桿要與短管垂直：吐出 PI 是水平短管，閥桿朝上；垂直吸入的 PI 短管朝上，閥桿朝 −X
  const mkPI = (id, port, parent, stem = DIR.U) => {
    if (!port) return null;
    const l = mk({ id, nps: 0.75, service: 'instrument', color: parent.color, colorKey: parent.id });
    new RouteBuilder(l, warn).startAt(port).pipe(80).valve('gate', { stem }).pipe(60).gauge();
    return l;
  };
  const piA = mkPI('I-2001', outA.pi, L3);
  const piB = mkPI('I-2002', outB.pi, L4);
  mkPI('I-1002', sucTapsA.pg, L2, DIR.W);
  mkPI('I-1001', sucTapsB.pg, L1, DIR.W);

  // 排放：1-1/2" 短管 + 閘閥 + 短管 + 管帽，往下。閥桿朝 −X
  //   ≥ 8" 吐出（comment_01）：落地段止回閥後的 300 直管；垂直吸入：過濾器後的 350 直管
  const mkDrain = (id, port, parent) => {
    if (!port) return;
    const l = mk({ id, nps: DRAIN_NPS, service: 'drain', color: parent.color, colorKey: parent.id });
    const end = new RouteBuilder(l, warn).startAt(port).pipe(60).valve('gate', { stem: DIR.W }).pipe(40).cap();
    if (end.point.y < 50) {
      const hint = parent.service === 'discharge'
        ? `落地段 BOP 至少要 ${Math.ceil((P.lowRunBOP + 50 - end.point.y) / 10) * 10} mm`
        : '請加高泵軸心';
      warn(`${l.tag}：排放閥放不下（管帽底離地要 ≥ 50 mm），${hint}`);
    }
  };
  mkDrain('D-2001', outA.drain, L3);
  mkDrain('D-2002', outB.drain, L4);
  mkDrain('D-1002', sucTapsA.drain, L2);
  mkDrain('D-1001', sucTapsB.drain, L1);

  // ---------------- 管支撐 ----------------
  // 低處水平直管（中心高 < 2 m）下方放立柱；先試中點，撞到下方管線或泵基礎就沿管子換位置，都不行就不放。
  // 高處的吐出集管不放直立支撐（comment01/001），改由立管底部的彎頭支撐承載。
  const supports = postSupports(lines, [pumpFootprint(xA, g), pumpFootprint(xB, g)]);

  // 彎頭支撐：立柱從地面頂到彎頭外弧，位置在垂直段中心線正下方。
  // 只放在「垂直段在上面」的彎頭：立管底部（水平 → 往上），以及 ≥ 8" 落地段底部（往下 → 水平）。
  const ownPump = new Map([[L3, 'P-101A'], [L4, 'P-101B']]);
  const elbowSupports = [];
  for (const l of [L3, L4]) {
    for (const el of l.pieces) {
      if (el.kind !== 'elbow') continue;
      const atBottom = (el.dir2.y > 0.9 && Math.abs(el.dir.y) < 0.1) || (el.dir.y < -0.9 && Math.abs(el.dir2.y) < 0.1);
      if (!atBottom) continue;
      const r = radius(el.nps);
      const top = el.pts.pi.y + el.R - Math.sqrt((el.R + r) ** 2 - el.R ** 2);
      const horiz = Math.abs(el.dir.y) < 0.1 ? el.dir : el.dir2;
      const sp = { type: 'elbow', line: l, own: ownPump.get(l), nps: el.nps, dir: horiz.clone(), x: el.pts.pi.x, z: el.pts.pi.z, bottom: 0, top, zone: 'pump' };
      supports.push(sp);
      elbowSupports.push(sp);
    }
  }
  // 垂直吸入：落管底部彎頭（往下 → 水平）下方也放彎頭支撐。上方的吸入集管不放直立支撐。
  // 這兩支不算淨距檢查（淨距是吐出管的規則）。
  if (vert) {
    for (const [l, mark] of [[L2, markA], [L1, markB]]) {
      const el = mark.dropBottom;
      const r = radius(el.nps);
      const top = el.pts.pi.y + el.R - Math.sqrt((el.R + r) ** 2 - el.R ** 2);
      supports.push({ type: 'elbow', line: l, nps: el.nps, dir: el.dir2.clone(), x: el.pts.pi.x, z: el.pts.pi.z, bottom: 0, top, zone: 'pump' });
    }
  }
  // 吐出管 ↔ 鄰泵基礎的淨距（都只量鄰泵的基礎；自己的基礎由立管位置的規則保證）：
  //   3"～6"：鄰泵基礎側面 ↔ 彎頭支撐中心，沿 X（泵排列方向）量（comment01/001、comment_03）。
  //          支撐在基礎北邊外面，所以尺寸線畫在基礎北邊往內 150 處，再從支撐中心拉延伸線
  //   ≥ 8" ：落地段（兩個底部彎頭之間）的管外壁 ↔ 鄰泵基礎（comment_02）。落地段與基礎的 Z 範圍重疊，也是沿 X
  //   gapChecks：{ line, what, pump, gap, from: 管側的點, near: 基礎上的點, origin: 量測點（延伸線起點） }
  const foundations = [
    { tag: 'P-101A', ...pumpFootprint(xA, g) },
    { tag: 'P-101B', ...pumpFootprint(xB, g) },
  ];
  const nearOnRect = (x, z, f) => ({ x: THREE.MathUtils.clamp(x, f.x0, f.x1), z: THREE.MathUtils.clamp(z, f.z0, f.z1) });
  const gapChecks = [];
  for (const f of foundations) {
    if (!big) {
      for (const sp of elbowSupports) {
        if (sp.own === f.tag) continue;
        const faceX = sp.x > f.x1 ? f.x1 : f.x0;
        const zc = THREE.MathUtils.clamp(sp.z, f.z0 + 150, f.z1 - 150);
        gapChecks.push({
          line: sp.line, what: '彎頭支撐', pump: f.tag, gap: Math.abs(sp.x - faceX),
          from: { x: sp.x, z: zc }, near: { x: faceX, z: zc }, origin: { x: sp.x, z: sp.z },
        });
      }
      continue;
    }
    for (const l of [L3, L4]) {
      if (ownPump.get(l) === f.tag) continue;
      const [s0, s1] = elbowSupports.filter((sp) => sp.line === l);
      const r = radius(dN);
      let best = null;
      for (let i = 0; i <= 40; i++) {
        const x = THREE.MathUtils.lerp(s0.x, s1.x, i / 40);
        const z = THREE.MathUtils.lerp(s0.z, s1.z, i / 40);
        const n = nearOnRect(x, z, f);
        const dc = Math.hypot(x - n.x, z - n.z);
        if (!best || dc < best.dc) best = { dc, x, z, n };
      }
      const k = best.dc > 0 ? r / best.dc : 0;
      const from = { x: best.x + (best.n.x - best.x) * k, z: best.z + (best.n.z - best.z) * k };
      gapChecks.push({ line: l, what: '吐出管外壁', pump: f.tag, gap: best.dc - r, from, near: best.n, origin: from });
    }
  }
  const gapMin = gapChecks.reduce((m, c) => (c.gap < m.gap ? c : m));
  const minGap = gapMin.gap;
  const gapViolations = gapChecks.filter((c) => c.gap < NEIGHBOR_GAP - 0.5);
  for (const c of gapViolations) {
    warn(`${c.line.tag} 的${c.what}離 ${c.pump} 基礎只有 ${Math.round(c.gap)} mm（要求 ≥ ${NEIGHBOR_GAP} mm），請加大泵間距`);
  }
  // ≥ 8"：落地水平段管外壁 ↔ 自己的泵基礎實際淨距
  const lowClear = big ? off - fHalf - radius(dN) : null;

  return {
    lines,
    supports,
    warnings,
    notes,
    pump: g,
    xA,
    xB,
    zH,
    Edh,
    tank,
    toProcess,
    gauges: [piA, piB],
    tankLine: L1,
    // 給「最小佔用空間」面板用的設計數值
    design: {
      pumpType: 'end-top',
      rating: P.rating,
      S,
      Smin,
      headerDist: -zH,
      branchLen,
      fiveDLen,
      straightAfterTs,
      riserOffset: off,
      big,
      lowRunBOP: P.lowRunBOP,
      lowClear,
      supportGap: minGap,
      supportGapReq: NEIGHBOR_GAP,
      ownGap,
      ownGapSet: P.riserOwnGap,
      gapViolations,
      gapMin,
      Edh,
      foundations,
      lowY,
      fHalf,
      vert,
      dropOff,
      strainerType: sType,
      marks: [markA, markB], // 滑鼠移到面板項目上時，標尺寸用的構件
    },
  };
}

