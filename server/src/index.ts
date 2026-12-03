// Snapbite API on Cloudflare Workers + D1.
// Secrets (VISION_API_KEY, RevenueCat keys, Resend key) live only here, never in the app.
import { Hono, type Context } from 'hono';
import Anthropic from '@anthropic-ai/sdk';
import { computeGoals, type Profile } from '../../src/lib/goals';
import {
  EMAIL_RE, MIN_PASSWORD, SESSION_DAYS,
  hashPassword, newResetCode, newToken, sha256Hex, verifyPassword,
} from './auth';
import { googleKeys, verifyGoogleIdToken, type GoogleClaims } from './google';
import {
  buildMealItems, cairoDay, dailyLimit, DETECTED_SCHEMA, entitlementFromEvent, entitlementFromSubscriber,
  isPremium, parseDetected, searchFoodRows, type FoodRow,
} from './logic';

type Env = {
  DB: D1Database;
  VISION_API_KEY?: string;
  VISION_MODEL?: string;
  REVENUECAT_WEBHOOK_SECRET?: string;
  REVENUECAT_API_KEY?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  // Comma-separated OAuth client IDs that Google ID tokens may be issued for (the Web client ID).
  GOOGLE_CLIENT_IDS?: string;
  // Local testing only: where to fetch signing keys instead of Google.
  GOOGLE_JWKS_URL_FOR_TESTS?: string;
};
type Vars = { userId: string; tokenHash: string };
type C = Context<{ Bindings: Env; Variables: Vars }>;

// Must match ENTITLEMENT in src/lib/purchases.ts
const ENTITLEMENT_ID = 'plus';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const nowIso = () => new Date().toISOString();
const err = (c: Context, error: string, status: 400 | 401 | 402 | 403 | 404 | 409 | 429 | 500 | 502 | 503 = 400) =>
  c.json({ error }, status);
const body = async (c: Context): Promise<Record<string, unknown>> => {
  const b = await c.req.json().catch(() => null);
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
};
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim().length > 0 && v.length <= max ? v.trim() : null);
const numIn = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);

async function getPremium(db: D1Database, userId: string): Promise<boolean> {
  const ent = await db.prepare('SELECT is_premium, expires_at FROM entitlements WHERE user_id = ?')
    .bind(userId).first<{ is_premium: number; expires_at: string | null }>();
  return isPremium(ent ? { is_premium: ent.is_premium === 1, expires_at: ent.expires_at } : null);
}

async function createSession(db: D1Database, userId: string): Promise<string> {
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?').bind(userId, nowIso()),
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256Hex(token), userId, expires),
  ]);
  return token;
}

async function upsertEntitlement(
  db: D1Database, userId: string,
  ent: { is_premium: boolean; expires_at: string | null; product_id: string | null },
) {
  await db.prepare(
    `INSERT INTO entitlements (user_id, is_premium, expires_at, product_id, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET is_premium = excluded.is_premium, expires_at = excluded.expires_at,
       product_id = excluded.product_id, updated_at = excluded.updated_at`,
  ).bind(userId, ent.is_premium ? 1 : 0, ent.expires_at, ent.product_id, nowIso()).run();
}

// Reads the subscription from RevenueCat itself (the source of truth) and stores it.
async function syncEntitlement(env: Env, userId: string) {
  if (!env.REVENUECAT_API_KEY) throw new Error('missing_REVENUECAT_API_KEY');
  const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
    headers: { Authorization: `Bearer ${env.REVENUECAT_API_KEY}`, 'Content-Type': 'application/json' },
  });
  if (!res.ok) throw new Error(`revenuecat_${res.status}`);
  const ent = entitlementFromSubscriber(await res.json(), ENTITLEMENT_ID);
  const exists = await env.DB.prepare('SELECT 1 FROM users WHERE id = ?').bind(userId).first();
  if (exists) await upsertEntitlement(env.DB, userId, ent); // a deleted account has nothing to update
  return ent;
}

// The food table is small and changes rarely; cache it per Worker instance for 5 minutes.
let foodsCache: { at: number; rows: (FoodRow & { name_en: string | null; default_grams: number })[] } | null = null;
async function allFoods(db: D1Database) {
  if (foodsCache && Date.now() - foodsCache.at < 300_000) return foodsCache.rows;
  const { results } = await db.prepare(
    'SELECT id, name_ar, name_en, kcal_100, protein_100, carbs_100, fat_100, default_grams FROM foods',
  ).all<FoodRow & { name_en: string | null; default_grams: number }>();
  foodsCache = { at: Date.now(), rows: results };
  return results;
}

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

app.onError((e, c) => {
  console.error(e);
  return c.json({ error: 'server_error' }, 500);
});

app.get('/health', (c) => c.json({ ok: true }));

// ───────────────────────── auth (public) ─────────────────────────

app.post('/auth/signup', async (c) => {
  const b = await body(c);
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const password = typeof b.password === 'string' ? b.password : '';
  if (!EMAIL_RE.test(email) || email.length > 254) return err(c, 'invalid_email');
  if (password.length < MIN_PASSWORD || password.length > 200) return err(c, 'weak_password');

  const db = c.env.DB;
  if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) return err(c, 'email_taken', 409);
  const id = crypto.randomUUID();
  try {
    await db.batch([
      db.prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)').bind(id, email, await hashPassword(password)),
      db.prepare('INSERT INTO profiles (user_id) VALUES (?)').bind(id),
    ]);
  } catch {
    return err(c, 'email_taken', 409); // two signups racing for the same email
  }
  return c.json({ token: await createSession(db, id), user: { id, email } });
});

const LOGIN_WINDOW_MS = 15 * 60_000;
const LOGIN_MAX_FAILURES = 10;

app.post('/auth/login', async (c) => {
  const b = await body(c);
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const password = typeof b.password === 'string' ? b.password : '';
  if (!email || !password) return err(c, 'invalid_credentials', 401);

  const db = c.env.DB;
  const now = Date.now();
  const att = await db.prepare('SELECT failures, window_start FROM login_attempts WHERE email = ?')
    .bind(email).first<{ failures: number; window_start: number }>();
  if (att && now - att.window_start < LOGIN_WINDOW_MS && att.failures >= LOGIN_MAX_FAILURES) return err(c, 'too_many_attempts', 429);

  const user = await db.prepare('SELECT id, password_hash FROM users WHERE email = ?')
    .bind(email).first<{ id: string; password_hash: string }>();
  const check = user ? await verifyPassword(password, user.password_hash) : { ok: false, rehash: false };
  if (!user || !check.ok) {
    await db.prepare(
      `INSERT INTO login_attempts (email, failures, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT (email) DO UPDATE SET
         failures = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE failures + 1 END,
         window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END`,
    ).bind(email, now, LOGIN_WINDOW_MS).run();
    return err(c, 'invalid_credentials', 401);
  }

  await db.prepare('DELETE FROM login_attempts WHERE email = ?').bind(email).run();
  if (check.rehash) {
    await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(password), user.id).run();
  }
  return c.json({ token: await createSession(db, user.id), user: { id: user.id, email } });
});

// Google sign-in. The app sends the ID token from the native Google sheet; we check it
// with Google's public keys, then sign in, link, or create the account.
// Password value for accounts that have none (Google-only). Never matches a real hash.
const NO_PASSWORD = '!';

app.post('/auth/google', async (c) => {
  const audiences = (c.env.GOOGLE_CLIENT_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (audiences.length === 0) return err(c, 'google_not_configured', 503);
  const b = await body(c);
  const idToken = typeof b.id_token === 'string' && b.id_token.length < 8192 ? b.id_token : '';

  let claims: GoogleClaims;
  try {
    claims = await verifyGoogleIdToken(idToken, audiences, googleKeys(c.env.GOOGLE_JWKS_URL_FOR_TESTS || undefined));
  } catch (e) {
    console.warn('google token rejected', (e as Error).message);
    return err(c, 'invalid_google_token', 401);
  }

  const db = c.env.DB;
  const email = claims.email.trim().toLowerCase();
  const linked = await db.prepare(
    'SELECT u.id, u.email FROM identities i JOIN users u ON u.id = i.user_id WHERE i.provider = ? AND i.subject = ?',
  ).bind('google', claims.sub).first<{ id: string; email: string }>();
  if (linked) return c.json({ token: await createSession(db, linked.id), user: linked, password_removed: false });

  const existing = await db.prepare('SELECT id, email, password_hash FROM users WHERE email = ?')
    .bind(email).first<{ id: string; email: string; password_hash: string }>();
  if (existing) {
    // Same email as an email/password account: link them. Signups don't verify email, so
    // whoever set that password may not own the address, while Google just proved this
    // person does. To stop that kind of account takeover, the old password and every
    // existing session are dropped; the owner can set a new password through "forgot password".
    const hadPassword = existing.password_hash !== NO_PASSWORD;
    await db.batch([
      db.prepare('INSERT INTO identities (provider, subject, user_id) VALUES (?, ?, ?)').bind('google', claims.sub, existing.id),
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(NO_PASSWORD, existing.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(existing.id),
      db.prepare('DELETE FROM password_resets WHERE user_id = ?').bind(existing.id),
      db.prepare('DELETE FROM login_attempts WHERE email = ?').bind(email),
    ]);
    return c.json({
      token: await createSession(db, existing.id),
      user: { id: existing.id, email: existing.email },
      password_removed: hadPassword,
    });
  }

  const id = crypto.randomUUID();
  try {
    await db.batch([
      db.prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)').bind(id, email, NO_PASSWORD),
      db.prepare('INSERT INTO profiles (user_id) VALUES (?)').bind(id),
      db.prepare('INSERT INTO identities (provider, subject, user_id) VALUES (?, ?, ?)').bind('google', claims.sub, id),
    ]);
  } catch {
    return err(c, 'email_taken', 409); // two sign-ins racing; the app can just retry
  }
  return c.json({ token: await createSession(db, id), user: { id, email }, password_removed: false });
});

// Sends a 6-digit code by email (Resend). Always answers the same way, so it can't be
// used to find out which emails have accounts.
app.post('/auth/reset/request', async (c) => {
  if (!c.env.RESEND_API_KEY || !c.env.RESEND_FROM) return err(c, 'email_not_configured', 503);
  const b = await body(c);
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(email)) return err(c, 'invalid_email');

  const db = c.env.DB;
  const user = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
  if (user) {
    const pending = await db.prepare('SELECT expires_at FROM password_resets WHERE user_id = ?')
      .bind(user.id).first<{ expires_at: number }>();
    const RESET_MS = 15 * 60_000;
    // At most one email per minute per account.
    if (!pending || pending.expires_at - Date.now() < RESET_MS - 60_000) {
      const code = newResetCode();
      await db.prepare(
        `INSERT INTO password_resets (user_id, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0)
         ON CONFLICT (user_id) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0`,
      ).bind(user.id, await sha256Hex(`${user.id}:${code}`), Date.now() + RESET_MS).run();
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${c.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: c.env.RESEND_FROM,
          to: email,
          subject: 'Snapbite: كود إعادة تعيين كلمة السر',
          text: `كود إعادة تعيين كلمة السر: ${code}\nالكود صالح لمدة 15 دقيقة. لو ما طلبتش ده، تجاهل الإيميل.`,
        }),
      });
      if (!res.ok) {
        console.error('resend', res.status, await res.text());
        return err(c, 'email_failed', 502);
      }
    }
  }
  return c.json({ ok: true });
});

app.post('/auth/reset/confirm', async (c) => {
  const b = await body(c);
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const code = typeof b.code === 'string' ? b.code.trim() : '';
  const password = typeof b.password === 'string' ? b.password : '';
  if (password.length < MIN_PASSWORD || password.length > 200) return err(c, 'weak_password');

  const db = c.env.DB;
  const user = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
  const reset = user
    ? await db.prepare('SELECT code_hash, expires_at, attempts FROM password_resets WHERE user_id = ?')
      .bind(user.id).first<{ code_hash: string; expires_at: number; attempts: number }>()
    : null;
  if (!user || !reset || reset.expires_at < Date.now() || reset.attempts >= 5) return err(c, 'invalid_code');
  if ((await sha256Hex(`${user.id}:${code}`)) !== reset.code_hash) {
    await db.prepare('UPDATE password_resets SET attempts = attempts + 1 WHERE user_id = ?').bind(user.id).run();
    return err(c, 'invalid_code');
  }
  await db.batch([
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(password), user.id),
    db.prepare('DELETE FROM password_resets WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id), // sign out everywhere else
    db.prepare('DELETE FROM login_attempts WHERE email = ?').bind(email),
  ]);
  return c.json({ token: await createSession(db, user.id), user: { id: user.id, email } });
});

// ───────────────────────── billing webhook (public, shared secret) ─────────────────────────

app.post('/billing/webhook', async (c) => {
  const secret = c.env.REVENUECAT_WEBHOOK_SECRET;
  if (!secret) return c.text('not configured', 503);
  if (c.req.header('Authorization') !== `Bearer ${secret}`) return c.text('unauthorized', 401);

  const { event } = (await c.req.json().catch(() => ({ event: null }))) as { event: Record<string, unknown> | null };
  if (!event) return c.text('bad request', 400);

  // TRANSFER: the subscription moved between accounts (e.g. restore on a new account).
  // The event has no expiry date, so both sides are re-read from RevenueCat.
  if (event.type === 'TRANSFER') {
    const ids = [...((event.transferred_from as unknown[]) ?? []), ...((event.transferred_to as unknown[]) ?? [])]
      .filter((id): id is string => typeof id === 'string' && UUID.test(id));
    try {
      for (const id of new Set(ids)) await syncEntitlement(c.env, id);
    } catch (e) {
      console.error(e);
      return c.text('sync error', 500); // RevenueCat retries
    }
    return c.text('ok');
  }

  const userId = event.app_user_id;
  if (typeof userId !== 'string' || !UUID.test(userId)) return c.text('ignored'); // anonymous RevenueCat user
  const ent = entitlementFromEvent(event as { type: string; expiration_at_ms?: number | null; product_id?: string });
  if (!ent) return c.text('ignored');
  const exists = await c.env.DB.prepare('SELECT 1 FROM users WHERE id = ?').bind(userId).first();
  if (!exists) return c.text('ignored'); // account was deleted
  await upsertEntitlement(c.env.DB, userId, ent);
  return c.text('ok');
});

// ───────────────────────── everything below needs a session ─────────────────────────

const authed = new Hono<{ Bindings: Env; Variables: Vars }>();

authed.use('*', async (c, next) => {
  const h = c.req.header('Authorization') ?? '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token) return err(c, 'unauthorized', 401);
  const tokenHash = await sha256Hex(token);
  const s = await c.env.DB.prepare('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?')
    .bind(tokenHash, nowIso()).first<{ user_id: string }>();
  if (!s) return err(c, 'unauthorized', 401);
  c.set('userId', s.user_id);
  c.set('tokenHash', tokenHash);
  await next();
});

authed.post('/auth/logout', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(c.get('tokenHash')).run();
  return c.json({ ok: true });
});

const PROFILE_COLS = 'display_name, onboarded, kcal_goal, protein_goal, carbs_goal, fat_goal';
type ProfileRow = { display_name: string | null; onboarded: number; kcal_goal: number; protein_goal: number; carbs_goal: number; fat_goal: number };
const profileOut = (p: ProfileRow | null) => (p ? { ...p, onboarded: p.onboarded === 1 } : null);

authed.get('/me', async (c) => {
  const db = c.env.DB;
  const id = c.get('userId');
  const [user, profile, premium] = await Promise.all([
    db.prepare('SELECT id, email FROM users WHERE id = ?').bind(id).first<{ id: string; email: string }>(),
    db.prepare(`SELECT ${PROFILE_COLS} FROM profiles WHERE user_id = ?`).bind(id).first<ProfileRow>(),
    getPremium(db, id),
  ]);
  return c.json({ user, profile: profileOut(profile), premium });
});

// Onboarding: the server computes the goals, so they can't be set to arbitrary values.
authed.put('/profile', async (c) => {
  const b = await body(c);
  const year = new Date().getFullYear();
  const sex = b.sex === 'male' || b.sex === 'female' ? b.sex : null;
  const goal = b.goal === 'lose' || b.goal === 'maintain' || b.goal === 'gain' ? b.goal : null;
  const activity = ['low', 'light', 'moderate', 'high'].includes(b.activity as string) ? (b.activity as Profile['activity']) : null;
  const birth_year = numIn(b.birth_year, 1931, year - 14);
  const height_cm = numIn(b.height_cm, 120, 230);
  const weight_kg = numIn(b.weight_kg, 30, 300);
  const today = typeof b.today === 'string' && DATE.test(b.today) ? b.today : cairoDay();
  const display_name = b.display_name == null || b.display_name === '' ? null : str(b.display_name, 30);
  if (!sex || !goal || !activity || birth_year === null || height_cm === null || weight_kg === null) return err(c, 'invalid_profile');
  if (b.display_name != null && b.display_name !== '' && display_name === null) return err(c, 'invalid_profile');

  const g = computeGoals({ sex, birth_year, height_cm, weight_kg, goal, activity });
  const db = c.env.DB;
  const id = c.get('userId');
  await db.batch([
    db.prepare(
      `UPDATE profiles SET display_name = ?, sex = ?, birth_year = ?, height_cm = ?, weight_kg = ?, goal = ?, activity = ?,
         kcal_goal = ?, protein_goal = ?, carbs_goal = ?, fat_goal = ?, onboarded = 1 WHERE user_id = ?`,
    ).bind(display_name, sex, birth_year, height_cm, weight_kg, goal, activity, g.kcal, g.protein, g.carbs, g.fat, id),
    db.prepare(
      `INSERT INTO weight_logs (user_id, logged_on, weight_kg) VALUES (?, ?, ?)
       ON CONFLICT (user_id, logged_on) DO UPDATE SET weight_kg = excluded.weight_kg`,
    ).bind(id, today, weight_kg),
  ]);
  const profile = await db.prepare(`SELECT ${PROFILE_COLS} FROM profiles WHERE user_id = ?`).bind(id).first<ProfileRow>();
  return c.json({ profile: profileOut(profile) });
});

// ───────── meals ─────────

type ItemRow = { meal_id: string; name: string; grams: number; kcal: number; protein: number; carbs: number; fat: number; food_id: string | null; confidence: number | null };

authed.get('/meals', async (c) => {
  const from = c.req.query('from') ?? '';
  const to = c.req.query('to') ?? '';
  if (!ISO.test(from) || !ISO.test(to)) return err(c, 'invalid_range');
  const db = c.env.DB;
  const id = c.get('userId');
  const [meals, items] = await db.batch<Record<string, unknown>>([
    db.prepare('SELECT id, title, eaten_at, photo_uri, source FROM meals WHERE user_id = ? AND eaten_at >= ? AND eaten_at < ? ORDER BY eaten_at DESC')
      .bind(id, from, to),
    db.prepare(
      `SELECT i.meal_id, i.name, i.grams, i.kcal, i.protein, i.carbs, i.fat, i.food_id, i.confidence
       FROM meal_items i JOIN meals m ON m.id = i.meal_id
       WHERE m.user_id = ? AND m.eaten_at >= ? AND m.eaten_at < ? ORDER BY i.id`,
    ).bind(id, from, to),
  ]);
  const byMeal = new Map<string, Omit<ItemRow, 'meal_id'>[]>();
  for (const { meal_id, ...it } of items.results as ItemRow[]) {
    if (!byMeal.has(meal_id)) byMeal.set(meal_id, []);
    byMeal.get(meal_id)!.push(it);
  }
  return c.json({ meals: (meals.results as { id: string }[]).map((m) => ({ ...m, meal_items: byMeal.get(m.id) ?? [] })) });
});

// Calories per meal since a date. The app groups them into days in the phone's own time zone.
authed.get('/meals/summary', async (c) => {
  const since = c.req.query('since') ?? '';
  if (!ISO.test(since)) return err(c, 'invalid_range');
  const { results } = await c.env.DB.prepare(
    `SELECT m.eaten_at, COALESCE(SUM(i.kcal), 0) AS kcal FROM meals m LEFT JOIN meal_items i ON i.meal_id = m.id
     WHERE m.user_id = ? AND m.eaten_at >= ? GROUP BY m.id ORDER BY m.eaten_at`,
  ).bind(c.get('userId'), since).all<{ eaten_at: string; kcal: number }>();
  return c.json({ meals: results });
});

authed.post('/meals', async (c) => {
  const b = await body(c);
  const title = str(b.title, 120);
  const source = b.source === 'scan' || b.source === 'manual' ? b.source : null;
  const photo_uri = typeof b.photo_uri === 'string' && b.photo_uri.length <= 500 ? b.photo_uri : null;
  const raw = Array.isArray(b.items) ? b.items : [];
  if (!title || !source || raw.length < 1 || raw.length > 20) return err(c, 'invalid_meal');

  const items = [];
  for (const r of raw as Record<string, unknown>[]) {
    const it = {
      name: str(r?.name, 60),
      grams: numIn(r?.grams, 1, 5000),
      kcal: numIn(r?.kcal, 0, 20000),
      protein: numIn(r?.protein, 0, 2000),
      carbs: numIn(r?.carbs, 0, 2000),
      fat: numIn(r?.fat, 0, 2000),
      food_id: typeof r?.food_id === 'string' && r.food_id.length <= 64 ? r.food_id : null,
      confidence: numIn(r?.confidence, 0, 1),
    };
    if (!it.name || it.grams === null || it.kcal === null || it.protein === null || it.carbs === null || it.fat === null) {
      return err(c, 'invalid_meal');
    }
    items.push(it);
  }

  const db = c.env.DB;
  const mealId = crypto.randomUUID();
  // batch = one transaction: either the meal and all its items are saved, or nothing is.
  await db.batch([
    db.prepare('INSERT INTO meals (id, user_id, eaten_at, title, photo_uri, source) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(mealId, c.get('userId'), nowIso(), title, photo_uri, source),
    ...items.map((i) =>
      db.prepare('INSERT INTO meal_items (meal_id, name, grams, kcal, protein, carbs, fat, food_id, confidence) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(mealId, i.name, i.grams, i.kcal, i.protein, i.carbs, i.fat, i.food_id, i.confidence)),
  ]);
  return c.json({ id: mealId });
});

authed.delete('/meals/:id', async (c) => {
  const r = await c.env.DB.prepare('DELETE FROM meals WHERE id = ? AND user_id = ?').bind(c.req.param('id'), c.get('userId')).run();
  return r.meta.changes ? c.json({ ok: true }) : err(c, 'not_found', 404);
});

// ───────── weight ─────────

authed.get('/weights', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT logged_on, weight_kg FROM weight_logs WHERE user_id = ? ORDER BY logged_on DESC LIMIT 10')
    .bind(c.get('userId')).all();
  return c.json({ weights: results });
});

authed.put('/weights', async (c) => {
  const b = await body(c);
  const weight = numIn(b.weight_kg, 20, 400);
  const day = typeof b.logged_on === 'string' && DATE.test(b.logged_on) ? b.logged_on : null;
  if (weight === null || !day) return err(c, 'invalid_weight');
  await c.env.DB.prepare(
    `INSERT INTO weight_logs (user_id, logged_on, weight_kg) VALUES (?, ?, ?)
     ON CONFLICT (user_id, logged_on) DO UPDATE SET weight_kg = excluded.weight_kg`,
  ).bind(c.get('userId'), day, weight).run();
  return c.json({ ok: true });
});

// ───────── foods ─────────

authed.get('/foods', async (c) => {
  const q = (c.req.query('q') ?? '').slice(0, 60);
  return c.json({ foods: searchFoodRows(await allFoods(c.env.DB), q) });
});

// ───────── scan (photo analysis + daily limit) ─────────

const PROMPT = `انت خبير تغذية. حلّل صورة الوجبة دي (غالباً أكل مصري).
لكل صنف في الطبق رجّع:
- name: اسم الصنف بالعربي المصري الشائع، وكل صنف لوحده (مثلاً: أرز أبيض، فراخ مشوية، سلطة خضراء). استخدم الاسم الأدق (مثلاً "أرز بلبن" مش "أرز"، و"فراخ بانيه" مش "فراخ").
- grams: وزن تقديري واقعي بالجرام للكمية اللي في الصورة.
- confidence: من 0 لـ 1، قد إيه انت متأكد من الصنف والكمية.
- kcal_100, protein_100, carbs_100, fat_100: القيم الغذائية التقديرية لكل 100 جرام من الصنف بطريقة الطبخ اللي باينة (مقلي، مشوي، بالصلصة...).
لو الصورة مفيهاش أكل رجّع items فاضية.`;

authed.get('/scan/usage', async (c) => {
  const db = c.env.DB;
  const id = c.get('userId');
  const [row, premium] = await Promise.all([
    db.prepare('SELECT count FROM scan_usage WHERE user_id = ? AND day = ?').bind(id, cairoDay()).first<{ count: number }>(),
    getPremium(db, id),
  ]);
  return c.json({ used: row?.count ?? 0, premium });
});

authed.post('/scan', async (c) => {
  if (!c.env.VISION_API_KEY) return err(c, 'scan_not_configured', 503);
  const b = await body(c);
  const image = typeof b.image_base64 === 'string' ? b.image_base64 : '';
  if (!image || image.length > 4_000_000) return err(c, 'image_invalid_or_too_large');

  const db = c.env.DB;
  const userId = c.get('userId');
  const premium = await getPremium(db, userId);
  const limit = dailyLimit(premium);
  const day = cairoDay();

  // One atomic statement: count the scan only if the user is under the limit.
  // No row back means the limit was already reached.
  const used = await db.prepare(
    `INSERT INTO scan_usage (user_id, day, count) VALUES (?1, ?2, 1)
     ON CONFLICT (user_id, day) DO UPDATE SET count = count + 1 WHERE ?3 < 0 OR scan_usage.count < ?3
     RETURNING count`,
  ).bind(userId, day, limit).first<{ count: number }>();
  if (!used) return c.json({ error: 'limit_reached' }, 402);

  try {
    const anthropic = new Anthropic({ apiKey: c.env.VISION_API_KEY });
    const msg = await anthropic.beta.messages.create({
      model: c.env.VISION_MODEL || 'claude-opus-5-5',
      max_tokens: 16000,
      // If the model declines, the API retries on Anthropic's recommended fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: DETECTED_SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
          { type: 'text', text: PROMPT },
        ],
      }],
    });
    if (msg.stop_reason === 'refusal' || msg.stop_reason === 'max_tokens') throw new Error(`vision_${msg.stop_reason}`);
    let text = '';
    for (const block of msg.content) if (block.type === 'text') text += block.text;
    const { items, unmatched } = buildMealItems(parseDetected(text), await allFoods(db));
    return c.json({ items, unmatched, used: used.count, premium });
  } catch (e) {
    console.error('scan', e);
    // A failed analysis doesn't cost the user a scan.
    await db.prepare('UPDATE scan_usage SET count = max(count - 1, 0) WHERE user_id = ? AND day = ?').bind(userId, day).run();
    return err(c, 'analysis_failed', 502);
  }
});

// ───────── community ─────────

authed.get('/feed', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT p.id, p.user_id, p.body, p.created_at,
       COALESCE(pr.display_name, 'مستخدم') AS author,
       (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS likes,
       EXISTS (SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.user_id = ?1) AS liked
     FROM posts p LEFT JOIN profiles pr ON pr.user_id = p.user_id
     WHERE NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = ?1 AND b.blocked_id = p.user_id)
     ORDER BY p.created_at DESC LIMIT 50`,
  ).bind(c.get('userId')).all<{ liked: number }>();
  return c.json({ posts: results.map((p) => ({ ...p, liked: p.liked === 1 })) });
});

authed.post('/posts', async (c) => {
  const text = str((await body(c)).body, 1000);
  if (!text) return err(c, 'invalid_post');
  const id = crypto.randomUUID();
  await c.env.DB.prepare('INSERT INTO posts (id, user_id, body, created_at) VALUES (?, ?, ?, ?)')
    .bind(id, c.get('userId'), text, nowIso()).run();
  return c.json({ id });
});

authed.delete('/posts/:id', async (c) => {
  const r = await c.env.DB.prepare('DELETE FROM posts WHERE id = ? AND user_id = ?').bind(c.req.param('id'), c.get('userId')).run();
  return r.meta.changes ? c.json({ ok: true }) : err(c, 'not_found', 404);
});

const postExists = (db: D1Database, id: string) => db.prepare('SELECT 1 FROM posts WHERE id = ?').bind(id).first();

authed.post('/posts/:id/like', async (c) => {
  const id = c.req.param('id');
  if (!(await postExists(c.env.DB, id))) return err(c, 'not_found', 404);
  await c.env.DB.prepare('INSERT OR IGNORE INTO post_likes (post_id, user_id) VALUES (?, ?)').bind(id, c.get('userId')).run();
  return c.json({ ok: true });
});

authed.delete('/posts/:id/like', async (c) => {
  await c.env.DB.prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').bind(c.req.param('id'), c.get('userId')).run();
  return c.json({ ok: true });
});

authed.post('/reports', async (c) => {
  const b = await body(c);
  const postId = typeof b.post_id === 'string' ? b.post_id : '';
  if (!(await postExists(c.env.DB, postId))) return err(c, 'not_found', 404);
  const reason = b.reason == null ? null : str(b.reason, 500);
  await c.env.DB.prepare('INSERT INTO reports (reporter_id, post_id, reason, created_at) VALUES (?, ?, ?, ?)')
    .bind(c.get('userId'), postId, reason, nowIso()).run();
  return c.json({ ok: true });
});

authed.post('/blocks', async (c) => {
  const b = await body(c);
  const blocked = typeof b.user_id === 'string' ? b.user_id : '';
  const me = c.get('userId');
  if (!blocked || blocked === me) return err(c, 'invalid_user');
  if (!(await c.env.DB.prepare('SELECT 1 FROM users WHERE id = ?').bind(blocked).first())) return err(c, 'not_found', 404);
  await c.env.DB.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?, ?)').bind(me, blocked).run();
  return c.json({ ok: true });
});

// ───────── billing ─────────

// The app calls this right after a purchase or restore, so premium turns on without
// waiting for the webhook. It reads from RevenueCat, so the app can't fake it.
authed.post('/billing/sync', async (c) => {
  try {
    const ent = await syncEntitlement(c.env, c.get('userId'));
    return c.json({ is_premium: ent.is_premium, expires_at: ent.expires_at });
  } catch (e) {
    console.error('billing sync', e);
    return err(c, 'sync_failed', 502);
  }
});

// ───────── account ─────────

// Required by the App Store. Every table cascades from users. Store subscriptions must
// be cancelled by the user in the store; the app tells them so before deleting.
authed.delete('/account', async (c) => {
  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(c.get('userId')).run();
  return c.json({ ok: true });
});

app.route('/', authed);

export default app;
