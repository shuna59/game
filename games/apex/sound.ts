// Web Audio で走行音と短い効果音を作る。走行中の変化は updateSound からたどれる。
import type { Kart } from './race';
import { length } from './track';

// 最初のボタン操作で音を準備する。音の流れは /docs/sound.md を参照。
function createSound() {
    const ctx = new AudioContext();
    const master = ctx.createGain();
    master.connect(ctx.destination);
    function channel() {
        const gain = ctx.createGain();
        gain.gain.value = 0;
        gain.connect(master);
        return gain;
    }

    // 低いエンジン音と、その約2倍の高さのうなりを重ねる。
    const engine = channel();
    const filter = ctx.createBiquadFilter();
    filter.frequency.value = 420;
    filter.connect(engine);
    const motor = ctx.createOscillator(),
        harmonic = ctx.createOscillator();
    motor.type = 'triangle';
    harmonic.type = 'sawtooth';
    motor.connect(filter);
    harmonic.connect(filter);
    motor.start();
    harmonic.start();

    // 2秒分の雑音から、風の低い音とタイヤの高い音を別々に取り出す。
    const noise = ctx.createBuffer(1, 2 * ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    function noiseBand(frequency: number, q: number) {
        const source = ctx.createBufferSource(),
            band = ctx.createBiquadFilter(),
            volume = channel();
        source.buffer = noise;
        source.loop = true;
        band.type = 'bandpass';
        band.frequency.value = frequency;
        band.Q.value = q;
        source.connect(band).connect(volume);
        source.start();
        return { volume, band };
    }
    return { ctx, master, engine, motor, harmonic, wind: noiseBand(380, 0.6), tyres: noiseBand(1350, 5) };
}
let sound: ReturnType<typeof createSound> | undefined;

// 端末が音を再生できないときも、レース自体は続けられる。
export function enableSound(muted: boolean) {
    if (!window.AudioContext) return;
    sound ??= createSound();
    sound.master.gain.setTargetAtTime(muted ? 0 : 0.74, sound.ctx.currentTime, 0.012);
    void sound.ctx.resume().catch(() => {});
}

// 高さを滑らかに変えながら音量を下げて、合図の終わりで雑音が入らないようにする。
export function beep(
    start: number,
    end = start,
    duration = 0.29,
    volume = 0.15,
    type: OscillatorType = 'sine',
    delay = 0,
) {
    if (!sound) return;
    const { ctx, master } = sound;
    const now = ctx.currentTime + delay;
    const tone = ctx.createOscillator(),
        level = ctx.createGain();
    tone.type = type;
    tone.frequency.setValueAtTime(start, now);
    tone.frequency.exponentialRampToValueAtTime(end, now + duration);
    level.gain.setValueAtTime(0.001, now);
    level.gain.linearRampToValueAtTime(volume, now + 0.008);
    level.gain.exponentialRampToValueAtTime(0.001, now + duration);
    tone.connect(level).connect(master);
    tone.start(now);
    tone.stop(now + duration);
}

// 走行中は短い金属音。結果画面ではゴールの合図から少し遅らせ、余韻を長くする。
export function achievementSound(result: boolean) {
    const delay = result ? 0.22 : 0.04;
    const duration = result ? 0.85 : 0.34;
    const pitch = result ? 920 : 1360;
    beep(pitch, pitch * 1.02, duration, 0.18, 'sine', delay);
    beep(pitch * 2.03, pitch * 2, duration * 0.6, 0.07, 'sine', delay);
    if (result) beep(1550, 1950, 0.52, 0.1, 'triangle', delay + 0.14);
}

// 障害物やアイテムに触れた瞬間だけ鳴らし、何が起きたか耳でも分かるようにする。
export function gateSound(notice: string) {
    if (notice === 'HIT!') beep(150, 32, 0.36, 0.29, 'triangle');
    if (notice === 'SPIN!') beep(970, 190, 0.78, 0.1, 'sawtooth');
    // 対向車は低い衝突音と短い金属音を重ね、横棒に当たった音と区別する。
    if (notice === 'CRASH!') {
        beep(175, 36, 0.42, 0.38, 'triangle');
        beep(720, 60, 0.16, 0.13, 'sawtooth');
    }
    if (notice === 'SHIELD') beep(480, 1740, 0.53);
    if (notice === 'BLOCK!') beep(1510, 430, 0.34);
    if (notice === 'TURBO') beep(210, 1250, 0.55, 0.19, 'triangle');
}

let boosting = false,
    lap = 0;
// 一時停止中は走行音だけを消す。再開時にブーストや周回の合図を二重に鳴らさない。
export function updateSound(k: Kart, running: boolean, counting: boolean) {
    if (!sound) return;
    const { ctx, engine, motor, harmonic, wind, tyres } = sound;
    const now = ctx.currentTime;
    if (counting) {
        lap = 0;
        boosting = false;
    }
    const boost = k.boost > 0;
    const nextLap = Math.max(0, Math.floor(k.s / length));
    if (running) {
        if (boost && !boosting && !(k.notice === 'TURBO' && k.noticeTime > 0))
            beep(125, 830, 0.46, 0.19, 'triangle');
        if (nextLap > lap) beep(710, 1160, 0.35);
        lap = nextLap;
        boosting = boost;
    }

    // 速度が上がるほど風が強くなる。ギアが上がったところで回転音を少し下げる。
    const gear = Math.floor(k.v / 12);
    const frequency = 47 + k.v * 4.6 - gear * 21 + (boost ? 32 : 0);
    motor.frequency.setTargetAtTime(frequency, now, 0.06);
    harmonic.frequency.setTargetAtTime(frequency * 2.015, now, 0.05);
    engine.gain.setTargetAtTime(running ? 0.066 : counting ? 0.025 : 0, now, 0.04);
    wind.volume.gain.setTargetAtTime(running ? k.v * 0.002 + (boost ? 0.13 : 0) : 0, now, 0.08);

    // 横滑りが大きいほどタイヤが鳴り、ハンドルの切れ角で音の高さが変わる。
    const slide = k.impact === 'oil' ? 1 : Math.min(1, Math.abs(k.lateral) / 7);
    tyres.band.frequency.setTargetAtTime(980 + Math.abs(k.steer) * 740, now, 0.045);
    tyres.volume.gain.setTargetAtTime(running ? slide * (k.drift ? 0.29 : 0.12) : 0, now, 0.04);
}
