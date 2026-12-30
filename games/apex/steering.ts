// 左親指の横移動を -1（左いっぱい）から 1（右いっぱい）のハンドル操作に変える。
export let steering = 0;
const area = document.querySelector<HTMLElement>('#steering')!;
let finger: number | null = null;
let origin = 0;
let radius = 1;

// 触れた場所を直進の基準にする。右手がDRIFTを押しても左手の基準は変えない。
area.onpointerdown = (event) => {
    if (finger !== null) return;
    finger = event.pointerId;
    origin = event.clientX;
    radius = Math.max(32, area.clientWidth * 0.26);
    area.setPointerCapture(finger);
    area.classList.add('held');
};

// 最初の2pxの手ぶれは無視する。横に大きく動かすほど強く曲がる。
area.onpointermove = (event) => {
    if (event.pointerId !== finger) return;
    const dx = event.clientX - origin;
    const amount = Math.max(0, Math.abs(dx) - 2) / radius;
    steering = Math.sign(dx) * Math.min(1, amount);
    area.style.setProperty('--offset', steering * radius + 'px');
};

// 指を離したときや画面を切り替えたときは、ハンドルを中央に戻す。
export function centerSteering() {
    finger = null;
    steering = 0;
    area.classList.remove('held');
    area.style.removeProperty('--offset');
}
function endDrag(event: PointerEvent) {
    if (event.pointerId === finger) centerSteering();
}
area.onpointerup = endDrag;
area.onpointercancel = endDrag;
area.onlostpointercapture = endDrag;
window.addEventListener('blur', centerSteering);
window.addEventListener('resize', centerSteering);
