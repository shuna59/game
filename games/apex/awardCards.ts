// 解除数は各目標を1個ずつ数え、一覧では同じ記録の目標を1枚にまとめる。
import { achievements, careerCards, trialKey } from './achievements';
import { options } from './settings';

type Award = ReturnType<typeof achievements>[number];
export type RankCard = {
    title: string;
    detail: string;
    rank: number;
    current: string;
    next: string;
    fraction: number;
    steps: { color: number; name: string; target: string }[];
};

const medals = ['普通', '銅', '銀', '金', '虹（プラチナ）'];

// 通算はどの項目も最終段階を虹にする。未解除と解除済みの両方に途中のカードを表示する。
export function lifetimeCards(group: string, recent: Award[]): RankCard[] {
    if (!['すべて', '通算', '今回の解除', '未解除', '解除済み'].includes(group)) return [];
    const cards: RankCard[] = [];
    for (const item of careerCards()) {
        const { key, title, rank, detail, current, fraction, total, left } = item;
        if (group === '今回の解除' && !recent.some(a => a.key === key)) continue;
        if (group === '解除済み' && !rank) continue;
        if (group === '未解除' && rank === total) continue;
        // 4段階なら先頭の「普通」を飛ばし、銅の色と名前を使う。
        const offset = medals.length - total;
        const next = rank === total ? '虹ランク達成！　全段階クリア' : medals[offset + rank] + 'まであと ' + left;
        const steps = item.targets.map((target, i) => ({ color: offset + i + 1, name: medals[offset + i], target }));
        cards.push({ title, rank, detail, current, fraction, next, steps });
    }
    return cards;
}

// 上位の条件を満たすと下位も必ず達成する組だけをまとめる。順位ぴったりなどの条件は独立させる。
const firstStep: Record<string, string> = {
    narrow: 'cleanWall', samplerWin: 'sampler', pure: 'noItems', improved: 'trial',
    allWins: 'allCourses', oniBare: 'noItems',
    perfect: 'clean', oniClean: 'clean', final: 'fullGrid', oniMarathon: 'survivor',
};
// 完走はタイムカードの最初の段階にする。CP優勝は別の条件なので独立した枠に残す。
for (const i of options.course.keys()) firstStep[trialKey(i)] = 'course' + i;

// コース称号は普通から虹、回数目標は金を最後にして2〜3色を使う。
function rankedCard(levels: Award[]): RankCard {
    const rank = levels.filter(a => a.done).length;
    const first = levels[0];
    const isTime = levels[1].group === 'タイム';
    const nextGoal = levels[rank];
    const title = levels[Math.max(0, rank - 1)].title;
    const steps = levels.map((a, i) => {
        const color = isTime ? i + 1 : 5 - levels.length + i;
        const name = isTime ? (a.tier ?? '完走') : medals[color - 1];
        return { color, name, target: a.detail };
    });

    // 下位だけを旧条件で取っている場合も、最速記録はロングで走った分だけを表示する。
    let current = rank + ' / ' + levels.length + ' 段階達成';
    let fraction = rank / levels.length;
    if (isTime) {
        const challenger = levels[1];
        current = challenger.value ? '最速 ' + challenger.value.toFixed(2) + ' 秒' : 'ロングの記録なし';
        if (challenger.progress === '旧条件で達成') current += '（挑戦者は旧条件で達成）';
    } else if (first.key === 'allCourses') {
        const target = nextGoal ?? levels[1];
        current = (rank ? '優勝 ' : '完走 ') + target.progress + ' コース';
        fraction = (target.value ?? 0) / options.course.length;
    } else if (first.goal && first.goal > 1) {
        const value = first.value ?? 0;
        current = first.key === 'streak' ? '最高 ' + value + ' 連勝' : '1レースの最多記録 ' + value;
        if (nextGoal?.goal) fraction = value / nextGoal.goal;
    }
    const next = nextGoal ? '次は' + steps[rank].name + '　' + nextGoal.detail : '全段階クリア！';
    const detail = nextGoal ? next : levels[rank - 1].detail;
    const showRecord = isTime || (first.goal ?? 0) > 1;
    return { title, rank, steps, next, current, fraction, detail: showRecord ? current + '　' + detail : detail };
}

// 銀の完走はタイム称号と共有し、表示だけに使って解除数には重ねて足さない。
function championCard(finish: Award, wins: Award[]): RankCard {
    const [gold, platinum] = wins;
    const count = gold.value ?? 0;
    const goal = platinum.goal!;
    const rank = Number(finish.done) + Number(gold.done) + Number(platinum.done);
    const steps = [finish, gold, platinum].map((award, i) => ({
        color: i + 3, name: medals[i + 2], target: award.detail,
    }));
    const current = 'このコースで通算 ' + count + ' 勝';
    const next = platinum.done ? 'プラチナ達成！' : gold.done
        ? 'プラチナまであと ' + (goal - count) + ' 勝'
        : finish.done ? '金まであと1勝' : '銀まであと1回完走';
    return {
        title: gold.title, rank, steps, current, next,
        detail: current + '　' + next, fraction: Math.min(1, count / goal),
    };
}

// 順番を問わずに集められる実績は、解除した種類の数で色を決める。
const collections = new Map<string, string>();
function collect(title: string, keys: string[]) {
    for (const key of keys) collections.set(key, title);
}
collect('CPの強さ別に優勝', options.level.map((_, i) => 'level' + i));
collect('季節別に優勝', ['seasonWin0', 'seasonWin1', 'seasonWin2', 'seasonWin3']);
collect('時間帯別に優勝', ['hourWin0', 'hourWin1', 'hourWin2', 'hourWin3']);
collect('障害物別に無接触完走', ['avoid1', 'avoid2', 'avoid4']);
options.course.forEach((name, i) => {
    collect(name + 'の攻略', ['end', 'slide', 'thin', 'oni', 'dodge'].map(key => key + i));
});

// 解除済みを先に並べると、冬から始めてもチェックが正しく付く。
function collectionCard(title: string, levels: Award[], recent: Award[]): RankCard {
    const done = levels.filter(a => a.done);
    const missing = levels.filter(a => !a.done);
    const steps = [...done, ...missing].map((a, i) => ({
        color: 6 - levels.length + i,
        name: a.title.split('・').at(-1)!,
        target: a.detail,
    }));
    const current = done.length + ' / ' + levels.length + ' 種類達成';
    const next = missing.length ? '残り' + missing.length + '種類（順番は自由）' : '全種類クリア！';
    const earned = done.filter(a => recent.some(r => r.key === a.key));
    const detail = earned.length ? '今回：' + earned.map(a => a.title).join('、')
        : missing.length ? '未達成：' + missing.map(a => a.title.split('・').at(-1)).join('、') : next;
    return { title, current, detail, rank: done.length, next, fraction: done.length / levels.length, steps };
}

// 絞り込みはまとめた後に行う。一度に複数の称号を取ったときも、コースごとに1枚だけ表示する。
export function challengeCards(group: string, recent: Award[]): (RankCard | Award)[] {
    const groups = new Map<string, Award[]>();
    for (const award of achievements()) {
        if (award.group === '通算') continue;
        const key = collections.get(award.key) ?? firstStep[award.key] ?? award.key;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(award);
    }
    // ランクが上がる実績を先に並べる。解除のたびに場所が変わらないよう、種類の中では元の順を保つ。
    const ranked: RankCard[] = [];
    const singles: Award[] = [];
    const special: Award[] = [];
    for (const [key, levels] of groups) {
        // win0 と course0 のように、同じ番号のコースだけを組み合わせる。
        const finish = /^win[0-9]+$/.test(key) ? groups.get('course' + key.slice(3))?.[0] : undefined;
        if (group === '今回の解除') {
            if (!levels.some(a => recent.some(r => r.key === a.key && r.goal === a.goal))) continue;
        } else if (group === '未解除') {
            if (levels.every(a => a.done)) continue;
        } else if (group === '解除済み') {
            if (!finish?.done && !levels.some(a => a.done)) continue;
        } else if (group !== 'すべて' && !levels.some(a => a.group === group)) continue;

        if (finish) ranked.push(championCard(finish, levels));
        else if (collections.has(levels[0].key)) {
            ranked.push(collectionCard(key, levels, group === '今回の解除' ? recent : []));
        } else if (levels.length > 1) {
            ranked.push(rankedCard(levels));
        } else {
            // 単独の珍プレーと難関は一覧の最後に集める。
            const award = levels[0];
            if (award.group === '珍プレー' || award.group === '難関') special.push(award);
            else singles.push(award);
        }
    }
    return [...ranked, ...singles, ...special];
}
