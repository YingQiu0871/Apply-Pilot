// First-run setup: what leaves the computer with a CV, and that the repository itself holds no personal data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { profilePrompt, redactContacts } from '../src/daily.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('contact details are taken out of a CV before it goes to the AI', () => {
  const cv = [
    'Alex Example', 'alex@example.com | +33 6 12 34 56 78 | https://alex.example/cv', 'Tel: 06 12 34 56 78, 138 0013 8000, (+49) 30 1234567',
    'linkedin.com/in/alex-example', 'Email: a.b@uni.example.org | Address: 1 Sample Street, Paris | Python', 'Date of birth: 1 January 2000', '国籍：示例国', '地址：示例路 1 号',
  ].join('\n');
  const { text, removed } = redactContacts(cv);
  for (const gone of ['@', '12 34', '8000', '1234567', 'alex.example', 'alex-example', 'Sample Street', 'January 2000', '示例国', '示例路']) assert.ok(!text.includes(gone), `${gone} is still in:\n${text}`);
  assert.match(text, /\| Python/);
  assert.equal(removed, 12);
  assert.doesNotMatch(profilePrompt(cv).user, /alex@example\.com/);
});

test('experience, dates and numbers in a CV stay as they are', () => {
  const cv = ['Research intern, 2019-2023', '01/09/2024 - 28/02/2025: 6 months', '2024.09 - 2025.02 实习', 'Budget 1,250,000 EUR; 0.05 mg/mL; n = 12000', 'Addressed customer questions: 40 a day', 'Born digital archives project', 'GPA 4.54/5, 29 ECTS', '01.09.2024 – 28.02.2025 Praktikum'].join('\n');
  assert.deepEqual(redactContacts(cv), { text: cv, removed: 0 });
});

test('the repository holds no real addresses, phone numbers or user folders', (t) => {
  let files;
  try { files = execFileSync('git', ['-C', ROOT, 'ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter((f) => f && !/\.(png|ico|bmp)$|package-lock/.test(f)); }
  catch { return t.skip('not a git checkout'); }
  const found = [];
  for (const f of files) {
    let text;
    try { text = readFileSync(join(ROOT, f), 'utf8'); } catch { continue; } // deleted, not committed yet
    for (const [m] of text.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) if (!/(?:\.example|\.test|@(?:api\.)?example\.(?:com|org)|\.example\.org|@users\.noreply\.github\.com|^someone@gmail\.com|@\d[\d.]*)$/i.test(m)) found.push(`${f}: ${m}`);
    for (const [m, name] of text.matchAll(/[A-Z]:[\\/]+Users[\\/]+([^\\/\s'"`]+)/g)) if (!/^(me|you|我|你|\.\.\.)$/.test(name)) found.push(`${f}: ${m}`);
    if (f !== 'test/setup.test.mjs') for (const [m] of text.matchAll(/\+(?:33|86|44|49)[ .\d]{8,}/g)) if (!m.includes('12 34 56 78')) found.push(`${f}: ${m}`);
  }
  assert.deepEqual(found, []);
});
