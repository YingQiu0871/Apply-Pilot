// Company career-site scan through the public JSON/HTML feeds that applicant
// tracking systems expose to their own search pages. No login, no API key.
//
// profile.sources.portals = {
//   keywords: ["stage", "internship", "stagiaire"],      // sent to boards that support search
//   titleFilter: { positive: ["stage + formulation", "internship"], negative: ["word:RH", "sales"] },
//   locationFilter: { allow: ["France", "Germany"], deny: ["Netherlands"] },
//   maxAgeDays: 14,
//   companies: [
//     { name: "Example", url: "https://example.wd3.myworkdayjobs.com/en-US/Careers", provider: "workday" },
//     { name: "Example", url: "https://jobs.example.com", provider: "successfactors", locales: ["en_US", "fr_FR"] },
//     { name: "Example", url: "https://careers.example.com/global/en", provider: "phenom", phenom: { urlPrefix: "global/en", selectedFields: { country: ["France"] } } },
//     { name: "Example", url: "https://example.eightfold.ai/careers?domain=example.com", provider: "eightfold" },
//     { name: "Example", url: "https://careers.smartrecruiters.com/Example", provider: "smartrecruiters" },
//     { name: "Example", url: "https://example.jobs.personio.de", provider: "personio" },
//     { name: "Example", url: "https://careers.example.com", provider: "websearch", query: "site:careers.example.com internship" }
//   ]
// }
// Boards change. Every provider fails soft: errors are collected, never thrown.
import { join } from 'node:path';
import { localDate } from '../config.mjs';
import { inLanes, siteOf } from './lanes.mjs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const decode = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(n)).replace(/\s+/g, ' ').trim();
const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'job';

async function request(url, { method = 'GET', body, json = true, timeout = 30000 } = {}) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(url, {
        method, signal: ctl.signal,
        headers: { 'user-agent': UA, accept: json ? 'application/json' : 'text/html,*/*', ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { fatal: true });
      return json ? await res.json() : await res.text();
    } catch (e) {
      if (e.fatal || attempt === 2) throw e;
      await sleep(800 * (attempt + 1));
    } finally { clearTimeout(t); }
  }
  return null;
}

// ---- providers -----------------------------------------------------------

async function workday(c, kw) {
  const u = new URL(c.url);
  const tenant = c.tenant || u.hostname.split('.')[0];
  const parts = u.pathname.split('/').filter((p) => p && !/^[a-z]{2}-[A-Za-z]{2}$/.test(p));
  const site = c.site || parts[0];
  if (!site) throw new Error('cannot read the Workday site name from url');
  const api = `${u.origin}/wday/cxs/${tenant}/${site}/jobs`;
  const out = new Map();
  for (const searchText of kw.length ? kw : ['']) {
    for (let page = 0; page < (c.maxPages || 10); page += 1) {
      const data = await request(api, { method: 'POST', body: { appliedFacets: {}, limit: 20, offset: page * 20, searchText } });
      const posts = data?.jobPostings || [];
      for (const j of posts) {
        if (!j.externalPath) continue;
        out.set(j.externalPath, { title: j.title, url: `${u.origin}/en-US/${site}${j.externalPath}`, location: j.locationsText || '', posted: j.postedOn || '' });
      }
      if (posts.length < 20) break;
      await sleep(250);
    }
  }
  return [...out.values()];
}

async function smartrecruiters(c, kw) {
  const id = c.companyId || new URL(c.url).pathname.split('/').filter(Boolean)[0];
  const out = new Map();
  for (const q of kw.length ? kw : ['']) {
    for (let offset = 0; offset < (c.maxPages || 5) * 100; offset += 100) {
      const data = await request(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(id)}/postings?limit=100&offset=${offset}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
      const rows = data?.content || [];
      for (const j of rows) out.set(j.id, { title: j.name, url: `https://jobs.smartrecruiters.com/${id}/${j.id}`, location: [j.location?.city, j.location?.country].filter(Boolean).join(', '), posted: j.releasedDate || '' });
      if (rows.length < 100) break;
    }
  }
  return [...out.values()];
}

async function eightfold(c, kw) {
  const u = new URL(c.url);
  const domain = c.domain || u.searchParams.get('domain');
  const out = new Map();
  for (const query of kw.length ? kw : ['']) {
    for (let page = 0; page < (c.maxPages || 30); page += 1) {
      const qs = new URLSearchParams({ start: String(page * 10), num: '10' });
      if (domain) qs.set('domain', domain);
      if (query) qs.set('query', query);
      const data = await request(`${u.origin}/api/apply/v2/jobs?${qs}`);
      const rows = data?.positions || [];
      for (const j of rows) {
        out.set(j.id, { title: j.posting_name || j.name, url: j.canonicalPositionUrl || `${u.origin}/careers/job/${j.id}`, location: j.location || (j.locations || []).join('; '), posted: j.t_create ? new Date(j.t_create * 1000).toISOString().slice(0, 10) : '' });
      }
      if (rows.length < 10) break;
      await sleep(250);
    }
  }
  return [...out.values()];
}

async function phenom(c, kw) {
  const u = new URL(c.url);
  const cfg = { lang: 'en_global', country: 'global', urlPrefix: 'global/en', selectedFields: {}, ...(c.phenom || {}) };
  const out = new Map();
  for (const keywords of kw.length ? kw : ['']) {
    for (let page = 0; page < (c.maxPages || 10); page += 1) {
      const data = await request(`${u.origin}/widgets`, {
        method: 'POST',
        body: {
          lang: cfg.lang, deviceType: 'desktop', country: cfg.country, pageName: 'search-results', ddoKey: 'refineSearch',
          sortBy: '', subsearch: '', from: page * 100, jobs: true, counts: true, all_fields: ['category', 'country', 'city'],
          size: 100, clearAll: false, jdsource: 'facets', isSliderEnable: false, pageId: 'page10', siteType: 'external',
          keywords, global: cfg.country === 'global', selected_fields: cfg.selectedFields, locationData: {},
        },
      });
      const rows = data?.refineSearch?.data?.jobs || [];
      for (const j of rows) {
        if (!j.jobId) continue;
        out.set(j.jobId, { title: decode(j.title), url: `${u.origin}/${cfg.urlPrefix}/job/${j.jobId}/${slug(decode(j.title))}`, location: j.location || [j.city, j.country].filter(Boolean).join(', '), posted: (j.postedDate || '').slice(0, 10) });
      }
      if (rows.length < 100) break;
      await sleep(250);
    }
  }
  return [...out.values()];
}

async function successfactors(c, kw) {
  const origin = new URL(c.api || c.url).origin;
  const out = new Map();
  // Older Recruiting Marketing sites: HTML tile fragment.
  for (const q of kw.length ? kw : ['']) {
    let startrow = 0;
    for (let page = 0; page < (c.maxPages || 8); page += 1) {
      const html = await request(`${origin}/tile-search-results/?q=${encodeURIComponent(q)}&startrow=${startrow}`, { json: false });
      const tiles = [...String(html).matchAll(/<li[^>]*class="[^"]*job-tile[^"]*"[^>]*data-url="([^"]+)"[^>]*>([\s\S]*?)<\/li>/g)];
      for (const [, path, inner] of tiles) {
        const title = decode((inner.match(/<a[^>]*class="[^"]*jobTitle-link[^"]*"[^>]*>([\s\S]*?)<\/a>/) || inner.match(/<a[^>]*>([\s\S]*?)<\/a>/) || [])[1]);
        // Field values sit in "...-section-location-value" / "...-section-date-value"; the label span before them is not data.
        const field = (name) => decode((inner.match(new RegExp(`id="[^"]*section-${name}-value"[^>]*>([\\s\\S]*?)</div>`)) || [])[1]);
        const href = path.replace(/&amp;/g, '&');
        if (title) out.set(href, { title, url: origin + href, location: field('location'), posted: field('date') });
      }
      if (!tiles.length) break;
      startrow += tiles.length;
      await sleep(250);
    }
  }
  if (out.size) return [...out.values()];
  // Newer Career Site Builder sites: JSON search API, gated by locale.
  for (const locale of c.locales || ['en_US', 'fr_FR', 'de_DE', 'en_GB']) {
    for (const keywords of kw.length ? kw : ['']) {
      for (let pageNumber = 0; pageNumber < (c.maxPages || 10); pageNumber += 1) {
        let data;
        try { data = await request(`${origin}/services/recruiting/v1/jobs`, { method: 'POST', body: { keywords, locale, location: '', pageNumber, sortBy: 'recent' } }); } catch (e) {
          // A locale the tenant does not publish in fails with 4xx; anything else is a real error worth reporting.
          if (!/HTTP 4\d\d/.test(e.message)) throw new Error(`SuccessFactors search API: ${e.message}`);
          break;
        }
        const rows = data?.jobSearchResult || [];
        for (const { response: j } of rows) {
          if (!j?.id) continue;
          out.set(String(j.id), { title: decode(j.unifiedStandardTitle), url: `${origin}/job/${j.unifiedUrlTitle}/${j.id}-${locale}`, location: (j.jobLocationShort || []).map(decode).join('; '), posted: j.unifiedStandardStart || '' });
        }
        if (rows.length < 10) break;
        await sleep(250);
      }
    }
  }
  return [...out.values()];
}

// A site that has moved answers with an ordinary page. That is a fault to report, not "0 found".
export function isFeed(xml, tags = 'rss|rdf:RDF|feed|item') {
  if (!new RegExp(`<(${tags})[\\s/>]`, 'i').test(String(xml))) throw new Error('the site sent a web page instead of its job feed; it may have moved or be under repair');
}

async function personio(c) {
  const origin = new URL(c.url).origin;
  const xml = await request(`${origin}/xml`, { json: false });
  isFeed(xml, 'workzag-jobs|position');
  return [...String(xml).matchAll(/<position>([\s\S]*?)<\/position>/g)].map(([, p]) => {
    const tag = (t) => decode((p.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`)) || [])[1]);
    return { title: tag('name'), url: `${origin}/job/${tag('id')}`, location: tag('office'), posted: tag('createdAt').slice(0, 10) };
  });
}

const firstPath = (url) => new URL(url).pathname.split('/').filter(Boolean)[0];
const day = (v) => { if (!v) return ''; const d = new Date(typeof v === 'number' && v < 1e12 ? v * 1000 : v); return Number.isNaN(+d) ? '' : d.toLocaleDateString('sv-SE'); };

// boards.greenhouse.io/<token> or job-boards.greenhouse.io/<token>
async function greenhouse(c) {
  const token = c.token || firstPath(c.url);
  const d = await request(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs`);
  return (d.jobs || []).map((j) => ({ title: j.title, url: j.absolute_url, location: j.location?.name || '', posted: day(j.first_published || j.updated_at) }));
}

// jobs.lever.co/<slug> (US) or jobs.eu.lever.co/<slug> (EU)
async function lever(c) {
  const u = new URL(c.url);
  const eu = c.eu ?? u.hostname.includes('.eu.');
  const d = await request(`https://api.${eu ? 'eu.' : ''}lever.co/v0/postings/${encodeURIComponent(c.slug || firstPath(c.url))}?mode=json`);
  return (Array.isArray(d) ? d : []).map((j) => ({ title: j.text, url: j.hostedUrl, location: j.categories?.location || (j.categories?.allLocations || []).join('; '), posted: day(j.createdAt) }));
}

// jobs.ashbyhq.com/<board>
async function ashby(c) {
  const d = await request(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(c.board || firstPath(c.url))}`);
  return (d.jobs || []).map((j) => ({ title: j.title, url: j.jobUrl, location: [j.location, ...(j.secondaryLocations || []).map((x) => x.location)].filter(Boolean).join('; '), posted: day(j.publishedAt) }));
}

// <company>.teamtailor.com (or a custom career domain served by Teamtailor): public RSS feed
async function teamtailor(c) {
  const xml = await request(`${new URL(c.url).origin}/jobs.rss`, { json: false });
  isFeed(xml);
  return [...String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => {
    const t = (n) => decode((it.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`)) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, ''));
    return { title: t('title'), url: t('link'), location: [t('tt:city') || t('city'), t('tt:country') || t('country')].filter(Boolean).join(', ') || t('tt:location'), posted: day(t('pubDate')) };
  });
}

// <company>.recruitee.com
async function recruitee(c) {
  const d = await request(`${new URL(c.url).origin}/api/offers/`);
  return (d.offers || []).map((j) => ({ title: j.title, url: j.careers_url, location: [j.city, j.country].filter(Boolean).join(', ') || j.location || '', posted: day(j.published_at || j.created_at) }));
}

// apply.workable.com/<account>
async function workable(c) {
  const account = c.account || firstPath(c.url);
  const d = await request(`https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(account)}`);
  return (d.jobs || []).map((j) => ({ title: j.title, url: j.url || j.shortlink, location: [j.city, j.state, j.country].filter(Boolean).join(', '), posted: day(j.published_on || j.created_at) }));
}

export const PROVIDERS = { workday, smartrecruiters, eightfold, phenom, successfactors, personio, greenhouse, lever, ashby, teamtailor, recruitee, workable };

// ---- filters -------------------------------------------------------------

function termMatch(text, term) {
  const t = term.trim().toLowerCase();
  if (t.startsWith('word:')) return new RegExp(`(^|[^\\p{L}])${t.slice(5).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'iu').test(text);
  return text.includes(t);
}
/** "a + b" means both terms must appear; "word:X" matches X as a whole word. */
export const ruleMatch = (text, rule) => rule.split('+').every((part) => termMatch(text.toLowerCase(), part));

export function passesFilters(job, cfg, today = localDate()) {
  const title = job.title || '';
  const tf = cfg.titleFilter || {};
  if (tf.positive?.length && !tf.positive.some((r) => ruleMatch(title, r))) return 'title';
  if (tf.negative?.some((r) => ruleMatch(title, r))) return 'title-negative';
  const loc = String(job.location || '');
  const lf = cfg.locationFilter || {};
  if (loc && lf.deny?.some((r) => ruleMatch(loc, r))) return 'location-deny';
  if (loc && lf.allow?.length && !lf.allow.some((r) => ruleMatch(loc, r))) return 'location';
  const posted = /^\d{4}-\d\d-\d\d/.test(job.posted) ? job.posted.slice(0, 10) : null;
  if (posted && cfg.maxAgeDays && (Date.parse(today) - Date.parse(posted)) / 86400000 > cfg.maxAgeDays) return 'too-old';
  return null;
}

// These providers answer for every employer from one address.
const ONE_API = new Set(['smartrecruiters', 'greenhouse', 'lever', 'ashby', 'workable']);

export async function scanPortals(profile, { only, log = console.log } = {}) {
  const cfg = profile.sources.portals || {};
  const kw = cfg.keywords || [];
  const result = { scannedAt: new Date().toISOString(), jobs: [], skipped: {}, errors: [], websearch: [], perCompany: [] };
  const companies = (cfg.companies || []).filter((c) => c.enabled !== false && (!only || c.name.toLowerCase().includes(only.toLowerCase())));
  for (const c of companies) if (c.provider === 'websearch') result.websearch.push({ company: c.name, url: c.url, query: c.query || null });
  const boards = companies.filter((c) => c.provider !== 'websearch');
  // Network work side by side; the result is then put together in the order of the profile.
  const fetched = await inLanes(boards, (c) => (ONE_API.has(c.provider) ? c.provider : siteOf(c.url)), async (c) => {
    const fn = PROVIDERS[c.provider];
    if (!fn) return {};
    const t0 = Date.now();
    try { return { jobs: await fn(c, c.keywords || kw), ms: Date.now() - t0 }; } catch (e) { return { error: e, ms: Date.now() - t0 }; }
    finally { log(`${c.name}: read in ${Math.round((Date.now() - t0) / 1000)} s`); }
  });
  for (const [i, c] of boards.entries()) {
    const fn = PROVIDERS[c.provider];
    if (!fn) {
      // Say so instead of quietly treating it as a web search: an unsupported provider is never scanned.
      result.errors.push(`${c.name}: unsupported provider "${c.provider}" (use one of ${Object.keys(PROVIDERS).join(', ')}, or "websearch" with a query)`);
      result.perCompany.push({ company: c.name, provider: c.provider, found: 0, kept: 0, error: 'unsupported provider' });
      log(`${c.name} (${c.provider}): UNSUPPORTED provider`);
      continue;
    }
    const { jobs, error, ms } = fetched[i];
    if (!error) {
      let kept = 0;
      for (const j of jobs) {
        const why = passesFilters(j, cfg);
        if (why) { result.skipped[why] = (result.skipped[why] || 0) + 1; continue; }
        result.jobs.push({ company: c.name, provider: c.provider, ...j });
        kept += 1;
      }
      result.perCompany.push({ company: c.name, provider: c.provider, found: jobs.length, kept, ms });
      log(`${c.name} (${c.provider}): ${jobs.length} found, ${kept} kept`);
    } else {
      result.errors.push(`${c.name}: ${error.message}`);
      result.perCompany.push({ company: c.name, provider: c.provider, found: 0, kept: 0, error: error.message, ms });
      log(`${c.name} (${c.provider}): ERROR ${error.message}`);
    }
  }
  for (const q of cfg.searchQueries || []) if (q.enabled !== false) result.websearch.push({ name: q.name, query: q.query });
  return result;
}
