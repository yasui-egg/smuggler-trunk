// 情勢から決まること：禁止品目、検査機、値段、信頼の効き目。
import { CONFIG } from './config.js';
import { chance } from './rng.js';

export const other = (side) => (side === 'home' ? 'enemy' : 'home');

// 品の種類だけで決まる禁止
export function isBanned(state, kind, enteringSide) {
  const min = CONFIG.bans[enteringSide][kind];
  return min !== undefined && state.tension >= min;
}

// 品そのもの（敵国製の表向きの品を含む）
export function itemBanned(state, item, enteringSide) {
  if (isBanned(state, item.kind, enteringSide)) return true;
  if (item.enemyMade && enteringSide === 'home') {
    const c = CONFIG.items[item.kind].cat;
    if (c === 'cover' || item.kind === 'dirty') return isBanned(state, 'coverEnemy', 'home');
  }
  return false;
}

export function bannedList(state, enteringSide) {
  return Object.keys(CONFIG.bans[enteringSide]).filter((k) => isBanned(state, k, enteringSide));
}

export function banLabel(key) {
  return key === 'coverEnemy' ? '敵国製の表向きの品' : CONFIG.items[key].name;
}

// その検問で動く検査機。目視・秤・打診は毎回。X線・犬は緊張度の条件を満たしたうえで dayChance。
export function rollMachines(state, side) {
  const m = {};
  for (const [check, rule] of Object.entries(CONFIG.machines[side])) {
    if (rule.always) m[check] = true;
    else m[check] = state.tension >= rule.minTension && chance(state, CONFIG.machines.dayChance);
  }
  return m;
}

export function clampTrust(v) {
  return Math.max(CONFIG.trust.min, Math.min(CONFIG.trust.max, v));
}

export function orgCut(state) {
  return state.trust.org >= CONFIG.trust.orgCutReducedAt ? CONFIG.cut.reduced : CONFIG.cut.normal;
}

const drift = (state, kind) => state.drift?.[kind] ?? 1;

// 買えるか：祖国は闇市（祖国の品と表向きの品）、敵国は自由市場（敵国の品・表向きの品・材料）
export function canBuyHere(kind, side) {
  const d = CONFIG.items[kind];
  if (d.cat === 'made') return false;
  if (side === 'home') return (d.cat === 'goods' || d.cat === 'cover') && (d.origin === 'home' || d.origin === 'both');
  return d.origin === 'enemy' || d.origin === 'both';
}

export function buyPrice(state, kind, side) {
  const d = CONFIG.items[kind];
  if (side === 'home') return d.buy * CONFIG.blackMarket.buyMult;
  let p = d.buy * drift(state, kind);
  if (state.trust.family >= CONFIG.trust.familyDiscountAt) p *= 1 - CONFIG.trust.familyDiscount;
  return Math.max(1, Math.round(p));
}

// 表向きの品と材料は、どちらの市場でも買値の一部で売り戻せる
export function isResale(kind) {
  const c = CONFIG.items[kind].cat;
  return c === 'cover' || c === 'material';
}

export function canSellHere(item, side) {
  const d = CONFIG.items[item.kind];
  if (d.cat === 'goods') return d.origin !== side; // 運ぶ品は買った側の反対でだけ売れる（試作1の仮置き）
  if (item.kind === 'xplate') return side === 'home';
  return isResale(item.kind);
}

// 売値（分け前を引く前）
export function sellPrice(state, item, side) {
  const d = CONFIG.items[item.kind];
  if (!canSellHere(item, side)) return 0;
  if (isResale(item.kind)) return Math.floor(d.buy * CONFIG.resaleMult);
  let p;
  if (item.kind === 'xplate') {
    p = CONFIG.items[d.sellOf].sell * d.sellMult * (state.plateMult ?? 1);
  } else {
    p = d.sell;
    if (!isBanned(state, item.kind, side)) p *= CONFIG.unbannedSellMult;
    if (side === 'enemy') p *= drift(state, item.kind);
  }
  if (state.shortage && state.shortage.round === state.round && state.shortage.kind === item.kind) p *= state.shortage.mult;
  // 売り崩れ（deepen.saturation〔仮〕）：同じ往復で同じ品を売るたびに値が下がる
  if (CONFIG.deepen?.saturation) p *= Math.max(CONFIG.saturation.floor, 1 - CONFIG.saturation.perSale * (state.soldCount?.[item.kind] || 0));
  p *= item.valueMult ?? 1;
  return Math.floor(p);
}

export function netSellPrice(state, item, side) {
  const gross = sellPrice(state, item, side);
  if (side !== 'home' || isResale(item.kind)) return gross;
  return gross - Math.floor(gross * orgCut(state));
}
