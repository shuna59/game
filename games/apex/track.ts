// 道の形と加速パネルの位置を定める。走行の計算と画面の描画で同じ道を使う。

import { courseScale, solo, settings, widths, type Settings } from './settings';
import { CatmullRomCurve3, Vector3, MathUtils } from 'three';

// コースごとの通過点。どれも原点から画面の奥（Zの負方向）へスタートする。
const routes = [
    [
        [0, 0],
        [0, -95],
        [38, -151],
        [108, -157],
        [162, -108],
        [214, -94],
        [247, -30],
        [216, 14],
        [185, 52],
        [188, 111],
        [137, 151],
        [83, 132],
        [41, 123],
        [14, 81],
    ],
    [
        [0, 0],
        [0, -175],
        [42, -260],
        [165, -265],
        [238, -205],
        [244, -92],
        [209, -26],
        [241, 55],
        [237, 132],
        [198, 225],
        [74, 242],
        [0, 160],
    ],
    [
        [0, 0],
        [0, -120],
        [69, -203],
        [153, -166],
        [250, -204],
        [336, -126],
        [294, -40],
        [342, 26],
        [346, 101],
        [285, 150],
        [194, 104],
        [90, 189],
        [20, 136],
        [30, 68],
    ],
    // ブルー・オーバル。長い直線の両端を大きな半円でつなぐ。
    [
        [0, 0], [0, -100], [29, -171], [100, -200], [171, -171], [200, -100],
        [200, 0], [200, 100], [171, 171], [100, 200], [29, 171], [0, 100],
    ],
    // リバー・ウェーブ。川のようにうねる道で、左右に続くカーブを抜ける。
    [
        [0, 0], [0, -105], [65, -190], [160, -167], [247, -207], [330, -165],
        [347, -80], [273, 5], [322, 95], [270, 180], [180, 162], [100, 210],
        [18, 181], [-34, 106],
    ],
    // ツイン・ヘアピン。奥の二つの折り返しを抜けたら、手前の長い直線で加速する。
    [
        [0, 0], [0, -90], [0, -155], [20, -205], [60, -220], [100, -205], [120, -155],
        [120, -75], [120, 5], [140, 58], [185, 77], [230, 58], [250, 5], [250, -75], [250, -155],
        [270, -205], [310, -220], [350, -205], [370, -155], [370, -75], [370, 10], [370, 95],
        [330, 170], [250, 190], [110, 190], [32, 165], [0, 95],
    ],
];

// 通過点を同じ倍率で広げると、曲がる順番を変えずに一周を長くできる。
export function makePath(choice: Settings) {
    const scale = [1, 1.35, 1.65][courseScale(choice)];
    const points = routes[choice.course].map(([x, z]) => new Vector3(x * scale, 0, z * scale));
    const curve = new CatmullRomCurve3(points, true);
    curve.arcLengthDivisions = 5000;
    return curve;
}

let path = makePath(settings);
export let length = path.getLength();
export let halfWidth = widths[settings.width] / 2;
// 何周走っても、コース上の位置は一周分の距離に戻して求める。
export const wrap = (s: number) => MathUtils.euclideanModulo(s, length);
export const clamp = MathUtils.clamp;

// Three.js が曲線上の位置を割合で受け取るので、距離を一周の長さで割る。
const sample = (s: number) => path.getPointAt(wrap(s) / length);

// s はスタートから走った距離。座標の図解は /docs/track.md を参照。
export function track(s: number) {
    // 少し先と少し後ろを結ぶと、道の進行方向 t がわかる。
    const p = sample(s),
        t = sample(s + 0.4)
            .sub(sample(s - 0.4))
            .normalize();
    const right = new Vector3(-t.z, 0, t.x);
    // 前後の点が右にずれるほど正の値が大きくなる。左カーブは負になる。
    const curvature = sample(s + 1)
        .add(sample(s - 1))
        .addScaledVector(p, -2)
        .dot(right);
    return { p, t, right, curvature, angle: Math.atan2(-t.x, -t.z) };
}

// 加速パネルの位置を [スタートからの距離, 道の中央からの横ずれ] で指定する。
const originalPads = [
    [95, 2],
    [290, -2],
    [480, 2],
    [675, -2],
    [825, 1],
];

// 距離は元のコースと同じ割合にする。横方向は広い道ほど左右に離す。
const originalLength = makePath({ ...settings, mode: 0, course: 0, scale: 0 }).getLength();
function placePads() {
    // タイムアタックでは路面の加速に頼らず、ドリフトで加速する。
    if (solo()) return [];
    return originalPads.map(([s, x]) => [(s * length) / originalLength, (x * halfWidth) / 8.5]);
}
export let pads = placePads();

export type Kind = 'traffic' | 'barrier' | 'oil' | 'turbo' | 'shield';
export type Gate = { kind: Kind; s: number; x: number };

// ターボは道の中央にも置く。シールドは4列に1個だけ、左右のどちらかに置く。
function placeGates() {
    const gates: Gate[] = [];
    if (solo()) return gates;
    const count = Math.round(length / 180);
    const lane = (halfWidth - 1.7) * 0.52;
    const spacing = length / count;
    const { items, obstacles } = settings;
    for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const s = (i + 0.29) * spacing;
        if (items === 1 || items === 3) gates.push({ kind: 'turbo', s, x: 0 });
        if (items >= 2 && i % 4 === 1) gates.push({ kind: 'shield', s, x: side * lane });
        else if (items === 1 || items === 3) gates.push({ kind: 'turbo', s, x: side * lane });

        // 「すべて」では横に動く柵と油を交互に配置し、その間を対向車が走る。
        if (obstacles === 1 || (obstacles === 3 && i % 2 === 0)) {
            gates.push({ kind: 'barrier', s: (i + 0.77) * spacing, x: 0 });
        }
        if (obstacles === 2 || (obstacles === 3 && i % 2 === 1)) {
            gates.push({ kind: 'oil', s: (i + 0.77) * spacing, x: i % 3 === 0 ? 0 : side * lane });
        }
        if ((obstacles === 4 || obstacles === 3) && i % 2 === 0) {
            gates.push({ kind: 'traffic', s: (i + 0.85) * spacing, x: (i % 4 === 0 ? -1 : 1) * lane });
        }
    }
    return gates;
}
export let gates = placeGates();

// ゴールをまたぐときにも、目の前の対向車までの距離が急に一周分増えないようにする。
export function gapTo(s: number, target: number) {
    return wrap(target - s + length / 2) - length / 2;
}
export const trafficSpeed = 17;

// 約5秒で柵を一往復させる。CPも到着する時刻を入れて、柵が来る場所を予測できる。
export function barrierX(s: number, time: number) {
    return (halfWidth - 2.4) * Math.sin(time * 1.25 + s * 0.05);
}

// スタート時の位置を残すと、やり直したときも同じ場所から対向車が来る。
let origins = gates.map((g) => g.s);
export function moveHazards(time: number) {
    gates.forEach((g, i) => {
        if (g.kind === 'traffic') g.s = wrap(origins[i] - trafficSpeed * time);
        if (g.kind === 'barrier') g.x = barrierX(g.s, time);
    });
}
moveHazards(0);

// 設定を決定したときにだけ道を作り直す。描画と当たり判定は同じ値を読む。
export function rebuildTrack() {
    path = makePath(settings);
    length = path.getLength();
    halfWidth = widths[settings.width] / 2;
    pads = placePads();
    gates = placeGates();
    origins = gates.map((g) => g.s);
    moveHazards(0);
}
