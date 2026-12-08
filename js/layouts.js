import * as THREE from 'three';
import { setRating, DISCHARGE_NPS, TO_PROCESS_STUB, spec, tStrainer, strainerFTF, radius, elbowR, fiveD, npsLabel } from './pipeSpec.js';
import { DIR, PipeLine, RouteBuilder } from './route.js';
import { LINE_COLORS, pumpGeom, pumpFootprint, postSupports, buildLayoutEndTop } from './layout.js';

// ════════════════════════════════════════════════════════════════════
// layouts —— 依泵型式分派排管規則；頂吸頂吐（top-top）的規則在這裡
// ════════════════════════════════════════════════════════════════════

// 兩台泵基礎之間的最小通道（頂吸頂吐）。估計值，尚未經使用者確認；
// 端吸頂吐的 NEIGHBOR_GAP（使用者確認）量的是吐出管支撐，頂吸頂吐的吐出管直立在泵上方、沒有彎頭支撐，所以不能直接套用。
export const TT_FOUNDATION_GAP = 600;

export function buildLayout(input) {
  return input.pumpType === 'top-top' ? buildLayoutTopTop(input) : buildLayoutEndTop(input);
}

// 頂吸頂吐（Top-suction / Top-discharge）排管規則 —— 以下全部是依一般配管實務推出的「建議規則」，未經使用者確認：
//   吸入：儲槽 → 閘閥 → 吸入集管（水平，沿 X）→ 中央三通 → 兩側閘閥 → 轉角（T 型過濾器兼當轉角／Y、籃式用彎頭）
//         → 350 直管（壓力計）→ 沿 +Z 走到泵吸入口正上方 → 彎頭往下 → 異徑管 → 5D 直管 → 法蘭 → 泵吸入口（朝上）。
//         集管高度由「落管放得下 異徑管 + 5D + 法蘭」反推（最小值，不是參數）。
//   吐出：泵吐出口（朝上）→ 異徑管（放大）→ 逆止閥 → 閘閥 → 直管（壓力計）→ 彎頭 → 吐出集管（沿 X，在吐出口正上方的 Z）→ 三通 → 往製程區。
//         立管就在泵正上方，沒有斜走段，所以不分 3"～6"／≥ 8"。
//   還沒做：排放口、管支撐（立管與高處吸入集管直接由泵管口承載，要另外確認支撐方式）。
export function buildLayoutTopTop(input) {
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

  const P = { ...input, pumpType: 'top-top' };
  if (!DISCHARGE_NPS.includes(P.disNps)) warn(`吐出管 ${npsLabel(P.disNps)} 沒有對應的配管形式`);
  if (P.disNozzle > P.disNps) {
    notes.push(`泵吐出口 ${npsLabel(P.disNozzle)} 大於吐出管，改為 ${npsLabel(P.disNps)}`);
    P.disNozzle = P.disNps;
  }
  if (P.sucLayout === 'vertical') notes.push('Top-Top只有水平集管一種吸入配置，「垂直落管」不適用');

  const g = pumpGeom(P);
  if (g.Hs > P.shaftHeight) notes.push(`泵軸心高自動加大為 ${Math.round(g.Hs)} mm（泵殼放得下底座）`);
  const fHalf = g.halfW + g.fMargin;
  const Hn = g.Hd; // 吸入、吐出口法蘭面高程（同高）
  const zs = g.zSuc; // 吸入口中心線 Z
  const zd = g.zDis; // 吐出口中心線 Z

  // ---------------- 吐出側尺寸 ----------------
  const dN = P.disNps;
  const dNz = P.disNozzle;
  const hasDisRed = dN !== dNz;
  const ds = spec(dN);
  const Rd = elbowR(dN);
  const spool = 250; // 閘閥後的短管，用來接壓力計
  const redD = hasDisRed ? spec(Math.max(dN, dNz)).redH : 0;
  // 立管：口法蘭 →（異徑管）→ 逆止閥 → 閘閥 → 焊頸法蘭 → 短管 → 100 可撓管 → 彎頭
  const riserMin =
    Hn + (hasDisRed ? spec(dNz).hubY + redD + ds.hubY : 0) + ds.check + ds.gate + ds.hubY + spool + 100 + Rd;

  // ---------------- 吸入側尺寸 ----------------
  const sN = P.sucNps;
  const sNz = P.sucNozzle;
  const hasSucRed = sN !== sNz;
  const ss = spec(sN);
  const sType = P.strainerType ?? 'T';
  const isT = sType === 'T';
  const Rs = elbowR(sN);
  const straightAfterTs = 350;
  const fiveDLen = fiveD(sNz);
  const sucRed = hasSucRed ? spec(Math.max(sN, sNz)).redH : 0;
  const cornerLen = isT ? ss.teeC : Rs;
  const strainerLen = isT ? 0 : ss.hubY + strainerFTF(sType, sN) + ss.hubY;
  const dropFlex = 100; // 落管上，彎頭與異徑管之間留的可撓管
  // 集管中心高 = 落到吸入口法蘭面所需的高度（最小值）
  const yS = Hn + Rs + dropFlex + sucRed + fiveDLen + spec(sNz).hubY;
  const hFlex = 100; // 水平支管末端、落管頂彎頭之前留的可撓管
  const branchLen = cornerLen + strainerLen + straightAfterTs + hFlex + Rs; // 集管中心線 → 吸入口中心線（Z）
  const zH = zs - branchLen;

  let Edh = Math.max(P.disHeaderElev, 2200);
  if (Edh < riserMin) {
    Edh = Math.ceil(riserMin / 10) * 10;
    notes.push(`吐出集管高度自動加大為 ${Edh} mm（放得下立管上的逆止閥與閘閥）`);
  }

  // ---------------- 泵間距 ----------------
  // 最小值取下面三個條件的最大者，再進位到 50 mm：
  //   1) 吸入集管左右各放得下：三通 → 閘閥 → 轉角（與端吸水平集管相同）
  //   2) 兩台泵基礎之間 ≥ TT_FOUNDATION_GAP（估計值）
  //   3) 吐出集管：兩支立管之間放得下彎頭 + 三通
  const sMinHeader = isT
    ? 2 * (ss.teeC + 50 + ss.hubY + ss.gate + ss.hubY + tStrainer(sN).Lin)
    : 2 * (ss.teeC + 50 + ss.hubY + ss.gate + ss.hubY + Rs);
  const sMinFound = 2 * fHalf + TT_FOUNDATION_GAP;
  const sMinDisTee = 2 * (Rd + ds.teeC + 50);
  const Smin = Math.ceil(Math.max(sMinHeader, sMinFound, sMinDisTee) / 50) * 50;
  const S = P.pumpSpacing;
  if (S < Smin) warn(`泵間距 ${S} mm 小於最小值 ${Smin} mm`);
  const xA = -S / 2;
  const xB = S / 2;

  // ---------------- 儲槽 ----------------
  const Rt = P.tankDia / 2;
  const tankBase = 500;
  const xN = THREE.MathUtils.clamp(P.tankNozzleOffset, -(Rt - 500), Rt - 500);
  const shellDz = Math.sqrt(Rt * Rt - xN * xN);
  // 儲槽出口 → 吸入集管三通：閘閥、法蘭、300 直管、往下與往前兩個彎頭、（橫移段）、三通
  const needZ = ss.gate + ss.hubY + 300 + 2 * Rs + (Math.abs(xN) > 1 ? 300 + 2 * Rs : 0) + ss.teeC + 100;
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
  const EnMin = yS + 2 * Rs + 100; // 吸入集管比泵管口高，儲槽出口要更高才落得下來
  if (En < EnMin) {
    En = Math.ceil(EnMin / 50) * 50;
    notes.push(`儲槽出口高度自動加大為 ${En} mm（落到吸入集管的兩個彎頭放得下）`);
  }
  const tank = { Rt, zT, xN, zShell, zNoz, En, base: tankBase, H: Math.max(5000, 1.2 * P.tankDia) };

  const markA = { tag: 'P-101A', xP: xA };
  const markB = { tag: 'P-101B', xP: xB };
  const lastPiece = (b) => b.line.pieces[b.line.pieces.length - 1];

  // 吸入支管（從集管三通往泵）：閘閥（集管上，閥桿朝上）→ 轉角 → 350 直管（壓力計）→ 可撓管 → 彎頭往下 → 異徑管 → 5D → 法蘭
  const sucBranch = (b, xp, mark) => {
    if (sType === 'basket') b.valve('gate', { stem: DIR.U }).flex(); // 籃式：閘閥緊靠中央三通
    else b.flex().valve('gate', { stem: DIR.U }); // T、Y：閘閥緊靠轉角
    if (!isT) b.turn(xp, DIR.S);
    if (isT) b.tStrainerTurn(xp, DIR.S);
    else b.strainer(sType);
    b.pipe(straightAfterTs);
    mark.tsStraight = lastPiece(b);
    const pg = b.tap(straightAfterTs / 2, DIR.U, 0.75);
    b.flex().turn(zs, DIR.D);
    mark.dropTop = lastPiece(b); // 彎頭交點 = 吸入集管中心高
    b.flex();
    if (hasSucRed) b.reducer(sNz); // 垂直段用同心異徑管
    b.pipe(fiveDLen);
    mark.fiveD = lastPiece(b);
    b.endAt(Hn);
    return { pg };
  };

  const L1 = mk({ id: 'P-1001', nps: sN, service: 'suction', color: LINE_COLORS['P-1001'] });
  const b1 = new RouteBuilder(L1, warn).start(new THREE.Vector3(xN, En, zNoz), DIR.S);
  b1.zone = 'ext';
  b1.valve('gate', { stem: DIR.U });
  b1.turnAfter(300, DIR.D);
  b1.turn(yS, DIR.S);
  if (Math.abs(xN) > 1) {
    b1.turnAfter(300, xN > 0 ? DIR.W : DIR.E);
    b1.turn(0, DIR.S);
  }
  b1.flex();
  b1.zone = 'pump';
  const portA = b1.tee(zH, { mode: 'fromBranch', out: DIR.E });
  const sucTapsB = sucBranch(b1, xB, markB);

  const L2 = mk({ id: 'P-1002', nps: sN, service: 'suction', color: LINE_COLORS['P-1002'] });
  const b2 = new RouteBuilder(L2, warn).startAt(portA);
  const sucTapsA = sucBranch(b2, xA, markA);

  // ---------------- 吐出側 ----------------
  const teeGap = Rd + ds.teeC + 50;
  const xTee = THREE.MathUtils.clamp(0, xA + teeGap, xB - teeGap);
  if (xA + teeGap > xB - teeGap) warn('吐出集管：兩支立管太近，彎頭與三通重疊（請加大泵間距）');

  // 回傳壓力計支管口。立管上的閥桿朝 −X（兩台泵相同）
  const disRiser = (b, mark, headerDir) => {
    if (hasDisRed) b.reducer(dN);
    b.valve('check', { stem: DIR.W });
    b.valve('gate', { stem: DIR.W });
    b.pipe(spool);
    const pi = b.tap(spool / 2, DIR.W, 0.75);
    b.flex().turn(Edh, headerDir);
    mark.riserTop = lastPiece(b);
    return { pi };
  };

  const L4 = mk({ id: 'P-2002', nps: dN, service: 'discharge', color: LINE_COLORS['P-2002'] });
  const b4 = new RouteBuilder(L4, warn).start(new THREE.Vector3(xB, Hn, zd), DIR.U, { nps: dNz });
  const outB = disRiser(b4, markB, DIR.W);
  const portH = b4.tee(xTee, { mode: 'toBranch', out: DIR.U });
  b4.zone = 'ext';
  b4.pipe(TO_PROCESS_STUB);
  const toProcess = b4.end().point;

  const L3 = mk({ id: 'P-2001', nps: dN, service: 'discharge', color: LINE_COLORS['P-2001'] });
  const b3 = new RouteBuilder(L3, warn).start(new THREE.Vector3(xA, Hn, zd), DIR.U, { nps: dNz });
  const outA = disRiser(b3, markA, DIR.E);
  b3.endAt(portH.point.x, { flanged: false });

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

  // ---------------- 管支撐 ----------------
  // 只有低處水平直管的立柱；高處吸入集管與吐出立管沒有支撐（待確認）
  const supports = postSupports(lines, [pumpFootprint(xA, g), pumpFootprint(xB, g)]);

  const foundations = [
    { tag: 'P-101A', ...pumpFootprint(xA, g) },
    { tag: 'P-101B', ...pumpFootprint(xB, g) },
  ];
  // 兩台泵基礎之間的通道：沿 X 量，放在泵軸中心線 (Z = 0)
  const gapX0 = xA + fHalf;
  const gapX1 = xB - fHalf;
  const gap = gapX1 - gapX0;
  const gapPt = (x) => ({ x, z: 0 });
  const gapMin = { gap, from: gapPt(gapX1), near: gapPt(gapX0), origin: gapPt(gapX1) };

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
    design: {
      pumpType: 'top-top',
      rating: P.rating,
      S,
      Smin,
      headerDist: -zH,
      branchLen,
      fiveDLen,
      straightAfterTs,
      riserOffset: 0,
      big: false,
      lowRunBOP: P.lowRunBOP,
      lowClear: null,
      supportGap: gap,
      supportGapReq: TT_FOUNDATION_GAP,
      ownGap: null,
      ownGapSet: P.riserOwnGap,
      gapViolations: [], // 間距不足已由「泵間距小於最小值」的 warning 與自動回到 Smin 處理
      gapMin,
      Edh,
      foundations,
      lowY: 0,
      fHalf,
      vert: false,
      dropOff: 0,
      strainerType: sType,
      yS,
      nozzleSpacing: g.nzC,
      marks: [markA, markB],
    },
  };
}
