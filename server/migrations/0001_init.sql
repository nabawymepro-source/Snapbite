-- Snapbite: D1 (SQLite) schema.
-- Every table is reached only through the Worker, which checks the session and
-- filters by user_id itself (D1 has no row-level security).
-- D1 enforces foreign keys, so deleting a user cascades to everything they own.

-- ───────── auth ─────────
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Opaque bearer tokens; only their SHA-256 is stored.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

-- Failed logins per email, to slow down password guessing.
CREATE TABLE login_attempts (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  failures INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL
);

-- One pending reset code per user (hashed), sent by email.
CREATE TABLE password_resets (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);

-- ───────── profiles ─────────
CREATE TABLE profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT,
  sex TEXT CHECK (sex IN ('male', 'female')),
  birth_year INTEGER,
  height_cm REAL,
  weight_kg REAL,
  goal TEXT NOT NULL DEFAULT 'maintain' CHECK (goal IN ('lose', 'maintain', 'gain')),
  activity TEXT NOT NULL DEFAULT 'light' CHECK (activity IN ('low', 'light', 'moderate', 'high')),
  kcal_goal INTEGER NOT NULL DEFAULT 2000,
  protein_goal INTEGER NOT NULL DEFAULT 140,
  carbs_goal INTEGER NOT NULL DEFAULT 220,
  fat_goal INTEGER NOT NULL DEFAULT 65,
  onboarded INTEGER NOT NULL DEFAULT 0
);

-- ───────── foods (per 100 g). Added from the Cloudflare dashboard or wrangler, never by users ─────────
CREATE TABLE foods (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  name_ar TEXT NOT NULL,
  name_en TEXT,
  kcal_100 REAL NOT NULL,
  protein_100 REAL NOT NULL DEFAULT 0,
  carbs_100 REAL NOT NULL DEFAULT 0,
  fat_100 REAL NOT NULL DEFAULT 0,
  default_grams REAL NOT NULL DEFAULT 100,
  barcode TEXT UNIQUE
);

-- ───────── meals ─────────
-- Timestamps are ISO-8601 UTC strings written by the Worker, so they sort and compare as text.
-- photo_uri is a file on the user's phone; photos are not uploaded.
CREATE TABLE meals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  eaten_at TEXT NOT NULL,
  title TEXT NOT NULL,
  photo_uri TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('scan', 'manual', 'barcode'))
);
CREATE INDEX meals_user_day ON meals (user_id, eaten_at);

CREATE TABLE meal_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meal_id TEXT NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  grams REAL NOT NULL CHECK (grams > 0),
  kcal REAL NOT NULL,
  protein REAL NOT NULL DEFAULT 0,
  carbs REAL NOT NULL DEFAULT 0,
  fat REAL NOT NULL DEFAULT 0,
  food_id TEXT,
  confidence REAL
);
CREATE INDEX meal_items_meal ON meal_items (meal_id);

-- ───────── weight ─────────
CREATE TABLE weight_logs (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  logged_on TEXT NOT NULL,
  weight_kg REAL NOT NULL CHECK (weight_kg BETWEEN 20 AND 400),
  PRIMARY KEY (user_id, logged_on)
);

-- ───────── daily scan limit (day = Cairo date) ─────────
CREATE TABLE scan_usage (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

-- ───────── subscription (written from RevenueCat only) ─────────
CREATE TABLE entitlements (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  is_premium INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  product_id TEXT,
  updated_at TEXT NOT NULL
);

-- ───────── community ─────────
CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  created_at TEXT NOT NULL
);
CREATE INDEX posts_created ON posts (created_at);

CREATE TABLE post_likes (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id TEXT REFERENCES posts(id) ON DELETE CASCADE,
  reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (blocker_id, blocked_id)
);

-- ───────── seed: common Egyptian foods (per 100 g, estimates — review them) ─────────
INSERT INTO foods (name_ar, name_en, kcal_100, protein_100, carbs_100, fat_100, default_grams) VALUES
 ('كشري', 'Koshari', 150, 4.5, 27, 2.8, 350),
 ('فول مدمس', 'Ful medames', 110, 7, 16, 2, 200),
 ('طعمية', 'Ta''amiya', 333, 13, 31, 18, 60),
 ('أرز أبيض مطبوخ', 'Cooked white rice', 130, 2.7, 28, 0.3, 150),
 ('عيش بلدي', 'Baladi bread', 270, 9, 55, 1.5, 80),
 ('فراخ مشوية', 'Grilled chicken', 190, 29, 0, 8, 150),
 ('كفتة مشوية', 'Grilled kofta', 250, 18, 3, 18, 120),
 ('ملوخية', 'Molokhia', 60, 4, 6, 2.5, 200),
 ('محشي كرنب', 'Stuffed cabbage', 140, 4, 22, 4, 150),
 ('بطاطس محمرة', 'Fried potatoes', 312, 3.4, 41, 15, 120),
 ('سلطة خضراء', 'Green salad', 25, 1.2, 4, 0.3, 120),
 ('مكرونة بالصلصة', 'Pasta with sauce', 160, 5, 30, 2, 250),
 ('بيضة مسلوقة', 'Boiled egg', 155, 13, 1.1, 11, 50),
 ('جبنة قريش', 'Areesh cheese', 72, 12, 3.5, 1, 100),
 ('زبادي', 'Yogurt', 61, 3.5, 4.7, 3.3, 150),
 ('موزة', 'Banana', 89, 1.1, 23, 0.3, 120);
