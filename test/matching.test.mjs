// Cases found by the review of 0.12.0: what counts as private mail, which application a
// message means, which titles belong to a focus, and which dates are deadlines.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadProfile, paths } from '../src/config.mjs';
import { runToday, setupState } from '../src/daily.mjs';
import * as F from '../src/focus.mjs';
import { initHome } from '../src/home.mjs';
import * as L from '../src/letters.mjs';
import * as M from '../src/mail.mjs';
import { ReviewQueue, applyDecision, reviewFile } from '../src/review.mjs';
import { scanBoards } from '../src/scan/boards.mjs';
import { scanPortals } from '../src/scan/portals.mjs';
import { setCountries, sourceState, updateSource } from '../src/sources.mjs';
import * as K from '../src/tracker.mjs';

const eq = (what, got, want) => assert.deepEqual(got, want, what);
const WD = `Acme Pharma <${['no-reply', 'myworkday.com'].join('@')}>`;
const m = (from, subject, text = '', o = {}) => ({ from, subject, text, date: '2026-12-20', headers: '', ...o });
const row = (num, company, role, o = {}) => ({ num, company, role, status: 'Applied', date: '2026-10-01', notes: '', url: '', ...o });
const id = (h) => (h?.unsure ? h.unsure.map((r) => r.num) : h?.row?.num ?? null);
const ph = { focus: 'phd', filters: {}, followUp: {}, scoring: { thresholds: { apply: 80 } } };
const q = { log() {} };

test('sign-in codes and password mail are recognised, meeting codes and plain mail are not', () => {
  eq('zoom passcode',M.isNoise(m('lena@acme.example','Interview','We would like to invite you. Join Zoom Meeting. Passcode: 482913')),false);
  for(const t of ['Votre code de sécurité : 493022','Ihr Verifizierungscode lautet 493022','Einmalcode 493022','Ihr Einmalpasswort','Ihr Zugangscode: 4930','Anmeldecode 123456','Kennwort zurücksetzen','um Ihr Passwort zurückzusetzen','Your code is 493022. It expires in 10 minutes','Your PIN is 4930','Your temporary password: Xy12345','Click this link to sign in','校验码 123456','动态码 123456','Your verification code is 1','At the gate use access code 1234'])eq('secret '+t,M.isNoise(m(WD,'Your application',t+' Bewerbung')),true);
  for(const t of ['Log in to your account to see the status.','The job code is 4821.','Reference code: 20261','Your application for position 48213 was received.','Unfortunately we decided otherwise.','Ihre Bewerbung für die Promotion'])eq('plain '+t,M.isNoise(m(WD,'Ihre Bewerbung zur Promotion',t)),false);
  for(const s of ['Neue Stellenangebote für Sie','De nouvelles offres correspondant à votre profil','新职位推送'])eq('advert '+s,M.isNoise(m(WD,s)),true);
});

test('a message goes to the application it names, or to nobody', () => {
  const two=[row(1,'Acme Pharma','Process Development Internship'),row(2,'Acme Pharma','PhD position in drug delivery and imaging')];
  eq('role words',id(M.findApplication(m(WD,'Your application at Acme Pharma: Process Development','Thank you for your interest in the position and for your time in this case.'),two)),1);
  eq('neither',id(M.findApplication(m(WD,'Your application at Acme Pharma','Thank you for your interest in the position and for your time in this process.'),two)),[1,2]);
  eq('data footer',id(M.findApplication(m(WD,'Your application at Acme Pharma','We process your data under GDPR.'),[row(1,'Acme Pharma','Data intern'),row(2,'Acme Pharma','QC intern')])),[1,2]);
  eq('closed row',id(M.findApplication(m(WD,'Your application for Data Scientist at Acme Pharma','We will not proceed.'),[row(1,'Acme Pharma','Formulation Intern'),row(2,'Acme Pharma','Data Scientist',{status:'Evaluated'})])),[1,2]);
  eq('person tie',id(M.findApplication(m('hr@acme.example','Your application'),[row(1,'Acme','QC intern',{url:'https://acme.example/1'}),row(2,'Acme','Data intern',{url:'https://acme.example/2'})])),[1,2]);
  eq('person role2',id(M.findApplication(m('lena@acme.example','Data intern'),[row(1,'Acme','QC intern',{notes:'lena@acme.example'}),row(2,'Acme','Data intern',{notes:'lena@acme.example'})])),2);
  eq('institut',id(M.findApplication(m('x@other.example','Institut Pasteur: stage formulation'),[row(1,'Institut Curie','stage formulation')])),null);
  eq('address exact',id(M.findApplication(m(['anna.lena','gmail.com'].join('@'),'Hi'),[row(1,'Acme','QC',{notes:['lena','gmail.com'].join('@')})])),null);
  eq('invite',id(M.findApplication(m(WD,'Interview invitation - Formulation Intern - Acme Pharma','Tuesday at 10.'),[row(1,'Acme Pharma','Formulation Intern')])),1);
});

test('two projects at one university are two postings', () => {
  const dup=(a,b)=>K.findDuplicates([{...a,status:'Rejected'}],b).length;
  eq('phd dup',dup({company:'University of Oslo',role:'Fully funded PhD position in immunology',url:'https://a.example/1'},{company:'University of Oslo',role:'Fully funded PhD position in oncology',url:'https://a.example/2'}),0);
  eq('uni dup',dup({company:'Uni Bonn',role:'PhD position'},{company:'Uni Basel',role:'PhD position'}),0);
  eq('same dup',dup({company:'Uni Bonn',role:'PhD position'},{company:'Uni Bonn',role:'PhD position'}),1);
});

test('titles of the other focus are skipped, unclear ones stay', () => {
  for(const t of ['Research Scientist (PhD in Chemistry)','Senior Data Scientist, PhD in Statistics or similar','PhD-level Scientist, Formulation','PhD Internship: Machine Learning','Stage M2 possibilité de thèse','Internship with these teams: R&D','实习生（博士生优先）','研发科学家（化学博士优先）','Scientist, PhD required'])eq('job keeps '+t,F.wrongKind(t,'job'),false);
  for(const t of ['PhD in Pharmaceutics','Fully funded PhD in Chemistry','PhD: tablets','Promotionsstelle Pharmazie','Contrat doctoral CIFRE','Doktorarbeit in Zellbiologie','Sujet de these : gels','示例大学药学博士（全额资助）'])eq('job drops '+t,F.wrongKind(t,'job'),true);
  for(const t of ['Promovierende (m/w/d) Pharmazie / Masterarbeit','Doktorarbeit oder Masterarbeit in Zellbiologie','Contrat doctoral CIFRE en alternance','Apprenticeship learning in robots: 4-year PhD','Late-stage development scientist','Early Stage Researcher'])eq('phd keeps '+t,F.wrongKind(t,'phd'),false);
  for(const t of ['Offre de stage M2 formulation','Master-Thesis Biotechnologie','Masterand/in Biologie','Diplomarbeit Chemie'])eq('phd drops '+t,F.wrongKind(t,'phd'),true);
});

test('a past date needs its year next to it', () => {
  const rd=(d,t)=>{const r=F.readDetails(ph,{deadline:d},t,'2026-12-20');return [r.details.deadline,r.filters.length]};
  eq('guessed past',rd('2026-01-15','Published 10 December 2026. Apply by 15 January. Start April 2027.'),['',0]);
  eq('real past',rd('2026-01-15','Apply by 15 January 2026.'),['2026-01-15',1]);
  eq('past de',rd('2026-01-15','Frist: 15.01.2026'),['2026-01-15',1]);
  eq('past iso',rd('2026-01-15','2026-01-15'),['2026-01-15',1]);
  eq('past us',rd('2026-01-15','January 15, 2026'),['2026-01-15',1]);
  eq('past zh',rd('2026-01-15','2026年1月15日'),['2026-01-15',1]);
});

test('without a focus letters keep the order of the tracker', () => {
  const ev=(num,notes)=>({num,status:'Evaluated',score:'90/100',url:'https://x.example/'+num,notes});
  eq('no focus order',L.letterCandidates([ev(1,'[deadline 2026-12-01]'),ev(2,''),ev(3,'apply by 2027-03-01'),ev(4,'')],{scoring:{thresholds:{apply:80}}},{has:()=>false},'2026-12-20').map(r=>r.num),[4,3,2,1]);
});

test('a deadline is read only where the notes state one', () => {
  for(const [t,w] of [['2026-12-01: applied before the deadline. 2026-12-03: confirmation received',null],['deadline extended from 2026-12-01 to 2027-01-10','2027-01-10'],['deadline 2027-02-31',null],['Date limite de candidature : 2027-01-10','2027-01-10'],['Bewerbungsschluss 2027-01-10','2027-01-10'],['closing date for applications is 2027-01-10','2027-01-10'],['Apply: good [deadline 2027-01-10]','2027-01-10'],['截止日期：2027-01-10','2027-01-10'],['deadline 2027-01-10: send references','2027-01-10']])eq('deadline '+t,K.deadlineOf(t),w);
});

test('a letter may not claim reading', () => {
  for(const t of ['I have not read your papers','I read chemistry at Example University and my research was on gels',"J'ai lu votre annonce",'I read out plates'])eq('read ok '+t,F.claimsReading(ph,t),null);
  for(const t of ['Ich habe Ihre Publikationen gelesen','After reading several of your publications','我阅读了您的论文','I have read your recent papers','I recently read your work',"J'ai lu vos publications"])eq('read bad '+t,Boolean(F.claimsReading(ph,t)),true);
});

test('a tracker with only a title takes its first row', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'ap-t-')), 'a.md');
  writeFileSync(file, '# My applications\n');
  for (const company of ['A', 'B']) { const t = new K.Tracker(file); t.add({ company, role: 'R' }); t.save(); }
  eq('rows', new K.Tracker(file).rows().map((r) => r.company), ['A', 'B']);
});

test('a first check that finds nothing starts at the next message', async () => {
  const box = (o) => ({ mailbox: o, getMailboxLock: async () => ({ release() {} }), search: async () => [], fetchOne: async () => null });
  eq('new', (await M.fetchRecent(box({ uidValidity: 1, uidNext: 501 }), { since: new Date() })).last.uid, 500);
  eq('other mailbox', (await M.fetchRecent(box({ uidValidity: 2, uidNext: 5 }), { since: new Date(), after: { uidvalidity: '1', uid: 900 } })).last.uid, 4);
});

test('a site that sends a web page is an error, and a shared interface gets one request at a time', async () => {
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '<html><body>Moved</body></html>', json: async () => ({}) });
    const a = await scanPortals({ sources: { portals: { companies: [{ name: 'T', provider: 'teamtailor', url: 'https://t.example' }, { name: 'P', provider: 'personio', url: 'https://p.example' }] } } }, q);
    const b = await scanBoards({ sources: { boards: [{ name: 'E', provider: 'euraxess', keywords: ['x'] }, { name: 'I', provider: 'pasteur' }] } }, q);
    eq('errors', [...a.perCompany, ...b.perCompany].map((c) => Boolean(c.error)), [true, true, true, true]);
    let now = 0, most = 0;
    globalThis.fetch = async () => { now += 1; most = Math.max(most, now); await new Promise((r) => { setTimeout(r, 5); }); now -= 1; return { ok: true, status: 200, json: async () => ({ content: [], totalFound: 0 }) }; };
    await scanPortals({ sources: { portals: { companies: [1, 2, 3].map((n) => ({ name: `S${n}`, provider: 'smartrecruiters', url: `https://c${n}.example/x` })) } } }, q);
    eq('at once', most, 1);
  } finally { globalThis.fetch = real; }
});

const home = () => { const h = mkdtempSync(join(tmpdir(), 'ap-r-')); initHome(h, 'generic'); return h; };

test('mail with codes is counted or left to the user, and mail the AI cannot sort is not lost', async () => {
  const h = home(), file = join(h, 'data', 'applications.md');
  const t = new K.Tracker(file);
  t.add({ date: '2026-10-01', company: 'Acme Pharma', role: 'QC intern', status: 'Applied', notes: 'sent to lena@acme.example' });
  t.save();
  M.saveMailSettings(h, { provider: 'gmail', days: 14 });
  const inbox = [
    { from: WD, subject: 'Your application', text: 'Ihr Verifizierungscode lautet 493022' },
    { from: 'Lena <lena@acme.example>', subject: 'Documents', text: 'The access code for the upload is 7788.' },
    { from: 'Lena <lena@acme.example>', subject: 'Your interview', text: 'Join Zoom Meeting. Passcode: 1234' },
    { from: 'shop@x.example', subject: 'Newsletter', text: 'Hello' },
  ];
  const client = { mailbox: { uidValidity: 1 }, getMailboxLock: async () => ({ release() {} }), search: async () => [1, 2, 3, 4], fetchOne: async (uid) => ({ source: uid, headers: '' }), logout: async () => {} };
  const parse = async (uid) => { const x = inbox[uid - 1]; return { from: { text: x.from }, subject: x.subject, text: x.text, date: new Date('2026-10-20'), messageId: `<${uid}@x>` }; };
  const kept = [process.env.APPLY_PILOT_MAIL_USER, process.env.APPLY_PILOT_MAIL_PASSWORD];
  process.env.APPLY_PILOT_MAIL_USER = 'me@example.com'; process.env.APPLY_PILOT_MAIL_PASSWORD = 'x';
  const asked = [], said = [];
  try {
    const res = await runToday({ home: h, profile: loadProfile(h), agent: 'codex', steps: ['mail'], today: '2026-10-21', log: (l) => said.push(l), mail: { open: async () => client, parse }, ask: async (p) => { asked.push(p.user); throw Object.assign(new Error('timed out'), { reason: 'timeout' }); } });
    eq('result', [res.mail, res.mailUnsure, res.errors, res.stopped], [0, 2, [], null]);
  } finally {
    for (const [k, v] of [['APPLY_PILOT_MAIL_USER', kept[0]], ['APPLY_PILOT_MAIL_PASSWORD', kept[1]]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  assert.ok(asked.every((x) => x.includes('Zoom')) && !asked.join().includes('493022') && !asked.join().includes('7788'));
  assert.ok(said.some((l) => /left out 1 advert.* 1 sign-in/.test(l)), said.join('\n'));
  const queue = new ReviewQueue(reviewFile(h));
  eq('reasons', queue.pending().map((x) => x.payload.reason).sort(), ['failed', 'secret']);
  applyDecision({ queue, id: queue.pending()[0].id, action: 'log', edits: { kind: 'interview' }, home: h, profile: loadProfile(h), trackerFile: file, today: '2026-10-21' });
  eq('one application needs no choice', new K.Tracker(file).get(1).status, 'Interview');
});

test('saving a letter keeps what changed in the tracker meanwhile', async () => {
  const h = home(), file = join(h, 'data', 'applications.md');
  const t = new K.Tracker(file); t.add({ company: 'Acme', role: 'QC intern', status: 'Evaluated' }); t.save();
  const queue = new ReviewQueue(reviewFile(h));
  queue.add({ type: 'letter', key: 'letter:1', title: 'x', payload: { num: 1, company: 'Acme', role: 'QC intern', body: 'Hello.\n\nBye.' } });
  await L.saveLetter({ queue, id: queue.pending()[0].id, home: h, profile: loadProfile(h), output: join(h, 'output'), trackerFile: file, today: '2026-12-20', pdf: async () => { const u = new K.Tracker(file); u.setStatus(1, 'Applied', '2026-12-20: applied'); u.add({ company: 'New', role: 'R' }); u.save(); return false; } });
  const rows = new K.Tracker(file).rows();
  eq('rows', [rows.length, rows[0].status, /applied/.test(rows[0].notes), /cover letter saved/.test(rows[0].notes)], [2, 'Applied', true, true]);
});

test('countries turn boards off and on again, and none means France', () => {
  const h = home(), board = () => JSON.parse(readFileSync(paths(h).profile, 'utf8')).sources.boards.find((b) => b.provider === 'adzuna');
  F.setFocus(h, 'job');
  setCountries(h, ['de']);
  updateSource(h, { id: 'adzuna', on: true, keywords: ['chemist'] });
  eq('closed', setCountries(h, ['se']), ['Adzuna']);
  eq('state', [board().enabled, sourceState(loadProfile(h)).find((s) => s.id === 'adzuna').off], [false, true]);
  eq('none', setCountries(h, ['de', 'se']), []);
  eq('on again', [board().enabled, board().countries], [undefined, ['de']]);
  setCountries(h, []);
  eq('none chosen', board().countries, ['fr']);
  updateSource(h, { id: 'adzuna', on: false, keywords: [] });
  setCountries(h, ['de']);
  eq('off by the user stays off', board().enabled, false);
  assert.throws(() => setCountries(h, 'de'), /must be a list/);
});

test('only sources that are on count as set up; changed weights and wait rules survive a change of focus', () => {
  eq('off', setupState({ candidate: {}, sources: { boards: [{ enabled: false }] } }, {}).sources, false);
  const h = home(), file = paths(h).profile;
  const read = () => JSON.parse(readFileSync(file, 'utf8'));
  F.setFocus(h, 'job');
  const raw = read(); raw.scoring.dimensions[0].weight = 44; writeFileSync(file, JSON.stringify(raw));
  F.setFocus(h, 'phd'); eq('phd', [read().scoring.dimensions[0].id, read().followUp.afterDeadline], ['research_fit', true]);
  F.setFocus(h, 'job'); eq('job', [read().scoring.dimensions[0].weight, read().followUp.afterDeadline], [44, false]);
  loadProfile(h);
});
