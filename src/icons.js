// 品とトランクのアイコン。config.js の icons を読む。
// 画像が指定されていればそれを mask にして種類の色で塗り、なければ略字の仮アイコンを出す。
import { CONFIG } from './config.js';

const I = () => CONFIG.icons;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 設定の色を CSS 変数にする（--goods と --goods-ink など）。起動時に1回呼ぶ。
export function applyIconColors(root = document.documentElement) {
  for (const [cat, c] of Object.entries(I().colors)) {
    root.style.setProperty(`--${cat}`, c.bg);
    root.style.setProperty(`--${cat}-ink`, c.ink);
  }
  root.style.setProperty('--banned', I().banned);
}

function imageHtml(path) {
  const px = I().imagePx;
  return `<span class="icon-img" style="--icon:url('${esc(path)}');width:${px}px;height:${px}px"></span>`;
}

function itemIcon(kind) {
  return I().items[kind] || { abbr: CONFIG.items[kind].name.slice(0, 1), image: null };
}

function trunkIconDef(kind) {
  return I().trunks[kind] || { abbr: CONFIG.trunks[kind].name.slice(0, 1), image: null };
}

// 品の顔：画像か略字。角に性質の印、右下に重さ。
export function itemFace(kind) {
  const d = CONFIG.items[kind];
  const ic = itemIcon(kind);
  const marks = d.props.map((p) => I().propMarks[p] || '').join('');
  const face = ic.image ? imageHtml(ic.image) : `<span class="abbr">${esc(ic.abbr)}</span>`;
  return `<span class="face">${face}</span>` +
    (marks ? `<span class="marks" title="性質">${esc(marks)}</span>` : '') +
    `<span class="wt" title="重さ">${d.weight}</span>`;
}

// 1マス分の小さなアイコン（一覧・市場・頼み用）
export function miniIcon(kind, extraClass = '') {
  const d = CONFIG.items[kind];
  return `<span class="mini ${d.cat} ${extraClass}" title="${esc(d.name)}">${itemFace(kind)}</span>`;
}

// トランクのアイコン。二重底が付いていれば「空洞」の印を出す。
export function trunkIcon(kind, mods = []) {
  const ic = trunkIconDef(kind);
  const face = ic.image ? imageHtml(ic.image) : `<span class="abbr">${esc(ic.abbr)}</span>`;
  const hollow = mods.includes('doubleBottom') ? `<span class="marks" title="二重底">${esc(I().hollowMark)}</span>` : '';
  return `<span class="mini trunk" title="${esc(CONFIG.trunks[kind].name)}"><span class="face">${face}</span>${hollow}</span>`;
}
