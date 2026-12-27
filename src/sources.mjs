// Job sources the panel can set up: which keys each one needs, whether it is on,
// and a small test. Key values stay in .env and are never returned, only whether
// they are set. A test calls that source's own official API and nothing else.
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { paths } from './config.mjs';
import { editProfile } from './home.mjs';
import { BOARDS, ENGINES } from './scan/boards.mjs';
import { classifyFailure } from './worker.mjs';

export const SOURCES = {
  euraxess: { label: 'Euraxess', keys: [], site: 'https://euraxess.ec.europa.eu', caution: true },
  jobtech: { label: 'JobTech (Sweden)', keys: [], site: 'https://jobtechdev.se' },
  daad: { label: 'DAAD PhDGermany', keys: [], site: 'https://www2.daad.de/deutschland/promotion/phd/en/', extra: { academic: true } },
  jobrxiv: { label: 'jobRxiv', keys: [], site: 'https://jobrxiv.org', extra: { academic: true } },
  phdfinder: { label: 'PhDFinder', keys: [], site: 'https://phdfinder.com', extra: { academic: true } },
  pasteur: { label: 'Institut Pasteur', keys: [], site: 'https://research.pasteur.fr/en/jobs/', noTerms: true, extra: { academic: true } },
  francetravail: { label: 'France Travail', keys: ['FRANCE_TRAVAIL_CLIENT_ID', 'FRANCE_TRAVAIL_CLIENT_SECRET'], site: 'https://francetravail.io' },
  adzuna: { label: 'Adzuna', keys: ['ADZUNA_APP_ID', 'ADZUNA_APP_KEY'], site: 'https://developer.adzuna.com', extra: { countries: ['fr'] } },
  jooble: { label: 'Jooble', keys: ['JOOBLE_API_KEY'], site: 'https://jooble.org/api/about', extra: { locations: ['France'] } },
  careerjet: { label: 'Careerjet', keys: ['CAREERJET_AFFID'], site: 'https://www.careerjet.com/partners', extra: { locales: ['fr_FR'] } },
  brave: { label: 'Brave Search', keys: ['BRAVE_API_KEY'], site: 'https://api.search.brave.com', search: true },
  mojeek: { label: 'Mojeek', keys: ['MOJEEK_API_KEY'], site: 'https://www.mojeek.com/services/search/web-search-api/', search: true },
  searxng: { label: 'SearXNG', keys: ['SEARXNG_URL'], site: 'https://docs.searxng.org', search: true },
};

// Which countries the general job boards cover, and how each one names them.
const ADZUNA = ['at', 'au', 'be', 'ca', 'ch', 'de', 'es', 'fr', 'gb', 'in', 'it', 'nl', 'nz', 'pl', 'sg', 'us'];
const CAREERJET = { at: 'de_AT', au: 'en_AU', be: 'fr_BE', ca: 'en_CA', ch: 'de_CH', cz: 'cs_CZ', de: 'de_DE', dk: 'da_DK', es: 'es_ES', fi: 'fi_FI', fr: 'fr_FR', gb: 'en_GB', hk: 'en_HK', ie: 'en_IE', in: 'en_IN', it: 'it_IT', jp: 'ja_JP', kr: 'ko_KR', lu: 'fr_LU', nl: 'nl_NL', no: 'no_NO', nz: 'en_NZ', pl: 'pl_PL', pt: 'pt_PT', se: 'sv_SE', sg: 'en_SG', us: 'en_US' };
export const COUNTRIES = Object.keys(CAREERJET);
const countryName = (cc) => new Intl.DisplayNames(['en'], { type: 'region' }).of(cc.toUpperCase());
const placesFor = {
  adzuna: (list) => ({ countries: list.filter((c) => ADZUNA.includes(c)) }),
  jooble: (list) => ({ locations: list.map(countryName) }),
  careerjet: (list) => ({ locales: list.map((c) => CAREERJET[c]) }),
};

/**
 * Where to look for jobs: used by the boards that search one country at a time.
 * With no country chosen they go back to France. A board that covers none of the
 * chosen countries is turned off, and on again when one of them is covered.
 * Returns the names of the boards turned off now.
 */
export function setCountries(home, input) {
  if (!Array.isArray(input)) throw new Error('countries must be a list');
  const list = [...new Set(input.map((c) => String(c).toLowerCase()))];
  const odd = list.find((c) => !COUNTRIES.includes(c));
  if (odd) throw new Error(`unknown country "${odd}"`);
  const closed = [];
  editProfile(home, (raw) => {
    raw.sources = { ...raw.sources, countries: list };
    for (const b of raw.sources.boards || []) {
      if (!placesFor[b.provider]) continue;
      const places = list.length ? placesFor[b.provider](list) : SOURCES[b.provider].extra;
      if (Object.values(places)[0].length) {
        Object.assign(b, places);
        if (b.off === 'countries') { delete b.off; delete b.enabled; }
      } else if (b.enabled !== false) { Object.assign(b, { enabled: false, off: 'countries' }); closed.push(b.name); }
    }
  }, { backup: false }); // one press per country, easily changed back
  return closed;
}

// The countries a board searches now, as codes where the panel can name them.
const placesOf = (b) => (b?.countries || b?.locales?.map((l) => l.slice(-2).toLowerCase()) || b?.locations?.map((n) => COUNTRIES.find((c) => countryName(c) === n) || n) || []);

const boardOf = (profile, id) => (profile.sources?.boards || []).find((b) => b.provider === id) || null;

/** What the panel shows. Keywords written per language are not editable there. */
export function sourceState(profile, scans = {}) {
  return Object.entries(SOURCES).map(([id, s]) => {
    const keys = s.keys.map((name) => ({ name, set: Boolean(process.env[name]) }));
    const board = boardOf(profile, id);
    const queries = (profile.sources?.portals?.searchQueries || []).filter((q) => q.enabled !== false).length;
    return {
      id, label: s.label, site: s.site, keys, search: Boolean(s.search), queries: s.search ? queries : undefined,
      academic: Boolean(s.extra?.academic), noTerms: Boolean(s.noTerms), caution: Boolean(s.caution),
      ready: keys.every((k) => k.set),
      places: placesFor[id] ? placesOf(board || s.extra) : [],
      off: board?.enabled === false && board.off === 'countries',
      last: (board && scans[`${id}|${board.name}`]) || null,
      on: s.search ? keys.every((k) => k.set) && queries > 0 : Boolean(board) && board.enabled !== false,
      keywords: Array.isArray(board?.keywords) ? board.keywords : [],
      multi: Boolean(board?.keywords) && !Array.isArray(board.keywords),
    };
  });
}

/**
 * How each source did when it was last scanned, by provider and name:
 * { "daad|DAAD PhDGermany": { at, found, kept, error } }. A scan of one source
 * does not hide the others, so the newest result of each is looked up.
 */
export function lastScans(inboxDir, files = 12) {
  const out = {};
  if (!existsSync(inboxDir)) return out;
  const stampOf = (f) => Number(f.match(/-(\d{10,})\.json$/)?.[1] || 0);
  for (const kind of ['boards', 'portals']) {
    const names = readdirSync(inboxDir).filter((f) => f.startsWith(`${kind}-`) && stampOf(f)).sort((a, b) => stampOf(b) - stampOf(a)).slice(0, files);
    for (const f of names) {
      let scan;
      try { scan = JSON.parse(readFileSync(join(inboxDir, f), 'utf8')); } catch { continue; } // a half-written file must not break the panel
      for (const c of Array.isArray(scan?.perCompany) ? scan.perCompany : []) out[`${c.provider}|${c.company}`] ??= { kind, name: String(c.company), at: scan.scannedAt, found: c.found || 0, kept: c.kept || 0, error: c.error ? String(c.error).slice(0, 300) : null };
    }
  }
  return out;
}

/** Sources that are still switched on and failed the last time they were read. */
export function brokenSources(profile, scans) {
  const on = new Set([...(profile.sources?.boards || []).map((b) => [b, b.provider]), ...(profile.sources?.portals?.companies || []).map((c) => [c, c.provider])].filter(([x]) => x.enabled !== false).map(([x, p]) => `${p}|${x.name}`));
  return Object.entries(scans).filter(([k, v]) => v.error && on.has(k)).map(([, { name, at, error }]) => ({ name, at, error }));
}

/** Turn a board on or off and set its keywords. Everything else in the profile stays. */
export function updateSource(home, { id, on, keywords }) {
  const s = SOURCES[id];
  if (!s || s.search) throw new Error(`"${id}" cannot be set up here`);
  const file = paths(home).profile;
  const raw = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  raw.sources ||= {};
  raw.sources.boards ||= [];
  const words = (keywords || []).map((k) => String(k).trim()).filter(Boolean).slice(0, 12);
  let board = raw.sources.boards.find((b) => b.provider === id);
  if (!board) {
    if (on && !words.length && !s.noTerms) throw new Error('enter at least one search term');
    if (!on) return;
    board = { name: s.label, provider: id, ...s.extra };
    raw.sources.boards.push(board);
  }
  if (on && placesFor[id] && raw.sources.countries?.length) {
    const places = placesFor[id](raw.sources.countries);
    if (!Object.values(places)[0].length) throw new Error(`${s.label} does not cover the countries you chose`);
    Object.assign(board, places);
  }
  if (words.length && !(board.keywords && !Array.isArray(board.keywords))) board.keywords = words;
  delete board.off;
  if (on) delete board.enabled; else board.enabled = false;
  copyFileSync(file, `${file.replace(/\.json$/, '')}.backup-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}.json`);
  writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`);
}

// One request is enough for a test: the first term in the first place.
function firstOnly(board) {
  const first = (v) => (Array.isArray(v) ? v.slice(0, 1) : v);
  const kw = board.keywords;
  const keywords = Array.isArray(kw) ? kw.slice(0, 1) : Object.fromEntries(Object.entries(kw || {}).map(([k, v]) => [k, first(v)]));
  return { ...board, keywords, countries: first(board.countries), locations: first(board.locations), locales: first(board.locales), maxPages: 1 };
}

/** One small live request. Returns { ok, found } or { ok: false, reason, detail }. */
export async function testSource(profile, id) {
  const s = SOURCES[id];
  if (!s) throw new Error(`unknown source "${id}"`);
  try {
    if (s.search) return { ok: true, found: (await ENGINES[id]('internship', { count: 1 })).length };
    const board = boardOf(profile, id) || { name: s.label, provider: id, keywords: ['internship'], ...s.extra };
    return { ok: true, found: (await BOARDS[id](firstOnly(board))).length };
  } catch (e) {
    return { ok: false, reason: e.config ? 'key' : classifyFailure(e.message), detail: e.message };
  }
}
