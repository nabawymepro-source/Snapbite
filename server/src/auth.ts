// Password hashing and session tokens, using only Web Crypto (available in Workers and Node).

// PBKDF2-SHA256. 50k iterations costs ~8 ms of CPU, which fits the Workers free plan's
// 10 ms budget. The count is stored in each hash, so raising it later keeps old
// passwords working; they are re-hashed at the new count on the next login.
export const PBKDF2_ITERATIONS = 50_000;

const enc = new TextEncoder();

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (bytes: Uint8Array) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

// Format: pbkdf2-sha256$<iterations>$<salt b64>$<hash b64>
export async function hashPassword(password: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, iterations);
  return `pbkdf2-sha256$${iterations}$${b64(salt)}$${b64(hash)}`;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// Returns whether the password matches, and whether the stored hash should be upgraded.
export async function verifyPassword(password: string, stored: string): Promise<{ ok: boolean; rehash: boolean }> {
  const [alg, it, saltB64, hashB64] = stored.split('$');
  const iterations = Number(it);
  if (alg !== 'pbkdf2-sha256' || !Number.isInteger(iterations) || iterations <= 0 || !saltB64 || !hashB64) {
    return { ok: false, rehash: false };
  }
  const expected = unb64(hashB64);
  const actual = await pbkdf2(password, unb64(saltB64), iterations);
  const ok = timingSafeEqual(actual, expected);
  return { ok, rehash: ok && iterations < PBKDF2_ITERATIONS };
}

export async function sha256Hex(s: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

// 256-bit random bearer token. The database keeps only its SHA-256.
export function newToken(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

// 6-digit code for password reset emails.
export function newResetCode(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return String(n).padStart(6, '0');
}

export const SESSION_DAYS = 90;
export const MIN_PASSWORD = 8;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
