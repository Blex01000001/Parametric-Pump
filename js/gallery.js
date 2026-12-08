import { DEFAULTS } from './layout.js';
import { buildLayout } from './layouts.js';
import { buildPlanDrawing, planBox, planSvg } from './plan.js';
import { STYLES, PUMP_TYPES } from './styles.js';
import { npsLabel, STRAINER_NAMES } from './pipeSpec.js';

// ════════════════════════════════════════════════════════════════════
// gallery —— 樣式庫頁面：每個樣式用同一套 buildLayout 排管，再用 plan.js 畫俯視圖
// ════════════════════════════════════════════════════════════════════

const KEY = 'pumpPiping.style';
const store = {
  get() { try { return localStorage.getItem(KEY); } catch { return null; } },
  set(v) { try { localStorage.setItem(KEY, v); } catch { /* 無痕視窗等情況不記住也沒關係 */ }
  },
};

// 泵間距先取最小值（與 3D 頁面套用樣式時一致），再排一次得到最終 layout
function layoutOf(style) {
  const p = { ...DEFAULTS, ...style.params };
  p.pumpSpacing = buildLayout(p).design.Smin;
  return { p, layout: buildLayout(p) };
}

const items = STYLES.map((s) => {
  const { p, layout } = layoutOf(s);
  const svg = planSvg(buildPlanDrawing(layout, planBox(layout)));
  return { s, p, layout, svg };
});

const gridEl = document.getElementById('grid');
const detailEl = document.getElementById('detail');
const filterEl = document.getElementById('filter');
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const fmt = (v) => Math.round(v).toLocaleString('en-US');

let filter = 'all';
let strFilter = 'all'; // 過濾器型式篩選（與泵型式篩選可同時使用）
let selected = STYLES.some((s) => s.id === store.get()) ? store.get() : STYLES[0].id;

function renderFilter() {
  const chips = (attr, cur, opts) =>
    opts.map(([k, label]) => `<button class="chip" role="tab" ${attr}="${k}" aria-selected="${cur === k}">${label}</button>`).join('');
  filterEl.innerHTML =
    `<span class="flabel">泵型式</span>${chips('data-f', filter, [['all', '全部'], ...Object.entries(PUMP_TYPES).map(([k, v]) => [k, v.name])])}` +
    `<span class="flabel">過濾器</span>${chips('data-s', strFilter, [['all', '全部'], ...Object.entries(STRAINER_NAMES)])}`;
}

function renderGrid() {
  const shown = items.filter((it) => (filter === 'all' || it.s.pump === filter) && (strFilter === 'all' || it.p.strainerType === strFilter));
  if (!shown.some((it) => it.s.id === selected) && shown.length) selected = shown[0].s.id;
  if (!shown.length) { gridEl.innerHTML = '<p class="empty">沒有符合條件的樣式</p>'; return; }
  gridEl.innerHTML = shown
    .map(({ s, layout, svg }) => {
      const bad = layout.warnings.length;
      return `<button class="card" data-id="${s.id}" aria-pressed="${s.id === selected}">
        <div class="thumb">${svg}</div>
        <div class="meta">
          <div class="pump">${PUMP_TYPES[s.pump].name} · ${PUMP_TYPES[s.pump].en}</div>
          <div class="name">${esc(s.name)}</div>
          <div class="tags">${s.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}${bad ? `<span class="tag bad">${bad} 項警告</span>` : ''}</div>
        </div>
      </button>`;
    })
    .join('');
}

function renderDetail() {
  const it = items.find((x) => x.s.id === selected);
  if (!it) { detailEl.innerHTML = ''; return; }
  const { s, p, layout, svg } = it;
  const d = layout.design;
  const row = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
  detailEl.innerHTML = `
    <h2>${esc(s.name)}</h2>
    <div class="pump">${PUMP_TYPES[s.pump].name} · ${PUMP_TYPES[s.pump].note}</div>
    <div class="thumb">${svg}</div>
    <div class="legend">俯視圖：藍＝管線中心線、綠＝閥件／法蘭／過濾器、灰＝泵與基礎、紅點線＝泵軸、藍虛線＝最小佔用空間框</div>
    <p>${esc(s.desc)}</p>
    <dl>
      ${row('壓力等級', `CL${p.rating}`)}
      ${row('吸入管 / 泵吸入口', `${npsLabel(p.sucNps)} / ${npsLabel(p.sucNozzle)}`)}
      ${row('吐出管 / 泵吐出口', `${npsLabel(p.disNps)} / ${npsLabel(p.disNozzle)}`)}
      ${row('過濾器', STRAINER_NAMES[p.strainerType])}
      ${row('最小泵間距', `${fmt(d.Smin)} mm`)}
      ${row('吸入集管距離', `${fmt(d.headerDist)} mm`)}
      ${row('吐出集管高度', `EL ${fmt(d.Edh)}`)}
    </dl>
    ${layout.warnings.length ? `<ul>${layout.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    <a class="btn primary" href="index.html?style=${encodeURIComponent(s.id)}">套用此樣式，開啟 3D 模型 →</a>`;
}

filterEl.addEventListener('click', (e) => {
  const b = e.target.closest('[data-f],[data-s]');
  if (!b) return;
  if (b.dataset.f) filter = b.dataset.f; else strFilter = b.dataset.s;
  renderFilter();
  renderGrid();
  renderDetail();
});
gridEl.addEventListener('click', (e) => {
  const c = e.target.closest('[data-id]');
  if (!c) return;
  selected = c.dataset.id;
  store.set(selected);
  renderGrid();
  renderDetail();
});
gridEl.addEventListener('dblclick', (e) => {
  const c = e.target.closest('[data-id]');
  if (c) location.href = `index.html?style=${encodeURIComponent(c.dataset.id)}`;
});

renderFilter();
renderGrid();
renderDetail();
window.__styles = { items };
