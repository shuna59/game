// buildKart で1台分の部品を組み立て、走行中にその車の姿勢を変える関数を返す。

import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { scene } from './world';
import { track, wrap, length } from './track';
import { player, racers, type Kart } from './race';

const paint = [
    0xff4907, 0x06cbbc, 0x8352ee, 0xffc500, 0x3c87ff, 0xec346d, 0x93cd26, 0xf0ede7, 0x124582, 0x993f28,
    0xc03bea, 0x13b5dc,
];
const fur = [0xf17121, 0x97adb9, 0x333445, 0xe7a96a, 0xe4e6ed, 0xad7045];
const black = 0x10131a,
    steel = 0x667481,
    cream = 0xffecd1,
    rubber = 0x171923,
    glass = 0x07364a;
const mats = new Map<number, T.MeshStandardMaterial>();

// 同じ色の部品は、光の反射や表面の質感の設定を共有する。
function material(color: number) {
    if (!mats.has(color))
        mats.set(
            color,
            new T.MeshStandardMaterial({
                color,
                metalness: color === steel ? 0.82 : color === glass ? 0.67 : 0.17,
                roughness: color === rubber ? 0.86 : color === glass ? 0.08 : 0.27,
                emissive: color === 0xff1300 ? 0xff1000 : color === 0xadffff ? 0x84ffff : 0,
            }),
        );
    return mats.get(color)!;
}

// 一緒に動く部品を材質ごとにまとめ、描画を頼む回数を減らす。
function assemble(group: T.Group) {
    const parts = new Map<T.Material, T.BufferGeometry[]>();
    for (const m of [...group.children]) {
        if (!(m instanceof T.Mesh)) continue;
        m.updateMatrix();
        const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
        g.applyMatrix4(m.matrix);
        if (!parts.has(m.material)) parts.set(m.material, []);
        parts.get(m.material)!.push(g);
        group.remove(m);
    }
    for (const [mat, list] of parts) {
        const m = new T.Mesh(mergeGeometries(list), mat);
        m.castShadow = m.receiveShadow = true;
        group.add(m);
    }
}

// 車体に貼る番号やロゴを平面に描き、シールのように使う。
function decal(text: string) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.textAlign = 'center';
    ctx.font = 'italic 1000 ' + (text.length > 2 ? 56 : 124) + 'px system-ui';
    ctx.fillText(text, 128, text.length > 2 ? 85 : 108, 248);
    const map = new T.CanvasTexture(c);
    return new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
}
export function buildKart(k: Kart) {
    const model = new T.Group(),
        body = new T.Group(),
        head = new T.Group();
    scene.add(model);

    // 頭を車体の中に入れておくと、車体を傾けたときに頭も一緒に傾く。
    model.add(body);
    body.add(head);
    const color = paint[k.id],
        coat = fur[k.id % fur.length];

    // これから作る部品の取り付け先を parent で切り替える。最初は車体から作る。
    let parent = body;
    function shape(geo: T.BufferGeometry, c: number, x: number, y: number, z: number) {
        const m = new T.Mesh(geo, material(c));
        m.position.set(x, y, z);
        parent.add(m);
        return m;
    }
    function block(c: number, x: number, y: number, z: number, w: number, h: number, d: number, r = 0.04) {
        return shape(new RoundedBoxGeometry(w, h, d, k.id ? 1 : 2, r), c, x, y, z);
    }
    function ball(c: number, x: number, y: number, z: number, w: number, h: number, d: number) {
        return shape(new T.SphereGeometry(1, k.id ? 12 : 24, k.id ? 8 : 16).scale(w, h, d), c, x, y, z);
    }
    function ring(c: number, x: number, y: number, z: number, r: number, t: number) {
        return shape(new T.TorusGeometry(r, t, k.id ? 5 : 10, k.id ? 16 : 36), c, x, y, z);
    }
    block(black, 0, 0.29, 0, 1.65, 0.28, 2.8, 0.11);
    block(color, 0, 0.48, -0.11, 1.45, 0.45, 2.54, 0.21);
    block(black, 0, 0.36, -1.37, 2.06, 0.23, 0.47, 0.1);
    block(color, 0, 0.52, -1.33, 1.95, 0.26, 0.46, 0.12);
    block(black, 0, 0.53, -1.561, 0.7, 0.16, 0.02);
    block(color, 0, 0.72, -0.94, 0.92, 0.45, 1.17, 0.17).rotation.x = -0.33;
    block(black, 0, 0.939, -0.98, 0.53, 0.025, 0.76, 0.01).rotation.x = -0.33;
    const number = new T.Mesh(new T.PlaneGeometry(0.51, 0.32), decal(String(7 + k.id).padStart(2, '0')));
    number.rotation.order = 'YXZ';
    number.rotation.y = Math.PI;
    number.rotation.x = -1.24;
    number.position.set(0, 0.967, -0.96);
    body.add(number);
    block(black, 0, 1, 0.42, 0.95, 1.06, 0.36, 0.15);
    ball(black, 0, 1.06, 0.02, 0.5, 0.55, 0.43);
    ball(color, 0, 1.15, 0.02, 0.51, 0.39, 0.44);
    ring(black, 0, 1.08, -0.56, 0.31, 0.045).rotation.x = -0.48;
    block(black, 0, 0.63, 1.16, 1.48, 0.62, 0.58, 0.11);
    block(color, 0, 0.76, 1.38, 1.63, 0.27, 0.25, 0.07);
    block(black, 0, 1.23, 1.25, 2.12, 0.13, 0.43).rotation.x = 0.17;
    const logo = new T.Mesh(new T.PlaneGeometry(1.1, 0.22), decal('APEX  //  RUSH'));
    logo.position.set(0, 1.22, 1.48);
    body.add(logo);

    // 左右の部品は X 座標の符号を変えて、同じ手順で作る。
    const wheels: T.Group[] = [];
    for (const s of [-1, 1]) {
        block(black, s * 0.56, 1, 1.2, 0.1, 0.5, 0.15);
        block(color, s * 1.03, 1.24, 1.25, 0.09, 0.31, 0.56);
        block(0xff1300, s * 0.54, 0.76, 1.514, 0.48, 0.106, 0.05);
        shape(new T.CylinderGeometry(0.16, 0.17, 0.38, 24), steel, s * 0.41, 0.47, 1.49).rotation.x =
            Math.PI / 2;
        ball(black, s * 0.41, 0.47, 1.677, 0.14, 0.14, 0.03);
        block(color, s * 0.87, 0.57, 0, 0.59, 0.55, 1.08, 0.14);
        block(black, s * 1.159, 0.56, 0, 0.04, 0.25, 0.79);
        for (let j = 0; j < 3; j++)
            block(steel, s * 1.185, 0.56, j * 0.165, 0.02, 0.22, 0.056).rotation.x = 0.42;
        block(black, s * 0.69, 0.63, -1.497, 0.49, 0.22, 0.18, 0.08);
        block(0xadffff, s * 0.69, 0.642, -1.593, 0.37, 0.079, 0.025);
        block(cream, s * 0.34, 0.928, -0.97, 0.06, 0.035, 0.79).rotation.x = -0.33;
        ball(black, s * 0.45, 1.15, -0.22, 0.155, 0.16, 0.37).rotation.y = -s * 0.27;
        ball(cream, s * 0.345, 1.12, -0.53, 0.157, 0.154, 0.17);

        // 前輪と後輪を別々にまとめると、前輪だけハンドルに合わせて曲げられる。
        for (const z of [-0.9, 0.93]) {
            const wheel = new T.Group();
            model.add(wheel);
            parent = wheel;
            wheels.push(wheel);
            wheel.position.set(s * 1.005, 0.391, z);
            shape(new T.CylinderGeometry(0.39, 0.39, 0.43, 40), rubber, 0, 0, 0).rotation.z = Math.PI / 2;
            for (const a of [-1, 1]) ring(rubber, a * 0.196, 0, 0, 0.325, 0.071).rotation.y = Math.PI / 2;
            ring(color, s * 0.257, 0, 0, 0.282, 0.013).rotation.y = Math.PI / 2;
            ring(steel, s * 0.25, 0, 0, 0.212, 0.032).rotation.y = Math.PI / 2;
            for (let j = 0; j < 4; j++)
                block(steel, s * 0.246, 0, 0, 0.04, 0.39, 0.048).rotation.x = (j * Math.PI) / 4;
            ball(color, s * 0.27, 0, 0, 0.048, 0.078, 0.078);
            assemble(wheel);
            parent = body;
        }
    }
    head.position.set(0, 1.85, 0.02);
    parent = head;
    ball(coat, 0, 0, 0, 0.637, 0.565, 0.56);
    ball(cream, 0, -0.21, -0.33, 0.5, 0.31, 0.335);
    ball(black, 0, -0.128, -0.681, 0.114, 0.078, 0.068);
    ball(black, 0, -0.314, -0.631, 0.088, 0.035, 0.026);
    // 左右のとがった耳と、顔を包む虹色のバイザーを作る。
    for (const s of [-1, 1]) {
        shape(new T.ConeGeometry(0.265, 0.64, 5), coat, s * 0.41, 0.52, 0.01).rotation.z = -s * 0.33;
        shape(new T.ConeGeometry(0.145, 0.4, 4), 0x592633, s * 0.424, 0.55, -0.127).rotation.z = -s * 0.33;
        ball(cream, s * 0.408, -0.19, -0.232, 0.252, 0.17, 0.22).rotation.z = s * 0.3;
        ball(black, s * 0.61, 0.07, 0, 0.098, 0.228, 0.216);
        ball(color, s * 0.677, 0.07, 0, 0.054, 0.155, 0.155);
        ball(steel, s * 0.714, 0.07, 0, 0.026, 0.089, 0.089);
    }
    ball(black, 0, 0.075, 0, 0.663, 0.207, 0.578);
    block(black, 0, 0.062, -0.419, 1.196, 0.444, 0.395, 0.19);
    block(glass, 0, 0.078, -0.467, 1.147, 0.37, 0.372, 0.18);
    for (const s of [-1, 1]) ball(0xadffff, s * 0.22, 0.068, -0.651, 0.036, 0.079, 0.016);
    ball(0x00aab0, 0, -0.494, 0.015, 0.45, 0.117, 0.433);
    for (let i = 0; i < 3; i++)
        block(cream, (i - 1) * 0.108, 0.074, 0.582, 0.045, 0.155, 0.012).rotation.z = -0.36;
    assemble(head);
    assemble(body);
    const flame = new T.Group();
    model.add(flame);
    parent = flame;
    for (const s of [-1, 1]) ball(0xadffff, s * 0.41, 0.47, 1.68, 0.12, 0.12, 0.59);

    // 車の真下に、端に向かって薄くなる影を置いて接地しているように見せる。
    const ao = document.createElement('canvas');
    ao.width = ao.height = 128;
    const ctx = ao.getContext('2d')!,
        g = ctx.createRadialGradient(64, 64, 10, 64, 64, 64);
    g.addColorStop(0, '#000f');
    g.addColorStop(0.63, '#000b');
    g.addColorStop(1, '#0000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const blob = new T.Mesh(
        new T.PlaneGeometry(3.86, 4.65),
        new T.MeshBasicMaterial({ map: new T.CanvasTexture(ao), transparent: true, depthWrite: false }),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.016;
    model.add(blob);
    // シールドの残り時間がある車だけ、青い透明な球で包む。
    const bubble = new T.Mesh(
        new T.SphereGeometry(1.95, 24, 16),
        new T.MeshBasicMaterial({
            color: 0x33ddff,
            transparent: true,
            opacity: 0.19,
            depthWrite: false,
        }),
    );
    bubble.position.y = 0.95;
    model.add(bubble);
    // 部品は最初に一度だけ作る。ここからは毎フレーム、位置や向きだけを更新する。
    return (menu: boolean) => {
        const { p, right, angle } = track(k.s);
        const gap = wrap(k.s - player.s + length / 2) - length / 2;
        // 停止したCPがゴールに重なって見えないよう、完走後はミニマップの旗にまとめる。
        model.visible = !k.id || (!menu && !k.finish && k.id < racers.length && gap > -2.3 && gap < 155);
        if (!model.visible) return;
        model.position.copy(p).addScaledVector(right, k.x);
        // スピン中はタイヤ、運転手、車体をまとめて回す。
        model.rotation.y = angle - k.yaw - k.spinAngle;
        head.rotation.y = menu ? -0.32 : -k.steer * 0.32;
        head.rotation.z = -k.roll * 2;
        body.rotation.z = -k.roll;
        body.rotation.x = k.accel * 0.003;
        body.position.y = Math.sin(k.spin * 0.34) * 0.009;

        // 左右とも前輪、後輪の順に入れたので、番号が偶数の車輪だけ向きを変える。
        wheels.forEach((w, i) => {
            w.rotation.order = 'YXZ';
            w.rotation.x = -k.spin;
            w.rotation.y = i % 2 ? 0 : -k.steer * 0.35;
        });
        bubble.visible = k.shield > 0;
        flame.visible = k.boost > 0;
        flame.position.z = k.boost ? 0.1 * Math.sin(k.spin * 3) : 0;
    };
}
