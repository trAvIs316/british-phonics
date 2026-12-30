/**
 * British English (en-GB) Female Speech Engine, Syllable-by-Syllable Playback & Audio Chimes
 * Prioritises British female voices (Serena, Kate, Martha, Stephanie, Google UK Female, etc.)
 * and provides smooth multi-speed playback tuned for iPad Safari.
 */

const PREFERRED_UK_FEMALE_VOICES = [
  'Serena (Premium)',
  'Serena (Enhanced)',
  'Serena',
  'Kate (Premium)',
  'Kate (Enhanced)',
  'Kate',
  'Martha (Premium)',
  'Martha (Enhanced)',
  'Martha',
  'Stephanie (Premium)',
  'Stephanie (Enhanced)',
  'Stephanie',
  'Google UK English Female',
  'Microsoft Sonia',
  'Microsoft Libby',
  'Microsoft Maisie',
  'Microsoft Abbi',
  'Microsoft Bella',
  'Microsoft Hollie',
  'Microsoft Olivia',
  'Fiona',
  'Sandy',
  'Shelley',
  'Flo',
];

const KNOWN_MALE_VOICES = [
  'daniel',
  'arthur',
  'oliver',
  'malcolm',
  'gordon',
  'george',
  'ryan',
  'alfie',
  'elliot',
  'ethan',
  'noah',
  'thomas',
  'eddy',
  'reed',
  'rocko',
  'grandpa',
  'jamie',
  'aaron',
  'fred',
  'albert',
  'ralph',
  'junior',
  'martin',
  'male',
];

const KNOWN_FEMALE_KEYWORDS = [
  'serena',
  'kate',
  'martha',
  'stephanie',
  'fiona',
  'sonia',
  'libby',
  'maisie',
  'abbi',
  'bella',
  'hollie',
  'olivia',
  'sandy',
  'shelley',
  'flo',
  'karen',
  'moira',
  'tessa',
  'samantha',
  'victoria',
  'kathy',
  'female',
];

export const SPEED_PRESETS = [
  { value: 0.5, label: '0.5x', name: 'Very Slow' },
  { value: 0.65, label: '0.65x', name: 'Slow' },
  { value: 0.8, label: '0.8x', name: 'Medium' },
  { value: 0.95, label: '1.0x', name: 'Normal' },
];

const SYLLABLE_TTS_MAP = {
  ple: 'pull',
  ble: 'bull',
  tle: 'tull',
  dle: 'dull',
  gle: 'gull',
  kle: 'kull',
  zle: 'zull',
  fle: 'full',
  cle: 'kull',
  sle: 'sull',
  tion: 'shun',
  sion: 'zhun',
  ture: 'cher',
  a: 'uh',
  e: 'eh',
  i: 'ih',
  o: 'oh',
  u: 'uh',
  y: 'ee',
};

let cachedVoices = [];
let selectedVoiceURI = '';
let speechRate = 0.65;
let femaleOnlyMode = true;
let activeUtteranceRef = null; // Prevents iOS Safari GC bug
let speechSequenceToken = 0;
let audioCtx = null;

function normLang(voice) {
  return (voice?.lang || '').replace('_', '-').toLowerCase();
}

export function isLikelyMaleVoice(voice) {
  const name = (voice?.name || '').toLowerCase();
  if (name.includes('female')) return false;
  return KNOWN_MALE_VOICES.some((kw) => new RegExp(`\\b${kw}\\b`, 'i').test(name));
}

export function isLikelyFemaleVoice(voice) {
  const name = (voice?.name || '').toLowerCase();
  if (isLikelyMaleVoice(voice)) return false;
  return KNOWN_FEMALE_KEYWORDS.some((kw) => name.includes(kw));
}

function scoreVoice(voice) {
  const lang = normLang(voice);
  const name = voice.name || '';
  const isUK = lang.startsWith('en-gb');
  const isCommonwealth = lang.startsWith('en-au') || lang.startsWith('en-ie') || lang.startsWith('en-nz');
  const isEnglish = lang.startsWith('en');
  const isMale = isLikelyMaleVoice(voice);
  const isFemale = isLikelyFemaleVoice(voice);

  if (!isEnglish) return 0;

  if (isUK) {
    if (isMale) return 40;
    const prefIdx = PREFERRED_UK_FEMALE_VOICES.findIndex((p) =>
      name.toLowerCase().includes(p.toLowerCase())
    );
    let score = prefIdx !== -1 ? 500 - prefIdx * 10 : isFemale ? 260 : 210;
    if (/premium/i.test(name)) score += 30;
    else if (/enhanced/i.test(name)) score += 20;
    if (voice.localService) score += 8;
    return score;
  }

  if (isCommonwealth) {
    if (isMale) return 15;
    return isFemale ? 140 : 90;
  }

  if (isMale) return 5;
  return isFemale ? 110 : 60;
}

export function loadVoices() {
  if (!('speechSynthesis' in window)) return [];
  const raw = window.speechSynthesis.getVoices() || [];
  if (raw.length > 0) {
    cachedVoices = [...raw].sort((a, b) => scoreVoice(b) - scoreVoice(a));
  }
  return cachedVoices;
}

export function getUKAndEnglishVoices(onlyFemale = femaleOnlyMode) {
  const all = loadVoices();
  const uk = all.filter((v) => normLang(v).startsWith('en-gb'));
  const english = all.filter((v) => normLang(v).startsWith('en'));

  if (onlyFemale) {
    const ukFemale = uk.filter((v) => !isLikelyMaleVoice(v));
    if (ukFemale.length > 0) return ukFemale;
    const anyFemale = english.filter((v) => isLikelyFemaleVoice(v));
    if (anyFemale.length > 0) return anyFemale;
  }

  if (uk.length > 0) return uk;
  return english;
}

export function getActiveVoice() {
  const all = loadVoices();
  if (selectedVoiceURI) {
    const match = all.find((v) => v.voiceURI === selectedVoiceURI || v.name === selectedVoiceURI);
    if (match && (!femaleOnlyMode || !isLikelyMaleVoice(match))) {
      return match;
    }
  }
  const preferred = getUKAndEnglishVoices(femaleOnlyMode);
  return preferred[0] || all[0] || null;
}

export function setSelectedVoice(voiceURI) {
  selectedVoiceURI = voiceURI || '';
}

export function setFemaleOnly(flag) {
  femaleOnlyMode = Boolean(flag);
}

export function isFemaleOnly() {
  return femaleOnlyMode;
}

export function clampSpeechRate(rate) {
  const num = Number(rate);
  if (!Number.isFinite(num)) return 0.65;
  return Math.round(Math.min(1.15, Math.max(0.45, num)) * 100) / 100;
}

export function setSpeechRate(rate) {
  speechRate = clampSpeechRate(rate);
}

export function getSpeechRate() {
  return speechRate;
}

export function initSpeech(onVoicesReady) {
  if (!('speechSynthesis' in window)) {
    onVoicesReady?.([]);
    return;
  }
  const refresh = () => {
    const list = getUKAndEnglishVoices(femaleOnlyMode);
    onVoicesReady?.(list);
  };
  refresh();
  window.speechSynthesis.onvoiceschanged = refresh;
  setTimeout(refresh, 350);
  setTimeout(refresh, 1200);
}

export function stopSpeaking() {
  speechSequenceToken++;
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  activeUtteranceRef = null;
}

/**
 * Convert an isolated syllable into a British-TTS-friendly string so Safari never spells letters out.
 */
export function getSyllableTTSText(wordObj, index) {
  if (wordObj?.ts && wordObj.ts[index]) return wordObj.ts[index];
  const raw = (wordObj?.s?.[index] || '').toLowerCase();
  if (!raw) return '';
  if (SYLLABLE_TTS_MAP[raw]) return SYLLABLE_TTS_MAP[raw];
  return raw;
}

/**
 * Speak text in a British English female accent at the chosen speed.
 */
export function speakBritish(text, options = {}) {
  const keepToken = Boolean(options._keepToken);
  const myToken = keepToken ? speechSequenceToken : ++speechSequenceToken;

  return new Promise((resolve) => {
    if (!('speechSynthesis' in window) || !text) {
      resolve(false);
      return;
    }

    const synth = window.speechSynthesis;
    const wasSpeaking = synth.speaking || synth.pending;
    if (wasSpeaking) {
      synth.cancel();
    }

    const run = () => {
      if (myToken !== speechSequenceToken) {
        resolve(false);
        return;
      }

      const utter = new SpeechSynthesisUtterance(text);
      const voice = getActiveVoice();
      if (voice) {
        utter.voice = voice;
        utter.lang = voice.lang || 'en-GB';
      } else {
        utter.lang = 'en-GB';
      }

      utter.rate = clampSpeechRate(options.rate ?? speechRate);
      utter.pitch = options.pitch ?? 1.05;
      utter.volume = 1.0;

      activeUtteranceRef = utter;

      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        if (activeUtteranceRef === utter) activeUtteranceRef = null;
        resolve(ok);
      };

      utter.onend = () => done(true);
      utter.onerror = () => done(false);

      const timeoutMs = Math.max(4000, Math.round((text.length * 260) / Math.max(0.45, utter.rate)));
      setTimeout(() => done(true), timeoutMs);

      try {
        if (synth.paused) synth.resume();
        synth.speak(utter);
      } catch {
        done(false);
      }
    };

    if (wasSpeaking) {
      setTimeout(run, 50);
    } else {
      run();
    }
  });
}

/**
 * Speak a single tapped syllable chunk clearly.
 */
export async function speakSingleSyllable(wordObj, index) {
  const text = getSyllableTTSText(wordObj, index);
  if (!text) return;
  await speakBritish(text, { rate: clampSpeechRate(speechRate * 0.92), pitch: 1.06 });
}

/**
 * Speak a word syllable by syllable with clear pauses, then blend into the full word.
 * Calls onStep(syllableIndex | 'full' | 'done') so the UI can highlight each syllable live!
 */
export async function speakWordBySyllables(wordObj, onStep) {
  if (!wordObj) return;
  const syllables = wordObj.s || [wordObj.word];
  const myToken = ++speechSequenceToken;

  if (syllables.length <= 1) {
    onStep?.(0);
    if (wordObj.ts && wordObj.ts[0]) {
      await speakBritish(wordObj.ts[0], { rate: clampSpeechRate(speechRate * 0.9), pitch: 1.06, _keepToken: true });
      if (myToken !== speechSequenceToken) return;
      await new Promise((r) => setTimeout(r, 340));
      if (myToken !== speechSequenceToken) return;
      onStep?.('full');
    }
    await speakBritish(wordObj.tts || wordObj.word, { rate: speechRate, _keepToken: true });
    if (myToken === speechSequenceToken) onStep?.('done');
    return;
  }

  const sylRate = clampSpeechRate(speechRate * 0.92);
  const gapMs = speechRate <= 0.65 ? 360 : 270;

  for (let i = 0; i < syllables.length; i++) {
    if (myToken !== speechSequenceToken) return;
    onStep?.(i);
    const ttsChunk = getSyllableTTSText(wordObj, i);
    await speakBritish(ttsChunk, { rate: sylRate, pitch: 1.06, _keepToken: true });
    if (myToken !== speechSequenceToken) return;
    await new Promise((r) => setTimeout(r, gapMs));
  }

  if (myToken !== speechSequenceToken) return;
  await new Promise((r) => setTimeout(r, 140));
  if (myToken !== speechSequenceToken) return;

  onStep?.('full');
  await speakBritish(wordObj.tts || wordObj.word, { rate: speechRate, pitch: 1.05, _keepToken: true });
  if (myToken === speechSequenceToken) onStep?.('done');
}

/**
 * Speak a phonics sound tile with a clear, unhurried pause between sound and example word.
 */
export async function speakPhonicSound(sound, mode = 'sound-word') {
  if (!sound) return;
  const myToken = ++speechSequenceToken;
  const soundRate = clampSpeechRate(speechRate * 0.92);

  if (mode === 'sound-only') {
    await speakBritish(sound.ttsSound, { rate: soundRate, pitch: 1.06, _keepToken: true });
    return;
  }

  await speakBritish(sound.ttsSound, { rate: soundRate, pitch: 1.06, _keepToken: true });
  if (myToken !== speechSequenceToken) return;

  const pauseMs = speechRate <= 0.65 ? 420 : 300;
  await new Promise((r) => setTimeout(r, pauseMs));
  if (myToken !== speechSequenceToken) return;

  const exampleWord = sound.words?.[0]?.tts || sound.words?.[0]?.word || '';
  if (exampleWord) {
    await speakBritish(exampleWord, { rate: speechRate, pitch: 1.05, _keepToken: true });
  }
}

/**
 * Gentle synthesized wooden chime for positive feedback (no external files).
 */
export function playChime(type = 'success') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtx) audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const now = audioCtx.currentTime;
    const notes =
      type === 'celebrate'
        ? [523.25, 659.25, 783.99, 1046.5]
        : type === 'gentle'
        ? [330, 293.66]
        : [587.33, 880];

    notes.forEach((freq, idx) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.28);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.3);
    });
  } catch {
    // Ignore audio context restriction errors silently
  }
}
