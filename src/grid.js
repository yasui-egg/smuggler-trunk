// トランクの格子。行0が上段、最後の行が底の段。
import { CONFIG } from './config.js';

export function itemDef(item) {
  return CONFIG.items[item.kind];
}

export function trunkDef(trunk) {
  return CONFIG.trunks[trunk.kind];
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

export function itemCells(item) {
  const l = item.loc;
  return cellsAt(item, l.x, l.y, l.rot);
}

export function trunkItems(state, trunkId) {
  return state.items.filter((i) => i.loc.t === 'trunk' && i.loc.trunk === trunkId);
}

export function canPlace(state, trunk, item, x, y, rot) {
  const td = trunkDef(trunk);
  const cells = cellsAt(item, x, y, rot);
  for (const [cx, cy] of cells) {
    if (cx < 0 || cy < 0 || cx >= td.w || cy >= td.h) return false;
  }
  const occupied = new Set();
  for (const other of trunkItems(state, trunk.id)) {
    if (other.id === item.id) continue;
    for (const [cx, cy] of itemCells(other)) occupied.add(cx + ',' + cy);
  }
  return cells.every(([cx, cy]) => !occupied.has(cx + ',' + cy));
}

// 上下左右に接している別の品
export function neighbors(state, item) {
  const mine = new Set(itemCells(item).map(([x, y]) => x + ',' + y));
  const adj = new Set();
  for (const [x, y] of itemCells(item)) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = x + dx + ',' + (y + dy);
      if (!mine.has(k)) adj.add(k);
    }
  }
  return trunkItems(state, item.loc.trunk).filter(
    (o) => o.id !== item.id && itemCells(o).some(([x, y]) => adj.has(x + ',' + y)),
  );
}

export function inTopRow(item) {
  return itemCells(item).some(([, y]) => y === 0);
}

// 仮置き：二重底に隠れるのは、品のすべてのマスが底の段にあるときだけ
export function inDoubleBottom(state, item) {
  const trunk = state.trunks.find((t) => t.id === item.loc.trunk);
  if (!trunk || !trunk.mods.includes('doubleBottom')) return false;
  const bottom = trunkDef(trunk).h - 1;
  return itemCells(item).every(([, y]) => y === bottom);
}

// 空いている最初の場所を探す（回転も試す）
export function findSpot(state, trunk, item) {
  const td = trunkDef(trunk);
  for (const rot of [false, true]) {
    for (let y = 0; y < td.h; y++) for (let x = 0; x < td.w; x++) {
      if (canPlace(state, trunk, item, x, y, rot)) return { x, y, rot };
    }
  }
  return null;
}
