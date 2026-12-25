import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { database } from '../database.mjs';
import { exchange } from '../src/service.ts';
import { stockroom } from '../src/stockService.ts';
import { parseLines, recall, identity, contains, toCsv } from '../src/stockroom.ts';
const part = {
  name: 'Drive bearing',
  code: '6205-2RS',
  category: 'Bearings',
  quantity: 4,
  location: 'Rack A / Shelf 2',
  source: 'Label',
  details: 'Machine 3',
};
const lines = (...texts) => texts.map((text) => ({ text, confidence: 87 }));
function request(key, body) {
  return new Request('http://localhost/api/stockroom', {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Workspace-Key': key },
    body: JSON.stringify(body),
  });
}
function fixture(t) {
  const db = database(':memory:');
  t.after(() => db.close());
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  const ask = async (key, body, status = 200, model = '') => {
    const res = await stockroom(request(key, body), db, model);
    assert.equal(res.status, status);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    return res.json();
  };
  return { a, b, ask, db };
}
const add = (entry = part) => ({ action: 'add', entry, confirmed: true });
test('split bearing suffix, location and explicit quantity', () => {
  const [d] = parseLines(lines('Part No: 6205 2RS', 'Qty 12', 'Rack A Shelf 2', '25 x 52 x 15 mm'));
  assert.deepEqual(
    [d.entry.code, d.entry.quantity, d.entry.category, d.entry.location],
    ['6205-2RS', 12, 'Bearings', 'Rack A / Shelf 2'],
  );
  assert.match(d.entry.details, /52/);
});
test('two stacked labels keep distinct evidence and counts', () => {
  const d = parseLines(
    lines(
      'Roller chain',
      'P/N: RK-904',
      '9 PCS',
      'Rack C',
      'Ball Valve',
      'SKU: BV-25',
      'QTY: 4',
      'Bin 5',
    ),
  );
  assert.equal(d.length, 2);
  assert.deepEqual(
    d.map((r) => [r.entry.code, r.entry.quantity, r.entry.location]),
    [
      ['RK-904', 9, 'Rack C'],
      ['BV-25', 4, 'Bin 5'],
    ],
  );
  assert.equal(d[1].lines[0].text, 'Ball Valve');
});
test('no implicit count or invented bin for a bare part number', () => {
  const [d] = parseLines(lines('6205-2RS', '25 x 52 x 15 mm'));
  assert.equal(d.entry.quantity, 0);
  assert.equal(d.entry.location, '');
  assert.equal(parseLines([])[0].entry.name, '');
});
test('repeat scans reuse agreed identities without copying location or count', () => {
  const [d] = parseLines(lines('6205-2RS'));
  const learned = recall(d, [part]);
  assert.equal(learned.entry.name, part.name);
  assert.equal(learned.entry.quantity, 0);
  assert.equal(learned.entry.location, '');
  assert.match(recall(d, [part, { ...part, name: 'Different part' }]).reason, /Conflicting/);
  assert.equal(recall(d, [{ ...part, source: 'Sample' }]), d);
});
test('search and duplicate detection preserve distinct bins and suffixes', () => {
  assert.ok(contains(part, 'machine 3 rack'));
  assert.ok(contains(part, '6205 2rs'));
  assert.equal(identity(part), identity({ ...part, code: '6205 2rs', location: 'rack a shelf 2' }));
  assert.notEqual(identity(part), identity({ ...part, location: 'Rack B' }));
  assert.notEqual(identity(part), identity({ ...part, code: '6205-ZZ' }));
});
test('export escapes embedded quotes, commas and spreadsheet expressions', () => {
  const csv = toCsv([{ ...part, details: '=x,"y"', verified: 0 }]);
  assert.ok(csv.includes('"\'=x,""y"""'));
  assert.match(csv, /1970-01-01/);
});
test('a private record cannot enter the exchange feed or another workspace', async (t) => {
  const { a, b, ask, db } = fixture(t);
  await ask('', undefined, 401);
  await ask(a, add());
  assert.equal((await ask(a)).rows.length, 1);
  assert.deepEqual((await ask(b)).rows, []);
  assert.deepEqual(await (await exchange(request(a), db)).json(), []);
  await ask(b, add());
});
test('confirmation and field validation are enforced on the server', async (t) => {
  const { a, ask } = fixture(t);
  await ask(a, { ...add(), confirmed: false }, 400);
  for (const diff of [
    { quantity: 0 },
    { quantity: 1.2 },
    { quantity: 100000 },
    { location: '--' },
    { name: ' ' },
    { category: 'none' },
  ]) {
    await ask(a, add({ ...part, ...diff }), 400);
  }
  assert.deepEqual((await ask(a)).rows, []);
});
test('duplicate bins conflict while practice records and other bins stay independent', async (t) => {
  const { a, ask } = fixture(t);
  await ask(a, add());
  await ask(a, add({ ...part, code: '6205 2rs' }), 409);
  await ask(a, add({ ...part, source: 'Sample' }));
  await ask(a, add({ ...part, location: 'Rack B' }));
  assert.equal((await ask(a)).rows.length, 3);
});
test('only the owner can change a current revision or remove it', async (t) => {
  const { a, b, ask } = fixture(t);
  await ask(a, add());
  const [{ id, revision }] = (await ask(a)).rows;
  const patch = { ...add({ ...part, quantity: 6 }), action: 'edit', id, revision };
  await ask(b, patch, 409);
  await ask(a, patch);
  await ask(a, patch, 409);
  const remove = { action: 'remove', id, revision: 2 };
  await ask(b, remove, 409);
  await ask(a, { ...remove, revision: 1 }, 409);
  assert.equal((await ask(a)).rows[0].quantity, 6);
  await ask(a, remove);
  assert.deepEqual((await ask(a)).rows, []);
});
test('optional vision is off by default and validates responses without saving', async (t) => {
  const { a, ask } = fixture(t);
  const inspect = { action: 'inspect', image: '/9j/AA==' };
  await ask(a, inspect, 403);
  const fake = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:11434/api/chat');
    const data = JSON.parse(init.body);
    assert.equal(data.model, 'local-vision');
    assert.equal(data.messages[0].images[0], inspect.image);
    return Response.json({ message: { content: JSON.stringify({ items: [part] }) } });
  });
  const response = await ask(a, inspect, 200, 'local-vision');
  assert.equal(response.items[0].quantity, 4);
  fake.mock.mockImplementation(async () =>
    Response.json({ message: { content: '{"items":[{}]}' } }),
  );
  await ask(a, inspect, 503, 'local-vision');
  assert.deepEqual((await ask(a)).rows, []);
});
test('opening an existing release database preserves exchange rows and private rows survive restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sg-test-'));
  const path = join(dir, 'test.sqlite');
  try {
    const prior = new DatabaseSync(path);
    prior.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
    prior.exec(
      "PRAGMA user_version=1; INSERT INTO posts(id,owner,kind,body,contact,created) VALUES ('old','owner','stock','{}','test@example.org',1)",
    );
    prior.close();
    const key = crypto.randomUUID();
    let db = database(path);
    try {
      assert.equal((await stockroom(request(key, add()), db)).status, 200);
    } finally {
      db.close();
    }
    db = database(path);
    try {
      assert.deepEqual(
        (await db.read(['SELECT id FROM posts'])).map((p) => p.id),
        ['old'],
      );
      assert.equal((await (await stockroom(request(key), db)).json()).rows[0].code, part.code);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
