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
const { settings, options } = await load('settings');
const { recordFinish, achievements, oniUnlocked, oniGoal } = await load('achievements');
const kart = { wallHits: 0, oilSpins: 0, crashes: 0, barriers: 0, finish: 75, dash: false, driftBoosts: 0, panelBoosts: 0, turbos: 0, shields: 0, blocks: 0, hazards: 0 };
const done = (name) => achievements().some((a) => a.title === name && a.done);

test('モードと出現条件を守り、同じ実績を二度解除しない', () => {
    assert.deepEqual(options.level, ['弱い', '普通', '強い', 'ゲキムズ', '鬼']);
    Object.assign(settings, { mode: 1, level: 3 });
    recordFinish(kart, 1, 2700, 0);
    assert.equal(achievements().filter((a) => a.group === 'タイム' && a.done).length, 3);
    assert.equal(done('ゲキムズを制覇'), false);
    assert.equal(recordFinish(kart, 1, 2700, 75).length, 0);

    Object.assign(settings, { mode: 0, scale: 1, items: 0, obstacles: 0 });
    recordFinish(kart, 1, 3600, 0);
    assert.ok(done('ゲキムズを制覇'));
    assert.ok(!done('無傷のロングラン') && !done('腕一本で勝負'));
    Object.assign(settings, { items: 3, obstacles: 3 });
    recordFinish({ ...kart, dash: true, shields: 1, blocks: 1, hazards: 1 }, 1, 3600, 0);
    assert.ok(!done('無傷のロングラン') && !done('腕一本で勝負'));
    recordFinish(kart, 1, 3600, 0);
    assert.ok(done('無傷のロングラン') && done('腕一本で勝負'));
    assert.ok(done('10 km 走破'));

    // 新しいコースの完走で21個から22個に変わった瞬間だけ、鬼を解放する。
    assert.equal(achievements().filter((a) => a.done).length, oniGoal - 1);
    assert.equal(oniUnlocked(), false);
    settings.course = 1;
    recordFinish(kart, 5, 3600, 0);
    assert.equal(achievements().filter((a) => a.done).length, oniGoal);
    assert.ok(oniUnlocked());
});

test('珍プレーは1レースごとに判定し、シールドで防いだ分を除く', () => {
    assert.equal(achievements().length, 150);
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
    assert.ok(done('全部入りでお願いします') && done('当たり年') && done('板金屋の常連'));
    assert.ok(!done('波乱の逆転劇') && !done('回っても先頭'));
    recordFinish(trouble, 1, 3600, 0);
    assert.ok(done('波乱の逆転劇') && done('回っても先頭') && done('七転び八起き'));
});

test('ロングと耐久のタイムは分け、3周の通過時刻からラップ差を出す', () => {
    Object.assign(settings, { mode: 1, course: 0, scale: 1 });
    recordFinish({ ...kart, finish: 125 }, 1, 3600, 130, [42, 83.7, 125]);
    assert.ok(done('大幅短縮') && done('メトロノーム') && done('尻上がり'));
    assert.ok(done('サンセット・コーブ・ロング') && !done('サンセット・コーブ・耐久'));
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
