// 見立て表（deepen.forecast〔仮〕）：今のトランクを組んだ結果として、規則から分かる副作用の一覧。
// 出さないもの：検査機が動くかどうか、確率で決まる結果、係官の重み、禁制品が見つかるかどうか。
import { CONFIG } from './config.js';
import { trunkDef, trunkItems, allComps, compItems, compName, itemCells, falseBottoms, layerItems } from './grid.js';
import { actualWeight, adjacentComps, declaredSet } from './checkpoint.js';

// 行：{ id, check, ok, text, comps:[区画key], link }  ok=true は打ち消しが成り立っている
export function sideEffects(state, trunk) {
  const td = trunkDef(trunk);
  const rows = [];
  let linkNo = 0;
  if (td.xrayOpaque) rows.push({ id: 'metalCase', check: 'xray', ok: false, text: `${td.name}：X線にかけると疑い+${td.xraySuspicion}`, comps: [] });
  // 鉛張り：真上・真下（ほかの段）の同じマスが全部缶詰なら紛れる
  for (const c of allComps(trunk).filter((x) => trunk.procs[x.key] === 'lead')) {
    const total = c.cells.length * (td.layers - 1);
    let cans = 0;
    const cansComps = new Set();
    for (let l = 0; l < td.layers; l++) {
      if (l === c.layer) continue;
      for (const i of layerItems(state, trunk, l).filter((x) => x.kind === 'cans')) {
        for (const [x, y] of itemCells(i)) if (c.cells.some(([cx, cy]) => cx === x && cy === y)) { cans++; cansComps.add(`${l}`); }
      }
    }
    const ok = td.layers > 1 && cans === total;
    const link = ok ? ++linkNo : null;
    const above = allComps(trunk).filter((o) => o.layer !== c.layer && o.x < c.x + c.w && c.x < o.x + o.w && o.y < c.y + c.h && c.y < o.y + o.h);
    rows.push({ id: 'lead', check: 'xray', ok, link, comps: ok ? [c.key, ...above.map((o) => o.key)] : [c.key],
      text: `${compName(trunk, c)}の鉛張り：X線で黒い影（疑い+${CONFIG.checkpoint.leadShadowSuspicion}）。真上・真下の${total}マスのうち缶詰は${cans}マス → ${ok ? '紛れる' : '紛れない'}` });
  }
  // 蝋封：隣に綿詰めがあれば鈍い音が消える
  for (const c of allComps(trunk).filter((x) => trunk.procs[x.key] === 'wax')) {
    const cotton = adjacentComps(trunk, c).filter((a) => trunk.procs[a.key] === 'cotton');
    const ok = cotton.length > 0 || !!td.tapImmune;
    const link = cotton.length ? ++linkNo : null;
    rows.push({ id: 'wax', check: 'tap', ok, link, comps: [c.key, ...cotton.map((a) => a.key)],
      text: `${compName(trunk, c)}の蝋封：打診で鈍い音（疑い+${CONFIG.checkpoint.waxThudSuspicion}）。` + (td.tapImmune ? '布の鞄は打診が効かない' : cotton.length ? `隣の${compName(trunk, cotton[0])}が綿詰め → 音が消える` : '隣に綿詰めなし') });
  }
  // 偽の底と壁の厚み
  const fbs = falseBottoms(trunk);
  if (fbs.length) {
    const ok = fbs.length <= td.wall || !!td.tapImmune;
    rows.push({ id: 'mismatch', check: 'tap', ok, comps: fbs.map((f) => f.key),
      text: `偽の底${fbs.length}つ／壁の厚み${td.wall} → ` + (td.tapImmune ? '布の鞄は打診が効かない' : ok ? '寸法は食い違わない' : `打診で寸法が食い違う（疑い+${CONFIG.checkpoint.falseBottomMismatchSuspicion}、偽の底まで見られる${trunk.lock ? '。隠し錠あり' : ''}）`) });
  }
  // 汚れ物：犬が反応すると疑い+1（蝋封の区画の中なら反応しない）
  const dirty = trunkItems(state, trunk.id).filter((i) => i.kind === 'dirty');
  if (dirty.length) {
    const inWax = (i) => i.loc.space === 'grid' && allComps(trunk).some((c) => trunk.procs[c.key] === 'wax' && compItems(state, trunk, c).includes(i));
    const out = dirty.filter((i) => !inWax(i));
    rows.push({ id: 'dirty', check: 'dog', ok: out.length === 0, comps: [],
      text: `汚れ物${dirty.length}つ：` + (out.length ? `犬が反応すると疑い+${CONFIG.checkpoint.dirtyDogSuspicion}` : '蝋封の中なので犬は反応しない') });
  }
  // 申告との重さの差
  if (!CONFIG.forecastOpts.weightNeedsScale || state.devices.scale) {
    const decl = declaredSet(state);
    const declW = trunkItems(state, trunk.id).filter((i) => decl.has(i.id)).reduce((a, i) => a + CONFIG.items[i.kind].weight, 0) + td.selfWeight;
    const diff = actualWeight(state, trunk) - declW;
    const bonus = trunk.fakeDecl ? CONFIG.fakeDecl.scaleTolBonus : 0;
    rows.push({ id: 'weight', check: 'scale', ok: Math.abs(diff) <= 1 + bonus, comps: [],
      text: `申告との重さの差：${diff > 0 ? '+' : ''}${diff}（秤の許容は係官しだい、±1〜2${bonus ? `。偽の申告書で+${bonus}` : ''}）` });
  }
  return rows;
}
