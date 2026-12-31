/// <reference types="@webgpu/types" />
// レースの進行と画面表示を担当する。frame から advanceRace で車を動かし、draw でその結果を映す。

import { centerSteering } from './steering';
import { achievementSound, beep, enableSound, gateSound, updateSound } from './sound';
import { crashSparks, addEffects, clearMarks, resetSparks, sparks, tyreMarks, updateSparks } from './effects';
import { updateTraffic } from './traffic';
import { recordFinish, watchAchievements } from './achievements';
import { refreshTrophies } from './trophies';
import { setupMenu, mapRoute } from './menu';
import { solo, settings, options, bestKey, touch, usesAutoAccel } from './settings';
import { length, track, clamp, rebuildTrack } from './track';
import * as T from 'three';
import { scene, sky, sunlight, clock, rebuildWorld, changeWeather, particles } from './world';
import { buildKart } from './kart';
import {
    stunSeconds,
    launch,
    fleet,
    racers,
    keys,
    order,
    reset,
    player,
    step,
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
type RacePhase = 'ready' | 'count' | 'run';
let state: 'menu' | RacePhase | 'paused' | 'end' = 'menu';
let resumePhase: RacePhase = 'run';
let elapsed = 0,
    remaining = 3,
    pendingSeconds = 0;

// 先に100分の1秒単位に丸めてから、1分にあたる6000ごとに分と秒を分ける。
const fmt = (s: number) =>
    Math.floor(Math.round(s * 100) / 6000) +
    ':' +
    ((Math.round(s * 100) % 6000) / 100).toFixed(2).padStart(5, '0');
let best = 0;
let checkAwards: ReturnType<typeof watchAchievements>;
const splits: number[] = [];
// 変更後の条件に合う自己ベストだけを表示する。
function showMenu() {
    best = 0;
    try {
        best = Number(localStorage.getItem(bestKey())) || 0;
    } catch {}
    showBest();
    title.innerHTML = 'APEX<br><em>RUSH</em>';
    ui('#quick').hidden = false;
    ui('#delete-awards').hidden = false;
    info.textContent = '';
    ui('#rank').classList.toggle('trial', solo());
    ui('#summary').textContent =
        options.course[settings.course] + '　/　' + Math.round(length) + ' m × ' + LAP_COUNT + '周　/　' + racers.length + '台';
}
function showBest() {
    ui('#best').textContent = best ? 'BEST　' + fmt(best) : '';
}
showMenu();
let muted = false;
function soundLabel() {
    sound.textContent = muted ? 'SOUND OFF' : 'SOUND ON';
}
soundLabel();
sound.onclick = () => {
    muted = !muted;
    soundLabel();
    enableSound(muted);
    beep(660);
};

// メニューを開くときは、走行中だけ使うメーターと一時停止ボタンを隠す。
function panel(open: boolean) {
    centerSteering();
    for (const s of ['main', '#shade', 'footer']) ui(s).hidden = !open;
    hud.hidden = open;
    pause.hidden = open;
    ui('#trophies').hidden = !open;
    // 一時停止中に鬼をロックすると走行中の難易度まで変わるので、削除はレースの前後に行う。
    ui('#delete-awards').hidden = state === 'paused';
    ui('#retry').hidden = state !== 'paused';
    ui('#awards').hidden = true;
}

// Esc でやり直すときだけ、車とタイマーを戻したあと「3」で入力を待つ。
function begin(action: 'start' | 'retry' | 'wait' = 'start') {
    enableSound(muted);
    if (state === 'paused' && action === 'start') {
        // 待機中に一時停止した場合も、勝手にカウントが進まないようにする。
        state = resumePhase;
    } else {
        keys.clear();
        reset();
        checkAwards = watchAchievements();
        clearMarks();
        // 新しいレースだけ抽選する。再開時は空も木の色も変わらない。
        ui('#weather').textContent = changeWeather();
        clock.value = 0;
        remaining = 3;
        dashReady = false;
        elapsed = 0;
        splits.length = 0;
        pendingSeconds = 0;
        state = action === 'wait' ? 'ready' : 'count';
        if (state === 'count') beep(440);
    }
    // 待機中は時計を進めず、スタート位置と案内だけを描き直す。
    dirty = true;
    resetSparks();
    panel(false);
    start.blur();
}
// 設定の途中では次の画面へ進み、最後の画面や一時停止中なら走り始める。
start.onclick = () => {
    if (state === 'menu' && nextStep()) return;
    begin();
};

// カウント中や走行中に止めたら、再開後までキー操作が残らないようにする。
function stop() {
    if (state !== 'run' && state !== 'count' && state !== 'ready') return;
    resumePhase = state;
    dashReady = false;
    state = 'paused';
    dirty = true;
    panel(true);
    ui('#quick').hidden = true;
    ui('#setup').hidden = false;
    keys.clear();
    title.innerHTML = 'PIT<br><em>STOP</em>';
    info.textContent = '一時停止中';
    ui('#start span').textContent = 'レース再開';
    ui('#setup').textContent = '設定を変えてやり直す';
}
pause.onclick = stop;

// 一時停止中のやり直しは、選んだ設定を保ったままスタート位置に戻す。
ui('#retry').onclick = () => begin('retry');

// 先にゴールした車の数から順位を出す。自己ベストはタイムが短いほどよい。
function finish() {
    state = 'end';
    dirty = true;
    panel(true);
    ui('#quick').hidden = true;
    ui('#setup').hidden = false;
    keys.clear();
    beep(990);
    // 自己ベストを書き換える前に、前回の記録と比べて実績を判定する。
    const rank = racers.filter((r) => r.finish && r.finish < elapsed).length + 1;
    const awards = recordFinish(player, rank, length * LAP_COUNT, best, splits);
    refreshTrophies(awards);
    if (awards.length && !muted) achievementSound(true);
    const record = !best || elapsed < best;
    if (record) {
        best = elapsed;
        try {
            localStorage.setItem(bestKey(), String(best));
        } catch {}
        showBest();
    }
    // タイムアタックでは順位の代わりに合計と各周のタイムを見比べる。
    if (solo()) {
        title.innerHTML = record ? 'NEW<br><em>BEST</em>' : 'TIME<br><em>TRIAL</em>';
        const laps = splits.map((split, i) => 'L' + (i + 1) + ' ' + fmt(split - (splits[i - 1] ?? 0)));
        info.innerText = 'TOTAL  ' + fmt(elapsed) + '\n' + laps.join('  /  ');
    } else {
        title.innerHTML = rank + '<em> / ' + racers.length + '</em>';
        info.textContent = 'FINISH　' + fmt(elapsed);
    }
    ui('#start span').textContent = 'もう一度';
    ui('#setup').textContent = 'ホームへ';
}

// 「2」で押し始めたときだけ発進の準備をする。キーの自動連打で早押しが成功するのを防ぐ。
let dashReady = false;
function press(key: string) {
    // 待機を解いたキーと「2」でダッシュを決めるキーは別の押下として扱う。
    if (key === 'Space' && state === 'ready') {
        state = 'count';
        beep(440);
    } else if (key === 'Space' && state === 'count' && !keys.has(key)) {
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
    if (document.querySelector('dialog[open]')) return;
    if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
    if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;

    // メニュー以外では Esc で同じ設定のままカウントからやり直す。
    if (e.key === 'Escape' && state !== 'menu') {
        e.preventDefault();
        if (e.repeat) return;
        begin('wait');
        return;
    }
    if (e.key === 'Enter' && (state === 'ready' || state === 'count' || state === 'run' || state === 'paused')) {
        e.preventDefault();
        if (e.repeat) return;
        if (state === 'paused') begin();
        else stop();
        return;
    }
    if (!hud.hidden && e.code === 'Space') e.preventDefault();
    else if (e.target instanceof HTMLButtonElement && (e.code === 'Enter' || e.code === 'Space')) return;
    if (e.code === 'Enter' && !e.repeat && !ui('main').hidden) {
        start.click();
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
const nextStep = setupMenu((rebuild) => {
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
    refreshTrophies();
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
    // スタン中は文字の下の線が短くなり、消えた瞬間から再び操作できる。
    const feedback = ui('#feedback');
    if (player.impact) {
        feedback.style.color = player.impact === 'oil' ? '#e0b2ff' : '#ff9358';
        feedback.style.setProperty('--stun', String(player.stun / stunSeconds[player.impact]));
    } else {
        feedback.style.color = player.charge > BOOST_THRESHOLD ? '#ffb322' : '#72faff';
        feedback.style.removeProperty('--stun');
    }
    ui('#status').textContent = player.shield > 0 ? '◆ SHIELD ' + player.shield.toFixed(1) + ' s' : '';
    drawMap();
    updateMeters();
}

// スタート地点に常に旗を立て、他の車がゴールしたら完走台数も表示する。
function drawFinishMarker() {
    let count = 0;
    let lastFinish = 0;
    for (const r of racers) {
        if (r === player || !r.finish) continue;
        count++;
        lastFinish = Math.max(lastFinish, r.finish);
    }
    // 全コースのスタートとゴールは走行距離0 mの地点。タイムアタックでも最初から旗を出す。
    const { x, y } = route.project(track(0).p);
    map.save();
    map.translate(x, y);

    // 完走した車が増えた瞬間だけ、ゴール地点から金色の輪を広げる。
    const progress = (elapsed - lastFinish) / 0.9;
    if (count > 0 && progress < 1) {
        map.strokeStyle = '#ffdb56';
        map.lineWidth = 5;
        map.globalAlpha = 1 - progress;
        map.beginPath();
        map.arc(0, 0, 10 + 34 * progress, 0, Math.PI * 2);
        map.stroke();
        map.globalAlpha = 1;
    }

    // 自分の丸印がラインの中央に重なっても、両端とコース内側の旗は見えるようにする。
    map.fillStyle = '#071421';
    map.fillRect(-20, -7, 49, 14);
    map.fillRect(18, -49, 11, 54);
    map.fillStyle = '#ffdb56';
    map.fillRect(-18, -4, 44, 8);
    map.fillRect(21, -48, 5, 52);

    // 黒い台に白いマスを交互に並べる。縦のポールと横のラインは同じ金色でつなぐ。
    map.fillStyle = '#071421';
    map.beginPath();
    map.roundRect(18, -53, 49, 38, 5);
    map.fill();
    map.fillStyle = 'white';
    for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 4; col++) {
            if ((row + col) % 2 === 0) map.fillRect(23 + col * 10, -49 + row * 10, 10, 10);
        }
    }

    // 台数は旗の下に置き、細いヘアピンの隣の道を隠さないようにする。
    if (count > 0) {
        map.fillStyle = '#071421';
        map.beginPath();
        map.roundRect(18, 7, 49, 38, 7);
        map.fill();
        map.fillStyle = '#ffdb56';
        map.font = 'bold 28px system-ui';
        map.textAlign = 'center';
        map.fillText(String(count), 42, 36);
    }
    map.restore();
}

// ミニマップに道路、ゴール演出、走行中の車の順で重ねる。
function drawMap() {
    map.clearRect(0, 0, 360, 300);
    map.strokeStyle = '#091832ba';
    map.lineWidth = 19;
    map.stroke(route.line);
    map.strokeStyle = '#fffd';
    map.lineWidth = 7;
    map.stroke(route.line);
    drawFinishMarker();
    // 0番の自分を最後に描くと、他の車と重なっても見失いにくい。
    for (const r of [...racers].reverse()) {
        if (r !== player && r.finish) continue;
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
    // 直前の周の所要時間は、2回の通過時刻の差から求める。
    if (solo()) {
        const n = splits.length;
        const last = n ? 'L' + n + '  ' + fmt(splits[n - 1] - (splits[n - 2] ?? 0)) : 'TIME ATTACK';
        ui('#rank').innerText = last + '\nBEST  ' + (best ? fmt(best) : '--:--.--');
    } else ui('#rank').innerHTML = '<strong>' + (order().indexOf(player) + 1) + '</strong>/ ' + racers.length;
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
    const signal = state === 'ready' || state === 'count' ? String(number) : elapsed < 0.9 ? 'GO!' : '';
    const call = ui('#call');
    if (call.textContent !== signal) {
        call.textContent = signal;
        call.dataset.signal = signal;
        call.animate([{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 220 });
    }

    const key = touch ? 'DRIFT' : 'SPACE';
    let hint = '';
    if (state === 'ready') {
        hint = touch ? 'SPACE または DRIFT でカウント開始' : 'SPACE でカウント開始';
    } else if (state === 'count') {
        if (dashReady) hint = 'そのまま GO までキープ！';
        else if (number === 3) hint = '「2」で ' + key + ' を長押ししてダッシュ';
        else if (number === 2)
            hint = keys.has('Space') ? '離して今すぐ押し直そう！' : '今だ！ ' + key + ' を長押し';
        else hint = usesAutoAccel() ? '自動加速でスタート' : '↑ でアクセル';
    }
    ui('#launchHint').textContent = hint;
}

// 各車を現在地に置き、メニューでは前方から、レース中は後方から映す。
function draw() {
    sparks.visible = state === 'run';
    const menu = state === 'menu';
    particles.visible = !menu;
    updateTraffic(player.s, player.x, elapsed, menu);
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
        // 毎周、初めてラインを越えた瞬間に時刻を1回だけ残す。
        if (solo() && player.s >= (splits.length + 1) * length) splits.push(elapsed);
        if (previousHits !== player.hitCount) {
            gateSound(player.notice);
            if (player.impact === 'traffic') crashSparks();
        }
        tyreMarks();
        pendingSeconds -= STEP_SECONDS;
        if (player.finish) {
            finish();
            break;
        }
    }
    // 同じ画面更新で複数達成しても合図は1回。ゴールしたら結果画面の音だけを使う。
    if (!player.finish && checkAwards(player) && !muted) achievementSound(false);
}

let prev = performance.now();

// 前の描画からのミリ秒を秒に直す。画面が止まった後も一気に進まないよう最大0.15秒にする。
function frame(now: number) {
    const dt = Math.min(0.15, (now - prev) / 1000);
    prev = now;
    if (state === 'count' || state === 'run') clock.value += dt;
    if (state === 'count') countdown(dt);
    if (state === 'run') {
        adjustResolution(dt);
        advanceRace(dt);
    }
    updateSound(player, state === 'run', state === 'count');
    if (state === 'run' || state === 'count' || dirty) {
        draw();
        dirty = false;
    }
    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
