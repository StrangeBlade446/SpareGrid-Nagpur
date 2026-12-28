import { z } from 'zod';
import { workspaceOwner, type Database } from './service.ts';
import type { AlertItem } from './model.ts';

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export async function enqueueAlert(
  db: Database,
  alert: {
    recipientOwner: string;
    kind: string;
    postId?: string;
    title: string;
    body: string;
  },
) {
  const id = crypto.randomUUID();
  const created = Date.now();
  await db.write([
    [
      'INSERT INTO alerts (id,recipient_owner,kind,post_id,title,body,created) VALUES (?,?,?,?,?,?,?)',
      id,
      alert.recipientOwner,
      alert.kind,
      alert.postId || null,
      alert.title.slice(0, 120),
      alert.body.slice(0, 300),
      created,
    ],
  ]);
  const webhook = process.env.SPAREGRID_ALERT_WEBHOOK;
  if (webhook && /^https?:\/\//i.test(webhook)) {
    // Fire-and-forget dispatch to WhatsApp/SMS/Slack/email bridge when configured.
    void fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
      body: JSON.stringify({ id, ...alert, created }),
    }).catch(() => {});
  }
}

const readSchema = z.object({
  action: z.literal('read'),
  id: z.string().uuid().optional(),
});

export async function alertsApi(req: Request, db: Database, signedInOwner?: string) {
  const owner = await workspaceOwner(req, signedInOwner);
  if (!owner) return json({ error: 'Missing workspace key.' }, 401);
  if (req.method === 'GET') {
    const rows = await db.read<{
      id: string;
      kind: string;
      post_id: string | null;
      title: string;
      body: string;
      read_at: number | null;
      created: number;
    }>([
      'SELECT id,kind,post_id,title,body,read_at,created FROM alerts WHERE recipient_owner=? ORDER BY created DESC LIMIT 50',
      owner,
    ]);
    const items: AlertItem[] = rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      postId: r.post_id || '',
      title: r.title,
      body: r.body,
      readAt: r.read_at,
      created: r.created,
    }));
    const unread = items.filter((i) => i.readAt === null).length;
    return json({ unread, items });
  }
  if (req.method !== 'POST') return json({ error: 'Unsupported method.' }, 405);
  const parsed = readSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'Invalid alert action.' }, 400);
  const now = Date.now();
  if (parsed.data.id) {
    await db.write([
      [
        'UPDATE alerts SET read_at=? WHERE id=? AND recipient_owner=? AND read_at IS NULL',
        now,
        parsed.data.id,
        owner,
      ],
    ]);
  } else {
    await db.write([
      ['UPDATE alerts SET read_at=? WHERE recipient_owner=? AND read_at IS NULL', now, owner],
    ]);
  }
  return json({ ok: true });
}
