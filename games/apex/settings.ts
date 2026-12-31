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
    level: ['弱い', '普通', '強い', 'ゲキムズ', '鬼'],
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

// 初回は主に指で操作する端末でタッチ操作を有効にし、次回からは自分で選んだ設定を使う。
export let touch = matchMedia('(pointer: coarse)').matches;
let keyboardAutoAccel = true;
try {
    const savedTouch = localStorage.getItem('apexTouch');
    if (savedTouch !== null) touch = savedTouch === 'on';
    keyboardAutoAccel = localStorage.getItem('apexAutoAccel') !== 'off';
} catch {
    // 読み込めないときは初回の設定で遊べる。
}

// タッチ操作にはアクセルボタンがないので、キーボード用の設定を残したまま自動で加速する。
export function usesAutoAccel() {
    return touch || keyboardAutoAccel;
}

// 操作方法を変えても自己ベストが共通になるように、レース条件とは別に保存する。
function saveControl(key: string, enabled: boolean) {
    try {
        localStorage.setItem(key, enabled ? 'on' : 'off');
    } catch {
        // 保存できなくても、今の画面では選んだ設定を使える。
    }
}

// モード選択画面のボタンで、レース中のタッチ操作パネルを出すか決める。
export function toggleTouch() {
    touch = !touch;
    saveControl('apexTouch', touch);
}

// キーボードでアクセルを押し続けなくても加速するかを切り替える。
export function toggleAutoAccel() {
    keyboardAutoAccel = !keyboardAutoAccel;
    saveControl('apexAutoAccel', keyboardAutoAccel);
}

// CPレースの長さは保存したまま、タイムアタックでは必ずロング（番号1）を使う。
export function courseScale(choice: Settings = settings) {
    return choice.mode === 1 ? 1 : choice.scale;
}

export function solo() {
    return settings.mode === 1;
}

// コースや相手が違う記録を比べないように、設定の組み合わせごとに記録を分ける。
export function bestKey() {
    // ひとりで走るときは、CPなどの使わない設定を変えても同じ記録を表示する。
    if (solo()) return ['apexTrial', settings.course, courseScale(), settings.width].join('.');
    return (
        'apexBest.seasons.' +
        fields
            .filter((field) => field !== 'mode')
            .map((field) => settings[field])
            .join('.')
    );
}
