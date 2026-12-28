import { z } from 'zod';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { areas, type AccountProfile } from './model.ts';
import type { Database } from './service.ts';

const COOKIE_NAME = 'sg_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const gstinRx = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

type AccountRow = {
  id: string;
  email: string;
  company: string;
  area: AccountProfile['area'];
  phone: string;
  gstin: string;
  pass_hash: string;
  verified: number;
};

export type SessionInfo = {
  account: AccountProfile;
  ownerDigest: string;
};

const emailSchema = z.string().trim().toLowerCase().email().max(120);
const passwordSchema = z.string().min(8).max(128);
const gstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => !v || gstinRx.test(v), 'Enter a valid 15-character GSTIN or leave blank.');
const phoneSchema = z
  .string()
  .trim()
  .max(30)
  .refine((v) => !v || /^\+?\d{7,15}$/.test(v.replace(/[ -]/g, '')), 'Use a valid phone number.');

const authActions = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('register'),
    email: emailSchema,
    password: passwordSchema,
    company: z.string().trim().min(2).max(90),
    area: z.enum(areas),
    phone: phoneSchema.optional().default(''),
    gstin: gstinSchema.optional().default(''),
  }),
  z.object({
    action: z.literal('login'),
    email: emailSchema,
    password: z.string().min(1).max(128),
  }),
  z.object({ action: z.literal('logout') }),
  z.object({
    action: z.literal('update'),
    company: z.string().trim().min(2).max(90),
    area: z.enum(areas),
    phone: phoneSchema.optional().default(''),
    gstin: gstinSchema.optional().default(''),
  }),
  z.object({ action: z.literal('claim-guest') }),
]);

async function sha256(value: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buf), (n) => n.toString(16).padStart(2, '0')).join('');
}

function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const key = scryptSync(password, salt, 64).toString('hex');
  return salt + ':' + key;
}

function verifyPassword(password: string, stored: string) {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(keyHex, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

function parseCookies(header: string | null) {
  const out = new Map<string, string>();
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    out.set(part.slice(0, idx).trim(), decodeURIComponent(part.slice(idx + 1).trim()));
  }
  return out;
}

function cookieHeader(value: string, maxAgeSeconds: number, req: Request) {
  const secure =
    req.url.startsWith('https://') || req.headers.get('x-forwarded-proto') === 'https';
  return (
    `${COOKIE_NAME}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}` +
    (secure ? '; Secure' : '')
  );
}

function toProfile(row: AccountRow): AccountProfile {
  return {
    id: row.id,
    email: row.email,
    company: row.company,
    area: row.area,
    phone: row.phone,
    gstin: row.gstin,
    verified: Boolean(row.verified),
  };
}

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', ...extraHeaders },
  });
}

export async function sessionAccount(req: Request, db: Database): Promise<SessionInfo | null> {
  const token = parseCookies(req.headers.get('Cookie')).get(COOKIE_NAME);
  if (!token || token.length < 32) return null;
  const tokenHash = await sha256(token);
  const now = Date.now();
  const rows = await db.read<AccountRow>([
    `SELECT a.* FROM sessions s JOIN accounts a ON a.id=s.account_id
     WHERE s.token_hash=? AND s.expires>?`,
    tokenHash,
    now,
  ]);
  if (!rows.length) return null;
  const account = toProfile(rows[0]);
  return { account, ownerDigest: await sha256('signed-in:' + account.id) };
}

const strictUuidRx = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function authApi(req: Request, db: Database) {
  if (req.method === 'GET') {
    const info = await sessionAccount(req, db);
    if (!info) return json({ account: null });
    const guestKey = req.headers.get('X-Workspace-Key') || '';
    let guestCount = 0;
    if (strictUuidRx.test(guestKey)) {
      const guestOwner = await sha256(guestKey);
      const [pCount, sCount] = await Promise.all([
        db.read<{ n: number }>(['SELECT COUNT(*) AS n FROM posts WHERE owner=?', guestOwner]),
        db.read<{ n: number }>(['SELECT COUNT(*) AS n FROM stockroom WHERE owner=?', guestOwner]),
      ]);
      guestCount = Number(pCount[0]?.n || 0) + Number(sCount[0]?.n || 0);
    }
    return json({ account: info.account, guestCount });
  }
  if (req.method !== 'POST') return json({ error: 'Unsupported method.' }, 405);
  const raw = await req.json().catch(() => null);
  const parsed = authActions.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return json({ error: issue?.message || 'Check your account details and try again.' }, 400);
  }
  const a = parsed.data;
  const now = Date.now();

  if (a.action === 'logout') {
    const token = parseCookies(req.headers.get('Cookie')).get(COOKIE_NAME);
    if (token) await db.write([['DELETE FROM sessions WHERE token_hash=?', await sha256(token)]]);
    return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader('', 0, req) });
  }

  if (a.action === 'register') {
    const existing = await db.read<{ id: string }>(['SELECT id FROM accounts WHERE email=?', a.email]);
    if (existing.length) return json({ error: 'An account with this email already exists.' }, 409);
    const id = crypto.randomUUID();
    const token = randomBytes(32).toString('hex');
    const tokenHash = await sha256(token);
    const passHash = hashPassword(a.password);
    await db.write([
      [
        `INSERT INTO accounts (id,email,company,area,phone,gstin,pass_hash,verified,created)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        id,
        a.email,
        a.company,
        a.area,
        a.phone,
        a.gstin,
        passHash,
        a.gstin ? 1 : 0,
        now,
      ],
      [
        'INSERT INTO sessions (token_hash,account_id,expires,created) VALUES (?,?,?,?)',
        tokenHash,
        id,
        now + SESSION_TTL_MS,
        now,
      ],
    ]);
    return json(
      {
        account: {
          id,
          email: a.email,
          company: a.company,
          area: a.area,
          phone: a.phone,
          gstin: a.gstin,
          verified: Boolean(a.gstin),
        },
      },
      200,
      { 'Set-Cookie': cookieHeader(token, Math.floor(SESSION_TTL_MS / 1000), req) },
    );
  }

  if (a.action === 'login') {
    const rows = await db.read<AccountRow>(['SELECT * FROM accounts WHERE email=?', a.email]);
    if (!rows.length || !verifyPassword(a.password, rows[0].pass_hash)) {
      return json({ error: 'Invalid email or password.' }, 401);
    }
    const token = randomBytes(32).toString('hex');
    const tokenHash = await sha256(token);
    await db.write([
      [
        'INSERT INTO sessions (token_hash,account_id,expires,created) VALUES (?,?,?,?)',
        tokenHash,
        rows[0].id,
        now + SESSION_TTL_MS,
        now,
      ],
    ]);
    return json({ account: toProfile(rows[0]) }, 200, {
      'Set-Cookie': cookieHeader(token, Math.floor(SESSION_TTL_MS / 1000), req),
    });
  }

  const info = await sessionAccount(req, db);
  if (!info) return json({ error: 'Sign in first.' }, 401);

  if (a.action === 'update') {
    const verified = a.gstin ? 1 : info.account.verified ? 1 : 0;
    await db.write([
      [
        'UPDATE accounts SET company=?, area=?, phone=?, gstin=?, verified=? WHERE id=?',
        a.company,
        a.area,
        a.phone,
        a.gstin,
        verified,
        info.account.id,
      ],
    ]);
    return json({
      account: {
        ...info.account,
        company: a.company,
        area: a.area,
        phone: a.phone,
        gstin: a.gstin,
        verified: Boolean(verified),
      },
    });
  }

  // claim-guest: atomically move guest browser records into the signed-in account workspace.
  const guestKey = req.headers.get('X-Workspace-Key') || '';
  if (!strictUuidRx.test(guestKey)) {
    return json({ error: 'Missing guest workspace key.' }, 400);
  }
  const guestOwner = await sha256(guestKey);
  if (guestOwner === info.ownerDigest) return json({ moved: 0, skippedStock: 0 });
  const guestStock = await db.read<{ id: string; identity_key: string }>([
    'SELECT id, identity_key FROM stockroom WHERE owner=?',
    guestOwner,
  ]);
  const existingKeys = new Set(
    (
      await db.read<{ identity_key: string }>([
        'SELECT identity_key FROM stockroom WHERE owner=?',
        info.ownerDigest,
      ])
    ).map((r) => r.identity_key),
  );
  const movableStock = guestStock.filter((r) => !existingKeys.has(r.identity_key));
  const finalQueries: Array<[string, ...(string | number)[]]> = [
    ['UPDATE posts SET owner=? WHERE owner=?', info.ownerDigest, guestOwner],
    ['UPDATE replies SET owner=? WHERE owner=?', info.ownerDigest, guestOwner],
    ['UPDATE post_meta SET owner=? WHERE owner=?', info.ownerDigest, guestOwner],
    ['UPDATE post_media SET owner=? WHERE owner=?', info.ownerDigest, guestOwner],
    [
      'UPDATE reservations SET respondent_owner=? WHERE respondent_owner=?',
      info.ownerDigest,
      guestOwner,
    ],
    ['UPDATE alerts SET recipient_owner=? WHERE recipient_owner=?', info.ownerDigest, guestOwner],
    ...movableStock.map(
      (r): [string, string, string, string] => [
        'UPDATE stockroom SET owner=? WHERE id=? AND owner=?',
        info.ownerDigest,
        r.id,
        guestOwner,
      ],
    ),
  ];
  const moved = await db.write(finalQueries);
  return json({ moved, skippedStock: guestStock.length - movableStock.length });
}
