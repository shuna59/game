// 全車の走りを計算する。step が1回分の時間を進め、drive が1台ずつ操作を動きに変える。

import {
    gapTo,
    moveHazards,
    barrierX,
    trafficSpeed,
    clamp,
    length,
    pads,
    gates,
    halfWidth,
    type Kind,
    track,
    wrap,
} from './track';

import { steering } from './steering';
import { solo, settings, opponents, usesAutoAccel } from './settings';

// ゲージを32%より多くためてからドリフトを終えると加速できる。
export const BOOST_THRESHOLD = 0.32;
export const LAP_COUNT = 3;

// 最大台数の車を用意し、出場する車だけ racers に入れる。
export const fleet = Array.from({ length: 12 }, (_, id) => ({
    id,
    lane: 0, // 追い越しのために狙っている横位置（m）
    nextPlan: 0, // 次に進路を選び直すレース時刻（秒）
    style: 0, // 車ごとにスタートの得意さや好みの走行位置を変える
    slideUntil: 0,
    nextSlide: 0,
    s: 0,
    x: 0,
    v: 0, // 前に進む速さ（m/秒）
    lateral: 0,
    yaw: 0, // 道の向きに対する車体の角度
    omega: 0, // 車体が向きを変える速さ
    steer: 0,
    charge: 0,
    boost: 0,
    drift: false,
    accel: 0,
    roll: 0,
    lastPad: -1,
    shield: 0,
    stun: 0, // 操作が戻るまでの秒数
    impact: null as 'oil' | 'traffic' | null,
    spinAngle: 0, // タイヤの回転 spin とは別に、車体全体が回る角度
    spinDirection: 1,
    recoil: 0,
    hitCount: 0,
    // 実績用の回数はレースごとに reset で元に戻す。アイテムと障害物を別々に数える。
    dash: false,
    turbos: 0,
    shields: 0,
    blocks: 0,
    hazards: 0,
    driftBoosts: 0,
    panelBoosts: 0,
    wallHits: 0,
    againstWall: false,
    oilSpins: 0,
    crashes: 0,
    barriers: 0,
    contacts: new Set<number>(),
    notice: '',
    noticeTime: 0,
    finish: 0,
    spin: 0,
}));
export const racers = fleet.slice();
export type Kart = (typeof racers)[number];
export const player = racers[0];
const initial = structuredClone(racers);
export function reset() {
    // 描画側が同じカートを参照し続けられるように、各車の値を元に戻す。
    moveHazards(0);
    const count = solo() ? 1 : opponents[settings.opponents] + 1;
    racers.splice(0, racers.length, ...fleet.slice(0, count));
    // 道幅いっぱいに3列を使い、列ごとに前後もずらす。単独走行は中央のライン上から始める。
    racers.forEach((r, i) => {
        const row = Math.floor((count - 1 - i) / 3);
        const lane = solo() ? 0 : (((i + 1) % 3) - 1) * (halfWidth - 1.7) * 0.69;
        const stagger = solo() ? 0 : ((count - 1 - i) % 3) * 1.55;
        const style = (i * 0.618 + Math.random() * 0.13) % 1;
        Object.assign(r, initial[i], {
            s: -row * 7 - stagger,
            x: lane,
            lane,
            style,
            contacts: new Set<number>(),
        });
    });
}
reset();

// 完走した車は同じ地点で止まるので、ゴール時刻が早い順に並べる。
export function order() {
    return [...racers].sort((a, b) => {
        if (a.finish && b.finish) return a.finish - b.finish;
        if (a.finish) return -1;
        if (b.finish) return 1;
        return b.s - a.s;
    });
}
export const keys = new Set<string>();

// 左右を同時に押すと入力は0になる。自動加速中でもブレーキを優先する。
function playerControls() {
    const left = keys.has('ArrowLeft') ? 1 : 0;
    const right = keys.has('ArrowRight') ? 1 : 0;
    const throttle = usesAutoAccel() || keys.has('ArrowUp');
    let power = throttle ? 12 : -2.9;
    if (keys.has('ArrowDown')) power = -21;
    return { input: clamp(right - left + steering, -1, 1), power, drift: keys.has('Space') };
}

// GOの瞬間だけ呼ぶ。強いCPにも短いダッシュを与え、発進直後から競り合えるようにする。
export function launch(dash: boolean) {
    for (const k of racers) {
        if (k === player) {
            if (!dash) continue;
            k.dash = true;
            k.v = 12;
            k.boost = 2.1;
            k.notice = 'START DASH!';
            k.noticeTime = 1.6;
        } else {
            // 発進が速い車もいれば、少し遅れてから加速する車もいる。
            k.v = [0, 1, 3, 6, 10][settings.level] + k.style * 4;
            k.boost = [0, 0, 0.42, 0.85, 1.35][settings.level] * (0.7 + 1.2 * k.style);
        }
    }
}

// 進路の候補を左端から右端まで比べる。障害物と他車を避け、空いた側から追い越す。
function planLane(k: Kart, time: number, bend: number) {
    const level = settings.level;
    const edge = (halfWidth - 1.7) * 0.78;
    const inside = clamp(bend * 28, -1, 1);
    const preferred = edge * (inside * 0.65 + (k.style - 0.5) * 0.65);
    let bestScore = -Infinity;
    const lastLane = k.lane;

    // 発進直後は自分の列を保つ。いきなり全員が中央のアイテムへ寄るのを防ぐ。
    const opening = Math.max(0, 1 - time / 3.5);
    for (let i = -4; i <= 4; i++) {
        const x = (edge * i) / 4;
        let score = -Math.abs(x - preferred) * 0.42 - Math.abs(x - lastLane) * (0.26 + opening);
        for (const other of racers) {
            if (other === k || other.finish) continue;
            const gap = gapTo(k.s, other.s);
            if (gap < -2 || gap > 22) continue;
            // 追いつきそうな相手の真後ろは避ける。並んでいる車の横には約3 mの余裕を取る。
            const space = Math.abs(x - other.x);
            const closing = clamp(1 + (k.v - other.v) * 0.12, 0.6, 2);
            score -= Math.max(0, 3.25 - space) * closing * (1 - gap / 23) * 3;
        }

        // 対向車は速く近づくので、自分と相手の速度を足して出会う時刻を予測する。
        for (const gate of gates) {
            const ahead = gapTo(k.s, gate.s);
            if (ahead < 0 || ahead > [12, 44, 70, 85, 100][level]) continue;
            const seconds = ahead / Math.max(10, k.v + (gate.kind === 'traffic' ? trafficSpeed : 0));
            if (gate.kind === 'turbo' || gate.kind === 'shield') {
                if (level >= 2 && seconds < 1.6 && Math.abs(x - gate.x) < 1.65) {
                    // ゲキムズ以上は曲がる準備がいらない直線で、特に積極的にアイテムを取りに行く。
                    const priority = Math.abs(bend) < 0.013 ? 6 : 2.7;
                    score += (1 - opening) * (level >= 3 ? priority : 2.2);
                }
                continue;
            }
            if (k.shield > seconds) continue;
            const danger = gate.kind === 'barrier' && level >= 2 ? barrierX(gate.s, time + seconds) : gate.x;
            score -= (Math.max(0, 3.9 - Math.abs(x - danger)) * 6) / (seconds + 0.25);
        }
        // ゲキムズ以上は直線で近くの加速パネルも狙う。前の車がふさいでいれば追い越しを優先する。
        if (level >= 3 && Math.abs(bend) < 0.01 && !k.boost) {
            for (const [s, center] of pads) {
                const ahead = gapTo(k.s, s);
                if (ahead > 0 && ahead < 44 && Math.abs(x - center) < 1.8) score += 2.8;
            }
        }
        if (score > bestScore) {
            bestScore = score;
            k.lane = x;
        }
    }
}

// 進路は少し先まで決め、ハンドルは毎回微調整する。ゲキムズ以上は連続カーブで短く滑らせて加速を狙う。
function computerControls(k: Kart, time: number) {
    const level = settings.level;
    const bend = track(k.s + 15).curvature;
    if (time >= k.nextPlan) {
        planLane(k, time, bend);
        k.nextPlan = time + [0.32, 0.21, 0.15, 0.1, 0.07][level] + k.style * 0.04;
    }
    const input = clamp((k.lane - k.x) * 0.23 - k.yaw * 2.3 - k.lateral * 0.035, -1, 1);

    // 内側に余裕があるときだけドリフトする。壁に近づいたら早めに解除する。
    if (
        level >= 3 &&
        time >= k.nextSlide &&
        Math.abs(bend) > 0.014 &&
        k.v > 23 &&
        input * bend > 0.005 &&
        k.x * Math.sign(bend) < 1
    ) {
        k.slideUntil = time + 0.54;
        k.nextSlide = time + (level === 4 ? 2.4 : 3.6) + k.style;
    }
    const drift = time < k.slideUntil && Math.abs(k.x) < halfWidth - 3;
    const limit = [25, 34, 36, 37.5, 40.5][level] + k.style * 0.9;
    const target = clamp(
        Math.sqrt([13, 24, 34, 39, 46][level] / (Math.abs(bend) + 0.001)),
        [17, 24, 30, 32, 34][level],
        limit,
    );
    const power = clamp(
        (target - k.v) * 3 + 0.009 * k.v * k.v,
        -13,
        [8, 12, 13.3, 13.5, 16][level] + k.style * 0.45,
    );
    // 直線ではブースト直後にブレーキをかけず、加速の勢いを利用する。
    const coasting = level >= 3 && k.v > (level === 4 ? 40.5 : 37.5) && Math.abs(bend) < 0.017;
    return { input, power: k.boost || coasting ? 12 : power, drift };
}

// 120分の1秒ずつ進む物理計算と、画面の残り時間表示で同じ秒数を使う。
export const stunSeconds = { oil: 0.85, traffic: 0.55 };

// 操作不能になる瞬間に加速とドリフトを解除し、解除後に古いゲージが発動するのを防ぐ。
function startImpact(k: Kart, kind: 'oil' | 'traffic') {
    k.impact = kind;
    k.stun = stunSeconds[kind];
    k.noticeTime = k.stun;
    k.boost = k.charge = k.slideUntil = 0;
    k.drift = false;
    k.nextPlan = 0;
    k.spinDirection = Math.sign(k.omega || k.steer || -k.x || 1);
    k.omega = k.steer = 0;

    if (kind === 'oil') {
        // 踏む直前の横向きの勢いを残す。直進中でも後輪が少し流れる。
        k.lateral = clamp(k.lateral * Math.cos(k.yaw) + k.v * Math.sin(k.yaw) - k.spinDirection * 2, -6, 6);
        k.notice = 'SPIN!';
    } else {
        // 衝突前の速度が高いほど強い反動になる。後退は最大でも約1.4 m。
        k.recoil = -(6 + Math.min(6, k.v * 0.16));
        k.v = k.lateral = 0;
        k.notice = 'CRASH!';
    }
}

// 壁にこすり続けても1回。車体が壁から50 cm以上離れたら次の接触を数えられる。
function countWallContact(k: Kart) {
    const distance = halfWidth - 1.7 - Math.abs(k.x);
    if (distance >= 0.5) k.againstWall = false;
    if (distance <= 0 && !k.againstWall) {
        k.wallHits++;
        k.againstWall = true;
    }
}

// スタン中も重心は動く。カメラは進行方向を追い、スピンは車体とタイヤ跡だけに加える。
function moveDuringImpact(k: Kart, dt: number) {
    if (!k.impact) return;
    k.stun = Math.max(0, k.stun - dt);
    const progress = 1 - k.stun / stunSeconds[k.impact];
    k.yaw *= Math.exp(-9 * dt);
    let travel = 0;
    if (k.impact === 'oil') {
        // 1回転して正面に戻る。回り始めと終わりは遅くし、滑りながら速度を約半分に落とす。
        const turn = progress * progress * (3 - 2 * progress);
        k.spinAngle = k.spinDirection * 2 * Math.PI * turn;
        k.v *= Math.exp(-0.9 * dt);
        k.lateral *= Math.exp(-3 * dt);
        k.x = clamp(k.x + k.lateral * dt, 1.7 - halfWidth, halfWidth - 1.7);
        k.roll = 0.095 * Math.sin(k.spinAngle);
        k.accel = -k.v * 0.9;
        travel = k.v * dt;
    } else {
        // 最初の約0.22秒で反動を弱め、そのあと一瞬停止する。車体の揺れも次第に収まる。
        travel = k.recoil * Math.max(0, 1 - progress * 2.5) * dt;
        k.v = 0;
        k.accel = -48 * Math.cos(progress * 12) * Math.exp(-5 * progress);
        k.roll *= Math.exp(-10 * dt);
    }
    countWallContact(k);
    k.s += travel;
    k.spin += travel / 0.37;
    if (k.stun < 0.00001) {
        k.impact = null;
        k.stun = k.spinAngle = k.accel = k.yaw = k.recoil = 0;
    }
}

// アイテムは取った瞬間に発動する。シールドは8秒以内に当たった障害物を1回だけ防ぐ。
function activate(k: Kart, kind: Kind) {
    // シールドで防いだときも、障害物に触れたことは記録する。
    if (kind !== 'turbo' && kind !== 'shield') k.hazards++;
    k.noticeTime = 1;
    if (kind === 'turbo') {
        k.turbos++;
        k.boost = 2.4;
        k.notice = 'TURBO';
    } else if (kind === 'shield') {
        k.shields++;
        k.shield = 8;
        k.notice = 'SHIELD';
    } else if (k.shield > 0) {
        k.shield = 0;
        k.blocks++;
        k.notice = 'BLOCK!';
    } else if (kind === 'barrier') {
        k.barriers++;
        // 横棒は2割減速するだけで、すぐにハンドルを切れる。
        k.v *= 0.8;
        k.charge = 0;
        k.boost = 0;
        k.notice = 'HIT!';
    } else {
        // シールドを通り抜けて実際にスピンや衝突が起きた回数だけを残す。
        if (kind === 'oil') k.oilSpins++;
        else k.crashes++;
        startImpact(k, kind);
    }
}

// 車の中心から判定するため、自分の車体の半幅を含めた距離（m）を使う。
const hitWidths = { traffic: 2.18, barrier: 2.65, oil: 2.55, turbo: 1.85, shield: 1.85 };

// 移動中の車に何度もぶつかった扱いにならないよう、通り過ぎるまで番号を覚える。
function checkGates(k: Kart, dt: number) {
    k.shield = Math.max(0, k.shield - dt);
    k.noticeTime = Math.max(0, k.noticeTime - dt);
    gates.forEach((gate, i) => {
        const distance = gapTo(k.s, gate.s);
        const reach = gate.kind === 'traffic' ? 3.65 : 2;
        if (Math.abs(distance) > reach) {
            k.contacts.delete(i);
            return;
        }
        if (k.contacts.has(i)) return;

        // 前後の距離に続いて、車体と障害物の横幅が重なるか調べる。
        const radius = hitWidths[gate.kind];
        if (Math.abs(k.x - gate.x) >= radius) return;
        k.contacts.add(i);
        // 他の障害物と重なっても、スタンの途中でタイマーを最初に戻さない。
        if (k.impact) return;
        k.hitCount++;
        activate(k, gate.kind);
    });
}

function updateBoost(k: Kart, dt: number) {
    // ドリフト中はハンドルを切るほどゲージがたまる。満タンで離すと2.4秒加速できる。
    if (k.drift) {
        k.charge = Math.min(1, k.charge + dt * Math.abs(k.steer) * 0.95);
    } else if (k.charge) {
        if (k.charge > BOOST_THRESHOLD) {
            k.driftBoosts++;
            k.boost = Math.max(k.boost, 0.55 + k.charge * 1.85);
            // 成功した瞬間にもゲージの量に応じて最大で秒速5 m分だけ速度を上げる。
            k.v += 5 * k.charge;
        }
        k.charge = 0;
    }

    // 同じパネルの上にいる間、毎回ブースト時間が戻るのを防ぐ。
    pads.forEach(([s, x], i) => {
        if (Math.abs(wrap(k.s) - s) < 3 && Math.abs(k.x - x) < 1.95 && k.lastPad !== i) {
            k.boost = Math.max(k.boost, 1.15);
            k.panelBoosts++;
            k.lastPad = i;
        }
    });
    k.boost = Math.max(0, k.boost - dt);
}

function updateSpeed(k: Kart, power: number, dt: number) {
    // 速度が上がるほど空気抵抗が増え、横滑りでも少し減速する。
    k.accel = power - 0.009 * k.v * k.v + (k.boost ? 18 : 0) - Math.abs(k.lateral) * 0.23;

    // 人間の上限はいつも秒速36 m。ゲキムズと鬼のCPだけ、通常時と加速中の上限を引き上げる。
    const level = k !== player ? settings.level : 0;
    const limit = [36, 36, 36, 37.5, 40.5][level];
    const boostedLimit = [49, 49, 49, 50.5, 53.5][level];
    k.v = clamp(k.v + k.accel * dt, 0, k.boost ? boostedLimit : Math.max(limit, k.v - dt * 9));
}

// 前輪と後輪の力から横滑りと回転を求める。詳しくは /docs/kart.md を参照。
function updateSteering(k: Kart, curvature: number, dt: number) {
    const speed = Math.max(k.v, 6);
    // 速度が高いほどハンドルの切れ幅を小さくして、急に曲がりすぎるのを防ぐ。
    // 通常走行は少し深く切れるようにし、ドリフト時の切れ角は保つ。
    const lock = (k === player && !k.drift ? 0.5 : 0.42) / (1 + speed * 0.048);
    // カーブでハンドルを離すと、道の向きに合わせる補助を最大45%弱める。
    // 半径100 m以下のカーブで補助の減少が最大になる。
    // 半分以上切れば元の反応に戻す。直線とCPの走り方は変えない。
    const bend = Math.min(1, Math.abs(curvature) * 100);
    const neutral = Math.max(0, 1 - Math.abs(k.steer) * 2);
    const assist = k === player ? 1 - 0.45 * bend * neutral : 1;
    const steer = lock * k.steer + assist * curvature * 1.55 - assist * k.yaw * (k.drift ? 0.38 : 0.94);
    const frontSlip = steer - Math.atan2(k.lateral + 0.75 * k.omega, speed);
    const rearSlip = -Math.atan2(k.lateral - 0.8 * k.omega, speed);
    const front = 17 * Math.tanh(frontSlip * 8);
    // ドリフト中は後輪の力を弱め、車体の後ろを滑りやすくする。
    const rear = (k.drift ? 8 : 17) * Math.tanh(rearSlip * 8);

    // 止まりかけたときにその場で回り続けないよう、秒速5 m 未満では回転と横滑りを弱める。
    const grip = Math.min(1, k.v / 5);
    k.omega += dt * ((front * 0.75 - rear * 0.8) * 1.55 - 3.4 * k.omega);
    k.omega = clamp(k.omega, -1.65, 1.65) * grip;
    k.lateral = clamp(k.lateral + dt * (front + rear - k.v * k.omega), -13, 13) * grip;
    k.roll += ((front + rear) * 0.003 - k.roll) * dt * 9;
}

function moveKart(k: Kart, curvature: number, dt: number) {
    // 車から見た前後・左右の速度を、道に沿う速度と道を横切る速度に分ける。
    const along = (k.v * Math.cos(k.yaw) - k.lateral * Math.sin(k.yaw)) / (1 - k.x * curvature);
    k.s += Math.max(0, along) * dt;
    k.x += (k.v * Math.sin(k.yaw) + k.lateral * Math.cos(k.yaw)) * dt;
    k.yaw = clamp(k.yaw + (k.omega - curvature * along) * dt, -0.84, 0.84);

    // 進んだ距離をタイヤの半径で割ると、車輪を回す角度がラジアンで求まる。
    k.spin += (k.v * dt) / 0.37;
    // コースの端に当たったら減速し、道の内側へ跳ね返す。
    const limit = halfWidth - 1.7; // 車体の半幅と柵の厚みを残す。
    countWallContact(k);
    if (Math.abs(k.x) > limit) {
        const side = Math.sign(k.x);
        k.x = side * (limit - 0.01);
        k.v *= 0.76;
        k.boost = 0;
        k.charge = 0;
        k.lateral = -side * 3;
        k.yaw = -side * 0.09;
        k.omega = 0;
    }
}

function drive(k: Kart, dt: number, time: number) {
    // プレイヤーもCPも、スタン中は操作の代わりに衝突後の動きだけを進める。
    checkGates(k, dt);
    if (k.impact) {
        moveDuringImpact(k, dt);
        return;
    }
    const { curvature } = track(k.s);
    const controls = k === player ? playerControls() : computerControls(k, time);
    // 数字が大きいほど早く入力に追いつく。プレイヤーは左右の切り返しを速くする。
    const response = k === player ? 16 : 10;
    k.steer += (controls.input - k.steer) * (1 - Math.exp(-response * dt));

    // スペースを押していても、秒速11 m を超えるまではドリフトに入らない。
    k.drift = controls.drift && k.v > 11;
    updateBoost(k, dt);
    updateSpeed(k, controls.power, dt);
    updateSteering(k, curvature, dt);
    moveKart(k, curvature, dt);
}

function resolveCollision(a: Kart, b: Kart) {
    // スタートラインをまたぐ2台も、コースを一周する向きのうち短い方で距離を測る。
    const ds = wrap(b.s - a.s + length / 2) - length / 2,
        dx = b.x - a.x;
    const d = Math.hypot(dx, ds * 0.8);
    if (d >= 2.28) return;
    const nx = d ? dx / d : 1,
        nz = d ? (ds * 0.8) / d : 0;

    // 近づいているときだけ勢いを伝える。重なった分は2台を反対向きに動かして解消する。
    const impulse = Math.max(0, ((a.lateral - b.lateral) * nx + (a.v - b.v) * nz) * 0.66);
    for (const k of [a, b]) {
        const sign = k === a ? -1 : 1;
        k.x += sign * nx * (2.28 - d) * 0.5;
        k.s += sign * nz * (2.28 - d) * 0.625;
        k.lateral += sign * nx * impulse;
        k.v = Math.max(0, k.v + sign * nz * impulse);
    }
}

// 最終周を走り終えたCPは、ゴールラインで速度と回転を止める。
function stopAtFinish(k: Kart) {
    k.s = length * LAP_COUNT;
    k.v = k.lateral = k.omega = k.accel = 0;
    k.drift = false;
    k.boost = k.charge = k.shield = 0;
}

// 走行中の車だけを進め、ゴール時刻を一度だけ記録する。
export function step(dt: number, time: number) {
    // 全車が同じ位置の障害物を判定するように、先に一度だけ動かす。
    moveHazards(time);
    for (const k of racers) {
        if (k.finish) continue;
        drive(k, dt, time);
        if (k.s >= length * LAP_COUNT) {
            k.finish = time;
            if (k !== player) stopAtFinish(k);
        }
    }

    // 0番と1番を調べたら、1番と0番は調べず、同じ衝突を二度処理しない。
    for (const a of racers) {
        if (a.finish) continue;
        for (let i = a.id + 1; i < racers.length; i++) {
            // ゴールで止まったCPに後続車がぶつからないようにする。
            if (!racers[i].finish) resolveCollision(a, racers[i]);
        }
    }
}
