// 試作2：すべての数値はここに集める。遊んだあとに直すのはこのファイルだけでよいようにする。
// 〔仮〕＝仕様書の〔仮〕。「仮置き」＝仕様で決まっていなかったため Claude が置いた値（README の一覧を参照）。
// 印のないものは試作1仕様のまま（2026-12-02 の決定を含む）。

export const CONFIG = {
  season: {
    rounds: 8,
    startMoney: 100,
    startTension: 1,
    tensionMin: 0,
    tensionMax: 5,
    exposureLimit: 3,
    skipCountsAsRound: false, // 拘束の後で飛ばした往復は8往復に数えない（12/2の決定）
  },

  trust: {
    start: { family: 2, org: 2 },
    min: 0,
    max: 5,
    familyDocsAt: 3,
    familyDiscountAt: 4,
    familyDiscount: 0.1,
    orgFakeDeclAt: 3,
    orgCutReducedAt: 4,
    orgRationBonusAt: 4,      // 配給が1品増える
  },

  cut: { normal: 0.2, reduced: 0.1 },

  requests: {
    maxTotal: 2,              // 家庭の頼みと組織のノルマを合わせて2つまで（12/2の決定）
    days: 6,                  // 期限3往復 = 6日（12/2の決定）
    daysPerRound: 2,
    trustGain: 1,
    trustLoss: 1,
    // 組織のノルマで持ち帰る材料（蝋・綿・板材は入れない。相談して決定）
    orgMaterials: ['lead', 'solvent', 'leather', 'forms', 'newpart'],
  },

  // 配給（祖国）と市場
  ration: {
    count: 4,
    bonus: 1,
    // 配給表と重み。瓶詰めは試作2で足した（重み3）
    table: { precision: 3, watch: 1, liquor: 3, furhat: 3, clothes: 4, cans: 4, soap: 4, jar: 3 },
  },
  blackMarket: { buysPerRound: 1, buyMult: 2 }, // 祖国の品は1往復1品だけ、買値の2倍で
  freeMarket: { drift: 0.2 },                    // 敵国の買値・売値は往復ごとに品ごとに±2割

  checkpoint: {
    steps: 3,
    repackMoves: 3,
    maxWaits: 2,
    waitPriceMult: 0.9,
    escalateAt: 2,
    arrestAt: 3,
    arrestFinds: 2,
    findSuspicion: 1,
    startSuspicionMode: 'sum',  // 12/2の決定
    startSuspicion: 1,
    markedAt: 2,
    familiarAt: 2,
    defaultScaleTol: 2,
    camouflageDetect: 0.5,      // 缶詰の紛れ：見破られる確率
    scaleFailSuspicion: 1,
    offerRelief: 1,
    docsRelief: 1,
    chatRelief: 1,
    alertCap: 5,
    homeDogWeight: 2,
    leadShadowSuspicion: 1,     // 鉛張りの黒い影（区画ごと。仮置き）
    waxThudSuspicion: 1,        // 蝋封の鈍い音（打診1回につき1。仮置き）
    falseBottomMismatchSuspicion: 1,
    lockDeepReach: 0.4,         // 隠し錠：寸法が食い違っても深い目視が偽の底に届く確率〔仮〕
    jarSkipChance: 0.5,         // 割れ物：深い目視が真下を見ない確率〔仮〕
    jarBreakChance: 0.2,        // 割れ物：検問ごとに瓶詰め1つが割れる確率〔仮〕
    dirtyDogSuspicion: 1,       // 汚れ物に犬が反応（犬1回につき1。仮置き）
    fakePlateCatch: 0.3,        // 偽物の流通のあと、祖国の目視でX線盤を見破る確率〔仮〕
  },

  checks: {
    lookShallow: '目視（浅い）',
    lookDeep: '目視（深い）',
    xray: 'X線',
    scale: '秤',
    dog: '犬',
    tap: '打診',
  },
  procedureChecks: ['lookShallow', 'xray', 'scale', 'dog', 'tap'],

  // 検査機。always は毎回ある。minTension 以上で「動く候補」になり、候補は検問ごとに dayChance で動く。
  machines: {
    dayChance: 0.4,             // 〔仮〕遊んでから直す
    homeNewsChance: 0.5,        // 祖国側の検査機が新聞に出る確率〔仮〕
    enemy: {
      lookShallow: { always: true },
      scale: { always: true },
      tap: { always: true },
      xray: { minTension: 1 },
      dog: { minTension: 2 },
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

  officers: {
    rules: {
      name: '規則の係官', side: 'enemy',
      weights: { lookShallow: 2, xray: 2, scale: 2, dog: 1, tap: 1 },
      scaleTol: 2,
      fakeDeclCatch: 0.3, fakeDeclPenalty: 2,
      bribe: { type: 'raise', cost: 0, amount: 2 },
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
      bribe: { type: 'fixed', cost: 20, costStep: 10, relief: 1 },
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

  // 警戒：細工でかわした検査 → 重みが上がる検査（仕様6.1の対応表）。
  // 上がる時機は試作1の決定のまま：かわした品に跡が残り、その品を市場で売ると往復の終わりに上がる。
  alertMap: {
    lead: 'xray',
    wax: 'dog', soap: 'dog', dirty: 'dog',
    cotton: 'tap', falseBottom: 'tap', lock: 'tap', cut: 'tap', hollow: 'tap', pocket: 'tap',
    fakeDecl: 'scale',
    jar: 'lookShallow',
  },

  // 品。w×h は真上から見た 幅×奥行き。thin＝薄い品〔仮〕。
  // cat: goods=運ぶ品 / cover=表向きの品 / material=材料 / made=作業台で作る品
  // origin: home=祖国（配給・闇市）/ enemy=敵国（自由市場）/ both=両方
  items: {
    precision: { name: '精密部品', cat: 'goods', w: 1, h: 1, props: ['metal'], weight: 1, origin: 'home', buy: 20, sell: 45 },
    watch:     { name: '時計',     cat: 'goods', w: 1, h: 1, props: ['metal'], weight: 1, origin: 'home', buy: 30, sell: 60 },
    liquor:    { name: '酒',       cat: 'goods', w: 1, h: 2, props: ['look'],  weight: 3, origin: 'home', buy: 15, sell: 40 },
    furhat:    { name: '毛皮帽',   cat: 'goods', w: 2, h: 1, props: ['look'],  weight: 1, origin: 'home', buy: 10, sell: 25 },
    medicine:  { name: '薬',       cat: 'goods', w: 1, h: 1, props: ['smell'], weight: 1, origin: 'enemy', buy: 20, sell: 50 },
    record:    { name: 'レコード', cat: 'goods', w: 2, h: 2, props: ['look'],  weight: 1, origin: 'enemy', buy: 15, sell: 45, thin: true },
    jeans:     { name: 'ジーンズ', cat: 'goods', w: 2, h: 1, props: ['look'],  weight: 1, origin: 'enemy', buy: 15, sell: 40 },
    radio:     { name: 'ラジオ部品', cat: 'goods', w: 1, h: 2, props: ['metal'], weight: 2, origin: 'enemy', buy: 25, sell: 65 },
    magazine:  { name: '雑誌',     cat: 'goods', w: 1, h: 2, props: ['look'],  weight: 2, origin: 'enemy', buy: 5, sell: 20, thin: true },

    clothes:   { name: '衣類',   cat: 'cover', w: 2, h: 1, props: [],        weight: 1, origin: 'both', buy: 5 },
    cans:      { name: '缶詰',   cat: 'cover', w: 1, h: 1, props: ['metal'], weight: 2, origin: 'both', buy: 3 },
    soap:      { name: '石鹸',   cat: 'cover', w: 1, h: 1, props: [],        weight: 1, origin: 'both', buy: 3 },
    jar:       { name: '瓶詰め', cat: 'cover', w: 1, h: 1, props: [],        weight: 2, origin: 'both', buy: 4 },

    lead:      { name: '鉛板',   cat: 'material', w: 1, h: 1, props: ['metal'], weight: 3, origin: 'enemy', buy: 15 },
    wax:       { name: '蝋',     cat: 'material', w: 1, h: 1, props: [],        weight: 1, origin: 'enemy', buy: 5 },
    cotton:    { name: '綿',     cat: 'material', w: 2, h: 1, props: [],        weight: 1, origin: 'enemy', buy: 3 },
    board:     { name: '板材',   cat: 'material', w: 2, h: 1, props: [],        weight: 2, origin: 'enemy', buy: 8 },
    leather:   { name: '革',     cat: 'material', w: 2, h: 1, props: [],        weight: 1, origin: 'enemy', buy: 15 },
    forms:     { name: '書式',   cat: 'material', w: 1, h: 1, props: ['look'],  weight: 0, origin: 'enemy', buy: 10, thin: true },
    solvent:   { name: '溶剤',   cat: 'material', w: 1, h: 1, props: ['smell'], weight: 1, origin: 'enemy', buy: 10 },
    newpart:   { name: '新型部品', cat: 'material', w: 1, h: 1, props: ['metal'], weight: 1, origin: 'enemy', buy: 20 },

    // 作業台で作る品
    dirty:     { name: '汚れ物', cat: 'made', w: 2, h: 1, props: ['smell'], weight: 1, from: 'clothes' },
    // X線盤：レコードから作る。祖国で禁制にならない。売値はレコードの7割（祖国の闇市で売る）
    xplate:    { name: 'X線盤', cat: 'made', w: 2, h: 2, props: [], weight: 1, thin: true, from: 'record', sellOf: 'record', sellMult: 0.7 },
  },

  propNames: { metal: '金属', look: '見た目', smell: '匂い' },
  catNames: { goods: '運ぶ品', cover: '表向き', material: '材料', made: '作った品' },

  unbannedSellMult: 0.6,
  resaleMult: 0.5,          // 表向きの品と材料は買値の5割で売り戻せる（12/2の決定。分け前なし：仮置き）

  // 禁止品目：その緊張度以上で禁止。キーは「入る側」。coverEnemy＝敵国製の表向きの品（汚れ物も含む）
  bans: {
    enemy: { precision: 0, watch: 3, liquor: 5 },
    home: { record: 0, jeans: 0, radio: 1, medicine: 2, magazine: 2, forms: 2, coverEnemy: 3, solvent: 3, lead: 4 },
  },

  // トランク。layers 段 × w × h（真上から見た格子）。wall＝壁の厚み、maxComps＝区画の上限〔仮〕
  trunks: {
    oldLeather: { name: '古い革鞄', layers: 2, w: 5, h: 3, selfWeight: 2, wall: 1, maxComps: 4, soapPower: 2, note: '石鹸1つで匂いを2つ打ち消す' },
    cloth: { name: '布の旅行鞄', layers: 2, w: 5, h: 3, selfWeight: 1, wall: 0, maxComps: 2, tapImmune: true, noFalseBottom: true, note: '打診が効かない。偽の底は付けられない' },
    metal: { name: '金属ケース', layers: 2, w: 5, h: 3, selfWeight: 4, wall: 1, maxComps: 6, xrayOpaque: true, xraySuspicion: 1, price: 70, note: 'X線で中が映らないが、X線にかけると疑い+1' },
    fine: { name: '上等な鞄', layers: 2, w: 5, h: 3, selfWeight: 3, wall: 2, maxComps: 6, enemyNoDeepOnEscalate: true, homeStartSuspicion: 1, price: 80, note: '敵国では疑い2でも目視（深い）を足さない。祖国では疑いが1から' },
    trunk3: { name: '三段の行李', layers: 3, w: 4, h: 3, selfWeight: 3, wall: 1, maxComps: 7, price: 80, note: '1段4×3の3段' }, // 値段80は〔仮〕
  },
  maxCompsPerLayer: 3,
  startingTrunks: ['oldLeather', 'cloth'],
  maxTrunks: 4,
  flea: { noneChance: 0.25, offers: ['metal', 'fine', 'trunk3'] },
  loanTrunk: 'cloth',       // トランクをすべて失ったら組織が貸す（12/2の決定。種類は仮置き）
  loanTrustLoss: 1,

  // 区画の加工（1区画に1つ）
  procs: {
    lead: { name: '鉛張り', mark: '鉛', needs: { lead: 'perTwoCells' }, note: '区画の中の金属がX線に映らない。黒い影で疑い+1。1マスごとに重さ+1' },
    wax: { name: '蝋封', mark: '蝋', needs: { wax: 1 }, note: '区画の匂いが漏れない。打診で鈍い音（疑い+1）。隣が綿詰めなら消える' },
    cotton: { name: '綿詰め', mark: '綿', needs: { cotton: 1 }, emptyOnly: true, note: '隣の区画の異音を消す。品は入れられない' },
    falseBottom: { name: '偽の底', mark: '底', needs: { board: 1 }, bottomOnly: true, note: '下段の区画の下に同じ広さの隠し段（薄い品だけ）。壁の厚みを1使う' },
  },
  leadWeightPerCell: 1,

  // 改造（区画の上限には数えない）
  mods: {
    pocket: { name: '蓋裏のポケット', needs: { leather: 1 }, cost: 0, capacity: 2, note: '薄い品2つまで。目視では見えない。X線と犬には反応する' },
    hollow: { name: '中空の仕切り板', needs: { board: 1 }, cost: 20, note: '仕切り板1枚に薄い品1つ。目視と打診では見つからない。X線には映る' },
    lock: { name: '隠し錠', needs: { newpart: 1 }, cost: 40, note: '偽の底に付ける。寸法が食い違っても深い目視が届くのは40%' },
  },
  // 部品を小さくして作る1マスの隠し場所（材料もお金も要らない）
  cutParts: { handle: '取っ手', corner: '角金具', lining: '内張り' },

  // 作業台で品を作り替える
  remakes: {
    dirty: { name: '汚れ物にする', from: 'clothes', needs: {}, note: '衣類を汚れ物に（無料）。上段の区画の半分以上を占めると浅い目視がその区画を見ない。匂いがつく' },
    xplate: { name: 'X線盤に作り替える', from: 'record', needs: { solvent: 1 }, note: 'レコードをX線盤に。祖国で禁制にならない。売値はレコードの7割' },
  },
  fakeDecl: { name: '偽の申告書', needs: { forms: 1 }, requiresOrgTrust: 3, scaleTolBonus: 2, note: 'その検問で秤の許容+2' },

  // 事前に確かめる機械（隠れ家の準備画面だけ）
  devices: {
    scale: { name: '秤', price: 30, note: '準備画面で、トランクの実際の重さが出る' },
    xray: { name: 'X線の影', price: 300, note: '準備画面で、真上から重ねた影が出る' },
  },

  // ---------- 試作2を深める〔仮〕 ----------
  // docs/requests/2026-12-02_試作2_組む・検問・お金を深める.md。どれもやすいが選ぶ前の案。
  // すべて false で、深める前の試作2と同じ動き。URL の ?deepen=forecast,stakes（all ですべて）でも切り替えられる。
  deepen: {
    forecast: false,            // 4.1 見立て表：今のトランクの副作用の一覧と、打ち消しの印
    dayHint: false,             // 4.2 公示・新聞の「明日動く検査機」を見立て表の行に出す
    targetedEscalation: false,  // 5.1 疑い2の追い検査を、疑いを上げた原因に向ける
    reasonLog: false,           // 5.2 疑いが上がるたびに理由を1行出す
    notebook: false,            // 5.3 係官ごとに受けた検査の回数を手帳に数える
    livingCost: false,          // 6.1 往復の終わりに生活費
    saturation: false,          // 6.2 同じ往復で同じ品を売るたびに値が下がる
    stakes: false,              // 6.3 トランクにかけた額を見せる。拘束で失った額を出す
  },
  forecastOpts: {
    weightNeedsScale: false,    // 〔仮〕true にすると、見立て表の「重さの差」は秤の機械（30）を据え付けたあとだけ出る
  },
  livingCost: { perRound: 10 }, // 〔仮〕往復ごとの生活費
  saturation: { perSale: 0.15, floor: 0.5 }, // 〔仮〕1つ売るごとに売値−15%、下限は5割
  checksExtra: { lookComp: '目視（区画を開ける）' }, // 追い検査で使う検査の名前

  // 拠点の棚。敵国の家の棚（10.5章の保留）は、ここに { id:'enemyHome', side:'enemy', ... } を足せば画面と規則に出る。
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
    { id: 'fakes', name: '偽物の流通', text: 'X線盤の偽物が出回っている。以後、X線盤の売値が半分。祖国の目視で見破られることがある。', oncePerSeason: true, plateMult: 0.5 },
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

  // 係官の顔（仮）：灰市から写した絵。色は画面で落として出す
  faces: { rules: 'assets/faces/rules.jpg', dogman: 'assets/faces/dogman.jpg', oldman: 'assets/faces/oldman.jpg', young: 'assets/faces/young.jpg' },

  icons: {
    imagePx: 32,
    colors: {
      goods:    { bg: '#cfb27a', ink: '#3d2f17' },
      cover:    { bg: '#c4bca8', ink: '#35322a' },
      material: { bg: '#98a9ad', ink: '#1f2b2e' },
      made:     { bg: '#a5ac86', ink: '#2a2e1c' },
      trunk:    { bg: '#8c7656', ink: '#f3ead8' },
    },
    banned: '#a8322a',
    propMarks: { look: '目', metal: '金', smell: '匂' },
    thinMark: '薄',
    hollowMark: '空',     // 偽の底のあるトランクの印
    enemyMark: '敵',
    items: {
      precision: { abbr: '精', image: null }, watch: { abbr: '時', image: null }, liquor: { abbr: '酒', image: null },
      furhat: { abbr: '帽', image: null }, medicine: { abbr: '薬', image: null }, record: { abbr: 'レコ', image: null },
      jeans: { abbr: 'ジー', image: null }, radio: { abbr: 'ラジ', image: null }, magazine: { abbr: '誌', image: null },
      clothes: { abbr: '衣', image: null }, cans: { abbr: '缶', image: null }, soap: { abbr: '鹸', image: null },
      jar: { abbr: '瓶', image: null },
      lead: { abbr: '鉛', image: null }, wax: { abbr: '蝋', image: null }, cotton: { abbr: '綿', image: null },
      board: { abbr: '板', image: null }, leather: { abbr: '革', image: null }, forms: { abbr: '書', image: null },
      solvent: { abbr: '溶', image: null }, newpart: { abbr: '新', image: null },
      dirty: { abbr: '汚', image: null }, xplate: { abbr: 'X盤', image: null },
    },
    trunks: {
      oldLeather: { abbr: '革鞄', image: null }, cloth: { abbr: '布', image: null }, metal: { abbr: '金属', image: null },
      fine: { abbr: '上等', image: null }, trunk3: { abbr: '三段', image: null },
    },
  },
};
