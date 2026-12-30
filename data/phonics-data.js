/**
 * Complete British English Phonics Curriculum
 * 44 core sounds × 40 child-friendly illustrated words = 1,760 words.
 * Every word has accurate British English syllable splits (1, 2, 3, or 4 syllables)
 * and keeps everyday tricky words (like flower, tower, shower, fire, towel) with clear syllable cues.
 */

import { ALPHABET_A_M } from './phonics-a-m.js';
import { ALPHABET_N_Z } from './phonics-n-z.js';
import { CONSONANT_DIGRAPHS } from './phonics-consonants.js';
import { VOWEL_DIGRAPHS } from './phonics-vowels.js';

export const SOUND_GROUPS = [
  {
    id: 'alphabet',
    label: 'Alphabet Sounds (A–Z)',
    shortLabel: 'A–Z',
    description: '26 single-letter phonics sounds · 40 words each',
  },
  {
    id: 'consonant',
    label: 'Consonant Digraphs',
    shortLabel: 'Digraphs',
    description: 'Two consonants making one sound · 40 words each',
  },
  {
    id: 'vowel',
    label: 'Vowel Digraphs & Long Vowels',
    shortLabel: 'Vowels',
    description: 'Key British vowel sounds including “oo” · 40 words each',
  },
];

export const PHONICS_SOUNDS = [
  ...ALPHABET_A_M,
  ...ALPHABET_N_Z,
  ...CONSONANT_DIGRAPHS,
  ...VOWEL_DIGRAPHS,
];
