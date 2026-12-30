/**
 * Persistent Learning Progress Store (iPad Safari localStorage + Backup/Restore)
 * Also tracks recently quizzed words per sound & mode so back-to-back quizzes never repeat.
 */

const STORAGE_KEY = 'little_owl_phonics_uk_v1';

const DEFAULT_STATE = {
  learnt: {},        // { [soundId]: { learntAt: ISOString, lastTestedAt?: ISOString, bestScore?: number } }
  seenWords: {},     // { [`${soundId}:${mode}`]: string[] } — anti-repeat quiz word tracker
  settings: {
    speechRate: 0.65,
    voiceURI: '',
    tapMode: 'sound-word',
    femaleOnly: true,
    hideHardHighlight: false,
    showSyllables: true,
    showHardSyllables: false,
    prefsVersion: 2,
  },
};

export function loadProgress() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    const prevSettings = parsed && typeof parsed.settings === 'object' && parsed.settings !== null
      ? parsed.settings
      : {};

    const mergedSettings = {
      ...DEFAULT_STATE.settings,
      ...prevSettings,
    };

    if (!prevSettings.prefsVersion || prevSettings.prefsVersion < 2) {
      mergedSettings.speechRate = 0.65;
      mergedSettings.femaleOnly = true;
      mergedSettings.voiceURI = '';
      mergedSettings.prefsVersion = 2;
    }

    return {
      learnt: parsed && typeof parsed.learnt === 'object' && parsed.learnt !== null ? parsed.learnt : {},
      seenWords: parsed && typeof parsed.seenWords === 'object' && parsed.seenWords !== null ? parsed.seenWords : {},
      settings: mergedSettings,
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function saveProgress(state) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function isSoundLearnt(state, soundId) {
  return Boolean(state.learnt[soundId]?.learntAt);
}

export function setSoundLearnt(state, soundId, learnt) {
  if (learnt) {
    const prev = state.learnt[soundId] || {};
    state.learnt[soundId] = {
      ...prev,
      learntAt: prev.learntAt || new Date().toISOString(),
    };
  } else {
    if (state.learnt[soundId]) {
      delete state.learnt[soundId].learntAt;
      if (Object.keys(state.learnt[soundId]).length === 0) {
        delete state.learnt[soundId];
      }
    }
  }
  saveProgress(state);
}

export function recordQuizResult(state, soundId, score, total) {
  const prev = state.learnt[soundId] || {};
  const bestScore = Math.max(prev.bestScore || 0, score);
  state.learnt[soundId] = {
    ...prev,
    lastTestedAt: new Date().toISOString(),
    bestScore,
    totalWords: total,
  };
  saveProgress(state);
}

function shuffleArr(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Pick `count` words from `allWords` (20 words per sound), strictly preferring unseen words first
 * so doing 2 quizzes in a row has ZERO repeated words!
 */
export function pickNonRepeatingWords(state, soundId, mode, allWords, count = 10) {
  if (!state.seenWords || typeof state.seenWords !== 'object') {
    state.seenWords = {};
  }
  const key = `${soundId}:${mode}`;
  const validSet = new Set(allWords.map((w) => w.word));
  const prevSeen = Array.isArray(state.seenWords[key])
    ? state.seenWords[key].filter((w) => validSet.has(w))
    : [];

  const seenSet = new Set(prevSeen);
  const unseen = allWords.filter((w) => !seenSet.has(w.word));

  let picked = [];
  let nextSeen = [];

  if (unseen.length >= count) {
    picked = shuffleArr(unseen).slice(0, count);
    nextSeen = [...prevSeen, ...picked.map((w) => w.word)];
  } else {
    // Use all remaining unseen words, then start a fresh cycle avoiding the immediately previous batch
    const freshFirst = shuffleArr(unseen);
    const needed = count - freshFirst.length;
    const freshNames = new Set(freshFirst.map((w) => w.word));
    const pool = allWords.filter((w) => !freshNames.has(w.word));
    const refill = shuffleArr(pool).slice(0, needed);
    picked = [...freshFirst, ...refill];
    nextSeen = refill.map((w) => w.word);
  }

  // If all words in the 20-word bank have now been seen, mark full cycle cleanly
  if (nextSeen.length >= allWords.length) {
    state.seenWords[key] = [];
  } else {
    state.seenWords[key] = nextSeen;
  }
  saveProgress(state);

  const remainingAfter = Math.max(0, allWords.length - state.seenWords[key].length);
  return {
    words: picked,
    remainingFresh: remainingAfter === allWords.length ? 0 : remainingAfter,
    totalBank: allWords.length,
  };
}

export function formatShortDate(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

export function exportProgressJSON(state) {
  const payload = {
    app: 'Little Owl Phonics UK',
    version: 3,
    exportedAt: new Date().toISOString(),
    ...state,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseImportedProgress(text) {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || typeof parsed.learnt !== 'object') {
    throw new Error('Invalid backup file');
  }
  return {
    learnt: parsed.learnt,
    seenWords: parsed.seenWords && typeof parsed.seenWords === 'object' ? parsed.seenWords : {},
    settings: {
      ...DEFAULT_STATE.settings,
      ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}),
      prefsVersion: 2,
    },
  };
}

export function resetAllProgress(state) {
  state.learnt = {};
  state.seenWords = {};
  saveProgress(state);
}
