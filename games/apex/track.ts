// 道の形と加速パネルの位置を定める。走行の計算と画面の描画で同じ道を使う。

import { CatmullRomCurve3, Vector3, MathUtils } from 'three';

// Three.js で通過点をなめらかにつなぐ。最後の true でスタート地点に戻る輪にする。
const path = new CatmullRomCurve3(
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
    ].map(([x, z]) => new Vector3(x, 0, z)),
    true,
);
path.arcLengthDivisions = 3000;
export const length = path.getLength();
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
export const pads = [
    [95, 2],
    [290, -2],
    [480, 2],
    [675, -2],
    [825, 1],
];
