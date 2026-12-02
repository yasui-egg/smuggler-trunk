// 画面。状態を丸ごと描き直す。画面は「準備」「検問所」「リザルト」の3種類。
import { CONFIG } from './config.js';
import * as G from './game.js';
import { itemDef, trunkDef, trunkItems, itemSize, canPlace } from './grid.js';
import { isBanned, bannedList, other, isResale } from './rules.js';
import { applyIconColors, itemFace, miniIcon, trunkIcon } from './icons.js';

const CP = G.CP;
let S = null;          // ゲームの状態
let onNewGame = null;  // シードを受け取って新しい季を始める
const ui = { selected: null, drag: null };

export function mount(state, newGameFn) {
  S = state;
  onNewGame = newGameFn;
  ui.selected = null;
  applyIconColors();
  render();
}

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cell = () => parseInt(getComputedStyle(document.documentElement).getPropertyValue('--cell')) || 44;
const nm = (kind) => CONFIG.items[kind].name;

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), 2200);
}

function run(result) {
  if (result && !result.ok && result.msg) toast(result.msg);
  render();
  return result;
}

function screenKind() {
  if (S.phase === 'checkpoint') return 'checkpoint';
  if (G.isPrep(S)) return 'prep';
  return 'result';
}

// ---------- 全体 ----------
export function render() {
  const app = document.getElementById('app');
  app.innerHTML = `<div class="layout">
    <div class="top">${topBar()}</div>
    <div class="left">${leftPane()}</div>
    <div class="center">${centerPane()}</div>
    <div class="right">${rightPane()}</div>
    <div class="bottom">${bottomPane()}</div>
  </div>`;
}

function topBar() {
  const r = Math.min(S.round, S.roundLimit);
  return `<span>往復 <b>${r}</b>/${S.roundLimit}</span>
    <span>所持金 <b>${S.money}</b></span>
    <span>家庭の信頼 <b>${S.trust.family}</b></span>
    <span>組織の信頼 <b>${S.trust.org}</b></span>
    <span>正体露見度 <b>${S.exposure}</b>/${CONFIG.season.exposureLimit}</span>
    <span>緊張度 <b>${S.tension}</b></span>
    <span class="seed">シード <input id="seed" value="${esc(S.seed)}"><button data-act="newgame" class="small">この種で新しい季</button></span>`;
}

function sceneName() {
  switch (S.phase) {
    case 'prepHome': return '準備：祖国の隠れ家';
    case 'prepEnemy': return '準備：敵国の市場（家の近く）';
    case 'checkpoint': return `検問所：${CONFIG.sides[S.cp.side].entering}`;
    case 'resultEnemy': return 'リザルト：敵国の家';
    case 'resultHome': return 'リザルト：祖国の隠れ家';
    case 'resultSkip': return 'リザルト：動けない往復';
    case 'end': return '季の終わり';
  }
  return '';
}

// ---------- 左：新聞・公示 ----------
function leftPane() {
  let h = `<div class="panel"><h2>新聞</h2>
    <div>緊張度 <b>${S.tension}</b>（0〜5）</div>
    <h3>祖国に入るときの禁止品目</h3><div>${bannedList(S, 'home').map(nm).join('、') || 'なし'}</div>
    <h3>記事</h3>${S.news.slice(-6).reverse().map((n) => `<div class="req">第${n.round}往復　${esc(n.text)}</div>`).join('')}`;
  if (S.shortage && S.shortage.round === S.round) h += `<div class="req">今の往復：${nm(S.shortage.kind)}の売値1.5倍</div>`;
  if (S.defectionRound === S.round) h += `<div class="req bad">今の往復：亡命事件の余波で検問の疑いが1から</div>`;
  h += `</div>`;
  if (S.phase === 'checkpoint' && S.cp.side === 'enemy') {
    const m = S.cp.machines;
    h += `<div class="panel"><h2>公示</h2>
      <h3>禁止品目</h3><div>${bannedList(S, 'enemy').map(nm).join('、') || 'なし'}</div>
      <h3>動いている検査機</h3><div>${Object.keys(m).filter((k) => m[k]).map((k) => CONFIG.checks[k]).join('、')}</div></div>`;
  }
  h += `<div class="panel"><h2>${sceneName()}</h2><div class="scene">${sceneLine()}</div></div>`;
  return h;
}

function sceneLine() {
  switch (S.phase) {
    case 'prepHome': return '新聞を読み、市場で売り買いし、作業台で細工を作る。トランクを選んで詰め、申告書を書いて出発する。';
    case 'prepEnemy': return '敵国の市場で売り買いする。ここに棚はない。持ち帰らない品は売るか捨てる。';
    case 'checkpoint': return S.cp.stage === 'observe' ? '様子を見て、3手まで詰め直し、越えるか見送るかを決める。' : '窓口。一段ずつ調べられる。各段の後に手を1つ打てる。';
    case 'resultEnemy': return '敵国の家。食卓に湯気が立っている。';
    case 'resultHome': return '祖国の隠れ家。机の上に新しい指令書。';
    case 'resultSkip': return '留置場の窓から、季節が過ぎるのを見ていた。';
    case 'end': return '季が終わった。';
  }
  return '';
}

// ---------- 中央：トランク ----------
function centerPane() {
  const t = G.activeTrunk(S);
  let h = '';
  if (screenKind() === 'prep') h += trunkChooser();
  if (!t) {
    h += `<div class="panel">トランクがない。</div>`;
  } else {
    const td = trunkDef(t);
    const mods = t.mods.map((m) => CONFIG.crafts[m].name);
    h += `<div class="trunk-wrap"><div>${trunkIcon(t.kind, t.mods)} <b>${td.name}</b>　${td.w}×${td.h}　自重${td.selfWeight}　改造枠${t.mods.length}/${td.modSlots}${mods.length ? '（' + mods.join('・') + '）' : ''}${t.fakeDecl ? '　<b>偽の申告書を添付</b>' : ''}</div>
      <div class="mute" style="font-size:12px">${td.note}　見覚え 敵${t.fam.enemy}/祖${t.fam.home}</div>
      ${gridHtml(t)}</div>`;
  }
  if (screenKind() === 'prep') {
    const hand = G.handItems(S);
    h += `<div class="panel desk"><h2>机の上 <span class="mute" style="font-size:12px">（買った品・出した品。ドラッグでトランクへ。R か右クリックで回す）</span></h2>
      <div class="list" data-drop="hand">${hand.map(chip).join('') || '<span class="mute">なし</span>'}</div></div>`;
  }
  if (S.phase === 'checkpoint' && S.cp.stage === 'observe') {
    h += `<div class="mute">詰め直し：残り <b>${S.cp.movesLeft}</b> 手（ドラッグで動かす。R か右クリックで回す）</div>`;
  }
  return h;
}

function trunkChooser() {
  const list = G.selectableTrunks(S);
  if (list.length <= 1 && G.activeTrunk(S)) return '';
  return `<div>使うトランク：${list.map((t) => `<button data-act="trunk" data-id="${t.id}" class="trunk-btn ${t.id === S.activeTrunk ? 'primary' : ''}">${trunkIcon(t.kind, t.mods)} ${trunkDef(t).name}</button>`).join(' ')}
    <span class="mute" style="font-size:12px">（替えると中身は机の上に出る）</span></div>`;
}

function gridHtml(t) {
  const td = trunkDef(t);
  const c = cell();
  let h = `<div class="grid" id="grid" data-trunk="${t.id}" style="width:${td.w * c + 6}px;height:${td.h * c + 6}px;margin-left:46px">`;
  for (let y = 0; y < td.h; y++) {
    const label = y === 0 ? '上段' : y === td.h - 1 ? '底' : '';
    if (label) h += `<div class="rowlabel" style="top:${y * c + 12}px">${label}</div>`;
  }
  if (t.mods.includes('doubleBottom')) h += `<div class="db" style="top:${(td.h - 1) * c}px;height:${c}px"></div>`;
  for (const i of trunkItems(S, t.id)) {
    const { w, h: hh } = itemSize(i);
    h += `<div class="item ${itemClasses(i)}" data-item="${i.id}" style="left:${i.loc.x * c}px;top:${i.loc.y * c}px;width:${w * c}px;height:${hh * c}px">${itemLabel(i)}</div>`;
  }
  return h + '</div>';
}

function itemClasses(i) {
  const d = itemDef(i);
  let cls = d.cat;
  const dest = G.destination(S);
  if (isBanned(S, i.kind, dest)) cls += ' banned';
  if (ui.selected === i.id) cls += ' selected';
  return cls;
}

function badgesHtml(i) {
  const badges = [];
  if (i.leaded) badges.push('<span class="lead">鉛</span>');
  if (S.declaration.includes(i.id)) badges.push('<span class="decl-mark">申</span>');
  if (i.uses !== undefined) badges.push(`残${i.uses}`);
  return badges.length ? `<span class="badges">${badges.join(' ')}</span>` : '';
}

// トランクの中の品：形どおりの四角に、アイコン（画像か略字）・性質の印・重さ
function itemLabel(i) {
  return itemFace(i.kind) + badgesHtml(i);
}

// 机の上・棚の品：1マスのアイコンと名前
function chip(i) {
  const d = itemDef(i);
  return `<span class="chip ${itemClasses(i)}" data-item="${i.id}" title="${esc(d.name)} ${d.w}×${d.h}">${miniIcon(i.kind)}<span class="chip-name">${esc(d.name)}<span class="mute"> ${d.w}×${d.h}</span></span>${badgesHtml(i)}</span>`;
}

// ---------- 右：場面ごと ----------
function rightPane() {
  const k = screenKind();
  if (k === 'prep') return prepRight();
  if (k === 'checkpoint') return checkpointRight();
  return resultRight();
}

function selectedPanel() {
  const i = S.items.find((x) => x.id === ui.selected);
  if (!i) return `<div class="panel"><h2>選んだ品</h2><div class="mute">品をクリックすると、ここで売る・捨てる・包むができる。</div></div>`;
  const d = itemDef(i);
  const si = G.sellInfo(S, i);
  const btn = [];
  if (i.loc.t !== 'trunk') btn.push(`<button data-act="pack" data-id="${i.id}">トランクへ</button>`);
  if (i.loc.t === 'trunk') btn.push(`<button data-act="rotate" data-id="${i.id}">回す</button>`);
  if (i.loc.t !== 'hand') btn.push(`<button data-act="tohand" data-id="${i.id}">机へ</button>`);
  for (const st of G.storagesHere(S)) if (!(i.loc.t === 'storage' && i.loc.id === st.id)) btn.push(`<button data-act="tostore" data-id="${i.id}" data-store="${st.id}">${st.name}へ</button>`);
  if (si) btn.push(`<button data-act="sell" data-id="${i.id}">売る（${si.net}${si.net !== si.gross ? `／分け前前${si.gross}` : ''}）</button>`);
  if (S.crafts.leadFoil > 0 && !i.leaded) btn.push(`<button data-act="foil" data-id="${i.id}">鉛箔で包む</button>`);
  btn.push(`<button data-act="discard" data-id="${i.id}">捨てる</button>`);
  const dest = G.destination(S);
  return `<div class="panel"><h2>選んだ品：${miniIcon(i.kind, 'inline')} ${esc(d.name)}</h2>
    <div class="req">${CONFIG.catNames[d.cat]}　${d.w}×${d.h}　性質：${d.props.map((p) => CONFIG.propNames[p]).join('・') || 'なし'}　重さ${d.weight}${i.valueMult < 1 ? `　値下がり×${i.valueMult.toFixed(2)}` : ''}</div>
    <div class="req">${CONFIG.sides[dest].entering}とき：${isBanned(S, i.kind, dest) ? '<b class="bad">禁制</b>' : '禁制ではない'}</div>
    <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px">${btn.join('')}</div></div>`;
}

function requestsPanel() {
  const rows = S.requests.map((r) => {
    const who = r.type === 'family' ? '家庭の頼み' : '組織のノルマ';
    const where = r.type === 'family' ? '敵国の家へ' : '隠れ家へ';
    return `<div class="req">${who}：${miniIcon(r.kind, 'inline')} <b>${nm(r.kind)}</b>を${where}　残り${r.days}日</div>`;
  });
  return `<div class="panel"><h2>頼み・ノルマ</h2>${rows.join('') || '<div class="mute">なし</div>'}
    <div class="mute" style="font-size:11px">トランクに入っていれば着いたとき自動で渡す。1往復 = 2日、見送り1回 = 1日。</div></div>`;
}

function prepRight() {
  const side = G.currentSide(S);
  let h = selectedPanel() + requestsPanel();
  // 市場
  const goods = G.marketList(S);
  h += `<div class="panel"><h2>${side === 'home' ? '祖国の市場' : '敵国の市場'}</h2><table class="market">
    ${goods.map((g) => {
      const d = CONFIG.items[g.kind];
      return `<tr><td>${miniIcon(g.kind, 'inline' + (isBanned(S, g.kind, G.destination(S)) ? ' banned' : ''))}</td><td>${d.name}</td><td class="mute">${CONFIG.catNames[d.cat]}</td><td class="mute">${d.w}×${d.h} ${d.props.map((p) => CONFIG.propNames[p]).join('')} 重${d.weight}</td><td class="num">${g.price}</td><td><button class="small" data-act="buy" data-kind="${g.kind}" ${S.money < g.price ? 'disabled' : ''}>買う</button></td></tr>`;
    }).join('')}</table>
    <div class="mute" style="font-size:11px">売れるのは${side === 'home' ? '敵国' : '祖国'}の品。行き先で禁制なら満額、禁制でなければ6割。${side === 'home' ? '祖国で売ると組織が分け前を取る。' : ''}表向きの品と材料は買値の${Math.round(CONFIG.resaleMult * 10)}割で売り戻せる。</div>
    ${sellAllHtml()}</div>`;
  // 棚
  for (const st of G.storagesHere(S)) {
    const items = G.storageItems(S, st.id);
    h += `<div class="panel"><h2>${st.name}（${items.length}/${st.capacity}）</h2><div class="list" data-drop="storage:${st.id}">${items.map(chip).join('') || '<span class="mute">空</span>'}</div></div>`;
  }
  if (side === 'home') h += workbenchHtml();
  if (S.phase === 'prepEnemy') h += fleaHtml();
  // 出発
  const chk = G.departCheck(S);
  const dest = G.destination(S);
  h += `<div class="panel"><h2>出発</h2>
    ${!chk.ok ? `<div class="bad">${esc(chk.msg)}</div>` : ''}
    ${chk.ok && chk.discard ? `<div class="bad">机の上の品${chk.discard}個は捨てていくことになる。</div>` : ''}
    ${chk.ok && chk.store ? `<div class="mute">机の上の品${chk.store}個は棚に入れていく。</div>` : ''}
    <button class="primary" data-act="depart" ${chk.ok ? '' : 'disabled'}>${CONFIG.sides[dest].entering}検問へ</button></div>`;
  return h;
}

function sellAllHtml() {
  const sellable = S.items.filter((i) => (i.loc.t !== 'trunk' || i.loc.trunk === S.activeTrunk) && G.sellInfo(S, i));
  if (!sellable.length) return '';
  const row = (i) => {
    const si = G.sellInfo(S, i);
    return `<div class="req">${miniIcon(i.kind, 'inline')} ${nm(i.kind)}（${i.loc.t === 'trunk' ? 'トランク' : i.loc.t === 'hand' ? '机' : '棚'}）<button class="small" data-act="sell" data-id="${i.id}">売る ${si.net}</button></div>`;
  };
  const goods = sellable.filter((i) => !isResale(i.kind));
  const resale = sellable.filter((i) => isResale(i.kind));
  return (goods.length ? `<h3>手元で売れる品</h3>${goods.map(row).join('')}` : '') +
    (resale.length ? `<h3>売り戻し（買値の${Math.round(CONFIG.resaleMult * 10)}割）</h3>${resale.map(row).join('')}` : '');
}

function workbenchHtml() {
  const t = G.activeTrunk(S);
  const rows = Object.entries(CONFIG.crafts).map(([k, c]) => {
    const r = G.canCraft(S, k);
    const needs = Object.entries(c.needs).map(([m, n]) => `${nm(m)}${n}`).join('＋');
    return `<tr><td>${c.name}</td><td class="mute">${needs}</td><td><button class="small" data-act="craft" data-kind="${k}" ${r.ok ? '' : `disabled title="${esc(r.msg)}"`}>作る</button></td></tr><tr><td colspan="3" class="mute" style="font-size:11px">${c.note}${c.requiresOrgTrust ? `（組織の信頼${c.requiresOrgTrust}以上）` : ''}</td></tr>`;
  });
  const st = S.crafts;
  const modBtns = ['doubleBottom', 'silencer'].map((m) => {
    const on = t && t.mods.includes(m);
    return on ? `<button class="small" data-act="unmod" data-kind="${m}">${CONFIG.crafts[m].name}を外す</button>`
      : `<button class="small" data-act="mod" data-kind="${m}" ${st[m] > 0 ? '' : 'disabled'}>${CONFIG.crafts[m].name}を付ける</button>`;
  }).join(' ');
  return `<div class="panel"><h2>作業台</h2><table class="market">${rows.join('')}</table>
    <h3>手持ちの細工</h3><div class="req">鉛箔 ${st.leadFoil}　偽の申告書 ${st.fakeDecl}　二重底 ${st.doubleBottom}　消音材 ${st.silencer}</div>
    <div style="margin-top:4px">${modBtns}</div>
    <div class="mute" style="font-size:11px">鉛箔は品を選んで「鉛箔で包む」。偽の申告書は下の申告書に添える。</div></div>`;
}

function fleaHtml() {
  const f = S.flea;
  let body;
  if (!f.offer) body = '<div class="mute">今日は出物がない。</div>';
  else {
    const td = CONFIG.trunks[f.offer];
    body = `<div>${trunkIcon(f.offer)} <b>${td.name}</b>　${td.w}×${td.h}　自重${td.selfWeight}　改造枠${td.modSlots}　<b>${td.price}</b></div><div class="mute" style="font-size:11px">${td.note}</div>
      ${f.bought ? '<div>買った。上の「使うトランク」で替えられる。使わない方は隠れ家へ送られる（次の往復から使える）。</div>'
        : `<button data-act="buytrunk" ${S.money < td.price || S.trunks.length >= CONFIG.maxTrunks ? 'disabled' : ''}>買う</button>`}`;
  }
  return `<div class="panel"><h2>蚤の市</h2>${body}<div class="mute" style="font-size:11px">トランクは全部で${CONFIG.maxTrunks}つまで（今${S.trunks.length}）</div></div>`;
}

function meter(n) {
  const max = CONFIG.checkpoint.arrestAt;
  let h = '<div class="meter">';
  for (let k = 1; k <= max; k++) h += `<span class="${n >= k ? 'on' : ''} ${k === max ? 'max' : ''}">${k === max ? '拘束' : k === CONFIG.checkpoint.escalateAt ? '追加' : k}</span>`;
  return h + '</div>';
}

function checkpointRight() {
  const cp = S.cp;
  const od = CONFIG.officers[cp.officer];
  let h = `<div class="panel"><h2>当番：${od.name}</h2><div class="mute">${od.note || ''}</div></div>`;
  if (cp.stage === 'observe') {
    const src = CP.startSuspicionSources(S, cp.side, cp.officer, G.activeTrunk(S));
    const n = CP.startSuspicion(src);
    h += `<div class="panel"><h2>前の列</h2><div>${cp.preview.index + 1}段目に <b>${CONFIG.checks[cp.preview.check]}</b> を受けていた。</div>
      <div class="mute" style="font-size:12px">手順は3段。残り2段は分からない。</div></div>
      <div class="panel"><h2>疑い</h2>${meter(n)}<div class="req">${n ? '始まりから ' + n + '（' + src.join('・') + '）' : '0から始まる'}</div></div>
      <div class="panel"><h2>越えるか見送るか</h2>
        <div class="actions"><button class="primary" data-act="cross">越える</button>
        <button data-act="wait" ${CP.canWait(S) ? '' : 'disabled'}>見送る（一日待つ。残り${CONFIG.checkpoint.maxWaits - cp.waits}回）</button></div>
        <div class="mute" style="font-size:11px">見送ると当番と手順が引き直される。トランクの品の売値が1割下がり、頼みとノルマの期限が1日進む。</div></div>`;
    return h;
  }
  const steps = cp.log.filter((l) => l.kind === 'step').length;
  h += `<div class="panel"><h2>窓口</h2>${meter(cp.suspicion)}<div class="req">疑い ${cp.suspicion}　調べた段 ${steps}　残り ${cp.queue.length}段　見つかった禁制品 ${cp.found}</div>
    <div class="log">${cp.log.map(logLine).join('')}</div>`;
  if (CP.readyToFinish(S)) {
    h += `<div class="actions"><button class="primary" data-act="finish">${cp.arrested ? '連行される' : '窓口を離れる'}</button></div>`;
  } else if (cp.awaitAction) {
    const acts = CP.availableActions(S);
    h += `<h3>窓口の手${cp.queue.length ? '（このあと次の段へ）' : '（最後の段）'}</h3><div class="actions">`;
    for (const a of acts) {
      if (a.id === 'offer') {
        h += `<div>差し出す：${a.items.map((i) => `<button class="small" data-act="cpact" data-a="offer" data-id="${i.id}">${nm(i.kind)}</button>`).join(' ')} <span class="mute" style="font-size:11px">疑い−1</span></div>`;
      } else h += `<button data-act="cpact" data-a="${a.id}">${esc(a.label)}</button>`;
    }
    h += '</div>';
  }
  return h + '</div>';
}

function logLine(l) {
  if (l.kind === 'step') return `<div class="step">${esc(l.text)}</div>`;
  return `<div class="${l.kind}">${esc(l.text)}</div>`;
}

function resultRight() {
  const r = S.result || { lines: [] };
  let h = '';
  if (r.cp) {
    const o = { clean: '素通り', partial: '一部没収', arrest: '拘束' }[r.cp.outcome];
    h += `<div class="panel"><h2>${CONFIG.sides[r.side].entering}検問の結果</h2>
      <div class="big ${r.cp.outcome === 'arrest' ? 'bad' : ''}">${o}${r.cp.marked ? '（目をつけられた）' : ''}</div>
      <div class="req">係官：${r.cp.officer}　最後の疑い ${r.cp.suspicion}</div>
      ${r.cp.confiscated.length ? `<div class="req">没収：${r.cp.confiscated.join('、')}</div>` : ''}
      ${r.cp.marked ? '<div class="req">この係官の次の検問では、疑いが1から始まる。</div>' : ''}
      <h3>窓口の記録</h3><div class="log">${(r.log || []).map(logLine).join('')}</div></div>`;
  }
  if (r.lines.length) h += `<div class="panel"><h2>${S.phase === 'resultEnemy' ? '家で' : '精算'}</h2>${r.lines.map((l) => `<div class="req">${esc(l)}</div>`).join('')}</div>`;
  if (S.end && (S.phase === 'end' || S.phase === 'resultHome' || S.phase === 'resultSkip')) {
    h += endPanel();
    return h;
  }
  h += requestsPanel();
  let btn;
  if (S.phase === 'resultEnemy') btn = S.cp.arrested ? '送還される' : '敵国の市場へ';
  else btn = S.skipNext ? '次の往復へ（動けない）' : '次の往復へ';
  h += `<div class="panel"><button class="primary" data-act="${S.phase === 'resultEnemy' ? 'fromenemy' : 'next'}">${btn}</button></div>`;
  return h;
}

function endPanel() {
  const e = S.end;
  return `<div class="panel"><h2>季の終わり</h2>
    <div class="big">${esc(e.ending)}</div>
    ${e.reason ? `<div class="req">第${e.round}往復で途中で終わった。</div>` : `<div class="req">${S.roundLimit}往復を終えた。</div>`}
    <div class="req">家庭の信頼 ${S.trust.family}　組織の信頼 ${S.trust.org}</div>
    <div class="req">所持金 ${S.money}　運んだ品 ${S.stats.carried}個　拘束 ${S.stats.arrests}回</div>
    <div style="margin-top:6px"><button class="primary" data-act="newgame">同じ種でもう一季</button> <button data-act="newrandom">別の種で新しい季</button></div></div>`;
}

// ---------- 下：申告書 ----------
function bottomPane() {
  const t = G.activeTrunk(S);
  if (!t) return '';
  const sum = G.declarationSummary(S);
  const dest = G.destination(S);
  const editable = screenKind() === 'prep';
  const items = trunkItems(S, t.id);
  let h = `<div class="panel"><h2>申告書（${CONFIG.sides[dest].entering}）${editable ? '' : ' <span class="mute" style="font-size:12px">書き直せない</span>'}</h2><div class="decl">`;
  if (editable) {
    for (const i of items) {
      const can = G.canDeclare(S, i);
      const on = S.declaration.includes(i.id);
      h += `<label class="${can ? '' : 'mute'}"><input type="checkbox" data-act="declare" data-id="${i.id}" ${on ? 'checked' : ''} ${can ? '' : 'disabled'}> ${nm(i.kind)}(${itemDef(i).weight})${can ? '' : '・禁制'}</label>`;
    }
    if (items.length) h += `<button class="small" data-act="declareall">禁制でない品をすべて書く</button>`;
    if (S.crafts.fakeDecl > 0 || t.fakeDecl) h += `<label><input type="checkbox" data-act="fakedecl" ${t.fakeDecl ? 'checked' : ''}> 偽の申告書を添える（残り${S.crafts.fakeDecl}）</label>`;
  } else {
    h += sum.items.map((i) => `<span>${nm(i.kind)}(${itemDef(i).weight})</span>`).join(' ') || '<span class="mute">何も書いていない</span>';
  }
  h += `</div><div style="margin-top:4px">書いた品の重さ <b>${sum.weight}</b> ＋ トランクの自重 <b>${sum.self}</b> ＝ 申告の重さ <b>${sum.weight + sum.self}</b>
    <span class="mute" style="font-size:12px">（材料は禁制でなくても申告が要る。書かなかった品も秤には乗る）</span></div></div>`;
  return h;
}

// ---------- 操作 ----------
function canDragNow(item) {
  if (G.isPrep(S)) return true;
  return S.phase === 'checkpoint' && S.cp.stage === 'observe' && item.loc.t === 'trunk';
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || !S) return;
  const act = el.dataset.act;
  const id = el.dataset.id ? Number(el.dataset.id) : null;
  switch (act) {
    case 'newgame': {
      const v = document.getElementById('seed')?.value || S.seed;
      return onNewGame(v);
    }
    case 'newrandom': return onNewGame(Math.random().toString(36).slice(2, 8));
    case 'buy': return run(G.buy(S, el.dataset.kind));
    case 'sell': ui.selected = null; return run(G.sell(S, id));
    case 'discard': ui.selected = null; return run(G.discard(S, id));
    case 'pack': return run(G.autoPack(S, id));
    case 'rotate': return run(G.rotateItem(S, id));
    case 'tohand': return run(G.moveItem(S, id, { t: 'hand' }));
    case 'tostore': return run(G.moveItem(S, id, { t: 'storage', id: el.dataset.store }));
    case 'foil': return run(G.applyFoil(S, id));
    case 'craft': return run(G.craft(S, el.dataset.kind));
    case 'mod': return run(G.installMod(S, el.dataset.kind));
    case 'unmod': return run(G.removeMod(S, el.dataset.kind));
    case 'trunk': return run(G.selectTrunk(S, id));
    case 'buytrunk': return run(G.buyTrunk(S));
    case 'declare': return run(G.toggleDeclare(S, id));
    case 'declareall': return run(G.declareAllLegal(S));
    case 'fakedecl': return run(G.toggleFakeDecl(S));
    case 'depart': {
      const chk = G.departCheck(S);
      if (chk.ok && chk.discard && !confirm(`机の上の品${chk.discard}個を捨てて出発する？`)) return;
      ui.selected = null;
      return run(G.depart(S, true));
    }
    case 'wait': return run(G.cpWait(S));
    case 'cross': return run(G.cpCross(S));
    case 'cpact': return run(G.cpAct(S, el.dataset.a, id));
    case 'finish': return run(G.cpFinish(S));
    case 'fromenemy': return run(G.continueFromEnemy(S));
    case 'next': return run(G.nextRound(S));
  }
});

// ドラッグ（ポインタ操作。タッチでも動く）
document.addEventListener('pointerdown', (e) => {
  if (!S || e.button === 2) return;
  const el = e.target.closest('[data-item]');
  if (!el || e.target.closest('button')) return;
  const item = S.items.find((i) => i.id === Number(el.dataset.item));
  if (!item) return;
  const rect = el.getBoundingClientRect();
  const c = cell();
  let gx = 0, gy = 0;
  if (item.loc.t === 'trunk') {
    gx = Math.floor((e.clientX - rect.left) / c);
    gy = Math.floor((e.clientY - rect.top) / c);
  }
  ui.drag = { id: item.id, sx: e.clientX, sy: e.clientY, gx, gy, rot: item.loc.t === 'trunk' ? !!item.loc.rot : false, active: false, ok: canDragNow(item) };
});

document.addEventListener('pointermove', (e) => {
  const d = ui.drag;
  if (!d) return;
  if (!d.active && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 6 && d.ok) {
    d.active = true;
    ui.selected = d.id;
    const g = document.createElement('div');
    g.className = 'ghost item ' + itemDef(S.items.find((i) => i.id === d.id)).cat;
    document.body.appendChild(g);
    d.ghost = g;
  }
  if (d.active) { d.x = e.clientX; d.y = e.clientY; drawGhost(); }
});

function dropTarget() {
  const d = ui.drag;
  const item = S.items.find((i) => i.id === d.id);
  const grid = document.getElementById('grid');
  if (grid) {
    const r = grid.getBoundingClientRect();
    if (d.x >= r.left && d.x <= r.right && d.y >= r.top && d.y <= r.bottom) {
      const c = cell();
      const x = Math.floor((d.x - r.left - 3) / c) - d.gx;
      const y = Math.floor((d.y - r.top - 3) / c) - d.gy;
      const trunk = G.activeTrunk(S);
      return { t: 'trunk', x, y, rot: d.rot, ok: canPlace(S, trunk, item, x, y, d.rot), rect: r };
    }
  }
  if (G.isPrep(S)) {
    const under = document.elementsFromPoint(d.x, d.y).find((el) => el.dataset && el.dataset.drop);
    if (under) {
      const v = under.dataset.drop;
      if (v === 'hand') return { t: 'hand', ok: true };
      if (v.startsWith('storage:')) return { t: 'storage', id: v.slice(8), ok: true };
    }
  }
  return null;
}

function drawGhost() {
  const d = ui.drag;
  const item = S.items.find((i) => i.id === d.id);
  const { w, h } = itemSize(item, d.rot);
  const c = cell();
  const g = d.ghost;
  g.style.width = w * c + 'px';
  g.style.height = h * c + 'px';
  g.style.left = d.x - d.gx * c - c / 2 + 'px';
  g.style.top = d.y - d.gy * c - c / 2 + 'px';
  if (!g.dataset.filled) { g.innerHTML = itemFace(item.kind); g.dataset.filled = '1'; }
  const t = dropTarget();
  g.classList.toggle('bad', !!t && !t.ok);
  document.querySelectorAll('.drop-hover').forEach((el) => el.classList.remove('drop-hover'));
  if (t && t.t !== 'trunk') document.querySelector(`[data-drop="${t.t === 'hand' ? 'hand' : 'storage:' + t.id}"]`)?.classList.add('drop-hover');
  if (t && t.t === 'trunk') {
    g.style.left = t.rect.left + 3 + t.x * c + 'px';
    g.style.top = t.rect.top + 3 + t.y * c + 'px';
  }
}

function rotateDrag() {
  const d = ui.drag;
  if (!d || !d.active) return false;
  d.rot = !d.rot;
  [d.gx, d.gy] = [d.gy, d.gx];
  drawGhost();
  return true;
}

document.addEventListener('pointerup', () => {
  const d = ui.drag;
  if (!d) return;
  ui.drag = null;
  if (d.ghost) d.ghost.remove();
  if (!d.active) {
    ui.selected = ui.selected === d.id ? null : d.id;
    render();
    return;
  }
  ui.drag = d;
  const t = dropTarget();
  ui.drag = null;
  if (!t) return render();
  if (t.t === 'trunk') return run(G.moveItem(S, d.id, { t: 'trunk', x: t.x, y: t.y, rot: t.rot }));
  return run(G.moveItem(S, d.id, t));
});

document.addEventListener('contextmenu', (e) => {
  if (rotateDrag()) e.preventDefault();
  else if (e.target.closest('[data-item]')) {
    e.preventDefault();
    const id = Number(e.target.closest('[data-item]').dataset.item);
    const it = S.items.find((i) => i.id === id);
    if (it && it.loc.t === 'trunk' && canDragNow(it)) run(G.rotateItem(S, id));
  }
});

document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === 'r' || e.key === 'R') {
    if (rotateDrag()) return;
    const it = S && S.items.find((i) => i.id === ui.selected);
    if (it && it.loc.t === 'trunk' && canDragNow(it)) run(G.rotateItem(S, it.id));
  }
  if (e.key === 'Escape') { ui.selected = null; render(); }
});
