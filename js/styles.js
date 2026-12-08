// ════════════════════════════════════════════════════════════════════
// styles —— 樣式庫的樣式清單（參數預設組合）
// ════════════════════════════════════════════════════════════════════
// 一個「樣式」= 泵型式 × 吸入配置 × 過濾器 × 吐出形式的一組參數，套到 DEFAULTS 上。
// 樣式庫頁面（styles.html）用同一套 buildLayout 產生俯視圖預覽，所以預覽與 3D 頁面一定一致。
// 樣式庫沒有新增規則；規則都在 layout.js／layouts.js。

export const PUMP_TYPES = {
  'end-top': { name: 'End-Top', en: 'End-suction / Top-discharge', note: '吸入口在殼體端面（朝 −Z，儲槽側），吐出口朝上' },
  'top-top': { name: 'Top-Top', en: 'Top-suction / Top-discharge', note: '吸入口、吐出口都朝上，沿泵軸前後排；管線從上方接入' },
};

const ET = { pumpType: 'end-top' };
const TT = { pumpType: 'top-top', sucLayout: 'horizontal' };

export const STYLES = [
  { id: 'et-h-T', pump: 'end-top', name: '水平集管 · T 型過濾器', desc: '吸入集管與泵吸入口頂平；T 型過濾器在轉角兼當彎頭。3"～6" 吐出立管型。', tags: ['水平集管', 'T 型', '立管型'], params: { ...ET, sucLayout: 'horizontal', strainerType: 'T' } },
  { id: 'et-h-Y', pump: 'end-top', name: '水平集管 · Y 型過濾器', desc: '轉角用彎頭，Y 型過濾器串在支管上（濾網腳朝下）。', tags: ['水平集管', 'Y 型', '立管型'], params: { ...ET, sucLayout: 'horizontal', strainerType: 'Y' } },
  { id: 'et-h-basket', pump: 'end-top', name: '水平集管 · 籃式過濾器', desc: '轉角用彎頭，籃式過濾器串在支管上（頂蓋朝上抽籃）；閘閥緊靠中央三通。', tags: ['水平集管', '籃式', '立管型'], params: { ...ET, sucLayout: 'horizontal', strainerType: 'basket' } },
  { id: 'et-v-T', pump: 'end-top', name: '垂直落管 · T 型過濾器', desc: '吸入集管在上方、與吐出集管同高；落管底部彎頭接 T 型過濾器。', tags: ['垂直落管', 'T 型', '立管型'], params: { ...ET, sucLayout: 'vertical', strainerType: 'T' } },
  { id: 'et-v-Y', pump: 'end-top', name: '垂直落管 · Y 型過濾器', desc: '上方集管、落管在泵中心線上，底部彎頭直接轉向泵。', tags: ['垂直落管', 'Y 型', '立管型'], params: { ...ET, sucLayout: 'vertical', strainerType: 'Y' } },
  { id: 'et-v-basket', pump: 'end-top', name: '垂直落管 · 籃式過濾器', desc: '上方集管、落管在泵中心線上，籃式過濾器串在支管上。', tags: ['垂直落管', '籃式', '立管型'], params: { ...ET, sucLayout: 'vertical', strainerType: 'basket' } },
  { id: 'et-h-big', pump: 'end-top', name: '水平集管 · ≥ 8" 吐出落地型', desc: '吐出管 8"：斜走往馬達側、沿基礎側面落到 BOP，再水平往吸入側、立管上到集管。', tags: ['水平集管', 'T 型', '落地型'], params: { ...ET, sucLayout: 'horizontal', strainerType: 'T', disNps: 8, disNozzle: 6 } },
  { id: 'tt-T', pump: 'top-top', name: 'Top-Top · T 型過濾器', desc: '吸入支管走到吸入口上方再彎頭往下；T 型過濾器在轉角。吐出立管在泵正上方（逆止閥 + 閘閥）。', tags: ['Top-Top', 'T 型', '直立立管'], params: { ...TT, strainerType: 'T' } },
  { id: 'tt-Y', pump: 'top-top', name: 'Top-Top · Y 型過濾器', desc: '轉角用彎頭，Y 型過濾器串在支管上。', tags: ['Top-Top', 'Y 型', '直立立管'], params: { ...TT, strainerType: 'Y' } },
  { id: 'tt-basket', pump: 'top-top', name: 'Top-Top · 籃式過濾器', desc: '轉角用彎頭，籃式過濾器串在支管上；閘閥緊靠中央三通。', tags: ['Top-Top', '籃式', '直立立管'], params: { ...TT, strainerType: 'basket' } },
  { id: 'tt-big', pump: 'top-top', name: 'Top-Top · 8" 吐出', desc: '吐出管 8"（泵吐出口 6"），立管仍在泵正上方；集管高度依閥件自動加高。', tags: ['Top-Top', 'T 型', '直立立管'], params: { ...TT, strainerType: 'T', disNps: 8, disNozzle: 6 } },
];

export const styleById = (id) => STYLES.find((s) => s.id === id) ?? null;
