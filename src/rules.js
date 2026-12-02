// 情勢から決まること：禁止品目、検査機、値段、信頼の効き目。
import { CONFIG } from './config.js';
import { chance } from './rng.js';

export const other = (side) => (side === 'home' ? 'enemy' : 'home');

export function isBanned(state, kind, enteringSide) {
  const min = CONFIG.bans[enteringSide][kind];
  return min !== undefined && state.tension >= min;
}

export function bannedList(state, enteringSide) {
  return Object.keys(CONFIG.bans[enteringSide]).filter((k) => isBanned(state, k, enteringSide));
}

// その検問で動いている検査機（目視浅・秤・打診・X線・犬）
export function rollMachines(state, side) {
  const m = {};
  for (const [check, rule] of Object.entries(CONFIG.machines[side])) {
    if (rule.always) m[check] = true;
    else if (state.tension >= rule.minTension) m[check] = true;
    else if (rule.belowChance) m[check] = chance(state, rule.belowChance);
    else m[check] = false;
  }
  return m;
}

export function clampTrust(v) {
  return Math.max(CONFIG.trust.min, Math.min(CONFIG.trust.max, v));
}

export function orgCut(state) {
  return state.trust.org >= CONFIG.trust.orgCutReducedAt ? CONFIG.cut.reduced : CONFIG.cut.normal;
}

export function buyPrice(state, kind, side) {
  const d = CONFIG.items[kind];
  let p = d.buy;
  if (side === 'enemy' && state.trust.family >= CONFIG.trust.familyDiscountAt) p *= 1 - CONFIG.trust.familyDiscount;
  return Math.round(p);
}

export function canBuyHere(kind, side) {
  const d = CONFIG.items[kind];
  if (d.cat === 'craft') return false;
  return d.origin === side || d.origin === 'both';
}

export function canSellHere(kind, side) {
  const d = CONFIG.items[kind];
  if (d.cat === 'goods') return d.origin !== side; // 仮置き：品は買った側の反対でだけ売れる
  return isResale(kind);
}

// 表向きの品と材料は、どちらの市場でも買値の一部で売り戻せる
export function isResale(kind) {
  const c = CONFIG.items[kind].cat;
  return c === 'cover' || c === 'material';
}

// 売値（分け前を引く前）
export function sellPrice(state, item, side) {
  const d = CONFIG.items[item.kind];
  if (!canSellHere(item.kind, side)) return 0;
  if (isResale(item.kind)) return Math.floor(d.buy * CONFIG.resaleMult);
  let p = d.sell;
  if (!isBanned(state, item.kind, side)) p *= CONFIG.unbannedSellMult;
  if (state.shortage && state.shortage.round === state.round && state.shortage.kind === item.kind) {
    p *= state.shortage.mult;
  }
  p *= item.valueMult ?? 1;
  return Math.floor(p);
}

export function netSellPrice(state, item, side) {
  const gross = sellPrice(state, item, side);
  if (side !== 'home' || isResale(item.kind)) return gross;
  return gross - Math.floor(gross * orgCut(state));
}
