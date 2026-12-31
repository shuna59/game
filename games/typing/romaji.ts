// かなを打つ方法をまとめ、入力済みのキーから次に表示するローマ字を探す。
// 画面表示も正解判定も、同じ remainingKeys を使う。

// 左端が最初に表示する打ち方。空白で区切ったほかの打ち方も正解になる。
const spellings: Record<string, string> = {
    あ: 'a', い: 'i yi', う: 'u wu whu', え: 'e', お: 'o',
    か: 'ka ca', き: 'ki', く: 'ku cu qu', け: 'ke', こ: 'ko co',
    さ: 'sa', し: 'shi si ci', す: 'su', せ: 'se ce', そ: 'so',
    た: 'ta', ち: 'chi ti', つ: 'tsu tu', て: 'te', と: 'to',
    な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
    は: 'ha', ひ: 'hi', ふ: 'fu hu', へ: 'he', ほ: 'ho',
    ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
    や: 'ya', ゆ: 'yu', よ: 'yo',
    ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
    わ: 'wa', を: 'wo', ー: '-',
    が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
    ざ: 'za', じ: 'ji zi', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
    だ: 'da', ぢ: 'di', づ: 'du', で: 'de', ど: 'do',
    ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
    ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
    ぁ: 'xa la', ぃ: 'xi li xyi lyi', ぅ: 'xu lu', ぇ: 'xe le xye lye', ぉ: 'xo lo',
    ゃ: 'xya lya', ゅ: 'xyu lyu', ょ: 'xyo lyo', ゎ: 'xwa lwa', っ: 'xtu ltu xtsu ltsu',
    ふぁ: 'fa fwa', ふぃ: 'fi fwi fyi', ふぇ: 'fe fwe fye', ふぉ: 'fo fwo', ふゅ: 'fyu',
    うぃ: 'wi whi', うぇ: 'we whe', うぉ: 'who', いぇ: 'ye',
    てぃ: 'thi', でぃ: 'dhi', てゅ: 'thu', でゅ: 'dhu', とぅ: 'twu', どぅ: 'dwu',
    つぁ: 'tsa', つぃ: 'tsi', つぇ: 'tse', つぉ: 'tso',
    くぁ: 'qa kwa', くぃ: 'qi kwi', くぇ: 'qe kwe', くぉ: 'qo kwo',
    ゔ: 'vu', ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo', ゔゅ: 'vyu',
};

// 例えば「ちゃ」「ちゅ」「ちぇ」「ちょ」には、同じ ch・ty・cy が使える。
const pairs = {
    き: 'ky', ぎ: 'gy', し: 'sh sy', じ: 'j jy zy', ち: 'ch ty cy', ぢ: 'dy',
    に: 'ny', ひ: 'hy', び: 'by', ぴ: 'py', み: 'my', り: 'ry',
};
for (const [kana, starts] of Object.entries(pairs)) {
    for (const [small, vowel] of Object.entries({ ゃ: 'a', ゅ: 'u', ぇ: 'e', ょ: 'o' })) {
        spellings[kana + small] = starts.split(' ').map(start => start + vowel).join(' ');
    }
}

// カタカナは文字コードを96戻すと、対応するひらがなになる。長音はそのまま残す。
export function reading(label: string) {
    return label.replace(/[ァ-ヴ]/g, letter => String.fromCharCode(letter.charCodeAt(0) - 96));
}

type Choice = { keys: string; size: number };

// お題の先頭で打てるキーと、それで何文字のかなが進むかを組にする。
function choices(text: string): Choice[] {
    if (text[0] === 'ん') {
        // 「んあ」を na と打つと「な」になるので、母音やヤ行の前、語尾では nn で確定する。
        const single = text.length > 1 && !'あいうえおやゆよ'.includes(text[1]);
        return [...(single ? ['n'] : []), 'nn', 'xn', "n'"].map(keys => ({ keys, size: 1 }));
    }

    const options: Choice[] = [];
    if (text[0] === 'っ' && text.length > 1) {
        // 次の音とセットで考えると「っち」は cchi、tti、tchi のどれでも打てる。
        for (const { keys, size } of choices(text.slice(1))) {
            if (/^[^aiueon-]/.test(keys)) options.push({ keys: keys[0] + keys, size: size + 1 });
            if (keys.startsWith('ch')) options.push({ keys: 't' + keys, size: size + 1 });
        }
    }

    // 「きゃ」は kya を先に案内する。ki と打った場合は小さい「ゃ」を別に入力できる。
    for (const size of [2, 1]) {
        if (text.length < size) continue;
        const list = spellings[text.slice(0, size)];
        if (list) for (const keys of list.split(' ')) options.push({ keys, size });
    }
    return options;
}

// 残りが空文字なら完成。どの打ち方にも続かない場合だけ null を返す。
export function remainingKeys(text: string, typed: string): string | null {
    if (!text) return typed ? null : '';
    for (const { keys, size } of choices(text)) {
        const rest = text.slice(size);
        if (typed.startsWith(keys)) {
            // 先頭の音が打てたら、残りのかなでも同じように候補を探す。
            const tail = remainingKeys(rest, typed.slice(keys.length));
            if (tail !== null) return tail;
        } else if (keys.startsWith(typed)) {
            // 音の途中なら、その音の残りと、この先のお手本をつなげる。
            const tail = remainingKeys(rest, '');
            if (tail !== null) return keys.slice(typed.length) + tail;
        }
    }
    return null;
}
