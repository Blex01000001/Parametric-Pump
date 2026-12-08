import { RATING, spec, tStrainer, yStrainer, bucketStrainer, npsLabel } from './pipeSpec.js';
import { Y } from './solid.js';

// ════════════════════════════════════════════════════════════════════
// info
// ════════════════════════════════════════════════════════════════════

export const VALVE_NAMES = {
  gate: '閘閥 Gate Valve',
  check: '逆止閥 Swing Check',
};

export function pieceName(pc) {
  switch (pc.kind) {
    case 'pipe': return '直管 Pipe';
    case 'flange': return '焊頸法蘭 WN Flange';
    case 'elbow': return `${Math.round((pc.angle * 180) / Math.PI)}° 長半徑彎頭 LR Elbow`;
    case 'tee': return pc.nps === pc.nps2 ? '等徑三通 Tee' : '異徑三通 Red. Tee';
    case 'reducer': return pc.flat ? '偏心異徑管 Ecc. Reducer（頂平）' : '同心異徑管 Conc. Reducer';
    case 'valve': return (pc.conn === 'fl' ? '' : pc.line.service === 'drain' ? '排放' : '根部') + (VALVE_NAMES[pc.valveType] ?? pc.valveType);
    case 'tstrainer': return 'T 型過濾器 T-Strainer';
    case 'strainer': return pc.strainerType === 'Y' ? 'Y 型過濾器 Y-Strainer' : '籃式過濾器 Basket Strainer';
    case 'olet': return '支管座 Weldolet';
    case 'gauge': return '壓力計 PI';
    case 'cap': return '管帽 Cap';
    default: return pc.kind;
  }
}

export function pieceSize(pc) {
  if (pc.kind === 'reducer' || (pc.kind === 'tee' && pc.nps2 !== pc.nps)) return `${npsLabel(pc.nps)} × ${npsLabel(pc.nps2)}`;
  return npsLabel(pc.nps);
}

export const SERVICE = { suction: '泵吸入', discharge: '泵吐出', instrument: '儀表', drain: '排放' };

// 座標顯示：E = X，N = −Z（往儲槽為北），EL = Y
export const coord = (p) => `E ${Math.round(p.x)} · N ${Math.round(-p.z)} · EL ${Math.round(p.y)}`;

export function describe(pick) {
  if (pick.piece) {
    const pc = pick.piece;
    const rows = [
      ['管線', pc.line.tag],
      ['用途', SERVICE[pc.line.service] ?? pc.line.service],
      ['構件', pieceName(pc)],
      ['尺寸', pieceSize(pc)],
    ];
    if (pc.kind === 'pipe') rows.push(['長度', `${Math.round(pc.len)} mm`]);
    else if (pc.kind === 'elbow') rows.push(['彎曲半徑', `${Math.round(pc.R)} mm`]);
    else if (pc.kind === 'tstrainer') {
      const t = tStrainer(pc.nps);
      rows.push(['L1 入口管端 → 法蘭面', `${t.L1} mm`]);
      rows.push(['L3 中心 → 法蘭面', `${t.L3} mm`]);
      rows.push(['中心 → 出口端', `${spec(pc.nps).teeC} mm`]);
      rows.push(['接頭', '進出口對焊；蓋板是盲法蘭（中心 3/4" 排放塞）']);
    } else if (pc.kind === 'strainer' && pc.strainerType === 'Y') {
      const y = yStrainer(pc.nps);
      rows.push(['A 面對面', `${y.A} mm`]);
      rows.push(['B 中心 → 濾網蓋底', `${y.B} mm`]);
    } else if (pc.kind === 'strainer') {
      const k = bucketStrainer(pc.nps);
      rows.push(['A 面對面', `${k.A} mm`]);
      rows.push(['C 中心 → 本體法蘭面', `${k.C} mm`]);
      rows.push(['B 中心 → 底板', `${k.B} mm（底板厚 ${k.G}）`]);
      rows.push(['本體', `外徑 ${k.F} mm，法蘭與頂蓋 ${npsLabel(k.P)}`]);
    } else if (pc.len) rows.push(['面對面 / 長度', `${Math.round(pc.len)} mm`]);
    if (((pc.kind === 'valve' || pc.kind === 'flange' || pc.kind === 'strainer') && pc.conn === 'fl') || pc.kind === 'tstrainer') rows.push(['額定', `ASME Class ${RATING} RF`]);
    if (pc.kind === 'tstrainer' || pc.kind === 'strainer') {
      const est = pc.kind === 'strainer' && pc.strainerType === 'Y' && yStrainer(pc.nps).est;
      rows.push(['尺寸來源', est ? '估計值（Y_01 表外，外推）' : `Reference/Strainer ${pc.kind === 'tstrainer' ? 'T_03' : pc.strainerType === 'Y' ? 'Y_01' : 'Bucket_02'}`]);
    }
    rows.push(['中心', coord(pc.pts.center ?? pc.pts.a)]);
    return { title: pieceName(pc), rows };
  }
  if (pick.support) {
    const s = pick.support;
    return {
      title: { post: '管支撐 Pipe Stanchion', elbow: '彎頭支撐 Base Elbow Support', shoe: '管鞋 Pipe Shoe' }[s.type],
      rows: [
        ['管線', s.line.tag],
        ['高度', `${Math.round(s.top - s.bottom)} mm`],
        ['位置', `E ${Math.round(s.x)} · N ${Math.round(-s.z)}`],
      ],
    };
  }
  if (pick.equip) {
    return { title: pick.equip.tag, rows: [['設備', pick.equip.desc]] };
  }
  return null;
}

// 材料表：依構件與尺寸彙總；直管加總長度
export function buildMTO(lines, supports) {
  const rows = new Map();
  for (const line of lines) {
    for (const pc of line.pieces) {
      if (pc.kind === 'pipe' && pc.len < 1) continue;
      const name = pc.kind === 'pipe' ? '直管 Pipe' : pieceName(pc);
      const size = pieceSize(pc);
      const key = `${name}|${size}`;
      const r = rows.get(key) ?? { name, size, nps: pc.nps, qty: 0, len: 0, isPipe: pc.kind === 'pipe' };
      r.qty += 1;
      r.len += pc.kind === 'pipe' ? pc.len : 0;
      rows.set(key, r);
    }
  }
  const out = [...rows.values()].sort((a, b) => (a.isPipe !== b.isPipe ? (a.isPipe ? -1 : 1) : b.nps - a.nps || a.name.localeCompare(b.name)));
  const SUP = { post: '管支撐立柱', elbow: '彎頭支撐', shoe: '管鞋' };
  for (const [type, name] of Object.entries(SUP)) {
    const n = supports.filter((s) => s.type === type).length;
    if (n) out.push({ name, size: '—', qty: n, len: 0 });
  }
  return out.map((r) => ({ ...r, qtyText: r.isPipe ? `${(r.len / 1000).toFixed(2)} m` : `${r.qty}` }));
}

