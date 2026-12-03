import test from 'node:test';
import assert from 'node:assert/strict';
import { isPremium, dailyLimit, parseDetected, matchFood, buildMealItems, entitlementFromEvent, entitlementFromSubscriber, normAr, cairoDay, searchFoodRows } from '../server/src/logic.ts';

const foods = [
  { id: '1', name_ar: 'كشري', kcal_100: 150, protein_100: 4.5, carbs_100: 27, fat_100: 2.8 },
  { id: '2', name_ar: 'فراخ مشوية', kcal_100: 190, protein_100: 29, carbs_100: 0, fat_100: 8 },
  { id: '3', name_ar: 'أرز أبيض مطبوخ', kcal_100: 130, protein_100: 2.7, carbs_100: 28, fat_100: 0.3 },
  { id: '4', name_ar: 'بطاطس محمرة', kcal_100: 312, protein_100: 3.4, carbs_100: 41, fat_100: 15 },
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
  // كلمة مشتركة واحدة مش كفاية
  assert.equal(matchFood('أرز بلبن', foods), null);
  assert.equal(matchFood('فراخ بانيه', foods), null);
  // "ال" والهمزات
  assert.equal(matchFood('الأرز', foods)?.id, '3');
  assert.equal(matchFood('البطاطس المحمرة', foods)?.id, '4');
  // اسم أدق من القاعدة لسه يتطابق
  assert.equal(matchFood('فراخ مشوية بالليمون', foods)?.id, '2');
});
test('normAr', () => {
  assert.equal(normAr('  الأَرْزُ   بالـلبن '), 'ارز باللبن');
  assert.equal(normAr('سلطة'), 'سلطه');
  assert.equal(normAr('الى'), 'الي'); // كلمة قصيرة: "ال" ما تتشالش
});
test('buildMealItems', () => {
  const { items, unmatched } = buildMealItems([{ name: 'كشري', grams: 200, confidence: 0.8 }, { name: 'سوشي', grams: 100, confidence: 0.9 }], foods);
  assert.equal(items[0].kcal, 300);
  assert.equal(items[0].protein, 9);
  assert.equal(items[1].food_id, null);
  assert.equal(items[1].confidence, 0.4);
  assert.equal(items[1].kcal, 0); // مفيش تقدير
  assert.deepEqual(unmatched, ['سوشي']);
});
test('unmatched items use model estimate', () => {
  const detected = parseDetected(JSON.stringify({ items: [
    { name: 'أرز بلبن', grams: 200, confidence: 0.9, kcal_100: 130, protein_100: 3.5, carbs_100: 22, fat_100: 3 },
    { name: 'حاجة غريبة', grams: 100, confidence: 0.8, kcal_100: 5000, protein_100: 1, carbs_100: 1, fat_100: 1 },
    { name: 'تاني', grams: 100, confidence: 0.8, kcal_100: 300, protein_100: 60, carbs_100: 60, fat_100: 10 },
  ] }));
  assert.equal(detected[1].estimate, undefined); // سعرات مش منطقية
  assert.equal(detected[2].estimate, undefined); // ماكروز أكتر من 100 جرام
  const { items, unmatched } = buildMealItems(detected, foods);
  assert.deepEqual(unmatched, ['أرز بلبن', 'حاجة غريبة', 'تاني']);
  assert.equal(items[0].kcal, 260);
  assert.equal(items[0].protein, 7);
  assert.equal(items[0].food_id, null);
  assert.equal(items[0].confidence, 0.4);
  assert.equal(items[1].kcal, 0);
});
test('matched items ignore model estimate', () => {
  const { items } = buildMealItems([{ name: 'كشري', grams: 100, confidence: 0.9, estimate: { kcal_100: 999, protein_100: 0, carbs_100: 0, fat_100: 0 } }], foods);
  assert.equal(items[0].kcal, 150);
});
test('revenuecat subscriber', () => {
  const now = new Date('2026-12-03T00:00:00Z');
  const sub = (e) => ({ subscriber: { entitlements: e } });
  assert.equal(entitlementFromSubscriber(sub({}), 'plus', now).is_premium, false);
  assert.equal(entitlementFromSubscriber(null, 'plus', now).is_premium, false);
  assert.equal(entitlementFromSubscriber(sub({ plus: { expires_date: '2027-01-01T00:00:00Z', product_identifier: 'm' } }), 'plus', now).is_premium, true);
  assert.equal(entitlementFromSubscriber(sub({ plus: { expires_date: '2026-11-01T00:00:00Z' } }), 'plus', now).is_premium, false);
  // فترة سماح بعد مشكلة دفع
  const g = entitlementFromSubscriber(sub({ plus: { expires_date: '2026-11-30T00:00:00Z', grace_period_expires_date: '2026-12-10T00:00:00Z' } }), 'plus', now);
  assert.equal(g.is_premium, true);
  assert.equal(g.expires_at, '2026-12-10T00:00:00.000Z');
  // مدى الحياة
  const l = entitlementFromSubscriber(sub({ plus: { expires_date: null } }), 'plus', now);
  assert.equal(l.is_premium, true);
  assert.equal(l.expires_at, null);
});
test('webhook events', () => {
  const future = Date.now() + 86400000;
  assert.equal(entitlementFromEvent({ type: 'INITIAL_PURCHASE', expiration_at_ms: future }).is_premium, true);
  assert.equal(entitlementFromEvent({ type: 'CANCELLATION', expiration_at_ms: future }).is_premium, true);
  assert.equal(entitlementFromEvent({ type: 'CANCELLATION', expiration_at_ms: Date.now() - 1000 }).is_premium, false);
  assert.equal(entitlementFromEvent({ type: 'EXPIRATION', expiration_at_ms: Date.now() - 1000 }).is_premium, false);
  assert.equal(entitlementFromEvent({ type: 'SUBSCRIBER_ALIAS' }), null);
});
test('cairoDay', () => {
  assert.equal(cairoDay(new Date('2026-12-03T21:59:00Z')), '2026-12-03'); // 23:59 بتوقيت القاهرة (UTC+2 شتاءً)
  assert.equal(cairoDay(new Date('2026-12-03T22:01:00Z')), '2026-12-04'); // 00:01 القاهرة، لسه 3 ديسمبر UTC
  assert.equal(cairoDay(new Date('2026-07-01T21:30:00Z')), '2026-07-02'); // صيفاً UTC+3
});
test('searchFoodRows', () => {
  const rows = [...foods, { id: '5', name_ar: 'أرز بلبن', name_en: 'Rice pudding', kcal_100: 130, protein_100: 3, carbs_100: 22, fat_100: 3 }];
  assert.deepEqual(searchFoodRows(rows, 'الأرز').map((f) => f.id), ['3', '5']);
  assert.deepEqual(searchFoodRows(rows, 'ارز بلبن').map((f) => f.id), ['5']); // تطابق تام الأول
  assert.deepEqual(searchFoodRows(rows, 'pudding').map((f) => f.id), ['5']);
  assert.equal(searchFoodRows(rows, '').length, rows.length);
  assert.equal(searchFoodRows(rows, 'سوشي').length, 0);
});
