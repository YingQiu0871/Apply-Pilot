// Jobs and internships, or PhD positions: what changes with the user's choice.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadProfile } from '../src/config.mjs';
import { evaluationPayload, followupPrompt, profilePrompt } from '../src/daily.mjs';
import { buildPrompt, finishEvaluation } from '../src/evaluate.mjs';
import { checkedDeadline, claimsReading, setFocus, wrongKind } from '../src/focus.mjs';
import { followUpStatus } from '../src/followups.mjs';
import { initHome, savePreferences } from '../src/home.mjs';
import { letterCandidates, letterPrompt, validateLetter } from '../src/letters.mjs';
import { ReviewQueue, applyDecision, reviewFile } from '../src/review.mjs';
import { setCountries, updateSource } from '../src/sources.mjs';
import { Tracker, deadlineOf, lastActivity } from '../src/tracker.mjs';
import { triage } from '../src/triage.mjs';

const newHome = () => initHome(mkdtempSync(join(tmpdir(), 'ap-focus-'))).home;
const raw = (home) => JSON.parse(readFileSync(join(home, 'profile.json'), 'utf8'));
const ids = (home) => raw(home).scoring.dimensions.map((d) => d.id);

test('the focus sets rubric, follow-up and searches, and can be changed back', () => {
  const home = newHome();
  assert.equal(loadProfile(home).focus, undefined);
  savePreferences(home, { likes: 'small teams' });
  assert.deepEqual(setFocus(home, 'phd'), { focus: 'phd', ownRubric: false });
  assert.deepEqual(ids(home), ['research_fit', 'funding', 'eligibility', 'timeline', 'supervision', 'preference']);
  assert.deepEqual([raw(home).followUp.afterDays, raw(home).followUp.afterDeadline, raw(home).filters.fundedOnly], [21, true, true]);
  assert.match(raw(home).sources.linkedin.jobs[0].q, /PhD/);
  savePreferences(home, { likes: 'small teams', weights: { funding: 40 }, fundedOnly: false });
  setFocus(home, 'phd');
  assert.equal(raw(home).scoring.dimensions[1].weight, 40, 'choosing the same focus again keeps the weights');
  assert.equal(raw(home).filters.fundedOnly, false, 'and the answer about funding');
  setFocus(home, 'job');
  assert.deepEqual(ids(home), ['core_fit', 'learning', 'language', 'timing', 'employer', 'preference']);
  assert.deepEqual([raw(home).followUp.afterDays, raw(home).followUp.afterDeadline], [14, false]);
  assert.throws(() => setFocus(home, 'other'), /one of/);
});

test('what the user set themselves stays', () => {
  const home = newHome();
  const p = raw(home);
  p.scoring.dimensions = [{ id: 'mine', label: 'Mine', weight: 100, guide: 'g' }];
  p.followUp.afterDays = 30;
  p.sources.linkedin.jobs = [{ q: 'my query', geo: 'EU' }];
  writeFileSync(join(home, 'profile.json'), JSON.stringify(p));
  assert.equal(setFocus(home, 'phd').ownRubric, true);
  assert.deepEqual([ids(home), raw(home).followUp.afterDays, raw(home).sources.linkedin.jobs[0].q], [['mine'], 30, 'my query']);
});

test('titles that clearly belong to the other search are left out, unclear ones stay', () => {
  const phd = ['PhD position in drug delivery', 'PhD Student (m/f/d)', 'PhD in Pharmaceutics', 'Doctoral researcher, 3D printing', 'Doktorand:in Pharmazie', 'Offre de thèse : formulation', 'Funded studentship in chemistry', 'Imaging of cells (PhD)', '药剂学博士生招生', 'Two Ph.D. candidates'];
  const trainee = ['Internship in formulation', 'Stage M2 formulation', 'Praktikum Analytik', 'Laboratory technician', 'Imaging of cells (Master)', '制剂实习生', "Master's thesis: tablets"];
  const open = ['Scientist, PhD required', 'PhD level chemist', 'Research associate', 'Late-stage development scientist', 'Postdoctoral researcher', 'Post-doctoral position', 'Early Stage Researcher'];
  for (const t of phd) assert.deepEqual([wrongKind(t, 'job'), wrongKind(t, 'phd')], [true, false], t);
  for (const t of trainee) assert.deepEqual([wrongKind(t, 'job'), wrongKind(t, 'phd')], [false, true], t);
  for (const t of open) assert.deepEqual([wrongKind(t, 'job'), wrongKind(t, 'phd')], [false, false], t);
  const scan = { jobs: [...phd, ...trainee, ...open].map((title, i) => ({ title, company: `C${i}`, url: `https://x.example/${i}` })) };
  const base = loadProfile(newHome());
  assert.equal(triage(scan, [], base).filtered.length, 0, 'without a focus nothing changes');
  assert.equal(triage(scan, [], { ...base, focus: 'job' }).filtered.length, phd.length);
  assert.equal(triage(scan, [], { ...base, focus: 'phd' }).filtered.length, trainee.length);
});

const rate = (home) => Object.fromEntries(raw(home).scoring.dimensions.map((d) => [d.id, { score: 5, reason: 'r' }]));

test('a PhD posting is read for deadline, funding, supervisor and requirements', () => {
  const home = newHome();
  setFocus(home, 'phd');
  const profile = loadProfile(home);
  assert.match(buildPrompt(profile, 'x').user, /"funding": \{"status"/);
  assert.match(buildPrompt(profile, 'x').system, /PhD positions/);
  const posting = 'PhD project. Apply by 15 January 2099. Salary for 4 years.';
  const answer = { company: 'Uni', role: 'PhD', ratings: rate(home), deadline: '2099-01-15', funding: { status: 'full', detail: 'salary for 4 years' }, supervisor: 'Dr. Example', unmet: ['IELTS 7.0'], documents: ['CV', 'transcripts'] };
  const e = evaluationPayload(profile, { url: 'https://x.example/1' }, answer, posting);
  assert.deepEqual([e.decision, e.details.deadline, e.details.funding.status, e.details.unmet, e.details.documents.length], ['Apply', '2099-01-15', 'full', ['IELTS 7.0'], 2]);
  const unfunded = finishEvaluation(profile, { ...answer, funding: { status: 'none', detail: 'self-funded' } }, posting);
  assert.deepEqual([unfunded.decision, unfunded.filters], ['Skip', ['no funding: self-funded']]);
  assert.equal(finishEvaluation({ ...profile, filters: { ...profile.filters, fundedOnly: false } }, { ...answer, funding: { status: 'none' } }, posting).decision, 'Apply');
  assert.equal(finishEvaluation(profile, { ...answer, funding: 'weird' }, posting).details.funding.status, 'unclear');
  const late = finishEvaluation(profile, { ...answer, deadline: '2020-01-15' }, 'Apply by 15 January 2020.');
  assert.equal(late.decision, 'Skip');
  assert.match(late.filters[0], /deadline has passed/);
});

test('a deadline the posting does not show is not believed', () => {
  assert.deepEqual(checkedDeadline('2027-01-15', 'Apply soon'), { deadline: '', sure: false });
  assert.deepEqual(checkedDeadline('2027-01-15', 'Apply by 15 January'), { deadline: '2027-01-15', sure: false });
  assert.deepEqual(checkedDeadline('2027-02-30', 'by 30 February 2027'), { deadline: '', sure: false });
  assert.deepEqual(checkedDeadline('soon', '15'), { deadline: '', sure: false });
  assert.equal(checkedDeadline('2027-01-05', 'Frist: 05.01.2027').sure, true);
});

test('a job posting is read for contract and pay, and a profile without a focus as before', () => {
  const home = newHome();
  const before = buildPrompt(loadProfile(home), 'x');
  assert.ok(!/deadline|funding|"pay"/.test(before.user));
  assert.deepEqual(finishEvaluation(loadProfile(home), { ratings: rate(home), deadline: '2020-01-01' }, '1 2020').filters, []);
  setFocus(home, 'job');
  assert.match(buildPrompt(loadProfile(home), 'x').user, /"contract".*"pay"/s);
});

test('the deadline goes into the tracker, is no activity, and decides order and follow-up', () => {
  const home = newHome();
  setFocus(home, 'phd');
  const profile = loadProfile(home), trackerFile = join(home, 'data', 'applications.md');
  const queue = new ReviewQueue(reviewFile(home));
  const item = queue.add({ type: 'evaluation', key: 'k', title: 't', payload: { company: 'Uni', role: 'PhD', url: 'https://x.example/1', score100: 90, decision: 'Apply', summary: 'Good.', details: { deadline: '2026-11-20' } } });
  applyDecision({ queue, id: item.id, action: 'approve', home, profile, trackerFile, today: '2026-11-01' });
  const row = new Tracker(trackerFile).rows()[0];
  assert.equal(deadlineOf(row.notes), '2026-11-20');
  assert.equal(lastActivity(row, '2026-12-27'), '2026-11-01');
  assert.equal(deadlineOf('截止日期：2027-01-10'), '2027-01-10');
  assert.equal(deadlineOf('2026-10-01: sent; start 2027-09-01'), null);
  const sent = { num: 1, status: 'Applied', date: '2026-11-01', notes: '2026-11-01: sent to a@uni.example [deadline 2026-11-20]' };
  assert.equal(followUpStatus(sent, profile.followUp, '2026-12-01').due, false, '30 days of silence, but only 11 since the deadline');
  assert.equal(followUpStatus(sent, profile.followUp, '2026-12-11').due, true);
  assert.equal(followUpStatus(sent, { afterDays: 21, maxFollowUps: 1 }, '2026-12-01').due, true, 'without the rule the deadline does not matter');
  const ev = (num, notes) => ({ num, status: 'Evaluated', score: '90/100', url: `https://x.example/${num}`, notes });
  assert.deepEqual(letterCandidates([ev(1, '[deadline 2027-03-01]'), ev(2, ''), ev(3, '[deadline 2027-01-05]'), ev(4, '[deadline 2026-12-01]'), ev(5, '')], profile, { has: () => false }, '2026-12-27').map((r) => r.num), [3, 1, 5, 2]);
});

test('letters, follow-ups and the CV step speak of the right thing', () => {
  const home = newHome();
  const row = { num: 1, company: 'Uni', role: 'PhD', notes: '', url: '' };
  const all = (p) => [letterPrompt(p, row, 'jd').system + letterPrompt(p, row, 'jd').user, followupPrompt(p, row, { silentDays: 30 }, '2026-12-27').system, profilePrompt('cv', p.focus).system].join('\n');
  setFocus(home, 'phd');
  const phd = loadProfile(home);
  assert.match(all(phd), /motivation letter[^]*PhD applicant[^]*finds PhD positions/);
  setFocus(home, 'job');
  const job = loadProfile(home);
  assert.match(all(job), /cover letter[^]*job or internship applicant[^]*job-search tool/);
  const body = `${'The project studies release from printed tablets. '.repeat(10)}I have read your recent papers with interest.`;
  assert.throws(() => validateLetter(phd, row)({ body }), /reading that nobody confirmed/);
  assert.ok(validateLetter(job, row)({ body }));
  assert.equal(claimsReading(phd, 'I read out plates at 450 nm. My thesis work included HPLC.'), null);
});

test('countries reach the boards that search by country', () => {
  const home = newHome();
  setCountries(home, ['DE', 'ie']);
  updateSource(home, { id: 'adzuna', on: true, keywords: ['intern'] });
  updateSource(home, { id: 'careerjet', on: true, keywords: ['intern'] });
  updateSource(home, { id: 'jooble', on: true, keywords: ['intern'] });
  const by = () => Object.fromEntries(raw(home).sources.boards.map((b) => [b.provider, b]));
  assert.deepEqual([by().adzuna.countries, by().careerjet.locales, by().jooble.locations], [['de'], ['de_DE', 'en_IE'], ['Germany', 'Ireland']]);
  setCountries(home, ['ie']);
  assert.equal(by().adzuna.enabled, false, 'not covered there: off instead of silently finding nothing');
  assert.throws(() => updateSource(home, { id: 'adzuna', on: true, keywords: ['intern'] }), /does not cover/);
  assert.throws(() => setCountries(home, ['zz']), /unknown country/);
});
