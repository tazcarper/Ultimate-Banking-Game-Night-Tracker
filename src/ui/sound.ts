// Tiny synthesized sound effects (no audio files) plus haptics where supported.
let ctx: AudioContext | null = null;
let muted = (() => {
  try {
    return localStorage.getItem('monopoly-banker-muted') === '1';
  } catch {
    return false;
  }
})();

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try {
    localStorage.setItem('monopoly-banker-muted', m ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.12) {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  const t = ctx.currentTime + start;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export type Sfx = 'tap' | 'coin' | 'kaching' | 'up' | 'down' | 'fanfare' | 'jail' | 'error' | 'bid' | 'tick' | 'win' | 'step' | 'thud' | 'pick' | 'pop' | 'honk' | 'horn' | 'clank' | 'click' | 'screech' | 'party';

export function play(sfx: Sfx) {
  if (sfx !== 'tick' && sfx !== 'step' && 'vibrate' in navigator) navigator.vibrate?.(sfx === 'error' ? [30, 40, 30] : sfx === 'fanfare' || sfx === 'win' ? [20, 30, 60] : 12);
  if (muted) return;
  try {
    ctx ||= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    return;
  }
  switch (sfx) {
    case 'tap': tone(660, 0, 0.06, 'triangle', 0.06); break;
    case 'tick': tone(900, 0, 0.05, 'square', 0.04); break;
    case 'bid': tone(523, 0, 0.08, 'triangle'); tone(784, 0.06, 0.1, 'triangle'); break;
    case 'coin': tone(988, 0, 0.08, 'square', 0.05); tone(1319, 0.07, 0.18, 'square', 0.05); break;
    case 'kaching': [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.06, 0.2, 'triangle')); break;
    case 'up': [440, 554, 659].forEach((f, i) => tone(f, i * 0.05, 0.15, 'sine')); break;
    case 'down': [659, 554, 440].forEach((f, i) => tone(f, i * 0.05, 0.15, 'sine')); break;
    case 'jail': tone(196, 0, 0.25, 'sawtooth', 0.06); tone(147, 0.2, 0.35, 'sawtooth', 0.06); break;
    case 'error': tone(220, 0, 0.12, 'square', 0.05); tone(196, 0.12, 0.16, 'square', 0.05); break;
    case 'fanfare': [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.3, 'triangle', 0.1)); break;
    case 'step': tone(520 + Math.random() * 120, 0, 0.04, 'triangle', 0.03); break;
    case 'thud': tone(110, 0, 0.18, 'sine', 0.22); tone(70, 0.02, 0.25, 'sine', 0.18); break;
    case 'pop': tone(380 + Math.random() * 160, 0, 0.07, 'sine', 0.12); tone(760, 0.02, 0.05, 'triangle', 0.04); break;
    case 'honk': tone(392, 0, 0.09, 'square', 0.05); tone(392, 0.13, 0.12, 'square', 0.05); tone(494, 0, 0.09, 'square', 0.03); tone(494, 0.13, 0.12, 'square', 0.03); break;
    case 'horn': tone(110, 0, 0.55, 'sawtooth', 0.05); tone(165, 0, 0.55, 'sine', 0.06); break;
    case 'clank': tone(180, 0, 0.12, 'square', 0.06); tone(1240, 0, 0.18, 'triangle', 0.05); tone(1710, 0.01, 0.12, 'triangle', 0.03); break;
    case 'click': tone(2200, 0, 0.025, 'square', 0.05); tone(1400, 0.04, 0.03, 'square', 0.04); break;
    case 'screech': [1800, 1650, 1900, 1700].forEach((f, i) => tone(f, i * 0.07, 0.12, 'sawtooth', 0.012)); break;
    case 'party': [392, 523, 659, 523, 440, 587, 698, 587, 494, 659, 784, 659, 1047].forEach((f, i) => { tone(f, i * 0.217, 0.16, 'triangle', 0.045); if (i % 2 === 0) tone(f / 4, i * 0.217, 0.14, 'sine', 0.07); }); break;
    case 'pick': [660, 880, 1175].forEach((f, i) => tone(f, i * 0.05, 0.12, 'triangle', 0.08)); break;
    case 'win': [392, 523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.12, 0.45, 'triangle', 0.1)); break;
  }
}
