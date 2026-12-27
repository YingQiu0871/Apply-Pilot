// Cases found by an independent review of 0.11.0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { loadEnv, loadProfile, paths, saveEnv } from '../src/config.mjs';
import { findDetails, redactContacts } from '../src/contacts.mjs';
import { readCv } from '../src/cv.mjs';
import { initHome, inspectHome, savePreferences, useTracker } from '../src/home.mjs';
import { guessStatus, previewImport, writeImport } from '../src/importer.mjs';
import { lintText } from '../src/lint.mjs';
import { HEADER, Tracker, findDuplicates } from '../src/tracker.mjs';
import { serve } from '../src/ui/server.mjs';

const newHome = () => initHome(join(mkdtempSync(join(tmpdir(), 'ap-review-')), 'home')).home;
async function importText(name, text, opts = {}) {
  const home = newHome(), file = join(home, name);
  writeFileSync(file, text);
  const pv = await previewImport(file, paths(home).tracker, { home, ...opts });
  return { home, pv, rows: pv.fresh, table: pv.tables[0], write: () => { writeImport(pv, paths(home).tracker, { home }); return new Tracker(paths(home).tracker).rows(); } };
}

test('a tracker is used in place only when it can be written back without loss, and is backed up', () => {
  const home = newHome(), file = join(home, 'mine.md');
  const refuse = (text) => { writeFileSync(file, text); assert.throws(() => useTracker(home, file), /import other files/); };
  refuse(`${HEADER.replace('| URL |', '| URL | Salary |')}\n|---|\n| 1 | 2026-01-02 | A Lab | R | - | Applied | - | - |  | - | 45000 |\n`);
  refuse(`${HEADER}\n|---|\n| 1 | 2026-01-02 | A Lab | R | - | Applied | - | - |  | - | 45000 |\n`);
  refuse(Buffer.concat([Buffer.from(`${HEADER}\n| 1 | 2026-01-02 | `), Buffer.from('b1b1beb9', 'hex'), Buffer.from(' | R | - | Applied | - | - |  | - |\n')]));
  writeFileSync(file, `${HEADER}\n|---|\n| 1 | 2026-01-02 | A Lab | R | - | Applied | - | - |  | - |\n`);
  assert.equal(useTracker(home, file), file);
  assert.ok(readdirSync(home).some((f) => f.startsWith('tracker.backup-')));
});

test('extra columns of a similar tracker are imported into the notes', async () => {
  const { rows } = await importText('t.md', `${HEADER.replace('| URL |', '| URL | Salary |')}\n|---|\n| 1 | 2026-01-02 | A Lab | Intern | - | Applied | - | - | hello | https://a.example/1 | 45000 |\n`);
  assert.match(rows[0].notes, /Salary: 45000/);
  assert.match(rows[0].notes, /hello/);
});

test('dates in other languages are read; what cannot be read is kept and never becomes today', async () => {
  const cases = { '15 avril 2026': '2026-04-15', '3 mai 2026': '2026-05-03', '15. März 2026': '2026-03-15', '12. Oktober 2026': '2026-10-12', '1er août 2026': '2026-08-01', '4 de mayo de 2026': '2026-05-04', '15-Sep-2026': '2026-09-15', 'Sep 14 2026': '2026-09-14', '2026年3月': '', '3月5日': '', 'early March 2026': '', '2026年3月5日': '2026-03-05' };
  const list = Object.entries(cases);
  const { rows, table, write } = await importText('d.csv', `Company;Role;Status;Date\n${list.map(([d], i) => `Lab ${i};Role ${i};Applied;${d}`).join('\n')}\n`);
  list.forEach(([raw, want], i) => { assert.equal(rows[i].date, want, raw); if (!want) assert.ok(rows[i].notes.includes(`Date: ${raw}`), raw); });
  assert.equal(table.noDate, 3);
  assert.equal(write()[8].date, '');
});

test('links, yes/no columns, nested JSON and escaped pipes keep their values', async () => {
  const { rows } = await importText('l.csv', 'Company,Role,Status,Link\nA,R1,Applied,www.a.example/jobs/12\nB,R2,Applied,[posting](https://b.example/x)\nC,R3,Applied,<https://c.example/y>\nD,R4,Applied,see mail\n');
  assert.deepEqual(rows.map((r) => r.url), ['https://www.a.example/jobs/12', 'https://b.example/x', 'https://c.example/y', '']);
  assert.match(rows[3].notes, /Link: see mail/);
  assert.deepEqual((await importText('y.csv', 'Company,Role,Applied\nA,R1,Yes\nB,R2,No\n')).rows.map((r) => r.status), ['Applied', 'Evaluated']);
  assert.equal((await importText('j.json', JSON.stringify([{ company: { name: 'A Lab' }, role: 'Intern', status: 'applied' }]))).rows[0].company, 'A Lab');
  const md = (await importText('p.md', '| Company | Role | Status |\n|---|---|---|\n| A \\| B | Intern | Rejected |\n')).rows[0];
  assert.deepEqual([md.company, md.status], ['A | B', 'Rejected']);
});

test('statuses that negate or wait are not taken for the opposite', () => {
  const cases = {
    Applied: ['待回复', '已投递，待回复', 'Awaiting response', 'Awaiting reply', 'Pending response', 'En attente de réponse', 'Not rejected yet', '未拒绝', 'Applied; to do: call', 'Applied'],
    Evaluated: ["Haven't applied", 'Did not apply', 'Unsent', 'Will apply', 'Ready to submit', 'Application in preparation', '投递失败', 'To do', '准备投递'],
    Rejected: ['No interview', 'Réponse négative', 'Rejected after interview', 'No offer'],
    Interview: ['准备面试', 'Interview scheduled'], Responded: ['Replied', '已回复'], Offer: ['Offer accepted'],
  };
  for (const [state, list] of Object.entries(cases)) for (const raw of list) assert.equal(guessStatus(raw), state, raw);
});

test('no status column: a day under "Date applied" means applied, and the user can choose', async () => {
  const csv = 'Company,Role,Date applied\nA,R1,2026-03-04\nB,R2,\n';
  const { rows, table } = await importText('n.csv', csv);
  assert.deepEqual(rows.map((r) => r.status), ['Applied', 'Evaluated']);
  assert.equal(table.noStatus, 'Applied');
  assert.deepEqual((await importText('n.csv', csv, { fixes: { 'n.csv': { noStatus: 'Rejected' } } })).rows.map((r) => r.status), ['Rejected', 'Rejected']);
});

test('a deadline is not the day of the application', async () => {
  for (const head of ['Deadline', 'Deadline date', 'Interview date', '截止日期']) {
    const [r] = (await importText('x.csv', `Company,Role,Status,${head}\nA,R1,Applied,2027-01-05\n`)).rows;
    assert.equal(r.date, '', head);
    assert.ok(r.notes.includes(`${head}: 2027-01-05`), head);
  }
});

test('only certain repeats are left out of an import, and they are named', async () => {
  const csv = 'Company,Role,Status,Link\nUniversity of Oslo,PhD position,Applied,\nUniversity of Bergen,PhD position,Interview,\nUniversity of Malta,PhD position,Applied,\nBig Co,Data Engineer,Applied,https://b.example/1\nBig Co,Senior Data Engineer Backend,Applied,https://b.example/2\nBig Co,Data Engineer,Applied,https://b.example/3\nBig Co,Data Engineer,Applied,https://b.example/1\n';
  const { pv } = await importText('u.csv', csv);
  assert.equal(pv.fresh.length, 6);
  assert.deepEqual(pv.duplicates.map((r) => [r.company, r.url]), [['Big Co', 'https://b.example/1']]);
  assert.ok(pv.similar.length >= 1);
  assert.equal((await importText('u.csv', csv, { all: true })).pv.fresh.length, 7);
  const rows = [{ num: 1, company: 'University of Oslo', role: 'PhD position', url: '', notes: '' }];
  assert.equal(findDuplicates(rows, { company: 'University of Bergen', role: 'PhD position' }).length, 0);
  assert.equal(findDuplicates(rows, { company: 'University of Oslo, Pharmacy', role: 'PhD position' }).length, 1);
});

test('Excel, TSV and CSV oddities do not shift or swallow rows', async () => {
  const zip = new JSZip();
  zip.file('xl/workbook.xml', '<workbook><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/sharedStrings.xml', '<sst><si/><si><t>Company</t></si><si><t>Role</t></si><si><t>Status</t></si><si><t>Deadline</t></si><si><t>東京製薬</t><rPh sb="0" eb="2"><t>トウキョウセイヤク</t></rPh></si><si><t>Dev</t></si><si><t>applied</t></si></sst>');
  const row = (n, vals) => `<row r="${n}">${vals.map((v, i) => `<c r="${'ABCD'[i]}${n}"${v[0] === 's' ? ' t="s"' : ''}><v>${v.slice(1)}</v></c>`).join('')}</row>`;
  zip.file('xl/worksheets/sheet1.xml', `<worksheet><sheetData>${row(1, ['s1', 's2', 's3', 's4'])}<row r="2"/>${row(3, ['s5', 's6', 's7', 'n46100'])}</sheetData></worksheet>`);
  const [x] = (await importText('a.xlsx', await zip.generateAsync({ type: 'nodebuffer' }))).rows;
  assert.deepEqual([x.company, x.role, x.status], ['東京製薬', 'Dev', 'Applied']);
  assert.match(x.notes, /Deadline: 2026-03-19/);
  assert.equal((await importText('q.tsv', 'Company\tRole\tStatus\nA\t3.5" disk tester\tapplied\nB\tR2\tapplied\nC\tR3\tapplied\n')).rows.length, 3);
  assert.equal((await importText('t.csv', 'My applications 2026\nCompany;Role;Status\nA;R1;applied\n')).rows.length, 1);
  assert.match((await importText('e.csv', 'hello\n')).pv.errors[0], /no table found/);
});

test('an import backs up the tracker first and stays quick on a large table', async () => {
  const { home, pv, write } = await importText('big.csv', `Company,Role,Status\n${Array.from({ length: 5000 }, (_, i) => `Firm ${i % 700},Analyst ${i},applied`).join('\n')}\n`);
  assert.equal(pv.fresh.length, 5000);
  assert.equal(write().length, 5000);
  assert.ok(readdirSync(join(home, 'data')).some((f) => f.includes('.backup-')));
});

test('contact details are taken out in the forms CVs really use; periods of work stay', () => {
  const gone = ['Phone: (555) 123-4567', '555-123-4567', 'Tel: 0151/23456789', 'Passport No.: X1234567', 'Geboren am: 01.02.1999', 'Geboren am 01.02.1999', 'Geburtsdatum/-ort: 01.02.1999, Musterstadt', 'Date and place of birth: 1 Feb 1999, Sampletown', '出生日期 1999年3月', 'Date of birth:\n\t12/03/1999\n\t', 'Address:\n\t12 Sample Street\n\t', '手机 138 0013 8000', '+33 6 12 34 56 78', 'a@b.example'];
  for (const s of gone) {
    const { text, removed } = redactContacts(`Alex\n${s}\nBSc Statistics`);
    assert.ok(removed >= 1, s);
    assert.doesNotMatch(text, /\d{3}|1999|Sample Street|Musterstadt|Sampletown/, s);
    assert.match(text, /BSc Statistics/, s);
  }
  for (const s of ['Praktikum 09.2024 - 06.2025', '09/2024 – 06/2025', '01.09.2024 - 30.06.2025', '2023 - 2025', 'Mobile development 2024 - 2025', 'Address customer questions by phone', 'Born to code']) {
    assert.deepEqual(redactContacts(`x\n${s}\ny`), { text: `x\n${s}\ny`, removed: 0 }, s);
    assert.equal(findDetails(`x\n${s}\ny`).phone, undefined, s);
  }
  assert.equal(findDetails('Alex\nTel: 0151/23456789\n09.2024 - 06.2025').phone, '0151/23456789');
});

test('large or hostile text is handled quickly', async () => {
  const start = Date.now();
  redactContacts('a'.repeat(300000)); redactContacts('1 '.repeat(100000)); redactContacts('\t\n'.repeat(50000)); redactContacts(`Tel ${'\n'.repeat(100000)}`);
  for (const s of [' '.repeat(1e5), '0 '.repeat(5e4), `地址：${' 中'.repeat(3e4)}`, 'Address '.repeat(2e4), '- * '.repeat(3e4), '\t'.repeat(1e5), '1-'.repeat(5e4), 'geb '.repeat(3e4)]) { redactContacts(s); findDetails(s); }
  const zip = new JSZip();
  zip.file('word/document.xml', `<w:document>${'<mc:Fallback>'.repeat(40000)}<w:p>${'Data internship 2025, cleaned survey data. '.repeat(5)}</w:p></w:document>`);
  await readCv('x.docx', await zip.generateAsync({ type: 'nodebuffer' }));
  assert.ok(Date.now() - start < 4000, `${Date.now() - start} ms`);
});

test('lists are never cut, and a scoring point the user wrote stays', () => {
  const home = newHome(), many = Array.from({ length: 70 }, (_, i) => `claim ${i}`);
  savePreferences(home, { forbiddenClaims: many, excludeKeywords: many.join('\n') });
  const p = loadProfile(home);
  assert.deepEqual([p.writing.forbiddenClaims.length, p.filters.excludeKeywords.length], [70, 70]);
  assert.throws(() => savePreferences(home, { forbiddenClaims: ['x'.repeat(1001)] }), /1000/);
  const file = paths(home).profile, raw = JSON.parse(readFileSync(file, 'utf8'));
  raw.scoring.dimensions.push({ id: 'preference', label: 'Mine', guide: 'my own', weight: 30 });
  writeFileSync(file, JSON.stringify(raw));
  savePreferences(home, {});
  assert.equal(loadProfile(home).scoring.dimensions.find((d) => d.id === 'preference').guide, 'my own');
});

test('"in the future" or "no doubt" does not excuse a false claim', () => {
  const p = { writing: { forbiddenClaims: ['电子显微镜', 'electron microscopy'] } };
  const bad = (s) => lintText(s, p).issues.some((i) => i.rule === 'forbidden-claim');
  for (const s of ['我熟练使用电子显微镜，未来希望继续使用。', 'No doubt: I performed electron microscopy daily.', 'I not only used electron microscopy but taught it.']) assert.ok(bad(s), s);
  for (const s of ['我没有用过电子显微镜。', 'I have not used electron microscopy.', '我未使用过电子显微镜。']) assert.ok(!bad(s), s);
});

test('keys of one data folder do not carry over to another', () => {
  const a = newHome(), b = newHome();
  process.env.AP_TEST_OUTER = 'outer';
  loadEnv(a); saveEnv(a, 'AP_TEST_KEY', 'secret-a'); saveEnv(a, 'AP_TEST_OUTER', 'inner');
  loadEnv(b);
  assert.deepEqual([process.env.AP_TEST_KEY, process.env.AP_TEST_OUTER], [undefined, 'outer']);
  loadEnv(a);
  assert.equal(process.env.AP_TEST_KEY, 'secret-a');
  loadEnv(b); delete process.env.AP_TEST_OUTER;
});

test('the panel survives a broken address, and a picked CV does not follow to another folder', async () => {
  const saved = process.env.APPLY_PILOT_SETTINGS;
  process.env.APPLY_PILOT_SETTINGS = join(mkdtempSync(join(tmpdir(), 'ap-review-')), 'settings.json');
  const a = newHome(), b = newHome();
  let server;
  const port = await new Promise((done) => { server = serve({ home: a, port: 0, onListen: (i) => done(i.port) }); });
  try {
    const raw = (path) => new Promise((done, fail) => { const r = request({ port, host: '127.0.0.1', path, headers: { host: `localhost:${port}` } }, (res) => { res.resume(); done(res.statusCode); }); r.on('error', fail); r.end(); });
    assert.equal(await raw('//'), 400);
    const token = (await (await fetch(`http://localhost:${port}/`)).text()).match(/[0-9a-f]{32}/)[0];
    const post = async (path, body) => (await fetch(`http://localhost:${port}${path}`, { method: 'POST', headers: { 'x-token': token }, body: JSON.stringify(body) })).json();
    assert.equal((await post('/api/cv/read', { name: 'one.txt', data: Buffer.from('Data internship 2025: cleaned survey data in Python. '.repeat(4)).toString('base64') })).ok, true);
    assert.equal((await post('/api/home/use', { path: b })).ok, true);
    assert.equal((await post('/api/profile/save', { summary: 's', facts: ['f'], languages: [], cv: '', cvFile: true })).ok, true);
    assert.equal(existsSync(join(b, 'cv')), false);
  } finally {
    server?.close(); server?.closeAllConnections?.();
    if (saved === undefined) delete process.env.APPLY_PILOT_SETTINGS; else process.env.APPLY_PILOT_SETTINGS = saved;
  }
});

// ---- second round of the review ----------------------------------------------

test('saving never damages a tracker with extra columns or another encoding, whichever way it was opened', async () => {
  const wide = `${HEADER} Salary |\n|---|\n| 1 | 2026-01-02 | A Lab | R | - | Applied | - | - |  | - | 45000 |\n`;
  const home = newHome(), { tracker } = paths(home);
  writeFileSync(tracker, wide);
  const t = new Tracker(tracker); t.setStatus(1, 'Rejected', 'sorry'); t.save();
  assert.match(readFileSync(tracker, 'utf8'), /Rejected .*\| 45000 \|/);
  const gbk = Buffer.concat([Buffer.from(`${HEADER}\n| 1 | 2026-01-02 | `), Buffer.from('b1b1beb9', 'hex'), Buffer.from(' | R | - | Applied | - | - |  | - |\n')]);
  const swapped = Buffer.from('| # | Company | Date | Role |\n|---|\n| 1 | A | 2026-01-02 | R |\n');
  for (const bytes of [gbk, swapped]) {
    writeFileSync(tracker, bytes);
    const x = new Tracker(tracker); x.setStatus(1, 'Rejected');
    assert.throws(() => x.save(), /was not changed/);
    assert.ok(readFileSync(tracker).equals(bytes));
    assert.ok(inspectHome(home).problem);
  }
});

test('a definite result wins over "no reply" or "waiting" in the same status, and mixed ones are flagged', async () => {
  const cases = {
    Rejected: ['Rejected, no feedback', 'Rejected (no reply to my question)', '被拒，没有反馈', 'Refus, sans réponse détaillée', '未进入面试', 'Kein Interview', 'Not invited to interview'],
    Offer: ['Offer received, decision pending'],
    Interview: ['Interview done, awaiting decision', 'Interviewed - waiting for feedback', '一面已过，等结果', '面试后待通知', 'Entretien passé, en attente'],
    Evaluated: ['To be applied', 'Still to apply', 'Saved'],
    Applied: ['Applied (no interview yet)', 'No interview yet', 'Pas encore de réponse', '等 HR 回复', 'Applied via saved search', 'Saved draft, sent 3 May'],
  };
  for (const [state, list] of Object.entries(cases)) for (const raw of list) assert.equal(guessStatus(raw), state, raw);
  const { table } = await importText('m.csv', 'Company;Role;Status\nA;R1;Rejected, no feedback\nB;R2;Rejected\n');
  assert.deepEqual(table.statuses.map((s) => [s.raw, s.unsure]), [['Rejected, no feedback', true], ['Rejected', false]]);
});

test('plain numbers stay numbers; a real day column shows the day and the number', async () => {
  const { rows: [r] } = await importText('n.json', JSON.stringify([{ company: 'A', role: 'R', status: 'applied', 'Starting salary': 45000, Limit: 30000, 'Update no': 46000, Deadline: 46100 }]));
  assert.equal(r.date, '');
  assert.match(r.notes, /Starting salary: 45000 · Limit: 30000 · Update no: 46000 · Deadline: 2026-03-19 \(46100\)/);
});

test('a "|" inside the notes of a tracker loses nothing', async () => {
  const { rows: [r] } = await importText('t.md', `${HEADER}\n|---|\n| 1 | 2026-01-02 | A Lab | R | - | Applied | - | - | said a | b | https://a.example/1 |\n`);
  assert.deepEqual([r.notes, r.url], ['said a / b', 'https://a.example/1']);
});

test('impossible days are refused and more spellings are read', async () => {
  const { rows } = await importText('d.csv', 'Company;Role;Status;Date\nA;R1;Applied;31.02.2026\nB;R2;Applied;14.Sep.2026\nC;R3;Applied;20260914\n');
  assert.deepEqual(rows.map((r) => r.date), ['', '2026-09-14', '2026-09-14']);
});

test('more contact details are found, and lab numbers are not phone numbers', () => {
  const gone = ['性别：男 出生日期：1999.03 国籍：示例国', '电话：13800138000 地址：示例市示例路1号', 'Address: 12 Sample Street\n75005 Sampletown', 'geb. 01.02.1999', 'Geb.: 01.02.1999', '* 01.02.1999', 'Date of Birth – 12/03/1999', '0151 2345678', 'Phone: 02 2012 3456', 'Teléfono: 612 345 678', 'ID number: X123456'];
  for (const s of gone) assert.doesNotMatch(redactContacts(`Alex\n${s}\nBSc Statistics`).text, /1999|示例|\d{3}|Sample/, s);
  for (const s of ['T cell 1 000 000 per well', '100 000 000', '1 000 000 000 reads', 'doses 0.05 0.10 0.15 0.20 mg', 'ID-related work: built a login system', 'Adresse/Label printing: improved throughput', '* 01.02.2023 - 30.06.2024 Praktikum', '工作地址调研：完成报告', 'Address: x\n2025 Data internship'.slice(11)]) {
    assert.equal(redactContacts(`x\n${s}\ny`).text, `x\n${s}\ny`, s);
    assert.equal(findDetails(`x\n${s}\ny`).phone, undefined, s);
  }
  assert.match(redactContacts('Address: 1 Sample Street\n2025 Data internship').text, /2025 Data internship/);
});

test('phrases that sound like a negation do not excuse a claim, real negations do', () => {
  const p = { writing: { forbiddenClaims: ['电子显微镜', 'electron microscopy'] } };
  const bad = (s) => lintText(s, p).issues.some((i) => i.rule === 'forbidden-claim');
  for (const s of ['没问题，我熟练使用电子显微镜。', 'Without hesitation I ran electron microscopy.', 'I have not just used but taught electron microscopy.']) assert.ok(bad(s), s);
  for (const s of ['I cannot do electron microscopy.', "I can't do electron microscopy.", '我不会电子显微镜。', '我无电子显微镜经验。', 'I lack electron microscopy experience.', "Je n'ai pas fait d'electron microscopy."]) assert.ok(!bad(s), s);
});

test('employers that share a first word are told apart; short and long names of one still match', () => {
  const same = (a, b) => findDuplicates([{ num: 1, company: a, role: 'PhD position', url: '', notes: '' }], { company: b, role: 'PhD position' }).length === 1;
  for (const [a, b] of [['Université Paris Nord', 'Université Paris Sud'], ['Paris Nord', 'Paris Sud'], ['Vrije Universiteit Brussel', 'Vrije Universiteit Amsterdam'], ['Trinity College Dublin', 'Trinity College Cambridge'], ['Helmholtz München', 'Helmholtz Dresden']]) assert.ok(!same(a, b), `${a} / ${b}`);
  for (const [a, b] of [['CNRS', 'CNRS Lyon'], ['Inserm', 'Inserm U1234'], ['Acme', 'Acme France']]) assert.ok(same(a, b), `${a} / ${b}`);
});

// ---- third round -------------------------------------------------------------

test('"\\|" in a cell, a missing last bar and a table above the tracker are written back unchanged', () => {
  const home = newHome(), { tracker } = paths(home);
  writeFileSync(tracker, `| Status | Meaning |\n|---|---|\n| Applied | sent |\n\n${HEADER}\n|---|\n| 1 | 2026-01-02 | A \\| B | Dev \\| Data | 85 | Applied | - | - | n \\| m | https://a.example |\n| 2 | 2026-01-02 | C | R | 70 | Applied | - | - | x | - | 45000\n| 3 | 2026-01-02 | Old | R | 60 | Applied | - | - | nine columns |\n`);
  const t = new Tracker(tracker);
  assert.deepEqual([t.get(1).company, t.get(1).role, t.get(1).status], ['A | B', 'Dev | Data', 'Applied']);
  for (const n of [1, 2, 3]) t.setStatus(n, 'Rejected', '2026-02-01: no | sorry');
  t.save();
  const text = readFileSync(tracker, 'utf8');
  assert.ok(text.includes('| 1 | 2026-01-02 | A \\| B | Dev \\| Data | 85 | Rejected | - | - | n \\| m; 2026-02-01: no / sorry | https://a.example |'));
  assert.ok(text.includes('| x; 2026-02-01: no / sorry | - | 45000 |'));
  assert.ok(text.includes('| nine columns; 2026-02-01: no / sorry | - |'));
});

test('labelled contact details of the third review round are taken out', () => {
  for (const s of ['12 rue Exemple 75005 +33 6 12 34 56 78', 'French, born 12/03/1999', 'Né(e) le : 12/03/1999', 'Date of birth March 12, 1999', 'Birth: 12/03/1999', 'Permanent address: 1 Sample Street', 'Mailing Address: 1 Sample Street', '现住址：示例路', '居住地：示例市', 'Email: a@b.example Phone: 0151 234567 Address: 1 Sample Street', 'Address\n1 Sample Street', '身份证 110101199001011234', 'ID: AB123456', 'NIE: X1234567L', '微信：sample_1999', 'WeChat: sample1999', 'QQ：1234567', 'Skype: sample.1999', '5551234567', '98765 43210'])
    assert.doesNotMatch(redactContacts(`Alex\n${s}\nBSc Statistics`).text, /1999|Sample|示例|34 56|43210|1234567|AB123456|110101/, s);
  for (const s of ['* 01.02.2024 Workshop', 'Birth cohort study: cleaned data', 'Given birth records of 2000 people', 'Address\nBuilt an address parser'])
    assert.equal(redactContacts(`x\n${s}\ny`).text, `x\n${s}\ny`, s);
});

test('statuses of the third review round', () => {
  const cases = { Rejected: ['一面挂', '二面挂'], Discarded: ['No longer accepting applications', 'Not accepting applications', 'Turned down the offer', 'Did not accept offer', 'Withdrew after interview', 'Interview cancelled by them'], Applied: ['等 offer', 'Awaiting offer', '已投简历 无面试', 'Not interviewed yet'], Interview: ['Accepted for interview'], Evaluated: ['Candidature à envoyer', 'Reapply next year'], Offer: ['Offer accepted', 'Got an offer'] };
  for (const [state, list] of Object.entries(cases)) for (const raw of list) assert.equal(guessStatus(raw), state, raw);
});
