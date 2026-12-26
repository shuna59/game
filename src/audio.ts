interface SafariWindow extends Window {
    webkitAudioContext?: typeof AudioContext;
}

interface ToneOptions {
    freq: number;
    endFreq?: number | null;
    type?: OscillatorType;
    duration?: number;
    delay?: number;
    vol?: number;
    attack?: number;
}

interface NoiseOptions {
    duration?: number;
    delay?: number;
    vol?: number;
    filterFreq?: number;
    filterType?: BiquadFilterType;
}

export const SFX = (() => {
    let ctx: AudioContext | null = null;
    let masterGain: GainNode | null = null;
    let compressor: DynamicsCompressorNode | null = null;
    let noiseBuffer: AudioBuffer | null = null;
    let enabled = true;
    let volume = 0.75;
    let musicGain: GainNode | null = null;
    let musicVolume = 0.4;
    let musicPlaying = false;
    let musicStep = 0;
    let nextMusicNote = 0;

    const melody = [
        76, 0, 79, 81, 79, 76, 74, 0,
        72, 76, 81, 0, 84, 81, 76, 0,
        74, 77, 81, 0, 77, 74, 72, 0,
        71, 74, 79, 77, 74, 71, 74, 0,
    ];
    const bass = [48, 45, 50, 43];

    function init() {
        if (!ctx) {
            const AudioContextClass = window.AudioContext || (window as SafariWindow).webkitAudioContext;
            if (!AudioContextClass) return;
            ctx = new AudioContextClass();

            compressor = ctx.createDynamicsCompressor();
            compressor.threshold.setValueAtTime(-16, ctx.currentTime);
            compressor.knee.setValueAtTime(18, ctx.currentTime);
            compressor.ratio.setValueAtTime(8, ctx.currentTime);
            compressor.attack.setValueAtTime(0.003, ctx.currentTime);
            compressor.release.setValueAtTime(0.15, ctx.currentTime);

            masterGain = ctx.createGain();
            masterGain.gain.setValueAtTime(enabled ? volume : 0, ctx.currentTime);

            compressor.connect(masterGain);
            masterGain.connect(ctx.destination);

            musicGain = ctx.createGain();
            musicGain.gain.value = 0;
            musicGain.connect(ctx.destination);

            const bufferSize = ctx.sampleRate * 0.5;
            noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
            const data = noiseBuffer.getChannelData(0);
            for (let i = 0; i < bufferSize; i++) {
                data[i] = Math.random() * 2 - 1;
            }
        }
        if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => {});
        }
    }

    function setMusicGain() {
        if (ctx && musicGain) {
            musicGain.gain.setTargetAtTime(musicPlaying ? musicVolume : 0, ctx.currentTime, 0.012);
        }
    }

    function playMusicNote(context: AudioContext, output: GainNode, note: number, time: number,
        duration: number, type: OscillatorType, volume: number) {
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        oscillator.type = type;
        oscillator.frequency.value = 440 * 2 ** ((note - 69) / 12);
        envelope.gain.setValueAtTime(0.0001, time);
        envelope.gain.linearRampToValueAtTime(volume, time + 0.006);
        envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
        oscillator.connect(envelope).connect(output);
        oscillator.start(time);
        oscillator.stop(time + duration);
    }

    function playTone({ freq, endFreq = null, type = 'triangle', duration = 0.1, delay = 0, vol = 0.25, attack = 0.005 }: ToneOptions) {
        if (!enabled) return;
        init();
        if (!ctx || !compressor) return;
        const t = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(freq, t);
        if (endFreq !== null) {
            osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
        }

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(vol, t + attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

        osc.connect(gain);
        gain.connect(compressor);

        osc.start(t);
        osc.stop(t + duration + 0.01);
    }

    function playNoise({ duration = 0.08, delay = 0, vol = 0.2, filterFreq = 1200, filterType = 'bandpass' }: NoiseOptions = {}) {
        if (!enabled) return;
        init();
        if (!ctx || !compressor) return;
        const t = ctx.currentTime + delay;
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = filterType;
        filter.frequency.setValueAtTime(filterFreq, t);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(vol, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(compressor);

        src.start(t);
        src.stop(t + duration + 0.01);
    }

    return {
        unlock: init,
        music: {
            setVolume(value: number) {
                musicVolume = value;
                setMusicGain();
            },
            start() {
                init();
                musicStep = 0;
                musicPlaying = true;
                setMusicGain();
            },
            pause() {
                musicPlaying = false;
                setMusicGain();
            },
            resume() {
                musicPlaying = true;
                setMusicGain();
            },
            update(inPinch: boolean) {
                if (!ctx || !musicGain || !musicPlaying || musicVolume === 0 || ctx.state !== 'running') return;
                const now = ctx.currentTime;
                const stepLength = 60 / (128 * (inPinch ? 1.25 : 1) * 2);
                if (nextMusicNote < now) nextMusicNote = now + 0.01;
                while (nextMusicNote < now + 0.12) {
                    const note = melody[musicStep];
                    if (note > 0) {
                        playMusicNote(ctx, musicGain, note, nextMusicNote, stepLength * 0.82, 'square', 0.055);
                    }
                    if (musicStep % 2 === 0) {
                        const root = bass[Math.floor(musicStep / 8)];
                        playMusicNote(ctx, musicGain, root + (musicStep % 4 === 2 ? 12 : 0),
                            nextMusicNote, stepLength * 1.35, 'triangle', 0.12);
                    }
                    musicStep = (musicStep + 1) % melody.length;
                    nextMusicNote += stepLength;
                }
            },
        },
        setEnabled(val: boolean) {
            enabled = val;
            if (masterGain && ctx) {
                masterGain.gain.setValueAtTime(enabled ? volume : 0, ctx.currentTime);
            }
        },
        setVolume(val: number) {
            volume = Math.max(0, Math.min(1, val));
            if (masterGain && ctx && enabled) {
                masterGain.gain.setValueAtTime(volume, ctx.currentTime);
            }
        },
        move() {
            playTone({ freq: 420, endFreq: 520, type: 'triangle', duration: 0.045, vol: 0.18 });
        },
        softDrop() {
            playTone({ freq: 260, endFreq: 210, type: 'sine', duration: 0.035, vol: 0.14 });
        },
        rotate() {
            playTone({ freq: 380, endFreq: 740, type: 'sine', duration: 0.075, vol: 0.24 });
            playTone({ freq: 570, endFreq: 920, type: 'triangle', duration: 0.06, delay: 0.015, vol: 0.14 });
        },
        // シンプルな単音の着地音に戻したサウンド
        lock() {
            playTone({ freq: 200, endFreq: 100, type: 'sine', duration: 0.07, vol: 0.24 });
        },
        hardDrop() {
            playTone({ freq: 260, endFreq: 95, type: 'triangle', duration: 0.085, vol: 0.28 });
        },
        hold() {
            playTone({ freq: 440, endFreq: 330, type: 'triangle', duration: 0.06, vol: 0.22 });
            playTone({ freq: 330, endFreq: 587, type: 'triangle', duration: 0.08, delay: 0.055, vol: 0.24 });
        },
        lineClear(lines: number) {
            if (lines === 1) {
                playTone({ freq: 523.25, type: 'triangle', duration: 0.14, vol: 0.28 });
                playTone({ freq: 659.25, type: 'triangle', duration: 0.22, delay: 0.06, vol: 0.30 });
            } else if (lines === 2) {
                const notes = [523.25, 659.25, 783.99];
                notes.forEach((f, i) => {
                    playTone({ freq: f, type: 'triangle', duration: 0.22, delay: i * 0.055, vol: 0.28 });
                });
            } else if (lines === 3) {
                const notes = [523.25, 659.25, 783.99, 1046.50];
                notes.forEach((f, i) => {
                    playTone({ freq: f, type: 'triangle', duration: 0.26, delay: i * 0.05, vol: 0.30 });
                    playTone({ freq: f * 0.5, type: 'sine', duration: 0.26, delay: i * 0.05, vol: 0.18 });
                });
            } else {
                const fanfare = [523.25, 659.25, 783.99, 1046.50, 1318.51, 1567.98];
                fanfare.forEach((f, i) => {
                    playTone({ freq: f, type: 'triangle', duration: 0.32, delay: i * 0.045, vol: 0.30 });
                    playTone({ freq: f * 0.5, type: 'sawtooth', duration: 0.28, delay: i * 0.045, vol: 0.12 });
                });
                playNoise({ duration: 0.25, delay: 0.05, vol: 0.18, filterFreq: 3200, filterType: 'highpass' });
            }
        },
        tSpin() {
            const notes = [440, 554.37, 659.25, 880, 1108.73];
            notes.forEach((f, i) => {
                playTone({ freq: f, type: 'triangle', duration: 0.24, delay: i * 0.04, vol: 0.28 });
            });
        },
        combo(count: number) {
            const baseFreq = Math.min(1200, 520 + (count - 2) * 75);
            playTone({ freq: baseFreq, endFreq: baseFreq * 1.25, type: 'sine', duration: 0.14, delay: 0.08, vol: 0.24 });
        },
        gemClear() {
            const sparkle = [783.99, 987.77, 1174.66, 1567.98, 1975.53, 2349.32];
            sparkle.forEach((f, i) => {
                playTone({ freq: f, type: 'sine', duration: 0.32, delay: i * 0.04, vol: 0.26 });
                playTone({ freq: f * 0.75, type: 'triangle', duration: 0.28, delay: i * 0.04, vol: 0.16 });
            });
            playTone({ freq: 160, endFreq: 55, type: 'sawtooth', duration: 0.25, vol: 0.24 });
            playNoise({ duration: 0.22, vol: 0.22, filterFreq: 2800, filterType: 'highpass' });
        },
        perfectClear() {
            [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((freq, index) => {
                playTone({ freq, type: 'triangle', duration: 0.38, delay: index * 0.075, vol: 0.26 });
            });
        },
        levelUp() {
            const melody = [
                { f: 587.33, d: 0.09, t: 0.00 },
                { f: 739.99, d: 0.09, t: 0.08 },
                { f: 880.00, d: 0.09, t: 0.16 },
                { f: 1174.66, d: 0.30, t: 0.24 }
            ];
            melody.forEach(n => {
                playTone({ freq: n.f, type: 'triangle', duration: n.d, delay: n.t, vol: 0.26 });
            });
        },
        garbageRise() {
            playNoise({ duration: 0.18, vol: 0.28, filterFreq: 320, filterType: 'lowpass' });
            playTone({ freq: 140, endFreq: 65, type: 'sawtooth', duration: 0.18, vol: 0.28 });
            playTone({ freq: 110, endFreq: 50, type: 'square', duration: 0.22, delay: 0.11, vol: 0.24 });
        },
        gameStart() {
            const notes = [523.25, 659.25, 783.99, 1046.50];
            notes.forEach((f, i) => {
                playTone({ freq: f, type: 'triangle', duration: 0.14, delay: i * 0.065, vol: 0.25 });
            });
        },
        pause(paused: boolean) {
            if (paused) {
                playTone({ freq: 660, type: 'sine', duration: 0.07, vol: 0.2 });
                playTone({ freq: 440, type: 'sine', duration: 0.10, delay: 0.06, vol: 0.2 });
            } else {
                playTone({ freq: 440, type: 'sine', duration: 0.07, vol: 0.2 });
                playTone({ freq: 660, type: 'sine', duration: 0.10, delay: 0.06, vol: 0.2 });
            }
        },
        gameOver() {
            const notes = [
                { f: 493.88, d: 0.18, t: 0.00 },
                { f: 466.16, d: 0.18, t: 0.16 },
                { f: 440.00, d: 0.18, t: 0.32 },
                { f: 392.00, end: 261.63, d: 0.55, t: 0.48 }
            ];
            notes.forEach(n => {
                playTone({
                    freq: n.f,
                    endFreq: n.end || null,
                    type: 'sawtooth',
                    duration: n.d,
                    delay: n.t,
                    vol: 0.22
                });
            });
        }
    };
})();
