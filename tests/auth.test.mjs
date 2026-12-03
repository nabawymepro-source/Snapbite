import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, newToken, newResetCode, sha256Hex, PBKDF2_ITERATIONS } from '../server/src/auth.ts';

test('password hash round trip', async () => {
  const h = await hashPassword('correct horse');
  assert.ok(h.startsWith(`pbkdf2-sha256$${PBKDF2_ITERATIONS}$`));
  assert.deepEqual(await verifyPassword('correct horse', h), { ok: true, rehash: false });
  assert.deepEqual(await verifyPassword('wrong horse', h), { ok: false, rehash: false });
  assert.notEqual(await hashPassword('correct horse'), h); // ملح عشوائي
});

test('old hashes still verify and get upgraded', async () => {
  const old = await hashPassword('pw12345678', 1000);
  assert.deepEqual(await verifyPassword('pw12345678', old), { ok: true, rehash: true });
});

test('malformed hashes never verify', async () => {
  for (const bad of ['', 'x', 'pbkdf2-sha256$abc$AA==$AA==', 'md5$1$a$b', 'pbkdf2-sha256$1000$$']) {
    assert.equal((await verifyPassword('anything', bad)).ok, false);
  }
});

test('tokens and codes', async () => {
  const t = newToken();
  assert.match(t, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(newToken(), t);
  for (let i = 0; i < 50; i++) assert.match(newResetCode(), /^\d{6}$/);
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
