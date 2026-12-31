// レースごとに季節と時刻を決め、空や道路のシェーダーと木々が同じ景色を使うようにする。
import * as T from 'three';

export const seasons = ['春', '夏', '秋', '冬'];
export const hours = ['朝', '昼', '夕方', '夜'];
export const climate = {
    season: { value: 1 },
    hour: { value: 2 },
    horizon: { value: new T.Vector3(1, 0.69, 0.46) },
    zenith: { value: new T.Vector3(0.11, 0.42, 0.66) },
};
const skies = [
    {
        low: [1, 0.81, 0.77],
        high: [0.27, 0.6, 0.87],
        sun: [0.53, 0.18, -0.84],
        light: 0xffdfc1,
        fog: 0xffdcc9,
    },
    {
        low: [0.77, 0.94, 1],
        high: [0.04, 0.43, 0.9],
        sun: [-0.4, 0.84, -0.3],
        light: 0xfff9e3,
        fog: 0xc6e4ff,
    },
    {
        low: [1, 0.69, 0.46],
        high: [0.11, 0.42, 0.66],
        sun: [-0.51, 0.226, 0.86],
        light: 0xffd5a2,
        fog: 0xffc59d,
    },
    {
        low: [0.21, 0.22, 0.46],
        high: [0.018, 0.035, 0.13],
        sun: [0.32, 0.32, -0.91],
        light: 0x99caff,
        fog: 0x29345c,
    },
];
const foliage = [
    [0xcc6685, 0xffa5c1, 0xffd5df],
    [0x125c34, 0x3b9532, 0x8ecf48],
    [0x961d14, 0xeb5420, 0xffb528],
    [0x2e6071, 0xb8dcec, 0xfaffff],
];
export const leafColors = [0x0c3431, 0x125048, 0x246052];
export const crownColors = [0x204925, 0x235835, 0x33964f];
let previous = -1;

// 16通りから直前と同じ景色を除いて抽選する。一時停止からの再開では呼ばない。
export function chooseClimate(
    sun: T.Vector3,
    light: T.DirectionalLight,
    fill: T.DirectionalLight,
    ambient: T.HemisphereLight,
    fog: T.FogExp2,
    course: T.Group,
) {
    let pick = Math.floor(Math.random() * (previous === -1 ? 16 : 15));
    if (previous >= 0 && pick >= previous) pick++;
    previous = pick;
    const season = (climate.season.value = Math.floor(pick / 4));
    const hour = (climate.hour.value = pick % 4);
    const sky = skies[hour];

    // 太陽、霧、空の色をまとめて変える。夜も路面の目印と車は見える明るさにする。
    climate.horizon.value.fromArray(sky.low);
    climate.zenith.value.fromArray(sky.high);
    sun.fromArray(sky.sun).normalize();
    light.color.setHex(sky.light);
    light.intensity = [2.5, 3.6, 3.3, 1.2][hour];
    fill.intensity = hour === 3 ? 0.5 : 1.3;
    ambient.intensity = hour === 3 ? 1.05 : 1.45;
    ambient.color.setHex(hour === 3 ? 0x95baff : 0xfffaff);
    fog.color.setHex(sky.fog);
    fog.density = hour === 0 ? 0.0105 : 0.008;

    // 元の色を札として使い、同じ道路を作り直さずに葉、岩、路肩を塗り替える。
    for (const mesh of course.children) {
        if (!(mesh instanceof T.Mesh) || !(mesh.material instanceof T.MeshStandardMaterial)) continue;
        const color = mesh.userData.base;
        const tier = leafColors.indexOf(color);
        const crown = crownColors.indexOf(color);
        if (tier >= 0) {
            mesh.visible = season === 3;
            mesh.material.color.setHex(foliage[season][tier]);
        }
        if (crown >= 0) {
            mesh.visible = season !== 3;
            mesh.material.color.setHex(foliage[season][crown]);
        }
        if (color === 0x4b5155) mesh.material.color.setHex(season === 3 ? 0xd3e7fa : color);
        if (color === 0xffedbe || color === 0xff5321) mesh.material.emissive.setHex(hour === 3 ? color : 0);
    }
    return seasons[season] + 'の' + hours[hour];
}

// 車の周りだけに花びら、夏の光、落ち葉、雪を描く。座標の折り返しは /docs/shaders.md を参照。
export function makeParticles(time: { value: number }) {
    const geo = new T.BufferGeometry();
    const seeds = Float32Array.from({ length: 900 * 3 }, () => Math.random());
    geo.setAttribute('position', new T.BufferAttribute(seeds, 3));
    const mat = new T.ShaderMaterial({
        uniforms: { ...climate, time },
        transparent: true,
        depthWrite: false,
        vertexShader: `
        uniform float time,season;
        varying float spin,alpha;
        void main(){
            vec3 box=vec3(52.,16.,52.);
            spin=position.y*60.+time*(1.+position.z*3.);
            vec3 p=position*box;
            p.x+=time*1.45+sin(spin)*.45;
            p.z+=cos(spin*.5)*.72;
            p.y+=season==1.?sin(spin*.6): -time*(1.+position.x);
            p=mod(p-cameraPosition+box*.5,box)-box*.5;
            alpha=smoothstep(1.5,5.,length(p))*(1.-smoothstep(15.,25.,length(p)));
            if(season==1. && position.z>.23)alpha=0.;
            if(season==2. && position.z>.58)alpha=0.;
            vec4 eye=viewMatrix*vec4(p+cameraPosition,1.);
            gl_Position=projectionMatrix*eye;
            gl_PointSize=clamp((season==3.?44.:84.)/max(1.,-eye.z),1.,14.);
        }`,
        fragmentShader: `
        uniform float season;
        varying float spin,alpha;
        void main(){
            vec2 d=gl_PointCoord-.5;
            d=mat2(cos(spin),-sin(spin),sin(spin),cos(spin))*d;
            if(season==0.||season==2.) d.x*=1.65;
            vec3 color=season==0.?vec3(1.,.66,.82):season==1.?vec3(1.,.96,.4):
              season==2.?vec3(1.,.37,.045):vec3(.98,.99,1.);
            float opacity=1.-smoothstep(season==1.?0.:.28,.5,length(d));
            gl_FragColor=vec4(color,alpha*opacity);
        }`,
    });
    const particles = new T.Points(geo, mat);
    particles.frustumCulled = false;
    particles.visible = false;
    return particles;
}
