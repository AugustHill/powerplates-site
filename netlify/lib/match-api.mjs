// Power Plates Matchmaker: sign-in, saving, introductions and Follow Up Boss.
// Everything private is read and written here, on the server. The phone only
// gets data after a passcode sign-in.

import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  COUNTIES, TRADES, categorize, cleanFields, cleanWants, countyFor, mergeContacts, newPerson,
} from './match-data.mjs';

export const USERS = [
  { id: 'derrick', name: 'Derrick', env: 'MATCH_PASSCODE_DERRICK' },
  { id: 'brooke', name: 'Brooke', env: 'MATCH_PASSCODE_BROOKE' },
];
export const MIN_PASSCODE = 10;
export const FUB_TAG = 'Power Plates';

const COOKIE = 'pm_session';
const SESSION_DAYS = 60;
const DAY = 86400000;
const IP_LIMIT = { tries: 8, window: 15 * 60000 };
const ALL_LIMIT = { tries: 200, window: 60 * 60000 };

// Phones love to capitalize the first letter, so passcodes ignore case and
// extra spaces.
const tidyCode = (value) => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();

export function configuredUsers(env) {
  const seen = new Set();
  return USERS.filter((user) => {
    const code = tidyCode(env[user.env]);
    if (code.length < MIN_PASSCODE || seen.has(code)) return false;
    seen.add(code);
    return true;
  });
}

// ----- storage -----

const EMPTY = {
  people: { people: [] },
  intros: { intros: [] },
  state: { secret: '', sync: null },
  throttle: { ips: {}, all: { n: 0, since: 0 } },
};

async function readDoc(store, key) {
  const data = await store.get(key, { type: 'json', consistency: 'strong' });
  return data || structuredClone(EMPTY[key]);
}

// Read, change, write, and start over if someone else saved in between.
async function updateDoc(store, key, change) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const current = await store.getWithMetadata(key, { type: 'json', consistency: 'strong' });
    const data = current ? current.data : structuredClone(EMPTY[key]);
    const result = change(data);
    if (result === false) return data;
    const written = await store.setJSON(key, data, current ? { onlyIfMatch: current.etag } : { onlyIfNew: true });
    if (!written || written.modified !== false) return data;
    await new Promise((done) => setTimeout(done, 40 * (attempt + 1)));
  }
  throw new Error('Could not save, the list was busy.');
}

async function serverSecret(store) {
  const state = await readDoc(store, 'state');
  if (state.secret) return state.secret;
  const saved = await updateDoc(store, 'state', (doc) => {
    if (doc.secret) return false;
    doc.secret = randomBytes(32).toString('hex');
    return true;
  });
  return saved.secret;
}

// ----- sign-in -----

const sha = (value) => createHash('sha256').update(value).digest();
const signature = (secret, code, payload) => {
  const key = createHmac('sha256', secret).update(tidyCode(code)).digest();
  return createHmac('sha256', key).update(payload).digest('base64url');
};

function readCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return '';
}

async function currentUser(request, ctx) {
  const [payload, sig] = readCookie(request, COOKIE).split('.');
  if (!payload || !sig) return null;
  let claims;
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!claims || typeof claims.exp !== 'number' || claims.exp < ctx.now()) return null;
  const user = configuredUsers(ctx.env).find((u) => u.id === claims.u);
  if (!user) return null;
  const expected = signature(await serverSecret(ctx.store), ctx.env[user.env], payload);
  return timingSafeEqual(sha(expected), sha(sig)) ? user : null;
}

const cookieHeader = (value, maxAge) => `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;

const fresh = (entry, limit, now) => entry && now - entry.since < limit.window;

async function login(body, ctx) {
  const users = configuredUsers(ctx.env);
  if (!users.length) return reply(503, { error: 'not_set_up' });

  const secret = await serverSecret(ctx.store);
  const who = createHash('sha256').update(`${secret}:${ctx.ip}`).digest('hex').slice(0, 24);
  const now = ctx.now();
  const throttle = await readDoc(ctx.store, 'throttle');
  const mine = throttle.ips[who];
  if ((fresh(mine, IP_LIMIT, now) && mine.n >= IP_LIMIT.tries) || (fresh(throttle.all, ALL_LIMIT, now) && throttle.all.n >= ALL_LIMIT.tries)) {
    return reply(429, { error: 'too_many_tries' });
  }

  const given = sha(tidyCode(body.passcode));
  const user = users.find((u) => timingSafeEqual(sha(tidyCode(ctx.env[u.env])), given));

  if (!user) {
    await updateDoc(ctx.store, 'throttle', (doc) => {
      for (const [key, entry] of Object.entries(doc.ips)) if (!fresh(entry, IP_LIMIT, now)) delete doc.ips[key];
      doc.ips[who] = fresh(doc.ips[who], IP_LIMIT, now) ? { n: doc.ips[who].n + 1, since: doc.ips[who].since } : { n: 1, since: now };
      doc.all = fresh(doc.all, ALL_LIMIT, now) ? { n: doc.all.n + 1, since: doc.all.since } : { n: 1, since: now };
    });
    return reply(401, { error: 'wrong_passcode' });
  }

  await updateDoc(ctx.store, 'throttle', (doc) => {
    if (!doc.ips[who]) return false;
    delete doc.ips[who];
    return true;
  });
  const payload = Buffer.from(JSON.stringify({ u: user.id, exp: now + SESSION_DAYS * DAY })).toString('base64url');
  const token = `${payload}.${signature(secret, ctx.env[user.env], payload)}`;
  return reply(200, { user: { id: user.id, name: user.name } }, { 'Set-Cookie': cookieHeader(token, SESSION_DAYS * 86400) });
}

// ----- Follow Up Boss -----

export function followUpBoss(env, fetchImpl) {
  const key = String(env.FOLLOWUPBOSS_API_KEY || '').trim();
  if (!key) return null;
  // A different address is only ever accepted for a copy running on this computer.
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(env.FUB_API_BASE || '');
  const base = local ? env.FUB_API_BASE.replace(/\/$/, '') : 'https://api.followupboss.com/v1';
  const headers = {
    Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (env.FOLLOWUPBOSS_SYSTEM && env.FOLLOWUPBOSS_SYSTEM_KEY) {
    headers['X-System'] = env.FOLLOWUPBOSS_SYSTEM;
    headers['X-System-Key'] = env.FOLLOWUPBOSS_SYSTEM_KEY;
  }

  async function call(path, method = 'GET', body = undefined) {
    const res = await fetchImpl(`${base}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const error = new Error(`Follow Up Boss said ${res.status}`);
      error.status = res.status;
      throw error;
    }
    return res.status === 204 ? {} : res.json();
  }

  const digits = (value) => String(value || '').replace(/\D/g, '').slice(-10);

  return {
    tagged: (offset) => call(`/people?tags=${encodeURIComponent(FUB_TAG)}&fields=allFields&limit=100&offset=${offset}`),

    async findId(person) {
      if (person.fubId) return person.fubId;
      if (person.email) {
        const found = await call(`/people?email=${encodeURIComponent(person.email)}&fields=allFields&limit=10`);
        const hit = (found.people || []).find((p) => (p.emails || []).some((e) => String(e.value).toLowerCase() === person.email));
        if (hit) return hit.id;
      }
      if (/^\d{10}$/.test(person.phone || '')) {
        const found = await call(`/people?phone=${person.phone}&fields=allFields&limit=10`);
        const hit = (found.people || []).find(
          (p) => (p.phones || []).some((n) => digits(n.value) === person.phone)
            && String(p.firstName || '').toLowerCase().slice(0, 3) === person.first.toLowerCase().slice(0, 3),
        );
        if (hit) return hit.id;
      }
      return null;
    },

    note: (personId, subject, body) => call('/notes', 'POST', { personId, subject, body, isHtml: false }),
  };
}

const primary = (list) => {
  const items = Array.isArray(list) ? list : [];
  return (items.find((item) => item.isPrimary) || items[0] || {}).value || '';
};

// Turns a Follow Up Boss contact into the matchmaker's shape.
export function fromFub(p) {
  const address = (Array.isArray(p.addresses) && p.addresses[0]) || {};
  const custom = (pattern) => {
    const key = Object.keys(p).find((k) => k.startsWith('custom') && pattern.test(k) && typeof p[k] === 'string' && p[k].trim());
    return key ? p[key] : '';
  };
  return {
    fubId: p.id,
    first: p.firstName || '',
    last: p.lastName || '',
    email: primary(p.emails),
    phone: primary(p.phones),
    city: address.city || '',
    zip: address.code || '',
    // Follow Up Boss's own county fields, when someone has filled them in.
    county: countyName(p.customCounty || p.customCounty2),
    company: custom(/company|business(?!.*type)/i),
    trade: custom(/profession|occupation|trade|industry|business.*type/i) || String(p.customTitle || ''),
  };
}

const countyName = (value) => {
  const name = String(value || '').replace(/\bcounty\b/i, '').trim().toLowerCase();
  return COUNTIES.find((c) => c.toLowerCase() === name) || '';
};

const tagged = (p) => (p.tags || []).some((t) => String(t).trim().toLowerCase() === FUB_TAG.toLowerCase());

// ----- words used in Follow Up Boss notes -----

const longDate = (time) => new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric',
}).format(new Date(time));

const fullName = (p) => `${p.first} ${p.last}`.trim() || 'someone';

function describe(p) {
  const trade = p.trade || TRADES.find((t) => t.id === categorize(p)[0])?.label.toLowerCase() || '';
  const parts = [trade, p.company].filter(Boolean);
  return parts.length ? `${fullName(p)} (${parts.join(', ')})` : fullName(p);
}

// ----- routes -----

function reply(status, data, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}

const forPhone = (p) => ({ ...p, cats: categorize(p) });

async function findPeople(ctx, ids) {
  const { people } = await readDoc(ctx.store, 'people');
  return ids.map((id) => people.find((p) => p.id === id && !p.hidden));
}

async function rememberFubIds(ctx, found) {
  if (!found.size) return;
  await updateDoc(ctx.store, 'people', (doc) => {
    for (const p of doc.people) if (found.has(p.id) && !p.fubId) p.fubId = found.get(p.id);
  });
}

// Adds one note to each person. Returns what happened for each.
async function noteBoth(ctx, pairs) {
  const fub = followUpBoss(ctx.env, ctx.fetch);
  const found = new Map();
  const results = [];
  for (const { person, subject, body } of pairs) {
    if (!fub) { results.push('off'); continue; }
    try {
      const fubId = await fub.findId(person);
      if (!fubId) { results.push('missing'); continue; }
      if (!person.fubId) found.set(person.id, fubId);
      await fub.note(fubId, subject, body);
      results.push('added');
    } catch (error) {
      console.error('Follow Up Boss note failed:', error.status || error.name);
      results.push('failed');
    }
  }
  await rememberFubIds(ctx, found);
  return results;
}

const introPairs = (a, b, byName, at) => [
  { person: a, subject: 'Power Plates introduction', body: `Introduced to ${describe(b)} by group text on ${longDate(at)}. Introduction made by ${byName}.` },
  { person: b, subject: 'Power Plates introduction', body: `Introduced to ${describe(a)} by group text on ${longDate(at)}. Introduction made by ${byName}.` },
];

const nameOf = (id) => USERS.find((u) => u.id === id)?.name || 'Power Plates';

async function setIntro(ctx, id, change) {
  let saved = null;
  await updateDoc(ctx.store, 'intros', (doc) => {
    const intro = doc.intros.find((i) => i.id === id);
    if (!intro) return false;
    change(intro);
    saved = intro;
    return true;
  });
  return saved;
}

const routes = {
  async data(body, ctx, user) {
    const [{ people }, { intros }, state] = await Promise.all([
      readDoc(ctx.store, 'people'), readDoc(ctx.store, 'intros'), readDoc(ctx.store, 'state'),
    ]);
    return reply(200, {
      user: { id: user.id, name: user.name },
      people: people.map(forPhone),
      intros,
      trades: TRADES,
      counties: COUNTIES,
      sync: state.sync,
      fub: Boolean(followUpBoss(ctx.env, ctx.fetch)),
      now: ctx.now(),
    });
  },

  async person(body, ctx) {
    const fields = cleanFields(body);
    const at = new Date(ctx.now()).toISOString();
    let saved = null;
    let missing = false;
    await updateDoc(ctx.store, 'people', (doc) => {
      if (body.id) {
        const person = doc.people.find((p) => p.id === body.id);
        if (!person) { missing = true; return false; }
        const next = { ...person, ...fields };
        if (!next.first && !next.last) return false;
        Object.assign(person, fields, { updatedAt: at });
        if (!person.county) person.county = countyFor(person.city, person.zip);
        saved = person;
        return true;
      }
      if (!fields.first && !fields.last) return false;
      saved = newPerson(body, { id: randomUUID(), source: 'manual', at });
      saved.fubId = null;
      doc.people.push(saved);
      return true;
    });
    if (missing) return reply(404, { error: 'not_found' });
    if (!saved) return reply(400, { error: 'need_a_name' });
    return reply(200, { person: forPhone(saved) });
  },

  async remove(body, ctx) {
    let done = false;
    await updateDoc(ctx.store, 'people', (doc) => {
      const person = doc.people.find((p) => p.id === body.id);
      if (!person) return false;
      person.hidden = true;
      done = true;
      return true;
    });
    return done ? reply(200, { ok: true }) : reply(404, { error: 'not_found' });
  },

  async wants(body, ctx, user) {
    const wants = cleanWants(body.wants);
    const wantsNote = String(body.note || '').trim().slice(0, 500);
    const at = new Date(ctx.now()).toISOString();
    let person = null;
    await updateDoc(ctx.store, 'people', (doc) => {
      const match = doc.people.find((p) => p.id === body.id && !p.hidden);
      if (!match) return false;
      match.wants = wants;
      match.wantsNote = wantsNote;
      if (wants.length || wantsNote) match.askedAt = at;
      match.updatedAt = at;
      person = { ...match };
      return true;
    });
    if (!person) return reply(404, { error: 'not_found' });

    // Saving the same answer twice should not leave two identical notes.
    const stamp = sha(JSON.stringify([[...wants].sort(), wantsNote])).toString('hex').slice(0, 16);
    let note = 'skipped';
    if (body.toFub && (wants.length || wantsNote) && person.wantsNoted !== stamp) {
      const labels = wants.map((id) => TRADES.find((t) => t.id === id).label.toLowerCase());
      const lines = [];
      if (labels.length) lines.push(`Looking to meet: ${labels.join(', ')}.`);
      if (wantsNote) lines.push(`Also said: ${wantsNote}`);
      lines.push(`Asked by ${user.name} on ${longDate(ctx.now())}.`);
      [note] = await noteBoth(ctx, [{ person, subject: 'Power Plates: who they want to meet', body: lines.join('\n') }]);
      if (note === 'added') {
        await updateDoc(ctx.store, 'people', (doc) => {
          const match = doc.people.find((p) => p.id === person.id);
          if (match) match.wantsNoted = stamp;
        });
      }
    }
    return reply(200, { person: forPhone(person), note });
  },

  async intro(body, ctx, user) {
    if (body.saidYes !== true) return reply(400, { error: 'need_yes' });
    if (!body.a || body.a === body.b) return reply(400, { error: 'need_two_people' });
    const [a, b] = await findPeople(ctx, [body.a, body.b]);
    if (!a || !b) return reply(404, { error: 'not_found' });

    const at = ctx.now();
    let existing = null;
    const intro = {
      id: randomUUID(), a: a.id, b: b.id, by: user.id, at: new Date(at).toISOString(),
      outcome: 'open', metAt: '', remindAt: '', notes: ['pending', 'pending'],
    };
    await updateDoc(ctx.store, 'intros', (doc) => {
      existing = doc.intros.find((i) => (i.a === a.id && i.b === b.id) || (i.a === b.id && i.b === a.id)) || null;
      if (existing) return false;
      doc.intros.push(intro);
      return true;
    });
    if (existing) return reply(200, { intro: existing, already: true });

    const notes = await noteBoth(ctx, introPairs(a, b, user.name, at));
    const saved = await setIntro(ctx, intro.id, (i) => { i.notes = notes; });
    return reply(200, { intro: saved || { ...intro, notes } });
  },

  // Try again for any note that did not make it to Follow Up Boss.
  async renote(body, ctx) {
    const { intros } = await readDoc(ctx.store, 'intros');
    const intro = intros.find((i) => i.id === body.id);
    if (!intro) return reply(404, { error: 'not_found' });
    const { people } = await readDoc(ctx.store, 'people');
    const [a, b] = [intro.a, intro.b].map((id) => people.find((p) => p.id === id));
    if (!a || !b) return reply(404, { error: 'not_found' });
    const pairs = introPairs(a, b, nameOf(intro.by), Date.parse(intro.at));
    const todo = [0, 1].filter((n) => intro.notes[n] !== 'added');
    const results = await noteBoth(ctx, todo.map((n) => pairs[n]));
    const saved = await setIntro(ctx, intro.id, (i) => { todo.forEach((n, k) => { i.notes[n] = results[k]; }); });
    return reply(200, { intro: saved });
  },

  async outcome(body, ctx, user) {
    const now = ctx.now();
    let changed = false;
    const saved = await setIntro(ctx, body.id, (intro) => {
      if (intro.outcome === 'met') return;
      if (body.met === true) {
        intro.outcome = 'met';
        intro.metAt = new Date(now).toISOString();
        changed = true;
      } else {
        intro.remindAt = new Date(now + 14 * DAY).toISOString();
      }
    });
    if (!saved) return reply(404, { error: 'not_found' });

    let notes = [];
    if (changed) {
      const { people } = await readDoc(ctx.store, 'people');
      const [a, b] = [saved.a, saved.b].map((id) => people.find((p) => p.id === id));
      if (a && b) {
        const line = (other) => `Met with ${describe(other)} after the Power Plates introduction. Confirmed by ${user.name} on ${longDate(now)}.`;
        notes = await noteBoth(ctx, [
          { person: a, subject: 'Power Plates introduction: they met', body: line(b) },
          { person: b, subject: 'Power Plates introduction: they met', body: line(a) },
        ]);
      }
    }
    return reply(200, { intro: saved, notes });
  },

  // Pulls everyone tagged "Power Plates" from Follow Up Boss.
  async sync(body, ctx) {
    const fub = followUpBoss(ctx.env, ctx.fetch);
    if (!fub) return reply(503, { error: 'no_fub_key' });

    const started = Date.now();
    let offset = Math.max(0, Number(body.offset) || 0);
    let total = 0;
    let nextOffset = null;
    const contacts = [];
    try {
      for (;;) {
        const page = await fub.tagged(offset);
        const list = page.people || [];
        total = page._metadata?.total ?? offset + list.length;
        // Only ever take people who really carry the tag, whatever the service returns.
        contacts.push(...list.filter(tagged).map(fromFub));
        offset += list.length;
        if (!list.length || offset >= total) break;
        if (Date.now() - started > 15000) { nextOffset = offset; break; }
      }
    } catch (error) {
      console.error('Follow Up Boss update failed:', error.status || error.name);
      return reply(502, { error: error.status === 401 ? 'fub_key_refused' : 'fub_unreachable' });
    }

    const at = new Date(ctx.now()).toISOString();
    let result = { added: 0, updated: 0 };
    await updateDoc(ctx.store, 'people', (doc) => {
      result = mergeContacts(doc.people, contacts, { makeId: randomUUID, source: 'fub', at });
      return result.added > 0 || result.updated > 0;
    });
    await updateDoc(ctx.store, 'state', (doc) => { doc.sync = { at, ...result, found: contacts.length }; });
    return reply(200, { ...result, found: contacts.length, nextOffset });
  },
};

const CHANGES = new Set(['person', 'remove', 'wants', 'intro', 'renote', 'outcome', 'sync', 'login', 'logout']);

const hostOf = (address) => {
  try {
    return new URL(address).host;
  } catch {
    return '';
  }
};

export async function handle(request, ctx) {
  const url = new URL(request.url);
  const action = url.pathname.replace(/^\/api\/match\/?/, '').replace(/\/+$/, '');
  try {
    let body = {};
    if (CHANGES.has(action)) {
      // Only the matchmaker's own page may make changes.
      if (request.method !== 'POST') return reply(405, { error: 'method' });
      const origin = request.headers.get('origin');
      if (origin && hostOf(origin) !== url.host) return reply(403, { error: 'origin' });
      if (!(request.headers.get('content-type') || '').startsWith('application/json')) return reply(415, { error: 'format' });
      const text = await request.text();
      if (text.length > 20000) return reply(413, { error: 'too_big' });
      try {
        body = JSON.parse(text || '{}') || {};
      } catch {
        return reply(400, { error: 'format' });
      }
    }

    if (action === 'status') {
      const ready = configuredUsers(ctx.env).length > 0;
      // Says only whether the private storage answers and holds a list.
      const list = await ctx.store.getMetadata('people', { consistency: 'strong' })
        .then((found) => (found ? 'loaded' : 'empty'), () => 'unreachable');
      const user = ready && list !== 'unreachable' ? await currentUser(request, ctx) : null;
      return reply(200, { ready, list, user: user ? { id: user.id, name: user.name } : null });
    }
    if (action === 'login') return await login(body, ctx);
    if (action === 'logout') return reply(200, { ok: true }, { 'Set-Cookie': cookieHeader('', 0) });

    if (!Object.hasOwn(routes, action)) return reply(404, { error: 'not_found' });
    const user = await currentUser(request, ctx);
    if (!user) return reply(401, { error: 'signed_out' });
    return await routes[action](body, ctx, user);
  } catch (error) {
    console.error('Matchmaker error:', action, error.message);
    return reply(500, { error: 'server' });
  }
}
