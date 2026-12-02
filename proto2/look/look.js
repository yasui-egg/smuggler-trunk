// 検問所の見た目の試し。遊びの中身は試作2（../src）をそのまま使い、見た目だけを机の上に置き直す。
// ?seed= で季を変えられる。詰め直し（ドラッグ）はこの試しでは省いている。
import { CONFIG } from '../src/config.js';
import * as G from '../src/game.js';
import { trunkDef, trunkItems, compartmentsOf, layerName, itemSize, parseSeg, itemDef } from '../src/grid.js';
import { itemBanned, bannedList, banLabel } from '../src/rules.js';

const CP = G.CP;
const stage = document.getElementById('stage');
const CELL = 46;
let S = null;
const params = new URLSearchParams(location.search);
let seed = params.get('seed') || 'look1';
// 係官の顔：灰市（ashpit）から仮に写した絵。?face=dot で自作のドット絵、?raw=1 で色を落とさずに出す
const FACES = { rules: 'faces/rules.jpg', dogman: 'faces/dogman.jpg', oldman: 'faces/oldman.jpg', young: 'faces/young.jpg' };
const useDot = params.get('face') === 'dot';
const raw = params.get('raw') === '1';
function faceHtml(id) {
  if (useDot || !FACES[id]) return sprite(OFFICER, PAL[id], 10);
  return `<img class="officer face${raw ? ' raw' : ''}" src="${FACES[id]}" width="192" height="216" alt="">`;
}

// ---------- ドット絵 ----------
// 文字1つが1ドット。'.' は透明。
const OFFICER = [
  '......cccccccc......',
  '....cccccccccccc....',
  '...cccccccbbccccc...',
  '..vvvvvvvvvvvvvvvv..',
  '....ssssssssssss....',
  '....hsssssssssss....',
  '....sseesssseess....',
  '....ssssssssssss....',
  '....sssssnnsssss....',
  '....ssmmmmmmmmss....',
  '.....ssssddsssss....',
  '......ssssssss......',
  '........ssss........',
  '....uuuuwwwwuuuu....',
  '..uuuuuuwwwwuuuuuu..',
  '.uuuuuuuuttuuuuuuuu.',
  '.uuyuuuuuttuuuuuyuu.',
  'uuuuuuuuuttuuuuuuuuu',
  'uuuuuuuuuuuuuuuuuuuu',
  'uuuuuuuuuuuuuuuuuuuu',
];
const PAL = {
  rules:  { c: '#3d4a5c', b: '#c9a24a', v: '#1d242e', s: '#d9b48f', h: '#d9b48f', e: '#1b1b1b', n: '#b98d68', m: '#d9b48f', d: '#8a4f3e', u: '#45546a', w: '#e8e2d0', t: '#7b2a26', y: '#c9a24a' },
  dogman: { c: '#4b5233', b: '#c9a24a', v: '#262a1a', s: '#c99c78', h: '#c99c78', e: '#1b1b1b', n: '#a87d5c', m: '#5a3b26', d: '#8a4f3e', u: '#56603b', w: '#ddd6c0', t: '#2f3320', y: '#c9a24a' },
  oldman: { c: '#5a4a3a', b: '#b08d4a', v: '#2b231b', s: '#dcb898', h: '#bfb8ad', e: '#1b1b1b', n: '#b9906e', m: '#d6d2c8', d: '#8a4f3e', u: '#6a5a44', w: '#e3dccb', t: '#3b2f22', y: '#b08d4a' },
  young:  { c: '#5e4b38', b: '#b08d4a', v: '#2f251b', s: '#e2bf9a', h: '#e2bf9a', e: '#1b1b1b', n: '#c39a76', m: '#e2bf9a', d: '#9a5544', u: '#735f47', w: '#ece6d6', t: '#3b2f22', y: '#b08d4a' },
};

function sprite(rows, pal, px) {
  const w = rows[0].length, h = rows.length;
  let r = '';
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch !== '.' && pal[ch]) r += `<rect x="${x}" y="${y}" width="1" height="1" fill="${pal[ch]}"/>`;
  }));
  return `<svg class="officer" viewBox="0 0 ${w} ${h}" width="${w * px}" height="${h * px}" shape-rendering="crispEdges">${r}</svg>`;
}

// ---------- 音（判を押す音だけ） ----------
let audio = null;
function thud(low = 90) {
  try {
    audio = audio || new AudioContext();
    const t = audio.currentTime;
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'square'; o.frequency.setValueAtTime(low * 2, t); o.frequency.exponentialRampToValueAtTime(low, t + 0.08);
    g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.13);
  } catch { /* 音が出せなくても続ける */ }
}

// ---------- 季を用意して検問所まで進める ----------
function setup() {
  S = G.newGame(seed);
  // 見た目の試し用に、禁制品を少し足して詰める
  for (const k of ['precision', 'watch']) S.items.push({ id: S.nextId++, kind: k, loc: { t: 'hand' }, valueMult: 1 });
  const t = G.activeTrunk(S);
  // 下段を仕切って区画を見せる
  for (let y = 0; y < 3; y++) G.toggleSegment(S, `1:v:2:${y}`);
  for (const i of [...S.items]) G.autoPack(S, i.id);
  G.declareAllLegal(S);
  G.depart(S, true);
  void t;
  render();
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const abbr = (k) => CONFIG.icons.items[k]?.abbr || CONFIG.items[k].name[0];
const machineNames = { lookShallow: '目視', scale: '秤', tap: '打診', xray: 'X線', dog: '犬' };

function render() {
  const cp = S.cp;
  const od = CONFIG.officers[cp.officer];
  const t = G.activeTrunk(S);
  const lastStep = [...cp.log].reverse().find((l) => l.kind === 'step' || l.kind === 'action' || l.kind === 'arrest');
  let h = '';

  // 窓口
  h += `<div class="booth">
    <div class="queue-note">${CONFIG.sides[cp.side].entering}検問　前の列：${cp.preview.index + 1}段目に${CONFIG.checks[cp.preview.check]}</div>
    <div class="queue">${[150, 130, 160, 120].map((ht) => `<div class="person" style="height:${ht}px"></div>`).join('')}</div>
    <div class="speech">${cp.stage === 'observe' ? '「次。」' : lastStep ? '「' + esc(shortLine(lastStep)) + '」' : ''}</div>
    <div class="window"><div class="lamp-glow"></div>${faceHtml(cp.officer)}</div>
    <div class="nameplate">${od.name}</div>
    <div class="panel-machines"><h3>本日の検査機</h3><div class="lamps">
      ${['lookShallow', 'scale', 'tap', 'xray', 'dog'].map((k) => {
        const known = cp.side === 'enemy' || cp.machinesKnown;
        const on = !!cp.machines[k];
        return `<div class="lamp ${known ? (on ? 'on' : '') : 'unknown'}"><i></i>${machineNames[k]}${known ? '' : '？'}</div>`;
      }).join('')}</div></div>
    <div class="meter">疑い${meterHtml(cp.stage === 'observe' ? CP.startSuspicion(CP.startSuspicionSources(S, cp.side, cp.officer, t)) : cp.suspicion)}</div>
  </div>`;

  // 机
  h += `<div class="desk">`;
  h += noticeHtml(cp.side);
  h += `<div class="paper clip"><b>新聞の切り抜き</b><br>${esc(S.news[S.news.length - 1]?.text || '')}</div>`;
  if (t) h += trunkHtml(t);
  h += slipsHtml();
  h += declHtml(t);
  h += memoHtml();
  h += controlsHtml();
  if (cp.stage === 'done') {
    const o = cp.outcome;
    h += `<div class="big-stamp ${o}">${{ clean: '通過', partial: '没収', arrest: '拘束' }[o]}</div>`;
  }
  h += `<div class="hint">見た目の試し：詰め直し（ドラッグ）は省いている　種 ${esc(seed)}</div>`;
  h += `</div>`;
  stage.innerHTML = h;
  fit();
}

function shortLine(l) {
  if (l.kind === 'arrest') return 'こっちへ来い。';
  if (l.kind === 'action') return l.text.replace(/疑い.*$/, '');
  return CONFIG.checks[l.check] + '。' + (l.found?.length ? '……これは何だ。' : '');
}

function meterHtml(n) {
  const max = CONFIG.checkpoint.arrestAt;
  let h = '<div class="bulbs">';
  for (let k = 1; k <= max; k++) h += `<div class="bulb ${n >= k ? 'on' : ''} ${k === max ? 'max' : ''}">${k === max ? '拘束' : k === CONFIG.checkpoint.escalateAt ? '追加' : k}</div>`;
  return h + '</div>';
}

function noticeHtml(side) {
  const list = bannedList(S, side).map(banLabel);
  return `<div class="paper notice"><div class="pin"></div><div class="redhead">公　示</div>
    <div class="sub">${CONFIG.sides[side].entering}ときの禁止品目</div>
    <ul>${list.map((n) => `<li>${esc(n)}</li>`).join('') || '<li>なし</li>'}</ul></div>`;
}

function trunkHtml(t) {
  const td = trunkDef(t);
  let h = `<div class="trunk"><div class="corner tl"></div><div class="corner tr"></div><div class="corner bl"></div><div class="corner br"></div>
    <div class="trunk-title">${td.name}</div><div class="trays">`;
  for (let l = 0; l < td.layers; l++) {
    h += `<div class="tray-wrap"><div class="tray-label">${layerName(t, l)}</div>
      <div class="tray" style="width:${td.w * CELL + 8}px;height:${td.h * CELL + 8}px"><div class="cellgrid"></div>`;
    for (const c of compartmentsOf(t, l).comps) {
      const p = t.procs[c.key];
      if (p === 'lead') h += `<div class="lined" style="left:${c.x * CELL}px;top:${c.y * CELL}px;width:${c.w * CELL}px;height:${c.h * CELL}px"></div>`;
      h += `<div class="comp-mark" style="left:${c.x * CELL + 3}px;top:${c.y * CELL + 1}px">${c.label}${p ? '・' + CONFIG.procs[p].mark : ''}</div>`;
    }
    for (const k of t.segs.filter((s) => s.startsWith(l + ':'))) {
      const { dir, x, y } = parseSeg(k);
      h += dir === 'v' ? `<div class="div" style="left:${x * CELL - 3}px;top:${y * CELL}px;width:6px;height:${CELL}px"></div>`
        : `<div class="div" style="left:${x * CELL}px;top:${y * CELL - 3}px;width:${CELL}px;height:6px"></div>`;
    }
    for (const i of trunkItems(S, t.id).filter((x) => x.loc.space === 'grid' && x.loc.layer === l)) {
      const { w, h: hh } = itemSize(i);
      const bad = itemBanned(S, i, S.cp.side);
      h += `<div class="it ${itemDef(i).cat}" style="left:${i.loc.x * CELL + 2}px;top:${i.loc.y * CELL + 2}px;width:${w * CELL - 4}px;height:${hh * CELL - 4}px" title="${esc(itemDef(i).name)}">
        ${bad ? '<span class="tag"></span>' : ''}${esc(abbr(i.kind))}<span class="w">${itemDef(i).weight}</span></div>`;
    }
    h += `</div></div>`;
  }
  return h + `</div></div>`;
}

function slipsHtml() {
  const cp = S.cp;
  const shown = cp.log.filter((l) => l.kind !== 'start').slice(-4);
  let h = '<div class="slips">';
  shown.forEach((l, k) => {
    const r = ((k * 37) % 7) - 3;
    const head = l.kind === 'step' ? CONFIG.checks[l.check] : l.kind === 'action' ? '窓口の手' : l.kind === 'arrest' ? '拘束' : '知らせ';
    const body = l.kind === 'step' ? l.text.replace(/^[^：]+：/, '') : l.text;
    const delta = body.match(/疑い [+−-]?\d+$/);
    h += `<div class="slip ${l.kind}${k === shown.length - 1 ? ' new' : ''}" style="top:${k * 22}px;--r:${r * 0.6}deg;z-index:${k}"><b>${esc(head)}</b>${esc(delta ? body.slice(0, delta.index) : body)}${delta ? `<span class="delta">${esc(delta[0])}</span>` : ''}</div>`;
  });
  return h + '</div>';
}

function declHtml(t) {
  const sum = G.declarationSummary(S);
  if (!sum) return '';
  return `<div class="paper decl"><h2>申告書</h2><div class="sub">${CONFIG.sides[S.cp.side].entering}</div>
    <table>${sum.items.map((i) => `<tr><td>${esc(itemDef(i).name)}${i.enemyMade ? '（敵国製）' : ''}</td><td class="n">${itemDef(i).weight}</td></tr>`).join('') || '<tr><td>（記入なし）</td><td></td></tr>'}</table>
    <div class="total"><span>品 ${sum.weight}＋鞄 ${sum.self}</span><span>計 ${sum.weight + sum.self}</span></div>
    <div class="sign">署名</div></div>`;
}

function memoHtml() {
  const cp = S.cp;
  const src = CP.startSuspicionSources(S, cp.side, cp.officer, G.activeTrunk(S));
  const req = S.requests.map((r) => `${r.type === 'family' ? '家' : '組'}：${CONFIG.items[r.kind].name}（残${r.days}日）`).join('<br>');
  return `<div class="paper memo"><span class="hand">メモ</span><br>${req || '頼みなし'}${src.length ? `<br>気をつけろ：${src.join('・')}` : ''}</div>`;
}

function controlsHtml() {
  const cp = S.cp;
  let h = '<div class="stamps">';
  if (cp.stage === 'observe') {
    h += `<button class="stamp-btn green" data-act="cross"><div class="handle"></div><span>窓口へ進む<small>手順は3段。分かるのは前の列の1段</small></span></button>
      <button class="stamp-btn" data-act="wait" ${CP.canWait(S) ? '' : 'disabled'}><div class="handle"></div><span>今日は見送る<small>残り${CONFIG.checkpoint.maxWaits - cp.waits}回。品の値が下がる</small></span></button>`;
  } else if (cp.stage === 'window' && CP.readyToFinish(S)) {
    h += `<button class="stamp-btn ${cp.arrested ? 'red' : 'green'}" data-act="finish"><div class="handle"></div><span>${cp.arrested ? '連行される' : '窓口を離れる'}</span></button>`;
  } else if (cp.stage === 'window' && cp.awaitAction) {
    for (const a of CP.availableActions(S)) {
      if (a.id === 'offer') for (const i of a.items) h += `<button class="ticket offer" data-act="cpact" data-a="offer" data-id="${i.id}">差し出す：${esc(itemDef(i).name)}</button>`;
      else h += `<button class="ticket" data-act="cpact" data-a="${a.id}">${esc(a.label)}</button>`;
    }
  } else if (cp.stage === 'done') {
    h += `<button class="stamp-btn" data-act="again"><div class="handle"></div><span>次の日へ<small>別の種で検問所をもう一度</small></span></button>`;
  }
  return h + '</div>';
}

stage.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const a = el.dataset.act;
  if (a === 'cross') { thud(); G.cpCross(S); }
  else if (a === 'wait') { G.cpWait(S); }
  else if (a === 'cpact') { thud(120); G.cpAct(S, el.dataset.a, el.dataset.id ? Number(el.dataset.id) : undefined); }
  else if (a === 'finish') { CP.finishCheckpoint(S); thud(60); }
  else if (a === 'again') { seed = seed.replace(/\d*$/, (n) => String((Number(n) || 0) + 1)); params.set('seed', seed); history.replaceState(null, '', '?' + params); return setup(); }
  render();
});

// 机を画面の幅に合わせる（高さが足りなければ縦に伸ばして見せる）
function fit() {
  const k = Math.min(window.innerWidth / 1280, Math.max(window.innerHeight / 800, window.innerWidth / 1280 * 0.6));
  stage.style.transform = `scale(${k})`;
  document.getElementById('fit').style.height = 800 * k + 'px';
}
window.addEventListener('resize', fit);

setup();
