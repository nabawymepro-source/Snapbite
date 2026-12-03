// End-to-end check of Google sign-in against a running Worker, without real Google.
// This script plays Google: it serves a signing key on :8788 and signs ID tokens with it.
//
//   printf 'GOOGLE_CLIENT_IDS=test-client.apps.googleusercontent.com\nGOOGLE_JWKS_URL_FOR_TESTS=http://127.0.0.1:8788/certs\n' >> .dev.vars
//   npm run db:migrate:local && npm run dev       (in another terminal)
//   node scripts/google-smoke.mjs [base-url]
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const BASE = process.argv[2] ?? 'http://127.0.0.1:8787';
const AUD = 'test-client.apps.googleusercontent.com';
const alg = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const kp = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
const stranger = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);

// max-age=0 so the Worker never reuses a key from an earlier run
const jwks = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=0' });
  res.end(JSON.stringify({ keys: [{ ...jwk, kid: 'test-key', alg: 'RS256', use: 'sig' }] }));
});
await new Promise((r) => jwks.listen(8788, '127.0.0.1', r));

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
async function idToken(claims, key = kp.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'RS256', kid: 'test-key', typ: 'JWT' });
  const p = b64({ iss: 'https://accounts.google.com', aud: AUD, email_verified: true, iat: now, exp: now + 3600, ...claims });
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${Buffer.from(sig).toString('base64url')}`;
}
async function call(method, path, { body, token, expect = 200 } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  assert.equal(res.status, expect, `${method} ${path} → ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
const google = async (claims, expect = 200, key) => call('POST', '/auth/google', { body: { id_token: await idToken(claims, key) }, expect });
const step = (s) => console.log('✓', s);

try {
  const run = Date.now();

  // 1. brand-new Google user
  const g1 = { sub: `g-${run}-1`, email: `new_${run}@gmail.com` };
  let r = await google(g1);
  assert.equal(r.password_removed, false);
  const newId = r.user.id;
  let me = await call('GET', '/me', { token: r.token });
  assert.equal(me.user.email, g1.email);
  assert.equal(me.profile.onboarded, false);
  await call('POST', '/auth/login', { body: { email: g1.email, password: '!' }, expect: 401 });
  await call('POST', '/auth/login', { body: { email: g1.email, password: 'anything123' }, expect: 401 });
  r = await google({ ...g1, email: g1.email.toUpperCase() });
  assert.equal(r.user.id, newId, 'same Google account → same user');
  step('new Google user signs up, signs in again, has no usable password');

  // 2. existing email/password account → linked, old password and sessions dropped
  const email = `pw_${run}@gmail.com`;
  r = await call('POST', '/auth/signup', { body: { email, password: 'attacker-set-pw' } });
  const pwId = r.user.id;
  const oldToken = r.token;
  r = await google({ sub: `g-${run}-2`, email });
  assert.equal(r.user.id, pwId, 'linked to the existing account');
  assert.equal(r.password_removed, true);
  await call('GET', '/me', { token: oldToken, expect: 401 });
  await call('POST', '/auth/login', { body: { email, password: 'attacker-set-pw' }, expect: 401 });
  await call('GET', '/me', { token: r.token });
  r = await google({ sub: `g-${run}-2`, email });
  assert.equal(r.user.id, pwId);
  assert.equal(r.password_removed, false);
  step('same email as a password account: linked, old password and sessions revoked');

  // 3. forged or unacceptable tokens
  await google({ sub: `g-${run}-3`, email: `x_${run}@gmail.com` }, 401, stranger.privateKey);
  await google({ sub: `g-${run}-3`, email: `x_${run}@gmail.com`, aud: 'another-app' }, 401);
  await google({ sub: `g-${run}-3`, email: `x_${run}@gmail.com`, email_verified: false }, 401);
  await google({ sub: `g-${run}-3`, email: `x_${run}@gmail.com`, exp: Math.floor(Date.now() / 1000) - 3600 }, 401);
  await google({ sub: `g-${run}-3`, email: `x_${run}@gmail.com`, iss: 'https://evil.example' }, 401);
  await call('POST', '/auth/google', { body: { id_token: 'garbage' }, expect: 401 });
  await call('POST', '/auth/google', { body: {}, expect: 401 });
  step('forged signature, wrong app, unverified email, expired, wrong issuer: all rejected');

  // 4. deleting the account also removes the Google link
  r = await google(g1);
  await call('DELETE', '/account', { token: r.token });
  r = await google(g1);
  assert.notEqual(r.user.id, newId, 'a fresh account after deletion');
  step('account deletion removes the Google link');

  console.log('\nall Google sign-in checks passed');
} finally {
  jwks.close();
}
