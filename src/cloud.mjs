// Searching somewhere else: a private GitHub repository (Actions) or the user's own
// server runs the scans and keeps the results; this computer fetches them. Only the
// job sources and search terms go there. The experience, the applications, the
// mailbox and the excluded employers stay here: filtering against them, scoring and
// writing happen on this computer after the results are fetched.
//
// The search folder: search.json (what to scan), results.json (what was found),
// NEW.md (what the last scan added), and for GitHub .github/workflows/search.yml.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendPipeline } from './additions.mjs';
import { readAuto, saveAuto } from './auto.mjs';
import { localDate, paths as pathsOf } from './config.mjs';
import { FOCUSES } from './focus.mjs';
import { saveScan, scanBoards, scanWebsearch } from './scan/boards.mjs';
import { scanPortals } from './scan/portals.mjs';
import { SOURCES } from './sources.mjs';
import { Tracker, normalizeUrl } from './tracker.mjs';
import { triage } from './triage.mjs';

const KEEP_DAYS = 45;
const MAX_RESULTS = 5000;
const FRESH_HOURS = 36; // GitHub starts scheduled runs late, sometimes by hours
const VERSION = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).version;

/** The part of the profile a scan needs, and nothing about the user. LinkedIn needs their sign-in and stays here. */
export function searchOnly(profile) {
  const { boards = [], portals = {}, websearch, countries } = profile.sources || {};
  const on = (list) => (list || []).filter((x) => x.enabled !== false);
  return JSON.parse(JSON.stringify({
    focus: FOCUSES.includes(profile.focus) ? profile.focus : undefined,
    sources: { countries, boards: on(boards), portals: { ...portals, companies: on(portals.companies), searchQueries: on(portals.searchQueries) }, websearch },
  }));
}

/** Names of the keys these sources need; the values are never written to the folder. */
export function keysNeeded(search) {
  const s = search.sources;
  const names = s.boards.flatMap((b) => SOURCES[b.provider]?.keys || []);
  if (s.portals.searchQueries?.length || s.portals.companies.some((c) => c.provider === 'websearch' && c.query)) names.push(...['brave', 'mojeek', 'searxng'].filter((id) => SOURCES[id].keys.every((k) => process.env[k])).flatMap((id) => SOURCES[id].keys));
  return [...new Set(names)];
}

const workflow = (keys, minute) => `# Written by Apply-Pilot ${VERSION}. Searches for postings once a day and keeps the results in this repository.
# Keep this repository private: search.json shows what you are looking for.
name: search
on:
  schedule:
    - cron: '${minute} 3 * * *' # UTC. GitHub may start it hours later.
  workflow_dispatch:
permissions:
  contents: write
  issues: write
concurrency: search
jobs:
  search:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v7
      - name: Get Apply-Pilot
        run: |
          git clone --quiet --depth 1 --branch v${VERSION} https://github.com/YingQiu0871/Apply-Pilot.git "$RUNNER_TEMP/apply-pilot"
          cd "$RUNNER_TEMP/apply-pilot" && npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund
      - name: Search
        run: node "$RUNNER_TEMP/apply-pilot/bin/apply-pilot.mjs" cloud run .
${keys.length ? `        env:\n${keys.map((k) => `          ${k}: \${{ secrets.${k} }}`).join('\n')}\n` : ''}      - name: Save the results
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add results.json NEW.md
          git diff --cached --quiet || { git commit --quiet -m "Search results $(date -u +%F)" && git push --quiet; }
      - name: Open an issue when there is something new
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
          if [ -s NEW.md ]; then
            gh issue create --title "New postings $(date -u +%F)" --body-file NEW.md
          fi
`;

const README = (kind, keys) => `# Job search

Apply-Pilot searches here once a day. Keep this ${kind === 'github' ? 'repository' : 'folder'} private: it shows what you are looking for.

- \`search.json\`: sources and search terms. Run \`apply-pilot cloud init\` on this folder again after you change them.
- \`results.json\`: what was found in the last ${KEEP_DAYS} days.
- \`NEW.md\`: what the last search added.

## Next steps

${(kind === 'github' ? [
  'Create an empty **private** repository on GitHub and push this folder to it.',
  ...(keys.length ? [`In the repository, open Settings → Secrets and variables → Actions and add: ${keys.map((k) => `\`${k}\``).join(', ')}.`] : []),
  'Open Actions → search → Run workflow, and wait until it is green.',
  'On your computer, run `apply-pilot cloud from THIS-FOLDER` once (the panel does this for you). After that, `apply-pilot cloud pull` or the daily run fetches the results with `git pull`.',
] : [
  'On the server, install Node 20 or later and Apply-Pilot from source, and copy this folder there.',
  ...(keys.length ? [`Set these variables for the job: ${keys.map((k) => `\`${k}\``).join(', ')}.`] : []),
  'Run it once a day, for example with cron: `17 5 * * * cd /path/to/this/folder && apply-pilot cloud run .`',
  'Bring the folder back to your computer (Syncthing, a network drive, a private git remote), or serve results.json over https with a token.',
  'On your computer: `apply-pilot cloud from FOLDER-OR-ADDRESS`, then `apply-pilot cloud pull`. For an https address that needs a token, put `APPLY_PILOT_CLOUD_TOKEN` in the .env file of your data folder.',
]).map((t, n) => `${n + 1}. ${t}`).join('\n')}
`;

/** Write or update a search folder. kind: "github" adds the workflow; "server" does not need it. */
export function initCloud(profile, dir, kind = 'github', { random = Math.random } = {}) {
  if (!['github', 'server'].includes(kind)) throw new Error('choose github or server');
  const folder = resolve(dir), search = searchOnly(profile);
  const has = existsSync(join(folder, 'search.json'));
  if (!has && existsSync(folder) && readdirSync(folder).some((f) => !['.git', 'README.md', 'LICENSE', '.gitignore'].includes(f))) throw new Error('choose an empty folder: this one has other files in it');
  if (!search.sources.boards.length && !search.sources.portals.companies.length && !search.sources.portals.searchQueries.length) throw new Error('turn on at least one job source first');
  mkdirSync(folder, { recursive: true });
  const keys = keysNeeded(search);
  writeFileSync(join(folder, 'search.json'), `${JSON.stringify(search, null, 2)}\n`);
  if (!existsSync(join(folder, 'README.md'))) writeFileSync(join(folder, 'README.md'), README(kind, keys));
  if (!existsSync(join(folder, '.gitignore'))) writeFileSync(join(folder, '.gitignore'), '.env\n');
  if (kind === 'github') {
    const file = join(folder, '.github', 'workflows', 'search.yml');
    // A run at the full hour waits longest; the minute stays the same on later updates.
    const minute = existsSync(file) ? Number(readFileSync(file, 'utf8').match(/cron: '(\d+) /)?.[1] ?? 23) : 5 + Math.floor(random() * 50);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, workflow(keys, minute));
  }
  return { folder, keys, kind };
}

// ---- on the server ---------------------------------------------------------------
const line = (v, max) => String(v ?? '').replace(/[\s|]+/g, ' ').trim().slice(0, max);
const cleanJob = (j) => ({ provider: line(j.provider, 40), company: line(j.company || j.source, 160), title: line(j.title, 240), url: String(j.url || '').trim(), location: line(j.location, 120), posted: /^20\d\d-\d\d-\d\d$/.test(j.posted || '') ? j.posted : '' });
const goodUrl = (u) => u.length < 1500 && /^https?:\/\/[^\s|]+$/i.test(u);
const readResults = (folder) => { const f = join(folder, 'results.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : { jobs: [], sources: [] }; };

/** One search. Everything in search.json is scanned; postings seen before keep their date. */
export async function runCloud(dir, { today = localDate(), log = console.log, scans = { portals: scanPortals, boards: scanBoards, websearch: scanWebsearch } } = {}) {
  const folder = resolve(dir);
  if (!existsSync(join(folder, 'search.json'))) throw new Error(`no search.json in ${folder}: create it with "apply-pilot cloud init"`);
  const { focus, sources = {} } = JSON.parse(readFileSync(join(folder, 'search.json'), 'utf8'));
  const profile = { focus, sources, filters: { excludeCompanies: [], excludeKeywords: [], excludeLocations: [], requireKeywords: [] }, preferences: {} };
  const old = readResults(folder), found = [], states = [];
  for (const [kind, scan] of Object.entries(scans)) {
    if (kind === 'websearch' && !(sources.portals?.searchQueries || []).length && !(sources.portals?.companies || []).some((c) => c.provider === 'websearch' && c.query)) continue;
    const res = await scan(profile, { log });
    found.push(...triage(res, [], profile).fresh.map((c) => cleanJob({ ...c, provider: c.query, title: c.role })).filter((j) => goodUrl(j.url)));
    for (const c of res.perCompany || []) states.push({ kind, name: c.company, provider: c.provider, found: c.found, error: c.error ? line(c.error, 300) : undefined });
  }
  const known = new Map(old.jobs.map((j) => [normalizeUrl(j.url), j]));
  const fresh = [];
  for (const j of found) {
    const key = normalizeUrl(j.url), before = known.get(key);
    if (before) before.seen = today;
    else { const job = { ...j, first: today, seen: today }; known.set(key, job); fresh.push(job); }
  }
  const limit = localDate(new Date(Date.parse(`${today}T12:00:00`) - KEEP_DAYS * 86400000));
  const jobs = [...known.values()].filter((j) => (j.seen || j.first) >= limit).slice(-MAX_RESULTS);
  const result = { version: 1, scannedAt: new Date().toISOString(), sources: states, jobs };
  writeFileSync(join(folder, 'results.json'), `${JSON.stringify(result, null, 1)}\n`);
  const md = (s) => String(s).replace(/([\\`*_[\]<>#@!])/g, '\\$1');
  const failed = states.filter((s) => s.error);
  const link = (u) => u.replace(/[()<>]/g, encodeURIComponent);
  // An issue body holds 65,000 characters.
  writeFileSync(join(folder, 'NEW.md'), fresh.length ? `${fresh.slice(0, 100).map((j) => `- [${md(j.title)}](${link(j.url)}) · ${md([j.company, j.location].filter(Boolean).join(', '))}`).join('\n')}\n${fresh.length > 100 ? `\n${fresh.length - 100} more in results.json\n` : ''}${failed.length ? `\nFailed: ${failed.map((s) => md(s.name)).join(', ')}\n` : ''}` : '');
  log(`${fresh.length} new, ${jobs.length} kept, ${failed.length} source(s) failed`);
  return { fresh, jobs, failed };
}

// ---- on this computer ------------------------------------------------------------
const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|\[::1\]|[\w-]+\.local)$/i;

/** Where the results come from: a folder (a clone of the repository, a synced folder) or an https address. */
export function saveCloud(home, from) {
  const v = String(from || '').trim();
  if (!v) return saveAuto(home, 'cloud', null);
  if (/^https?:/i.test(v)) {
    const url = new URL(v);
    if (url.username || url.password) throw new Error('put the token in .env as APPLY_PILOT_CLOUD_TOKEN, not in the address');
    if (url.protocol !== 'https:' && !LOCAL.test(url.hostname)) throw new Error('use https://; http:// is only for a server on this computer or your own network');
    return saveAuto(home, 'cloud', { from: v, at: undefined, error: undefined, sources: undefined, scannedAt: undefined });
  }
  const folder = resolve(v);
  if (!existsSync(join(folder, 'search.json')) && !existsSync(join(folder, 'results.json'))) throw new Error('there is no search.json or results.json in this folder');
  return saveAuto(home, 'cloud', { from: folder, at: undefined, error: undefined, sources: undefined, scannedAt: undefined });
}

// A password prompt would wait forever where nobody sees it.
const gitPull = (folder) => new Promise((done, fail) => {
  execFile('git', ['-C', folder, 'pull', '--ff-only', '--quiet'], { windowsHide: true, timeout: 60000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } }, (e, _out, err) => (e ? fail(new Error(`git pull failed: ${String(err || e.message).trim().slice(0, 300)}`)) : done()));
});

async function fetchResults(from, pull) {
  if (/^https?:/i.test(from)) {
    const token = process.env.APPLY_PILOT_CLOUD_TOKEN;
    // A redirect could carry the token to another site.
    const res = await fetch(from, { headers: token ? { authorization: `Bearer ${token}` } : {}, redirect: token ? 'error' : 'follow', signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`the address answered ${res.status}`);
    return JSON.parse(await res.text());
  }
  if (existsSync(join(from, '.git'))) await pull(from);
  if (!existsSync(join(from, 'results.json'))) throw new Error('no results yet: the first search has not run');
  return readResults(from);
}

/** Fetch the results and add what is new to data/pipeline.md, through the user's own filters. */
export async function pullCloud({ home, profile, pull = gitPull }) {
  const { from } = readAuto(home).cloud || {};
  if (!from) throw new Error('no cloud search is set up');
  try {
    const data = await fetchResults(from, pull);
    if (!Array.isArray(data?.jobs)) throw new Error('results.json has another format');
    // Text from outside: fields are cut to one line, and only web links are kept.
    const jobs = data.jobs.slice(-MAX_RESULTS).map(cleanJob).filter((j) => j.title && goodUrl(j.url));
    const p = pathsOf(home, profile);
    const scan = { scannedAt: String(data.scannedAt || ''), from: 'cloud', jobs, errors: [], perCompany: [] };
    const t = triage(scan, new Tracker(p.tracker).rows(), profile);
    mkdirSync(join(home, 'data'), { recursive: true });
    const added = appendPipeline(join(home, 'data', 'pipeline.md'), t.fresh);
    if (added) saveScan(scan, p.inbox, 'cloud');
    const sources = (Array.isArray(data.sources) ? data.sources : []).slice(0, 500).map((s) => ({ name: line(s.name, 160), provider: line(s.provider, 40), found: Number(s.found) || 0, error: s.error ? line(s.error, 300) : undefined }));
    saveAuto(home, 'cloud', { at: new Date().toISOString(), scannedAt: Number.isNaN(Date.parse(data.scannedAt)) ? '' : data.scannedAt, sources, error: undefined });
    return { added, total: jobs.length, filtered: t.filtered.length, tracked: t.tracked.length, failed: sources.filter((s) => s.error).map((s) => s.name) };
  } catch (e) {
    saveAuto(home, 'cloud', { error: String(e.message).slice(0, 300) });
    throw e;
  }
}

/** The profile without the sources the cloud read successfully in the last day and a half, so they are not read twice. */
export function withoutCloud(profile, cloud, now = Date.now()) {
  const age = now - Date.parse(cloud?.scannedAt || '');
  if (cloud?.error || !(age < FRESH_HOURS * 3600000)) return { profile, covered: [] };
  const done = new Set((cloud.sources || []).filter((s) => !s.error).map((s) => `${s.provider}|${s.name}`));
  const covered = [];
  const rest = (list) => (list || []).filter((x) => { const hit = x.enabled !== false && done.has(`${x.provider}|${x.name}`); if (hit) covered.push(x.name); return !hit; });
  const s = profile.sources;
  const queries = (list) => (list || []).filter((q) => { const hit = [...done].some((d) => d.startsWith('websearch:') && d.endsWith(`|${q.name}`)); if (hit) covered.push(q.name); return !hit; });
  return { covered, profile: { ...profile, sources: { ...s, boards: rest(s.boards), portals: { ...s.portals, companies: rest(s.portals?.companies), searchQueries: queries(s.portals?.searchQueries) } } } };
}

export function cloudState(home) {
  const c = readAuto(home).cloud;
  return c?.from ? { from: c.from, at: c.at || null, scannedAt: c.scannedAt || null, error: c.error || null, found: c.sources?.length || 0, failed: (c.sources || []).filter((s) => s.error).map((s) => s.name) } : null;
}
