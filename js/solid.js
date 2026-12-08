import * as THREE from 'three';
import { spec, BUCKET_GASKET, flangeSpec, bucketStrainer, radius, valveStemH, handwheelD } from './pipeSpec.js';

// ════════════════════════════════════════════════════════════════════
// solid
// ════════════════════════════════════════════════════════════════════

export const Y = new THREE.Vector3(0, 1, 0);
export const SEG = 24;
export const _d = new THREE.Vector3();
export const _m = new THREE.Matrix4();

export const perp = (v) => new THREE.Vector3().crossVectors(Math.abs(v.y) < 0.9 ? Y : new THREE.Vector3(1, 0, 0), v).normalize();

// 小型幾何工具：所有形狀都用「兩點之間的圓柱 / 圓錐」組合出來
// mat = 預設材質；m = 這條管線的材質組 { pipe, valve, flange, dark, white }
export class Solid {
  constructor(group, mat, pick, m = null) {
    this.group = group;
    this.mat = mat;
    this.pick = pick;
    this.m = m;
  }

  add(geom, mat = this.mat) {
    const m = new THREE.Mesh(geom, mat);
    m.userData.pick = this.pick;
    this.group.add(m);
    return m;
  }

  cyl(a, b, r1, r2 = r1, seg = SEG, mat) {
    const len = a.distanceTo(b);
    if (len < 0.3) return null;
    const m = this.add(new THREE.CylinderGeometry(r2, r1, len, seg), mat);
    m.position.copy(a).lerp(b, 0.5);
    m.quaternion.setFromUnitVectors(Y, _d.subVectors(b, a).normalize());
    return m;
  }

  disc(face, into, r, t, mat) {
    return this.cyl(face, face.clone().addScaledVector(into, t), r, r, SEG, mat);
  }

  sphere(c, r, mat) {
    const m = this.add(new THREE.SphereGeometry(r, SEG, 12), mat);
    m.position.copy(c);
    return m;
  }

  // 圓環：位於 (ax, ay) 平面，從 ax 方向開始往 ay 方向轉 angle
  torus(center, R, r, ax, ay, angle = Math.PI * 2, mat) {
    const seg = Math.max(8, Math.ceil(angle / (Math.PI / 24)));
    const m = this.add(new THREE.TorusGeometry(R, r, 14, seg, angle), mat);
    const az = new THREE.Vector3().crossVectors(ax, ay);
    m.quaternion.setFromRotationMatrix(_m.makeBasis(ax, ay, az));
    m.position.copy(center);
    return m;
  }

  // 有方向的長方體：size = [沿 ax, 沿 ay, 沿 az]
  box(center, size, ax = new THREE.Vector3(1, 0, 0), ay = Y, mat) {
    const m = this.add(new THREE.BoxGeometry(size[0], size[1], size[2]), mat);
    const az = new THREE.Vector3().crossVectors(ax, ay);
    m.quaternion.setFromRotationMatrix(_m.makeBasis(ax, ay, az));
    m.position.copy(center);
    return m;
  }

  boxMinMax(x0, x1, y0, y1, z0, z1, mat) {
    return this.box(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), [x1 - x0, y1 - y0, z1 - z0], undefined, undefined, mat);
  }
}

// 偏心/同心異徑管：圓柱的各頂點沿平邊方向位移，讓平邊保持一直線
export function reducerGeom(len, r1, r2, e) {
  const g = new THREE.CylinderGeometry(r2, r1, len, SEG);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + len / 2;
    pos.setY(i, y);
    pos.setX(i, pos.getX(i) + (y / len) * e);
  }
  g.computeVertexNormals();
  return g;
}

export function handwheel(S, top, stem, nps) {
  const hw = handwheelD(nps);
  const u = perp(stem);
  const w = new THREE.Vector3().crossVectors(stem, u);
  const tube = Math.max(5, hw * 0.035);
  const dark = S.m.dark;
  S.torus(top, hw / 2, tube, u, w, Math.PI * 2, dark);
  for (let k = 0; k < 3; k++) {
    const ang = (k * Math.PI * 2) / 3;
    const dir = u.clone().multiplyScalar(Math.cos(ang)).addScaledVector(w, Math.sin(ang));
    S.cyl(top, top.clone().addScaledVector(dir, hw / 2), tube * 0.7, tube * 0.7, 8, dark);
  }
  S.cyl(top.clone().addScaledVector(stem, -18), top.clone().addScaledVector(stem, 18), Math.max(10, hw * 0.08), undefined, SEG, dark);
}

export const build = {
  pipe(S, pc) {
    if (pc.len > 0.5) S.cyl(pc.pts.a, pc.pts.b, radius(pc.nps));
  },

  flange(S, pc) {
    const s = spec(pc.nps);
    const r = s.OD / 2;
    const rF = s.fOD / 2;
    const into = pc.faceAtStart ? pc.dir.clone() : pc.dir.clone().negate();
    const face = pc.pts.face;
    S.disc(face, into, rF, s.fT, S.m.flange);
    const weld = pc.faceAtStart ? pc.pts.b : pc.pts.a;
    S.cyl(face.clone().addScaledVector(into, s.fT), weld, r + (rF - r) * 0.38, r * 1.02, SEG, S.m.flange);
  },

  elbow(S, pc) {
    const u = pc.pts.a.clone().sub(pc.pts.center).normalize();
    S.torus(pc.pts.center, pc.R, radius(pc.nps), u, pc.dir, pc.angle);
  },

  tee(S, pc) {
    S.cyl(pc.pts.a, pc.pts.b, radius(pc.nps));
    S.cyl(pc.pts.center, pc.pts.br, radius(pc.nps2));
  },

  reducer(S, pc) {
    const r1 = radius(pc.nps);
    const r2 = radius(pc.nps2);
    const e = pc.flat ? r1 - r2 : 0;
    const ax = pc.flat ? pc.flat.clone() : perp(pc.dir);
    const m = S.add(reducerGeom(pc.len, r1, r2, e));
    m.quaternion.setFromRotationMatrix(_m.makeBasis(ax, pc.dir, new THREE.Vector3().crossVectors(ax, pc.dir)));
    m.position.copy(pc.pts.a);
  },

  valve(S, pc) {
    if (pc.conn !== 'fl') return smallValve(S, pc);
    const s = spec(pc.nps);
    const r = s.OD / 2;
    const rF = s.fOD / 2;
    const t = s.fT;
    const { a, b, center: c } = pc.pts;
    const dir = pc.dir;
    const st = pc.stem;
    const back = dir.clone().negate();
    const V = S.m.valve;
    S.disc(a, dir, rF, t, S.m.flange);
    S.disc(b, back, rF, t, S.m.flange);
    S.cyl(a.clone().addScaledVector(dir, t), b.clone().addScaledVector(back, t), r * 1.08, r * 1.08, SEG, V);
    const bodyR = Math.min(pc.len * 0.36, rF * 0.9);

    if (pc.valveType === 'check') {
      // 旋啟式逆止閥：鼓起的閥體 + 側邊的閥蓋
      S.sphere(c, bodyR, V);
      const cov = c.clone().addScaledVector(st, r * 1.05);
      S.cyl(c, cov, bodyR * 0.85, bodyR * 0.85, SEG, V);
      S.disc(cov, st, bodyR * 0.95, t, V);
      S.cyl(cov.clone().addScaledVector(st, t), cov.clone().addScaledVector(st, t + r * 0.35), bodyR * 0.8, bodyR * 0.45, SEG, V);
      return;
    }

    // 閘閥：閥體 → 閥蓋 → 軛架 → 閥桿 → 手輪
    const H = valveStemH(pc.nps);
    const hw = handwheelD(pc.nps);
    S.cyl(c.clone().addScaledVector(st, -r * 0.95), c.clone().addScaledVector(st, r * 1.3), bodyR * 0.82, bodyR, SEG, V);
    const bf = c.clone().addScaledVector(st, r * 1.3);
    S.disc(bf, st, bodyR * 1.12, t * 0.9, V);
    const yokeBase = bf.clone().addScaledVector(st, t * 0.9 + r * 0.9);
    S.cyl(bf.clone().addScaledVector(st, t * 0.9), yokeBase, bodyR * 0.62, bodyR * 0.5, SEG, V);
    const top = c.clone().addScaledVector(st, H);
    const yokeTop = top.clone().addScaledVector(st, -Math.max(40, hw * 0.15));
    for (const sgn of [-1, 1]) {
      S.cyl(
        yokeBase.clone().addScaledVector(dir, sgn * bodyR * 0.42),
        yokeTop.clone().addScaledVector(dir, sgn * bodyR * 0.18),
        Math.max(5, r * 0.09), Math.max(5, r * 0.09), 8, V,
      );
    }
    S.cyl(yokeTop.clone().addScaledVector(st, -20), yokeTop, bodyR * 0.3, bodyR * 0.3, SEG, V);
    S.cyl(yokeBase, top.clone().addScaledVector(st, 30), Math.max(5, r * 0.07), Math.max(5, r * 0.07), 10, S.m.dark);
    handwheel(S, top, st, pc.nps);
  },

  // T 型過濾器（Reference/Strainer T_01）：入口短管（對焊）→ 直三通 → 主管焊頸法蘭 → 盲法蘭蓋板；三通支管是出口（對焊）。
  //   蓋板中心 3/4" 排放塞；≥ 8" 主管法蘭上有吊桿（davit），抽濾網時吊住蓋板
  tstrainer(S, pc) {
    const s = spec(pc.nps);
    const r = s.OD / 2;
    const rF = s.fOD / 2;
    const t = s.fT;
    const { a, b, center: c, cover } = pc.pts;
    const run = pc.dir;
    const back = run.clone().negate();
    const V = S.m.valve;
    const dark = S.m.dark;
    const teeIn = c.clone().addScaledVector(back, s.teeC);
    const teeOut = c.clone().addScaledVector(run, s.teeC);
    S.cyl(a, teeIn, r * 1.02, r * 1.02, SEG, V); // 入口短管
    S.cyl(teeIn, teeOut, r * 1.02, r * 1.02, SEG, V); // 三通主管
    S.cyl(c, b, r * 1.02, r * 1.02, SEG, V); // 三通支管（出口）
    S.disc(cover, back, rF, t, S.m.flange); // 主管焊頸法蘭
    S.cyl(cover.clone().addScaledVector(back, t), teeOut, r + (rF - r) * 0.38, r * 1.02, SEG, S.m.flange);
    S.disc(cover, run, rF, t, S.m.flange); // 盲法蘭蓋板
    const outer = cover.clone().addScaledVector(run, t);
    S.cyl(outer, outer.clone().addScaledVector(run, 30), 14, 14, 10, dark); // 3/4" 排放塞
    if (pc.nps >= 8) {
      // 吊桿：從主管法蘭頂上立起，彎到蓋板上方往下勾
      const up = Math.abs(run.y) > 0.9 ? perp(run) : Y;
      const rod = Math.max(10, r * 0.07);
      const base = cover.clone().addScaledVector(back, t / 2).addScaledVector(up, rF);
      const top = base.clone().addScaledVector(up, r * 0.9);
      const over = top.clone().addScaledVector(run, t * 1.5 + 40);
      S.cyl(base, top, rod, rod, 10, dark);
      S.cyl(top, over, rod, rod, 10, dark);
      S.cyl(over, over.clone().addScaledVector(up, -r * 0.6), rod, rod, 10, dark);
    }
  },

  // Y 型（Y_01）與籃式（Bucket_01）過濾器：兩端法蘭，面對面與本體尺寸照標準圖
  strainer(S, pc) {
    const s = spec(pc.nps);
    const r = s.OD / 2;
    const rF = s.fOD / 2;
    const t = s.fT;
    const { a, b, center: c } = pc.pts;
    const dir = pc.dir;
    const back = dir.clone().negate();
    const V = S.m.valve;
    const dark = S.m.dark;
    S.disc(a, dir, rF, t, S.m.flange);
    S.disc(b, back, rF, t, S.m.flange);
    if (pc.strainerType === 'Y') {
      // 鑄造本體＋往下游斜下的濾網腳；腳端是蓋，蓋中心是排放塞
      S.cyl(a.clone().addScaledVector(dir, t), b.clone().addScaledVector(back, t), r * 1.12, r * 1.12, SEG, V);
      S.sphere(c, r * 1.3, V);
      const leg = pc.pts.leg;
      S.cyl(c, leg, r, r * 0.95, SEG, V); // 濾網腳
      S.disc(leg, pc.legDir, r * 1.15, t, S.m.flange); // 蓋
      S.cyl(leg.clone().addScaledVector(pc.legDir, t), leg.clone().addScaledVector(pc.legDir, t + 45), 12, 12, 10, dark); // 排放塞
      return;
    }
    // 籃式：接管（外徑 = 管外徑）＋直立本體（外徑 F）＋本體法蘭與頂蓋（P 尺寸法蘭，中間墊片 3）＋底板（厚 G）
    //   頂蓋上放氣；底部側面 3/4" 排放
    const { top, bottom } = pc.pts;
    const { F, G, P } = bucketStrainer(pc.nps);
    const fp = flangeSpec(P);
    const rb = F / 2;
    const down = Y.clone().negate();
    S.cyl(a.clone().addScaledVector(dir, t), b.clone().addScaledVector(back, t), r, r, SEG, V); // 接管
    S.cyl(bottom.clone().addScaledVector(Y, G), top.clone().addScaledVector(down, fp.fT), rb, rb, SEG, V); // 本體
    S.disc(top, down, fp.fOD / 2, fp.fT, S.m.flange); // 本體法蘭
    S.disc(bottom, Y, rb * 1.03, G, S.m.flange); // 底板
    const lid = top.clone().addScaledVector(Y, BUCKET_GASKET);
    S.disc(lid, Y, fp.fOD / 2, fp.fT, S.m.flange); // 頂蓋（盲法蘭）
    const lidTop = lid.clone().addScaledVector(Y, fp.fT);
    S.cyl(lidTop, lidTop.clone().addScaledVector(Y, 50), 10, 10, 10, dark); // 放氣
    const side = new THREE.Vector3().crossVectors(dir, Y).normalize();
    const drain = bottom.clone().addScaledVector(Y, G + 30).addScaledVector(side, rb);
    S.cyl(drain.clone().addScaledVector(side, -10), drain.clone().addScaledVector(side, 70), 13, 13, 10, dark); // 排放
  },

  olet(S, pc) {
    const r2 = radius(pc.nps);
    S.cyl(pc.pts.a.clone().addScaledVector(pc.dir, radius(pc.mainNps) * 0.5), pc.pts.b, r2 * 1.7, r2 * 1.25, 12);
  },

  gauge(S, pc) {
    const { a, b } = pc.pts;
    const dial = b.clone().addScaledVector(pc.dir, -32);
    S.cyl(a, dial, 13, 13, 10, S.m.dark);
    S.cyl(dial, b, 60, 60, 32, S.m.dark);
    S.cyl(b, b.clone().addScaledVector(pc.dir, 2), 53, 53, 32, S.m.white);
  },

  // 管帽：直的一段 + 收圓的端部
  cap(S, pc) {
    const r = radius(pc.nps);
    const { a, b } = pc.pts;
    const mid = a.clone().lerp(b, 0.55);
    S.cyl(a, mid, r, r);
    S.cyl(mid, b, r, r * 0.55);
  },
};

export function smallValve(S, pc) {
  // 小口徑承插焊閘閥（壓力計根部閥）
  const r = radius(pc.nps);
  const { a, b, center: c } = pc.pts;
  S.cyl(a, b, r * 1.55, r * 1.55, 6, S.m.valve);
  S.sphere(c, r * 2.1, S.m.valve);
  const top = c.clone().addScaledVector(pc.stem, r * 5.5);
  S.cyl(c, top, r * 0.85, r * 0.7, 10, S.m.valve);
  const u = perp(pc.stem);
  S.torus(top, 32, 4, u, new THREE.Vector3().crossVectors(pc.stem, u), Math.PI * 2, S.m.dark);
}

// 法蘭螺栓：每個法蘭面一圈，全部用同一個 InstancedMesh（一次繪製）
export function buildBolts(lines, mat) {
  const faces = new Map();
  const addFace = (p, dir, nps, fs = spec(nps)) => {
    const key = `${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}`;
    if (!faces.has(key)) faces.set(key, { p, dir, fs });
  };
  for (const l of lines) {
    for (const pc of l.pieces) {
      if (pc.kind === 'flange') addFace(pc.pts.face, pc.dir, pc.nps);
      else if (pc.kind === 'valve' && pc.conn === 'fl') {
        addFace(pc.pts.a, pc.dir, pc.nps);
        addFace(pc.pts.b, pc.dir, pc.nps);
      } else if (pc.kind === 'tstrainer') {
        addFace(pc.pts.cover, pc.dir, pc.nps); // 只有蓋板是法蘭，進出口對焊
      } else if (pc.kind === 'strainer') {
        addFace(pc.pts.a, pc.dir, pc.nps);
        addFace(pc.pts.b, pc.dir, pc.nps);
        if (pc.strainerType === 'basket') {
          // 本體法蘭＋頂蓋：螺栓中心在墊片中間
          addFace(pc.pts.top.clone().addScaledVector(Y, BUCKET_GASKET / 2), Y, pc.nps, flangeSpec(bucketStrainer(pc.nps).P));
        }
      }
    }
  }
  const list = [...faces.values()];
  const count = list.reduce((n, f) => n + f.fs.nb, 0);
  const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6), mat, count);
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  let i = 0;
  for (const f of list) {
    const n = f.fs.nb;
    const bcR = f.fs.bc / 2;
    const u = perp(f.dir);
    const w = new THREE.Vector3().crossVectors(f.dir, u);
    q.setFromUnitVectors(Y, f.dir);
    s.set(f.fs.bd / 2, f.fs.fT * 2 + 26, f.fs.bd / 2);
    for (let k = 0; k < n; k++) {
      const ang = ((k + 0.5) / n) * Math.PI * 2;
      const p = f.p.clone().addScaledVector(u, Math.cos(ang) * bcR).addScaledVector(w, Math.sin(ang) * bcR);
      mesh.setMatrixAt(i++, m4.compose(p, q, s));
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

// 銲道環：在每個對焊接頭畫一圈細線（Plamo 在構件交界處有一圈線）
export function buildWeldRings(line, mat) {
  const pos = [];
  const seen = new Set();
  const ring = (c, dir, r) => {
    const key = `${Math.round(c.x)},${Math.round(c.y)},${Math.round(c.z)}`;
    if (seen.has(key)) return;
    seen.add(key);
    const u = perp(dir);
    const w = new THREE.Vector3().crossVectors(dir, u);
    const R = r + 2.5;
    const n = 28;
    for (let k = 0; k < n; k++) {
      for (const kk of [k, k + 1]) {
        const ang = (kk / n) * Math.PI * 2;
        const p = c.clone().addScaledVector(u, Math.cos(ang) * R).addScaledVector(w, Math.sin(ang) * R);
        pos.push(p.x, p.y, p.z);
      }
    }
  };
  for (const pc of line.pieces) {
    const { a, b } = pc.pts;
    const r = radius(pc.nps);
    if (pc.kind === 'pipe' && pc.len > 0.5) {
      ring(a, pc.dir, r);
      ring(b, pc.dir, r);
    } else if (pc.kind === 'elbow') {
      ring(a, pc.dir, r);
      ring(b, pc.dir2, r);
    } else if (pc.kind === 'reducer') {
      ring(a, pc.dir, r);
      ring(b, pc.dir, radius(pc.nps2));
    } else if (pc.kind === 'tee') {
      ring(a, pc.dir, r);
      ring(b, pc.dir, r);
      ring(pc.pts.br, pc.branchDir, radius(pc.nps2));
    } else if (pc.kind === 'tstrainer') {
      // 入口短管端、短管↔三通、三通↔焊頸法蘭、支管出口端
      const C = spec(pc.nps).teeC;
      ring(a, pc.dir, r);
      ring(pc.pts.center.clone().addScaledVector(pc.dir, -C), pc.dir, r);
      ring(pc.pts.center.clone().addScaledVector(pc.dir, C), pc.dir, r);
      ring(b, pc.dir2, r);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return new THREE.LineSegments(g, mat);
}

// 閥門操作空間：從閥門中心往手輪方向的圓錐（對應截圖中的透明錐體）
export function envelope(S, pc) {
  // 籃式過濾器：頂蓋上方要留濾籃抽出的空間（高 = 濾籃長度，約 B + C；直徑 = 本體外徑 F）
  if (pc.kind === 'strainer' && pc.strainerType === 'basket') {
    const { B, C, F, P } = bucketStrainer(pc.nps);
    const lidTop = pc.pts.top.clone().addScaledVector(Y, BUCKET_GASKET + flangeSpec(P).fT);
    S.cyl(lidTop, lidTop.clone().addScaledVector(Y, B + C), F / 2, F / 2, 32);
    return;
  }
  if (pc.kind !== 'valve' || pc.valveType !== 'gate' || pc.conn !== 'fl') return;
  const H = valveStemH(pc.nps);
  const hw = handwheelD(pc.nps);
  const c = pc.pts.center;
  S.cyl(c.clone().addScaledVector(pc.stem, radius(pc.nps)), c.clone().addScaledVector(pc.stem, H + 450), 30, hw / 2 + 250, 32);
}

// matsFor(line) → { pipe, valve, env }；shared → { flange, dark, white, bolt, support, weld }
export function buildSolids(lines, supports, matsFor, shared) {
  const group = new THREE.Group();
  const supportGroup = new THREE.Group();
  const envGroup = new THREE.Group();
  const ringGroup = new THREE.Group(); // 銲道環是線，不參與描邊計算，所以分開放
  group.name = 'solids';

  for (const line of lines) {
    const lm = matsFor(line);
    const m = { pipe: lm.pipe, valve: lm.valve, flange: shared.flange, dark: shared.dark, white: shared.white };
    for (const pc of line.pieces) {
      const S = new Solid(group, lm.pipe, { piece: pc }, m);
      build[pc.kind]?.(S, pc);
      const E = new Solid(envGroup, lm.env, null);
      envelope(E, pc);
    }
    ringGroup.add(buildWeldRings(line, shared.weld));
  }
  group.add(buildBolts(lines, shared.bolt));

  for (const sp of supports) {
    const S = new Solid(supportGroup, shared.support, { support: sp });
    const r = radius(sp.nps);
    const along = sp.dir.clone();
    if (sp.type === 'post') {
      const plate = Math.max(260, r * 2.2);
      const post = Math.max(45, r * 0.35);
      S.box(new THREE.Vector3(sp.x, 10, sp.z), [plate, 20, plate]);
      S.cyl(new THREE.Vector3(sp.x, 20, sp.z), new THREE.Vector3(sp.x, sp.top - 20, sp.z), post, post, 16);
      S.box(new THREE.Vector3(sp.x, sp.top - 10, sp.z), [plate * 0.9, 20, r * 1.6], along, Y);
    } else if (sp.type === 'elbow') {
      // 彎頭支撐：底板 + 立管（約小一號的管子），頂端焊在彎頭外弧上
      const plate = Math.max(260, r * 2.4);
      const post = Math.max(40, r * 0.65);
      S.box(new THREE.Vector3(sp.x, 10, sp.z), [plate, 20, plate], along, Y);
      S.cyl(new THREE.Vector3(sp.x, 20, sp.z), new THREE.Vector3(sp.x, sp.top + 15, sp.z), post, post, 20);
    } else {
      S.box(new THREE.Vector3(sp.x, (sp.bottom + sp.top) / 2, sp.z), [300, sp.top - sp.bottom, r * 1.2], along, Y);
    }
  }

  return { group, supportGroup, envGroup, ringGroup };
}

