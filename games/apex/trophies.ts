// タイトルとゴール画面の実績ボタンから、達成条件と現在の記録を表示する。
import { achievements, deleteAchievements, oniGoal, oniUnlocked } from './achievements';

const gallery = document.querySelector<HTMLDialogElement>('#gallery')!;
const open = document.querySelector<HTMLButtonElement>('#trophies')!;
const filter = gallery.querySelector('select')!;
const cards = gallery.querySelector('ul')!;
const note = gallery.querySelector<HTMLElement>('[role="status"]')!;
const confirmation = document.querySelector<HTMLDialogElement>('#confirm-delete')!;
const error = confirmation.querySelector<HTMLElement>('[role="alert"]')!;
let recent: ReturnType<typeof achievements> = [];

// 選んだ種類の実績を並べる。新しく解除したものはゴール後にまとめて確認できる。
function showCards() {
    const group = filter.value;
    cards.replaceChildren();
    for (const a of group === '今回の解除' ? recent : achievements()) {
        if (group === '未解除' && a.done) continue;
        if (group === '解除済み' && !a.done) continue;
        if (!['すべて', '未解除', '解除済み', '今回の解除', a.group].includes(group)) continue;

        const card = document.createElement('li');
        card.classList.toggle('earned', a.done);
        const title = document.createElement('strong');
        title.textContent = (a.done ? '★ ' : '☆ ') + a.title;
        const detail = document.createElement('span');
        detail.textContent = a.detail;
        const progress = document.createElement('small');
        progress.textContent = [a.done ? '解除済み' : a.group, a.progress].filter(Boolean).join('　');
        card.append(title, detail, progress);
        cards.append(card);
    }
    if (!cards.children.length) cards.textContent = group === '未解除' ? '全実績を解除しました！' : 'まずは3周完走しよう！';
    cards.scrollTop = 0;
}

// 実績数が変わったら、CP選択画面の鍵とタイトルの数字も一緒に更新する。
export function refreshTrophies(newAwards: typeof recent = []) {
    recent = newAwards;
    const all = achievements();
    const count = all.filter((a) => a.done).length;
    const unlocked = oniUnlocked(count);
    open.textContent = '★ 実績 ' + count + ' / ' + all.length;
    gallery.querySelector('h2')!.textContent = '実績　' + count + ' / ' + all.length;
    gallery.querySelector('progress')!.value = count / all.length;
    gallery.querySelector('b')!.textContent = unlocked
        ? '最上位CP「鬼」解放済み'
        : '実績' + oniGoal + '個で「鬼」解放　あと' + (oniGoal - count) + '個';
    const oni = document.querySelector<HTMLButtonElement>('#levels button:last-child')!;
    oni.textContent = unlocked ? '鬼' : '🔒鬼';
    oni.setAttribute('aria-disabled', String(!unlocked));

    // ゴール画面では今回の実績だけに絞って開く。メニューに戻ると全件に戻す。
    const message = document.querySelector<HTMLButtonElement>('#awards')!;
    message.hidden = !recent.length;
    const firstUnlock = unlocked && count - recent.length < oniGoal;
    message.textContent = firstUnlock ? '「鬼」解放！' : '★ ' + (recent[0]?.title ?? '');
    message.append('　実績 +' + recent.length + '  ›');
    message.onclick = () => open.click();
    // 一覧を開いたまま削除したときも「今回の解除」を消して全件に戻す。
    function updateFilters() {
        filter.replaceChildren();
        const groups = new Set(all.map((a) => a.group));
        if (recent.length) filter.add(new Option('今回の解除'));
        for (const name of ['すべて', '未解除', '解除済み', ...groups]) filter.add(new Option(name));
    }
    if (gallery.open) {
        updateFilters();
        showCards();
    }
    open.onclick = () => {
        updateFilters();
        note.textContent = 'CPレース・タイムアタックの完走時に、このブラウザに記録します。';
        gallery.showModal();
        showCards();
    };
}

// 最初のボタンでは確認画面を開くだけ。キャンセルやEscでは記録を変更しない。
export function setupDeletion(afterDelete: () => void) {
    document.querySelector<HTMLButtonElement>('#delete-awards')!.onclick = () => {
        error.hidden = true;
        confirmation.showModal();
    };
    document.querySelector<HTMLButtonElement>('#cancel-delete')!.onclick = () => confirmation.close();

    // 保存データを消せたときだけ、一覧と鬼の解放状態を初期化する。
    document.querySelector<HTMLButtonElement>('#accept-delete')!.onclick = () => {
        if (!deleteAchievements()) {
            error.hidden = false;
            return;
        }
        confirmation.close();
        afterDelete();
        refreshTrophies();
        note.textContent = '実績を削除しました。';
    };
}

filter.onchange = showCards;
gallery.querySelector('button')!.onclick = () => gallery.close();
