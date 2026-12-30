/**
 * Complete British English Phonics Curriculum
 * 44 core sounds × 20 child-friendly illustrated words = 880 words.
 * Every word has accurate British English syllable splits (1, 2, 3, or 4 syllables).
 */

import { ALPHABET_SOUNDS } from './phonics-alphabet.js';
import { DIGRAPH_SOUNDS } from './phonics-digraphs.js';

export const SOUND_GROUPS = [
  {
    id: 'alphabet',
    label: 'Alphabet Sounds (A–Z)',
    shortLabel: 'A–Z',
    description: '26 single-letter phonics sounds · 20 words each',
  },
  {
    id: 'consonant',
    label: 'Consonant Digraphs',
    shortLabel: 'Digraphs',
    description: 'Two consonants making one sound · 20 words each',
  },
  {
    id: 'vowel',
    label: 'Vowel Digraphs & Long Vowels',
    shortLabel: 'Vowels',
    description: 'Key British vowel sounds including “oo” · 20 words each',
  },
];

export const PHONICS_SOUNDS = [...ALPHABET_SOUNDS, ...DIGRAPH_SOUNDS];
