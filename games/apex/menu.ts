// レース設定を開き、変更後の道の形と距離を表示する。決定するまでは走行中の設定を変えない。
import { solo, fields, options, settings, touch, autoAccel, toggleAutoAccel, type Settings } from './settings';
import { makePath } from './track';
import { Vector3 } from 'three';

const dialog = document.querySelector('dialog')!;
const form = dialog.querySelector('form')!;
const preview = dialog.querySelector('canvas')!;
const labels = ['モード', 'コース', '長さ', '道幅', 'CPの台数', 'CPの強さ', '障害物', 'アイテム'];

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

// 設定を選び直したら、仮の値から見本の地図と一周の距離を描き直す。
function previewCourse(draft: Settings) {
    const path = makePath(draft);
    const { line, project } = mapRoute(path.getSpacedPoints(300), preview.width, preview.height);
    const ctx = preview.getContext('2d')!;
    ctx.clearRect(0, 0, preview.width, preview.height);
    ctx.lineWidth = 10 + draft.width * 4;
    ctx.strokeStyle = '#f9faff';
    ctx.stroke(line);

    // オレンジの点がスタート地点。道を長くしても同じ位置に見えるため、距離も数字で示す。
    const start = project(path.getPoint(0));
    ctx.beginPath();
    ctx.arc(start.x, start.y, 14, 0, Math.PI * 2);
    ctx.fillStyle = '#ff6026';
    ctx.fill();
    dialog.querySelector('output')!.textContent =
        '1周 ' + Math.round(path.getLength()).toLocaleString('ja-JP') + ' m';
}

// 最初の画面にコースを並べる。地図と距離を同時に見て選べるようにする。
function makeChoices(field: 'mode' | 'course' | 'level', container: string, choose: (id: number) => void) {
    return options[field].map((name, id) => {
        const button = document.createElement('button');
        if (field === 'course') {
            const canvas = document.createElement('canvas');
            canvas.width = 160;
            canvas.height = 128;
            const ctx = canvas.getContext('2d')!;
            const path = makePath({ ...settings, course: id });
            const { line } = mapRoute(path.getSpacedPoints(180), canvas.width, canvas.height);
            ctx.strokeStyle = 'white';
            ctx.lineWidth = 8;
            ctx.stroke(line);
            button.append(canvas);
        }
        button.append(name);
        if (field === 'course') button.append(document.createElement('small'));
        button.onclick = () => choose(id);
        document.querySelector(container)!.append(button);
        return button;
    });
}

// 詳細設定と最初の画面のどちらで選んでも、同じ設定を保存して選択中のボタンを光らせる。
export function setupMenu(apply: (rebuild: boolean) => void) {
    // スマホは常に自動加速。PCではボタンと画面下の操作説明を一緒に切り替える。
    const accelButton = document.querySelector<HTMLButtonElement>('#auto-accel')!;
    function showAccelMode() {
        accelButton.setAttribute('aria-pressed', String(autoAccel));
        accelButton.querySelector('b')!.textContent = autoAccel ? 'ON' : 'OFF';
        document.querySelector<HTMLElement>('#manual-hint')!.hidden = autoAccel;
        document.querySelector<HTMLElement>('#auto-hint')!.hidden = !autoAccel;
    }
    accelButton.hidden = touch;
    accelButton.onclick = () => {
        toggleAutoAccel();
        showAccelMode();
    };
    showAccelMode();

    const modes = makeChoices('mode', '#modes', (mode) => save({ ...settings, mode }));
    const courses = makeChoices('course', '#courses', (course) => save({ ...settings, course }));
    const levels = makeChoices('level', '#levels', (level) => save({ ...settings, level }));
    function highlight() {
        modes.forEach((button, i) => button.setAttribute('aria-pressed', String(i === settings.mode)));
        document.querySelector<HTMLElement>('#level-title')!.hidden = solo();
        document.querySelector<HTMLElement>('#levels')!.hidden = solo();
        document.querySelector<HTMLElement>('#trial-note')!.hidden = !solo();
        courses.forEach((button, course) => {
            button.setAttribute('aria-pressed', String(settings.course === course));
            const meters = makePath({ ...settings, course }).getLength();
            button.querySelector('small')!.textContent = Math.round(meters).toLocaleString('ja-JP') + ' m';
        });
        levels.forEach((button, i) => button.setAttribute('aria-pressed', String(settings.level === i)));
    }
    highlight();

    function save(next: Settings) {
        // 強さと台数だけの変更なら、重い道路の作り直しを省く。
        const rebuild = fields.some(
            (field) => field !== 'level' && field !== 'opponents' && settings[field] !== next[field],
        );
        Object.assign(settings, next);
        try {
            localStorage.setItem('apexSettings', JSON.stringify({ ...settings, level: undefined }));
        } catch {}
        highlight();
        apply(rebuild);
    }

    // キャンセルした変更は次にダイアログを開いたときに残さない。
    const draft = { ...settings };
    const controls = fields.map((field, i) => {
        const label = document.createElement('label');
        label.textContent = labels[i];
        const select = document.createElement('select');
        select.name = field;
        for (const name of options[field]) select.add(new Option(name));
        select.onchange = () => {
            draft[field] = select.selectedIndex;
            refreshDialog();
        };
        label.append(select);
        form.querySelector('.fields')!.append(label);
        return select;
    });

    // タイムアタックに関係しない項目は隠し、レースに戻したら前の選択を復元する。
    function refreshDialog() {
        controls.forEach((select, i) => {
            const racingOnly = ['level', 'opponents', 'items', 'obstacles'].includes(fields[i]);
            select.parentElement!.hidden = draft.mode === 1 && racingOnly;
        });
        form.querySelector<HTMLElement>('.legend')!.hidden = draft.mode === 1;
        previewCourse(draft);
    }

    document.querySelector<HTMLButtonElement>('#setup')!.onclick = () => {
        Object.assign(draft, settings);
        controls.forEach((select, i) => (select.selectedIndex = settings[fields[i]]));
        refreshDialog();
        dialog.showModal();
    };
    dialog.querySelector('button')!.onclick = () => dialog.close();

    // 決定したらメニューに戻る。レース途中での変更は新しいスタートから適用する。
    form.onsubmit = (e) => {
        e.preventDefault();
        dialog.close();
        save(draft);
    };
}
