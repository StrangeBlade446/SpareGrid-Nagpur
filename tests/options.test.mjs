import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pilot, listing } from './fixtures.mjs';
import { alternatives, repairLeads, maps } from '../src/options.ts';
const p = { ...listing().items[0], kind: 'request', mine: true, area: 'MIHAN', replies: [] };
const s = { ...p, kind: 'stock', mine: false, code: '6205-ZZ' };
const alternative = { part: 'BR-77', difference: 'Check mounting dimensions.' };
test('same family is a lead, exact full stock stays in existing matches', () => {
  assert.deepEqual(
    alternatives(p, [s, { ...s, code: p.code }]).map((x) => x.item),
    [s],
  );
});
test('exclude inaccessible, unrelated and wrong-category listings', () => {
  const feed = [
    { mine: true },
    { closed: 1 },
    { demo: true },
    { accepted: 'r' },
    { category: 'Gears' },
    { code: '6206-ZZ' },
  ].map((v) => ({ ...s, ...v }));
  assert.deepEqual(alternatives(p, feed), []);
  for (const patch of [{ mine: false }, { accepted: '1' }, { closed: 2 }, { demo: true }])
    assert.deepEqual(alternatives({ ...p, ...patch }, [s]), []);
});
test('full lots precede partial quantities and then sort by area', () => {
  const partial = { ...s, code: p.code, quantity: 2 };
  const far = { ...s, area: 'Wadi' };
  assert.deepEqual(
    alternatives(p, [partial, far, s]).map((x) => x.item),
    [s, far, partial],
  );
});
test('private proposal unlocks a different model with a matching code', () => {
  const stock = { ...s, code: 'BR77', name: 'Another name' };
  assert.equal(alternatives(p, [stock]).length, 0);
  assert.match(
    alternatives({ ...p, replies: [{ offer: { alternative } }] }, [stock])[0].reason,
    /proposal/,
  );
});
test('repair leads use area and service, map excludes private request information', () => {
  const q = { ...p, area: 'Nagpur Central', category: 'Electrical' };
  assert.equal(repairLeads(q)[0].area, q.area);
  assert.deepEqual(repairLeads({ ...q, category: 'Other' }), []);
  assert.match(
    decodeURIComponent(maps(q.area, 'industrial repair')),
    /industrial repair, Nagpur Central/,
  );
});
test('alternative quotes require differences, remain private and can be accepted', async (t) => {
  const { plant, shop, visitor, ask } = pilot(t);
  await ask(plant, listing());
  const [{ id: post }] = await ask(shop);
  const body = {
    action: 'reply',
    post,
    name: 'Supplier',
    message: 'Ready for collection',
    contact: 'shop@example.org',
  };
  await ask(shop, { ...body, offer: { readyMinutes: 15, alternative: { part: 'BR-77' } } }, 400);
  await ask(shop, { ...body, offer: { readyMinutes: 15, alternative } });
  const [reply] = (await ask(plant))[0].replies;
  assert.deepEqual(reply.offer.alternative, alternative);
  assert.deepEqual((await ask(visitor))[0].replies, []);
  await ask(plant, { action: 'accept', post, reply: reply.id });
  assert.equal((await ask(shop))[0].accepted, reply.id);
});
