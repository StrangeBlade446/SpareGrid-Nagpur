import { z } from 'zod';
import { areas, categories, conditions, urgencies, type AccountProfile } from './model.ts';
import { enqueueAlert } from './alerts.ts';

type Param = string | number | null;
export type Query = [string, ...Param[]];
export interface Database {
  read<T>(query: Query): Promise<T[]>;
  write(queries: Query[]): Promise<number>;
}
type Row = {
  id: string;
  owner: string;
  kind: string;
  body: string;
  contact: string;
  created: number;
  closed: number | null;
  accepted: string | null;
};
type ReplyRow = Row & { post: string };
type MetaRow = {
  post_id: string;
  original_qty: number | null;
  gstin: string | null;
  verified_account: number;
  stockroom_id: string | null;
};
type ReservationRow = {
  id: string;
  post_id: string;
  reply_id: string;
  respondent_owner: string;
  quantity: number;
  name: string;
  contact: string;
  created: number;
};
const strictUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const label = z.string().trim().min(2).max(90);
const contact = z
  .string()
  .trim()
  .max(120)
  .refine(
    (v) => z.string().email().safeParse(v).success || /^\+?\d{7,15}$/.test(v.replace(/[ -]/g, '')),
  );
const item = z.object({
  name: label,
  code: z.string().trim().max(64),
  category: z.enum(categories),
  details: z.string().trim().max(500),
  quantity: z.number().int().min(1).max(99999),
  condition: z.enum(conditions),
  urgency: z.enum(urgencies),
});
const id = z.string().uuid();
const offerSchema = z.object({
  alternative: z.object({ part: label, difference: z.string().trim().min(5).max(300) }).optional(),
  readyMinutes: z.number().int().min(0).max(10080),
  totalInr: z.number().int().min(0).max(999999999).optional(),
});
const actions = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('publish'),
    kind: z.enum(['stock', 'request']),
    items: z.array(item).min(1).max(25),
    company: label,
    area: z.enum(areas),
    contact,
    stockroomId: id.optional(),
  }),
  z.object({
    action: z.literal('edit-post'),
    post: id,
    name: label,
    code: z.string().trim().max(64),
    category: z.enum(categories),
    details: z.string().trim().max(500),
    quantity: z.number().int().min(1).max(99999),
    condition: z.enum(conditions),
    urgency: z.enum(urgencies),
  }),
  z.object({
    action: z.literal('reply'),
    post: id,
    name: label,
    contact,
    message: z.string().trim().min(2).max(500),
    offer: offerSchema.optional(),
  }),
  z.object({
    action: z.literal('edit-reply'),
    post: id,
    reply: id,
    name: label,
    contact,
    message: z.string().trim().min(2).max(500),
    offer: offerSchema.optional(),
  }),
  z.object({ action: z.literal('withdraw-reply'), post: id, reply: id }),
  z.object({
    action: z.literal('accept'),
    post: id,
    reply: id,
    quantity: z.number().int().min(1).max(99999).optional(),
  }),
  z.object({ action: z.literal('close'), post: id }),
  z.object({ action: z.literal('reopen'), post: id }),
]);

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', ...extraHeaders },
  });
}

function compact(v: string) {
  return v.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

async function etagFor(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const hex = Array.from(new Uint8Array(buf), (n) => n.toString(16).padStart(2, '0')).join('');
  return 'W/"' + hex.slice(0, 16) + '"';
}

async function feed(db: Database, owner: string) {
  const [posts, replies, metas, mediaRows, reservations] = await Promise.all([
    db.read<Row>([
      `SELECT * FROM posts WHERE (closed IS NULL AND accepted IS NULL)
       OR owner=? OR id IN (SELECT post FROM replies WHERE owner=?)
       OR id IN (SELECT post_id FROM reservations WHERE respondent_owner=?)
       ORDER BY created DESC LIMIT 1000`,
      owner,
      owner,
      owner,
    ]),
    db.read<ReplyRow>([
      `SELECT r.* FROM replies r JOIN posts p ON p.id=r.post
       WHERE p.owner=? OR r.owner=? ORDER BY r.created DESC`,
      owner,
      owner,
    ]),
    db.read<MetaRow>(['SELECT post_id,original_qty,gstin,verified_account,stockroom_id FROM post_meta']),
    db.read<{ post_id: string }>(['SELECT post_id FROM post_media']),
    db.read<ReservationRow>([
      `SELECT r.* FROM reservations r JOIN posts p ON p.id=r.post_id
       WHERE p.owner=? OR r.respondent_owner=? ORDER BY r.created DESC`,
      owner,
      owner,
    ]),
  ]);
  const metaMap = new Map(metas.map((m) => [m.post_id, m]));
  const mediaSet = new Set(mediaRows.map((m) => m.post_id));

  return posts.map((p) => {
    const mine = p.owner === owner;
    const visible = replies
      .filter((r) => r.post === p.id)
      .map((r) => ({
        ...JSON.parse(r.body),
        id: r.id,
        contact: r.contact,
        created: r.created,
      }));
    const postReservations = reservations.filter((r) => r.post_id === p.id);
    const hasMyReservation = postReservations.some((r) => r.respondent_owner === owner);
    const selected = visible.some((r) => r.id === p.accepted) || hasMyReservation;
    const meta = metaMap.get(p.id);
    const itemObj: Record<string, unknown> = {
      ...JSON.parse(p.body),
      id: p.id,
      kind: p.kind,
      created: p.created,
      closed: p.closed,
      mine,
      replies: visible,
      accepted: p.accepted,
      contact: mine || selected ? p.contact : undefined,
    };
    if (mediaSet.has(p.id)) itemObj.photo = true;
    if (meta?.gstin) itemObj.gstin = meta.gstin;
    if (meta?.verified_account) itemObj.verifiedAccount = true;
    if (meta?.original_qty) itemObj.originalQty = meta.original_qty;
    if (mine && meta?.stockroom_id) itemObj.stockroomId = meta.stockroom_id;
    if (postReservations.length) {
      itemObj.reservations = postReservations.map((r) => ({
        id: r.id,
        replyId: r.reply_id,
        quantity: r.quantity,
        name: r.name,
        contact: mine ? r.contact : r.respondent_owner === owner ? r.contact : undefined,
        created: r.created,
      }));
    }
    return itemObj;
  });
}

function matchesQuery(p: Record<string, unknown>, q: string) {
  if (!q) return true;
  const hay = [p.name, p.code, p.category, p.company, p.area, p.details]
    .map((v) => String(v || ''))
    .join(' ')
    .toLowerCase();
  const needle = q.toLowerCase().trim();
  const compactHay = hay.replace(/[^a-z0-9]/g, '');
  const compactNeedle = needle.replace(/[^a-z0-9]/g, '');
  if (compactNeedle && compactHay.includes(compactNeedle)) return true;
  return needle.split(/\s+/).every((term) => hay.includes(term));
}

export async function workspaceOwner(req: Request, signedInOwner?: string) {
  const token = req.headers.get('X-Workspace-Key') || '';
  if (!strictUuid.test(token)) return null;
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(signedInOwner ? 'signed-in:' + signedInOwner : token),
  );
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
}

async function notifyUrgentRequest(
  db: Database,
  senderOwner: string,
  postId: string,
  part: z.infer<typeof item>,
  area: string,
  company: string,
) {
  const urgent = part.urgency === 'Within 1 hour' || part.urgency === 'Within 4 hours';
  const targetCode = compact(part.code);
  const recipients = new Set<string>();
  const openStock = await db.read<{ owner: string; body: string }>([
    "SELECT owner, body FROM posts WHERE kind='stock' AND closed IS NULL AND accepted IS NULL AND owner!=? LIMIT 500",
    senderOwner,
  ]);
  for (const s of openStock) {
    const b = JSON.parse(s.body);
    const codeHit = targetCode && compact(String(b.code || '')) === targetCode;
    const catUrgent = urgent && b.category === part.category;
    if (codeHit || catUrgent) recipients.add(s.owner);
  }
  const privateStock = await db.read<{ owner: string; record: string }>([
    'SELECT owner, record FROM stockroom WHERE owner!=? LIMIT 500',
    senderOwner,
  ]);
  for (const s of privateStock) {
    const rec = JSON.parse(s.record);
    if (rec.source === 'Sample') continue;
    const codeHit = targetCode && compact(String(rec.code || '')) === targetCode;
    if (codeHit) recipients.add(s.owner);
  }
  for (const recipientOwner of Array.from(recipients).slice(0, 20)) {
    await enqueueAlert(db, {
      recipientOwner,
      kind: urgent ? 'urgent-request' : 'stock-match',
      postId,
      title: (urgent ? 'Urgent: ' : 'Match: ') + part.name + (part.code ? ' (' + part.code + ')' : ''),
      body: `${company} in ${area} needs ${part.quantity} · ${part.urgency}`,
    });
  }
}

export async function exchange(
  req: Request,
  db: Database,
  signedInOwner?: string,
  accountMeta?: Pick<AccountProfile, 'gstin' | 'verified'>,
) {
  const owner = await workspaceOwner(req, signedInOwner);
  if (!owner) return json({ error: 'Missing workspace key.' }, 401);
  if (req.method === 'GET') {
    const url = new URL(req.url);
    const all = await feed(db, owner);
    const envelope = url.searchParams.get('envelope') === '1';
    if (!envelope) {
      const payload = JSON.stringify(all);
      const tag = await etagFor(payload);
      if (req.headers.get('If-None-Match') === tag) {
        return new Response(null, {
          status: 304,
          headers: { ETag: tag, 'Cache-Control': 'private, no-store' },
        });
      }
      return new Response(payload, {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'private, no-store',
          ETag: tag,
        },
      });
    }
    const kind = url.searchParams.get('kind') || '';
    const category = url.searchParams.get('category') || '';
    const area = url.searchParams.get('area') || '';
    const q = url.searchParams.get('q') || '';
    const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 24) || 24));
    const filtered = all.filter((p) => {
      if (kind && p.kind !== kind) return false;
      if (category && category !== 'All categories' && p.category !== category) return false;
      if (area && p.area !== area) return false;
      return matchesQuery(p, q);
    });
    const openLiveCount = all.filter((p) => !p.closed && !p.accepted).length;
    const payload = JSON.stringify({
      items: filtered.slice(offset, offset + limit),
      total: filtered.length,
      openLiveCount,
      offset,
      limit,
    });
    const tag = await etagFor(payload);
    if (req.headers.get('If-None-Match') === tag) {
      return new Response(null, {
        status: 304,
        headers: { ETag: tag, 'Cache-Control': 'private, no-store' },
      });
    }
    return new Response(payload, {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'private, no-store',
        ETag: tag,
      },
    });
  }
  if (req.method !== 'POST') return json({ error: 'Unsupported method.' }, 405);
  const text = await req.text();
  if (text.length > 50000) return json({ error: 'Please import fewer rows.' }, 413);
  const parsed = actions.safeParse(
    await Promise.resolve()
      .then(() => JSON.parse(text))
      .catch(() => null),
  );
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path.at(-1);
    return json(
      {
        error:
          field === 'contact'
            ? 'Use a valid email or phone number.'
            : 'Check the ' + String(field || 'form') + ' and try again.',
      },
      400,
    );
  }
  const a = parsed.data;
  const now = Date.now();
  let changes = 0;

  if (a.action === 'publish') {
    const createdIds: string[] = [];
    const queries: Query[] = [];
    for (const part of a.items) {
      const postId = crypto.randomUUID();
      createdIds.push(postId);
      queries.push([
        'INSERT INTO posts (id,owner,kind,body,contact,created) VALUES (?,?,?,?,?,?)',
        postId,
        owner,
        a.kind,
        JSON.stringify({ ...part, company: a.company, area: a.area }),
        a.contact,
        now,
      ]);
      if (accountMeta?.gstin || accountMeta?.verified || a.stockroomId) {
        queries.push([
          'INSERT INTO post_meta (post_id,owner,original_qty,gstin,verified_account,stockroom_id) VALUES (?,?,?,?,?,?)',
          postId,
          owner,
          part.quantity,
          accountMeta?.gstin || null,
          accountMeta?.verified ? 1 : 0,
          a.items.length === 1 ? a.stockroomId || null : null,
        ]);
      }
    }
    changes = await db.write(queries);
    if (a.kind === 'request') {
      for (let i = 0; i < a.items.length; i++) {
        await notifyUrgentRequest(db, owner, createdIds[i], a.items[i], a.area, a.company);
      }
    }
    if (!changes)
      return json({ error: 'This action is no longer available. Refresh your activity.' }, 409);
    return json(
      { ok: true },
      200,
      createdIds.length === 1
        ? { 'X-Post-Id': createdIds[0] }
        : { 'X-Post-Ids': createdIds.join(',') },
    );
  }

  if (a.action === 'edit-post') {
    const rows = await db.read<Row>([
      'SELECT * FROM posts WHERE id=? AND owner=? AND closed IS NULL AND accepted IS NULL',
      a.post,
      owner,
    ]);
    if (!rows.length)
      return json({ error: 'This action is no longer available. Refresh your activity.' }, 409);
    const oldBody = JSON.parse(rows[0].body);
    const updatedBody = {
      ...oldBody,
      name: a.name,
      code: a.code,
      category: a.category,
      details: a.details,
      quantity: a.quantity,
      condition: a.condition,
      urgency: a.urgency,
    };
    changes = await db.write([
      [
        'UPDATE posts SET body=? WHERE id=? AND owner=? AND closed IS NULL AND accepted IS NULL',
        JSON.stringify(updatedBody),
        a.post,
        owner,
      ],
    ]);
  } else if (a.action === 'reply') {
    const replyId = crypto.randomUUID();
    changes = await db.write([
      [
        `INSERT INTO replies (id,post,owner,body,contact,created)
         SELECT ?,id,?,?,?,? FROM posts WHERE id=? AND owner!=? AND closed IS NULL AND accepted IS NULL
         AND (? = 0 OR kind='request')
         AND NOT EXISTS(SELECT 1 FROM replies WHERE post=? AND owner=?)`,
        replyId,
        owner,
        JSON.stringify({ name: a.name, message: a.message, offer: a.offer }),
        a.contact,
        now,
        a.post,
        owner,
        a.offer ? 1 : 0,
        a.post,
        owner,
      ],
    ]);
    if (changes) {
      const pRows = await db.read<Row>(['SELECT * FROM posts WHERE id=?', a.post]);
      if (pRows.length) {
        const b = JSON.parse(pRows[0].body);
        await enqueueAlert(db, {
          recipientOwner: pRows[0].owner,
          kind: 'reply',
          postId: a.post,
          title: (pRows[0].kind === 'request' ? 'New offer from ' : 'Pickup request from ') + a.name,
          body: `${b.name}${b.code ? ' (' + b.code + ')' : ''} — ${a.message}`,
        });
      }
    }
  } else if (a.action === 'edit-reply') {
    changes = await db.write([
      [
        `UPDATE replies SET body=?, contact=?
         WHERE id=? AND post=? AND owner=?
         AND EXISTS(SELECT 1 FROM posts WHERE id=? AND closed IS NULL AND accepted IS NULL
         AND (? = 0 OR kind='request'))`,
        JSON.stringify({ name: a.name, message: a.message, offer: a.offer }),
        a.contact,
        a.reply,
        a.post,
        owner,
        a.post,
        a.offer ? 1 : 0,
      ],
    ]);
  } else if (a.action === 'withdraw-reply') {
    changes = await db.write([
      [
        `DELETE FROM replies WHERE id=? AND post=? AND owner=?
         AND EXISTS(SELECT 1 FROM posts WHERE id=? AND closed IS NULL AND accepted IS NULL)`,
        a.reply,
        a.post,
        owner,
        a.post,
      ],
    ]);
  } else if (a.action === 'accept') {
    const pRows = await db.read<Row>([
      'SELECT * FROM posts WHERE id=? AND owner=? AND closed IS NULL AND accepted IS NULL',
      a.post,
      owner,
    ]);
    const rRows = await db.read<ReplyRow>([
      'SELECT * FROM replies WHERE post=? AND id=?',
      a.post,
      a.reply,
    ]);
    if (!pRows.length || !rRows.length)
      return json({ error: 'This action is no longer available. Refresh your activity.' }, 409);
    const postRow = pRows[0];
    const replyRow = rRows[0];
    const bodyObj = JSON.parse(postRow.body);
    const replyObj = JSON.parse(replyRow.body);
    const requestedQty = a.quantity;

    if (requestedQty && postRow.kind === 'stock' && requestedQty < bodyObj.quantity) {
      // Partial fulfillment: decrement stock quantity and keep remaining units live & searchable.
      const originalQty = Number(bodyObj.quantity);
      const remaining = originalQty - requestedQty;
      const metaExisting = await db.read<MetaRow>([
        'SELECT * FROM post_meta WHERE post_id=?',
        a.post,
      ]);
      const baseOriginal = metaExisting[0]?.original_qty || originalQty;
      const queries: Query[] = [
        [
          'UPDATE posts SET body=? WHERE id=? AND owner=? AND closed IS NULL AND accepted IS NULL',
          JSON.stringify({ ...bodyObj, quantity: remaining }),
          a.post,
          owner,
        ],
        [
          `INSERT INTO reservations (id,post_id,reply_id,respondent_owner,quantity,name,contact,created)
           VALUES (?,?,?,?,?,?,?,?)`,
          crypto.randomUUID(),
          a.post,
          a.reply,
          replyRow.owner,
          requestedQty,
          String(replyObj.name || 'Buyer'),
          replyRow.contact,
          now,
        ],
        [
          `INSERT INTO post_meta (post_id,owner,original_qty,gstin,verified_account,stockroom_id)
           VALUES (?,?,?,?,?,?)
           ON CONFLICT(post_id) DO UPDATE SET original_qty=excluded.original_qty`,
          a.post,
          owner,
          baseOriginal,
          metaExisting[0]?.gstin || null,
          metaExisting[0]?.verified_account || 0,
          metaExisting[0]?.stockroom_id || null,
        ],
      ];
      if (metaExisting[0]?.stockroom_id) {
        const srRows = await db.read<{ record: string; revision: number }>([
          'SELECT record, revision FROM stockroom WHERE id=? AND owner=?',
          metaExisting[0].stockroom_id,
          owner,
        ]);
        if (srRows.length) {
          const rec = JSON.parse(srRows[0].record);
          const nextRecQty = Math.max(1, Number(rec.quantity || remaining) - requestedQty);
          queries.push([
            'UPDATE stockroom SET record=?, verified=?, revision=revision+1 WHERE id=? AND owner=? AND revision=?',
            JSON.stringify({ ...rec, quantity: nextRecQty }),
            now,
            metaExisting[0].stockroom_id,
            owner,
            srRows[0].revision,
          ]);
        }
      }
      changes = await db.write(queries);
      if (changes) {
        await enqueueAlert(db, {
          recipientOwner: replyRow.owner,
          kind: 'accepted',
          postId: a.post,
          title: `Confirmed: ${requestedQty} × ${bodyObj.name}`,
          body: `Contact ${bodyObj.company} at ${postRow.contact} to arrange pickup.`,
        });
      }
    } else {
      changes = await db.write([
        [
          `UPDATE posts SET accepted=? WHERE id=? AND owner=? AND closed IS NULL AND accepted IS NULL
           AND EXISTS(SELECT 1 FROM replies WHERE post=? AND id=?)`,
          a.reply,
          a.post,
          owner,
          a.post,
          a.reply,
        ],
      ]);
      if (changes) {
        await enqueueAlert(db, {
          recipientOwner: replyRow.owner,
          kind: 'accepted',
          postId: a.post,
          title: `Offer accepted: ${bodyObj.name}`,
          body: `Contact ${bodyObj.company} at ${postRow.contact} to arrange pickup.`,
        });
      }
    }
  } else if (a.action === 'reopen') {
    changes = await db.write([
      [
        'UPDATE posts SET closed=NULL WHERE id=? AND owner=? AND closed IS NOT NULL AND accepted IS NULL',
        a.post,
        owner,
      ],
    ]);
  } else {
    changes = await db.write([
      ['UPDATE posts SET closed=? WHERE id=? AND owner=? AND closed IS NULL', now, a.post, owner],
    ]);
  }
  if (!changes)
    return json({ error: 'This action is no longer available. Refresh your activity.' }, 409);
  return json({ ok: true });
}
