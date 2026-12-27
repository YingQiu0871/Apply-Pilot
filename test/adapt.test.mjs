// Everyone brings a different tracker, CV and set of preferences.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { loadProfile, paths } from '../src/config.mjs';
import { readCv } from '../src/cv.mjs';
import { buildPrompt, finishEvaluation } from '../src/evaluate.mjs';
import { initHome, keepCvFile, saveDetails, savePreferences, useTracker } from '../src/home.mjs';
import { decodeText, guessStatus, previewImport, writeImport } from '../src/importer.mjs';
import { Tracker, events, findDuplicates, lastActivity } from '../src/tracker.mjs';

const newHome = () => { const dir = mkdtempSync(join(tmpdir(), 'ap-adapt-')); return initHome(join(dir, 'home')).home; };
// "公司,岗位,进展,城市" and one row, as Excel in China saves a CSV (GBK).
const GBK = Buffer.from('b9abcbbe2cb8dace bb2cbdf8d5b92cb3c7cad00ab1b1beb9cabec0fd2ccafdbeddb7d6cef6cab5cfb02cb4fdcdb6b5dd2cb1b1beA90a'.replace(/ /g, ''), 'hex');

test('statuses are read in several languages, and "not applied" or "no reply" is not taken for the opposite', () => {
  const cases = {
    待投递: 'Evaluated', 未投递: 'Evaluated', 'Not applied': 'Evaluated', 'to apply': 'Evaluated', 无回复: 'Applied', 'No response yet': 'Applied', 等待回复: 'Applied', 已投: 'Applied',
    默拒: 'Rejected', 挂了: 'Rejected', 'Not accepted': 'Rejected', 笔试: 'Responded', 一面面试: 'Interview', 录取: 'Offer', 不投: 'SKIP', Withdrawn: 'Discarded',
    'Candidatura inviata': 'Applied', Rechazado: 'Rejected', 応募済み: 'Applied', 内定: 'Offer', 面接: 'Interview', Entretien: 'Interview', Absage: 'Rejected',
  };
  for (const [raw, state] of Object.entries(cases)) assert.equal(guessStatus(raw), state, raw);
  assert.equal(guessStatus('Phase B'), null);
});

test('files in GBK, UTF-16 and Western encodings are read', () => {
  assert.match(decodeText(GBK), /^公司,岗位,进展,城市\n北/);
  assert.equal(decodeText(Buffer.from('Soci\xe9t\xe9;R\xf4le', 'latin1')), 'Société;Rôle');
  assert.equal(decodeText(Buffer.from('\ufeff公司\t岗位', 'utf16le')).replace(/^\ufeff/, ''), '公司\t岗位');
});

test('a table with unknown column names is offered for mapping, and the correction is kept for the next import', async () => {
  const home = newHome(), { tracker } = paths(home);
  const file = join(home, 'mine.csv');
  writeFileSync(file, 'Where,What,Phase,When,Pay\nExample Lab,Data internship,B,03/04/2026,1200\nOther Lab,Statistics internship,A,05/06/2026,\n');
  const first = await previewImport(file, tracker, { home });
  assert.equal(first.fresh.length, 0);
  const [t] = first.tables;
  assert.equal(t.recognised, false);
  assert.deepEqual(t.headers, ['Where', 'What', 'Phase', 'When', 'Pay']);
  const fixes = { [t.key]: { map: { company: 0, role: 1, status: 2, date: 3 }, statuses: { A: 'Applied', B: 'Interview' }, dayFirst: false } };
  const pv = await previewImport(file, tracker, { fixes, home });
  assert.equal(pv.tables[0].dateAmbiguous, true);
  assert.deepEqual(pv.fresh.map((r) => [r.company, r.role, r.status, r.date]), [['Example Lab', 'Data internship', 'Interview', '2026-03-04'], ['Other Lab', 'Statistics internship', 'Applied', '2026-05-06']]);
  writeImport(pv, tracker, { home });
  // Next month: the same layout with one more row needs no mapping.
  writeFileSync(file, 'Where,What,Phase,When,Pay\nExample Lab,Data internship,B,03/04/2026,1200\nThird Lab,Survey internship,A,07/08/2026,\n');
  const next = await previewImport(file, tracker, { home });
  assert.deepEqual(next.fresh.map((r) => [r.company, r.status, r.date]), [['Third Lab', 'Applied', '2026-07-08']]);
});

test('columns with no place in the tracker are kept, and an import does not count as contact', async () => {
  const home = newHome(), { tracker } = paths(home);
  const file = join(home, 'jobs.csv');
  writeFileSync(file, 'Company,Position,Status,Date,Salary,Deadline\nExample Lab,Data internship,Applied,14/09/2026,1200; net,2026-10-01\n');
  writeImport(await previewImport(file, tracker, { home }), tracker, { home });
  const [row] = new Tracker(tracker).rows();
  assert.match(row.notes, /Salary: 1200, net · Deadline: 2026-10-01/);
  assert.equal(lastActivity(row, '2026-12-01'), '2026-09-14');
  assert.deepEqual(events(row, '2026-12-01'), []);
});

test('links, dates and statuses are found by content when the column name says nothing', async () => {
  const home = newHome(), { tracker } = paths(home);
  const file = join(home, 'x.csv');
  writeFileSync(file, 'Company,Position,A,B,C\nExample Lab,Data internship,https://lab.example/1,applied,Sep 14 2026\n');
  const { fresh: [r] } = await previewImport(file, tracker, { home });
  assert.deepEqual([r.url, r.status, r.date], ['https://lab.example/1', 'Applied', '2026-09-14']);
});

test('Chinese and Japanese names take part in the duplicate check', () => {
  const rows = [{ num: 1, company: '示例制药', role: '数据分析实习生', url: '', notes: '' }, { num: 2, company: '示例化工', role: '市场专员', url: '', notes: '' }];
  assert.deepEqual(findDuplicates(rows, { company: '示例制药', role: '数据分析实习' }).map((r) => r.num), [1]);
  assert.equal(findDuplicates(rows, { company: '示例制药', role: '市场专员' }).length, 0);
  assert.equal(findDuplicates(rows, { company: '另一公司', role: '数据分析实习生' }).length, 0);
  const short = [{ num: 1, company: 'XY Lab', role: 'Data analysis internship', url: '', notes: '' }];
  assert.equal(findDuplicates(short, { company: 'XY Lab', role: 'Data analysis internship' }).length, 1);
  assert.equal(findDuplicates(short, { company: 'XY Works', role: 'Data analysis internship' }).length, 0);
});

test('an existing tracker with the same columns is used in place, other files are not', () => {
  const home = newHome();
  const own = join(home, 'elsewhere.md');
  const t = new Tracker(own); t.add({ company: 'Example Lab', role: 'Internship' }); t.save();
  assert.equal(useTracker(home, own), own);
  assert.equal(new Tracker(paths(home).tracker).rows().length, 1);
  writeFileSync(join(home, 'other.md'), '| a | b |\n');
  assert.throws(() => useTracker(home, join(home, 'other.md')), /import other files/);
  assert.equal(useTracker(home, null), join(home, 'data', 'applications.md'));
});

async function docx(lines) {
  const zip = new JSZip();
  zip.file('word/document.xml', `<w:document><w:body>${lines.map((l) => `<w:p><w:r><w:t>${l.replace(/&/g, '&amp;')}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}
// A one-page PDF written by hand, so that no sample file is needed.
function pdf(lines) {
  const stream = `BT /F1 12 Tf 50 780 Td 16 TL ${lines.map((l) => `(${l.replace(/[()\\]/g, '\\$&')}) Tj T*`).join(' ')} ET`;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  return Buffer.from(`${out}xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`, 'latin1');
}
const CV = ['Alex SAMPLE', 'alex@example.com | +33 6 12 34 56 78 | linkedin.com/in/alex-sample', 'Nationality: Exampleland', 'Data internship 2025: cleaned survey data & wrote the weekly report', 'BSc Statistics, Example University'];

test('a CV is read from PDF, Word and text, with contact details to check', async () => {
  for (const [name, data] of [['cv.pdf', pdf(CV)], ['cv.docx', await docx(CV)], ['cv.txt', Buffer.from(CV.join('\n'))]]) {
    const { text, details } = await readCv(name, data);
    assert.match(text, /cleaned survey data & wrote/, name);
    assert.deepEqual([details.email, details.phone, details.linkedin, details.nationality], ['alex@example.com', '+33 6 12 34 56 78', 'linkedin.com/in/alex-sample', 'Exampleland'], name);
    assert.deepEqual([details.firstName, details.lastName], ['Alex', 'SAMPLE'], name);
  }
  await assert.rejects(readCv('scan.pdf', pdf([' '])), /cv-empty/);
  await assert.rejects(readCv('cv.pages', Buffer.from('x')), /cv-type/);
  await assert.rejects(readCv('broken.pdf', Buffer.from('not a pdf')), /cv-unreadable/);
});

test('the CV file is kept in the data folder and offered to forms; a file chosen elsewhere stays', () => {
  const home = newHome();
  const file = keepCvFile(home, '../../my cv.pdf', Buffer.from('one'));
  assert.equal(file, join(home, 'cv', 'my cv.pdf'));
  assert.equal(loadProfile(home).answers.cvFile, file);
  const second = keepCvFile(home, 'my cv.pdf', Buffer.from('two'));
  assert.notEqual(second, file);
  assert.equal(readFileSync(file, 'utf8'), 'one');
  saveDetails(home, { answers: { cvFile: join(home, 'profile.json'), email: 'pat@example.com' }, name: 'Pat Example' });
  keepCvFile(home, 'third.pdf', Buffer.from('three'));
  const p = loadProfile(home);
  assert.deepEqual([p.answers.cvFile, p.answers.email, p.candidate.name], [join(home, 'profile.json'), 'pat@example.com', 'Pat Example']);
  saveDetails(home, { answers: { email: '' } });
  assert.equal(loadProfile(home).answers.email, undefined);
  assert.equal(loadProfile(home).candidate.name, 'Pat Example');
});

test('preferences shape the evaluation: likes and dislikes are weighed, exclusions rule out', () => {
  const home = newHome();
  const before = loadProfile(home);
  assert.doesNotMatch(buildPrompt(before, 'x').user, /PREFERENCES/);
  savePreferences(home, { likes: 'small teams\nfield work', dislikes: ['night shifts'], locations: 'Lyon', excludeLocations: '北京\nUSA', excludeCompanies: 'BadCo', excludeKeywords: 'sales', forbiddenClaims: 'electron microscopy', weights: { core_fit: 50 } });
  const p = loadProfile(home);
  const prompt = buildPrompt(p, 'x').user;
  assert.match(prompt, /Likes: small teams; field work/);
  assert.match(prompt, /"preference"/);
  assert.equal(p.scoring.dimensions.find((d) => d.id === 'core_fit').weight, 50);
  const ratings = Object.fromEntries(p.scoring.dimensions.map((d) => [d.id, 5]));
  const run = (x) => finishEvaluation(p, { company: 'Good', role: 'Data intern', ratings, ...x });
  assert.equal(run({ location: 'Lyon' }).decision, 'Apply');
  assert.deepEqual(run({ location: '北京市' }).filters, ['excluded place: 北京']);
  assert.equal(run({ location: 'Boston, USA' }).decision, 'Skip');
  assert.ok(run({ location: 'Lyon', ratings: { ...ratings, preference: 1 } }).score100 < 100);
  // Clearing them brings the rubric back; the other settings stay.
  savePreferences(home, { excludeCompanies: 'BadCo', excludeKeywords: '', forbiddenClaims: '' });
  const q = loadProfile(home);
  assert.equal(q.scoring.dimensions.some((d) => d.id === 'preference'), false);
  assert.equal(q.followUp.afterDays, before.followUp.afterDays);
  assert.ok(existsSync(join(home, 'profile.json')) && readdirSync(home).some((f) => f.startsWith('profile.backup-')));
  assert.throws(() => savePreferences(home, { weights: { core_fit: -1 } }), /0 to 100/);
});
