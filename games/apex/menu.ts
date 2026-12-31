// レースの準備をモード、コース、対戦条件の順に進める。入口は setupMenu。
import { courseScale, solo, options, settings, touch, usesAutoAccel, toggleTouch, toggleAutoAccel, type Setting } from './settings';
import { oniUnlocked } from './achievements';
import { refreshTrophies, setupDeletion } from './trophies';
import { makePath } from './track';
import { Vector3 } from 'three';

// 道を真上から見たとき、縦と横のどちらも枠内に入るように同じ倍率で縮める。
export function mapRoute(points: Vector3[], w: number, h: number) {
    const xs = points.map((p) => p.x),
        zs = points.map((p) => p.z);
    const left = Math.min(...xs),
        top = Math.min(...zs);
    const width = Math.max(...xs) - left,
        height = Math.max(...zs) - top;
    const scale = Math.min((w - 40) / width, (h - 40) / height);
    const project = (p: Vector3) => ({
        x: (p.x - left - width / 2) * scale + w / 2,
        y: (p.z - top - height / 2) * scale + h / 2,
    });

    // 一度引いた線は、毎フレーム同じ形を使い回せる。
    const line = new Path2D();
    for (const point of points) {
        const { x, y } = project(point);
        line.lineTo(x, y);
    }
    return { line, project };
}

// 選択ボタンを作る。コースは地図と距離を見比べられるようにする。
function makeChoices(field: 'mode' | 'course' | 'level', container: string, choose: (id: number) => void) {
    return options[field].map((name, id) => {
        const button = document.createElement('button');
        if (field === 'course') {
            const canvas = document.createElement('canvas');
            canvas.width = 160;
            canvas.height = 128;
            const ctx = canvas.getContext('2d')!;
            const path = makePath({ ...settings, course: id });
            const { line, project } = mapRoute(path.getSpacedPoints(180), canvas.width, canvas.height);
            ctx.strokeStyle = 'white';
            ctx.lineWidth = 8;
            ctx.stroke(line);

            // 地図のオレンジの点はスタート地点。
            const start = project(path.getPoint(0));
            ctx.beginPath();
            ctx.arc(start.x, start.y, 12, 0, Math.PI * 2);
            ctx.fillStyle = '#ff6026';
            ctx.fill();
            button.append(canvas);
        }
        button.append(name);
        if (field === 'course') button.append(document.createElement('small'));
        button.onclick = () => choose(id);
        document.querySelector(container)!.append(button);
        return button;
    });
}

// ボタンや選択欄を準備し、「次へ」を押したときの処理を返す。
export function setupMenu(apply: (rebuild: boolean) => void) {
    const touchButton = document.querySelector<HTMLButtonElement>('#touch-toggle')!;
    const accelButton = document.querySelector<HTMLButtonElement>('#auto-accel')!;

    // 同じ設定を使って、レース中の操作パネルとメニューの説明を切り替える。
    function showControls() {
        document.body.classList.toggle('touch-controls', touch);
        touchButton.setAttribute('aria-pressed', String(touch));
        touchButton.querySelector('b')!.textContent = touch ? 'ON' : 'OFF';

        // タッチ操作中は自動加速が固定なので、切り替えボタンの代わりに説明を出す。
        const autoAccel = usesAutoAccel();
        accelButton.hidden = touch;
        document.querySelector<HTMLElement>('#touch-hint')!.hidden = !touch;
        accelButton.setAttribute('aria-pressed', String(autoAccel));
        accelButton.querySelector('b')!.textContent = autoAccel ? 'ON' : 'OFF';
        document.querySelector<HTMLElement>('#manual-hint')!.hidden = autoAccel;
        document.querySelector<HTMLElement>('#auto-hint')!.hidden = !autoAccel;
    }

    // 操作方法を選び直したら、画面にもすぐに反映する。
    touchButton.onclick = () => {
        toggleTouch();
        showControls();
    };
    accelButton.onclick = () => {
        toggleAutoAccel();
        showControls();
    };
    showControls();

    const modes = makeChoices('mode', '#modes', (id) => choose('mode', id));
    const courses = makeChoices('course', '#courses', (id) => choose('course', id));
    const levels = makeChoices('level', '#levels', (id) => choose('level', id));

    refreshTrophies();
    setupDeletion(() => {
        // 鬼を選んだまま削除したら、次のレースは通常の初期設定「普通」に戻す。
        if (settings.level === 4) choose('level', 1);
    });

    // 各画面の選択欄に保存済みの値を反映する。戻るときは作り直さず、そのまま使う。
    document.querySelectorAll<HTMLSelectElement>('#quick select').forEach((select) => {
        const field = select.name as Setting;
        for (const name of options[field]) select.add(new Option(name));
        select.selectedIndex = settings[field];
        select.onchange = () => choose(field, select.selectedIndex);
    });

    // 選び直したら、背景の道路や自己ベストも新しい設定に合わせる。
    function choose(field: Setting, id: number) {
        // まだ選べない鬼を押したら、解放まであと何個かを表示する。
        if (field === 'level' && id === 4 && !oniUnlocked()) {
            document.querySelector<HTMLButtonElement>('#trophies')!.click();
            return;
        }
        if (settings[field] === id) return;
        settings[field] = id;
        try {
            localStorage.setItem('apexSettings', JSON.stringify({ ...settings, level: undefined }));
        } catch {
            // 保存できない場合も、今のレースには選んだ条件を使う。
        }
        apply(field !== 'level' && field !== 'opponents');
        highlight();
        showStep();
    }

    const scaleSelect = document.querySelector<HTMLSelectElement>('#quick select[name="scale"]')!;

    // 長さを変えたら、各コースの地図の下に新しい距離を表示する。
    function highlight() {
        // モードを戻せば、CPレースで最後に選んだ長さを再び選べる。
        scaleSelect.disabled = solo();
        scaleSelect.selectedIndex = courseScale();
        scaleSelect.options[1].text = solo() ? 'ロング固定' : options.scale[1];
        modes.forEach((button, i) => button.setAttribute('aria-pressed', String(i === settings.mode)));
        levels.forEach((button, i) => button.setAttribute('aria-pressed', String(i === settings.level)));
        courses.forEach((button, course) => {
            button.setAttribute('aria-pressed', String(settings.course === course));
            const meters = makePath({ ...settings, course }).getLength();
            button.querySelector('small')!.textContent = Math.round(meters).toLocaleString('ja-JP') + ' m';
        });
        document.querySelector('#mode-note')!.textContent = solo()
            ? 'ロング固定で3周の最速タイムを狙おう。CP・アイテム・障害物なし。道幅は選べます。'
            : 'CPと3周のレース。コースを選んだあとに、相手の強さやアイテムを決められます。';
    }

    const pages = ['#mode-step', '#course-step', '#race-step'];
    const titles = ['モード選択', 'コース選択', '対戦設定'];
    const back = document.querySelector<HTMLButtonElement>('#setup')!;
    let page = 0;

    // タイムアタックは相手がいないので、コース選択が最後の画面になる。
    function stepCount() {
        return solo() ? 2 : pages.length;
    }

    // 今のページだけを表示し、最後は「次へ」をスタート用のボタンに変える。
    function showStep() {
        const total = stepCount();
        pages.forEach((id, i) => document.querySelector<HTMLElement>(id)!.hidden = i !== page);
        document.querySelector('#step-title')!.textContent = (page + 1) + ' / ' + total + '　' + titles[page];
        document.querySelector<HTMLElement>('#summary')!.hidden = page === 0;
        back.hidden = page === 0;
        back.textContent = '‹　戻る';
        const startLabel = solo() ? '計測開始' : 'レース開始';
        document.querySelector('#start span')!.textContent = page + 1 === total ? startLabel : '次へ';
    }

    // レース中断後やゴール後の「設定を変更」は、最初の画面から選び直す。
    back.onclick = () => {
        if (document.querySelector<HTMLElement>('#quick')!.hidden) {
            page = 0;
            apply(false);
        } else {
            page--;
        }
        showStep();
    };

    highlight();
    showStep();

    // 最後の画面では false を返し、main.ts の開始ボタンに発進を任せる。
    return function nextStep() {
        if (page + 1 === stepCount()) return false;
        page++;
        showStep();
        return true;
    };
}
