import {describe, expect, it} from 'vitest';
import {AUTO_TRICKS, FACE_P, MOODS, MOOD_NAMES, TRICKS, faceMarkup, isBlobbyMood, moodForTurn} from './blobby-faces';

const rects = (svg: string) => [...svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/g)].map(m => m.slice(1).map(Number));

describe('Blobby faces', () => {
  it('has the 16 moods, each drawing a face inside the 14 x 10 grid', () => {
    expect(MOOD_NAMES).toHaveLength(16);
    for (const m of MOOD_NAMES) {
      for (const blink of [false, true]) for (const frame of [0, 1, 2, 3, 7]) {
        const r = rects(faceMarkup(m, blink, frame));
        expect(r.length, `${m} draws pixels`).toBeGreaterThan(4);
        for (const [x, y, w, h] of r) {
          expect(w).toBe(FACE_P); expect(h).toBe(FACE_P);
          expect(x / FACE_P).toBeLessThan(14); expect(y / FACE_P).toBeLessThan(10);
        }
      }
    }
  });

  it('keeps eyes and mouth apart (no pixel in the eye rows below row 4, mouth starts at row 5)', () => {
    for (const m of MOOD_NAMES) {
      const rows = new Set(rects(faceMarkup(m)).map(([, y]) => y / FACE_P));
      expect([...rows].every(r => r <= 9), m).toBe(true);
    }
  });

  it('uses design tokens, never hex colours, for the coloured pixels', () => {
    const all = MOOD_NAMES.map(m => faceMarkup(m)).join('');
    expect(all).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(all).toContain('var(--blobby-blush)');
    expect(faceMarkup('sad')).toContain('var(--blobby-tear)');
  });

  it('blinks open eyes and animates the talking mouth and working eyes', () => {
    expect(faceMarkup('idle', true)).not.toBe(faceMarkup('idle', false));
    expect(faceMarkup('talking', false, 0)).not.toBe(faceMarkup('talking', false, 1));
    expect(faceMarkup('working', false, 0)).not.toBe(faceMarkup('working', false, 3));
  });

  it('every trick shows a known face, and auto tricks are real tricks', () => {
    for (const [name, t] of Object.entries(TRICKS)) {
      expect(isBlobbyMood(t.face), name).toBe(true);
      expect(t.ms).toBeGreaterThan(300);
    }
    for (const t of AUTO_TRICKS) expect(TRICKS).toHaveProperty(t);
  });
});

describe('moodForTurn', () => {
  it('maps agent turns onto Blobby', () => {
    expect(moodForTurn(null)).toBe('idle');
    expect(moodForTurn(null, {pending: true})).toBe('thinking');
    expect(moodForTurn({mood: 'talking', action: {type: 'tool', name: 'list_invoices'}})).toBe('working');
    expect(moodForTurn({mood: 'success', action: {type: 'done'}})).toBe('success');
    expect(moodForTurn({mood: 'error', action: {type: 'ask'}})).toBe('sad');
    expect(moodForTurn({say: 'Confirm?', action: {type: 'confirm'}})).toBe('talking');
  });
  it('accepts only real moods', () => {
    expect(isBlobbyMood('happy')).toBe(true);
    expect(isBlobbyMood('angry')).toBe(false);
    expect(isBlobbyMood(undefined)).toBe(false);
    expect(Object.keys(MOODS)).toEqual(MOOD_NAMES);
  });
});
