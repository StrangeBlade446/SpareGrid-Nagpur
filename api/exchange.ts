import { exchange } from '../src/service.ts';
import { getDatabase, withBodyLimit } from './_db.ts';

const MAX_BYTES = 150_000;

async function handle(req: Request): Promise<Response> {
  try {
    return await withBodyLimit(req, MAX_BYTES, (bounded) => exchange(bounded, getDatabase()));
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
