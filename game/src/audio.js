// Tiny WebAudio synth: no audio files, everything is generated.
// A soft plucked-string loop for music plus one-shot effects.

let ctx = null;
let master = null;
let musicTimer = null;
let step = 0;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    startMusic();
  } catch (e) { /* audio is optional */ }
}

function tone(freq, dur, type, vol, when = 0, slideTo = null) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(vol, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(master);
  osc.start(t); osc.stop(t + dur + 0.05);
}

// Pentatonic pluck pattern over a slow bass — a vale-sized folk loop.
const MELODY = [523.25, 587.33, 659.25, 783.99, 659.25, 587.33, 523.25, 440.0,
                523.25, 659.25, 783.99, 880.0, 783.99, 659.25, 587.33, 523.25];
const BASS = [130.81, 196.0, 174.61, 196.0];

function startMusic() {
  if (musicTimer) return;
  musicTimer = setInterval(() => {
    if (!ctx || ctx.state !== 'running') return;
    const note = MELODY[step % MELODY.length];
    tone(note, 0.55, 'triangle', 0.055);
    if (step % 4 === 0) tone(BASS[(step / 4) % BASS.length | 0], 1.6, 'sine', 0.07);
    if (step % 8 === 6) tone(note * 2, 0.3, 'sine', 0.02, 0.09);
    step++;
  }, 330);
}

export const sfx = {
  pickup() { tone(880, 0.18, 'sine', 0.12); tone(1318.5, 0.28, 'sine', 0.1, 0.08); },
  deliver() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.4, 'triangle', 0.12, i * 0.09)); },
  coin() { tone(1567.98, 0.12, 'square', 0.035); tone(2093, 0.22, 'square', 0.03, 0.06); },
  bell() { tone(1174.66, 0.9, 'sine', 0.09); tone(1760, 0.6, 'sine', 0.04, 0.02); },
  talk() { tone(659.25, 0.09, 'sine', 0.06); },
  mount() { tone(392, 0.15, 'triangle', 0.09, 0, 587.33); },
  splash() { tone(300, 0.25, 'sine', 0.05, 0, 140); },
  swing() { tone(1150, 0.14, 'sawtooth', 0.028, 0, 320); },
  hit() { tone(210, 0.13, 'square', 0.07, 0, 90); tone(720, 0.1, 'triangle', 0.06, 0.02, 420); },
  pop() { tone(420, 0.18, 'sine', 0.1, 0, 980); },
};
