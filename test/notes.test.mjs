// Notes as people write them: deadlines, plans and facts about the posting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deadlineOf, events } from '../src/tracker.mjs';
import { exportXlsx } from '../src/excel.mjs';
import { previewImport } from '../src/importer.mjs';

test('deadlines in the ways notes give them', () => {
  const cases = {
    'DDL: 2027-01-08 15:00 CET（推荐信 2027-01-12 前）': '2027-01-08',
    'DDL: 2026-12-14 开放；2027-02-19 17:00（当地时间）截止': '2027-02-19',
    '2026-11-23 开放，2027-01-17 23:59 CET 截止': '2027-01-17',
    'DDL: 2027-05-15; 2026-11-15 截止的一轮已错过': '2027-05-15',
    'DDL: 2027-05-15 [deadline 2027-06-01]': '2027-06-01',
    'DDL: 无统一截止（2027-01-04 跟进）': null,
    'DDL: 页面未写; Start: 2027-09-01': null,
    'no fixed deadline (2027-01-04 follow up)': null,
    'DDL: 2027-02-31': null,
  };
  for (const [notes, date] of Object.entries(cases)) assert.equal(deadlineOf(notes), date, notes);
});

test('an undecided posting has no application, interview or refusal of its own', () => {
  const type = (text, status) => events({ status, notes: `2026-12-01: ${text}` }, '2026-12-27')[0].type;
  for (const text of ['门户尚未提交（用户确认未点最终提交）; DDL: 2027-01-10', '推荐; DDL: 2027-01-24；面试 3-31', '可选; 可能已招满', '已婉拒（说明转向其他方向）', '主动联系; DDL: 未写', 'recommended; interviews in March; submit two references'])
    assert.ok(['note', 'prep', 'evaluation'].includes(type(text, 'Evaluated')), text);
  assert.equal(type('question email sent to Dr Roe', 'Evaluated'), 'outreach');
  assert.equal(type('已网申提交', 'Applied'), 'applied');
  assert.equal(type('已发送申请; DDL: 2027-01-24；线上面试 3-8', 'Applied'), 'applied');
});

test('the timeline is in order whatever the order of the notes', () => {
  const row = { status: 'Applied', notes: '2026-12-22: second; 2026-11-02: first; 2026-12-22: third' };
  assert.deepEqual(events(row, '2026-12-27').map((e) => e.text), ['first', 'second', 'third']);
});

test('the Excel export reads back, and text stays text', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ap-x-')), file = join(dir, 'out.xlsx');
  const row = { num: 1, date: '2026-12-01', company: '=1+1 & <Lab>', role: 'PhD\u0001 博士', score: '82/100', status: 'Applied', url: 'https://x.example/1', notes: `2026-12-02: sent [deadline 2027-01-10] ${'x'.repeat(40000)}` };
  await exportXlsx([row, { ...row, num: 2, company: 'Lab B', url: 'https://x.example/2' }], file);
  const { fresh } = await previewImport(file, join(dir, 'applications.md'));
  assert.deepEqual(fresh.map((r) => [r.company, r.role, r.status, r.url]), [['=1+1 & <Lab>', 'PhD 博士', 'Applied', row.url], ['Lab B', 'PhD 博士', 'Applied', 'https://x.example/2']]);
});
