// 完走したときに記録を足し、初めて条件を満たした実績を返す。入口は recordFinish。
import { climate, seasons, hours } from './climate';
import { courseScale, options, settings, solo, opponents as opponentCounts } from './settings';
import type { Kart } from './race';

export const oniGoal = 100;
const saveKey = 'apexAchievements.v1';
const stats: Record<string, number> = {};
try {
    const saved = JSON.parse(localStorage.getItem(saveKey) ?? '{}');
    for (const [key, value] of Object.entries(saved)) {
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) stats[key] = value;
    }
} catch {
    // 保存データが読めないときも、この画面で新しく記録を始められる。
}

// コース選択の順に、ロング3周の挑戦者の目標を秒で指定する。
const challengerTimes = [129, 165, 176, 133, 168, 223];

// 末尾の1はロングの番号。以前のロングの自己記録もそのまま使う。
export function trialKey(course: number) {
    return 'time' + course + '-1';
}

// 以前の標準・耐久でメダルを取った人は通常の実績を引き継ぐ。達人にはロングの記録が必要。
const oldTargets = [[95, 75], [135, 108], [130, 112], [98, 80], [135, 114], [180, 150]];
oldTargets.forEach(([easy, hard], i) => {
    if (stats['time' + i] <= easy || stats['time' + i + '-2'] <= Math.ceil(hard * 1.65)) {
        stats['legacyMedals' + i] = 1;
    }
});

// 確認後に実績だけを削除する。自己ベストや操作設定は別の名前で保存しているので残る。
export function deleteAchievements() {
    try {
        localStorage.removeItem(saveKey);
    } catch {
        // 削除できない場合は画面の記録も残し、もう一度試せるようにする。
        return false;
    }
    for (const key of Object.keys(stats)) delete stats[key];
    return true;
}

// 通算は同じ名前のまま進む。アイテム未取得の2項目だけは銅から始まる4段階。
const careers = [
    { key: 'meters', title: '果てなき道', label: '走行距離', unit: 'km', goals: [10000, 50000, 500000, 3000000, 10000000] },
    { key: 'drifts', title: '横滑り名人', label: 'ドリフト加速', unit: '回', goals: [1, 10, 300, 900, 3000] },
    { key: 'careerHits', title: '衝撃のベテラン', label: '障害物衝突（シールド除外）', unit: '回', goals: [5, 25, 100, 300, 1000] },
    { key: 'runs', title: '最初のチェッカー', label: '完走', unit: '回', goals: [1, 5, 50, 300, 1000] },
    { key: 'wins', title: '勝利の方程式', label: 'CPレース', unit: '勝', goals: [1, 5, 25, 150, 500] },
    { key: 'dash', title: 'ロケット発進', label: 'スタートダッシュ', unit: '回', goals: [1, 3, 10, 30, 100] },
    { key: 'pads', title: '青い矢印', label: '加速パネル', unit: '回', goals: [1, 5, 20, 90, 300] },
    { key: 'turbos', title: '全開ターボ', label: 'ターボ獲得', unit: '個', goals: [1, 3, 10, 30, 100] },
    { key: 'blocks', title: '守りの盾', label: 'シールド防御', unit: '回', goals: [1, 3, 10, 30, 100] },
    { key: 'cleanRuns', title: 'すり抜け名人', label: '障害物あり・無接触完走', unit: '回', goals: [1, 5, 12, 25, 50] },
    { key: 'skipRuns', title: '寄り道しない主義', label: 'アイテムあり・未取得完走', unit: '回', goals: [1, 5, 12, 25] },
    { key: 'cleanWins', title: '華麗なる回避', label: '普通以上・障害物あり・無接触優勝', unit: '回', goals: [1, 3, 8, 20, 50] },
    { key: 'skipWins', title: '自力の王冠', label: '普通以上・アイテムあり・未取得優勝', unit: '回', goals: [1, 3, 8, 25] },
];

// 距離はメートルで判定し、表示だけkmに直す。切り捨てて目標の直前で達成に見えないようにする。
function careerNumber(value: number, unit: string) {
    const number = unit === 'km' ? Math.floor(value / 10) / 100 : value;
    return number.toLocaleString('ja-JP');
}

// 未達成の間は項目名だけを見せる。初達成からは固定の実績名と、次の目標を表示する。
export function careerCards() {
    return careers.map(({ key, title, label, unit, goals }) => {
        const value = stats[key] ?? 0;
        const rank = goals.filter((goal) => value >= goal).length;
        const current = careerNumber(value, unit);
        const next = goals[rank];
        const detail = next ? label + ' ' + current + ' / ' + careerNumber(next, unit) + ' ' + unit
                            : label + ' ' + current + ' ' + unit;
        // 残り距離はメートル単位で切り上げ、あと少しのときに「残り0」と表示しない。
        const remaining = next ? Math.ceil(next - value) : 0;
        let left = remaining.toLocaleString('ja-JP') + unit;
        if (unit === 'km') {
            left = remaining < 1000 ? remaining + ' m' : (remaining / 1000).toLocaleString('ja-JP') + ' km';
        }
        const targets = goals.map((goal) => careerNumber(goal, unit) + ' ' + unit);
        return {
            key, title: rank ? title : '通算' + label, rank, detail, total: goals.length,
            current: label + '　' + current + ' ' + unit, targets, left,
            fraction: next ? value / next : 1,
        };
    });
}

// 解除数、効果音、鬼の解放判定には通算の各段階を1個ずつ数える。
export function achievements() {
    const list: { title: string; detail: string; group: string; done: boolean; progress: string; key: string; goal?: number; value?: number; tier?: string }[] = [];
    let group = '通算';
    function add(key: string, title: string, detail: string, goal = 1, count = stats[key] ?? 0) {
        const value = Math.floor(count);
        const progress = goal === 1 ? '' : Math.min(goal, value).toLocaleString('ja-JP') + ' / ' + goal.toLocaleString('ja-JP');
        list.push({ key, goal, value, title, detail, group, done: value >= goal, progress });
    }

    for (const { key, title, label, unit, goals } of careers) {
        for (const goal of goals) add(key, title, label + ' ' + careerNumber(goal, unit) + unit, goal);
    }

    group = '走行';
    add('long', '遠回りも楽しい', 'ロングを完走');
    add('endurance', '鉄のスタミナ', '耐久を完走');
    add('cleanWall', 'ラインの達人', '壁に一度も当たらず完走');
    add('narrow', '針の穴', '道幅17 mで壁に当たらず完走');

    group = '対戦';
    add('podium', '表彰台へ', 'CPレースで3位以内');
    options.level.forEach((name, i) => add('level' + i, name + 'を制覇', 'CP「' + name + '」に勝利'));
    add('fullGrid', '最後尾から頂点へ', 'CP11台に勝利');
    add('noItems', '腕一本で勝負', 'アイテムを出現させ、1個も取らずに優勝');
    add('clean', '危機一髪', '障害物ありで一度も触れず完走');
    add('cleanLong', '無傷のロングラン', 'ロング・障害物ありで一度も触れず完走');
    add('perfect', '完全試合', '障害物「すべて」で一度も触れず優勝');
    add('survivor', '不屈の王者', '耐久で「強い」以上のCPに勝利');
    add('final', '鬼に金棒', '障害物「すべて」で鬼11台に勝利');

    group = '技術';
    for (const goal of [5, 10]) {
        add('combo', '火花の祭典', `1レースでドリフト加速を${goal}回成功`, goal);
    }
    add('boostSet', '加速のフルコース', '1レースでダッシュ・ドリフト加速・パネル・ターボをすべて使う');

    group = 'コース';
    for (const [i, name] of options.course.entries()) {
        // 古いセーブにタイムだけ残っているときも、完走の段階を飛ばさない。
        const finished = stats['course' + i] || stats['win' + i] || stats[trialKey(i)] || stats['legacyMedals' + i];
        add('course' + i, name, 'CPレースかタイムアタックで完走', 1, Number(!!finished));
        add('win' + i, name + 'の王者', 'このコースのCPレースで初優勝');
        add('win' + i, name + 'の王者', 'このコースのCPレースで通算5勝', 5);
    }

    // 完走の次の4段階は、道幅を問わずタイムアタックのロング3周の最速記録で判定する。
    group = 'タイム';
    options.course.forEach((name, i) => {
        const best = stats[trialKey(i)];
        const challenger = challengerTimes[i];
        // 以前は挑戦者より40秒速かった達人を5秒緩め、伝説は新しい達人より10秒速くする。
        const master = challenger - 35;
        const targets = { 挑戦者: challenger, 常連: challenger - 15, 達人: master, 伝説: master - 10 };
        for (const [tier, seconds] of Object.entries(targets)) {
            const title = name + 'の' + tier;
            const detail = 'タイムアタックでロング3周 ' + seconds + ' 秒以内';
            const earned = best > 0 && best <= seconds;
            const inherited = tier === '挑戦者' && stats['legacyMedals' + i] > 0;
            let progress = best ? '最速 ' + best.toFixed(2) + ' 秒' : '';
            if (inherited && !earned) progress = '旧条件で達成';
            list.push({ key: trialKey(i), value: best, tier, title, detail, group, done: earned || inherited, progress });
        }
    });

    // ぶつかった数は1レースの最多記録。別のレースでの接触は足さない。
    group = '珍プレー';
    add('walls', '壁とハイタッチ', '1レースで壁に5回当たる', 5);
    add('hits', '障害物スタンプラリー', '1レースで障害物に5回当たる（シールド除外）', 5);
    add('spins', '氷上のダンサー', '1レースでオイルを踏んで3回スピン', 3);
    for (const goal of [1, 3, 5]) {
        add('cars', 'またお会いしましたね', `1レースで対向車に${goal}回衝突`, goal);
    }
    for (const goal of [2, 5, 7]) {
        add('bars', '開かずの踏切', `1レースでバリケードに${goal}回当たる`, goal);
    }
    add('sampler', '全部入りでお願いします', '1レースで壁・スピン・対向車・バリケードをすべて体験');
    add('sevens', 'ラッキーセブン？', '壁にちょうど7回当たって7位で完走');
    for (const goal of [5, 10, 15]) {
        add('collector', '買い物かごが満杯', `1レースでターボとシールドを合計${goal}個取る`, goal);
    }
    add('walls', '板金屋の常連', '1レースで壁に10回当たる', 10);
    add('hits', '当たり年', '1レースで障害物に8回当たる（シールド除外）', 8);
    add('spins', '回転寿司', '1レースでオイルを踏んで5回スピン', 5);
    add('late', '出オチ', 'スタートダッシュを決めてCPレースで最下位');
    add('oneEach', 'お試しセット', 'スピン・対向車衝突・バリケード接触を各1回ちょうどで完走');
    add('mirror', '仲良く半分こ', '壁と障害物に同じ回数ずつ当たって完走（各3回以上、シールド除外）');
    add('triple', '三度目の正直？', '3回スピンして3位で完走');
    add('emptySecond', 'あのターボさえあれば', 'ターボが出る設定でターボを取らずに2位で完走');

    group = '難関';
    add('spinWin', '回っても先頭', 'オイルで3回以上スピンしてCPに勝利');
    add('samplerWin', '波乱の逆転劇', '壁・スピン・対向車・バリケードをすべて体験して優勝');
    add('pure', '素手の挑戦者', 'アイテム「両方」で1個も取らず「ゲキムズ」以上に勝利');
    add('razor', '極限のライン', '道幅17 m・障害物「すべて」で壁にも障害物にも触れず優勝');
    add('oniMarathon', '鬼の持久戦', '耐久で鬼11台に勝利');
    add('oniClean', '無傷の鬼退治', '障害物「すべて」で壁にも障害物にも触れず鬼に勝利');
    add('dentWin', 'ボロボロの王冠', '壁に5回以上当たってCPに勝利');
    add('hitWin', '七転び八起き', 'シールドを取らず障害物に7回以上当たり「普通」以上に勝利');
    add('doubleWin', '静かな独走', '障害物とアイテムありでどちらにも触れず「普通」以上に勝利');
    add('enduranceClean', '集中力の極み', '耐久・障害物「すべて」で障害物に触れず「強い」以上に勝利');
    add('narrowDrift', '紙一重の火花', '道幅17 mで壁に触れずドリフト加速を15回以上決め「強い」以上に勝利');
    add('oniBare', '鬼をも恐れず', 'アイテム「両方」で1個も取らず鬼11台に勝利');

    group = '攻略';
    for (const i of [1, 2, 4]) {
        add('avoid' + i, options.obstacles[i] + 'の達人', '障害物を「' + options.obstacles[i] + '」にして障害物に触れず完走');
    }
    add('cleanEnd', '長い道のり', '耐久・障害物ありで障害物に触れず完走');
    add('combo', '火花の大花火', '1レースでドリフト加速を20回成功', 20);
    for (const goal of [5, 9]) {
        add('padRun', '青信号', `1レースで加速パネルを${goal}回踏む`, goal);
    }
    for (const goal of [4, 8]) {
        add('turboRun', '金色の道', `1レースでターボを${goal}個取る`, goal);
    }
    for (const goal of [2, 3]) {
        add('blockRun', '二重の守り', `1レースで障害物をシールドで${goal}回防ぐ`, goal);
    }
    add('both', '攻守交代', '1レースでターボを取り、シールドで障害物を防ぐ');
    add('driftWin', '横向きの王者', '壁に触れずドリフト加速を10回以上決めて優勝');

    group = '四季';
    const seasonTitles = ['桜の凱旋', '真夏の王者', '紅葉の表彰台', '雪上の覇者'];
    const hourTitles = ['早起きは三文の徳', '真昼の決闘', '夕焼けの先へ', '夜の支配者'];
    seasons.forEach((name, i) => add('seasonWin' + i, seasonTitles[i], name + 'のCPレースで優勝'));
    hours.forEach((name, i) => add('hourWin' + i, hourTitles[i], name + 'のCPレースで優勝'));
    add('seasons', '四季を巡る旅', '春夏秋冬すべてで完走', 4);
    add('scenes', '景色のアルバム', '季節と時間帯の全16通りで完走', 16);

    group = '総合';
    add('allCourses', '全国行脚', '全コースを完走', options.course.length, countKinds('course', options.course.length));
    add('allWins', 'グランドスラム', '全コースでCPに勝利', options.course.length, countKinds('win', options.course.length));
    add('allEnd', '耐久王', '全コースで耐久を完走', options.course.length, countKinds('end', options.course.length));
    add('streak', '負け知らず', '完走したCPレースで5連勝', 5);
    add('streak', '連勝街道', '完走したCPレースで10連勝', 10);
    add('trial', '自分との勝負', 'タイムアタックを完走');
    add('improved', '昨日の自分を越えて', 'タイムアタックで過去の自己ベストを更新');
    add('even', 'メトロノーム', 'タイムアタックで3周の最速と最遅の差が1秒以内');
    add('faster', '尻上がり', 'タイムアタックで毎周前の周より速く走る');

    // 道幅、ドリフト、CPの強さを変えて同じコースにも違う攻略法を用意する。
    group = 'コース別挑戦';
    options.course.forEach((name, i) => {
        add('end' + i, name + '・耐久', '耐久で完走');
        add('slide' + i, name + '・曲芸', '壁に触れずドリフト加速を5回以上決めて完走');
        add('thin' + i, name + '・激戦', '道幅17 mで「強い」以上のCPに勝利');
        add('oni' + i, name + '・鬼退治', '鬼に勝利');
        add('dodge' + i, name + '・すり抜け', '障害物「すべて」・アイテム「両方」でどちらにも触れず完走');
    });

    return list;
}

// 保存済みの5段階の記録で鬼を解放していたら、段階が減っても遊べるようにする。
if (!stats.itemRanks && (stats.skipRuns >= 50 || stats.skipWins >= 20)) {
    const others = achievements().filter(a => a.done && a.key !== 'skipRuns' && a.key !== 'skipWins');
    const oldRuns = [1, 5, 12, 25, 50].filter(goal => stats.skipRuns >= goal);
    const oldWins = [1, 3, 8, 20, 50].filter(goal => stats.skipWins >= goal);
    if (others.length + oldRuns.length + oldWins.length >= oniGoal) stats.legacyOni = 1;
}

export function oniUnlocked(count = achievements().filter((a) => a.done).length) {
    return stats.legacyOni === 1 || count >= oniGoal;
}

function keepMax(key: string, value: number) {
    stats[key] = Math.max(stats[key] ?? 0, value);
}

// 同じコースや季節で何度も走っても、種類の数は増やさない。
function countKinds(prefix: string, size: number) {
    let total = 0;
    for (let i = 0; i < size; i++) {
        if (stats[prefix + i]) total++;
    }
    return total;
}

function recordTrip(k: Kart) {
    const { course } = settings;
    const season = climate.season.value;
    const hour = climate.hour.value;
    stats['season' + season] = 1;
    // 春の朝から冬の夜までを0〜15の番号にする。
    stats['scene' + (season * hours.length + hour)] = 1;
    stats.seasons = countKinds('season', seasons.length);
    stats.scenes = countKinds('scene', seasons.length * hours.length);

    if (courseScale() === 2) stats['end' + course] = 1;
    if (!k.wallHits && k.driftBoosts >= 5) stats['slide' + course] = 1;
}

// 走行中に確定できる条件だけを計算する。完走までは保存済みの記録を書き換えない。
function runningStats(k: Kart, meters: number) {
    const values: Record<string, number> = {
        meters: (stats.meters ?? 0) + meters,
        dash: (stats.dash ?? 0) + Number(k.dash),
        drifts: (stats.drifts ?? 0) + k.driftBoosts,
        pads: (stats.pads ?? 0) + k.panelBoosts,
        turbos: (stats.turbos ?? 0) + k.turbos,
        blocks: (stats.blocks ?? 0) + k.blocks,
    };

    // 1レースの最多回数は、過去の記録を超えたときだけ増える。
    function best(key: string, count: number) {
        values[key] = Math.max(stats[key] ?? 0, count);
    }
    best('walls', k.wallHits);
    best('combo', k.driftBoosts);
    if (solo()) return values;

    // シールドで防いだ接触は、実際に減速した障害物の回数から除く。
    const hits = k.hazards - k.blocks;
    // 今回の衝突数は完走時だけ通算に加える。途中の通知でも同じ式を使う。
    values.careerHits = (stats.careerHits ?? 0) + hits;
    best('hits', hits);
    best('spins', k.oilSpins);
    best('cars', k.crashes);
    best('bars', k.barriers);
    best('collector', k.turbos + k.shields);
    best('turboRun', k.turbos);
    best('padRun', k.panelBoosts);
    best('blockRun', k.blocks);
    if (k.wallHits && k.oilSpins && k.crashes && k.barriers) values.sampler = 1;
    if (k.turbos && k.blocks) values.both = 1;
    if (k.dash && k.driftBoosts && k.panelBoosts && k.turbos) values.boostSet = 1;
    return values;
}

// スタート時に未解除の目標を集める。通知した目標は外し、一時停止から再開しても鳴らさない。
export function watchAchievements() {
    let pending = achievements().filter((a) => !a.done && a.key);
    let lastEvents = -1;
    let nextDistance = Infinity;
    return (k: Kart) => {
        // 操作や接触の回数が変わったときと、次の距離目標に届いたときだけ調べる。
        const events = Number(k.dash) + k.hitCount + k.wallHits + k.driftBoosts + k.panelBoosts;
        if (events === lastEvents && k.s < nextDistance) return false;
        lastEvents = events;
        const values = runningStats(k, Math.max(0, k.s));
        const before = pending.length;
        nextDistance = Infinity;
        pending = pending.filter(({ key, goal }) => {
            // 順位など、ゴールまで分からない記録はここでは達成扱いにしない。
            if (!key || !goal || !(key in values)) return true;
            if (values[key] >= goal) return false;
            if (key === 'meters') {
                const remaining = goal - (stats.meters ?? 0);
                nextDistance = Math.min(nextDistance, remaining);
            }
            return true;
        });
        return pending.length < before;
    };
}

// 着順や完走が条件の実績は、ゴールの瞬間に判定する。
function recordOddities(k: Kart, rank: number) {
    const { opponents, items } = settings;
    const hits = k.hazards - k.blocks;
    // CP台数に自分を足した順位が最下位。ゴールまで順位が変わるので途中では判定しない。
    if (k.dash && rank === opponentCounts[opponents] + 1) stats.late = 1;
    if (k.oilSpins === 1 && k.crashes === 1 && k.barriers === 1) stats.oneEach = 1;
    if (hits >= 3 && hits === k.wallHits) stats.mirror = 1;
    if (k.oilSpins === 3 && rank === 3) stats.triple = 1;
    if ((items === 1 || items === 3) && !k.turbos && rank === 2) stats.emptySecond = 1;
}

// 回避は出現する設定でのみ数える。シールドで防いでも障害物への接触は残る。
function recordAvoidance(k: Kart, rank: number, clean: boolean) {
    const { course, items, obstacles, level, scale, opponents } = settings;
    const skipped = items !== 0 && !k.turbos && !k.shields;
    if (clean) stats.cleanRuns = (stats.cleanRuns ?? 0) + 1;
    if (skipped) stats.skipRuns = (stats.skipRuns ?? 0) + 1;
    if (clean && skipped && obstacles === 3 && items === 3) stats['dodge' + course] = 1;

    // 「普通」は選択肢の番号1。弱いCPに勝った場合は完走分だけを足す。
    if (rank !== 1 || level < 1) return;
    if (clean) stats.cleanWins = (stats.cleanWins ?? 0) + 1;
    if (skipped) stats.skipWins = (stats.skipWins ?? 0) + 1;
    if (clean && skipped) stats.doubleWin = 1;
    if (clean && obstacles === 3 && scale === 2 && level >= 2) stats.enduranceClean = 1;
    if (skipped && items === 3 && level === 4 && opponents === 2) stats.oniBare = 1;
}

// 連勝や、ミスから逆転する実績を記録する。
function recordChallenges(k: Kart, rank: number, clean: boolean) {
    const { course, level, opponents, width, scale, items, obstacles } = settings;
    const sampler = k.wallHits && k.oilSpins && k.crashes && k.barriers;
    if (k.wallHits === 7 && rank === 7) stats.sevens = 1;

    if (clean) stats['avoid' + obstacles] = 1;
    if (clean && scale === 2) stats.cleanEnd = 1;

    // タイムアタックを挟んでも連勝は続く。CPに負けたら今回の連勝だけを戻す。
    stats.currentStreak = rank === 1 ? (stats.currentStreak ?? 0) + 1 : 0;
    keepMax('streak', stats.currentStreak);
    if (rank !== 1) return;
    stats['seasonWin' + climate.season.value] = 1;
    stats['hourWin' + climate.hour.value] = 1;
    if (level >= 2 && width === 0) stats['thin' + course] = 1;
    if (level === 4) stats['oni' + course] = 1;

    // 失敗からの優勝と、ミスをしない優勝をそれぞれ記録する。
    if (k.oilSpins >= 3) stats.spinWin = 1;
    if (k.wallHits >= 5) stats.dentWin = 1;
    if (!k.shields && k.hazards >= 7 && level >= 1) stats.hitWin = 1;
    if (width === 0 && !k.wallHits && k.driftBoosts >= 15 && level >= 2) stats.narrowDrift = 1;
    if (sampler) stats.samplerWin = 1;
    if (items === 3 && !k.turbos && !k.shields && level >= 3) stats.pure = 1;
    if (!k.wallHits && k.driftBoosts >= 10) stats.driftWin = 1;
    if (level === 4 && scale === 2 && opponents === 2) stats.oniMarathon = 1;
    if (clean && obstacles === 3 && !k.wallHits) {
        if (width === 0) stats.razor = 1;
        if (level === 4) stats.oniClean = 1;
    }
}

// 通過時刻の差が各周のタイム。画面と同じ100分の1秒単位で比べる。
function recordTrial(finish: number, previousBest: number, splits: number[]) {
    stats.trial = 1;
    const key = trialKey(settings.course);
    const hundredths = Math.round(finish * 100);
    stats[key] = Math.min(stats[key] ?? Infinity, hundredths / 100);
    if (previousBest && finish < previousBest) stats.improved = 1;

    if (splits.length !== 3) return;
    const laps = splits.map((t, i) => Math.round((t - (splits[i - 1] ?? 0)) * 100));
    if (Math.max(...laps) - Math.min(...laps) <= 100) stats.even = 1;
    if (laps[0] > laps[1] && laps[1] > laps[2]) stats.faster = 1;
}

// 対戦にしかない条件はここで判定する。障害物やアイテムを消しただけでは回避成功にしない。
function recordRace(k: Kart, rank: number) {
    const { course, scale, opponents, level, items, obstacles } = settings;
    const clean = obstacles !== 0 && k.hazards === 0;
    recordOddities(k, rank);
    recordAvoidance(k, rank, clean);
    recordChallenges(k, rank, clean);
    if (clean) stats.clean = 1;
    if (clean && scale === 1) stats.cleanLong = 1;
    if (rank <= 3) stats.podium = 1;
    if (rank !== 1) return;

    stats.wins = (stats.wins ?? 0) + 1;
    stats['level' + level] = 1;
    // 以前は初優勝で1を保存していたので、そのまま1勝目として引き継げる。
    const winKey = 'win' + course;
    stats[winKey] = (stats[winKey] ?? 0) + 1;
    if (opponents === 2) stats.fullGrid = 1;
    if (items && !k.turbos && !k.shields) stats.noItems = 1;
    if (clean && obstacles === 3) stats.perfect = 1;
    if (scale === 2 && level >= 2) stats.survivor = 1;
    if (level === 4 && opponents === 2 && obstacles === 3) stats.final = 1;
}

// ゴール前後を比べると、同時にいくつ達成しても新しい実績だけを知らせられる。
export function recordFinish(k: Kart, rank: number, meters: number, previousBest: number, splits: number[] = []) {
    const before = achievements();
    const { course, width } = settings;
    const scale = courseScale();
    stats.runs = (stats.runs ?? 0) + 1;
    Object.assign(stats, runningStats(k, meters));
    stats['course' + course] = 1;
    if (scale === 1) stats.long = 1;
    if (scale === 2) stats.endurance = 1;
    if (!k.wallHits) stats.cleanWall = 1;
    if (!k.wallHits && width === 0) stats.narrow = 1;

    recordTrip(k);
    if (solo()) recordTrial(k.finish, previousBest, splits);
    else recordRace(k, rank);

    try {
        // 次回からはアイテム未取得の回数を旧条件で再判定しない。
        stats.itemRanks = 4;
        localStorage.setItem(saveKey, JSON.stringify(stats));
    } catch {
        // 保存が禁止されている場合も、ゲームを閉じるまでは達成した実績を使える。
    }
    return achievements().filter((a, i) => a.done && !before[i].done);
}
