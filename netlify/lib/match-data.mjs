// Power Plates Matchmaker: the data rules (lines of work, counties, phone
// numbers, and how contacts from different places get merged).

export const COUNTIES = ['Pinellas', 'Hillsborough', 'Pasco', 'Other'];

// Lines of work. `words` are regular expression pieces matched at the start of
// a word. The same list is sent to the phone so searching works the same way.
export const TRADES = [
  ['realtor', 'Real estate agent', ['realtor', 'realty', 'real ?estate(?! (attorney|law|photo|invest|apprais|inspect|title|lend|market))', 'broker associate', 'listing agent', 'keller williams', 're/?max', 'coldwell', 'commercial re\\b']],
  ['lender', 'Lender', ['lender', 'lener', 'lending', 'mortgage', 'loan', 'home loans']],
  ['title', 'Title company', ['titles?\\b', 'escrow', 'closing agent']],
  ['insurance', 'Insurance agent', ['insur', 'adjuster', 'medicare']],
  ['inspector', 'Home inspector', ['inspect']],
  ['builder', 'Home builder', ['home ?build', 'builder', 'custom homes']],
  ['architect', 'Architect', ['architect']],
  ['contractor', 'Contractor', ['contractor', 'handy ?man', 'remodel', 'renovat', 'construction', 'restoration', 'carpent']],
  ['roofer', 'Roofer', ['roof']],
  ['painter', 'Painter', ['paint(er|ers|ing)?\\b']],
  ['flooring', 'Flooring', ['floor', 'tiles?\\b', 'tiling', 'hardwood']],
  ['cabinets', 'Cabinets and countertops', ['cabinet', 'counter ?top', 'granite', 'closets?\\b']],
  ['windows', 'Windows and doors', ['window', 'doors?\\b', 'shutter', 'blinds']],
  ['hvac', 'HVAC', ['hvac', 'air condition', 'heating', 'cooling', 'a/c']],
  ['plumber', 'Plumber', ['plumb']],
  ['electrician', 'Electrician', ['electric']],
  ['solar', 'Solar', ['solar']],
  ['pool', 'Pool service', ['pools?\\b']],
  ['pest', 'Pest control', ['pest', 'termite', 'exterminat']],
  ['cleaning', 'Cleaning service', ['clean', 'janitor', 'maids?\\b', 'pressure wash', 'soft wash']],
  ['landscaper', 'Landscaper', ['landscap', 'lawn', 'tree (service|care)', 'irrigat']],
  ['mover', 'Mover', ['moving\\b', 'movers?\\b', 'relocat', 'junk', 'storage']],
  ['interior', 'Interior designer', ['interior', 'decorat', 'decor\\b']],
  ['stager', 'Home stager', ['stag(er|ers|ing)\\b']],
  ['furniture', 'Furniture store', ['furniture', 'mattress']],
  ['propmanager', 'Property manager', ['property manag']],
  ['appraiser', 'Appraiser', ['apprais']],
  ['security', 'Security and smart home', ['security', 'alarm', 'smart home']],
  ['attorney', 'Attorney', ['attorney', 'lawyer', 'law\\b', 'legal', 'estate planning']],
  ['accountant', 'Accountant', ['cpa\\b', 'account(ant|ing)', 'bookkeep', 'tax']],
  ['financial', 'Financial advisor', ['financial (advis|plan|consult|service)', 'finacnial', 'wealth', 'invest', 'retirement', 'annuit', 'edward jones']],
  ['banker', 'Banker', ['bank', 'credit union']],
  ['marketing', 'Marketing', ['marketing', 'advertis', 'social media', 'seo\\b', 'branding', 'public relations', 'publicist']],
  ['design', 'Web and graphic design', ['web ?(design|site|develop)', 'graphic']],
  ['tech', 'IT and technology', ['it (services|consult|support)', 'information tech', 'tech(nology)?\\b', 'software', 'computer', 'cyber']],
  ['photo', 'Photographer or video', ['photo', 'video', 'drone']],
  ['print', 'Printing and signs', ['print', 'signs?\\b', 'signage', 'apparel', 'embroider', 'promo', 'screen ?print', 'engrav']],
  ['health', 'Health and wellness', ['health', 'wellness', 'chiropract', 'massage', 'therap', 'medical', 'medicine', 'dentist', 'dental', 'nurs(e|ing)\\b', 'doctor', 'physician', 'chrio', 'holistic', 'healing']],
  ['fitness', 'Fitness', ['fitness', 'gym\\b', 'personal train', '^trainer$', 'stretch', 'yoga', 'pilates']],
  ['beauty', 'Beauty', ['salon', 'hair', 'beauty', 'barber', 'spa\\b', 'esthet', 'ethistic', 'li?y?po', 'skin ?care', 'lash', 'nails?\\b', 'cosmet']],
  ['food', 'Food and drink', ['restaurant', 'food', 'cater', 'chef', 'baker', 'coffee', 'cafe', 'brew', 'bar\\b', 'winery', 'wine\\b', 'distill']],
  ['events', 'Events', ['events?\\b', 'wedding', 'dj\\b', 'party']],
  ['florist', 'Florist', ['flor(ist|al)', 'flowers']],
  ['pets', 'Pet services', ['pets?\\b', 'veterinar', 'dog', 'groom']],
  ['travel', 'Travel advisor', ['travel', 'cruise']],
  ['coach', 'Coach or consultant', ['coach', 'consult']],
  ['auto', 'Auto services', ['auto(motive|mobile)?\\b', 'car (dealer|wash|sales)', 'mechanic', 'detailing', 'tires?\\b']],
  ['education', 'Education', ['school', 'tutor', 'educat', 'teacher', 'academy']],
  ['nonprofit', 'Nonprofit', ['non-?profit', 'charit', 'foundation']],
  ['retail', 'Retail shop', ['retail', 'boutique', 'shop\\b', 'store\\b']],
  ['author', 'Author or podcaster', ['author', 'podcast']],
  ['staffing', 'Staffing and HR', ['staffing', 'recruit', 'human resources', 'payroll']],
].map(([id, label, words]) => ({ id, label, words }));

const TRADE_IDS = new Set(TRADES.map((t) => t.id));
const MATCHERS = TRADES.map((t) => ({ id: t.id, re: new RegExp(`\\b(?:${t.words.join('|')})`, 'i') }));

// The broad "industry" answers from the website's directory form that are
// specific enough to count as a line of work.
const INDUSTRY_FALLBACK = {
  'real estate': 'realtor',
  insurance: 'insurance',
  legal: 'attorney',
  'health & wellness': 'health',
  'marketing & advertising': 'marketing',
  'food & beverage': 'food',
  retail: 'retail',
  technology: 'tech',
  consulting: 'coach',
  nonprofit: 'nonprofit',
};

function tradesInText(text) {
  if (!text) return [];
  return MATCHERS.filter((m) => m.re.test(text)).map((m) => m.id).slice(0, 3);
}

// What someone says they do wins over their company name, which wins over the
// broad industry answer.
export function categorize(person) {
  const fromTrade = tradesInText(person.trade);
  if (fromTrade.length) return fromTrade;
  const fromCompany = tradesInText(person.company);
  if (fromCompany.length) return fromCompany;
  const fallback = INDUSTRY_FALLBACK[String(person.industry || '').trim().toLowerCase()];
  return fallback ? [fallback] : [];
}

const CITY_COUNTY = {};
const addCities = (county, list) => list.split(',').forEach((city) => { CITY_COUNTY[city.trim()] = county; });
addCities('Pinellas', 'clearwater,clearwater beach,st petersburg,saint petersburg,st pete,st pete beach,saint pete beach,largo,dunedin,palm harbor,tarpon springs,oldsmar,safety harbor,seminole,pinellas park,belleair,belleair bluffs,belleair beach,indian rocks beach,indian shores,treasure island,madeira beach,redington beach,redington shores,north redington beach,gulfport,south pasadena,kenneth city,east lake,crystal beach,ozona,feather sound');
addCities('Hillsborough', 'tampa,brandon,riverview,plant city,temple terrace,apollo beach,sun city center,ruskin,valrico,seffner,lithia,carrollwood,westchase,citrus park,gibsonton,wimauma,thonotosassa,dover');
addCities('Pasco', 'new port richey,port richey,trinity,holiday,land o lakes,wesley chapel,zephyrhills,dade city,hudson,san antonio,bayonet point,shady hills');
addCities('Other', 'bradenton,sarasota,orlando,lakeland,spring hill,brooksville,venice,naples,miami,jacksonville,winter park');

const zipSet = (list) => new Set(list.split(','));
const PINELLAS_ZIPS = zipSet('34660,34677,34681,34682,34683,34684,34685,34688,34689,34695,34697,34698');
const HILLSBOROUGH_ZIPS = zipSet('33510,33511,33527,33534,33547,33563,33564,33565,33566,33567,33569,33570,33572,33573,33578,33579,33584,33592,33594,33595,33596');
const PASCO_ZIPS = zipSet('33523,33525,33540,33541,33542,33543,33544,33545,33576,34637,34638,34639,34652,34653,34654,34655,34667,34668,34669,34690,34691');

export function countyFor(city, zip) {
  const z = String(zip || '').trim().slice(0, 5);
  if (/^\d{5}$/.test(z)) {
    if (z.startsWith('337') || PINELLAS_ZIPS.has(z)) return 'Pinellas';
    if (z.startsWith('336') || HILLSBOROUGH_ZIPS.has(z)) return 'Hillsborough';
    if (PASCO_ZIPS.has(z)) return 'Pasco';
  }
  const key = String(city || '')
    .toLowerCase()
    .replace(/,.*$/, '')
    .replace(/\b(fl|florida)\b/g, '')
    .replace(/[.']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return CITY_COUNTY[key] || '';
}

// Ten digit US numbers are stored as plain digits. Anything else is kept as
// typed so nothing is lost.
export function cleanPhone(raw) {
  const text = String(raw || '').trim();
  let digits = text.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  return digits.length === 10 ? digits : text.slice(0, 40);
}

export const cleanEmail = (raw) => {
  const text = String(raw || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? text.slice(0, 160) : '';
};

const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

const LIMITS = { first: 60, last: 60, company: 120, trade: 120, industry: 80, city: 60, zip: 10 };

// The editable fields, tidied. Only the fields that are present are returned.
export function cleanFields(input) {
  const out = {};
  for (const [key, max] of Object.entries(LIMITS)) {
    if (input[key] !== undefined) out[key] = clip(input[key], max);
  }
  if (input.phone !== undefined) out.phone = cleanPhone(input.phone);
  if (input.email !== undefined) out.email = cleanEmail(input.email);
  if (input.county !== undefined) out.county = COUNTIES.includes(input.county) ? input.county : '';
  return out;
}

export function cleanWants(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((id) => TRADE_IDS.has(id)))].slice(0, 12);
}

export function newPerson(input, { id, source, at }) {
  const fields = cleanFields(input);
  const person = {
    id,
    first: '', last: '', phone: '', email: '', company: '', trade: '', industry: '', city: '', zip: '', county: '',
    ...fields,
    wants: [],
    wantsNote: '',
    askedAt: '',
    fubId: input.fubId ? Number(input.fubId) : null,
    hidden: false,
    source,
    createdAt: at,
    updatedAt: at,
  };
  if (!person.county) person.county = countyFor(person.city, person.zip);
  return person;
}

const lower = (s) => String(s || '').trim().toLowerCase();
const tenDigits = (p) => (/^\d{10}$/.test(p || '') ? p : '');

function sameFirstName(a, b) {
  const x = lower(a);
  const y = lower(b);
  if (!x || !y) return true;
  return x === y || (x.length >= 3 && y.startsWith(x)) || (y.length >= 3 && x.startsWith(y));
}

// Finds the person an incoming contact already is, if any. Shared emails and
// phones (couples, business lines) only count when the names also fit.
function findExisting(index, incoming) {
  if (incoming.fubId && index.fub.has(incoming.fubId)) return index.fub.get(incoming.fubId);
  const free = (p) => !incoming.fubId || !p.fubId || p.fubId === incoming.fubId;

  // Couples often share an email and a last name, so first names must fit.
  if (incoming.email) {
    const hit = (index.email.get(incoming.email) || []).find((p) => free(p) && sameFirstName(p.first, incoming.first));
    if (hit) return hit;
  }
  const phone = tenDigits(incoming.phone);
  if (phone) {
    const hit = (index.phone.get(phone) || []).find((p) => free(p) && sameFirstName(p.first, incoming.first));
    if (hit) return hit;
  }
  if (lower(incoming.first) && lower(incoming.last)) {
    return (index.name.get(`${lower(incoming.first)} ${lower(incoming.last)}`) || []).find((p) => {
      const emailClash = p.email && incoming.email && p.email !== incoming.email;
      const phoneClash = tenDigits(p.phone) && phone && p.phone !== phone;
      return free(p) && !emailClash && !phoneClash;
    }) || null;
  }
  return null;
}

function indexPerson(index, p) {
  const push = (map, key) => { if (key) map.set(key, [...(map.get(key) || []), p]); };
  if (p.fubId) index.fub.set(p.fubId, p);
  push(index.email, p.email);
  push(index.phone, tenDigits(p.phone));
  if (p.first && p.last) push(index.name, `${lower(p.first)} ${lower(p.last)}`);
}

// Adds new contacts and fills in blanks on existing ones. Nothing anyone has
// already typed is ever overwritten, and removed people stay removed.
export function mergeContacts(people, incoming, { makeId, source, at }) {
  const index = { fub: new Map(), email: new Map(), phone: new Map(), name: new Map() };
  people.forEach((p) => indexPerson(index, p));
  let added = 0;
  let updated = 0;

  for (const raw of incoming) {
    const contact = newPerson(raw, { id: '', source, at });
    if (!contact.first && !contact.last && !contact.email && !tenDigits(contact.phone)) continue;
    const match = findExisting(index, contact);
    if (!match) {
      contact.id = makeId();
      people.push(contact);
      indexPerson(index, contact);
      added += 1;
      continue;
    }
    let changed = false;
    for (const key of ['first', 'last', 'phone', 'email', 'company', 'trade', 'industry', 'city', 'zip', 'county', 'fubId']) {
      if (!match[key] && contact[key]) { match[key] = contact[key]; changed = true; }
    }
    if (changed) {
      match.updatedAt = at;
      updated += 1;
      indexPerson(index, match);
    }
  }
  return { added, updated };
}
