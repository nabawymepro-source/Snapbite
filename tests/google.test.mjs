import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyGoogleIdToken, googleKeys } from '../server/src/google.ts';

const AUD = 'web-client-id.apps.googleusercontent.com';
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const alg = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const kp = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
const other = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']);
const keys = { k1: kp.publicKey };
const getKey = async (kid) => keys[kid] ?? null;
const now = Date.parse('2026-12-03T12:00:00Z');

async function sign(claims, { kid = 'k1', key = kp.privateKey, header = {} } = {}) {
  const h = enc({ alg: 'RS256', kid, typ: 'JWT', ...header });
  const p = enc(claims);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${Buffer.from(sig).toString('base64url')}`;
}
const good = {
  iss: 'https://accounts.google.com', aud: AUD, sub: '1234567890', email: 'a@gmail.com', email_verified: true,
  name: 'Ahmed', iat: now / 1000 - 10, exp: now / 1000 + 3600,
};
const rejects = async (token, reason, msg) =>
  assert.rejects(verifyGoogleIdToken(token, [AUD], getKey, now), (e) => e.message === reason, msg);

test('valid token', async () => {
  const c = await verifyGoogleIdToken(await sign(good), [AUD], getKey, now);
  assert.deepEqual(c, { sub: '1234567890', email: 'a@gmail.com', name: 'Ahmed' });
  // the other accepted issuer form, and email_verified as a string
  await verifyGoogleIdToken(await sign({ ...good, iss: 'accounts.google.com', email_verified: 'true' }), [AUD], getKey, now);
});

test('rejects bad claims', async () => {
  await rejects(await sign({ ...good, aud: 'someone-else' }), 'bad_audience');
  await rejects(await sign({ ...good, iss: 'https://evil.example' }), 'bad_issuer');
  await rejects(await sign({ ...good, exp: now / 1000 - 120 }), 'expired');
  await rejects(await sign({ ...good, iat: now / 1000 + 600 }), 'issued_in_future');
  await rejects(await sign({ ...good, email_verified: false }), 'email_not_verified');
  await rejects(await sign({ ...good, sub: '' }), 'no_subject');
  await rejects(await sign({ ...good, email: undefined }), 'no_email');
});

test('rejects bad signatures and headers', async () => {
  await rejects(await sign(good, { key: other.privateKey }), 'bad_signature', 'signed with a different key');
  const t = await sign(good);
  const [h, , s] = t.split('.');
  await rejects(`${h}.${enc({ ...good, email: 'victim@gmail.com' })}.${s}`, 'bad_signature', 'tampered payload');
  await rejects(await sign(good, { kid: 'nope' }), 'unknown_key');
  await rejects(await sign(good, { header: { alg: 'none' } }), 'bad_header');
  await rejects('not.a.jwt.at.all', 'malformed');
  await rejects('abc', 'malformed');
});

test('googleKeys loads JWKS, caches, and refetches for new key ids', async () => {
  const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
  let calls = 0;
  const fakeFetch = async () => {
    calls++;
    return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'k1', alg: 'RS256', use: 'sig' }] }), {
      headers: { 'Cache-Control': 'public, max-age=19000' },
    });
  };
  const src = googleKeys('https://test.invalid/certs', fakeFetch);
  const c = await verifyGoogleIdToken(await sign(good), [AUD], src, now);
  assert.equal(c.sub, '1234567890');
  await verifyGoogleIdToken(await sign(good), [AUD], src, now);
  assert.equal(calls, 1, 'second call served from cache');
  assert.equal(await src('unknown'), null);
});
