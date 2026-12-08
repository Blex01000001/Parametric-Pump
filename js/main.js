import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import GUI from 'three/addons/libs/lil-gui.module.min.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { PROCESS_NPS, DISCHARGE_NPS, DISCHARGE_NOZZLE_NPS, BIG_DISCHARGE, DRAIN_SPOOL, DRAIN_NPS, spec, flangeSpec, bucketStrainer, STRAINER_NAMES, radius, valveStemH, handwheelD, fiveD, npsLabel } from './pipeSpec.js';
import { DEFAULTS, buildLayout } from './layout.js';
import { Y, buildSolids } from './solid.js';
import { bowtie, buildSingleLine, updateBillboards } from './singleLine.js';
import { V, createEquipmentMaterials, pump, buildEquipment } from './equipment.js';
import { describe, buildMTO } from './info.js';

// ════════════════════════════════════════════════════════════════════
// main
// ════════════════════════════════════════════════════════════════════

export const params = { ...DEFAULTS };
export const view = {
  mode: 'solid', // 'line' 單線 | 'solid' 實體 | 'both' 單線＋實體
  color: 'line',
  equipment: true,
  supports: true,
  labels: true,
  clearance: true,
  footprint: true, // 最小佔用空間虛線框
  envelopes: false,
  grid: true,
  ortho: false,
  dark: false,
};
export const SERVICE_COLORS = { suction: '#2f7fe0', discharge: '#e8622c', instrument: '#8e5cf0', drain: '#e8622c' };
export const MONO_COLOR = '#a9b1ba';

// ---------------- 場景 ----------------
export const container = document.getElementById('viewport');
export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container.appendChild(renderer.domElement);

export const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.className = 'labels';
container.appendChild(labelRenderer.domElement);

// 畫面風格參考 Plamo（iLLOCA）：米白背景、沒有地面與陰影、柔和霧面光、每個物件都有細黑輪廓線
export const THEME = {
  light: { bg: '#fbfaf6', grid: ['#dcd8cf', '#e8e5de'], edge: '#262a30' },
  dark: { bg: '#1f242b', grid: ['#3a424d', '#2d343d'], edge: '#0b0d10' },
};
export const scene = new THREE.Scene();
scene.background = new THREE.Color(THEME.light.bg);
export const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
export const keyLight = new THREE.DirectionalLight('#ffffff', 1.25);
keyLight.position.set(6000, 15000, 9000);
scene.add(keyLight, new THREE.HemisphereLight('#ffffff', '#cfc9bd', 0.9));

let grid = null;
export function makeGrid() {
  if (grid) {
    scene.remove(grid);
    grid.geometry.dispose();
    grid.material.dispose();
  }
  const [c1, c2] = THEME[view.dark ? 'dark' : 'light'].grid;
  grid = new THREE.GridHelper(60000, 30, c1, c2); // 2 m 一格，淡淡的
  grid.position.set(0, 0, -3000);
  grid.visible = view.grid;
  scene.add(grid);
}
makeGrid();

// ---------------- 描邊（輪廓線） ----------------
// 每一幀畫兩次：
//   1) 一般的彩色畫面 → colorTarget
//   2) 每個像素的「表面朝向」與「距離」→ normalTarget（另外記錄是否被選取）
// 最後用一個全螢幕著色器比對相鄰像素：朝向或距離突然改變的地方就畫線。
// 這樣圓管的左右兩側、管件的邊角、物件前後重疊處，都會自動出現輪廓。
export class OutlineRenderer {
  constructor(renderer) {
    this.renderer = renderer;
    this.colorTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.normalTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.normalTarget.depthTexture = new THREE.DepthTexture(1, 1);
    // alpha 記錄像素種類：0 = 背景、0.5 = 一般物件、1 = 被選取（NoBlending 才會照實寫入 alpha）
    this.normalMat = new THREE.MeshNormalMaterial({ opacity: 0.5, blending: THREE.NoBlending });
    this.normalSelMat = new THREE.MeshNormalMaterial({ opacity: 1, blending: THREE.NoBlending });
    this.quad = new FullScreenQuad(
      new THREE.ShaderMaterial({
        uniforms: {
          tColor: { value: this.colorTarget.texture },
          tNormal: { value: this.normalTarget.texture },
          tDepth: { value: this.normalTarget.depthTexture },
          texel: { value: new THREE.Vector2() },
          cameraNear: { value: 1 },
          cameraFar: { value: 1000 },
          isOrtho: { value: false },
          edgeColor: { value: new THREE.Color(THEME.light.edge) },
          selColor: { value: new THREE.Color('#ffd400') },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D tColor, tNormal, tDepth;
          uniform vec2 texel;
          uniform float cameraNear, cameraFar;
          uniform bool isOrtho;
          uniform vec3 edgeColor, selColor;
          varying vec2 vUv;
          float viewZ(vec2 uv) {
            float d = texture2D(tDepth, uv).x;
            if (isOrtho) return cameraNear + d * (cameraFar - cameraNear);
            return (cameraNear * cameraFar) / (cameraFar - d * (cameraFar - cameraNear));
          }
          void main() {
            vec4 base = texture2D(tColor, vUv);
            vec4 nc = texture2D(tNormal, vUv);
            float zc = viewZ(vUv);
            bool hc = nc.a > 0.25;
            bool sc = nc.a > 0.75;
            float edge = 0.0;
            float sel = 0.0;
            for (int i = 0; i < 4; i++) {
              vec2 o = i == 0 ? vec2(texel.x, 0.0) : i == 1 ? vec2(-texel.x, 0.0) : i == 2 ? vec2(0.0, texel.y) : vec2(0.0, -texel.y);
              vec4 nn = texture2D(tNormal, vUv + o);
              bool hn = nn.a > 0.25;
              bool sn = nn.a > 0.75;
              float e = 0.0;
              if (hc && !hn) e = 1.0; // 物件外框（只畫在物件這一側）
              else if (hc && hn) {
                float zn = viewZ(vUv + o);
                float zd = abs(zc - zn) / min(zc, zn);
                float nd = 1.0 - dot(nc.rgb * 2.0 - 1.0, nn.rgb * 2.0 - 1.0);
                if (zd > 0.02 && zc < zn) e = 1.0;              // 前後重疊：畫在前面的物件上
                else if (nd > 0.25 && (i == 0 || i == 2)) e = 1.0; // 稜角：只畫一側，線才不會太粗
              }
              if (sc != sn || (sc && e > 0.0)) sel = 1.0;
              edge = max(edge, e);
            }
            vec3 col = mix(base.rgb, edgeColor, edge * 0.9);
            col = mix(col, selColor, sel);
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
  }

  setSize(w, h, dpr) {
    const W = Math.round(w * dpr);
    const H = Math.round(h * dpr);
    this.colorTarget.setSize(W, H);
    this.normalTarget.setSize(W, H);
    // 取樣間距 = 裝置像素比 → 線寬在高解析度螢幕上也約 1 個 CSS 像素
    const px = Math.max(1, Math.round(dpr));
    this.quad.material.uniforms.texel.value.set(px / W, px / H);
  }

  // hide：畫表面朝向時要暫時藏起來的東西（線、透明物件）
  // selection：只放「被選取物件的複本」的小場景，不會出現在彩色畫面裡
  render(scene, camera, hide, selection) {
    const r = this.renderer;
    r.setRenderTarget(this.colorTarget);
    r.render(scene, camera);

    const bg = scene.background;
    const hidden = hide.filter((o) => o && o.visible);
    hidden.forEach((o) => (o.visible = false));
    scene.background = null;
    scene.overrideMaterial = this.normalMat;
    r.setRenderTarget(this.normalTarget);
    r.setClearColor(0x000000, 0);
    r.render(scene, camera);
    scene.overrideMaterial = null;
    if (selection.children.length) {
      // 選取物件的複本跟原物件深度完全相同，後畫的會蓋過去，把 alpha 標成 1
      r.autoClear = false;
      r.render(selection, camera);
      r.autoClear = true;
    }
    scene.background = bg;
    hidden.forEach((o) => (o.visible = true));

    const u = this.quad.material.uniforms;
    u.cameraNear.value = camera.near;
    u.cameraFar.value = camera.far;
    u.isOrtho.value = !!camera.isOrthographicCamera;
    r.setRenderTarget(null);
    this.quad.render(r);
  }
}
export const outline = new OutlineRenderer(renderer);

// 攝影機：透視 / 正交可切換（平面圖、立面圖用正交比較像圖面）
export const persp = new THREE.PerspectiveCamera(38, 1, 100, 400000);
export const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -300000, 400000);
let orthoH = 20000;
let camera = persp;
export const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.screenSpacePanning = true;
controls.maxPolarAngle = Math.PI / 2;

export const model = new THREE.Group();
export const labelGroup = new THREE.Group();
export const selScene = new THREE.Scene(); // 被選取物件的複本，只在描邊計算時使用
scene.add(model);
model.add(labelGroup);

// ---------------- 材質（每條管線一組，換顏色不用重建模型） ----------------
export const eqMats = createEquipmentMaterials();
export const matte = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0 });
export const shared = {
  flange: matte('#c9ced2'), // 法蘭：淺灰
  bolt: matte('#5f666d'),
  dark: matte('#3b4046'), // 手輪、閥桿
  white: matte('#f6f6f2'), // 壓力計錶面
  support: matte('#a9b6c1'), // 管支撐：淺藍灰
  weld: new THREE.LineBasicMaterial({ color: THEME.light.edge }),
};
export const mats = new Map();

export function lineMats(line) {
  let m = mats.get(line.id);
  if (!m) {
    m = {
      solid: matte('#ffffff'), // 管、管件
      valve: matte('#ffffff'), // 閥體、過濾器：同色系、較深
      env: new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.2, depthWrite: false, roughness: 1, metalness: 0 }),
      center: new LineMaterial({ linewidth: 3, worldUnits: false }),
      sym: new LineMaterial({ linewidth: 1.8, worldUnits: false }),
    };
    mats.set(line.id, m);
  }
  m.line = line;
  return m;
}

// 閥體顏色 = 管線顏色調深（Plamo：薄荷綠管 → 深綠過濾器、橘黃管 → 赭紅閥）
// 在 sRGB 色彩空間調亮度，結果才會跟肉眼看到的「深一階」一致
export function deeper(c) {
  const hsl = {};
  c.getHSL(hsl, THREE.SRGBColorSpace);
  return new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s + 0.05), Math.max(0, hsl.l - 0.2), THREE.SRGBColorSpace);
}

export function colorOf(line) {
  if (view.color === 'service') return SERVICE_COLORS[line.service];
  if (view.color === 'mono') return MONO_COLOR;
  return line.color;
}

// ---------------- 建模 ----------------
let layout = null;
let equipGroup, clearanceGroup, solidGroup, supportGroup, envGroup, ringGroup, lineGroup;
let symbols = [];
export const labelEls = [];
export const footGroup = new THREE.Group(); // 最小佔用空間的虛線框與尺寸
export const measureGroup = new THREE.Group(); // 量測線與數字（重建模型時保留）
model.add(footGroup, measureGroup);
let footprint = null;
let snapPts = [];
export const fmt = (v) => Math.round(v).toLocaleString('en-US');

// ---------------- 最小佔用空間（dash line 框） ----------------
// 框的規則：
//   1) 泵組管線（含閥件、手輪、法蘭）的外框，四周再外擴 DASH_MARGIN（500 mm）
//   2) 兩台泵與基礎、泵組的管支撐，整個包進來（不外擴）
//   3) 分支三通往外部管線（往儲槽、往製程區）延伸 DASH_TEE（500 mm），量到這一點為止（不再外擴）
// 往儲槽的其餘管線，以及儲槽都不算。
export const DASH_MARGIN = 500;
export const DASH_TEE = 500;

// 泵組與外部管線的交界（就是分支三通的外側端點），沿外部管線走 dist 的那一點
export function teeExtensionPoints(dist) {
  const out = [];
  for (const l of layout.lines) {
    const ps = l.pieces;
    for (let i = 0; i < ps.length - 1; i++) {
      if (ps[i].zone === ps[i + 1].zone) continue;
      const before = ps[i].zone === 'ext'; // 外部管段在交界之前（往儲槽的那條）
      const seq = before ? ps.slice(0, i + 1).reverse() : ps.slice(i + 1);
      let remain = dist;
      let last = null;
      for (const pc of seq) {
        const s = before ? pc.pts.b : pc.pts.a;
        const e = before ? pc.pts.a : pc.pts.b;
        const len = s.distanceTo(e);
        last = { p: e, r: radius(pc.nps) };
        if (len >= remain) {
          out.push({ p: s.clone().lerp(e, remain / len), r: radius(pc.nps) });
          remain = 0;
          break;
        }
        remain -= len;
      }
      if (remain > 0 && last) out.push(last);
    }
  }
  return out;
}

export function computeFootprint() {
  const piping = new THREE.Box3();
  const equip = new THREE.Box3();
  const tmp = new THREE.Box3();
  model.updateMatrixWorld(true);
  const addMesh = (o, box) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    box.union(tmp.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
  };
  solidGroup.traverse((o) => o.userData.pick?.piece?.zone === 'pump' && addMesh(o, piping));
  supportGroup.traverse((o) => o.userData.pick?.support?.zone === 'pump' && addMesh(o, equip));
  equipGroup.traverse((o) => o.userData.zone === 'pump' && addMesh(o, equip));
  const dash = piping.clone().expandByVector(new THREE.Vector3(DASH_MARGIN, 0, DASH_MARGIN)).union(equip);
  // 三通往外 500 mm 只影響平面範圍（往製程區那條是往上走，不應該把「最高 EL」也撐高）
  const tees = teeExtensionPoints(DASH_TEE);
  for (const { p, r } of tees) {
    dash.expandByPoint(new THREE.Vector3(p.x - r, dash.min.y, p.z - r));
    dash.expandByPoint(new THREE.Vector3(p.x + r, dash.min.y, p.z + r));
  }
  const withMaint = dash.clone();
  clearanceGroup.traverse((o) => addMesh(o, withMaint));
  return { dash, withMaint, tees };
}

export const footMat = new THREE.LineDashedMaterial({ color: '#1f6feb', dashSize: 250, gapSize: 150 });
export const footMaintMat = new THREE.LineDashedMaterial({ color: '#b8964a', dashSize: 150, gapSize: 150 });
export function rectLine(box, mat, y) {
  const { min, max } = box;
  const pts = [
    [min.x, min.z], [max.x, min.z], [max.x, max.z], [min.x, max.z], [min.x, min.z],
  ].map(([x, z]) => new THREE.Vector3(x, y, z));
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
  line.computeLineDistances();
  return line;
}

export function drawFootprint() {
  for (const o of [...footGroup.children]) {
    footGroup.remove(o);
    o.geometry?.dispose();
  }
  const { dash: core, withMaint } = footprint;
  footGroup.add(rectLine(withMaint, footMaintMat, 4), rectLine(core, footMat, 6));
  const L = core.max.x - core.min.x;
  const W = core.max.z - core.min.z;
  const tag = (text, pos) => {
    const el = document.createElement('div');
    el.className = 'tag dim';
    el.textContent = text;
    const o = new CSS2DObject(el);
    o.position.copy(pos);
    footGroup.add(o);
  };
  tag(`L ${fmt(L)} mm`, new THREE.Vector3((core.min.x + core.max.x) / 2, 0, core.min.z - 350));
  tag(`W ${fmt(W)} mm`, new THREE.Vector3(core.min.x - 350, 0, (core.min.z + core.max.z) / 2));
}

// 量測可以吸附的點：管件端點與中心、法蘭面、彎頭交點、支撐頂底、泵基礎角點、佔用空間框角點
export function buildSnapPoints() {
  const seen = new Set();
  snapPts = [];
  const add = (p) => {
    const k = `${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}`;
    if (seen.has(k)) return;
    seen.add(k);
    snapPts.push(p.clone());
  };
  for (const l of layout.lines) for (const pc of l.pieces) for (const k in pc.pts) add(pc.pts[k]);
  for (const s of layout.supports) {
    add(new THREE.Vector3(s.x, s.bottom, s.z));
    add(new THREE.Vector3(s.x, s.top, s.z));
  }
  for (const f of layout.design.foundations)
    for (const x of [f.x0, f.x1]) for (const z of [f.z0, f.z1]) for (const y of [0, layout.pump.foundH]) add(new THREE.Vector3(x, y, z));
  const { min, max } = footprint.dash;
  for (const x of [min.x, max.x]) for (const z of [min.z, max.z]) add(new THREE.Vector3(x, 0, z));
}

export function disposeTree(obj) {
  obj.traverse((o) => o.geometry?.dispose());
}

export function addLabel(text, pos, cls, line = null) {
  const el = document.createElement('div');
  el.className = `tag ${cls}`;
  el.textContent = text;
  el._line = line;
  const o = new CSS2DObject(el);
  o.position.copy(pos);
  labelGroup.add(o);
  labelEls.push(el);
}

export function buildLabels(eqTags) {
  for (const line of layout.lines) {
    if (line.service === 'instrument') {
      const g = line.pieces.find((p) => p.kind === 'gauge');
      if (g) addLabel('PI', g.pts.b.clone().add(new THREE.Vector3(0, 150, 0)), 'pi', line);
      continue;
    }
    if (line.service === 'drain') continue; // 排放管太短，不標管線編號
    const pipes = line.pieces.filter((p) => p.kind === 'pipe');
    if (!pipes.length) continue;
    const best = pipes.reduce((a, b) => (b.len > a.len ? b : a));
    const off = Math.abs(best.dir.y) > 0.9 ? new THREE.Vector3(radius(line.nps) + 260, 0, 0) : new THREE.Vector3(0, radius(line.nps) + 170, 0);
    addLabel(line.tag, best.pts.center.clone().add(off), 'line', line);
  }
  for (const t of eqTags) addLabel(t.text, t.pos, t.cls);
}

export function rebuild() {
  layout = buildLayout(params);
  // 構件不能重疊：泵間距不小於最小值。比最小值小（開啟、重設、拉滑桿）時，自動移到最小值
  if (params.pumpSpacing < layout.design.Smin) {
    params.pumpSpacing = layout.design.Smin;
    layout = buildLayout(params);
  }
  cSpacing.min(layout.design.Smin).updateDisplay(); // 滑桿下限 = 最小泵間距
  for (const g of [equipGroup, clearanceGroup, solidGroup, supportGroup, envGroup, ringGroup, lineGroup]) {
    if (!g) continue;
    model.remove(g);
    disposeTree(g);
  }
  labelGroup.clear();
  labelEls.length = 0;
  select(null);

  const eq = buildEquipment(layout, params, eqMats);
  equipGroup = eq.group;
  clearanceGroup = eq.clearance;
  const so = buildSolids(layout.lines, layout.supports, (l) => {
    const m = lineMats(l);
    return { pipe: m.solid, valve: m.valve, env: m.env };
  }, shared);
  solidGroup = so.group;
  supportGroup = so.supportGroup;
  envGroup = so.envGroup;
  ringGroup = so.ringGroup;
  const sl = buildSingleLine(layout.lines, lineMats);
  lineGroup = sl.group;
  symbols = sl.symbols;
  model.add(equipGroup, clearanceGroup, solidGroup, supportGroup, envGroup, ringGroup, lineGroup);

  buildLabels(eq.tags);
  applyColors();
  applyDisplay();
  footprint = computeFootprint();
  drawFootprint();
  buildSnapPoints();
  updatePanels();
  onResize();
}

let rebuildQueued = false;
export function scheduleRebuild() {
  if (rebuildQueued) return;
  rebuildQueued = true;
  requestAnimationFrame(() => {
    rebuildQueued = false;
    rebuild();
  });
}

// ---------------- 顯示切換 ----------------
export function applyColors() {
  for (const m of mats.values()) {
    const c = new THREE.Color(colorOf(m.line));
    const d = deeper(c);
    m.solid.color.copy(c);
    m.valve.color.copy(d);
    m.env.color.copy(c);
    // 單線用深一階的顏色，在米白背景上比較清楚
    m.center.color.copy(d);
    m.sym.color.copy(d);
  }
  for (const el of labelEls) if (el._line) el.style.setProperty('--c', colorOf(el._line));
}

export function applyDisplay() {
  // 單線＋實體：實體變半透明，讓中心線透出來
  const ghost = view.mode === 'both';
  const ghostMats = [...mats.values()].flatMap((m) => [m.solid, m.valve]);
  ghostMats.push(shared.flange, shared.bolt, shared.dark, shared.white, shared.support);
  for (const mat of ghostMats) {
    if (mat.transparent !== ghost) {
      mat.transparent = ghost;
      mat.needsUpdate = true;
    }
    mat.opacity = ghost ? 0.22 : 1;
    mat.depthWrite = !ghost;
  }
  solidGroup.visible = view.mode !== 'line';
  ringGroup.visible = view.mode !== 'line';
  supportGroup.visible = view.supports && view.mode !== 'line';
  lineGroup.visible = view.mode !== 'solid';
  equipGroup.visible = view.equipment;
  clearanceGroup.visible = view.equipment && view.clearance;
  envGroup.visible = view.envelopes && view.mode !== 'line';
  labelGroup.visible = view.labels;
  footGroup.visible = view.footprint;
  grid.visible = view.grid;
  for (const b of document.querySelectorAll('#modeSeg button')) b.classList.toggle('active', b.dataset.mode === view.mode);
}

export function applyTheme() {
  const t = THEME[view.dark ? 'dark' : 'light'];
  document.body.classList.toggle('dark', view.dark);
  scene.background.set(t.bg);
  outline.quad.material.uniforms.edgeColor.value.set(t.edge);
  shared.weld.color.set(t.edge);
  makeGrid();
}

export function setMode(mode) {
  view.mode = mode;
  applyDisplay();
}

// ---------------- 視角 ----------------
export const VIEWS = {
  iso: new THREE.Vector3(1.05, 0.9, 1.3),
  plan: new THREE.Vector3(0, 1, 0.0001),
  front: new THREE.Vector3(0, 0.0001, 1),
  side: new THREE.Vector3(1, 0.0001, 0),
};
let tween = null;

export function modelSphere() {
  const box = new THREE.Box3();
  box.expandByObject(solidGroup);
  if (view.equipment) box.expandByObject(equipGroup);
  return box.getBoundingSphere(new THREE.Sphere());
}

export function setView(name, animate = true) {
  const s = modelSphere();
  const dir = (name === 'fit' ? camera.position.clone().sub(controls.target) : VIEWS[name].clone()).normalize();
  const aspect = container.clientHeight > 0 ? container.clientWidth / container.clientHeight : 16 / 9;
  const half = THREE.MathUtils.degToRad(persp.fov / 2);
  const halfMin = Math.min(half, Math.atan(Math.tan(half) * aspect));
  const dist = (s.radius / Math.sin(halfMin)) * 0.82;
  const pos = s.center.clone().addScaledVector(dir, dist);
  if (view.ortho) {
    orthoH = (2 * s.radius * 0.9) / Math.min(1, aspect);
    ortho.zoom = 1;
    onResize();
  }
  if (!animate) {
    camera.position.copy(pos);
    controls.target.copy(s.center);
    controls.update();
    return;
  }
  tween = { t0: controls.target.clone(), t1: s.center, p0: camera.position.clone(), p1: pos, start: performance.now(), dur: 700 };
}

export function stepTween(now) {
  if (!tween) return;
  const k = Math.min(1, (now - tween.start) / tween.dur);
  const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  const d0 = tween.p0.clone().sub(tween.t0);
  const d1 = tween.p1.clone().sub(tween.t1);
  const q = new THREE.Quaternion().setFromUnitVectors(d0.clone().normalize(), d1.clone().normalize());
  const qe = new THREE.Quaternion().slerp(q, e);
  const dir = d0.clone().normalize().applyQuaternion(qe);
  const dist = THREE.MathUtils.lerp(d0.length(), d1.length(), e);
  controls.target.lerpVectors(tween.t0, tween.t1, e);
  camera.position.copy(controls.target).addScaledVector(dir, dist);
  if (k === 1) tween = null;
}

export function setOrtho(on) {
  const target = controls.target;
  const half = THREE.MathUtils.degToRad(persp.fov / 2);
  if (on) {
    orthoH = 2 * persp.position.distanceTo(target) * Math.tan(half);
    ortho.position.copy(persp.position);
    ortho.quaternion.copy(persp.quaternion);
    ortho.zoom = 1;
    camera = ortho;
  } else {
    const dist = orthoH / ortho.zoom / (2 * Math.tan(half));
    const dir = ortho.position.clone().sub(target).normalize();
    persp.position.copy(target).addScaledVector(dir, dist);
    camera = persp;
  }
  controls.object = camera;
  onResize();
  controls.update();
}

// ---------------- 點選 ----------------
export const raycaster = new THREE.Raycaster();
let downAt = null;
export const infoEl = document.getElementById('info');
export const INFO_EMPTY = '<div class="muted">點選管件、閥門或設備查看資訊</div>';

export function pickKey(p) {
  return p.piece ?? p.support ?? p.equip;
}

// 選取：把被選物件的網格複製一份放進 selScene。描邊著色器會把它們的外框畫成黃色（Plamo 的選取樣式）。
// 單線模式下實體是隱藏的，複本仍會畫出黃色外框，看得出選到哪一段。
export function select(pick) {
  selScene.clear();
  if (!pick) {
    infoEl.innerHTML = INFO_EMPTY;
    return;
  }
  const key = pickKey(pick);
  for (const g of [solidGroup, supportGroup, equipGroup]) {
    g.traverse((o) => {
      const p = o.userData.pick;
      if (!o.isMesh || !p || pickKey(p) !== key) return;
      const h = new THREE.Mesh(o.geometry, outline.normalSelMat);
      h.position.copy(o.position);
      h.quaternion.copy(o.quaternion);
      h.scale.copy(o.scale);
      selScene.add(h);
    });
  }
  const d = describe(pick);
  infoEl.innerHTML =
    `<div class="info-title">${d.title}</div><dl>` +
    d.rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('') +
    '</dl>';
}

// ---------------- 量測 ----------------
// 量測模式：點兩個點，畫出距離。游標 14 px 內有特徵點（管件端點、法蘭面、支撐頂底、基礎角點…）就吸附；
// 沒有就取看得到的物件表面；再沒有就取地面 (EL 0)。
export const measure = { active: false, first: null };
export const measureMat = new LineMaterial({ color: '#e8590c', linewidth: 2.5, worldUnits: false, depthTest: false, transparent: true });
export const previewMat = new LineMaterial({ color: '#e8590c', linewidth: 1.5, worldUnits: false, depthTest: false, transparent: true, dashed: false, opacity: 0.7 });
export const snapEl = document.createElement('div');
snapEl.className = 'snap';
export const snapMarker = new CSS2DObject(snapEl);
snapMarker.visible = false;
scene.add(snapMarker);
let preview = null;
export const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

export function eventNdc(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  return {
    rect,
    sx: e.clientX - rect.left,
    sy: e.clientY - rect.top,
    ndc: new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1),
  };
}

export const isShown = (o) => {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};

export function measurePoint(e) {
  const { rect, sx, sy, ndc } = eventNdc(e);
  let best = null;
  let bestD = 14;
  const v = new THREE.Vector3();
  for (const p of snapPts) {
    v.copy(p).project(camera);
    if (v.z < -1 || v.z > 1) continue;
    const d = Math.hypot(((v.x + 1) / 2) * rect.width - sx, ((1 - v.y) / 2) * rect.height - sy);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (best) return { p: best.clone(), snapped: true };
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects([solidGroup, supportGroup, equipGroup], true).find((h) => h.object.isMesh && isShown(h.object));
  if (hit) return { p: hit.point.clone(), snapped: false };
  const g = new THREE.Vector3();
  return raycaster.ray.intersectPlane(groundPlane, g) ? { p: g, snapped: false } : null;
}

export function segmentLine(a, b, mat) {
  const line = new LineSegments2(new LineSegmentsGeometry().setPositions([a.x, a.y, a.z, b.x, b.y, b.z]), mat);
  line.renderOrder = 999;
  return line;
}

export function clearPreview() {
  if (!preview) return;
  measureGroup.remove(preview);
  preview.geometry.dispose();
  preview = null;
}

export function addMeasurement(a, b) {
  measureGroup.add(segmentLine(a, b, measureMat));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const el = document.createElement('div');
  el.className = 'tag measure';
  el.innerHTML = `${fmt(a.distanceTo(b))} mm<small>ΔE ${fmt(dx)} · ΔN ${fmt(-dz)} · ΔEL ${fmt(dy)}<br>水平距離 ${fmt(Math.hypot(dx, dz))}</small>`;
  const o = new CSS2DObject(el);
  o.position.copy(a).lerp(b, 0.5);
  measureGroup.add(o);
  for (const p of [a, b]) {
    const dot = document.createElement('div');
    dot.className = 'snap';
    const m = new CSS2DObject(dot);
    m.position.copy(p);
    measureGroup.add(m);
  }
}

export function clearMeasurements() {
  clearPreview();
  measure.first = null;
  for (const o of [...measureGroup.children]) {
    measureGroup.remove(o);
    o.geometry?.dispose();
  }
}

export function setMeasure(on) {
  measure.active = on;
  measure.first = null;
  clearPreview();
  snapMarker.visible = false;
  document.body.classList.toggle('measuring', on);
  document.querySelector('#toolSeg [data-tool="measure"]').classList.toggle('active', on);
}

renderer.domElement.addEventListener('pointermove', (e) => {
  if (!measure.active) return;
  const hit = measurePoint(e);
  snapMarker.visible = !!hit;
  if (!hit) return;
  snapMarker.position.copy(hit.p);
  snapEl.classList.toggle('free', !hit.snapped);
  clearPreview();
  if (measure.first) {
    preview = segmentLine(measure.first, hit.p, previewMat);
    measureGroup.add(preview);
  }
});

renderer.domElement.addEventListener('pointerdown', (e) => (downAt = [e.clientX, e.clientY]));
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) return;
  if (measure.active) {
    const hit = measurePoint(e);
    if (!hit) return;
    if (!measure.first) {
      measure.first = hit.p;
    } else {
      clearPreview();
      addMeasurement(measure.first, hit.p);
      measure.first = null;
    }
    return;
  }
  raycaster.setFromCamera(eventNdc(e).ndc, camera);
  // 單線模式下實體是隱藏的，但仍拿來做點選判定（點到管線附近就算）
  const targets = [solidGroup];
  if (supportGroup.visible) targets.push(supportGroup);
  if (view.equipment) targets.push(equipGroup);
  const hit = raycaster.intersectObjects(targets, true).find((h) => h.object.userData.pick);
  select(hit ? hit.object.userData.pick : null);
});

// ---------------- 平面單線圖 → AutoCAD ----------------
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

export function buildPlanDrawing() {
  const box = footprint.dash;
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
    rect(E, xp - g.ODs * 0.56, g.zSuc, xp + g.ODs * 0.56, -g.Wv / 2); // 吸入管口
    circle(E, [xp, 0], g.ODd * 0.62); // 吐出管口（朝上）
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
    s: `PUMP PIPING PLAN (END-TOP)  CL${layout.design.rating}  ${Math.round(L)} x ${Math.round(W)}`,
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

export const cadDlg = document.getElementById('cadDlg');
let cadPlan = null;
export function openCadPreview() {
  cadPlan = buildPlanDrawing();
  document.getElementById('cadSvg').innerHTML = planSvg(cadPlan);
  const counts = {};
  for (const it of cadPlan.items) counts[it.l] = (counts[it.l] ?? 0) + 1;
  document.getElementById('cadInfo').textContent =
    `範圍 ${fmt(cadPlan.L)} × ${fmt(cadPlan.W)} mm · 共 ${cadPlan.items.length} 個圖元（` +
    Object.entries(counts).map(([k, v]) => `${k} ${v}`).join('、') + '）';
  setCadMsg(CAD_BRIDGE ? '' : '下載圖元檔後，在 AutoCAD 載入 PUMPPIPE.lsp，輸入 PP_FILE 並選取該檔即可繪圖。', 'muted');
  cadDlg.hidden = false;
}

export function setCadMsg(text, cls = '') {
  const el = document.getElementById('cadMsg');
  el.textContent = text;
  el.className = cls;
}

// 只有頁面由本機橋接服務（PumpPiping.bat）提供時才能 POST /draw；
// 放在 GitHub Pages（https）上時，瀏覽器會擋 https → 本機位址，所以改為下載圖元檔，
// 再由 AutoCAD 的 PP_FILE 指令讀檔（PUMPPIPE.lsp 原本就有，格式與橋接服務寫的資料檔相同）。
const CAD_BRIDGE = ['127.0.0.1', 'localhost'].includes(location.hostname);

// 圖元 → PUMPPIPE.lsp 讀的資料檔（| 分隔、純 ASCII）。格式見 PUMPPIPE.lsp 檔頭；
// 與 Start-PumpBridge.ps1 的 ConvertTo-DataLines 輸出相同，改格式時三邊要一起改。
const CAD_LAYERS = ['PP_BOUNDARY', 'PP_EQUIP', 'PP_CENTER', 'PP_PIPE', 'PP_VALVE', 'PP_TEXT', 'PP_DIM'];
export function planToDataText(plan) {
  const num = (v) => {
    const d = Number(v);
    if (!Number.isFinite(d) || Math.abs(d) > 1e7) throw new Error(`不是有效數字：${v}`);
    return String(Math.round(d * 1e4) / 1e4);
  };
  const safe = (t) => String(t).replace(/[^\x20-\x7e]|\|/g, '?').slice(0, 200); // LISP 讀中文會亂碼
  const lines = [`# generated by index.html at ${new Date().toISOString()}`, `S|${num(plan.L)}|${num(plan.W)}`];
  plan.items.forEach((it, i) => {
    if (!CAD_LAYERS.includes(it.l)) throw new Error(`第 ${i + 1} 個圖元的圖層 ${it.l} 不在允許清單內`);
    const p = it.p.map(num);
    switch (it.t) {
      case 'L': lines.push(`L|${it.l}|${p.join('|')}`); break;
      case 'P': lines.push(`P|${it.l}|${it.c === 1 ? 1 : 0}|${p.join('|')}`); break;
      case 'C': lines.push(`C|${it.l}|${p.join('|')}|${num(it.r)}`); break;
      case 'A': lines.push(`A|${it.l}|${p.join('|')}|${num(it.r)}|${num(it.a0)}|${num(it.a1)}`); break;
      case 'T': lines.push(`T|${it.l}|${p.join('|')}|${num(it.h)}|${num(it.r)}|${it.j === 'MC' ? 'MC' : 'BL'}|${safe(it.s)}`); break;
      case 'D': lines.push(`D|${it.l}|${p.join('|')}|${it.q.map(num).join('|')}|${num(it.r)}`); break;
      default: throw new Error(`第 ${i + 1} 個圖元的種類 ${it.t} 不認得`);
    }
  });
  return lines.join('\r\n') + '\r\n';
}

export function downloadPlan() {
  if (!cadPlan) return;
  try {
    const blob = new Blob([planToDataText(cadPlan)], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'pumppipe_plan.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setCadMsg(`已下載 pumppipe_plan.txt（${cadPlan.items.length} 個圖元）。在 AutoCAD 輸入 PP_FILE 並選取此檔。`, 'ok');
  } catch (e) {
    setCadMsg(`圖元資料有誤：${e.message}`, 'bad');
  }
}

export async function sendPlanToAutoCAD() {
  if (!cadPlan) return;
  setCadMsg(`傳送 ${cadPlan.items.length} 個圖元到 AutoCAD…`, 'muted');
  try {
    const res = await fetch('/draw', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cadPlan) });
    const r = await res.json();
    setCadMsg(r.message, r.ok ? 'ok' : 'bad');
  } catch (e) {
    setCadMsg(`連不到橋接服務（${e.message}）。請確認 PumpPiping 的 PowerShell 視窗還開著，或改用「下載圖元檔」。`, 'bad');
  }
}

document.getElementById('cadSend').addEventListener('click', sendPlanToAutoCAD);
document.getElementById('cadDownload').addEventListener('click', downloadPlan);
document.getElementById('cadSend').hidden = !CAD_BRIDGE;
document.getElementById('cadClose').addEventListener('click', () => (cadDlg.hidden = true));

// ---------------- 面板 ----------------
export function updatePanels() {
  const warnEl = document.getElementById('warn');
  const items = [
    ...layout.warnings.map((w) => `<li class="bad">${w}</li>`),
    ...layout.notes.map((n) => `<li class="note">${n}</li>`),
  ];
  warnEl.innerHTML = items.length ? `<ul>${items.join('')}</ul>` : '';
  warnEl.hidden = !items.length;

  const rows = buildMTO(layout.lines, layout.supports);
  document.querySelector('#mto tbody').innerHTML = rows
    .map((r) => `<tr><td>${r.name}</td><td>${r.size}</td><td class="num">${r.qtyText}</td></tr>`)
    .join('');

  // 最小佔用空間
  const d = layout.design;
  const { dash: core, withMaint } = footprint;
  const L = core.max.x - core.min.x;
  const W = core.max.z - core.min.z;
  const Lm = withMaint.max.x - withMaint.min.x;
  const Wm = withMaint.max.z - withMaint.min.z;
  const m2 = (a, b) => ((a * b) / 1e6).toFixed(1);
  // dim = 滑鼠移到這一列時，在模型上標紅色尺寸（見 hoverDims）；沒有 dim 的列不標
  const row = (dim, dt, dd, cls = '') => {
    const a = dim ? ` data-dim="${dim}"` : '';
    return `<dt${a}>${dt}</dt><dd${a}${cls ? ` class="${cls}"` : ''}>${dd}</dd>`;
  };
  setHoverDim(null); // 面板重畫後，舊的尺寸線可能已經不對
  document.getElementById('spaceBody').innerHTML =
    `<div data-dim="foot"><div class="big">${fmt(L)} × ${fmt(W)} mm</div>` +
    `<div class="muted">L（沿泵排列）× W（沿泵軸）· ${m2(L, W)} m² · 最高 EL ${fmt(core.max.y)}</div>` +
    `<div class="muted">虛線框 = 泵組管線外擴 ${DASH_MARGIN} mm，分支三通往外 ${DASH_TEE} mm</div></div>` +
    '<dl>' +
    row('maint', '含馬達維修空間', `${fmt(Lm)} × ${fmt(Wm)} mm（${m2(Lm, Wm)} m²）`) +
    row(null, '壓力等級', `CL${d.rating}`) +
    row('S', '泵間距', `${fmt(d.S)} mm（最小 ${fmt(d.Smin)}）`) +
    row(null, '吸入配置', d.vert ? '垂直落管（上方集管）' : '水平集管') +
    row(null, '過濾器', `${STRAINER_NAMES[d.strainerType]}${d.strainerType === 'T' ? '（在轉角）' : '（在支管上，轉角用彎頭）'}`) +
    row('header', '吸入集管距離', `${fmt(d.headerDist)} mm（最小值）`) +
    (d.vert
      ? row('sucHdr', '吸入集管高度', `EL ${fmt(d.Edh)}（與吐出集管同高）`) +
        (d.dropOff > 0 ? row('drop', '落管偏移', `${fmt(d.dropOff)} mm（泵中心線往 +X）`) : row(null, '落管位置', '在泵中心線上'))
      : '') +
    row('tsStraight', '過濾器後直管', `${fmt(d.straightAfterTs)} mm${d.strainerType !== 'T' ? '（含壓力計）' : d.vert ? `（含壓力計、${npsLabel(DRAIN_NPS)} 排放）` : ''}`) +
    row('fiveD', '異徑管小端 5D', `${fmt(d.fiveDLen)} mm`) +
    row(null, '吐出配置', d.big ? '≥ 8"：繞回落地型' : '3"～6"：立管型') +
    (d.big
      ? row('bop', '落地段 BOP', `${fmt(d.lowRunBOP)} mm`) +
        row('lowClear', '落地段 ↔ 基礎', `${fmt(d.lowClear)} mm（管外壁到基礎側面）`) +
        row('off', '落地段中心偏移', `${fmt(d.riserOffset)} mm（X）`) +
        row('drainSpool', '逆止閥後直管', `${fmt(DRAIN_SPOOL)} mm（含 ${npsLabel(DRAIN_NPS)} 排放）`)
      : row('off', '吐出立管偏移', `${fmt(d.riserOffset)} mm（X、Z 各）`) +
        row('own', '立管支撐 ↔ 自己基礎', `${fmt(d.ownGap)} mm（設定 ${fmt(d.ownGapSet)}）`)) +
    row('gap', d.big ? '吐出管外壁 ↔ 鄰泵基礎' : '彎頭支撐 ↔ 鄰泵基礎', `${fmt(d.supportGap)} mm（要求 ≥ ${fmt(d.supportGapReq)}）`, d.gapViolations.length ? 'bad' : '') +
    row('Edh', '吐出集管高度', `EL ${fmt(d.Edh)}`) +
    '</dl>' +
    (d.S === d.Smin ? '' : `<button id="useMinSpacing">套用最小泵間距 ${fmt(d.Smin)} mm</button>`);
  document.getElementById('useMinSpacing')?.addEventListener('click', () => {
    params.pumpSpacing = layout.design.Smin;
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
    rebuild();
  });
  updateGapAlert();
}

// ---------------- 吐出管 ↔ 泵基礎 淨距警告 ----------------
// 只要有一處淨距小於要求值（預設 600 mm；鄰泵基礎側面 ↔ 3"～6" 彎頭支撐中心／≥ 8" 落地段管外壁，沿 X 量）：
//   1) 畫面上方跳出紅色警告框（按「知道了」可收起；狀況改變時會再跳出）
//   2) 3D 裡從量測點畫一條紅線到基礎最近的邊或角，標出實際距離
export const gapGroup = new THREE.Group();
model.add(gapGroup);
export const gapLineMat = new LineMaterial({ color: '#d0312d', linewidth: 3, worldUnits: false, depthTest: false, transparent: true });
let gapAlertKey = '';
let gapAlertDismissed = '';

export function updateGapAlert() {
  for (const o of [...gapGroup.children]) {
    gapGroup.remove(o);
    o.geometry?.dispose();
  }
  const d = layout.design;
  const v = d.gapViolations;
  const el = document.getElementById('gapAlert');
  if (!v.length) {
    el.hidden = true;
    gapAlertKey = '';
    return;
  }
  for (const c of v) {
    const a = new THREE.Vector3(c.from.x, 15, c.from.z);
    const b = new THREE.Vector3(c.near.x, 15, c.near.z);
    const pos = [a.x, a.y, a.z, b.x, b.y, b.z];
    if (Math.hypot(c.origin.x - c.from.x, c.origin.z - c.from.z) > 1) pos.push(c.origin.x, 15, c.origin.z, a.x, a.y, a.z); // 從量測點拉到尺寸線
    const line = new LineSegments2(new LineSegmentsGeometry().setPositions(pos), gapLineMat);
    line.renderOrder = 999;
    gapGroup.add(line);
    const tag = document.createElement('div');
    tag.className = 'tag gapbad';
    tag.textContent = `${fmt(c.gap)} mm < ${fmt(d.supportGapReq)}`;
    const o = new CSS2DObject(tag);
    o.position.copy(a).lerp(b, 0.5);
    gapGroup.add(o);
  }
  const key = v.map((c) => `${c.line.id}>${c.pump}:${Math.round(c.gap)}`).join(',');
  document.getElementById('gapAlertText').innerHTML =
    `<b>${d.big ? '吐出管外壁' : '彎頭支撐'}離鄰泵基礎不足 ${fmt(d.supportGapReq)} mm</b><br>` +
    v.map((c) => `${c.line.tag} 的${c.what} ↔ ${c.pump} 基礎：<b>${fmt(c.gap)} mm</b>`).join('<br>') +
    `<br>請把泵間距加大到至少 ${fmt(d.Smin)} mm。`;
  // 同一個狀況收起後就不再跳；距離或對象改變時再跳出來
  if (key !== gapAlertKey) gapAlertDismissed = '';
  gapAlertKey = key;
  el.hidden = gapAlertDismissed === key;
}

document.getElementById('gapAlertOk').addEventListener('click', () => {
  gapAlertDismissed = gapAlertKey;
  document.getElementById('gapAlert').hidden = true;
});
document.getElementById('gapAlertFix').addEventListener('click', () => {
  params.pumpSpacing = layout.design.Smin;
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
  rebuild();
});

// ---------------- 最小佔用空間：滑鼠移到項目上 → 模型上標紅色尺寸 ----------------
// 每個項目 (data-dim) 對應一組尺寸：尺寸線 + 延伸線 + 兩端箭頭 + 數字。線不會被模型擋住（不做深度測試）。
// 平面方向的尺寸放在地面附近 (EL 20)；高度方向與沿管子的尺寸放在量測點旁邊。
export const hoverDimGroup = new THREE.Group();
model.add(hoverDimGroup);
export const hoverDimMat = new LineMaterial({ color: '#d0312d', linewidth: 2, worldUnits: false, depthTest: false, transparent: true });
let hoverDimKey = null;

// 一條尺寸。a、b = 尺寸線兩端；ea、eb = 延伸線的起點（量測點）。省略 = 那一端沒有延伸線
export function addDim({ a, b, ea = a, eb = b, text }) {
  const pos = [];
  const seg = (p, q) => pos.push(p.x, p.y, p.z, q.x, q.y, q.z);
  seg(a, b);
  for (const [e, p] of [[ea, a], [eb, b]]) {
    const d = p.clone().sub(e);
    const n = d.length();
    if (n > 1) seg(e, p.clone().addScaledVector(d.divideScalar(n), 80)); // 延伸線超出尺寸線 80 mm
  }
  const len = a.distanceTo(b);
  if (len > 1) {
    const u = b.clone().sub(a).divideScalar(len);
    const w = Math.abs(u.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-u.z, 0, u.x).normalize();
    const ah = Math.min(140, len * 0.3); // 箭頭長度
    for (const [p, s] of [[a, 1], [b, -1]]) {
      for (const k of [1, -1]) seg(p, p.clone().addScaledVector(u, s * ah).addScaledVector(w, k * ah * 0.32));
    }
  }
  const line = new LineSegments2(new LineSegmentsGeometry().setPositions(pos), hoverDimMat);
  line.renderOrder = 1000;
  hoverDimGroup.add(line);
  const el = document.createElement('div');
  el.className = 'tag dimhot';
  el.textContent = text;
  const o = new CSS2DObject(el);
  o.position.copy(a).lerp(b, 0.5);
  hoverDimGroup.add(o);
}

// 面板項目 → 要標的尺寸。量測點與面板上的數字用同一份資料（layout.design 與記下來的構件）
export function hoverDims(key) {
  const d = layout.design;
  const g = layout.pump;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const Y0 = 20;
  const [mA] = d.marks;
  const fz1 = g.baseZ1 + g.fMargin; // 基礎馬達側的邊
  const out = [];
  // 沿管子量長度：尺寸線平移到管子的 −X 側（管外 250 mm）
  const alongPipe = (pc) => {
    const w = new THREE.Vector3(-pc.dir.z, 0, pc.dir.x).normalize();
    if (w.x > 0) w.negate();
    w.multiplyScalar(radius(pc.nps) + 250);
    out.push({ a: pc.pts.a.clone().add(w), b: pc.pts.b.clone().add(w), ea: pc.pts.a, eb: pc.pts.b, text: `${fmt(pc.len)} mm` });
  };
  // ≥ 8" 落地段：中心線 X、中段 Z、中心高
  const lowRun = (m) => ({
    x: m.lowStart.pts.pi.x,
    z: (m.lowStart.pts.pi.z + m.riserBottom.pts.pi.z) / 2,
    y: m.lowStart.pts.pi.y,
    r: radius(m.lowStart.nps),
  });
  switch (key) {
    case 'foot':
    case 'maint': {
      const bx = key === 'foot' ? footprint.dash : footprint.withMaint;
      const zD = bx.min.z - 800;
      const xD = bx.min.x - 800;
      out.push({ a: V(bx.min.x, Y0, zD), b: V(bx.max.x, Y0, zD), ea: V(bx.min.x, Y0, bx.min.z), eb: V(bx.max.x, Y0, bx.min.z), text: `L ${fmt(bx.max.x - bx.min.x)} mm` });
      out.push({ a: V(xD, Y0, bx.min.z), b: V(xD, Y0, bx.max.z), ea: V(bx.min.x, Y0, bx.min.z), eb: V(bx.min.x, Y0, bx.max.z), text: `W ${fmt(bx.max.z - bx.min.z)} mm` });
      break;
    }
    case 'S': {
      // 兩台泵中心線之間，尺寸線放在基礎馬達側外面
      const zD = fz1 + 500;
      out.push({ a: V(layout.xA, Y0, zD), b: V(layout.xB, Y0, zD), ea: V(layout.xA, Y0, 0), eb: V(layout.xB, Y0, 0), text: `${fmt(d.S)} mm` });
      break;
    }
    case 'header': {
      // 泵殼中心 (Z = 0) → 吸入集管中心線，尺寸線放在虛線框內側
      const xD = footprint.dash.min.x + 250;
      out.push({ a: V(xD, Y0, 0), b: V(xD, Y0, layout.zH), ea: V(layout.xA, Y0, 0), eb: V(layout.xA, Y0, layout.zH), text: `${fmt(d.headerDist)} mm` });
      break;
    }
    case 'sucHdr': {
      // 垂直吸入：地面 → 上方吸入集管中心線，在泵 A 落管頂彎頭旁（往 −Z 側）
      const p = mA.dropTop.pts.pi;
      const zD = p.z - 450;
      out.push({ a: V(p.x, 0, zD), b: V(p.x, p.y, zD), ea: V(p.x, 0, p.z), eb: p.clone(), text: `EL ${fmt(p.y)}` });
      break;
    }
    case 'drop': {
      // 垂直吸入：泵 A 中心線 → 落管中心，沿 X；尺寸線放在吸入集管往 −Z 450
      const p = mA.dropBottom.pts.pi;
      const zD = layout.zH - 450;
      out.push({ a: V(mA.xP, Y0, zD), b: V(p.x, Y0, zD), ea: V(mA.xP, Y0, 0), eb: V(p.x, Y0, p.z), text: `${fmt(d.dropOff)} mm` });
      break;
    }
    case 'tsStraight':
      for (const m of d.marks) alongPipe(m.tsStraight);
      break;
    case 'fiveD':
      for (const m of d.marks) alongPipe(m.fiveD);
      break;
    case 'drainSpool':
      for (const m of d.marks) alongPipe(m.drainSpool);
      break;
    case 'bop':
      for (const m of d.marks) {
        const { x, z, y, r } = lowRun(m);
        const xD = x - r - 300;
        out.push({ a: V(xD, 0, z), b: V(xD, y - r, z), ea: V(x, 0, z), eb: V(x, y - r, z), text: `BOP ${fmt(y - r)}` });
      }
      break;
    case 'lowClear':
      // 自己基礎的側面 → 落地段管外壁，放在管中心高；基礎那一端從基礎頂拉延伸線
      for (const m of d.marks) {
        const { x, z, y, r } = lowRun(m);
        const xf = m.xP - d.fHalf;
        out.push({ a: V(xf, y, z), b: V(x + r, y, z), ea: V(xf, g.foundH, z), text: `${fmt(d.lowClear)} mm` });
      }
      break;
    case 'off': {
      const p = mA.riserBottom.pts.pi; // 立管中心（≥ 8" 與落地段同一條線）
      if (d.big) {
        const zD = fz1 + 500;
        out.push({ a: V(mA.xP, Y0, zD), b: V(p.x, Y0, zD), ea: V(mA.xP, Y0, 0), eb: V(p.x, Y0, mA.lowStart.pts.pi.z), text: `X ${fmt(d.riserOffset)} mm` });
      } else {
        const zD = p.z - 450;
        const xD = p.x - 450;
        out.push({ a: V(mA.xP, Y0, zD), b: V(p.x, Y0, zD), ea: V(mA.xP, Y0, 0), eb: V(p.x, Y0, p.z), text: `X ${fmt(d.riserOffset)} mm` });
        out.push({ a: V(xD, Y0, 0), b: V(xD, Y0, p.z), ea: V(mA.xP, Y0, 0), eb: V(p.x, Y0, p.z), text: `Z ${fmt(d.riserOffset)} mm` });
      }
      break;
    }
    case 'own': {
      // 3"～6"：泵 A 立管彎頭支撐中心 → 自己基礎最近的邊或角（立管位置的規則，可調）
      const p = mA.riserBottom.pts.pi;
      const f = d.foundations[0];
      const nx = THREE.MathUtils.clamp(p.x, f.x0, f.x1);
      const nz = THREE.MathUtils.clamp(p.z, f.z0, f.z1);
      out.push({ a: V(p.x, Y0, p.z), b: V(nx, Y0, nz), text: `${fmt(d.ownGap)} mm` });
      break;
    }
    case 'gap': {
      // 淨距最小的那一處，沿 X：鄰泵基礎側面 → 3"～6" 彎頭支撐中心（comment_03）／≥ 8" 落地段管外壁（comment_02）
      const c = d.gapMin;
      if (d.big) {
        // 放在管中心高；基礎那一端從基礎頂拉延伸線
        out.push({ a: V(c.near.x, d.lowY, c.near.z), b: V(c.from.x, d.lowY, c.from.z), ea: V(c.near.x, g.foundH, c.near.z), text: `${fmt(c.gap)} mm` });
      } else {
        // 尺寸線在基礎北邊往內 150；支撐那一端從支撐中心拉延伸線
        out.push({ a: V(c.near.x, Y0, c.near.z), b: V(c.from.x, Y0, c.from.z), eb: V(c.origin.x, Y0, c.origin.z), text: `${fmt(c.gap)} mm` });
      }
      break;
    }
    case 'Edh': {
      // 地面 → 吐出集管中心線，在泵 A 立管頂的彎頭旁
      const p = mA.riserTop.pts.pi;
      const xD = p.x - 450;
      out.push({ a: V(xD, 0, p.z), b: V(xD, p.y, p.z), ea: V(p.x, 0, p.z), eb: p.clone(), text: `EL ${fmt(p.y)}` });
      break;
    }
  }
  return out;
}

export function setHoverDim(key) {
  if (key === hoverDimKey) return;
  hoverDimKey = key;
  for (const o of [...hoverDimGroup.children]) {
    hoverDimGroup.remove(o);
    o.geometry?.dispose();
  }
  for (const el of document.querySelectorAll('#space .hot')) el.classList.remove('hot');
  if (!key || !layout) return;
  for (const el of document.querySelectorAll(`#space [data-dim="${key}"]`)) el.classList.add('hot');
  for (const dim of hoverDims(key)) addDim(dim);
}

export const spaceBodyEl = document.getElementById('spaceBody');
spaceBodyEl.addEventListener('mouseover', (e) => {
  const el = e.target.closest('[data-dim]');
  if (el) setHoverDim(el.dataset.dim);
  else if (e.target.tagName !== 'DL') setHoverDim(null); // 在 dt 與 dd 之間的空隙時保持原樣，避免閃爍
});
spaceBodyEl.addEventListener('mouseleave', () => setHoverDim(null));
document.getElementById('space').addEventListener('toggle', () => setHoverDim(null));

// 工具列換行時高度會變：左側資訊欄的最大高度跟著調整，避免頂端被工具列蓋住
export const topbarEl = document.querySelector('.topbar');
export const syncTopbarBottom = () => {
  document.documentElement.style.setProperty('--topbar-bottom', `${Math.ceil(topbarEl.getBoundingClientRect().bottom)}px`);
};
new ResizeObserver(syncTopbarBottom).observe(topbarEl);
syncTopbarBottom();

document.getElementById('modeSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) setMode(b.dataset.mode);
});
document.getElementById('viewSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) setView(b.dataset.view);
});
document.getElementById('toolSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tool === 'measure') setMeasure(!measure.active);
  else if (b.dataset.tool === 'cad') openCadPreview();
  else clearMeasurements();
});
window.addEventListener('keydown', (e) => {
  if (e.target instanceof Element && e.target.closest('input, select, textarea')) return;
  if (e.key === '1') setMode('line');
  else if (e.key === '2') setMode('solid');
  else if (e.key === '3') setMode('both');
  else if (e.key === 'f' || e.key === 'F') setView('fit');
  else if (e.key === 'm' || e.key === 'M') setMeasure(!measure.active);
  else if (e.key === 'Escape') {
    // 量測中：先取消第一點，再按一次結束量測
    if (!cadDlg.hidden) cadDlg.hidden = true;
    else if (measure.active && measure.first) {
      measure.first = null;
      clearPreview();
    } else if (measure.active) setMeasure(false);
    else select(null);
  }
});

// ---------------- 參數面板 (lil-gui) ----------------
export const gui = new GUI({ container: document.getElementById('gui'), title: '參數 / 顯示設定' });
export const fD = gui.addFolder('顯示');
fD.add(view, 'mode', { 單線: 'line', 實體: 'solid', '單線＋實體': 'both' }).name('管線顯示').onChange(applyDisplay).listen();
fD.add(view, 'color', { 依管線編號: 'line', '依流體（吸入/吐出）': 'service', 單色: 'mono' }).name('著色').onChange(applyColors);
fD.add(view, 'equipment').name('設備（泵/儲槽）').onChange(applyDisplay);
fD.add(view, 'supports').name('管支撐').onChange(applyDisplay);
fD.add(view, 'labels').name('管線編號 / 標籤').onChange(applyDisplay);
fD.add(view, 'clearance').name('馬達維修空間').onChange(applyDisplay);
fD.add(view, 'footprint').name('最小佔用空間框').onChange(applyDisplay);
fD.add(view, 'envelopes').name('閥門操作空間').onChange(applyDisplay);
fD.add(view, 'grid').name('地面格線').onChange(applyDisplay);
fD.add(view, 'ortho').name('正交投影').onChange(setOrtho);
fD.add(view, 'dark').name('深色背景').onChange(applyTheme);

// 改變壓力等級、管徑、泵管口（泵大小跟著管口變）、吸入配置，或改變吐出立管／落地段離自己基礎的距離時，
// 泵間距先自動移到新的最小值，讓吐出管 ↔ 鄰泵基礎的淨距 ≥ NEIGHBOR_GAP。之後可以手動加大，不能小於最小值（rebuild）。
export function onSizeChange() {
  params.pumpSpacing = buildLayout(params).design.Smin;
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
  updateDischargeControls();
  scheduleRebuild();
}

export const fP = gui.addFolder('泵與管線');
fP.add(params, 'rating', { CL150: 150, CL300: 300 }).name('壓力等級').onChange(onSizeChange);
fP.add(params, 'sucNps', PROCESS_NPS).name('吸入管徑 (in)').onChange(onSizeChange);
fP.add(params, 'sucNozzle', PROCESS_NPS).name('泵吸入口 (in)').onChange(onSizeChange);
fP.add(params, 'sucLayout', { 水平集管: 'horizontal', '垂直落管（上方集管）': 'vertical' }).name('吸入配置').onChange(onSizeChange);
fP.add(params, 'strainerType', { 'T 型': 'T', 'Y 型': 'Y', 'Bucket（籃式）': 'basket' }).name('過濾器').onChange(onSizeChange);
fP.add(params, 'disNps', DISCHARGE_NPS).name('吐出管徑 (in)').onChange(onSizeChange);
fP.add(params, 'disNozzle', DISCHARGE_NOZZLE_NPS).name('泵吐出口 (in)').onChange(onSizeChange);
export const cSpacing = fP.add(params, 'pumpSpacing', 1500, 6000, 50).name('泵間距 (mm)').onChange(scheduleRebuild);
fP.add(params, 'shaftHeight', 500, 1200, 10).name('泵軸心高 (mm)').onChange(scheduleRebuild);
fP.add(params, 'disHeaderElev', 2200, 5000, 50).name('吐出集管高度 (mm)').onChange(scheduleRebuild);
export const cRiserOwn = fP.add(params, 'riserOwnGap', 300, 1500, 10).name('3～6" 立管支撐↔自己基礎 (mm)').onChange(onSizeChange);
export const cLowBOP = fP.add(params, 'lowRunBOP', 200, 1500, 10).name('≥8" 落地段 BOP (mm)').onChange(scheduleRebuild);
export const cLowClear = fP.add(params, 'lowRunClear', 50, 600, 10).name('≥8" 落地段↔基礎 (mm)').onChange(onSizeChange);

// 吐出管徑決定吐出配置：3"～6" 只顯示立管型的參數；≥ 8" 只顯示繞回落地型的參數
export function updateDischargeControls() {
  const big = params.disNps >= BIG_DISCHARGE;
  cRiserOwn.show(!big);
  cLowBOP.show(big);
  cLowClear.show(big);
}
updateDischargeControls();

export const fT = gui.addFolder('儲槽');
fT.add(params, 'tankDist', 7000, 16000, 100).name('儲槽距離 (mm)').onChange(scheduleRebuild);
fT.add(params, 'tankDia', 3000, 10000, 100).name('儲槽直徑 (mm)').onChange(scheduleRebuild);
fT.add(params, 'tankNozzleOffset', -2000, 2000, 50).name('出口 X 偏移 (mm)').onChange(scheduleRebuild);
fT.add(params, 'tankNozzleElev', 900, 3000, 50).name('出口高度 (mm)').onChange(scheduleRebuild);
fT.close();
if (window.innerWidth < 760) gui.close(); // 手機寬度先收起，避免擋住模型

gui
  .add({ reset: () => { Object.assign(params, DEFAULTS); gui.controllersRecursive().forEach((c) => c.updateDisplay()); updateDischargeControls(); rebuild(); } }, 'reset')
  .name('↺ 參數重設');

// ---------------- 迴圈 ----------------
export function onResize() {
  const w = container.clientWidth;
  const h = container.clientHeight;
  if (!w || !h) return; // 分頁隱藏時視窗大小為 0，等下一次 resize
  renderer.setSize(w, h);
  outline.setSize(w, h, renderer.getPixelRatio());
  labelRenderer.setSize(w, h);
  persp.aspect = w / h;
  persp.updateProjectionMatrix();
  Object.assign(ortho, { left: (-orthoH / 2) * (w / h), right: (orthoH / 2) * (w / h), top: orthoH / 2, bottom: -orthoH / 2 });
  ortho.updateProjectionMatrix();
  for (const m of [...[...mats.values()].flatMap((x) => [x.center, x.sym]), measureMat, previewMat, gapLineMat, hoverDimMat]) m.resolution.set(w, h);
}
window.addEventListener('resize', onResize);

rebuild();
setView('iso', false);

// 除錯用：在瀏覽器 console 可用 __pump 檢查場景
window.__pump = { scene, renderer, controls, params, view, get camera() { return camera; }, get layout() { return layout; }, rebuild, setView, setMode, openCadPreview };

renderer.setAnimationLoop((now) => {
  stepTween(now);
  controls.update();
  if (lineGroup.visible) updateBillboards(symbols, camera);
  // 畫表面朝向時要藏起來的：線條類（單線、銲道環、格線、維修空間邊線）與透明物件
  const ghost = view.mode === 'both';
  const hide = [lineGroup, ringGroup, grid, clearanceGroup, envGroup, footGroup, measureGroup, gapGroup, hoverDimGroup];
  if (ghost) hide.push(solidGroup, supportGroup);
  outline.render(scene, camera, hide, selScene);
  labelRenderer.render(scene, camera);
});

