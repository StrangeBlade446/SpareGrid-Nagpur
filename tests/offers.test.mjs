import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pilot, listing } from './fixtures.mjs';
import { activityTabs, inActivity, supplyMatches, orderReplies, readyAt } from '../src/model.ts';

const request = {
  ...listing().items[0],
  area: 'MIHAN',
  kind: 'request',
  mine: false,
  replies: [],
};
const stock = { ...request, mine: true, kind: 'stock', code: '6205 2rs' };
const quote = { readyMinutes: 45, totalInr: 1250 };
const reply = {
  action: 'reply',
  name: 'Supplier',
  contact: 'shop@example.org',
  message: 'All four',
  offer: quote,
};

test('supplier matches require an open owned lot covering the full request', () => {
  const wrong = [
    { mine: false },
    { demo: true },
    { closed: 42 },
    { accepted: 'reply' },
    { code: '6205-ZZ' },
    { quantity: 3 },
    { kind: 'request' },
  ].map((patch) => ({ ...stock, ...patch }));
  const far = { ...stock, area: 'Wadi' };
  assert.deepEqual(supplyMatches(request, [...wrong, far, stock]), [stock, far]);
});

test('unavailable, sample, own and answered requests are excluded from supplier matches', () => {
  for (const patch of [
    { mine: true },
    { demo: true },
    { closed: 42 },
    { accepted: 'r' },
    { replies: [reply] },
    { kind: 'stock' },
  ]) {
    assert.deepEqual(supplyMatches({ ...request, ...patch }, [stock]), []);
  }
});

test('activity shows owned listings and requests separately from outgoing replies', () => {
  const need = { ...request, mine: true, replies: [reply] };
  const sent = { ...request, closed: 1234, replies: [reply] };
  const posts = [request, stock, need, sent, { ...stock, demo: true }];
  assert.deepEqual(
    activityTabs.map((tab) => posts.filter((p) => inActivity(p, tab))),
    [[stock, need, sent], [stock], [need], [sent]],
  );
});

test('pickup uses the offer timestamp, unknowns rank last and free is a real price', () => {
  const earlier = { created: 1000, offer: { readyMinutes: 20 } };
  const later = { created: 901000, offer: { readyMinutes: 10, totalInr: 0 } };
  const legacy = { created: 5000000 };
  const feed = Object.freeze([legacy, later, earlier]);
  assert.equal(readyAt(earlier), 1201000);
  assert.deepEqual(orderReplies(feed, 'Earliest pickup'), [earlier, later, legacy]);
  assert.deepEqual(orderReplies(feed, 'Lowest total'), [later, legacy, earlier]);
  assert.deepEqual(orderReplies(feed, 'Newest'), feed);
});

test('only the requester and sender can see a quote and selection preserves it', async (t) => {
  const { plant, shop, depot, ask } = pilot(t);
  await ask(plant, listing());
  const [{ id: post }] = await ask(shop);
  await ask(shop, { ...reply, post });
  await ask(shop, { ...reply, post }, 409);
  assert.deepEqual((await ask(depot))[0].replies, []);
  const [own] = await ask(plant);
  assert.deepEqual(own.replies[0].offer, quote);
  await ask(plant, { action: 'accept', post, reply: own.replies[0].id });
  assert.deepEqual((await ask(shop))[0].replies[0].offer, quote);
  assert.deepEqual(await ask(depot), []);
});

test('invalid pickup delays and prices fail before a valid offer without a price', async (t) => {
  const { plant, shop, ask } = pilot(t);
  await ask(plant, listing());
  const [{ id: post }] = await ask(shop);
  for (const patch of [
    { readyMinutes: -1 },
    { readyMinutes: 10081 },
    { readyMinutes: 3.5 },
    { totalInr: -1 },
    { totalInr: 0.5 },
    { totalInr: 1000000000 },
  ]) {
    await ask(shop, { ...reply, post, offer: { ...quote, ...patch } }, 400);
  }
  await ask(shop, { ...reply, post, offer: { readyMinutes: 0 } });
  assert.deepEqual((await ask(plant))[0].replies[0].offer, { readyMinutes: 0 });
});

test('pickup requests on stock still use the existing plain reply format', async (t) => {
  const { plant, shop, ask } = pilot(t);
  await ask(plant, listing({ kind: 'stock' }));
  const [{ id: post }] = await ask(shop);
  await ask(shop, { ...reply, post }, 409);
  await ask(shop, { ...reply, post, offer: undefined });
  assert.equal((await ask(plant))[0].replies[0].offer, undefined);
});
