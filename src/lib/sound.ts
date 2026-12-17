/**
 * Efek suara sintetis (Web Audio API) - tanpa file audio eksternal.
 */
let ctx: AudioContext | null = null;
let enabled = true;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!ctx) ctx = new Ctx();
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

function tone(freq: number, durationMs: number, type: OscillatorType, volume: number, slideTo?: number) {
  if (!enabled) return;
  const c = getCtx();
  if (!c) return;
  const now = c.currentTime;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + durationMs / 1000);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);
  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(now);
  osc.stop(now + durationMs / 1000 + 0.02);
}

export function setSoundEnabled(value: boolean) {
  enabled = value;
}

export function isSoundEnabled() {
  return enabled;
}

export function playTap() {
  tone(320, 35, 'square', 0.025);
}

export function playCorrect(combo: number) {
  const base = 520 + Math.min(combo, 12) * 35;
  tone(base, 90, 'sine', 0.07, base * 1.25);
}

export function playWrong() {
  tone(180, 140, 'triangle', 0.05, 120);
}

export function playFanfare() {
  if (!enabled) return;
  const c = getCtx();
  if (!c) return;
  [523, 659, 784, 1047].forEach((f, i) => {
    window.setTimeout(() => tone(f, 140, 'sine', 0.06), i * 90);
  });
}

export function playTick() {
  tone(880, 40, 'square', 0.03);
}
