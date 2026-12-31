// ゲームの進行と盤面の表示を担当する。ブロックが着地した後の処理は handlePieceLocked から読める。
import { SFX } from './audio';
import { BoardEffects } from './board-effects';

type Matrix = number[][];
type Position = { x: number; y: number };
type PieceType = 'I' | 'J' | 'L' | 'O' | 'S' | 'T' | 'Z';
type PieceData = { type: PieceType; gemIndex: number };
type Placement = { matrix: Matrix; pos: Position };
type Player = Placement & PieceData & { lastActionWasRotate: boolean };
type Mode = typeof ALL_MODES[number];
type DifficultyTag = 'easy_normal' | 'easy_pinch' | 'very_easy_normal' | 'very_easy_pinch' | 'slightly_hard' | 'hard';
type RepeatControl = 'ArrowLeft' | 'ArrowRight' | 'ArrowDown';

interface ClearFlashEffect {
    rows: number[];
    type: 'garbage' | 'gem' | 'normal';
    alpha: number;
}

interface FloatingText {
    text: string;
    y: number;
    alpha: number;
    color: string;
}

function getElement(id: string): HTMLElement {
    const element = document.getElementById(id);
    if (!element) throw new Error(`Missing element: ${id}`);
    return element;
}

function getCanvasContext(id: string, scale: number): CanvasRenderingContext2D {
    const canvas = getElement(id);
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error(`Expected canvas: ${id}`);
    const context = canvas.getContext('2d');
    if (!context) throw new Error(`Canvas 2D unavailable: ${id}`);
    context.scale(scale, scale);
    return context;
}

const BLOCK_SIZE = 50;
const COLS = 12;
const ROWS = 20;

const context = getCanvasContext('tetris', BLOCK_SIZE);
const boardEffects = new BoardEffects(context);
const holdContext = getCanvasContext('hold-canvas', 40);
const nextContext = getCanvasContext('next-canvas', 36);

function createMatrix(w: number, h: number) {
    const matrix: Matrix = [];
    while (h--) {
        matrix.push(new Array<number>(w).fill(0));
    }
    return matrix;
}

const arena = createMatrix(COLS, ROWS);

let player: Player;

let score = 0;
let highScore = 0;
let totalLines = 0;
let level = 1;
let dropInterval = 1050;
let isGameOver = false;
let isPaused = false;
let isStarted = false;
let bestAtStart = 0;
let maxCombo = 0;
let tSpins = 0;
let gemsCleared = 0;

const LOCK_DELAY = 500;
const MAX_LOCK_RESETS = 15;
const SOFT_DROP_INTERVAL = 40;
const MOVE_TIMINGS = {
    slow: { das: 210, arr: 75 },
    normal: { das: 150, arr: 42 },
    fast: { das: 100, arr: 25 },
};
const GHOST_OPACITY = { normal: 1, faint: 0.36, off: 0 };

let lockElapsed = 0;
let lockResets = 0;
let heldDirection = 0;
let horizontalWait = 0;
let softDropWait = 0;
const heldControls = new Map<string, RepeatControl>();
const activePointers = new Map<number, HTMLButtonElement>();
const virtualPad = getElement('virtual-pad');
const padButtons = Array.from(virtualPad.querySelectorAll<HTMLButtonElement>('button[data-control]'));
const padPause = getElement('pad-pause') as HTMLButtonElement;
const coarsePointer = matchMedia('(pointer: coarse)');

// コンボ状態管理（ブロックブラスト式：3手以内ならコンボ継続）
const COMBO_GRACE_TURNS = 3;
let comboCount = 0;
let comboGraceLeft = 0;

// 説明モーダル状態管理
let isHelpOpen = true;
const settingsModal = getElement('settings-modal') as HTMLDialogElement;
if (!(settingsModal instanceof HTMLDialogElement)) throw new Error('Expected settings dialog');

// モード設定: 'very_easy' | 'easy' | 'normal' | 'slightly_hard' | 'hard'
let assistMode: Mode = 'normal';
const ALL_MODES = ['very_easy', 'easy', 'normal', 'slightly_hard', 'hard'] as const;

const MODE_NAMES = {
    very_easy: 'かなりやさしい',
    easy: 'やさしい',
    normal: '普通',
    slightly_hard: 'すこしむずかしい',
    hard: 'むずかしい'
};

const MODE_COLORS = {
    very_easy: '#0DFF72',
    easy: '#FFE138',
    normal: '#0DC2FF',
    slightly_hard: '#FF8E0D',
    hard: '#FF0D72'
};

function getModeHighScore(mode: Mode) {
    return Number(localStorage.getItem(`tetris_high_score_${mode}`)) || 0;
}

function saveModeHighScore(mode: Mode, val: number) {
    localStorage.setItem(`tetris_high_score_${mode}`, String(val));
}

function refreshAllModeBestBadges() {
    for (const mode of ALL_MODES) {
        const el = document.getElementById(`best-${mode}`);
        if (el) {
            el.innerText = `ハイスコア: ${getModeHighScore(mode)}`;
        }
    }
}

// 難易度別のお邪魔せり上がり設定
const GARBAGE_CONFIG = {
    very_easy:     { interval: 15, twoLineChance: 0.10 },
    easy:          { interval: 13, twoLineChance: 0.20 },
    normal:        { interval: 9,  twoLineChance: 0.35 },
    slightly_hard: { interval: 7,  twoLineChance: 0.45 },
    hard:          { interval: 5,  twoLineChance: 0.60 }
};

let piecesPlacedCount = 0;
let nextGarbageLines = 1;
let currentGarbageHoleX = 0;
let sameGarbageHoleCount = 0;

let holdPieceData: PieceData | null = null;
let canHold = true;
let pieceBag: PieceType[] = [];
let nextQueue: PieceData[] = [];
let recentHistory: PieceType[] = [];
let animationFrameId: number | null = null;

let clearFlashEffects: ClearFlashEffect[] = [];
let floatingTexts: FloatingText[] = [];

['pointerdown', 'keydown'].forEach(evt => {
    document.addEventListener(evt, () => SFX.unlock(), { once: true });
});

// ==========================================================
// 説明モーダルの開閉制御（初回表示＋Hキー／ボタン）
// ==========================================================
function openHelpModal() {
    if (isHelpOpen || settingsModal.open) return;
    isHelpOpen = true;
    SFX.pause(true);
    syncGameLoop();
    getElement('help-modal').style.display = 'flex';
}

function closeHelpModal() {
    if (!isHelpOpen) return;
    isHelpOpen = false;
    SFX.pause(false);
    getElement('help-modal').style.display = 'none';

    syncGameLoop();
}

const openHelpButton = getElement('open-help-btn');
openHelpButton.addEventListener('click', () => {
    openHelpButton.blur();
    openHelpModal();
});

const closeHelpButton = getElement('close-help-btn');
closeHelpButton.addEventListener('click', () => {
    closeHelpButton.blur();
    closeHelpModal();
});

getElement('help-modal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
        closeHelpModal();
    }
});

const soundToggle = getElement('sound-toggle');
const volumeSlider = getElement('volume-slider');
const settingsSfxVolume = getElement('settings-sfx-volume');
const musicVolume = getElement('music-volume');
const moveSpeed = getElement('move-speed');
const ghostOpacity = getElement('ghost-opacity');
if (!(volumeSlider instanceof HTMLInputElement) || !(settingsSfxVolume instanceof HTMLInputElement) ||
    !(musicVolume instanceof HTMLInputElement) || !(moveSpeed instanceof HTMLSelectElement) ||
    !(ghostOpacity instanceof HTMLSelectElement)) throw new Error('Expected settings controls');

const settingsKey = 'block_puzzle_settings';
const settings = {
    speed: 'normal' as keyof typeof MOVE_TIMINGS,
    ghost: 'normal' as keyof typeof GHOST_OPACITY,
    musicVolume: 40,
    sfxVolume: 75,
    sfxEnabled: true,
};
try {
    const saved = JSON.parse(localStorage.getItem(settingsKey) ?? '{}') as Partial<typeof settings> | null;
    if (saved?.speed && Object.hasOwn(MOVE_TIMINGS, saved.speed)) settings.speed = saved.speed;
    if (saved?.ghost && Object.hasOwn(GHOST_OPACITY, saved.ghost)) settings.ghost = saved.ghost;
    if (typeof saved?.musicVolume === 'number' && Number.isFinite(saved.musicVolume)) {
        settings.musicVolume = Math.max(0, Math.min(100, saved.musicVolume));
    }
    if (typeof saved?.sfxVolume === 'number' && Number.isFinite(saved.sfxVolume)) {
        settings.sfxVolume = Math.max(0, Math.min(100, saved.sfxVolume));
    }
    if (typeof saved?.sfxEnabled === 'boolean') settings.sfxEnabled = saved.sfxEnabled;
} catch {
    // Keep defaults if saved settings are invalid.
}

function applyAudioSettings() {
    SFX.setEnabled(settings.sfxEnabled);
    SFX.setVolume(settings.sfxVolume / 100);
    SFX.music.setVolume(settings.musicVolume / 100);
    soundToggle.innerText = settings.sfxEnabled ? '🔊 効果音: ON' : '🔇 効果音: OFF';
    soundToggle.setAttribute('aria-pressed', String(settings.sfxEnabled));
}

function saveSettings() {
    localStorage.setItem(settingsKey, JSON.stringify(settings));
}

moveSpeed.value = settings.speed;
ghostOpacity.value = settings.ghost;
musicVolume.valueAsNumber = settings.musicVolume;
volumeSlider.valueAsNumber = settingsSfxVolume.valueAsNumber = settings.sfxVolume;
applyAudioSettings();

getElement('open-settings-btn').addEventListener('click', () => {
    settingsModal.showModal();
    syncGameLoop();
});
settingsModal.addEventListener('close', syncGameLoop);
function bindSelect<T extends string>(input: HTMLSelectElement, options: Record<T, unknown>, onChange: (value: T) => void) {
    input.addEventListener('change', () => {
        if (!Object.hasOwn(options, input.value)) return;
        onChange(input.value as T);
        saveSettings();
    });
}
bindSelect(moveSpeed, MOVE_TIMINGS, value => { settings.speed = value; });
bindSelect(ghostOpacity, GHOST_OPACITY, value => { settings.ghost = value; });
musicVolume.addEventListener('input', () => {
    settings.musicVolume = musicVolume.valueAsNumber;
    applyAudioSettings();
    saveSettings();
});
for (const slider of [volumeSlider, settingsSfxVolume]) {
    slider.addEventListener('input', () => {
        settings.sfxVolume = slider.valueAsNumber;
        volumeSlider.valueAsNumber = settingsSfxVolume.valueAsNumber = settings.sfxVolume;
        applyAudioSettings();
        saveSettings();
    });
    slider.addEventListener('change', () => {
        SFX.move();
        if (slider === volumeSlider) slider.blur();
    });
}
soundToggle.addEventListener('click', () => {
    settings.sfxEnabled = !settings.sfxEnabled;
    applyAudioSettings();
    saveSettings();
    if (settings.sfxEnabled) SFX.move();
    soundToggle.blur();
});

const backToTitleButton = getElement('back-to-title-btn');
backToTitleButton.addEventListener('click', () => {
    SFX.pause(true);
    backToTitleButton.blur();
    showTitleScreen();
});

function getComboMultiplier() {
    if (comboCount <= 1) return 1.0;
    return Number((1 + (comboCount - 1) * 0.25).toFixed(2));
}

function updateComboUI() {
    const badge = getElement('combo-badge');
    const active = isStarted && comboCount > 0 && comboGraceLeft > 0;
    badge.classList.toggle('is-active', active);
    if (!active) return;
    const mult = getComboMultiplier();
    getElement('combo-label').innerText = comboCount >= 2
        ? `🔥 ${comboCount} COMBO (×${mult}) 猶予:${comboGraceLeft}`
        : `COMBO準備 猶予:${comboGraceLeft}`;
    (getElement('combo-grace') as HTMLProgressElement).value = comboGraceLeft;
}

function updateGarbageUI() {
    const barBox = getElement('garbage-bar-box');
    if (!isStarted) {
        getElement('garbage-countdown').innerText = '-';
        getElement('garbage-preview').innerText = '-';
        getElement('garbage-bar-fill').style.width = '0%';
        barBox.classList.remove('danger');
        return;
    }
    const cfg = GARBAGE_CONFIG[assistMode];
    const remaining = cfg.interval - piecesPlacedCount;
    getElement('garbage-countdown').innerText = String(remaining);
    getElement('garbage-preview').innerText = String(nextGarbageLines);
    const pct = Math.min(100, (piecesPlacedCount / cfg.interval) * 100);
    getElement('garbage-bar-fill').style.width = `${pct}%`;

    if (remaining <= 2) {
        barBox.classList.add('danger');
    } else {
        barBox.classList.remove('danger');
    }
}

function unlockAchievement(id: string, title: string) {
    const key = `block_puzzle_achievement_${id}`;
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
    const toast = document.createElement('p');
    toast.className = 'achievement-toast';
    toast.textContent = `🏆 実績解除  ${title}`;
    getElement('achievement-notices').append(toast);
    window.setTimeout(() => toast.remove(), 4400);
}

function updateStats(playLevelUpSound = true) {
    getElement('score').innerText = `スコア: ${score}`;

    if (isStarted) {
        if (score > highScore) {
            highScore = score;
            saveModeHighScore(assistMode, highScore);
            refreshAllModeBestBadges();
        }
        if (assistMode === 'hard' && score >= 1000) {
            unlockAchievement('hard-1000', 'むずかしいモードで1000点');
        }
        getElement('high-score').innerText = `ハイスコア: ${highScore}`;
    } else {
        getElement('high-score').innerText = `ハイスコア: -`;
    }

    const newLevel = Math.floor(score / 200) + 1;
    if (playLevelUpSound && newLevel > level && isStarted) {
        SFX.levelUp();
    }
    level = newLevel;
    getElement('level-lines').innerText = `Lv.${level} / ${totalLines}ライン`;

    const normalInterval = Math.max(160, 1050 - ((level - 1) * 48));
    let baseInterval = normalInterval;

    if (assistMode === 'very_easy') {
        baseInterval = normalInterval * 2;
    } else if (assistMode === 'easy') {
        baseInterval = Math.round(normalInterval / 0.7);
    } else if (assistMode === 'slightly_hard') {
        baseInterval = Math.max(115, Math.round(normalInterval / 1.3));
    } else if (assistMode === 'hard') {
        baseInterval = Math.max(90, Math.round(normalInterval / 1.6));
    }

    if (isStarted && isArenaInPinch(arena)) {
        dropInterval = Math.round(baseInterval * 1.38);
    } else {
        dropInterval = baseInterval;
    }

    updateComboUI();
}

// シンプルなTスピン判定（Tミノで直前の操作が回転＆3角以上が埋まっている）
function checkTSpin() {
    if (player.type !== 'T' || !player.lastActionWasRotate) {
        return false;
    }
    const cx = player.pos.x + 1;
    const cy = player.pos.y + 1;
    const corners = [
        [cx - 1, cy - 1],
        [cx + 1, cy - 1],
        [cx - 1, cy + 1],
        [cx + 1, cy + 1]
    ];
    let occupied = 0;
    for (const [x, y] of corners) {
        if (x < 0 || x >= COLS || y >= ROWS || (y >= 0 && arena[y][x] !== 0)) {
            occupied++;
        }
    }
    return occupied >= 3;
}

function countPieceCells(matrix: Matrix) {
    let count = 0;
    for (let y = 0; y < matrix.length; y++) {
        for (let x = 0; x < matrix[y].length; x++) {
            if (matrix[y][x] !== 0) count++;
        }
    }
    return count;
}

function rollGarbageLines() {
    return Math.random() < GARBAGE_CONFIG[assistMode].twoLineChance ? 2 : 1;
}

function burstRows(rows: number[], count: number) {
    for (const y of rows) {
        arena[y].forEach((value, x) => {
            if (value !== 0) boardEffects.burst({ x, y, color: blockColor(value) }, count);
        });
    }
}

// 予告された行数をせり上げてから、次の行数を決める
function addGarbageLines() {
    const lineCount = nextGarbageLines;

    if (sameGarbageHoleCount === 0) {
        sameGarbageHoleCount = 1;
    } else {
        const shouldChangeHole = (sameGarbageHoleCount >= 4) || (Math.random() < 0.25);
        if (shouldChangeHole) {
            let nextHole = Math.floor(Math.random() * COLS);
            while (nextHole === currentGarbageHoleX) {
                nextHole = Math.floor(Math.random() * COLS);
            }
            currentGarbageHoleX = nextHole;
            sameGarbageHoleCount = 1;
        } else {
            sameGarbageHoleCount++;
        }
    }

    for (let i = 0; i < lineCount; i++) {
        if (arena[i].some(cell => cell !== 0)) {
            isGameOver = true;
        }
    }

    const addedRowIndices = [];
    for (let i = 0; i < lineCount; i++) {
        arena.shift();
        const newRow = new Array<number>(COLS).fill(8);
        newRow[currentGarbageHoleX] = 0;
        arena.push(newRow);
        addedRowIndices.push(ROWS - 1 - i);
    }

    clearFlashEffects.push({
        rows: addedRowIndices,
        type: 'garbage',
        alpha: 0.65
    });
    nextGarbageLines = rollGarbageLines();
    boardEffects.shake(4, 200);
    burstRows(addedRowIndices, 2);
    SFX.garbageRise();
}

const T_SPIN_SCORES = [
    { text: 'T-SPIN!', multiplier: 1 },
    { text: 'T-SPIN SINGLE!', multiplier: 5 },
    { text: 'T-SPIN DOUBLE!', multiplier: 3.5 },
    { text: 'T-SPIN TRIPLE!', multiplier: 3 },
];
const PERFECT_CLEAR_BONUS = 300;

// ライン消去処理（宝石・Tスピン・コンボ連動）
function processClearAndScoring(placedCells: number, isTSpin: boolean) {
    const fullRows = [];
    for (let y = 0; y < ROWS; y++) {
        if (arena[y].every(cell => cell !== 0)) {
            fullRows.push(y);
        }
    }

    const spin = isTSpin ? T_SPIN_SCORES[Math.min(fullRows.length, 3)] : null;
    if (spin) {
        tSpins++;
        SFX.tSpin();
    }

    // ライン消去なしの場合
    if (fullRows.length === 0) {
        if (comboCount > 0) {
            comboGraceLeft--;
        }
        const mult = getComboMultiplier();
        const placementScore = Math.round(placedCells * mult);
        score += placementScore + (spin ? 10 : 0);
        if (spin) {
            floatingTexts.push({ text: spin.text, y: Math.max(3.5, player.pos.y), alpha: 1, color: '#F538FF' });
        }

        if (comboCount > 0 && comboGraceLeft <= 0) {
            comboCount = 0;
            comboGraceLeft = 0;
        }

        updateStats(true);
        return 0;
    }

    // ライン消去ありの場合：コンボ加算＆猶予3手リセット
    comboCount++;
    maxCombo = Math.max(maxCombo, comboCount);
    comboGraceLeft = COMBO_GRACE_TURNS;
    const mult = getComboMultiplier();

    const rowsToClear = new Set<number>();
    let gemTriggered = false;

    for (const y of fullRows) {
        rowsToClear.add(y);
        const hasGem = arena[y].some(cell => cell > 10);
        if (hasGem) {
            gemTriggered = true;
            const extraCount = Math.random() < 0.5 ? 1 : 2;
            for (let offset = 1; offset <= extraCount; offset++) {
                if (y + offset < ROWS) {
                    rowsToClear.add(y + offset);
                }
            }
        }
    }

    // 元々揃っていた行以外に追加で消えた行数
    const extraRowsCleared = rowsToClear.size - fullRows.length;
    const sortedRows = Array.from(rowsToClear).sort((a, b) => a - b);
    for (const y of sortedRows) {
        gemsCleared += arena[y].filter(cell => cell > 10).length;
    }
    const fourLineClear = fullRows.length === 4;
    if (gemTriggered || fourLineClear) {
        boardEffects.shake(gemTriggered ? 5 : 4, 250);
        burstRows(sortedRows, 3);
    }
    if (fourLineClear) unlockAchievement('first-tetris', '初テトリス達成');
    if (comboCount >= 5) unlockAchievement('combo-5', '5コンボ達成');

    clearFlashEffects.push({
        rows: sortedRows,
        type: gemTriggered ? 'gem' : 'normal',
        alpha: 0.85
    });

    let textY = Math.max(3.5, sortedRows[0]);

    // Tスピン表示
    if (spin) {
        floatingTexts.push({
            text: spin.text,
            y: textY,
            alpha: 1.0,
            color: '#F538FF'
        });
        textY += 1.0;
    }

    // 宝石で追加の行を消した場合のみ表示（追加なしなら表示せずスコアを少し増やす）
    if (gemTriggered && extraRowsCleared > 0) {
        floatingTexts.push({
            text: `💎 下${extraRowsCleared}行消去！`,
            y: textY,
            alpha: 1.0,
            color: '#7AF8FF'
        });
        textY += 1.0;
    }

    // ブロックブラスト風COMBO表示（2コンボ以上）
    if (comboCount >= 2) {
        floatingTexts.push({
            text: `COMBO ${comboCount}! ×${mult}`,
            y: textY,
            alpha: 1.0,
            color: '#FFB347'
        });
    }

    for (const rowIndex of sortedRows) {
        arena.splice(rowIndex, 1);
        arena.unshift(new Array<number>(COLS).fill(0));
    }

    const clearedCount = sortedRows.length;
    totalLines += clearedCount;

    // スコア加算（配置マス数＋ライン消去＋宝石＋Tスピン × コンボ倍率）
    const placementScore = Math.round(placedCells * mult);
    const gemBonus = gemTriggered ? (extraRowsCleared > 0 ? 20 : 35) : 0;
    const tSpinBonus = spin ? fullRows.length ** 2 * 10 * (spin.multiplier - 1) : 0;
    const baseClearScore = clearedCount * clearedCount * 10 + gemBonus + tSpinBonus;
    score += placementScore + Math.round(baseClearScore * mult);
    if (isArenaEmpty(arena)) {
        score += PERFECT_CLEAR_BONUS;
        floatingTexts.push({
            text: `PERFECT CLEAR! +${PERFECT_CLEAR_BONUS}`,
            y: ROWS / 2,
            alpha: 1,
            color: '#FFE138',
        });
        boardEffects.shake(5, 290);
        if (!gemTriggered && !fourLineClear) {
            for (let x = 0; x < COLS; x++) {
                boardEffects.burst({ x, y: ROWS / 2 + 1, color: colors[x % 7 + 1] }, 5);
            }
        }
        SFX.perfectClear();
    }

    // 効果音再生
    if (gemTriggered) {
        SFX.gemClear();
    } else if (!spin) {
        SFX.lineClear(clearedCount);
    }
    if (comboCount >= 2) {
        SFX.combo(comboCount);
    }

    updateStats(true);
    return fullRows.length;
}

// 自分でそろえた1ラインにつき、お邪魔が来るまでの手数を1手戻す。
// 宝石で追加消去した行は含めず、予告中のお邪魔の行数も変えない。
function recoverGarbageTurns(cleared: number) {
    // 使った手数だけ戻せる。例えば普通モードで残り8手なら、4ライン消しても9手まで。
    const recovered = Math.min(cleared, piecesPlacedCount);
    if (recovered === 0) return;
    piecesPlacedCount -= recovered;

    // 画面には実際に回復した手数を表示する。
    floatingTexts.push({
        text: `残り手数 +${recovered}手`,
        y: ROWS / 3,
        alpha: 1,
        color: '#6CFFD2',
    });
}

// 着地したブロックを盤面に加え、消えたライン数でお邪魔の予告を更新する。
function handlePieceLocked() {
    const placedCells = countPieceCells(player.matrix);
    const isTSpin = checkTSpin();

    merge(arena, player);
    SFX.lock();

    const cleared = processClearAndScoring(placedCells, isTSpin);

    if (cleared > 0) {
        recoverGarbageTurns(cleared);
    } else {
        piecesPlacedCount++;
        const cfg = GARBAGE_CONFIG[assistMode];
        if (piecesPlacedCount >= cfg.interval) {
            piecesPlacedCount = 0;
            addGarbageLines();
        }
        updateStats(false);
    }
    updateGarbageUI();

    if (isGameOver) {
        triggerGameOver();
        return;
    }
    playerReset();
}

function triggerGameOver() {
    isGameOver = true;
    syncGameLoop();
    SFX.gameOver();
    getElement('final-score').innerText = `最終スコア: ${score}`;
    getElement('new-record').hidden = score <= bestAtStart;
    getElement('result-combo').innerText = String(maxCombo);
    getElement('result-lines').innerText = String(totalLines);
    getElement('result-spins').innerText = String(tSpins);
    getElement('result-gems').innerText = String(gemsCleared);
    getElement('gameover-screen').style.display = 'flex';
}

function collide(targetArena: Matrix, targetPlayer: Placement) {
    const m = targetPlayer.matrix;
    const o = targetPlayer.pos;
    for (let y = 0; y < m.length; ++y) {
        for (let x = 0; x < m[y].length; ++x) {
            if (m[y][x] !== 0 &&
               (targetArena[y + o.y] &&
                targetArena[y + o.y][x + o.x]) !== 0) {
                return true;
            }
        }
    }
    return false;
}

function createBasePiece(type: PieceType): Matrix {
    if (type === 'T') {
        return [[0, 1, 0], [1, 1, 1], [0, 0, 0]];
    } else if (type === 'O') {
        return [[2, 2], [2, 2]];
    } else if (type === 'L') {
        return [[0, 0, 3], [3, 3, 3], [0, 0, 0]];
    } else if (type === 'J') {
        return [[4, 0, 0], [4, 4, 4], [0, 0, 0]];
    } else if (type === 'I') {
        return [[0, 5, 0, 0], [0, 5, 0, 0], [0, 5, 0, 0], [0, 5, 0, 0]];
    } else if (type === 'S') {
        return [[0, 6, 6], [6, 6, 0], [0, 0, 0]];
    } else {
        return [[7, 7, 0], [0, 7, 7], [0, 0, 0]];
    }
}

function createPieceWithGem(type: PieceType, gemIndex = -1) {
    const mat = createBasePiece(type);
    if (gemIndex >= 0) {
        let blockCounter = 0;
        for (let y = 0; y < mat.length; y++) {
            for (let x = 0; x < mat[y].length; x++) {
                if (mat[y][x] !== 0) {
                    if (blockCounter === gemIndex) {
                        mat[y][x] += 10;
                    }
                    blockCounter++;
                }
            }
        }
    }
    return mat;
}

// ==========================================
// 盤面解析＆難易度別ブロック・宝石選出
// ==========================================
function cloneMatrix(mat: Matrix) {
    return mat.map(row => [...row]);
}

function rotateMatrixCopy(mat: Matrix) {
    const N = mat.length;
    const res = createMatrix(N, N);
    for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
            res[x][N - 1 - y] = mat[y][x];
        }
    }
    return res;
}

function getArenaMaxHeight(targetArena: Matrix) {
    for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
            if (targetArena[y][x] !== 0) {
                return ROWS - y;
            }
        }
    }
    return 0;
}

function isArenaInPinch(targetArena: Matrix) {
    return getArenaMaxHeight(targetArena) >= 11;
}

function isArenaEmpty(targetArena: Matrix) {
    return getArenaMaxHeight(targetArena) === 0;
}

function rollGemIndex(targetArena: Matrix) {
    const maxHeight = getArenaMaxHeight(targetArena);
    const pinchFactor = Math.max(0, Math.min(1, (maxHeight - 6) / 12));

    let baseProb = 0.06;
    let pinchBonus = 0.26;

    if (assistMode === 'very_easy') {
        baseProb = 0.22;
        pinchBonus = 0.38;
    } else if (assistMode === 'easy') {
        baseProb = 0.13;
        pinchBonus = 0.32;
    } else if (assistMode === 'slightly_hard') {
        baseProb = 0.04;
        pinchBonus = 0.22;
    } else if (assistMode === 'hard') {
        baseProb = 0.02;
        pinchBonus = 0.18;
    }

    let probability = baseProb + (pinchFactor * pinchBonus);

    let existingGems = 0;
    for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
            if (targetArena[y][x] > 10) existingGems++;
        }
    }
    for (const q of nextQueue) {
        if (q.gemIndex >= 0) existingGems++;
    }
    if (existingGems >= 2 && pinchFactor < 0.4) {
        probability *= 0.4;
    }

    if (Math.random() < probability) {
        return Math.floor(Math.random() * 4);
    }
    return -1;
}

function evaluateBoardState(board: Matrix) {
    let linesCleared = 0;
    const filtered: Matrix = [];
    for (let y = 0; y < ROWS; y++) {
        if (board[y].every(cell => cell !== 0)) {
            linesCleared++;
        } else {
            filtered.push(board[y]);
        }
    }
    while (filtered.length < ROWS) {
        filtered.unshift(new Array<number>(COLS).fill(0));
    }

    const heights = new Array<number>(COLS).fill(0);
    let holes = 0;

    for (let x = 0; x < COLS; x++) {
        let blockFound = false;
        for (let y = 0; y < ROWS; y++) {
            if (filtered[y][x] !== 0) {
                if (!blockFound) {
                    heights[x] = ROWS - y;
                    blockFound = true;
                }
            } else if (blockFound) {
                holes++;
            }
        }
    }

    const aggregateHeight = heights.reduce((a, b) => a + b, 0);
    const maxHeight = Math.max(...heights);
    let bumpiness = 0;
    for (let x = 0; x < COLS - 1; x++) {
        bumpiness += Math.abs(heights[x] - heights[x + 1]);
    }

    let scoreVal = 0;
    if (linesCleared === 1) scoreVal += 100;
    else if (linesCleared === 2) scoreVal += 250;
    else if (linesCleared === 3) scoreVal += 500;
    else if (linesCleared >= 4) scoreVal += 850;

    scoreVal -= holes * 35;
    scoreVal -= aggregateHeight * 3.0;
    scoreVal -= maxHeight * 5.0;
    scoreVal -= bumpiness * 2.2;

    return { score: scoreVal, board: filtered };
}

function getBestPlacementForPiece(targetArena: Matrix, type: PieceType) {
    let mat = createBasePiece(type);
    let bestResult = { score: -Infinity, board: targetArena };

    for (let rot = 0; rot < 4; rot++) {
        for (let x = -2; x < COLS; x++) {
            const testPlayer = { matrix: mat, pos: { x: x, y: 0 } };
            if (collide(targetArena, testPlayer)) continue;

            while (!collide(targetArena, testPlayer)) {
                testPlayer.pos.y++;
            }
            testPlayer.pos.y--;

            const simBoard = cloneMatrix(targetArena);
            let outOfBounds = false;
            for (let py = 0; py < mat.length; py++) {
                for (let px = 0; px < mat[py].length; px++) {
                    if (mat[py][px] !== 0) {
                        const by = testPlayer.pos.y + py;
                        const bx = testPlayer.pos.x + px;
                        if (by < 0 || by >= ROWS || bx < 0 || bx >= COLS) {
                            outOfBounds = true;
                        } else {
                            simBoard[by][bx] = mat[py][px];
                        }
                    }
                }
            }
            if (outOfBounds) continue;

            const evaluated = evaluateBoardState(simBoard);
            if (evaluated.score > bestResult.score) {
                bestResult = evaluated;
            }
        }
        mat = rotateMatrixCopy(mat);
    }
    return bestResult;
}

function weightedPick(candidates: { type: PieceType }[], weights: number[]) {
    const count = Math.min(candidates.length, weights.length);
    const activeWeights = weights.slice(0, count);
    const totalWeight = activeWeights.reduce((a, b) => a + b, 0);
    let r = Math.random() * totalWeight;
    for (let i = 0; i < count; i++) {
        if (r < activeWeights[i]) {
            return candidates[i].type;
        }
        r -= activeWeights[i];
    }
    return candidates[0].type;
}

function selectBalancedSmartPiece(targetArena: Matrix, forbiddenTypes: PieceType[], history: PieceType[], levelTag: DifficultyTag) {
    const allTypes: PieceType[] = ['I', 'J', 'L', 'O', 'S', 'T', 'Z'];
    const availableTypes = allTypes.filter(t => !forbiddenTypes.includes(t));

    if (isArenaEmpty(targetArena)) {
        const startTypes: PieceType[] = (levelTag.startsWith('hard') || levelTag.startsWith('slightly_hard'))
            ? ['S', 'Z', 'T', 'L', 'J']
            : ['T', 'L', 'J', 'O', 'I'];
        const candidates = startTypes.filter(type => !forbiddenTypes.includes(type));
        return candidates[Math.floor(Math.random() * candidates.length)];
    }

    const isHardSide = levelTag === 'slightly_hard' || levelTag === 'hard';

    const results = availableTypes.map(type => {
        const res = getBestPlacementForPiece(targetArena, type);
        let adjustedScore = res.score;

        const recentCount = history.slice(-4).filter(h => h === type).length;

        if (!isHardSide) {
            adjustedScore -= recentCount * 45;
            if (type === 'I' || type === 'O') {
                adjustedScore -= (levelTag === 'very_easy_pinch') ? 4 : 12;
            }
            if (type === 'S' || type === 'Z') {
                adjustedScore -= 16;
            }
            const jitter = (levelTag === 'very_easy_pinch') ? 12 : 24;
            adjustedScore += (Math.random() - 0.5) * jitter;
        } else {
            adjustedScore += recentCount * 45;
            if (type === 'S' || type === 'Z') {
                adjustedScore -= (levelTag === 'hard') ? 14 : 8;
            }
            if (type === 'I') {
                adjustedScore += (levelTag === 'hard') ? 16 : 10;
            }
            const jitter = (levelTag === 'hard') ? 22 : 30;
            adjustedScore += (Math.random() - 0.5) * jitter;
        }

        return { type, score: adjustedScore };
    });

    if (!isHardSide) {
        results.sort((a, b) => b.score - a.score);
        if (levelTag === 'easy_normal') {
            return weightedPick(results, [30, 25, 20, 15, 10]);
        } else if (levelTag === 'easy_pinch') {
            return weightedPick(results, [48, 32, 20]);
        } else if (levelTag === 'very_easy_normal') {
            return weightedPick(results, [38, 28, 20, 14]);
        } else {
            return weightedPick(results, [65, 25, 10]);
        }
    } else {
        results.sort((a, b) => a.score - b.score);
        if (levelTag === 'slightly_hard') {
            return weightedPick(results, [28, 24, 20, 16, 12]);
        } else {
            return weightedPick(results, [38, 28, 20, 14]);
        }
    }
}

// ==========================================
// 描画処理
// ==========================================
function drawGemIcon(ctx: CanvasRenderingContext2D, x: number, y: number) {
    const cx = x + 0.5;
    const cy = y + 0.5;
    const r = 0.36;

    const pts = [
        { px: cx, py: cy - r },
        { px: cx + r * 0.88, py: cy - r * 0.45 },
        { px: cx + r * 0.88, py: cy + r * 0.45 },
        { px: cx, py: cy + r },
        { px: cx - r * 0.88, py: cy + r * 0.45 },
        { px: cx - r * 0.88, py: cy - r * 0.45 }
    ];

    ctx.beginPath();
    ctx.moveTo(pts[0].px, pts[0].py);
    for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].px, pts[i].py);
    }
    ctx.closePath();
    ctx.fillStyle = '#00B4FF';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(pts[0].px, pts[0].py);
    ctx.lineTo(pts[5].px, pts[5].py);
    ctx.lineTo(pts[4].px, pts[4].py);
    ctx.lineTo(cx, cy);
    ctx.closePath();
    ctx.fillStyle = '#7AF8FF';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(pts[1].px, pts[1].py);
    ctx.lineTo(pts[2].px, pts[2].py);
    ctx.lineTo(pts[3].px, pts[3].py);
    ctx.lineTo(cx, cy);
    ctx.closePath();
    ctx.fillStyle = '#0055D4';
    ctx.fill();

    const ir = r * 0.48;
    ctx.beginPath();
    ctx.moveTo(cx, cy - ir);
    ctx.lineTo(cx + ir * 0.88, cy - ir * 0.45);
    ctx.lineTo(cx + ir * 0.88, cy + ir * 0.45);
    ctx.lineTo(cx, cy + ir);
    ctx.lineTo(cx - ir * 0.88, cy + ir * 0.45);
    ctx.lineTo(cx - ir * 0.88, cy - ir * 0.45);
    ctx.closePath();
    ctx.fillStyle = '#B8FFFF';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(pts[0].px, pts[0].py);
    for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].px, pts[i].py);
    }
    ctx.closePath();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 0.05;
    ctx.stroke();

    const twinkle = 0.65 + 0.35 * Math.sin(performance.now() / 220);
    ctx.fillStyle = `rgba(255, 255, 255, ${twinkle})`;
    ctx.beginPath();
    ctx.arc(cx - r * 0.3, cy - r * 0.3, 0.08, 0, Math.PI * 2);
    ctx.fill();
}

function blockColor(value: number) {
    return colors[value > 10 ? value - 10 : value];
}

function drawBlock(ctx: CanvasRenderingContext2D, x: number, y: number, value: number, isGhost = false) {
    const isGem = value > 10;
    const colorIndex = isGem ? value - 10 : value;

    if (isGhost) {
        ctx.strokeStyle = isGem ? '#7AF8FF' : colors[colorIndex];
        ctx.lineWidth = 0.08;
        ctx.strokeRect(x + 0.08, y + 0.08, 0.84, 0.84);
        ctx.fillStyle = isGem ? 'rgba(122, 248, 255, 0.14)' : 'rgba(255, 255, 255, 0.07)';
        ctx.fillRect(x + 0.08, y + 0.08, 0.84, 0.84);
        return;
    }

    ctx.fillStyle = colors[colorIndex];
    ctx.fillRect(x + 0.05, y + 0.05, 0.9, 0.9);

    if (colorIndex === 8) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.fillRect(x + 0.05, y + 0.05, 0.9, 0.2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
        ctx.fillRect(x + 0.05, y + 0.75, 0.9, 0.2);
        return;
    }

    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fillRect(x + 0.05, y + 0.05, 0.9, 0.25);

    if (isGem) {
        ctx.fillStyle = 'rgba(10, 20, 35, 0.32)';
        ctx.fillRect(x + 0.08, y + 0.08, 0.84, 0.84);

        ctx.strokeStyle = '#B8FFFF';
        ctx.lineWidth = 0.06;
        ctx.strokeRect(x + 0.07, y + 0.07, 0.86, 0.86);

        drawGemIcon(ctx, x, y);
    }
}

function drawMatrix(ctx: CanvasRenderingContext2D, matrix: Matrix, offset: Position, isGhost = false) {
    matrix.forEach((row, y) => {
        row.forEach((value, x) => {
            if (value !== 0) {
                drawBlock(ctx, x + offset.x, y + offset.y, value, isGhost);
            }
        });
    });
}

function drawPreview(ctx: CanvasRenderingContext2D, pieceData: PieceData | null) {
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, 4, 4);
    if (!pieceData) return;
    const { type, gemIndex } = pieceData;
    const matrix = createPieceWithGem(type, gemIndex);
    const effectiveRows = type === 'I' ? 4 : 2;
    const effectiveCols = type === 'I' ? 1 : matrix[0].length;
    const offsetX = type === 'I' ? 0.5 : (4 - effectiveCols) / 2;
    const offsetY = (4 - effectiveRows) / 2;

    matrix.forEach((row, y) => {
        row.forEach((value, x) => {
            if (value !== 0) {
                drawBlock(ctx, x + offsetX, y + offsetY, value, false);
            }
        });
    });
}

function drawNextQueue() {
    nextContext.fillStyle = '#111';
    nextContext.fillRect(0, 0, 5, 14);

    nextQueue.forEach((pieceData, index) => {
        const { type, gemIndex } = pieceData;
        const matrix = createPieceWithGem(type, gemIndex);
        const effectiveRows = type === 'I' ? 4 : 2;
        const effectiveCols = type === 'I' ? 1 : matrix[0].length;
        const offsetX = type === 'I' ? 1.0 : (5 - effectiveCols) / 2;
        const offsetY = index * 4.5 + (4.5 - effectiveRows) / 2;

        matrix.forEach((row, y) => {
            row.forEach((value, x) => {
                if (value !== 0) {
                    drawBlock(nextContext, x + offsetX, y + offsetY, value, false);
                }
            });
        });
    });
}

function getGhostPosition() {
    const ghost = {
        matrix: player.matrix,
        pos: { x: player.pos.x, y: player.pos.y }
    };
    while (!collide(arena, ghost)) {
        ghost.pos.y++;
    }
    ghost.pos.y--;
    return ghost.pos;
}

function draw(delta = 0) {
    context.fillStyle = '#111';
    context.fillRect(0, 0, COLS, ROWS);

    context.strokeStyle = '#222';
    context.lineWidth = 0.03;
    for (let i = 0; i <= COLS; i++) {
        context.beginPath();
        context.moveTo(i, 0);
        context.lineTo(i, ROWS);
        context.stroke();
    }
    for (let j = 0; j <= ROWS; j++) {
        context.beginPath();
        context.moveTo(0, j);
        context.lineTo(COLS, j);
        context.stroke();
    }

    drawMatrix(context, arena, {x: 0, y: 0});

    if (isStarted && !isGameOver && settings.ghost !== 'off') {
        const ghostPos = getGhostPosition();
        context.save();
        context.globalAlpha = GHOST_OPACITY[settings.ghost];
        drawMatrix(context, player.matrix, ghostPos, true);
        context.restore();
    }

    if (isStarted) {
        drawMatrix(context, player.matrix, player.pos);
    }
    boardEffects.draw(delta);

    for (let i = clearFlashEffects.length - 1; i >= 0; i--) {
        const eff = clearFlashEffects[i];
        if (eff.type === 'gem') {
            context.fillStyle = `rgba(122, 248, 255, ${eff.alpha})`;
        } else if (eff.type === 'garbage') {
            context.fillStyle = `rgba(255, 110, 110, ${eff.alpha})`;
        } else {
            context.fillStyle = `rgba(255, 255, 255, ${eff.alpha})`;
        }
        for (const r of eff.rows) {
            context.fillRect(0, r, COLS, 1);
        }
        eff.alpha -= 0.0036 * delta;
        if (eff.alpha <= 0) {
            clearFlashEffects.splice(i, 1);
        }
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
        const ft = floatingTexts[i];
        context.save();
        context.font = 'bold 0.72px sans-serif';
        context.textAlign = 'center';
        context.fillStyle = `rgba(0, 0, 0, ${ft.alpha * 0.85})`;
        context.fillText(ft.text, COLS / 2 + 0.04, ft.y + 0.04);
        context.fillStyle = ft.color;
        context.globalAlpha = ft.alpha;
        context.fillText(ft.text, COLS / 2, ft.y);
        context.restore();

        ft.y -= 0.0018 * delta;
        ft.alpha -= 0.00108 * delta;
        if (ft.alpha <= 0) {
            floatingTexts.splice(i, 1);
        }
    }
}

function merge(targetArena: Matrix, targetPlayer: Placement) {
    targetPlayer.matrix.forEach((row, y) => {
        row.forEach((value, x) => {
            if (value !== 0) {
                targetArena[y + targetPlayer.pos.y][x + targetPlayer.pos.x] = value;
            }
        });
    });
}

function isGrounded() {
    return collide(arena, { matrix: player.matrix, pos: { x: player.pos.x, y: player.pos.y + 1 } });
}

function resetLockDelay(wasGrounded: boolean) {
    if (wasGrounded && lockResets < MAX_LOCK_RESETS) {
        lockElapsed = 0;
        lockResets++;
    }
}

function playerDrop(isManual = false) {
    if (!isGrounded()) {
        player.pos.y++;
        player.lastActionWasRotate = false;
        if (isManual) {
            SFX.softDrop();
        }
        dropCounter = 0;
    }
}

function playerHardDrop() {
    const landing = getGhostPosition();
    const droppedRows = landing.y - player.pos.y;
    player.matrix.forEach((row, y) => row.forEach((value, x) => {
        if (value === 0) return;
        const cell = { x: player.pos.x + x, y: player.pos.y + y, color: blockColor(value) };
        boardEffects.trail(cell, droppedRows);
        boardEffects.burst({ ...cell, y: landing.y + y }, 3);
    }));
    boardEffects.shake(2.5, 135);
    player.pos = landing;
    if (droppedRows > 0) {
        player.lastActionWasRotate = false;
    }
    SFX.hardDrop();
    handlePieceLocked();
}

function playerMove(dir: number) {
    const wasGrounded = isGrounded();
    player.pos.x += dir;
    if (collide(arena, player)) {
        player.pos.x -= dir;
    } else {
        player.lastActionWasRotate = false;
        resetLockDelay(wasGrounded);
        SFX.move();
    }
}

function getStandardBagPieceType(lastType: PieceType | null) {
    if (pieceBag.length === 0) {
        pieceBag = ['I', 'J', 'L', 'O', 'S', 'T', 'Z'];
        for (let i = pieceBag.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [pieceBag[i], pieceBag[j]] = [pieceBag[j], pieceBag[i]];
        }
        if (lastType && pieceBag[pieceBag.length - 1] === lastType) {
            const swapIdx = Math.floor(Math.random() * (pieceBag.length - 1));
            const lastIdx = pieceBag.length - 1;
            [pieceBag[lastIdx], pieceBag[swapIdx]] = [pieceBag[swapIdx], pieceBag[lastIdx]];
        }
    }
    return pieceBag.pop()!;
}

// NEXTの末尾に追加するミノを選ぶ。すでに予告したミノは順番も形も変えない。
function getNextPieceForQueue() {
    const pinchAssist = (assistMode === 'easy' || assistMode === 'very_easy') && isArenaInPinch(arena);
    const lastInQueue = nextQueue.length > 0
        ? nextQueue[nextQueue.length - 1].type
        : (recentHistory.length > 0 ? recentHistory[recentHistory.length - 1] : null);

    let chosenType: PieceType;
    if (assistMode !== 'normal') {
        // 先に出るミノを仮に置いて、末尾のミノが出るころの盤面を予想する。
        let simArena = cloneMatrix(arena);
        for (const qItem of nextQueue) {
            simArena = getBestPlacementForPiece(simArena, qItem.type).board;
        }
        const combinedHistory = [...recentHistory, ...nextQueue.map(q => q.type)];
        const forbidden = lastInQueue ? [lastInQueue] : [];

        // ピンチかどうかは、今プレイヤーに見えている盤面で判定する。
        let tag: DifficultyTag;
        if (assistMode === 'very_easy') tag = pinchAssist ? 'very_easy_pinch' : 'very_easy_normal';
        else if (assistMode === 'easy') tag = pinchAssist ? 'easy_pinch' : 'easy_normal';
        else tag = assistMode;

        chosenType = selectBalancedSmartPiece(simArena, forbidden, combinedHistory, tag);
    } else {
        chosenType = getStandardBagPieceType(lastInQueue);
    }

    // ピンチ時の宝石の再抽選も、NEXTに表示する前に済ませる。
    let gemIndex = rollGemIndex(arena);
    if (pinchAssist && gemIndex < 0) gemIndex = rollGemIndex(arena);
    return { type: chosenType, gemIndex };
}

function spawnPiece(pieceData: PieceData) {
    const matrix = createPieceWithGem(pieceData.type, pieceData.gemIndex);
    player = {
        ...pieceData,
        matrix,
        pos: { x: (COLS / 2 | 0) - (matrix[0].length / 2 | 0), y: 0 },
        lastActionWasRotate: false,
    };
    dropCounter = 0;
    lockElapsed = 0;
    lockResets = 0;
}

// ゲーム開始時、着地後、初めてのホールド時に、NEXTを1つ進める。
function playerReset() {
    while (nextQueue.length < 3) {
        nextQueue.push(getNextPieceForQueue());
    }

    // NEXTの一番上に表示した形と宝石の位置を、そのまま盤面で使う。
    const nextData = nextQueue.shift()!;
    recentHistory.push(nextData.type);
    if (recentHistory.length > 8) {
        recentHistory.shift();
    }

    nextQueue.push(getNextPieceForQueue());
    drawNextQueue();

    spawnPiece(nextData);
    canHold = true;

    if (collide(arena, player)) {
        triggerGameOver();
    }
}

function playerHold() {
    if (!canHold) return;

    SFX.hold();
    const currentData = { type: player.type, gemIndex: player.gemIndex };
    if (!holdPieceData) {
        holdPieceData = currentData;
        playerReset();
    } else {
        const temp = currentData;
        spawnPiece(holdPieceData);
        holdPieceData = temp;
        if (collide(arena, player)) triggerGameOver();
    }
    drawPreview(holdContext, holdPieceData);
    canHold = false;
}

// Tスピンにも対応したシンプルな壁・床蹴り付き回転
function playerRotate(dir: number) {
    const wasGrounded = isGrounded();
    const origX = player.pos.x;
    const origY = player.pos.y;

    rotate(player.matrix, dir);

    const kicks = [
        [0, 0],
        [-1, 0],
        [1, 0],
        [0, 1],
        [-1, 1],
        [1, 1],
        [0, -1],
        [-2, 0],
        [2, 0]
    ];

    for (const [kx, ky] of kicks) {
        player.pos.x = origX + kx;
        player.pos.y = origY + ky;
        if (!collide(arena, player)) {
            player.lastActionWasRotate = true;
            resetLockDelay(wasGrounded);
            return;
        }
    }

    rotate(player.matrix, -dir);
    player.pos.x = origX;
    player.pos.y = origY;
}

function rotate(matrix: Matrix, dir: number) {
    for (let y = 0; y < matrix.length; ++y) {
        for (let x = 0; x < y; ++x) {
            [matrix[x][y], matrix[y][x]] = [matrix[y][x], matrix[x][y]];
        }
    }
    if (dir > 0) {
        matrix.forEach(row => row.reverse());
    } else {
        matrix.reverse();
    }
}

let dropCounter = 0;
let lastTime = 0;

function canPlay() {
    return isStarted && !isGameOver && !isPaused && !isHelpOpen && !settingsModal.open && !document.hidden;
}

function clearHeldControls() {
    heldControls.clear();
    for (const button of activePointers.values()) button.classList.remove('is-held');
    activePointers.clear();
    heldDirection = 0;
    horizontalWait = 0;
    softDropWait = 0;
}

function setHorizontalDirection(direction: number) {
    heldDirection = direction;
    horizontalWait = MOVE_TIMINGS[settings.speed].das;
    if (direction !== 0) playerMove(direction);
}

function isControlHeld(control: RepeatControl) {
    for (const held of heldControls.values()) {
        if (held === control) return true;
    }
    return false;
}

function pressControl(code: string, source?: string) {
    if (!canPlay()) return;
    if (code === 'ArrowLeft' || code === 'ArrowRight' || code === 'ArrowDown') {
        const alreadyHeld = isControlHeld(code);
        if (source !== undefined) heldControls.set(source, code);
        if (alreadyHeld) return;
        if (code === 'ArrowDown') {
            softDropWait = SOFT_DROP_INTERVAL;
            playerDrop(true);
        } else {
            const direction = code === 'ArrowLeft' ? -1 : 1;
            if (source === undefined) playerMove(direction);
            else setHorizontalDirection(direction);
        }
    } else if (code === 'Space') {
        playerHardDrop();
    } else if (code === 'ArrowUp' || code === 'KeyX') {
        playerRotate(1);
    } else if (code === 'KeyZ') {
        playerRotate(-1);
    } else if (code === 'KeyC' || code === 'ShiftLeft' || code === 'ShiftRight') {
        playerHold();
    }
}

function releaseControl(source: string) {
    const code = heldControls.get(source);
    if (!code) return;
    heldControls.delete(source);
    if (!canPlay() || isControlHeld(code)) return;
    if (code === 'ArrowLeft' && heldDirection === -1) {
        setHorizontalDirection(isControlHeld('ArrowRight') ? 1 : 0);
    } else if (code === 'ArrowRight' && heldDirection === 1) {
        setHorizontalDirection(isControlHeld('ArrowLeft') ? -1 : 0);
    }
}

function updateHeldControls(delta: number) {
    if (heldDirection !== 0) {
        horizontalWait -= delta;
        while (horizontalWait <= 0) {
            playerMove(heldDirection);
            horizontalWait += MOVE_TIMINGS[settings.speed].arr;
        }
    }
    if (isControlHeld('ArrowDown')) {
        softDropWait -= delta;
        while (softDropWait <= 0) {
            playerDrop(true);
            softDropWait += SOFT_DROP_INTERVAL;
        }
    }
}

function syncGameLoop() {
    if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }
    clearHeldControls();
    const playing = canPlay();
    for (const button of padButtons) button.disabled = !playing;
    padPause.disabled = !isStarted || isGameOver || isHelpOpen || settingsModal.open;
    padPause.textContent = isPaused ? '再開' : '一時停止';
    if (playing) {
        lastTime = performance.now();
        SFX.music.resume();
        animationFrameId = requestAnimationFrame(update);
    } else {
        SFX.music.pause();
    }
}

function update(time: number) {
    animationFrameId = null;
    if (!canPlay()) return;

    const deltaTime = Math.max(0, time - lastTime);
    lastTime = time;

    if (isGrounded()) {
        lockElapsed += deltaTime;
    }
    updateHeldControls(Math.min(deltaTime, 100));
    if (isGrounded() && lockElapsed >= LOCK_DELAY) {
        handlePieceLocked();
    } else {
        dropCounter += deltaTime;
        if (dropCounter >= dropInterval) {
            dropCounter = 0;
            playerDrop();
        }
    }

    draw(deltaTime);
    drawNextQueue();
    if (holdPieceData) drawPreview(holdContext, holdPieceData);
    if (canPlay()) {
        SFX.music.update(isArenaInPinch(arena));
        animationFrameId = requestAnimationFrame(update);
    }
}

function togglePause() {
    if (!isStarted || isGameOver || isHelpOpen || settingsModal.open) return;
    isPaused = !isPaused;
    SFX.pause(isPaused);
    getElement('pause-screen').style.display = isPaused ? 'flex' : 'none';
    syncGameLoop();
}

function showTitleScreen() {
    isStarted = false;
    syncGameLoop();
    isPaused = false;
    isGameOver = false;
    score = 0;
    totalLines = 0;
    level = 1;
    comboCount = 0;
    comboGraceLeft = 0;
    arena.forEach(row => row.fill(0));
    clearFlashEffects = [];
    floatingTexts = [];
    boardEffects.reset();
    drawPreview(holdContext, null);
    nextContext.fillStyle = '#111';
    nextContext.fillRect(0, 0, 5, 14);
    draw();

    getElement('current-mode-label').innerText = '未選択';
    getElement('current-mode-label').style.color = '#0DFF72';
    refreshAllModeBestBadges();
    updateStats(false);
    updateGarbageUI();
    getElement('pause-screen').style.display = 'none';
    getElement('gameover-screen').style.display = 'none';
    getElement('start-screen').style.display = 'flex';
}

function startGame(selectedMode: Mode) {
    assistMode = selectedMode;
    highScore = getModeHighScore(assistMode);

    const badge = getElement('current-mode-label');
    badge.innerText = MODE_NAMES[assistMode];
    badge.style.color = MODE_COLORS[assistMode];

    getElement('start-screen').style.display = 'none';
    SFX.gameStart();
    resetGame();
}

function resetGame() {
    arena.forEach(row => row.fill(0));
    score = 0;
    highScore = getModeHighScore(assistMode);
    bestAtStart = highScore;
    totalLines = 0;
    maxCombo = 0;
    tSpins = 0;
    gemsCleared = 0;
    level = 1;
    comboCount = 0;
    comboGraceLeft = 0;
    piecesPlacedCount = 0;
    nextGarbageLines = rollGarbageLines();
    currentGarbageHoleX = Math.floor(Math.random() * COLS);
    sameGarbageHoleCount = 0;
    isGameOver = false;
    isPaused = false;
    isStarted = true;
    holdPieceData = null;
    pieceBag = [];
    nextQueue = [];
    recentHistory = [];
    clearFlashEffects = [];
    floatingTexts = [];
    boardEffects.reset();
    updateStats(false);
    updateGarbageUI();
    drawPreview(holdContext, null);
    getElement('pause-screen').style.display = 'none';
    getElement('gameover-screen').style.display = 'none';
    playerReset();
    SFX.music.start();
    syncGameLoop();
    draw();
}

const colors = [
    '',
    '#FF0D72',
    '#0DC2FF',
    '#0DFF72',
    '#F538FF',
    '#FF8E0D',
    '#FFE138',
    '#3877FF',
    '#7A7A7A',
];

function setTouchControls(enabled: boolean) {
    if (document.body.classList.contains('touch-controls') === enabled) return;
    document.body.classList.toggle('touch-controls', enabled);
    clearHeldControls();
}

setTouchControls(coarsePointer.matches);
coarsePointer.addEventListener('change', event => setTouchControls(event.matches));
document.addEventListener('click', event => {
    if (event instanceof PointerEvent && event.pointerType === 'touch') setTouchControls(true);
    if (event instanceof PointerEvent && event.pointerType === 'mouse' && !coarsePointer.matches &&
        event.target instanceof Node && !virtualPad.contains(event.target)) {
        setTouchControls(false);
    }
});

for (const button of padButtons) {
    const code = button.dataset.control!;
    button.addEventListener('pointerdown', event => {
        if (event.button !== 0 || !canPlay()) return;
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        activePointers.set(event.pointerId, button);
        button.classList.add('is-held');
        pressControl(code, `pointer:${event.pointerId}`);
    });
    const endPress = (event: PointerEvent) => {
        if (!activePointers.delete(event.pointerId)) return;
        if (![...activePointers.values()].includes(button)) button.classList.remove('is-held');
        releaseControl(`pointer:${event.pointerId}`);
    };
    button.addEventListener('pointerup', endPress);
    button.addEventListener('pointercancel', endPress);
    button.addEventListener('lostpointercapture', endPress);
    button.addEventListener('click', event => {
        if (event.detail === 0) pressControl(code);
    });
}
virtualPad.addEventListener('contextmenu', event => event.preventDefault());
padPause.addEventListener('click', togglePause);

document.addEventListener('keydown', event => {
    if (settingsModal.open || event.target instanceof HTMLAnchorElement ||
        event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement ||
        event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target instanceof Node && virtualPad.contains(event.target) && event.code === 'Space') return;

    if (event.code === 'KeyH' || event.key === '?') {
        if (event.repeat) return;
        if (isHelpOpen) {
            closeHelpModal();
        } else {
            openHelpModal();
        }
        return;
    }

    if (isHelpOpen) {
        if (!event.repeat && ['Escape', 'Enter', 'Space'].includes(event.code)) {
            event.preventDefault();
            closeHelpModal();
        }
        return;
    }

    // 説明や設定を閉じる Esc と区別し、プレイ中や結果画面では同じモードでやり直す。
    if (isStarted && event.key === 'Escape') {
        event.preventDefault();
        if (!event.repeat) restartGame();
        return;
    }
    if (isStarted && !isGameOver && event.key === 'Enter') {
        event.preventDefault();
        if (!event.repeat) togglePause();
        return;
    }

    if (!canPlay()) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
        event.preventDefault();
    }
    if (event.repeat) return;

    pressControl(event.code, `key:${event.code}`);
});

document.addEventListener('keyup', event => releaseControl(`key:${event.code}`));
window.addEventListener('blur', clearHeldControls);
document.addEventListener('visibilitychange', syncGameLoop);

// Esc と結果画面のボタンで、同じように盤面と得点をリセットする。
function restartGame() {
    SFX.gameStart();
    resetGame();
}
getElement('restart-btn').addEventListener('click', restartGame);

for (const mode of ALL_MODES) {
    document.querySelector(`[data-mode="${mode}"]`)?.addEventListener('click', () => startGame(mode));
}

document.querySelectorAll('[data-action="help"]').forEach(button => {
    button.addEventListener('click', openHelpModal);
});
document.querySelector('[data-action="resume"]')?.addEventListener('click', togglePause);
document.querySelectorAll('[data-action="title"]').forEach(button => {
    button.addEventListener('click', showTitleScreen);
});

showTitleScreen();
