import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
// Ensures Vercel's file tracer bundles zod alongside the type-stripped src/*.ts modules.
import 'zod';

// Kept in sync with schema.sql, stockroom.sql and extensions.sql so serverless bundling never relies on runtime file paths.
const exchangeSchema = `
CREATE TABLE posts (
  id text PRIMARY KEY NOT NULL,
  owner text NOT NULL,
  kind text NOT NULL,
  body text NOT NULL,
  contact text NOT NULL,
  created integer NOT NULL,
  closed integer
);
CREATE INDEX posts_by_time ON posts (created);
CREATE INDEX posts_by_owner ON posts (owner);
CREATE TABLE replies (
  id text PRIMARY KEY NOT NULL,
  post text NOT NULL,
  owner text NOT NULL,
  body text NOT NULL,
  contact text NOT NULL,
  created integer NOT NULL,
  FOREIGN KEY (post) REFERENCES posts(id) ON UPDATE no action ON DELETE no action
);
CREATE INDEX post_replies ON replies (post);
CREATE INDEX sender ON replies (owner);
ALTER TABLE posts ADD accepted text;
`;

const stockroomSchema = `
CREATE TABLE IF NOT EXISTS stockroom (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  identity_key TEXT NOT NULL,
  record TEXT NOT NULL,
  verified INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  UNIQUE (owner, identity_key)
);
CREATE INDEX IF NOT EXISTS stockroom_by_owner ON stockroom (owner, verified DESC);
`;

const extensionsSchema = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  company TEXT NOT NULL,
  area TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '',
  pass_hash TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  expires INTEGER NOT NULL,
  created INTEGER NOT NULL,
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS sessions_by_account ON sessions (account_id);
CREATE TABLE IF NOT EXISTS post_meta (
  post_id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  original_qty INTEGER,
  gstin TEXT,
  verified_account INTEGER NOT NULL DEFAULT 0,
  stockroom_id TEXT,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS post_meta_stockroom ON post_meta (owner, stockroom_id);
CREATE TABLE IF NOT EXISTS reservations (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  reply_id TEXT NOT NULL,
  respondent_owner TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  created INTEGER NOT NULL,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS reservations_by_post ON reservations (post_id);
CREATE INDEX IF NOT EXISTS reservations_by_respondent ON reservations (respondent_owner);
CREATE TABLE IF NOT EXISTS post_media (
  post_id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  mime TEXT NOT NULL,
  data_b64 TEXT NOT NULL,
  created INTEGER NOT NULL,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  recipient_owner TEXT NOT NULL,
  kind TEXT NOT NULL,
  post_id TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at INTEGER,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS alerts_by_owner ON alerts (recipient_owner, created DESC);
`;

let instance = null;
const buckets = new Map();

export function clientIp(req) {
  return (
    String(req.headers.get('x-forwarded-for') || '')
      .split(',')[0]
      .trim() || 'unknown'
  );
}

export function checkRateLimit(req, bucket, maxRequests, windowMs = 60000) {
  const key = `${bucket}:${clientIp(req)}`;
  const now = Date.now();
  const list = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= maxRequests) {
    buckets.set(key, list);
    const retry = Math.max(1, Math.ceil((windowMs - (now - list[0])) / 1000));
    return Response.json(
      { error: 'Too many requests. Please slow down and try again.' },
      { status: 429, headers: { 'Retry-After': String(retry), 'Cache-Control': 'private, no-store' } },
    );
  }
  list.push(now);
  buckets.set(key, list);
  return null;
}

/**
 * Ephemeral SQLite adapter for Vercel serverless demos.
 * Uses /tmp/sparegrid.sqlite by default (resets on cold starts and is not shared across scaled instances).
 */
export function getDatabase() {
  if (instance) return instance;

  const dbPath = process.env.DB_PATH || '/tmp/sparegrid.sqlite';
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');

  const versionRow = db.prepare('PRAGMA user_version').get();
  if (!versionRow?.user_version) {
    db.exec('BEGIN IMMEDIATE');
    db.exec(exchangeSchema);
    db.exec('PRAGMA user_version = 1; COMMIT;');
  }
  db.exec(stockroomSchema);
  db.exec(extensionsSchema);

  instance = {
    async read([sql, ...params]) {
      return db.prepare(sql).all(...params);
    },
    async write(queries) {
      db.exec('BEGIN IMMEDIATE');
      try {
        let changes = 0;
        for (const [sql, ...params] of queries) {
          changes += Number(db.prepare(sql).run(...params).changes);
        }
        db.exec('COMMIT');
        return changes;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };

  return instance;
}

export async function withBodyLimit(req, maxBytes, run) {
  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > maxBytes) {
    return new Response(null, { status: 413 });
  }
  if (req.method === 'POST') {
    const body = await req.arrayBuffer();
    if (body.byteLength > maxBytes) {
      return new Response(null, { status: 413 });
    }
    const headers = new Headers(req.headers);
    return run(new Request(req.url, { method: req.method, headers, body }));
  }
  return run(req);
}
