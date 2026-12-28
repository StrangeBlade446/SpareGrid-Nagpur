import { exchange } from '../src/service.ts';
import { sessionAccount } from '../src/accounts.ts';
import { checkRateLimit, getDatabase, withBodyLimit } from './_db.mjs';

const MAX_BYTES = 150_000;

async function handle(req) {
  try {
    const limited = checkRateLimit(
      req,
      req.method === 'POST' ? 'ex-w' : 'ex-r',
      req.method === 'POST' ? 30 : 120,
    );
    if (limited) return limited;
    return await withBodyLimit(req, MAX_BYTES, async (bounded) => {
      const db = getDatabase();
      const session = await sessionAccount(bounded, db);
      return exchange(
        bounded,
        db,
        session?.account.id,
        session ? { gstin: session.account.gstin, verified: session.account.verified } : undefined,
      );
    });
  } catch (err) {
    console.error('Exchange request failed', err instanceof Error ? err.name : 'UnknownError');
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
