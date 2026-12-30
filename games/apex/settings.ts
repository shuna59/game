// レース設定の候補と、今選んでいる値をまとめる。変更した値は次に開いたときも使える。
export const options = {
    mode: ['CPレース', 'タイムアタック'],
    course: [
        'サンセット・コーブ', 'スカイ・ストレート', 'パイン・スラローム',
        'ブルー・オーバル', 'リバー・ウェーブ', 'ツイン・ヘアピン',
    ],
    scale: ['標準 ×1', 'ロング ×1.35', '耐久 ×1.65'],
    width: ['17 m', '22 m', '28 m'],
    opponents: ['5台', '8台', '11台'],
    level: ['初級', '普通', '上級', '鬼'],
    obstacles: ['なし', '移動バリケード', 'オイル', 'すべて', '対向車'],
    items: ['なし', 'ターボ', 'シールド', '両方'],
};

export type Setting = keyof typeof options;
export const fields = Object.keys(options) as Setting[];
// 数字は選択肢の番号。例えば opponents が1なら、0から数えた2番目の「8台」になる。
export const settings = {
    mode: 0,
    course: 0,
    scale: 0,
    width: 1,
    opponents: 1,
    level: 1,
    obstacles: 3,
    items: 3,
};
export type Settings = typeof settings;
export const widths = [17, 22, 28];
export const opponents = [5, 8, 11];

// 保存データに古い番号が入っていても、今ある選択肢だけ読み込む。
try {
    const saved = JSON.parse(localStorage.getItem('apexSettings') || '{}');
    for (const field of fields) {
        // ゲームを開くときは普通で始める。遊んでいる間は選んだ強さを保つ。
        if (field === 'level') continue;
        if (Number.isInteger(saved[field]) && options[field][saved[field]]) settings[field] = saved[field];
    }
} catch {
    /* 保存できないブラウザでも最初の設定で遊べる。 */
}

// 画面の幅だけで判定すると、PCで窓を狭くしたときにも自動で加速してしまう。
export const touch = matchMedia('(pointer: coarse)').matches;
export let autoAccel = true;

// 操作方法を変えても同じ自己ベストを使えるよう、レース条件とは別に保存する。
try {
    if (!touch) autoAccel = localStorage.getItem('apexAutoAccel') !== 'off';
} catch {
    // 保存した設定を読めないときも、初回と同じ自動加速で始める。
}

// PCの切り替えボタンを押すと、次のレースから加速方法が変わる。
export function toggleAutoAccel() {
    autoAccel = !autoAccel;
    try {
        localStorage.setItem('apexAutoAccel', autoAccel ? 'on' : 'off');
    } catch {
        // 保存できなくても、この画面を開いている間は設定を使える。
    }
}

export function solo() {
    return settings.mode === 1;
}

// コースや相手が違う記録を比べないように、設定の組み合わせごとに記録を分ける。
export function bestKey() {
    // ひとりで走るときは、CPなどの使わない設定を変えても同じ記録を表示する。
    if (solo()) return ['apexTrial', settings.course, settings.scale, settings.width].join('.');
    return (
        'apexBest.seasons.' +
        fields
            .filter((field) => field !== 'mode')
            .map((field) => settings[field])
            .join('.')
    );
}
