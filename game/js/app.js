/**
 * DOM controller for Chain Reaction: renders how-to-play, active race HUD,
 * seed tiles, live chain track, feedback checks, word buttons, and end summary.
 */

import {
  ROUND_SECONDS,
  createInitialState,
  createShotPreset,
  startNewRound,
  submitPlayerWord,
  tickRound,
} from './game-state.js';
import {
  isSoundEnabled,
  playGameOverChime,
  playPenaltyBuzz,
  playSeedShiftChime,
  playTyperAlert,
  playValidChime,
  setSoundEnabled,
} from './sound-fx.js';
import { getSpeedProfile, getTyperPreview } from './typer-bot.js';
import { normalizeWord } from './word-rules.js';

const el = {
  screenHowto: document.getElementById('screen-howto'),
  screenPlay: document.getElementById('screen-play'),
  screenGameover: document.getElementById('screen-gameover'),
  btnHowtoOpen: document.getElementById('btn-howto-open'),
  btnSound: document.getElementById('btn-sound'),
  btnStart: document.getElementById('btn-start'),
  speedButtons: [...document.querySelectorAll('.speed-btn')],
  playerScore: document.getElementById('player-score'),
  playerStreak: document.getElementById('player-streak'),
  clockCard: document.getElementById('clock-card'),
  clockValue: document.getElementById('clock-value'),
  clockBarFill: document.getElementById('clock-bar-fill'),
  penaltyBadge: document.getElementById('penalty-badge'),
  typerScore: document.getElementById('typer-score'),
  typerRating: document.getElementById('typer-rating'),
  typerPreview: document.getElementById('typer-preview'),
  typerBarFill: document.getElementById('typer-bar-fill'),
  seedTiles: document.getElementById('seed-tiles'),
  reqLetter: document.getElementById('req-letter'),
  startLetter: document.getElementById('start-letter'),
  bestChainHud: document.getElementById('best-chain-hud'),
  chainTrack: document.getElementById('chain-track'),
  feedbackBox: document.getElementById('feedback-box'),
  feedbackTitle: document.getElementById('feedback-title'),
  feedbackDetail: document.getElementById('feedback-detail'),
  feedbackChecks: document.getElementById('feedback-checks'),
  feedbackHint: document.getElementById('feedback-hint'),
  wordForm: document.getElementById('word-form'),
  wordInput: document.getElementById('word-input'),
  inputLiveStatus: document.getElementById('input-live-status'),
  wordChoices: document.getElementById('word-choices'),
  remReq: document.getElementById('rem-req'),
  remStart: document.getElementById('rem-start'),
  remSeed: document.getElementById('rem-seed'),
  gameoverKicker: document.getElementById('gameover-kicker'),
  gameoverTitle: document.getElementById('gameover-title'),
  gameoverSubtitle: document.getElementById('gameover-subtitle'),
  finalPlayerScore: document.getElementById('final-player-score'),
  finalTyperScore: document.getElementById('final-typer-score'),
  finalTimeLeft: document.getElementById('final-time-left'),
  finalBestStreak: document.getElementById('final-best-streak'),
  finalAccuracy: document.getElementById('final-accuracy'),
  finalChainList: document.getElementById('final-chain-list'),
  btnNewRound: document.getElementById('btn-new-round'),
  btnGameoverHowto: document.getElementById('btn-gameover-howto'),
};

let selectedSpeed = 'normal';
let state = createInitialState(selectedSpeed, Date.now());
let timerHandle = null;
let frozenForShot = false;

/** Render a sequence of chain entries into a target container element. */
function renderChainNodes(container, entries, nextStartLetter) {
  container.replaceChildren();
  const visible = entries.slice(-6);
  if (visible.length === 0 && !nextStartLetter) {
    const placeholder = document.createElement('span');
    placeholder.className = 'chain-meta';
    placeholder.textContent = 'Play the first 1-edit word to start the chain!';
    container.appendChild(placeholder);
    return;
  }

  visible.forEach((entry, index) => {
    if (index > 0) {
      const arrow = document.createElement('span');
      arrow.className = 'chain-arrow';
      arrow.textContent = '→';
      container.appendChild(arrow);
    }
    const prevSeed = index > 0 ? visible[index - 1].seed : null;
    if (prevSeed && prevSeed !== entry.seed) {
      const shiftBadge = document.createElement('span');
      shiftBadge.className = 'chain-shift-pill';
      shiftBadge.textContent = `⚡ ${entry.seed}`;
      container.appendChild(shiftBadge);
      const arrowAfter = document.createElement('span');
      arrowAfter.className = 'chain-arrow';
      arrowAfter.textContent = '→';
      container.appendChild(arrowAfter);
    }
    const node = document.createElement('div');
    node.className = `chain-node ${entry.actor === 'typer' ? 'is-typer' : 'is-player'}`;

    const wordEl = document.createElement('span');
    wordEl.className = 'chain-word';
    const prefix = document.createTextNode(entry.word.slice(0, -1));
    const tail = document.createElement('span');
    tail.className = 'link-char';
    tail.textContent = entry.word.slice(-1);
    wordEl.append(prefix, tail);

    const metaEl = document.createElement('span');
    metaEl.className = 'chain-meta';
    const who = entry.actor === 'player' ? 'You' : 'Typer';
    metaEl.textContent = `${who} · ${entry.editLabel}`;

    node.append(wordEl, metaEl);
    container.appendChild(node);
  });

  if (nextStartLetter) {
    if (visible.length > 0) {
      const arrow = document.createElement('span');
      arrow.className = 'chain-arrow';
      arrow.textContent = '→';
      container.appendChild(arrow);
    }
    const nextNode = document.createElement('div');
    nextNode.className = 'chain-node is-next';
    nextNode.textContent = `${nextStartLetter} _ _ _ ?`;
    container.appendChild(nextNode);
  }
}

/** Render the 4 rule check chips inside the feedback banner when available. */
function renderCheckChips(checks) {
  el.feedbackChecks.replaceChildren();
  if (!checks) return;
  const items = [
    { ok: checks.length, label: '4+ letters' },
    { ok: checks.contains, label: `Contains ${state.requiredLetter}` },
    { ok: checks.starts, label: state.startLetter ? `Starts with ${state.startLetter}` : 'Any start letter' },
    { ok: checks.oneEdit, label: `1 edit from ${state.seed}` },
  ];
  for (const item of items) {
    const chip = document.createElement('span');
    chip.className = `check-chip ${item.ok ? 'is-pass' : 'is-fail'}`;
    chip.textContent = `${item.ok ? '✓' : '✕'} ${item.label}`;
    el.feedbackChecks.appendChild(chip);
  }
}

/** Update live length/start/required indicator inside the input box. */
function renderInputLiveStatus(draft) {
  const word = normalizeWord(draft);
  if (!word) {
    el.inputLiveStatus.textContent = '0 letters';
    el.inputLiveStatus.classList.remove('is-ready');
    return;
  }
  const hasLen = word.length >= 4;
  const hasReq = word.includes(state.requiredLetter);
  const hasStart = !state.startLetter || word[0] === state.startLetter;
  const parts = [`${word.length} ch`];
  if (state.startLetter) parts.push(`${hasStart ? '✓' : '✕'} ${state.startLetter}…`);
  parts.push(`${hasReq ? '✓' : '✕'} ${state.requiredLetter}`);
  el.inputLiveStatus.textContent = parts.join(' · ');
  el.inputLiveStatus.classList.toggle('is-ready', hasLen && hasReq && hasStart);
}

/** Set a label prefix + bold value cleanly using DOM nodes. */
function setReminderSpan(target, prefix, boldText) {
  target.replaceChildren(document.createTextNode(prefix));
  const strong = document.createElement('strong');
  strong.textContent = boldText;
  target.appendChild(strong);
}

/** Render the active gameplay screen. */
function renderPlayScreen() {
  const speed = getSpeedProfile(state.speedId);
  el.playerScore.textContent = String(state.playerScore);
  el.playerStreak.textContent = `Streak: ${state.currentStreak}`;
  el.typerScore.textContent = String(state.typerScore);
  el.typerRating.textContent = `${speed.label} · ${speed.baseSeconds.toFixed(1)}s`;

  const seconds = Math.ceil(state.timeLeft);
  el.clockValue.textContent = `${seconds}s`;
  el.clockBarFill.style.width = `${Math.max(0, Math.min(100, (state.timeLeft / ROUND_SECONDS) * 100))}%`;
  el.clockCard.classList.toggle('is-warning', seconds <= 15 && !state.penaltyFlash);
  el.clockCard.classList.toggle('is-penalty', state.penaltyFlash);
  el.penaltyBadge.hidden = !state.penaltyFlash;

  const preview = getTyperPreview(state.typerTurn);
  el.typerPreview.textContent = preview.display;
  el.typerBarFill.style.width = `${Math.round(preview.progress * 100)}%`;

  // Seed tiles
  el.seedTiles.replaceChildren();
  for (const ch of state.seed) {
    const tile = document.createElement('div');
    tile.className = `letter-tile${ch === state.requiredLetter ? ' is-required' : ''}`;
    tile.textContent = ch;
    el.seedTiles.appendChild(tile);
  }

  el.reqLetter.textContent = state.requiredLetter;
  el.startLetter.textContent = state.startLetter ?? 'ANY';
  el.bestChainHud.textContent = `Best Chain: ${state.bestStreak}`;

  renderChainNodes(el.chainTrack, state.chainHistory, state.startLetter);

  // Feedback banner
  if (state.feedback) {
    el.feedbackBox.className = `feedback-box tone-${state.feedback.tone}`;
    el.feedbackTitle.textContent = state.feedback.title;
    el.feedbackDetail.textContent = state.feedback.detail;
    el.feedbackHint.textContent = state.feedback.hint;
    renderCheckChips(state.feedback.checks);
  }

  // Input value sync (avoid clobbering active typing unless programmatic)
  if (el.wordInput.value !== state.inputDraft && document.activeElement !== el.wordInput) {
    el.wordInput.value = state.inputDraft;
  }
  renderInputLiveStatus(el.wordInput.value);

  // Quick-play Word Buttons
  el.wordChoices.replaceChildren();
  for (const choice of state.wordChoices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice-btn';
    btn.textContent = choice;
    btn.addEventListener('click', () => handleWordSubmit(choice));
    el.wordChoices.appendChild(btn);
  }

  // Compact rules reminder
  setReminderSpan(el.remReq, 'Contains ', state.requiredLetter);
  setReminderSpan(el.remStart, 'Starts with ', state.startLetter || 'any letter');
  el.remSeed.replaceChildren(document.createTextNode('Exactly '));
  const editStrong = document.createElement('strong');
  editStrong.textContent = '1 edit';
  const seedStrong = document.createElement('strong');
  seedStrong.textContent = state.seed;
  el.remSeed.append(editStrong, document.createTextNode(' from '), seedStrong);
}

/** Render the round-complete summary screen. */
function renderGameOverScreen() {
  el.finalPlayerScore.textContent = String(state.playerScore);
  el.finalTyperScore.textContent = String(state.typerScore);
  el.finalTimeLeft.textContent = `${Math.ceil(state.timeLeft)}s`;
  el.finalBestStreak.textContent = String(state.bestStreak);

  if (state.winner === 'player') {
    el.gameoverKicker.textContent = `VICTORY · ${Math.ceil(state.timeLeft)}s LEFT`;
    el.gameoverTitle.textContent = 'You Beat The Typer!';
    el.gameoverSubtitle.textContent = `You built a ${state.bestStreak}-word chain and outpaced The Typer ${state.playerScore} to ${state.typerScore}.`;
  } else if (state.winner === 'typer') {
    el.gameoverKicker.textContent = 'ROUND COMPLETE · 0s LEFT';
    el.gameoverTitle.textContent = 'The Typer Took This Round';
    el.gameoverSubtitle.textContent = `The Typer edged ahead ${state.typerScore} to ${state.playerScore}. Spot that 1-edit chain faster next round!`;
  } else {
    el.gameoverKicker.textContent = 'ROUND COMPLETE · 0s LEFT';
    el.gameoverTitle.textContent = 'Dead Heat Tie!';
    el.gameoverSubtitle.textContent = `Locked at ${state.playerScore}–${state.typerScore} at the buzzer.`;
  }

  const accuracy = state.attempts > 0 ? Math.round((state.validAttempts / state.attempts) * 100) : 100;
  el.finalAccuracy.textContent = `Accuracy: ${accuracy}% · Penalties: ${state.penalties} (−${state.penalties * 3}s)`;
  renderChainNodes(el.finalChainList, state.bestChain, null);
}

/** Synchronize screen visibility and active contents with `state.phase`. */
function render() {
  el.screenHowto.hidden = state.phase !== 'howto';
  el.screenPlay.hidden = state.phase !== 'playing';
  el.screenGameover.hidden = state.phase !== 'gameover';
  el.btnHowtoOpen.hidden = state.phase === 'howto';

  el.speedButtons.forEach((btn) => {
    btn.classList.toggle('is-selected', btn.dataset.speed === selectedSpeed);
  });

  if (state.phase === 'playing') renderPlayScreen();
  else if (state.phase === 'gameover') renderGameOverScreen();
}

function stopLoop() {
  if (timerHandle !== null) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
}

function startLoop() {
  stopLoop();
  if (frozenForShot) return;
  let last = performance.now();
  timerHandle = setInterval(() => {
    const now = performance.now();
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    if (state.phase !== 'playing') {
      stopLoop();
      return;
    }
    const tickResult = tickRound(state, dt);
    if (tickResult.typerScored) playTyperAlert();
    if (tickResult.gameOver) {
      stopLoop();
      playGameOverChime(state.winner === 'player');
    }
    render();
  }, 100);
}

function beginRound() {
  frozenForShot = false;
  state = startNewRound(selectedSpeed, Date.now());
  el.wordInput.value = '';
  render();
  startLoop();
  el.wordInput.focus();
}

function handleWordSubmit(rawWord) {
  if (state.phase !== 'playing') return;
  frozenForShot = false;
  if (timerHandle === null) startLoop();

  const outcome = submitPlayerWord(state, rawWord);
  if (outcome.accepted) {
    el.wordInput.value = '';
    if (outcome.shifted) playSeedShiftChime();
    else playValidChime(state.currentStreak);
  } else {
    playPenaltyBuzz();
    if (outcome.gameOver) {
      stopLoop();
      playGameOverChime(state.winner === 'player');
    }
  }
  render();
  if (state.phase === 'playing') {
    el.wordInput.focus();
  }
}

// Event bindings
el.speedButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedSpeed = btn.dataset.speed || 'normal';
    render();
  });
});

el.btnStart.addEventListener('click', beginRound);
el.btnNewRound.addEventListener('click', beginRound);

el.btnHowtoOpen.addEventListener('click', () => {
  stopLoop();
  frozenForShot = false;
  state = createInitialState(selectedSpeed, Date.now());
  render();
});

el.btnGameoverHowto.addEventListener('click', () => {
  stopLoop();
  frozenForShot = false;
  state = createInitialState(selectedSpeed, Date.now());
  render();
});

el.btnSound.addEventListener('click', () => {
  const next = !isSoundEnabled();
  setSoundEnabled(next);
  el.btnSound.textContent = next ? 'Sound: On' : 'Sound: Off';
  el.btnSound.setAttribute('aria-pressed', String(next));
});

el.wordInput.addEventListener('input', () => {
  const cleaned = normalizeWord(el.wordInput.value);
  state.inputDraft = cleaned;
  el.wordInput.value = cleaned;
  renderInputLiveStatus(cleaned);
});

el.wordForm.addEventListener('submit', (event) => {
  event.preventDefault();
  handleWordSubmit(el.wordInput.value);
});

// Boot from query-string shot preset if present, otherwise How-to-Play screen
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number(params.get('seed') || '1');
if (shot) {
  const preset = createShotPreset(shot, seedParam);
  if (preset) {
    state = preset;
    frozenForShot = true;
  }
}
render();
