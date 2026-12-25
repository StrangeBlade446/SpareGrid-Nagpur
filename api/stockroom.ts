import { stockroom } from '../src/stockService.ts';
import { getDatabase, withBodyLimit } from './_db.ts';

const MAX_BYTES = 3_100_000;

async function handle(req: Request): Promise<Response> {
  try {
    return await withBodyLimit(req, MAX_BYTES, (bounded) =>
      stockroom(bounded, getDatabase(), process.env.SPAREGRID_VISION_MODEL),
    );
  } catch (err) {
    console.error('Stockroom request failed', err instanceof Error ? err.name : 'UnknownError');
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
