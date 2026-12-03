/**
 * Pure wordplay rules for Chain Reaction:
 * 1) At least 4 letters
 * 2) Contains the required letter
 * 3) Starts with the previous word's last letter (when chaining)
 * 4) Exactly 1 Levenshtein edit (+ add, ⇄ swap, or − drop) from the seed word
 */

export const MIN_WORD_LENGTH = 4;

/** Normalize user input to uppercase A-Z characters. */
export function normalizeWord(raw) {
  return String(raw ?? '').trim().toUpperCase().replace(/[^A-Z]/g, '');
}

/** Compute exact Levenshtein edit distance between two uppercase strings. */
export function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 4) return Math.abs(m - n);
  const dp = new Array(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = tmp;
    }
  }
  return dp[n];
}

/** Return true when `candidate` is reachable from `seed` in one add/swap/drop edit. */
export function isOneEditAway(seed, candidate) {
  if (!seed || !candidate || seed === candidate) return false;
  return editDistance(seed, candidate) === 1;
}

/**
 * Describe the single letter edit that turns `seed` into `word`.
 * Assumes `isOneEditAway(seed, word)` is true.
 */
export function describeEdit(seed, word) {
  if (word.length === seed.length + 1) {
    let i = 0;
    while (i < seed.length && seed[i] === word[i]) i++;
    const added = word[i];
    return { kind: 'add', label: `+${added}`, detail: `added ${added}` };
  }
  if (word.length === seed.length - 1) {
    let i = 0;
    while (i < word.length && seed[i] === word[i]) i++;
    const dropped = seed[i];
    return { kind: 'drop', label: `−${dropped}`, detail: `dropped ${dropped}` };
  }
  for (let i = 0; i < seed.length; i++) {
    if (seed[i] !== word[i]) {
      return { kind: 'swap', label: `${seed[i]}⇄${word[i]}`, detail: `${seed[i]} → ${word[i]}` };
    }
  }
  return { kind: 'swap', label: '1 edit', detail: '1 edit' };
}

/** Find all valid unused words from `dictionary` matching the current turn constraints. */
export function findValidMoves(seed, requiredLetter, startLetter, usedWords, dictionary) {
  const results = [];
  for (const word of dictionary) {
    if (word.length < MIN_WORD_LENGTH) continue;
    if (word === seed || usedWords.has(word)) continue;
    if (!word.includes(requiredLetter)) continue;
    if (startLetter && word[0] !== startLetter) continue;
    if (isOneEditAway(seed, word)) results.push(word);
  }
  return results.sort();
}

/** Build a specific hint from any remaining valid moves without spoiling the whole word. */
function buildHint(turn, dictionary) {
  const valid = findValidMoves(
    turn.seed,
    turn.requiredLetter,
    turn.startLetter,
    turn.usedWords,
    dictionary,
  );
  if (valid.length === 0) {
    return `Look for a 1-letter edit of ${turn.seed} containing ${turn.requiredLetter}.`;
  }
  const sample = valid[0];
  const edit = describeEdit(turn.seed, sample);
  const action =
    edit.kind === 'add'
      ? `try adding one letter to ${turn.seed}`
      : edit.kind === 'drop'
        ? `try dropping one letter from ${turn.seed}`
        : `try swapping one letter in ${turn.seed}`;
  return `Hint: ${action} (${sample.length} letters, starts ${sample[0]}, ends ${sample[sample.length - 1]}).`;
}

/**
 * Evaluate a player's submitted word against all Chain Reaction rules.
 * Returns structured pass/fail check flags and an actionable hint on failure.
 */
export function evaluateMove(rawWord, turn, dictionary) {
  const word = normalizeWord(rawWord);
  if (!word) {
    return {
      ok: false,
      word: '',
      code: 'empty',
      message: 'Type a word or click a Word Button first.',
      hint: buildHint(turn, dictionary),
      checks: { length: false, contains: false, starts: !turn.startLetter, oneEdit: false },
    };
  }

  const dist = editDistance(turn.seed, word);
  const checks = {
    length: word.length >= MIN_WORD_LENGTH,
    contains: word.includes(turn.requiredLetter),
    starts: !turn.startLetter || word[0] === turn.startLetter,
    oneEdit: dist === 1,
  };
  const hint = buildHint(turn, dictionary);

  if (word === turn.seed) {
    return {
      ok: false,
      word,
      code: 'same-as-seed',
      message: `${word} is the seed word — change, add, or drop 1 letter.`,
      hint,
      checks,
    };
  }
  if (turn.usedWords.has(word)) {
    return {
      ok: false,
      word,
      code: 'already-used',
      message: `${word} was already played in this chain.`,
      hint,
      checks,
    };
  }
  if (!checks.length) {
    return {
      ok: false,
      word,
      code: 'too-short',
      message: `${word} has ${word.length} letters (need ${MIN_WORD_LENGTH}+).`,
      hint,
      checks,
    };
  }
  if (!checks.starts) {
    return {
      ok: false,
      word,
      code: 'wrong-start',
      message: `${word} starts with ${word[0]}, but must start with ${turn.startLetter}.`,
      hint,
      checks,
    };
  }
  if (!checks.contains) {
    return {
      ok: false,
      word,
      code: 'missing-letter',
      message: `${word} is missing the required letter ${turn.requiredLetter}.`,
      hint,
      checks,
    };
  }
  if (!dictionary.has(word)) {
    return {
      ok: false,
      word,
      code: 'not-a-word',
      message: `${word} is not in the game word list.`,
      hint,
      checks,
    };
  }
  if (!checks.oneEdit) {
    return {
      ok: false,
      word,
      code: 'edit-distance',
      message: `${word} is ${dist} edits from ${turn.seed} (must be exactly 1 edit).`,
      hint,
      checks,
    };
  }

  return {
    ok: true,
    word,
    edit: describeEdit(turn.seed, word),
    checks,
  };
}
