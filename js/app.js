import { SOUND_GROUPS, PHONICS_SOUNDS } from '../data/phonics-data.js';
import {
  initSpeech,
  getUKAndEnglishVoices,
  getActiveVoice,
  setSelectedVoice,
  setFemaleOnly,
  isLikelyFemaleVoice,
  isLikelyMaleVoice,
  setSpeechRate,
  getSpeechRate,
  clampSpeechRate,
  speakBritish,
  speakPhonicSound,
  stopSpeaking,
  playChime,
} from './speech.js';
import {
  loadProgress,
  saveProgress,
  isSoundLearnt,
  setSoundLearnt,
  recordQuizResult,
  formatShortDate,
  exportProgressJSON,
  parseImportedProgress,
  resetAllProgress,
} from './storage.js';

// ============================================================================
// App State
// ============================================================================
const progressState = loadProgress();

const ui = {
  view: 'sounds',                  // 'sounds' | 'quiz' | 'checklist'
  groupFilter: 'all',              // 'all' | 'alphabet' | 'consonant' | 'vowel'
  selectedSoundId: 'oo-long',      // Defaults to 'oo' so user sees example right away in Learn/Quiz
  previewSoundId: 'a',             // Active tile in All Sounds summary
  lessonMode: 'learn',             // 'learn' | 'read-quiz' | 'listen-quiz' | 'word-listen-quiz'
  checkFilter: 'all',              // 'all' | 'learnt' | 'remaining'
  hideListenWords: false,
  reviewTextOnly: false,
  readingAllCancelToken: 0,

  // Read & Say quiz state
  readQuiz: {
    words: [],
    index: 0,
    results: [],   // 'pass' | 'retry'
    missed: [],
  },

  // Listen & Tap (Pictures) quiz state
  listenQuiz: {
    words: [],
    index: 0,
    results: [],
    firstTryCorrect: 0,
    hadMistakeOnCurrent: false,
    locked: false,
    choices: [],
  },

  // Words Only Listening quiz state (Hard — NO pictures, English text only)
  wordListenQuiz: {
    words: [],
    index: 0,
    results: [],
    firstTryCorrect: 0,
    hadMistakeOnCurrent: false,
    locked: false,
    choices: [],
  },

  // Parent Review Test (across learnt sounds)
  reviewTest: {
    active: false,
    items: [],     // [{ sound, word, icon }]
    index: 0,
    results: [],
    needsWorkSounds: new Set(),
  },
};

// ============================================================================
// Helpers
// ============================================================================
const $ = (id) => document.getElementById(id);

function getSoundById(id) {
  return PHONICS_SOUNDS.find((s) => s.id === id) || PHONICS_SOUNDS[0];
}

function getSoundIndex(id) {
  return Math.max(0, PHONICS_SOUNDS.findIndex((s) => s.id === id));
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function escapeHTML(str) {
  return str.replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

/**
 * Highlight the target phonics grapheme inside a word (e.g. food -> f<mark>oo</mark>d)
 */
function highlightWordHTML(word, pattern) {
  try {
    const regex = new RegExp(`(${pattern})`, 'i');
    const match = word.match(regex);
    if (!match || match.index === undefined) return escapeHTML(word);
    const before = escapeHTML(word.slice(0, match.index));
    const hit = escapeHTML(match[0]);
    const after = escapeHTML(word.slice(match.index + match[0].length));
    return `${before}<mark>${hit}</mark>${after}`;
  } catch {
    return escapeHTML(word);
  }
}

function formatRateLabel(rate) {
  const r = clampSpeechRate(rate);
  if (Math.abs(r - 0.95) < 0.01) return '1.0x';
  return `${Number(r.toFixed(2))}x`;
}

let toastTimer = null;
function showToast(message) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2400);
}

function countLearnt() {
  return PHONICS_SOUNDS.filter((s) => isSoundLearnt(progressState, s.id)).length;
}

// ============================================================================
// Navigation, Speed & Voice Header Sync
// ============================================================================
function syncSpeedUI() {
  const rate = getSpeechRate();
  const headerSelect = $('header-speed-select');
  const speedPill = headerSelect.closest('.speed-pill');
  const speedIcon = $('speed-icon');

  // Ensure custom slider rates appear cleanly in the header dropdown
  const presetValues = ['0.5', '0.65', '0.8', '0.95'];
  const customOpt = headerSelect.querySelector('option[data-custom="true"]');
  const matchingPreset = presetValues.find((v) => Math.abs(Number(v) - rate) < 0.01);

  if (matchingPreset) {
    if (customOpt) customOpt.remove();
    headerSelect.value = matchingPreset;
  } else {
    const opt = customOpt || document.createElement('option');
    opt.dataset.custom = 'true';
    opt.value = String(rate);
    opt.textContent = formatRateLabel(rate);
    if (!customOpt) headerSelect.appendChild(opt);
    headerSelect.value = String(rate);
  }

  speedIcon.textContent = rate <= 0.65 ? '🐢' : rate <= 0.85 ? '🚶' : '🐇';
  speedPill.classList.toggle('is-slow', rate <= 0.7);

  $('speed-readout').textContent = formatRateLabel(rate);
  $('speed-slider').value = String(rate);

  document.querySelectorAll('[data-speed-preset]').forEach((btn) => {
    const active = Math.abs(Number(btn.dataset.speedPreset) - rate) < 0.01;
    btn.classList.toggle('is-active', active);
  });
}

function applySpeechRate(newRate, announce = false) {
  const clamped = clampSpeechRate(newRate);
  progressState.settings.speechRate = clamped;
  setSpeechRate(clamped);
  saveProgress(progressState);
  syncSpeedUI();
  if (announce) {
    showToast(`Speech speed set to ${formatRateLabel(clamped)}`);
  }
}

function updateHeaderBadges() {
  const learnt = countLearnt();
  const total = PHONICS_SOUNDS.length;
  $('nav-learnt-badge').textContent = `${learnt}/${total}`;

  syncSpeedUI();

  $('toggle-female-only').checked = Boolean(progressState.settings.femaleOnly);
  $('toggle-hide-highlight').checked = Boolean(progressState.settings.hideHardHighlight);

  document.querySelectorAll('[data-tap-mode]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tapMode === progressState.settings.tapMode);
  });
}

function switchView(viewName) {
  ui.readingAllCancelToken++;
  stopSpeaking();
  ui.view = viewName;

  document.querySelectorAll('.nav-tab').forEach((tab) => {
    const active = tab.dataset.view === viewName;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });

  ['sounds', 'quiz', 'checklist'].forEach((v) => {
    $(`view-${v}`).hidden = v !== viewName;
  });

  if (viewName === 'sounds') {
    renderSoundsView();
  } else if (viewName === 'quiz') {
    renderQuizView();
  } else if (viewName === 'checklist') {
    renderChecklistView();
  }
}

// ============================================================================
// Voice Controls
// ============================================================================
function populateVoiceSelect(voices) {
  const select = $('voice-select');
  select.innerHTML = '';

  if (!voices.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Default British English Female (en-GB)';
    select.appendChild(opt);
    $('voice-badge-label').textContent = 'UK Female';
    return;
  }

  voices.forEach((v) => {
    const opt = document.createElement('option');
    opt.value = v.voiceURI;
    const tag = isLikelyFemaleVoice(v) ? '👩 ' : isLikelyMaleVoice(v) ? '👨 ' : '🇬🇧 ';
    opt.textContent = `${tag}${v.name} (${v.lang})`;
    select.appendChild(opt);
  });

  const active = getActiveVoice();
  if (active) {
    select.value = active.voiceURI;
    const shortName = active.name.split(' ')[0].slice(0, 11);
    const icon = isLikelyMaleVoice(active) ? '' : '👩 ';
    $('voice-badge-label').textContent = `${icon}${shortName}`;
  } else {
    $('voice-badge-label').textContent = 'UK Female';
  }
}

// ============================================================================
// VIEW 1: ALL SOUNDS SUMMARY
// ============================================================================
function renderActiveSoundBar() {
  const sound = getSoundById(ui.previewSoundId);
  const firstWord = sound.words[0];
  const learnt = isSoundLearnt(progressState, sound.id);

  const badge = $('bar-replay-btn');
  badge.dataset.cat = sound.category;
  $('bar-grapheme').textContent = sound.grapheme;
  $('bar-title').textContent = sound.title;
  $('bar-ipa').textContent = sound.ipa;
  $('bar-learnt-tag').hidden = !learnt;
  $('bar-example').innerHTML = `e.g. <strong>${escapeHTML(firstWord.word)}</strong> ${firstWord.icon} · 10 practice words ready`;
  $('bar-hear-example').textContent = `Hear “${firstWord.word}”`;
}

function renderSoundsView() {
  renderActiveSoundBar();

  const container = $('sounds-container');
  container.innerHTML = '';

  const groupsToRender =
    ui.groupFilter === 'all'
      ? SOUND_GROUPS
      : SOUND_GROUPS.filter((g) => g.id === ui.groupFilter);

  groupsToRender.forEach((group) => {
    const items = PHONICS_SOUNDS.filter((s) => s.category === group.id);
    const section = document.createElement('section');
    section.className = 'sound-section';

    const header = document.createElement('div');
    header.className = 'sound-section-header';
    header.innerHTML = `
      <h3 class="sound-section-title">
        <span class="cat-dot ${group.id}" aria-hidden="true"></span>
        ${escapeHTML(group.label)}
      </h3>
      <span class="sound-section-desc">${escapeHTML(group.description)}</span>
    `;

    const grid = document.createElement('div');
    grid.className = 'sound-tiles-grid';

    items.forEach((sound) => {
      const learnt = isSoundLearnt(progressState, sound.id);
      const firstWord = sound.words[0];
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'sound-tile';
      tile.dataset.cat = sound.category;
      tile.dataset.soundId = sound.id;
      if (sound.id === ui.previewSoundId) tile.classList.add('is-selected');
      tile.setAttribute('aria-label', `${sound.title}, as in ${firstWord.word}`);

      const upperHtml = sound.upper ? `<span class="tile-upper">${sound.upper}</span>` : '';
      const learntHtml = learnt ? `<span class="tile-learnt-dot" title="Learnt">✓</span>` : '';
      const longClass = sound.grapheme.length >= 4 ? ' is-long' : '';

      tile.innerHTML = `
        ${learntHtml}
        <div class="tile-grapheme${longClass}">${escapeHTML(sound.grapheme)}${upperHtml}</div>
        <div class="tile-cue">
          <span class="tile-cue-icon" aria-hidden="true">${firstWord.icon}</span>
          <span>${escapeHTML(firstWord.word)}</span>
        </div>
      `;

      tile.addEventListener('click', () => {
        ui.previewSoundId = sound.id;
        ui.selectedSoundId = sound.id;
        container.querySelectorAll('.sound-tile.is-selected').forEach((t) => t.classList.remove('is-selected'));
        tile.classList.add('is-selected');
        tile.classList.remove('is-speaking');
        void tile.offsetWidth;
        tile.classList.add('is-speaking');
        renderActiveSoundBar();
        speakPhonicSound(sound, progressState.settings.tapMode);
      });

      grid.appendChild(tile);
    });

    section.appendChild(header);
    section.appendChild(grid);
    container.appendChild(section);
  });
}

// ============================================================================
// VIEW 2: LEARN & QUIZ (ONE SOUND AT A TIME, 10 WORDS)
// ============================================================================
function renderSoundPicker() {
  const grid = $('picker-grid');
  grid.innerHTML = '';
  PHONICS_SOUNDS.forEach((sound) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'picker-chip';
    if (sound.id === ui.selectedSoundId) btn.classList.add('is-current');
    if (isSoundLearnt(progressState, sound.id)) btn.classList.add('is-learnt');
    btn.innerHTML = `<span>${escapeHTML(sound.grapheme)}</span><small>${escapeHTML(sound.words[0].word)}</small>`;
    btn.addEventListener('click', () => {
      ui.selectedSoundId = sound.id;
      ui.previewSoundId = sound.id;
      $('sound-picker-panel').hidden = true;
      $('btn-open-picker').setAttribute('aria-expanded', 'false');
      renderQuizView();
      speakPhonicSound(sound, progressState.settings.tapMode);
    });
    grid.appendChild(btn);
  });
}

function renderQuizView() {
  ui.readingAllCancelToken++;
  const sound = getSoundById(ui.selectedSoundId);
  const idx = getSoundIndex(sound.id);

  // Top selector ribbon
  $('lesson-grapheme').textContent = sound.grapheme;
  $('lesson-name').textContent = sound.title;
  $('lesson-counter').textContent = `Sound ${idx + 1} of ${PHONICS_SOUNDS.length} · Tap to change`;
  $('lesson-learnt-checkbox').checked = isSoundLearnt(progressState, sound.id);

  // Hero banner
  const heroBtn = $('hero-play-sound');
  heroBtn.dataset.cat = sound.category;
  $('hero-grapheme').textContent = sound.grapheme;
  $('quiz-heading').textContent = `${sound.title} sound`;
  $('hero-ipa').textContent = sound.ipa;
  $('hero-hint').textContent = `${sound.hint} Practise all ${sound.words.length} words below.`;

  // Mode pills
  document.querySelectorAll('[data-lesson-mode]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.lessonMode === ui.lessonMode);
  });

  $('panel-learn').hidden = ui.lessonMode !== 'learn';
  $('panel-read-quiz').hidden = ui.lessonMode !== 'read-quiz';
  $('panel-listen-quiz').hidden = ui.lessonMode !== 'listen-quiz';
  $('panel-word-listen-quiz').hidden = ui.lessonMode !== 'word-listen-quiz';
  $('lesson-hero').hidden = ui.lessonMode !== 'learn';

  if (ui.lessonMode === 'learn') {
    renderLearnWordsGrid(sound);
  } else if (ui.lessonMode === 'read-quiz') {
    startReadQuiz(sound);
  } else if (ui.lessonMode === 'listen-quiz') {
    startListenQuiz(sound);
  } else if (ui.lessonMode === 'word-listen-quiz') {
    startWordListenQuiz(sound);
  }
}

function renderLearnWordsGrid(sound) {
  const grid = $('words-grid');
  grid.innerHTML = '';

  sound.words.forEach((item) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'word-card';
    card.setAttribute('aria-label', `Hear word ${item.word}`);
    card.innerHTML = `
      <div class="word-icon-frame" aria-hidden="true">${item.icon}</div>
      <div class="word-text">${highlightWordHTML(item.word, sound.pattern)}</div>
      <div class="word-audio-hint">🔊 Tap to hear</div>
    `;
    card.addEventListener('click', () => {
      ui.readingAllCancelToken++;
      grid.querySelectorAll('.word-card.is-speaking').forEach((c) => c.classList.remove('is-speaking'));
      card.classList.add('is-speaking');
      speakBritish(item.tts || item.word).then(() => {
        card.classList.remove('is-speaking');
      });
    });
    grid.appendChild(card);
  });
}

async function readAllTenWords() {
  const sound = getSoundById(ui.selectedSoundId);
  const myToken = ++ui.readingAllCancelToken;
  const cards = Array.from($('words-grid').querySelectorAll('.word-card'));

  for (let i = 0; i < sound.words.length; i++) {
    if (ui.readingAllCancelToken !== myToken) return;
    cards.forEach((c) => c.classList.remove('is-speaking'));
    if (cards[i]) {
      cards[i].classList.add('is-speaking');
      cards[i].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    await speakBritish(sound.words[i].tts || sound.words[i].word);
    if (ui.readingAllCancelToken !== myToken) return;
    await new Promise((r) => setTimeout(r, 420));
  }
  cards.forEach((c) => c.classList.remove('is-speaking'));
}

// --- SUB-MODE B: SAY & CHECK QUIZ (10 words) ---
function startReadQuiz(sound) {
  ui.readQuiz = {
    words: shuffle(sound.words),
    index: 0,
    results: Array(sound.words.length).fill(null),
    missed: [],
  };
  $('read-flashcard').hidden = false;
  $('read-quiz-complete').hidden = true;
  renderReadQuizStep();
}

function renderDots(container, total, currentIndex, results) {
  container.innerHTML = '';
  for (let i = 0; i < total; i++) {
    const dot = document.createElement('span');
    dot.className = 'quiz-dot';
    if (results[i] === 'pass') dot.classList.add('is-pass');
    else if (results[i] === 'retry') dot.classList.add('is-retry');
    else if (i === currentIndex) dot.classList.add('is-current');
    container.appendChild(dot);
  }
}

function renderReadQuizStep() {
  const sound = getSoundById(ui.selectedSoundId);
  const q = ui.readQuiz;
  renderDots($('read-quiz-dots'), q.words.length, q.index, q.results);

  if (q.index >= q.words.length) {
    finishReadQuiz(sound);
    return;
  }

  const item = q.words[q.index];
  $('read-quiz-counter').textContent = `Word ${q.index + 1} of ${q.words.length}`;
  $('read-card-icon').textContent = item.icon;
  $('read-card-word').innerHTML = highlightWordHTML(item.word, sound.pattern);
  $('read-hint-grapheme').textContent = sound.grapheme;
}

function gradeReadQuiz(passed) {
  const q = ui.readQuiz;
  const item = q.words[q.index];
  if (!item) return;

  if (passed) {
    q.results[q.index] = 'pass';
    playChime('success');
  } else {
    q.results[q.index] = 'retry';
    q.missed.push(item);
    playChime('gentle');
  }
  q.index++;
  renderReadQuizStep();
}

function finishReadQuiz(sound) {
  const q = ui.readQuiz;
  const passedCount = q.results.filter((r) => r === 'pass').length;
  const total = q.words.length;
  recordQuizResult(progressState, sound.id, passedCount, total);
  playChime('celebrate');

  $('read-flashcard').hidden = true;
  const box = $('read-quiz-complete');
  box.hidden = false;

  const alreadyLearnt = isSoundLearnt(progressState, sound.id);
  const missedHtml = q.missed.length
    ? `<p class="complete-sub">Words to practise again:</p>
       <div class="retry-list">${q.missed.map((m) => `<span class="retry-chip">${m.icon} ${escapeHTML(m.word)}</span>`).join('')}</div>`
    : `<p class="complete-sub">Amazing! She pronounced all ${total} “${escapeHTML(sound.grapheme)}” words clearly.</p>`;

  box.innerHTML = `
    <div class="complete-stars" aria-hidden="true">${passedCount >= 8 ? '🌟🌟🌟' : passedCount >= 5 ? '🌟🌟' : '🌟'}</div>
    <h3 class="complete-title">${passedCount} / ${total} Words Mastered!</h3>
    ${missedHtml}
    <div class="complete-actions">
      <button type="button" class="btn btn-got-it" id="btn-complete-mark-learnt">
        ${alreadyLearnt ? '✓ Marked as Learnt' : `☑ Mark “${escapeHTML(sound.grapheme)}” as Learnt`}
      </button>
      <button type="button" class="btn btn-soft" id="btn-complete-retry">↻ Quiz Again</button>
      <button type="button" class="btn btn-primary" id="btn-complete-next-sound">Next Sound →</button>
    </div>
  `;

  $('btn-complete-mark-learnt').addEventListener('click', () => {
    setSoundLearnt(progressState, sound.id, true);
    $('lesson-learnt-checkbox').checked = true;
    updateHeaderBadges();
    $('btn-complete-mark-learnt').textContent = '✓ Marked as Learnt';
    showToast(`Saved “${sound.grapheme}” to her checklist!`);
  });
  $('btn-complete-retry').addEventListener('click', () => startReadQuiz(sound));
  $('btn-complete-next-sound').addEventListener('click', () => stepSound(1));
}

// --- SUB-MODE C: LISTEN & TAP QUIZ (Pictures + Words) ---
function startListenQuiz(sound) {
  ui.listenQuiz = {
    words: shuffle(sound.words),
    index: 0,
    results: Array(sound.words.length).fill(null),
    firstTryCorrect: 0,
    hadMistakeOnCurrent: false,
    locked: false,
    choices: [],
  };
  $('listen-prompt-box').hidden = false;
  $('listen-choices-grid').hidden = false;
  $('listen-quiz-complete').hidden = true;
  renderListenQuizStep(true);
}

function renderListenQuizStep(autoSpeak = true) {
  const sound = getSoundById(ui.selectedSoundId);
  const q = ui.listenQuiz;
  renderDots($('listen-quiz-dots'), q.words.length, q.index, q.results);

  if (q.index >= q.words.length) {
    finishListenQuiz(sound);
    return;
  }

  const target = q.words[q.index];
  q.hadMistakeOnCurrent = false;
  q.locked = false;

  const distractors = shuffle(sound.words.filter((w) => w.word !== target.word)).slice(0, 3);
  q.choices = shuffle([target, ...distractors]);

  $('listen-quiz-counter').textContent = `Word ${q.index + 1} of ${q.words.length}`;
  const fb = $('listen-feedback');
  fb.textContent = 'Listen carefully and tap the matching picture!';
  fb.className = 'listen-feedback';

  const grid = $('listen-choices-grid');
  grid.innerHTML = '';

  q.choices.forEach((choice) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `choice-card${ui.hideListenWords ? ' hide-word' : ''}`;
    btn.innerHTML = `
      <span class="choice-icon" aria-hidden="true">${choice.icon}</span>
      <span class="choice-word">${highlightWordHTML(choice.word, sound.pattern)}</span>
    `;
    btn.addEventListener('click', () => handleListenChoice(btn, choice, target));
    grid.appendChild(btn);
  });

  if (autoSpeak) {
    setTimeout(() => {
      if (ui.view === 'quiz' && ui.lessonMode === 'listen-quiz') {
        speakBritish(target.tts || target.word);
      }
    }, 240);
  }
}

function handleListenChoice(btn, choice, target) {
  const q = ui.listenQuiz;
  if (q.locked) return;
  const fb = $('listen-feedback');

  if (choice.word === target.word) {
    q.locked = true;
    btn.classList.add('is-correct');
    if (!q.hadMistakeOnCurrent) {
      q.firstTryCorrect++;
      q.results[q.index] = 'pass';
    } else {
      q.results[q.index] = 'retry';
    }
    fb.textContent = `Well done! That is “${target.word}” ${target.icon}`;
    fb.className = 'listen-feedback is-good';
    playChime('success');

    setTimeout(() => {
      q.index++;
      renderListenQuizStep(true);
    }, 950);
  } else {
    q.hadMistakeOnCurrent = true;
    btn.classList.remove('is-wrong');
    void btn.offsetWidth;
    btn.classList.add('is-wrong');
    fb.textContent = `That one is “${choice.word}”. Have another try!`;
    fb.className = 'listen-feedback is-try';
    playChime('gentle');
    speakBritish(target.tts || target.word);
  }
}

function finishListenQuiz(sound) {
  const q = ui.listenQuiz;
  const total = q.words.length;
  recordQuizResult(progressState, sound.id, q.firstTryCorrect, total);
  playChime('celebrate');

  $('listen-prompt-box').hidden = true;
  $('listen-choices-grid').hidden = true;
  const box = $('listen-quiz-complete');
  box.hidden = false;

  const alreadyLearnt = isSoundLearnt(progressState, sound.id);

  box.innerHTML = `
    <div class="complete-stars" aria-hidden="true">${q.firstTryCorrect >= 8 ? '🌟🌟🌟' : q.firstTryCorrect >= 5 ? '🌟🌟' : '🌟'}</div>
    <h3 class="complete-title">Brilliant Listening! ${q.firstTryCorrect} / ${total} First Try</h3>
    <p class="complete-sub">She completed all ${total} words for the “${escapeHTML(sound.grapheme)}” sound.</p>
    <div class="complete-actions">
      <button type="button" class="btn btn-got-it" id="btn-listen-mark-learnt">
        ${alreadyLearnt ? '✓ Marked as Learnt' : `☑ Mark “${escapeHTML(sound.grapheme)}” as Learnt`}
      </button>
      <button type="button" class="btn btn-soft" id="btn-listen-try-hard">📝 Try Words Only (Hard)</button>
      <button type="button" class="btn btn-primary" id="btn-listen-next">Next Sound →</button>
    </div>
  `;

  $('btn-listen-mark-learnt').addEventListener('click', () => {
    setSoundLearnt(progressState, sound.id, true);
    $('lesson-learnt-checkbox').checked = true;
    updateHeaderBadges();
    $('btn-listen-mark-learnt').textContent = '✓ Marked as Learnt';
    showToast(`Saved “${sound.grapheme}” to her checklist!`);
  });
  $('btn-listen-try-hard').addEventListener('click', () => {
    ui.lessonMode = 'word-listen-quiz';
    renderQuizView();
  });
  $('btn-listen-next').addEventListener('click', () => stepSound(1));
}

// --- SUB-MODE D: WORDS ONLY LISTENING QUIZ (HARD — NO PICTURES, ENGLISH TEXT ONLY) ---
function startWordListenQuiz(sound) {
  ui.wordListenQuiz = {
    words: shuffle(sound.words),
    index: 0,
    results: Array(sound.words.length).fill(null),
    firstTryCorrect: 0,
    hadMistakeOnCurrent: false,
    locked: false,
    choices: [],
  };
  $('word-listen-prompt-box').hidden = false;
  $('word-listen-choices-grid').hidden = false;
  $('word-listen-complete').hidden = true;
  renderWordListenStep(true);
}

function renderWordListenChoices(sound) {
  const q = ui.wordListenQuiz;
  const target = q.words[q.index];
  const hideHighlight = Boolean(progressState.settings.hideHardHighlight);
  const grid = $('word-listen-choices-grid');
  grid.innerHTML = '';

  q.choices.forEach((choice) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'word-only-card';
    btn.innerHTML = hideHighlight
      ? escapeHTML(choice.word)
      : highlightWordHTML(choice.word, sound.pattern);
    btn.addEventListener('click', () => handleWordListenChoice(btn, choice, target));
    grid.appendChild(btn);
  });
}

function renderWordListenStep(autoSpeak = true) {
  const sound = getSoundById(ui.selectedSoundId);
  const q = ui.wordListenQuiz;
  renderDots($('word-listen-dots'), q.words.length, q.index, q.results);

  if (q.index >= q.words.length) {
    finishWordListenQuiz(sound);
    return;
  }

  const target = q.words[q.index];
  q.hadMistakeOnCurrent = false;
  q.locked = false;

  const distractors = shuffle(sound.words.filter((w) => w.word !== target.word)).slice(0, 3);
  q.choices = shuffle([target, ...distractors]);

  $('word-listen-counter').textContent = `Word ${q.index + 1} of ${q.words.length}`;
  const fb = $('word-listen-feedback');
  fb.textContent = 'No pictures! Listen carefully and tap the matching English word.';
  fb.className = 'listen-feedback';

  renderWordListenChoices(sound);

  if (autoSpeak) {
    setTimeout(() => {
      if (ui.view === 'quiz' && ui.lessonMode === 'word-listen-quiz') {
        speakBritish(target.tts || target.word);
      }
    }, 240);
  }
}

function handleWordListenChoice(btn, choice, target) {
  const q = ui.wordListenQuiz;
  if (q.locked) return;
  const fb = $('word-listen-feedback');

  if (choice.word === target.word) {
    q.locked = true;
    btn.classList.add('is-correct');
    if (!q.hadMistakeOnCurrent) {
      q.firstTryCorrect++;
      q.results[q.index] = 'pass';
    } else {
      q.results[q.index] = 'retry';
    }
    fb.textContent = `Spot on! That word is “${target.word}”.`;
    fb.className = 'listen-feedback is-good';
    playChime('success');

    setTimeout(() => {
      q.index++;
      renderWordListenStep(true);
    }, 950);
  } else {
    q.hadMistakeOnCurrent = true;
    btn.classList.remove('is-wrong');
    void btn.offsetWidth;
    btn.classList.add('is-wrong');
    fb.textContent = `That says “${choice.word}”. Listen again and try another word!`;
    fb.className = 'listen-feedback is-try';
    playChime('gentle');
    speakBritish(target.tts || target.word);
  }
}

function finishWordListenQuiz(sound) {
  const q = ui.wordListenQuiz;
  const total = q.words.length;
  recordQuizResult(progressState, sound.id, q.firstTryCorrect, total);
  playChime('celebrate');

  $('word-listen-prompt-box').hidden = true;
  $('word-listen-choices-grid').hidden = true;
  const box = $('word-listen-complete');
  box.hidden = false;

  const alreadyLearnt = isSoundLearnt(progressState, sound.id);

  box.innerHTML = `
    <div class="complete-stars" aria-hidden="true">${q.firstTryCorrect >= 8 ? '🏆🌟🌟' : q.firstTryCorrect >= 5 ? '🌟🌟' : '🌟'}</div>
    <h3 class="complete-title">Words-Only Challenge Complete! ${q.firstTryCorrect} / ${total} First Try</h3>
    <p class="complete-sub">Fantastic reading! She matched all ${total} “${escapeHTML(sound.grapheme)}” words with no picture clues.</p>
    <div class="complete-actions">
      <button type="button" class="btn btn-got-it" id="btn-word-listen-mark-learnt">
        ${alreadyLearnt ? '✓ Marked as Learnt' : `☑ Mark “${escapeHTML(sound.grapheme)}” as Learnt`}
      </button>
      <button type="button" class="btn btn-soft" id="btn-word-listen-retry">↻ Play Hard Quiz Again</button>
      <button type="button" class="btn btn-primary" id="btn-word-listen-next">Next Sound →</button>
    </div>
  `;

  $('btn-word-listen-mark-learnt').addEventListener('click', () => {
    setSoundLearnt(progressState, sound.id, true);
    $('lesson-learnt-checkbox').checked = true;
    updateHeaderBadges();
    $('btn-word-listen-mark-learnt').textContent = '✓ Marked as Learnt';
    showToast(`Saved “${sound.grapheme}” to her checklist!`);
  });
  $('btn-word-listen-retry').addEventListener('click', () => startWordListenQuiz(sound));
  $('btn-word-listen-next').addEventListener('click', () => stepSound(1));
}

function stepSound(delta) {
  const idx = getSoundIndex(ui.selectedSoundId);
  const nextIdx = (idx + delta + PHONICS_SOUNDS.length) % PHONICS_SOUNDS.length;
  ui.selectedSoundId = PHONICS_SOUNDS[nextIdx].id;
  ui.previewSoundId = ui.selectedSoundId;
  renderQuizView();
}

// ============================================================================
// VIEW 3: CHECKLIST & PARENT REVIEW TEST
// ============================================================================
function renderChecklistView() {
  const learntCount = countLearnt();
  const total = PHONICS_SOUNDS.length;
  const pct = Math.round((learntCount / total) * 100);

  $('overall-progress-fill').style.width = `${pct}%`;
  $('overall-progress-text').textContent = `${learntCount} of ${total} sounds learnt (${pct}%)`;
  $('count-learnt').textContent = String(learntCount);
  $('count-remaining').textContent = String(total - learntCount);

  const reviewBtn = $('btn-start-review-test');
  reviewBtn.disabled = learntCount === 0;
  $('review-cta-note').textContent =
    learntCount === 0
      ? 'Tick at least 1 sound below to start a mixed review test.'
      : `Ready to quiz random words from her ${learntCount} learnt sound${learntCount === 1 ? '' : 's'}.`;

  const container = $('checklist-groups');
  container.innerHTML = '';

  SOUND_GROUPS.forEach((group) => {
    const items = PHONICS_SOUNDS.filter((s) => {
      if (s.category !== group.id) return false;
      const learnt = isSoundLearnt(progressState, s.id);
      if (ui.checkFilter === 'learnt') return learnt;
      if (ui.checkFilter === 'remaining') return !learnt;
      return true;
    });

    if (items.length === 0) return;

    const section = document.createElement('section');
    section.className = 'checklist-group';
    const learntInGroup = PHONICS_SOUNDS.filter(
      (s) => s.category === group.id && isSoundLearnt(progressState, s.id)
    ).length;
    const totalInGroup = PHONICS_SOUNDS.filter((s) => s.category === group.id).length;

    section.innerHTML = `
      <h3 class="checklist-group-title">
        <span class="cat-dot ${group.id}" aria-hidden="true"></span>
        ${escapeHTML(group.label)} (${learntInGroup}/${totalInGroup})
      </h3>
    `;

    const grid = document.createElement('div');
    grid.className = 'checklist-grid';

    items.forEach((sound) => {
      const rec = progressState.learnt[sound.id] || {};
      const learnt = isSoundLearnt(progressState, sound.id);
      const firstWord = sound.words[0];

      const metaParts = [];
      if (learnt && rec.learntAt) metaParts.push(`Learnt ${formatShortDate(rec.learntAt)}`);
      else metaParts.push(`e.g. ${firstWord.word} ${firstWord.icon}`);
      if (typeof rec.bestScore === 'number') {
        metaParts.push(`Best: ${rec.bestScore}/${rec.totalWords || 10}`);
      }

      const row = document.createElement('div');
      row.className = `check-item${learnt ? ' is-learnt' : ''}`;
      const checkId = `chk-${sound.id}`;

      row.innerHTML = `
        <label class="check-item-label" for="${checkId}">
          <input type="checkbox" class="check-row-input" id="${checkId}" ${learnt ? 'checked' : ''}>
          <span class="custom-check" aria-hidden="true"></span>
          <span class="check-grapheme" data-cat="${sound.category}">${escapeHTML(sound.grapheme)}</span>
          <span class="check-info">
            <span class="check-name">${escapeHTML(sound.title)}</span>
            <span class="check-meta">${escapeHTML(metaParts.join(' · '))}</span>
          </span>
        </label>
        <div class="check-item-actions">
          <button type="button" class="check-mini-btn" data-action="hear" title="Hear sound" aria-label="Hear ${escapeHTML(sound.title)}">🔊</button>
          <button type="button" class="check-mini-btn" data-action="quiz" title="Practice & Quiz" aria-label="Quiz ${escapeHTML(sound.title)}">🎯</button>
        </div>
      `;

      const input = row.querySelector(`#${checkId}`);
      input.addEventListener('change', () => {
        setSoundLearnt(progressState, sound.id, input.checked);
        updateHeaderBadges();
        renderChecklistView();
        showToast(input.checked ? `Ticked “${sound.grapheme}” as learnt ✓` : `Unchecked “${sound.grapheme}”`);
      });

      row.querySelector('[data-action="hear"]').addEventListener('click', () => {
        speakPhonicSound(sound, progressState.settings.tapMode);
      });

      row.querySelector('[data-action="quiz"]').addEventListener('click', () => {
        ui.selectedSoundId = sound.id;
        ui.previewSoundId = sound.id;
        ui.lessonMode = 'read-quiz';
        switchView('quiz');
      });

      grid.appendChild(row);
    });

    section.appendChild(grid);
    container.appendChild(section);
  });

  if (container.children.length === 0) {
    container.innerHTML = `<p class="section-lead">No sounds match this filter yet.</p>`;
  }
}

// --- Parent Review Test (Mixed words from checked-off Learnt sounds) ---
function startParentReviewTest() {
  const learntSounds = PHONICS_SOUNDS.filter((s) => isSoundLearnt(progressState, s.id));
  if (learntSounds.length === 0) return;

  const pool = [];
  const shuffledSounds = shuffle(learntSounds);
  const perSound = Math.max(1, Math.ceil(10 / shuffledSounds.length));

  shuffledSounds.forEach((sound) => {
    shuffle(sound.words)
      .slice(0, perSound)
      .forEach((w) => pool.push({ sound, word: w.word, icon: w.icon, tts: w.tts }));
  });

  const selectedItems = shuffle(pool).slice(0, Math.min(12, Math.max(10, learntSounds.length)));

  ui.reviewTest = {
    active: true,
    items: selectedItems,
    index: 0,
    results: Array(selectedItems.length).fill(null),
    needsWorkSounds: new Set(),
  };

  $('review-test-panel').hidden = false;
  $('review-flashcard').hidden = false;
  $('review-complete-card').hidden = true;
  $('review-test-subtitle').textContent = `Testing ${selectedItems.length} words from her ${learntSounds.length} learnt sound${learntSounds.length === 1 ? '' : 's'}.`;
  $('review-test-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  renderReviewStep();
}

function renderReviewStep() {
  const r = ui.reviewTest;
  renderDots($('review-dots'), r.items.length, r.index, r.results);

  if (r.index >= r.items.length) {
    finishParentReview();
    return;
  }

  const entry = r.items[r.index];
  $('review-counter').textContent = `Word ${r.index + 1} of ${r.items.length}`;
  $('review-sound-pill').textContent = `Sound: ${entry.sound.grapheme} (${entry.sound.title})`;
  const iconEl = $('review-card-icon');
  iconEl.textContent = entry.icon;
  iconEl.hidden = ui.reviewTextOnly;
  $('review-card-word').innerHTML = highlightWordHTML(entry.word, entry.sound.pattern);
}

function gradeReviewStep(remembered) {
  const r = ui.reviewTest;
  const entry = r.items[r.index];
  if (!entry) return;

  if (remembered) {
    r.results[r.index] = 'pass';
    playChime('success');
  } else {
    r.results[r.index] = 'retry';
    r.needsWorkSounds.add(entry.sound.id);
    playChime('gentle');
  }
  r.index++;
  renderReviewStep();
}

function finishParentReview() {
  const r = ui.reviewTest;
  const passed = r.results.filter((x) => x === 'pass').length;
  const total = r.items.length;
  playChime('celebrate');

  $('review-flashcard').hidden = true;
  const box = $('review-complete-card');
  box.hidden = false;

  const needSounds = [...r.needsWorkSounds].map((id) => getSoundById(id));
  const needHtml = needSounds.length
    ? `<p class="complete-sub">Sounds that could use a quick refresher:</p>
       <div class="retry-list">${needSounds.map((s) => `<span class="retry-chip">${escapeHTML(s.grapheme)} (${escapeHTML(s.title)})</span>`).join('')}</div>`
    : `<p class="complete-sub">Superstar! She remembered every single sound she has learnt!</p>`;

  box.innerHTML = `
    <div class="complete-stars" aria-hidden="true">${passed === total ? '🏆🌟🌟' : '🌟🌟'}</div>
    <h3 class="complete-title">Review Complete: ${passed} / ${total} Remembered</h3>
    ${needHtml}
    <div class="complete-actions">
      ${needSounds.length ? `<button type="button" class="btn btn-try-again" id="btn-review-uncheck">Untick Sounds Needing Practice</button>` : ''}
      <button type="button" class="btn btn-soft" id="btn-review-again">↻ Test Again</button>
      <button type="button" class="btn btn-primary" id="btn-review-done">Done</button>
    </div>
  `;

  if (needSounds.length) {
    $('btn-review-uncheck').addEventListener('click', () => {
      needSounds.forEach((s) => setSoundLearnt(progressState, s.id, false));
      updateHeaderBadges();
      renderChecklistView();
      showToast('Unticked sounds so she can practise them again.');
      $('review-test-panel').hidden = true;
    });
  }
  $('btn-review-again').addEventListener('click', () => startParentReviewTest());
  $('btn-review-done').addEventListener('click', () => {
    $('review-test-panel').hidden = true;
  });
}

// ============================================================================
// Event Wiring & Boot
// ============================================================================
function wireEvents() {
  // Top Nav Tabs
  document.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchView(tab.dataset.view));
  });

  // Header Speed Dropdown
  $('header-speed-select').addEventListener('change', (e) => {
    applySpeechRate(Number(e.target.value), true);
  });

  // Drawer Speed Presets & Slider
  document.querySelectorAll('[data-speed-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applySpeechRate(Number(btn.dataset.speedPreset), true);
      speakBritish('food');
    });
  });

  $('speed-slider').addEventListener('input', (e) => {
    applySpeechRate(Number(e.target.value), false);
  });

  // Voice settings drawer
  $('btn-voice-settings').addEventListener('click', () => {
    const drawer = $('voice-drawer');
    drawer.hidden = !drawer.hidden;
  });
  $('btn-close-voice').addEventListener('click', () => {
    $('voice-drawer').hidden = true;
  });

  $('toggle-female-only').addEventListener('change', (e) => {
    progressState.settings.femaleOnly = e.target.checked;
    setFemaleOnly(e.target.checked);
    progressState.settings.voiceURI = '';
    setSelectedVoice('');
    saveProgress(progressState);
    populateVoiceSelect(getUKAndEnglishVoices(e.target.checked));
    showToast(e.target.checked ? 'Showing British female voices 👩' : 'Showing all UK voices');
  });

  $('voice-select').addEventListener('change', (e) => {
    progressState.settings.voiceURI = e.target.value;
    setSelectedVoice(e.target.value);
    saveProgress(progressState);
    populateVoiceSelect(getUKAndEnglishVoices(progressState.settings.femaleOnly));
    speakBritish('Hello! Let us learn British phonics together.');
  });

  $('btn-test-voice').addEventListener('click', () => {
    speakBritish('food. moon. spoon.');
  });

  document.querySelectorAll('[data-tap-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      progressState.settings.tapMode = btn.dataset.tapMode;
      saveProgress(progressState);
      updateHeaderBadges();
    });
  });

  // View 1 filters & preview bar
  document.querySelectorAll('[data-group]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.groupFilter = btn.dataset.group;
      document.querySelectorAll('[data-group]').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderSoundsView();
    });
  });

  $('bar-replay-btn').addEventListener('click', () => {
    const sound = getSoundById(ui.previewSoundId);
    speakPhonicSound(sound, progressState.settings.tapMode);
  });
  $('bar-hear-example').addEventListener('click', () => {
    const sound = getSoundById(ui.previewSoundId);
    speakBritish(sound.words[0].tts || sound.words[0].word);
  });
  $('bar-practice-btn').addEventListener('click', () => {
    ui.selectedSoundId = ui.previewSoundId;
    ui.lessonMode = 'learn';
    switchView('quiz');
  });

  // View 2: Learn & Quiz navigation
  $('btn-prev-sound').addEventListener('click', () => stepSound(-1));
  $('btn-next-sound').addEventListener('click', () => stepSound(1));

  $('btn-open-picker').addEventListener('click', () => {
    const panel = $('sound-picker-panel');
    const willOpen = panel.hidden;
    panel.hidden = !willOpen;
    $('btn-open-picker').setAttribute('aria-expanded', String(willOpen));
    if (willOpen) renderSoundPicker();
  });
  $('btn-close-picker').addEventListener('click', () => {
    $('sound-picker-panel').hidden = true;
    $('btn-open-picker').setAttribute('aria-expanded', 'false');
  });

  document.querySelectorAll('[data-lesson-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.lessonMode = btn.dataset.lessonMode;
      renderQuizView();
    });
  });

  $('lesson-learnt-checkbox').addEventListener('change', (e) => {
    const sound = getSoundById(ui.selectedSoundId);
    setSoundLearnt(progressState, sound.id, e.target.checked);
    updateHeaderBadges();
    showToast(e.target.checked ? `Marked “${sound.grapheme}” as learnt ✓` : `Unchecked “${sound.grapheme}”`);
  });

  $('hero-play-sound').addEventListener('click', () => {
    const sound = getSoundById(ui.selectedSoundId);
    speakPhonicSound(sound, progressState.settings.tapMode);
  });
  $('btn-read-all-10').addEventListener('click', readAllTenWords);
  $('btn-start-quiz-cta').addEventListener('click', () => {
    ui.lessonMode = 'read-quiz';
    renderQuizView();
  });

  // Read & Say Quiz controls
  $('btn-read-hear-word').addEventListener('click', () => {
    const item = ui.readQuiz.words[ui.readQuiz.index];
    if (item) speakBritish(item.tts || item.word);
  });
  $('btn-read-hear-sound').addEventListener('click', () => {
    const sound = getSoundById(ui.selectedSoundId);
    speakPhonicSound(sound, 'sound-only');
  });
  $('btn-read-got-it').addEventListener('click', () => gradeReadQuiz(true));
  $('btn-read-retry').addEventListener('click', () => gradeReadQuiz(false));

  // Listen & Tap (Pictures) Quiz controls
  $('btn-listen-replay').addEventListener('click', () => {
    const item = ui.listenQuiz.words[ui.listenQuiz.index];
    if (item) speakBritish(item.tts || item.word);
  });
  $('btn-listen-slower').addEventListener('click', () => {
    const item = ui.listenQuiz.words[ui.listenQuiz.index];
    if (item) speakBritish(item.tts || item.word, { rate: clampSpeechRate(getSpeechRate() - 0.12) });
  });
  $('toggle-hide-words').addEventListener('change', (e) => {
    ui.hideListenWords = e.target.checked;
    document.querySelectorAll('.choice-card').forEach((c) => {
      c.classList.toggle('hide-word', ui.hideListenWords);
    });
  });

  // Words Only (Hard) Listening Quiz controls
  $('btn-word-listen-replay').addEventListener('click', () => {
    const item = ui.wordListenQuiz.words[ui.wordListenQuiz.index];
    if (item) speakBritish(item.tts || item.word);
  });
  $('btn-word-listen-slower').addEventListener('click', () => {
    const item = ui.wordListenQuiz.words[ui.wordListenQuiz.index];
    if (item) speakBritish(item.tts || item.word, { rate: clampSpeechRate(getSpeechRate() - 0.12) });
  });
  $('toggle-hide-highlight').addEventListener('change', (e) => {
    progressState.settings.hideHardHighlight = e.target.checked;
    saveProgress(progressState);
    if (ui.view === 'quiz' && ui.lessonMode === 'word-listen-quiz' && ui.wordListenQuiz.index < ui.wordListenQuiz.words.length) {
      renderWordListenChoices(getSoundById(ui.selectedSoundId));
    }
  });

  // View 3: Checklist controls
  document.querySelectorAll('[data-check-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.checkFilter = btn.dataset.checkFilter;
      document.querySelectorAll('[data-check-filter]').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderChecklistView();
    });
  });

  $('btn-start-review-test').addEventListener('click', startParentReviewTest);
  $('btn-close-review').addEventListener('click', () => {
    $('review-test-panel').hidden = true;
  });
  $('toggle-review-text-only').addEventListener('change', (e) => {
    ui.reviewTextOnly = e.target.checked;
    if (ui.reviewTest.active && ui.reviewTest.index < ui.reviewTest.items.length) {
      $('review-card-icon').hidden = ui.reviewTextOnly;
    }
  });
  $('btn-review-hear').addEventListener('click', () => {
    const item = ui.reviewTest.items[ui.reviewTest.index];
    if (item) speakBritish(item.tts || item.word);
  });
  $('btn-review-remembered').addEventListener('click', () => gradeReviewStep(true));
  $('btn-review-needs-work').addEventListener('click', () => gradeReviewStep(false));

  // Backup / Restore / Reset
  $('btn-export-progress').addEventListener('click', () => {
    const json = exportProgressJSON(progressState);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `little-owl-phonics-progress-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Backup file downloaded!');
  });

  $('btn-import-progress').addEventListener('click', () => {
    $('import-file-input').click();
  });

  $('import-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const restored = parseImportedProgress(text);
      progressState.learnt = restored.learnt;
      progressState.settings = restored.settings;
      saveProgress(progressState);
      setSpeechRate(progressState.settings.speechRate);
      setFemaleOnly(progressState.settings.femaleOnly);
      setSelectedVoice(progressState.settings.voiceURI);
      populateVoiceSelect(getUKAndEnglishVoices(progressState.settings.femaleOnly));
      updateHeaderBadges();
      renderChecklistView();
      showToast('Progress restored successfully!');
    } catch {
      showToast('Could not read that backup file.');
    } finally {
      e.target.value = '';
    }
  });

  $('btn-reset-progress').addEventListener('click', () => {
    if (window.confirm('Clear all ticked checkboxes and quiz scores?')) {
      resetAllProgress(progressState);
      updateHeaderBadges();
      renderChecklistView();
      showToast('Checklist cleared.');
    }
  });
}

function boot() {
  setSpeechRate(progressState.settings.speechRate);
  setFemaleOnly(progressState.settings.femaleOnly);
  setSelectedVoice(progressState.settings.voiceURI);
  initSpeech(populateVoiceSelect);
  wireEvents();
  updateHeaderBadges();
  renderSoundsView();
}

boot();
