import { workspaceOwner } from '../src/service.ts';
import { sessionAccount } from '../src/accounts.ts';
import { checkRateLimit, getDatabase, withBodyLimit } from './_db.mjs';

const MAX_BYTES = 1_200_000;
const uuidRx = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function handle(req) {
  try {
    const url = new URL(req.url);
    const segments = url.pathname.split('/').filter(Boolean);
    const postId = url.searchParams.get('postId') || segments[2] || '';
    if (!uuidRx.test(postId)) {
      return Response.json({ error: 'Invalid post ID.' }, { status: 400 });
    }
    const db = getDatabase();
    if (req.method === 'GET') {
      const rows = await db.read(['SELECT mime, data_b64 FROM post_media WHERE post_id=?', postId]);
      if (!rows.length) return new Response(null, { status: 404 });
      const bytes = Buffer.from(rows[0].data_b64, 'base64');
      return new Response(bytes, {
        status: 200,
        headers: { 'Content-Type': rows[0].mime, 'Cache-Control': 'public, max-age=3600' },
      });
    }
    if (req.method === 'POST') {
      const limited = checkRateLimit(req, 'media', 20);
      if (limited) return limited;
      return await withBodyLimit(req, MAX_BYTES, async (bounded) => {
        const session = await sessionAccount(bounded, db);
        const owner = await workspaceOwner(bounded, session?.account.id);
        if (!owner) return Response.json({ error: 'Missing workspace key.' }, { status: 401 });
        const payload = await bounded.json().catch(() => null);
        const mime = payload?.mime;
        const data = String(payload?.data || '');
        if (
          !['image/jpeg', 'image/png', 'image/webp'].includes(mime) ||
          !/^[A-Za-z0-9+/]+=*$/.test(data) ||
          data.length > 900000
        ) {
          return Response.json(
            { error: 'Use a JPG, PNG or WebP photo under 650 KB.' },
            { status: 400 },
          );
        }
        const ownPost = await db.read(['SELECT id FROM posts WHERE id=? AND owner=?', postId, owner]);
        if (!ownPost.length) {
          return Response.json({ error: 'Cannot attach photo to this listing.' }, { status: 403 });
        }
        await db.write([
          [
            `INSERT INTO post_media (post_id,owner,mime,data_b64,created) VALUES (?,?,?,?,?)
             ON CONFLICT(post_id) DO UPDATE SET mime=excluded.mime, data_b64=excluded.data_b64, created=excluded.created`,
            postId,
            owner,
            mime,
            data,
            Date.now(),
          ],
        ]);
        return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
      });
    }
    return new Response(null, { status: 405 });
  } catch (err) {
    console.error('Media request failed', err instanceof Error ? err.name : 'UnknownError');
    return Response.json({ error: 'Request failed.' }, { status: 500 });
  }
}

export {
  handle as GET,
  handle as POST,
  handle as PUT,
  handle as PATCH,
  handle as DELETE,
  handle as OPTIONS,
};
