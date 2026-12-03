import test from 'node:test';
import assert from 'node:assert/strict';
import { isPremium, dailyLimit, parseDetected, matchFood, buildMealItems, entitlementFromEvent } from '../supabase/functions/_shared/logic.ts';

const foods = [
  { id: '1', name_ar: 'كشري', kcal_100: 150, protein_100: 4.5, carbs_100: 27, fat_100: 2.8 },
  { id: '2', name_ar: 'فراخ مشوية', kcal_100: 190, protein_100: 29, carbs_100: 0, fat_100: 8 },
  { id: '3', name_ar: 'أرز أبيض مطبوخ', kcal_100: 130, protein_100: 2.7, carbs_100: 28, fat_100: 0.3 },
];

test('premium', () => {
  assert.equal(isPremium(null), false);
  assert.equal(isPremium({ is_premium: true, expires_at: null }), true);
  assert.equal(isPremium({ is_premium: true, expires_at: '2000-01-01T00:00:00Z' }), false);
  assert.equal(isPremium({ is_premium: false, expires_at: null }), false);
  assert.equal(dailyLimit(true), -1);
  assert.equal(dailyLimit(false), 3);
});
test('parseDetected fenced + junk', () => {
  const r = parseDetected('هنا:\n```json\n{"items":[{"name":"كشري","grams":300,"confidence":0.9},{"name":"","grams":5},{"name":"x","grams":-1}]}\n```');
  assert.deepEqual(r, [{ name: 'كشري', grams: 300, confidence: 0.9 }]);
  assert.throws(() => parseDetected('مفيش'));
  assert.deepEqual(parseDetected('{"items":[]}'), []);
});
test('matchFood', () => {
  assert.equal(matchFood('كُشري', foods)?.id, '1');
  assert.equal(matchFood('أرز', foods)?.id, '3');
  assert.equal(matchFood('فراخ', foods)?.id, '2');
  assert.equal(matchFood('سوشي', foods), null);
});
test('buildMealItems', () => {
  const { items, unmatched } = buildMealItems([{ name: 'كشري', grams: 200, confidence: 0.8 }, { name: 'سوشي', grams: 100, confidence: 0.9 }], foods);
  assert.equal(items[0].kcal, 300);
  assert.equal(items[0].protein, 9);
  assert.equal(items[1].food_id, null);
  assert.equal(items[1].confidence, 0.4);
  assert.deepEqual(unmatched, ['سوشي']);
});
test('webhook events', () => {
  const future = Date.now() + 86400000;
  assert.equal(entitlementFromEvent({ type: 'INITIAL_PURCHASE', expiration_at_ms: future }).is_premium, true);
  assert.equal(entitlementFromEvent({ type: 'CANCELLATION', expiration_at_ms: future }).is_premium, true);
  assert.equal(entitlementFromEvent({ type: 'CANCELLATION', expiration_at_ms: Date.now() - 1000 }).is_premium, false);
  assert.equal(entitlementFromEvent({ type: 'EXPIRATION', expiration_at_ms: Date.now() - 1000 }).is_premium, false);
  assert.equal(entitlementFromEvent({ type: 'SUBSCRIBER_ALIAS' }), null);
});
