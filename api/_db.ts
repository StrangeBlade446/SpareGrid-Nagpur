import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Database, Query } from '../src/service.ts';

// Kept in sync with schema.sql and stockroom.sql so serverless bundling never relies on runtime file paths.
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

let instance: Database | null = null;

/**
 * Ephemeral SQLite adapter for Vercel serverless demos.
 * Uses /tmp/sparegrid.sqlite by default (resets on cold starts and is not shared across scaled instances).
 */
export function getDatabase(): Database {
  if (instance) return instance;

  const dbPath = process.env.DB_PATH || '/tmp/sparegrid.sqlite';
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');

  const versionRow = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
  if (!versionRow?.user_version) {
    db.exec('BEGIN IMMEDIATE');
    db.exec(exchangeSchema);
    db.exec('PRAGMA user_version = 1; COMMIT;');
  }
  db.exec(stockroomSchema);

  instance = {
    async read<T>([sql, ...params]: Query): Promise<T[]> {
      return db.prepare(sql).all(...params) as T[];
    },
    async write(queries: Query[]): Promise<number> {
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

export async function withBodyLimit(
  req: Request,
  maxBytes: number,
  run: (request: Request) => Promise<Response>,
): Promise<Response> {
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
