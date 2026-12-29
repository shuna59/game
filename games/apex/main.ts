/// <reference types="@webgpu/types" />
// レースの進行と画面表示を担当する。frame から advanceRace で車を動かし、draw でその結果を映す。

import { addEffects, clearMarks, resetSparks, sparks, tyreMarks, updateSparks } from './effects';
import { updateTraffic } from './traffic';
import { setupMenu, mapRoute } from './menu';
import { settings, options, bestKey } from './settings';
import { length, track, clamp, rebuildTrack } from './track';
import * as T from 'three';
import { scene, sky, sunlight, clock, rebuildWorld } from './world';
import { buildKart } from './kart';
import {
    launch,
    fleet,
    racers,
    keys,
    order,
    reset,
    player,
    step,
    touch,
    BOOST_THRESHOLD,
    LAP_COUNT,
} from './race';

const ui = (s: string) => document.querySelector<HTMLElement>(s)!;
const canvas = ui('#view') as HTMLCanvasElement;
const ctx = canvas.getContext('webgl2', { antialias: true, alpha: false });
if (!ctx) {
    ui('#info').textContent = 'このゲームには WebGL 2 対応のブラウザが必要です。';
    ui('#start').hidden = true;
    throw Error('WebGL2 unavailable');
}
const renderer = new T.WebGLRenderer({ canvas, context: ctx });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
const camera = new T.PerspectiveCamera(60, 1, 0.08, 700);
let dirty = true,
    resolution = 1,
    slowFrames = 0;

// 画面の縦横比に合わせてカメラと描画サイズを更新し、停止中でも一度描き直す。
function resize() {
    dirty = true;
    camera.aspect = innerWidth / innerHeight;
    renderer.setPixelRatio(
        resolution * Math.min(1.75, devicePixelRatio, Math.sqrt(2000000 / (innerWidth * innerHeight))),
    );
    renderer.setSize(innerWidth, innerHeight, false);
    camera.updateProjectionMatrix();
}
resize();
addEventListener('resize', resize);
// 周囲の景色を最初に一度だけ撮影し、車体への映り込みに使う。
const cube = new T.WebGLCubeRenderTarget(128, {
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
});
const probe = new T.CubeCamera(0.1, 700, cube);
probe.position.set(0, 1, 0);
probe.update(renderer, scene);
scene.environment = cube.texture;
const cars = fleet.map(buildKart);
addEffects();

const hud = ui('section'),
    start = ui('#start'),
    pause = ui('#pause'),
    sound = ui('#sound');
const info = ui('#info'),
    title = ui('h1');
let state: 'menu' | 'count' | 'run' | 'paused' | 'end' = 'menu';
let elapsed = 0,
    remaining = 3,
    pendingSeconds = 0;

// 先に100分の1秒単位に丸めてから、1分にあたる6000ごとに分と秒を分ける。
const fmt = (s: number) =>
    Math.floor(Math.round(s * 100) / 6000) +
    ':' +
    ((Math.round(s * 100) % 6000) / 100).toFixed(2).padStart(5, '0');
let best = 0;
// 変更後の条件に合う自己ベストだけを表示する。
function showMenu() {
    ui('#setup').textContent = '詳細設定';
    best = 0;
    try {
        best = Number(localStorage.getItem(bestKey())) || 0;
    } catch {}
    showBest();
    title.innerHTML = 'APEX<br><em>RUSH</em>';
    ui('#start span').textContent = 'レース開始';
    ui('#quick').hidden = false;
    info.textContent = '';
    ui('#summary').textContent =
        options.width[settings.width] + '　/　' + LAP_COUNT + '周　/　' + racers.length + '台';
}
function showBest() {
    ui('#best').textContent = best ? 'BEST　' + fmt(best) : '';
}
showMenu();
let audio: AudioContext | undefined, motor: OscillatorNode, gain: GainNode;
let muted = false;

// 初回にエンジン音を作り、走行中は同じ音の高さを速度に合わせて変える。
function engine() {
    if (!audio) {
        audio = new AudioContext();
        motor = audio.createOscillator();
        motor.type = 'sawtooth';
        gain = audio.createGain();
        gain.gain.value = 0;
        const filter = audio.createBiquadFilter();
        filter.frequency.value = 320;
        motor.connect(filter).connect(gain).connect(audio.destination);
        motor.start();
    }
    void audio.resume();
}

// 信号音は約0.3秒で消える。周波数 f を大きくすると高い音になる。
function beep(f: number) {
    if (!audio || muted) return;
    const osc = audio.createOscillator(),
        g = audio.createGain();
    osc.frequency.value = f;
    g.gain.value = 0.14;
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.32);
    osc.connect(g).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + 0.33);
}
function soundLabel() {
    sound.textContent = muted ? 'SOUND OFF' : 'SOUND ON';
}
soundLabel();
sound.onclick = () => {
    muted = !muted;
    soundLabel();
    engine();
    beep(660);
};

// メニューを開くときは、走行中だけ使うメーターと一時停止ボタンを隠す。
function panel(open: boolean) {
    for (const s of ['main', '#shade', 'footer']) ui(s).hidden = !open;
    hud.hidden = open;
    pause.hidden = open;
}

// 再開なら途中から走る。新しいレースなら車とタイマーを戻し、3秒の合図を始める。
function begin() {
    engine();
    if (state === 'paused') {
        state = 'run';
    } else {
        reset();
        clearMarks();
        remaining = 3;
        dashReady = false;
        elapsed = 0;
        pendingSeconds = 0;
        state = 'count';
        beep(440);
    }
    resetSparks();
    panel(false);
    start.blur();
}
start.onclick = begin;

// 走行中だけ一時停止できる。再開したときに曲がり続けないよう、押していたキーを忘れる。
function stop() {
    if (state !== 'run') return;
    state = 'paused';
    dirty = true;
    panel(true);
    ui('#quick').hidden = true;
    keys.clear();
    title.innerHTML = 'PIT<br><em>STOP</em>';
    info.textContent = '一時停止中';
    ui('#start span').textContent = 'レース再開';
    ui('#setup').textContent = '設定を変えてやり直す';
}
pause.onclick = stop;

// 先にゴールした車の数から順位を出す。自己ベストはタイムが短いほどよい。
function finish() {
    state = 'end';
    dirty = true;
    panel(true);
    ui('#quick').hidden = true;
    keys.clear();
    beep(990);
    if (!best || elapsed < best) {
        best = elapsed;
        try {
            localStorage.setItem(bestKey(), String(best));
        } catch {}
        showBest();
    }
    const rank = racers.filter((r) => r.finish && r.finish < elapsed).length + 1;
    title.innerHTML = rank + '<em> / ' + racers.length + '</em>';
    info.textContent = 'FINISH　' + fmt(elapsed);
    ui('#start span').textContent = 'もう一度';
    ui('#setup').textContent = '詳細設定';
}

// 「2」で押し始めたときだけ発進の準備をする。キーの自動連打で早押しが成功するのを防ぐ。
let dashReady = false;
function press(key: string) {
    if (key === 'Space' && state === 'count' && !keys.has(key)) {
        dashReady = Math.ceil(remaining) === 2;
        if (dashReady) beep(660);
    }
    keys.add(key);
}

// GOより先に指を離したら、ダッシュの準備を取り消す。
function release(key: string) {
    if (key === 'Space') dashReady = false;
    keys.delete(key);
}

// WASD と矢印キーを同じ操作として扱い、押している間だけ keys に残す。
const codes: Record<string, string> = {
    KeyA: 'ArrowLeft',
    KeyD: 'ArrowRight',
    KeyW: 'ArrowUp',
    KeyS: 'ArrowDown',
};
addEventListener('keydown', (e) => {
    // 設定を選んでいる間は矢印や決定キーをブラウザの通常の操作に使う。
    if (document.querySelector('dialog')!.open) return;
    if (!hud.hidden && e.code === 'Space') e.preventDefault();
    else if (e.target instanceof HTMLButtonElement && (e.code === 'Enter' || e.code === 'Space')) return;
    if (e.code === 'Escape' && !e.repeat) {
        if (state === 'paused') begin();
        else stop();
    }
    if (e.code === 'Enter' && !e.repeat && !ui('main').hidden) {
        begin();
        return;
    }
    const key = codes[e.code] || e.code;
    if (key.startsWith('Arrow') || key === 'Space') {
        e.preventDefault();
        if (!e.repeat) press(key);
    }
});
addEventListener('keyup', (e) => release(codes[e.code] || e.code));
addEventListener('blur', () => {
    dashReady = false;
    keys.clear();
    stop();
});

// 画面のボタンもキーと同じ仕組みで扱う。指がボタンから外れても、離したことを受け取る。
document.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((b) => {
    b.onpointerdown = (e) => {
        b.setPointerCapture(e.pointerId);
        press(b.dataset.key!);
        b.classList.add('active');
    };
    b.onlostpointercapture = () => {
        release(b.dataset.key!);
        b.classList.remove('active');
    };
    b.oncontextmenu = (e) => e.preventDefault();
});

// コースを選び直すときだけ、現在の道に合う縮尺でミニマップを作る。
const map = (ui('#map') as HTMLCanvasElement).getContext('2d')!;
function buildMap() {
    const points = Array.from({ length: 301 }, (_, i) => track((i * length) / 300).p);
    return mapRoute(points, 360, 300);
}
let route = buildMap();

// 設定の決定から、道、景色、出場車、地図の順に作り直してスタート前に戻る。
setupMenu((rebuild) => {
    if (rebuild) {
        rebuildTrack();
        rebuildWorld();
    }
    reset();
    clearMarks();
    route = buildMap();
    state = 'menu';
    dirty = true;
    keys.clear();
    showMenu();
});

// 加速中は BOOST を優先し、十分にためたらキーを離す合図を出す。
function drivingMessage() {
    if (player.noticeTime > 0) return player.notice;
    if (player.boost > 0) return 'BOOST';
    if (player.charge > BOOST_THRESHOLD) return 'RELEASE!';
    if (player.drift) return 'DRIFT';
    return '';
}

function dashboard() {
    ui('#feedback').textContent = drivingMessage();
    ui('#feedback').style.color = player.charge > BOOST_THRESHOLD ? '#ffb322' : '#72faff';
    ui('#status').textContent = player.shield > 0 ? '◆ SHIELD ' + player.shield.toFixed(1) + ' s' : '';
    drawMap();
    updateMeters();
}

function drawMap() {
    map.clearRect(0, 0, 360, 300);
    map.strokeStyle = '#091832ba';
    map.lineWidth = 19;
    map.stroke(route.line);
    map.strokeStyle = '#fffd';
    map.lineWidth = 7;
    map.stroke(route.line);
    // 0番の自分を最後に描くと、他の車と重なっても見失いにくい。
    for (const r of [...racers].reverse()) {
        const { p } = track(r.s);
        map.beginPath();
        const { x, y } = route.project(p);
        map.arc(x, y, r.id ? 7 : 12, 0, 7);
        map.fillStyle = r.id ? '#132443' : '#ff581c';
        map.fill();
        map.lineWidth = 3;
        map.stroke();
    }
}

function updateMeters() {
    ui('#rank').innerHTML = '<strong>' + (order().indexOf(player) + 1) + '</strong>/ ' + racers.length;
    ui('#lap').innerText =
        'LAP　' + clamp(1 + Math.floor(player.s / length), 1, LAP_COUNT) + ' / ' + LAP_COUNT;
    ui('#time').innerText = fmt(elapsed);
    ui('#meter strong').innerText = String(Math.round(player.v * 3.6));
    ui('#bar div').style.width = 100 * (player.boost ? Math.min(1, player.boost) : player.charge) + '%';
    ui('#bar div').style.background = player.charge > BOOST_THRESHOLD ? '#ff8228' : 'cyan';
    showSignal();
}

// 実際の判定と同じ残り秒数を使い、押すタイミングと成功の合図を表示する。
function showSignal() {
    const number = Math.ceil(remaining);
    const signal = state === 'count' ? String(number) : elapsed < 0.9 ? 'GO!' : '';
    const call = ui('#call');
    if (call.textContent !== signal) {
        call.textContent = signal;
        call.dataset.signal = signal;
        call.animate([{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 220 });
    }

    const key = touch ? 'DRIFT' : 'SPACE';
    let hint = '';
    if (state === 'count') {
        if (dashReady) hint = 'そのまま GO までキープ！';
        else if (number === 3) hint = '「2」で ' + key + ' を長押ししてダッシュ';
        else if (number === 2)
            hint = keys.has('Space') ? '離して今すぐ押し直そう！' : '今だ！ ' + key + ' を長押し';
        else hint = touch ? '自動加速でスタート' : '↑ でアクセル';
    }
    ui('#launchHint').textContent = hint;
}

// 各車を現在地に置き、メニューでは前方から、レース中は後方から映す。
function draw() {
    sparks.visible = state === 'run';
    const menu = state === 'menu';
    updateTraffic(player.s, elapsed, menu);
    cars.forEach((update) => update(menu));
    const { p, right, t } = track(player.s);
    p.addScaledVector(right, player.x);
    const portrait = camera.aspect < 0.8;
    if (menu) {
        camera.fov = portrait ? 55 : Math.max(39, 55 / camera.aspect + 11);
        const dist = portrait ? Math.max(5, 3.85 / camera.aspect) : 6.14;
        camera.position
            .copy(p)
            .addScaledVector(right, 0.664 * dist)
            .addScaledVector(t, 0.748 * dist);
        camera.position.y = 1.48;
        const target = p.clone();
        if (!portrait) target.addScaledVector(right, 1.24).addScaledVector(t, -1.09);
        target.y = portrait ? 1.12 + dist * 0.176 : 1.16;
        camera.lookAt(target);
    } else {
        // 速いときほど広い範囲を映して、加速を感じやすくする。
        camera.fov = (portrait ? 76 : 61) + player.v * 0.19 + (player.boost ? 4 : 0);
        camera.position
            .copy(p)
            .addScaledVector(t, -6.8)
            .addScaledVector(right, -player.yaw * 2.2);
        camera.position.y = 3.67;

        // カートの7 m 先に視線を向けると、次のカーブが見やすくなる。
        const aim = track(player.s + 7);
        camera.lookAt(aim.p.addScaledVector(aim.right, player.x * 0.86 + player.yaw * 2).setY(0.6));
        camera.rotateZ(-player.roll * 0.45);
        dashboard();
    }
    camera.updateProjectionMatrix();
    sky.position.copy(camera.position);
    sunlight(p);
    renderer.render(scene, camera);
}

// 残り秒数の表示が変わる瞬間だけ音を鳴らし、0秒で走行を始める。
function countdown(dt: number) {
    const prevCount = Math.ceil(remaining);
    remaining -= dt;
    if (remaining <= 0) {
        state = 'run';
        launch(dashReady && keys.has('Space'));
        beep(880);
    } else if (prevCount !== Math.ceil(remaining)) beep(440);
}

// 表示が何度も遅れたら、3Dの解像度だけを下げて文字の読みやすさを保つ。
function adjustResolution(dt: number) {
    slowFrames = dt > 0.033 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
    if (slowFrames > 20 && resolution > 0.6) {
        resolution *= 0.8;
        slowFrames = 0;
        resize();
    }
}

// 描画の間隔が変わっても、車の動きは毎回同じ秒数ずつ計算する（/docs/kart.md）。
const STEP_SECONDS = 1 / 120;
function advanceRace(dt: number) {
    updateSparks(dt);
    pendingSeconds += dt;
    while (pendingSeconds >= STEP_SECONDS) {
        elapsed += STEP_SECONDS;
        // 新しく拾った瞬間だけ音を出す。障害物に当たった場合は低い音にする。
        const previousHits = player.hitCount;
        step(STEP_SECONDS, elapsed);
        if (previousHits !== player.hitCount) beep(['SLIP!', 'HIT!'].includes(player.notice) ? 140 : 740);
        tyreMarks();
        pendingSeconds -= STEP_SECONDS;
        if (player.finish) {
            finish();
            break;
        }
    }
}

let prev = performance.now();

// 前の描画からのミリ秒を秒に直す。画面が止まった後も一気に進まないよう最大0.15秒にする。
function frame(now: number) {
    const dt = Math.min(0.15, (now - prev) / 1000);
    prev = now;
    clock.value += dt;
    if (state === 'count') countdown(dt);
    if (state === 'run') {
        adjustResolution(dt);
        advanceRace(dt);
    }
    if (audio) {
        gain.gain.setTargetAtTime(state === 'run' && !muted ? 0.057 : 0, audio.currentTime, 0.04);
        motor.frequency.setTargetAtTime(
            40 + 2.7 * player.v + (player.boost ? 45 : 0),
            audio.currentTime,
            0.06,
        );
    }
    if (state === 'run' || state === 'count' || dirty) {
        draw();
        dirty = false;
    }
    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
