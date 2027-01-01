// node --test tests/apex-achievements.test.mjs で完走時の実績と鬼の解放を確認する。
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { createServer } from 'vite';

globalThis.matchMedia = () => ({ matches: false });
const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const load = (name) => vite.ssrLoadModule('/games/apex/' + name + '.ts');
const { settings, options, bestKey, courseScale } = await load('settings');
const { recordFinish, achievements, oniUnlocked, oniGoal, deleteAchievements } = await load('achievements');
const kart = { wallHits: 0, oilSpins: 0, crashes: 0, barriers: 0, finish: 75, dash: false, driftBoosts: 0, panelBoosts: 0, turbos: 0, shields: 0, blocks: 0, hazards: 0 };
const done = (name) => achievements().some((a) => a.title === name && a.done);

test('モードと出現条件を守り、同じ実績を二度解除しない', () => {
    assert.deepEqual(options.level, ['弱い', '普通', '強い', 'ゲキムズ', '鬼']);
    Object.assign(settings, { mode: 1, level: 3 });
    recordFinish({ ...kart, finish: 115 }, 1, 3660, 0);
    assert.equal(achievements().filter((a) => a.group === 'タイム' && a.done).length, 1);
    assert.equal(done('ゲキムズを制覇'), false);
    assert.equal(recordFinish({ ...kart, finish: 115 }, 1, 3660, 115).length, 0);

    Object.assign(settings, { mode: 0, scale: 1, items: 0, obstacles: 0 });
    recordFinish(kart, 1, 3600, 0);
    assert.ok(done('ゲキムズを制覇'));
    assert.ok(!done('無傷のロングラン') && !done('腕一本で勝負'));
    Object.assign(settings, { items: 3, obstacles: 3 });
    recordFinish({ ...kart, dash: true, shields: 1, blocks: 1, hazards: 1 }, 1, 3600, 0);
    assert.ok(!done('無傷のロングラン') && !done('腕一本で勝負'));
    recordFinish(kart, 1, 3600, 0);
    assert.ok(done('無傷のロングラン') && done('腕一本で勝負'));
    assert.ok(done('果てなき道'));
    assert.equal(oniUnlocked(), false);
});

test('鬼は実績100個で解放し、一度に100個を超えても選べる', () => {
    assert.equal(oniGoal, 100);
    assert.equal(oniUnlocked(99), false);
    assert.equal(oniUnlocked(100), true);
    assert.equal(oniUnlocked(101), true);
});

test('珍プレーは1レースごとに判定し、シールドで防いだ分を除く', () => {
    assert.equal(achievements().length, 221);
    Object.assign(settings, { mode: 0, course: 0, opponents: 1, level: 1, obstacles: 3 });
    const bumps = { ...kart, wallHits: 4, hazards: 5, blocks: 1, shields: 1, barriers: 4 };
    for (let i = 0; i < 2; i++) recordFinish(bumps, 7, 3600, 0);
    assert.ok(!done('壁とハイタッチ') && !done('障害物スタンプラリー'));
    recordFinish({ ...kart, wallHits: 7 }, 6, 3600, 0);
    recordFinish({ ...kart, wallHits: 8 }, 7, 3600, 0);
    assert.ok(done('壁とハイタッチ') && !done('ラッキーセブン？'));
    recordFinish({ ...kart, wallHits: 7 }, 7, 3600, 0);
    assert.ok(done('ラッキーセブン？'));

    // 同じ接触回数でも優勝が必要な実績は2位では取れない。
    const trouble = { ...kart, wallHits: 20, hazards: 12, oilSpins: 3, crashes: 4, barriers: 5 };
    recordFinish(trouble, 2, 3600, 0);
    assert.ok(done('全部入りでお願いします') && done('障害物スタンプラリー') && done('氷上のダンサー'));
    assert.ok(!done('波乱の逆転劇') && !done('回っても先頭'));
    recordFinish(trouble, 1, 3600, 0);
    assert.ok(done('波乱の逆転劇') && done('回っても先頭'));
});

test('ロングのタイム目標は境界を含み、3周の通過時刻からラップ差を出す', async () => {
    const { recordFinish, achievements } = await vite.ssrLoadModule('/games/apex/achievements.ts?medals');
    const done = (name) => achievements().some((a) => a.title === name && a.done);
    Object.assign(settings, { mode: 1, course: 0, scale: 1 });
    recordFinish({ ...kart, finish: 125 }, 1, 3600, 130, [42, 83.7, 125]);
    assert.ok(done('昨日の自分を越えて') && done('メトロノーム') && done('尻上がり'));
    assert.ok(done('サンセット・コーブの挑戦者') && !done('サンセット・コーブの達人'));
    recordFinish({ ...kart, finish: 94.01 }, 1, 3600, 125);
    assert.ok(!done('サンセット・コーブの達人'));
    recordFinish({ ...kart, finish: 94 }, 1, 3600, 94.01);
    assert.ok(done('サンセット・コーブの達人'));
});

test('壁をこすり続けても1回。離れて当たり直したら2回、次のレースは0回', async () => {
    globalThis.window = { addEventListener() {} };
    globalThis.document = { querySelector: () => ({}) };
    const race = await load('race');
    const track = await load('track');
    Object.assign(settings, { mode: 1, course: 0, scale: 0 });
    track.rebuildTrack();
    race.reset();
    const k = race.player;
    function moveTo(x) {
        k.x = x;
        race.step(1 / 120, 1);
    }
    for (let i = 0; i < 10; i++) moveTo(track.halfWidth);
    assert.equal(k.wallHits, 1);
    moveTo(0);
    moveTo(track.halfWidth);
    assert.equal(k.wallHits, 2);
    race.reset();
    assert.equal(k.wallHits, 0);
});

test('シールドが効いたオイルはスピンに含めず、同じ障害物への接触は1回だけ数える', async () => {
    globalThis.window = { addEventListener() {} };
    globalThis.document = { querySelector: () => ({}) };
    const race = await load('race');
    const track = await load('track');
    Object.assign(settings, { mode: 0, obstacles: 2, items: 0 });
    track.rebuildTrack();
    race.reset();
    const k = race.player;
    const [first, second] = track.gates;
    Object.assign(k, { s: first.s, x: first.x, shield: 1 });
    race.step(1 / 120, 1);
    race.step(1 / 120, 2);
    assert.equal(k.blocks, 1);
    assert.equal(k.hazards, 1);
    assert.equal(k.oilSpins, 0);
    Object.assign(k, { s: second.s, x: second.x });
    race.step(1 / 120, 3);
    assert.equal(k.oilSpins, 1);
    assert.equal(k.hazards, 2);
});

test('実績だけを削除し、失敗したときは画面の進捗を残す', () => {
    const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const data = new Map([['apexTrial.0.0.1', '80'], ['apexTouch', 'on']]);
    const storage = {
        setItem: (key, value) => data.set(key, value),
        removeItem: () => { throw new Error('保存領域が使用できません'); },
    };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    try {
        recordFinish(kart, 1, 2700, 0);
        assert.ok(data.has('apexAchievements.v1'));
        assert.equal(deleteAchievements(), false);
        assert.ok(done('最初のチェッカー'));

        storage.removeItem = (key) => data.delete(key);
        assert.equal(deleteAchievements(), true);
        assert.ok(achievements().every((a) => !a.done));
        assert.equal(oniUnlocked(), false);
        assert.deepEqual([...data], [['apexTrial.0.0.1', '80'], ['apexTouch', 'on']]);
    } finally {
        if (before) Object.defineProperty(globalThis, 'localStorage', before);
        else delete globalThis.localStorage;
    }
});

test('走行中は新しい達成だけを知らせ、完走後は同じ条件で再通知しない', async () => {
    const awards = await vite.ssrLoadModule('/games/apex/achievements.ts?notification');
    Object.assign(settings, { mode: 0, course: 0, level: 1, scale: 0 });
    const check = awards.watchAchievements();
    const car = { ...kart, s: 0, hitCount: 0 };
    assert.equal(check(car), false);
    car.dash = true;
    assert.equal(check(car), true);
    assert.equal(check(car), false);
    car.wallHits = 4;
    assert.equal(check(car), false);
    car.wallHits = 5;
    car.driftBoosts = 1;
    assert.equal(check(car), true);
    assert.equal(check(car), false);
    assert.ok(awards.achievements().every((a) => !a.done));

    // 前のレースまでの累計が9,000 mなら、次の1,000 mで距離の合図を出す。
    const earned = awards.recordFinish(car, 4, 9000, 0);
    assert.ok(earned.some((a) => a.title === '壁とハイタッチ'));
    const next = awards.watchAchievements();
    car.s = 999;
    assert.equal(next(car), false);
    car.s = 1000;
    assert.equal(next(car), true);
    assert.equal(next(car), false);
});

test('全6コースでタイムアタックはロング固定、CPは選択した長さに戻る', async () => {
    const { makePath } = await load('track');
    for (const course of options.course.keys()) {
        const base = makePath({ ...settings, course, mode: 0, scale: 0 }).getLength();
        for (const scale of [0, 1, 2]) {
            Object.assign(settings, { mode: 1, course, scale, width: 2 });
            assert.equal(courseScale(), 1);
            assert.equal(bestKey(), 'apexTrial.' + course + '.1.2');
            assert.ok(Math.abs(makePath(settings).getLength() / base - 1.35) < 0.0001);
            settings.mode = 0;
            assert.equal(courseScale(), scale);
            assert.ok(Math.abs(makePath(settings).getLength() / base - [1, 1.35, 1.65][scale]) < 0.0001);
        }
    }
});

test('旧条件は通常枠だけに引き継ぎ、標準の自己記録をロングに混ぜない', async () => {
    const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const data = { time0: 70, 'time0-1': 125, 'time0-2': 120, time1: 100 };
    const storage = {
        getItem: () => JSON.stringify(data),
        setItem: (_, text) => Object.assign(data, JSON.parse(text)),
    };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    try {
        const old = await vite.ssrLoadModule('/games/apex/achievements.ts?legacy');
        const medals = old.achievements().filter((a) => a.group === 'タイム' && a.done);
        assert.equal(medals.length, 2);
        assert.ok(medals.some((a) => a.progress === '最速 125.00 秒'));
        assert.ok(medals.every((a) => !a.progress.includes('70.00')));
        Object.assign(settings, { mode: 1, course: 1, scale: 2 });
        old.recordFinish({ ...kart, finish: 180 }, 1, 5500, 0);
        const next = await vite.ssrLoadModule('/games/apex/achievements.ts?reload');
        assert.equal(next.achievements().filter((a) => a.title.startsWith('スカイ・ストレートの') && a.group === 'タイム' && a.done).length, 1);
        assert.equal(data['time1-1'], 180);
        assert.equal(data.endurance, undefined);
        assert.equal(data.long, 1);
    } finally {
        if (before) Object.defineProperty(globalThis, 'localStorage', before);
        else delete globalThis.localStorage;
    }
});

test('6コースの達人はロングの目標ちょうどで解除し、0.01秒超過やCPレースは対象外', async () => {
    const awards = await vite.ssrLoadModule('/games/apex/achievements.ts?masters');
    const targets = [94, 130, 141, 98, 133, 188];
    const all = awards.achievements();
    assert.equal(all.length, 221);
    assert.equal(all.filter((a) => a.group === 'タイム').length, 24);
    assert.equal(all.filter((a) => a.group === '珍プレー').length, 22);
    assert.equal(all.filter((a) => a.group === '難関').length, 12);

    for (const [course, seconds] of targets.entries()) {
        const title = options.course[course] + 'の達人';
        const master = () => awards.achievements().find((a) => a.title === title);
        Object.assign(settings, { mode: 0, course, scale: 1 });
        awards.recordFinish({ ...kart, finish: seconds }, 1, 4000, 0);
        assert.equal(master().done, false);
        settings.mode = 1;
        awards.recordFinish({ ...kart, finish: seconds + 0.01 }, 1, 4000, 0);
        assert.equal(master().done, false);
        const earned = awards.recordFinish({ ...kart, finish: seconds }, 1, 4000, seconds + 0.01);
        assert.ok(earned.some((a) => a.title === title));
        assert.equal(master().done, true);
    }
});

test('通算13枚にまとめても221個の実績と各段階の解除数を保つ', async () => {
    const awards = await vite.ssrLoadModule('/games/apex/achievements.ts?career');
    const cards = () => awards.careerCards();
    assert.equal(cards().length, 13);
    assert.equal(awards.achievements().length, 221);
    assert.equal(awards.achievements().filter((a) => a.group === '通算').length, 63);
    assert.ok(cards().every((card) => card.rank === 0));
    Object.assign(settings, { mode: 1, course: 0 });
    const drift = () => cards().find((card) => card.key === 'drifts');

    // 初達成で名前が現れ、2段階目に進んでも変わらない。
    assert.equal(drift().title, '通算ドリフト加速');
    const finish = (driftBoosts) => awards.recordFinish({ ...kart, driftBoosts }, 1, 3660, 0);
    finish(1);
    assert.equal(drift().rank, 1);
    assert.equal(drift().title, '横滑り名人');
    assert.match(cards()[0].detail, /3.66 \/ 10 km/);
    assert.ok(finish(9).some((a) => a.key === 'drifts'));
    assert.equal(drift().rank, 2);
    assert.equal(drift().title, '横滑り名人');
    finish(290);
    assert.equal(drift().rank, 3);
    assert.equal(drift().left, '600回');
    finish(600);
    assert.equal(drift().rank, 4);
    assert.equal(drift().left, '2,100回');
    finish(2099);
    assert.equal(drift().left, '1回');
    finish(1);
    assert.equal(drift().rank, 5);
    assert.equal(drift().fraction, 1);
    assert.equal(drift().title, '横滑り名人');
    assert.equal(awards.achievements().filter((a) => a.key === 'drifts' && a.done).length, 5);
});

test('通算の複数の段階を同時に達成しても、同じカードの進捗を更新する', async () => {
    const awards = await vite.ssrLoadModule('/games/apex/achievements.ts?severalGoals');
    Object.assign(settings, { mode: 1, course: 0 });
    const earned = awards.recordFinish({ ...kart, driftBoosts: 301 }, 1, 3660, 0);
    assert.equal(earned.filter((a) => a.key === 'drifts').length, 3);
    const driftCards = awards.careerCards().filter((card) => card.key === 'drifts');
    assert.equal(driftCards.length, 1);
    assert.equal(driftCards[0].rank, 3);
});

test('虹の目標は従来の8項目で以前の10倍になり、距離の直前でも残り0にならない', async () => {
    const awards = await vite.ssrLoadModule('/games/apex/achievements.ts?rainbow');
    // 金までに旧目標の3倍、そこからさらに7倍で虹に届く。
    const gold = awards.careerCards().filter(card => card.key !== "careerHits").slice(0, 8).map((card) => card.targets[3]);
    assert.deepEqual(gold, ['3,000 km', '900 回', '300 回', '150 勝', '30 回', '90 回', '30 個', '30 回']);
    const goals = awards.careerCards().filter(card => card.key !== "careerHits").slice(0, 8).map((card) => card.targets.at(-1));
    assert.deepEqual(goals, ['10,000 km', '3,000 回', '1,000 回', '500 勝', '100 回', '300 回', '100 個', '100 回']);
    Object.assign(settings, { mode: 1, course: 0 });
    awards.recordFinish(kart, 1, 9999.9, 0);
    assert.equal(awards.careerCards()[0].left, '1 m');
    awards.recordFinish(kart, 1, 3000.1, 0);
    assert.equal(awards.careerCards()[0].left, '37 km');
});

test('回避の通算は出現設定、接触、普通以上の優勝をそれぞれ判定する', async () => {
    const awards = await vite.ssrLoadModule('/games/apex/achievements.ts?avoidance');
    const finish = (rank, changes = {}) => awards.recordFinish({ ...kart, ...changes }, rank, 3600, 0);
    const ranks = () => awards.careerCards().slice(9).map(card => card.rank);
    const done = key => awards.achievements().some(a => a.key === key && a.done);
    Object.assign(settings, { mode: 1, course: 2, level: 1, items: 3, obstacles: 3 });
    finish(1);
    Object.assign(settings, { mode: 0, items: 0, obstacles: 0 });
    finish(1);
    Object.assign(settings, { items: 3, obstacles: 3 });
    finish(1, { shields: 1, blocks: 1, hazards: 1 });
    finish(1, { turbos: 1, hazards: 1 });
    assert.deepEqual(ranks(), [0, 0, 0, 0]);
    assert.ok(!done('dodge2'));

    // 2位と弱いCPへの勝利は完走回数だけを増やす。壁やパネルは対象外。
    finish(2, { wallHits: 1, panelBoosts: 2 });
    assert.ok(done('dodge2') && !done('dodge1'));
    settings.level = 0;
    finish(1);
    assert.deepEqual(ranks(), [1, 1, 0, 0]);
    settings.level = 1;
    finish(1);
    assert.deepEqual(ranks(), [1, 1, 1, 1]);
    assert.ok(done('doubleWin'));
    finish(1, { hazards: 1 });
    finish(1, { hazards: 1 });
    assert.deepEqual(ranks(), [1, 2, 1, 2]);
    finish(1, { turbos: 1 });
    finish(1, { shields: 1 });
    assert.deepEqual(ranks(), [2, 2, 2, 2]);
});

test('復活した珍プレーと難関は1レースの順位や接触数で決まる', async () => {
    const awards = await vite.ssrLoadModule('/games/apex/achievements.ts?oddities');
    const finish = (rank, changes) => awards.recordFinish({ ...kart, ...changes }, rank, 3600, 0);
    const done = key => awards.achievements().some(a => a.key === key && a.done);
    Object.assign(settings, { mode: 0, level: 1, scale: 2, width: 0, items: 3, obstacles: 3, opponents: 0 });
    finish(5, { dash: true });
    assert.ok(!done('late'));
    finish(6, { dash: true, wallHits: 3, hazards: 3, oilSpins: 1, crashes: 1, barriers: 1 });
    assert.ok(done('late') && done('oneEach') && done('mirror'));
    finish(3, { hazards: 3, oilSpins: 3 });
    assert.ok(done('triple'));
    finish(1, { hazards: 7, shields: 1, blocks: 1 });
    assert.ok(!done('hitWin'));
    finish(1, { hazards: 12, oilSpins: 7, crashes: 5, wallHits: 20 });
    assert.ok(done('hitWin') && done('dentWin'));
    for (const title of ['板金屋の常連', '当たり年', '回転寿司']) {
        assert.ok(awards.achievements().some(a => a.title === title && a.done));
    }
    settings.level = 2;
    finish(1, { driftBoosts: 15 });
    assert.ok(done('narrowDrift') && done('enduranceClean') && !done('oniBare'));
    Object.assign(settings, { level: 4, opponents: 2 });
    finish(1, {});
    assert.ok(done('oniBare'));
});

test('対向車は1レースの最多記録、通算の衝突はシールドと壁を除いて完走後だけ加算', async () => {
    const awards = await vite.ssrLoadModule('/games/apex/achievements.ts?totalHits');
    const total = () => awards.careerCards()[2];
    const cars = () => awards.achievements().filter(a => a.key === 'cars' && a.done).length;
    Object.assign(settings, { mode: 0, items: 3, obstacles: 3 });
    const drive = crashes => awards.recordFinish({
        ...kart, crashes, hazards: crashes + 1, blocks: 1, wallHits: 10, shields: 1,
    }, 4, 3600, 0);
    drive(1);
    drive(2);
    assert.equal(cars(), 1);
    assert.equal(total().left, '2回');
    assert.equal(total().rank, 0);
    drive(3);
    assert.equal(cars(), 2);
    assert.equal(total().rank, 1);
    assert.equal(total().left, '19回');
    drive(5);
    assert.equal(cars(), 3);
    assert.equal(total().rank, 1);
    assert.equal(total().left, '14回');
    assert.deepEqual(total().targets, ['5 回', '25 回', '100 回', '300 回', '1,000 回']);
    settings.mode = 1;
    drive(5);
    assert.equal(total().left, '14回');
});

test('完走から伝説までを1枚にまとめ、一度に複数の段階を解除しても重複表示しない', async () => {
    const { challengeCards } = await load('awardCards');
    const times = () => challengeCards('タイム', []);
    Object.assign(settings, { mode: 0, course: 5 });
    assert.equal(times().length, 6);
    recordFinish(kart, 2, 3600, 0);
    const first = times()[5];
    assert.equal(first.rank, 1);
    assert.deepEqual(first.steps.map(s => s.color), [1, 2, 3, 4, 5]);
    assert.match(first.detail, /挑戦者.*223 秒/);
    settings.mode = 1;
    const recent = recordFinish({ ...kart, finish: 188 }, 1, 3600, 0);
    const gold = times()[5];
    assert.equal(gold.rank, 4);
    assert.match(gold.title, /の達人$/);
    assert.match(gold.detail, /伝説.*178 秒/);
    assert.equal(challengeCards('今回の解除', recent).filter(c => c.title === gold.title).length, 1);
    recordFinish({ ...kart, finish: 178 }, 1, 3600, 188);
    const rainbow = times()[5];
    assert.equal(rainbow.rank, 5);
    assert.match(rainbow.title, /の伝説$/);
    assert.ok(!challengeCards('未解除', []).some(c => c.title === rainbow.title));
});

test('全6コースで各称号の目標ちょうどなら解除、0.01秒超過なら未解除', async () => {
    const awards = await vite.ssrLoadModule('/games/apex/achievements.ts?tiers');
    const times = [129, 165, 176, 133, 168, 223];
    for (const [course, base] of times.entries()) {
        Object.assign(settings, { mode: 1, course });
        for (const [tier, delta] of Object.entries({ 挑戦者: 0, 常連: 15, 達人: 35, 伝説: 45 })) {
            const earned = () => awards.achievements().find(a => a.title === options.course[course] + 'の' + tier).done;
            awards.recordFinish({ ...kart, finish: base - delta + 0.01 }, 1, 3600, 0);
            assert.equal(earned(), false);
            awards.recordFinish({ ...kart, finish: base - delta }, 1, 3600, 0);
            assert.equal(earned(), true);
        }
    }
});

test('保存済みの衝突数を新しい基準で読み直し、各段階の境界で昇格する', async () => {
    const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    try {
        const goals = [5, 25, 100, 300, 1000];
        for (const [i, goal] of goals.entries()) {
            for (const count of [goal - 1, goal]) {
                const storage = { getItem: () => JSON.stringify({ careerHits: count }) };
                Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
                const awards = await vite.ssrLoadModule('/games/apex/achievements.ts?hits=' + count);
                const card = awards.careerCards().find(item => item.key === 'careerHits');
                assert.equal(card.rank, count === goal ? i + 1 : i);
                if (count < goal) assert.equal(card.left, '1回');
            }
        }
    } finally {
        if (before) Object.defineProperty(globalThis, 'localStorage', before);
        else delete globalThis.localStorage;
    }
});

test('アイテム未取得だけは25回で虹、無接触は従来どおり50回で虹', async () => {
    const awards = await vite.ssrLoadModule('/games/apex/achievements.ts?avoidanceRanks');
    Object.assign(settings, { mode: 0, level: 1, obstacles: 3, items: 3 });
    const keys = ['cleanRuns', 'skipRuns', 'cleanWins', 'skipWins'];
    const cards = () => awards.careerCards().filter(card => keys.includes(card.key));

    // 4条件を同時に満たし、各ランクの直前と達成時の表示を確かめる。
    for (let count = 1; count <= 50; count++) {
        awards.recordFinish(kart, 1, 3600, 0);
        for (const card of cards()) {
            const goals = {
                cleanRuns: [1, 5, 12, 25, 50], skipRuns: [1, 5, 12, 25],
                cleanWins: [1, 3, 8, 20, 50], skipWins: [1, 3, 8, 25],
            }[card.key];
            assert.equal(card.rank, goals.filter(goal => goal <= count).length);
            if (count === goals.at(-1) - 1) assert.equal(card.left, '1回');
        }
    }
    assert.deepEqual(cards().map(card => card.rank), [5, 4, 5, 4]);
});

test('王者はコース別のCP優勝だけを数え、5勝目に一度だけプラチナになる', async () => {
    const awards = await vite.ssrLoadModule('/games/apex/achievements.ts?champion');
    const finish = (course, rank, mode = 0) => {
        Object.assign(settings, { course, mode, level: 1 });
        return awards.recordFinish(kart, rank, 3600, 0);
    };
    for (const i of options.course.keys()) {
        const wins = () => awards.achievements().filter(a => a.key === 'win' + i);
        finish(i, 1, 1);
        assert.equal(wins()[0].value, 0);
        finish(i, 1);
        assert.deepEqual(wins().map(a => a.done), [true, false]);
        finish(i, 2);
        for (let n = 0; n < 3; n++) finish(i, 1);
        assert.equal(wins()[1].progress, '4 / 5');
        const platinum = a => a.key === 'win' + i && a.goal === 5;
        assert.ok(finish(i, 1).some(platinum));
        assert.ok(!finish(i, 1).some(platinum));
    }
});

test('王者カードは完走で銀、初優勝で金、5勝で虹。季節やCPの強さは順不同で集められる', async () => {
    const { challengeCards } = await load('awardCards');
    const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { removeItem() {} } });
    try {
        deleteAchievements();
        const { climate } = await load('climate');
        const champion = () => challengeCards('コース', []).find(c => c.title === options.course[0] + 'の王者');
        Object.assign(settings, { mode: 0, course: 0, level: 2 });
        climate.season.value = 3;
        recordFinish(kart, 2, 3600, 0);
        assert.equal(champion().rank, 1);
        assert.deepEqual(champion().steps.map(s => s.color), [3, 4, 5]);
        recordFinish(kart, 1, 3600, 0);
        assert.equal(champion().rank, 2);
        assert.match(champion().next, /あと 4 勝/);
        const season = () => challengeCards('四季', []).find(c => c.title === '季節別に優勝');
        assert.equal(season().rank, 1);
        assert.match(season().steps[0].target, /冬/);
        assert.match(challengeCards('対戦', []).find(c => c.title === 'CPの強さ別に優勝').steps[0].target, /強い/);
        climate.season.value = 0;
        for (let i = 0; i < 4; i++) recordFinish(kart, 1, 3600, 0);
        assert.equal(season().rank, 2);
        assert.equal(champion().rank, 3);
        assert.equal(champion().fraction, 1);
    } finally {
        if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
        else delete globalThis.localStorage;
    }
});

test('段階のある実績を上に集め、単独の珍プレーと難関を最後に並べる', async () => {
    const { challengeCards } = await load('awardCards');
    const all = challengeCards('すべて', []);
    const section = card => {
        if ('steps' in card) return 0;
        return ['珍プレー', '難関'].includes(card.group) ? 2 : 1;
    };
    assert.deepEqual([...new Set(all.map(section))], [0, 1, 2]);
    for (const group of ['すべて', '未解除', '解除済み', '珍プレー', '難関']) {
        const order = challengeCards(group, []).map(section);
        assert.deepEqual(order, [...order].sort());
    }
});

test('未取得の2枚だけが銅・銀・金・虹で、ほかの通算は普通から始まる', async () => {
    const { lifetimeCards } = await load('awardCards');
    const cards = lifetimeCards('通算', []);
    assert.equal(cards.filter(card => card.steps.length === 4).length, 2);
    for (const card of cards) {
        const skipped = card.current.includes('未取得');
        assert.deepEqual(card.steps.map(s => s.color), skipped ? [2, 3, 4, 5] : [1, 2, 3, 4, 5]);
        assert.equal(card.steps[0].name, skipped ? '銅' : '普通');
    }
});

test('旧条件でちょうど100個なら鬼を引き継ぎ、新条件の99個では解放しない', async () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    // 通算11枚の55段階と単独の40個、旧未取得完走5段階で合計100個。
    const data = { skipRuns: 50 };
    for (const a of achievements().filter(a => a.group === '通算')) {
        if (!a.key.startsWith('skip')) data[a.key] = a.goal;
    }
    const singles = achievements().filter(a => a.group !== '通算' && a.goal === 1 && !/^(course|win|end)\d/.test(a.key));
    for (const a of singles.slice(0, 40)) data[a.key] = 1;
    const storage = { getItem: () => JSON.stringify(data), removeItem() {} };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    try {
        const old = await vite.ssrLoadModule('/games/apex/achievements.ts?oldItems');
        assert.equal(old.achievements().filter(a => a.done).length, 99);
        assert.ok(old.oniUnlocked());
        old.deleteAchievements();
        assert.ok(!old.oniUnlocked());
        data.itemRanks = 4;
        const fresh = await vite.ssrLoadModule('/games/apex/achievements.ts?newItems');
        assert.ok(!fresh.oniUnlocked());
    } finally {
        if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
        else delete globalThis.localStorage;
    }
});
