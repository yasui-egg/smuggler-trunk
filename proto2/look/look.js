// 検問所の見た目の試し。遊びの中身は試作2（../src）をそのまま使い、見た目だけを置き直す。
// 視点は運び屋の側。列で待つあいだは前の人の背中ごしに窓口を見て、窓口では係官と向き合う。
// ?seed= で季を変えられる。詰め直し（ドラッグ）はこの試しでは省いている。
import { CONFIG } from '../src/config.js';
import * as G from '../src/game.js';
import { trunkDef, trunkItems, compartmentsOf, layerName, itemSize, parseSeg, itemDef } from '../src/grid.js';
import { itemBanned, bannedList, banLabel } from '../src/rules.js';

const CP = G.CP;
const stage = document.getElementById('stage');
let S = null;
const params = new URLSearchParams(location.search);
let seed = params.get('seed') || 'look1';
// 係官の顔：灰市（ashpit）から仮に写した絵。?face=dot で自作のドット絵、?raw=1 で色を落とさずに出す
const FACES = { rules: 'faces/rules.jpg', dogman: 'faces/dogman.jpg', oldman: 'faces/oldman.jpg', young: 'faces/young.jpg' };
const useDot = params.get('face') === 'dot';
const raw = params.get('raw') === '1';
function faceHtml(id, scale) {
  if (useDot || !FACES[id]) return sprite(OFFICER, PAL[id], Math.round(10 * scale));
  return `<img class="officer face${raw ? ' raw' : ''}" src="${FACES[id]}" width="${Math.round(160 * scale)}" height="${Math.round(180 * scale)}" alt="">`;
}

// ---------- ドット絵（?face=dot のとき） ----------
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

// ---------- 音（判の音だけ） ----------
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
  for (const k of ['precision', 'watch']) S.items.push({ id: S.nextId++, kind: k, loc: { t: 'hand' }, valueMult: 1 });
  for (let y = 0; y < 3; y++) G.toggleSegment(S, `1:v:2:${y}`);
  for (const i of [...S.items]) G.autoPack(S, i.id);
  G.declareAllLegal(S);
  G.depart(S, true);
  render();
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const abbr = (k) => CONFIG.icons.items[k]?.abbr || CONFIG.items[k].name[0];
const machineNames = { lookShallow: '目視', scale: '秤', tap: '打診', xray: 'X線', dog: '犬' };

function render() {
  const cp = S.cp;
  const atWindow = cp.stage !== 'observe';
  stage.className = atWindow ? 'at-window' : 'in-queue';
  let h = '<div class="hall"></div>';
  h += lampboardHtml();
  h += noticeHtml(cp.side);
  h += `<div class="clip"><div class="pin"></div><b>掲示：新聞より</b><br>${esc(S.news[S.news.length - 1]?.text || '')}</div>`;
  h += atWindow ? windowSceneHtml() : queueSceneHtml();
  h += handsHtml();
  h += `<div class="hint">見た目の試し：運び屋の目線。詰め直し（ドラッグ）は省いている　種 ${esc(seed)}</div>`;
  stage.innerHTML = h;
  fit();
}

// 窓口の上の検査機のランプ
function lampboardHtml() {
  const cp = S.cp;
  const known = cp.side === 'enemy' || cp.machinesKnown;
  return `<div class="lampboard"><span class="lb-title">${CONFIG.sides[cp.side].entering}　本日の検査機</span>
    ${['lookShallow', 'scale', 'tap', 'xray', 'dog'].map((k) => `<span class="lamp ${known ? (cp.machines[k] ? 'on' : '') : 'unknown'}"><i></i>${machineNames[k]}${known ? '' : '？'}</span>`).join('')}</div>`;
}

function noticeHtml(side) {
  const list = bannedList(S, side).map(banLabel);
  return `<div class="notice"><div class="pin"></div><div class="redhead">公　示</div>
    <div class="sub">${CONFIG.sides[side].entering}ときの禁止品目</div>
    <ul>${list.map((n) => `<li>${esc(n)}</li>`).join('') || '<li>なし</li>'}</ul></div>`;
}

// 列で待つ：前の人の背中ごしに、遠くの窓口を見る
function queueSceneHtml() {
  const cp = S.cp;
  const od = CONFIG.officers[cp.officer];
  return `<div class="booth far">
      <div class="window"><div class="lamp-glow"></div>${faceHtml(cp.officer, 0.75)}</div>
      <div class="nameplate">${od.name}</div>
      <div class="counter-far"></div>
      <div class="ahead-person"></div>
    </div>
    <div class="caption">前の人が調べられている……${cp.preview.index + 1}段目は<b>${CONFIG.checks[cp.preview.check]}</b>だった。</div>
    <div class="back b1"></div><div class="back b2"></div><div class="back b3"></div>`;
}

// 窓口：係官と向き合い、カウンターの上でトランクが調べられる
function windowSceneHtml() {
  const cp = S.cp;
  const od = CONFIG.officers[cp.officer];
  const t = G.activeTrunk(S);
  const last = [...cp.log].reverse().find((l) => l.kind === 'step' || l.kind === 'action' || l.kind === 'arrest' || l.kind === 'event');
  let h = `<div class="booth near">
      <div class="window"><div class="lamp-glow"></div>${faceHtml(cp.officer, 1.45)}</div>
      <div class="nameplate">${od.name}</div>
    </div>
    <div class="subtitle">${last ? esc(spoken(last)) : `「${CONFIG.sides[cp.side].entering}のか。鞄を載せろ。」`}</div>
    <div class="meter"><span>係官の顔色</span>${meterHtml(cp.suspicion)}</div>
    <div class="counter"></div>`;
  if (t) h += `<div class="on-counter">${trunkHtml(t, 38)}</div>`;
  else h += `<div class="on-counter empty">鞄は奥へ運ばれていった。</div>`;
  if (cp.stage === 'done' && cp.arrested) h += `<div class="guards">両脇に、制服が二人立った。</div>`;
  return h;
}

// 係官の言葉（字幕）
function spoken(l) {
  if (l.kind === 'arrest') return '「こっちへ来い。」';
  if (l.kind === 'action') return '（' + l.text.replace(/\s*疑い.*$/, '') + '）';
  if (l.kind === 'event') return '（' + l.text + '）';
  const lines = {
    lookShallow: '「上を開けろ。」', lookDeep: '「全部出せ。底までだ。」', xray: '「機械に通す。」',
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

function meterHtml(n) {
  const max = CONFIG.checkpoint.arrestAt;
  let h = '<div class="bulbs">';
  for (let k = 1; k <= max; k++) h += `<div class="bulb ${n >= k ? 'on' : ''} ${k === max ? 'max' : ''}">${k === max ? '拘束' : k === CONFIG.checkpoint.escalateAt ? '追加' : k}</div>`;
  return h + '</div>';
}

function trunkHtml(t, CELL) {
  const td = trunkDef(t);
  let h = `<div class="trunk"><div class="corner tl"></div><div class="corner tr"></div><div class="corner bl"></div><div class="corner br"></div>
    <div class="trunk-title">${td.name}</div><div class="trays">`;
  for (let l = 0; l < td.layers; l++) {
    h += `<div class="tray-wrap"><div class="tray-label">${layerName(t, l)}</div>
      <div class="tray" style="width:${td.w * CELL + 8}px;height:${td.h * CELL + 8}px;--cell:${CELL}px"><div class="cellgrid"></div>`;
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

// 手もと：（列では）足もとのトランク、手の申告書、手帳、選べる手
function handsHtml() {
  const cp = S.cp;
  const t = G.activeTrunk(S);
  let h = '<div class="hands">';
  if (cp.stage === 'observe' && t) h += `<div class="at-feet">${trunkHtml(t, 34)}<div class="feet-label">足もとの鞄（列のあいだに3手まで詰め直せる）</div></div>`;
  h += declHtml();
  h += notebookHtml();
  h += choicesHtml();
  return h + '</div>';
}

function declHtml() {
  const sum = G.declarationSummary(S);
  const cp = S.cp;
  if (!sum) return '';
  let stamp = '';
  if (cp.stage === 'done') stamp = `<div class="big-stamp ${cp.outcome}">${{ clean: '通過', partial: '没収', arrest: '拘束' }[cp.outcome]}</div>`;
  return `<div class="decl${cp.stage === 'done' ? ' returned' : ''}"><h2>申告書</h2><div class="sub">${CONFIG.sides[cp.side].entering}</div>
    <table>${sum.items.map((i) => `<tr><td>${esc(itemDef(i).name)}${i.enemyMade ? '（敵国製）' : ''}</td><td class="n">${itemDef(i).weight}</td></tr>`).join('') || '<tr><td>（記入なし）</td><td></td></tr>'}</table>
    <div class="total"><span>品 ${sum.weight}＋鞄 ${sum.self}</span><span>計 ${sum.weight + sum.self}</span></div>
    <div class="sign">署名　<span class="hand">（自分の字）</span></div>${stamp}</div>`;
}

// 手帳：頼みと、窓口で聞こえたことを書き留める
function notebookHtml() {
  const cp = S.cp;
  const req = S.requests.map((r) => `${r.type === 'family' ? '家' : '組'}：${CONFIG.items[r.kind].name}（残${r.days}日）`);
  const src = CP.startSuspicionSources(S, cp.side, cp.officer, G.activeTrunk(S));
  const heard = cp.log.filter((l) => l.kind === 'step').map((l) => `${CONFIG.checks[l.check]}${l.found?.length ? '…取られた' : ''}${l.delta > 0 ? ' ✕' : ''}`);
  return `<div class="notebook"><div class="ring"></div>
    <b>手帳</b>
    <div>${req.join('<br>') || '頼みなし'}</div>
    ${src.length ? `<div class="warn">気をつけろ：${src.join('・')}</div>` : ''}
    ${heard.length ? `<div class="heard">窓口：${heard.join(' → ')}</div>` : ''}
    <div class="money">財布 ${S.money}</div></div>`;
}

function choicesHtml() {
  const cp = S.cp;
  let h = '<div class="choices">';
  if (cp.stage === 'observe') {
    h += `<button class="choice go" data-act="cross">列を進んで窓口へ<small>手順は3段。分かったのは前の人の1段だけ</small></button>
      <button class="choice" data-act="wait" ${CP.canWait(S) ? '' : 'disabled'}>今日は列を離れる<small>明日また並ぶ（残り${CONFIG.checkpoint.maxWaits - cp.waits}回）。品の値が下がる</small></button>`;
  } else if (CP.readyToFinish(S)) {
    h += `<button class="choice ${cp.arrested ? 'bad' : 'go'}" data-act="finish">${cp.arrested ? '連れて行かれる' : '申告書を受け取る'}</button>`;
  } else if (cp.awaitAction) {
    const label = { none: '黙って待つ', docs: '家族の書類を見せる', chat: '昔話を持ち出す' };
    for (const a of CP.availableActions(S)) {
      if (a.id === 'offer') for (const i of a.items) h += `<button class="choice bad" data-act="cpact" data-a="offer" data-id="${i.id}">自分から差し出す：${esc(itemDef(i).name)}</button>`;
      else if (a.id === 'bribe') h += `<button class="choice" data-act="cpact" data-a="bribe">札を申告書に挟んで滑らせる${a.cost ? `（${a.cost}）` : ''}</button>`;
      else h += `<button class="choice" data-act="cpact" data-a="${a.id}">${label[a.id] || esc(a.label)}</button>`;
    }
  } else if (cp.stage === 'done') {
    h += `<button class="choice" data-act="again">次の日へ<small>別の種で、もう一度列に並ぶ</small></button>`;
  }
  return h + '</div>';
}

stage.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const a = el.dataset.act;
  if (a === 'cross') { G.cpCross(S); }
  else if (a === 'wait') { G.cpWait(S); }
  else if (a === 'cpact') { G.cpAct(S, el.dataset.a, el.dataset.id ? Number(el.dataset.id) : undefined); }
  else if (a === 'finish') { CP.finishCheckpoint(S); thud(60); }
  else if (a === 'again') { seed = seed.replace(/\d*$/, (n) => String((Number(n) || 0) + 1)); params.set('seed', seed); history.replaceState(null, '', '?' + params); return setup(); }
  render();
});

// 1280×800 を画面の幅に合わせる
function fit() {
  const k = Math.min(window.innerWidth / 1280, Math.max(window.innerHeight / 800, window.innerWidth / 1280 * 0.6));
  stage.style.transform = `scale(${k})`;
  document.getElementById('fit').style.height = 800 * k + 'px';
}
window.addEventListener('resize', fit);

setup();
