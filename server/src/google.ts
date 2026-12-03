// Verifies Google ID tokens (what Google Sign-In on the phone returns) using only Web Crypto.
// https://developers.google.com/identity/sign-in/android/backend-auth

export const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const CLOCK_SKEW_MS = 60_000;

export type GoogleClaims = { sub: string; email: string; name?: string };
export type KeySource = (kid: string) => Promise<CryptoKey | null>;

export class GoogleTokenError extends Error {}

const b64urlBytes = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const b64urlJson = (s: string) => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

// Checks the signature and every claim Google says a backend must check.
// `audiences` are our OAuth client IDs (the Web client ID that the app passes as webClientId).
export async function verifyGoogleIdToken(
  token: string,
  audiences: string[],
  getKey: KeySource,
  now = Date.now(),
): Promise<GoogleClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new GoogleTokenError('malformed');
  let header: { alg?: string; kid?: string };
  let claims: Record<string, unknown>;
  try {
    header = b64urlJson(parts[0]);
    claims = b64urlJson(parts[1]);
  } catch {
    throw new GoogleTokenError('malformed');
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new GoogleTokenError('bad_header');

  const key = await getKey(header.kid);
  if (!key) throw new GoogleTokenError('unknown_key');
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64urlBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!ok) throw new GoogleTokenError('bad_signature');

  if (!ISSUERS.has(claims.iss as string)) throw new GoogleTokenError('bad_issuer');
  if (typeof claims.aud !== 'string' || !audiences.includes(claims.aud)) throw new GoogleTokenError('bad_audience');
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < now - CLOCK_SKEW_MS) throw new GoogleTokenError('expired');
  if (typeof claims.iat === 'number' && claims.iat * 1000 > now + CLOCK_SKEW_MS) throw new GoogleTokenError('issued_in_future');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new GoogleTokenError('no_subject');
  if (typeof claims.email !== 'string' || !claims.email) throw new GoogleTokenError('no_email');
  // Only a verified address may be matched to an existing account.
  if (claims.email_verified !== true && claims.email_verified !== 'true') throw new GoogleTokenError('email_not_verified');

  return {
    sub: claims.sub,
    email: claims.email,
    name: typeof claims.name === 'string' ? claims.name : undefined,
  };
}

// Google's signing keys, cached for as long as Google's Cache-Control allows.
// An unknown key id triggers one refetch (Google rotates keys), at most once a minute.
const caches = new Map<string, { keys: Map<string, CryptoKey>; expires: number; fetchedAt: number }>();

export function googleKeys(url = GOOGLE_CERTS_URL, fetchFn: typeof fetch = fetch): KeySource {
  const load = async () => {
    const res = await fetchFn(url);
    if (!res.ok) throw new GoogleTokenError(`certs_${res.status}`);
    const { keys } = (await res.json()) as { keys: (JsonWebKey & { kid: string })[] };
    const map = new Map<string, CryptoKey>();
    for (const jwk of keys ?? []) {
      if (jwk.kty !== 'RSA' || typeof jwk.kid !== 'string') continue;
      const { kid, ...rest } = jwk;
      map.set(kid, await crypto.subtle.importKey('jwk', { kty: rest.kty, n: rest.n, e: rest.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
    }
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('Cache-Control') ?? '')?.[1] ?? 3600);
    const entry = { keys: map, expires: Date.now() + Math.min(maxAge, 86_400) * 1000, fetchedAt: Date.now() };
    caches.set(url, entry);
    return entry;
  };

  return async (kid) => {
    let entry = caches.get(url);
    if (!entry || entry.expires < Date.now()) entry = await load();
    if (!entry.keys.has(kid) && Date.now() - entry.fetchedAt > 60_000) entry = await load();
    return entry.keys.get(kid) ?? null;
  };
}
