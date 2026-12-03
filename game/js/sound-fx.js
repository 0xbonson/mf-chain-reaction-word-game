/**
 * Zero-asset procedural Web Audio feedback for tile clicks, valid chain links,
 * seed shifts, wrong-word penalties, and round completion.
 */

let audioCtx = null;
let soundEnabled = true;

function getContext() {
  if (!soundEnabled || typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, duration, type = 'sine', gainPeak = 0.08, delay = 0) {
  const ctx = getContext();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/** Toggle procedural audio on or off. */
export function setSoundEnabled(enabled) {
  soundEnabled = Boolean(enabled);
}

/** Return whether sound effects are currently enabled. */
export function isSoundEnabled() {
  return soundEnabled;
}

/** Crisp ascending chime when the player lands a valid chain word. */
export function playValidChime(chainCount = 1) {
  const base = 440 + Math.min(chainCount, 8) * 28;
  playTone(base, 0.11, 'triangle', 0.09, 0);
  playTone(base * 1.25, 0.16, 'triangle', 0.09, 0.07);
}

/** Short bright triad when a seed's chain completes and shifts to a new seed. */
export function playSeedShiftChime() {
  playTone(523.25, 0.1, 'triangle', 0.08, 0);
  playTone(659.25, 0.1, 'triangle', 0.08, 0.07);
  playTone(783.99, 0.18, 'triangle', 0.09, 0.14);
}

/** Low double buzz when a word violates a rule and costs 3 seconds. */
export function playPenaltyBuzz() {
  playTone(170, 0.12, 'sawtooth', 0.06, 0);
  playTone(135, 0.16, 'sawtooth', 0.06, 0.09);
}

/** Subtle alert tone when The Typer scores a turn first. */
export function playTyperAlert() {
  playTone(349.23, 0.09, 'sine', 0.06, 0);
  playTone(293.66, 0.12, 'sine', 0.06, 0.07);
}

/** Round-end fanfare. */
export function playGameOverChime(won) {
  if (won) {
    playTone(523.25, 0.12, 'triangle', 0.09, 0);
    playTone(659.25, 0.12, 'triangle', 0.09, 0.1);
    playTone(783.99, 0.16, 'triangle', 0.09, 0.2);
    playTone(1046.5, 0.28, 'triangle', 0.1, 0.32);
  } else {
    playTone(392.0, 0.14, 'sine', 0.07, 0);
    playTone(329.63, 0.24, 'sine', 0.07, 0.12);
  }
}
