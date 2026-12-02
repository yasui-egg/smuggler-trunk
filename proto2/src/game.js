// 試作2：一季の流れ・配給と市場・棚・作業台（仕切り・加工・改造）。画面は ui.js、ここは状態だけを変える。
import { CONFIG } from './config.js';
import { seedFromString, pick, pickWeighted, chance, rand } from './rng.js';
import {
  itemDef, trunkDef, trunkItems, canPlace, findSpot, compartmentsOf, allComps, compAt, compItems,
  compName, segKey, allSegments, parseSeg, bottomLayer, falseBottoms, isThin,
} from './grid.js';
import {
  itemBanned, other, clampTrust, orgCut, buyPrice, canBuyHere, canSellHere, sellPrice, netSellPrice, rollMachines,
} from './rules.js';
import * as CP from './checkpoint.js';

export { CP };
export const activeTrunk = CP.activeTrunk;

const ok = (extra = {}) => ({ ok: true, ...extra });
const fail = (msg) => ({ ok: false, msg });

// ---------- 季の始まり ----------
export function newGame(seed) {
  const s = {
    seed: String(seed),
    rng: seedFromString(seed),
    round: 1,
    roundLimit: CONFIG.season.rounds,
    phase: 'prepHome',
    money: CONFIG.season.startMoney,
    trust: { ...CONFIG.trust.start },
    exposure: 0,
    tension: CONFIG.season.startTension,
    nextId: 1,
    items: [],
    trunks: [],
    activeTrunk: null,
    fakeDeclStock: 0,
    devices: { scale: false, xray: false },
    declaration: [],
    requests: [],
    officers: {},
    newXray: false,
    fakePlates: false,
    plateMult: 1,
    defectionRound: null,
    shortage: null,
    drift: {},
    blackBuys: 0,
    forecast: null,
    flea: null,
    cp: null,
    result: null,
    skipNext: false,
    daysThisRound: 0,
    stats: { carried: 0, arrests: 0 },
    news: [],
    soldTraces: [],
    end: null,
  };
  for (const [id, o] of Object.entries(CONFIG.officers)) {
    s.officers[id] = { alert: {}, marked: false, bribeCost: o.bribe?.cost ?? 0 };
  }
  for (const kind of CONFIG.startingTrunks) addTrunk(s, kind, 'hideout', 1);
  s.activeTrunk = s.trunks[0].id;
  s.news.push({ round: 1, text: `季が始まった。緊張度 ${s.tension}。` });
  startRound(s);
  return s;
}

function newId(s) {
  return s.nextId++;
}

function addTrunk(s, kind, at, availableFrom) {
  const t = {
    id: newId(s), kind, fam: { enemy: 0, home: 0 }, lastUsed: { enemy: -99, home: -99 }, at, availableFrom,
    fakeDecl: false,
    segs: [],          // 仕切り板（segKey の一覧）
    procs: {},         // 区画の加工 { 区画key: 'lead'|'wax'|'cotton'|'falseBottom' }
    pocket: false,
    cuts: { handle: false, corner: false, lining: false },
    hollows: [],       // 中空にした仕切り板（segKey）
    lock: false,
  };
  s.trunks.push(t);
  return t;
}

function newItem(s, kind, loc = { t: 'hand' }, extra = {}) {
  const it = { id: newId(s), kind, loc, valueMult: 1, ...extra };
  s.items.push(it);
  return it;
}

function startRound(s) {
  s.phase = 'prepHome';
  s.daysThisRound = 0;
  s.result = null;
  s.cp = null;
  s.blackBuys = 0;
  s.soldCount = {}; // 売り崩れ用：この往復に市場で売った数
  if (s.trunks.length === 0) {
    addTrunk(s, CONFIG.loanTrunk, 'hideout', s.round);
    s.trust.org = clampTrust(s.trust.org - CONFIG.loanTrustLoss);
    s.news.push({ round: s.round, text: `トランクをすべて失った。組織が${CONFIG.trunks[CONFIG.loanTrunk].name}を貸してくれた。組織の信頼 −${CONFIG.loanTrustLoss}` });
    if (s.trust.org <= 0) { endSeason(s, 'orgZero'); s.phase = 'end'; return; }
  }
  // 敵国の自由市場の値動き（買値・売値に同じ倍率。仮置き）
  s.drift = {};
  for (const k of Object.keys(CONFIG.items)) {
    s.drift[k] = Math.round((1 + (rand(s) * 2 - 1) * CONFIG.freeMarket.drift) * 100) / 100;
  }
  addRequests(s);
  // 配給
  const n = CONFIG.ration.count + (s.trust.org >= CONFIG.trust.orgRationBonusAt ? CONFIG.ration.bonus : 0);
  const table = Object.entries(CONFIG.ration.table);
  const got = [];
  for (let k = 0; k < n; k++) {
    const kind = pickWeighted(s, table);
    newItem(s, kind);
    got.push(CONFIG.items[kind].name);
  }
  s.rationNote = `配給：${got.join('、')}`;
  // 蚤の市
  const offer = chance(s, CONFIG.flea.noneChance) ? null : pick(s, CONFIG.flea.offers);
  s.flea = { offer, bought: false };
  // 敵国側の検査機は公示に出る
  s.forecast = { side: 'enemy', machines: rollMachines(s, 'enemy'), shown: true };
  if (!activeTrunk(s)) s.activeTrunk = trunksAtBase(s)[0]?.id ?? null;
}

function addRequests(s) {
  const homeGoods = goodsOf('home');
  const enemyThings = [...goodsOf('enemy'), ...CONFIG.requests.orgMaterials];
  const count = (type) => s.requests.filter((r) => r.type === type).length;
  let order = ['family', 'org'];
  if (count('org') < count('family') || (count('org') === count('family') && chance(s, 0.5))) order = ['org', 'family'];
  for (const type of order) {
    if (s.requests.length >= CONFIG.requests.maxTotal) break;
    const kind = type === 'family' ? pick(s, homeGoods) : pick(s, enemyThings);
    s.requests.push({ id: newId(s), type, kind, days: CONFIG.requests.days, from: s.round });
  }
}

function goodsOf(side) {
  return Object.keys(CONFIG.items).filter((k) => CONFIG.items[k].cat === 'goods' && CONFIG.items[k].origin === side);
}

// ---------- 場所 ----------
export function currentSide(s) {
  if (s.phase === 'prepHome') return 'home';
  if (s.phase === 'prepEnemy') return 'enemy';
  if (s.phase === 'checkpoint') return s.cp.side;
  if (s.phase === 'resultEnemy') return 'enemy';
  return 'home';
}

export function isPrep(s) {
  return s.phase === 'prepHome' || s.phase === 'prepEnemy';
}

export function atWorkbench(s) {
  return s.phase === 'prepHome';
}

export function destination(s) {
  if (s.phase === 'checkpoint') return s.cp.side;
  return other(currentSide(s));
}

export function storagesHere(s) {
  if (!isPrep(s)) return [];
  return CONFIG.storages.filter((st) => st.side === currentSide(s));
}

export function storageItems(s, storageId) {
  return s.items.filter((i) => i.loc.t === 'storage' && i.loc.id === storageId);
}

export function handItems(s) {
  return s.items.filter((i) => i.loc.t === 'hand');
}

export function trunksAtBase(s) {
  return s.trunks.filter((t) => t.at === 'hideout' && t.availableFrom <= s.round);
}

// ---------- 品を動かす ----------
// dest: {t:'trunk', space, ...} | {t:'hand'} | {t:'storage', id}
export function moveItem(s, itemId, dest) {
  const item = s.items.find((i) => i.id === itemId);
  if (!item) return fail('品が見つからない');
  const trunk = activeTrunk(s);
  if (s.phase === 'checkpoint') {
    const cp = s.cp;
    if (cp.stage !== 'observe') return fail('もう詰め直せない');
    if (dest.t !== 'trunk' || item.loc.t !== 'trunk') return fail('検問では品を出し入れできない');
    if (cp.movesLeft <= 0) return fail('詰め直しの手が残っていない');
    if (sameLoc(item.loc, dest)) return fail('同じ場所');
    if (!canPlace(s, trunk, item, dest)) return fail('そこには置けない');
    item.loc = { ...dest, t: 'trunk', trunk: trunk.id };
    cp.movesLeft -= 1;
    return ok();
  }
  if (!isPrep(s)) return fail('今は動かせない');
  if (dest.t === 'trunk') {
    if (!trunk) return fail('トランクを選んでいない');
    if (!canPlace(s, trunk, item, dest)) return fail(placeFailMsg(s, trunk, item, dest));
    item.loc = { ...dest, t: 'trunk', trunk: trunk.id };
    return ok();
  }
  if (dest.t === 'storage') {
    const st = storagesHere(s).find((x) => x.id === dest.id);
    if (!st) return fail('ここに棚はない');
    if (item.loc.t === 'storage' && item.loc.id === st.id) return ok();
    if (storageItems(s, st.id).length >= st.capacity) return fail(`${st.name}がいっぱい（${st.capacity}個まで）`);
    item.loc = { t: 'storage', id: st.id };
  } else {
    item.loc = { t: 'hand' };
  }
  s.declaration = s.declaration.filter((id) => id !== item.id);
  return ok();
}

function sameLoc(a, b) {
  if (a.space !== b.space) return false;
  if (a.space === 'grid') return a.layer === b.layer && a.x === b.x && a.y === b.y && !!a.rot === !!b.rot;
  if (a.space === 'fb') return a.x === b.x && a.y === b.y && !!a.rot === !!b.rot;
  if (a.space === 'cut') return a.part === b.part;
  if (a.space === 'hollow') return a.seg === b.seg;
  return a.space === 'pocket';
}

function placeFailMsg(s, trunk, item, dest) {
  if (dest.space !== 'grid' && !isThin(item) && dest.space !== 'cut') return '薄い品しか入らない';
  if (dest.space === 'cut') return '1×1の品が1つだけ入る';
  if (dest.space === 'grid') {
    const comp = compAt(trunk, dest.layer, dest.x, dest.y);
    if (comp && trunk.procs[comp.key] === 'cotton') return '綿詰めの区画には入れられない';
  }
  return 'そこには置けない';
}

export function rotateItem(s, itemId) {
  const item = s.items.find((i) => i.id === itemId);
  if (!item || item.loc.t !== 'trunk' || (item.loc.space !== 'grid' && item.loc.space !== 'fb')) return fail('格子の中の品だけ回せる');
  return moveItem(s, itemId, { ...item.loc, rot: !item.loc.rot });
}

export function autoPack(s, itemId) {
  const trunk = activeTrunk(s);
  const item = s.items.find((i) => i.id === itemId);
  if (!trunk || !item) return fail('トランクがない');
  const spot = findSpot(s, trunk, item);
  if (!spot) return fail('トランクに空きがない');
  return moveItem(s, itemId, { t: 'trunk', ...spot });
}

// ---------- 市場 ----------
export function marketList(s) {
  const side = currentSide(s);
  return Object.keys(CONFIG.items).filter((k) => canBuyHere(k, side)).map((k) => ({ kind: k, price: buyPrice(s, k, side) }));
}

export function blackBuysLeft(s) {
  return CONFIG.blackMarket.buysPerRound - s.blackBuys;
}

export function buy(s, kind) {
  if (!isPrep(s)) return fail('市場は準備の間だけ');
  const side = currentSide(s);
  if (!canBuyHere(kind, side)) return fail('ここでは買えない');
  if (side === 'home' && blackBuysLeft(s) <= 0) return fail(`闇市で買えるのは1往復に${CONFIG.blackMarket.buysPerRound}品だけ`);
  const price = buyPrice(s, kind, side);
  if (s.money < price) return fail('お金が足りない');
  s.money -= price;
  if (side === 'home') s.blackBuys += 1;
  const cat = CONFIG.items[kind].cat;
  newItem(s, kind, { t: 'hand' }, side === 'enemy' && cat === 'cover' ? { enemyMade: true } : {});
  return ok();
}

export function sellInfo(s, item) {
  const side = currentSide(s);
  if (!isPrep(s) || !canSellHere(item, side)) return null;
  return { gross: sellPrice(s, item, side), net: netSellPrice(s, item, side) };
}

export function sell(s, itemId) {
  const item = s.items.find((i) => i.id === itemId);
  if (!item) return fail('品が見つからない');
  const info = sellInfo(s, item);
  if (!info) return fail('ここでは売れない');
  s.money += info.net;
  s.soldCount = s.soldCount || {};
  s.soldCount[item.kind] = (s.soldCount[item.kind] || 0) + 1;
  for (const key of item.traces || []) s.soldTraces.push({ kind: item.kind, key });
  removeItem(s, item);
  if (itemDef(item).cat === 'goods' || item.kind === 'xplate') s.stats.carried += 1;
  return ok();
}

export function discard(s, itemId) {
  const item = s.items.find((i) => i.id === itemId);
  if (!item || !isPrep(s)) return fail('捨てられない');
  removeItem(s, item);
  return ok();
}

function removeItem(s, item) {
  s.items = s.items.filter((i) => i.id !== item.id);
  s.declaration = s.declaration.filter((id) => id !== item.id);
}

// ---------- 蚤の市・トランク ----------
export function buyTrunk(s) {
  if (s.phase !== 'prepEnemy' || !s.flea?.offer || s.flea.bought) return fail('蚤の市に出物がない');
  if (s.trunks.length >= CONFIG.maxTrunks) return fail(`トランクは${CONFIG.maxTrunks}つまで`);
  const price = CONFIG.trunks[s.flea.offer].price;
  if (s.money < price) return fail('お金が足りない');
  s.money -= price;
  s.flea.bought = true;
  addTrunk(s, s.flea.offer, 'carried', s.round);
  return ok();
}

export function selectableTrunks(s) {
  if (s.phase === 'prepHome') return trunksAtBase(s);
  if (s.phase === 'prepEnemy') return s.trunks.filter((t) => t.at === 'carried');
  return [];
}

export function selectTrunk(s, trunkId) {
  const t = selectableTrunks(s).find((x) => x.id === trunkId);
  if (!t) return fail('そのトランクは使えない');
  const cur = activeTrunk(s);
  if (cur && cur.id === t.id) return ok();
  if (cur) {
    for (const i of trunkItems(s, cur.id)) i.loc = { t: 'hand' };
    if (cur.fakeDecl) { cur.fakeDecl = false; s.fakeDeclStock += 1; }
  }
  s.declaration = [];
  s.activeTrunk = t.id;
  return ok();
}

// ---------- 作業台（祖国の隠れ家だけ） ----------
function materialsAtBase(s) {
  const order = (i) => (i.loc.t === 'hand' ? 0 : i.loc.t === 'storage' ? 1 : 2);
  const t = activeTrunk(s);
  return s.items
    .filter((i) => itemDef(i).cat === 'material' && (i.loc.t !== 'trunk' || (t && i.loc.trunk === t.id)))
    .sort((a, b) => order(a) - order(b));
}

function hasMaterials(s, needs) {
  const mats = materialsAtBase(s);
  for (const [m, n] of Object.entries(needs)) if (mats.filter((i) => i.kind === m).length < n) return false;
  return true;
}

function useMaterials(s, needs) {
  for (const [m, n] of Object.entries(needs)) {
    for (const i of materialsAtBase(s).filter((x) => x.kind === m).slice(0, n)) removeItem(s, i);
  }
}

const needsText = (needs) => Object.entries(needs).map(([m, n]) => `${CONFIG.items[m].name}${n}`).join('＋');

function benchCheck(s) {
  if (!atWorkbench(s)) return fail('作業台は隠れ家にだけある');
  if (!activeTrunk(s)) return fail('トランクを選んでいない');
  return null;
}

// 仕切り板を置く・外す。区画が変わった加工は壊れ、材料は戻らない。
export function toggleSegment(s, key) {
  const bad = benchCheck(s);
  if (bad) return bad;
  const t = activeTrunk(s);
  const { layer } = parseSeg(key);
  if (!allSegments(t, layer).includes(key)) return fail('そこには置けない');
  const next = t.segs.includes(key) ? t.segs.filter((k) => k !== key) : [...t.segs, key];
  const res = compartmentsOf(t, layer, next);
  if (!res.valid) return fail('区画は長方形にする');
  if (res.comps.length > CONFIG.maxCompsPerLayer) return fail(`1段に区画は${CONFIG.maxCompsPerLayer}つまで`);
  const total = allCompsWith(t, next).length;
  if (total > trunkDef(t).maxComps) return fail(`このトランクの区画は全部で${trunkDef(t).maxComps}つまで`);
  // 品が仕切りをまたぐなら置けない
  const tmp = { ...t, segs: next };
  for (const i of trunkItems(s, t.id).filter((x) => x.loc.space === 'grid' && x.loc.layer === layer)) {
    if (!canPlace(s, tmp, i, i.loc)) return fail(`${itemDef(i).name}が仕切りをまたぐ`);
  }
  if (t.segs.includes(key) && t.hollows.includes(key)) {
    // 中空の仕切り板を外すと、中の品は机の上に出る
    for (const i of trunkItems(s, t.id).filter((x) => x.loc.space === 'hollow' && x.loc.seg === key)) i.loc = { t: 'hand' };
    t.hollows = t.hollows.filter((k) => k !== key);
  }
  const before = new Set(compartmentsOf(t, layer).comps.map((c) => c.key));
  t.segs = next;
  const after = new Set(compartmentsOf(t, layer).comps.map((c) => c.key));
  const broken = [];
  for (const k of before) {
    if (!after.has(k) && t.procs[k]) {
      broken.push(CONFIG.procs[t.procs[k]].name);
      if (t.procs[k] === 'falseBottom') {
        for (const i of trunkItems(s, t.id).filter((x) => x.loc.space === 'fb')) i.loc = { t: 'hand' };
      }
      delete t.procs[k];
    }
  }
  if (!falseBottoms(t).length) t.lock = false;
  return ok({ msg: broken.length ? `${broken.join('・')}が壊れた（材料は戻らない）` : null });
}

function allCompsWith(t, segs) {
  const out = [];
  for (let l = 0; l < trunkDef(t).layers; l++) out.push(...compartmentsOf(t, l, segs).comps);
  return out;
}

export function procNeeds(t, comp, proc) {
  const n = CONFIG.procs[proc].needs;
  const out = {};
  for (const [m, v] of Object.entries(n)) out[m] = v === 'perTwoCells' ? Math.ceil(comp.w * comp.h / 2) : v;
  return out;
}

export function canApplyProc(s, compKey, proc) {
  const bad = benchCheck(s);
  if (bad) return bad;
  const t = activeTrunk(s);
  const comp = allComps(t).find((c) => c.key === compKey);
  if (!comp) return fail('区画が見つからない');
  if (t.procs[compKey]) return fail('加工は1区画に1つ');
  const p = CONFIG.procs[proc];
  if (p.bottomOnly && comp.layer !== bottomLayer(t)) return fail('下段の区画にだけ付けられる');
  if (proc === 'falseBottom' && trunkDef(t).noFalseBottom) return fail('このトランクには付けられない');
  if (p.emptyOnly && compItems(s, t, comp).length) return fail('空の区画にだけ詰められる');
  const needs = procNeeds(t, comp, proc);
  if (!hasMaterials(s, needs)) return fail(`材料が足りない（${needsText(needs)}）`);
  return ok({ needs });
}

export function applyProc(s, compKey, proc) {
  const r = canApplyProc(s, compKey, proc);
  if (!r.ok) return r;
  useMaterials(s, r.needs);
  activeTrunk(s).procs[compKey] = proc;
  return ok();
}

export function canInstallMod(s, mod, arg) {
  const bad = benchCheck(s);
  if (bad) return bad;
  const t = activeTrunk(s);
  const m = CONFIG.mods[mod];
  if (mod === 'pocket' && t.pocket) return fail('ポケットはトランクに1つまで');
  if (mod === 'lock') {
    if (t.lock) return fail('もう付いている');
    if (!falseBottoms(t).length) return fail('偽の底のあるトランクに付ける');
  }
  if (mod === 'hollow') {
    if (!arg || !t.segs.includes(arg)) return fail('仕切り板を選ぶ');
    if (t.hollows.includes(arg)) return fail('もう中空になっている');
  }
  if (!hasMaterials(s, m.needs)) return fail(`材料が足りない（${needsText(m.needs)}）`);
  if (s.money < m.cost) return fail('お金が足りない');
  return ok();
}

export function installMod(s, mod, arg) {
  const r = canInstallMod(s, mod, arg);
  if (!r.ok) return r;
  const t = activeTrunk(s);
  const m = CONFIG.mods[mod];
  useMaterials(s, m.needs);
  s.money -= m.cost;
  if (mod === 'pocket') t.pocket = true;
  if (mod === 'lock') t.lock = true;
  if (mod === 'hollow') t.hollows.push(arg);
  return ok();
}

export function cutPart(s, part) {
  const bad = benchCheck(s);
  if (bad) return bad;
  const t = activeTrunk(s);
  if (!(part in CONFIG.cutParts)) return fail('その部位はない');
  if (t.cuts[part]) return fail('もう削ってある');
  t.cuts[part] = true;
  return ok();
}

export function canRemake(s, itemId, kind) {
  if (!atWorkbench(s)) return fail('作業台は隠れ家にだけある');
  const item = s.items.find((i) => i.id === itemId);
  const r = CONFIG.remakes[kind];
  if (!item || item.kind !== r.from) return fail(`${CONFIG.items[r.from].name}だけ作り替えられる`);
  if (!hasMaterials(s, r.needs)) return fail(`材料が足りない（${needsText(r.needs)}）`);
  return ok();
}

export function remake(s, itemId, kind) {
  const r = canRemake(s, itemId, kind);
  if (!r.ok) return r;
  const item = s.items.find((i) => i.id === itemId);
  useMaterials(s, CONFIG.remakes[kind].needs);
  item.kind = kind; // 場所・敵国製の印・跡はそのまま
  if (item.loc.t === 'trunk' && !canPlace(s, activeTrunk(s), item, item.loc)) item.loc = { t: 'hand' };
  s.declaration = s.declaration.filter((id) => id !== item.id);
  return ok();
}

export function canCraftFakeDecl(s) {
  if (!atWorkbench(s)) return fail('作業台は隠れ家にだけある');
  const f = CONFIG.fakeDecl;
  if (s.trust.org < f.requiresOrgTrust) return fail(`組織の信頼${f.requiresOrgTrust}以上で作れる`);
  if (!hasMaterials(s, f.needs)) return fail('材料が足りない');
  return ok();
}

export function craftFakeDecl(s) {
  const r = canCraftFakeDecl(s);
  if (!r.ok) return r;
  useMaterials(s, CONFIG.fakeDecl.needs);
  s.fakeDeclStock += 1;
  return ok();
}

export function toggleFakeDecl(s) {
  const t = activeTrunk(s);
  if (!isPrep(s) || !t) return fail('準備の間だけ');
  if (t.fakeDecl) { t.fakeDecl = false; s.fakeDeclStock += 1; return ok(); }
  if (s.fakeDeclStock <= 0) return fail('偽の申告書がない');
  s.fakeDeclStock -= 1;
  t.fakeDecl = true;
  return ok();
}

// ---------- 事前に確かめる機械 ----------
export function buyDevice(s, kind) {
  if (!atWorkbench(s)) return fail('隠れ家に据え付ける');
  if (s.devices[kind]) return fail('もう据え付けてある');
  const d = CONFIG.devices[kind];
  if (s.money < d.price) return fail('お金が足りない');
  s.money -= d.price;
  s.devices[kind] = true;
  return ok();
}

// ---------- 申告書 ----------
export function canDeclare(s, item) {
  return !itemBanned(s, item, destination(s));
}

export function toggleDeclare(s, itemId) {
  if (!isPrep(s)) return fail('申告書は準備の間に書く');
  const item = s.items.find((i) => i.id === itemId);
  const t = activeTrunk(s);
  if (!item || !t || item.loc.t !== 'trunk' || item.loc.trunk !== t.id) return fail('トランクの中の品だけ書ける');
  if (s.declaration.includes(itemId)) {
    s.declaration = s.declaration.filter((id) => id !== itemId);
    return ok();
  }
  if (!canDeclare(s, item)) return fail('禁制品は申告書に書けない');
  s.declaration.push(itemId);
  return ok();
}

export function declareAllLegal(s) {
  const t = activeTrunk(s);
  if (!t || !isPrep(s)) return fail('準備の間だけ');
  s.declaration = trunkItems(s, t.id).filter((i) => canDeclare(s, i)).map((i) => i.id);
  return ok();
}

export function declarationSummary(s) {
  const t = activeTrunk(s);
  if (!t) return null;
  const decl = CP.declaredSet(s);
  const items = trunkItems(s, t.id).filter((i) => decl.has(i.id));
  return { items, weight: items.reduce((a, i) => a + itemDef(i).weight, 0), self: trunkDef(t).selfWeight };
}

// ---------- 出発 ----------
export function departCheck(s) {
  const hand = handItems(s);
  const stores = storagesHere(s);
  const free = stores.reduce((a, st) => a + st.capacity - storageItems(s, st.id).length, 0);
  if (!activeTrunk(s)) return { ok: false, msg: 'トランクを選んでいない' };
  if (hand.length === 0) return { ok: true, discard: 0 };
  if (stores.length) {
    if (hand.length > free) return { ok: false, msg: `机の上の品が棚に入りきらない（あと${free}個）。売るか捨てる。` };
    return { ok: true, discard: 0, store: hand.length };
  }
  return { ok: true, discard: hand.length };
}

export function depart(s, discardOk = false) {
  if (!isPrep(s)) return fail('今は出発できない');
  const chk = departCheck(s);
  if (!chk.ok) return chk;
  if (chk.discard && !discardOk) return fail('机の上の品を捨てることになる');
  for (const i of handItems(s)) {
    const st = storagesHere(s).find((x) => storageItems(s, x.id).length < x.capacity);
    if (st) i.loc = { t: 'storage', id: st.id };
    else removeItem(s, i);
  }
  const t = activeTrunk(s);
  if (s.phase === 'prepHome') {
    t.at = 'carried';
  } else {
    for (const o of s.trunks) {
      if (o.at === 'carried' && o.id !== t.id) {
        o.at = 'hideout';
        o.availableFrom = s.round + 1;
        if (o.fakeDecl) { o.fakeDecl = false; s.fakeDeclStock += 1; }
      }
    }
  }
  s.declaration = s.declaration.filter((id) => {
    const it = s.items.find((i) => i.id === id);
    return it && it.loc.t === 'trunk' && it.loc.trunk === t.id && canDeclare(s, it);
  });
  CP.enterCheckpoint(s, destination(s), s.forecast?.side === destination(s) ? s.forecast.machines : null);
  return ok();
}

// ---------- 検問（画面から呼ぶ入口） ----------
export function cpWait(s) {
  return CP.waitDay(s);
}

export function cpCross(s) {
  if (s.phase !== 'checkpoint' || s.cp.stage !== 'observe') return fail('今は越えられない');
  CP.beginCrossing(s);
  return ok();
}

export function cpAct(s, actionId, itemId) {
  return CP.act(s, actionId, itemId);
}

export function cpFinish(s) {
  if (!CP.readyToFinish(s)) return fail('まだ終わっていない');
  CP.finishCheckpoint(s);
  const side = s.cp.side;
  s.result = { cp: s.cp.summary, log: [...s.cp.log], side, lines: [...(s.cp.afterLines || [])] };
  if (side === 'enemy') {
    if (!s.cp.arrested) deliver(s, 'family');
    else s.result.lines.push('送還される。トランクと中身をすべて失った。正体露見度 +1' + lostText(s));
    s.phase = 'resultEnemy';
  } else {
    if (s.cp.arrested) s.result.lines.push('トランクと中身をすべて失った。正体露見度 +1' + lostText(s));
    settle(s);
    s.phase = 'resultHome';
  }
  return ok();
}

function lostText(s) {
  const l = s.cp.lostStake;
  if (!l) return '';
  const p = l.parts;
  return `。失った額 ${l.total}（トランク${p.trunk}・加工${p.procs}・改造${p.mods}・中の品${p.items}）`;
}

function deliver(s, type) {
  const t = activeTrunk(s);
  if (!t) return;
  const who = type === 'family' ? '家庭' : '組織';
  const key = type === 'family' ? 'family' : 'org';
  for (const r of s.requests.filter((x) => x.type === type && x.days >= 0)) {
    const item = trunkItems(s, t.id).find((i) => i.kind === r.kind);
    if (!item) continue;
    removeItem(s, item);
    s.requests = s.requests.filter((x) => x.id !== r.id);
    s.trust[key] = clampTrust(s.trust[key] + CONFIG.requests.trustGain);
    if (itemDef(item).cat === 'goods') s.stats.carried += 1;
    s.result.lines.push(`${who}に${itemDef(item).name}を渡した。${who}の信頼 +${CONFIG.requests.trustGain}`);
  }
}

// 敵国の結果画面から先へ
export function continueFromEnemy(s) {
  if (s.phase !== 'resultEnemy') return fail('');
  if (s.cp.arrested) {
    s.result.lines = ['送還され、隠れ家に戻った。'];
    s.result.deported = true;
    settle(s);
    s.phase = 'resultHome';
  } else {
    s.phase = 'prepEnemy';
    s.cp = null;
    s.result = null;
    // 祖国側の検査機は、新聞に出ることがある
    s.forecast = { side: 'home', machines: rollMachines(s, 'home'), shown: chance(s, CONFIG.machines.homeNewsChance) };
  }
  return ok();
}

function settle(s) {
  const lines = s.result.lines;
  const t = activeTrunk(s);
  const arrivedHome = t && s.cp && s.cp.side === 'home' && !s.cp.arrested;
  if (arrivedHome) {
    deliver(s, 'org');
    const declared = new Set(s.cp.declaredIds);
    const mats = trunkItems(s, t.id).filter((i) => itemDef(i).cat === 'material' && declared.has(i.id));
    const take = Math.floor(mats.length * orgCut(s));
    for (let k = 0; k < take; k++) {
      const left = trunkItems(s, t.id).filter((i) => itemDef(i).cat === 'material' && declared.has(i.id));
      const victim = left[Math.floor(rand(s) * left.length)];
      removeItem(s, victim);
      lines.push(`組織が材料の分け前に${itemDef(victim).name}を取った。`);
    }
    t.at = 'hideout';
  }
  roundEnd(s, s.daysThisRound);
}

function roundEnd(s, daysUsed) {
  const lines = s.result.lines;
  const missing = CONFIG.requests.daysPerRound - daysUsed;
  for (const r of s.requests) r.days -= missing;
  for (const r of [...s.requests]) {
    if (r.days <= 0) {
      const key = r.type === 'family' ? 'family' : 'org';
      s.trust[key] = clampTrust(s.trust[key] - CONFIG.requests.trustLoss);
      s.requests = s.requests.filter((x) => x.id !== r.id);
      lines.push(`${r.type === 'family' ? '家庭の頼み' : '組織のノルマ'}（${CONFIG.items[r.kind].name}）が期限切れ。信頼 −${CONFIG.requests.trustLoss}`);
    }
  }
  applyTraces(s);
  // 生活費（deepen.livingCost〔仮〕）
  if (CONFIG.deepen?.livingCost) {
    const cost = CONFIG.livingCost.perRound;
    if (s.money >= cost) { s.money -= cost; lines.push(`生活費を払った。−${cost}`); }
    else {
      s.money = 0;
      s.trust.family = clampTrust(s.trust.family - 1);
      lines.push(`生活費が払えない（${cost}）。所持金は0。家庭の信頼 −1`);
    }
  }
  for (const t of s.trunks) {
    if (t.lastUsed.enemy !== s.round && t.lastUsed.home !== s.round) {
      t.fam.enemy = Math.max(0, t.fam.enemy - 1);
      t.fam.home = Math.max(0, t.fam.home - 1);
    }
  }
  if (s.exposure >= CONFIG.season.exposureLimit) return endSeason(s, 'exposure');
  if (s.trust.family <= 0) return endSeason(s, 'familyZero');
  if (s.trust.org <= 0) return endSeason(s, 'orgZero');
  if (s.round >= s.roundLimit) return endSeason(s, null);
  drawEvent(s);
  if (s.exposure >= CONFIG.season.exposureLimit) return endSeason(s, 'exposure');
}

// 細工で通した品が市場に出回ると、通した係官がかわされた検査を警戒する（試作1の決定）
function applyTraces(s) {
  if (!s.soldTraces.length) return;
  const kinds = new Set();
  for (const { kind, key } of s.soldTraces) {
    const [officerId, check] = key.split(':');
    CP.raiseAlert(s, officerId, check);
    kinds.add(kind);
  }
  s.soldTraces = [];
  for (const kind of kinds) {
    const text = `${CONFIG.items[kind].name}が市場に出回っている、と新聞が書いた。`;
    s.news.push({ round: s.round, text });
    s.result.lines.push(`新聞：${text}`);
  }
}

function drawEvent(s) {
  let ev;
  do ev = pick(s, CONFIG.events);
  while (ev.oncePerSeason && ((ev.id === 'newXray' && s.newXray) || (ev.id === 'fakes' && s.fakePlates)));
  let text = ev.text;
  if (ev.tension) s.tension = Math.max(CONFIG.season.tensionMin, Math.min(CONFIG.season.tensionMax, s.tension + ev.tension));
  if (ev.nextRoundSuspicion) s.defectionRound = s.round + 1;
  if (ev.shortageMult) {
    const kind = pick(s, Object.keys(CONFIG.items).filter((k) => CONFIG.items[k].cat === 'goods'));
    s.shortage = { kind, round: s.round + 1, mult: ev.shortageMult };
    text = CONFIG.items[kind].name + text;
  }
  if (ev.id === 'newXray') s.newXray = true;
  if (ev.id === 'fakes') { s.fakePlates = true; s.plateMult = ev.plateMult; }
  if (ev.exposure) s.exposure = Math.max(0, s.exposure + ev.exposure);
  s.news.push({ round: s.round, text: `【${ev.name}】${text} 緊張度 ${s.tension}` });
  s.result.lines.push(`新聞：【${ev.name}】${text}`);
}

function endSeason(s, reason) {
  let ending;
  const f = s.trust.family, o = s.trust.org;
  if (reason) ending = CONFIG.endings[reason];
  else if (f > o) ending = CONFIG.endings.family;
  else if (o > f) ending = CONFIG.endings.org;
  else ending = f >= 3 ? CONFIG.endings.both : CONFIG.endings.none;
  s.end = { reason, ending, round: s.round };
  if (!s.result) s.result = { lines: [] };
}

export function nextRound(s) {
  if (s.end) { s.phase = 'end'; return ok(); }
  if (s.skipNext) {
    s.skipNext = false;
    s.round += 1;
    if (!CONFIG.season.skipCountsAsRound) s.roundLimit += 1;
    s.cp = null;
    s.result = { lines: ['拘束の後で動けない。この往復は過ぎていく。'], skipped: true };
    roundEnd(s, 0);
    s.phase = 'resultSkip';
    return ok();
  }
  s.round += 1;
  startRound(s);
  return ok();
}

// 区画の名前（画面用）
export { compName };
