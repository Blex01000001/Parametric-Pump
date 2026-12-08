import * as THREE from 'three';
import { spec, tStrainer, yStrainer, bucketStrainer, strainerFTF, radius, elbowR, npsLabel } from './pipeSpec.js';

// ════════════════════════════════════════════════════════════════════
// route
// ════════════════════════════════════════════════════════════════════

// 管線的「邏輯模型」：一條管線 = 依序排列的構件 (piece)。
// 單線圖與實體模型都從同一份 pieces 產生，所以兩種顯示永遠一致。
//
// piece 共通欄位：
//   kind   'pipe' | 'flange' | 'elbow' | 'tee' | 'reducer' | 'valve' | 'tstrainer' | 'strainer' | 'olet' | 'gauge' | 'cap'
//   nps    管徑
//   pts    此構件的「點」(Vector3)。可撓管長度決定後，後面的構件會整批平移，只平移 pts 內的點。
//   dir    構件軸向（流向）
//   conn   兩端接頭型式：'fl' 法蘭面 / 'bw' 對焊
//   zone   'pump' = 屬於泵組（算進最小佔用空間）；'ext' = 往儲槽、往製程區的外部管段

export const DIR = {
  E: new THREE.Vector3(1, 0, 0),
  W: new THREE.Vector3(-1, 0, 0),
  U: new THREE.Vector3(0, 1, 0),
  D: new THREE.Vector3(0, -1, 0),
  S: new THREE.Vector3(0, 0, 1),
  N: new THREE.Vector3(0, 0, -1),
};

export const EPS = 0.5; // mm

export const axisIndex = (d) => {
  const ax = [Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)];
  return ax.indexOf(Math.max(...ax));
};

export class PipeLine {
  constructor({ id, nps, service, color, colorKey }) {
    this.id = id;
    this.nps = nps;
    this.service = service; // 'suction' | 'discharge' | 'instrument' | 'drain'
    this.color = color;
    this.colorKey = colorKey ?? id;
    this.pieces = [];
  }
  get tag() {
    return `${npsLabel(this.nps)}-${this.id}`;
  }
}

// 像「烏龜繪圖」一樣，從起點沿著方向一路放構件。
// 遇到需要對齊座標的地方（轉彎、三通、終點）時，前面保留的「可撓管」(flex) 會自動算出長度。
// 法蘭會自動補上：對焊件接到法蘭件之間，一定插一片焊頸法蘭。
export class RouteBuilder {
  constructor(line, warn) {
    this.line = line;
    this.warn = warn;
    this.zone = 'pump';
  }

  start(point, dir, { nps = this.line.nps, flanged = true } = {}) {
    this.p = point.clone();
    this.dir = dir.clone().normalize();
    this.nps = nps;
    this.atFace = flanged; // 目前游標是不是停在一個法蘭面上
    this.pending = null;
    return this;
  }

  startAt(port, opts = {}) {
    return this.start(port.point, port.dir, { nps: port.nps, flanged: port.flanged ?? false, ...opts });
  }

  get cursor() {
    return this.p.clone();
  }

  // ---------- 內部工具 ----------
  _push(piece) {
    piece.line = this.line;
    piece.zone = this.zone;
    piece.index = this.line.pieces.length;
    this.line.pieces.push(piece);
    return piece;
  }

  _straight(kind, len, extra = {}) {
    const a = this.p.clone();
    const b = a.clone().addScaledVector(this.dir, len);
    const piece = this._push({ kind, nps: this.nps, len, dir: this.dir.clone(), pts: { a, b, center: a.clone().lerp(b, 0.5) }, ...extra });
    this.p.copy(b);
    return piece;
  }

  _weldEnd() {
    if (this.atFace) this._flange(true);
  }

  _flangeFace() {
    if (!this.atFace) this._flange(false);
  }

  _flange(faceAtStart) {
    const s = spec(this.nps);
    const piece = this._straight('flange', s.hubY, { conn: 'fl', faceAtStart });
    piece.pts.face = (faceAtStart ? piece.pts.a : piece.pts.b).clone();
    this.atFace = !faceAtStart;
    return piece;
  }

  // 往前推進，直到「再走 before 的長度，主軸座標就等於 value」；有可撓管就用它吸收長度差。
  // 主軸 = 方向向量分量最大的軸。斜走（例如 45°）時，沿管走 1 mm，主軸座標只變 cos45° mm。
  _advanceTo(value, before, what) {
    const i = axisIndex(this.dir);
    const c = this.dir.getComponent(i);
    const d = (value - this.p.getComponent(i)) / c - before;
    this._resolve(d, what);
  }

  _resolve(d, what) {
    if (d < -EPS) {
      this.warn(`${this.line.tag}：${what}前空間不足，差 ${Math.round(-d)} mm（構件互相重疊）`);
    }
    if (this.pending) {
      const f = this.pending;
      const t = this.dir.clone().multiplyScalar(d);
      f.len = Math.max(d, 0);
      f.pts.b.copy(f.pts.a).addScaledVector(this.dir, f.len);
      f.pts.center.copy(f.pts.a).lerp(f.pts.b, 0.5);
      for (const pc of this.line.pieces.slice(f.index + 1)) {
        for (const k in pc.pts) pc.pts[k].add(t);
      }
      this.p.add(t);
      this.pending = null;
    } else if (d > EPS) {
      this._straight('pipe', d, { conn: 'bw' });
    } else if (d < -EPS) {
      this.p.addScaledVector(this.dir, d);
    }
  }

  // ---------- 直線構件 ----------
  pipe(len) {
    this._weldEnd();
    this._straight('pipe', len, { conn: 'bw' });
    this.atFace = false;
    return this;
  }

  // 長度未定的直管，由下一個座標條件（轉彎/三通/終點）決定
  flex() {
    this._weldEnd();
    if (this.pending) this.warn(`${this.line.tag}：同一段有兩個可撓管`);
    this.pending = this._straight('pipe', 0, { conn: 'bw', flex: true });
    this.atFace = false;
    return this;
  }

  valve(type, { stem = DIR.U, ends } = {}) {
    const s = spec(this.nps);
    const fl = (ends ?? (this.nps < 2 ? 'sw' : 'fl')) === 'fl';
    if (fl) this._flangeFace();
    else this._weldEnd();
    const len = type === 'check' ? s.check : fl ? s.gate : s.gate * 0.7;
    this._straight('valve', len, { valveType: type, stem: stem.clone().normalize(), conn: fl ? 'fl' : 'bw' });
    this.atFace = fl;
    return this;
  }

  // T 型過濾器兼當彎頭（Reference/Strainer T_01、T_03）：從入口短管沿主管進來、從三通支管往 newDir 出去；
  // 主管的另一端是焊頸法蘭＋盲法蘭蓋板（濾網從這裡抽出）。入口、出口都是對焊端。
  // value = 過濾器中心（三通中心）的主軸座標
  tStrainerTurn(value, newDir) {
    this._weldEnd();
    newDir = newDir.clone().normalize();
    const { Lin, L3 } = tStrainer(this.nps);
    this._advanceTo(value, Lin, 'T 型過濾器');
    const a = this.p.clone();
    const center = a.clone().addScaledVector(this.dir, Lin);
    const b = center.clone().addScaledVector(newDir, spec(this.nps).teeC);
    const cover = center.clone().addScaledVector(this.dir, L3); // 主管法蘭面（盲法蘭鎖在這裡）
    this._push({ kind: 'tstrainer', nps: this.nps, len: Lin, dir: this.dir.clone(), dir2: newDir.clone(), conn: 'bw', pts: { a, b, center, cover } });
    this.p.copy(b);
    this.dir = newDir;
    this.atFace = false;
    return this;
  }

  // Y 型或籃式過濾器：串接在直管上，兩端法蘭，面對面 A 照標準圖。
  //   Y 型（Y_01）：濾網腳往下游斜下，蓋的最低點在管中心下 B。腳端的水平偏移取 min(B, 0.45A)，
  //     讓蓋留在兩個法蘭面之間，所以斜角跟著尺寸變（約 40°～60°），不是固定 45°。
  //   籃式（Bucket_01）：本體直立，本體法蘭面在管中心上 C，底板外面在管中心下 B + G；頂蓋朝上（濾籃從上方抽出）
  strainer(type) {
    const s = spec(this.nps);
    this._flangeFace();
    const piece = this._straight('strainer', strainerFTF(type, this.nps), { strainerType: type, conn: 'fl' });
    const c = piece.pts.center;
    if (type === 'Y') {
      const { A, B } = yStrainer(this.nps);
      const capR = 0.575 * s.OD; // 蓋的半徑
      const dx = Math.min(B, 0.45 * A);
      let ang = Math.PI / 4;
      let dy = B;
      for (let k = 0; k < 6; k++) {
        dy = B - s.fT * Math.sin(ang) - capR * Math.cos(ang); // 蓋（厚 fT、斜放）的最低點落在 B
        ang = Math.atan2(dy, dx);
      }
      piece.legDir = this.dir.clone().multiplyScalar(dx).addScaledVector(DIR.D, dy).normalize();
      piece.pts.leg = c.clone().addScaledVector(this.dir, dx).addScaledVector(DIR.D, dy); // 腳端 = 蓋的內面中心
    } else {
      const { B, C, G } = bucketStrainer(this.nps);
      piece.pts.top = c.clone().addScaledVector(DIR.U, C); // 本體法蘭面
      piece.pts.bottom = c.clone().addScaledVector(DIR.D, B + G); // 底板外面
    }
    this.atFace = true;
    return this;
  }

  // 異徑管。flat = 偏心異徑管的平邊方向（例如 DIR.U = 頂平，泵吸入口防止積氣）
  reducer(toNps, { flat = null } = {}) {
    this._weldEnd();
    const r1 = radius(this.nps);
    const r2 = radius(toNps);
    const len = spec(Math.max(this.nps, toNps)).redH;
    const a = this.p.clone();
    const e = flat ? r1 - r2 : 0;
    const b = a.clone().addScaledVector(this.dir, len);
    if (flat) b.addScaledVector(flat, e);
    this._push({
      kind: 'reducer', nps: this.nps, nps2: toNps, len, dir: this.dir.clone(),
      flat: flat ? flat.clone() : null, conn: 'bw',
      pts: { a, b, center: a.clone().lerp(b, 0.5) },
    });
    this.p.copy(b);
    this.nps = toNps;
    this.atFace = false;
    return this;
  }

  // 在剛放好的直管上開一個支管口（儀表用 olet），回傳支管起點
  tap(back, branchDir, branchNps) {
    const base = this.p.clone().addScaledVector(this.dir, -back);
    const top = base.clone().addScaledVector(branchDir, radius(this.nps) + 40);
    this._push({ kind: 'olet', nps: branchNps, mainNps: this.nps, dir: branchDir.clone(), conn: 'bw', pts: { a: base, b: top, center: base.clone().lerp(top, 0.5) } });
    return { point: top, dir: branchDir.clone(), nps: branchNps, flanged: false };
  }

  // ---------- 方向改變 ----------
  // 在目前軸向座標 = value 的位置轉向 newDir（彎頭，交點 PI 在 value）
  turn(value, newDir) {
    this._weldEnd();
    newDir = newDir.clone().normalize();
    const ang = this.dir.angleTo(newDir);
    const R = elbowR(this.nps);
    const T = R * Math.tan(ang / 2);
    this._advanceTo(value, T, '彎頭');
    const a = this.p.clone();
    const pi = a.clone().addScaledVector(this.dir, T);
    const b = pi.clone().addScaledVector(newDir, T);
    const n = newDir.clone().addScaledVector(this.dir, -newDir.dot(this.dir)).normalize();
    const center = a.clone().addScaledVector(n, R);
    this._push({ kind: 'elbow', nps: this.nps, R, angle: ang, dir: this.dir.clone(), dir2: newDir.clone(), conn: 'bw', pts: { a, b, pi, center } });
    this.p.copy(b);
    this.dir = newDir;
    this.atFace = false;
    return this;
  }

  // 先走 len 的直管再轉彎（相對距離版的 turn）
  turnAfter(len, newDir) {
    this._weldEnd();
    const i = axisIndex(this.dir);
    const c = this.dir.getComponent(i);
    const T = elbowR(this.nps) * Math.tan(this.dir.angleTo(newDir) / 2);
    return this.turn(this.p.getComponent(i) + c * (len + T), newDir);
  }

  // 三通。mode：
  //   'through'   主管直通，支管往 out 方向分出（回傳支管口）
  //   'toBranch'  沿主管進來、從支管 out 方向出去（回傳主管另一端）
  //   'fromBranch'從支管進來、沿主管往 out 方向出去（回傳主管另一端）
  tee(value, { mode = 'through', out, nps2 = this.nps } = {}) {
    this._weldEnd();
    out = out.clone().normalize();
    const C = spec(this.nps).teeC;
    const M = C;
    const inDir = this.dir.clone();
    const arrive = mode === 'fromBranch' ? M : C;
    this._advanceTo(value, arrive, '三通');
    const center = this.p.clone().addScaledVector(inDir, arrive);
    let runAxis, branchDir, port, exit, exitDir, exitNps = this.nps;
    if (mode === 'through') {
      runAxis = inDir;
      branchDir = out;
      exit = center.clone().addScaledVector(inDir, C);
      exitDir = inDir;
      port = { point: center.clone().addScaledVector(out, M), dir: out, nps: nps2 };
    } else if (mode === 'toBranch') {
      runAxis = inDir;
      branchDir = out;
      exit = center.clone().addScaledVector(out, M);
      exitDir = out;
      exitNps = nps2;
      port = { point: center.clone().addScaledVector(inDir, C), dir: inDir.clone(), nps: this.nps };
    } else {
      runAxis = out;
      branchDir = inDir.clone().negate();
      exit = center.clone().addScaledVector(out, C);
      exitDir = out;
      port = { point: center.clone().addScaledVector(out, -C), dir: out.clone().negate(), nps: this.nps };
    }
    const runA = center.clone().addScaledVector(runAxis, -C);
    const runB = center.clone().addScaledVector(runAxis, C);
    const brEnd = center.clone().addScaledVector(branchDir, M);
    this._push({
      kind: 'tee', nps: this.nps, nps2: mode === 'fromBranch' ? this.nps : nps2,
      dir: runAxis.clone(), branchDir: branchDir.clone(), conn: 'bw',
      pts: { a: runA, b: runB, center, br: brEnd },
    });
    this.p.copy(exit);
    this.dir = exitDir.clone();
    this.nps = exitNps;
    this.atFace = false;
    port.flanged = false;
    return port;
  }

  // ---------- 結束 ----------
  // 管線終點落在 value。flanged=true 代表接到設備管口（法蘭面）
  endAt(value, { flanged = true } = {}) {
    if (flanged) this._flangeFace();
    else this._weldEnd();
    this._advanceTo(value, 0, '終點');
    return this.end();
  }

  gauge() {
    this._weldEnd();
    const a = this.p.clone();
    const b = a.clone().addScaledVector(this.dir, 60);
    this._push({ kind: 'gauge', nps: this.nps, dir: this.dir.clone(), conn: 'bw', pts: { a, b, center: b.clone() } });
    this.p.copy(b);
    return this.end();
  }

  // 管帽（排放管末端）。長度約等於 B16.9 管帽 E 值
  cap() {
    this._weldEnd();
    const len = Math.max(25, radius(this.nps) * 1.6);
    this._straight('cap', len, { conn: 'bw' });
    return this.end();
  }

  end() {
    if (this.pending) this._resolve(0, '終點');
    return { point: this.p.clone(), dir: this.dir.clone(), nps: this.nps, flanged: this.atFace };
  }
}

