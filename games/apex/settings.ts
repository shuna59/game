// レース設定の候補と、今選んでいる値をまとめる。変更した値は次に開いたときも使える。
export const options = {
    course: ['サンセット・コーブ', 'スカイ・ストレート', 'パイン・スラローム'],
    scale: ['標準 ×1', 'ロング ×1.35', '耐久 ×1.65'],
    width: ['17 m', '22 m', '28 m'],
    opponents: ['5台', '8台', '11台'],
    level: ['初級', '中級', '上級'],
    obstacles: ['なし', 'バリケード', 'オイル', '両方'],
    items: ['なし', 'ターボ', 'シールド', '両方'],
};

export type Setting = keyof typeof options;
export const fields = Object.keys(options) as Setting[];
// 数字は選択肢の番号。例えば opponents が1なら、0から数えた2番目の「8台」になる。
export const settings = { course: 0, scale: 0, width: 1, opponents: 1, level: 1, obstacles: 3, items: 3 };
export type Settings = typeof settings;
export const widths = [17, 22, 28];
export const opponents = [5, 8, 11];

// 保存データに古い番号が入っていても、今ある選択肢だけ読み込む。
try {
    const saved = JSON.parse(localStorage.getItem('apexSettings') || '{}');
    for (const field of fields) {
        if (Number.isInteger(saved[field]) && options[field][saved[field]]) settings[field] = saved[field];
    }
} catch {
    /* 保存できないブラウザでも最初の設定で遊べる。 */
}

// コースや相手が違う記録を比べないように、設定の組み合わせごとに記録を分ける。
export function bestKey() {
    return 'apexBest.' + fields.map((field) => settings[field]).join('.');
}
