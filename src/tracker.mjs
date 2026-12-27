// Markdown application tracker. The table layout is the same as career-ops'
// data/applications.md, so either tool can read the other's file:
// | # | Date | Company | Role | Score | Status | PDF | Report | Notes | URL |
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { localDate } from './config.mjs';
import { EVENT_TYPES, eventType, scheduledFor } from './events.mjs';

export const HEADER = '| # | Date | Company | Role | Score | Status | PDF | Report | Notes | URL |';
const RULE = '|---|------|---------|------|-------|--------|-----|--------|-------|-----|';

// Canonical states, in lifecycle order. Terminal states supersede earlier ones.
export const STATES = [
  { id: 'Evaluated', aliases: ['evaluated', 'consider', 'hold'], rank: 0 },
  { id: 'SKIP', aliases: ['skip', 'skipped'], rank: 0 },
  { id: 'Discarded', aliases: ['discarded', 'closed', 'duplicate'], rank: 0.5 },
  { id: 'Applied', aliases: ['applied', 'sent', 'submitted'], rank: 1 },
  { id: 'Responded', aliases: ['responded', 'replied'], rank: 2 },
  { id: 'Interview', aliases: ['interview'], rank: 3 },
  { id: 'Offer', aliases: ['offer'], rank: 4, terminal: true },
  { id: 'Rejected', aliases: ['rejected'], rank: 4, terminal: true },
];

export function canonicalStatus(value) {
  const v = String(value || '').trim().toLowerCase();
  const hit = STATES.find((s) => s.id.toLowerCase() === v || s.aliases.includes(v));
  return hit ? hit.id : null;
}

const DATE_RE = /20\d\d-\d\d-\d\d/g;
const cell = (v) => String(v ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ').trim();

export function parseScore(raw) {
  const m = String(raw || '').match(/([\d.]+)\s*(\/\s*(100|5))?/);
  if (!m) return null;
  const v = Number(m[1]);
  return m[3] === '100' || v > 5 ? Math.round(v) : Math.round(v * 20);
}

/** Cells of a table line, as written. "\|" is a character inside a cell, and the last "|" may be missing. */
function rawCells(line) {
  const c = line.trim().split(/(?<!\\)\|/).map((x) => x.trim());
  if (c.at(-1) !== '') c.push('');
  return c;
}

function parseLine(line) {
  const c = rawCells(line).map((x) => x.replace(/\\\|/g, '|'));
  return {
    num: Number(c[1]), date: c[2], company: c[3], role: c[4], score: c[5], status: c[6],
    pdf: c[7], report: c[8], notes: c[9] || '', url: c[10] || '',
    extra: c.slice(11, -1), // columns of the user's own
  };
}

const formatLine = (r) => `| ${r.num} | ${cell(r.date)} | ${cell(r.company)} | ${cell(r.role)} | ${cell(r.score || '-')} | ${cell(r.status)} | ${cell(r.pdf || '-')} | ${cell(r.report || '-')} | ${cell(r.notes)} | ${cell(r.url || '-')} |`;

/** Why a file cannot be written back without damage, or null: another encoding, or columns in another order. */
export function trackerProblem(buf) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return 'it is not saved as UTF-8'; }
  const heads = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('|'));
  const old = HEADER.replace(' URL |', ''); // the layout before the URL column
  const same = (a, b) => a.replace(/[\s*]+/g, '').toLowerCase().startsWith(b.replace(/\s+/g, '').toLowerCase());
  return !heads.length || heads.some((h) => same(h, old)) ? null : 'its columns are not those of Apply-Pilot';
}

export class Tracker {
  constructor(file) {
    this.file = file;
    this.problem = existsSync(file) ? trackerProblem(readFileSync(file)) : null;
    this.lines = existsSync(file) ? readFileSync(file, 'utf8').split(/\r?\n/) : ['# Applications Tracker', '', HEADER, RULE];
  }

  rows() {
    return this.lines.filter((l) => /^\| *\d+ \|/.test(l)).map(parseLine);
  }

  get(num) {
    return this.rows().find((r) => r.num === Number(num)) || null;
  }

  nextNumber() {
    return this.rows().reduce((m, r) => Math.max(m, r.num), 0) + 1;
  }

  add(row) {
    const status = canonicalStatus(row.status) || 'Evaluated';
    const full = { date: localDate(), score: '-', ...row, status, num: this.last ? this.last + 1 : this.nextNumber() };
    this.last = full.num; // reading all rows again for every added one is slow in a large import
    while (this.lines.length && this.lines.at(-1) === '') this.lines.pop();
    if (!this.lines.some((l) => l.trim().startsWith('|'))) this.lines.push(...(this.lines.length ? [''] : []), HEADER, RULE); // an empty file, or only a title
    this.lines.push(formatLine(full));
    return full;
  }

  /** Set status and append a dated note. Notes without a leading date get today's. */
  setStatus(num, status, note) {
    const canon = canonicalStatus(status);
    if (!canon) throw new Error(`unknown status "${status}" (use one of ${STATES.map((s) => s.id).join(', ')})`);
    const i = this.lines.findIndex((l) => new RegExp(`^\\| *${Number(num)} \\|`).test(l));
    if (i < 0) throw new Error(`row #${num} not found`);
    // Only the status and the notes change; every other cell stays exactly as it was written.
    const c = rawCells(this.lines[i]);
    while (c.length < 12) c.splice(-1, 0, c.length === 11 ? '-' : '');
    const before = parseLine(this.lines[i]).status;
    c[6] = canon;
    if (note) {
      const dated = /^20\d\d-\d\d-\d\d/.test(note.trim()) ? note.trim() : `${localDate()}: ${note.trim()}`;
      c[9] = c[9] ? `${c[9]}; ${cell(dated)}` : cell(dated);
    }
    this.lines[i] = `| ${c.slice(1, -1).join(' | ')} |`;
    return { before, after: canon, row: parseLine(this.lines[i]) };
  }

  save() {
    if (this.problem) throw new Error(`${this.file} was not changed: ${this.problem}. Import it into a new data folder instead`);
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, `${this.lines.join('\n').replace(/\n*$/, '')}\n`, 'utf8');
    renameSync(tmp, this.file);
  }
}

/** A tracker this program can write back without loss: UTF-8, exactly our columns, no extra cells in any row. */
export function isPlainTracker(file) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file)); } catch { return false; }
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  return lines.filter((l) => l === HEADER).length === 1 && text.split(/\r?\n/).every((l) => !/^\s*\|\s*\d+\s*\|/.test(l) || (/^\| *\d+ \|/.test(l) && rawCells(l).length === 12));
}

// ---- derived views -------------------------------------------------------

/** The posting's web address: the url column may be empty ("-") or carry a remark after the link. */
export const linkOf = (row) => (String(row?.url || '').match(/https?:\/\/[^\s|]+/) || [''])[0].replace(/[;,.)]+$/, '');

// Query parameters that name the posting itself; the rest is tracking or paging.
const JOB_PARAM = /^(?:p|id|pid|jl)$|(?:^|_)jid$|job.?(?:ad.?)?(?:id|req)|req(?:uisition)?.?id|(?:vacancy|offer|offre|posting|position).?id|matricule|rmjob/i;

export function normalizeUrl(raw) {
  const value = String(raw || '').match(/https?:\/\/[^\s|;)]+/i)?.[0] || '';
  if (!value) return '';
  try {
    const url = new URL(value);
    const li = url.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d{8,})/);
    if (/linkedin\.com$/i.test(url.hostname) && li) return `linkedin#${li[1]}`;
    const jk = /indeed\./i.test(url.hostname) ? url.searchParams.get('jk') : null;
    if (jk) return `indeed#${jk}`;
    // Some sites put the number in the query without a name: ?p203551
    const own = [...url.searchParams].filter(([k, v]) => (v ? JOB_PARAM.test(k) : /^[a-z]?\d{4,}$/i.test(k))).map(([k, v]) => (v ? `${k}=${v}` : k)).sort().join('&');
    url.hash = ''; url.search = '';
    return `${url.toString().replace(/\/$/, '').replace(/^https?:\/\/(www\.)?/, '')}${own ? `?${own}` : ''}`.toLowerCase();
  } catch { return value.toLowerCase(); }
}

// The same names are compared thousands of times in a large import.
const memo = (fn) => { const seen = new Map(); return (v) => { const k = String(v || ''); let r = seen.get(k); if (r === undefined) { if (seen.size > 20000) seen.clear(); r = fn(k); seen.set(k, r); } return r; }; };
export const norm = memo((v) => String(v || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim());
const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;
const STOP = new Set(['stage', 'stagiaire', 'intern', 'internship', 'm2', 'mois', 'months', 'month', 'de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'and', 'the', 'of', 'for', 'pour', 'h', 'f', 'x',
  'phd', 'doctoral', 'doctorate', 'position', 'positions', 'vacancy', 'fully', 'funded', 'student', 'studentship', 'candidate']);
// Chinese and Japanese have no spaces between words: compare pairs of characters instead.
const words = (v) => norm(v).split(' ').flatMap((t) => (CJK.test(t) ? Array.from({ length: Math.max(1, t.length - 1) }, (_, i) => t.slice(i, i + 2)) : t));
const tokens = memo((v) => new Set(words(v).filter((t) => (t.length > 2 || CJK.test(t)) && !STOP.has(t) && !/^\d+$/.test(t))));

export function similarity(a, b) {
  const l = tokens(a), r = tokens(b);
  if (!l.size || !r.size) return 0;
  let i = 0;
  for (const t of l) if (r.has(t)) i += 1;
  return Math.max(i / (l.size + r.size - i), (i / Math.min(l.size, r.size)) * 0.9);
}

// First words shared by many employers: "University of Oslo" is not "University of Bergen".
export const GENERIC = /^(the|uni|universi\p{L}*|institut\p{L}*|college|school|ecole|hochschule|technische?|technical|laborato\p{L}*|labo?|cent(er|re|ro)|national\p{L}*|royal|max|paris|vrije|trinity|helmholtz|fraunhofer|leibniz|cnrs|inserm|dr|prof|group\p{L}*|hospital\p{L}*|hopital|chu|department|dept|saint|st|new|general|international|european)$/u;
const sameCompany = (a, b) => {
  const x = norm(a).split(' ')[0], y = norm(b).split(' ')[0];
  const enough = (n) => n.length >= (CJK.test(n) ? 2 : 3);
  if (norm(a) && norm(a) === norm(b)) return true; // "KU Leuven": the first word is too short to go by
  if (GENERIC.test(x) || GENERIC.test(y)) {
    const [p, q] = [a, b].map((v) => norm(v).replace(/^\S+ ?/, (w) => (GENERIC.test(w.trim()) ? '' : w)));
    return p && q ? similarity(p, q) >= 0.7 : x === y; // "CNRS" and "CNRS Lyon"
  }
  return enough(x) && enough(y) && (norm(a).includes(y) || norm(b).includes(x));
};

/** Existing rows that look like the same posting (URL first, then company + role). */
export function findDuplicates(rows, candidate, threshold = 0.7) {
  const key = normalizeUrl(candidate.url);
  return rows.filter((r) => {
    if (key && normalizeUrl(r.url || r.notes) === key) return true;
    // The same wording is the same role, also when it is all common words ("Intern").
    return sameCompany(r.company, candidate.company) && (similarity(r.role, candidate.role) >= threshold || (norm(r.role) !== '' && norm(r.role) === norm(candidate.role)));
  });
}

// An event starts at a date at the beginning of the cell or after "; ", "。" or ". ",
// optionally labelled "Note:"; dates inside a sentence ("scheduled for 2026-10-30")
// stay part of the text.
const EVENT_RE = /(?:^|[;。]\s*|\.\s+)(?:Note:\s*)?(20\d\d-\d\d-\d\d)(?:[ T](\d\d:\d\d))?[:\s]+([^]*?)(?=(?:[;。]\s*|\.\s+)(?:Note:\s*)?20\d\d-\d\d-\d\d|$)/g;

/** Dated fragments of the notes cell, ignoring future dates such as start dates. */
export function events(row, today = localDate()) {
  const out = [];
  for (const m of String(row.notes || '').matchAll(EVENT_RE)) {
    if (m[1] > today) continue;
    const text = m[3].replace(/[;.。]?\s*Link:\s.*$/i, '').trim().replace(/^[:;,\s]+/, '');
    if (!text) continue;
    const type = eventType(text, /^(?:Evaluated|SKIP)$/.test(row.status));
    out.push({ date: m[1], time: m[2] || null, kind: EVENT_TYPES[type], type, sendAt: scheduledFor(text), text });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date)); // notes are not always written in order; the same day keeps its order
}

// Between the word and the date only words that belong there: "deadline unknown, start 2027-09-01" has no deadline.
const DEADLINE_RE = /(?:(?<!\bno (?:fixed |common |official )?)deadline|closing date|apply (?:by|before)|date limite|bewerbungsfrist|bewerbungsschluss|(?<!(?:无|没有|未写|未公布)[^\s;；，。]{0,4})截止(?:日期|时间|日)?)((?:[\s:：=*_()[\]（）【]|\b(?:is|was|now|on|by|the|of|for|to|from|applications?|apply|extended|moved|changed|about|around|approx|ca|probably|est|de|des|du|le|la|au|candidatures?|ist|am|der|bis|verlängert|prolongée?)\b|[为是到至于约])*)(20\d\d-\d\d-\d\d)(?:\s*(?:to|until|au|bis|auf|at|→|->|至|到|改为|延至|延长至)\s*(20\d\d-\d\d-\d\d))?/gi;
// "DDL: 2027-01-10" names the deadline; "DDL: 2026-12-14 开放" is the day applications open.
const DDL_RE = /\bDDL\s*[:：=]?\s*(20\d\d-\d\d-\d\d)(?!\s*(?:\d{1,2}:\d\d)?\s*(?:开放|开始|起|opens?\b))|\[deadline (20\d\d-\d\d-\d\d)\]/gi;
// The date can also come first: "2027-01-17 23:59 CET 截止".
const DATE_FIRST_RE = /(20\d\d-\d\d-\d\d)(?:\s*\d{1,2}:\d\d)?(?:\s*[A-Z]{2,4})?(?:\s*[（(][^（）()]{0,20}[）)])?\s*(?:网上|注册|申请|提交|报名|内部|官网)*截止/g;
const realDate = (v) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === v; };
/** The application deadline written in the notes, e.g. "[deadline 2027-01-10]"; a labelled one goes first, the last one counts, and of "from A to B" it is B. */
export function deadlineOf(notes) {
  const text = String(notes || '');
  const last = (re, pick) => [...text.matchAll(re)].map((m) => ({ at: m.index, date: pick(m) })).filter((d) => realDate(d.date));
  const named = last(DDL_RE, (m) => m[1] || m[2]);
  const found = named.length ? named : [...last(DEADLINE_RE, (m) => m[3] || m[2]), ...last(DATE_FIRST_RE, (m) => m[1])].sort((a, b) => a.at - b.at);
  return found.at(-1)?.date || null;
}

/** Latest date in the row. Internal checks (audit notes, [bracketed] tags) are not activity. */
export function lastActivity(row, today = localDate()) {
  const notes = String(row.notes || '')
    .replace(EVENT_RE, (m, _date, _time, body) => (eventType(body) === 'audit' ? ' ' : m))
    .replace(/\[[^\]]*\]/g, ' ');
  const dates = [row.date, ...(notes.match(DATE_RE) || [])].filter((d) => d && d <= today).sort();
  return dates.at(-1) || row.date;
}
