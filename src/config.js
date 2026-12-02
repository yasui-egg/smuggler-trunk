// すべての数値はここに集める。遊んだあとに直すのはこのファイルだけでよいようにする。
// 「仮置き」と書いた値は、仕様で決まっていなかったため Claude が置いた値。README の一覧を参照。

export const CONFIG = {
  season: {
    rounds: 8,            // 一季 = 8往復
    startMoney: 100,
    startTension: 1,
    tensionMin: 0,
    tensionMax: 5,
    exposureLimit: 3,     // 正体露見度がこれに達すると季が終わる
    skipCountsAsRound: false, // 拘束の後で飛ばした往復を8往復に数えるか（数えないので季が1往復延びる）
  },

  trust: {
    start: { family: 2, org: 2 },
    min: 0,
    max: 5,
    familyDocsAt: 3,          // 敵国の検問で「書類」が使える
    familyDiscountAt: 4,      // 敵国の市場の買値が下がる
    familyDiscount: 0.1,
    orgFakeDeclAt: 3,         // 偽の申告書が作れる
    orgCutReducedAt: 4,       // 分け前が減る
  },

  // 組織の分け前（売上と、申告した材料の両方に使う。材料に1割を使うのは仮置き）
  cut: { normal: 0.2, reduced: 0.1 },

  requests: {
    maxTotal: 2,          // 家庭の頼みと組織のノルマを合わせて2つまで
    days: 6,              // 期限3往復 = 6日（1往復 = 検問2回 = 2日）。見送り1回で1日減る
    daysPerRound: 2,
    trustGain: 1,
    trustLoss: 1,
  },

  checkpoint: {
    steps: 3,             // 手順は3段
    repackMoves: 3,       // 詰め直しは3手まで
    maxWaits: 2,          // 見送りは1回の検問につき2回まで
    waitPriceMult: 0.9,   // 見送るたびに持っている品の売値が1割下がる
    escalateAt: 2,        // 疑いがこれになったら追加の検査
    arrestAt: 3,          // 疑いがこれになったら拘束
    arrestFinds: 2,       // 同じ検問で禁制品がこれだけ見つかったら拘束
    findSuspicion: 1,     // 禁制品・未申告の材料が見つかったときの疑い
    startSuspicionMode: 'sum', // 開始時の疑いの加算元が重なったとき 'sum'（足す）か 'max'（1のまま）
    startSuspicion: 1,    // 「疑いが1から始まる」の1
    markedAt: 2,          // この疑い以上で通過すると「目をつけられる」
    familiarAt: 2,        // 見覚えがこれ以上で疑いが1から
    defaultScaleTol: 2,
    leadBlobSuspicion: 1, // 仮置き：鉛箔の黒い塊はX線1回につき+1（品の数によらない）
    camouflageCans: 2,    // 金属の禁制品の上下左右に缶詰がこれ以上あると紛れる
    camouflageDetect: 0.5,
    scaleFailSuspicion: 1,
    tapHollowSuspicion: 1,
    offerRelief: 1,       // 差し出す
    docsRelief: 1,        // 書類
    chatRelief: 1,        // 雑談
    alertCap: 5,          // 警戒で上がる重みの上限
    homeDogWeight: 2,     // 祖国の犬の重み
  },

  // 検査の種類（表示名）。lookDeep は手順には出ず、追加検査でだけ行う。
  checks: {
    lookShallow: '目視（浅い）',
    lookDeep: '目視（深い）',
    xray: 'X線',
    scale: '秤',
    dog: '犬',
    tap: '打診',
  },
  procedureChecks: ['lookShallow', 'xray', 'scale', 'dog', 'tap'],

  // 検査機。always は常にある。minTension 以上で動く。belowChance は minTension 未満のときの検問ごとの確率。
  machines: {
    enemy: {
      lookShallow: { always: true },
      scale: { always: true },
      tap: { always: true },
      xray: { minTension: 1 },
      dog: { minTension: 2, belowChance: 0.5 },
    },
    home: {
      lookShallow: { always: true },
      scale: { always: true },
      tap: { always: true },
      dog: { minTension: 4 },
    },
  },

  sides: {
    enemy: { name: '敵国', entering: '敵国に入る' },
    home: { name: '祖国', entering: '祖国に入る' },
  },

  // 係官。weights の並びは 目視浅/X線/秤/犬/打診。
  officers: {
    rules: {
      name: '規則の係官', side: 'enemy',
      weights: { lookShallow: 2, xray: 2, scale: 2, dog: 1, tap: 1 },
      scaleTol: 2,
      fakeDeclCatch: 0.3, fakeDeclPenalty: 2,
      bribe: { type: 'raise', cost: 0, amount: 2 }, // 仮置き：敵国の賄賂は金を取らない
      note: '申告書を読む',
    },
    dogman: {
      name: '犬係の係官', side: 'enemy',
      weights: { lookShallow: 1, xray: 1, scale: 1, dog: 3, tap: 2 },
      scaleTol: 1,
      bribe: { type: 'raise', cost: 0, amount: 2 },
      note: '秤に厳しい',
    },
    oldman: {
      name: '顔なじみの老係官', side: 'home',
      weights: { lookShallow: 3, xray: 0, scale: 2, dog: 0, tap: 2 },
      scaleTol: 2,
      chat: true,
      bribe: { type: 'fixed', cost: 20, costStep: 10, relief: 1 }, // 値上がりは季のあいだ残る（仮置き）
      note: '雑談が効く',
    },
    young: {
      name: '若い係官', side: 'home',
      weights: { lookShallow: 2, xray: 0, scale: 2, dog: 0, tap: 3 },
      scaleTol: 2,
      bribe: { type: 'gamble', cost: 30, chance: 0.5, good: -1, bad: 1 },
      note: '',
    },
  },

  // 細工でかわした検査 → 警戒が上がる検査。
  // 係官はだまされたことに気づかない。細工で通した品を市場で売ると、往復の終わりに「出回っている」と新聞に載り、
  // その品を通した係官の、かわされた検査の重みが+1になる。
  alertMap: { leadFoil: 'xray', soap: 'dog', deodorizer: 'dog', silencer: 'tap', fakeDecl: 'scale' },

  // 品。w×h は 幅×高さ（仮置き：仕様の「1×2」を幅1・高さ2と読む。回せるので遊びには響かない）
  // cat: goods=運ぶ品 / cover=表向きの品 / material=材料 / craft=細工でできる品
  // origin: 買える側。sell は行き先で禁制のときの売値。
  items: {
    precision: { name: '精密部品', cat: 'goods', w: 1, h: 1, props: ['metal'], weight: 1, origin: 'home', buy: 20, sell: 45 },
    watch:     { name: '時計',     cat: 'goods', w: 1, h: 1, props: ['metal'], weight: 1, origin: 'home', buy: 30, sell: 60 },
    liquor:    { name: '酒',       cat: 'goods', w: 1, h: 2, props: ['look'],  weight: 3, origin: 'home', buy: 15, sell: 40 },
    furhat:    { name: '毛皮帽',   cat: 'goods', w: 2, h: 1, props: ['look'],  weight: 1, origin: 'home', buy: 10, sell: 25 },
    medicine:  { name: '薬',       cat: 'goods', w: 1, h: 1, props: ['smell'], weight: 1, origin: 'enemy', buy: 20, sell: 50 },
    record:    { name: 'レコード', cat: 'goods', w: 2, h: 2, props: ['look'],  weight: 1, origin: 'enemy', buy: 15, sell: 45 },
    jeans:     { name: 'ジーンズ', cat: 'goods', w: 2, h: 1, props: ['look'],  weight: 1, origin: 'enemy', buy: 15, sell: 40 },
    radio:     { name: 'ラジオ部品', cat: 'goods', w: 1, h: 2, props: ['metal'], weight: 2, origin: 'enemy', buy: 25, sell: 65 },
    magazine:  { name: '雑誌',     cat: 'goods', w: 1, h: 2, props: ['look'],  weight: 2, origin: 'enemy', buy: 5, sell: 20 },

    clothes:   { name: '衣類', cat: 'cover', w: 2, h: 1, props: [],        weight: 1, origin: 'both', buy: 5 },
    cans:      { name: '缶詰', cat: 'cover', w: 1, h: 1, props: ['metal'], weight: 2, origin: 'both', buy: 3 },
    soap:      { name: '石鹸', cat: 'cover', w: 1, h: 1, props: [],        weight: 1, origin: 'both', buy: 3 },

    lead:      { name: '鉛板',   cat: 'material', w: 1, h: 1, props: ['metal'], weight: 3, origin: 'enemy', buy: 15 },
    solvent:   { name: '溶剤',   cat: 'material', w: 1, h: 1, props: ['smell'], weight: 1, origin: 'enemy', buy: 10 },
    leather:   { name: '革',     cat: 'material', w: 2, h: 1, props: [],        weight: 1, origin: 'enemy', buy: 15 },
    forms:     { name: '書式',   cat: 'material', w: 1, h: 1, props: ['look'],  weight: 0, origin: 'enemy', buy: 10 },
    newpart:   { name: '新型部品', cat: 'material', w: 1, h: 1, props: ['metal'], weight: 1, origin: 'enemy', buy: 20 },

    // 仮置き：匂い消しの重さ・性質は仕様にないので 重さ0・性質なし
    deodorizer: { name: '匂い消し', cat: 'craft', w: 1, h: 1, props: [], weight: 0, uses: 3 },
  },

  propNames: { metal: '金属', look: '見た目', smell: '匂い' },
  catNames: { goods: '運ぶ品', cover: '表向き', material: '材料', craft: '細工' },

  unbannedSellMult: 0.6,   // 行き先で禁制でないときの売値
  resaleMult: 0.5,         // 表向きの品と材料は、どちらの市場でも買値のこの割合で売り戻せる（分け前は取られない：仮置き）

  // 禁止品目：その緊張度以上で禁止。キーは「入る側」。
  bans: {
    enemy: { precision: 0, watch: 2, liquor: 3, furhat: 4 },
    home: { record: 0, jeans: 0, radio: 1, medicine: 2, magazine: 3, forms: 2, lead: 4 },
  },

  trunks: {
    oldLeather: { name: '古い革鞄', w: 6, h: 4, selfWeight: 2, modSlots: 1, soapPower: 2, note: '石鹸1つで匂いを2つ打ち消す' },
    cloth: { name: '布の旅行鞄', w: 7, h: 3, selfWeight: 1, modSlots: 0, tapImmune: true, noDoubleBottom: true, note: '打診が効かない。二重底は付けられない' },
    metal: { name: '金属ケース', w: 5, h: 4, selfWeight: 4, modSlots: 2, xrayOpaque: true, xraySuspicion: 1, price: 70, note: 'X線で中が映らないが、X線で疑い+1' },
    fine: { name: '上等な鞄', w: 5, h: 5, selfWeight: 3, modSlots: 2, enemyNoDeepOnEscalate: true, homeStartSuspicion: 1, price: 80, note: '敵国では疑い2でも目視（深い）を足さない。祖国では疑いが1から' },
  },
  startingTrunks: ['oldLeather', 'cloth'],
  maxTrunks: 4,
  // トランクがすべてなくなったら、組織がこのトランクを貸し、組織の信頼が下がる
  loanTrunk: 'cloth',       // 仮置き：貸すトランクの種類
  loanTrustLoss: 1,
  flea: { noneChance: 0.25, offers: ['metal', 'fine'] },

  crafts: {
    leadFoil: { name: '鉛箔', needs: { lead: 1 }, kind: 'overlay', note: '品1つに重ねる。X線で見破られない。黒い塊で疑い+1' },
    deodorizer: { name: '匂い消し', needs: { solvent: 1 }, kind: 'item', note: '1×1。上下左右の匂いを打ち消す。検問3回で消える' },
    doubleBottom: { name: '二重底', needs: { newpart: 1, leather: 1 }, kind: 'mod', note: '底の段が隠し場所になる。打診で分かる' },
    silencer: { name: '消音材', needs: { leather: 1 }, kind: 'mod', note: '打診を無効にする' },
    fakeDecl: { name: '偽の申告書', needs: { forms: 1 }, kind: 'doc', requiresOrgTrust: 3, scaleTolBonus: 2, note: 'その検問で秤の許容+2' },
  },

  // 品とトランクのアイコン。image にパス（index.html からの相対）を書くとその画像に替わる。null なら仮のアイコン。
  // 画像は16×16か32×32の白黒PNGを想定。白黒の形を mask にして ink の色で塗る。imagePx の大きさで、ぼかさずに出す。
  // abbr（略字）・色はすべて仮置き。
  icons: {
    imagePx: 32,          // 画像を出す大きさ（16pxの画像なら2倍、32pxなら等倍）
    // 種類ごとの地の色と、画像を塗る色。落ち着いた少ない色数（仮置き）
    colors: {
      goods:    { bg: '#cfb27a', ink: '#3d2f17' },
      cover:    { bg: '#c4bca8', ink: '#35322a' },
      material: { bg: '#98a9ad', ink: '#1f2b2e' },
      craft:    { bg: '#a5ac86', ink: '#2a2e1c' },
      trunk:    { bg: '#8c7656', ink: '#f3ead8' },
    },
    banned: '#a8322a',    // 禁制品の枠の色
    // 角に出す性質の印（重さは数字で右下に出す）
    propMarks: { look: '目', metal: '金', smell: '匂' },
    hollowMark: '空',     // 二重底を付けたトランクの印
    items: {
      precision:  { abbr: '精', image: null },
      watch:      { abbr: '時', image: null },
      liquor:     { abbr: '酒', image: null },
      furhat:     { abbr: '帽', image: null },
      medicine:   { abbr: '薬', image: null },
      record:     { abbr: 'レコ', image: null },
      jeans:      { abbr: 'ジー', image: null },
      radio:      { abbr: 'ラジ', image: null },
      magazine:   { abbr: '誌', image: null },
      clothes:    { abbr: '衣', image: null },
      cans:       { abbr: '缶', image: null },
      soap:       { abbr: '鹸', image: null },
      lead:       { abbr: '鉛', image: null },
      solvent:    { abbr: '溶', image: null },
      leather:    { abbr: '革', image: null },
      forms:      { abbr: '書', image: null },
      newpart:    { abbr: '新', image: null },
      deodorizer: { abbr: '消', image: null },
    },
    trunks: {
      oldLeather: { abbr: '革鞄', image: null },
      cloth:      { abbr: '布', image: null },
      metal:      { abbr: '金属', image: null },
      fine:       { abbr: '上等', image: null },
    },
  },

  // 拠点の棚。敵国の家の棚（試作2以降）は、ここに { id:'enemyHome', side:'enemy', ... } を足せば画面と規則に出る。
  storages: [
    { id: 'hideout', name: '隠れ家の棚', side: 'home', capacity: 10 },
  ],

  events: [
    { id: 'speech', name: '演説', text: '指導者の演説。緊張度が上がった。', tension: 1 },
    { id: 'thaw', name: '雪解け', text: '会談が開かれた。緊張度が下がった。', tension: -1 },
    { id: 'defection', name: '亡命事件', text: '国境で亡命事件。次の往復は両側の検問で疑いが1から始まる。', tension: 1, nextRoundSuspicion: true },
    { id: 'shortage', name: '物資不足', text: 'の品不足。次の往復だけ売値が1.5倍。', shortageMult: 1.5 },
    { id: 'newXray', name: '新型X線', text: '敵国の検問に新型X線。以後、缶詰の紛れが効かない。', oncePerSeason: true },
    { id: 'amnesty', name: '恩赦', text: '恩赦が出た。緊張度が下がり、正体露見度も1下がった。', tension: -1, exposure: -1 },
  ],

  endings: {
    family: '愛を取った',
    org: '祖国を取った',
    both: 'どちらも守った',
    none: 'どちらも失った',
    exposure: '正体が露見した',
    familyZero: '家庭の信頼を失い、偽装が崩れた',
    orgZero: '組織に切られた',
  },
};
