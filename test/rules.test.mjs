import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readAgentState, saveAgent, saveBackup } from '../src/agents.mjs';
import { startRun } from '../src/auto.mjs';
import { loadProfile } from '../src/config.mjs';
import { askWithBackup, runToday, setupState } from '../src/daily.mjs';
import { parseModelJson } from '../src/evaluate.mjs';
import { initHome, setAiMode } from '../src/home.mjs';
import { ReviewQueue, applyDecision, reviewFile } from '../src/review.mjs';
import { addressIn, deadlineIn, matchOf, plainFollowup, plainKind, rulesOut } from '../src/rules.mjs';
import { Tracker } from '../src/tracker.mjs';
import { OPENCODE_OFF, workerCommand } from '../src/worker.mjs';

const today = '2026-12-10';
const long = (text) => ({ text: `${text}. ${'The team works on site with six colleagues. '.repeat(12)}` });
const newHome = () => {
  const home = mkdtempSync(join(tmpdir(), 'ap-rules-'));
  initHome(home, 'generic');
  writeFileSync(join(home, 'data', 'pipeline.md'), '# Pipeline\n\n- [ ] https://jobs.example.com/1 | Acme | Office clerk\n- [ ] https://jobs.example.com/2 | Beta | Tablet formulation intern\n');
  return home;
};
const withFocus = (home, extra = {}) => {
  const p = loadProfile(home);
  return { ...p, focus: 'job', ...extra, daily: { ...p.daily, ...extra.daily }, sources: { ...p.sources, boards: [{ name: 'X', provider: 'jobrxiv', keywords: ['tablet formulation'] }] } };
};

test('a deadline is read only next to a word that says so, and only when it is unambiguous', () => {
  for (const [text, want] of [['Application deadline: 15 January 2027', '2027-01-15'], ['Date limite de candidature : 3 février 2027', '2027-02-03'], ['Bewerbungsfrist: 31.01.2027', '2027-01-31'], ['截止日期：2027年1月9日', '2027-01-09'], ['Apply by January 5th, 2027', '2027-01-05'],
    ['deadline 03/04/2027', ''], ['Deadline 1 Jan 2027, closing date 2 Jan 2027', ''], ['The deadline is flexible. Start 1 March 2027', ''], ['Deadline: 31 February 2027', '']]) assert.equal(deadlineIn(text), want, text);
});

test('mail is sorted by rules only when the wording is plain', () => {
  const kind = (text, subject = 'Your application') => plainKind({ subject, text })?.kind || null;
  assert.equal(kind('Thank you for applying. Unfortunately we will not be moving forward with your application.'), 'rejection');
  assert.equal(kind('We have received your application. If you are shortlisted, we will invite you to an interview.'), 'auto');
  assert.equal(kind('Votre candidature n’a pas été retenue.'), 'rejection');
  assert.equal(kind('We would like to invite you to an online interview.'), 'interview');
  assert.equal(kind('Thanks for your application. Could you send your transcript?'), null, 'a question needs an answer');
  assert.equal(kind('If you do not hear from us, your application was not successful.'), null);
  assert.equal(kind('We regret to inform you that the first date is taken. We would like to invite you to an interview on Friday.'), null, 'two signs that disagree');
});

test('a posting that matches the search terms and experience ranks higher; dislikes lower it', () => {
  const p = { sources: { boards: [{ keywords: ['tablet formulation'] }] }, candidate: { summary: 'Pharmacy', facts: ['HPLC and dissolution testing'] }, preferences: { dislikes: ['night shifts'] }, filters: {} };
  const good = matchOf(p, { title: 'Formulation of tablets: tablet scientist', text: 'HPLC, dissolution' }).score;
  assert.ok(good > matchOf(p, { title: 'Accountant' }).score);
  assert.ok(good > matchOf(p, { title: 'Formulation of tablets: tablet scientist', text: 'HPLC, dissolution, night shifts' }).score);
});

test('without an AI, postings are screened, follow-ups drafted, and nothing gets a score in the tracker', async () => {
  const home = newHome();
  const t = new Tracker(join(home, 'data', 'applications.md'));
  t.add({ date: '2026-10-01', company: 'Gamma', role: 'Intern', status: 'Applied', notes: `2026-10-01: sent to ${['pat', 'gamma.example'].join('@')}` });
  t.save();
  const profile = withFocus(home, { daily: { ai: 'off' } });
  const fetch = async (url) => long(url.endsWith('1') ? 'Office work. Deadline: 1 December 2026' : 'Tablet formulation in the lab');
  const res = await runToday({ home, profile, agent: null, steps: ['evaluate', 'followups', 'letters'], fetch, log: () => {}, today });
  assert.deepEqual([res.screened, res.evaluated, res.drafted, res.letters, res.errors], [2, 0, 1, 0, []]);
  const queue = new ReviewQueue(reviewFile(home));
  const [first, second, follow] = queue.pending();
  assert.equal(first.payload.company, 'Beta', 'the better match comes first');
  assert.deepEqual(second.payload.filters, ['the deadline has passed: 2026-12-01']);
  assert.match(follow.payload.body, /1 October 2026/);
  const ctx = { queue, home, profile, trackerFile: join(home, 'data', 'applications.md'), today };
  const { num } = applyDecision({ ...ctx, id: first.id, action: 'approve' });
  assert.equal(new Tracker(ctx.trackerFile).get(num).score, '-');
  assert.equal(applyDecision({ ...ctx, id: second.id, action: 'retry' }).status, 'retry');
  assert.ok(!existsSync(join(home, 'data', 'run.lock')));
});

test('rules first: a posting past its deadline costs no AI request, and a stopped AI does not hold up follow-ups', async () => {
  const home = newHome();
  const t = new Tracker(join(home, 'data', 'applications.md'));
  t.add({ date: '2026-10-01', company: 'Gamma', role: 'Intern', status: 'Applied', notes: `2026-10-01: sent to ${['pat', 'gamma.example'].join('@')}` });
  t.save();
  let asked = 0;
  const ask = async () => { asked += 1; throw Object.assign(new Error('quota used up'), { reason: 'quota' }); };
  const res = await runToday({ home, profile: withFocus(home), agent: 'claude', steps: ['evaluate', 'followups'], ask, fetch: async (u) => long(u.endsWith('2') ? 'Tablet formulation. Deadline: 1 December 2026' : 'Clerk'), log: () => {}, today });
  assert.deepEqual([asked, res.screened, res.evaluated, res.drafted, res.stopped], [1, 1, 0, 1, 'quota']);
});

test('the backup takes over when the first AI cannot answer, not when its answer is bad', async () => {
  const home = newHome();
  saveAgent(home, 'claude'); saveBackup(home, 'deepseek');
  assert.equal(readAgentState(home).backup, 'deepseek');
  const used = [];
  const ask = askWithBackup(home, 'claude', () => {}, async (a) => { used.push(a); if (a === 'claude') throw Object.assign(new Error('not logged in'), { reason: 'login' }); return 'ok'; });
  assert.equal(await ask({}), 'ok'); await ask({});
  assert.deepEqual(used, ['claude', 'deepseek', 'deepseek']);
  await assert.rejects(askWithBackup(home, 'claude', () => {}, async () => { throw Object.assign(new Error('x'), { reason: 'other' }); })({}), /x/);
});

test('setup needs no AI once the user chose to work without one', () => {
  const home = newHome();
  assert.equal(setupState(loadProfile(home), {}).agent, false);
  setAiMode(home, 'off');
  assert.equal(setupState(loadProfile(home), {}).agent, true);
  assert.throws(() => setAiMode(home, 'x'), /auto, full or off/);
});

test('two runs in one data folder do not overlap, and a dead one does not block', () => {
  const home = newHome();
  const end = startRun(home);
  assert.throws(() => startRun(home), /another run/);
  end();
  writeFileSync(join(home, 'data', 'run.lock'), '999999999');
  startRun(home)();
});

test('follow-up text: languages, own text, and only an unambiguous address', () => {
  const row = { num: 1, company: 'Acme', role: 'Intern', date: '2026-10-01', status: 'Applied', notes: '2026-10-02: applied on the website' };
  const p = (letterLanguage, followup) => ({ candidate: { name: 'Sam' }, writing: { letterLanguage, followup, forbiddenClaims: [] } });
  assert.match(plainFollowup(p('French'), row, today).body, /octobre 2026/);
  assert.match(plainFollowup(p('German'), row, today).body, /Oktober 2026/);
  assert.match(plainFollowup(p('中文'), row, today).body, /2026年10月/);
  assert.equal(plainFollowup(p('English', { subject: 'Re {role}', body: 'Hi {company} from {name}' }), row, today).body, 'Hi Acme from Sam');
  const at = (n) => [n, 'x.example'].join('@');
  assert.equal(addressIn(`sent to ${at('a')}`), at('a'));
  assert.equal(addressIn(`sent to ${at('a')}; sent to ${at('b')}`), '');
});

test('funding: only a posting that says there is none is ruled out', () => {
  const p = { focus: 'phd', filters: { fundedOnly: true, excludeCompanies: [], excludeLocations: [], excludeKeywords: [], requireKeywords: [] }, preferences: {} };
  assert.equal(rulesOut(p, { role: 'PhD' }, 'This project is self-funded.', today).filters.length, 1);
  assert.equal(rulesOut(p, { role: 'PhD' }, 'Funding is discussed at the interview.', today).filters.length, 0);
});

test('answers with thoughts, fences or two objects are read', () => {
  assert.deepEqual(parseModelJson('<think>{"a":0} hm</think>\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseModelJson('Example {x}. Answer: {"a":"}","b":2} and {"c":1}'), { a: '}', b: 2 });
});

test('opencode runs without tools', () => {
  assert.deepEqual(workerCommand('opencode', '', 'a/b'), ['run', '--pure', '--title', 'apply-pilot', '-m', 'a/b']);
  assert.deepEqual([OPENCODE_OFF.permission, OPENCODE_OFF.tools['*'], OPENCODE_OFF.share], ['deny', false, 'disabled']);
  assert.ok(readFileSync('src/worker.mjs', 'utf8').includes('OPENCODE_CONFIG_CONTENT'));
});
