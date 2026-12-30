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
  speakSingleSyllable,
  speakWordBySyllables,
  stopSpeaking,
  playChime,
} from './speech.js';
import {
  loadProgress,
  saveProgress,
  isSoundLearnt,
  setSoundLearnt,
  recordQuizResult,
  pickNonRepeatingWords,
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
  selectedSoundId: 'oo-long',      // Defaults to 'oo' so user sees example right away
  previewSoundId: 'a',             // Active tile in All Sounds summary
  lessonMode: 'learn',             // 'learn' | 'read-quiz' | 'listen-quiz' | 'word-listen-quiz'
  syllableFilter: 'all',           // 'all' | '1' | '2' | '3+'
  checkFilter: 'all',              // 'all' | 'learnt' | 'remaining'
  hideListenWords: false,
  reviewTextOnly: false,
  readingAllCancelToken: 0,

  readQuiz: {
    words: [],
    index: 0,
    results: [],
    missed: [],
    remainingFresh: 0,
    totalBank: 20,
  },

  listenQuiz: {
    words: [],
    index: 0,
    results: [],
    firstTryCorrect: 0,
    hadMistakeOnCurrent: false,
    locked: false,
    choices: [],
    remainingFresh: 0,
    totalBank: 20,
  },

  wordListenQuiz: {
    words: [],
    index: 0,
    results: [],
    firstTryCorrect: 0,
    hadMistakeOnCurrent: false,
    locked: false,
    choices: [],
    remainingFresh: 0,
    totalBank: 20,
  },

  reviewTest: {
    active: false,
    items: [],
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
 * Highlight the target phonics grapheme inside a plain word string.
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

/**
 * Render syllables with colour-coded inline chips while preserving exact highlight of the target grapheme
 * even if the grapheme sits inside one syllable (or spans across a syllable boundary).
 */
function buildHighlightedSyllables(wordObj, pattern, highlightEnabled = true) {
  const syllables = wordObj.s && wordObj.s.length ? wordObj.s : [wordObj.word];
  const joined = syllables.join('');

  let matchStart = -1;
  let matchEnd = -1;
  if (highlightEnabled && pattern) {
    try {
      const m = joined.match(new RegExp(`(${pattern})`, 'i'));
      if (m && m.index !== undefined) {
        matchStart = m.index;
        matchEnd = m.index + m[0].length;
      }
    } catch {
      // ignore invalid regex
    }
  }

  let offset = 0;
  return syllables.map((syl, idx) => {
    const start = offset;
    const end = offset + syl.length;
    offset = end;

    let html;
    if (matchStart !== -1 && matchEnd > start && matchStart < end) {
      const hStart = Math.max(0, matchStart - start);
      const hEnd = Math.min(syl.length, matchEnd - start);
      html =
        escapeHTML(syl.slice(0, hStart)) +
        `<mark>${escapeHTML(syl.slice(hStart, hEnd))}</mark>` +
        escapeHTML(syl.slice(hEnd));
    } else {
      html = escapeHTML(syl);
    }
    return { syl, html, idx };
  });
}

function renderInlineSyllablesHTML(wordObj, pattern, showSplits = true, highlightEnabled = true) {
  const parts = buildHighlightedSyllables(wordObj, pattern, highlightEnabled);
  if (!showSplits || parts.length <= 1) {
    return highlightEnabled ? highlightWordHTML(wordObj.word, pattern) : escapeHTML(wordObj.word);
  }
  return parts
    .map(
      (p) =>
        `<span class="syl-seg syl-c-${p.idx % 4}" data-syl-idx="${p.idx}">${p.html}</span>`
    )
    .join('<span class="syl-dot" aria-hidden="true">·</span>');
}

function formatSyllableBadge(count) {
  const dots = '●'.repeat(Math.min(4, count));
  return `${dots} ${count} ${count === 1 ? 'Syllable' : 'Syllables'}`;
}

function formatSyllableCompact(count) {
  const dots = '●'.repeat(Math.min(4, count));
  return `${dots} ${count} syl`;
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

/**
 * Render interactive large syllable buttons on flashcards (Say & Check / Review Test).
 */
function renderInteractiveSyllables(container, wordObj, pattern) {
  const parts = buildHighlightedSyllables(wordObj, pattern, true);
  container.innerHTML = '';

  parts.forEach((p, idx) => {
    if (idx > 0) {
      const sep = document.createElement('span');
      sep.className = 'syl-big-dot';
      sep.setAttribute('aria-hidden', 'true');
      sep.textContent = '·';
      container.appendChild(sep);
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `syl-block syl-c-${idx % 4}`;
    btn.dataset.sylIdx = String(idx);
    btn.innerHTML = p.html;
    btn.setAttribute('aria-label', `Hear syllable ${p.syl}`);
    btn.addEventListener('click', () => {
      container.querySelectorAll('.syl-block.is-active-syl').forEach((el) => el.classList.remove('is-active-syl'));
      btn.classList.add('is-active-syl');
      speakSingleSyllable(wordObj, idx).then(() => {
        btn.classList.remove('is-active-syl');
      });
    });
    container.appendChild(btn);
  });
}

function animateSyllableStage(container, wordObj) {
  const blocks = Array.from(container.querySelectorAll('.syl-block'));
  speakWordBySyllables(wordObj, (step) => {
    blocks.forEach((b) => b.classList.remove('is-active-syl', 'is-full-blend'));
    if (typeof step === 'number' && blocks[step]) {
      blocks[step].classList.add('is-active-syl');
    } else if (step === 'full') {
      blocks.forEach((b) => b.classList.add('is-full-blend'));
    }
  });
}

// ============================================================================
// Navigation, Speed & Voice Header Sync
// ============================================================================
function syncSpeedUI() {
  const rate = getSpeechRate();
  const headerSelect = $('header-speed-select');
  const speedPill = headerSelect.closest('.speed-pill');
  const speedIcon = $('speed-icon');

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
  $('toggle-show-syllables').checked = progressState.settings.showSyllables !== false;
  $('toggle-hard-syllables').checked = Boolean(progressState.settings.showHardSyllables);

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
    const shortName = active.name.split(' ')[0].slice(0, 9);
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
  $('bar-example').innerHTML = `e.g. <strong>${escapeHTML(firstWord.word)}</strong> ${firstWord.icon} · ${sound.words.length} practice words ready`;
  $('bar-hear-example').textContent = `Hear “${firstWord.word}”`;
  $('bar-practice-btn').textContent = `Practice ${sound.words.length} Words →`;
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
// VIEW 2: LEARN & QUIZ (ONE SOUND AT A TIME, 20 WORDS + SYLLABLES)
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
      ui.syllableFilter = 'all';
      $('sound-picker-panel').hidden = true;
      $('btn-open-picker').setAttribute('aria-expanded', 'false');
      renderQuizView();
      speakPhonicSound(sound, progressState.settings.tapMode);
    });
    grid.appendChild(btn);
  });
}

function getFilteredWordsForLearn(sound) {
  return sound.words.filter((w) => {
    const len = w.s ? w.s.length : 1;
    if (ui.syllableFilter === '1') return len === 1;
    if (ui.syllableFilter === '2') return len === 2;
    if (ui.syllableFilter === '3+') return len >= 3;
    return true;
  });
}

function updateSyllableFilterCounts(sound) {
  const c1 = sound.words.filter((w) => (w.s?.length || 1) === 1).length;
  const c2 = sound.words.filter((w) => (w.s?.length || 1) === 2).length;
  const c3 = sound.words.filter((w) => (w.s?.length || 1) >= 3).length;

  const btns = $('syllable-filters').querySelectorAll('[data-syl-filter]');
  btns.forEach((btn) => {
    const f = btn.dataset.sylFilter;
    btn.classList.toggle('is-active', f === ui.syllableFilter);
    if (f === 'all') btn.textContent = `All (${sound.words.length})`;
    else if (f === '1') btn.textContent = `● 1 Syl (${c1})`;
    else if (f === '2') btn.textContent = `●● 2 Syl (${c2})`;
    else if (f === '3+') {
      btn.textContent = `●●● 3+ Syl (${c3})`;
      btn.hidden = c3 === 0;
    }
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
  $('hero-hint').textContent = `${sound.hint} ${sound.words.length} words with 1, 2 & 3+ syllable breakdowns.`;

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
    updateSyllableFilterCounts(sound);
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
  const showSplits = progressState.settings.showSyllables !== false;
  const words = getFilteredWordsForLearn(sound);

  if (words.length === 0) {
    grid.innerHTML = `<p class="section-lead">No words in this syllable group for “${escapeHTML(sound.grapheme)}”.</p>`;
    return;
  }

  words.forEach((item) => {
    const sylCount = item.s ? item.s.length : 1;
    const card = document.createElement('div');
    card.className = 'word-card';
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', `Hear word ${item.word}, ${sylCount} ${sylCount === 1 ? 'syllable' : 'syllables'}`);

    const soundOutBtnHtml =
      sylCount > 1 || item.ts
        ? `<button type="button" class="word-syl-btn" data-action="sound-out" aria-label="Sound out ${escapeHTML(item.word)} clearly">🧩 Sound Out</button>`
        : `<span class="word-audio-hint">🔊 Tap to hear</span>`;

    const noteHtml = item.note ? `<span class="word-glide-note" title="${escapeHTML(item.note)}">🇬🇧 Soft glide</span>` : '';

    card.innerHTML = `
      <span class="word-syl-tag syl-tag-${Math.min(4, sylCount)}">${formatSyllableCompact(sylCount)}</span>
      <div class="word-icon-frame" aria-hidden="true">${item.icon}</div>
      <div class="word-text">${renderInlineSyllablesHTML(item, sound.pattern, showSplits, true)}</div>
      ${noteHtml}
      ${soundOutBtnHtml}
    `;

    const playWhole = () => {
      ui.readingAllCancelToken++;
      grid.querySelectorAll('.word-card.is-speaking').forEach((c) => c.classList.remove('is-speaking'));
      card.classList.add('is-speaking');
      speakBritish(item.tts || item.word).then(() => {
        card.classList.remove('is-speaking');
      });
    };

    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-action="sound-out"]')) return;
      playWhole();
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        playWhole();
      }
    });

    const soundOutBtn = card.querySelector('[data-action="sound-out"]');
    if (soundOutBtn) {
      soundOutBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ui.readingAllCancelToken++;
        grid.querySelectorAll('.word-card.is-speaking').forEach((c) => c.classList.remove('is-speaking'));
        card.classList.add('is-speaking');
        const segs = Array.from(card.querySelectorAll('.syl-seg'));
        speakWordBySyllables(item, (step) => {
          segs.forEach((s) => s.classList.remove('is-active-syl'));
          if (typeof step === 'number' && segs[step]) {
            segs[step].classList.add('is-active-syl');
          } else if (step === 'done') {
            card.classList.remove('is-speaking');
          }
        });
      });
    }

    grid.appendChild(card);
  });
}

async function readAllShownWords() {
  const sound = getSoundById(ui.selectedSoundId);
  const words = getFilteredWordsForLearn(sound);
  const myToken = ++ui.readingAllCancelToken;
  const cards = Array.from($('words-grid').querySelectorAll('.word-card'));

  for (let i = 0; i < words.length; i++) {
    if (ui.readingAllCancelToken !== myToken) return;
    cards.forEach((c) => c.classList.remove('is-speaking'));
    if (cards[i]) {
      cards[i].classList.add('is-speaking');
      cards[i].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    await speakBritish(words[i].tts || words[i].word);
    if (ui.readingAllCancelToken !== myToken) return;
    await new Promise((r) => setTimeout(r, 420));
  }
  cards.forEach((c) => c.classList.remove('is-speaking'));
}

// --- SUB-MODE B: SAY & CHECK QUIZ (10 non-repeating words from 20-word bank) ---
function startReadQuiz(sound) {
  const pick = pickNonRepeatingWords(progressState, sound.id, 'read-quiz', sound.words, 10);
  ui.readQuiz = {
    words: pick.words,
    index: 0,
    results: Array(pick.words.length).fill(null),
    missed: [],
    remainingFresh: pick.remainingFresh,
    totalBank: pick.totalBank,
  };
  $('read-pool-badge').textContent = pick.remainingFresh > 0
    ? `10 fresh · ${pick.remainingFresh} more unseen`
    : `10 of ${pick.totalBank} words`;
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
  const sylCount = item.s ? item.s.length : 1;
  $('read-quiz-counter').textContent = `Word ${q.index + 1} of ${q.words.length}`;

  const badge = $('read-syl-badge');
  badge.textContent = formatSyllableBadge(sylCount);
  badge.className = `syl-count-pill syl-tag-${Math.min(4, sylCount)}`;

  $('read-card-icon').textContent = item.icon;
  renderInteractiveSyllables($('read-card-syllables'), item, sound.pattern);
  $('read-hint-grapheme').textContent = sound.grapheme;
  $('btn-read-sound-out').hidden = sylCount <= 1 && !item.ts;
  $('read-card-prompt').textContent = item.note
    ? `${item.note}. Tap 🧩 Sound Out Syllables to hear every sound clearly!`
    : sylCount > 1
    ? `This word has ${sylCount} syllables. Tap each syllable block to practise blending, or read the full word aloud!`
    : 'Ask her to read this 1-syllable word aloud, then tap to check the British pronunciation.';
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
  const nextLabel = q.remainingFresh > 0 ? `↻ Next ${q.remainingFresh} New Words` : '↻ New 10-Word Round';
  const missedHtml = q.missed.length
    ? `<p class="complete-sub">Words to practise again:</p>
       <div class="retry-list">${q.missed.map((m) => `<span class="retry-chip">${m.icon} ${escapeHTML((m.s || [m.word]).join('·'))}</span>`).join('')}</div>`
    : `<p class="complete-sub">Amazing! She pronounced all ${total} “${escapeHTML(sound.grapheme)}” words clearly.</p>`;

  box.innerHTML = `
    <div class="complete-stars" aria-hidden="true">${passedCount >= 8 ? '🌟🌟🌟' : passedCount >= 5 ? '🌟🌟' : '🌟'}</div>
    <h3 class="complete-title">${passedCount} / ${total} Words Mastered!</h3>
    ${missedHtml}
    <div class="complete-actions">
      <button type="button" class="btn btn-got-it" id="btn-complete-mark-learnt">
        ${alreadyLearnt ? '✓ Marked as Learnt' : `☑ Mark “${escapeHTML(sound.grapheme)}” as Learnt`}
      </button>
      <button type="button" class="btn btn-soft" id="btn-complete-retry">${nextLabel}</button>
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

// --- SUB-MODE C: LISTEN & TAP QUIZ (Pictures + Words, 10 non-repeating words) ---
function startListenQuiz(sound) {
  const pick = pickNonRepeatingWords(progressState, sound.id, 'listen-quiz', sound.words, 10);
  ui.listenQuiz = {
    words: pick.words,
    index: 0,
    results: Array(pick.words.length).fill(null),
    firstTryCorrect: 0,
    hadMistakeOnCurrent: false,
    locked: false,
    choices: [],
    remainingFresh: pick.remainingFresh,
    totalBank: pick.totalBank,
  };
  $('listen-pool-badge').textContent = pick.remainingFresh > 0
    ? `10 fresh · ${pick.remainingFresh} more unseen`
    : `10 of ${pick.totalBank} words`;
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
  $('btn-listen-sound-out').hidden = (target.s?.length || 1) <= 1;
  const fb = $('listen-feedback');
  fb.textContent = 'Listen carefully and tap the matching picture!';
  fb.className = 'listen-feedback';

  const showSplits = progressState.settings.showSyllables !== false;
  const grid = $('listen-choices-grid');
  grid.innerHTML = '';

  q.choices.forEach((choice) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `choice-card${ui.hideListenWords ? ' hide-word' : ''}`;
    btn.innerHTML = `
      <span class="choice-icon" aria-hidden="true">${choice.icon}</span>
      <span class="choice-word">${renderInlineSyllablesHTML(choice, sound.pattern, showSplits, true)}</span>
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
    const splitLabel = (target.s || [target.word]).join(' · ');
    fb.textContent = `Well done! That is “${splitLabel}” ${target.icon}`;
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
  const nextLabel = q.remainingFresh > 0 ? `↻ Next ${q.remainingFresh} New Words` : '↻ New 10-Word Round';

  box.innerHTML = `
    <div class="complete-stars" aria-hidden="true">${q.firstTryCorrect >= 8 ? '🌟🌟🌟' : q.firstTryCorrect >= 5 ? '🌟🌟' : '🌟'}</div>
    <h3 class="complete-title">Brilliant Listening! ${q.firstTryCorrect} / ${total} First Try</h3>
    <p class="complete-sub">She completed 10 words for “${escapeHTML(sound.grapheme)}”. ${q.remainingFresh > 0 ? `${q.remainingFresh} brand-new words are ready for the next round!` : 'All 20 words covered!'}</p>
    <div class="complete-actions">
      <button type="button" class="btn btn-got-it" id="btn-listen-mark-learnt">
        ${alreadyLearnt ? '✓ Marked as Learnt' : `☑ Mark “${escapeHTML(sound.grapheme)}” as Learnt`}
      </button>
      <button type="button" class="btn btn-soft" id="btn-listen-next-round">${nextLabel}</button>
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
  $('btn-listen-next-round').addEventListener('click', () => startListenQuiz(sound));
  $('btn-listen-try-hard').addEventListener('click', () => {
    ui.lessonMode = 'word-listen-quiz';
    renderQuizView();
  });
  $('btn-listen-next').addEventListener('click', () => stepSound(1));
}

// --- SUB-MODE D: WORDS ONLY LISTENING QUIZ (HARD — NO PICTURES, 10 NON-REPEATING) ---
function startWordListenQuiz(sound) {
  const pick = pickNonRepeatingWords(progressState, sound.id, 'word-listen-quiz', sound.words, 10);
  ui.wordListenQuiz = {
    words: pick.words,
    index: 0,
    results: Array(pick.words.length).fill(null),
    firstTryCorrect: 0,
    hadMistakeOnCurrent: false,
    locked: false,
    choices: [],
    remainingFresh: pick.remainingFresh,
    totalBank: pick.totalBank,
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
  const showHardSyl = Boolean(progressState.settings.showHardSyllables);
  const grid = $('word-listen-choices-grid');
  grid.innerHTML = '';

  q.choices.forEach((choice) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'word-only-card';
    btn.innerHTML = renderInlineSyllablesHTML(choice, sound.pattern, showHardSyl, !hideHighlight);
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
  $('btn-word-listen-sound-out').hidden = (target.s?.length || 1) <= 1;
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
    const splitLabel = (target.s || [target.word]).join(' · ');
    const sylCount = target.s ? target.s.length : 1;
    fb.textContent = `Spot on! “${splitLabel}” (${sylCount} ${sylCount === 1 ? 'syllable' : 'syllables'}).`;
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
  const nextLabel = q.remainingFresh > 0 ? `↻ Next ${q.remainingFresh} New Words` : '↻ Play Fresh 10-Word Round';

  box.innerHTML = `
    <div class="complete-stars" aria-hidden="true">${q.firstTryCorrect >= 8 ? '🏆🌟🌟' : q.firstTryCorrect >= 5 ? '🌟🌟' : '🌟'}</div>
    <h3 class="complete-title">Words-Only Challenge Complete! ${q.firstTryCorrect} / ${total} First Try</h3>
    <p class="complete-sub">Fantastic reading! ${q.remainingFresh > 0 ? `${q.remainingFresh} brand-new “${escapeHTML(sound.grapheme)}” words are waiting in the next round.` : `All ${q.totalBank} “${escapeHTML(sound.grapheme)}” words practised!`}</p>
    <div class="complete-actions">
      <button type="button" class="btn btn-got-it" id="btn-word-listen-mark-learnt">
        ${alreadyLearnt ? '✓ Marked as Learnt' : `☑ Mark “${escapeHTML(sound.grapheme)}” as Learnt`}
      </button>
      <button type="button" class="btn btn-soft" id="btn-word-listen-retry">${nextLabel}</button>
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
  ui.syllableFilter = 'all';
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
  const perSound = Math.max(1, Math.ceil(12 / shuffledSounds.length));

  shuffledSounds.forEach((sound) => {
    const pick = pickNonRepeatingWords(progressState, sound.id, 'review-test', sound.words, perSound);
    pick.words.forEach((w) => pool.push({ sound, wordObj: w }));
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
  $('review-test-subtitle').textContent = `Testing ${selectedItems.length} fresh words from her ${learntSounds.length} learnt sound${learntSounds.length === 1 ? '' : 's'}.`;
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
  const sylCount = entry.wordObj.s ? entry.wordObj.s.length : 1;

  $('review-counter').textContent = `Word ${r.index + 1} of ${r.items.length}`;
  $('review-sound-pill').textContent = `Sound: ${entry.sound.grapheme} (${entry.sound.title})`;

  const sylBadge = $('review-syl-badge');
  sylBadge.textContent = formatSyllableBadge(sylCount);
  sylBadge.className = `syl-count-pill syl-tag-${Math.min(4, sylCount)}`;

  const iconEl = $('review-card-icon');
  iconEl.textContent = entry.wordObj.icon;
  iconEl.hidden = ui.reviewTextOnly;

  renderInteractiveSyllables($('review-card-syllables'), entry.wordObj, entry.sound.pattern);
  $('btn-review-sound-out').hidden = sylCount <= 1;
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
      <button type="button" class="btn btn-soft" id="btn-review-again">↻ Test Fresh Words</button>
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
      speakBritish('balloon');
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
    speakBritish('food. balloon. kangaroo.');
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
    ui.syllableFilter = 'all';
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
  $('btn-read-all-words').addEventListener('click', readAllShownWords);
  $('btn-start-quiz-cta').addEventListener('click', () => {
    ui.lessonMode = 'read-quiz';
    renderQuizView();
  });

  // Syllable filters & toggle in Learn mode
  $('syllable-filters').querySelectorAll('[data-syl-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.syllableFilter = btn.dataset.sylFilter;
      const sound = getSoundById(ui.selectedSoundId);
      updateSyllableFilterCounts(sound);
      renderLearnWordsGrid(sound);
    });
  });

  $('toggle-show-syllables').addEventListener('change', (e) => {
    progressState.settings.showSyllables = e.target.checked;
    saveProgress(progressState);
    if (ui.view === 'quiz' && ui.lessonMode === 'learn') {
      renderLearnWordsGrid(getSoundById(ui.selectedSoundId));
    }
  });

  // Read & Say Quiz controls
  $('btn-read-hear-word').addEventListener('click', () => {
    const item = ui.readQuiz.words[ui.readQuiz.index];
    if (item) speakBritish(item.tts || item.word);
  });
  $('btn-read-sound-out').addEventListener('click', () => {
    const item = ui.readQuiz.words[ui.readQuiz.index];
    if (item) animateSyllableStage($('read-card-syllables'), item);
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
  $('btn-listen-sound-out').addEventListener('click', () => {
    const item = ui.listenQuiz.words[ui.listenQuiz.index];
    if (item) speakWordBySyllables(item);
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
  $('btn-word-listen-sound-out').addEventListener('click', () => {
    const item = ui.wordListenQuiz.words[ui.wordListenQuiz.index];
    if (item) speakWordBySyllables(item);
  });
  $('btn-word-listen-slower').addEventListener('click', () => {
    const item = ui.wordListenQuiz.words[ui.wordListenQuiz.index];
    if (item) speakBritish(item.tts || item.word, { rate: clampSpeechRate(getSpeechRate() - 0.12) });
  });
  $('toggle-hard-syllables').addEventListener('change', (e) => {
    progressState.settings.showHardSyllables = e.target.checked;
    saveProgress(progressState);
    if (ui.view === 'quiz' && ui.lessonMode === 'word-listen-quiz' && ui.wordListenQuiz.index < ui.wordListenQuiz.words.length) {
      renderWordListenChoices(getSoundById(ui.selectedSoundId));
    }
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
    const entry = ui.reviewTest.items[ui.reviewTest.index];
    if (entry) speakBritish(entry.wordObj.tts || entry.wordObj.word);
  });
  $('btn-review-sound-out').addEventListener('click', () => {
    const entry = ui.reviewTest.items[ui.reviewTest.index];
    if (entry) animateSyllableStage($('review-card-syllables'), entry.wordObj);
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
      progressState.seenWords = restored.seenWords;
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
