/**
 * Round state machine, deterministic seeded PRNG, 60-second clock,
 * chain tracking, word-button choice builder, and screenshot state presets.
 */

import { DICTIONARY, SEED_PUZZLES } from './lexicon.js';
import { getSpeedProfile, planTyperTurn } from './typer-bot.js';
import { describeEdit, editDistance, evaluateMove, findValidMoves, normalizeWord } from './word-rules.js';

export const ROUND_SECONDS = 60;
export const PENALTY_SECONDS = 3;

/** Mulberry32 deterministic PRNG for reproducible rounds and screenshot states. */
export function createRng(seedValue = 1) {
  let state = (Number(seedValue) || 1) >>> 0;
  return function nextRandom() {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shuffle an array copy using the provided PRNG. */
function shuffle(items, rng) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/** Pick the next Seed Puzzle matching `startLetter`, avoiding recently played seeds. */
export function pickNextPuzzle(startLetter, recentSeeds, rng) {
  const empty = new Set();
  const matching = SEED_PUZZLES.filter((puzzle) => {
    if (recentSeeds.has(puzzle.seed)) return false;
    return findValidMoves(puzzle.seed, puzzle.requiredLetter, startLetter, empty, DICTIONARY).length >= 1;
  });

  if (matching.length > 0) {
    // Prefer seeds with 2+ valid continuations for richer chains.
    const rich = matching.filter(
      (p) => findValidMoves(p.seed, p.requiredLetter, startLetter, empty, DICTIONARY).length >= 2,
    );
    const pool = rich.length > 0 ? rich : matching;
    return { puzzle: pool[Math.floor(rng() * pool.length)], keepLink: true };
  }

  const anyFresh = SEED_PUZZLES.filter((p) => !recentSeeds.has(p.seed));
  const fallbackPool = anyFresh.length > 0 ? anyFresh : SEED_PUZZLES;
  return { puzzle: fallbackPool[Math.floor(rng() * fallbackPool.length)], keepLink: false };
}

/**
 * Build 5 clickable Word Buttons (up to 2 valid solutions + realistic near-miss decoys)
 * so mouse-only players can play by spotting legal 1-edit words.
 */
export function buildWordChoices(turn, rng) {
  const validMoves = findValidMoves(
    turn.seed,
    turn.requiredLetter,
    turn.startLetter,
    turn.usedWords,
    DICTIONARY,
  );
  const pickedValid = shuffle(validMoves, rng).slice(0, 2);
  const chosen = new Set(pickedValid);

  const decoyPool = [];
  for (const word of DICTIONARY) {
    if (word.length < 4 || word === turn.seed || turn.usedWords.has(word) || chosen.has(word)) continue;
    const dist = editDistance(turn.seed, word);
    const matchesStart = !turn.startLetter || word[0] === turn.startLetter;
    const hasReq = word.includes(turn.requiredLetter);
    // Near-miss decoys: 1 edit missing a constraint, or 2 edits matching start/required letter.
    if ((dist === 1 && (!matchesStart || !hasReq)) || (dist === 2 && matchesStart && hasReq)) {
      decoyPool.push(word);
    }
  }

  const decoys = shuffle(decoyPool, rng).slice(0, Math.max(0, 5 - pickedValid.length));
  return shuffle([...pickedValid, ...decoys], rng);
}

/** Create initial state on the How-To-Play screen. */
export function createInitialState(speedId = 'normal', rngSeed = Date.now()) {
  const profile = getSpeedProfile(speedId);
  return {
    phase: 'howto',
    rngSeed: Number(rngSeed) || 1,
    rng: createRng(rngSeed),
    speedId: profile.id,
    timeLeft: ROUND_SECONDS,
    playerScore: 0,
    typerScore: 0,
    currentStreak: 0,
    bestStreak: 0,
    bestChain: [],
    currentPlayerRun: [],
    chainHistory: [],
    usedWordsOnSeed: new Set(),
    recentSeeds: new Set(),
    seed: 'STARE',
    requiredLetter: 'T',
    startLetter: null,
    starterNote: SEED_PUZZLES[0].starterNote,
    wordChoices: [],
    typerTurn: null,
    inputDraft: '',
    attempts: 0,
    validAttempts: 0,
    penalties: 0,
    seedsCleared: 0,
    penaltyFlash: false,
    feedback: null,
    winner: null,
  };
}

/** Prepare the current turn's word buttons and Typer strike plan. */
function prepareTurn(state) {
  const validMoves = findValidMoves(
    state.seed,
    state.requiredLetter,
    state.startLetter,
    state.usedWordsOnSeed,
    DICTIONARY,
  );
  if (validMoves.length === 0) {
    advanceSeed(state, false);
    return;
  }
  state.wordChoices = buildWordChoices(
    {
      seed: state.seed,
      requiredLetter: state.requiredLetter,
      startLetter: state.startLetter,
      usedWords: state.usedWordsOnSeed,
    },
    state.rng,
  );
  state.typerTurn = planTyperTurn(validMoves, state.speedId, state.rng);
}

/** Shift to a fresh seed puzzle when the current seed's valid continuations run out. */
function advanceSeed(state, awardBonus) {
  state.recentSeeds.add(state.seed);
  if (state.recentSeeds.size >= SEED_PUZZLES.length - 2) {
    state.recentSeeds.clear();
    state.recentSeeds.add(state.seed);
  }
  const { puzzle, keepLink } = pickNextPuzzle(state.startLetter, state.recentSeeds, state.rng);
  state.seed = puzzle.seed;
  state.requiredLetter = puzzle.requiredLetter;
  state.starterNote = puzzle.starterNote;
  state.usedWordsOnSeed = new Set();
  if (!keepLink) state.startLetter = null;
  state.seedsCleared += 1;
  if (awardBonus) {
    state.playerScore += 1;
  }
  prepareTurn(state);
}

/** Start a fresh 60-second round. */
export function startNewRound(speedId = 'normal', rngSeed = Date.now(), firstPuzzleIndex = null) {
  const state = createInitialState(speedId, rngSeed);
  state.phase = 'playing';
  const index =
    firstPuzzleIndex !== null
      ? firstPuzzleIndex % SEED_PUZZLES.length
      : Math.floor(state.rng() * SEED_PUZZLES.length);
  const first = SEED_PUZZLES[index];
  state.seed = first.seed;
  state.requiredLetter = first.requiredLetter;
  state.starterNote = first.starterNote;
  state.startLetter = null;
  state.feedback = {
    tone: 'info',
    title: `Round started! Seed: ${state.seed} · Must contain ${state.requiredLetter}`,
    detail: `Find a 4+ letter word 1 edit away from ${state.seed} before The Typer does.`,
    hint: state.starterNote,
    checks: null,
  };
  prepareTurn(state);
  return state;
}

/** Record a winning word onto the chain and either continue on seed or trigger a Chain Reaction shift. */
function applyAcceptedWord(state, word, edit, actor) {
  const previousSeed = state.seed;
  const linkEntry = {
    word,
    seed: previousSeed,
    editLabel: edit.label,
    actor,
    lastLetter: word[word.length - 1],
  };
  state.chainHistory.push(linkEntry);
  state.usedWordsOnSeed.add(word);
  state.startLetter = linkEntry.lastLetter;

  if (actor === 'player') {
    state.playerScore += 1;
    state.validAttempts += 1;
    state.currentStreak += 1;
    state.currentPlayerRun.push(linkEntry);
    if (state.currentStreak > state.bestStreak) {
      state.bestStreak = state.currentStreak;
    }
    if (state.currentPlayerRun.length >= state.bestChain.length) {
      state.bestChain = [...state.currentPlayerRun];
    }
  } else {
    state.typerScore += 1;
    state.currentStreak = 0;
    state.currentPlayerRun = [];
  }

  const nextMoves = findValidMoves(
    state.seed,
    state.requiredLetter,
    state.startLetter,
    state.usedWordsOnSeed,
    DICTIONARY,
  );

  if (nextMoves.length === 0) {
    const clearedSeed = state.seed;
    advanceSeed(state, actor === 'player');
    return {
      shifted: true,
      clearedSeed,
      linkEntry,
    };
  }

  prepareTurn(state);
  return {
    shifted: false,
    clearedSeed: null,
    linkEntry,
  };
}

/** Submit a player's word (typed or clicked via Word Button). */
export function submitPlayerWord(state, rawWord) {
  if (state.phase !== 'playing') return { accepted: false, shifted: false };
  state.attempts += 1;
  state.penaltyFlash = false;

  const result = evaluateMove(
    rawWord,
    {
      seed: state.seed,
      requiredLetter: state.requiredLetter,
      startLetter: state.startLetter,
      usedWords: state.usedWordsOnSeed,
    },
    DICTIONARY,
  );

  if (!result.ok) {
    state.penalties += 1;
    state.currentStreak = 0;
    state.currentPlayerRun = [];
    state.timeLeft = Math.max(0, Number((state.timeLeft - PENALTY_SECONDS).toFixed(2)));
    state.penaltyFlash = true;
    state.inputDraft = normalizeWord(rawWord);
    state.feedback = {
      tone: 'error',
      title: `−${PENALTY_SECONDS}s Penalty! ${result.message}`,
      detail: `Rule check failed for "${result.word || '—'}" on seed ${state.seed}.`,
      hint: result.hint,
      checks: result.checks,
    };
    if (state.timeLeft <= 0) {
      finishRound(state);
    }
    return { accepted: false, shifted: false, gameOver: state.phase === 'gameover' };
  }

  state.inputDraft = '';
  const outcome = applyAcceptedWord(state, result.word, result.edit, 'player');
  if (outcome.shifted) {
    state.feedback = {
      tone: 'shift',
      title: `Chain Reaction! ${result.word} (${result.edit.label}) cleared ${outcome.clearedSeed} (+2 pts)`,
      detail: `New seed: ${state.seed} · Must contain ${state.requiredLetter}${state.startLetter ? ` · Starts with ${state.startLetter}` : ''}.`,
      hint: state.starterNote,
      checks: result.checks,
    };
  } else {
    state.feedback = {
      tone: 'valid',
      title: `Nice! ${result.word} (${result.edit.detail}) +1 pt`,
      detail: `Chain keeps going on ${state.seed}: next word must start with ${state.startLetter}.`,
      hint: `Need 4+ letters, contains ${state.requiredLetter}, 1 edit from ${state.seed}.`,
      checks: result.checks,
    };
  }
  return { accepted: true, shifted: outcome.shifted, gameOver: false };
}

/** Advance round clock and opponent typing timer by `dtSeconds`. */
export function tickRound(state, dtSeconds) {
  if (state.phase !== 'playing') return { typerScored: false, shifted: false, gameOver: false };
  state.timeLeft = Math.max(0, state.timeLeft - dtSeconds);
  if (state.timeLeft <= 0) {
    finishRound(state);
    return { typerScored: false, shifted: false, gameOver: true };
  }

  if (state.typerTurn) {
    state.typerTurn.elapsedSeconds += dtSeconds;
    if (state.typerTurn.elapsedSeconds >= state.typerTurn.durationSeconds) {
      const word = state.typerTurn.targetWord;
      const edit = describeEdit(state.seed, word);
      const outcome = applyAcceptedWord(state, word, edit, 'typer');
      state.feedback = {
        tone: 'typer',
        title: `The Typer landed ${word} (${edit.label})!`,
        detail: outcome.shifted
          ? `Seed shifted to ${state.seed} · Need ${state.requiredLetter}${state.startLetter ? ` · Starts with ${state.startLetter}` : ''}.`
          : `Beat The Typer next: start with ${state.startLetter} and include ${state.requiredLetter}.`,
        hint: `Type a 1-edit word from ${state.seed} or click a Word Button!`,
        checks: null,
      };
      return { typerScored: true, shifted: outcome.shifted, gameOver: false };
    }
  }
  return { typerScored: false, shifted: false, gameOver: false };
}

/** Finalize the round when clock hits 0. */
export function finishRound(state) {
  state.phase = 'gameover';
  state.timeLeft = 0;
  if (state.playerScore > state.typerScore) state.winner = 'player';
  else if (state.typerScore > state.playerScore) state.winner = 'typer';
  else state.winner = 'tie';
}

/**
 * Build deterministic states for ?shot=howto|play|feedback|gameover&seed=N
 * so browser captures match real gameplay at exact moments.
 */
export function createShotPreset(shotName, rngSeed = 1) {
  const mode = String(shotName || '').toLowerCase();
  if (mode === 'howto' || mode === 'start') {
    return createInitialState('normal', rngSeed);
  }

  if (mode === 'play') {
    const state = startNewRound('normal', rngSeed, 0);
    submitPlayerWord(state, 'STARES');
    submitPlayerWord(state, 'START');
    state.playerScore = 4;
    state.typerScore = 2;
    state.bestStreak = 3;
    state.currentStreak = 2;
    state.timeLeft = 42;
    state.inputDraft = 'TARE';
    if (state.typerTurn) {
      state.typerTurn.elapsedSeconds = Number((state.typerTurn.durationSeconds * 0.45).toFixed(2));
    }
    state.feedback = {
      tone: 'valid',
      title: 'Nice! START (E → T) +1 pt · Chain streak x2',
      detail: 'Chain keeps going on STARE: next word must start with T.',
      hint: 'Click TARE or press Enter to complete your typed word!',
      checks: { length: true, contains: true, starts: true, oneEdit: true },
    };
    return state;
  }

  if (mode === 'feedback') {
    const state = startNewRound('normal', rngSeed, 0);
    submitPlayerWord(state, 'STARES');
    submitPlayerWord(state, 'START');
    state.playerScore = 4;
    state.typerScore = 3;
    state.bestStreak = 3;
    state.timeLeft = 39;
    submitPlayerWord(state, 'TARES');
    if (state.typerTurn) {
      state.typerTurn.elapsedSeconds = Number((state.typerTurn.durationSeconds * 0.62).toFixed(2));
    }
    return state;
  }

  if (mode === 'gameover') {
    const state = startNewRound('normal', rngSeed, 0);
    submitPlayerWord(state, 'STARES');
    submitPlayerWord(state, 'START');
    submitPlayerWord(state, 'TARE');
    // Continue playing two valid moves on the newly shifted seed so bestChain is 100% authentic.
    for (let i = 0; i < 2; i++) {
      const choices = findValidMoves(
        state.seed,
        state.requiredLetter,
        state.startLetter,
        state.usedWordsOnSeed,
        DICTIONARY,
      );
      if (choices.length > 0) submitPlayerWord(state, choices[0]);
    }
    state.playerScore = 9;
    state.typerScore = 6;
    state.attempts = 11;
    state.validAttempts = 9;
    state.penalties = 2;
    state.seedsCleared = 2;
    state.bestStreak = Math.max(5, state.bestChain.length);
    finishRound(state);
    return state;
  }

  return null;
}
