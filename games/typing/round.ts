// 1回のプレイのお題と成績を管理する。キーを一つ押したときのルールは checkKey にまとまっている。

import { words, type Word } from './words';

// position は今のお題で正解した文字数。correct と miss はゲーム開始からの合計。
export type Round = {
    word: Word;
    pool: Word[];
    position: number;
    score: number;
    combo: number;
    maxCombo: number;
    correct: number;
    miss: number;
};

function drawWord(pool: Word[]) {
    // くじ引きのように、選んだお題を取り出す。全部出るまでは同じお題が出ない。
    const index = Math.floor(Math.random() * pool.length);
    return pool.splice(index, 1)[0];
}

// お題の一覧をコピーしてから最初の一問を引く。次のプレイでも全問を使える。
export function createRound(): Round {
    const pool = words.slice();
    return {
        word: drawWord(pool),
        pool,
        position: 0,
        score: 0,
        combo: 0,
        maxCombo: 0,
        correct: 0,
        miss: 0,
    };
}

// 最後の一問まで出たらくじを補充し、新しいお題の先頭に戻る。
function nextWord(round: Round) {
    if (round.pool.length === 0) round.pool = words.slice();
    round.word = drawWord(round.pool);
    round.position = 0;
}

// 大文字でも正解にできるように、小文字にそろえて次の一文字と比べる。
export function checkKey(round: Round, key: string) {
    const answer = round.word.answer;
    if (key.toLowerCase() !== answer[round.position]) {
        // 間違えても同じ文字からやり直せるように、入力位置は動かさない。
        round.combo = 0;
        round.miss++;
        return { correct: false } as const;
    }

    // ミスでコンボが途切れても最高記録が残るように、正解するたびに比べる。
    round.correct++;
    round.combo++;
    round.maxCombo = Math.max(round.combo, round.maxCombo);
    round.position++;

    // 10文字連続で正解するごとに一文字の得点が1点増え、最大5点になる。
    const stars = Math.min(5, 1 + Math.floor(round.combo / 10));
    round.score += stars;
    const completed = round.position === answer.length;
    if (completed) {
        // 単語を打ち終えたらボーナスを加え、コンボはそのまま次のお題へ進む。
        round.score += 5;
        nextWord(round);
    }
    return { correct: true, stars, completed } as const;
}

// 正確率は入力した文字のうち正解した割合。何も打たずに終わったら0%と表示する。
export function accuracy(round: Round) {
    const attempts = round.correct + round.miss;
    if (attempts === 0) return 0;
    return Math.round((100 * round.correct) / attempts);
}
