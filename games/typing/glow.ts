// 正解したときの光を WebGL で描く。main.ts から flare が呼ばれると光の演出が始まる。

// 画面全体を覆う三角形の上に光を描く。仕組みは /docs/shaders.md を参照。
const vertex = `#version 300 es
void main() {
    vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
    gl_Position = vec4(p, 0.0, 1.0);
}`;

const fragment = `#version 300 es
precision highp float;
uniform vec2 resolution;
uniform vec2 center;
uniform float time;
uniform float combo;
uniform vec3 age;
out vec4 color;

vec3 spectrum(float phase) {
    return 0.56 + 0.44 * cos(phase + vec3(0.0, 4.19, 2.09));
}

float hash(vec2 p) {
    vec3 v = fract(p.xyx * vec3(.1031,.1030,.0973));
    v += dot(v, v.yzx + 33.33);
    return fract((v.x + v.y) * v.z);
}

// 虹色の輪に、ぼんやりした光と細い輪を重ねる。
vec3 ripple(float r, float a, float t, float size) {
    float d = r - .09 - size * t * (2.0-t);
    float edge = .004 + .012*t;
    float light = .8*exp(-abs(d)/edge) + .38*exp(-abs(d+.018)/.045)
                + .4*exp(-abs(d+.043)/.004);
    return (1.0-t) * light * (.42+spectrum(3.0*a+time*4.0+30.0*d));
}

void main() {
    vec2 p = (gl_FragCoord.xy - center) / resolution.y;
    float r = length(p);
    float a = atan(p.y, p.x + .00001);
    float rush = 1.0-age.z;
    float power = rush + .55*(1.0-age.y) + .22*(1.0-age.x);
    vec3 rgb = ripple(r,a,age.x,.24)*.75 + ripple(r,a,age.y,.57)
             + ripple(r,a,age.z,.92)*1.5;

    // 中心からの距離と角度を使い、回転する光の筋を描く。
    float rays = pow(.5 + .5*cos(23.0*a + 2.0*sin(9.0*a+time)), 5.0);
    float lane = floor(a*60.0);
    float speed = hash(vec2(lane,1.0));
    float streak = fract(r*.95 - time*(.45+speed) + hash(vec2(lane,3.0)));
    streak = pow(streak,9.0)*pow(max(0.0,sin(fract(a*60.0)*3.14159)),6.0);
    rgb += (.28 + spectrum(5.0*a-time)) * power * smoothstep(.05,.19,r)
           * (.42*rays + 1.6*streak + .13 + .14*combo);

    // 輪と一緒に外へ広がる星を点滅させる。
    vec2 grid = p * (8.0 + 3.0*rush);
    vec2 cell = floor(grid);
    float seed = hash(cell);
    vec2 q = abs(fract(grid) - .3 - .4*vec2(seed,hash(cell+7.0)));
    float twinkle = pow(.5+.5*sin(time*8.0+seed*40.0),3.0);
    float glint = exp(-65.0*q.x*q.y - 7.0*length(q)) + exp(-80.0*min(q.x,q.y)-6.0*length(q));
    rgb += (vec3(1.0,.89,.55)+spectrum(seed*6.28))*glint*twinkle*power*2.0;
    color = vec4(rgb,1.0);
}`;

const canvas = document.querySelector<HTMLCanvasElement>('#glow')!;
const hero = document.querySelector<HTMLElement>('#hero')!;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

// 頂点の位置と各点の色を決める二つのプログラムを、GPU で一緒に使えるようにつなぐ。
function setup(gl: WebGL2RenderingContext) {
    const program = gl.createProgram();
    for (const [type, source] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
        const shader = gl.createShader(type);
        if (!shader) return;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        console.warn(gl.getProgramInfoLog(program));
        gl.deleteProgram(program);
        return;
    }
    gl.useProgram(program);

    // 描くたびに変わる時刻や位置を渡せるように、送り先をここで調べておく。
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const resolution = uniform('resolution');
    const center = uniform('center');
    const time = uniform('time');
    const combo = uniform('combo');
    const age = uniform('age');
    const starts = [-Infinity, -Infinity, -Infinity];
    const durations = [340, 760, 1300];
    let frame = 0;
    let strength = 0;
    function draw(now: number) {
        frame = 0;
        // 3種類の光それぞれの進み具合を、出た瞬間の0から消える瞬間の1までで表す。
        const ages = starts.map((start, i) =>
            Math.min(1, Math.max(0, (now - start) / durations[i])),
        );
        if (reduced.matches || ages.every((t) => t === 1)) {
            gl.clear(gl.COLOR_BUFFER_BIT);
            return;
        }
        // 大きい画面でも描く点を約72万個までに抑える。
        const scale = Math.min(
            1,
            Math.sqrt(720000 / (innerWidth * innerHeight)),
        );
        const width = Math.round(innerWidth * scale);
        const height = Math.round(innerHeight * scale);
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
            gl.viewport(0, 0, width, height);
        }

        // 光の中心をマスコットに合わせる。WebGL は下から高さを測るので、上下を反転する。
        const rect = hero.getBoundingClientRect();
        gl.uniform2f(resolution, width, height);
        gl.uniform2f(
            center,
            (rect.x + rect.width / 2) * scale,
            height - (rect.y + rect.height / 2) * scale,
        );
        gl.uniform1f(time, (now % 600000) / 1000);
        gl.uniform1f(combo, strength);
        gl.uniform3fv(age, ages);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        frame = requestAnimationFrame(draw);
    }

    // 同じ強さの光は最初から光り直す。すでに描画中なら二重に予約しない。
    return (level: number, chain: number) => {
        starts[level - 1] = performance.now();
        strength = Math.min(1, chain / 40);
        if (!frame) frame = requestAnimationFrame(draw);
    };
}

// WebGL 2 が使えない環境では光だけを省き、キーの判定や得点の処理は続ける。
const gl = canvas.getContext('webgl2', { antialias: false, depth: false });
let trigger = gl ? setup(gl) : undefined;
canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
canvas.addEventListener('webglcontextrestored', () => {
    if (gl) trigger = setup(gl);
});
export function flare(level: 1 | 2 | 3, combo = 0) {
    if (!reduced.matches) trigger?.(level, combo);
}
