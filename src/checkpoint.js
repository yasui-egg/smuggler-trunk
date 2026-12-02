// 検問（仕様4章）。画面には依存しない。
import { CONFIG } from './config.js';
import { rand, chance, pick, pickWeighted } from './rng.js';
import { itemDef, trunkDef, trunkItems, neighbors, inTopRow, inDoubleBottom } from './grid.js';
import { isBanned, rollMachines } from './rules.js';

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

// 係官の、その検査の重みを+1する（上限まで）。市場に品が出回ったと分かったときに game.js から呼ぶ。
export function raiseAlert(state, officerId, check) {
  const o = CONFIG.officers[officerId];
  const st = state.officers[officerId];
  const base = o.side === 'home' && check === 'dog' ? C().homeDogWeight : o.weights[check] ?? 0;
  const cur = st.alert[check] || 0;
  if (base + cur < C().alertCap) st.alert[check] = cur + 1;
}

// 細工で検査をかわした品に、どの係官のどの検査をかわしたかを残す。その場では警戒は上がらない。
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

// 当番・検査機・手順・前の列を引く（見送りでも引き直す）
function rollDay(state) {
  const cp = state.cp;
  const officers = Object.keys(CONFIG.officers).filter((id) => CONFIG.officers[id].side === cp.side);
  cp.officer = pick(state, officers);
  cp.machines = rollMachines(state, cp.side);
  const weights = officerWeights(state, cp.officer, cp.machines, cp.side);
  cp.procedure = [];
  for (let i = 0; i < C().steps; i++) cp.procedure.push(pickWeighted(state, weights));
  const idx = Math.floor(rand(state) * C().steps); // 仮置き：前の列で分かる段の位置はランダム
  cp.preview = { index: idx, check: cp.procedure[idx] };
}

export function enterCheckpoint(state, side) {
  const trunk = activeTrunk(state);
  if (trunk.lastUsed[side] === state.round - 1) trunk.fam[side] += 1;
  trunk.lastUsed[side] = state.round;
  state.cp = {
    side, waits: 0, movesLeft: C().repackMoves, stage: 'observe',
    log: [], suspicion: 0, found: 0, confiscated: [], queue: [], escalated: false,
    usedDocs: false, usedChat: false, awaitAction: false, arrested: false, outcome: null,
  };
  rollDay(state);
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
  return { ok: true };
}

function isTarget(state, item, side, declared) {
  if (isBanned(state, item.kind, side)) return true;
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
  trunk.fakeDecl = false; // 使い切り
  cp.queue = cp.procedure.map((check) => ({ check }));
  const od = CONFIG.officers[cp.officer];
  cp.log.push({ kind: 'start', text: `${od.name}の窓口に立った。疑い ${cp.suspicion}` + (cp.startSources.length ? `（${cp.startSources.join('・')}）` : '') });
  if (cp.fakeDecl && od.fakeDeclCatch) {
    if (chance(state, od.fakeDeclCatch)) {
      cp.fakeDecl = false;
      bump(cp, od.fakeDeclPenalty);
      cp.log.push({ kind: 'event', text: `申告書を読まれ、偽物だと見破られた。疑い +${od.fakeDeclPenalty}`, delta: od.fakeDeclPenalty });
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

export function performCheck(state, entry) {
  const cp = state.cp;
  const trunk = activeTrunk(state);
  const td = trunkDef(trunk);
  const od = CONFIG.officers[cp.officer];
  const declared = new Set(cp.declaredIds);
  const items = trunkItems(state, trunk.id);
  const targets = items.filter((i) => isTarget(state, i, cp.side, declared));
  const notes = [];
  let found = [];
  let delta = 0;
  const label = CONFIG.checks[entry.check] + (entry.includeDB ? '（二重底の中まで）' : '');

  switch (entry.check) {
    case 'lookShallow':
      found = targets.filter((i) => has(i, 'look') && inTopRow(i) && !inDoubleBottom(state, i));
      break;
    case 'lookDeep':
      found = targets.filter((i) => has(i, 'look') && (entry.includeDB || !inDoubleBottom(state, i)));
      break;
    case 'xray': {
      if (td.xrayOpaque) {
        delta += td.xraySuspicion;
        notes.push('ケースの中が映らない。');
        break;
      }
      const evaded = [];
      for (const i of targets.filter((t) => has(t, 'metal'))) {
        if (i.leaded) { evaded.push(i); continue; }
        const cans = neighbors(state, i).filter((n) => n.kind === 'cans').length;
        if (!state.newXray && cans >= C().camouflageCans) {
          if (chance(state, C().camouflageDetect)) found.push(i);
          else notes.push('缶詰の影に紛れた。');
        } else found.push(i);
      }
      if (items.some((i) => i.leaded)) {
        delta += C().leadBlobSuspicion;
        notes.push('黒い塊が映った。');
      }
      markTrace(evaded, cp.officer, 'leadFoil');
      break;
    }
    case 'scale': {
      const self = td.selfWeight;
      const actual = items.reduce((s, i) => s + itemDef(i).weight, 0) + self;
      const decl = items.filter((i) => declared.has(i.id)).reduce((s, i) => s + itemDef(i).weight, 0) + self;
      const baseTol = od.scaleTol ?? C().defaultScaleTol;
      const tol = baseTol + (cp.fakeDecl ? CONFIG.crafts.fakeDecl.scaleTolBonus : 0);
      const diff = Math.abs(actual - decl);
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
      const smellTargets = targets.filter((t) => has(t, 'smell'));
      const canceled = new Set();
      for (const d of items.filter((i) => i.kind === 'deodorizer')) {
        for (const n of neighbors(state, d)) if (has(n, 'smell')) canceled.add(n.id);
      }
      const bySoap = new Set();
      for (const s of items.filter((i) => i.kind === 'soap')) {
        let cap = td.soapPower || 1;
        for (const n of neighbors(state, s)) {
          if (cap <= 0) break;
          if (smellTargets.some((t) => t.id === n.id) && !canceled.has(n.id)) {
            canceled.add(n.id);
            bySoap.add(n.id);
            cap -= 1;
          }
        }
      }
      found = smellTargets.filter((t) => !canceled.has(t.id));
      const hid = smellTargets.some((t) => canceled.has(t.id));
      if (hid) {
        notes.push('犬は鼻を鳴らして通り過ぎた。');
        const hidden = smellTargets.filter((t) => canceled.has(t.id));
        markTrace(hidden.filter((t) => bySoap.has(t.id)), cp.officer, 'soap');
        markTrace(hidden.filter((t) => !bySoap.has(t.id)), cp.officer, 'deodorizer');
      }
      break;
    }
    case 'tap': {
      if (td.tapImmune) { notes.push('布の鞄は叩いても音がしない。'); break; }
      if (trunk.mods.includes('doubleBottom')) {
        if (trunk.mods.includes('silencer')) {
          notes.push('鈍い音。何も分からなかった。');
          markTrace(items.filter((i) => inDoubleBottom(state, i)), cp.officer, 'silencer');
        } else {
          delta += C().tapHollowSuspicion;
          notes.push('底が空洞の音を立てた。');
          cp.queue.unshift({ check: 'lookDeep', includeDB: true });
        }
      } else notes.push('ふつうの音。');
      break;
    }
  }

  const foundNames = [];
  for (const i of found) {
    const contraband = isBanned(state, i.kind, cp.side);
    state.items = state.items.filter((x) => x.id !== i.id);
    state.declaration = state.declaration.filter((id) => id !== i.id);
    cp.confiscated.push(i.kind);
    delta += C().findSuspicion;
    if (contraband) cp.found += 1;
    foundNames.push(itemDef(i).name + (contraband ? '' : '（未申告の材料）'));
  }
  bump(cp, delta);
  let text = `${label}：`;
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
  const contraband = trunkItems(state, state.activeTrunk).filter((i) => isBanned(state, i.kind, cp.side));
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
  if (cp.arrested) return { ok: true };
  if (cp.queue.length) runNextStep(state);
  return { ok: true };
}

// 最後の段の後の手を打ち終えたら、または拘束されたら終わり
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
  if (cp.arrested) {
    state.items = state.items.filter((i) => !(i.loc.t === 'trunk' && i.loc.trunk === trunk.id));
    state.trunks = state.trunks.filter((t) => t.id !== trunk.id);
    state.activeTrunk = null;
    state.declaration = [];
    state.exposure += 1;
    state.stats.arrests += 1;
    state.skipNext = true;
  } else {
    // 匂い消しは検問3回で消える
    for (const i of trunkItems(state, trunk.id)) {
      if (i.kind === 'deodorizer') i.uses -= 1;
    }
    state.items = state.items.filter((i) => !(i.kind === 'deodorizer' && i.uses <= 0));
  }
  cp.summary = {
    officer: od.name,
    outcome: cp.outcome,
    marked: !!cp.marked,
    confiscated: cp.confiscated.map((k) => CONFIG.items[k].name),
    suspicion: cp.suspicion,
  };
}
