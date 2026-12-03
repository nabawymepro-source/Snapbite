// End-to-end check of the API against a running Worker.
//   npm run dev          (in another terminal, after npm run db:migrate:local)
//   node scripts/smoke.mjs [base-url]
// Uses a fresh random account each run. The scan call is expected to fail with a
// dummy VISION_API_KEY, which also checks that a failed scan is refunded.
import assert from 'node:assert/strict';

const BASE = process.argv[2] ?? 'http://127.0.0.1:8787';
let token = '';

async function call(method, path, body, expect = 200) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  assert.equal(res.status, expect, `${method} ${path} → ${res.status} ${text}`);
  return data;
}
const step = (s) => console.log('✓', s);

const email = `smoke_${Date.now()}@example.com`;
const password = 'correct horse 1';

// auth
await call('GET', '/me', undefined, 401);
await call('POST', '/auth/signup', { email, password: 'short' }, 400);
let r = await call('POST', '/auth/signup', { email, password });
assert.ok(r.token && r.user.id);
const userA = r.user.id;
await call('POST', '/auth/signup', { email: email.toUpperCase(), password }, 409);
await call('POST', '/auth/login', { email, password: 'wrong password' }, 401);
r = await call('POST', '/auth/login', { email: ` ${email.toUpperCase()} `, password });
token = r.token;
step('signup, duplicate email, wrong password, case-insensitive login');

r = await call('GET', '/me');
assert.equal(r.user.email, email);
assert.equal(r.profile.onboarded, false);
assert.equal(r.premium, false);
await call('PUT', '/profile', { sex: 'male', birth_year: 1800, height_cm: 178, weight_kg: 80, goal: 'maintain', activity: 'light' }, 400);
r = await call('PUT', '/profile', { display_name: 'أحمد', sex: 'male', birth_year: 1996, height_cm: 178, weight_kg: 80, goal: 'maintain', activity: 'light', today: '2026-12-03' });
assert.equal(r.profile.onboarded, true);
assert.ok(r.profile.kcal_goal > 2000);
step(`onboarding computes goals on the server (${r.profile.kcal_goal} kcal)`);

// foods
r = await call('GET', '/foods?q=' + encodeURIComponent('الارز'));
assert.equal(r.foods[0].name_ar, 'أرز أبيض مطبوخ');
r = await call('GET', '/foods?q=' + encodeURIComponent('سلطه'));
assert.equal(r.foods[0].name_ar, 'سلطة خضراء');
r = await call('GET', '/foods?q=');
assert.equal(r.foods.length, 15);
step('Arabic food search');

// meals
const item = { name: 'كشري', grams: 350, kcal: 525, protein: 15.8, carbs: 94.5, fat: 9.8, food_id: r.foods[0].id, confidence: 1 };
await call('POST', '/meals', { title: 'x', source: 'manual', items: [] }, 400);
await call('POST', '/meals', { title: 'x', source: 'manual', items: [{ ...item, grams: -5 }] }, 400);
r = await call('POST', '/meals', { title: 'كشري', source: 'manual', photo_uri: 'file:///x.jpg', items: [item, { ...item, name: 'سلطة', kcal: 30, food_id: null }] });
const mealId = r.id;
const from = new Date(Date.now() - 86_400_000).toISOString();
const to = new Date(Date.now() + 86_400_000).toISOString();
r = await call('GET', `/meals?from=${from}&to=${to}`);
assert.equal(r.meals.length, 1);
assert.equal(r.meals[0].meal_items.length, 2);
assert.equal(r.meals[0].photo_uri, 'file:///x.jpg');
r = await call('GET', `/meals/summary?since=${from}`);
assert.equal(r.meals[0].kcal, 555);
step('save meal with items, list, summary');

// weights
await call('PUT', '/weights', { logged_on: '2026-12-03', weight_kg: 79.5 });
await call('PUT', '/weights', { logged_on: 'bad', weight_kg: 79.5 }, 400);
r = await call('GET', '/weights');
assert.deepEqual(r.weights, [{ logged_on: '2026-12-03', weight_kg: 79.5 }]); // onboarding row replaced
step('weight upsert');

// scan: dummy key → analysis fails → scan refunded
r = await call('GET', '/scan/usage');
assert.equal(r.used, 0);
await call('POST', '/scan', { image_base64: '' }, 400);
await call('POST', '/scan', { image_base64: '/9j/4AAQSkZJRg==' }, 502);
r = await call('GET', '/scan/usage');
assert.equal(r.used, 0);
step('failed scan is refunded');

// community + a second user
const tokenA = token;
r = await call('POST', '/auth/signup', { email: `b_${email}`, password });
const tokenB = r.token;
const userB = r.user.id;
token = tokenB;
r = await call('POST', '/posts', { body: 'أول منشور' });
const postB = r.id;
token = tokenA;
r = await call('GET', '/feed');
let p = r.posts.find((x) => x.id === postB);
assert.equal(p.author, 'مستخدم');
assert.equal(p.liked, false);
await call('POST', `/posts/${postB}/like`);
await call('POST', `/posts/${postB}/like`); // idempotent
r = await call('GET', '/feed');
p = r.posts.find((x) => x.id === postB);
assert.equal(p.likes, 1);
assert.equal(p.liked, true);
await call('DELETE', `/posts/${postB}`, undefined, 404); // not mine
await call('POST', '/reports', { post_id: postB, reason: 'spam' });
await call('POST', '/blocks', { user_id: userA }, 400); // can't block myself
await call('POST', '/blocks', { user_id: userB });
r = await call('GET', '/feed');
assert.equal(r.posts.find((x) => x.id === postB), undefined);
step('feed, likes, report, block hides posts, cannot delete others\' posts');

// other users can't touch my meals
token = tokenB;
await call('DELETE', `/meals/${mealId}`, undefined, 404);
token = tokenA;
await call('DELETE', `/meals/${mealId}`);
step('meals are private to their owner');

// billing webhook
const hook = async (auth, event, expect) => {
  const res = await fetch(BASE + '/billing/webhook', {
    method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ event }),
  });
  assert.equal(res.status, expect);
};
await hook('Bearer nope', { type: 'INITIAL_PURCHASE', app_user_id: userA }, 401);
await hook('Bearer testsecret', { type: 'INITIAL_PURCHASE', app_user_id: userA, expiration_at_ms: Date.now() + 86_400_000, product_id: 'monthly' }, 200);
r = await call('GET', '/me');
assert.equal(r.premium, true);
await hook('Bearer testsecret', { type: 'EXPIRATION', app_user_id: userA, expiration_at_ms: Date.now() - 1000 }, 200);
r = await call('GET', '/me');
assert.equal(r.premium, false);
step('RevenueCat webhook turns premium on and off');

// logout, delete account
await call('POST', '/auth/logout');
await call('GET', '/me', undefined, 401);
token = tokenB;
await call('DELETE', '/account');
await call('GET', '/me', undefined, 401);
await call('POST', '/auth/login', { email: `b_${email}`, password }, 401);
step('logout, account deletion');

// brute force lockout
token = '';
for (let i = 0; i < 10; i++) await call('POST', '/auth/login', { email, password: 'wrong' }, 401);
await call('POST', '/auth/login', { email, password }, 429);
step('login locked after 10 failures');

console.log('\nall smoke checks passed');
