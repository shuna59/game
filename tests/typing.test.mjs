// node --test tests/typing.test.mjs で、お題の抽選とキー入力の判定を確認する。
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { createServer } from 'vite';

const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const load = (name) => vite.ssrLoadModule('/games/typing/' + name + '.ts');
const { reading, remainingKeys } = await load('romaji');
const { stages } = await load('words');
const { createRound, checkKey } = await load('round');

test('全問の表示どおりに一文字ずつ打てる', () => {
    const words = stages.flat();
    assert.ok(words.length >= 3000);
    assert.equal(new Set(words.map((word) => word.kana)).size, words.length);
    for (const { kana, answer } of words) {
        assert.match(answer, /^[a-z-]+$/);
        for (let i = 0; i <= answer.length; i++) {
            assert.equal(remainingKeys(kana, answer.slice(0, i)), answer.slice(i), kana);
        }
    }
});

test('別の打ち方に切り替えても、次のキーから最後まで正解になる', () => {
    const examples = {
        ちしつ: ['chishitsu', 'tisitu', 'chisitu'],
        じしゃ: ['jisya', 'zisha', 'jishilya'],
        ふじさん: ['fujisann', 'huzisaxn'],
        まっちゃ: ['maccha', 'mattya', 'matcha', 'maxtuchilya', 'maltutya'],
        しんぶん: ['shinbunn', 'sinnbunn', 'sixnbuxn'],
        こんにちは: ['konnichiha', 'konnnitiha'],
        パーティー: ['pa-thi-', 'pa-texi-'],
        うんどう: ['undou', 'unndou'],
    };
    for (const [label, answers] of Object.entries(examples)) {
        const kana = reading(label);
        for (const answer of answers) {
            for (let i = 0; i <= answer.length; i++) {
                const typed = answer.slice(0, i);
                const rest = remainingKeys(kana, typed);
                assert.notEqual(rest, null, answer);
                assert.equal(rest === '', i === answer.length, answer);
                assert.equal(remainingKeys(kana, typed + rest), '', answer);
            }
        }
    }
    assert.equal(remainingKeys('んあ', 'na'), null);
    assert.equal(remainingKeys('しゃ', 'shia'), null);
});

test('ミスで表示は進まず、完成した時点の残り時間で次のお題が決まる', () => {
    const round = createRound();
    round.word = { label: 'ちしつ', kana: 'ちしつ', answer: 'chishitsu' };
    round.answer = round.word.answer;
    checkKey(round, 'T', 51000);
    assert.equal(round.answer, 'tishitsu');
    assert.equal(checkKey(round, 'x', 50000).correct, false);
    assert.equal(round.position, 1);
    assert.equal(round.miss, 1);
    for (const key of 'isitu') checkKey(round, key, 50000);
    assert.equal(round.correct, 6);
    assert.equal(round.combo, 5);
    assert.equal(round.score, 11);
    assert.ok(stages[1].includes(round.word));
    assert.equal(round.position, 0);
});

test('10秒ごとに長くなり、各段階を一周するまで同じお題が出ない', async () => {
    // 入力のテストで引いたお題が履歴に残らないように、抽選用に読み直す。
    const { drawWord } = await vite.ssrLoadModule('/games/typing/round.ts?fresh');
    let previous = 0;
    for (const [index, words] of stages.entries()) {
        assert.ok(words.every((word) => word.answer.length > previous));
        previous = Math.max(...words.map((word) => word.answer.length));
        const draws = words.map(() => drawWord(60000 - index * 10000));
        assert.equal(new Set(draws).size, words.length);
        assert.ok(draws.every((word) => words.includes(word)));
        assert.notEqual(drawWord(60000 - index * 10000), draws.at(-1));
    }
});
