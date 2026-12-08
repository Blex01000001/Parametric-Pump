import * as THREE from 'three';
import { spec } from './pipeSpec.js';
import { Solid } from './solid.js';

// ════════════════════════════════════════════════════════════════════
// equipment
// ════════════════════════════════════════════════════════════════════

export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const AX = V(1, 0, 0);

// 設備配色參考 Plamo：泵殼藍綠、馬達藍灰、底座與基礎淺灰；霧面、不反光
export function createEquipmentMaterials() {
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, ...o });
  return {
    pump: std('#3d8db0'),
    flange: std('#c9ced2'),
    motor: std('#5d7f94'),
    guard: std('#9fb2bf'),
    base: std('#c3c9cd'),
    concrete: std('#d9dbd8', { roughness: 0.95 }),
    tank: std('#b7bec5'),
    steel: std('#a9b6c1'),
    clearance: new THREE.MeshStandardMaterial({ color: '#ecd9a0', transparent: true, opacity: 0.3, depthWrite: false, roughness: 1, metalness: 0 }),
    clearanceEdge: new THREE.LineBasicMaterial({ color: '#b8964a' }),
  };
}

// 臥式泵 + 馬達 + 底座 + 基礎。端吸頂吐（End-suction / top-discharge）：吸入口在殼體 −Z 端面；
// 頂吸頂吐（Top-suction / top-discharge）：兩個管口都在殼體頂部，沿 Z 前後排（外形為估算，非廠商資料）
export function pump(group, M, xp, g, P, tag) {
  const tt = g.type === 'top-top';
  const S = new Solid(group, M.pump, { equip: { tag, desc: `離心泵（${tt ? 'Top-Top' : 'End-Top'}）· 吸入 ${P.sucNozzle}" / 吐出 ${P.disNozzle}"` } });
  const { Rv, Wv, Hs, Hd, zSuc, motorR, zBrg0, zBrg1, zMot0, zMot1, zEnd, foundH, baseTop, halfW } = g;
  const z0 = g.baseZ0;
  const z1 = g.baseZ1;

  // 混凝土基礎與鋼底座
  const fm = g.fMargin;
  S.boxMinMax(xp - halfW - fm, xp + halfW + fm, 0, foundH, z0 - fm, z1 + fm, M.concrete);
  S.boxMinMax(xp - halfW, xp + halfW, foundH, baseTop, z0, z1, M.base);

  // 泵殼（蝸殼）與吸入、吐出管口
  const sn = spec(P.sucNozzle);
  const dn = spec(P.disNozzle);
  S.cyl(V(xp, Hs, -Wv / 2), V(xp, Hs, Wv / 2), Rv, Rv, 40);
  S.boxMinMax(xp - Rv * 0.45, xp + Rv * 0.45, baseTop, Hs - Rv * 0.6, -Wv * 0.4, Wv * 0.4, M.pump);
  if (tt) {
    // 兩個朝上的管口：管頸從殼頂長到法蘭面，吸入口在 −Z、吐出口在 +Z
    for (const [z, n] of [[zSuc, sn], [g.zDis, dn]]) {
      S.cyl(V(xp, Hs + Rv * 0.6, z), V(xp, Hd - n.fT, z), (n.OD / 2) * 1.25, (n.OD / 2) * 1.05);
      S.cyl(V(xp, Hd - n.fT, z), V(xp, Hd, z), n.fOD / 2, n.fOD / 2, 32, M.flange);
    }
  } else {
    S.cyl(V(xp, Hs, -Wv / 2 - 40), V(xp, Hs, -Wv / 2), Rv * 0.55, Rv * 0.75, 32);
    S.cyl(V(xp, Hs, -Wv / 2), V(xp, Hs, zSuc + sn.fT), (sn.OD / 2) * 1.12, (sn.OD / 2) * 1.05);
    S.cyl(V(xp, Hs, zSuc), V(xp, Hs, zSuc + sn.fT), sn.fOD / 2, sn.fOD / 2, 32, M.flange);
    S.cyl(V(xp, Hs + Rv * 0.6, 0), V(xp, Hd - dn.fT, 0), (dn.OD / 2) * 1.25, (dn.OD / 2) * 1.05);
    S.cyl(V(xp, Hd - dn.fT, 0), V(xp, Hd, 0), dn.fOD / 2, dn.fOD / 2, 32, M.flange);
  }

  // 軸承架、聯軸器護罩
  S.cyl(V(xp, Hs, zBrg0), V(xp, Hs, zBrg1), Rv * 0.42, Rv * 0.38, 28);
  S.boxMinMax(xp - Rv * 0.3, xp + Rv * 0.3, baseTop, Hs - Rv * 0.3, zBrg1 - 160, zBrg1 - 40, M.pump);
  const guard = new Solid(group, M.guard, S.pick);
  guard.cyl(V(xp, Hs, zBrg1), V(xp, Hs, zMot0), Rv * 0.45, Rv * 0.45, 24);

  // 馬達：機身 + 散熱鰭片 + 風扇罩 + 接線盒 + 底腳
  const m = new Solid(group, M.motor, { equip: { tag: `${tag}-M`, desc: '電動馬達 Motor' } });
  m.cyl(V(xp, Hs, zMot0), V(xp, Hs, zMot1), motorR, motorR, 40);
  m.cyl(V(xp, Hs, zMot0 - 30), V(xp, Hs, zMot0), motorR * 0.9, motorR * 0.9, 40);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    if (Math.sin(a) < -0.6) continue; // 底部不畫鰭片
    const n = V(Math.cos(a), Math.sin(a), 0);
    const c = V(xp, Hs, (zMot0 + zMot1) / 2).addScaledVector(n, motorR + 12);
    m.box(c, [24, zMot1 - zMot0 - 60, 6], n, V(0, 0, 1));
  }
  m.cyl(V(xp, Hs, zMot1), V(xp, Hs, zEnd - 40), motorR * 0.92, motorR * 0.92, 40);
  m.cyl(V(xp, Hs, zEnd - 40), V(xp, Hs, zEnd), motorR * 0.92, motorR * 0.75, 40);
  m.boxMinMax(xp - motorR * 0.45, xp + motorR * 0.45, Hs + motorR - 20, Hs + motorR + motorR * 0.45, zMot0 + 120, zMot0 + 120 + motorR * 0.8, M.motor);
  m.boxMinMax(xp - motorR * 0.85, xp + motorR * 0.85, baseTop, Hs - motorR * 0.6, zMot0 + 80, zMot1 - 80, M.motor);
}

export function tank(group, M, t, P) {
  const S = new Solid(group, M.tank, { equip: { tag: 'T-101', desc: `儲槽 Storage Tank · Ø${P.tankDia} × H${Math.round(t.H)}` } });
  const c = V(0, 0, t.zT);
  S.cyl(c.clone(), V(0, t.base, t.zT), t.Rt + 300, t.Rt + 300, 72, M.concrete);
  S.cyl(V(0, t.base, t.zT), V(0, t.base + t.H, t.zT), t.Rt, t.Rt, 96);
  S.cyl(V(0, t.base + t.H, t.zT), V(0, t.base + t.H + t.Rt * 0.12, t.zT), t.Rt, 200, 96);
  // 殼板環縫線
  for (let y = t.base + 1800; y < t.base + t.H; y += 1800) {
    S.torus(V(0, y, t.zT), t.Rt + 3, 8, AX, V(0, 0, -1), Math.PI * 2, M.steel);
  }
  // 出口管口與法蘭
  const ns = spec(P.sucNps);
  S.cyl(V(t.xN, t.En, t.zShell - 150), V(t.xN, t.En, t.zNoz - ns.fT), (ns.OD / 2) * 1.05, (ns.OD / 2) * 1.05, 32, M.steel);
  S.cyl(V(t.xN, t.En, t.zNoz - ns.fT), V(t.xN, t.En, t.zNoz), ns.fOD / 2, ns.fOD / 2, 32, M.flange);
  S.cyl(V(t.xN, t.En, t.zShell - 120), V(t.xN, t.En, t.zShell + 10), ns.OD, ns.OD, 32, M.tank);
}

export function buildEquipment(layout, P, M) {
  const group = new THREE.Group();
  const clearance = new THREE.Group();
  group.name = 'equipment';
  const g = layout.pump;
  const tags = [];

  for (const [xp, tag] of [[layout.xA, 'P-101A'], [layout.xB, 'P-101B']]) {
    const unit = new THREE.Group();
    pump(unit, M, xp, g, P, tag);
    unit.traverse((o) => (o.userData.zone = 'pump')); // 算進最小佔用空間
    group.add(unit);
    tags.push({ text: tag, pos: V(xp, g.Hs + g.motorR + 650, (g.zMot0 + g.zMot1) / 2), cls: 'equip' });
    // 馬達抽出 / 維修空間：半透明方塊 + 邊線（Plamo 的維修空間是米色透明方塊）
    const C = new Solid(clearance, M.clearance, null);
    const half = g.motorR + 450;
    const m = C.boxMinMax(xp - half, xp + half, 0, 2300, g.zMot0 - 100, g.zEnd + 1500);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), M.clearanceEdge);
    edges.position.copy(m.position);
    edges.quaternion.copy(m.quaternion);
    clearance.add(edges);
  }

  tank(group, M, layout.tank, P);
  tags.push({ text: 'T-101', pos: V(0, layout.tank.base + layout.tank.H + layout.tank.Rt * 0.12 + 500, layout.tank.zT), cls: 'equip' });

  const tp = layout.toProcess;
  tags.push({ text: '往製程區 TO PROCESS ▴', pos: V(tp.x, tp.y + 450, tp.z), cls: 'note' });

  return { group, clearance, tags };
}

