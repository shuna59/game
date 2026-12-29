// 全車の走りを計算する。step が1回分の時間を進め、drive が1台ずつ操作を動きに変える。

import { clamp, length, pads, gates, halfWidth, type Kind, track, wrap } from './track';

import { settings, opponents } from './settings';

// ゲージを32%より多くためてからドリフトを終えると加速できる。
export const BOOST_THRESHOLD = 0.32;
export const LAP_COUNT = 3;

// 最大台数の車を用意し、出場する車だけ racers に入れる。
export const fleet = Array.from({ length: 12 }, (_, id) => ({
    id,
    s: 0,
    x: id % 2 ? 2 : -2,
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
    slip: 0,
    lastGate: -1,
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
    const count = opponents[settings.opponents] + 1;
    racers.splice(0, racers.length, ...fleet.slice(0, count));
    // 2台ずつ並べ、台数が奇数のときは最後尾の自分だけ1台にする。
    racers.forEach((r, i) => {
        const row = Math.floor((count - 1 - i) / 2);
        Object.assign(r, initial[i], { s: -row * 5 });
    });
}
reset();
export const order = () => [...racers].sort((a, b) => b.s - a.s);
export const keys = new Set<string>();
export const touch = matchMedia('(pointer:coarse),(max-width:700px)').matches;

// 左右を同時に押すと入力は0になる。自動加速中でもブレーキを優先する。
function playerControls() {
    const left = keys.has('ArrowLeft') ? 1 : 0;
    const right = keys.has('ArrowRight') ? 1 : 0;
    const throttle = touch || keys.has('ArrowUp');
    let power = throttle ? 12 : -2.9;
    if (keys.has('ArrowDown')) power = -21;
    return { input: right - left, power, drift: keys.has('Space') };
}

// 上級ほど遠くから障害物を見つけ、空いた側に寄せる。初級は直前まで気づかない。
function computerControls(k: Kart) {
    const level = settings.level;
    const position = wrap(k.s);
    let aim = halfWidth * 0.37 * Math.sin(k.s * 0.028 + 2 * k.id);
    for (const gate of gates) {
        const ahead = gate.s - position;
        if (ahead < 0 || ahead > [8, 25, 43][level]) continue;
        if (gate.kind === 'oil' || gate.kind === 'barrier') {
            const side = gate.x === 0 ? (k.id % 2 ? 1 : -1) : -Math.sign(gate.x);
            aim = side * halfWidth * 0.48;
        } else if (level === 2 && Math.abs(gate.x - k.x) < 3) aim = gate.x;
    }
    const input = clamp((aim - k.x) * 0.23 - k.yaw * 2.3 - k.lateral * 0.035, -1, 1);

    // 15 m先の曲がり具合で減速する。上級はカーブでも速度を保ち、立ち上がりも速い。
    const bend = track(k.s + 15).curvature;
    const topSpeed = [24, 31, 36][level] + (k.id % 4) * 0.48;
    const target = clamp(
        Math.sqrt([12, 19, 28][level] / (Math.abs(bend) + 0.001)),
        [16, 21, 25][level],
        topSpeed,
    );
    const power = clamp((target - k.v) * 3, -13, [8, 10.8, 13][level]);
    return { input, power, drift: false };
}

// アイテムは取った瞬間に発動する。シールドは8秒以内に当たった障害物を1回だけ防ぐ。
function activate(k: Kart, kind: Kind) {
    k.noticeTime = 1;
    if (kind === 'turbo') {
        k.boost = 2.4;
        k.notice = 'TURBO';
    } else if (kind === 'shield') {
        k.shield = 8;
        k.notice = 'SHIELD';
    } else if (k.shield > 0) {
        k.shield = 0;
        k.notice = 'BLOCK!';
    } else if (kind === 'oil') {
        k.slip = 1.2;
        k.lateral = k.x > 0 ? -5 : 5;
        k.notice = 'SLIP!';
    } else {
        k.v *= 0.45;
        k.boost = 0;
        k.notice = 'HIT!';
    }
}

// 各車が同じ場所で効果を受け続けないよう、最後に通った列を周回込みの距離で覚える。
function checkGates(k: Kart, dt: number) {
    k.shield = Math.max(0, k.shield - dt);
    k.slip = Math.max(0, k.slip - dt);
    k.noticeTime = Math.max(0, k.noticeTime - dt);
    const lap = Math.floor(k.s / length);
    for (const gate of gates) {
        const distance = lap * length + gate.s;
        if (Math.abs(k.s - distance) > 2 || k.lastGate === distance) continue;
        const radius = gate.kind === 'oil' || gate.kind === 'barrier' ? 2.55 : 1.85;
        if (Math.abs(k.x - gate.x) < radius) {
            k.lastGate = distance;
            activate(k, gate.kind);
        }
    }
}

function updateBoost(k: Kart, dt: number) {
    // ドリフト中はハンドルを切るほどゲージがたまる。終了時に残量を加速時間に変える。
    if (k.drift) {
        k.charge = Math.min(1, k.charge + dt * Math.abs(k.steer) * 0.95);
    } else if (k.charge) {
        if (k.charge > BOOST_THRESHOLD) k.boost = Math.max(k.boost, 0.45 + k.charge * 1.1);
        k.charge = 0;
    }

    // 同じパネルの上にいる間、毎回ブースト時間が戻るのを防ぐ。
    pads.forEach(([s, x], i) => {
        if (Math.abs(wrap(k.s) - s) < 3 && Math.abs(k.x - x) < 1.95 && k.lastPad !== i) {
            k.boost = Math.max(k.boost, 1.15);
            k.lastPad = i;
        }
    });
    k.boost = Math.max(0, k.boost - dt);
}

function updateSpeed(k: Kart, power: number, dt: number) {
    // 速度が上がるほど空気抵抗が増え、横滑りでも少し減速する。
    k.accel = power - 0.009 * k.v * k.v + (k.boost ? 18 : 0) - Math.abs(k.lateral) * 0.23;

    // ブースト中は秒速49 m まで出せる。終了後は上限を少しずつ秒速36 m に戻す。
    k.v = clamp(k.v + k.accel * dt, 0, k.boost ? 49 : Math.max(36, k.v - dt * 9));
}

// 前輪と後輪の力から横滑りと回転を求める。詳しくは /docs/kart.md を参照。
function updateSteering(k: Kart, curvature: number, dt: number) {
    const speed = Math.max(k.v, 6);
    // 速度が高いほどハンドルの切れ幅を小さくして、急に曲がりすぎるのを防ぐ。
    const lock = 0.42 / (1 + speed * 0.048);
    const steer = lock * k.steer + curvature * 1.55 - k.yaw * (k.drift ? 0.38 : 0.94);
    const frontSlip = steer - Math.atan2(k.lateral + 0.75 * k.omega, speed);
    const rearSlip = -Math.atan2(k.lateral - 0.8 * k.omega, speed);
    const front = 17 * Math.tanh(frontSlip * 8);
    // ドリフト中は後輪の力を弱め、車体の後ろを滑りやすくする。
    // オイルを踏んだ後の1.2秒は、後輪がドリフト中よりも滑りやすくなる。
    const rear = (k.slip > 0 ? 4 : k.drift ? 8 : 17) * Math.tanh(rearSlip * 8);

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

function drive(k: Kart, dt: number) {
    const { curvature } = track(k.s);
    const controls = k === player ? playerControls() : computerControls(k);
    // キーを押した瞬間にハンドルが最大まで切れないように、少しずつ近づける。
    k.steer += (controls.input - k.steer) * (1 - Math.exp(-10 * dt));

    // スペースを押していても、秒速11 m を超えるまではドリフトに入らない。
    k.drift = controls.drift && k.v > 11;
    updateBoost(k, dt);
    checkGates(k, dt);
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

// 全車を同じ秒数だけ進める。ゴール時刻は最終周を走り終えた最初の一回だけ記録する。
export function step(dt: number, time: number) {
    for (const k of racers) {
        drive(k, dt);
        if (!k.finish && k.s >= length * LAP_COUNT) k.finish = time;
    }

    // 0番と1番を調べたら、1番と0番は調べず、同じ衝突を二度処理しない。
    for (const a of racers) {
        for (let i = a.id + 1; i < racers.length; i++) {
            resolveCollision(a, racers[i]);
        }
    }
}
