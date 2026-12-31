// 解除数は各目標を1個ずつ数え、一覧では同じ記録の目標を1枚にまとめる。
import { achievements, careerCards } from './achievements';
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

// 通算は普通から虹までの5色。未解除と解除済みの両方に途中のカードを表示する。
export function lifetimeCards(group: string, recent: Award[]): RankCard[] {
    if (!['すべて', '通算', '今回の解除', '未解除', '解除済み'].includes(group)) return [];
    const cards: RankCard[] = [];
    for (const item of careerCards()) {
        const { key, title, rank, detail, current, fraction, total, left } = item;
        if (group === '今回の解除' && !recent.some(a => a.key === key)) continue;
        if (group === '解除済み' && !rank) continue;
        if (group === '未解除' && rank === total) continue;
        const next = rank === total ? '虹ランク達成！　全段階クリア' : medals[rank] + 'まであと ' + left;
        const steps = item.targets.map((target, i) => ({ color: i + 1, name: medals[i], target }));
        cards.push({ title, rank, detail, current, fraction, next, steps });
    }
    return cards;
}

// 上位の条件を満たすと下位も必ず達成する組だけをまとめる。順位ぴったりなどの条件は独立させる。
const firstStep: Record<string, string> = {
    narrow: 'cleanWall', samplerWin: 'sampler', pure: 'noItems', improved: 'trial',
    allWins: 'allCourses', oniBare: 'noItems',
};
for (const i of options.course.keys()) firstStep['win' + i] = 'course' + i;

// タイムは銀と金、3段階の回数目標は銅・銀・金を使う。
function rankedCard(levels: Award[]): RankCard {
    const rank = levels.filter(a => a.done).length;
    const first = levels[0];
    const isTime = first.group === 'タイム';
    const nextGoal = levels[rank];
    const title = levels[Math.max(0, rank - 1)].title;
    const steps = levels.map((a, i) => {
        const color = 5 - levels.length + i;
        const name = isTime ? (i === 0 ? '挑戦者' : '達人') : medals[color - 1];
        return { color, name, target: a.detail };
    });

    // 下位だけを旧条件で取っている場合も、最速記録はロングで走った分だけを表示する。
    let current = rank + ' / ' + levels.length + ' 段階達成';
    let fraction = rank / levels.length;
    if (isTime) {
        current = first.value ? '最速 ' + first.value.toFixed(2) + ' 秒' : 'ロングの記録なし';
        if (first.progress === '旧条件で達成') current += '（挑戦者は旧条件で達成）';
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
    const detail = nextGoal ? '次の目標：' + nextGoal.detail : levels[rank - 1].detail;
    const showRecord = isTime || (first.goal ?? 0) > 1;
    return { title, rank, steps, next, current, fraction, detail: showRecord ? current + '　' + detail : detail };
}

// 絞り込みはまとめた後に行う。今回達人になったときも、挑戦者を含めて2/2と表示できる。
export function challengeCards(group: string, recent: Award[]): (RankCard | Award)[] {
    const groups = new Map<string, Award[]>();
    for (const award of achievements()) {
        if (award.group === '通算') continue;
        const key = firstStep[award.key] ?? award.key;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(award);
    }
    const cards: (RankCard | Award)[] = [];
    for (const levels of groups.values()) {
        if (group === '今回の解除') {
            if (!levels.some(a => recent.some(r => r.key === a.key && r.goal === a.goal))) continue;
        } else if (group === '未解除') {
            if (levels.every(a => a.done)) continue;
        } else if (group === '解除済み') {
            if (!levels.some(a => a.done)) continue;
        } else if (group !== 'すべて' && !levels.some(a => a.group === group)) continue;
        cards.push(levels.length === 1 ? levels[0] : rankedCard(levels));
    }
    return cards;
}
