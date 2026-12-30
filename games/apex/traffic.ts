// 対向車と移動バリケードを組み立てる。updateTraffic は走行判定で使った位置に模型を移す（/docs/track.md）。
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { gates, gapTo, track, trafficSpeed, type Gate } from './track';

const moving = new T.Group();
const actors: { gate: Gate; model: T.Group; lamps: T.Mesh[]; wheels: T.Mesh[] }[] = [];

// 部品の位置を車体の中心からの距離で決め、カーブでは全体をまとめて回す。
function part(
    group: T.Group,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0.03,
) {
    const mesh = new T.Mesh(
        new RoundedBoxGeometry(w, h, d, 1, r),
        new T.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.25 }),
    );
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
}

// 正面が進行方向の逆（車体の座標で +Z）を向くように、手前側にグリルと前照灯を置く。
function makeCar(model: T.Group, lamps: T.Mesh[], wheels: T.Mesh[]) {
    const yellow = 0xff9911,
        dark = 0x101724;
    part(model, dark, 0, 0.46, 0, 2.18, 0.46, 4.32, 0.15);
    part(model, yellow, 0, 0.84, 0, 2.22, 0.79, 4.38, 0.19);
    part(model, 0x0c2336, 0, 1.46, -0.22, 1.97, 0.94, 2.49, 0.28);
    part(model, yellow, 0, 1.91, -0.3, 1.93, 0.16, 2.08, 0.08);
    part(model, dark, 0, 0.81, 2.16, 1.06, 0.47, 0.14);
    part(model, dark, 0, 2.05, -0.18, 1.5, 0.17, 0.42);
    for (const side of [-1, 1]) {
        part(model, yellow, side * 0.94, 1.43, -0.29, 0.12, 0.86, 0.16);
        part(model, dark, side * 1.13, 1.34, 0.63, 0.35, 0.23, 0.24);
        part(model, dark, side * 0.35, 1.23, 1.54, 0.18, 0.028, 0.98);
        const lamp = part(model, 0xfff8d0, side * 0.78, 0.91, 2.16, 0.49, 0.24, 0.13);
        lamp.material.emissive.setHex(0xfff9cb);
        lamps.push(part(model, 0xff4300, side * 0.48, 2.2, -0.18, 0.52, 0.18, 0.34));
        // 左右の前後輪を回す。銀のスポークもタイヤの子にして一緒に動かす。
        for (const z of [-1.42, 1.42]) {
            const wheel = new T.Mesh(
                new T.CylinderGeometry(0.44, 0.44, 0.3, 16).rotateZ(Math.PI / 2),
                new T.MeshStandardMaterial({ color: dark }),
            );
            wheel.position.set(side * 1.04, 0.45, z);
            model.add(wheel);
            wheels.push(wheel);
            const spoke = new T.Mesh(
                new T.BoxGeometry(0.04, 0.55, 0.115),
                new T.MeshStandardMaterial({ color: 0x98a9ba }),
            );
            spoke.position.x = side * 0.16;
            wheel.add(spoke);
        }
    }
}

// 柵の両端の警告灯と、路面すれすれの足で左右への動きを見やすくする。
function makeBarrier(model: T.Group, lamps: T.Mesh[]) {
    part(model, 0x1c2230, 0, 0.82, 0, 3.2, 0.93, 0.58);
    for (let i = -2; i <= 2; i++)
        part(model, 0xff6307, i * 0.61, 0.82, 0, 0.32, 0.87, 0.62).rotation.z = -0.33;
    for (const side of [-1, 1]) {
        part(model, 0x343f54, side * 1.22, 0.23, 0, 0.53, 0.45, 0.94);
        lamps.push(part(model, 0xff3211, side * 1.33, 1.42, 0, 0.32, 0.25, 0.32));
    }
}

// 設定を確定したときだけ作り直す。前の模型が使ったメモリも解放する。
export function buildTraffic(scene: T.Scene) {
    moving.traverse((obj) => {
        if (obj instanceof T.Mesh) {
            obj.geometry.dispose();
            obj.material.dispose();
        }
    });
    actors.length = 0;
    moving.clear();
    for (const gate of gates) {
        if (gate.kind !== 'traffic' && gate.kind !== 'barrier') continue;
        const model = new T.Group(),
            lamps: T.Mesh[] = [],
            wheels: T.Mesh[] = [];
        if (gate.kind === 'traffic') makeCar(model, lamps, wheels);
        else makeBarrier(model, lamps);
        actors.push({ gate, model, lamps, wheels });
        moving.add(model);
    }
    scene.add(moving);
}

// 一時停止中はレース時間が止まるので、警告灯と車輪もその位置で止まる。
export function updateTraffic(distance: number, lateral: number, time: number, menu: boolean) {
    for (const { model, gate, lamps, wheels } of actors) {
        const ahead = gapTo(distance, gate.s);
        // 接触後は手前の車がカメラをふさがないように、重なる部分だけ描画を終える。
        const overlaps = gate.kind === 'traffic' && ahead < 3.1 && Math.abs(lateral - gate.x) < 2.18;
        model.visible = !menu && ahead >= -2 && ahead < 180 && !overlaps;
        if (!model.visible) continue;
        const { p, right, angle } = track(gate.s);
        model.position.copy(p).addScaledVector(right, gate.x);
        model.rotation.y = angle;
        wheels.forEach((wheel) => (wheel.rotation.x = (trafficSpeed * time) / 0.44));
        lamps.forEach((lamp, i) => {
            const lit = Math.floor(time * 6) % 2 === i;
            (lamp.material as T.MeshStandardMaterial).emissive.setHex(lit ? 0xffb219 : 0x660600);
        });
    }
}
