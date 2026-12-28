import { test } from 'node:test';
import assert from 'node:assert/strict';
import { database } from '../database.mjs';
import { exchange, workspaceOwner } from '../src/service.ts';
import { stockroom } from '../src/stockService.ts';
import { authApi, sessionAccount } from '../src/accounts.ts';
import { alertsApi } from '../src/alerts.ts';
import { parseLines } from '../src/stockroom.ts';
import { skuFamily, specDiffWarnings, alternatives } from '../src/options.ts';
import { fuzzyMatch, samples } from '../src/model.ts';
import { listing } from './fixtures.mjs';

const mkLines = (...t) => t.map((text) => ({ text, confidence: 90 }));

test('OCR dimension text never spawns a phantom X15 part draft', () => {
  const drafts = parseLines(
    mkLines(
      'Deep Groove Bearing',
      'Part No: 6205-2RS',
      'QTY: 12 Rack A Shelf 2',
      '25 x 52 x 15 mm',
      '25 x 52 x15 mm',
      'Brass Ball Valve',
      'Part No: BV-25',
      'QTY: 4 Rack B Shelf 3',
      'Full bore 1 inch',
    ),
  );
  assert.deepEqual(
    drafts.map((d) => d.entry.code),
    ['6205-2RS', 'BV-25'],
  );
});

test('skuFamily extracts series across all Nagpur industrial SKU types', () => {
  assert.equal(skuFamily('6205-2RS'), '6205');
  assert.equal(skuFamily('6205-ZZ'), '6205');
  assert.notEqual(skuFamily('6205-2RS'), skuFamily('6206-ZZ'));
  assert.equal(skuFamily('LC1D09'), 'LC1D');
  assert.equal(skuFamily('LC1D18'), 'LC1D');
  assert.equal(skuFamily('4V210-08'), '4V210');
  assert.equal(skuFamily('4V210-06'), '4V210');
  assert.equal(skuFamily('IM-90L'), 'IM');
  assert.equal(skuFamily('BV-25'), 'BV');
  assert.equal(skuFamily('PR12-4DN'), 'PR12');
  assert.equal(skuFamily('M2-Z30'), 'M2');
  assert.equal(skuFamily('SC 40×100'), 'SC40');
});

test('alternatives matches LC1D contactors and flags critical spec mismatches', () => {
  const req = {
    id: 'r1',
    kind: 'request',
    mine: true,
    category: 'Electrical',
    name: 'Magnetic Contactor',
    code: 'LC1D18',
    quantity: 2,
    area: 'Hingna MIDC',
    details: '18 A rating · 24V DC coil',
    replies: [],
    created: 1,
    company: 'Plant',
    condition: 'New',
    urgency: 'Today',
  };
  const stock = {
    ...req,
    id: 's1',
    kind: 'stock',
    mine: false,
    code: 'LC1D09',
    details: '9 A rating · 220V AC coil',
  };
  const hits = alternatives(req, [stock]);
  assert.equal(hits.length, 1);
  assert.match(hits[0].reason, /LC1D/);
  assert.ok(hits[0].warnings.some((w) => /Voltage differs/.test(w)));
  assert.ok(hits[0].warnings.some((w) => /Current rating differs/.test(w)));
  assert.ok(
    specDiffWarnings(
      { name: 'Bearing', code: '6205-2RS', details: 'rubber seal' },
      { name: 'Bearing', code: '6205-ZZ', details: 'metal shield' },
    ).some((w) => /Seal differs/.test(w)),
  );
});

test('fuzzyMatch handles 1-char industrial typos without breaking unrelated parts', () => {
  assert.ok(fuzzyMatch(samples[0], 'bering'));
  assert.ok(fuzzyMatch(samples[1], 'proxmity'));
  assert.equal(fuzzyMatch(samples[0], 'hydraulic'), false);
});

test('workspaceOwner rejects non-UUID hyphen padding', async () => {
  const bad = new Request('http://localhost/api/exchange', {
    headers: { 'X-Workspace-Key': '-'.repeat(36) },
  });
  assert.equal(await workspaceOwner(bad), null);
});

test('partial reservation decrements stock, syncs stockroom, and keeps balance live', async (t) => {
  const db = database(':memory:');
  t.after(() => db.close());
  const shop = crypto.randomUUID();
  const buyer = crypto.randomUUID();
  const visitor = crypto.randomUUID();

  // Add stockroom item
  await stockroom(
    new Request('http://localhost/api/stockroom', {
      method: 'POST',
      headers: { 'X-Workspace-Key': shop },
      body: JSON.stringify({
        action: 'add',
        confirmed: true,
        entry: {
          name: 'Deep groove bearing',
          code: '6205-2RS',
          category: 'Bearings',
          quantity: 12,
          location: 'Rack A / Shelf 2',
          details: 'Double seal',
          source: 'Manual',
        },
      }),
    }),
    db,
  );
  const srId = (
    await (
      await stockroom(
        new Request('http://localhost/api/stockroom', { headers: { 'X-Workspace-Key': shop } }),
        db,
      )
    ).json()
  ).rows[0].id;

  const pubRaw = await exchange(
    new Request('http://localhost/api/exchange', {
      method: 'POST',
      headers: { 'X-Workspace-Key': shop },
      body: JSON.stringify({
        ...listing({ kind: 'stock', stockroomId: srId }),
        items: [{ ...listing().items[0], quantity: 12 }],
      }),
    }),
    db,
  );
  const postId = pubRaw.headers.get('X-Post-Id');
  assert.ok(postId);

  await exchange(
    new Request('http://localhost/api/exchange', {
      method: 'POST',
      headers: { 'X-Workspace-Key': buyer },
      body: JSON.stringify({
        action: 'reply',
        post: postId,
        name: 'Buyer Plant',
        contact: 'buyer@example.org',
        message: 'Need 2 units urgently',
      }),
    }),
    db,
  );
  const replyId = (
    await (
      await exchange(
        new Request('http://localhost/api/exchange', { headers: { 'X-Workspace-Key': shop } }),
        db,
      )
    ).json()
  )[0].replies[0].id;

  // Partial accept of 2 units out of 12
  const acc = await exchange(
    new Request('http://localhost/api/exchange', {
      method: 'POST',
      headers: { 'X-Workspace-Key': shop },
      body: JSON.stringify({ action: 'accept', post: postId, reply: replyId, quantity: 2 }),
    }),
    db,
  );
  assert.equal(acc.status, 200);

  const [buyerView] = await (
    await exchange(
      new Request('http://localhost/api/exchange', { headers: { 'X-Workspace-Key': buyer } }),
      db,
    )
  ).json();
  assert.equal(buyerView.quantity, 10);
  assert.equal(buyerView.originalQty, 12);
  assert.equal(buyerView.contact, 'plant@example.org');
  assert.equal(buyerView.reservations[0].quantity, 2);

  const [visitorView] = await (
    await exchange(
      new Request('http://localhost/api/exchange', { headers: { 'X-Workspace-Key': visitor } }),
      db,
    )
  ).json();
  assert.equal(visitorView.quantity, 10);
  assert.equal(visitorView.contact, undefined);
  assert.equal(visitorView.accepted, null);

  // Linked stockroom qty also decremented to 10
  const srAfter = (
    await (
      await stockroom(
        new Request('http://localhost/api/stockroom', { headers: { 'X-Workspace-Key': shop } }),
        db,
      )
    ).json()
  ).rows[0];
  assert.equal(srAfter.quantity, 10);
});

test('edit-post, reopen, edit-reply, withdraw-reply, ETag 304, and envelope search work', async (t) => {
  const db = database(':memory:');
  t.after(() => db.close());
  const owner = crypto.randomUUID();
  const shop = crypto.randomUUID();

  const pubRes = await exchange(
    new Request('http://localhost/api/exchange', {
      method: 'POST',
      headers: { 'X-Workspace-Key': owner },
      body: JSON.stringify(listing()),
    }),
    db,
  );
  const postId = pubRes.headers.get('X-Post-Id');
  assert.ok(postId);

  await exchange(
    new Request('http://localhost/api/exchange', {
      method: 'POST',
      headers: { 'X-Workspace-Key': owner },
      body: JSON.stringify({
        action: 'edit-post',
        post: postId,
        name: 'Updated bearing',
        code: '6205-2RS',
        category: 'Bearings',
        details: 'Updated spec',
        quantity: 6,
        condition: 'New',
        urgency: 'Within 1 hour',
      }),
    }),
    db,
  );

  // Close & reopen
  await exchange(
    new Request('http://localhost/api/exchange', {
      method: 'POST',
      headers: { 'X-Workspace-Key': owner },
      body: JSON.stringify({ action: 'close', post: postId }),
    }),
    db,
  );
  await exchange(
    new Request('http://localhost/api/exchange', {
      method: 'POST',
      headers: { 'X-Workspace-Key': owner },
      body: JSON.stringify({ action: 'reopen', post: postId }),
    }),
    db,
  );

  // ETag 304 check
  const first = await exchange(
    new Request('http://localhost/api/exchange', { headers: { 'X-Workspace-Key': owner } }),
    db,
  );
  const etag = first.headers.get('ETag');
  assert.ok(etag);
  const second = await exchange(
    new Request('http://localhost/api/exchange', {
      headers: { 'X-Workspace-Key': owner, 'If-None-Match': etag },
    }),
    db,
  );
  assert.equal(second.status, 304);

  // Envelope pagination + server search
  const envRes = await (
    await exchange(
      new Request('http://localhost/api/exchange?envelope=1&q=Updated&limit=10', {
        headers: { 'X-Workspace-Key': shop },
      }),
      db,
    )
  ).json();
  assert.equal(envRes.total, 1);
  assert.equal(envRes.items[0].quantity, 6);

  // Reply, edit-reply, withdraw-reply
  await exchange(
    new Request('http://localhost/api/exchange', {
      method: 'POST',
      headers: { 'X-Workspace-Key': shop },
      body: JSON.stringify({
        action: 'reply',
        post: postId,
        name: 'Shop',
        contact: 's@example.org',
        message: 'Initial offer',
        offer: { readyMinutes: 30, totalInr: 1000 },
      }),
    }),
    db,
  );
  const replyId = (
    await (
      await exchange(
        new Request('http://localhost/api/exchange', { headers: { 'X-Workspace-Key': shop } }),
        db,
      )
    ).json()
  )[0].replies[0].id;

  await exchange(
    new Request('http://localhost/api/exchange', {
      method: 'POST',
      headers: { 'X-Workspace-Key': shop },
      body: JSON.stringify({
        action: 'edit-reply',
        post: postId,
        reply: replyId,
        name: 'Shop',
        contact: 's@example.org',
        message: 'Revised lower price',
        offer: { readyMinutes: 15, totalInr: 850 },
      }),
    }),
    db,
  );
  const ownerAlerts = await (
    await alertsApi(
      new Request('http://localhost/api/alerts', { headers: { 'X-Workspace-Key': owner } }),
      db,
    )
  ).json();
  assert.ok(ownerAlerts.unread >= 1);

  await exchange(
    new Request('http://localhost/api/exchange', {
      method: 'POST',
      headers: { 'X-Workspace-Key': shop },
      body: JSON.stringify({ action: 'withdraw-reply', post: postId, reply: replyId }),
    }),
    db,
  );
  const after = await (
    await exchange(
      new Request('http://localhost/api/exchange', { headers: { 'X-Workspace-Key': owner } }),
      db,
    )
  ).json();
  assert.equal(after[0].replies.length, 0);
});

test('accounts register, login, claim guest posts/stockroom across devices', async (t) => {
  const db = database(':memory:');
  t.after(() => db.close());
  const guest = crypto.randomUUID();
  const secondBrowser = crypto.randomUUID();

  // Guest creates a listing & stockroom item
  await exchange(
    new Request('http://localhost/api/exchange', {
      method: 'POST',
      headers: { 'X-Workspace-Key': guest },
      body: JSON.stringify(listing({ kind: 'stock' })),
    }),
    db,
  );
  await stockroom(
    new Request('http://localhost/api/stockroom', {
      method: 'POST',
      headers: { 'X-Workspace-Key': guest },
      body: JSON.stringify({
        action: 'add',
        confirmed: true,
        entry: {
          name: 'V-Belt',
          code: 'AX-42',
          category: 'Belts',
          quantity: 5,
          location: 'Rack C',
          details: '',
          source: 'Manual',
        },
      }),
    }),
    db,
  );

  // Register account
  const regRes = await authApi(
    new Request('http://localhost/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Workspace-Key': guest },
      body: JSON.stringify({
        action: 'register',
        email: 'stores@nagpurplant.in',
        password: 'StrongPassword123',
        company: 'Nagpur Plant',
        area: 'Hingna MIDC',
        gstin: '27ABCDE1234F1Z5',
      }),
    }),
    db,
  );
  assert.equal(regRes.status, 200);
  const cookie = regRes.headers.get('Set-Cookie').split(';')[0];

  // Wrong password rejected
  const bad = await authApi(
    new Request('http://localhost/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'login',
        email: 'stores@nagpurplant.in',
        password: 'wrong',
      }),
    }),
    db,
  );
  assert.equal(bad.status, 401);

  // Claim guest records into account
  const claim = await (
    await authApi(
      new Request('http://localhost/api/auth', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          'X-Workspace-Key': guest,
        },
        body: JSON.stringify({ action: 'claim-guest' }),
      }),
      db,
    )
  ).json();
  assert.ok(claim.moved >= 2);

  // Verify access from a brand-new browser key using account session cookie
  const info = await sessionAccount(
    new Request('http://localhost/api/auth', { headers: { Cookie: cookie } }),
    db,
  );
  assert.equal(info.account.company, 'Nagpur Plant');
  assert.equal(info.account.verified, true);
  const [feedItem] = await (
    await exchange(
      new Request('http://localhost/api/exchange', { headers: { 'X-Workspace-Key': secondBrowser } }),
      db,
      info.account.id,
    )
  ).json();
  assert.equal(feedItem.mine, true);
  const srData = await (
    await stockroom(
      new Request('http://localhost/api/stockroom', { headers: { 'X-Workspace-Key': secondBrowser } }),
      db,
      '',
      info.account.id,
    )
  ).json();
  assert.equal(srData.rows.length, 1);
  assert.equal(srData.rows[0].code, 'AX-42');
});
