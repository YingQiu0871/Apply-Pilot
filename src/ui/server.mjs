// Dashboard and control panel over the tracker. Serves http://localhost:PORT,
// pushes a reload event (server-sent events) when the tracker file changes, and
// runs a fixed list of local tasks (scans, checks, exports) on request.
//
// The panel can only start the tasks in TASKS below and today's work. None of them
// sends email, submits a form or writes to an external site. Requests must carry
// the per-run token and come from this host, so other web pages cannot trigger them.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homeSource, loadEnv, loadProfile, localDate, paths as pathsOf, saveEnv, saveHome } from '../config.mjs';
import { initHome, inspectHome, keepCvFile, saveDetails, savePreferences, setAiMode, suggestedHome, updateProfile, useTracker } from '../home.mjs';
import { readCv } from '../cv.mjs';
import { channelOf, followUpStatus } from '../followups.mjs';
import { stageOf } from '../events.mjs';
import { deadlineOf, STATES, Tracker, events, findDuplicates, lastActivity, linkOf, parseScore } from '../tracker.mjs';
import { AGENTS, SERVICES, agentOptions, clearVerified, detectAgents, launchInteractive, markVerified, readAgent, readAgentState, saveAgent, saveAgentOptions, saveBackup } from '../agents.mjs';
import { readAuto } from '../auto.mjs';
import { cloudState, initCloud, pullCloud, saveCloud } from '../cloud.mjs';
import { listModels } from '../evaluate.mjs';
import { collectReport, renderReport, reportState, saveReport, sendReport, testReport } from '../report.mjs';
import { aiMode } from '../rules.mjs';
import { addSchedule, removeSchedule, scheduleState } from '../schedule.mjs';
import { pickUrls, profilePrompt, redactContacts, runToday, setupState, validateProfileDraft } from '../daily.mjs';
import { clearLogins, findBrowser, openLogin, readSites, removeSite } from '../browser.mjs';
import { ANSWER_KEYS, prefill, readAnswers, saveAnswers } from '../forms.mjs';
import { saveLetter } from '../letters.mjs';
import { MAIL_KEYS, PROVIDERS as MAIL_PROVIDERS, mailState, openImap, saveMailSettings, testMail } from '../mail.mjs';
import { ReviewQueue, applyDecision, reviewFile } from '../review.mjs';
import { setFocus } from '../focus.mjs';
import { COUNTRIES, SOURCES, brokenSources, lastScans, setCountries, sourceState, testSource, updateSource } from '../sources.mjs';
import { askAgent, askJson, testAgent } from '../worker.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = resolve(HERE, '..', '..', 'bin', 'apply-pilot.mjs');

// Steps of "today's work" the panel can start.
const WORK = { today: ['scan', 'mail', 'evaluate', 'followups', 'letters'], evaluate: ['evaluate'], drafts: ['followups'], letters: ['letters'], mail: ['mail'] };

const TASKS = {
  doctor: { label: 'doctor', args: () => ['doctor'] },
  all: { label: 'scan all', args: () => ['scan', 'all', '--pipeline', '--cloud'] },
  portals: { label: 'scan portals', args: () => ['scan', 'portals', '--pipeline'] },
  boards: { label: 'scan boards', args: () => ['scan', 'boards', '--pipeline'] },
  websearch: { label: 'scan websearch', args: () => ['scan', 'websearch', '--pipeline'] },
  linkedin: { label: 'linkedin scan', args: () => ['linkedin', 'scan', '--pipeline'] },
  followups: { label: 'followups', args: () => ['followups'] },
  export: { label: 'export xlsx', args: (p) => ['export', 'xlsx', join(p.output, `applications-${localDate()}.xlsx`)] },
};

export function openInBrowser(url) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

function openFolder(dir) {
  const cmd = process.platform === 'win32' ? 'explorer' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(cmd, [dir], { detached: true, stdio: 'ignore' }).unref();
}

// In the desktop window process.execPath is Electron, which runs scripts only with this set.
const SELF_ENV = process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {};

const sameFolder = (a, b) => (process.platform === 'win32' ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b));

/** The data folder of the panel already on a port, or null when it is not one of ours. */
async function otherPanel(port) {
  try { return (await (await fetch(`http://127.0.0.1:${port}/api/data`, { signal: AbortSignal.timeout(4000) })).json()).home?.path || null; } catch { return null; }
}

/** anyPort takes a free port when this one is busy; onListen gets { port, running() }. */
export function serve({ home, port = 4321, host = '127.0.0.1', open = false, anyPort = false, onListen }) {
  const token = randomBytes(16).toString('hex');
  // The data folder can change while the panel runs (folder picker), so these are reassigned by use().
  let profile, paths, trackerFile, setup = false, watcher = null;
  const data = () => {
    if (!existsSync(trackerFile)) return [];
    const today = localDate();
    return new Tracker(trackerFile).rows().map((r) => {
      const f = followUpStatus(r, profile.followUp, today);
      const evs = events(r, today);
      const score = parseScore(r.score);
      const channel = f?.channel || channelOf(r);
      return {
        num: r.num, date: r.date, company: r.company, role: r.role, status: r.status, notes: r.notes,
        score, url: linkOf(r), deadline: deadlineOf(r.notes),
        lastActivity: lastActivity(r, today), events: evs, due: Boolean(f?.due), channel,
        stage: stageOf(r, evs, { score, thresholds: profile.scoring?.thresholds, channel, today }),
      };
    });
  };

  const clients = new Set();
  const push = (event, payload) => { for (const res of clients) res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`); };
  let timer = null;
  const use = (dir) => {
    loadEnv(dir);
    profile = loadProfile(dir);
    paths = pathsOf(dir, profile);
    trackerFile = paths.tracker;
    setup = !existsSync(paths.profile) && !existsSync(trackerFile);
    watcher?.close();
    watcher = null;
    if (existsSync(dirname(trackerFile))) {
      watcher = watch(dirname(trackerFile), (_e, name) => {
        if (name && ![basename(trackerFile), 'review.json'].includes(String(name))) return;
        clearTimeout(timer);
        timer = setTimeout(() => push('changed', {}), 300);
      });
      watcher.on('error', () => {}); // the folder was moved or deleted; the panel stays up
    }
  };
  use(resolve(home));
  const homeInfo = () => ({ path: paths.home, source: homeSource(), setup, suggested: inspectHome(homeSource() === 'env' ? paths.home : suggestedHome()) });
  const useHome = ({ path, create }) => {
    if (running) throw new Error(`"${running}" is still running`);
    if (!path) throw new Error('enter a folder path');
    const info = inspectHome(path);
    if (info.isFile) throw new Error(`${info.home} is a file, not a folder`);
    if (info.problem) throw new Error(`the tracker in this folder cannot be used as it is: ${info.problem}. Choose a new folder and import the file there`);
    const created = !info.hasProfile && !info.hasTracker;
    if (created && !create) throw new Error(`no Apply-Pilot data in ${info.home}`);
    if (created) initHome(info.home);
    saveHome(info.home);
    pendingCv = null; dropUpload(); // files picked for the previous folder
    use(info.home);
    agents = detectAgents(paths.home);
    push('changed', {});
    return { ok: true, home: info.home, created, envOverride: Boolean(process.env.APPLY_PILOT_HOME) && resolve(process.env.APPLY_PILOT_HOME) !== info.home };
  };

  let running = null;
  let lastRun = null;
  let agents = detectAgents(paths.home);
  // Why the chosen AI cannot be used right now; null when it can. Installs and removals are noticed here.
  const agentProblem = (agent) => {
    if (!agent) return 'choose an AI agent first';
    agents = detectAgents(paths.home);
    return agents[agent]?.ready ? null : `${AGENTS[agent]?.label || agent} is not installed or not set up; see the AI page`;
  };
  const log = (text) => push('log', { text });
  const cli = (args) => new Promise((done) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd: paths.home, env: { ...process.env, ...SELF_ENV, APPLY_PILOT_HOME: paths.home }, windowsHide: true });
    child.on('error', (e) => { log(`! ${e.message}`); done(1); }); // no close event follows a failed start
    for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream }).on('line', (l) => { if (l) log(l); });
    child.on('close', done);
  });
  const begin = (label) => { running = label; push('task', { state: 'start', task: label, at: new Date().toISOString() }); };
  const finish = (label, code) => { running = null; push('task', { state: 'end', task: label, code }); };
  const runTask = (id, urls = []) => {
    if (running) return { ok: false, error: `"${running}" is still running` };
    if (WORK[id]) {
      const agent = readAgent(paths.home);
      const problem = aiMode(loadProfile(paths.home)) === 'off' ? null : agentProblem(agent);
      if (problem) return { ok: false, error: problem };
      if (id === 'evaluate' && urls.length && !pickUrls(urls.join('\n')).length) return { ok: false, error: 'paste one http(s) link per line' };
      begin(id);
      profile = loadProfile(paths.home);
      runToday({ home: paths.home, profile, agent, steps: WORK[id], urls: id === 'evaluate' ? pickUrls(urls.join('\n')) : [], scan: () => cli(['scan', 'all', '--pipeline', '--cloud']), log })
        .then((res) => { lastRun = { ...res, at: new Date().toISOString() }; finish(id, res.stopped ? 1 : 0); })
        .catch((e) => { log(`! ${e.message}`); lastRun = { evaluated: 0, drafted: 0, errors: [e.message], stopped: 'other', at: new Date().toISOString() }; finish(id, 1); });
      return { ok: true };
    }
    if (!TASKS[id]) return { ok: false, error: 'unknown task' };
    const { label } = TASKS[id];
    begin(label);
    cli(TASKS[id].args(paths)).then((code) => finish(label, code));
    return { ok: true };
  };

  const queue = () => new ReviewQueue(reviewFile(paths.home));
  const decide = async ({ id, action, edits }) => {
    const res = action === 'save'
      ? await saveLetter({ queue: queue(), id, edits, home: paths.home, profile, output: paths.output, trackerFile })
      : applyDecision({ queue: queue(), id, action, edits, home: paths.home, profile, trackerFile });
    push('changed', {});
    return res;
  };
  const testConnection = async ({ agent }) => {
    if (running) return { ok: false, reason: 'busy', detail: `"${running}" is still running` };
    begin('connection test');
    let res;
    try { res = await testAgent(agent, { home: paths.home }); } catch (e) { res = { ok: false, reason: 'other', detail: e.message }; }
    if (res.ok) markVerified(paths.home, agent);
    else if (['login', 'missing', 'model'].includes(res.reason)) clearVerified(paths.home, agent);
    agents = detectAgents(paths.home);
    finish('connection test', res.ok ? 0 : 1);
    return res;
  };
  const saveKey = ({ agent, key }) => {
    const name = AGENTS[agent]?.keyEnv;
    if (!name) throw new Error('this agent has no API key');
    const value = String(key || '').trim();
    if (!/^[\x21-\x7e]{8,300}$/.test(value)) throw new Error('that does not look like an API key');
    saveEnv(paths.home, name, value);
    clearVerified(paths.home, agent);
    agents = detectAgents(paths.home);
    return { ok: true };
  };
  const saveOptions = ({ agent, model, baseUrl }) => {
    const options = saveAgentOptions(paths.home, agent, { model, baseUrl });
    agents = detectAgents(paths.home);
    return { ok: true, options };
  };
  const saveSourceKey = ({ id, name, key }) => {
    if (!SOURCES[id]?.keys.includes(name)) throw new Error('this source has no such key');
    const value = String(key || '').trim();
    if (!/^[\x21-\x7e]{4,300}$/.test(value)) throw new Error('that does not look like a key');
    saveEnv(paths.home, name, value);
    return { ok: true };
  };
  let lastPrefill = null;
  // The tracker is edited only on the user's own click: a status, a note, or a new row.
  const updateRow = ({ num, status, note }) => {
    const tracker = new Tracker(trackerFile);
    const row = tracker.get(num);
    if (!row) throw new Error(`no application #${num}`);
    const text = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 2000);
    const next = status || row.status;
    if (next === row.status && !text) throw new Error('choose another status or write a note');
    const res = tracker.setStatus(row.num, next, text);
    tracker.save();
    push('changed', {});
    return { ok: true, num: row.num, before: res.before, after: res.after };
  };
  const addRow = ({ company, role, url, status, note, force }) => {
    const clean = (v, max) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);
    const row = { company: clean(company, 160), role: clean(role, 200), url: clean(url, 500), status: status || 'Applied', notes: clean(note, 2000) };
    if (!row.company || !row.role) throw new Error('company and role are required');
    if (row.url && !/^https?:\/\/\S+$/i.test(row.url)) throw new Error('the link must start with http:// or https://');
    if (!STATES.some((s) => s.id === row.status)) throw new Error(`unknown status "${row.status}"`);
    const tracker = new Tracker(trackerFile);
    const dupes = findDuplicates(tracker.rows(), row);
    if (dupes.length && !force) return { ok: false, duplicates: dupes.slice(0, 5).map((d) => ({ num: d.num, company: d.company, role: d.role, status: d.status })) };
    if (row.notes && !/^20\d\d-\d\d-\d\d/.test(row.notes)) row.notes = `${localDate()}: ${row.notes}`;
    const added = tracker.add(row);
    tracker.save();
    push('changed', {});
    return { ok: true, num: added.num };
  };
  const runPrefill = ({ num, next }) => {
    if (running) return { ok: false, error: `"${running}" is still running` };
    const agent = readAgent(paths.home);
    const problem = agentProblem(agent);
    if (problem) return { ok: false, error: problem };
    const row = new Tracker(trackerFile).get(num);
    if (!row) return { ok: false, error: `no application #${num}` };
    begin('prefill');
    log(`$ prefill #${row.num} ${row.company}`);
    prefill({ home: paths.home, profile, row, next: Boolean(next), ask: (p) => askAgent(agent, p, { home: paths.home }), log })
      .then((r) => { lastPrefill = { num: row.num, ...r, at: new Date().toISOString() }; finish('prefill', 0); push('changed', {}); })
      .catch((e) => { log(`! ${e.message}`); lastPrefill = { num: row.num, error: e.message, at: new Date().toISOString() }; finish('prefill', 1); push('changed', {}); });
    return { ok: true };
  };
  const putAnswers = ({ answers }) => { saveAnswers(paths.home, answers); profile = loadProfile(paths.home); return { ok: true }; };
  const saveMail = ({ provider, host, days, user, password }) => {
    if (user !== undefined) { const v = String(user).trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new Error('that does not look like an email address'); saveEnv(paths.home, MAIL_KEYS[0], v); }
    if (password !== undefined) { const v = String(password).trim(); if (v.length < 8) throw new Error('that does not look like an app password'); saveEnv(paths.home, MAIL_KEYS[1], v); }
    if (provider !== undefined || host !== undefined || days !== undefined) saveMailSettings(paths.home, { provider, host, days });
    return { ok: true };
  };
  const saveSource = ({ id, on, keywords }) => {
    updateSource(paths.home, { id, on, keywords });
    profile = loadProfile(paths.home);
    return { ok: true };
  };
  const draftProfile = async ({ text }) => {
    const cv = String(text || '').trim();
    if (cv.length < 200) throw new Error('paste the full text of your CV');
    const agent = readAgent(paths.home);
    const problem = agentProblem(agent);
    if (problem) throw new Error(problem);
    if (running) throw new Error(`"${running}" is still running`);
    begin('read CV');
    try { return { ok: true, removed: redactContacts(cv).removed, draft: await askJson((p) => askAgent(agent, p, { home: paths.home }), profilePrompt(cv, profile.focus), validateProfileDraft) }; }
    finally { finish('read CV', 0); }
  };
  const saveProfile = (body) => {
    const lines = (v) => (Array.isArray(v) ? v : String(v || '').split(/\r?\n/)).map((s) => String(s).trim()).filter(Boolean);
    const facts = lines(body.facts);
    if (!String(body.summary || '').trim() || !facts.length) throw new Error('summary and facts are required');
    if (body.cvFile && pendingCv) { keepCvFile(paths.home, pendingCv.name, pendingCv.data); pendingCv = null; }
    updateProfile(paths.home, { summary: String(body.summary).trim(), facts, languages: lines(body.languages), keywords: lines(body.keywords), cv: body.cv });
    use(paths.home);
    push('changed', {});
    return { ok: true };
  };

  // ---- files the user picks in the page: they arrive as base64 and are only kept when the user saves.
  let pendingCv = null, uploadDir = null;
  const fileOf = ({ name, data }) => {
    const buf = Buffer.from(String(data || ''), 'base64');
    if (!name || !buf.length) throw new Error('the file is empty');
    return { name: basename(String(name).replace(/\\/g, '/')), data: buf };
  };
  const loadCv = async (body) => {
    const file = fileOf(body);
    const res = await readCv(file.name, file.data);
    pendingCv = file;
    return { ok: true, name: file.name, ...res };
  };
  const dropUpload = () => { if (uploadDir) rmSync(uploadDir, { recursive: true, force: true }); uploadDir = null; };
  process.once('exit', dropUpload);
  const uploadTable = (body) => {
    const file = fileOf(body);
    dropUpload();
    uploadDir = mkdtempSync(join(tmpdir(), 'apply-pilot-import-'));
    const path = join(uploadDir, file.name);
    writeFileSync(path, file.data);
    return { ok: true, path };
  };
  // One slow job at a time, shown like any other task.
  const busy = async (label, fn) => {
    if (running) throw new Error(`"${running}" is still running`);
    begin(label);
    try { const r = await fn(); finish(label, r.ok === false ? 1 : 0); return r; } catch (e) { finish(label, 1); throw e; }
  };
  const setAi = ({ mode, backup }) => {
    if (running) throw new Error(`"${running}" is still running`);
    if (backup !== undefined) saveBackup(paths.home, backup);
    if (mode !== undefined) setAiMode(paths.home, mode);
    return reload();
  };
  const showReport = ({ lang }) => ({ ok: true, ...renderReport(collectReport({ home: paths.home, profile }), { ...reportState(paths.home), ...(lang ? { lang } : {}) }) });
  const setSchedule = ({ time }) => { if (time) addSchedule(paths.home, time); else removeSchedule(paths.home); return { ok: true, ...scheduleState(paths.home) }; };
  const cloudFolder = ({ folder, kind }) => {
    if (!isAbsolute(String(folder || ''))) throw new Error('enter the full path of a folder');
    const r = initCloud(profile, folder, kind);
    if (kind !== 'server') saveCloud(paths.home, r.folder);
    return { ok: true, ...r };
  };
  const auto = () => ({ report: reportState(paths.home), schedule: scheduleState(paths.home), cloud: cloudState(paths.home), last: readAuto(paths.home).last || null });
  const reload = () => { use(paths.home); push('changed', {}); return { ok: true }; };
  const env = { version: JSON.parse(readFileSync(join(HERE, '..', '..', 'package.json'), 'utf8')).version, node: process.versions.node, platform: process.platform, desktop: Boolean(process.versions.electron), browser: Boolean(findBrowser()) };
  const preferences = () => ({ ...profile.preferences, excludeCompanies: profile.filters.excludeCompanies, excludeLocations: profile.filters.excludeLocations, excludeKeywords: profile.filters.excludeKeywords, fundedOnly: Boolean(profile.filters.fundedOnly), forbiddenClaims: profile.writing.forbiddenClaims, dimensions: (profile.scoring.dimensions || []).map(({ id, label, weight }) => ({ id, label, weight })) });

  const latestInbox = () => {
    if (!existsSync(paths.inbox)) return [];
    return readdirSync(paths.inbox).filter((f) => f.endsWith('.json'))
      .map((f) => ({ file: f, mtime: statSync(join(paths.inbox, f)).mtimeMs })).sort((a, b) => b.mtime - a.mtime).slice(0, 8)
      .map(({ file, mtime }) => ({ file, at: new Date(mtime).toISOString() }));
  };

  // Another site can point its own name at this computer; its pages must not read the tracker.
  const localHost = (req) => new RegExp(`^(localhost|127\\.0\\.0\\.1):${port}$`).test(String(req.headers.host || ''));
  const allowed = (req) => {
    const origin = String(req.headers.origin || '');
    return localHost(req) && (!origin || new RegExp(`^http://(localhost|127\\.0\\.0\\.1):${port}$`).test(origin)) && req.headers['x-token'] === token;
  };

  const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };

  const server = createServer((req, res) => {
    if (!localHost(req)) return json(res, 403, { ok: false, error: 'forbidden' });
    let pathname;
    try { ({ pathname } = new URL(req.url, 'http://localhost')); } catch { return json(res, 400, { ok: false, error: 'bad request' }); }
    if (pathname === '/api/data') {
      try { const scans = lastScans(paths.inbox); json(res, 200, { generated: new Date().toISOString(), home: homeInfo(), env, focus: profile.focus || null, countries: profile.sources?.countries || [], allCountries: COUNTRIES, preferences: preferences(), tracker: { path: trackerFile, own: trackerFile === join(paths.home, 'data', 'applications.md') }, followUpDays: profile.followUp.afterDays, rows: data(), running, inbox: latestInbox(), tasks: Object.keys(TASKS), agents, agent: readAgent(paths.home), backup: readAgentState(paths.home).backup || '', aiMode: aiMode(profile), services: SERVICES, auto: auto(), review: queue().pending(), sources: sourceState(profile, scans), broken: brokenSources(profile, scans), sites: readSites(paths.home), mail: { ...mailState(paths.home), providers: Object.entries(MAIL_PROVIDERS).map(([id, p]) => ({ id, label: p.label, host: p.host, help: p.help })) }, lastRun, lastPrefill, answers: readAnswers(paths.home), answerKeys: ANSWER_KEYS, ready: setupState(profile, { ...readAgentState(paths.home), available: Boolean(agents[readAgent(paths.home)]?.ready) }), candidate: { summary: profile.candidate?.summary || '', facts: profile.candidate?.facts || [], languages: profile.candidate?.languages || [], name: profile.candidate?.name || '' } }); }
      catch (err) { res.writeHead(500).end(String(err)); }
      return;
    }
    if (pathname === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write('retry: 3000\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (pathname.startsWith('/api/') && req.method === 'POST') {
      if (!allowed(req)) return json(res, 403, { ok: false, error: 'forbidden' });
      const withBody = (fn, limit = 6e4) => {
        const chunks = [];
        let size = 0;
        req.on('data', (c) => { chunks.push(c); size += c.length; if (size > limit) req.destroy(); });
        // Joined before decoding: a character can be split over two chunks.
        req.on('end', async () => { try { json(res, 200, await fn(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'))); } catch (e) { json(res, 400, { ok: false, error: e.message || 'bad request' }); } });
      };
      if (pathname === '/api/run') return withBody((b) => runTask(b.task, Array.isArray(b.urls) ? b.urls.map(String) : pickUrls(b.urls)));
      if (pathname === '/api/home/check') return withBody((b) => ({ ok: true, ...inspectHome(b.path || '') }));
      if (pathname === '/api/home/use') return withBody(useHome);
      if (pathname === '/api/agent/select') return withBody((b) => ({ ok: true, agent: saveAgent(paths.home, b.agent) }));
      if (pathname === '/api/agent/launch') return withBody((b) => ({ ok: launchInteractive(b.agent, { home: paths.home }) }));
      if (pathname === '/api/agent/test') return withBody(testConnection);
      if (pathname === '/api/agent/key') return withBody(saveKey);
      if (pathname === '/api/agent/options') return withBody(saveOptions);
      if (pathname === '/api/agent/models') return withBody(async () => ({ ok: true, models: await listModels(agentOptions(paths.home, 'compatible').baseUrl || '', process.env.APPLY_PILOT_AI_KEY) }));
      if (pathname === '/api/ai') return withBody(setAi);
      if (pathname === '/api/report/save') return withBody((b) => ({ ok: true, ...saveReport(paths.home, b) }));
      if (pathname === '/api/report/show') return withBody(showReport);
      if (pathname === '/api/report/test') return withBody(() => busy('test message', () => testReport(paths.home)));
      if (pathname === '/api/report/send') return withBody(() => busy('daily report', () => sendReport({ home: paths.home, profile })));
      if (pathname === '/api/schedule') return withBody(setSchedule);
      if (pathname === '/api/cloud/init') return withBody(cloudFolder);
      if (pathname === '/api/cloud/from') return withBody(({ from }) => { saveCloud(paths.home, from); return { ok: true }; });
      if (pathname === '/api/cloud/pull') return withBody(() => busy('cloud results', async () => ({ ok: true, ...(await pullCloud({ home: paths.home, profile })) })));
      if (pathname === '/api/login/open') return withBody(({ url }) => ({ ok: true, ...openLogin(paths.home, url) }));
      if (pathname === '/api/login/remove') return withBody(({ site }) => { removeSite(paths.home, site); return { ok: true }; });
      if (pathname === '/api/login/clear') return withBody(() => { clearLogins(paths.home); return { ok: true }; });
      if (pathname === '/api/prefill') return withBody(runPrefill);
      if (pathname === '/api/row/update') return withBody(updateRow);
      if (pathname === '/api/row/add') return withBody(addRow);
      if (pathname === '/api/answers') return withBody(putAnswers, 1.5e5);
      if (pathname === '/api/mail/save') return withBody(saveMail);
      if (pathname === '/api/mail/test') return withBody(() => testMail(paths.home, openImap));
      if (pathname === '/api/source/key') return withBody(saveSourceKey);
      if (pathname === '/api/source/save') return withBody(saveSource);
      if (pathname === '/api/source/test') return withBody(({ id }) => testSource(profile, id));
      if (pathname === '/api/review/decide') return withBody(decide);
      if (pathname === '/api/profile/draft') return withBody(draftProfile, 6e5);
      if (pathname === '/api/profile/redact') return withBody(({ text }) => ({ ok: true, ...redactContacts(String(text || '')) }), 6e5);
      if (pathname === '/api/profile/save') return withBody(saveProfile, 6e5);
      if (pathname === '/api/profile/preferences') return withBody((b) => { savePreferences(paths.home, b); return reload(); }, 1e5);
      if (pathname === '/api/focus') return withBody(({ focus }) => { if (running) throw new Error(`"${running}" is still running`); return { ...setFocus(paths.home, focus), ...reload() }; });
      if (pathname === '/api/countries') return withBody(({ countries }) => { if (running) throw new Error(`"${running}" is still running`); const closed = setCountries(paths.home, countries); return { ...reload(), closed }; });
      if (pathname === '/api/profile/details') return withBody((b) => { saveDetails(paths.home, b); return reload(); }, 1e5);
      if (pathname === '/api/cv/read') return withBody(loadCv, 2e7);
      if (pathname === '/api/import/upload') return withBody(uploadTable, 4e7);
      if (pathname === '/api/tracker/use') return withBody(({ path }) => { if (running) throw new Error(`"${running}" is still running`); useTracker(paths.home, path || null); return reload(); });
      if (pathname === '/api/import/preview' || pathname === '/api/import/write') {
        return withBody(async ({ path, fixes, all }) => {
          if (!path) throw new Error('enter a file or folder path');
          const brief = ({ company, role, matches, matchRole }) => ({ company, role, matches, matchRole });
          const { previewImport, writeImport } = await import('../importer.mjs');
          const pv = await previewImport(path, trackerFile, { fixes: fixes || {}, home: paths.home, all: all === true });
          const added = pathname.endsWith('/write') ? writeImport(pv, trackerFile, { home: paths.home }) : null;
          if (added) { if (uploadDir && resolve(path).startsWith(uploadDir)) dropUpload(); push('changed', {}); }
          return { ok: true, input: pv.input, files: pv.files, sources: pv.sources, tables: pv.tables, errors: pv.errors, fresh: pv.fresh.length, duplicates: pv.duplicates.length, skipped: pv.duplicates.slice(0, 200).map(brief), similar: pv.similar.slice(0, 200).map(brief), similarCount: pv.similar.length, sample: pv.fresh.slice(0, 40), added };
        });
      }
      if (pathname === '/api/agent/refresh') { agents = detectAgents(paths.home); return json(res, 200, { ok: true, agents }); }
      if (pathname === '/api/open-data') { mkdirSync(paths.home, { recursive: true }); openFolder(paths.home); return json(res, 200, { ok: true }); }
      if (pathname === '/api/quit') { json(res, 200, { ok: true }); setTimeout(() => process.exit(0), 200); return; }
      return json(res, 404, { ok: false });
    }
    if (pathname === '/' || pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(readFileSync(join(HERE, 'index.html'), 'utf8').replace('__TOKEN__', token));
      return;
    }
    if (pathname === '/icon.svg') {
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=86400' });
      res.end(readFileSync(join(HERE, '..', '..', 'assets', 'icon.svg')));
      return;
    }
    res.writeHead(404).end();
  });
  server.on('close', () => { watcher?.close(); clearTimeout(timer); });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && anyPort) server.listen(0, host);
    else if (err.code === 'EADDRINUSE') {
      // The panel on this port may belong to another data folder: opening it would show the wrong tracker.
      otherPanel(port).then((other) => {
        if (other && !sameFolder(other, paths.home)) {
          console.log(`port ${port} shows ${other}; using a free port for ${paths.home}`);
          return server.listen(0, host);
        }
        console.log(other ? `Apply-Pilot is already running on port ${port}, opening it` : `port ${port} is already in use by another program or an older panel, opening it`);
        if (open) openInBrowser(`http://localhost:${port}`);
        setTimeout(() => process.exit(0), 500);
      });
    } else throw err;
  });
  server.listen(port, host);
  server.on('listening', () => {
    port = server.address().port;
    onListen?.({ port, running: () => Boolean(running) });
    console.log(`apply-pilot panel: http://localhost:${port}  (tracker: ${trackerFile})`);
    if (open) openInBrowser(`http://localhost:${port}`);
  });
  return server;
}
