import { describe, expect, it } from 'vitest';
import { makeConfig } from '../src/engine/config';
import { generateSession } from '../src/engine/questionGenerator';
import { mulberry32 } from '../src/engine/rng';

describe('mode angka pilih', () => {
  it('menghasilkan soal perkalian hanya dari angka yang dipilih', () => {
    const cfg = makeConfig({
      label: 'Pilih Angka',
      operations: ['mul'],
      numberMode: 'pick',
      pickedNumbers: { mulLeft: [7], mulRight: [6, 8, 9] },
      mulLeftRange: { min: 1, max: 10 },
      mulRightRange: { min: 1, max: 10 },
      opsPerQuestion: 1,
      totalQuestions: 20,
      allowNegative: false,
      feedbackMode: 'instant',
      gameMode: 'questions',
    });
    const qs = generateSession(cfg, mulberry32(1), 20);
    expect(qs).toHaveLength(20);
    for (const q of qs) {
      const m = q.text.match(/^(\d+) × (\d+)$/);
      expect(m).not.toBeNull();
      const a = Number(m![1]);
      const b = Number(m![2]);
      expect(a).toBe(7);
      expect([6, 8, 9]).toContain(b);
      expect(q.answer).toBe(a * b);
    }
  });

  it('mode waktu menghasilkan batch besar tanpa duplikat beruntun', () => {
    const cfg = makeConfig({
      label: 'Kilat 1 Menit',
      operations: ['mul'],
      mulLeftRange: { min: 1, max: 10 },
      mulRightRange: { min: 1, max: 10 },
      opsPerQuestion: 1,
      totalQuestions: 120,
      allowNegative: false,
      feedbackMode: 'instant',
      gameMode: 'time',
      durationSeconds: 60,
      numberMode: 'range',
    });
    const qs = generateSession(cfg, mulberry32(2), 120);
    expect(qs.length).toBe(120);
    for (let i = 1; i < qs.length; i++) {
      expect(qs[i].signature).not.toBe(qs[i - 1].signature);
    }
  });
});
