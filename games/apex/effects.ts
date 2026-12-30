// 走行中の火花とタイヤの跡を描く。どちらも車の動きに合わせて古いものから順に入れ替える。

import * as T from 'three';
import { scene } from './world';
import { player, BOOST_THRESHOLD } from './race';
import { track } from './track';

// 火花は一度に96個まで。使い切ったら古い火花の場所を次の火花に使う。
const count = 96;
const points = new Float32Array(count * 3);
const velocities = new Float32Array(count * 3);
const ages = new Float32Array(count);
const geometry = new T.BufferGeometry();
geometry.setAttribute('position', new T.BufferAttribute(points, 3));
export const sparks = new T.Points(
    geometry,
    new T.PointsMaterial({
        size: 0.075,
        color: 0x45ecff,
        blending: T.AdditiveBlending,
        depthWrite: false,
    }),
);
sparks.frustumCulled = false;
export function addEffects() {
    scene.add(sparks, skids);
}
let cursor = 0;

// 対向車にぶつかった瞬間だけ、カートの前から左右へ火花を散らす。
export function crashSparks() {
    const { p, right, t } = track(player.s);
    p.addScaledVector(right, player.x).addScaledVector(t, 1.4);
    p.y = 0.68;
    sparks.material.color.setHex(0xffad42);
    for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        // 最初のフレームから見えるよう、バンパーの左右に火花の出発点を広げる。
        p.clone().addScaledVector(right, side * (1.1 + Math.random() * 0.9)).toArray(points, 3 * i);
        right
            .clone()
            .multiplyScalar(side * (4 + Math.random() * 9))
            .addScaledVector(t, -Math.random() * 10)
            .setY(Math.random() * 7)
            .toArray(velocities, 3 * i);
        ages[i] = 0.14 + Math.random() * 0.23;
    }
    geometry.attributes.position.needsUpdate = true;
}

// ドリフト中は左右の車輪から、加速中は車体の中央寄りから火花を飛ばす。
export function updateSparks(dt: number) {
    if (player.drift || player.boost) {
        const { p, right, t } = track(player.s);
        sparks.material.color.setHex(player.charge > BOOST_THRESHOLD ? 0xff8e19 : 0x45ecff);
        for (let j = 0; j < 6; j++) {
            const side = j % 2 ? 1 : -1;
            const i = cursor++ % count;
            const origin = p
                .clone()
                .addScaledVector(right, player.x + side * (player.boost ? 0.43 : 1))
                .addScaledVector(t, -1);
            origin.y = player.boost ? 0.46 : 0.12;
            origin.toArray(points, 3 * i);
            right
                .clone()
                .multiplyScalar(side * Math.random() * 2)
                .addScaledVector(t, -Math.random() * 3)
                .setY(Math.random() * 3)
                .toArray(velocities, 3 * i);
            ages[i] = 0.09 + Math.random() * 0.14;
        }
    }
    for (let i = 0; i < count; i++) {
        // 寿命が尽きた火花は地面の下に移し、次に使うまで見えなくする。
        ages[i] -= dt;
        if (ages[i] <= 0) {
            points[i * 3 + 1] = -10;
            continue;
        }

        // 位置と速度は X、Y、Z の順に並ぶ。真ん中の Y の速度を下げて火花を落とす。
        velocities[i * 3 + 1] -= dt * 12;
        for (let j = 3 * i; j < 3 * i + 3; j++) points[j] += velocities[j] * dt;
    }
    geometry.attributes.position.needsUpdate = true;
}

// 左右の後輪が前回と今回で通った場所を、三角形2枚ずつでつないで跡を残す。
const marks = new Float32Array(6 * 3 * 2 * 140);
const markGeo = new T.BufferGeometry();
markGeo.setAttribute('position', new T.BufferAttribute(marks, 3));
const skids = new T.Mesh(
    markGeo,
    new T.MeshBasicMaterial({
        color: 0x050812,
        side: T.DoubleSide,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
    }),
);
skids.frustumCulled = false;
let markIndex = 0,
    lastAxle: T.Vector3[] = [];
// スピン中は後輪の向きが変わるので、その軌跡も路面に残す。
export function tyreMarks() {
    if (player.impact !== 'oil' && (!player.drift || Math.abs(player.lateral) < 1.6)) {
        lastAxle = [];
        return;
    }
    const { p, right, angle } = track(player.s);

    // 左右のタイヤの両端、計4点を車の向きに合わせて回し、コース上の位置に移す。
    const axle = [-1.15, -0.85, 0.85, 1.15].map((x) =>
        new T.Vector3(x, 0.021, 0.93)
            .applyAxisAngle(new T.Vector3(0, 1, 0), angle - player.yaw - player.spinAngle)
            .add(p)
            .addScaledVector(right, player.x),
    );
    if (lastAxle.length) {
        // 前の跡から40 cm 進むまで待つ。距離の2乗を比べるので、目安は 0.4 × 0.4。
        if (lastAxle[0].distanceToSquared(axle[0]) < 0.16) return;
        for (const i of [0, 2]) {
            for (const v of [lastAxle[i], axle[i], axle[i + 1], lastAxle[i], axle[i + 1], lastAxle[i + 1]]) {
                v.toArray(marks, markIndex);
                markIndex = (markIndex + 3) % marks.length;
            }
        }
        markGeo.attributes.position.needsUpdate = true;
    }
    lastAxle = axle;
}

export function clearMarks() {
    lastAxle = [];
    marks.fill(0);
    markGeo.attributes.position.needsUpdate = true;
}

export function resetSparks() {
    ages.fill(0);
    updateSparks(0);
}
