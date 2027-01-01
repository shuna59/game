// タイトルとゴール画面の実績ボタンから、達成条件と現在の記録を表示する。
import { challengeCards, lifetimeCards, type RankCard } from './awardCards';
import { achievements, deleteAchievements, oniGoal, oniUnlocked } from './achievements';

const gallery = document.querySelector<HTMLDialogElement>('#gallery')!;
const open = document.querySelector<HTMLButtonElement>('#trophies')!;
const filter = gallery.querySelector('select')!;
const cards = gallery.querySelector('ul')!;
const note = gallery.querySelector<HTMLElement>('[role="status"]')!;
const confirmation = document.querySelector<HTMLDialogElement>('#confirm-delete')!;
const error = confirmation.querySelector<HTMLElement>('[role="alert"]')!;
let recent: ReturnType<typeof achievements> = [];

const info = document.querySelector<HTMLDialogElement>('#career-info')!;
info.querySelector('button')!.onclick = () => info.close();

// 段階のある枠を押すと、現在の記録と各段階の条件を開く。
function showProgress(card: RankCard) {
    const { title, current, rank, steps, next, fraction } = card;
    info.querySelector('h2')!.textContent = title;
    info.querySelector('p')!.textContent = current;
    info.querySelector('strong')!.textContent = next;
    info.querySelector('progress')!.value = fraction;

    // 済んだ目標にチェックを付け、次に狙う行を強調する。
    const list = info.querySelector('ol')!;
    list.replaceChildren();
    steps.forEach(({ color, name, target }, i) => {
        const row = document.createElement('li');
        row.dataset.rank = String(color);
        const amount = document.createElement('span');
        amount.textContent = target;
        row.append((i < rank ? '✓　' : '　　') + name, amount);
        if (i === rank) row.setAttribute('aria-current', 'step');
        list.append(row);
    });
    info.showModal();
    info.scrollTop = 0;
}

// 枠全体を達成した色に変え、右下には済んだ段階の数を表示する。
function showRankCard(item: RankCard) {
    const { title, rank, detail, steps } = item;
    const card = document.createElement('li');
    card.className = 'career';
    card.dataset.rank = String(steps[rank - 1]?.color ?? 0);
    const heading = document.createElement('strong');
    heading.textContent = (rank ? '★ ' : '☆ ') + title;
    const description = document.createElement('span');
    description.textContent = detail;

    // 色を見分けにくいときも、数字で段階が分かるようにする。
    const stage = document.createElement('small');
    stage.textContent = rank + ' / ' + steps.length;
    // 枠全体を押せるようにし、キーボードの決定キーでも同じ詳細を開く。
    const button = document.createElement('button');
    button.setAttribute('aria-label', title + 'の進捗を見る');
    button.setAttribute('aria-haspopup', 'dialog');
    button.onclick = () => showProgress(item);
    card.append(heading, description, stage, button);
    cards.append(card);
}

// 選んだ種類の実績を並べる。新しく解除したものはゴール後にまとめて確認できる。
function showCards() {
    const group = filter.value;
    cards.replaceChildren();
    for (const item of lifetimeCards(group, recent)) showRankCard(item);
    for (const a of challengeCards(group, recent)) {
        if ('steps' in a) {
            showRankCard(a);
            continue;
        }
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
    note.textContent = cards.querySelector('.career')
        ? '段階のある枠を押すと、現在の記録と次の目標を確認できます。'
        : 'CPレース・タイムアタックの完走時に、このブラウザに記録します。';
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
    const firstUnlock = unlocked && !oniUnlocked(count - recent.length);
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
