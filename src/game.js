// 一季の流れ・市場・棚・作業台。画面は ui.js が受け持ち、ここは状態だけを変える。
import { CONFIG } from './config.js';
import { seedFromString, pick, chance, rand } from './rng.js';
import { itemDef, trunkDef, trunkItems, canPlace, findSpot } from './grid.js';
import { isBanned, other, clampTrust, orgCut, buyPrice, canBuyHere, canSellHere, sellPrice, netSellPrice } from './rules.js';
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
    roundLimit: CONFIG.season.rounds, // 拘束で飛ばした往復を数えないときは、ここが延びる
    phase: 'prepHome',
    money: CONFIG.season.startMoney,
    trust: { ...CONFIG.trust.start },
    exposure: 0,
    tension: CONFIG.season.startTension,
    nextId: 1,
    items: [],
    trunks: [],
    activeTrunk: null,
    crafts: { leadFoil: 0, fakeDecl: 0, doubleBottom: 0, silencer: 0 },
    declaration: [],
    requests: [],
    officers: {},
    newXray: false,
    defectionRound: null,
    shortage: null,
    flea: null,
    cp: null,
    result: null,
    skipNext: false,
    daysThisRound: 0,
    stats: { carried: 0, arrests: 0 },
    news: [],
    soldTraces: [], // 細工で通した品を売った記録。往復の終わりに係官の警戒になる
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
    id: newId(s), kind, mods: [], fam: { enemy: 0, home: 0 },
    lastUsed: { enemy: -99, home: -99 }, at, availableFrom, fakeDecl: false,
  };
  s.trunks.push(t);
  return t;
}

function newItem(s, kind, loc = { t: 'hand' }) {
  const it = { id: newId(s), kind, loc, leaded: false, valueMult: 1 };
  if (CONFIG.items[kind].uses) it.uses = CONFIG.items[kind].uses;
  s.items.push(it);
  return it;
}

function startRound(s) {
  s.phase = 'prepHome';
  s.daysThisRound = 0;
  s.result = null;
  s.cp = null;
  if (s.trunks.length === 0) {
    // トランクをすべて失ったら、組織が貸してくれる。そのかわり組織の信頼が下がる
    addTrunk(s, CONFIG.loanTrunk, 'hideout', s.round);
    s.trust.org = clampTrust(s.trust.org - CONFIG.loanTrustLoss);
    s.news.push({ round: s.round, text: `トランクをすべて失った。組織が${CONFIG.trunks[CONFIG.loanTrunk].name}を貸してくれた。組織の信頼 −${CONFIG.loanTrustLoss}` });
    if (s.trust.org <= 0) { endSeason(s, 'orgZero'); s.phase = 'end'; return; }
  }
  addRequests(s);
  const offer = chance(s, CONFIG.flea.noneChance) ? null : pick(s, CONFIG.flea.offers);
  s.flea = { offer, bought: false };
  // 使えるトランクがあれば選んでおく
  if (!activeTrunk(s)) {
    const avail = trunksAtBase(s);
    s.activeTrunk = avail[0]?.id ?? null;
  }
}

// 頼みとノルマは合わせて maxTotal まで。往復ごとに各種1つまで足す。少ない方から、同じなら半々で。
function addRequests(s) {
  const homeGoods = goodsOf('home');
  const enemyThings = [...goodsOf('enemy'), ...Object.keys(CONFIG.items).filter((k) => CONFIG.items[k].cat === 'material')];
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

// 次の検問の行き先（申告書の相手）
export function destination(s) {
  if (s.phase === 'checkpoint') return s.cp.side;
  return other(currentSide(s));
}

// この側にある棚（今は祖国の隠れ家だけ。敵国の家の棚を足すと敵国でも出る）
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
// dest: {t:'trunk', x, y, rot} | {t:'hand'} | {t:'storage', id}
export function moveItem(s, itemId, dest) {
  const item = s.items.find((i) => i.id === itemId);
  if (!item) return fail('品が見つからない');
  const trunk = activeTrunk(s);
  if (s.phase === 'checkpoint') {
    const cp = s.cp;
    if (cp.stage !== 'observe') return fail('もう詰め直せない');
    if (dest.t !== 'trunk' || item.loc.t !== 'trunk') return fail('検問では品を出し入れできない');
    if (cp.movesLeft <= 0) return fail('詰め直しの手が残っていない');
    const l = item.loc;
    if (l.x === dest.x && l.y === dest.y && !!l.rot === !!dest.rot) return fail('同じ場所');
    if (!canPlace(s, trunk, item, dest.x, dest.y, dest.rot)) return fail('そこには置けない');
    item.loc = { t: 'trunk', trunk: trunk.id, x: dest.x, y: dest.y, rot: !!dest.rot };
    cp.movesLeft -= 1;
    return ok();
  }
  if (!isPrep(s)) return fail('今は動かせない');
  if (dest.t === 'trunk') {
    if (!trunk) return fail('トランクを選んでいない');
    if (!canPlace(s, trunk, item, dest.x, dest.y, dest.rot)) return fail('そこには置けない');
    item.loc = { t: 'trunk', trunk: trunk.id, x: dest.x, y: dest.y, rot: !!dest.rot };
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

// トランクの中で回す
export function rotateItem(s, itemId) {
  const item = s.items.find((i) => i.id === itemId);
  if (!item || item.loc.t !== 'trunk') return fail('トランクの中の品だけ回せる');
  const l = item.loc;
  return moveItem(s, itemId, { t: 'trunk', x: l.x, y: l.y, rot: !l.rot });
}

// 空いている場所に入れる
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

export function buy(s, kind) {
  if (!isPrep(s)) return fail('市場は準備の間だけ');
  const side = currentSide(s);
  if (!canBuyHere(kind, side)) return fail('ここでは買えない');
  const price = buyPrice(s, kind, side);
  if (s.money < price) return fail('お金が足りない');
  s.money -= price;
  newItem(s, kind);
  return ok();
}

export function sellInfo(s, item) {
  const side = currentSide(s);
  if (!isPrep(s) || !canSellHere(item.kind, side)) return null;
  return { gross: sellPrice(s, item, side), net: netSellPrice(s, item, side) };
}

export function sell(s, itemId) {
  const item = s.items.find((i) => i.id === itemId);
  if (!item) return fail('品が見つからない');
  const info = sellInfo(s, item);
  if (!info) return fail('ここでは売れない');
  s.money += info.net;
  for (const key of item.traces || []) s.soldTraces.push({ kind: item.kind, key });
  removeItem(s, item);
  if (itemDef(item).cat === 'goods') s.stats.carried += 1;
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

// 使うトランクを替える。前のトランクの中身は机の上に出る。
export function selectTrunk(s, trunkId) {
  const t = selectableTrunks(s).find((x) => x.id === trunkId);
  if (!t) return fail('そのトランクは使えない');
  const cur = activeTrunk(s);
  if (cur && cur.id === t.id) return ok();
  if (cur) {
    for (const i of trunkItems(s, cur.id)) i.loc = { t: 'hand' };
    if (cur.fakeDecl) { cur.fakeDecl = false; s.crafts.fakeDecl += 1; }
  }
  s.declaration = [];
  s.activeTrunk = t.id;
  return ok();
}

// ---------- 作業台（祖国の隠れ家だけ） ----------
function materialsAtBase(s) {
  // 机の上 → 棚 → トランクの順に使う
  const order = (i) => (i.loc.t === 'hand' ? 0 : i.loc.t === 'storage' ? 1 : 2);
  const t = activeTrunk(s);
  return s.items
    .filter((i) => itemDef(i).cat === 'material' && (i.loc.t !== 'trunk' || (t && i.loc.trunk === t.id)))
    .sort((a, b) => order(a) - order(b));
}

export function canCraft(s, kind) {
  if (s.phase !== 'prepHome') return fail('作業台は隠れ家にだけある');
  const c = CONFIG.crafts[kind];
  if (c.requiresOrgTrust && s.trust.org < c.requiresOrgTrust) return fail(`組織の信頼${c.requiresOrgTrust}以上で作れる`);
  const mats = materialsAtBase(s);
  for (const [m, n] of Object.entries(c.needs)) {
    if (mats.filter((i) => i.kind === m).length < n) return fail('材料が足りない');
  }
  return ok();
}

export function craft(s, kind) {
  const r = canCraft(s, kind);
  if (!r.ok) return r;
  const c = CONFIG.crafts[kind];
  for (const [m, n] of Object.entries(c.needs)) {
    const use = materialsAtBase(s).filter((i) => i.kind === m).slice(0, n);
    for (const i of use) removeItem(s, i);
  }
  if (c.kind === 'item') newItem(s, kind);
  else s.crafts[kind] += 1;
  return ok();
}

export function applyFoil(s, itemId) {
  const item = s.items.find((i) => i.id === itemId);
  if (!isPrep(s)) return fail('準備の間だけ');
  if (!item || item.leaded) return fail('包めない');
  if (s.crafts.leadFoil <= 0) return fail('鉛箔がない');
  s.crafts.leadFoil -= 1;
  item.leaded = true;
  return ok();
}

export function toggleFakeDecl(s) {
  const t = activeTrunk(s);
  if (!isPrep(s) || !t) return fail('準備の間だけ');
  if (t.fakeDecl) { t.fakeDecl = false; s.crafts.fakeDecl += 1; return ok(); }
  if (s.crafts.fakeDecl <= 0) return fail('偽の申告書がない');
  s.crafts.fakeDecl -= 1;
  t.fakeDecl = true;
  return ok();
}

export function installMod(s, mod) {
  const t = activeTrunk(s);
  if (s.phase !== 'prepHome' || !t) return fail('改造は隠れ家の作業台で');
  const td = trunkDef(t);
  if (s.crafts[mod] <= 0) return fail('在庫がない');
  if (t.mods.includes(mod)) return fail('もう付いている');
  if (t.mods.length >= td.modSlots) return fail('改造枠が空いていない');
  if (mod === 'doubleBottom' && td.noDoubleBottom) return fail('このトランクには付けられない');
  s.crafts[mod] -= 1;
  t.mods.push(mod);
  return ok();
}

export function removeMod(s, mod) {
  const t = activeTrunk(s);
  if (s.phase !== 'prepHome' || !t || !t.mods.includes(mod)) return fail('外せない');
  t.mods = t.mods.filter((m) => m !== mod);
  s.crafts[mod] += 1;
  return ok();
}

// ---------- 申告書 ----------
export function canDeclare(s, item) {
  return !isBanned(s, item.kind, destination(s));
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
// 机の上に残った品：棚があれば入れる。入らなければ止める。棚がない側では捨てる（discardOk が要る）。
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
    // 使わない方のトランクは組織の伝手で隠れ家へ（次の往復から）
    for (const o of s.trunks) {
      if (o.at === 'carried' && o.id !== t.id) {
        o.at = 'hideout';
        o.availableFrom = s.round + 1;
        if (o.fakeDecl) { o.fakeDecl = false; s.crafts.fakeDecl += 1; }
      }
    }
  }
  // 禁制品になった品は申告書から外す
  s.declaration = s.declaration.filter((id) => {
    const it = s.items.find((i) => i.id === id);
    return it && it.loc.t === 'trunk' && it.loc.trunk === t.id && canDeclare(s, it);
  });
  CP.enterCheckpoint(s, destination(s));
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
  s.result = { cp: s.cp.summary, log: [...s.cp.log], side, lines: [] };
  if (side === 'enemy') {
    if (!s.cp.arrested) deliver(s, 'family');
    else s.result.lines.push('送還される。トランクと中身をすべて失った。正体露見度 +1');
    s.phase = 'resultEnemy';
  } else {
    if (s.cp.arrested) s.result.lines.push('トランクと中身をすべて失った。正体露見度 +1');
    settle(s);
    s.phase = 'resultHome';
  }
  return ok();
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
  }
  return ok();
}

// 往復の精算（隠れ家に着いたとき、または送還されたとき）
function settle(s) {
  const lines = s.result.lines;
  const t = activeTrunk(s);
  const arrivedHome = t && s.cp && s.cp.side === 'home' && !s.cp.arrested;
  if (arrivedHome) {
    deliver(s, 'org');
    // 申告した材料は組織が分け前を取る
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

// 往復の終わりに共通の処理：期限、見覚え、出来事、季の終わり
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

// 細工で通した品が市場に出回ると、通した係官がかわされた検査を警戒するようになる。
// 係官の重みは画面に出さず、新聞に「出回っている」とだけ載せる。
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
  while (ev.oncePerSeason && s.newXray);
  let text = ev.text;
  if (ev.tension) s.tension = Math.max(CONFIG.season.tensionMin, Math.min(CONFIG.season.tensionMax, s.tension + ev.tension));
  if (ev.nextRoundSuspicion) s.defectionRound = s.round + 1;
  if (ev.shortageMult) {
    const kind = pick(s, Object.keys(CONFIG.items).filter((k) => CONFIG.items[k].cat === 'goods'));
    s.shortage = { kind, round: s.round + 1, mult: ev.shortageMult };
    text = CONFIG.items[kind].name + text;
  }
  if (ev.id === 'newXray') s.newXray = true;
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

// 隠れ家の結果画面から次の往復へ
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
