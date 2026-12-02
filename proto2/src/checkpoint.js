// 試作2の検問。流れ・疑い・窓口の手は試作1のまま。検査の見るところを、段と区画の構造に置き直した（仕様6章）。
// 画面には依存しない。
import { CONFIG } from './config.js';
import { rand, chance, pick, pickWeighted } from './rng.js';
import {
  itemDef, trunkDef, trunkItems, layerItems, itemCells, allComps, compartmentsOf, compOfItem, compItems,
  compName, layerName, falseBottoms, cellsCoveredByCans,
} from './grid.js';
import { itemBanned, rollMachines } from './rules.js';

const C = () => CONFIG.checkpoint;

export function activeTrunk(state) {
  return state.trunks.find((t) => t.id === state.activeTrunk) || null;
}

export function declaredSet(state) {
  const t = activeTrunk(state);
  if (!t) return new Set();
  const inTrunk = new Set(trunkItems(state, t.id).map((i) => i.id));
  return new Set(state.declaration.filter((id) => inTrunk.has(id)));
}

export function officerWeights(state, officerId, machines, side) {
  const o = CONFIG.officers[officerId];
  const alert = state.officers[officerId].alert;
  const entries = [];
  for (const check of CONFIG.procedureChecks) {
    if (!machines[check]) continue;
    const base = side === 'home' && check === 'dog' ? C().homeDogWeight : o.weights[check] ?? 0;
    const w = Math.min(C().alertCap, base + (alert[check] || 0));
    if (w > 0) entries.push([check, w]);
  }
  return entries;
}

// 係官の、その検査の重みを+1（上限まで）。市場に品が出回ったと分かったときに game.js から呼ぶ。
export function raiseAlert(state, officerId, check) {
  const o = CONFIG.officers[officerId];
  const st = state.officers[officerId];
  const base = o.side === 'home' && check === 'dog' ? C().homeDogWeight : o.weights[check] ?? 0;
  const cur = st.alert[check] || 0;
  if (base + cur < C().alertCap) st.alert[check] = cur + 1;
}

// 細工で検査をかわした品に、どの係官のどの検査をかわしたかを残す（その場では警戒は上がらない）
function markTrace(items, officerId, trick) {
  const key = `${officerId}:${CONFIG.alertMap[trick]}`;
  for (const i of items) {
    i.traces = i.traces || [];
    if (!i.traces.includes(key)) i.traces.push(key);
  }
}

export function startSuspicionSources(state, side, officerId, trunk) {
  const s = [];
  if (state.defectionRound === state.round) s.push('亡命事件');
  if (trunk && trunk.fam[side] >= C().familiarAt) s.push('見覚えのある鞄');
  if (trunk && side === 'home' && trunkDef(trunk).homeStartSuspicion) s.push('上等な鞄');
  if (state.officers[officerId].marked) s.push('目をつけられている');
  return s;
}

export function startSuspicion(sources) {
  if (!sources.length) return 0;
  return C().startSuspicionMode === 'sum' ? sources.length * C().startSuspicion : C().startSuspicion;
}

// ---------- 重さと影（事前に確かめる機械でも使う） ----------
export function leadCells(trunk) {
  return allComps(trunk).filter((c) => trunk.procs[c.key] === 'lead').reduce((a, c) => a + c.w * c.h, 0);
}

export function actualWeight(state, trunk) {
  return trunkItems(state, trunk.id).reduce((a, i) => a + itemDef(i).weight, 0) + trunkDef(trunk).selfWeight + leadCells(trunk) * CONFIG.leadWeightPerCell;
}

// 真上から重ねたX線の影。cells[y][x] = { lead, leadHidden, metal:[品], camo }
export function xrayShadow(state, trunk, forState = state) {
  const td = trunkDef(trunk);
  const cells = [];
  for (let y = 0; y < td.h; y++) { cells.push([]); for (let x = 0; x < td.w; x++) cells[y].push({ lead: false, leadHidden: false, metal: [], camo: false }); }
  const opaque = !!td.xrayOpaque;
  const leadComps = allComps(trunk).filter((c) => trunk.procs[c.key] === 'lead');
  for (const c of leadComps) {
    const hidden = cellsCoveredByCans(state, trunk, c.layer, c.cells);
    for (const [x, y] of c.cells) { cells[y][x].lead = true; if (hidden) cells[y][x].leadHidden = true; }
  }
  const offGrid = [];
  for (const i of trunkItems(state, trunk.id)) {
    if (!itemDef(i).props.includes('metal')) continue;
    if (i.loc.space === 'grid') {
      const comp = compOfItem(trunk, i);
      if (trunk.procs[comp.key] === 'lead') continue;
      const camo = !forState.newXray && i.kind !== 'cans' && cellsCoveredByCans(state, trunk, i.loc.layer, itemCells(i));
      for (const [x, y] of itemCells(i)) { cells[y][x].metal.push(i); if (camo) cells[y][x].camo = true; }
    } else if (i.loc.space === 'fb') {
      for (const [x, y] of itemCells(i)) cells[y][x].metal.push(i);
    } else offGrid.push(i);
  }
  return { cells, opaque, offGrid, w: td.w, h: td.h };
}

// ---------- 当番・検査機・手順 ----------
function rollDay(state, machines = null) {
  const cp = state.cp;
  const officers = Object.keys(CONFIG.officers).filter((id) => CONFIG.officers[id].side === cp.side);
  cp.officer = pick(state, officers);
  cp.machines = machines || rollMachines(state, cp.side);
  const weights = officerWeights(state, cp.officer, cp.machines, cp.side);
  cp.procedure = [];
  for (let i = 0; i < C().steps; i++) cp.procedure.push(pickWeighted(state, weights));
  const idx = Math.floor(rand(state) * C().steps);
  cp.preview = { index: idx, check: cp.procedure[idx] };
}

export function enterCheckpoint(state, side, machines = null) {
  const trunk = activeTrunk(state);
  if (trunk.lastUsed[side] === state.round - 1) trunk.fam[side] += 1;
  trunk.lastUsed[side] = state.round;
  state.cp = {
    side, waits: 0, movesLeft: C().repackMoves, stage: 'observe',
    log: [], suspicion: 0, found: 0, confiscated: [], queue: [], escalated: false,
    usedDocs: false, usedChat: false, awaitAction: false, arrested: false, outcome: null,
    machinesKnown: side === 'enemy' || !!(machines && state.forecast?.shown),
  };
  rollDay(state, machines);
  state.phase = 'checkpoint';
}

export function canWait(state) {
  return state.cp.stage === 'observe' && state.cp.waits < C().maxWaits;
}

export function waitDay(state) {
  const cp = state.cp;
  if (!canWait(state)) return { ok: false, msg: '見送りはもうできない' };
  cp.waits += 1;
  const t = activeTrunk(state);
  for (const i of trunkItems(state, t.id)) i.valueMult = (i.valueMult ?? 1) * C().waitPriceMult;
  for (const r of state.requests) r.days -= 1;
  rollDay(state);
  cp.machinesKnown = cp.side === 'enemy'; // 祖国側は見送った日の検査機は分からない（仮置き）
  return { ok: true };
}

function isTarget(state, item, side, declared) {
  if (itemBanned(state, item, side)) return true;
  return itemDef(item).cat === 'material' && !declared.has(item.id);
}

function has(item, prop) {
  return itemDef(item).props.includes(prop);
}

function bump(cp, n) {
  cp.suspicion = Math.max(0, cp.suspicion + n);
}

export function beginCrossing(state) {
  const cp = state.cp;
  const trunk = activeTrunk(state);
  cp.stage = 'window';
  cp.startSources = startSuspicionSources(state, cp.side, cp.officer, trunk);
  cp.suspicion = startSuspicion(cp.startSources);
  state.officers[cp.officer].marked = false;
  cp.declaredIds = [...declaredSet(state)];
  cp.fakeDecl = !!trunk.fakeDecl;
  trunk.fakeDecl = false;
  cp.queue = cp.procedure.map((check) => ({ check }));
  const od = CONFIG.officers[cp.officer];
  cp.log.push({ kind: 'start', text: `${od.name}の窓口に立った。疑い ${cp.suspicion}` + (cp.startSources.length ? `（${cp.startSources.join('・')}）` : '') });
  if (cp.fakeDecl && od.fakeDeclCatch) {
    if (chance(state, od.fakeDeclCatch)) {
      cp.fakeDecl = false;
      bump(cp, od.fakeDeclPenalty);
      cp.log.push({ kind: 'event', text: `申告書を読まれ、偽物だと見破られた。疑い +${od.fakeDeclPenalty}` });
    } else {
      cp.log.push({ kind: 'event', text: '申告書を読まれたが、何も言われなかった。' });
    }
  }
  afterChange(state);
  if (!cp.arrested) runNextStep(state);
}

function afterChange(state) {
  const cp = state.cp;
  const trunk = activeTrunk(state);
  if (!cp.escalated && cp.suspicion >= C().escalateAt) {
    cp.escalated = true;
    const extra = [];
    if (!(cp.side === 'enemy' && trunkDef(trunk).enemyNoDeepOnEscalate)) extra.push({ check: 'lookDeep' });
    if (cp.machines.xray) extra.push({ check: 'xray' });
    if (cp.machines.dog) extra.push({ check: 'dog' });
    cp.queue.push(...extra);
    cp.log.push({ kind: 'event', text: `疑いが${C().escalateAt}になった。最後に ${extra.map((e) => CONFIG.checks[e.check]).join('・') || '（追加なし）'} が加わる。` });
  }
  if (cp.suspicion >= C().arrestAt || cp.found >= C().arrestFinds) {
    cp.arrested = true;
    cp.awaitAction = false;
    cp.log.push({ kind: 'arrest', text: '拘束された。' });
  }
}

export function runNextStep(state) {
  const cp = state.cp;
  const entry = cp.queue.shift();
  const res = performCheck(state, entry);
  cp.log.push({ kind: 'step', check: entry.check, ...res });
  afterChange(state);
  if (!cp.arrested) cp.awaitAction = true;
}

// 上段の区画のうち、汚れ物がマスの半分以上を占める区画
function dirtyCovered(state, trunk, comp) {
  if (comp.layer !== 0) return false;
  const cells = compItems(state, trunk, comp).filter((i) => i.kind === 'dirty').reduce((a, i) => a + itemCells(i).length, 0);
  return cells * 2 >= comp.w * comp.h;
}

// 上段の区画が瓶詰めだけで埋まっているか
function jarFilled(state, trunk, comp) {
  if (comp.layer !== 0) return false;
  const items = compItems(state, trunk, comp);
  if (!items.length || items.some((i) => i.kind !== 'jar')) return false;
  return items.reduce((a, i) => a + itemCells(i).length, 0) === comp.w * comp.h;
}

function within(comp, cells) {
  return cells.every(([x, y]) => x >= comp.x && x < comp.x + comp.w && y >= comp.y && y < comp.y + comp.h);
}

// 隣の区画（同じ段で辺が接する、または真上・真下の段で重なる）
function adjacentComps(trunk, comp) {
  const out = [];
  for (const c of allComps(trunk)) {
    if (c.key === comp.key) continue;
    if (c.layer === comp.layer) {
      const touchX = (c.x + c.w === comp.x || comp.x + comp.w === c.x) && c.y < comp.y + comp.h && comp.y < c.y + c.h;
      const touchY = (c.y + c.h === comp.y || comp.y + comp.h === c.y) && c.x < comp.x + comp.w && comp.x < c.x + c.w;
      if (touchX || touchY) out.push(c);
    } else if (Math.abs(c.layer - comp.layer) === 1) {
      if (c.x < comp.x + comp.w && comp.x < c.x + c.w && c.y < comp.y + comp.h && comp.y < c.y + c.h) out.push(c);
    }
  }
  return out;
}

const spaceTrick = { pocket: 'pocket', cut: 'cut', hollow: 'hollow' };

export function performCheck(state, entry) {
  const cp = state.cp;
  const trunk = activeTrunk(state);
  const td = trunkDef(trunk);
  const od = CONFIG.officers[cp.officer];
  const declared = new Set(cp.declaredIds);
  const items = trunkItems(state, trunk.id);
  const targets = items.filter((i) => isTarget(state, i, cp.side, declared));
  const notes = [];
  let scope = '';
  let found = [];
  const caughtPlates = [];
  let delta = 0;
  const label = CONFIG.checks[entry.check] + (entry.includeFB ? '（偽の底まで）' : '');
  const lookTargets = targets.filter((t) => has(t, 'look'));
  // 偽物の流通のあと、祖国の目視でX線盤を見破る
  const plateCheck = (seen) => {
    if (cp.side !== 'home' || !state.fakePlates) return;
    for (const p of seen.filter((i) => i.kind === 'xplate')) if (chance(state, C().fakePlateCatch)) caughtPlates.push(p);
  };
  const hiddenSpaces = () => {
    for (const sp of ['pocket', 'cut', 'hollow']) markTrace(lookTargets.filter((i) => i.loc.space === sp), cp.officer, spaceTrick[sp]);
  };

  switch (entry.check) {
    case 'lookShallow': {
      const comps = compartmentsOf(trunk, 0).comps;
      const looked = [], skipped = [];
      const seen = [];
      for (const c of comps) {
        if (dirtyCovered(state, trunk, c)) {
          skipped.push(c);
          markTrace(lookTargets.filter((i) => i.loc.space === 'grid' && compOfItem(trunk, i)?.key === c.key), cp.officer, 'dirty');
          continue;
        }
        looked.push(c);
        seen.push(...compItems(state, trunk, c));
      }
      found = seen.filter((i) => lookTargets.includes(i));
      plateCheck(seen);
      hiddenSpaces();
      scope = `上段の${looked.map((c) => c.label).join('・') || '（なし）'}を開けた` + (skipped.length ? `（${skipped.map((c) => c.label).join('・')}は汚れ物で見なかった）` : '');
      break;
    }
    case 'lookDeep': {
      const skippedBy = [];
      for (const c of compartmentsOf(trunk, 0).comps) {
        if (jarFilled(state, trunk, c) && chance(state, C().jarSkipChance)) skippedBy.push(c);
      }
      const seen = [];
      for (const i of items.filter((x) => x.loc.space === 'grid')) {
        if (i.loc.layer > 0 && skippedBy.some((c) => within(c, itemCells(i)))) {
          if (lookTargets.includes(i)) markTrace([i], cp.officer, 'jar');
          continue;
        }
        seen.push(i);
      }
      const fbItems = items.filter((x) => x.loc.space === 'fb');
      if (entry.includeFB) seen.push(...fbItems);
      else {
        markTrace(fbItems.filter((i) => lookTargets.includes(i)), cp.officer, entry.lockSaved ? 'lock' : 'falseBottom');
      }
      found = seen.filter((i) => lookTargets.includes(i));
      plateCheck(seen);
      hiddenSpaces();
      scope = `上段を外し、${Array.from({ length: td.layers }, (_, l) => layerName(trunk, l)).join('・')}を見た`;
      if (skippedBy.length) scope += `（${skippedBy.map((c) => '上段' + c.label).join('・')}の瓶詰めの下は見なかった）`;
      if (entry.includeFB) scope += '。偽の底の下まで見た';
      break;
    }
    case 'xray': {
      scope = '真上から全段を重ねて見た';
      if (td.xrayOpaque) {
        delta += td.xraySuspicion;
        notes.push('ケースの中が映らない。');
        break;
      }
      const leadComps = allComps(trunk).filter((c) => trunk.procs[c.key] === 'lead');
      for (const i of targets.filter((t) => has(t, 'metal'))) {
        if (i.loc.space === 'grid') {
          const comp = compOfItem(trunk, i);
          if (trunk.procs[comp.key] === 'lead') { markTrace([i], cp.officer, 'lead'); continue; }
          if (!state.newXray && cellsCoveredByCans(state, trunk, i.loc.layer, itemCells(i))) {
            if (chance(state, C().camouflageDetect)) found.push(i);
            else notes.push('缶詰の影に紛れた。');
            continue;
          }
        }
        found.push(i);
      }
      for (const c of leadComps) {
        if (cellsCoveredByCans(state, trunk, c.layer, c.cells)) notes.push(`${compName(trunk, c)}の黒い影は缶詰に紛れた。`);
        else { delta += C().leadShadowSuspicion; notes.push(`${compName(trunk, c)}の形の黒い影が映った。`); }
      }
      break;
    }
    case 'scale': {
      const self = td.selfWeight;
      const actual = actualWeight(state, trunk);
      const decl = items.filter((i) => declared.has(i.id)).reduce((s, i) => s + itemDef(i).weight, 0) + self;
      const baseTol = od.scaleTol ?? C().defaultScaleTol;
      const tol = baseTol + (cp.fakeDecl ? CONFIG.fakeDecl.scaleTolBonus : 0);
      const diff = Math.abs(actual - decl);
      scope = 'トランクごと秤に載せた';
      if (diff > tol) {
        delta += C().scaleFailSuspicion;
        notes.push('申告と重さが合わない。');
        cp.queue.unshift({ check: 'lookDeep' });
      } else {
        notes.push('重さは申告どおり。');
        if (cp.fakeDecl && diff > baseTol) markTrace(items.filter((i) => !declared.has(i.id)), cp.officer, 'fakeDecl');
      }
      break;
    }
    case 'dog': {
      scope = '犬がトランクの周りを嗅いだ';
      const smellTargets = targets.filter((t) => has(t, 'smell'));
      const inWax = (i) => i.loc.space === 'grid' && trunk.procs[compOfItem(trunk, i).key] === 'wax';
      const canceled = new Set();
      for (const i of smellTargets.filter(inWax)) { canceled.add(i.id); markTrace([i], cp.officer, 'wax'); }
      for (const soap of items.filter((i) => i.kind === 'soap' && i.loc.space === 'grid')) {
        const comp = compOfItem(trunk, soap);
        let cap = td.soapPower || 1;
        for (const t of smellTargets) {
          if (cap <= 0) break;
          if (canceled.has(t.id) || t.loc.space !== 'grid' || compOfItem(trunk, t).key !== comp.key) continue;
          canceled.add(t.id);
          markTrace([t], cp.officer, 'soap');
          cap -= 1;
        }
      }
      found = smellTargets.filter((t) => !canceled.has(t.id));
      if (smellTargets.some((t) => canceled.has(t.id))) notes.push('犬は鼻を鳴らして通り過ぎた。');
      // 汚れ物（禁制でないもの）に反応すると疑い+1
      const dirty = items.filter((i) => i.kind === 'dirty' && !inWax(i) && !smellTargets.includes(i));
      if (dirty.length) { delta += C().dirtyDogSuspicion; notes.push('犬が汚れ物に吠えた。'); }
      break;
    }
    case 'tap': {
      scope = 'トランクを叩いて寸法を測った';
      if (td.tapImmune) { notes.push('布の鞄は叩いても音がしない。'); break; }
      let thud = false;
      for (const c of allComps(trunk).filter((x) => trunk.procs[x.key] === 'wax')) {
        const muffled = adjacentComps(trunk, c).some((a) => trunk.procs[a.key] === 'cotton');
        if (muffled) markTrace(compItems(state, trunk, c).filter((i) => targets.includes(i)), cp.officer, 'cotton');
        else thud = true;
      }
      if (thud) { delta += C().waxThudSuspicion; notes.push('鈍い音がした。'); }
      const fbs = falseBottoms(trunk);
      const fbItems = items.filter((i) => i.loc.space === 'fb');
      if (fbs.length > td.wall) {
        delta += C().falseBottomMismatchSuspicion;
        notes.push('外寸と内寸が食い違う。');
        const reach = !trunk.lock || chance(state, C().lockDeepReach);
        cp.queue.unshift({ check: 'lookDeep', includeFB: reach, lockSaved: !reach });
      } else {
        if (fbs.length) markTrace(fbItems.filter((i) => targets.includes(i)), cp.officer, 'falseBottom');
        if (!thud) notes.push('ふつうの音。');
      }
      break;
    }
  }

  const foundNames = [];
  for (const i of [...found, ...caughtPlates]) {
    if (!state.items.includes(i)) continue;
    const contraband = itemBanned(state, i, cp.side) || caughtPlates.includes(i);
    state.items = state.items.filter((x) => x.id !== i.id);
    state.declaration = state.declaration.filter((id) => id !== i.id);
    cp.confiscated.push(i.kind);
    delta += C().findSuspicion;
    if (contraband) cp.found += 1;
    foundNames.push(itemDef(i).name + (caughtPlates.includes(i) ? '（偽物と見破られた）' : contraband ? '' : '（未申告の材料）'));
  }
  bump(cp, delta);
  let text = `${label}：${scope}。`;
  text += foundNames.length ? `${foundNames.join('、')} が見つかり没収。` : '何も見つからない。';
  if (notes.length) text += ' ' + notes.join(' ');
  if (delta) text += ` 疑い ${delta > 0 ? '+' : ''}${delta}`;
  return { text, found: foundNames, delta };
}

// 窓口の手
export function availableActions(state) {
  const cp = state.cp;
  const od = CONFIG.officers[cp.officer];
  const acts = [{ id: 'none', label: '何もしない' }];
  const contraband = trunkItems(state, state.activeTrunk).filter((i) => itemBanned(state, i, cp.side));
  if (contraband.length) acts.push({ id: 'offer', label: '差し出す（禁制品1つを出す。疑い−1）', items: contraband });
  if (cp.side === 'enemy' && state.trust.family >= CONFIG.trust.familyDocsAt && !cp.usedDocs) acts.push({ id: 'docs', label: '書類（疑い−1）' });
  if (cp.side === 'home' && od.chat && !cp.usedChat) acts.push({ id: 'chat', label: '雑談（疑い−1）' });
  const b = od.bribe;
  if (b) {
    const cost = b.type === 'fixed' ? state.officers[cp.officer].bribeCost : b.cost;
    if (state.money >= cost) acts.push({ id: 'bribe', label: cost ? `賄賂（${cost}）` : '賄賂', cost });
  }
  return acts;
}

export function act(state, actionId, itemId) {
  const cp = state.cp;
  if (!cp.awaitAction) return { ok: false, msg: '今は手を打てない' };
  const od = CONFIG.officers[cp.officer];
  const acts = availableActions(state);
  const a = acts.find((x) => x.id === actionId);
  if (!a) return { ok: false, msg: 'その手は使えない' };
  let text = null;
  switch (actionId) {
    case 'none': break;
    case 'offer': {
      const item = a.items.find((i) => i.id === itemId) || a.items[0];
      state.items = state.items.filter((x) => x.id !== item.id);
      cp.confiscated.push(item.kind);
      bump(cp, -C().offerRelief);
      text = `${itemDef(item).name}を自分から差し出した。疑い −${C().offerRelief}`;
      break;
    }
    case 'docs':
      cp.usedDocs = true;
      bump(cp, -C().docsRelief);
      text = `家族の書類を見せた。疑い −${C().docsRelief}`;
      break;
    case 'chat':
      cp.usedChat = true;
      bump(cp, -C().chatRelief);
      text = `昔話をした。疑い −${C().chatRelief}`;
      break;
    case 'bribe': {
      const b = od.bribe;
      state.money -= a.cost;
      if (b.type === 'raise') {
        bump(cp, b.amount);
        text = `賄賂を差し出した。係官の顔色が変わった。疑い +${b.amount}`;
      } else if (b.type === 'fixed') {
        state.officers[cp.officer].bribeCost += b.costStep;
        bump(cp, -b.relief);
        text = `${a.cost}を握らせた。疑い −${b.relief}`;
      } else if (b.type === 'gamble') {
        const good = chance(state, b.chance);
        const d = good ? b.good : b.bad;
        bump(cp, d);
        text = `${a.cost}を握らせた。` + (good ? `受け取った。疑い ${d}` : `怒らせた。疑い +${d}`);
      }
      break;
    }
  }
  if (text) cp.log.push({ kind: 'action', text });
  cp.awaitAction = false;
  afterChange(state);
  if (!cp.arrested && cp.queue.length) runNextStep(state);
  return { ok: true };
}

export function readyToFinish(state) {
  const cp = state.cp;
  return cp.stage === 'window' && (cp.arrested || (!cp.awaitAction && cp.queue.length === 0));
}

export function finishCheckpoint(state) {
  const cp = state.cp;
  cp.stage = 'done';
  const od = CONFIG.officers[cp.officer];
  if (cp.arrested) cp.outcome = 'arrest';
  else cp.outcome = cp.confiscated.length ? 'partial' : 'clean';
  if (!cp.arrested && cp.suspicion >= C().markedAt) {
    state.officers[cp.officer].marked = true;
    cp.marked = true;
  }
  for (const r of state.requests) r.days -= 1;
  state.daysThisRound += 1;
  const trunk = activeTrunk(state);
  cp.afterLines = [];
  if (cp.arrested) {
    state.items = state.items.filter((i) => !(i.loc.t === 'trunk' && i.loc.trunk === trunk.id));
    state.trunks = state.trunks.filter((t) => t.id !== trunk.id);
    state.activeTrunk = null;
    state.declaration = [];
    state.exposure += 1;
    state.stats.arrests += 1;
    state.skipNext = true;
  } else {
    // 割れ物：検問ごとに瓶詰めが割れる
    const jars = trunkItems(state, trunk.id).filter((i) => i.kind === 'jar');
    const broken = jars.filter(() => chance(state, C().jarBreakChance));
    if (broken.length) {
      state.items = state.items.filter((i) => !broken.includes(i));
      state.declaration = state.declaration.filter((id) => !broken.some((b) => b.id === id));
      cp.afterLines.push(`瓶詰めが${broken.length}個割れた。`);
    }
  }
  cp.summary = {
    officer: od.name,
    outcome: cp.outcome,
    marked: !!cp.marked,
    confiscated: cp.confiscated.map((k) => CONFIG.items[k].name),
    suspicion: cp.suspicion,
  };
}
