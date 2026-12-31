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
const kart = { finish: 75, dash: false, driftBoosts: 0, panelBoosts: 0, turbos: 0, shields: 0, blocks: 0, hazards: 0 };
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

    // 毎回違うコースを完走して実績を1個ずつ増やす。
    assert.equal(oniUnlocked(), false);
    for (let course = 1; course <= 4; course++) {
        settings.course = course;
        recordFinish(kart, 5, 3600, 0);
        const count = achievements().filter((a) => a.done).length;
        assert.equal(oniUnlocked(), count >= oniGoal);
    }
    assert.equal(achievements().filter((a) => a.done).length, 22);
    assert.ok(oniUnlocked());
});
