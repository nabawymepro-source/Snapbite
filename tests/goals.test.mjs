import test from 'node:test';
import assert from 'node:assert/strict';
import { computeGoals } from '../src/lib/goals.ts';
test('goals', () => {
  const g = computeGoals({ sex: 'male', birth_year: 1996, height_cm: 178, weight_kg: 80, goal: 'maintain', activity: 'light' }, 2026);
  // BMR = 800+1112.5-150+5 = 1767.5 ; *1.375 = 2430 
  assert.equal(g.kcal, 2430);
  assert.equal(g.protein, 144);
  assert.ok(Math.abs(g.protein * 4 + g.carbs * 4 + g.fat * 9 - g.kcal) < 15);
  const lose = computeGoals({ sex: 'female', birth_year: 2000, height_cm: 150, weight_kg: 45, goal: 'lose', activity: 'low' }, 2026);
  assert.equal(lose.kcal, 1200); // حد أدنى
});

import { streakFrom, dayKey } from '../src/lib/dates.ts';
test('streak', () => {
  const t = new Date(2026, 11, 3);
  const d = (n) => { const x = new Date(t); x.setDate(x.getDate() - n); return dayKey(x); };
  assert.equal(streakFrom(new Set([d(0), d(1), d(2)]), t), 3);
  assert.equal(streakFrom(new Set([d(1), d(2)]), t), 2); // اليوم لسه
  assert.equal(streakFrom(new Set([d(2)]), t), 0);
  assert.equal(streakFrom(new Set(), t), 0);
});

import { localDateISO } from '../src/lib/dates.ts';
test('localDateISO', () => {
  assert.equal(localDateISO(new Date(2026, 0, 5, 1, 30)), '2026-01-05'); // 1:30 الفجر محلي = نفس اليوم
  assert.equal(localDateISO(new Date(2026, 11, 31, 23, 59)), '2026-12-31');
});
