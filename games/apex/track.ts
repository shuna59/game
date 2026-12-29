// 道の形と加速パネルの位置を定める。走行の計算と画面の描画で同じ道を使う。

import { settings, widths, type Settings } from './settings';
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
        [192, 45],
        [200, 112],
        [146, 163],
        [76, 121],
        [22, 92],
    ],
    [
        [0, 0],
        [0, -175],
        [42, -260],
        [165, -265],
        [238, -205],
        [238, 90],
        [198, 225],
        [74, 242],
        [0, 160],
    ],
    [
        [0, 0],
        [0, -120],
        [65, -215],
        [150, -152],
        [250, -204],
        [336, -126],
        [276, -40],
        [354, 55],
        [285, 150],
        [194, 104],
        [98, 204],
        [4, 140],
    ],
];

// 通過点を同じ倍率で広げると、曲がる順番を変えずに一周を長くできる。
export function makePath(choice: Settings) {
    const scale = [1, 1.35, 1.65][choice.scale];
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
const originalLength = makePath({ ...settings, course: 0, scale: 0 }).getLength();
function placePads() {
    return originalPads.map(([s, x]) => [(s * length) / originalLength, (x * halfWidth) / 8.5]);
}
export let pads = placePads();

export type Kind = 'barrier' | 'oil' | 'turbo' | 'shield';
export type Gate = { kind: Kind; s: number; x: number };

// 約180 mごとに、アイテム、障害物の順で置く。選択が「両方」なら交互に並ぶ。
function placeGates() {
    const gates: Gate[] = [];
    const count = Math.round(length / 180);
    const lane = (halfWidth - 1.7) * 0.52;
    for (let i = 0; i < count; i++) {
        const spacing = length / count;
        const side = i % 2 === 0 ? -1 : 1;
        const { items, obstacles } = settings;
        if (items) {
            const shield = items === 2 || (items === 3 && i % 2 === 0);
            for (const x of [side * lane, 0]) {
                gates.push({ kind: shield ? 'shield' : 'turbo', s: (i + 0.29) * spacing, x });
            }
        }
        if (obstacles) {
            const oil = obstacles === 2 || (obstacles === 3 && i % 2 === 1);
            gates.push({
                kind: oil ? 'oil' : 'barrier',
                s: (i + 0.77) * spacing,
                x: i % 3 === 0 ? 0 : side * lane,
            });
        }
    }
    return gates;
}
export let gates = placeGates();

// 設定を決定したときにだけ道を作り直す。描画と当たり判定は同じ値を読む。
export function rebuildTrack() {
    path = makePath(settings);
    length = path.getLength();
    halfWidth = widths[settings.width] / 2;
    pads = placePads();
    gates = placeGates();
}
