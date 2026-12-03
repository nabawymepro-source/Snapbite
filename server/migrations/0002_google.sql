-- Sign-in providers linked to an account (Google now; Apple later uses the same table).
-- A Google-only account has password_hash = '!', which never verifies, so it can
-- only sign in with Google (or after setting a password through the reset flow).
CREATE TABLE identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (provider, subject)
);
CREATE INDEX identities_user ON identities (user_id);
