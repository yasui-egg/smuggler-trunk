// 試作2のトランクの構造：段（真上から見た格子）・仕切り・区画・隠し場所。
// 段0が上段、最後の段が下段。マスは（段, 列x, 行y）。
// 品の置き場（loc.space）：
//   grid   … 段の格子（layer, x, y, rot）
//   fb     … 偽の底の隠し段（下段の座標で x, y, rot。偽の底のある区画の中だけ）
//   pocket … 蓋裏のポケット
//   cut    … 部品を削った1マスの隠し場所（part）
//   hollow … 中空の仕切り板（seg）
import { CONFIG } from './config.js';

export function itemDef(item) {
  return CONFIG.items[item.kind];
}

export function trunkDef(trunk) {
  return CONFIG.trunks[trunk.kind];
}

export function isThin(item) {
  return !!itemDef(item).thin;
}

export function itemSize(item, rot = item.loc?.rot) {
  const d = itemDef(item);
  return rot ? { w: d.h, h: d.w } : { w: d.w, h: d.h };
}

export function cellsAt(item, x, y, rot) {
  const { w, h } = itemSize(item, rot);
  const cells = [];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) cells.push([x + dx, y + dy]);
  return cells;
}

// 格子か偽の底にある品のマス
export function itemCells(item) {
  const l = item.loc;
  if (l.space !== 'grid' && l.space !== 'fb') return [];
  return cellsAt(item, l.x, l.y, l.rot);
}

export function trunkItems(state, trunkId) {
  return state.items.filter((i) => i.loc.t === 'trunk' && i.loc.trunk === trunkId);
}

export function layerItems(state, trunk, layer) {
  return trunkItems(state, trunk.id).filter((i) => i.loc.space === 'grid' && i.loc.layer === layer);
}

export function layerName(trunk, layer) {
  const n = trunkDef(trunk).layers;
  if (layer === 0) return '上段';
  if (layer === n - 1) return '下段';
  return '中段';
}

export const bottomLayer = (trunk) => trunkDef(trunk).layers - 1;

// ---------- 仕切り ----------
// v:x:y … 列x-1と列xの間の縦の線（行y） / h:x:y … 行y-1と行yの間の横の線（列x）
export function segKey(layer, dir, x, y) {
  return `${layer}:${dir}:${x}:${y}`;
}

export function parseSeg(key) {
  const [layer, dir, x, y] = key.split(':');
  return { layer: Number(layer), dir, x: Number(x), y: Number(y) };
}

export function allSegments(trunk, layer) {
  const td = trunkDef(trunk);
  const out = [];
  for (let y = 0; y < td.h; y++) for (let x = 1; x < td.w; x++) out.push(segKey(layer, 'v', x, y));
  for (let y = 1; y < td.h; y++) for (let x = 0; x < td.w; x++) out.push(segKey(layer, 'h', x, y));
  return out;
}

function hasSeg(segs, layer, ax, ay, bx, by) {
  // 隣り合う2マスの間に仕切りがあるか
  if (ay === by) return segs.has(segKey(layer, 'v', Math.max(ax, bx), ay));
  return segs.has(segKey(layer, 'h', ax, Math.max(ay, by)));
}

// 区画を求める。仕切りで分かれたまとまりごと。長方形でないまとまりがあれば valid=false
export function compartmentsOf(trunk, layer, segList = trunk.segs) {
  const td = trunkDef(trunk);
  const segs = new Set(segList.filter((k) => k.startsWith(layer + ':')));
  const seen = new Set();
  const comps = [];
  let valid = true;
  for (let y = 0; y < td.h; y++) for (let x = 0; x < td.w; x++) {
    if (seen.has(x + ',' + y)) continue;
    const cells = [];
    const stack = [[x, y]];
    seen.add(x + ',' + y);
    while (stack.length) {
      const [cx, cy] = stack.pop();
      cells.push([cx, cy]);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= td.w || ny >= td.h || seen.has(nx + ',' + ny)) continue;
        if (hasSeg(segs, layer, cx, cy, nx, ny)) continue;
        seen.add(nx + ',' + ny);
        stack.push([nx, ny]);
      }
    }
    const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
    const rx = Math.min(...xs), ry = Math.min(...ys);
    const rw = Math.max(...xs) - rx + 1, rh = Math.max(...ys) - ry + 1;
    if (rw * rh !== cells.length) valid = false;
    comps.push({ key: `${layer}:${rx},${ry},${rw},${rh}`, layer, x: rx, y: ry, w: rw, h: rh, cells });
  }
  comps.sort((a, b) => a.y - b.y || a.x - b.x);
  comps.forEach((c, i) => { c.label = 'ABCDEFG'[i] || String(i + 1); });
  return { comps, valid };
}

export function allComps(trunk) {
  const out = [];
  for (let l = 0; l < trunkDef(trunk).layers; l++) out.push(...compartmentsOf(trunk, l).comps);
  return out;
}

export function compAt(trunk, layer, x, y) {
  return compartmentsOf(trunk, layer).comps.find((c) => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) || null;
}

export function compName(trunk, comp) {
  return `${layerName(trunk, comp.layer)}${comp.label}`;
}

export function procOf(trunk, comp) {
  return comp ? trunk.procs[comp.key] || null : null;
}

// その品が入っている区画（格子の品だけ）
export function compOfItem(trunk, item) {
  if (item.loc.space !== 'grid') return null;
  return compAt(trunk, item.loc.layer, item.loc.x, item.loc.y);
}

export function compItems(state, trunk, comp) {
  return layerItems(state, trunk, comp.layer).filter((i) => {
    const c = compOfItem(trunk, i);
    return c && c.key === comp.key;
  });
}

// 品のマスが仕切りをまたいでいないか
function crossesSeg(trunk, layer, cells) {
  const segs = new Set(trunk.segs);
  const set = new Set(cells.map(([x, y]) => x + ',' + y));
  for (const [x, y] of cells) {
    if (set.has(x + 1 + ',' + y) && hasSeg(segs, layer, x, y, x + 1, y)) return true;
    if (set.has(x + ',' + (y + 1)) && hasSeg(segs, layer, x, y, x, y + 1)) return true;
  }
  return false;
}

// 偽の底のある区画（下段）
export function falseBottoms(trunk) {
  const b = bottomLayer(trunk);
  return compartmentsOf(trunk, b).comps.filter((c) => trunk.procs[c.key] === 'falseBottom');
}

// 置けるか。dest は loc の形（space ごと）
export function canPlace(state, trunk, item, dest) {
  const td = trunkDef(trunk);
  const others = trunkItems(state, trunk.id).filter((o) => o.id !== item.id);
  switch (dest.space) {
    case 'grid': {
      const cells = cellsAt(item, dest.x, dest.y, dest.rot);
      if (dest.layer < 0 || dest.layer >= td.layers) return false;
      if (cells.some(([x, y]) => x < 0 || y < 0 || x >= td.w || y >= td.h)) return false;
      if (crossesSeg(trunk, dest.layer, cells)) return false;
      const comp = compAt(trunk, dest.layer, cells[0][0], cells[0][1]);
      if (trunk.procs[comp.key] === 'cotton') return false;
      const occ = new Set();
      for (const o of others) if (o.loc.space === 'grid' && o.loc.layer === dest.layer) for (const [x, y] of itemCells(o)) occ.add(x + ',' + y);
      return cells.every(([x, y]) => !occ.has(x + ',' + y));
    }
    case 'fb': {
      if (!isThin(item)) return false;
      const cells = cellsAt(item, dest.x, dest.y, dest.rot);
      const fb = falseBottoms(trunk).find((c) => cells.every(([x, y]) => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h));
      if (!fb) return false;
      const occ = new Set();
      for (const o of others) if (o.loc.space === 'fb') for (const [x, y] of itemCells(o)) occ.add(x + ',' + y);
      return cells.every(([x, y]) => !occ.has(x + ',' + y));
    }
    case 'pocket':
      return trunk.pocket && isThin(item) && others.filter((o) => o.loc.space === 'pocket').length < CONFIG.mods.pocket.capacity;
    case 'cut': {
      const d = itemDef(item);
      return !!trunk.cuts[dest.part] && d.w === 1 && d.h === 1 && !others.some((o) => o.loc.space === 'cut' && o.loc.part === dest.part);
    }
    case 'hollow':
      return trunk.hollows.includes(dest.seg) && trunk.segs.includes(dest.seg) && isThin(item) &&
        !others.some((o) => o.loc.space === 'hollow' && o.loc.seg === dest.seg);
  }
  return false;
}

// 同じマスの真上・真下（ほかの段）にある品
export function verticalNeighborsAt(state, trunk, layer, x, y) {
  const out = [];
  for (let l = 0; l < trunkDef(trunk).layers; l++) {
    if (l === layer) continue;
    const it = layerItems(state, trunk, l).find((i) => itemCells(i).some(([cx, cy]) => cx === x && cy === y));
    out.push(it || null);
  }
  return out;
}

// そのマスたちの真上・真下（ほかの段のすべて）が缶詰でふさがれているか
export function cellsCoveredByCans(state, trunk, layer, cells) {
  if (trunkDef(trunk).layers < 2) return false;
  return cells.every(([x, y]) => verticalNeighborsAt(state, trunk, layer, x, y).every((it) => it && it.kind === 'cans'));
}

// 空いている最初の場所を探す（上段から。回転も試す）
export function findSpot(state, trunk, item) {
  const td = trunkDef(trunk);
  for (let layer = 0; layer < td.layers; layer++) {
    for (const rot of [false, true]) {
      for (let y = 0; y < td.h; y++) for (let x = 0; x < td.w; x++) {
        const dest = { space: 'grid', layer, x, y, rot };
        if (canPlace(state, trunk, item, dest)) return dest;
      }
    }
  }
  return null;
}
