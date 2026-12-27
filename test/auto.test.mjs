import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as tcp } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readAuto, saveAuto } from '../src/auto.mjs';
import { initCloud, pullCloud, runCloud, saveCloud, withoutCloud } from '../src/cloud.mjs';
import { loadProfile } from '../src/config.mjs';
import { initHome } from '../src/home.mjs';
import { saveMailSettings } from '../src/mail.mjs';
import { answer } from '../src/mcp.mjs';
import { collectReport, renderReport, reportState, saveReport, sendReport, testReport } from '../src/report.mjs';
import { ReviewQueue, reviewFile } from '../src/review.mjs';
import { addSchedule, parseTime, removeSchedule, schedulePlan } from '../src/schedule.mjs';
import { Tracker } from '../src/tracker.mjs';

const at = (n, d = 'inbox.example') => [n, d].join('@');
const newHome = () => { const home = mkdtempSync(join(tmpdir(), 'ap-auto-')); initHome(home, 'generic'); return home; };
const temp = () => mkdtempSync(join(tmpdir(), 'ap-dir-'));
async function withMail(home, fn) {
  const keys = ['APPLY_PILOT_MAIL_USER', 'APPLY_PILOT_MAIL_PASSWORD'], kept = keys.map((k) => process.env[k]);
  process.env[keys[0]] = at('me'); process.env[keys[1]] = 'app-password';
  saveMailSettings(home, { provider: 'gmail', days: 14 });
  try { return await fn(); } finally { keys.forEach((k, i) => { if (kept[i] === undefined) delete process.env[k]; else process.env[k] = kept[i]; }); }
}

test('the report lists new postings, deadlines and what waits, and escapes text from postings', () => {
  const home = newHome();
  writeFileSync(join(home, 'data', 'pipeline.md'), '- [ ] https://jobs.example.com/1 | Old | Clerk\n- [ ] https://jobs.example.com/2 | <b>New</b> | Analyst\n- [ ] javascript:alert(1) | Bad | Link\n');
  const t = new Tracker(join(home, 'data', 'applications.md'));
  t.add({ date: '2026-12-01', company: 'Acme', role: 'Analyst', status: 'Evaluated', notes: 'Apply: good [deadline 2026-12-12]' });
  t.save();
  const r = collectReport({ home, profile: loadProfile(home), today: '2026-12-10', since: 'https://jobs.example.com/1' });
  assert.deepEqual(r.closing.map((c) => [c.company, c.days]), [['Acme', 2]]);
  assert.ok(!r.fresh.some((f) => f.company === 'Old'));
  const out = renderReport(r, { lang: 'zh' });
  assert.match(out.subject, /日报 2026-12-10/);
  assert.ok(!out.html.includes('<b>New') && !out.html.includes('href="javascript'));
  const counts = renderReport(r, { detail: 'counts' });
  assert.ok(!counts.text.includes('Acme') && !counts.html.includes('Acme'));
});

test('nothing is sent on its own before a test message, twice a day, or to a changed address', async () => {
  const home = newHome(), profile = loadProfile(home), sent = [];
  const open = async (server) => ({ sendMail: async (m) => { sent.push({ ...m, server }); return {}; }, close() {} });
  await withMail(home, async () => {
    assert.throws(() => saveReport(home, { to: `${at('a')}, ${at('b')}` }), /one email address/);
    saveReport(home, { to: at('you'), lang: 'en' });
    assert.throws(() => saveReport(home, { on: true }), /test message/);
    assert.equal((await sendReport({ home, profile, auto: true, open })).skipped, 'off');
    assert.equal((await testReport(home, { open })).ok, true);
    saveReport(home, { on: true });
    assert.equal((await sendReport({ home, profile, auto: true, open, today: '2026-12-10' })).ok, true);
    assert.equal((await sendReport({ home, profile, auto: true, open, today: '2026-12-10' })).skipped, 'already sent today');
    assert.deepEqual(sent.map((m) => [m.to, m.from, m.server.host]), [[at('you'), at('me'), 'smtp.gmail.com'], [at('you'), at('me'), 'smtp.gmail.com']]);
    saveReport(home, { to: at('other') });
    assert.equal((await sendReport({ home, profile, auto: true, open, today: '2026-12-11' })).skipped, 'not tested');
    const failed = await sendReport({ home, profile, open: async () => ({ sendMail: async () => { throw Object.assign(new Error('535 no'), { code: 'EAUTH' }); } }) });
    assert.deepEqual([failed.ok, failed.reason, reportState(home).lastError.reason], [false, 'login', 'login']);
  });
});

test('the password is not sent to a mail server without encryption', async () => {
  const home = newHome(), heard = [];
  const server = tcp((s) => { s.write('220 test\r\n'); s.on('data', (d) => { heard.push(String(d)); s.write(/^EHLO/.test(String(d)) ? '250-test\r\n250 AUTH PLAIN LOGIN\r\n' : '502 no\r\n'); }); s.on('error', () => {}); });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  try {
    await withMail(home, async () => {
      saveReport(home, { to: at('you') });
      const { openSmtp } = await import('../src/report.mjs');
      const r = await testReport(home, { open: () => openSmtp({ host: '127.0.0.1', port: server.address().port }) });
      assert.equal(r.ok, false);
      assert.ok(!heard.join('').includes('AUTH PLAIN') && !heard.join('').includes(Buffer.from('app-password').toString('base64')));
    });
  } finally { server.close(); }
});

test('the schedule: one entry per data folder, quoted paths, and it can be removed', () => {
  assert.throws(() => parseTime('25:00'), /HH:MM/);
  const home = join(temp(), "O'Neil 数据"); mkdirSync(home);
  const win = schedulePlan({ home, time: '7:05', platform: 'win32', node: 'C:\\Program Files\\node.exe', cli: 'C:\\x y\\cli.mjs' });
  const script = win.content.toString('utf16le');
  assert.equal(script.charCodeAt(0), 0xfeff);
  assert.ok(script.includes('数据') && script.includes('""C:\\Program Files\\node.exe"" ""C:\\x y\\cli.mjs"" daily --log'));
  assert.equal(win.add[2].AP_TIME, '07:05');
  assert.ok(!win.add[1].join(' ').includes('数据'), 'paths reach PowerShell as variables, not as code');
  const mac = schedulePlan({ home, time: '07:05', platform: 'darwin', node: '/a&b', user: temp() });
  assert.ok(mac.content.includes('<integer>7</integer>') && mac.content.includes('/a&#38;b'));
  const linux = schedulePlan({ home: '/tmp/a b%', time: '07:05', platform: 'linux', node: '/usr/bin/node' });
  assert.match(linux.cron.line, /^5 7 \* \* \* /);
  assert.ok(!/[^\\]%/.test(linux.cron.line));
  const ran = [];
  addSchedule(home, '07:05', { platform: 'win32', exec: (c) => ran.push(c[0]) });
  assert.ok(existsSync(win.file));
  assert.equal(readAuto(home).schedule.time, '07:05');
  removeSchedule(home, { platform: 'win32', exec: (c) => ran.push(c[0]) });
  assert.deepEqual([existsSync(win.file), readAuto(home).schedule, ran.length], [false, undefined, 3]);
});

const job = (n, extra = {}) => ({ company: 'Acme', title: `Analyst ${n}`, url: `https://jobs.example.com/${n}`, location: 'Lyon', provider: 'jobrxiv', ...extra });
const profileFor = (home) => ({ ...loadProfile(home), sources: { ...loadProfile(home).sources, boards: [{ name: 'jobRxiv', provider: 'jobrxiv', keywords: ['analyst'] }, { name: 'Off', provider: 'daad', enabled: false, keywords: ['x'] }] } });

test('the search folder holds sources and search terms and nothing about the user', () => {
  const home = newHome(), dir = temp();
  const p = { ...profileFor(home), candidate: { name: 'Sam Secret', summary: 'secret summary', facts: ['secret fact'] }, answers: { phone: 'secret phone' }, filters: { excludeCompanies: ['Secret Employer'] } };
  const r = initCloud(p, dir, 'github', { random: () => 0.5 });
  const all = ['search.json', 'README.md', '.github/workflows/search.yml'].map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
  assert.ok(!/secret (?!s)|Sam|Employer/i.test(all.replace(/secrets\./g, '')));
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'search.json'), 'utf8')).sources.boards.map((b) => b.name), ['jobRxiv']);
  assert.match(all, /cron: '30 3 \* \* \*'/);
  assert.deepEqual(r.keys, []);
  initCloud(p, dir, 'github', { random: () => 0 });
  assert.match(readFileSync(join(dir, '.github/workflows/search.yml'), 'utf8'), /'30 3/, 'an update keeps the minute');
  const other = temp(); writeFileSync(join(other, 'mine.txt'), 'x');
  assert.throws(() => initCloud(p, other), /empty folder/);
});

test('cloud run keeps results, names what is new once, and the pull goes through the local filters', async () => {
  const home = newHome(), dir = temp(), profile = profileFor(home);
  profile.filters = { ...profile.filters, excludeCompanies: ['Blocked'] };
  initCloud(profile, dir, 'server');
  const scan = (jobs, error) => ({ boards: async () => ({ jobs, errors: [], perCompany: [{ company: 'jobRxiv', provider: 'jobrxiv', found: jobs.length, kept: jobs.length, error }] }) });
  const quiet = () => {};
  const first = await runCloud(dir, { today: '2026-12-10', log: quiet, scans: scan([job(1), job(2, { title: 'x](http://evil.example) @someone' }), job(3, { company: 'Blocked' })]) });
  assert.equal(first.fresh.length, 3);
  assert.ok(!readFileSync(join(dir, 'NEW.md'), 'utf8').includes('x](http'));
  const second = await runCloud(dir, { today: '2026-12-11', log: quiet, scans: scan([job(1)]) });
  assert.deepEqual([second.fresh.length, second.jobs.length, readFileSync(join(dir, 'NEW.md'), 'utf8')], [0, 3, '']);
  assert.equal((await runCloud(dir, { today: '2027-03-01', log: quiet, scans: scan([job(9)]) })).jobs.length, 1, 'old results are dropped');

  await runCloud(dir, { log: quiet, scans: scan([job(1), job(3, { company: 'Blocked' })]) });
  saveCloud(home, dir);
  const got = await pullCloud({ home, profile });
  const text = readFileSync(join(home, 'data', 'pipeline.md'), 'utf8');
  assert.ok(got.added >= 1 && text.includes('jobs.example.com/1') && !text.includes('Blocked'));
  assert.equal((await pullCloud({ home, profile })).added, 0);
  assert.deepEqual(withoutCloud(profile, readAuto(home).cloud).covered, ['jobRxiv']);
  assert.deepEqual(withoutCloud(profile, readAuto(home).cloud, Date.now() + 48 * 3600000).covered, [], 'old results do not replace a local scan');
});

test('results from outside are data: odd entries are dropped, the token stays with its address', async () => {
  const home = newHome(), seen = [];
  const body = { scannedAt: new Date().toISOString(), jobs: [job(1, { title: 'A | B\n- [ ] https://x.example/2 | C | D' }), { title: 'x', url: 'javascript:alert(1)' }, { title: 'y', url: 'file:///c' }, null].filter(Boolean), sources: 'none' };
  const server = createServer((q, r) => { seen.push(q.headers.authorization); if (q.url === '/go') { r.writeHead(302, { location: '/r' }).end(); return; } r.end(JSON.stringify(body)); });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  const base = `http://127.0.0.1:${server.address().port}`;
  process.env.APPLY_PILOT_CLOUD_TOKEN = 't0ken';
  try {
    assert.throws(() => saveCloud(home, 'http://jobs.example.com/results.json'), /https/);
    assert.throws(() => saveCloud(home, `https://${at('user:pw', 'jobs.example.com')}/r`), /token/);
    saveCloud(home, `${base}/r`);
    assert.equal((await pullCloud({ home, profile: profileFor(home) })).added, 1);
    assert.equal(readFileSync(join(home, 'data', 'pipeline.md'), 'utf8').split('\n').filter((l) => l.startsWith('- [ ]')).length, 1);
    assert.deepEqual(seen, ['Bearer t0ken']);
    saveCloud(home, `${base}/go`);
    await assert.rejects(pullCloud({ home, profile: profileFor(home) }));
    assert.equal(seen.length, 2, 'a redirect is not followed with a token');
    assert.ok(readAuto(home).cloud.error);
  } finally { delete process.env.APPLY_PILOT_CLOUD_TOKEN; server.close(); }
});

test('the command line of an older settings file keeps working: parts are saved side by side', () => {
  const home = newHome();
  saveAuto(home, 'report', { to: at('a') }); saveAuto(home, 'schedule', { time: '08:00' }); saveAuto(home, 'schedule', null);
  assert.deepEqual(Object.keys(readAuto(home)), ['report']);
});

test('MCP: agents can read and hand in results, which wait in the review queue', async () => {
  const home = newHome();
  writeFileSync(join(home, 'data', 'pipeline.md'), '- [ ] https://jobs.example.com/1 | Acme | Analyst\n');
  const fetch = async () => ({ text: 'Analyst position in Lyon' });
  const call = async (name, args = {}) => (await answer({ id: 1, method: 'tools/call', params: { name, arguments: args } }, { home, fetch })).result;
  assert.equal(await answer({ method: 'notifications/initialized' }, { home }), null);
  assert.equal((await answer({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { home })).result.protocolVersion, '2025-06-18');
  const { tools } = (await answer({ id: 1, method: 'tools/list' }, { home })).result;
  assert.ok(tools.length >= 8 && !tools.some((t) => /send|approve|status/.test(t.name)));
  assert.match((await call('evaluation_task', { url: 'https://jobs.example.com/1' })).content[0].text, /RUBRIC/);
  assert.match((await call('evaluation_task', { url: 'http://127.0.0.1/secret' })).content[0].text, /not an open posting/);
  const ratings = Object.fromEntries(loadProfile(home).scoring.dimensions.map((d) => [d.id, { score: 5, reason: 'x' }]));
  const ok = await call('submit_evaluation', { url: 'https://jobs.example.com/1', answer: { ratings, summary: 's', gaps: [] } });
  assert.ok(!ok.isError, ok.content[0].text);
  assert.equal(new ReviewQueue(reviewFile(home)).pending().length, 1);
  assert.equal(new Tracker(join(home, 'data', 'applications.md')).rows().length, 0);
  assert.ok((await call('submit_evaluation', { url: 'https://jobs.example.com/1', answer: { ratings } })).isError);
  assert.ok((await call('get_application', { num: 'x' })).isError);
  assert.equal((await answer({ id: 1, method: 'tools/call', params: { name: 'constructor' } }, { home })).error.code, -32602);
  const out = execFileSync(process.execPath, ['bin/apply-pilot.mjs', 'mcp'], { env: { ...process.env, APPLY_PILOT_HOME: home }, input: '{"jsonrpc":"2.0","id":1,"method":"ping"}\nnot json\n', encoding: 'utf8' });
  assert.deepEqual(out.trim().split('\n').map((l) => JSON.parse(l).id).sort(), [1, null]);
});
