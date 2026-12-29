// Three.js のシーンに光、空、海、道路、沿道の景色を配置する。

import { climate, chooseClimate, makeParticles, leafColors, crownColors } from './climate';
import { buildTraffic } from './traffic';
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { track, length, pads, halfWidth, gates } from './track';

export const scene = new T.Scene();
scene.background = new T.Color(0xffbd87);
const fog = (scene.fog = new T.FogExp2(0xffc59d, 0.008));
const sun = new T.Vector3(-0.51, 0.226, 0.86).normalize();
const light = new T.DirectionalLight(0xffd5a2, 3.3);
light.castShadow = true;
light.shadow.mapSize.set(1024, 1024);
Object.assign(light.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 65 });
light.shadow.normalBias = 0.018;
light.shadow.bias = -0.0003;
const ambient = new T.HemisphereLight(0xfffaff, 0xc29d9a, 1.45);
scene.add(light, light.target, ambient);
const fill = new T.DirectionalLight(0xb9e2ff, 1.3);
fill.position.set(4, 6, -2);
scene.add(fill);

// 光の向きを保ったまま影を描く範囲をプレイヤーの周りへ移す。
export function sunlight(p: T.Vector3) {
    light.target.position.copy(p);
    light.position.copy(p).addScaledVector(sun, 30);
}

// 毎回同じ数から始めると、木や岩を不規則に並べても、次に遊ぶときに同じ景色になる。
let seed = 139;
function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
}
const noise = new T.DataTexture(
    Uint8Array.from({ length: 256 * 256 }, () => rand() * 255),
    256,
    256,
    T.RedFormat,
);
noise.wrapS = noise.wrapT = T.RepeatWrapping;
noise.magFilter = T.LinearFilter;
noise.minFilter = T.LinearMipMapLinearFilter;
noise.generateMipmaps = true;
noise.needsUpdate = true;
export const clock = { value: 0 };
export const particles = makeParticles(clock);
scene.add(particles);
// スタート時に抽選した季節と時刻を、画面の表示にも返す。
export function changeWeather() {
    return chooseClimate(sun, light, fill, ambient, fog, course);
}
// 空・海・道路で共通の描画準備を行い、色の計算だけを入れ替える（/docs/shaders.md）。
function surface(geo: T.BufferGeometry, code: string) {
    const mat = new T.ShaderMaterial({
        side: T.DoubleSide,
        uniforms: { ...climate, sun: { value: sun }, tex: { value: noise }, time: clock },
        vertexShader: `
        varying vec3 pos;
        varying vec2 st;
        void main(){ st=uv; pos=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);}`,
        fragmentShader: `
        varying vec3 pos;
        varying vec2 st;
        uniform vec3 sun,horizon,zenith;
        uniform float hour,season;
        uniform sampler2D tex;
        uniform float time;
        float n(vec2 p){return texture2D(tex,p).r;}
        float clouds(vec2 p){return .54*n(p)+.26*n(p*2.2)+.13*n(p*4.5)+.07*n(p*10.);}
        void main(){
            vec3 v=normalize(pos-cameraPosition);
            float dist=length(pos-cameraPosition);
            float glow=max(0.,dot(v,sun));
            vec3 c;
            ${code}
            gl_FragColor=vec4(c,1.);
        }`,
    });
    const obj = new T.Mesh(geo, mat);
    scene.add(obj);
    return obj;
}
export const sky = surface(
    new T.SphereGeometry(550, 48, 32),
    `
    float h=max(v.y,0.);
    c=mix(horizon,zenith,smoothstep(.01,.56,h));
    c=mix(c,zenith*.5,smoothstep(.55,1.,h));
    vec2 uv=v.xz/(h+.035)*vec2(.028,.012);
    float cloud=smoothstep(.48,.72,clouds(uv+time*.0007));
    c=mix(c,hour==3.?vec3(.24,.25,.44):mix(horizon,vec3(1.),.45),cloud*.72);
    if(hour==3.){
        vec2 star=v.xz/(v.y+1.2)*370.;
        float bright=step(.984,fract(sin(dot(floor(star),vec2(37.1,81.7)))*4731.));
        c+=bright*(1.-smoothstep(.05,.28,length(fract(star)-.5)))*(1.-cloud);
    }
    c+=(hour==3.?vec3(.15,.24,.58):vec3(1.,.53,.16))*(.54*pow(glow,9.)+.63*pow(glow,190.));
    c+=smoothstep(.9987,.999,glow)*vec3(1.,1.,.85);
    float a=atan(v.x,v.z);
    for(int i=0;i<3;i++){
        float j=float(i);
        float ridge=clouds(vec2(a*.036,j*.23))*(.34-j*.06)-.07;
        ridge*=1.-.65*pow(glow,12.);
        if(v.y<ridge)c=mix(zenith*.35,horizon*.89,.68-.23*j+glow*.12+v.y);
    }
`,
);
sky.renderOrder = 4;
const sea = surface(
    new T.PlaneGeometry(2600, 2600),
    `
    vec2 w=pos.xz*vec2(.03,.006);
    float wave=clouds(w+time*.003)+.35*n(w*3.-time*.006);
    float g=pow(max(dot(normalize(v.xz),normalize(sun.xz)),0.),35.);
    c=mix(vec3(.02,.3,.38),vec3(.62,.75,.8),wave*.8);
    c+=vec3(1.,.67,.27)*g*(.3+smoothstep(.68,.88,wave)*1.6);
    if(season==1.)c+=vec3(0.,.13,.08);
    if(season==3.)c=mix(c,vec3(.72,.84,.92),.44);
    if(hour==3.)c=c*vec3(.12,.22,.44)+g*wave*.16;
    c=mix(c,horizon*.66,smoothstep(28.,250.,dist)*.85);
`,
);
sea.rotation.x = -Math.PI / 2;
sea.position.set(120, -2, 0);

// 道の左右の端を順に取り、隣り合う4点を三角形2枚でつなぐ。
function strip(left: number, right: number, height: number) {
    const points = [],
        uv = [],
        indices = [];
    for (let i = 0; i <= 1000; i++) {
        const s = (length * i) / 1000,
            { p, right: r } = track(s);
        for (const x of [left, right]) {
            points.push(p.x + r.x * x, height, p.z + r.z * x);
            uv.push(x, s);
        }
        const j = i * 2;
        if (i) indices.push(j - 2, j - 1, j, j, j - 1, j + 1);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(points, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
}
// 円すいの頂点を少しずつずらして、木の枝先にばらつきをつける。
function pine(h: number, tier: number) {
    const geometry = new T.ConeGeometry(h * (0.195 - tier * 0.032), h * 0.49, 11, 3, true);
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const r = 0.74 + rand() * 0.46;
        pos.setXYZ(i, pos.getX(i) * r, pos.getY(i) - rand() * 0.07 * h, pos.getZ(i) * r);
    }
    geometry.computeVertexNormals();
    return geometry;
}

// 動かない景色は色ごとに集めて、最後にまとめて描けるようにする。
const batches = new Map<number, T.BufferGeometry[]>();
function add(geo: T.BufferGeometry, color: number, x: number, y: number, z: number, angle = 0) {
    if (!batches.has(color)) batches.set(color, []);
    batches.get(color)!.push(geo.rotateY(angle).translate(x, y, z));
}
const box = (w: number, h: number, d: number) => new T.BoxGeometry(w, h, d);

const course = new T.Group();
scene.add(course);

// 配置は /docs/track.md の道の座標を使う。バリケードは縞模様、オイルは平たい黒い水たまり。
function addGates() {
    for (const gate of gates) {
        const { p, right, angle } = track(gate.s);
        p.addScaledVector(right, gate.x);
        if (gate.kind === 'traffic' || gate.kind === 'barrier') continue;
        if (gate.kind === 'oil') {
            add(new T.CylinderGeometry(1.7, 1.7, 0.03, 24), 0x080512, p.x, 0.03, p.z);
            add(new T.TorusGeometry(1.27, 0.04, 5, 28).rotateX(Math.PI / 2), 0xb769ff, p.x, 0.064, p.z);
        } else {
            // 青い六角形はシールド、金色の二重矢印はターボ。色と形の両方で見分けられる。
            const shield = gate.kind === 'shield';
            const color = shield ? 0x49ffff : 0xffb800;
            add(new T.TorusGeometry(0.9, 0.07, 8, 32).rotateX(Math.PI / 2), color, p.x, 0.1, p.z);
            if (shield) {
                add(new T.TorusGeometry(0.75, 0.12, 8, 6).rotateZ(Math.PI / 6), color, p.x, 1.35, p.z, angle);
                add(new T.OctahedronGeometry(0.42), color, p.x, 1.35, p.z, angle);
            } else {
                for (const side of [-1, 1]) {
                    const wing = p.clone().addScaledVector(right, side * 0.32);
                    for (const y of [1, 1.6])
                        add(box(0.95, 0.22, 0.22).rotateZ(-side * 0.65), color, wing.x, y, wing.z, angle);
                }
            }
        }
    }
}

// 設定を変えたら、前の道路と景色のために使っていたグラフィックス用メモリを返す。
export function rebuildWorld() {
    for (const mesh of course.children) {
        if (mesh instanceof T.Mesh) {
            mesh.geometry.dispose();
            mesh.material.dispose();
        }
    }
    course.clear();
    seed = 139;
    buildTraffic(scene);
    addGates();
    const road = surface(
        strip(-halfWidth, halfWidth, 0),
        `
    float x=abs(st.x)*8.5/${halfWidth.toFixed(1)};
    float grain=n(pos.xz*1.18);
    float rough=clouds(pos.xz*.019);
    float streak=clouds(st*vec2(.06,.002));
    float g=pow(max(dot(normalize(v.xz),normalize(sun.xz)),0.),12.);
    c=vec3(.182,.19,.216)*(.35+rough+.55*streak)+.16*(grain-.5);
    float wet=smoothstep(.32,.86,rough*.67+grain*.33);
    c+=vec3(.19,.23,.27)*wet*(1.-abs(v.y));
    c+=vec3(1.,.55,.25)*g*(.11+wet*.58+grain*.17);
    if(x>7.) c=mix(vec3(.92,.22,.105),vec3(.96,.92,.83),step(1.5,mod(st.y,3.)))*(.8+.3*grain);
    if(abs(x-6.7)<.08 || (abs(x-3.55)<.06 && mod(st.y,7.)<2.))c+=.52;
    if(st.y<1.6 && x<6.7)c=vec3(.12+.72*mod(floor(st.y/.4)+floor(st.x/.4),2.));
    if(season==3. && x>6.2+rough)c=mix(c,vec3(.91,.95,1.),.72);
    if(hour==3.){
        float beam=(1.-smoothstep(8.,34.,dist))*smoothstep(.72,.98,dot(normalize(v.xz),normalize(-vec2(viewMatrix[0][2],viewMatrix[2][2]))));
        c=c*vec3(.44,.52,.72)+beam*vec3(.23,.24,.24);
    }
    c=mix(c,horizon,1.-exp(-dist*dist*.000058));
`,
    );
    // 道路に透明な面を重ねて、アスファルトの模様の上に車の影を落とす。
    const shadow = new T.Mesh(
        strip(-halfWidth, halfWidth, 0.007),
        new T.ShadowMaterial({ opacity: 0.49, side: T.DoubleSide }),
    );
    shadow.receiveShadow = true;
    course.add(road, shadow);

    // 道を3 m ずつ進みながら、中央から左右に同じ距離だけ離して柵を置く。
    for (let i = 0; i < Math.ceil(length / 3); i++) {
        const { p, right, angle, curvature } = track(i * 3);
        for (const side of [-1, 1]) {
            // カーブの外側ほど隣の柵までが遠いので、柵も少し長くして隙間を埋める。
            const rail = Math.max(3.95, 3.15 * (1 - curvature * side * halfWidth));
            const q = p.clone().addScaledVector(right, side * (halfWidth - 0.2));
            add(box(0.25, 3, rail), 0x293144, q.x, -1.47, q.z, angle);
            add(box(0.2, 0.23, rail), 0x788393, q.x, 0.53, q.z, angle);
            add(box(0.21, 0.05, rail), i % 4 === 0 ? 0xff5321 : 0xffedbe, q.x, 0.67, q.z, angle);
            add(box(0.19, 0.73, 0.24), 0x323e51, q.x, 0.36, q.z, angle);

            // きついカーブでは、曲がる方向と反対側の柵に矢印を並べる。
            if (i % 4 === 0 && curvature * side < -0.016) {
                add(box(0.13, 1.6, 2.4), 0x101925, q.x, 1.55, q.z, angle);
                for (const dir of [-1, 1]) {
                    add(
                        box(0.16, 0.21, 1).rotateX(dir * 0.66),
                        0xff6814,
                        q.x - side * right.x * 0.08,
                        1.55 + 0.29 * dir,
                        q.z - side * right.z * 0.08,
                        angle,
                    );
                }
            }
            if (i % 10 === 3) {
                add(box(0.075, 4, 0.075), 0x142137, q.x, 2, q.z, angle);
                add(box(0.09, 2.7, 0.84), i % 3 ? 0xff4911 : 0x08304c, q.x, 2.68, q.z, angle);
                for (let j = 0; j < 3; j++)
                    add(box(0.115, 0.12, 0.65).rotateX(0.42), 0xfff4dc, q.x, 2.16 + j * 0.26, q.z, angle);
            }
            if (i % 2 === 0 && (side === 1 || (i > 45 && i < 105))) {
                const o = p.clone().addScaledVector(right, side * (halfWidth + 10 + rand() * 9));
                add(new T.DodecahedronGeometry(5 + rand() * 3, 0).scale(1, 1.2, 1), 0x4b5155, o.x, -3, o.z);
                for (let j = 0; j < 2; j++) {
                    const h = 4 + rand() * 12;
                    const x = o.x + rand() * 4,
                        z = o.z + rand() * 4;
                    add(box(0.32, h, 0.32), 0x332b2e, x, h * 0.42, z);
                    // 冬の針葉樹と、花や紅葉が広がる丸い木を用意し、季節に応じて片方を表示する。
                    for (let tier = 0; tier < 3; tier++) {
                        add(pine(h, tier), leafColors[tier], x, h * (0.52 + tier * 0.18), z);
                        const spread = (tier - 1) * h * 0.13;
                        const crown = new T.DodecahedronGeometry(h * 0.21).scale(1.15, 1.03, 1);
                        add(crown, crownColors[tier], x + spread, h * (0.69 + tier * 0.09), z - spread * 0.7);
                    }
                }
            }
        }
    }

    // 走行判定と同じ位置に青い板を置き、その上に進行方向を示す矢印を描く。
    for (const [s, x] of pads) {
        const { p, right, angle } = track(s);
        p.addScaledVector(right, x);
        add(box(3.9, 0.03, 6), 0x006aa4, p.x, 0.02, p.z, angle);
        for (let j = -1; j <= 1; j++)
            for (const side of [-1, 1]) {
                const pt = new T.Vector3(side * 0.85, 0, j * 1.7)
                    .applyAxisAngle(new T.Vector3(0, 1, 0), angle)
                    .add(p);
                add(box(2, 0.045, 0.42), 0x49ffff, pt.x, 0.05, pt.z, angle - side * 0.52);
            }
    }
    for (const [color, list] of batches) {
        const geo = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
        const obj = new T.Mesh(
            geo,
            new T.MeshStandardMaterial({
                color,
                flatShading: true,
                emissive: [0xff6814, 0x49ffff, 0xffb800, 0xb769ff].includes(color) ? color : 0,
            }),
        );
        obj.userData.base = color;
        if (crownColors.includes(color)) obj.visible = false;
        course.add(obj);
    }
    batches.clear();
}
rebuildWorld();
