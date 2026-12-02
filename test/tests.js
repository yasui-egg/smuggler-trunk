// ブラウザで test/index.html を開くと走る。ゲームの規則だけを確かめる（画面は使わない）。
import { CONFIG } from '../src/config.js';
import * as G from '../src/game.js';
import { trunkItems } from '../src/grid.js';
import { isBanned } from '../src/rules.js';

const CP = G.CP;
const results = [];
function test(name, fn) {
  try { fn(); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, err: e.stack || String(e) }); }
}
function eq(a, b, msg = '') { if (a !== b) throw new Error(`${msg} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); }
function assert(c, msg) { if (!c) throw new Error(msg || 'assert'); }

function place(s, kind, x, y, rot = false) {
  s.items.push({ id: s.nextId++, kind, loc: { t: 'trunk', trunk: s.activeTrunk, x, y, rot }, leaded: false, valueMult: 1, ...(CONFIG.items[kind].uses ? { uses: CONFIG.items[kind].uses } : {}) });
  return s.items[s.items.length - 1];
}

// 検問を組み立てて、指定した手順で回す
function rigCheckpoint(s, side, officer, procedure, machines) {
  CP.enterCheckpoint(s, side);
  s.cp.officer = officer;
  s.cp.procedure = procedure;
  if (machines) s.cp.machines = machines;
  CP.beginCrossing(s);
  while (!CP.readyToFinish(s)) CP.act(s, 'none');
  return s.cp;
}

// ---------- 検査ごとの規則 ----------
test('同じシードなら同じ季になる', () => {
  const a = G.newGame('abc'), b = G.newGame('abc');
  eq(JSON.stringify(a.requests), JSON.stringify(b.requests));
  eq(JSON.stringify(a.flea), JSON.stringify(b.flea));
});

test('目視（浅い）は上段の見た目つき禁制品だけ見る', () => {
  const s = G.newGame('t1'); s.tension = 5; // 毛皮帽が敵国で禁制
  const top = place(s, 'furhat', 0, 0);
  const low = place(s, 'furhat', 0, 2);
  const cp = rigCheckpoint(s, 'enemy', 'rules', ['lookShallow', 'lookShallow', 'lookShallow'], { lookShallow: true, scale: true, tap: true });
  assert(!s.items.includes(top), '上段の帽子は見つかる');
  assert(s.items.includes(low), '下の段の帽子は見つからない');
  eq(cp.found, 1);
});

test('二重底の中は目視（深い）で見えず、打診で見つかる', () => {
  const s = G.newGame('t2'); s.tension = 5;
  const t = G.activeTrunk(s); t.mods.push('doubleBottom');
  const hidden = place(s, 'furhat', 0, 3);
  const cp = rigCheckpoint(s, 'enemy', 'rules', ['scale', 'scale', 'scale'], { lookShallow: true, scale: true, tap: true });
  // 秤は合っている（全部申告していないが帽子は重さ1、許容2）ので深い目視は起きない
  assert(s.items.includes(hidden));
  const s2 = G.newGame('t2'); s2.tension = 5;
  G.activeTrunk(s2).mods.push('doubleBottom');
  const h2 = place(s2, 'furhat', 0, 3);
  const cp2 = rigCheckpoint(s2, 'enemy', 'rules', ['tap', 'scale', 'scale'], { lookShallow: true, scale: true, tap: true });
  assert(!s2.items.includes(h2), '打診のあと二重底の中まで見られる');
  eq(cp2.log.some((l) => /空洞/.test(l.text)), true);
  void cp;
});

test('消音材があれば打診は効かず、その場では警戒は上がらない（品に跡が残る）', () => {
  const s = G.newGame('t3'); s.tension = 5;
  const t = G.activeTrunk(s); t.mods.push('doubleBottom', 'silencer');
  const h = place(s, 'furhat', 0, 3);
  rigCheckpoint(s, 'enemy', 'rules', ['tap', 'tap', 'tap'], { lookShallow: true, scale: true, tap: true });
  assert(s.items.includes(h));
  eq(s.officers.rules.alert.tap, undefined);
  eq(JSON.stringify(h.traces), JSON.stringify(['rules:tap']));
});

test('X線：鉛箔は見破られず黒い塊で疑い+1、缶詰の紛れ', () => {
  const s = G.newGame('t4'); s.tension = 1;
  const p = place(s, 'precision', 0, 0); p.leaded = true;
  const cp = rigCheckpoint(s, 'enemy', 'rules', ['xray', 'lookShallow', 'lookShallow'], { lookShallow: true, scale: true, tap: true, xray: true });
  assert(s.items.includes(p));
  eq(cp.suspicion, 1);
  eq(s.officers.rules.alert.xray, undefined);
  eq(JSON.stringify(p.traces), JSON.stringify(['rules:xray']));
});

test('X線：金属ケースは中が映らないが疑い+1', () => {
  const s = G.newGame('t5'); s.tension = 1;
  s.trunks.push({ id: 999, kind: 'metal', mods: [], fam: { enemy: 0, home: 0 }, lastUsed: { enemy: -99, home: -99 }, at: 'hideout', availableFrom: 1 });
  s.activeTrunk = 999;
  const p = place(s, 'precision', 0, 0);
  const cp = rigCheckpoint(s, 'enemy', 'rules', ['xray', 'lookShallow', 'lookShallow'], { lookShallow: true, scale: true, tap: true, xray: true });
  assert(s.items.includes(p));
  eq(cp.suspicion, 1);
});

test('秤：申告との差が許容を超えると疑い+1と目視（深い）', () => {
  const s = G.newGame('t6'); s.tension = 1;
  place(s, 'liquor', 0, 1); // 重さ3、申告なし。敵国で禁制ではない
  const cp = rigCheckpoint(s, 'enemy', 'rules', ['scale', 'lookShallow', 'lookShallow'], { lookShallow: true, scale: true, tap: true });
  eq(cp.log.filter((l) => l.check === 'lookDeep').length, 1);
  eq(cp.suspicion, 1);
});

test('犬：石鹸は隣の匂いを打ち消す（古い革鞄は1つで2つ）', () => {
  const s = G.newGame('t7'); s.tension = 5; // 祖国で薬が禁制、犬もいる
  const m1 = place(s, 'medicine', 0, 0);
  place(s, 'soap', 1, 0);
  const m2 = place(s, 'medicine', 2, 0);
  const cp = rigCheckpoint(s, 'home', 'young', ['dog', 'tap', 'tap'], { lookShallow: true, scale: true, tap: true, dog: true });
  assert(s.items.includes(m1) && s.items.includes(m2));
  eq(cp.found, 0);
});

test('未申告の材料は没収・疑い+1、禁制品の数には入らない', () => {
  const s = G.newGame('t8'); s.tension = 0;
  place(s, 'forms', 0, 0); // 見た目。tension0では祖国で禁制でない
  const cp = rigCheckpoint(s, 'home', 'young', ['lookShallow', 'tap', 'tap'], { lookShallow: true, scale: true, tap: true });
  eq(cp.confiscated.length, 1);
  eq(cp.found, 0);
  eq(cp.suspicion, 1);
});

test('禁制品2つで拘束。トランクを失い露見度+1', () => {
  const s = G.newGame('t9'); s.tension = 1;
  place(s, 'record', 0, 0);
  place(s, 'jeans', 2, 0);
  const tid = s.activeTrunk;
  const cp = rigCheckpoint(s, 'home', 'young', ['lookShallow', 'tap', 'tap'], { lookShallow: true, scale: true, tap: true });
  assert(cp.arrested);
  G.cpFinish(s);
  const amnesty = s.news.some((n) => /恩赦/.test(n.text)) ? 1 : 0; // 往復の終わりの出来事で恩赦を引くと1下がる
  eq(s.exposure + amnesty, 1);
  assert(!s.trunks.some((t) => t.id === tid));
  eq(s.skipNext, true);
  G.nextRound(s);
  eq(s.phase, 'resultSkip');
  eq(s.roundLimit, CONFIG.season.rounds + 1, '飛ばした往復は数えない');
});

test('細工で通した品を売ると、往復の終わりにその係官のその検査が警戒される', () => {
  const s = G.newGame('tr1');
  const it = { id: s.nextId++, kind: 'precision', loc: { t: 'hand' }, leaded: true, valueMult: 1, traces: ['rules:xray'] };
  s.items.push(it);
  s.phase = 'prepEnemy';
  eq(G.sell(s, it.id).ok, true);
  eq(s.officers.rules.alert.xray, undefined, '売った時点ではまだ');
  s.phase = 'resultHome'; s.skipNext = true;
  G.nextRound(s);
  eq(s.officers.rules.alert.xray, 1);
  assert(s.news.some((n) => /精密部品が市場に出回っている/.test(n.text)), '新聞に載る');
});

test('頼みとノルマは合わせて2つまで', () => {
  const s = G.newGame('rq1');
  eq(s.requests.length, 2);
  eq(new Set(s.requests.map((r) => r.type)).size, 2, '最初は1つずつ');
  eq(s.requests[0].days, 6);
  s.phase = 'resultHome';
  G.nextRound(s);
  assert(s.requests.length <= 2);
});

test('開始時の疑いは足し算（亡命事件＋目をつけられている＝2）', () => {
  const s = G.newGame('ss1');
  CP.enterCheckpoint(s, 'enemy');
  s.defectionRound = s.round;
  s.officers[s.cp.officer].marked = true;
  CP.beginCrossing(s);
  eq(s.cp.startSources.length, 2);
  assert(s.cp.suspicion >= 2);
});

test('トランクがすべてなくなると、組織が布の鞄を貸して信頼−1', () => {
  const s = G.newGame('ln1');
  s.trunks = []; s.activeTrunk = null;
  s.phase = 'resultHome';
  G.nextRound(s);
  eq(s.phase, 'prepHome');
  eq(s.trunks.length, 1);
  eq(s.trunks[0].kind, CONFIG.loanTrunk);
  eq(s.trust.org, CONFIG.trust.start.org - CONFIG.loanTrustLoss);
  assert(G.activeTrunk(s), '貸された鞄が選ばれている');
});

test('表向きの品と材料は、どちらでも買値の半分で売り戻せる（分け前なし）', () => {
  const s = G.newGame('rs1');
  const lead = { id: s.nextId++, kind: 'lead', loc: { t: 'hand' }, leaded: false, valueMult: 1 };
  s.items.push(lead);
  eq(G.sellInfo(s, lead).net, Math.floor(CONFIG.items.lead.buy * CONFIG.resaleMult));
  s.phase = 'prepEnemy';
  eq(G.sellInfo(s, lead).net, Math.floor(CONFIG.items.lead.buy * CONFIG.resaleMult));
});

test('疑い2で最後に追加検査が加わる', () => {
  const s = G.newGame('t10'); s.tension = 1;
  const p = place(s, 'precision', 0, 0); p.leaded = true;
  place(s, 'liquor', 3, 1);
  const cp = rigCheckpoint(s, 'enemy', 'dogman', ['xray', 'scale', 'tap'], { lookShallow: true, scale: true, tap: true, xray: true });
  assert(cp.escalated, '追加検査');
});

test('偽の申告書：規則の係官に見破られると疑い+2（確率は30%）', () => {
  let caught = 0;
  for (let k = 0; k < 200; k++) {
    const s = G.newGame('fd' + k);
    G.activeTrunk(s).fakeDecl = true;
    CP.enterCheckpoint(s, 'enemy');
    s.cp.officer = 'rules';
    CP.beginCrossing(s);
    if (s.cp.log.some((l) => /偽物/.test(l.text))) caught++;
  }
  assert(caught > 30 && caught < 95, 'caught=' + caught);
});

test('見送り：売値1割減・期限1日・2回まで', () => {
  const s = G.newGame('t11');
  const it = place(s, 'watch', 0, 0);
  const d0 = s.requests[0].days;
  G.depart(s, true);
  eq(G.cpWait(s).ok, true);
  eq(G.cpWait(s).ok, true);
  eq(G.cpWait(s).ok, false);
  eq(Math.round(it.valueMult * 100), 81);
  eq(s.requests[0].days, d0 - 2);
});

test('棚は10個まで', () => {
  const s = G.newGame('t12');
  s.money = 1000;
  for (let k = 0; k < 11; k++) G.buy(s, 'soap');
  const hand = G.handItems(s);
  for (let k = 0; k < 10; k++) eq(G.moveItem(s, hand[k].id, { t: 'storage', id: 'hideout' }).ok, true);
  eq(G.moveItem(s, hand[10].id, { t: 'storage', id: 'hideout' }).ok, false);
});

// ---------- 一季を通す（でたらめに遊ぶ） ----------
function botSeason(seed) {
  const s = G.newGame(seed);
  let guard = 0;
  const r = () => Math.random();
  while (s.phase !== 'end' && guard++ < 500) {
    if (G.isPrep(s)) {
      const side = G.currentSide(s);
      // 売れるものは売る
      for (const i of [...s.items]) if (G.sellInfo(s, i)) G.sell(s, i.id);
      if (s.phase === 'prepEnemy' && s.flea.offer && r() < 0.3) { G.buyTrunk(s); const n = G.selectableTrunks(s).find((t) => t.id !== s.activeTrunk); if (n && r() < 0.5) G.selectTrunk(s, n.id); }
      const market = G.marketList(s);
      for (let k = 0; k < 6; k++) {
        const m = market[Math.floor(r() * market.length)];
        if (s.money - m.price > 20) G.buy(s, m.kind);
      }
      if (side === 'home') {
        for (const c of Object.keys(CONFIG.crafts)) if (G.canCraft(s, c).ok) G.craft(s, c);
        G.installMod(s, 'doubleBottom'); G.installMod(s, 'silencer');
        if (s.crafts.fakeDecl && r() < 0.5) G.toggleFakeDecl(s);
      }
      for (const i of G.handItems(s)) {
        if (s.crafts.leadFoil && r() < 0.5) G.applyFoil(s, i.id);
        G.autoPack(s, i.id);
      }
      G.declareAllLegal(s);
      // 机の上に残った分は捨てる（棚に入らないとき）
      if (!G.departCheck(s).ok) for (const i of G.handItems(s)) G.discard(s, i.id);
      const res = G.depart(s, true);
      if (!res.ok) throw new Error('depart failed: ' + res.msg + ' phase=' + s.phase);
    } else if (s.phase === 'checkpoint') {
      if (s.cp.stage === 'observe') {
        if (r() < 0.2 && CP.canWait(s)) { G.cpWait(s); continue; }
        G.cpCross(s);
      } else if (CP.readyToFinish(s)) {
        G.cpFinish(s);
      } else {
        const acts = CP.availableActions(s);
        const a = acts[Math.floor(r() * acts.length)];
        G.cpAct(s, a.id, a.items?.[0]?.id);
      }
    } else if (s.phase === 'resultEnemy') {
      G.continueFromEnemy(s);
    } else if (s.phase === 'resultHome' || s.phase === 'resultSkip') {
      G.nextRound(s);
    } else throw new Error('unknown phase ' + s.phase);
    // 不変条件
    assert(s.money >= 0, 'money<0');
    assert(s.trust.family >= 0 && s.trust.family <= 5, 'family trust');
    assert(G.storageItems(s, 'hideout').length <= 10, 'shelf');
    const t = G.activeTrunk(s);
    if (t) {
      const cells = new Set();
      for (const i of trunkItems(s, t.id)) {
        const { w, h } = i.loc.rot ? { w: CONFIG.items[i.kind].h, h: CONFIG.items[i.kind].w } : CONFIG.items[i.kind];
        for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
          const k = (i.loc.x + dx) + ',' + (i.loc.y + dy);
          assert(!cells.has(k), 'overlap'); cells.add(k);
        }
      }
    }
  }
  assert(s.phase === 'end', 'season did not end: ' + s.phase);
  return s;
}

test('でたらめに遊んで200季すべて最後まで終わる', () => {
  const reasons = {};
  let full = 0;
  for (let k = 0; k < 200; k++) {
    const s = botSeason('bot' + k);
    reasons[s.end.ending] = (reasons[s.end.ending] || 0) + 1;
    if (!s.end.reason) full++;
  }
  results.push({ name: `  結末の内訳: ${JSON.stringify(reasons)}（8往復を終えた季 ${full}）`, ok: true });
});

// 頼みとノルマだけを真面目にこなす遊び方で、8往復を終えられるか
function carefulSeason(seed) {
  const s = G.newGame(seed);
  let guard = 0;
  while (s.phase !== 'end' && guard++ < 500) {
    if (G.isPrep(s)) {
      for (const i of [...s.items]) if (G.sellInfo(s, i) && !s.requests.some((r) => r.kind === i.kind)) G.sell(s, i.id);
      const want = s.requests.filter((r) => (s.phase === 'prepHome' ? r.type === 'family' : r.type === 'org'));
      for (const r of want) {
        const have = s.items.some((i) => i.kind === r.kind && (i.loc.t !== 'trunk' || i.loc.trunk === s.activeTrunk));
        if (!have && G.marketList(s).some((m) => m.kind === r.kind)) G.buy(s, r.kind);
      }
      for (const i of [...s.items]) if (i.loc.t !== 'trunk' && want.some((r) => r.kind === i.kind)) G.autoPack(s, i.id);
      // 禁制品は上段を避けて底へ（並べ直しはしない簡易版）
      G.declareAllLegal(s);
      if (!G.departCheck(s).ok) for (const i of G.handItems(s)) G.discard(s, i.id);
      const res = G.depart(s, true);
      if (!res.ok) throw new Error('depart failed: ' + res.msg);
    } else if (s.phase === 'checkpoint') {
      if (s.cp.stage === 'observe') G.cpCross(s);
      else if (CP.readyToFinish(s)) G.cpFinish(s);
      else {
        const acts = CP.availableActions(s);
        const pref = ['docs', 'chat'].find((id) => acts.some((a) => a.id === id) && s.cp.suspicion > 0);
        G.cpAct(s, pref || 'none');
      }
    } else if (s.phase === 'resultEnemy') G.continueFromEnemy(s);
    else G.nextRound(s);
  }
  return s;
}

test('頼みとノルマをこなす遊び方で、8往復を終えられる季がある', () => {
  const reasons = {};
  let full = 0;
  for (let k = 0; k < 200; k++) {
    const s = carefulSeason('care' + k);
    assert(s.phase === 'end');
    reasons[s.end.ending] = (reasons[s.end.ending] || 0) + 1;
    if (!s.end.reason) full++;
  }
  results.push({ name: `  結末の内訳: ${JSON.stringify(reasons)}（8往復を終えた季 ${full}/200）`, ok: true });
  assert(full > 0, '8往復を終えた季がない');
});

// ---------- 表示 ----------
const out = document.getElementById('out');
const failed = results.filter((r) => !r.ok).length;
out.innerHTML = `<h1>${failed ? failed + ' 件失敗' : 'すべて通過'}（${results.length}）</h1>` +
  results.map((r) => `<div style="color:${r.ok ? 'green' : 'red'}">${r.ok ? '✓' : '✗'} ${r.name}${r.err ? `<pre>${r.err}</pre>` : ''}</div>`).join('');
window.__testResults = { failed, results };
