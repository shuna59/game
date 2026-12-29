// レース設定を開き、変更後の道の形と距離を表示する。決定するまでは走行中の設定を変えない。
import { fields, options, settings, type Settings } from './settings';
import { makePath } from './track';
import { Vector3 } from 'three';

const dialog = document.querySelector('dialog')!;
const form = dialog.querySelector('form')!;
const preview = dialog.querySelector('canvas')!;
const labels = ['コース', '長さ', '道幅', 'CPの台数', 'CPの強さ', '障害物', 'アイテム'];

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

// ダイアログを開くたびに選択中の設定をコピーする。キャンセルした変更は次回に残さない。
export function setupMenu(apply: () => void) {
    const draft = { ...settings };
    const controls = fields.map((field, i) => {
        const label = document.createElement('label');
        label.textContent = labels[i];
        const select = document.createElement('select');
        select.name = field;
        for (const name of options[field]) select.add(new Option(name));
        select.onchange = () => {
            draft[field] = select.selectedIndex;
            previewCourse(draft);
        };
        label.append(select);
        form.querySelector('.fields')!.append(label);
        return select;
    });

    document.querySelector<HTMLButtonElement>('#setup')!.onclick = () => {
        Object.assign(draft, settings);
        controls.forEach((select, i) => (select.selectedIndex = settings[fields[i]]));
        previewCourse(draft);
        dialog.showModal();
    };
    dialog.querySelector('button')!.onclick = () => dialog.close();

    // 決定したらメニューに戻る。レース途中での変更は新しいスタートから適用する。
    form.onsubmit = (e) => {
        e.preventDefault();
        dialog.close();
        Object.assign(settings, draft);
        try {
            localStorage.setItem('apexSettings', JSON.stringify(settings));
        } catch {}
        apply();
    };
}
