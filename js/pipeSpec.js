

// ════════════════════════════════════════════════════════════════════
// pipeSpec
// ════════════════════════════════════════════════════════════════════
// 管件尺寸表（單位 mm）。只用來畫圖與排管，不是採購規格。
//
// BASE（與壓力等級無關）：OD 管外徑 (B36.10)、teeC 三通中心到端 (B16.9)、redH 異徑管長度 (B16.9)
export const BASE = {
  0.75: { OD: 26.7, teeC: 29, redH: 38 },
  1: { OD: 33.4, teeC: 38, redH: 51 },
  1.5: { OD: 48.3, teeC: 57, redH: 64 },
  2: { OD: 60.3, teeC: 64, redH: 76 },
  3: { OD: 88.9, teeC: 86, redH: 89 },
  4: { OD: 114.3, teeC: 105, redH: 102 },
  6: { OD: 168.3, teeC: 143, redH: 140 },
  8: { OD: 219.1, teeC: 178, redH: 152 },
  10: { OD: 273.1, teeC: 216, redH: 178 },
  12: { OD: 323.9, teeC: 254, redH: 203 },
};

// 依壓力等級（ASME B16.5 法蘭與法蘭式管件、B16.10 閥門面對面）：
//   fOD 法蘭外徑、fT 法蘭厚、hubY 焊頸法蘭總長、bc 螺栓圓直徑、nb 螺栓數、bd 螺栓直徑、
//   gate 閘閥面對面、check 旋啟式逆止閥面對面
export const RATED = {
  150: {
    0.75: { fOD: 98.6, fT: 14.2, hubY: 52, bc: 69.9, nb: 4, bd: 12.7, gate: 117, check: 117 },
    1: { fOD: 108.0, fT: 15.7, hubY: 56, bc: 79.4, nb: 4, bd: 12.7, gate: 127, check: 165 },
    1.5: { fOD: 127.0, fT: 17.5, hubY: 62, bc: 98.4, nb: 4, bd: 12.7, gate: 165, check: 191 },
    2: { fOD: 152.4, fT: 19.1, hubY: 62, bc: 120.7, nb: 4, bd: 15.9, gate: 178, check: 203 },
    3: { fOD: 190.5, fT: 23.9, hubY: 68, bc: 152.4, nb: 4, bd: 15.9, gate: 203, check: 241 },
    4: { fOD: 228.6, fT: 23.9, hubY: 75, bc: 190.5, nb: 8, bd: 15.9, gate: 229, check: 292 },
    6: { fOD: 279.4, fT: 25.4, hubY: 87, bc: 241.3, nb: 8, bd: 19.1, gate: 267, check: 356 },
    8: { fOD: 342.9, fT: 28.6, hubY: 100, bc: 298.5, nb: 8, bd: 19.1, gate: 292, check: 495 },
    10: { fOD: 406.4, fT: 30.2, hubY: 100, bc: 362.0, nb: 12, bd: 22.2, gate: 330, check: 622 },
    12: { fOD: 482.6, fT: 31.8, hubY: 113, bc: 431.8, nb: 12, bd: 22.2, gate: 356, check: 698 },
  },
  300: {
    0.75: { fOD: 117.3, fT: 15.7, hubY: 57, bc: 82.6, nb: 4, bd: 15.9, gate: 140, check: 140 },
    1: { fOD: 124.0, fT: 17.5, hubY: 62, bc: 88.9, nb: 4, bd: 15.9, gate: 165, check: 216 },
    1.5: { fOD: 155.4, fT: 20.6, hubY: 65, bc: 114.3, nb: 4, bd: 19.1, gate: 191, check: 241 },
    2: { fOD: 165.1, fT: 22.4, hubY: 67, bc: 127.0, nb: 8, bd: 15.9, gate: 216, check: 267 },
    3: { fOD: 209.6, fT: 28.4, hubY: 79, bc: 168.1, nb: 8, bd: 19.1, gate: 283, check: 318 },
    4: { fOD: 254.0, fT: 31.8, hubY: 84, bc: 200.2, nb: 8, bd: 19.1, gate: 305, check: 356 },
    6: { fOD: 317.5, fT: 36.6, hubY: 97, bc: 269.7, nb: 12, bd: 19.1, gate: 403, check: 445 },
    8: { fOD: 381.0, fT: 41.1, hubY: 110, bc: 330.2, nb: 12, bd: 22.2, gate: 419, check: 533 },
    10: { fOD: 444.5, fT: 47.8, hubY: 116, bc: 387.4, nb: 16, bd: 25.4, gate: 457, check: 622 },
    12: { fOD: 520.7, fT: 50.8, hubY: 129, bc: 450.8, nb: 16, bd: 28.6, gate: 502, check: 711 },
  },
};
export const RATINGS = Object.keys(RATED).map(Number);

// 目前的壓力等級。buildLayout 一開始就設定；之後的排管、實體、單線都讀同一個值。
export let RATING = 150;
export const setRating = (r) => {
  if (!RATED[r]) throw new Error(`沒有 Class ${r} 的尺寸資料`);
  RATING = r;
};

export const SPEC = {};
for (const r of RATINGS) {
  SPEC[r] = {};
  for (const n of Object.keys(BASE)) SPEC[r][n] = { ...BASE[n], ...RATED[r][n] };
}

export const NPS_LIST = Object.keys(BASE).map(Number).sort((a, b) => a - b);
export const PROCESS_NPS = NPS_LIST.filter((n) => n >= 2);
// 吐出管 3"～6"：立管型（END-TOP 3in-6in 圖面）；≥ 8"：繞回落地型（END-TOP over 8in 圖面）
export const DISCHARGE_NPS = [3, 4, 6, 8, 10, 12];
export const DISCHARGE_NOZZLE_NPS = [2, 3, 4, 6, 8, 10];
export const BIG_DISCHARGE = 8;
// ≥ 8"：逆止閥出口到立管彎頭的直管長度，中間開一個排放口（comment_01）
export const DRAIN_SPOOL = 300;
export const DRAIN_NPS = 1.5;
// 吐出集管三通往上的短管長度，末端就是往製程區的界區接點（等於最小佔用空間框量到的 DASH_TEE）
export const TO_PROCESS_STUB = 500;

export function spec(nps) {
  const s = SPEC[RATING][nps];
  if (!s) throw new Error(`沒有 ${nps}" 的尺寸資料`);
  return s;
}

// ---- 過濾器外形尺寸（Reference/Strainer 標準圖） ----
// T 型（T_01、T_03）：直三通＋入口短管（對焊端，內有擋環）＋主管焊頸法蘭＋盲法蘭蓋板
//   （蓋板中心 3/4" 排放塞；≥ 8" 蓋板有吊桿 davit）。濾網從蓋板抽出。
//   [L1, L3]：L1 入口管端 → 主管法蘭面；L3 三通中心 → 主管法蘭面。出口是三通支管的對焊端（中心到端 = teeC）。
export const T_STRAINER = {
  150: { 2: [266, 128], 3: [347, 156], 4: [429, 181], 6: [606, 232], 8: [732, 280], 10: [876, 318], 12: [1014, 368] },
  300: { 2: [266, 134], 3: [347, 165], 4: [429, 191], 6: [606, 241], 8: [732, 289], 10: [876, 334], 12: [1014, 384] },
};
// Y 型（Y_01）：[A 面對面, B 管中心 → 濾網蓋底]。表只到 CL150 10"、CL300 6"，表外是估計值：
//   CL150 12"：由 8"、10" 外推；CL300 8"～12"：CL150 的 A + 2 × 兩級法蘭厚差（表內 4"、6" 就是這個差），B 同 CL150
export const Y_STRAINER = {
  150: { 2: [292, 143], 3: [397, 208], 4: [422, 273], 6: [574, 387], 8: [590, 520], 10: [680, 580], 12: [770, 640] },
  300: { 2: [308, 143], 3: [416, 208], 4: [438, 273], 6: [597, 387], 8: [615, 520], 10: [715, 580], 12: [808, 640] },
};
export const Y_ESTIMATED = { 150: [12], 300: [8, 10, 12] };
// 籃式（Bucket_01、Bucket_02）：[A 面對面, B 管中心 → 底板內面, C 管中心 → 本體法蘭面, F 本體外徑, G 底板厚, P 本體法蘭 NPS]
//   本體直立；頂蓋 = P 尺寸的盲法蘭（墊片 3 mm），濾籃從上方抽出；底板中心 3/4" 排放
export const BUCKET_STRAINER = {
  150: { 2: [480, 165, 191, 168, 10, 6], 3: [490, 165, 191, 168, 10, 6], 4: [550, 216, 203, 219, 13, 8], 6: [674, 267, 254, 273, 16, 10], 8: [756, 325, 280, 356, 19, 14], 10: [865, 400, 305, 457, 22, 18], 12: [1040, 461, 426, 610, 25, 24] },
  300: { 2: [490, 178, 203, 168, 13, 6], 3: [500, 178, 203, 168, 13, 6], 4: [620, 203, 242, 219, 19, 8], 6: [674, 267, 254, 273, 22, 10], 8: [756, 330, 280, 356, 25, 14], 10: [891, 400, 330, 457, 32, 18], 12: [1067, 470, 426, 610, 35, 24] },
};
// 籃式本體法蘭 P 大於 12" 時的法蘭尺寸（ASME B16.5；≤ 12" 直接用 RATED）
export const BIG_FLANGE = {
  150: { 14: { fOD: 533.4, fT: 35.1, bc: 476.3, nb: 12, bd: 25.4 }, 18: { fOD: 635.0, fT: 39.6, bc: 577.9, nb: 16, bd: 28.6 }, 24: { fOD: 812.8, fT: 47.8, bc: 749.3, nb: 20, bd: 31.8 } },
  300: { 14: { fOD: 584.2, fT: 53.8, bc: 514.4, nb: 20, bd: 28.6 }, 18: { fOD: 711.2, fT: 60.5, bc: 628.6, nb: 24, bd: 31.8 }, 24: { fOD: 914.4, fT: 69.9, bc: 812.8, nb: 24, bd: 38.1 } },
};
export const BUCKET_GASKET = 3;
export const flangeSpec = (nps) => BIG_FLANGE[RATING][nps] ?? spec(nps);

export const strainerRow = (table, name, nps) => {
  const row = table[RATING][nps];
  if (!row) throw new Error(`沒有 ${nps}" ${name}過濾器的尺寸資料`);
  return row;
};
// Lin = 入口短管端 → 三通中心
export const tStrainer = (nps) => {
  const [L1, L3] = strainerRow(T_STRAINER, 'T 型', nps);
  return { L1, L3, Lin: L1 - L3 };
};
export const yStrainer = (nps) => {
  const [A, B] = strainerRow(Y_STRAINER, 'Y 型', nps);
  return { A, B, est: Y_ESTIMATED[RATING].includes(nps) };
};
export const bucketStrainer = (nps) => {
  const [A, B, C, F, G, P] = strainerRow(BUCKET_STRAINER, '籃式', nps);
  return { A, B, C, F, G, P };
};
// Y 型、籃式的面對面
export const strainerFTF = (type, nps) => (type === 'Y' ? yStrainer(nps).A : bucketStrainer(nps).A);
export const STRAINER_NAMES = { T: 'T 型', Y: 'Y 型', basket: 'Bucket 籃式' };

export const radius = (nps) => spec(nps).OD / 2;

// 長半徑彎頭 (LR) 的彎曲半徑 = 1.5 × 公稱管徑
export const elbowR = (nps) => 1.5 * nps * 25.4;

// 閥桿全開時，管中心到手輪的高度；手輪直徑。用公稱管徑估算。
export const valveStemH = (nps) => 150 + 4 * nps * 25.4;
export const handwheelD = (nps) => Math.max(120, 150 + 25 * nps);

// 5D 直管：5 × 公稱管徑
export const fiveD = (nps) => 5 * nps * 25.4;

export function npsLabel(nps) {
  if (nps === 0.75) return '3/4"';
  if (nps === 1.5) return '1-1/2"';
  return `${nps}"`;
}

