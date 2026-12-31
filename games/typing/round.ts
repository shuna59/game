// 1回のプレイのお題と成績を管理する。キーを一つ押したときのルールは checkKey にまとまっている。

import { remainingKeys } from './romaji';
import { stages, type Word } from './words';

export const ROUND_MS = 60_000;

// position は今のお題で正解した文字数。correct と miss はゲーム開始からの合計。
export type Round = {
    word: Word;
    answer: string;
    position: number;
    score: number;
    combo: number;
    maxCombo: number;
    correct: number;
    miss: number;
};

// 時間帯ごとに出題済みの読みを保存する。保存できないブラウザでも再挑戦中は覚えておく。
function loadHistory(stage: number): Set<string> {
    try {
        const saved = localStorage.getItem('starRushWords:' + stage);
        if (saved) return new Set(JSON.parse(saved));
    } catch {}
    return new Set();
}

const histories = stages.map((_, stage) => loadHistory(stage));

// 残り50秒で2段階目へ進む。入力中のお題が変わらないよう、完成したときだけ引く。
export function drawWord(remainingMs: number) {
    const stage = Math.min(stages.length - 1, Math.floor((ROUND_MS - remainingMs) / 10_000));
    const words = stages[stage];
    const seen = histories[stage];
    let pool = words.filter(word => !seen.has(word.kana));

    // 全部出たら古い半分をくじに戻す。直前に出たお題はまだ戻さない。
    if (pool.length === 0) {
        for (const kana of seen) {
            if (seen.size <= words.length / 2) break;
            seen.delete(kana);
        }
        pool = words.filter(word => !seen.has(word.kana));
    }

    const word = pool[Math.floor(Math.random() * pool.length)];
    seen.add(word.kana);
    try {
        localStorage.setItem('starRushWords:' + stage, JSON.stringify([...seen]));
    } catch {}
    return word;
}

// 最初は短い単語から始める。
export function createRound(): Round {
    const word = drawWord(ROUND_MS);
    return {
        word,
        answer: word.answer,
        position: 0,
        score: 0,
        combo: 0,
        maxCombo: 0,
        correct: 0,
        miss: 0,
    };
}

// 例えば「し」で s の次に i が来たら、画面のお手本も shi から si に切り替える。
export function checkKey(round: Round, key: string, remainingMs: number) {
    const typed = round.answer.slice(0, round.position) + key.toLowerCase();
    const rest = remainingKeys(round.word.kana, typed);
    if (rest === null) {
        // 間違えても同じ文字からやり直せるように、入力位置は動かさない。
        round.combo = 0;
        round.miss++;
        return { correct: false } as const;
    }

    // ミスでコンボが途切れても最高記録が残るように、正解するたびに比べる。
    round.correct++;
    round.combo++;
    round.maxCombo = Math.max(round.combo, round.maxCombo);
    round.answer = typed + rest;
    round.position = typed.length;

    // 10文字連続で正解するごとに一文字の得点が1点増え、最大5点になる。
    const stars = Math.min(5, 1 + Math.floor(round.combo / 10));
    round.score += stars;
    const completed = rest === '';
    if (completed) {
        // 単語を打ち終えたらボーナスを加え、コンボはそのまま次のお題へ進む。
        round.score += 5;
        round.word = drawWord(remainingMs);
        round.answer = round.word.answer;
        round.position = 0;
    }
    return { correct: true, stars, completed } as const;
}

// 正確率は入力した文字のうち正解した割合。何も打たずに終わったら0%と表示する。
export function accuracy(round: Round) {
    const attempts = round.correct + round.miss;
    if (attempts === 0) return 0;
    return Math.round((100 * round.correct) / attempts);
}
