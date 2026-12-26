import { burst, sound, unlock, silence } from './effects';
const words = `ほし hoshi
そら sora
にじ niji
つき tsuki
うみ umi
ひかり hikari
ぎんが ginga
あおぞら aozora
すいせい suisei
ロケット roketto
オーロラ o-rora
わたあめ wataame
ふうせん fuusen
きらきら kirakira
ながれぼし nagareboshi
たからばこ takarabako
レモン remon
こねこ koneko
さくら sakura
あさひ asahi
いちご ichigo
アイス aisu
ペンギン pengin
しろくま shirokuma
ひまわり himawari
そよかぜ soyokaze
ほしぞら hoshizora
うちゅう uchuu
ピアノ piano
プリン purin
こもれび komorebi
イルカ iruka
はなび hanabi
きぼう kibou
パレード pare-do
かみなり kaminari
チョコ choko
ポップ poppu
ジャンプ janpu
スピード supi-do`
    .split('\n')
    .map((line) => line.split(' '));
const get = (id: string) => document.getElementById(id)!;
const keys = get('keys') as HTMLInputElement;
const dialog = document.querySelector('dialog')!;
const bar = document.querySelector('progress')!;
const prompt = get('prompt');
const typed = document.createElement('span');
const cursor = document.createElement('u');
const rest = document.createTextNode('');
prompt.append(typed, cursor, rest);
let playing = false,
    enabled = true;
let score = 0,
    combo = 0,
    maxCombo = 0,
    correct = 0,
    miss = 0;
let remaining = 60000,
    deadline = 0;
let pool: string[][] = [];
let target = '',
    position = 0;
let best = 0;
try {
    best = Number(localStorage.getItem('starRushBest')) || 0;
} catch {}
get('record').textContent = String(best);
function next() {
    if (!pool.length) pool = words.slice();
    const [[label, answer]] = pool.splice(
        Math.floor(Math.random() * pool.length),
        1,
    );
    get('word').textContent = label;
    target = answer;
    position = 0;
}
function render() {
    get('score').textContent = String(score);
    get('combo').textContent = String(combo);
    typed.textContent = target.slice(0, position);
    cursor.textContent = target[position];
    rest.data = target.slice(position + 1);
}
function finish() {
    playing = false;
    keys.blur();
    get('play').hidden = true;
    get('actions').hidden = get('result').hidden = false;
    get('rank').textContent = score > best ? 'ベスト更新！' : 'タイムアップ！';
    get('total').textContent = '★ ' + score;
    get('details').textContent =
        '最大 ' +
        maxCombo +
        ' コンボ　正確率 ' +
        Math.round((100 * correct) / Math.max(1, correct + miss)) +
        '%';
    get('start').querySelector('span')!.textContent = 'もう一度';
    if (score > best) {
        best = score;
        get('record').textContent = String(best);
        try {
            localStorage.setItem('starRushBest', String(best));
        } catch {}
    }
    burst(36);
    if (enabled) sound(1, true);
}
function tick() {
    if (!playing || dialog.open) return;
    remaining = Math.max(0, deadline - performance.now());
    get('time').textContent = String(Math.ceil(remaining / 1000));
    bar.value = remaining / 1000;
    if (!remaining) finish();
}
setInterval(tick, 50);
function start() {
    if (playing || dialog.open) return;
    if (enabled) unlock();
    playing = true;
    score = combo = maxCombo = correct = miss = 0;
    pool = [];
    document.body.classList.add('active');
    get('intro').hidden = get('result').hidden = get('actions').hidden = true;
    get('play').hidden = false;
    next();
    render();
    keys.focus({ preventScroll: true });
    deadline = performance.now() + 60000;
    tick();
    burst(12);
    if (enabled) sound(1);
}
function type(key: string) {
    tick();
    if (!playing || dialog.open) return;
    if (key.toLowerCase() !== target[position]) {
        combo = 0;
        miss++;
        if (enabled) sound(-1);
        prompt.animate(
            [
                { color: '#ff4263', transform: 'translateX(-4px)' },
                { transform: 'translateX(4px)' },
                { transform: 'none' },
            ],
            180,
        );
    } else {
        correct++;
        combo++;
        maxCombo = Math.max(combo, maxCombo);
        const stars = Math.min(5, 1 + Math.floor(combo / 10));
        score += stars;
        position++;
        const done = position === target.length;
        if (done) {
            score += 5;
            next();
        }
        burst(stars + (done ? 10 : 0));
        if (enabled) sound(combo, done);
    }
    render();
}
function pause() {
    if (dialog.open) return;
    tick();
    get('reset').hidden = !playing;
    get('close').textContent = playing ? '再開' : 'とじる';
    dialog.showModal();
}
dialog.onclose = () => {
    if (playing) {
        deadline = performance.now() + remaining;
        keys.focus();
    }
};
get('close').onclick = () => dialog.close();
get('reset').onclick = () => {
    playing = false;
    dialog.close();
    document.body.classList.remove('active');
    get('play').hidden = true;
    get('intro').hidden = get('actions').hidden = false;
    get('start').querySelector('span')!.textContent = 'スタート';
};
get('pause').onclick = get('help').onclick = pause;
document.onvisibilitychange = () => {
    if (document.hidden && playing) pause();
};
get('sound').onclick = () => {
    enabled = !enabled;
    get('sound').setAttribute('aria-pressed', String(enabled));
    if (enabled) {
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
document.addEventListener('keydown', (e) => {
    if (dialog.open || e.ctrlKey || e.metaKey || e.altKey || e.isComposing)
        return;
    if (playing && e.key === 'Escape') {
        e.preventDefault();
        pause();
        return;
    }
    if (!playing && e.code === 'Space') {
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        if (!e.repeat) start();
    } else if (playing && e.key.length === 1) {
        e.preventDefault();
        if (!e.repeat) type(e.key);
    }
});
keys.onpaste = (e) => e.preventDefault();
keys.oninput = (e) => {
    if ((e as InputEvent).isComposing) return;
    const value = keys.value;
    keys.value = '';
    for (const key of value) type(key);
};
