/**
 * Built-in AI opponent ("The Typer") with configurable speed ratings
 * and live character-by-character typing progress.
 */

export const TYPER_SPEEDS = {
  relaxed: { id: 'relaxed', label: 'Relaxed', ratingText: '9.0s avg', baseSeconds: 9.0, jitterSeconds: 1.4 },
  normal: { id: 'normal', label: 'Normal', ratingText: '6.5s avg', baseSeconds: 6.5, jitterSeconds: 1.0 },
  blitz: { id: 'blitz', label: 'Blitz', ratingText: '4.2s avg', baseSeconds: 4.2, jitterSeconds: 0.7 },
};

/** Return normalized speed profile object for a speed key. */
export function getSpeedProfile(speedId) {
  return TYPER_SPEEDS[speedId] ?? TYPER_SPEEDS.normal;
}

/**
 * Plan the opponent's next word strike for the active turn.
 * Returns null if no valid move exists (caller will advance seed).
 */
export function planTyperTurn(validMoves, speedId, rng) {
  if (!validMoves || validMoves.length === 0) return null;
  const profile = getSpeedProfile(speedId);
  const wordIndex = Math.floor(rng() * validMoves.length);
  const targetWord = validMoves[wordIndex];
  const offset = (rng() * 2 - 1) * profile.jitterSeconds;
  const durationSeconds = Math.max(2.6, Number((profile.baseSeconds + offset).toFixed(2)));
  return {
    targetWord,
    durationSeconds,
    elapsedSeconds: 0,
  };
}

/**
 * Compute live visual typing state for The Typer.
 * Reveals up to (word.length - 1) letters before completing the strike.
 */
export function getTyperPreview(typerTurn) {
  if (!typerTurn) {
    return { progress: 0, display: 'Waiting...', ready: false };
  }
  const ratio = Math.min(1, Math.max(0, typerTurn.elapsedSeconds / typerTurn.durationSeconds));
  const word = typerTurn.targetWord;
  const revealedCount = ratio >= 1 ? word.length : Math.min(word.length - 1, Math.floor(ratio * word.length));
  const chars = [];
  for (let i = 0; i < word.length; i++) {
    chars.push(i < revealedCount ? word[i] : '_');
  }
  return {
    progress: ratio,
    display: chars.join(' '),
    ready: ratio >= 1,
  };
}
