// Automatic mail from recruiting systems, and scans that run side by side.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runToday } from '../src/daily.mjs';
import { initHome } from '../src/home.mjs';
import { loadProfile } from '../src/config.mjs';
import { findApplication, isNoise, mailPrompt, parseMessage, saveMailSettings } from '../src/mail.mjs';
import { ReviewQueue, applyDecision, reviewFile } from '../src/review.mjs';
import { inLanes, siteOf } from '../src/scan/lanes.mjs';
import { scanBoards } from '../src/scan/boards.mjs';
import { scanPortals } from '../src/scan/portals.mjs';
import { brokenSources, lastScans, sourceState } from '../src/sources.mjs';
import { Tracker } from '../src/tracker.mjs';

const row = (num, company, role, more = {}) => ({ num, company, role, status: 'Applied', date: '2026-10-01', notes: '', url: '', ...more });
const rows = [
  row(1, 'Acme Pharma GmbH (Basel)', 'QC intern', { url: 'https://jobs.smartrecruiters.com/Acme/1' }),
  row(2, 'Acme Pharma', 'Formulation intern', { url: 'https://jobs.smartrecruiters.com/Acme/2' }),
  row(3, 'Borealis Bio', 'Data intern', { url: 'https://borealis.wd3.myworkdayjobs.com/x' }),
  row(4, 'Target', 'Analyst'),
  row(5, '示例生物', '研发实习'),
  row(6, 'Closed Co', 'Intern', { status: 'Rejected' }),
  row(7, 'Later Labs', 'Intern', { date: '2026-12-01' }),
  row(8, 'Delta', 'Intern', { url: 'https://careers.delta-lab.example/9' }),
];
const mail = (from, subject, text = '', more = {}) => ({ from, subject, text, date: '2026-10-20', headers: '', ...more });
// Recruiting services' own sender addresses, put together here so the repository holds no real-looking address.
const at = (who, site) => `${who}@${site}`;
const WORKDAY = at('no-reply', 'myworkday.com'), SMART = at('no-reply', 'smartrecruiters.com');
const num = (m) => findApplication(m, rows)?.row?.num ?? null;

test('a no-reply message finds its application by sender, subject, own site or text', () => {
  assert.equal(num(mail(`Borealis Bio <${WORKDAY}>`, 'Your application', 'Unfortunately…')), 3);
  assert.equal(num(mail(SMART, 'Your application to Acme Pharma', 'We regret that the QC intern position is filled.')), 1);
  assert.equal(num(mail('noreply@delta-lab.example', 'Update on your application', 'We have decided…')), 8);
  assert.equal(num(mail(at('do_not_reply', 'myworkday.com'), 'Update', 'Thank you for applying to Borealis Bio. We will not proceed.')), 3);
  assert.equal(num(mail('noreply@ats.example', '示例生物：面试通知', '感谢您应聘研发实习。')), 5);
});

test('an automatic message is not guessed or matched by accident', () => {
  assert.deepEqual(findApplication(mail(SMART, 'Your application to Acme Pharma', 'We will not proceed.'), rows).unsure.map((r) => r.num), [1, 2]);
  assert.equal(num(mail(SMART, 'Your application', 'Thank you for applying to Somebody Else.')), null, 'a shared system says nothing about the employer');
  assert.equal(num(mail('no-reply@shop.example', 'Your order', 'Your Borealis Bio order has shipped.')), null, 'not about an application');
  assert.equal(num(mail('no-reply@x.example', 'Your application', 'We set a new target for this year.')), null, 'an ordinary word is not the company');
  assert.equal(num(mail('no-reply@x.example', 'Your application to Target', '')), 4);
  assert.equal(num(mail('no-reply@x.example', 'Your application to Closed Co', '')), null);
  assert.equal(num(mail('no-reply@x.example', 'Your application to Later Labs', '')), null, 'the message is older than the application');
  assert.ok(findApplication(mail('no-reply@x.example', 'Your applications to Borealis Bio and Target', ''), rows).unsure);
  assert.equal(num(mail(`Someone <${at('someone', 'smartrecruiters.com')}>`, 'Hello', 'A question.')), null, 'a person on a shared system is not tied to the first employer there');
});

test('codes, passwords, adverts and lists are left out', () => {
  for (const m of [
    mail(`Borealis Bio <${WORKDAY}>`, 'Verify your email', 'To finish your application…'),
    mail(`Borealis Bio <${WORKDAY}>`, 'Your application', 'Your verification code is 123456.'),
    mail('Acme Pharma <no-reply@x.example>', 'Réinitialisation de votre mot de passe'),
    mail('no-reply@x.example', '示例生物 验证码', '1234'),
    mail('no-reply@x.example', 'New jobs at Acme Pharma', 'Send your application'),
    mail('Acme Pharma <no-reply@x.example>', 'Your application', '', { headers: 'List-Unsubscribe: <x>' }),
  ]) assert.equal(isNoise(m), true, m.subject);
  for (const m of [
    mail(`Borealis Bio <${WORKDAY}>`, 'Your application', 'Log in to your account to see the status.'),
    mail('Pat <pat@lab.example>', 'Notification of interview', 'Tuesday?'),
    mail('Pat <pat@lab.example>', 'Re: protein digest', 'Thanks'),
  ]) assert.equal(isNoise(m), false, m.subject);
});

test('only an out-of-office reply counts as automatic without being read', async () => {
  const parse = async () => ({ from: { text: 'a@b.example' }, subject: 's', text: 't' });
  assert.equal((await parseMessage({ uid: 1, source: '', headers: 'Auto-Submitted: auto-generated' }, parse)).auto, false);
  assert.equal((await parseMessage({ uid: 1, source: '', headers: 'Auto-Submitted: auto-replied' }, parse)).auto, true);
  const profile = { candidate: {}, writing: {} };
  assert.match(mailPrompt(profile, mail('no-reply@x.example', 's'), rows[0], '2026-10-20').user, /takes no answer/);
  assert.doesNotMatch(mailPrompt(profile, mail('pat@x.example', 's'), rows[0], '2026-10-20').user, /takes no answer/);
});

test('lanes run side by side, one site at a time, in the original order', async () => {
  const busy = {}; let most = 0, now = 0;
  const items = ['a1', 'b1', 'a2', 'c1', 'a3', 'b2'];
  const out = await inLanes(items, (x) => x[0], async (x) => {
    assert.ok(!busy[x[0]], 'one request per site'); busy[x[0]] = true; now += 1; most = Math.max(most, now);
    await new Promise((r) => { setTimeout(r, 10); });
    busy[x[0]] = false; now -= 1; return x;
  }, 2);
  assert.deepEqual(out, items);
  assert.equal(most, 2);
  assert.deepEqual(await inLanes([], String, String), []);
  assert.equal(siteOf('https://a.wd3.myworkdayjobs.com/x'), siteOf('https://b.wd5.myworkdayjobs.com/y'));
});

test('a failing source does not touch the others, and results keep the profile order', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const slow = String(url).includes('slow');
    await new Promise((r) => { setTimeout(r, slow ? 40 : 1); });
    if (String(url).includes('bad')) return { ok: false, status: 404 };
    return { ok: true, status: 200, json: async () => ({ offers: [{ title: 'Intern', careers_url: `${url}1`, city: 'X' }] }) };
  };
  try {
    const companies = [['Slow', 'https://slow.one.example'], ['Bad', 'https://bad.two.example'], ['Fast', 'https://fast.three.example']].map(([name, url]) => ({ name, url, provider: 'recruitee' }));
    companies.splice(1, 0, { name: 'Odd', url: 'https://x.example', provider: 'nope' });
    const r = await scanPortals({ sources: { portals: { companies } } }, { log: () => {} });
    assert.deepEqual(r.perCompany.map((c) => [c.company, c.found, Boolean(c.error)]), [['Slow', 1, false], ['Odd', 0, true], ['Bad', 0, true], ['Fast', 1, false]]);
    assert.deepEqual(r.jobs.map((j) => j.company), ['Slow', 'Fast']);
  } finally { globalThis.fetch = real; }
});

test('the command line refuses a folder whose tracker it could not write back', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ap-home-'));
  mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'data', 'applications.md'), '| Firm | Job |\n|---|---|\n| A | B |\n');
  const env = { ...process.env, APPLY_PILOT_SETTINGS: join(dir, 'settings.json'), APPLY_PILOT_HOME: '' };
  assert.throws(() => execFileSync(process.execPath, ['bin/apply-pilot.mjs', 'home', dir], { env, stdio: 'pipe' }), /cannot be used as it is/);
});

test('the daily check sorts a robot rejection, drafts no reply, and names what it cannot place', async () => {
  const home = mkdtempSync(join(tmpdir(), 'ap-home-'));
  initHome(home, 'generic');
  const t = new Tracker(join(home, 'data', 'applications.md'));
  for (const r of rows.slice(0, 3)) t.add({ date: r.date, company: r.company, role: r.role, status: r.status, notes: '', url: r.url });
  t.save();
  saveMailSettings(home, { provider: 'gmail', days: 14 });
  const kept = [process.env.APPLY_PILOT_MAIL_USER, process.env.APPLY_PILOT_MAIL_PASSWORD];
  process.env.APPLY_PILOT_MAIL_USER = 'me@example.com'; process.env.APPLY_PILOT_MAIL_PASSWORD = 'x';
  const inbox = [
    { from: `Borealis Bio <${WORKDAY}>`, subject: 'Your application', text: 'We will not proceed.' },
    { from: SMART, subject: 'Your application to Acme Pharma', text: 'We will not proceed.' },
    { from: `Borealis Bio <${WORKDAY}>`, subject: 'Your application', text: 'Your security code is 987654' },
  ];
  const client = { mailbox: { uidValidity: 1 }, getMailboxLock: async () => ({ release() {} }), search: async () => [1, 2, 3], fetchOne: async (uid) => ({ source: uid, headers: 'auto-submitted: auto-generated' }), logout: async () => {} };
  const parse = async (uid) => { const m = inbox[uid - 1]; return { from: { text: m.from }, subject: m.subject, text: m.text, date: new Date('2026-10-20'), messageId: `<${uid}@x>` }; };
  const asked = [], said = [];
  try {
    const res = await runToday({ home, profile: { ...loadProfile(home), daily: { ...loadProfile(home).daily, ai: 'full' } }, agent: 'codex', steps: ['mail'], today: '2026-10-21', log: (l) => said.push(l), mail: { open: async () => client, parse }, ask: async (p) => { asked.push(p.user); return JSON.stringify({ kind: 'rejection', summary: 'Not selected.', needsReply: true, reply: 'Thank you.' }); } });
    assert.deepEqual([res.mail, res.mailUnsure, res.errors], [1, 1, []]);
    assert.equal(asked.length, 1);
    assert.ok(!asked.join().includes('987654'));
    const queue = new ReviewQueue(reviewFile(home));
    const [item, open] = queue.pending();
    assert.deepEqual([item.payload.company, item.payload.kind, item.payload.noReply, item.payload.reply], ['Borealis Bio', 'rejection', true, '']);
    assert.ok(said.some((l) => l.includes('Acme Pharma') && l.includes('left for you to choose')));
    assert.deepEqual(open.payload.choices.map((c) => c.num), [1, 2]);
    const trackerFile = join(home, 'data', 'applications.md');
    const decide = (edits) => applyDecision({ queue, id: open.id, action: 'log', edits, home, profile: loadProfile(home), trackerFile, today: '2026-10-21' });
    for (const edits of [{}, { num: '2' }, { num: '3', kind: 'rejection' }, { num: '2', kind: 'nonsense' }]) assert.throws(() => decide(edits), /choose the application/);
    assert.deepEqual([decide({ num: '2', kind: 'rejection' }).status, new Tracker(trackerFile).get(2).status, new Tracker(trackerFile).get(1).status], ['Rejected', 'Rejected', 'Applied']);
  } finally {
    ['APPLY_PILOT_MAIL_USER', 'APPLY_PILOT_MAIL_PASSWORD'].forEach((k, i) => { if (kept[i] === undefined) delete process.env[k]; else process.env[k] = kept[i]; });
  }
});

test('a feed that turned into a web page is an error, an empty feed is not', async () => {
  const real = globalThis.fetch;
  const scan = async (body) => {
    globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => body });
    try { return await scanBoards({ sources: { boards: [{ name: 'DAAD', provider: 'daad', keywords: ['x'] }] } }, { log: () => {} }); } finally { globalThis.fetch = real; }
  };
  assert.match((await scan('<!doctype html><html><title>Moved</title></html>')).errors[0], /web page instead of its job feed/);
  assert.deepEqual((await scan('<?xml version="1.0"?><rss version="2.0"><channel></channel></rss>')).errors, []);
});

test('the panel knows how each source did last, also after a scan of one source', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ap-home-'));
  const put = (name, at, perCompany) => writeFileSync(join(dir, name), JSON.stringify({ scannedAt: at, perCompany }));
  put('boards-2026-12-01-1764550000000.json', '2026-12-01T00:00:00Z', [{ company: 'DAAD', provider: 'daad', found: 5, kept: 2 }, { company: 'jobRxiv', provider: 'jobrxiv', found: 9, kept: 1 }, { company: 'Off', provider: 'pasteur', found: 0, kept: 0, error: 'x' }]);
  put('boards-2026-12-02-1764640000000.json', '2026-12-02T00:00:00Z', [{ company: 'DAAD', provider: 'daad', found: 0, kept: 0, error: 'web page' }]);
  writeFileSync(join(dir, 'boards-2026-12-03-1764730000000.json'), '{"half');
  const scans = lastScans(dir);
  const profile = { sources: { boards: [{ name: 'DAAD', provider: 'daad' }, { name: 'jobRxiv', provider: 'jobrxiv' }, { name: 'Off', provider: 'pasteur', enabled: false }] } };
  assert.deepEqual(brokenSources(profile, scans).map((b) => b.name), ['DAAD']);
  assert.equal(sourceState(profile, scans).find((s) => s.id === 'jobrxiv').last.found, 9);
  assert.deepEqual(lastScans(join(dir, 'none')), {});
});
