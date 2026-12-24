// Checks for the Power Plates Matchmaker. Run with: npm test
// Everyone here is made up, and Follow Up Boss is a stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getStore } from '@netlify/blobs';
import { BlobsServer } from '@netlify/blobs/server';
import { categorize, cleanPhone, countyFor, mergeContacts } from '../netlify/lib/match-data.mjs';
import { configuredUsers, followUpBoss, handle } from '../netlify/lib/match-api.mjs';

const ENV = {
  MATCH_PASSCODE_DERRICK: 'test lantern orchard',
  MATCH_PASSCODE_BROOKE: 'test harbor pencil',
  FOLLOWUPBOSS_API_KEY: 'test-key',
};

function memoryStore() {
  const map = new Map();
  let version = 0;
  return {
    map,
    async get(key) { return map.has(key) ? JSON.parse(map.get(key).text) : null; },
    async getMetadata(key) { return map.has(key) ? { etag: map.get(key).etag, metadata: {} } : null; },
    async getWithMetadata(key) {
      const e = map.get(key);
      return e ? { data: JSON.parse(e.text), etag: e.etag, metadata: {} } : null;
    },
    async setJSON(key, value, { onlyIfNew, onlyIfMatch } = {}) {
      const e = map.get(key);
      if (onlyIfNew && e) return { modified: false };
      if (onlyIfMatch && e?.etag !== onlyIfMatch) return { modified: false };
      version += 1;
      map.set(key, { text: JSON.stringify(value), etag: `"v${version}"` });
      return { modified: true, etag: `"v${version}"` };
    },
  };
}

function fakeFub(contacts = []) {
  const notes = [];
  const calls = [];
  const fetch = async (address, options) => {
    const url = new URL(address);
    calls.push(`${options.method} ${url.pathname}${url.search}`);
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (url.pathname === '/v1/notes') { notes.push(JSON.parse(options.body)); return json({ id: notes.length }, 201); }
    if (url.searchParams.has('tags')) {
      const offset = Number(url.searchParams.get('offset'));
      return json({ _metadata: { total: contacts.length }, people: contacts.slice(offset, offset + 100) });
    }
    const email = url.searchParams.get('email');
    const phone = url.searchParams.get('phone');
    return json({
      people: contacts.filter((c) => (email && c.emails?.some((e) => e.value === email))
        || (phone && c.phones?.some((p) => p.value.replace(/\D/g, '') === phone))),
    });
  };
  return { fetch, notes, calls };
}

function world(env = ENV, contacts = []) {
  const fub = fakeFub(contacts);
  let time = Date.parse('2026-12-24T17:00:00Z');
  const ctx = { store: memoryStore(), env: { ...env }, fetch: fub.fetch, now: () => time, ip: '203.0.113.7' };
  return { ctx, fub, later: (days) => { time += days * 86400000; } };
}

async function call(ctx, action, { body, cookie, method, origin = 'https://example.test', type = 'application/json' } = {}) {
  const headers = { origin };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = type;
  const request = new Request(`https://example.test/api/match/${action}`, {
    method: method || (body !== undefined ? 'POST' : 'GET'), headers, body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const res = await handle(request, ctx);
  return { status: res.status, body: await res.json(), cookie: (res.headers.get('set-cookie') || '').split(';')[0], setCookie: res.headers.get('set-cookie') || '' };
}

async function signIn(ctx, code = ENV.MATCH_PASSCODE_DERRICK) {
  const res = await call(ctx, 'login', { body: { passcode: code } });
  assert.equal(res.status, 200);
  return res.cookie;
}

const add = async (ctx, cookie, fields) => (await call(ctx, 'person', { cookie, body: fields })).body.person;

test('lines of work are recognised', () => {
  const of = (person) => categorize(person);
  assert.deepEqual(of({ trade: 'Interior Design' }), ['interior']);
  assert.deepEqual(of({ trade: 'Realtor' }), ['realtor']);
  assert.deepEqual(of({ trade: 'Real Estate Agent' }), ['realtor']);
  assert.deepEqual(of({ trade: 'Real Estate Attorney' }), ['attorney']);
  assert.deepEqual(of({ trade: 'Loan Officer' }), ['lender']);
  assert.deepEqual(of({ trade: 'Graphic Designer' }), ['design']);
  assert.deepEqual(of({ trade: '', company: 'Suncoast Roofing' }), ['roofer']);
  assert.deepEqual(of({ trade: '', company: '', industry: 'Insurance' }), ['insurance']);
  assert.deepEqual(of({ trade: 'Painter', company: 'Coastal Title' }), ['painter']);
  assert.deepEqual(of({ trade: 'Care coordinator' }), []);
});

test('counties and phone numbers', () => {
  assert.equal(countyFor('St. Petersburg', ''), 'Pinellas');
  assert.equal(countyFor('Palm Harbor, FL', ''), 'Pinellas');
  assert.equal(countyFor('', '33602'), 'Hillsborough');
  assert.equal(countyFor('New Port Richey', ''), 'Pasco');
  assert.equal(countyFor('Sarasota', ''), 'Other');
  assert.equal(countyFor('Somewhere', ''), '');
  assert.equal(cleanPhone('+1 (727) 555-0142'), '7275550142');
  assert.equal(cleanPhone('727.555.0142'), '7275550142');
  assert.equal(cleanPhone('ext 12'), 'ext 12');
});

test('merging never overwrites, keeps couples apart, and leaves removed people removed', () => {
  const people = [
    { id: 'a', first: 'Nina', last: 'Carver', phone: '7275550142', email: 'nina@example.com', company: 'Carver Interiors', trade: '', county: '', fubId: null },
    { id: 'b', first: 'Sam', last: 'Lee', phone: '7275550111', email: 'family@example.com', fubId: null, hidden: true },
  ];
  let n = 0;
  const options = { makeId: () => `new${n += 1}`, source: 'fub', at: '2026-12-24' };
  const result = mergeContacts(people, [
    { fubId: 1, first: 'Nina', last: 'Carver', email: 'nina@example.com', company: 'Other Name', city: 'Dunedin' },
    { fubId: 2, first: 'Pat', last: 'Lee', email: 'family@example.com', phone: '7275550111' },
    { fubId: 3, first: 'Sam', last: 'Lee', email: 'family@example.com' },
    { first: '', last: '' },
  ], options);
  assert.deepEqual(result, { added: 1, updated: 2 });
  assert.equal(people[0].company, 'Carver Interiors');
  assert.equal(people[0].county, 'Pinellas');
  assert.equal(people[0].fubId, 1);
  assert.equal(people[1].hidden, true);
  assert.equal(people[1].fubId, 3);
  assert.equal(people[2].first, 'Pat');
});

test('it stays shut until a long enough passcode is saved', async () => {
  const { ctx } = world({ MATCH_PASSCODE_DERRICK: 'short' });
  assert.deepEqual((await call(ctx, 'status')).body, { ready: false, list: 'empty', user: null });
  const down = { ...ctx, store: { getMetadata: async () => { throw new Error('storage down'); } } };
  assert.equal((await call(down, 'status')).body.list, 'unreachable');
  assert.equal((await call(ctx, 'login', { body: { passcode: 'short' } })).status, 503);
  assert.equal((await call(ctx, 'data')).status, 401);
  assert.equal(configuredUsers({ MATCH_PASSCODE_DERRICK: 'same words here', MATCH_PASSCODE_BROOKE: 'Same Words Here' }).length, 1);
});

test('sign-in, sign-out, and changing a passcode', async () => {
  const { ctx, later } = world();
  assert.equal((await call(ctx, 'data')).status, 401);
  assert.equal((await call(ctx, 'data', { cookie: 'pm_session=eyJ1IjoiZGVycmljayJ9.nope' })).status, 401);
  assert.equal((await call(ctx, 'login', { body: { passcode: 'wrong passcode here' } })).status, 401);

  const res = await call(ctx, 'login', { body: { passcode: '  Test  Lantern Orchard ' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.name, 'Derrick');
  assert.match(res.setCookie, /HttpOnly; Secure; SameSite=Strict/);
  assert.equal((await call(ctx, 'data', { cookie: res.cookie })).status, 200);
  const other = await signIn(ctx, ENV.MATCH_PASSCODE_BROOKE);
  assert.equal((await call(ctx, 'status', { cookie: other })).body.user.name, 'Brooke');
  assert.match((await call(ctx, 'logout', { body: {} })).setCookie, /Max-Age=0/);

  ctx.env.MATCH_PASSCODE_DERRICK = 'a brand new passcode';
  assert.equal((await call(ctx, 'data', { cookie: res.cookie })).status, 401);
  assert.equal((await call(ctx, 'data', { cookie: other })).status, 200);
  later(61);
  assert.equal((await call(ctx, 'data', { cookie: other })).status, 401);
});

test('guessing is slowed down', async () => {
  const { ctx, later } = world();
  for (let i = 0; i < 8; i += 1) assert.equal((await call(ctx, 'login', { body: { passcode: `guess number ${i}` } })).status, 401);
  assert.equal((await call(ctx, 'login', { body: { passcode: ENV.MATCH_PASSCODE_DERRICK } })).status, 429);
  later(1 / 48);
  assert.equal((await call(ctx, 'login', { body: { passcode: ENV.MATCH_PASSCODE_DERRICK } })).status, 200);
});

test('only the matchmaker page can make changes', async () => {
  const { ctx } = world();
  const cookie = await signIn(ctx);
  const body = { first: 'Nina' };
  assert.equal((await call(ctx, 'person', { cookie, body, origin: 'https://elsewhere.test' })).status, 403);
  assert.equal((await call(ctx, 'person', { cookie, body, type: 'text/plain' })).status, 415);
  assert.equal((await call(ctx, 'person', { cookie })).status, 405);
  assert.equal((await call(ctx, 'person', { body })).status, 401);
  assert.equal((await call(ctx, 'constructor', { cookie })).status, 404);
});

test('people can be added, edited and removed', async () => {
  const { ctx } = world();
  const cookie = await signIn(ctx);
  assert.equal((await call(ctx, 'person', { cookie, body: { company: 'No Name Co' } })).status, 400);
  const nina = await add(ctx, cookie, { first: 'Nina', last: 'Carver', phone: '(727) 555-0142', trade: 'Interior designer', city: 'Dunedin', county: 'Nowhere' });
  assert.equal(nina.phone, '7275550142');
  assert.equal(nina.county, 'Pinellas');
  assert.deepEqual(nina.cats, ['interior']);
  const edited = await add(ctx, cookie, { id: nina.id, county: 'Pasco' });
  assert.equal(edited.county, 'Pasco');
  assert.equal(edited.first, 'Nina');
  assert.equal((await call(ctx, 'person', { cookie, body: { id: nina.id, first: '', last: '' } })).status, 400);
  assert.equal((await call(ctx, 'remove', { cookie, body: { id: nina.id } })).status, 200);
  assert.equal((await call(ctx, 'data', { cookie })).body.people[0].hidden, true);
});

const contact = (id, first, last, email, extra = {}) => ({ id, firstName: first, lastName: last, emails: [{ value: email, isPrimary: true }], tags: ['Power Plates'], ...extra });

test('what they want is noted once', async () => {
  const { ctx, fub } = world(ENV, [contact(11, 'Nina', 'Carver', 'nina@example.com')]);
  const cookie = await signIn(ctx);
  const nina = await add(ctx, cookie, { first: 'Nina', last: 'Carver', email: 'nina@example.com' });
  const body = { id: nina.id, wants: ['builder', 'lender', 'made-up'], note: 'Mostly new homes', toFub: true };
  const first = await call(ctx, 'wants', { cookie, body });
  assert.equal(first.body.note, 'added');
  assert.deepEqual(first.body.person.wants, ['builder', 'lender']);
  assert.equal((await call(ctx, 'wants', { cookie, body })).body.note, 'skipped');
  assert.equal(fub.notes.length, 1);
  assert.equal(fub.notes[0].personId, 11);
  assert.match(fub.notes[0].body, /Looking to meet: home builder, lender\.\nAlso said: Mostly new homes\nAsked by Derrick on December 24, 2026\./);
  assert.equal((await call(ctx, 'data', { cookie })).body.people[0].fubId, 11);
});

test('an introduction notes both people, once', async () => {
  const { ctx, fub, later } = world(ENV, [contact(11, 'Nina', 'Carver', 'nina@example.com'), contact(22, 'Jordan', 'Ellis', 'jordan@example.com')]);
  const cookie = await signIn(ctx);
  const nina = await add(ctx, cookie, { first: 'Nina', last: 'Carver', email: 'nina@example.com', trade: 'Interior designer', company: 'Carver Interiors' });
  const jordan = await add(ctx, cookie, { first: 'Jordan', last: 'Ellis', email: 'jordan@example.com', trade: 'Real estate agent' });

  assert.equal((await call(ctx, 'intro', { cookie, body: { a: jordan.id, b: nina.id } })).status, 400);
  assert.equal((await call(ctx, 'intro', { cookie, body: { a: nina.id, b: nina.id, saidYes: true } })).status, 400);
  const res = await call(ctx, 'intro', { cookie, body: { a: jordan.id, b: nina.id, saidYes: true } });
  assert.deepEqual(res.body.intro.notes, ['added', 'added']);
  assert.deepEqual(fub.notes.map((n) => n.personId), [22, 11]);
  assert.match(fub.notes[0].body, /Introduced to Nina Carver \(Interior designer, Carver Interiors\) by group text on December 24, 2026\. Introduction made by Derrick\./);

  const again = await call(ctx, 'intro', { cookie, body: { a: nina.id, b: jordan.id, saidYes: true } });
  assert.equal(again.body.already, true);
  assert.equal(fub.notes.length, 2);

  later(15);
  const notYet = await call(ctx, 'outcome', { cookie, body: { id: res.body.intro.id, met: false } });
  assert.equal(notYet.body.intro.outcome, 'open');
  assert.equal(notYet.body.intro.remindAt.slice(0, 10), '2027-01-22');
  assert.equal(fub.notes.length, 2);
  const met = await call(ctx, 'outcome', { cookie, body: { id: res.body.intro.id, met: true } });
  assert.equal(met.body.intro.outcome, 'met');
  assert.deepEqual(met.body.notes, ['added', 'added']);
  await call(ctx, 'outcome', { cookie, body: { id: res.body.intro.id, met: true } });
  assert.equal(fub.notes.length, 4);
});

test('a note that cannot be added is reported and can be tried again', async () => {
  const { ctx, fub } = world({ ...ENV, FOLLOWUPBOSS_API_KEY: '' }, [contact(11, 'Nina', 'Carver', 'nina@example.com')]);
  const cookie = await signIn(ctx);
  const nina = await add(ctx, cookie, { first: 'Nina', last: 'Carver', email: 'nina@example.com' });
  const zed = await add(ctx, cookie, { first: 'Zed', last: 'Nobody', email: 'zed@example.com' });
  const res = await call(ctx, 'intro', { cookie, body: { a: zed.id, b: nina.id, saidYes: true } });
  assert.deepEqual(res.body.intro.notes, ['off', 'off']);
  assert.equal((await call(ctx, 'data', { cookie })).body.fub, false);

  ctx.env.FOLLOWUPBOSS_API_KEY = 'test-key';
  const retried = await call(ctx, 'renote', { cookie, body: { id: res.body.intro.id } });
  assert.deepEqual(retried.body.intro.notes, ['missing', 'added']);
  assert.equal(fub.notes.length, 1);

  ctx.fetch = async () => new Response('{}', { status: 500 });
  const failed = await call(ctx, 'renote', { cookie, body: { id: res.body.intro.id } });
  assert.deepEqual(failed.body.intro.notes, ['failed', 'added']);
});

test('the update brings in only tagged people, page by page, without doubles', async () => {
  const contacts = Array.from({ length: 130 }, (_, i) => contact(1000 + i, `Person${i}`, 'Test', `p${i}@example.com`, {
    addresses: [{ city: 'Largo' }], customProfession: 'Lender', customCompanyName: 'Test Lending',
  }));
  contacts.push(contact(2000, 'Client', 'Only', 'client@example.com', { tags: ['Buyer'] }));
  const { ctx, fub } = world(ENV, contacts);
  const cookie = await signIn(ctx);
  await add(ctx, cookie, { first: 'Person0', last: 'Test', email: 'p0@example.com' });

  const first = await call(ctx, 'sync', { cookie, body: {} });
  assert.deepEqual(first.body, { added: 129, updated: 1, found: 130, nextOffset: null });
  assert.equal(fub.calls.filter((c) => c.includes('tags=')).length, 2);
  const second = await call(ctx, 'sync', { cookie, body: {} });
  assert.equal(second.body.added, 0);

  const data = (await call(ctx, 'data', { cookie })).body;
  assert.equal(data.people.length, 130);
  assert.ok(!data.people.some((p) => p.first === 'Client'));
  assert.equal(data.people[0].trade, 'Lender');
  assert.equal(data.people[0].company, 'Test Lending');
  assert.equal(data.people[0].county, 'Pinellas');

  ctx.fetch = async () => new Response('{}', { status: 401 });
  assert.equal((await call(ctx, 'sync', { cookie, body: {} })).body.error, 'fub_key_refused');
});

test('the Follow Up Boss key only ever goes to Follow Up Boss', async () => {
  const seen = [];
  const fetch = async (address) => { seen.push(new URL(address).host); return new Response('{"people":[]}'); };
  await followUpBoss({ FOLLOWUPBOSS_API_KEY: 'k', FUB_API_BASE: 'https://elsewhere.test/v1' }, fetch).tagged(0);
  await followUpBoss({ FOLLOWUPBOSS_API_KEY: 'k', FUB_API_BASE: 'http://localhost.elsewhere.test/v1' }, fetch).tagged(0);
  await followUpBoss({ FOLLOWUPBOSS_API_KEY: 'k', FUB_API_BASE: 'http://127.0.0.1:9999/v1' }, fetch).tagged(0);
  assert.deepEqual(seen, ['api.followupboss.com', 'api.followupboss.com', '127.0.0.1:9999']);
  assert.equal(followUpBoss({}, fetch), null);
});

// The other person saves between our read and our write. The real storage
// library must refuse our stale write so that we read again and keep both.
test('a save made in between is not overwritten (real storage library)', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'match-'));
  const server = new BlobsServer({ directory, token: 'test-token' });
  const { port } = await server.start();
  try {
    const url = `http://localhost:${port}`;
    const store = getStore({ name: 'matchmaker', siteID: 'test-site', token: 'test-token', edgeURL: url, uncachedEdgeURL: url, consistency: 'strong' });
    const { ctx } = world();
    ctx.store = store;
    const cookie = await signIn(ctx);

    let meanwhile = '';
    ctx.store = {
      get: (...args) => store.get(...args),
      setJSON: (...args) => store.setJSON(...args),
      getMetadata: (...args) => store.getMetadata(...args),
      async getWithMetadata(key, options) {
        const current = await store.getWithMetadata(key, options);
        if (key === 'people' && meanwhile) {
          const first = meanwhile;
          meanwhile = '';
          await call({ ...ctx, store }, 'person', { cookie, body: { first } });
        }
        return current;
      },
    };

    // Once when the list does not exist yet, and once when it does.
    for (const [mine, theirs] of [['Avery', 'Blake'], ['Casey', 'Devon']]) {
      meanwhile = theirs;
      assert.equal((await call(ctx, 'person', { cookie, body: { first: mine } })).status, 200);
    }
    const data = (await call(ctx, 'data', { cookie })).body;
    assert.deepEqual(data.people.map((p) => p.first).sort(), ['Avery', 'Blake', 'Casey', 'Devon']);
  } finally {
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
