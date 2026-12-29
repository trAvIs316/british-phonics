/**
 * British English (en-GB) Speech Engine & Gentle Audio Feedback
 * Tuned for iPad Safari Web Speech API reliability.
 */

const PREFERRED_UK_VOICES = [
  'Serena (Enhanced)',
  'Daniel (Enhanced)',
  'Martha (Enhanced)',
  'Arthur (Enhanced)',
  'Serena',
  'Daniel',
  'Martha',
  'Arthur',
  'Kate',
  'Oliver',
  'Stephanie',
  'Google UK English Female',
  'Google UK English Male',
  'Microsoft Libby Online',
  'Microsoft Sonia Online',
  'Microsoft Ryan Online',
];

let cachedVoices = [];
let selectedVoiceURI = '';
let speechSlow = true;
let activeUtteranceRef = null; // Prevents iOS Safari GC bug
let audioCtx = null;

function scoreVoice(voice) {
  const lang = (voice.lang || '').replace('_', '-').toLowerCase();
  const name = voice.name || '';
  if (!lang.startsWith('en-gb')) {
    if (lang.startsWith('en-au') || lang.startsWith('en-ie') || lang.startsWith('en-nz')) return 15;
    if (lang.startsWith('en')) return 5;
    return 0;
  }
  const idx = PREFERRED_UK_VOICES.findIndex((p) => name.toLowerCase().includes(p.toLowerCase()));
  if (idx !== -1) return 200 - idx * 5;
  return voice.localService ? 110 : 100;
}

export function loadVoices() {
  if (!('speechSynthesis' in window)) return [];
  const raw = window.speechSynthesis.getVoices() || [];
  if (raw.length > 0) {
    cachedVoices = [...raw].sort((a, b) => scoreVoice(b) - scoreVoice(a));
  }
  return cachedVoices;
}

export function getUKAndEnglishVoices() {
  const all = loadVoices();
  const uk = all.filter((v) => (v.lang || '').replace('_', '-').toLowerCase().startsWith('en-gb'));
  if (uk.length > 0) return uk;
  return all.filter((v) => (v.lang || '').toLowerCase().startsWith('en'));
}

export function getActiveVoice() {
  const all = loadVoices();
  if (selectedVoiceURI) {
    const match = all.find((v) => v.voiceURI === selectedVoiceURI || v.name === selectedVoiceURI);
    if (match) return match;
  }
  const uk = getUKAndEnglishVoices();
  return uk[0] || all[0] || null;
}

export function setSelectedVoice(voiceURI) {
  selectedVoiceURI = voiceURI || '';
}

export function setSlowMode(isSlow) {
  speechSlow = Boolean(isSlow);
}

export function isSlowMode() {
  return speechSlow;
}

export function initSpeech(onVoicesReady) {
  if (!('speechSynthesis' in window)) {
    onVoicesReady?.([]);
    return;
  }
  const refresh = () => {
    const list = getUKAndEnglishVoices();
    onVoicesReady?.(list);
  };
  refresh();
  window.speechSynthesis.onvoiceschanged = refresh;
  // iPadOS Safari sometimes populates voices shortly after initial load
  setTimeout(refresh, 350);
  setTimeout(refresh, 1200);
}

export function stopSpeaking() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  activeUtteranceRef = null;
}

/**
 * Speak text in a British English accent.
 * Returns a Promise that resolves when speech finishes (or errors gracefully).
 */
export function speakBritish(text, options = {}) {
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
      const utter = new SpeechSynthesisUtterance(text);
      const voice = getActiveVoice();
      if (voice) {
        utter.voice = voice;
        utter.lang = voice.lang || 'en-GB';
      } else {
        utter.lang = 'en-GB';
      }

      const baseRate = speechSlow ? 0.78 : 0.94;
      utter.rate = options.rate ?? baseRate;
      utter.pitch = options.pitch ?? 1.04;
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

      // Safety timeout in case mobile browser drops onend
      setTimeout(() => done(true), Math.max(3500, text.length * 220));

      try {
        if (synth.paused) synth.resume();
        synth.speak(utter);
      } catch {
        done(false);
      }
    };

    // Tiny delay after cancel avoids Safari swallowing the new utterance
    if (wasSpeaking) {
      setTimeout(run, 45);
    } else {
      run();
    }
  });
}

/**
 * Speak a phonics sound tile (either pure phonic sound or sound + example word).
 */
export async function speakPhonicSound(sound, mode = 'sound-word') {
  if (!sound) return;
  if (mode === 'sound-only') {
    await speakBritish(sound.ttsSound, { rate: speechSlow ? 0.74 : 0.88, pitch: 1.06 });
  } else {
    await speakBritish(sound.ttsPhrase, { rate: speechSlow ? 0.76 : 0.9, pitch: 1.05 });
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
