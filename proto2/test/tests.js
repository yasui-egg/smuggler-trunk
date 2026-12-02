// 試作2のテスト。ブラウザで proto2/test/index.html を開くと走る。規則だけを確かめる（画面は使わない）。
import { CONFIG } from '../src/config.js';
import * as G from '../src/game.js';
import { trunkItems, allComps, compartmentsOf, segKey, itemCells } from '../src/grid.js';
import { itemBanned, rollMachines } from '../src/rules.js';
import { sideEffects } from '../src/forecast.js';

const CP = G.CP;
const results = [];
function test(name, fn) {
  try { fn(); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, err: e.stack || String(e) }); }
}
function eq(a, b, msg = '') { if (a !== b) throw new Error(`${msg} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); }
function assert(c, msg) { if (!c) throw new Error(msg || 'assert'); }

// 机の上の配給を片付けた、まっさらな季
function fresh(seed, trunkKind = null) {
  const s = G.newGame(seed);
  s.items = [];
  s.money = 1000;
  if (trunkKind) {
    const t = G.activeTrunk(s);
    t.kind = trunkKind;
  }
  return s;
}
function put(s, kind, loc, extra = {}) {
  const it = { id: s.nextId++, kind, loc: { t: 'trunk', trunk: s.activeTrunk, ...loc }, valueMult: 1, ...extra };
  s.items.push(it);
  return it;
}
const grid = (layer, x, y, rot = false) => ({ space: 'grid', layer, x, y, rot });
function hand(s, kind, extra = {}) {
  const it = { id: s.nextId++, kind, loc: { t: 'hand' }, valueMult: 1, ...extra };
  s.items.push(it);
  return it;
}
// 縦の仕切りを1本引く（段 layer、列 x の左）
function vline(s, layer, x) {
  const t = G.activeTrunk(s);
  const h = CONFIG.trunks[t.kind].h;
  for (let y = 0; y < h; y++) { const r = G.toggleSegment(s, segKey(layer, 'v', x, y)); if (!r.ok) throw new Error(r.msg); }
}
const comp = (s, layer, x, y) => allComps(G.activeTrunk(s)).find((c) => c.layer === layer && x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h);

function rig(s, side, officer, procedure, machines) {
  CP.enterCheckpoint(s, side, machines);
  s.cp.officer = officer;
  s.cp.procedure = procedure;
  if (machines) s.cp.machines = machines;
  CP.beginCrossing(s);
  while (!CP.readyToFinish(s)) CP.act(s, 'none');
  return s.cp;
}
const ALL = { lookShallow: true, scale: true, tap: true, xray: true, dog: true };

// ---------- 基本 ----------
test('同じシードなら同じ季になる', () => {
  const a = G.newGame('abc'), b = G.newGame('abc');
  eq(JSON.stringify(a.items.map((i) => i.kind)), JSON.stringify(b.items.map((i) => i.kind)));
  eq(JSON.stringify(a.requests), JSON.stringify(b.requests));
});

test('配給：往復の初めに4品が机の上に来る。闇市は1往復1品、買値の2倍', () => {
  const s = G.newGame('r1');
  eq(G.handItems(s).length, CONFIG.ration.count);
  const before = s.money;
  eq(G.buy(s, 'soap').ok, true);
  eq(before - s.money, CONFIG.items.soap.buy * 2);
  eq(G.buy(s, 'soap').ok, false, '2品目は買えない');
});

test('敵国で買った表向きの品は敵国製。緊張度3以上で祖国に禁制', () => {
  const s = fresh('e1');
  s.phase = 'prepEnemy';
  G.buy(s, 'cans');
  const c = G.handItems(s)[0];
  eq(c.enemyMade, true);
  s.tension = 2; eq(itemBanned(s, c, 'home'), false);
  s.tension = 3; eq(itemBanned(s, c, 'home'), true);
});

// ---------- 区画 ----------
test('仕切り：縦の線を引くと区画が2つ。L字は作れない。1段3つまで', () => {
  const s = fresh('c1', 'metal'); // 区画の上限6
  const t = G.activeTrunk(s);
  vline(s, 0, 2);
  eq(compartmentsOf(t, 0).comps.length, 2);
  // 上の行だけ横に仕切ると L 字になるので置けない
  eq(G.toggleSegment(s, segKey(0, 'h', 0, 1)).ok, true, '1本だけなら区画は変わらない');
  eq(G.toggleSegment(s, segKey(0, 'h', 1, 1)).ok, true, '左の区画が上下に分かれる');
  eq(compartmentsOf(t, 0).comps.length, 3);
  vline(s, 1, 1);
  eq(G.toggleSegment(s, segKey(0, 'v', 4, 0)).ok, true);
  eq(G.toggleSegment(s, segKey(0, 'v', 4, 1)).ok, true);
  eq(G.toggleSegment(s, segKey(0, 'v', 4, 2)).ok, false, '1段に4つ目の区画は作れない');
});

test('仕切りを動かすと加工は壊れ、材料は戻らない', () => {
  const s = fresh('c2');
  vline(s, 1, 2);
  hand(s, 'wax');
  const k = comp(s, 1, 0, 0).key;
  eq(G.applyProc(s, k, 'wax').ok, true);
  eq(s.items.filter((i) => i.kind === 'wax').length, 0);
  const r = G.toggleSegment(s, segKey(1, 'v', 2, 0));
  eq(r.ok, true);
  assert(/壊れた/.test(r.msg), r.msg);
  eq(Object.keys(G.activeTrunk(s).procs).length, 0);
});

test('品は仕切りをまたげない。綿詰めの区画には入れられない', () => {
  const s = fresh('c3');
  vline(s, 0, 2);
  const hat = hand(s, 'furhat');
  eq(G.moveItem(s, hat.id, { t: 'trunk', ...grid(0, 1, 0) }).ok, false);
  eq(G.moveItem(s, hat.id, { t: 'trunk', ...grid(0, 2, 0) }).ok, true);
  hand(s, 'cotton');
  eq(G.applyProc(s, comp(s, 0, 0, 0).key, 'cotton').ok, true);
  const p = hand(s, 'precision');
  eq(G.moveItem(s, p.id, { t: 'trunk', ...grid(0, 0, 0) }).ok, false);
});

// ---------- 加工と検査 ----------
test('鉛張り：X線で中の金属は映らず、黒い影で疑い+1。重さ+1/マス', () => {
  const s = fresh('l1');
  vline(s, 1, 2); // 下段の左は 2×3 = 6マス → 鉛板3
  for (let k = 0; k < 3; k++) hand(s, 'lead');
  const lc = comp(s, 1, 0, 0);
  eq(G.applyProc(s, lc.key, 'lead').ok, true);
  const p = put(s, 'precision', grid(1, 0, 0));
  const t = G.activeTrunk(s);
  eq(CP.actualWeight(s, t), 1 + 2 + 6);
  const cp = rig(s, 'enemy', 'rules', ['xray', 'lookShallow', 'lookShallow'], ALL);
  assert(s.items.includes(p), '鉛張りの中は見つからない');
  eq(cp.suspicion, 1);
  eq(JSON.stringify(p.traces), JSON.stringify(['rules:xray']));
});

test('鉛張りの影の真上が全部缶詰なら紛れて疑いは上がらない', () => {
  const s = fresh('l2');
  // 下段の左1列（1×3）を鉛張り、上段の同じマスを缶詰で埋める
  vline(s, 1, 1);
  for (let k = 0; k < 2; k++) hand(s, 'lead');
  eq(G.applyProc(s, comp(s, 1, 0, 0).key, 'lead').ok, true);
  for (let y = 0; y < 3; y++) put(s, 'cans', grid(0, 0, y));
  const cp = rig(s, 'enemy', 'rules', ['xray', 'lookShallow', 'lookShallow'], ALL);
  eq(cp.suspicion, 0);
});

test('蝋封：犬は中の匂いを嗅げない。打診で鈍い音（疑い+1）、隣が綿詰めなら消える', () => {
  const s = fresh('w1');
  s.tension = 5;
  vline(s, 1, 2);
  hand(s, 'wax');
  eq(G.applyProc(s, comp(s, 1, 0, 0).key, 'wax').ok, true);
  const m = put(s, 'medicine', grid(1, 0, 0));
  let cp = rig(s, 'home', 'young', ['dog', 'tap', 'scale'], ALL);
  assert(s.items.includes(m), '薬は見つからない');
  eq(cp.suspicion, 1, '鈍い音');
  // 綿詰めを隣に
  const s2 = fresh('w2');
  s2.tension = 5;
  vline(s2, 1, 2);
  hand(s2, 'wax'); hand(s2, 'cotton');
  G.applyProc(s2, comp(s2, 1, 0, 0).key, 'wax');
  eq(G.applyProc(s2, comp(s2, 1, 3, 0).key, 'cotton').ok, true);
  put(s2, 'medicine', grid(1, 0, 0));
  cp = rig(s2, 'home', 'young', ['tap', 'scale', 'scale'], ALL);
  eq(cp.suspicion, 0, '綿詰めで音が消える');
});

test('偽の底：薄い品だけ。深い目視では見えない。壁が足りないと打診で食い違い、偽の底まで見られる', () => {
  const s = fresh('f1');
  s.tension = 5;
  const t = G.activeTrunk(s);
  hand(s, 'board'); hand(s, 'board');
  vline(s, 1, 2);
  eq(G.applyProc(s, comp(s, 1, 0, 0).key, 'falseBottom').ok, true);
  const jeans = hand(s, 'jeans');
  eq(G.moveItem(s, jeans.id, { t: 'trunk', space: 'fb', x: 0, y: 0, rot: false }).ok, false, '厚い品は入らない');
  const rec = put(s, 'record', { space: 'fb', x: 0, y: 0, rot: false });
  let cp = rig(s, 'home', 'young', ['lookShallow', 'scale', 'scale'], ALL);
  assert(s.items.includes(rec), '壁が足りていれば見つからない');
  // 2つ目の偽の底：古い革鞄の壁は1なので食い違う
  s.phase = 'prepHome'; s.cp = null;
  eq(G.applyProc(s, comp(s, 1, 3, 0).key, 'falseBottom').ok, true);
  cp = rig(s, 'home', 'young', ['tap', 'scale', 'scale'], ALL);
  assert(!s.items.includes(rec), '食い違うと偽の底まで見られる');
  assert(cp.log.some((l) => /食い違う/.test(l.text)));
  void t;
});

test('隠し錠：食い違っても偽の底まで届くのは約40%', () => {
  let reach = 0;
  for (let k = 0; k < 200; k++) {
    const s = fresh('lk' + k);
    s.tension = 5;
    hand(s, 'board'); hand(s, 'board'); hand(s, 'newpart');
    vline(s, 1, 2);
    G.applyProc(s, comp(s, 1, 0, 0).key, 'falseBottom');
    G.applyProc(s, comp(s, 1, 3, 0).key, 'falseBottom');
    eq(G.installMod(s, 'lock').ok, true);
    const rec = put(s, 'record', { space: 'fb', x: 0, y: 0, rot: false });
    rig(s, 'home', 'young', ['tap', 'scale', 'scale'], ALL);
    if (!s.items.includes(rec)) reach++;
  }
  assert(reach > 55 && reach < 105, 'reach=' + reach);
});

test('ポケット・削った隠し場所・中空板：目視では見えない。X線と犬には反応する', () => {
  const s = fresh('h1');
  s.tension = 5;
  hand(s, 'leather'); hand(s, 'board');
  eq(G.installMod(s, 'pocket').ok, true);
  eq(G.cutPart(s, 'handle').ok, true);
  vline(s, 0, 2);
  const seg = segKey(0, 'v', 2, 0);
  eq(G.installMod(s, 'hollow', seg).ok, true);
  eq(s.money, 1000 - CONFIG.mods.hollow.cost);
  const mag = put(s, 'magazine', { space: 'pocket' });
  const rec = put(s, 'record', { space: 'hollow', seg });
  const med = put(s, 'medicine', { space: 'cut', part: 'handle' });
  rig(s, 'home', 'young', ['lookShallow', 'tap', 'scale'], ALL);
  assert(s.items.includes(mag) && s.items.includes(rec) && s.items.includes(med), '目視・打診では見つからない');
  rig(s, 'home', 'young', ['dog', 'scale', 'scale'], ALL);
  assert(!s.items.includes(med), '犬は削った隠し場所の薬を見つける');
});

test('割れ物：上段の区画を瓶詰めで埋めると、深い目視は真下を約50%で見ない', () => {
  let missed = 0;
  for (let k = 0; k < 200; k++) {
    const s = fresh('j' + k);
    s.tension = 5;
    vline(s, 0, 1);
    for (let y = 0; y < 3; y++) put(s, 'jar', grid(0, 0, y));
    const rec = put(s, 'liquor', grid(1, 0, 0));
    s.tension = 5; // 酒は敵国で緊張度5で禁制
    rig(s, 'enemy', 'rules', ['scale', 'lookShallow', 'lookShallow'], ALL);
    // 秤は合わないので深い目視が1回入る
    if (s.items.includes(rec)) missed++;
  }
  assert(missed > 70 && missed < 130, 'missed=' + missed);
});

test('汚れ物：上段の区画の半分以上を占めると浅い目視はその区画を見ない。犬が反応すると疑い+1', () => {
  const s = fresh('d1');
  s.tension = 5;
  vline(s, 0, 2); // 左は2×3=6マス
  const clothes = [hand(s, 'clothes'), hand(s, 'clothes')];
  for (const c of clothes) eq(G.remake(s, c.id, 'dirty').ok, true);
  G.moveItem(s, clothes[0].id, { t: 'trunk', ...grid(0, 0, 0) });
  G.moveItem(s, clothes[1].id, { t: 'trunk', ...grid(0, 0, 1) });
  const hat = put(s, 'liquor', grid(0, 0, 2, true));
  G.declareAllLegal(s);
  const cp = rig(s, 'enemy', 'rules', ['lookShallow', 'dog', 'tap'], ALL);
  assert(s.items.includes(hat), '汚れ物の区画は見ない');
  assert(cp.log.some((l) => /汚れ物で見なかった/.test(l.text)));
  assert(cp.log.some((l) => /汚れ物に吠えた/.test(l.text)));
});

test('X線盤：レコード＋溶剤で作る。祖国で禁制にならず、闇市で売るとレコードの7割', () => {
  const s = fresh('x1');
  s.tension = 5;
  const rec = hand(s, 'record');
  hand(s, 'solvent');
  eq(G.remake(s, rec.id, 'xplate').ok, true);
  eq(rec.kind, 'xplate');
  eq(itemBanned(s, rec, 'home'), false);
  eq(G.sellInfo(s, rec).gross, Math.floor(CONFIG.items.record.sell * 0.7));
});

test('偽物の流通のあと、祖国の目視でX線盤が見破られることがある', () => {
  let caught = 0;
  for (let k = 0; k < 200; k++) {
    const s = fresh('fp' + k);
    s.fakePlates = true;
    const p = put(s, 'xplate', grid(0, 0, 0));
    rig(s, 'home', 'young', ['lookShallow', 'scale', 'scale'], ALL);
    if (!s.items.includes(p)) caught++;
  }
  assert(caught > 40 && caught < 85, 'caught=' + caught);
});

test('石鹸は同じ区画の匂いを打ち消す（古い革鞄は2つ）。別の区画には効かない', () => {
  const s = fresh('s1');
  s.tension = 5;
  vline(s, 0, 2);
  put(s, 'soap', grid(0, 0, 0));
  const m1 = put(s, 'medicine', grid(0, 1, 0));
  const m2 = put(s, 'medicine', grid(0, 0, 1));
  const m3 = put(s, 'medicine', grid(0, 3, 0));
  rig(s, 'home', 'young', ['dog', 'scale', 'scale'], ALL);
  assert(s.items.includes(m1) && s.items.includes(m2), '同じ区画の2つは消える');
  assert(!s.items.includes(m3), '別の区画の薬は見つかる');
});

test('検査機の日：X線と犬は条件を満たしたうえで約40%。目視・秤・打診は毎回', () => {
  const s = G.newGame('m1');
  s.tension = 5;
  let x = 0;
  for (let k = 0; k < 500; k++) {
    const m = rollMachines(s, 'enemy');
    assert(m.lookShallow && m.scale && m.tap);
    if (m.xray) x++;
  }
  assert(x > 160 && x < 240, 'xray=' + x);
  s.tension = 0;
  for (let k = 0; k < 50; k++) eq(rollMachines(s, 'enemy').xray, false);
});

test('事前の機械：秤は実際の重さ、X線の影は鉛張りと金属を映す', () => {
  const s = fresh('dv1');
  eq(G.buyDevice(s, 'scale').ok, true);
  eq(G.buyDevice(s, 'xray').ok, true);
  eq(s.money, 1000 - 30 - 300);
  vline(s, 1, 1);
  hand(s, 'lead'); hand(s, 'lead');
  G.applyProc(s, comp(s, 1, 0, 0).key, 'lead');
  put(s, 'precision', grid(0, 3, 1));
  const sh = CP.xrayShadow(s, G.activeTrunk(s));
  eq(sh.cells[0][0].lead, true);
  eq(sh.cells[1][3].metal.length, 1);
  s.phase = 'prepEnemy';
  eq(G.buyDevice(s, 'scale').ok, false, '敵国では使えない');
});

test('警戒：細工で通した品を市場で売ると、往復の終わりにその係官の検査が上がる', () => {
  const s = fresh('al1');
  const it = hand(s, 'precision', { traces: ['rules:xray'] });
  s.phase = 'prepEnemy';
  eq(G.sell(s, it.id).ok, true);
  s.phase = 'resultHome'; s.skipNext = true;
  G.nextRound(s);
  eq(s.officers.rules.alert.xray, 1);
});

test('三段の行李：4×3の3段。品は1つの段に収まる', () => {
  const s = fresh('t3', 'trunk3');
  const t = G.activeTrunk(s);
  eq(allComps(t).length, 3);
  const rec = hand(s, 'record');
  eq(G.moveItem(s, rec.id, { t: 'trunk', ...grid(2, 2, 1) }).ok, true);
  eq(G.moveItem(s, rec.id, { t: 'trunk', ...grid(2, 3, 1) }).ok, false, 'はみ出す');
});

// ---------- 一季を通す ----------
function botSeason(seed, careful) {
  const s = G.newGame(seed);
  let guard = 0;
  const r = () => Math.random();
  while (s.phase !== 'end' && guard++ < 600) {
    if (G.isPrep(s)) {
      for (const i of [...s.items]) if (G.sellInfo(s, i) && !s.requests.some((q) => q.kind === i.kind)) G.sell(s, i.id);
      if (s.phase === 'prepEnemy' && s.flea.offer && r() < 0.3) { G.buyTrunk(s); const n = G.selectableTrunks(s).find((t) => t.id !== s.activeTrunk); if (n && r() < 0.5) G.selectTrunk(s, n.id); }
      const want = s.requests.filter((q) => (s.phase === 'prepHome' ? q.type === 'family' : q.type === 'org'));
      for (const q of want) if (!s.items.some((i) => i.kind === q.kind && i.loc.t !== 'storage') && G.marketList(s).some((m) => m.kind === q.kind)) G.buy(s, q.kind);
      const market = G.marketList(s);
      if (!careful) for (let k = 0; k < 5; k++) { const m = market[Math.floor(r() * market.length)]; if (s.money - m.price > 30) G.buy(s, m.kind); }
      if (G.atWorkbench(s)) {
        const t = G.activeTrunk(s);
        // 仕切り・加工・改造を気まぐれに試す
        if (r() < 0.5) { const segs = [0, 1].flatMap((l) => Array.from({ length: 3 }, (_, y) => segKey(l, 'v', 1 + Math.floor(r() * 3), y))); G.toggleSegment(s, segs[Math.floor(r() * segs.length)]); }
        for (const c of allComps(t)) for (const p of Object.keys(CONFIG.procs)) if (r() < 0.2) G.applyProc(s, c.key, p);
        for (const m of ['pocket', 'lock']) if (r() < 0.3) G.installMod(s, m);
        if (t.segs.length && r() < 0.3) G.installMod(s, 'hollow', t.segs[0]);
        if (r() < 0.3) G.cutPart(s, ['handle', 'corner', 'lining'][Math.floor(r() * 3)]);
        for (const i of [...s.items]) { if (i.kind === 'clothes' && r() < 0.3) G.remake(s, i.id, 'dirty'); if (i.kind === 'record' && r() < 0.5) G.remake(s, i.id, 'xplate'); }
        if (G.canCraftFakeDecl(s).ok && r() < 0.5) G.craftFakeDecl(s);
        if (s.fakeDeclStock && r() < 0.5) G.toggleFakeDecl(s);
        if (!s.devices.scale && s.money > 200 && r() < 0.3) G.buyDevice(s, 'scale');
      }
      const t = G.activeTrunk(s);
      for (const i of G.handItems(s)) {
        if (t && r() < 0.3) {
          const sp = [{ space: 'pocket' }, { space: 'cut', part: 'handle' }, ...t.hollows.map((k) => ({ space: 'hollow', seg: k }))][Math.floor(r() * 3)];
          if (sp && G.moveItem(s, i.id, { t: 'trunk', ...sp }).ok) continue;
        }
        G.autoPack(s, i.id);
      }
      G.declareAllLegal(s);
      if (!G.departCheck(s).ok) for (const i of G.handItems(s)) G.discard(s, i.id);
      const res = G.depart(s, true);
      if (!res.ok) throw new Error('depart failed: ' + res.msg + ' phase=' + s.phase);
    } else if (s.phase === 'checkpoint') {
      if (s.cp.stage === 'observe') {
        if (!careful && r() < 0.2 && CP.canWait(s)) { G.cpWait(s); continue; }
        G.cpCross(s);
      } else if (CP.readyToFinish(s)) G.cpFinish(s);
      else {
        const acts = CP.availableActions(s);
        const a = careful ? (acts.find((x) => (x.id === 'docs' || x.id === 'chat') && s.cp.suspicion > 0) || acts[0]) : acts[Math.floor(r() * acts.length)];
        G.cpAct(s, a.id, a.items?.[0]?.id);
      }
    } else if (s.phase === 'resultEnemy') G.continueFromEnemy(s);
    else if (s.phase === 'resultHome' || s.phase === 'resultSkip') G.nextRound(s);
    else throw new Error('unknown phase ' + s.phase);
    assert(s.money >= 0, 'money<0');
    assert(G.storageItems(s, 'hideout').length <= 10, 'shelf');
    const t = G.activeTrunk(s);
    if (t) {
      for (let l = 0; l < CONFIG.trunks[t.kind].layers; l++) {
        const { comps, valid } = compartmentsOf(t, l);
        assert(valid && comps.length <= CONFIG.maxCompsPerLayer, 'comps');
        const cells = new Set();
        for (const i of trunkItems(s, t.id).filter((x) => x.loc.space === 'grid' && x.loc.layer === l)) for (const [x, y] of itemCells(i)) {
          assert(!cells.has(x + ',' + y), 'overlap'); cells.add(x + ',' + y);
        }
      }
    }
  }
  assert(s.phase === 'end', 'season did not end: ' + s.phase);
  return s;
}

for (const careful of [false, true]) {
  test(careful ? '頼みとノルマをこなす遊び方で200季すべて終わる' : 'でたらめに遊んで200季すべて終わる', () => {
    const reasons = {};
    let full = 0;
    for (let k = 0; k < 200; k++) {
      const s = botSeason((careful ? 'care' : 'bot') + k, careful);
      reasons[s.end.ending] = (reasons[s.end.ending] || 0) + 1;
      if (!s.end.reason) full++;
    }
    results.push({ name: `  結末の内訳: ${JSON.stringify(reasons)}（8往復を終えた季 ${full}/200）`, ok: true });
  });
}

// ---------- deepen をすべてオフにすると、深める前と同じ動きになる ----------
// 決まった手順で数季を回し、終わりの状態を指紋にして、深める前（2026-12-02）の値と比べる。
function fingerprintSeason(seed) {
  const s = G.newGame(seed);
  let guard = 0, k = 0;
  const trail = [];
  const pickIdx = (n) => (k++ * 7 + seed.length) % n;
  while (s.phase !== 'end' && guard++ < 600) {
    if (G.isPrep(s)) {
      for (const i of [...s.items]) if (G.sellInfo(s, i) && !s.requests.some((q) => q.kind === i.kind)) G.sell(s, i.id);
      const type = s.phase === 'prepHome' ? 'family' : 'org';
      for (const q of s.requests.filter((x) => x.type === type)) if (!s.items.some((i) => i.kind === q.kind)) G.buy(s, q.kind);
      trail.push('m' + s.money);
      const m = G.marketList(s);
      if (m.length) G.buy(s, m[pickIdx(m.length)].kind);
      if (G.atWorkbench(s)) {
        const t = G.activeTrunk(s);
        if (!t.segs.length) for (let y = 0; y < 3; y++) G.toggleSegment(s, segKey(1, 'v', 2, y));
        for (const c of allComps(t)) for (const p of Object.keys(CONFIG.procs)) G.applyProc(s, c.key, p);
        G.cutPart(s, 'handle');
      }
      for (const i of G.handItems(s)) G.autoPack(s, i.id);
      G.declareAllLegal(s);
      if (!G.departCheck(s).ok) for (const i of G.handItems(s)) G.discard(s, i.id);
      G.depart(s, true);
    } else if (s.phase === 'checkpoint') {
      if (s.cp.stage === 'observe') G.cpCross(s);
      else if (CP.readyToFinish(s)) { G.cpFinish(s); trail.push(s.cp.suspicion + s.cp.outcome[0] + s.cp.log.length); }
      else { const acts = CP.availableActions(s); const a = acts[pickIdx(acts.length)]; G.cpAct(s, a.id, a.items?.[0]?.id); }
    } else if (s.phase === 'resultEnemy') G.continueFromEnemy(s);
    else G.nextRound(s);
  }
  let h = 2166136261;
  for (const ch of trail.join(',')) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return [s.round, s.money, s.trust.family, s.trust.org, s.exposure, s.stats.arrests, s.items.length, s.end?.ending, h.toString(36)].join('/');
}
const BASELINE = { // 深める前（2026-12-02）に取った値
  fpA: '6/71/3/0/2/2/0/組織に切られた/6gy1z9',
  fpB: '5/66/1/0/2/2/0/組織に切られた/7bs2np',
  fpC: '6/6/1/0/2/2/0/組織に切られた/6gz441',
  fpD: '5/80/1/0/1/2/0/組織に切られた/18gncog',
  fpE: '6/10/0/0/2/2/0/家庭の信頼を失い、偽装が崩れた/1fhfqk8',
};
test('deepen をすべてオフにすると、深める前と同じ動きになる', () => {
  if (CONFIG.deepen) for (const k of Object.keys(CONFIG.deepen)) eq(CONFIG.deepen[k], false, 'deepen.' + k + ' の既定はオフ');
  const got = {};
  for (const seed of ['fpA', 'fpB', 'fpC', 'fpD', 'fpE']) got[seed] = fingerprintSeason(seed);
  results.push({ name: '  指紋: ' + JSON.stringify(got), ok: true });
  for (const [seed, v] of Object.entries(BASELINE)) eq(got[seed], v, seed);
});

// ---------- 深める〔仮〕の仕組み（設定でオンにしたときだけ効く） ----------
function withDeepen(flags, fn) {
  const saved = { ...CONFIG.deepen };
  for (const k of flags) CONFIG.deepen[k] = true;
  try { return fn(); } finally { Object.assign(CONFIG.deepen, saved); }
}

test('見立て表：鉛張りの紛れ、蝋封と綿詰め、偽の底と壁、重さの差を出す', () => {
  const s = fresh('fc1', 'metal'); // 金属ケース：区画6、壁1
  vline(s, 1, 2);
  for (let k = 0; k < 3; k++) hand(s, 'lead');
  G.applyProc(s, comp(s, 1, 0, 0).key, 'lead');
  let rows = sideEffects(s, G.activeTrunk(s));
  const lead = rows.find((r) => r.id === 'lead');
  eq(lead.ok, false); assert(/缶詰は0マス/.test(lead.text), lead.text);
  assert(rows.some((r) => r.id === 'metalCase'), '金属ケースの行');
  // 真上を缶詰で埋めると紛れる
  for (let y = 0; y < 3; y++) for (let x = 0; x < 2; x++) put(s, 'cans', grid(0, x, y));
  rows = sideEffects(s, G.activeTrunk(s));
  eq(rows.find((r) => r.id === 'lead').ok, true);
  assert(rows.find((r) => r.id === 'lead').link, '打ち消しの組に番号');
  // 蝋封と綿詰め
  vline(s, 0, 2);
  hand(s, 'wax'); hand(s, 'cotton');
  G.applyProc(s, comp(s, 0, 3, 0).key, 'wax');
  eq(sideEffects(s, G.activeTrunk(s)).find((r) => r.id === 'wax').ok, false);
  G.applyProc(s, comp(s, 1, 3, 0).key, 'cotton');
  eq(sideEffects(s, G.activeTrunk(s)).find((r) => r.id === 'wax').ok, true, '真下が綿詰め');
  // 重さの差（鉛張り6マス＋缶詰6つ×2、申告なし）
  const w = sideEffects(s, G.activeTrunk(s)).find((r) => r.id === 'weight');
  assert(/\+18/.test(w.text), w.text);
});

test('追い検査：鉛張りの影で疑い2になると、その区画を狙って見る（中の金属も見つかる）', () => withDeepen(['targetedEscalation', 'reasonLog'], () => {
  const s = fresh('te1');
  vline(s, 1, 2);
  for (let k = 0; k < 3; k++) hand(s, 'lead');
  G.applyProc(s, comp(s, 1, 0, 0).key, 'lead');
  const p = put(s, 'precision', grid(1, 0, 0));
  CP.enterCheckpoint(s, 'enemy', ALL);
  s.officers[s.cp.officer].marked = true; // 疑い1から
  s.cp.procedure = ['xray', 'lookShallow', 'lookShallow'];
  CP.beginCrossing(s);
  while (!CP.readyToFinish(s)) CP.act(s, 'none');
  assert(s.cp.log.some((l) => /X線で下段Aに黒い影/.test(l.text)), '理由が出る');
  assert(s.cp.log.some((l) => /（狙い）/.test(l.text)), '狙った目視が入る');
  assert(!s.items.includes(p), '鉛張りの中の精密部品が見つかる');
}));

test('追い検査：蝋封の鈍い音なら、その区画を開けて中の匂いの品も見つける', () => withDeepen(['targetedEscalation'], () => {
  const s = fresh('te2');
  s.tension = 5;
  vline(s, 1, 2);
  hand(s, 'wax');
  G.applyProc(s, comp(s, 1, 0, 0).key, 'wax');
  const m = put(s, 'medicine', grid(1, 0, 0));
  CP.enterCheckpoint(s, 'home', ALL);
  s.cp.officer = 'young';
  s.officers.young.marked = true;
  s.cp.procedure = ['tap', 'lookShallow', 'lookShallow'];
  CP.beginCrossing(s);
  while (!CP.readyToFinish(s)) CP.act(s, 'none');
  assert(s.cp.log.some((l) => /区画を開ける/.test(l.text)), '区画を開ける目視');
  assert(!s.items.includes(m), '蝋封の中の薬が見つかる');
}));

test('追い検査：重さの差なら秤をもう一度（偽の申告書の許容は効かない）。オフなら深い目視', () => {
  const run = () => {
    const s = fresh('te3');
    put(s, 'liquor', grid(1, 0, 0)); put(s, 'liquor', grid(1, 1, 0)); // 重さ6、申告なし
    CP.enterCheckpoint(s, 'enemy', ALL);
    s.cp.officer = 'rules';
    s.officers.rules.marked = true;
    s.cp.procedure = ['scale', 'lookShallow', 'lookShallow'];
    CP.beginCrossing(s);
    while (!CP.readyToFinish(s)) CP.act(s, 'none');
    return s.cp.log.map((l) => l.text).join('\n');
  };
  assert(/秤（もう一度）/.test(withDeepen(['targetedEscalation'], run)), 'オンなら秤をもう一度');
  assert(!/もう一度/.test(run()), 'オフなら今までどおり');
});

test('係官の手帳：係官ごとに受けた検査を数える', () => {
  const s = fresh('nb1');
  rig(s, 'enemy', 'rules', ['scale', 'tap', 'scale'], ALL);
  eq(s.notebook.rules.scale, 2);
  eq(s.notebook.rules.tap, 1);
});

test('生活費：往復の終わりに払う。払えないと所持金0で家庭の信頼−1', () => withDeepen(['livingCost'], () => {
  const s = fresh('lc1');
  s.money = 50; s.phase = 'resultHome'; s.skipNext = true;
  G.nextRound(s);
  eq(s.money, 50 - CONFIG.livingCost.perRound);
  const f = s.trust.family;
  s.money = 3; s.phase = 'resultHome'; s.skipNext = true;
  G.nextRound(s);
  eq(s.money, 0);
  eq(s.trust.family, f - 1);
}));

test('売り崩れ：同じ往復で同じ品を売るたびに値が下がり、次の往復で戻る', () => withDeepen(['saturation'], () => {
  const s = fresh('sa1');
  s.phase = 'prepEnemy';
  const a = hand(s, 'precision'), b = hand(s, 'precision');
  const p1 = G.sellInfo(s, a).gross;
  G.sell(s, a.id);
  const p2 = G.sellInfo(s, b).gross;
  eq(p2, Math.floor(p1 / (s.drift.precision || 1) * (s.drift.precision || 1) * (1 - CONFIG.saturation.perSale)) , '2つ目は15%下がる');
  s.phase = 'resultHome'; G.nextRound(s);
  eq(Object.keys(s.soldCount).length, 0, '次の往復で戻る');
}));

test('賭け金：トランクにかけた額を数え、拘束されると失った額が出る', () => withDeepen(['stakes'], () => {
  const s = fresh('st1');
  s.tension = 1;
  vline(s, 1, 2);
  for (let k = 0; k < 3; k++) hand(s, 'lead');
  G.applyProc(s, comp(s, 1, 0, 0).key, 'lead');
  put(s, 'record', grid(0, 0, 0)); put(s, 'jeans', grid(0, 2, 0));
  const st = CP.trunkStake(s, G.activeTrunk(s));
  eq(st.parts.procs, 45, '鉛板3枚');
  eq(st.parts.items, 30, 'レコード15＋ジーンズ15');
  rig(s, 'home', 'young', ['lookShallow', 'tap', 'tap'], ALL);
  assert(s.cp.arrested);
  G.cpFinish(s);
  // 拘束の前に見つかった品は没収済みなので、失うのはトランク・加工と残った品
  assert(s.result.lines.some((l) => /失った額 45（トランク0・加工45/.test(l)), s.result.lines.join(' / '));
}));

// ---------- 表示 ----------
const out = document.getElementById('out');
const failed = results.filter((r) => !r.ok).length;
out.innerHTML = `<h1>${failed ? failed + ' 件失敗' : 'すべて通過'}（${results.length}）</h1>` +
  results.map((r) => `<div style="color:${r.ok ? 'green' : 'red'}">${r.ok ? '✓' : '✗'} ${r.name}${r.err ? `<pre>${r.err}</pre>` : ''}</div>`).join('');
window.__testResults = { failed, results };
