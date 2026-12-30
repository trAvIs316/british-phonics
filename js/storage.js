/**
 * Persistent Learning Progress Store (iPad Safari localStorage + Backup/Restore)
 */

const STORAGE_KEY = 'little_owl_phonics_uk_v1';

const DEFAULT_STATE = {
  learnt: {},        // { [soundId]: { learntAt: ISOString, lastTestedAt?: ISOString, bestScore?: number } }
  settings: {
    speechRate: 0.65,
    voiceURI: '',
    tapMode: 'sound-word',
    femaleOnly: true,
    hideHardHighlight: false,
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

    // Migrate v1 users to slower 0.65x default and re-select female UK voice
    if (!prevSettings.prefsVersion || prevSettings.prefsVersion < 2) {
      mergedSettings.speechRate = 0.65;
      mergedSettings.femaleOnly = true;
      mergedSettings.voiceURI = '';
      mergedSettings.prefsVersion = 2;
    }

    return {
      learnt: parsed && typeof parsed.learnt === 'object' && parsed.learnt !== null ? parsed.learnt : {},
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
    version: 2,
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
    settings: {
      ...DEFAULT_STATE.settings,
      ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}),
      prefsVersion: 2,
    },
  };
}

export function resetAllProgress(state) {
  state.learnt = {};
  saveProgress(state);
}
