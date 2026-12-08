import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { spec, flangeSpec, bucketStrainer, radius, valveStemH, handwheelD } from './pipeSpec.js';
import { Y, perp } from './solid.js';

// ════════════════════════════════════════════════════════════════════
// singleLine
// ════════════════════════════════════════════════════════════════════

// 單線圖：管中心線 + 管件符號（類似 ISO 單線圖）。
// 中心線與閥桿是固定的 3D 線；閥門蝴蝶結、法蘭短線等符號是「繞管軸旋轉的看板」，
// 每一幀轉向攝影機，從任何角度看都不會變成一條線。

export function bowtie(L, h) {
  const x = L / 2;
  return [-x, -h, -x, h, -x, h, x, -h, x, -h, x, h, x, h, -x, -h];
}

export function circle2D(cx, cy, r, n = 16) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    out.push(cx + r * Math.cos(a0), cy + r * Math.sin(a0), cx + r * Math.cos(a1), cy + r * Math.sin(a1));
  }
  return out;
}

export function buildSingleLine(lines, getMats) {
  const group = new THREE.Group();
  group.name = 'singleLine';
  const symbols = [];

  for (const line of lines) {
    const mats = getMats(line);
    const segs = [];
    const seg = (p, q) => segs.push(p.x, p.y, p.z, q.x, q.y, q.z);
    const circle3D = (c, normal, R, n = 24) => {
      const u = perp(normal);
      const w = new THREE.Vector3().crossVectors(normal, u);
      let prev = null;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const p = c.clone().addScaledVector(u, R * Math.cos(a)).addScaledVector(w, R * Math.sin(a));
        if (prev) seg(prev, p);
        prev = p;
      }
    };
    const sym = (center, axis, local, pref = null) => {
      const pos = [];
      for (let i = 0; i < local.length; i += 2) pos.push(local[i], local[i + 1], 0);
      const geom = new LineSegmentsGeometry().setPositions(pos);
      const obj = new LineSegments2(geom, mats.sym);
      obj.matrixAutoUpdate = false;
      obj.userData.billboard = { center: center.clone(), axis: axis.clone().normalize(), pref };
      obj.userData.piece = null;
      group.add(obj);
      symbols.push(obj);
      return obj;
    };

    for (const pc of line.pieces) {
      const { a, b, center } = pc.pts;
      switch (pc.kind) {
        case 'pipe':
          if (pc.len > 0.5) seg(a, b);
          break;

        case 'olet':
          seg(a, b);
          break;

        case 'flange': {
          seg(a, b);
          const h = (spec(pc.nps).fOD / 2) * 0.85;
          sym(pc.pts.face, pc.dir, [0, -h, 0, h]);
          break;
        }

        case 'elbow': {
          const u = a.clone().sub(pc.pts.center).normalize();
          const n = Math.max(6, Math.ceil(pc.angle / (Math.PI / 24)));
          let prev = a;
          for (let i = 1; i <= n; i++) {
            const t = (i / n) * pc.angle;
            const p = pc.pts.center.clone().addScaledVector(u, pc.R * Math.cos(t)).addScaledVector(pc.dir, pc.R * Math.sin(t));
            seg(prev, p);
            prev = p;
          }
          break;
        }

        case 'tee':
          seg(a, b);
          seg(center, pc.pts.br);
          sym(center, pc.dir, circle2D(0, 0, radius(pc.nps) * 0.18, 8));
          break;

        case 'reducer': {
          seg(a, b);
          const r1 = radius(pc.nps);
          const r2 = radius(pc.nps2);
          const e = pc.flat ? r1 - r2 : 0;
          const x = pc.len / 2;
          sym(center, pc.dir, [
            -x, -e / 2 + r1, x, e / 2 + r2,
            -x, -e / 2 - r1, x, e / 2 - r2,
            -x, -e / 2 - r1, -x, -e / 2 + r1,
            x, e / 2 - r2, x, e / 2 + r2,
          ], pc.flat);
          break;
        }

        case 'valve': {
          seg(a, b);
          const r = radius(pc.nps);
          const h = Math.max(r * 1.1, pc.len * 0.33);
          let shape = bowtie(pc.len, h);
          if (pc.valveType === 'check') shape = shape.concat([0, -h, 0, h]);
          sym(center, pc.dir, shape, pc.stem);
          if (pc.valveType === 'gate') {
            const H = pc.conn === 'fl' ? valveStemH(pc.nps) : r * 5.5;
            const top = center.clone().addScaledVector(pc.stem, H);
            seg(center, top);
            circle3D(top, pc.stem, pc.conn === 'fl' ? handwheelD(pc.nps) / 2 : 32);
          } else {
            // 逆止閥：在閥蓋方向畫一個短箭頭表示流向
            const tip = center.clone().addScaledVector(pc.dir, pc.len * 0.32);
            const tail = center.clone().addScaledVector(pc.dir, -pc.len * 0.32);
            const off = pc.stem.clone().multiplyScalar(h * 1.5);
            seg(tail.clone().add(off), tip.clone().add(off));
            seg(tip.clone().add(off), tip.clone().add(off).addScaledVector(pc.dir, -60).addScaledVector(pc.stem, 35));
            seg(tip.clone().add(off), tip.clone().add(off).addScaledVector(pc.dir, -60).addScaledVector(pc.stem, -35));
          }
          break;
        }

        case 'strainer': {
          // Y 型：主管＋往下斜的濾網腳（末端畫蓋）；籃式：主管＋直立本體（頂蓋、底部畫圓）
          seg(a, b);
          const s = spec(pc.nps);
          const h = (s.fOD / 2) * 0.85;
          sym(a, pc.dir, [0, -h, 0, h]);
          sym(b, pc.dir, [0, -h, 0, h]);
          if (pc.strainerType === 'Y') {
            seg(center, pc.pts.leg);
            circle3D(pc.pts.leg, pc.legDir, radius(pc.nps) * 1.1);
          } else {
            const { F, P } = bucketStrainer(pc.nps);
            seg(pc.pts.bottom, pc.pts.top);
            circle3D(pc.pts.top, Y, flangeSpec(P).fOD / 2);
            circle3D(pc.pts.bottom, Y, F / 2);
          }
          break;
        }

        case 'tstrainer': {
          // T 型過濾器：入口短管 → 中心 → 出口（都是對焊）；中心 → 法蘭面＋盲法蘭（雙線）。濾網筒從入口到蓋板畫成框
          const cover = pc.pts.cover;
          seg(a, center);
          seg(center, b);
          seg(center, cover);
          const s = spec(pc.nps);
          const h = (s.fOD / 2) * 0.85;
          const r = radius(pc.nps);
          sym(cover, pc.dir, [0, -h, 0, h, s.fT, -h, s.fT, h]);
          const L = a.distanceTo(cover);
          const mid = a.clone().addScaledVector(pc.dir, L / 2);
          const x = L / 2 - r * 0.2;
          sym(mid, pc.dir, [-x, -r * 0.8, x, -r * 0.8, -x, r * 0.8, x, r * 0.8, -x, -r * 0.8, -x, r * 0.8, x, -r * 0.8, x, r * 0.8]);
          break;
        }

        case 'gauge':
          seg(a, b);
          circle3D(b, pc.dir, 55);
          break;

        case 'cap': {
          // 管帽：中心線 + 端部的「]」
          seg(a, b);
          const h = radius(pc.nps) * 1.3;
          sym(b, pc.dir, [-pc.len * 0.6, -h, 0, -h, 0, -h, 0, h, 0, h, -pc.len * 0.6, h]);
          break;
        }
      }
    }

    if (segs.length) {
      const geom = new LineSegmentsGeometry().setPositions(segs);
      const obj = new LineSegments2(geom, mats.center);
      obj.userData.lineId = line.id;
      group.add(obj);
    }
  }

  return { group, symbols };
}

// 看板符號：讓符號平面包含管軸，並盡量面向攝影機
export const _view = new THREE.Vector3();
export const _x = new THREE.Vector3();
export const _y = new THREE.Vector3();
export const _z = new THREE.Vector3();

export function updateBillboards(symbols, camera) {
  camera.getWorldDirection(_view).negate();
  for (const obj of symbols) {
    const { center, axis, pref } = obj.userData.billboard;
    _x.copy(axis);
    _z.copy(_view).addScaledVector(_x, -_view.dot(_x));
    if (_z.lengthSq() < 1e-6) {
      if (obj.userData.placed) continue;
      _z.copy(perp(_x));
    }
    _z.normalize();
    _y.crossVectors(_z, _x);
    if (pref && _y.dot(pref) < 0) {
      _y.negate();
      _z.negate();
    }
    obj.matrix.makeBasis(_x, _y, _z).setPosition(center);
    obj.matrixWorldNeedsUpdate = true;
    obj.userData.placed = true;
  }
}

