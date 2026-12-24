// Power Plates Matchmaker: the phone screens. All names and numbers come from
// the server after sign-in; nothing private is stored in this file.
(() => {
  'use strict';

  const root = document.getElementById('app');
  const toastBox = document.getElementById('toast');
  const DAY = 86400000;
  const COUNTY_CHOICES = ['Pinellas', 'Hillsborough', 'Pasco', 'All'];
  const COMMON_WANTS = ['realtor', 'lender', 'insurance', 'inspector', 'contractor', 'builder', 'painter', 'interior'];
  // How a line of work reads inside a sentence.
  const NOUN = {
    realtor: 'real estate agent', hvac: 'HVAC pro', flooring: 'flooring pro', cabinets: 'cabinet and countertop pro',
    windows: 'window and door pro', solar: 'solar pro', pool: 'pool service pro', pest: 'pest control pro',
    security: 'security pro', marketing: 'marketing pro', design: 'web designer', tech: 'tech pro',
    photo: 'photographer', print: 'print and sign pro', health: 'health and wellness pro', fitness: 'fitness pro',
    beauty: 'beauty pro', food: 'food and drink pro', events: 'event pro', pets: 'pet services pro',
    coach: 'coach or consultant', auto: 'auto pro', education: 'education pro', nonprofit: 'nonprofit leader',
    retail: 'shop owner', author: 'author or podcaster', staffing: 'staffing pro',
    title: 'title pro', cleaning: 'cleaning pro', furniture: 'furniture pro',
  };

  let data = null;
  let loadedAt = 0;
  let listening = false;
  let turn = 0;
  let lastSearch = '#/search';
  let county = COUNTY_CHOICES.includes(localStorage.getItem('pm_county')) ? localStorage.getItem('pm_county') : 'Pinellas';
  const drafts = new Map();

  // ----- building blocks -----

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    let value;
    for (const [key, v] of Object.entries(props || {})) {
      if (v === false || v === null || v === undefined) continue;
      if (key === 'class') el.className = v;
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), v);
      else if (key === 'value') value = v;
      else if (key === 'checked' || key === 'disabled' || key === 'hidden') el[key] = v;
      else el.setAttribute(key, v === true ? '' : v);
    }
    el.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false && k !== ''));
    if (value !== undefined) el.value = value;
    return el;
  }

  const PATHS = {
    phone: 'M6.6 3.8h2.8l1.4 3.6-1.9 1.3a11 11 0 0 0 5.4 5.4l1.3-1.9 3.6 1.4v2.8a2 2 0 0 1-2.1 2A15.8 15.8 0 0 1 4.6 5.9a2 2 0 0 1 2-2.1z',
    back: 'M15 5l-7 7 7 7',
  };

  function icon(name) {
    const span = h('span', { 'aria-hidden': 'true' });
    span.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${PATHS[name]}"/></svg>`;
    return span;
  }

  const chip = (text, on, click) => h('button', { type: 'button', class: on ? 'chip on' : 'chip', 'aria-pressed': on ? 'true' : 'false', onclick: click }, text);

  const check = (text, checked, change, disabled) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked, disabled, onchange: (e) => change(e.target.checked) }), h('span', null, text));

  let toastTimer;
  function toast(text) {
    toastBox.textContent = text;
    toastBox.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastBox.classList.remove('show'), 4500);
  }

  function screen({ title, eyebrow, sub, back, tab }, ...content) {
    const tabs = [['search', 'Search'], ['intros', 'Introductions'], ['more', 'More']];
    root.replaceChildren(
      h('header', null,
        back && h('a', { class: 'back', href: back[1] }, icon('back'), back[0]),
        eyebrow && h('div', { class: 'eyebrow' }, eyebrow),
        h('h1', null, title),
        sub && h('div', { class: 'sub' }, sub)),
      h('main', null, ...content),
      h('nav', { 'aria-label': 'Main' }, tabs.map(([id, name]) => h('a', {
        href: id === 'search' ? '#/search' : `#/${id}`, class: tab === id ? 'on' : '', 'aria-current': tab === id ? 'page' : null,
      }, name))),
    );
  }

  // ----- talking to the server -----

  const ERRORS = {
    wrong_passcode: 'That passcode did not match.',
    too_many_tries: 'Too many tries. Wait 15 minutes and try again.',
    not_set_up: 'The matchmaker is not switched on yet.',
    need_a_name: 'Add a first or last name.',
    not_found: 'That person is no longer in the list.',
    no_fub_key: 'Follow Up Boss is not connected yet.',
    fub_key_refused: 'Follow Up Boss did not accept the key saved in the website settings.',
    fub_unreachable: 'Could not reach Follow Up Boss. Try again in a minute.',
  };
  const errorText = (error) => ERRORS[error.code] || 'That did not go through. Check your connection and try again.';

  async function api(action, body) {
    const options = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    const res = await fetch(`/api/match/${action}`, { credentials: 'same-origin', ...options });
    let json = {};
    try { json = await res.json(); } catch { /* not JSON */ }
    if (res.ok) return json;
    const error = new Error(json.error || 'server');
    error.code = json.error;
    if (res.status === 401 && action !== 'login') {
      data = null;
      error.code = 'signed_out';
      loginView();
    }
    throw error;
  }

  // Runs a save once, even if the button is tapped twice.
  async function busy(button, work) {
    if (button.disabled) return;
    button.disabled = true;
    try {
      await work();
    } catch (error) {
      if (error.code !== 'signed_out') toast(errorText(error));
    } finally {
      button.disabled = false;
    }
  }

  async function load() {
    data = await api('data');
    loadedAt = Date.now();
  }

  function keepPerson(person) {
    const at = data.people.findIndex((p) => p.id === person.id);
    if (at >= 0) data.people[at] = person; else data.people.push(person);
  }

  function keepIntro(intro) {
    const at = data.intros.findIndex((i) => i.id === intro.id);
    if (at >= 0) data.intros[at] = intro; else data.intros.push(intro);
  }

  // ----- reading the list -----

  const visible = () => data.people.filter((p) => !p.hidden);
  const byId = (id) => data.people.find((p) => p.id === id);
  const label = (id) => data.trades.find((t) => t.id === id)?.label || '';
  const noun = (id) => NOUN[id] || label(id).toLowerCase();
  const an = (word) => (/^(hvac|[aeiou])/i.test(word) ? 'an' : 'a');
  const fullName = (p) => `${p.first} ${p.last}`.trim();
  const firstName = (p) => p.first || p.last;
  const dialable = (p) => /^\d{10}$/.test(p.phone);
  const phoneText = (n) => (/^\d{10}$/.test(n) ? `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}` : n);
  const day = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const tradeLine = (p) => p.trade || label(p.cats[0]) || '';
  const byName = (a, b) => (a.last || a.first).localeCompare(b.last || b.first) || a.first.localeCompare(b.first);
  const introsOf = (id) => data.intros.filter((i) => i.a === id || i.b === id);
  const introBetween = (x, y) => data.intros.find((i) => (i.a === x && i.b === y) || (i.a === y && i.b === x));
  const sameList = (a, b) => [...a].sort().join() === [...b].sort().join();

  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9&/ ]+/g, ' ').replace(/\s+/g, ' ').trim();

  // Which lines of work does what was typed point to?
  function tradesFor(q) {
    if (!q) return new Set();
    const exact = data.trades.find((t) => t.label.toLowerCase() === q);
    if (exact) return new Set([exact.id]);
    return new Set(data.trades.filter((t) => {
      const name = t.label.toLowerCase();
      if (name.startsWith(q)) return true;
      if (q.length >= 3 && q !== 'and' && name.split(' ').some((word) => word.startsWith(q))) return true;
      return new RegExp(`\\b(?:${t.words.join('|')})`, 'i').test(q);
    }).map((t) => t.id));
  }

  function matches(p, q, trades) {
    if (!q) return true;
    if (p.cats.some((c) => trades.has(c))) return true;
    const words = norm(`${p.first} ${p.last} ${p.company} ${p.trade} ${p.industry}`).split(' ');
    return q.split(' ').every((part) => words.some((word) => word.startsWith(part)));
  }

  function candidates(person, trade) {
    const all = visible().filter((x) => x.id !== person.id && x.cats.includes(trade) && !introBetween(x.id, person.id));
    const near = person.county ? all.filter((x) => x.county === person.county) : [];
    return near.length ? { list: near, where: person.county } : { list: all, where: '' };
  }

  // Lines of work they asked for and have not been introduced to yet.
  function openWants(person) {
    const covered = new Set(introsOf(person.id).flatMap((i) => byId(i.a === person.id ? i.b : i.a)?.cats || []));
    return person.wants.filter((w) => !covered.has(w) && candidates(person, w).list.length);
  }

  // ----- moving between screens -----

  function link(path, params = {}) {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    return `#/${path}${query ? `?${query}` : ''}`;
  }

  const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

  function chainCard(person, want) {
    const { list, where } = candidates(person, want);
    return h('section', { class: 'card' },
      h('div', null, `${firstName(person)} wants to meet ${an(noun(want))} ${noun(want)}.`),
      h('div', { class: 'hint' }, `You know ${list.length}${where ? ` in ${where}` : ''}.`),
      h('a', { class: 'btn teal', href: link('search', { q: label(want), c: where || 'All', for: person.id }) }, 'See who you know'));
  }

  // ----- search -----

  function personRow(p, forPerson) {
    const before = forPerson && introBetween(p.id, forPerson.id);
    const href = link(`person/${p.id}`, { for: forPerson?.id });
    return h('li', { class: 'person' },
      h('a', { class: 'who', href },
        h('div', { class: 'name' }, fullName(p)),
        h('div', { class: 'meta' }, [tradeLine(p), p.company].filter(Boolean).join(', ') || 'Line of work not added yet'),
        h('div', { class: 'wants' }, h('b', null, 'Wants to meet: '), p.wants.length ? p.wants.map(noun).join(', ') : 'not asked yet'),
        before && h('span', { class: 'tag' }, `Introduced to ${firstName(forPerson)} ${day(before.at)}`)),
      dialable(p) && h('a', {
        class: 'round-call', href: `tel:+1${p.phone}`, 'aria-label': `Call ${fullName(p)}`, onclick: () => { location.hash = href; },
      }, icon('phone')));
  }

  function searchView(params) {
    const forPerson = byId(params.get('for')) || null;
    let q = params.get('q') || '';
    if (COUNTY_CHOICES.includes(params.get('c'))) county = params.get('c');
    let shown = 30;

    const results = h('div', { class: 'list' });
    const counties = h('div', { class: 'chips counties', role: 'group', 'aria-label': 'County' });
    const input = h('input', {
      type: 'search', value: q, autocomplete: 'off', enterkeyhint: 'search', placeholder: 'Try lender or interior designer',
      oninput: () => { q = input.value; shown = 30; draw(); },
    });

    function group(title, list) {
      if (!list.length) return [];
      return [
        title && h('h2', { class: 'section-title' }, title),
        h('ul', { class: 'list' }, list.slice(0, shown).map((p) => personRow(p, forPerson))),
        list.length > shown && h('button', { type: 'button', class: 'btn alt', onclick: () => { shown += 30; draw(); } }, `Show more (${list.length - shown} left)`),
      ];
    }

    function popular() {
      const counts = new Map();
      visible().forEach((p) => p.cats.forEach((c) => counts.set(c, (counts.get(c) || 0) + 1)));
      const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10);
      return h('div', { class: 'chips' }, top.map(([id, n]) => h('button', {
        type: 'button', class: 'chip', onclick: () => { q = label(id); input.value = q; draw(); },
      }, `${label(id)} `, h('small', null, String(n)))));
    }

    function draw() {
      lastSearch = link('search', { q, c: county, for: forPerson?.id });
      history.replaceState(null, '', lastSearch);
      counties.replaceChildren(...COUNTY_CHOICES.map((name) => chip(name, county === name, () => {
        county = name;
        localStorage.setItem('pm_county', name);
        shown = 30;
        draw();
      })));

      const term = norm(q);
      const trades = tradesFor(term);
      const list = visible().filter((p) => p.id !== forPerson?.id && matches(p, term, trades)).sort(byName);
      const here = county === 'All' ? list : list.filter((p) => p.county === county);
      const unknown = county === 'All' ? [] : list.filter((p) => !p.county);
      const parts = [];

      if (!visible().length) {
        parts.push(h('div', { class: 'note' }, 'No people yet. Open More and tap Update from Follow Up Boss.'));
      } else if (!term) {
        parts.push(popular());
        parts.push(...group(county === 'All' ? 'Everyone' : `In ${county}`, here));
        if (!here.length) parts.push(h('div', { class: 'empty' }, `Nobody is marked ${county} yet. Tap All to see everyone.`));
      } else {
        parts.push(h('div', { class: 'hint' }, `${here.length} ${here.length === 1 ? 'person' : 'people'}${county === 'All' ? '' : ` in ${county}`}`));
        parts.push(...group('', here));
        parts.push(...group(`No county yet (${unknown.length})`, unknown));
        if (!here.length && !unknown.length) {
          parts.push(h('div', { class: 'empty' }, `Nobody for "${q.trim()}"${county === 'All' ? '' : ` in ${county}`} yet.`),
            h('a', { class: 'btn alt', href: '#/add' }, 'Add a person'));
        }
      }
      results.replaceChildren(...parts.flat().filter(Boolean));
    }

    screen(
      {
        tab: 'search',
        eyebrow: forPerson ? '' : 'Power Plates Matchmaker',
        title: forPerson ? `Who ${firstName(forPerson)} wants to meet` : 'Who do you need?',
        sub: forPerson ? `Calling for ${fullName(forPerson)}` : '',
        back: forPerson ? ['Introductions', '#/intros'] : null,
      },
      h('label', { class: 'field' }, 'Line of work or name', input),
      counties,
      results,
    );
    draw();
  }

  // ----- on the call -----

  function fillCard(p) {
    if (p.county && p.trade) return null;
    const save = (button, fields) => busy(button, async () => {
      const out = await api('person', { id: p.id, ...fields });
      keepPerson(out.person);
      toast('Saved.');
      render();
    });
    const trade = h('input', { type: 'text', placeholder: 'What they do', 'aria-label': 'Line of work', maxlength: '120' });
    return h('section', { class: 'card' },
      h('h2', null, 'Fill in while you have them'),
      !p.trade && h('div', { class: 'row' }, trade, h('button', {
        type: 'button', class: 'btn alt', onclick: (e) => { if (trade.value.trim()) save(e.currentTarget, { trade: trade.value }); },
      }, 'Save')),
      !p.county && h('div', null, 'What county are they in?'),
      !p.county && h('div', { class: 'chips' }, ['Pinellas', 'Hillsborough', 'Pasco', 'Other'].map((name) => h('button', {
        type: 'button', class: 'chip', onclick: (e) => save(e.currentTarget, { county: name }),
      }, name))));
  }

  function personView(id, params) {
    const p = byId(id);
    if (!p || p.hidden) return go('#/search');
    const key = `${id}|${params.get('for') || ''}`;
    if (!drafts.has(key)) {
      drafts.set(key, { wants: [...p.wants], note: p.wantsNote || '', toFub: true, forId: params.get('for') || '', yes: false, all: false });
    }
    const draft = drafts.get(key);

    const who = h('section', { class: 'card' });
    const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Referral partners they want' });
    const action = h('div', { class: 'list' });

    function choose(forId) {
      draft.forId = forId;
      draft.yes = false;
      renderWho();
      renderAction();
    }

    function renderWho() {
      const requester = byId(draft.forId);
      const parts = [h('h2', null, '1. Say who wants to meet them')];
      if (requester) {
        const before = introBetween(id, requester.id);
        parts.push(h('div', { class: 'chosen' },
          h('div', null, h('div', { class: 'name' }, fullName(requester)), h('div', { class: 'meta' }, tradeLine(requester))),
          h('button', { type: 'button', class: 'link', onclick: () => choose('') }, 'Change')));
        parts.push(before
          ? h('div', { class: 'note warn' }, `You introduced these two on ${day(before.at)}.`)
          : check(`${firstName(p)} said yes`, draft.yes, (v) => { draft.yes = v; renderAction(); }));
      } else {
        const found = h('div', { class: 'pick' });
        const input = h('input', {
          type: 'search', autocomplete: 'off', placeholder: 'Type their name', 'aria-label': `Who wants to meet ${firstName(p)}?`,
          oninput: () => {
            const term = norm(input.value);
            const list = term.length < 2 ? [] : visible().filter((x) => x.id !== id && matches(x, term, new Set())).sort(byName).slice(0, 5);
            found.replaceChildren(...list.map((x) => h('button', { type: 'button', onclick: () => choose(x.id) },
              h('b', null, fullName(x)), ' ', h('span', { class: 'meta' }, tradeLine(x)))));
          },
        });
        parts.push(input, found, h('div', { class: 'hint' }, 'Just calling to ask? Skip to step 2.'));
      }
      who.replaceChildren(...parts);
    }

    function renderChips() {
      const ids = draft.all ? data.trades.map((t) => t.id) : [...new Set([...COMMON_WANTS, ...draft.wants])];
      chips.replaceChildren(
        ...ids.map((tid) => chip(label(tid), draft.wants.includes(tid), () => {
          draft.wants = draft.wants.includes(tid) ? draft.wants.filter((w) => w !== tid) : [...draft.wants, tid];
          renderChips();
          renderAction();
        })),
        h('button', { type: 'button', class: 'link', onclick: () => { draft.all = !draft.all; renderChips(); } }, draft.all ? 'Show fewer' : 'More choices'),
      );
    }

    // Returns false when there was nothing new to save.
    async function saveAnswers() {
      const changed = !sameList(draft.wants, p.wants) || draft.note.trim() !== (p.wantsNote || '');
      const unsent = draft.toFub && data.fub && (draft.wants.length || draft.note.trim());
      if (!changed && !unsent) return false;
      const out = await api('wants', { id, wants: draft.wants, note: draft.note, toFub: Boolean(draft.toFub && data.fub) });
      keepPerson(out.person);
      if (out.note === 'added') toast('Saved, and noted in Follow Up Boss.');
      else if (out.note === 'missing') toast(`Saved. ${firstName(p)} was not found in Follow Up Boss, so no note.`);
      else if (out.note === 'failed') toast('Saved, but the Follow Up Boss note did not go through.');
      else toast('Saved.');
      return true;
    }

    function renderAction() {
      const requester = byId(draft.forId);
      if (requester && !introBetween(id, requester.id)) {
        action.replaceChildren(
          h('button', {
            type: 'button', class: 'btn', disabled: !draft.yes,
            onclick: (e) => busy(e.currentTarget, async () => {
              await saveAnswers();
              drafts.delete(key);
              go(`#/intro/${requester.id}/${id}`);
            }),
          }, 'Next: send the group text'),
          ...(draft.yes ? [] : [h('div', { class: 'hint' }, `Tick "${firstName(p)} said yes" first.`)]),
        );
      } else {
        action.replaceChildren(h('button', {
          type: 'button', class: 'btn', disabled: !(draft.wants.length || draft.note.trim() || p.wants.length || p.wantsNote),
          onclick: (e) => busy(e.currentTarget, async () => {
            if (!(await saveAnswers())) toast('Already saved.');
            drafts.delete(key);
            render();
          }),
        }, 'Save what they said'));
      }
    }

    const note = h('input', {
      type: 'text', value: draft.note, maxlength: '500', 'aria-label': 'Anything else they said', placeholder: 'Anything else they said',
      oninput: () => { draft.note = note.value; renderAction(); },
    });
    const history = introsOf(id).map((i) => {
      const other = byId(i.a === id ? i.b : i.a);
      return other && h('div', { class: 'hint' }, `Introduced to ${fullName(other)} on ${day(i.at)}${i.outcome === 'met' ? ', and they met' : ''}.`);
    });
    const county = p.county && p.county !== 'Other' ? `${p.county} County` : '';

    screen(
      { tab: 'search', title: fullName(p), sub: [p.company, tradeLine(p), county].filter(Boolean).join(', '), back: ['Search', lastSearch] },
      dialable(p)
        ? h('a', { class: 'btn', href: `tel:+1${p.phone}` }, icon('phone'), `Call ${phoneText(p.phone)}`)
        : h('div', { class: 'note warn' }, 'No phone number yet. ', h('a', { href: `#/edit/${id}` }, 'Add one')),
      who,
      h('section', { class: 'card' },
        h('h2', null, '2. Ask them'),
        h('div', null, '"Who would be a great referral partner for you?"'),
        chips,
        note,
        data.fub
          ? check('Also note this in Follow Up Boss', draft.toFub, (v) => { draft.toFub = v; })
          : h('div', { class: 'hint' }, 'Follow Up Boss is not connected yet.')),
      action,
      openWants(p).slice(0, 3).map((want) => chainCard(p, want)),
      fillCard(p),
      history,
      h('a', { class: 'link', href: `#/edit/${id}` }, 'Edit their details'),
    );
    renderWho();
    renderChips();
    renderAction();
  }

  // ----- the group text -----

  function messageFor(a, b) {
    // Only the matchmaker's own words for a line of work go into the message.
    // A typed job title like "Owner" or "Sales" would read badly in a text.
    const tradeWords = (p) => (p.cats[0] ? noun(p.cats[0]) : '');
    const bTrade = tradeWords(b);
    const aTrade = tradeWords(a);
    const where = b.county && b.county !== 'Other' ? ` here in ${b.county}` : '';
    const bLine = b.company ? `${firstName(b)} is with ${b.company}${where}.`
      : bTrade ? `${firstName(b)} is ${an(bTrade)} ${bTrade}${where}.` : '';
    const looking = bTrade ? `looking for a great ${bTrade}` : 'looking to meet good people';
    let aLine = aTrade ? `${firstName(a)} is ${an(aTrade)} ${aTrade} who was ${looking}.` : `${firstName(a)} was ${looking}.`;
    if (aTrade && aTrade === bTrade) aLine = `${firstName(a)} was looking to meet another great ${bTrade}.`;
    return [
      `Hi ${firstName(a)} and ${firstName(b)}, I'd love for you two to meet.`,
      [bLine, aLine].filter(Boolean).join(' '),
      "I'll let you two take it from here.",
      data.user.name,
    ].join('\n');
  }

  function smsLink(people, text) {
    const numbers = people.map((p) => `+1${p.phone}`).join(',');
    const body = encodeURIComponent(text);
    return /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)
      ? `sms://open?addresses=${numbers}&body=${body}`
      : `sms:${numbers}?body=${body}`;
  }

  async function copy(text, done) {
    try {
      await navigator.clipboard.writeText(text);
      toast(done);
    } catch {
      toast('Copying is blocked here. Press and hold the text to copy it.');
    }
  }

  function introView(aId, bId) {
    const a = byId(aId);
    const b = byId(bId);
    if (!a || !b || a.hidden || b.hidden) return go('#/search');
    const before = introBetween(aId, bId);
    if (before) return go(link('intros', { done: before.id }));

    const message = h('textarea', { value: messageFor(a, b), 'aria-label': 'Group text message' });
    const opened = h('div', { class: 'note', hidden: true }, 'Your messaging app should open with both numbers and the message. Send it, then come back here.');
    const canText = dialable(a) && dialable(b);
    const mark = h('button', {
      type: 'button', class: 'btn alt',
      onclick: (e) => busy(e.currentTarget, async () => {
        const out = await api('intro', { a: aId, b: bId, saidYes: true });
        keepIntro(out.intro);
        loadedAt = 0;
        go(link('intros', { done: out.intro.id }));
      }),
    }, 'I sent it. Mark introduced');

    // A real link: phones open their messaging app from a tap on a link most reliably.
    const open = canText && h('a', {
      class: 'btn', href: smsLink([a, b], message.value),
      onclick: () => { opened.hidden = false; mark.className = 'btn teal'; },
    }, 'Open group text');
    if (open) message.addEventListener('input', () => { open.href = smsLink([a, b], message.value); });

    const row = (p) => h('section', { class: 'card' },
      h('div', { class: 'chosen' },
        h('div', null, h('div', { class: 'name' }, fullName(p)), h('div', { class: 'meta' }, dialable(p) ? phoneText(p.phone) : 'No phone number')),
        h('span', { class: 'tag' }, 'Said yes')));

    screen(
      { tab: 'search', title: 'Introduce them', back: ['Back', link(`person/${bId}`, { for: aId })] },
      row(a),
      row(b),
      h('label', { class: 'field' }, 'Group text', message),
      canText
        ? open
        : h('div', { class: 'note warn' }, 'Both need a phone number for a group text. ',
          h('a', { href: `#/edit/${dialable(a) ? bId : aId}` }, 'Add the missing one')),
      opened,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn alt', onclick: () => copy(message.value, 'Message copied.') }, 'Copy message'),
        canText && h('button', { type: 'button', class: 'btn alt', onclick: () => copy(`${a.phone}, ${b.phone}`, 'Both numbers copied.') }, 'Copy numbers')),
      mark,
      h('div', { class: 'hint' }, data.fub ? 'That adds a note to both of them in Follow Up Boss.' : 'Follow Up Boss is not connected yet, so no note will be added.'),
    );
  }

  // ----- introductions -----

  function noteLines(intro) {
    const people = [byId(intro.a), byId(intro.b)];
    if (intro.notes.every((n) => n === 'added')) return ['Noted in Follow Up Boss for both.'];
    if (intro.notes.every((n) => n === 'off')) return ['Follow Up Boss is not connected yet, so no note was added.'];
    const words = {
      added: 'noted in Follow Up Boss.',
      missing: 'not found in Follow Up Boss, so no note.',
      failed: 'the Follow Up Boss note did not go through.',
      off: 'no note, Follow Up Boss was not connected.',
      pending: 'the note is still being saved.',
    };
    return intro.notes.map((n, i) => `${people[i] ? fullName(people[i]) : 'One person'}: ${words[n] || words.failed}`);
  }

  const retryButton = (intro) => data.fub && intro.notes.some((n) => n !== 'added') && h('button', {
    type: 'button', class: 'link',
    onclick: (e) => busy(e.currentTarget, async () => {
      const out = await api('renote', { id: intro.id });
      keepIntro(out.intro);
      toast(out.intro.notes.every((n) => n === 'added') ? 'Noted in Follow Up Boss.' : 'Some notes still could not be added.');
      render();
    }),
  }, 'Try the Follow Up Boss note again');

  function meetCard(intro) {
    const a = byId(intro.a);
    const b = byId(intro.b);
    const answer = (met) => (e) => busy(e.currentTarget, async () => {
      const out = await api('outcome', { id: intro.id, met });
      keepIntro(out.intro);
      toast(!met ? 'OK. You will be asked again in two weeks.'
        : out.notes.length && out.notes.every((n) => n === 'added') ? 'Marked as met. Noted in Follow Up Boss.' : 'Marked as met.');
      render();
    });
    return h('section', { class: 'card' },
      h('h2', null, 'Did they meet?'),
      h('div', null, `${fullName(a)} and ${fullName(b)}`),
      h('div', { class: 'hint' }, `Introduced ${day(intro.at)}`),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn teal', onclick: answer(true) }, 'Yes, they met'),
        h('button', { type: 'button', class: 'btn alt', onclick: answer(false) }, 'Not yet')));
  }

  function introsView(params) {
    const all = data.intros.filter((i) => byId(i.a) && byId(i.b)).sort((x, y) => y.at.localeCompare(x.at));
    const done = all.find((i) => i.id === params.get('done'));
    const due = all.filter((i) => i.outcome === 'open' && Date.now() - Date.parse(i.at) >= 14 * DAY
      && (!i.remindAt || Date.parse(i.remindAt) <= Date.now())).slice(-3);

    const order = [
      ...(done ? [done.b, done.a] : []),
      ...visible().filter((p) => p.askedAt).sort((x, y) => y.askedAt.localeCompare(x.askedAt)).map((p) => p.id),
    ];
    const chain = [];
    for (const id of new Set(order)) {
      const person = byId(id);
      if (!person || person.hidden) continue;
      for (const want of openWants(person)) {
        if (chain.length < 4) chain.push(chainCard(person, want));
      }
    }

    screen(
      { tab: 'intros', title: 'Introductions' },
      done && h('div', { class: 'note' },
        h('b', null, `${firstName(byId(done.a))} and ${firstName(byId(done.b))} are introduced.`),
        noteLines(done).map((line) => h('div', null, line)),
        retryButton(done)),
      chain.length ? h('h2', { class: 'section-title' }, 'Keep it going') : null,
      chain,
      due.map(meetCard),
      all.length ? h('h2', { class: 'section-title' }, 'Recent') : null,
      all.slice(0, 30).map((i) => h('section', { class: 'card' },
        h('div', null, `${fullName(byId(i.a))} and ${fullName(byId(i.b))}`),
        h('div', { class: 'hint' }, `Introduced ${day(i.at)}${i.outcome === 'met' ? ', and they met' : ''}`),
        i !== done && retryButton(i))),
      !all.length && h('div', { class: 'empty' }, 'No introductions yet. Search for someone to call.'),
    );
  }

  // ----- more, add, edit -----

  async function syncAll() {
    let offset = 0;
    let added = 0;
    let updated = 0;
    for (let round = 0; round < 10; round += 1) {
      const out = await api('sync', { offset });
      added += out.added;
      updated += out.updated;
      if (!out.nextOffset) break;
      offset = out.nextOffset;
    }
    await load();
    toast(`Done. ${added} added, ${updated} filled in.`);
  }

  function moreView() {
    const last = data.sync ? `Last updated ${day(data.sync.at)}.` : 'Not updated yet.';
    screen(
      { tab: 'more', title: 'More', sub: `Signed in as ${data.user.name}` },
      h('a', { class: 'btn', href: '#/add' }, 'Add a person'),
      h('section', { class: 'card' },
        h('h2', null, 'Follow Up Boss'),
        h('div', { class: 'hint' }, `Brings in everyone tagged Power Plates. It never overwrites what you typed. ${last}`),
        data.fub
          ? h('button', {
            type: 'button', class: 'btn alt',
            onclick: (e) => busy(e.currentTarget, async () => { toast('Updating. This can take a few seconds.'); await syncAll(); render(); }),
          }, 'Update from Follow Up Boss')
          : h('div', { class: 'note warn' }, 'Follow Up Boss is not connected yet.')),
      h('div', { class: 'note' }, `${visible().length} people in the matchmaker.`),
      h('div', { class: 'hint' }, 'To keep this on your phone like an app: open your browser menu or Share button, then choose Add to Home Screen.'),
      h('button', {
        type: 'button', class: 'btn plain',
        onclick: (e) => busy(e.currentTarget, async () => { await api('logout', {}); data = null; loginView(); }),
      }, 'Sign out'),
    );
  }

  function formView(id) {
    const p = id ? byId(id) : null;
    if (id && !p) return go('#/search');
    const inputs = {};
    const field = (key, text, attrs = {}) => {
      inputs[key] = h('input', { type: 'text', value: p ? p[key] || '' : '', ...attrs });
      return h('label', { class: 'field' }, text, inputs[key]);
    };
    inputs.county = h('select', { value: p?.county || '' },
      h('option', { value: '' }, 'Not sure'),
      ['Pinellas', 'Hillsborough', 'Pasco', 'Other'].map((name) => h('option', { value: name }, name)));
    const submit = h('button', { type: 'submit', class: 'btn' }, 'Save');

    screen(
      { tab: id ? 'search' : 'more', title: id ? 'Edit details' : 'Add a person', back: id ? ['Back', `#/person/${id}`] : ['More', '#/more'] },
      h('form', {
        class: 'list',
        onsubmit: (e) => {
          e.preventDefault();
          busy(submit, async () => {
            const body = Object.fromEntries(Object.entries(inputs).map(([key, el]) => [key, el.value]));
            const out = await api('person', id ? { id, ...body } : body);
            keepPerson(out.person);
            toast('Saved.');
            go(`#/person/${out.person.id}`);
          });
        },
      },
      field('first', 'First name', { autocapitalize: 'words' }),
      field('last', 'Last name', { autocapitalize: 'words' }),
      field('phone', 'Phone', { type: 'tel', inputmode: 'tel' }),
      field('email', 'Email', { type: 'email', inputmode: 'email', autocapitalize: 'off' }),
      field('company', 'Company'),
      field('trade', 'Line of work', { placeholder: 'Interior designer' }),
      field('city', 'City'),
      h('label', { class: 'field' }, 'County', inputs.county),
      submit),
      id && h('button', {
        type: 'button', class: 'btn plain',
        onclick: (e) => {
          if (!window.confirm(`Remove ${fullName(p)} from the matchmaker? Follow Up Boss is not changed.`)) return;
          busy(e.currentTarget, async () => {
            await api('remove', { id });
            keepPerson({ ...p, hidden: true });
            toast('Removed.');
            go('#/search');
          });
        },
      }, 'Remove from the matchmaker'),
    );
  }

  // ----- sign-in and start-up -----

  function loginView(message) {
    const input = h('input', { type: 'password', name: 'passcode', autocomplete: 'current-password', autocapitalize: 'off', required: true });
    const problem = h('div', { class: 'note warn', hidden: !message }, message || '');
    const button = h('button', { type: 'submit', class: 'btn' }, 'Sign in');
    root.replaceChildren(h('form', {
      class: 'login',
      onsubmit: async (e) => {
        e.preventDefault();
        if (button.disabled) return;
        button.disabled = true;
        problem.hidden = true;
        try {
          await api('login', { passcode: input.value });
          data = null;
          listen();
          render();
        } catch (error) {
          problem.textContent = errorText(error);
          problem.hidden = false;
        } finally {
          button.disabled = false;
        }
      },
    },
    h('h1', null, 'Power Plates Matchmaker'),
    h('label', { class: 'field' }, 'Your passcode', input),
    problem,
    button));
  }

  function messageView(text) {
    root.replaceChildren(h('div', { class: 'login' },
      h('h1', null, 'Power Plates Matchmaker'),
      h('div', { class: 'note' }, text),
      h('button', { type: 'button', class: 'btn', onclick: () => location.reload() }, 'Try again')));
  }

  async function render() {
    const mine = ++turn;
    const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
    const [view = '', first, second] = path.split('/');
    const params = new URLSearchParams(query || '');
    const stale = Date.now() - loadedAt > 60000 && ['', 'search', 'intros'].includes(view);

    if (!data || stale) {
      try {
        await load();
      } catch (error) {
        if (error.code === 'signed_out') return;
        if (!data) return messageView('Could not load the list. Check your connection.');
      }
      if (mine !== turn) return;
    }

    if (view === 'person') personView(first, params);
    else if (view === 'intro') introView(first, second);
    else if (view === 'intros') introsView(params);
    else if (view === 'more') moreView();
    else if (view === 'add') formView();
    else if (view === 'edit') formView(first);
    else searchView(params);
    window.scrollTo(0, 0);
  }

  function listen() {
    if (listening) return;
    listening = true;
    window.addEventListener('hashchange', render);
  }

  async function start() {
    let status;
    try {
      status = await api('status');
    } catch {
      return messageView('Could not reach the matchmaker. Check your connection.');
    }
    if (!status.ready) return messageView('The matchmaker is not switched on yet. It needs a passcode saved in the website settings.');
    if (!status.user) return loginView();
    listen();
    render();
  }

  start();
})();
