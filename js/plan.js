import { spec, flangeSpec, bucketStrainer, radius, valveStemH, handwheelD } from './pipeSpec.js';

// ════════════════════════════════════════════════════════════════════
// plan —— 平面單線圖：由 layout 產生 2D 圖元（AutoCAD 匯出、預覽、樣式庫俯視圖共用）
// ════════════════════════════════════════════════════════════════════

// 把 dash line 框內的管線、閥件、泵，轉成 2D 圖元（單位 mm），由 PUMPPIPE.lsp 在 AutoCAD 畫出來。
// 圖面座標：X = 模型 x，Y = −模型 z（北 = 往儲槽 = 圖面上方）；框的左下角 = (0, 0)。
// 圖元格式：
//   { t:'L', l, p:[x1,y1,x2,y2] }              直線
//   { t:'P', l, c:0|1, p:[x,y, x,y, ...] }      聚合線（c = 是否封閉）
//   { t:'C', l, p:[x,y], r }                   圓
//   { t:'A', l, p:[x,y], r, a0, a1 }           圓弧（弧度，逆時針 a0 → a1）
//   { t:'T', l, p:[x,y], h, r, j, s }          文字（r 角度，j 對齊 MC / BL）
//   { t:'D', l, p:[x1,y1,x2,y2], q:[x,y], r }  旋轉標註（q = 標註線通過的點，r 角度）
export const CAD_LAYER = {
  boundary: 'PP_BOUNDARY', // 最小佔用空間框（虛線）
  equip: 'PP_EQUIP', // 泵、馬達、基礎外形
  center: 'PP_CENTER', // 泵軸中心線
  pipe: 'PP_PIPE', // 管中心線（單線）、立管圓
  valve: 'PP_VALVE', // 閥件、法蘭、異徑管、過濾器符號
  text: 'PP_TEXT',
  dim: 'PP_DIM',
};

export function buildPlanDrawing(layout, box) {
  const X0 = box.min.x;
  const X1 = box.max.x;
  const Z0 = box.min.z;
  const Z1 = box.max.z;
  const L = X1 - X0;
  const W = Z1 - Z0;
  const items = [];
  const LY = CAD_LAYER;

  // 模型平面點 [x, z] → 圖面 [X, Y]
  const xy = (p) => [p[0] - X0, Z1 - p[1]];
  const fromXY = (X, Y) => [X + X0, Z1 - Y];
  const inside = (p) => p[0] >= X0 - 0.01 && p[0] <= X1 + 0.01 && p[1] >= Z0 - 0.01 && p[1] <= Z1 + 0.01;
  const P = (v) => [v.x, v.z];
  const add = (p, d, s) => [p[0] + d[0] * s, p[1] + d[1] * s];
  const dir2 = (v) => {
    const n = Math.hypot(v.x, v.z);
    return n < 1e-6 ? null : [v.x / n, v.z / n];
  };
  const perp2 = (d) => [-d[1], d[0]];
  const flat = (v) => Math.abs(v.y) < 0.1; // 水平（含 45° 斜走）
  // 文字角度：圖面上的方向角，轉成 −90°～90° 才不會倒著讀
  const textAngle = (d) => {
    let a = (Math.atan2(-d[1], d[0]) * 180) / Math.PI;
    if (a > 90) a -= 180;
    if (a <= -90) a += 180;
    return a;
  };

  // Liang–Barsky：把模型平面上的線段裁到框內
  const clip = (a, b) => {
    let t0 = 0;
    let t1 = 1;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    for (const [p, q] of [[-dx, a[0] - X0], [dx, X1 - a[0]], [-dz, a[1] - Z0], [dz, Z1 - a[1]]]) {
      if (Math.abs(p) < 1e-9) {
        if (q < 0) return null;
        continue;
      }
      const t = q / p;
      if (p < 0) {
        if (t > t1) return null;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return null;
        if (t < t1) t1 = t;
      }
    }
    return [add(a, [dx, dz], t0), add(a, [dx, dz], t1)];
  };
  const line = (l, a, b) => {
    const c = clip(a, b);
    if (c && Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) > 0.5) items.push({ t: 'L', l, p: [...xy(c[0]), ...xy(c[1])] });
  };
  const polyline = (l, pts, closed) => {
    if (pts.every(inside)) {
      items.push({ t: 'P', l, c: closed ? 1 : 0, p: pts.flatMap(xy) });
      return;
    }
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) line(l, pts[i], pts[(i + 1) % pts.length]);
  };
  const rect = (l, xa, za, xb, zb) => polyline(l, [[xa, za], [xb, za], [xb, zb], [xa, zb]], true);
  const seen = new Set();
  const circle = (l, c, r) => {
    const k = `${l}|${Math.round(c[0])}|${Math.round(c[1])}|${Math.round(r)}`;
    if (seen.has(k) || !inside(c)) return;
    seen.add(k);
    items.push({ t: 'C', l, p: xy(c), r });
  };
  // 小於半圓的弧：圓心 c，從 a 到 b（模型平面點）
  const arc = (l, c, r, a, b) => {
    const C = xy(c);
    const A = xy(a);
    const B = xy(b);
    let a0 = Math.atan2(A[1] - C[1], A[0] - C[0]);
    let a1 = Math.atan2(B[1] - C[1], B[0] - C[0]);
    if ((((a1 - a0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) > Math.PI) [a0, a1] = [a1, a0];
    if (a1 < a0) a1 += 2 * Math.PI;
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const t = a0 + ((a1 - a0) * i) / 12;
      pts.push(fromXY(C[0] + r * Math.cos(t), C[1] + r * Math.sin(t)));
    }
    if (pts.every(inside)) items.push({ t: 'A', l, p: C, r, a0, a1 });
    else for (let i = 0; i < 12; i++) line(l, pts[i], pts[i + 1]);
  };
  const text = (l, at, h, s, r = 0, j = 'MC') => {
    if (inside(at)) items.push({ t: 'T', l, p: xy(at), h, r, j, s });
  };
  const tick = (l, c, d, half) => {
    const n = perp2(d);
    line(l, add(c, n, -half), add(c, n, half));
  };
  const bowtie = (l, c, d, len, h) => {
    const n = perp2(d);
    const p1 = add(add(c, d, -len / 2), n, -h);
    const p2 = add(add(c, d, -len / 2), n, h);
    const p3 = add(add(c, d, len / 2), n, -h);
    const p4 = add(add(c, d, len / 2), n, h);
    line(l, p1, p2);
    line(l, p2, p3);
    line(l, p3, p4);
    line(l, p4, p1);
  };
  // 手輪：閥桿朝上 → 從上面看是一個圓；閥桿水平 → 閥桿線 + 手輪（側看是一條短線）
  const handwheelPlan = (c, stem, H, hw) => {
    if (Math.abs(stem.y) > 0.9) {
      circle(LY.valve, c, hw / 2);
      return;
    }
    const s = dir2(stem);
    const e = add(c, s, H);
    line(LY.valve, c, e);
    tick(LY.valve, e, s, hw / 2);
  };

  // ---- 管線與管件 ----
  for (const ln of layout.lines) {
    for (const pc of ln.pieces) {
      const { a, b, center } = pc.pts;
      const r = radius(pc.nps);
      switch (pc.kind) {
        case 'pipe':
          if (pc.len < 0.5) break;
          if (flat(pc.dir)) line(LY.pipe, P(a), P(b));
          else circle(LY.pipe, P(a), r); // 立管：從上面看是一個圓
          break;
        case 'olet':
          if (flat(pc.dir)) line(LY.pipe, P(a), P(b));
          break;
        case 'elbow':
          if (flat(pc.dir) && flat(pc.dir2)) arc(LY.pipe, P(pc.pts.center), pc.R, P(a), P(b));
          else if (flat(pc.dir)) {
            line(LY.pipe, P(a), P(pc.pts.pi));
            circle(LY.pipe, P(pc.pts.pi), r);
          } else if (flat(pc.dir2)) {
            line(LY.pipe, P(pc.pts.pi), P(b));
            circle(LY.pipe, P(pc.pts.pi), r);
          }
          break;
        case 'tee':
          if (flat(pc.dir)) line(LY.pipe, P(a), P(b));
          else circle(LY.pipe, P(center), r);
          if (flat(pc.branchDir)) line(LY.pipe, P(center), P(pc.pts.br));
          else circle(LY.pipe, P(center), radius(pc.nps2));
          break;
        case 'reducer': {
          const r2 = radius(pc.nps2);
          if (flat(pc.dir)) {
            const d = dir2(pc.dir);
            const n = perp2(d);
            line(LY.pipe, P(a), P(b));
            line(LY.valve, add(P(a), n, r), add(P(b), n, r2));
            line(LY.valve, add(P(a), n, -r), add(P(b), n, -r2));
            tick(LY.valve, P(a), d, r);
            tick(LY.valve, P(b), d, r2);
          } else {
            circle(LY.valve, P(center), r);
            circle(LY.valve, P(center), r2);
          }
          break;
        }
        case 'flange': {
          const s = spec(pc.nps);
          if (flat(pc.dir)) {
            line(LY.pipe, P(a), P(b));
            tick(LY.valve, P(pc.pts.face), dir2(pc.dir), s.fOD / 2);
          } else circle(LY.valve, P(pc.pts.face), s.fOD / 2);
          break;
        }
        case 'valve': {
          const big = pc.conn === 'fl';
          const h = Math.max(r * 1.1, pc.len * 0.33);
          const H = big ? valveStemH(pc.nps) : r * 5.5;
          const hw = big ? handwheelD(pc.nps) : 64;
          if (flat(pc.dir)) {
            const d = dir2(pc.dir);
            line(LY.pipe, P(a), P(b));
            bowtie(LY.valve, P(center), d, pc.len, h);
            if (pc.valveType === 'check') tick(LY.valve, P(center), d, h);
            else handwheelPlan(P(center), pc.stem, H, hw);
          } else {
            // 立管上的閥：從上面看是法蘭圓，加閥桿與手輪
            circle(LY.valve, P(center), big ? spec(pc.nps).fOD / 2 : r * 2);
            if (pc.valveType === 'gate') handwheelPlan(P(center), pc.stem, H, hw);
          }
          break;
        }
        case 'strainer': {
          // 平面：主管＋法蘭面短線。Y 型的濾網腳往下斜，平面上沿管線方向；籃式本體直立，平面上畫本體與頂蓋兩個圓
          const s = spec(pc.nps);
          if (flat(pc.dir)) {
            const d = dir2(pc.dir);
            line(LY.pipe, P(a), P(b));
            tick(LY.valve, P(a), d, s.fOD / 2);
            tick(LY.valve, P(b), d, s.fOD / 2);
            if (pc.strainerType === 'Y') {
              line(LY.valve, P(center), P(pc.pts.leg));
              tick(LY.valve, P(pc.pts.leg), d, r * 1.15);
            } else {
              const { F, P: Pn } = bucketStrainer(pc.nps);
              circle(LY.valve, P(center), F / 2);
              circle(LY.valve, P(center), flangeSpec(Pn).fOD / 2);
            }
          } else circle(LY.valve, P(center), s.fOD / 2);
          break;
        }
        case 'tstrainer': {
          const s = spec(pc.nps);
          const d = dir2(pc.dir);
          const C = P(center);
          const cov = P(pc.pts.cover);
          line(LY.pipe, P(a), C);
          line(LY.pipe, C, P(b));
          line(LY.pipe, C, cov);
          tick(LY.valve, cov, d, s.fOD / 2); // 主管法蘭面＋盲法蘭蓋板（兩條線）；進出口對焊
          tick(LY.valve, add(cov, d, s.fT), d, s.fOD / 2);
          const n = perp2(d); // 濾網筒：從入口短管到蓋板
          const q0 = add(P(a), d, r * 0.3);
          const q1 = add(cov, d, -s.fT * 0.5);
          polyline(LY.valve, [add(q0, n, -r * 0.8), add(q1, n, -r * 0.8), add(q1, n, r * 0.8), add(q0, n, r * 0.8)], true);
          break;
        }
        case 'gauge':
          circle(LY.valve, P(b), 60);
          text(LY.text, P(b), 50, 'PI');
          break;
        case 'cap':
          if (flat(pc.dir)) {
            line(LY.pipe, P(a), P(b));
            tick(LY.valve, P(b), dir2(pc.dir), r * 1.3);
          }
          break;
      }
    }
    // 管線編號：放在框內最長的水平直管旁邊，沿管子方向
    if (ln.service === 'instrument' || ln.service === 'drain') continue;
    let best = null;
    for (const pc of ln.pieces) {
      if (pc.kind === 'pipe' && flat(pc.dir) && inside(P(pc.pts.center)) && (!best || pc.len > best.len)) best = pc;
    }
    if (best && best.len > 200) {
      const d = dir2(best.dir);
      let n = perp2(d);
      if (n[1] > 0 || (Math.abs(n[1]) < 1e-6 && n[0] > 0)) n = [-n[0], -n[1]]; // 放在圖面上方 / 左側
      text(LY.text, add(P(best.pts.center), n, radius(ln.nps) + 120), 100, ln.tag, textAngle(d));
    }
  }

  // ---- 泵、馬達、基礎（平面外形） ----
  const g = layout.pump;
  const E = LY.equip;
  for (const [xp, tag] of [[layout.xA, 'P-101A'], [layout.xB, 'P-101B']]) {
    const fH = g.halfW + g.fMargin;
    rect(E, xp - fH, g.baseZ0 - g.fMargin, xp + fH, g.baseZ1 + g.fMargin); // 混凝土基礎
    rect(E, xp - g.halfW, g.baseZ0, xp + g.halfW, g.baseZ1); // 鋼底座
    rect(E, xp - g.Rv, -g.Wv / 2, xp + g.Rv, g.Wv / 2); // 泵殼
    if (g.type === 'top-top') {
      circle(E, [xp, g.zSuc], g.ODs * 0.62); // 吸入管口（朝上）
      circle(E, [xp, g.zDis], g.ODd * 0.62); // 吐出管口（朝上）
    } else {
      rect(E, xp - g.ODs * 0.56, g.zSuc, xp + g.ODs * 0.56, -g.Wv / 2); // 吸入管口
      circle(E, [xp, 0], g.ODd * 0.62); // 吐出管口（朝上）
    }
    rect(E, xp - g.Rv * 0.42, g.zBrg0, xp + g.Rv * 0.42, g.zBrg1); // 軸承架
    rect(E, xp - g.Rv * 0.45, g.zBrg1, xp + g.Rv * 0.45, g.zMot0); // 聯軸器護罩
    rect(E, xp - g.motorR, g.zMot0, xp + g.motorR, g.zMot1); // 馬達
    rect(E, xp - g.motorR * 0.92, g.zMot1, xp + g.motorR * 0.92, g.zEnd); // 風扇罩
    rect(E, xp - g.motorR * 0.45, g.zMot0 + 120, xp + g.motorR * 0.45, g.zMot0 + 120 + g.motorR * 0.8); // 接線盒
    line(LY.center, [xp, g.zSuc - 200], [xp, g.zEnd + 200]); // 泵軸中心線
    text(LY.text, [xp + g.motorR + 160, (g.zMot0 + g.zMot1) / 2], 120, tag, 90);
  }

  // ---- 框、尺寸、標題 ----
  items.push({ t: 'P', l: LY.boundary, c: 1, p: [0, 0, L, 0, L, W, 0, W] });
  items.push({ t: 'D', l: LY.dim, p: [0, 0, L, 0], q: [L / 2, -600], r: 0 });
  items.push({ t: 'D', l: LY.dim, p: [0, 0, 0, W], q: [-600, W / 2], r: 90 });
  items.push({
    t: 'T', l: LY.text, p: [0, W + 350], h: 180, r: 0, j: 'BL',
    s: `PUMP PIPING PLAN (${layout.design.pumpType === 'top-top' ? 'TOP-TOP' : 'END-TOP'})  CL${layout.design.rating}  ${Math.round(L)} x ${Math.round(W)}`,
  });
  return { version: 1, L, W, items };
}

// 圖元 → SVG（預覽用，跟送到 AutoCAD 的是同一份資料）
export function planSvg(plan) {
  const pad = 1100;
  const { L, W } = plan;
  const Y = (y) => W - y;
  const COL = {
    PP_BOUNDARY: '#1f6feb', PP_EQUIP: '#7b8590', PP_CENTER: '#c0392b', PP_PIPE: '#0b8fb3',
    PP_VALVE: '#2e9b69', PP_TEXT: '#222', PP_DIM: '#b8860b',
  };
  const DASH = { PP_BOUNDARY: '60 40', PP_CENTER: '80 20 10 20' };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const st = (l) => `stroke="${COL[l] || '#000'}" fill="none" vector-effect="non-scaling-stroke"${DASH[l] ? ` stroke-dasharray="${DASH[l]}"` : ''}`;
  const out = [];
  for (const it of plan.items) {
    const p = it.p;
    if (it.t === 'L') out.push(`<line x1="${p[0]}" y1="${Y(p[1])}" x2="${p[2]}" y2="${Y(p[3])}" ${st(it.l)}/>`);
    else if (it.t === 'P') {
      const pts = [];
      for (let i = 0; i < p.length; i += 2) pts.push(`${p[i]},${Y(p[i + 1])}`);
      out.push(`<${it.c ? 'polygon' : 'polyline'} points="${pts.join(' ')}" ${st(it.l)}/>`);
    } else if (it.t === 'C') out.push(`<circle cx="${p[0]}" cy="${Y(p[1])}" r="${it.r}" ${st(it.l)}/>`);
    else if (it.t === 'A') {
      const s = [p[0] + it.r * Math.cos(it.a0), Y(p[1] + it.r * Math.sin(it.a0))];
      const e = [p[0] + it.r * Math.cos(it.a1), Y(p[1] + it.r * Math.sin(it.a1))];
      out.push(`<path d="M${s[0]},${s[1]} A${it.r},${it.r} 0 0 0 ${e[0]},${e[1]}" ${st(it.l)}/>`);
    } else if (it.t === 'T') {
      const anchor = it.j === 'BL' ? 'start' : 'middle';
      const base = it.j === 'BL' ? 'auto' : 'central';
      out.push(`<text x="${p[0]}" y="${Y(p[1])}" font-size="${it.h}" text-anchor="${anchor}" dominant-baseline="${base}" fill="${COL[it.l]}" transform="rotate(${-it.r} ${p[0]} ${Y(p[1])})" font-family="Consolas, monospace">${esc(it.s)}</text>`);
    } else if (it.t === 'D') {
      const horiz = it.r === 0;
      const [x1, y1, x2, y2] = p;
      const dx = horiz ? [x1, it.q[1], x2, it.q[1]] : [it.q[0], y1, it.q[0], y2];
      out.push(`<line x1="${x1}" y1="${Y(y1)}" x2="${dx[0]}" y2="${Y(dx[1])}" ${st(it.l)}/>`);
      out.push(`<line x1="${x2}" y1="${Y(y2)}" x2="${dx[2]}" y2="${Y(dx[3])}" ${st(it.l)}/>`);
      out.push(`<line x1="${dx[0]}" y1="${Y(dx[1])}" x2="${dx[2]}" y2="${Y(dx[3])}" ${st(it.l)}/>`);
      const v = Math.round(horiz ? Math.abs(x2 - x1) : Math.abs(y2 - y1));
      const tx = horiz ? (x1 + x2) / 2 : it.q[0] - 60;
      const ty = horiz ? it.q[1] + 60 : (y1 + y2) / 2;
      out.push(`<text x="${tx}" y="${Y(ty)}" font-size="150" text-anchor="middle" fill="${COL.PP_DIM}" transform="rotate(${horiz ? 0 : -90} ${tx} ${Y(ty)})" font-family="Consolas, monospace">${v}</text>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${L + 2 * pad} ${W + 2 * pad}" style="background:#fff">${out.join('')}</svg>`;
}

// 樣式庫預覽用的簡化範圍框：泵組管線點 + 泵基礎，四周外擴 margin。
// 3D 頁面的虛線框是由實體網格算的（main.js computeFootprint），這裡只求預覽比例合適，不用於正式圖面。
export function planBox(layout, margin = 500) {
  const b = { min: { x: Infinity, z: Infinity }, max: { x: -Infinity, z: -Infinity } };
  const add = (x, z, r = 0) => {
    b.min.x = Math.min(b.min.x, x - r);
    b.max.x = Math.max(b.max.x, x + r);
    b.min.z = Math.min(b.min.z, z - r);
    b.max.z = Math.max(b.max.z, z + r);
  };
  for (const ln of layout.lines) {
    if (ln.service === 'instrument' || ln.service === 'drain') continue;
    for (const pc of ln.pieces) {
      if (pc.zone !== 'pump') continue;
      for (const v of Object.values(pc.pts)) add(v.x, v.z, radius(pc.nps));
    }
  }
  for (const f of layout.design.foundations) {
    b.min.x = Math.min(b.min.x, f.x0 - margin);
    b.max.x = Math.max(b.max.x, f.x1 + margin);
    b.min.z = Math.min(b.min.z, f.z0 - margin);
    b.max.z = Math.max(b.max.z, f.z1 + margin);
  }
  b.min.x -= margin;
  b.min.z -= margin;
  b.max.x += margin;
  b.max.z += margin;
  return b;
}
