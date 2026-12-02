// 試作2の測定：自動プレイの型を3つ（A：作業台を使わない／B：慎重／C：欲張り）、各200季まわして数字を出す。
// ブラウザで proto2/test/measure.html を開くと走る。?n=200 で季の数、?deepen=a,b で設定の deepen をオンにして測る。
import { CONFIG } from '../src/config.js';
import * as G from '../src/game.js';
import { seedFromString } from '../src/rng.js';
import { trunkItems, allComps, compartmentsOf, segKey, canPlace, bottomLayer, falseBottoms, isThin, itemDef, trunkDef } from '../src/grid.js';
import { itemBanned, netSellPrice } from '../src/rules.js';

const CP = G.CP;
const params = new URLSearchParams(location.search);
const N = Number(params.get('n') || 200);
const deepenOn = (params.get('deepen') || '').split(',').filter(Boolean);
if (CONFIG.deepen) for (const k of Object.keys(CONFIG.deepen)) CONFIG.deepen[k] = deepenOn.includes(k) || deepenOn.includes('all');

// 自動プレイの判断に使う乱数（季ごとに決まる）
function mkR(seed) {
  let a = seedFromString(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- 共通の手 ----------
const count = (s, kind) => s.items.filter((i) => i.kind === kind && i.loc.t !== 'storage').length
  + s.items.filter((i) => i.kind === kind && i.loc.t === 'storage').length;
const wanted = (s, i) => s.requests.some((r) => r.kind === i.kind);

function sellGoods(s, keepMaterials = true) {
  for (const i of [...s.items]) {
    if (wanted(s, i)) continue;
    const c = itemDef(i).cat;
    if (keepMaterials && c === 'material') continue;
    if (c === 'cover' && keepMaterials) continue;
    if (G.sellInfo(s, i)) G.sell(s, i.id);
  }
}

function buyRequests(s) {
  const type = s.phase === 'prepHome' ? 'family' : 'org';
  for (const r of s.requests.filter((q) => q.type === type)) {
    if (!s.items.some((i) => i.kind === r.kind) && G.marketList(s).some((m) => m.kind === r.kind)) G.buy(s, r.kind);
  }
}

// 棚から机へ出す（隠れ家だけ）
function takeFromShelf(s, pred) {
  for (const i of G.storageItems(s, 'hideout')) if (pred(i)) G.moveItem(s, i.id, { t: 'hand' });
}

function packInComp(s, item, comp) {
  const t = G.activeTrunk(s);
  for (const rot of [false, true]) for (let y = comp.y; y < comp.y + comp.h; y++) for (let x = comp.x; x < comp.x + comp.w; x++) {
    const dest = { space: 'grid', layer: comp.layer, x, y, rot };
    if (canPlace(s, t, item, dest)) return G.moveItem(s, item.id, { t: 'trunk', ...dest }).ok;
  }
  return false;
}

function packInLayer(s, item, layer) {
  const t = G.activeTrunk(s);
  for (const c of compartmentsOf(t, layer).comps) if (t.procs[c.key] !== 'cotton' && packInComp(s, item, c)) return true;
  return false;
}

function packInFB(s, item) {
  const t = G.activeTrunk(s);
  if (!isThin(item)) return false;
  for (const fb of falseBottoms(t)) for (const rot of [false, true]) for (let y = fb.y; y < fb.y + fb.h; y++) for (let x = fb.x; x < fb.x + fb.w; x++) {
    const dest = { space: 'fb', x, y, rot };
    if (canPlace(s, t, item, dest)) return G.moveItem(s, item.id, { t: 'trunk', ...dest }).ok;
  }
  return false;
}

function packHidden(s, item) {
  const t = G.activeTrunk(s);
  for (const p of Object.keys(CONFIG.cutParts)) if (t.cuts[p] && canPlace(s, t, item, { space: 'cut', part: p })) return G.moveItem(s, item.id, { t: 'trunk', space: 'cut', part: p }).ok;
  if (t.pocket && canPlace(s, t, item, { space: 'pocket' })) return G.moveItem(s, item.id, { t: 'trunk', space: 'pocket' }).ok;
  return false;
}

function finishPrep(s) {
  G.declareAllLegal(s);
  if (!G.departCheck(s).ok) for (const i of G.handItems(s)) G.discard(s, i.id);
  const r = G.depart(s, true);
  if (!r.ok) throw new Error('depart: ' + r.msg);
}

const isContra = (s, i) => itemBanned(s, i, G.destination(s));
const lowerComp = (s, x) => { const t = G.activeTrunk(s); const b = bottomLayer(t); return allComps(t).find((c) => c.layer === b && x >= c.x && x < c.x + c.w); };

// ---------- 型A：作業台を使わない ----------
function prepA(s) {
  sellGoods(s, false);
  buyRequests(s);
  takeFromShelf(s, (i) => wanted(s, i));
  for (const i of [...s.items]) if (i.loc.t === 'hand') G.autoPack(s, i.id);
  finishPrep(s);
}

// ---------- 型B：慎重（公示に合わせて加工を1〜2つ） ----------
function prepB(s, R) {
  sellGoods(s);
  buyRequests(s);
  const t = G.activeTrunk(s);
  if (s.phase === 'prepHome') {
    takeFromShelf(s, (i) => wanted(s, i) || itemDef(i).cat === 'material' || itemDef(i).cat === 'goods');
    const b = bottomLayer(t);
    if (!t.segs.some((k) => k.startsWith(b + ':'))) for (let y = 0; y < trunkDef(t).h; y++) G.toggleSegment(s, segKey(b, 'v', 2, y));
    const L = lowerComp(s, 0), Rt = lowerComp(s, 4);
    // 明日 X線が動くなら、左下を鉛張りにして金属の禁制品を入れる
    if (s.forecast?.machines.xray && L && !t.procs[L.key]) G.applyProc(s, L.key, 'lead');
    // 帰り（祖国の検問）用に、右下に偽の底
    if (Rt && !t.procs[Rt.key]) G.applyProc(s, Rt.key, 'falseBottom');
    if (G.canCraftFakeDecl(s).ok) G.craftFakeDecl(s);
    if (s.fakeDeclStock && R() < 0.5) G.toggleFakeDecl(s);
  } else {
    // 次の往復の材料と、帰りに運ぶ品を少し
    if (count(s, 'lead') < 3 && s.money > 70) for (let k = count(s, 'lead'); k < 3; k++) G.buy(s, 'lead');
    if (!falseBottoms(t).length && count(s, 'board') < 1 && s.money > 30) G.buy(s, 'board');
    for (const k of ['record', 'magazine']) if (s.money > 40) G.buy(s, k);
  }
  const L = lowerComp(s, 0);
  for (const i of [...s.items].filter((x) => x.loc.t === 'hand')) {
    if (isContra(s, i)) {
      if (itemDef(i).props.includes('metal') && L && t.procs[L.key] === 'lead' && packInComp(s, i, L)) continue;
      if (packInFB(s, i)) continue;
      if (packInLayer(s, i, bottomLayer(t))) continue;
    }
    G.autoPack(s, i.id);
  }
  finishPrep(s);
}

// ---------- 型C：欲張り（区画を使い切り、禁制品を多く積む） ----------
function prepC(s, R) {
  sellGoods(s);
  buyRequests(s);
  const t = G.activeTrunk(s);
  if (s.phase === 'prepHome') {
    takeFromShelf(s, () => true);
    for (let l = 0; l < trunkDef(t).layers; l++) {
      if (!t.segs.some((k) => k.startsWith(l + ':'))) for (let y = 0; y < trunkDef(t).h; y++) G.toggleSegment(s, segKey(l, 'v', 2, y));
    }
    const comps = allComps(t);
    const free = (c) => !t.procs[c.key];
    const b = bottomLayer(t);
    for (const c of comps.filter((x) => x.layer === b && free(x))) G.applyProc(s, c.key, c.x === 0 ? 'lead' : 'falseBottom');
    for (const c of comps.filter((x) => x.layer === 0 && free(x) && x.x > 0)) G.applyProc(s, c.key, 'wax');
    for (const c of comps.filter((x) => x.layer === 0 && free(x) && x.x === 0)) if (R() < 0.5) G.applyProc(s, c.key, 'cotton');
    for (const p of Object.keys(CONFIG.cutParts)) G.cutPart(s, p);
    G.installMod(s, 'pocket');
    if (falseBottoms(t).length) G.installMod(s, 'lock');
    if (G.canCraftFakeDecl(s).ok) G.craftFakeDecl(s);
    if (s.fakeDeclStock) G.toggleFakeDecl(s);
  } else {
    for (const [k, n] of [['lead', 3], ['board', 1], ['wax', 1], ['leather', 1], ['cotton', 1]]) {
      while (count(s, k) < n && s.money > 40) if (!G.buy(s, k).ok) break;
    }
    const goods = ['radio', 'medicine', 'record', 'jeans', 'magazine'];
    for (let k = 0; k < 12 && s.money > 15; k++) G.buy(s, goods[Math.floor(R() * goods.length)]);
  }
  const comps = allComps(t);
  const procOf = (c) => t.procs[c.key];
  for (const i of [...s.items].filter((x) => x.loc.t === 'hand')) {
    if (isContra(s, i)) {
      if (packHidden(s, i)) continue;
      if (packInFB(s, i)) continue;
      const pr = itemDef(i).props;
      const target = comps.find((c) => (pr.includes('metal') && procOf(c) === 'lead') || (pr.includes('smell') && procOf(c) === 'wax'));
      if (target && packInComp(s, i, target)) continue;
      if (packInLayer(s, i, bottomLayer(t))) continue;
    }
    G.autoPack(s, i.id);
  }
  finishPrep(s);
}

// ---------- 一季を回して記録する ----------
function season(type, seed) {
  const s = G.newGame(seed);
  const R = mkR('bot' + seed);
  const rec = { money: {}, cps: [], departs: [], end: null, arrests: 0 };
  let guard = 0;
  while (s.phase !== 'end' && guard++ < 800) {
    if (G.isPrep(s)) {
      // 往復の所持金は、持ち帰った品を隠れ家で売ったあとで数える（売る前だと運んだ分が入らない）
      if (s.phase === 'prepHome' && s.round > 1) { sellGoods(s, type !== 'A'); rec.money[s.lastRound] = s.money; }
      if (type === 'A') prepA(s); else if (type === 'B') prepB(s, R); else prepC(s, R);
      const t = G.activeTrunk(s);
      rec.departs.push({ procs: Object.values(t.procs), pocket: t.pocket, cuts: Object.values(t.cuts).filter(Boolean).length, lock: t.lock, hollows: t.hollows.length,
        cutItems: trunkItems(s, t.id).filter((i) => i.loc.space === 'cut').length, fakeDecl: !!t.fakeDecl, side: s.cp.side });
    } else if (s.phase === 'checkpoint') {
      if (s.cp.stage === 'observe') G.cpCross(s);
      else if (CP.readyToFinish(s)) {
        G.cpFinish(s);
        rec.cps.push({ side: s.cp.side, suspicion: s.cp.suspicion, causes: s.cp.causes || [], outcome: s.cp.outcome, preview: !!s.cp.preview, start: s.cp.startSources || [] });
      } else {
        const acts = CP.availableActions(s);
        const a = acts.find((x) => (x.id === 'docs' || x.id === 'chat') && s.cp.suspicion > 0) || acts[0];
        G.cpAct(s, a.id, a.items?.[0]?.id);
      }
    } else if (s.phase === 'resultEnemy') G.continueFromEnemy(s);
    else if (s.phase === 'resultHome' || s.phase === 'resultSkip') {
      s.lastRound = s.round;
      if (s.end) {
        // 季の終わり：持ち帰った品は売った値で数える
        const t = G.activeTrunk(s);
        const carried = t ? trunkItems(s, t.id).filter((i) => itemDef(i).cat === 'goods' || i.kind === 'xplate').reduce((a, i) => a + netSellPrice(s, i, 'home'), 0) : 0;
        rec.money[s.round] = s.money + carried;
      } else rec.money[s.round] = s.money; // 仮の値。次の準備で持ち帰った品を売ったら置き直す
      G.nextRound(s);
    } else throw new Error('phase ' + s.phase);
  }
  rec.end = s.end;
  rec.arrests = s.stats.arrests;
  return rec;
}

// ---------- 集計 ----------
const pct = (arr, p) => { if (!arr.length) return '-'; const a = [...arr].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))]; };
const CAUSE = { start: '開始時の疑い', found: '禁制品が見つかった', material: '未申告の材料', fakePlate: '偽物のX線盤', leadShadow: '鉛張りの影', metalCase: '金属ケースのX線', weight: '重さの差', wax: '蝋封の鈍い音', mismatch: '寸法の食い違い', dirty: '汚れ物に犬', fakeDecl: '偽の申告書を見破られた', bribe: '賄賂で怒らせた' };

function measure(type) {
  const recs = [];
  for (let k = 0; k < N; k++) recs.push(season(type, type + k));
  const out = [];
  const full = recs.filter((r) => !r.end.reason).length;
  const endings = {};
  for (const r of recs) endings[r.end.ending] = (endings[r.end.ending] || 0) + 1;
  const arrests = recs.reduce((a, r) => a + r.arrests, 0);
  out.push(`### 型${type}`);
  out.push(`- 8往復を終えた季：**${full}/${N}**　拘束：合計${arrests}回（1季あたり${(arrests / N).toFixed(2)}回、拘束された季 ${recs.filter((r) => r.arrests).length}）`);
  out.push(`- 終わり方：${Object.entries(endings).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('、')}`);
  // 所持金
  const rows = ['| 往復 | 生きている季 | 所持金の中央値 | 下位1/4 |', '|---|---|---|---|'];
  for (let rd = 1; rd <= 9; rd++) {
    const m = recs.map((r) => r.money[rd]).filter((v) => v !== undefined);
    if (m.length) rows.push(`| ${rd} | ${m.length} | ${pct(m, 0.5)} | ${pct(m, 0.25)} |`);
  }
  out.push('- 往復の終わりの所持金（持ち帰った品を隠れ家で売ったあと）：', '', ...rows, '');
  // 300に届いた往復
  const reach = recs.map((r) => Object.entries(r.money).find(([, v]) => v >= 300)?.[0]).map((v) => (v ? Number(v) : null));
  const got = reach.filter((v) => v !== null);
  out.push(`- 所持金が300（X線の影の機械）に届いた季：${got.length}/${N}（届かなかった季 ${Math.round((N - got.length) / N * 100)}%）。届いた往復の中央値 ${pct(got, 0.5)}、最も早い ${got.length ? Math.min(...got) : '-'}`);
  // 疑い
  const cps = recs.flatMap((r) => r.cps);
  const dist = [0, 0, 0, 0];
  for (const c of cps) dist[Math.min(3, c.suspicion)]++;
  out.push(`- 検問 ${cps.length}回の最後の疑い：0＝${dist[0]}、1＝${dist[1]}、2＝${dist[2]}、3以上＝${dist[3]}（素通り ${cps.filter((c) => c.outcome === 'clean').length}、一部没収 ${cps.filter((c) => c.outcome === 'partial').length}、拘束 ${cps.filter((c) => c.outcome === 'arrest').length}）`);
  const causes = {};
  for (const c of cps.flatMap((x) => x.causes)) causes[c.cause] = (causes[c.cause] || 0) + c.n;
  const total = Object.values(causes).reduce((a, b) => a + b, 0);
  out.push(`- 疑いを上げた原因（合計${total}）：${Object.entries(causes).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${CAUSE[k] || k} ${v}（${Math.round(v / total * 100)}%）`).join('、') || 'なし'}`);
  const srcs = {};
  for (const c of cps) for (const x of c.start) srcs[x] = (srcs[x] || 0) + 1;
  out.push(`- 開始時の疑いの出どころ（検問の回数）：${Object.entries(srcs).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('、') || 'なし'}`);
  out.push(`- 前の列の1段：${cps.every((c) => c.preview) ? 'すべての検問で出ていた' : `出ていない検問が ${cps.filter((c) => !c.preview).length}回`}`);
  // 加工・改造
  const deps = recs.flatMap((r) => r.departs);
  const use = {};
  for (const d of deps) {
    for (const p of d.procs) use[CONFIG.procs[p].name] = (use[CONFIG.procs[p].name] || 0) + 1;
    if (d.pocket) use['蓋裏のポケット'] = (use['蓋裏のポケット'] || 0) + 1;
    if (d.lock) use['隠し錠'] = (use['隠し錠'] || 0) + 1;
    if (d.cuts) use['削った隠し場所（部位）'] = (use['削った隠し場所（部位）'] || 0) + d.cuts;
    if (d.cutItems) use['削った隠し場所に入れた品'] = (use['削った隠し場所に入れた品'] || 0) + d.cutItems;
    if (d.fakeDecl) use['偽の申告書'] = (use['偽の申告書'] || 0) + 1;
  }
  out.push(`- 出発 ${deps.length}回のうち、付いていた加工・改造（延べ）：${Object.entries(use).map(([k, v]) => `${k} ${v}`).join('、') || 'なし'}`);
  return { text: out.join('\n'), full, arrests };
}

const el = document.getElementById('out');
const parts = [`## 測定（各${N}季${deepenOn.length ? `、deepen: ${deepenOn.join(',')}` : '、deepen はすべてオフ'}）`, ''];
for (const type of ['A', 'B', 'C']) {
  try { parts.push(measure(type).text, ''); }
  catch (e) { parts.push(`### 型${type}\n- 失敗：${e.stack}`, ''); }
}
el.textContent = parts.join('\n');
window.__measure = el.textContent;
