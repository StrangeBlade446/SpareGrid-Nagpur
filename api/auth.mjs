import { authApi } from '../src/accounts.ts';
import { checkRateLimit, getDatabase, withBodyLimit } from './_db.mjs';

const MAX_BYTES = 20_000;

async function handle(req) {
  try {
    const limited = checkRateLimit(req, 'auth', 20);
    if (limited) return limited;
    return await withBodyLimit(req, MAX_BYTES, (bounded) => authApi(bounded, getDatabase()));
  } catch (err) {
    console.error('Auth request failed', err instanceof Error ? err.name : 'UnknownError');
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
