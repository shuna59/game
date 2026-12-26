// 星を飛ばす burst と効果音を鳴らす sound で、キーを打った結果を伝える。

const canvas = document.querySelector<HTMLCanvasElement>('#stars')!;
const context = canvas.getContext('2d')!;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const mascot = document.querySelector('img')!;
const particles: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    z: number;
    spin: number;
    birth: number;
}[] = [];

// 画面の細かさに合わせて描画用の点を増やす。負荷を抑えるため最大2倍までにする。
function resize() {
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = innerWidth * ratio;
    canvas.height = innerHeight * ratio;
    canvas.style.width = innerWidth + 'px';
    canvas.style.height = innerHeight + 'px';
    context.scale(ratio, ratio);
}
resize();
window.addEventListener('resize', resize);
// 長い半径と短い半径を交互に使い、星の先端とくぼみを順につなぐ。
const star = new Path2D();
for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const radius = i % 2 ? 9 : 17;
    star.lineTo(radius * Math.cos(angle), radius * Math.sin(angle));
}
star.closePath();

// 前の絵を消し、それぞれの星が生まれてからの秒数を使って今の姿を描く。
function draw() {
    context.clearRect(0, 0, innerWidth, innerHeight);
    const now = performance.now();
    // 消えた星を途中で取り除いても、まだ調べていない星の番号が変わらないように後ろから見る。
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        const t = (now - p.birth) / 1000;

        // 1.15秒で消えきった星を外す。最後の星が消えたら次の描画を予約しない。
        if (t > 1.15) {
            particles.splice(i, 1);
            continue;
        }
        // 手前に飛んでくる星ほど大きく描き、移動する距離も大きくする。
        const scale = 1 / (1 - t * p.z);
        context.save();

        // 画面では下がプラス。最初は上に飛び、時間の2乗に比例して下へ引かれる。
        context.translate(
            p.x + p.vx * t * scale,
            p.y + (p.vy * t + 480 * t * t) * scale,
        );
        context.rotate(t * p.spin);
        context.scale(scale, scale);
        context.globalAlpha = Math.min(1, (1.15 - t) * 4);
        const angle = t * p.spin * 2;
        context.lineJoin = 'round';
        context.lineWidth = 3;
        // 星を少しずつずらして重ねると、回転したときに厚みが見える。
        for (let depth = 5; depth >= 0; depth--) {
            context.save();
            context.translate(depth * Math.sin(angle), 0);
            context.scale(Math.cos(angle), 1);
            context.fillStyle = depth ? '#ff9200' : '#ffdf29';
            context.strokeStyle = depth ? '#ff9200' : '#fff49b';
            context.stroke(star);
            context.fill(star);
            context.restore();
        }
        context.restore();
    }
    if (particles.length) requestAnimationFrame(draw);
}

// マスコットを弾ませて、そこから指定された数の星を飛ばす。
export function burst(count: number) {
    if (reduced.matches) return;
    const rect = mascot.getBoundingClientRect();
    mascot.getAnimations().forEach((animation) => animation.cancel());
    mascot.animate(
        [
            { transform: 'scale(1.12,.9)' },
            { transform: 'scale(.96,1.09)' },
            { transform: 'none' },
        ],
        { duration: 210 },
    );

    // 星がすでに飛んでいれば、動いている描画処理に新しい星を加えるだけでよい。
    if (!particles.length) requestAnimationFrame(draw);
    for (let i = 0; i < count; i++) {
        particles.push({
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height * 0.65,
            vx: (Math.random() > 0.5 ? 1 : -1) * (100 + Math.random() * 300),
            vy: -100 - Math.random() * 390,
            z: Math.random() * 0.55,
            spin: Math.random() * 12 - 6,
            birth: performance.now(),
        });
    }
}
let audio: AudioContext | undefined;
let reward: AudioBuffer | undefined;

// ボタン操作をきっかけに音を使えるようにする。ごほうびの音は初回だけ読み込む。
export function unlock() {
    if (!audio) {
        audio = new AudioContext();
        const ctx = audio;
        fetch(new URL('./reward.wav?inline', import.meta.url))
            .then((r) => r.arrayBuffer())
            .then((bytes) => ctx.decodeAudioData(bytes))
            .then((buffer) => (reward = buffer))
            .catch(() => {});
    }
    void audio.resume();
}

// 単語完成時は専用の音を優先する。読み込み中なら通常の電子音で知らせる。
export function sound(combo: number, complete = false) {
    if (!audio || audio.state === 'closed') return;
    const time = audio.currentTime;
    const gain = audio.createGain();
    gain.connect(audio.destination);
    if (complete && reward) {
        const source = audio.createBufferSource();
        source.buffer = reward;
        source.connect(gain);
        gain.gain.value = 0.32;
        source.start();
        return;
    }

    // ミスの合図は負の値で届く。ミスでは音を低くし、正解ではコンボに合わせて高くする。
    const tone = audio.createOscillator();
    tone.type = combo < 0 ? 'triangle' : 'sine';
    const pitch = combo < 0 ? 155 : 380 + Math.min(combo, 40) * 11;
    tone.frequency.setValueAtTime(pitch, time);
    tone.frequency.exponentialRampToValueAtTime(
        pitch * (combo < 0 ? 0.45 : 1.9),
        time + 0.073,
    );
    gain.gain.setValueAtTime(0.14, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
    tone.connect(gain);
    tone.start();
    tone.stop(time + 0.15);
}
export function silence() {
    void audio?.suspend();
}
