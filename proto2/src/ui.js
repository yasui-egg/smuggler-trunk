// 試作2の画面。状態を丸ごと描き直す。画面は「準備」「検問所」「リザルト」の3種類。
import { CONFIG } from './config.js';
import * as G from './game.js';
import {
  itemDef, trunkDef, trunkItems, itemSize, canPlace, compartmentsOf, allComps, layerName, compName, parseSeg,
  allSegments, falseBottoms, layerItems, isThin,
} from './grid.js';
import { itemBanned, bannedList, banLabel, isResale } from './rules.js';
import { applyIconColors, itemFace, miniIcon, trunkIcon } from './icons.js';
import { sideEffects } from './forecast.js';

const D = () => CONFIG.deepen || {};
const LINKS = '①②③④⑤⑥⑦⑧⑨';

const CP = G.CP;
let S = null;
let onNewGame = null;
// mode: 'items'（品を置く）| 'segs'（仕切りを置く）。view: 'trunk' | 'xray'
// open：拡大して読んでいる紙（null なら机だけ）
const ui = { selected: null, comp: null, drag: null, mode: 'items', showScale: false, showXray: true, open: null };

export function mount(state, newGameFn) {
  S = state;
  onNewGame = newGameFn;
  ui.selected = null;
  ui.comp = null;
  ui.mode = 'items';
  applyIconColors();
  render();
}

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cell = () => parseInt(getComputedStyle(document.documentElement).getPropertyValue('--cell')) || 40;
const nm = (kind) => CONFIG.items[kind].name;
const itemName = (i) => nm(i.kind) + (i.enemyMade ? '（敵国製）' : '');

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), 2600);
}

function run(result) {
  if (result && result.msg) toast(result.msg);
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
  if (!G.atWorkbench(S)) ui.mode = 'items';
  const kind = screenKind();
  document.body.className = 'scene-' + (kind === 'prep' ? (S.phase === 'prepHome' ? 'home' : 'enemy') : kind === 'checkpoint' ? 'checkpoint' : 'result-' + (S.phase === 'resultEnemy' ? 'enemy' : 'home'));
  fitCell(kind);
  if (kind === 'checkpoint') {
    app.innerHTML = `<div class="cp-scene ${S.cp.stage === 'observe' ? 'in-queue' : 'at-window'}"><div class="top">${topBar()}</div>${checkpointScene()}</div>${readerHtml()}`;
    return;
  }
  if (kind === 'prep') { app.innerHTML = prepScene() + readerHtml(); return; }
  if (kind === 'result') { app.innerHTML = resultScene() + readerHtml(); return; }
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

function sceneLine() {
  switch (S.phase) {
    case 'prepHome': return '配給を受け取り、闇市で売り買いし、作業台でトランクを組む。詰めて申告書を書いて出発する。';
    case 'prepEnemy': return '自由市場で売り買いする。ここに棚も作業台もない。帰りのトランクは確かめずに出る。';
    case 'checkpoint': return S.cp.stage === 'observe' ? '様子を見て、3手まで詰め直し、越えるか見送るかを決める。' : '窓口。一段ずつ調べられる。各段の後に手を1つ打てる。';
    case 'resultEnemy': return '敵国の家。食卓に湯気が立っている。';
    case 'resultHome': return '祖国の隠れ家。机の上に新しい指令書。';
    case 'resultSkip': return '留置場の窓から、季節が過ぎるのを見ていた。';
    case 'end': return '季が終わった。';
  }
  return '';
}

const machineList = (m) => Object.keys(m).filter((k) => m[k]).map((k) => CONFIG.checks[k]).join('、');

// ---------- 左：新聞・公示 ----------
function leftPane() {
  let h = newsPanel() + noticePanel();
  if (D().notebook) h += notebookPanel();
  h += `<div class="panel"><h2>${sceneName()}</h2><div class="scene">${sceneLine()}</div></div>`;
  return h;
}

function newsPanel() {
  let h = `<div class="panel"><h2>新聞</h2>
    <div>緊張度 <b>${S.tension}</b>（0〜5）</div>
    <h3>祖国に入るときの禁止品目</h3><div>${bannedList(S, 'home').map(banLabel).join('、') || 'なし'}</div>`;
  if (S.phase === 'prepEnemy' && S.forecast?.side === 'home') {
    h += `<h3>明日の祖国の検問</h3><div class="req">${S.forecast.shown ? `「明日は${machineList(S.forecast.machines)}が動く」` : '<span class="mute">今日の新聞に検問の記事はない。</span>'}</div>`;
  }
  h += `<h3>記事</h3>${S.news.slice(-6).reverse().map((n) => `<div class="req">第${n.round}往復　${esc(n.text)}</div>`).join('')}`;
  if (S.shortage && S.shortage.round === S.round) h += `<div class="req">今の往復：${nm(S.shortage.kind)}の売値1.5倍</div>`;
  if (S.defectionRound === S.round) h += `<div class="req bad">今の往復：亡命事件の余波で検問の疑いが1から</div>`;
  return h + `</div>`;
}

function noticePanel() {
  let h = '';
  if (S.phase === 'checkpoint' && S.cp.side === 'home') {
    h += `<div class="panel"><h2>掲示（祖国に入るとき）</h2><h3>禁止品目</h3><div>${bannedList(S, 'home').map(banLabel).join('、') || 'なし'}</div></div>`;
  }
  const showEnemyNotice = S.phase === 'prepHome' || (S.phase === 'checkpoint' && S.cp.side === 'enemy');
  if (showEnemyNotice) {
    const m = S.phase === 'checkpoint' ? S.cp.machines : S.forecast.machines;
    h += `<div class="panel"><h2>公示（敵国の検問）</h2>
      <h3>禁止品目</h3><div>${bannedList(S, 'enemy').map(banLabel).join('、') || 'なし'}</div>
      <h3>${S.phase === 'checkpoint' ? '今日' : '明日'}動く検査機</h3><div>${machineList(m)}</div></div>`;
  }
  if (S.phase === 'checkpoint' && S.cp.side === 'home') {
    h += `<div class="panel"><h2>今日の祖国の検問</h2><div class="req">${S.cp.machinesKnown ? `動く検査機：${machineList(S.cp.machines)}（新聞で知った）` : '<span class="mute">どの検査機が動くかは分からない。</span>'}</div></div>`;
  }
  return h;
}

// 係官の手帳（deepen.notebook〔仮〕）：受けた検査の回数だけ。重みは出さない
function notebookPanel() {
  const nb = S.notebook || {};
  const rows = Object.keys(CONFIG.officers).filter((id) => nb[id]).map((id) => {
    const c = nb[id];
    const parts = Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${CP.checkName(k)} ${v}`);
    return `<div class="req"><b>${CONFIG.officers[id].name}</b>：${parts.join('／')}</div>`;
  });
  return `<div class="panel"><h2>係官の手帳</h2>${rows.join('') || '<div class="mute">まだ窓口に立っていない。</div>'}
    <div class="mute" style="font-size:11px">窓口で受けた検査の回数（追い検査も含む）。</div></div>`;
}

// ---------- 中央：トランク ----------
function centerPane() {
  const t = G.activeTrunk(S);
  let h = '';
  if (screenKind() === 'prep') h += trunkChooser();
  if (!t) return h + `<div class="panel">トランクがない。</div>`;
  const td = trunkDef(t);
  const comps = allComps(t);
  const extras = [];
  if (t.pocket) extras.push('ポケット');
  for (const [p, name] of Object.entries(CONFIG.cutParts)) if (t.cuts[p]) extras.push(`${name}の隠し場所`);
  if (t.hollows.length) extras.push(`中空板${t.hollows.length}`);
  if (t.lock) extras.push('隠し錠');
  h += `<div class="trunk-wrap"><div>${trunkIcon(t.kind, falseBottoms(t).length ? ['doubleBottom'] : [])} <b>${td.name}</b>　${td.w}×${td.h}×${td.layers}段　自重${td.selfWeight}　壁の厚み${td.wall}　区画${comps.length}/${td.maxComps}${t.fakeDecl ? '　<b>偽の申告書を添付</b>' : ''}</div>
    <div class="mute" style="font-size:12px">${td.note}　見覚え 敵${t.fam.enemy}/祖${t.fam.home}${extras.length ? '　' + extras.join('・') : ''}</div></div>`;
  if (G.atWorkbench(S)) {
    h += `<div class="modes"><button data-act="mode" data-mode="items" class="${ui.mode === 'items' ? 'primary' : ''}">品を置く</button>
      <button data-act="mode" data-mode="segs" class="${ui.mode === 'segs' ? 'primary' : ''}">仕切りを置く</button>
      <span class="mute" style="font-size:12px">${ui.mode === 'segs' ? '格子の線をクリックして仕切り板を置く・外す（区画は長方形、1段3つまで）' : '区画の空いたところをクリックすると加工を選べる'}</span></div>`;
  }
  h += trunkCaseHtml(t);
  if (G.atWorkbench(S) && (S.devices.scale || S.devices.xray)) h += devicesView(t);
  if (screenKind() === 'prep') {
    const hand = G.handItems(S);
    h += `<div class="panel desk"><h2>机の上 <span class="mute" style="font-size:12px">（ドラッグでトランクへ。R か右クリックで回す）</span></h2>
      <div class="list" data-drop="hand">${hand.map(chip).join('') || '<span class="mute">なし</span>'}</div></div>`;
  }
  if (S.phase === 'checkpoint' && S.cp.stage === 'observe') {
    h += `<div class="mute">詰め直し：残り <b>${S.cp.movesLeft}</b> 手（トランクの中で動かす。R か右クリックで回す）</div>`;
  }
  return h;
}

function trunkChooser() {
  const list = G.selectableTrunks(S);
  if (list.length <= 1 && G.activeTrunk(S)) return '';
  return `<div>使うトランク：${list.map((t) => `<button data-act="trunk" data-id="${t.id}" class="trunk-btn ${t.id === S.activeTrunk ? 'primary' : ''}">${trunkIcon(t.kind)} ${trunkDef(t).name}${D().stakes ? `<small class="stake">かけた額 ${CP.trunkStake(S, t).total}</small>` : ''}</button>`).join(' ')}
    <span class="mute" style="font-size:12px">（替えると中身は机の上に出る）</span></div>`;
}

// 見立て表の印：打ち消しが成り立たない副作用の区画に⚠、成り立った組に同じ番号
function forecastMarks(t) {
  const marks = {};
  if (!D().forecast || !G.isPrep(S)) return marks;
  for (const row of sideEffects(S, t)) {
    for (const k of row.comps) {
      marks[k] = marks[k] || [];
      marks[k].push(row.ok ? (row.link ? LINKS[row.link - 1] || '○' : '') : '⚠');
    }
  }
  return marks;
}

function layerHtml(t, l) {
  const td = trunkDef(t);
  const c = cell();
  const { comps } = compartmentsOf(t, l);
  const marks = forecastMarks(t);
  let h = `<div class="layer"><div class="layer-name">${layerName(t, l)}</div>
    <div class="grid" data-layer="${l}" style="width:${td.w * c + 6}px;height:${td.h * c + 6}px">`;
  for (const cp of comps) {
    const proc = t.procs[cp.key];
    const sel = ui.comp === cp.key ? ' sel' : '';
    h += `<div class="comp${proc ? ' proc-' + proc : ''}${sel}" data-act="comp" data-key="${cp.key}" style="left:${cp.x * c}px;top:${cp.y * c}px;width:${cp.w * c}px;height:${cp.h * c}px">
      <span class="comp-label">${cp.label}${proc ? '・' + CONFIG.procs[proc].mark : ''}${marks[cp.key] ? `<b class="fc-mark${marks[cp.key].includes('⚠') ? ' warn' : ''}">${[...new Set(marks[cp.key])].join('')}</b>` : ''}</span></div>`;
  }
  for (const k of t.segs.filter((k) => k.startsWith(l + ':'))) h += segHtml(k, true, t.hollows.includes(k));
  if (ui.mode === 'segs') for (const k of allSegments(t, l)) if (!t.segs.includes(k)) h += segHtml(k, false, false);
  for (const i of layerItems(S, t, l)) h += itemBox(i);
  return h + '</div></div>';
}

function segHtml(k, on, hollow) {
  const { dir, x, y } = parseSeg(k);
  const c = cell();
  const style = dir === 'v' ? `left:${x * c - 4}px;top:${y * c}px;width:8px;height:${c}px` : `left:${x * c}px;top:${y * c - 4}px;width:${c}px;height:8px`;
  const act = ui.mode === 'segs' ? `data-act="seg" data-key="${k}"` : '';
  return `<div class="seg ${dir} ${on ? 'on' : 'off'}${hollow ? ' hollow' : ''}" ${act} style="${style}" title="${hollow ? '中空の仕切り板' : '仕切り板'}"></div>`;
}

function itemBox(i) {
  const c = cell();
  const { w, h } = itemSize(i);
  return `<div class="item ${itemClasses(i)}" data-item="${i.id}" style="left:${i.loc.x * c}px;top:${i.loc.y * c}px;width:${w * c}px;height:${h * c}px">${itemFace(i.kind)}${badgesHtml(i)}</div>`;
}

function fbHtml(t) {
  const td = trunkDef(t);
  const c = cell();
  const fbs = falseBottoms(t);
  let h = `<div class="layer"><div class="layer-name">偽の底（下段の下）</div>
    <div class="grid fb" data-layer="fb" style="width:${td.w * c + 6}px;height:${td.h * c + 6}px">`;
  for (let y = 0; y < td.h; y++) for (let x = 0; x < td.w; x++) {
    if (!fbs.some((f) => x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h)) h += `<div class="nofb" style="left:${x * c}px;top:${y * c}px;width:${c}px;height:${c}px"></div>`;
  }
  for (const i of trunkItems(S, t.id).filter((x) => x.loc.space === 'fb')) h += itemBox(i);
  return h + '</div><div class="mute" style="font-size:11px">薄い品だけ</div></div>';
}

function hiddenSlotsHtml(t) {
  const slots = [];
  const items = trunkItems(S, t.id);
  if (t.pocket) {
    const inP = items.filter((i) => i.loc.space === 'pocket');
    slots.push(`<div class="slot" data-drop="pocket"><div class="slot-name">蓋裏のポケット（薄い品${CONFIG.mods.pocket.capacity}つ）</div>${inP.map(chip).join('') || '<span class="mute">空</span>'}</div>`);
  }
  for (const [p, name] of Object.entries(CONFIG.cutParts)) {
    if (!t.cuts[p]) continue;
    const it = items.find((i) => i.loc.space === 'cut' && i.loc.part === p);
    slots.push(`<div class="slot" data-drop="cut:${p}"><div class="slot-name">${name}の隠し場所（1×1）</div>${it ? chip(it) : '<span class="mute">空</span>'}</div>`);
  }
  for (const k of t.hollows) {
    const it = items.find((i) => i.loc.space === 'hollow' && i.loc.seg === k);
    slots.push(`<div class="slot" data-drop="hollow:${k}"><div class="slot-name">中空板（${segName(t, k)}・薄い品1つ）</div>${it ? chip(it) : '<span class="mute">空</span>'}</div>`);
  }
  if (!slots.length) return '';
  return `<div class="slots">${slots.join('')}</div>`;
}

function segName(t, k) {
  const { layer, dir, x, y } = parseSeg(k);
  return dir === 'v' ? `${layerName(t, layer)} 縦 ${x}列目の右・${y + 1}行目` : `${layerName(t, layer)} 横 ${y}行目の下・${x + 1}列目`;
}

// 事前に確かめる機械（隠れ家だけ）
function devicesView(t) {
  let h = '<div class="panel devices"><h2>事前に確かめる</h2><div class="modes">';
  if (S.devices.scale) h += `<button data-act="toggleScale" class="${ui.showScale ? 'primary' : ''}">秤</button>`;
  if (S.devices.xray) h += `<button data-act="toggleXray" class="${ui.showXray ? 'primary' : ''}">X線の影</button>`;
  h += '</div>';
  if (ui.showScale && S.devices.scale) {
    const sum = G.declarationSummary(S);
    const actual = CP.actualWeight(S, t);
    h += `<div class="req">実際の重さ <b>${actual}</b>（申告の重さ ${sum.weight + sum.self}、差 ${actual - sum.weight - sum.self}）。敵国の係官の許容は±1〜2。</div>`;
  }
  if (ui.showXray && S.devices.xray) h += xrayHtml(t);
  return h + '</div>';
}

function xrayHtml(t) {
  // X線の影は、敵国に入るときの禁制で見る（隠れ家から出るのは敵国への検問）
  const sh = CP.xrayShadow(S, t);
  const c = Math.round(cell() * 0.8);
  if (sh.opaque) return `<div class="xray opaque" style="width:${sh.w * c}px;height:${sh.h * c}px">中が映らない（X線にかけると疑い+1）</div>`;
  let h = `<div class="xray" style="width:${sh.w * c}px;height:${sh.h * c}px">`;
  for (let y = 0; y < sh.h; y++) for (let x = 0; x < sh.w; x++) {
    const cl = sh.cells[y][x];
    const cls = cl.lead ? (cl.leadHidden ? 'lead hidden' : 'lead') : cl.metal.length ? 'metal' : '';
    const names = cl.metal.map((i) => CONFIG.icons.items[i.kind]?.abbr || nm(i.kind)[0]).join('');
    const bad = cl.metal.some((i) => itemBanned(S, i, 'enemy'));
    h += `<div class="xc ${cls}${bad ? ' bad' : ''}${cl.camo ? ' camo' : ''}" style="left:${x * c}px;top:${y * c}px;width:${c}px;height:${c}px">${cl.lead ? (cl.leadHidden ? '紛' : '影') : esc(names)}</div>`;
  }
  h += '</div>';
  h += `<div class="mute" style="font-size:11px">黒＝鉛張りの影（疑い+1）、斜線＝缶詰に紛れた影、灰＝金属。赤枠＝敵国で禁制の金属、点線＝缶詰に紛れる（50%）。</div>`;
  if (sh.offGrid.length) h += `<div class="req">位置の分からない金属の影：${sh.offGrid.map((i) => nm(i.kind)).join('、')}</div>`;
  return h;
}

function itemClasses(i) {
  const d = itemDef(i);
  let cls = d.cat;
  if (itemBanned(S, i, G.destination(S))) cls += ' banned';
  if (ui.selected === i.id) cls += ' selected';
  return cls;
}

function badgesHtml(i) {
  const b = [];
  if (S.declaration.includes(i.id)) b.push('<span class="decl-mark">申</span>');
  if (i.enemyMade) b.push(`<span class="enemy-mark">${CONFIG.icons.enemyMark}</span>`);
  if (isThin(i)) b.push(`<span class="thin-mark">${CONFIG.icons.thinMark}</span>`);
  return b.length ? `<span class="badges">${b.join('')}</span>` : '';
}

function chip(i) {
  const d = itemDef(i);
  return `<span class="chip ${itemClasses(i)}" data-item="${i.id}" title="${esc(itemName(i))} ${d.w}×${d.h}">${miniIcon(i.kind)}<span class="chip-name">${esc(itemName(i))}<span class="mute"> ${d.w}×${d.h}</span></span>${badgesHtml(i)}</span>`;
}

// ---------- 右：場面ごと ----------
function rightPane() {
  const k = screenKind();
  if (k === 'prep') return prepRight();
  if (k === 'checkpoint') return checkpointRight();
  return resultRight();
}

function locName(i) {
  const l = i.loc;
  if (l.t === 'hand') return '机の上';
  if (l.t === 'storage') return '棚';
  const t = G.activeTrunk(S);
  if (l.space === 'grid') return `${layerName(t, l.layer)}`;
  if (l.space === 'fb') return '偽の底';
  if (l.space === 'pocket') return 'ポケット';
  if (l.space === 'cut') return `${CONFIG.cutParts[l.part]}の隠し場所`;
  return '中空板';
}

function selectedPanel() {
  const i = S.items.find((x) => x.id === ui.selected);
  if (!i) return '';
  const d = itemDef(i);
  const si = G.sellInfo(S, i);
  const t = G.activeTrunk(S);
  const btn = [];
  if (i.loc.t !== 'trunk') btn.push(`<button data-act="pack" data-id="${i.id}">トランクへ</button>`);
  if (i.loc.t === 'trunk' && (i.loc.space === 'grid' || i.loc.space === 'fb')) btn.push(`<button data-act="rotate" data-id="${i.id}">回す</button>`);
  if (i.loc.t !== 'hand') btn.push(`<button data-act="tohand" data-id="${i.id}">机へ</button>`);
  for (const st of G.storagesHere(S)) if (!(i.loc.t === 'storage' && i.loc.id === st.id)) btn.push(`<button data-act="tostore" data-id="${i.id}" data-store="${st.id}">${st.name}へ</button>`);
  // 隠し場所へ
  if (t) {
    if (t.pocket && canPlace(S, t, i, { space: 'pocket' })) btn.push(`<button data-act="hide" data-id="${i.id}" data-space="pocket">ポケットへ</button>`);
    for (const [p, name] of Object.entries(CONFIG.cutParts)) if (t.cuts[p] && canPlace(S, t, i, { space: 'cut', part: p })) btn.push(`<button data-act="hide" data-id="${i.id}" data-space="cut" data-arg="${p}">${name}へ</button>`);
    for (const k of t.hollows) if (canPlace(S, t, i, { space: 'hollow', seg: k })) btn.push(`<button data-act="hide" data-id="${i.id}" data-space="hollow" data-arg="${k}">中空板へ</button>`);
  }
  if (si) btn.push(`<button data-act="sell" data-id="${i.id}">売る（${si.net}${si.net !== si.gross ? `／分け前前${si.gross}` : ''}）</button>`);
  if (G.atWorkbench(S)) {
    for (const [k, r] of Object.entries(CONFIG.remakes)) {
      if (r.from !== i.kind) continue;
      const okr = G.canRemake(S, i.id, k);
      btn.push(`<button data-act="remake" data-id="${i.id}" data-kind="${k}" ${okr.ok ? '' : `disabled title="${esc(okr.msg)}"`}>${r.name}</button>`);
    }
  }
  btn.push(`<button data-act="discard" data-id="${i.id}">捨てる</button>`);
  const dest = G.destination(S);
  return `<div class="panel"><h2>選んだ品：${miniIcon(i.kind, 'inline')} ${esc(itemName(i))}</h2>
    <div class="req">${CONFIG.catNames[d.cat]}　${d.w}×${d.h}${d.thin ? '・薄い' : ''}　性質：${d.props.map((p) => CONFIG.propNames[p]).join('・') || 'なし'}　重さ${d.weight}　いま：${locName(i)}${i.valueMult < 1 ? `　値下がり×${i.valueMult.toFixed(2)}` : ''}</div>
    <div class="req">${CONFIG.sides[dest].entering}とき：${itemBanned(S, i, dest) ? '<b class="bad">禁制</b>' : '禁制ではない'}</div>
    <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px">${btn.join('')}</div></div>`;
}

// 選んだ区画と、その加工
function compPanel() {
  const t = G.activeTrunk(S);
  if (!t || !ui.comp) return '';
  const comp = allComps(t).find((c) => c.key === ui.comp);
  if (!comp) { ui.comp = null; return ''; }
  const proc = t.procs[comp.key];
  let h = `<div class="panel"><h2>選んだ区画：${compName(t, comp)}（${comp.w}×${comp.h}）</h2>`;
  if (proc) h += `<div class="req">加工：<b>${CONFIG.procs[proc].name}</b>　${CONFIG.procs[proc].note}</div><div class="mute" style="font-size:11px">仕切りを動かしてこの区画が変わると、加工は壊れる（材料は戻らない）。</div>`;
  else if (G.atWorkbench(S)) {
    h += '<table class="market">';
    for (const [k, p] of Object.entries(CONFIG.procs)) {
      const r = G.canApplyProc(S, comp.key, k);
      const needs = Object.entries(G.procNeeds(t, comp, k)).map(([m, n]) => `${nm(m)}${n}`).join('＋');
      h += `<tr><td>${p.name}</td><td class="mute">${needs}</td><td><button class="small" data-act="proc" data-key="${comp.key}" data-kind="${k}" ${r.ok ? '' : `disabled title="${esc(r.msg)}"`}>加工する</button></td></tr>
        <tr><td colspan="3" class="mute" style="font-size:11px">${p.note}</td></tr>`;
    }
    h += '</table>';
  } else h += '<div class="mute">加工はない。加工は隠れ家の作業台でだけできる。</div>';
  return h + '</div>';
}

// 見立て表（deepen.forecast）と、明日動く検査機（deepen.dayHint）
function forecastPanel() {
  const t = G.activeTrunk(S);
  if (!D().forecast || !t) return '';
  const rows = sideEffects(S, t);
  // 明日の検査機：隠れ家では公示（敵国）、敵国では新聞に出たときだけ（祖国）
  let tomorrow = null;
  if (D().dayHint && S.forecast && (S.forecast.side === 'enemy' || S.forecast.shown)) tomorrow = S.forecast.machines;
  const body = rows.map((row) => {
    let hint = '';
    if (tomorrow) hint = tomorrow[row.check] ? `<span class="day-on">明日${CONFIG.checks[row.check]}が動く</span>` : `<span class="day-off">明日${CONFIG.checks[row.check]}は動かない</span>`;
    const mark = row.ok ? `<span class="fc-ok">${row.link ? LINKS[row.link - 1] || '✓' : '✓'}</span>` : '<span class="fc-warn">⚠</span>';
    return `<div class="fc-row${!row.ok && tomorrow && tomorrow[row.check] ? ' hot' : ''}">${mark} ${esc(row.text)} ${hint}</div>`;
  }).join('');
  return `<div class="panel"><h2>見立て表</h2>${body || '<div class="mute">今の組み方に、規則から分かる副作用はない。</div>'}
    <div class="mute" style="font-size:11px">組んだ結果として規則から分かることだけ。検査機が動くか、確率で決まること、禁制品が見つかるかは出ない。⚠＝打ち消しが成り立っていない、同じ番号＝打ち消し合っている区画。</div></div>`;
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
  let h = selectedPanel() + compPanel() + forecastPanel() + requestsPanel();
  if (side === 'home' && S.rationNote) h += `<div class="panel"><h2>配給</h2><div class="req">${esc(S.rationNote)}（机の上に置いた）</div></div>`;
  h += marketPanel() + storagePanels();
  if (side === 'home') h += workbenchHtml() + devicesShopHtml();
  if (S.phase === 'prepEnemy') h += fleaHtml();
  return h + departPanel();
}

function marketPanel() {
  const side = G.currentSide(S);
  let h = '';
  const goods = G.marketList(S);
  const black = side === 'home';
  h += `<div class="panel"><h2>${black ? '闇市' : '敵国の自由市場'}</h2>
    ${black ? `<div class="req">祖国の品は1往復に${CONFIG.blackMarket.buysPerRound}品だけ、買値の${CONFIG.blackMarket.buyMult}倍で買える（残り${G.blackBuysLeft(S)}）。</div>` : '<div class="req">値段は往復ごとに動く。ここで買った表向きの品は「敵国製」。</div>'}
    <table class="market">
    ${goods.map((g) => {
      const d = CONFIG.items[g.kind];
      const dis = S.money < g.price || (black && G.blackBuysLeft(S) <= 0);
      return `<tr><td>${miniIcon(g.kind, 'inline')}</td><td>${d.name}</td><td class="mute">${CONFIG.catNames[d.cat]}</td><td class="mute">${d.w}×${d.h}${d.thin ? '薄' : ''} ${d.props.map((p) => CONFIG.propNames[p]).join('')} 重${d.weight}</td><td class="num">${g.price}</td><td><button class="small" data-act="buy" data-kind="${g.kind}" ${dis ? 'disabled' : ''}>買う</button></td></tr>`;
    }).join('')}</table>
    <div class="mute" style="font-size:11px">売れるのは${black ? '敵国の品とX線盤' : '祖国の品'}。行き先で禁制なら満額、禁制でなければ6割。${black ? '祖国で売ると組織が分け前を取る。' : ''}表向きの品と材料は買値の${Math.round(CONFIG.resaleMult * 10)}割で売り戻せる。</div>
    ${sellAllHtml()}</div>`;
  return h;
}

function storagePanels() {
  let h = '';
  for (const st of G.storagesHere(S)) {
    const items = G.storageItems(S, st.id);
    h += `<div class="panel"><h2>${st.name}（${items.length}/${st.capacity}）</h2><div class="list" data-drop="storage:${st.id}">${items.map(chip).join('') || '<span class="mute">空</span>'}</div>
      <div class="mute" style="font-size:11px">品を選ぶと、机へ・トランクへ動かせる。机の上の品は、この紙の束（机の端の「棚」）へドラッグしてもしまえる。</div></div>`;
  }
  return h;
}

function departPanel() {
  let h = '';
  const chk = G.departCheck(S);
  const dest = G.destination(S);
  h += `<div class="panel"><h2>出発</h2>
    ${!chk.ok ? `<div class="bad">${esc(chk.msg)}</div>` : ''}
    ${chk.ok && chk.discard ? `<div class="bad">机の上の品${chk.discard}個は捨てていくことになる。</div>` : ''}
    ${chk.ok && chk.store ? `<div class="mute">机の上の品${chk.store}個は棚に入れていく。</div>` : ''}
    ${D().stakes && G.activeTrunk(S) ? stakeLine(G.activeTrunk(S)) : ''}
    <button class="primary" data-act="depart" ${chk.ok ? '' : 'disabled'}>${CONFIG.sides[dest].entering}検問へ</button></div>`;
  return h;
}

// このトランクにかけた額（deepen.stakes〔仮〕）
function stakeLine(t) {
  const { total, parts: p } = CP.trunkStake(S, t);
  return `<div class="req">このトランクにかけた額 <b>${total}</b>（トランク${p.trunk}・加工${p.procs}・改造${p.mods}・中の品${p.items}）。拘束されると全部失う。</div>`;
}

function sellAllHtml() {
  const sellable = S.items.filter((i) => (i.loc.t !== 'trunk' || i.loc.trunk === S.activeTrunk) && G.sellInfo(S, i));
  if (!sellable.length) return '';
  const row = (i) => {
    const si = G.sellInfo(S, i);
    return `<div class="req">${miniIcon(i.kind, 'inline')} ${esc(itemName(i))}（${locName(i)}）<button class="small" data-act="sell" data-id="${i.id}">売る ${si.net}</button></div>`;
  };
  const goods = sellable.filter((i) => !isResale(i.kind));
  const resale = sellable.filter((i) => isResale(i.kind));
  return (goods.length ? `<h3>手元で売れる品</h3>${goods.map(row).join('')}` : '') +
    (resale.length ? `<h3>売り戻し（買値の${Math.round(CONFIG.resaleMult * 10)}割）</h3>${resale.map(row).join('')}` : '');
}

function workbenchHtml() {
  const t = G.activeTrunk(S);
  if (!t) return '';
  let h = `<div class="panel"><h2>作業台</h2>
    <div class="mute" style="font-size:11px">仕切りは中央の「仕切りを置く」で。区画の加工は区画をクリック。作り替えは品を選んで。</div>
    <h3>改造</h3><table class="market">`;
  const row = (name, needs, cost, r, act, extra = '') => `<tr><td>${name}</td><td class="mute">${needs}${cost ? `＋${cost}` : ''}</td><td>${extra}<button class="small" ${act} ${r.ok ? '' : `disabled title="${esc(r.msg)}"`}>付ける</button></td></tr>`;
  const needsTxt = (n) => Object.entries(n).map(([m, v]) => `${nm(m)}${v}`).join('＋') || 'なし';
  const pk = CONFIG.mods.pocket;
  h += row(pk.name, needsTxt(pk.needs), pk.cost, G.canInstallMod(S, 'pocket'), 'data-act="mod" data-kind="pocket"') + `<tr><td colspan="3" class="mute" style="font-size:11px">${pk.note}。トランクに1つ</td></tr>`;
  const hw = CONFIG.mods.hollow;
  const segOpts = t.segs.filter((k) => !t.hollows.includes(k));
  const sel = segOpts.length ? `<select id="hollowSeg">${segOpts.map((k) => `<option value="${k}">${segName(t, k)}</option>`).join('')}</select> ` : '';
  h += row(hw.name, needsTxt(hw.needs), hw.cost, segOpts.length ? G.canInstallMod(S, 'hollow', segOpts[0]) : { ok: false, msg: '仕切り板がない' }, 'data-act="mod" data-kind="hollow"', sel) + `<tr><td colspan="3" class="mute" style="font-size:11px">${hw.note}</td></tr>`;
  const lk = CONFIG.mods.lock;
  h += row(lk.name, needsTxt(lk.needs), lk.cost, G.canInstallMod(S, 'lock'), 'data-act="mod" data-kind="lock"') + `<tr><td colspan="3" class="mute" style="font-size:11px">${lk.note}</td></tr>`;
  h += `</table><h3>部品を削る（材料もお金も要らない）</h3><div>`;
  for (const [p, name] of Object.entries(CONFIG.cutParts)) {
    h += t.cuts[p] ? `<span class="tag">${name}：削った</span> ` : `<button class="small" data-act="cut" data-kind="${p}">${name}を削る</button> `;
  }
  h += `</div><div class="mute" style="font-size:11px">1マスの隠し場所（1×1の品1つ）。目視では見えない。X線・犬・秤には反応する。</div>`;
  const fr = G.canCraftFakeDecl(S);
  h += `<h3>書類</h3><div>${CONFIG.fakeDecl.name}（${needsTxt(CONFIG.fakeDecl.needs)}）<button class="small" data-act="fakecraft" ${fr.ok ? '' : `disabled title="${esc(fr.msg)}"`}>作る</button>　手持ち ${S.fakeDeclStock}</div>
    <div class="mute" style="font-size:11px">${CONFIG.fakeDecl.note}（組織の信頼${CONFIG.fakeDecl.requiresOrgTrust}以上）</div></div>`;
  return h;
}

function devicesShopHtml() {
  let h = `<div class="panel"><h2>事前に確かめる機械</h2>`;
  for (const [k, d] of Object.entries(CONFIG.devices)) {
    h += S.devices[k] ? `<div class="req">${d.name}：据え付けてある</div>`
      : `<div class="req">${d.name}（${d.price}）<button class="small" data-act="device" data-kind="${k}" ${S.money < d.price ? 'disabled' : ''}>買う</button> <span class="mute">${d.note}</span></div>`;
  }
  return h + `<div class="mute" style="font-size:11px">匂いは事前に確かめられない。使えるのは隠れ家だけ。</div></div>`;
}

function fleaHtml() {
  const f = S.flea;
  let body;
  if (!f.offer) body = '<div class="mute">今日は出物がない。</div>';
  else {
    const td = CONFIG.trunks[f.offer];
    body = `<div>${trunkIcon(f.offer)} <b>${td.name}</b>　${td.w}×${td.h}×${td.layers}段　自重${td.selfWeight}　壁${td.wall}　区画${td.maxComps}　<b>${td.price}</b></div><div class="mute" style="font-size:11px">${td.note}</div>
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
  let h = selectedPanel() + `<div class="panel"><h2>当番：${od.name}</h2><div class="mute">${od.note || ''}</div></div>`;
  if (cp.stage === 'observe') {
    const src = CP.startSuspicionSources(S, cp.side, cp.officer, G.activeTrunk(S));
    const n = CP.startSuspicion(src);
    h += `<div class="panel"><h2>前の列</h2><div>${cp.preview.index + 1}段目に <b>${CONFIG.checks[cp.preview.check]}</b> を受けていた。</div>
      <div class="mute" style="font-size:12px">手順は3段。残り2段は分からない。</div></div>
      <div class="panel"><h2>疑い</h2>${meter(n)}<div class="req">${n ? '始まりから ' + n + '（' + src.join('・') + '）' : '0から始まる'}</div></div>
      <div class="panel"><h2>越えるか見送るか</h2>
        <div class="actions"><button class="primary" data-act="cross">越える</button>
        <button data-act="wait" ${CP.canWait(S) ? '' : 'disabled'}>見送る（一日待つ。残り${CONFIG.checkpoint.maxWaits - cp.waits}回）</button></div>
        <div class="mute" style="font-size:11px">見送ると当番・検査機・手順が引き直される。トランクの品の売値が1割下がり、頼みとノルマの期限が1日進む。</div></div>`;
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
  return `<div class="${l.kind}">${esc(l.text)}</div>`;
}

function resultRight() {
  const r = S.result || { lines: [] };
  let h = '';
  if (r.cp) {
    const o = { clean: '素通り', partial: '一部没収', arrest: '拘束' }[r.cp.outcome];
    h += `<div class="panel stamped"><h2>${CONFIG.sides[r.side].entering}検問の結果</h2>
      <div class="big-stamp ${r.cp.outcome}">${{ clean: '通過', partial: '没収', arrest: '拘束' }[r.cp.outcome]}</div>
      <div class="big ${r.cp.outcome === 'arrest' ? 'bad' : ''}">${o}${r.cp.marked ? '（目をつけられた）' : ''}</div>
      <div class="req">係官：${r.cp.officer}　最後の疑い ${r.cp.suspicion}</div>
      ${r.cp.confiscated.length ? `<div class="req">没収：${r.cp.confiscated.join('、')}</div>` : ''}
      ${r.cp.marked ? '<div class="req">この係官の次の検問では、疑いが1から始まる。</div>' : ''}
      <h3>窓口の記録</h3><div class="log">${(r.log || []).map(logLine).join('')}</div></div>`;
  }
  if (r.lines.length) h += `<div class="panel"><h2>${S.phase === 'resultEnemy' ? '家で' : '精算'}</h2>${r.lines.map((l) => `<div class="req">${esc(l)}</div>`).join('')}</div>`;
  if (S.end && (S.phase === 'end' || S.phase === 'resultHome' || S.phase === 'resultSkip')) return h + endPanel();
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

// ---------- 一画面の机：紙の束と、拡大して読む紙 ----------
// トランクのマスの大きさを、画面の大きさに合わせる（ページを縦に送らなくて済むように）
function fitCell(kind) {
  const t = G.activeTrunk(S);
  const td = t ? trunkDef(t) : { w: 5, h: 3, layers: 2 };
  const fb = t && falseBottoms(t).length ? 1 : 0;
  const cols = td.w * (td.layers + fb);
  const W = window.innerWidth, H = window.innerHeight;
  let areaW, areaH;
  if (W < 820) { areaW = W - 40; areaH = H * 0.32; }
  else if (kind === 'checkpoint') { areaW = W * 0.5; areaH = H * 0.26; }
  else { areaW = W - 2 * 210 - 40; areaH = H * 0.5; }
  const gaps = 70 + (td.layers + fb) * 26;
  const c = Math.max(18, Math.min(64, Math.floor(Math.min((areaW - gaps) / cols, areaH / (td.h + 1.2)))));
  document.documentElement.style.setProperty('--cell', c + 'px');
}

// 紙の束（机の端に置く小さな紙）。クリックで拡大して読む
function thumb(id, title, sum, attrs = '', cls = '') {
  return `<button class="thumb ${cls}${ui.open === id ? ' open' : ''}" data-act="open" data-paper="${id}" ${attrs}><span class="t-title">${title}</span><span class="t-sum">${sum}</span></button>`;
}

function paperBody(id) {
  const t = G.activeTrunk(S);
  switch (id) {
    case 'news': return newsPanel();
    case 'notice': return noticePanel() || '<div class="panel"><h2>公示</h2><div class="mute">ここには貼られていない。</div></div>';
    case 'requests': return requestsPanel();
    case 'forecast': return forecastPanel();
    case 'notebook': return notebookPanel();
    case 'market': return marketPanel();
    case 'shelf': return storagePanels();
    case 'bench': return workbenchHtml() + devicesShopHtml();
    case 'xray': return t ? devicesView(t) : '';
    case 'flea': return fleaHtml();
    case 'comp': return compPanel();
    case 'decl': return bottomPane();
    case 'ration': return `<div class="panel"><h2>配給</h2><div class="req">${esc(S.rationNote || '')}（机の上に置いた）</div></div>`;
    case 'cplog': {
      const log = S.phase === 'checkpoint' ? S.cp.log : S.result?.log || [];
      return `<div class="panel"><h2>窓口の記録</h2><div class="log">${log.map(logLine).join('') || '<div class="mute">まだ何もない。</div>'}</div></div>`;
    }
    case 'stake': return t ? `<div class="panel"><h2>このトランクにかけた額</h2>${stakeLine(t)}</div>` : '';
  }
  return '';
}

function readerHtml() {
  if (!ui.open) return '';
  const body = paperBody(ui.open);
  if (!body) { ui.open = null; return ''; }
  return `<div class="reader" data-act="close-reader"><div class="paper big">
    <button class="reader-close" data-act="close-reader">閉じる ×</button>${body}</div></div>`;
}

const shortMachines = (m) => ['xray', 'dog'].map((k) => (m?.[k] ? CONFIG.checks[k] : null)).filter(Boolean).join('・') || 'X線・犬なし';

// 準備画面：机の中央にトランク、左右に紙の束、手前に机の上の品と申告書と出発
function prepScene() {
  const side = G.currentSide(S);
  const t = G.activeTrunk(S);
  const home = side === 'home';
  const left = [];
  left.push(thumb('news', '新聞', `緊張度 ${S.tension}${S.phase === 'prepEnemy' && S.forecast?.shown ? '・明日の祖国の検問' : ''}`));
  if (home) left.push(thumb('notice', '公示（敵国の検問）', `明日：${shortMachines(S.forecast?.machines)}`));
  left.push(thumb('requests', '頼み・ノルマ', S.requests.length ? `${S.requests.length}件・最短 残り${Math.min(...S.requests.map((r) => r.days))}日` : 'なし'));
  if (D().forecast && t) {
    const rows = sideEffects(S, t);
    const warn = rows.filter((r) => !r.ok).length;
    left.push(thumb('forecast', '見立て表', warn ? `⚠ ${warn}つ` : '副作用なし', '', warn ? 'warn' : ''));
  }
  if (D().notebook) left.push(thumb('notebook', '係官の手帳', `${Object.keys(S.notebook || {}).length}人`));
  const right = [];
  right.push(thumb('market', home ? '闇市' : '自由市場', home ? `残り${G.blackBuysLeft(S)}品・財布 ${S.money}` : `財布 ${S.money}`));
  for (const st of G.storagesHere(S)) right.push(thumb('shelf', st.name, `${G.storageItems(S, st.id).length}/${st.capacity}（ここへドラッグ）`, `data-drop="storage:${st.id}"`));
  if (home) right.push(thumb('bench', '作業台', '改造・部品・書類・機械'));
  if (home && S.devices.xray && t) right.push(thumb('xray', 'X線の影', '真上から重ねた影'));
  if (S.phase === 'prepEnemy') right.push(thumb('flea', '蚤の市', S.flea?.offer ? CONFIG.trunks[S.flea.offer].name : '出物なし'));
  if (D().stakes && t) right.push(thumb('stake', 'かけた額', String(CP.trunkStake(S, t).total)));

  let center = trunkChooser();
  if (t) {
    const td = trunkDef(t);
    const extras = [];
    if (t.pocket) extras.push('ポケット');
    for (const [p, name] of Object.entries(CONFIG.cutParts)) if (t.cuts[p]) extras.push(name);
    if (t.lock) extras.push('隠し錠');
    center += `<div class="trunk-line">${trunkIcon(t.kind, falseBottoms(t).length ? ['doubleBottom'] : [])} <b>${td.name}</b>　自重${td.selfWeight}・壁${td.wall}・区画${allComps(t).length}/${td.maxComps}　<span class="mute">${td.note}${extras.length ? '　' + extras.join('・') : ''}　見覚え 敵${t.fam.enemy}/祖${t.fam.home}</span></div>`;
    if (G.atWorkbench(S)) {
      center += `<div class="modes"><button data-act="mode" data-mode="items" class="small ${ui.mode === 'items' ? 'primary' : ''}">品を置く</button><button data-act="mode" data-mode="segs" class="small ${ui.mode === 'segs' ? 'primary' : ''}">仕切りを置く</button>
        <span class="mute">${ui.mode === 'segs' ? '格子の線をクリック' : '区画の空いたところをクリックで加工'}</span></div>`;
    }
    center += trunkCaseHtml(t);
  } else center += '<div class="mute">トランクがない。</div>';

  const hand = G.handItems(S);
  const sum = G.declarationSummary(S);
  const chk = G.departCheck(S);
  const dest = G.destination(S);
  const declSum = sum ? `申告 ${sum.weight + sum.self}${home && S.devices.scale && t ? `／実際 ${CP.actualWeight(S, t)}` : ''}・${sum.items.length}品` : '—';
  return `<div class="desk-scene">
    <div class="top">${topBar()}</div>
    <div class="desk-main">
      <div class="stack left"><div class="where">${sceneName()}</div>${left.join('')}</div>
      <div class="desk-center">${center}</div>
      <div class="stack right">${right.join('')}${selectedPanel() ? `<div class="sel-card">${selectedPanel()}</div>` : ''}</div>
    </div>
    <div class="desk-front">
      <div class="hand-tray"><div class="tray-title">机の上${home && S.rationNote ? `<button class="link" data-act="open" data-paper="ration">配給の紙</button>` : ''}<span class="mute">（ドラッグでトランクへ。R か右クリックで回す）</span></div>
        <div class="list" data-drop="hand">${hand.map(chip).join('') || '<span class="mute">なし</span>'}</div></div>
      ${thumb('decl', `申告書（${CONFIG.sides[dest].entering}）`, declSum, '', 'decl-thumb')}
      <div class="depart-box">
        ${!chk.ok ? `<div class="bad">${esc(chk.msg)}</div>` : chk.discard ? `<div class="bad">机の上の${chk.discard}個は捨てていく</div>` : chk.store ? `<div class="mute">机の上の${chk.store}個は棚へ</div>` : ''}
        <button class="primary depart-btn" data-act="depart" ${chk.ok ? '' : 'disabled'}>${CONFIG.sides[dest].entering}検問へ</button>
      </div>
    </div>
  </div>`;
}

// リザルト：返ってきた結果の紙と精算の紙を机に置く
function resultScene() {
  const r = S.result || { lines: [] };
  let center = '';
  if (r.cp) {
    const o = { clean: '素通り', partial: '一部没収', arrest: '拘束' }[r.cp.outcome];
    center += `<div class="paper result-paper stamped"><h2>${CONFIG.sides[r.side].entering}検問の結果</h2>
      <div class="big-stamp ${r.cp.outcome}">${{ clean: '通過', partial: '没収', arrest: '拘束' }[r.cp.outcome]}</div>
      <div class="big ${r.cp.outcome === 'arrest' ? 'bad' : ''}">${o}${r.cp.marked ? '（目をつけられた）' : ''}</div>
      <div class="req">係官：${r.cp.officer}　最後の疑い ${r.cp.suspicion}</div>
      ${r.cp.confiscated.length ? `<div class="req">没収：${r.cp.confiscated.join('、')}</div>` : ''}
      ${r.cp.marked ? '<div class="req">この係官の次の検問では、疑いが1から始まる。</div>' : ''}
      <button class="link" data-act="open" data-paper="cplog">窓口の記録を読む</button></div>`;
  }
  if (r.lines.length) center += `<div class="paper result-paper"><h2>${S.phase === 'resultEnemy' ? '家で' : '精算'}</h2>${r.lines.map((l) => `<div class="req">${esc(l)}</div>`).join('')}</div>`;
  const ended = S.end && (S.phase === 'end' || S.phase === 'resultHome' || S.phase === 'resultSkip');
  if (ended) center += endPanel();
  let btn = '';
  if (!ended) {
    const label = S.phase === 'resultEnemy' ? (S.cp.arrested ? '送還される' : '敵国の市場へ') : S.skipNext ? '次の往復へ（動けない）' : '次の往復へ';
    btn = `<button class="primary depart-btn" data-act="${S.phase === 'resultEnemy' ? 'fromenemy' : 'next'}">${label}</button>`;
  }
  return `<div class="desk-scene result">
    <div class="top">${topBar()}</div>
    <div class="desk-main">
      <div class="stack left"><div class="where">${sceneName()}</div><div class="scene-line">${sceneLine()}</div>${thumb('news', '新聞', `緊張度 ${S.tension}`)}${thumb('requests', '頼み・ノルマ', `${S.requests.length}件`)}${D().notebook ? thumb('notebook', '係官の手帳', `${Object.keys(S.notebook || {}).length}人`) : ''}</div>
      <div class="desk-center result-center">${center}</div>
      <div class="stack right">${btn}</div>
    </div>
  </div>`;
}

// ---------- 検問所の場面（運び屋の目線） ----------
// 列で待つあいだは前の人の背中ごしに窓口を見る。窓口では係官と向き合い、カウンターの上で鞄が調べられる。
function faceHtml(id, scale) {
  const src = CONFIG.faces?.[id];
  if (!src) return '';
  return `<img class="face" src="${src}" width="${Math.round(160 * scale)}" height="${Math.round(180 * scale)}" alt="">`;
}

function checkpointScene() {
  const cp = S.cp;
  const od = CONFIG.officers[cp.officer];
  const queue = cp.stage === 'observe';
  const t = G.activeTrunk(S);
  const known = cp.side === 'enemy' || cp.machinesKnown;
  const lamps = ['lookShallow', 'scale', 'tap', 'xray', 'dog'].map((k) => `<span class="lamp ${known ? (cp.machines[k] ? 'on' : '') : 'unknown'}"><i></i>${CONFIG.checks[k].replace(/（.*）/, '')}${known ? '' : '？'}</span>`).join('');
  const last = [...cp.log].reverse().find((l) => ['step', 'action', 'arrest', 'event'].includes(l.kind));
  const startN = CP.startSuspicion(CP.startSuspicionSources(S, cp.side, cp.officer, t));
  const banned = bannedList(S, cp.side).map(banLabel);
  let h = `<div class="cp-wall">
    <div class="cp-side">
      ${thumb('notice', cp.side === 'enemy' ? '公示' : '掲示', `禁止：${banned.slice(0, 3).join('・')}${banned.length > 3 ? ` ほか${banned.length - 3}` : ''}`)}
      ${thumb('news', '新聞より', `緊張度 ${S.tension}`)}
      ${thumb('requests', '手帳：頼み', `${S.requests.length}件・財布 ${S.money}`)}
    </div>
    <div class="cp-booth ${queue ? 'far' : 'near'}">
      <div class="lampboard"><span class="lb-title">${CONFIG.sides[cp.side].entering}　${queue ? '今日' : '本日'}の検査機${known ? '' : '（分からない）'}</span>${lamps}</div>
      <div class="window"><div class="lamp-glow"></div>${faceHtml(cp.officer, queue ? 0.75 : 1.4)}${queue ? '<div class="ahead-person"></div>' : ''}</div>
      <div class="nameplate">${od.name}</div>
      ${queue ? '<div class="backs"><i class="b1"></i><i class="b2"></i></div>' : ''}
    </div>
    <div class="cp-side right">
      <div class="meter-plate"><span>${queue ? '始まりの疑い' : '係官の顔色'}</span>${meter(queue ? startN : cp.suspicion)}
        <div class="req">${queue ? (startN ? CP.startSuspicionSources(S, cp.side, cp.officer, t).join('・') : '何も言われていない') : `調べた段 ${cp.log.filter((l) => l.kind === 'step').length}　残り ${cp.queue.length}段`}</div></div>
      ${D().notebook ? thumb('notebook', '係官の手帳', `${Object.keys(S.notebook || {}).length}人`) : ''}
    </div>
  </div>`;
  h += `<div class="cp-subtitle">${queue ? `前の人が調べられている……${cp.preview.index + 1}段目は<b>${esc(CONFIG.checks[cp.preview.check])}</b>だった。` : esc(last ? spoken(last) : `「${CONFIG.sides[cp.side].entering}のか。鞄を載せろ。」`)}
    ${!queue && D().reasonLog && last?.text?.includes('【理由】') ? `<div class="reason">${esc(last.text.split('【理由】')[1])}</div>` : ''}</div>`;
  h += `<div class="cp-hands">
    <div class="cp-trunk ${queue ? 'at-feet' : 'on-counter'}">
      <div class="cp-label">${queue ? `足もとの鞄　<span class="mute">詰め直しは残り <b>${cp.movesLeft}</b> 手（ドラッグ。R か右クリックで回す）</span>` : 'カウンターの上の鞄'}</div>
      ${t ? trunkCaseHtml(t) : '<div class="mute">鞄はない。</div>'}
    </div>
    <div class="cp-papers">
      <div class="choices">${cpChoices()}</div>
      <div class="cp-thumbs">
        ${thumb('decl', '申告書（書き直せない）', (() => { const sm = G.declarationSummary(S); return sm ? `申告 ${sm.weight + sm.self}・${sm.items.length}品` : '—'; })())}
        ${thumb('cplog', '窓口の記録', `${cp.log.filter((l) => l.kind === 'step').length}段`)}
      </div>
    </div>
  </div>`;
  return h;
}

// 段を並べたトランク（革の鞄の中に格子）
function trunkCaseHtml(t) {
  const td = trunkDef(t);
  let h = `<div class="case"><span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span><div class="case-title">${td.name}</div><div class="layers">`;
  for (let l = 0; l < td.layers; l++) h += layerHtml(t, l);
  if (falseBottoms(t).length) h += fbHtml(t);
  h += '</div></div>';
  return h + hiddenSlotsHtml(t);
}

// 係官の言葉（字幕）
function spoken(l) {
  if (l.kind === 'arrest') return '「こっちへ来い。」';
  if (l.kind === 'action') return '（' + l.text.replace(/\s*疑い.*$/, '') + '）';
  if (l.kind === 'event') return '（' + l.text + '）';
  const lines = {
    lookShallow: '「上を開けろ。」', lookDeep: '「全部出せ。底までだ。」', xray: '「機械に通す。」', lookComp: '「そこを開けろ。」',
    scale: '「秤に載せろ。」', dog: '（犬が鞄の周りを嗅ぐ）', tap: '（係官が鞄を叩いて耳を寄せる）',
  };
  let s = lines[l.check] || '';
  if (l.found?.length) s += `　「……これは何だ。」　没収：${l.found.join('、')}`;
  else if (/合わない/.test(l.text)) s += '　「重さが合わんな。」';
  else if (/黒い影/.test(l.text)) s += '　「この黒いのは何だ。」';
  else if (/鈍い音|食い違う/.test(l.text)) s += '　「妙な音だ。」';
  else if (/吠えた/.test(l.text)) s += '　（犬が吠えた）';
  else s += '　「……よし。」';
  return s;
}

// 手に持った申告書（書き直せない）
function declPaperHtml(stamp = '') {
  const sum = G.declarationSummary(S);
  if (!sum) return '';
  const side = S.phase === 'checkpoint' ? S.cp.side : G.destination(S);
  return `<div class="paper decl-paper"><h3>申告書</h3><div class="sub">${CONFIG.sides[side].entering}</div>
    <table>${sum.items.map((i) => `<tr><td>${esc(itemName(i))}</td><td class="n">${itemDef(i).weight}</td></tr>`).join('') || '<tr><td>（記入なし）</td><td></td></tr>'}</table>
    <div class="total"><span>品 ${sum.weight}＋鞄 ${sum.self}</span><span>計 ${sum.weight + sum.self}</span></div>${stamp}</div>`;
}

// 手帳：頼み・気をつけること・窓口で聞こえたこと・財布
function cpNotebookHtml() {
  const cp = S.cp;
  const req = S.requests.map((r) => `${r.type === 'family' ? '家' : '組'}：${nm(r.kind)}（残${r.days}日）`);
  const heard = cp.log.filter((l) => l.kind !== 'start').map((l) => `<div class="heard ${l.kind}">${esc(l.text)}</div>`);
  return `<div class="paper notebook"><b>手帳</b><div>${req.join('<br>') || '頼みなし'}</div>
    <div class="money">財布 ${S.money}</div>
    ${heard.length ? `<div class="heard-list">${heard.join('')}</div>` : ''}</div>`;
}

function cpChoices() {
  const cp = S.cp;
  if (cp.stage === 'observe') {
    return `<button class="choice go" data-act="cross">列を進んで窓口へ<small>手順は3段。分かったのは前の人の1段だけ</small></button>
      <button class="choice" data-act="wait" ${CP.canWait(S) ? '' : 'disabled'}>今日は列を離れる<small>明日また並ぶ（残り${CONFIG.checkpoint.maxWaits - cp.waits}回）。当番と検査機が変わる。品の値が1割下がり、期限が1日進む</small></button>`;
  }
  if (CP.readyToFinish(S)) return `<button class="choice ${cp.arrested ? 'bad' : 'go'}" data-act="finish">${cp.arrested ? '連れて行かれる' : '申告書を受け取る'}</button>`;
  if (!cp.awaitAction) return '';
  const label = { none: '黙って待つ', docs: '家族の書類を見せる（疑い−1）', chat: '昔話を持ち出す（疑い−1）' };
  let h = '';
  for (const a of CP.availableActions(S)) {
    if (a.id === 'offer') for (const i of a.items) h += `<button class="choice bad" data-act="cpact" data-a="offer" data-id="${i.id}">自分から差し出す：${esc(nm(i.kind))}<small>疑い−1</small></button>`;
    else if (a.id === 'bribe') h += `<button class="choice" data-act="cpact" data-a="bribe">札を申告書に挟んで滑らせる${a.cost ? `（${a.cost}）` : ''}</button>`;
    else h += `<button class="choice" data-act="cpact" data-a="${a.id}">${label[a.id] || esc(a.label)}</button>`;
  }
  return h + `<div class="mute choice-note">${cp.queue.length ? 'このあと次の段へ' : '最後の段'}</div>`;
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
      h += `<label class="${can ? '' : 'mute'}"><input type="checkbox" data-act="declare" data-id="${i.id}" ${on ? 'checked' : ''} ${can ? '' : 'disabled'}> ${esc(itemName(i))}(${itemDef(i).weight})${can ? '' : '・禁制'}</label>`;
    }
    if (items.length) h += `<button class="small" data-act="declareall">禁制でない品をすべて書く</button>`;
    if (S.fakeDeclStock > 0 || t.fakeDecl) h += `<label><input type="checkbox" data-act="fakedecl" ${t.fakeDecl ? 'checked' : ''}> 偽の申告書を添える（残り${S.fakeDeclStock}）</label>`;
  } else {
    h += sum.items.map((i) => `<span>${esc(itemName(i))}(${itemDef(i).weight})</span>`).join(' ') || '<span class="mute">何も書いていない</span>';
  }
  h += `</div><div style="margin-top:4px">書いた品の重さ <b>${sum.weight}</b> ＋ トランクの自重 <b>${sum.self}</b> ＝ 申告の重さ <b>${sum.weight + sum.self}</b>
    <span class="mute" style="font-size:12px">（材料は禁制でなくても申告が要る。書かなかった品も、鉛張りの重さも秤には乗る）</span></div></div>`;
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
  if (e.target.closest('[data-item]') && el.dataset.act === 'comp') return; // 品のクリックは pointerup で扱う
  const act = el.dataset.act;
  const id = el.dataset.id ? Number(el.dataset.id) : null;
  if (['depart', 'cross', 'wait', 'finish', 'fromenemy', 'next', 'newgame', 'newrandom', 'trunk'].includes(act)) ui.open = null;
  switch (act) {
    case 'newgame': {
      const v = document.getElementById('seed')?.value || S.seed;
      return onNewGame(v);
    }
    case 'newrandom': return onNewGame(Math.random().toString(36).slice(2, 8));
    case 'mode': ui.mode = el.dataset.mode; return render();
    case 'seg': return run(G.toggleSegment(S, el.dataset.key));
    case 'comp': ui.comp = el.dataset.key; ui.selected = null; ui.open = 'comp'; return render();
    case 'open': ui.open = ui.open === el.dataset.paper ? null : el.dataset.paper; return render();
    case 'close-reader':
      if (e.target.closest('.paper.big') && !e.target.closest('.reader-close')) return;
      ui.open = null; return render();
    case 'proc': return run(G.applyProc(S, el.dataset.key, el.dataset.kind));
    case 'mod': {
      const arg = el.dataset.kind === 'hollow' ? document.getElementById('hollowSeg')?.value : undefined;
      return run(G.installMod(S, el.dataset.kind, arg));
    }
    case 'cut': return run(G.cutPart(S, el.dataset.kind));
    case 'remake': return run(G.remake(S, id, el.dataset.kind));
    case 'fakecraft': return run(G.craftFakeDecl(S));
    case 'device': return run(G.buyDevice(S, el.dataset.kind));
    case 'toggleScale': ui.showScale = !ui.showScale; return render();
    case 'toggleXray': ui.showXray = !ui.showXray; return render();
    case 'hide': {
      const sp = el.dataset.space;
      const dest = { t: 'trunk', space: sp };
      if (sp === 'cut') dest.part = el.dataset.arg;
      if (sp === 'hollow') dest.seg = el.dataset.arg;
      return run(G.moveItem(S, id, dest));
    }
    case 'buy': return run(G.buy(S, el.dataset.kind));
    case 'sell': ui.selected = null; return run(G.sell(S, id));
    case 'discard': ui.selected = null; return run(G.discard(S, id));
    case 'pack': return run(G.autoPack(S, id));
    case 'rotate': return run(G.rotateItem(S, id));
    case 'tohand': return run(G.moveItem(S, id, { t: 'hand' }));
    case 'tostore': return run(G.moveItem(S, id, { t: 'storage', id: el.dataset.store }));
    case 'trunk': ui.comp = null; return run(G.selectTrunk(S, id));
    case 'buytrunk': return run(G.buyTrunk(S));
    case 'declare': return run(G.toggleDeclare(S, id));
    case 'declareall': return run(G.declareAllLegal(S));
    case 'fakedecl': return run(G.toggleFakeDecl(S));
    case 'depart': {
      const chk = G.departCheck(S);
      if (chk.ok && chk.discard && !confirm(`机の上の品${chk.discard}個を捨てて出発する？`)) return;
      ui.selected = null; ui.comp = null; ui.showXray = false; ui.showScale = false;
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
  const onGrid = item.loc.t === 'trunk' && (item.loc.space === 'grid' || item.loc.space === 'fb') && el.classList.contains('item');
  if (onGrid) {
    gx = Math.floor((e.clientX - rect.left) / c);
    gy = Math.floor((e.clientY - rect.top) / c);
  }
  ui.drag = { id: item.id, sx: e.clientX, sy: e.clientY, gx, gy, rot: onGrid ? !!item.loc.rot : false, active: false, ok: canDragNow(item) };
});

document.addEventListener('pointermove', (e) => {
  const d = ui.drag;
  if (!d) return;
  if (!d.active && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 6 && d.ok) {
    d.active = true;
    ui.selected = d.id;
    const g = document.createElement('div');
    if (ui.open) { ui.open = null; document.querySelector('.reader')?.remove(); }
    g.className = 'ghost item ' + itemDef(S.items.find((i) => i.id === d.id)).cat;
    document.body.appendChild(g);
    d.ghost = g;
  }
  if (d.active) { d.x = e.clientX; d.y = e.clientY; drawGhost(); }
});

function dropTarget() {
  const d = ui.drag;
  const item = S.items.find((i) => i.id === d.id);
  const trunk = G.activeTrunk(S);
  if (trunk) {
    for (const grid of document.querySelectorAll('.grid[data-layer]')) {
      const r = grid.getBoundingClientRect();
      if (d.x >= r.left && d.x <= r.right && d.y >= r.top && d.y <= r.bottom) {
        const c = cell();
        const x = Math.floor((d.x - r.left - 3) / c) - d.gx;
        const y = Math.floor((d.y - r.top - 3) / c) - d.gy;
        const L = grid.dataset.layer;
        const dest = L === 'fb' ? { t: 'trunk', space: 'fb', x, y, rot: d.rot } : { t: 'trunk', space: 'grid', layer: Number(L), x, y, rot: d.rot };
        return { ...dest, ok: canPlace(S, trunk, item, dest), rect: r };
      }
    }
  }
  const under = document.elementsFromPoint(d.x, d.y).find((el) => el.dataset && el.dataset.drop);
  if (under) {
    const v = under.dataset.drop;
    if (trunk && v === 'pocket') return { t: 'trunk', space: 'pocket', ok: canPlace(S, trunk, item, { space: 'pocket' }), slot: v };
    if (trunk && v.startsWith('cut:')) return { t: 'trunk', space: 'cut', part: v.slice(4), ok: canPlace(S, trunk, item, { space: 'cut', part: v.slice(4) }), slot: v };
    if (trunk && v.startsWith('hollow:')) return { t: 'trunk', space: 'hollow', seg: v.slice(7), ok: canPlace(S, trunk, item, { space: 'hollow', seg: v.slice(7) }), slot: v };
    if (G.isPrep(S)) {
      if (v === 'hand') return { t: 'hand', ok: true, slot: v };
      if (v.startsWith('storage:')) return { t: 'storage', id: v.slice(8), ok: true, slot: v };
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
  if (t && t.slot) document.querySelector(`[data-drop="${t.slot}"]`)?.classList.add('drop-hover');
  if (t && t.rect) {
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
    ui.comp = null;
    render();
    return;
  }
  ui.drag = d;
  const t = dropTarget();
  ui.drag = null;
  if (!t) return render();
  const { ok: _ok, rect: _r, slot: _s, ...dest } = t;
  return run(G.moveItem(S, d.id, dest));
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
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key === 'r' || e.key === 'R') {
    if (rotateDrag()) return;
    const it = S && S.items.find((i) => i.id === ui.selected);
    if (it && it.loc.t === 'trunk' && canDragNow(it)) run(G.rotateItem(S, it.id));
  }
  if (e.key === 'Escape') { ui.selected = null; ui.comp = null; ui.open = null; render(); }
});

// 画面の大きさが変わったら描き直す（マスの大きさを合わせ直す）
let resizeTimer = null;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => S && render(), 150); });
