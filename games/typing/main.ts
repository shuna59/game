// キー入力を受け取り、round.ts の判定結果を画面と音に反映する。まず start → type → render の順に読んでみよう。

import { flare } from './glow';
import { burst, sound, unlock, silence } from './effects';
import { ROUND_MS, createRound, type Round, checkKey, accuracy } from './round';

// 時間の計算はミリ秒でそろえ、画面と音楽に渡すときに秒へ直す。
let round: Round;
let remaining = ROUND_MS;
let deadline = 0;
let playing = false;
let soundEnabled = true;

const get = (id: string) => document.getElementById(id)!;
const keys = get('keys') as HTMLInputElement;
const dialog = document.querySelector('dialog')!;
const bar = document.querySelector('progress')!;
const prompt = get('prompt');

// 文字を入れる場所を先に3つ作る。キーを押すたびに、中の文字だけを入れ替える。
const typed = document.createElement('span');
const cursor = document.createElement('u');
const rest = document.createTextNode('');
prompt.append(typed, cursor, rest);

const track = document.querySelector('audio')!;
track.volume = 0.26;
const music = get('music');

// プレイ中で、かつ音楽がオンのときだけ曲を流す。遊び方を開いている間も止める。
function syncMusic() {
    if (!playing || dialog.open || music.getAttribute('aria-pressed') === 'false') {
        track.pause();
        return;
    }
    // 曲もプレイした秒数まで進めてから再開する。
    track.currentTime = (ROUND_MS - remaining) / 1000;
    void track.play().catch((error) => {
        if (error.name !== 'AbortError') music.setAttribute('aria-pressed', 'false');
    });
}

// 音楽ボタンの押された状態を切り替え、すぐに再生状態にも反映する。
music.onclick = () => {
    music.setAttribute('aria-pressed', String(music.getAttribute('aria-pressed') !== 'true'));
    syncMusic();
    if (playing) keys.focus();
    else music.blur();
};

// 前回までの記録を読み込む。ブラウザが保存を許可していない場合も、0点から遊べる。
let best = 0;
try {
    best = Number(localStorage.getItem('starRushBest')) || 0;
} catch {}
get('record').textContent = String(best);

// 今の得点とお題を画面に写す。正解でもミスでも、判定のあとにここを通る。
function render() {
    const { score, combo, position, word } = round;
    get('word').textContent = word.label;
    const target = round.answer;
    // 長いお題は文字を少し小さくして、スマホでも折り返して読めるようにする。
    prompt.classList.toggle('long', target.length > 15);
    get('word').classList.toggle('long', word.label.length > 12);
    get('score').textContent = String(score);
    get('combo').textContent = String(combo);
    // 答えを「入力済み」「次の一文字」「その後」に分けて、次のキーだけを目立たせる。
    typed.textContent = target.slice(0, position);
    cursor.textContent = target[position];
    rest.data = target.slice(position + 1);
}

// 時間切れになったら入力と音楽を止め、今回の結果を表示する。
function finish() {
    const { score, maxCombo } = round;
    playing = false;
    syncMusic();
    keys.blur();
    get('play').hidden = true;
    get('actions').hidden = get('result').hidden = false;
    get('rank').textContent = score > best ? 'ベスト更新！' : 'タイムアップ！';
    get('total').textContent = '★ ' + score;
    get('details').textContent = `最大 ${maxCombo} コンボ　正確率 ${accuracy(round)}%`;
    get('start').querySelector('span')!.textContent = 'もう一度';

    // 更新したかどうかを画面に表示してから、次の挑戦で使う記録を書き換える。
    if (score > best) {
        best = score;
        get('record').textContent = String(best);
        try {
            localStorage.setItem('starRushBest', String(best));
        } catch {}
    }
    flare(3);
    burst(36);
    if (soundEnabled) sound(1, true);
}

function tick() {
    if (!playing || dialog.open) return;
    // タイマーの呼び出しが遅れても、終了時刻との差を使えば残り時間がずれにくい。
    remaining = Math.max(0, deadline - performance.now());
    get('time').textContent = String(Math.ceil(remaining / 1000));
    bar.value = remaining / 1000;
    if (!remaining) finish();
}

// 残り時間の表示を50ミリ秒ごとに更新する。
setInterval(tick, 50);

// スタートと再挑戦は同じ準備をする。自己ベストや音の設定は引き継ぐ。
function start() {
    if (playing || dialog.open) return;
    if (soundEnabled) unlock();
    playing = true;
    round = createRound();
    document.body.classList.add('active');
    get('intro').hidden = get('result').hidden = get('actions').hidden = true;
    get('play').hidden = false;
    render();

    // スマホでもすぐに入力できるように、入力欄を選んでから時間を計り始める。
    keys.focus({ preventScroll: true });
    deadline = performance.now() + ROUND_MS;
    tick();
    syncMusic();
    flare(2);
    burst(12);
    if (soundEnabled) sound(1);
}

// 間違えた位置がわかるように、答えを赤くして左右に揺らす。
function showMiss() {
    if (soundEnabled) sound(-1);
    prompt.animate(
        [
            { color: '#ff4263', transform: 'translateX(-4px)' },
            { transform: 'translateX(4px)' },
            { transform: 'none' },
        ],
        180,
    );
}

function flashLevel(combo: number, completed: boolean) {
    // 10コンボごとの光をいちばん強くし、単語を完成させたときも少し強く光らせる。
    if (combo % 10 === 0) return 3;
    if (completed) return 2;
    return 1;
}

function type(key: string) {
    // タイマーの更新と更新の間に時間切れになることもあるので、入力の直前にも確認する。
    tick();
    if (!playing || dialog.open) return;

    // 採点と次のお題の準備は round.ts に任せ、ここでは結果に合った演出を選ぶ。
    const result = checkKey(round, key, remaining);
    if (!result.correct) {
        showMiss();
    } else {
        const { combo } = round;
        const { completed, stars } = result;

        flare(flashLevel(combo, completed), combo);
        burst(stars + (completed ? 10 : 0));
        if (soundEnabled) sound(combo, completed);
    }
    render();
}

// 遊び方を開く直前に残り時間を確定する。プレイ中だけ再開とリセットを選べる。
function pause() {
    if (dialog.open) return;
    tick();
    get('reset').hidden = !playing;
    get('close').textContent = playing ? '再開' : 'とじる';
    dialog.showModal();
    syncMusic();
}
dialog.onclose = () => {
    if (playing) {
        // 一時停止中は残り時間を保ち、再開した時点から数え直す。
        deadline = performance.now() + remaining;
        syncMusic();
        keys.focus();
    }
};
get('close').onclick = () => dialog.close();

// 先にプレイを終了しておくと、ダイアログを閉じてもタイマーが再開しない。
get('reset').onclick = () => {
    playing = false;
    dialog.close();
    document.body.classList.remove('active');
    get('play').hidden = true;
    get('intro').hidden = get('actions').hidden = false;
    get('start').querySelector('span')!.textContent = 'スタート';
};
get('pause').onclick = get('help').onclick = pause;

// 別のタブを見ている間に制限時間を使い切らないようにする。
document.onvisibilitychange = () => {
    if (document.hidden && playing) pause();
};

// 効果音をオンにしたら、音量を確かめられるように一音鳴らす。
get('sound').onclick = () => {
    soundEnabled = !soundEnabled;
    get('sound').setAttribute('aria-pressed', String(soundEnabled));
    if (soundEnabled) {
        unlock();
        sound(1);
    } else silence();
    if (playing) keys.focus();
    else get('sound').blur();
};
get('start').onclick = start;
get('play').onclick = () => {
    if (!dialog.open) keys.focus();
};

// ショートカットや日本語の変換中のキーは、ゲームの入力に数えない。
document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;

    // 一時停止中も先に判定し、Esc でダイアログだけが閉じるのを防ぐ。
    if (e.key === 'Escape' && (playing || (!dialog.open && !get('result').hidden))) {
        e.preventDefault();
        if (e.repeat) return;
        playing = false;
        dialog.close();
        start();
        return;
    }
    if (playing && e.key === 'Enter') {
        e.preventDefault();
        if (e.repeat) return;
        if (dialog.open) dialog.close();
        else pause();
        return;
    }
    if (dialog.open) return;

    // 開始前のスペースはスタートに使う。押しっぱなしで届く2回目以降の入力は無視する。
    if (!playing && e.code === 'Space') {
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        if (!e.repeat) start();
    } else if (playing && e.key.length === 1) {
        e.preventDefault();
        if (!e.repeat) type(e.key);
    }
});

// 貼り付けでお題を一度にクリアできないようにする。
keys.onpaste = (e) => e.preventDefault();
// スマホのキーボードからまとめて届いた文字も、一文字ずつ同じルールで判定する。
keys.oninput = (e) => {
    if ((e as InputEvent).isComposing) return;
    const value = keys.value;
    keys.value = '';
    for (const key of value) type(key);
};
