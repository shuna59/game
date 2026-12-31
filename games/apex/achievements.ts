// 完走したときに記録を足し、初めて条件を満たした実績を返す。入口は recordFinish。
import { options, settings, solo } from './settings';
import type { Kart } from './race';

export const oniGoal = 22;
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

// 同じ記録を使って「初勝利」「通算10勝」のような段階の違う目標を作る。
export function achievements() {
    const list: { title: string; detail: string; group: string; done: boolean; progress: string }[] = [];
    let group = '走行';
    function add(key: string, title: string, detail: string, goal = 1) {
        const value = Math.floor(stats[key] ?? 0);
        const progress = goal === 1 ? '' : Math.min(goal, value).toLocaleString('ja-JP') + ' / ' + goal.toLocaleString('ja-JP');
        list.push({ title, detail, group, done: value >= goal, progress });
    }

    add('runs', '最初のチェッカー', '初めて3周を完走');
    add('runs', '常連ドライバー', '通算10回完走', 10);
    add('runs', '百戦錬磨', '通算100回完走', 100);
    for (const meters of [10000, 50000, 100000, 300000, 1000000]) {
        add('meters', meters / 1000 + ' km 走破', '累計走行距離 ' + meters.toLocaleString('ja-JP') + ' m', meters);
    }
    add('long', '遠回りも楽しい', 'ロングを完走');
    add('endurance', '鉄のスタミナ', '耐久を完走');
    add('cleanWall', 'ラインの達人', '壁に一度も当たらず完走');
    add('narrow', '針の穴', '道幅17 mで壁に当たらず完走');

    group = '対戦';
    add('podium', '表彰台へ', 'CPレースで3位以内');
    add('wins', '初めての王冠', 'CPレースで初優勝');
    add('wins', '勝利の方程式', 'CPレースで通算10勝', 10);
    add('wins', '伝説のレーサー', 'CPレースで通算50勝', 50);
    options.level.forEach((name, i) => add('level' + i, name + 'を制覇', 'CP「' + name + '」に勝利'));
    add('fullGrid', '最後尾から頂点へ', 'CP11台に勝利');
    add('noItems', '腕一本で勝負', 'アイテムを出現させ、1個も取らずに優勝');
    add('clean', '危機一髪', '障害物ありで一度も触れず完走');
    add('cleanLong', '無傷のロングラン', 'ロング・障害物ありで一度も触れず完走');
    add('perfect', '完全試合', '障害物「すべて」で一度も触れず優勝');
    add('survivor', '不屈の王者', '耐久で「強い」以上のCPに勝利');
    add('final', '鬼に金棒', '障害物「すべて」で鬼11台に勝利');

    group = '技術';
    add('dash', 'ロケット発進', 'スタートダッシュ成功');
    add('dash', 'スタート職人', 'スタートダッシュを通算10回成功', 10);
    add('drifts', '火花の一歩', 'ドリフト加速に成功');
    add('drifts', '横滑り名人', 'ドリフト加速を通算50回成功', 50);
    add('drifts', 'コーナーの魔術師', 'ドリフト加速を通算300回成功', 300);
    add('combo', '火花の祭典', '1レースでドリフト加速を10回成功', 10);
    add('pads', '青い矢印', '加速パネルを通算30回踏む', 30);
    add('turbos', '全開ターボ', 'ターボを通算10個取る', 10);
    add('blocks', '守りの盾', 'シールドで障害物を防ぐ');
    add('blocks', '鉄壁', 'シールドで通算10回防ぐ', 10);
    add('boostSet', '加速のフルコース', '1レースでダッシュ・ドリフト加速・パネル・ターボをすべて使う');

    group = 'コース';
    for (const [i, name] of options.course.entries()) {
        add('course' + i, name, 'このコースを完走');
        add('win' + i, name + 'の王者', 'このコースのCPレースで優勝');
    }

    // 標準の長さで3周した合計秒数。コースの長さと曲がり方に合わせて2段階の目標を置く。
    group = 'タイム';
    add('trial', '自分との勝負', 'タイムアタックを完走');
    add('improved', '昨日の自分を越えて', 'タイムアタックで過去の自己ベストを更新');
    const targets = [[95, 75], [135, 108], [130, 112], [98, 80], [135, 114], [180, 150]];
    options.course.forEach((name, i) => {
        const best = stats['time' + i];
        for (const seconds of targets[i]) {
            const progress = best ? '最速 ' + best.toFixed(2) + ' 秒' : '';
            const detail = '標準・タイムアタックで3周 ' + seconds + ' 秒以内';
            list.push({ title: name, detail, group, done: best > 0 && best <= seconds, progress });
        }
    });
    return list;
}

export function oniUnlocked() {
    return achievements().filter((a) => a.done).length >= oniGoal;
}

// 対戦にしかない条件はここで判定する。障害物やアイテムを消しただけでは回避成功にしない。
function recordRace(k: Kart, rank: number) {
    const { course, scale, opponents, level, items, obstacles } = settings;
    const clean = obstacles !== 0 && k.hazards === 0;
    if (clean) stats.clean = 1;
    if (clean && scale === 1) stats.cleanLong = 1;
    if (rank <= 3) stats.podium = 1;
    if (rank !== 1) return;

    stats.wins = (stats.wins ?? 0) + 1;
    stats['level' + level] = 1;
    stats['win' + course] = 1;
    if (opponents === 2) stats.fullGrid = 1;
    if (items && !k.turbos && !k.shields) stats.noItems = 1;
    if (clean && obstacles === 3) stats.perfect = 1;
    if (scale === 2 && level >= 2) stats.survivor = 1;
    if (level === 4 && opponents === 2 && obstacles === 3) stats.final = 1;
}

// ゴール前後を比べると、同時にいくつ達成しても新しい実績だけを知らせられる。
export function recordFinish(k: Kart, rank: number, meters: number, previousBest: number) {
    const before = achievements();
    const { course, scale, width } = settings;
    stats.runs = (stats.runs ?? 0) + 1;
    stats.meters = (stats.meters ?? 0) + meters;
    stats['course' + course] = 1;
    if (scale === 1) stats.long = 1;
    if (scale === 2) stats.endurance = 1;
    if (!k.wallHit) stats.cleanWall = 1;
    if (!k.wallHit && width === 0) stats.narrow = 1;

    stats.dash = (stats.dash ?? 0) + Number(k.dash);
    stats.drifts = (stats.drifts ?? 0) + k.driftBoosts;
    stats.combo = Math.max(stats.combo ?? 0, k.driftBoosts);
    stats.pads = (stats.pads ?? 0) + k.panelBoosts;
    stats.turbos = (stats.turbos ?? 0) + k.turbos;
    stats.blocks = (stats.blocks ?? 0) + k.blocks;
    if (k.dash && k.driftBoosts && k.panelBoosts && k.turbos) stats.boostSet = 1;

    if (solo()) {
        stats.trial = 1;
        if (previousBest && k.finish < previousBest) stats.improved = 1;
        // 表示が75.00秒なら75秒以内に含める。道幅が違っても最速の記録を残す。
        const key = 'time' + course;
        if (scale === 0) stats[key] = Math.min(stats[key] ?? Infinity, Math.round(k.finish * 100) / 100);
    } else recordRace(k, rank);

    try {
        localStorage.setItem(saveKey, JSON.stringify(stats));
    } catch {
        // 保存が禁止されている場合も、ゲームを閉じるまでは達成した実績を使える。
    }
    return achievements().filter((a, i) => a.done && !before[i].done);
}
