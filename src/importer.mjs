// Import an existing application database from a file or folder the user names:
// apply-pilot / career-ops applications.md, other Markdown tables, Excel (.xlsx),
// CSV / TSV, JSON and SQLite (.db / .sqlite). Everyone keeps a different table, so
// columns are matched by name in several languages, then by what they contain, and
// the user can correct every guess: which column is what, and what each status means.
// Corrections are kept per table layout (import-maps.json) for the next import.
// Columns with no place in the tracker go into the notes. Reading never changes the
// source files. Writing only appends rows that are not tracked yet.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { localDate } from './config.mjs';
import { HEADER, STATES, Tracker, canonicalStatus, findDuplicates, isPlainTracker, norm, normalizeUrl, similarity } from './tracker.mjs';

const EXTS = new Set(['.md', '.markdown', '.csv', '.tsv', '.json', '.xlsx', '.xlsm', '.db', '.sqlite', '.sqlite3']);
const fold = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s_\-./()#:：]+/g, ' ').trim();

// Header synonyms per field. Matching is on the folded header text.
const FIELDS = {
  company: ['company', 'company name', 'employer', 'organisation', 'organization', 'lab', 'laboratory', 'institution', 'entreprise', 'societe', 'organisme', 'laboratoire', 'firma', 'unternehmen', 'empresa', 'azienda', 'bedrijf', '公司', '公司名称', '企业', '单位', '机构', '公司 实验室', '雇主', '学校', '会社', '会社名', '企業名'],
  role: ['role', 'position', 'title', 'job', 'job title', 'offer', 'posting', 'poste', 'intitule', 'offre', 'stelle', 'stellenbezeichnung', '岗位', '职位', '岗位名称', '职位名称', '项目', '课题', 'puesto', 'cargo', 'posizione', 'ruolo', 'vaga', 'functie', '職種', '募集職種'],
  status: ['status', 'state', 'stage of process', 'statut', 'etat', 'zustand', '状态', '进度', '申请状态', '结果', 'progress', 'estado', 'stato', 'ステータス', '選考状況'],
  date: ['date', 'applied', 'applied on', 'date applied', 'application date', 'submitted', 'date de candidature', 'datum', 'bewerbungsdatum', '日期', '投递日期', '申请日期', '投递时间', 'fecha', 'fecha de solicitud', 'data candidatura', '応募日'],
  url: ['url', 'link', 'job url', 'posting url', 'lien', 'adresse', '链接', '网址', '岗位链接', 'enlace', 'website'],
  notes: ['notes', 'note', 'comments', 'comment', 'remarks', 'remarques', 'commentaire', 'bemerkung', 'notizen', '备注', '说明', '评论', '记录', 'notas', 'メモ'],
  score: ['score', 'rating', 'fit', 'match', 'evaluation', 'priorite', 'bewertung', '评分', '分数', '匹配度', '匹配分', '最终分', '加权分'],
  location: ['location', 'city', 'place', 'lieu', 'ville', 'ort', 'standort', '地点', '城市', '地区'],
  contact: ['contact', 'recruiter', 'supervisor', 'pi', 'email', 'e mail', 'interlocuteur', 'ansprechpartner', '联系人', '导师', '邮箱'],
};

// A date in one of these columns is not the day of the application.
const OTHER_DATE = /deadline|closing|limit|expir|frist|next|follow|remind|interview|entretien|start|begin|debut|end\b|fin\b|due|birth|updated|posted|截止|下次|下一步|面试|开始|入职|结束|提醒|跟进|更新|发布|締切|面接/;

const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;

export function mapColumns(headers) {
  const map = {};
  const used = new Set();
  for (const [field, names] of Object.entries(FIELDS)) {
    let best = -1;
    headers.forEach((h, i) => {
      if (used.has(i)) return;
      const f = fold(h);
      if (!f || f.length > 40) return; // headers are short labels, not sentences
      if (names.includes(f) && best < 0) best = i;
    });
    if (best < 0) headers.forEach((h, i) => { if (best < 0 && !used.has(i) && fold(h).length <= 40 && !(field === 'date' && OTHER_DATE.test(fold(h))) && names.some((n) => (n.length > 3 || /[一-鿿]/.test(n)) && (field === 'date' && !CJK.test(n) ? ` ${fold(h)} `.includes(` ${n} `) || /datum$/.test(fold(h)) : fold(h).includes(n)))) best = i; });
    if (best >= 0) { map[field] = best; used.add(best); }
  }
  return map;
}

// Order matters: what has not happened comes before what has ("not applied", "awaiting reply", "not rejected").
const STATUS_WORDS = [
  ['Rejected', /ghost|默拒|石沉|面试?(后)?(就)?挂/],
  ['Discarded', /(no longer|not) accepting|withdr[ae]w|turned down|(declined|refused) (the |their )?offer|(did not|didn t) accept|interview (was )?cancel|主动(拒绝|放弃)|拒(绝)?了?(对方|公司)?(的)?offer|撤回/],
  ['Applied', /(a?waiting|pending|wait|等待?)( for)?( an?| the)? ?offer|not (yet )?interviewed|无面试/],
  ['Interview', /accepted for (an )?interview/],
  ['Evaluated', /a envoyer|reapply/],
  ['Applied', /not (yet )?(been )?(rejected|declined|refused)|pas (encore )?refus|noch nicht abgelehnt|未(被)?拒|没(有)?(被)?拒|(no|not|noch kein\w*|pas encore d|aucun) ?(interview|entretien|offer)s? ?(yet|so far)|noch kein|pas encore d entretien/],
  ['Rejected', /repon\w* negati|negative (reply|response|answer)|respuesta negativa|risposta negativa|negative antwort|\bno (interview|offer)\b|kein (interview|angebot)|not invited|没(有)?(进入?|获得?)?(面试|录)|未(能)?(进入?|获得?|获邀)?面试/],
  ['Evaluated', /\b(not|never|didn t|haven t|hasn t|did not|have not|has not) (yet )?(been )?(appl|submit|sent|send)|unsent|unsubmitted|\b(will|ready|plan\w*|want|need|going|still) (to )?(be )?(appl|submit|send)|\bto be (appl|submit|sent)|^to (apply|submit|send|do)\b|in preparation|preparing (the )?(appl|cv|letter|docu)|^(saved )?drafts?\b(?!.*(sent|submitted))|^todo\b|wish ?list|^saved\b(?!.*(sent|submitted))|a postuler|pas (encore )?(postule|envoye)|zu bewerben|nicht beworben|por solicitar|da inviare|待投|未投|没投|待申请|未申请|没申请|准备(投|申请|材料|简历|中)|想投|收藏|投递失败|提交失败|未応募|^准备$/],
  ['Rejected', /reject|declin|refus|non retenu|pas retenu|absage|abgelehnt|未录用|未录取|不录用|拒|未通过|挂了|没过|unsuccessful|not selected|not accepted|rechazad|rifiutat|rejeitad|recusad|scartat|不採用|お見送り|不合格/],
  ['Offer', /offer|accept|retenu e? definitivement|zusage|录用|录取|已接受|oferta|offerta|内定|オファー/],
  ['Interview', /interview|entretien|vorstellungsgesprach|面试|[一二三四初终]面|entrevista|colloquio|面接/],
  ['Responded', /^(replied|responded|repondu)|^(已|有)(回复|回信)/],
  // Only now: "rejected, no feedback" and "interview done, awaiting decision" are not merely "applied".
  ['Applied', /no (response|reply|answer|news|feedback)|(sans|pas( encore)?( de)?|aucune) (reponse|nouvelle)|keine (antwort|ruckmeldung)|sin respuesta|nessuna risposta|(a?waiting|pending|wait)( for)?( an?| the| their)? (response|reply|answer|feedback|decision|news)|(response|reply|answer|decision) pending|(en )?attente|warte\w* auf|ausstehend|esperando|in attesa|(未|无|没有|没)(收到|对方)?(回复|回信|消息|反馈|结果|通知)|(待|等).{0,8}(回复|回信|消息|反馈|结果|通知)|返信なし|返信待ち|結果待ち/],
  ['Responded', /respon|repl(y|ied)|repondu|reponse|antwort|回复|回信|笔试|测评|assessment|risposta|respuesta|返信/],
  ['Applied', /appl|submit|sent\b|postule|candidature envoyee|envoye|beworben|已投|投递|已申请|已发送|提交|solicitad|enviad|inviat|candidatad|応募/],
  ['SKIP', /skip|ignore|pas interess|not interested|跳过|不申请|不投|放弃|没兴趣/],
  ['Discarded', /clos|ferme|expired|duplicate|geschlossen|withdr|cancel|关闭|过期|截止|重复|不推进|撤回|辞退/],
];

/** The tracker state a free-text status means, or null when the word is not known. */
export function guessStatus(raw) {
  const v = fold(raw).replace(/[’']/g, ' ');
  if (!v) return null;
  const known = canonicalStatus(raw);
  return known || STATUS_WORDS.find(([, re]) => re.test(v))?.[0] || null;
}
/** Two parts of one status that say different things ("rejected, no feedback"): the user should look. */
const mixed = (raw) => !canonicalStatus(raw) && new Set(String(raw).split(/[,;，；、。()（）/]|\s[-–—]\s/).map(guessStatus).filter(Boolean)).size > 1;
export const mapStatus = (raw) => guessStatus(raw) || 'Evaluated';

const MONTHS = ['january janvier januar enero gennaio janeiro januari', 'february fevrier februar febrero febbraio fevereiro februari', 'march mars marz marzo marco maart', 'april avril abril aprile', 'may mai mayo maggio maio mei', 'june juin juni junio giugno junho', 'july juillet juli julio luglio julho', 'august aout agosto augustus', 'september septembre septiembre settembre setembro sept', 'october octobre oktober octubre ottobre outubro', 'november novembre noviembre novembro', 'december decembre dezember diciembre dicembre dezembro'].map((m) => m.split(' '));
/** 1 to 12 for a month name in several languages, whole or shortened to three letters or more; 0 otherwise. */
const monthOf = (word) => { const w = fold(word); const hits = w.length < 3 ? [] : MONTHS.flatMap((names, i) => (names.some((n) => n.startsWith(w)) ? [i + 1] : [])); return hits.length === 1 ? hits[0] : 0; };
const SHORT_DATE = /^\s*(\d{1,2})[-/.](\d{1,2})[-/.]((?:20)?\d\d)(?!\d)/;
const ymd = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate() ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '');

function normDate(v, dayFirst = true) {
  if (v instanceof Date) return Number.isNaN(+v) ? '' : v.toLocaleDateString('sv-SE');
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10); // Excel serial
  const s = String(v ?? '').trim();
  let m = s.match(/(20\d\d)\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
  if (m) return ymd(m[1], Number(m[2]), Number(m[3]));
  m = s.match(/^(20\d\d)(\d\d)(\d\d)$/);
  if (m) return ymd(m[1], Number(m[2]), Number(m[3]));
  m = s.match(SHORT_DATE);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]), y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return (dayFirst ? ymd(y, b, a) || ymd(y, a, b) : ymd(y, a, b) || ymd(y, b, a));
  }
  m = s.match(/(\d{1,2})(?:st|nd|rd|th|er|º)?\.?[\s.-]*(?:de\s+|of\s+)?(\p{L}{3,})\.?,?[\s.-]*(?:de\s+|del\s+)?(20\d\d)/u);
  if (m && monthOf(m[2])) return ymd(m[3], monthOf(m[2]), Number(m[1]));
  m = s.match(/(\p{L}{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)/u);
  if (m && monthOf(m[1])) return ymd(m[3], monthOf(m[1]), Number(m[2]));
  return '';
}

/** 03/04/2026: which comes first? Decided by the column: a 14 can only be a day. */
function dateOrder(values) {
  const pairs = values.map((v) => String(cellText(v)).match(SHORT_DATE)).filter(Boolean).map((m) => [Number(m[1]), Number(m[2])]);
  const day = pairs.some(([a]) => a > 12), month = pairs.some(([, b]) => b > 12);
  return { dayFirst: day || !month, ambiguous: pairs.length > 0 && !day && !month && pairs.some(([a, b]) => a !== b) };
}

const cellText = (v) => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return normDate(v);
  if (Array.isArray(v)) return v.map(cellText).filter(Boolean).join(', ');
  if (typeof v === 'object') return String(v.text ?? v.name ?? v.title ?? v.label ?? v.value ?? v.result ?? v.hyperlink ?? (v.richText ? v.richText.map((r) => r.text).join('') : '') ?? '');
  return String(v);
};

/** The web address in a cell: a hyperlink, [text](address), <address>, or one written without https://. */
function linkIn(v) {
  const s = (v && typeof v === 'object' && v.hyperlink) || cellText(v).trim();
  const full = s.match(/https?:\/\/[^\s<>|]+/i)?.[0];
  if (full) return /\]\(/.test(s) ? full.replace(/\)+$/, '') : full;
  return /^(?:[a-z\d-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(s) ? `https://${s}` : '';
}
const APPLIED_HEAD = /appl(ied|ication)|submit|sent\b|postul|candidature|beworben|bewerbung|投|申请|応募|solicitud|candidatura/;
const YES = /^(yes|y|oui|ja|si|true|x|✓|✔|是|已|はい)$/i, NO = /^(no|n|non|nein|false|✗|✘|否|未|いいえ)$/i;

const MAX_COLUMNS = 60;

/** The header row: the first one with a company, a role and one more known column, else the first row that looks like labels. */
function findHeader(table) {
  const top = table.slice(0, 15);
  for (let i = 0; i < top.length; i += 1) {
    const m = mapColumns(top[i].map(cellText));
    if (m.company !== undefined && m.role !== undefined && (m.status !== undefined || m.url !== undefined || m.date !== undefined)) return { at: i, map: m, sure: true };
  }
  const labels = (r) => r.filter((c) => { const v = cellText(c).trim(); return typeof c !== 'number' && v && v.length <= 40 && !/^https?:/.test(v); }).length;
  const widest = Math.max(0, ...top.map(labels));
  const at = top.findIndex((r) => labels(r) >= 2 && labels(r) >= widest * 0.6);
  return at < 0 || table.length < at + 2 ? null : { at, map: mapColumns(top[at].map(cellText)), sure: false };
}

/** Columns whose name says nothing are recognised by their content: links, dates, status words. */
function mapByContent(map, body, headers) {
  const width = headers.length;
  const used = new Set(Object.values(map));
  const tests = { url: (v) => /^(\[[^\]]*\]\(|<)?https?:\/\//.test(v), date: (v) => v.length <= 25 && normDate(v), status: (v) => v.length <= 30 && guessStatus(v) };
  for (const [field, ok] of Object.entries(tests)) {
    if (map[field] !== undefined) continue;
    for (let i = 0; i < width; i += 1) {
      if (used.has(i) || (field === 'date' && OTHER_DATE.test(fold(headers[i])))) continue;
      const raw = body.slice(0, 200).map((r) => r[i]).filter((v) => cellText(v).trim());
      const hits = raw.filter((v) => ok(field === 'url' && v?.hyperlink ? v.hyperlink : cellText(v).trim())).length;
      if (raw.length && hits / raw.length >= 0.7 && !(field === 'date' && raw.every((v) => typeof v === 'number'))) { map[field] = i; used.add(i); break; }
    }
  }
  return map;
}

/**
 * Turn a 2-D table into normalized rows. `fix` holds the user's corrections:
 * { skip, map: { company: 2, status: -1 }, statuses: { "to do": "Evaluated" }, dayFirst }.
 */
export function rowsFromTable(table, source, fix = null) {
  const head = findHeader(table);
  if (!head) return { rows: [], mapping: null, table: null };
  const headers = Array.from(table[head.at], cellText).slice(0, MAX_COLUMNS).map((h) => h.trim());
  const body = table.slice(head.at + 1).filter((r) => r.some((c) => cellText(c).trim()));
  const map = mapByContent({ ...head.map }, body, headers);
  // "Applied: yes / no" is a status, not a date.
  const filled = map.date === undefined ? [] : body.map((r) => cellText(r[map.date]).trim()).filter(Boolean);
  if (filled.length && filled.every((v) => YES.test(v) || NO.test(v))) { if (map.status === undefined) map.status = map.date; delete map.date; }
  for (const [f, i] of Object.entries(fix?.map || {})) {
    if (!(f in FIELDS)) continue;
    if (Number.isInteger(i) && i >= 0 && i < headers.length) { for (const k of Object.keys(map)) if (map[k] === i) delete map[k]; map[f] = i; } else delete map[f];
  }
  const column = (f) => (map[f] === undefined ? [] : body.map((r) => r[map[f]]));
  const order = dateOrder(column('date'));
  const dayFirst = fix?.dayFirst ?? order.dayFirst;
  const recognised = map.company !== undefined && (head.sure || Boolean(fix?.map) || (map.role !== undefined && Object.keys(map).length >= 3));
  const statuses = new Map();
  for (const v of column('status')) { const raw = cellText(v).trim(); if (raw) statuses.set(raw, (statuses.get(raw) || 0) + 1); }
  const isState = (v) => STATES.some((s) => s.id === v);
  const yesNo = map.status !== undefined && APPLIED_HEAD.test(fold(headers[map.status]));
  const guess = (raw) => (yesNo && YES.test(raw) ? 'Applied' : yesNo && NO.test(raw) ? 'Evaluated' : guessStatus(raw));
  // No status given: a day under "Date applied" means it was sent.
  const sentDate = map.date !== undefined && APPLIED_HEAD.test(fold(headers[map.date]));
  const stateOf = (raw, dated) => (raw ? (isState(fix?.statuses?.[raw]) ? fix.statuses[raw] : guess(raw) || 'Evaluated') : isState(fix?.noStatus) ? fix.noStatus : sentDate && dated ? 'Applied' : 'Evaluated');
  const info = {
    headers, map, recognised, skip: Boolean(fix?.skip), dayFirst, dateAmbiguous: order.ambiguous, total: body.length,
    noStatus: map.status === undefined ? (isState(fix?.noStatus) ? fix.noStatus : sentDate ? 'Applied' : 'Evaluated') : null, noDate: 0,
    sample: body.slice(0, 3).map((r) => headers.map((_, i) => cellText(r[i]).trim().slice(0, 80))),
    statuses: [...statuses].map(([raw, count]) => ({ raw, count, state: stateOf(raw), known: Boolean(guess(raw) || fix?.statuses?.[raw]), unsure: !fix?.statuses?.[raw] && mixed(raw) })).sort((a, b) => Number(a.known && !a.unsure) - Number(b.known && !b.unsure) || b.count - a.count).slice(0, 60),
  };
  if (!recognised || info.skip) return { rows: [], mapping: null, table: info };
  const mapped = new Set(Object.values(map));
  // Excel keeps days as numbers. Shown as a day only where the name says date and every number could be a recent one.
  const dayColumn = headers.map((h, i) => {
    const nums = body.map((r) => r[i]).filter((v) => typeof v === 'number');
    return nums.length > 0 && /\b(date|deadline|datum|fecha|frist|day)\b|日期|时间|截止|締切/.test(fold(h)) && nums.every((v) => v > 40000 && v < 55000);
  });
  const rows = [];
  for (const raw of body) {
    const get = (f) => (map[f] === undefined ? '' : raw[map[f]]);
    const company = cellText(get('company')).trim(), role = cellText(get('role')).trim();
    if (!company && !role) continue;
    const link = cellText(get('url')).trim(), url = linkIn(get('url')) || (get('role')?.hyperlink || get('company')?.hyperlink || '');
    const rawDate = cellText(get('date')).trim(), date = normDate(get('date'), dayFirst);
    if (!date) info.noDate += 1;
    // What could not be read stays in the notes, in the user's own words.
    const unread = [rawDate && !date ? `${headers[map.date]}: ${rawDate}` : '', link && !linkIn(get('url')) && !/^[-–—]$/.test(link) ? `${headers[map.url]}: ${link}` : ''].filter(Boolean);
    const extras = [get('location') && `City: ${cellText(get('location')).trim()}`, get('contact') && `Contact: ${cellText(get('contact')).trim()}`].filter(Boolean);
    // Other columns are kept in square brackets, where a date does not count as something that happened.
    const rest = headers.map((h, i) => (h && !mapped.has(i) && !/^(#|no\.?|nr\.?|id|序号|编号)$/i.test(h) ? [h, (raw[i] instanceof Date ? normDate(raw[i]) : typeof raw[i] === 'number' && dayColumn[i] ? `${normDate(raw[i])} (${raw[i]})` : raw[i]?.hyperlink && raw[i].hyperlink !== url ? `${cellText(raw[i])} ${raw[i].hyperlink}` : cellText(raw[i])).trim()] : null))
      .filter((x) => x?.[1] && !/^[-–—]$/.test(x[1])).map(([h, v]) => `${h}: ${v}`).concat(unread).map((v) => v.replace(/\[/g, '(').replace(/\]/g, ')').replace(/;/g, ','));
    const statusRaw = cellText(get('status')).trim();
    rows.push({
      company: company || '?', role: role || '?', status: stateOf(statusRaw, Boolean(date)), statusRaw,
      date, score: cellText(get('score')).trim(), url,
      notes: [rest.length ? `[${rest.join(' · ')}]` : '', ...extras, cellText(get('notes')).trim()].filter(Boolean).join('; '), source,
    });
  }
  return { rows, mapping: Object.fromEntries(Object.entries(map).map(([f, i]) => [f, headers[i]])), table: info };
}

// ---- corrections kept for the next import ------------------------------------

const mapsFile = (home) => join(home, 'import-maps.json');
const signature = (headers) => createHash('sha1').update(headers.map(fold).join('|')).digest('hex').slice(0, 16);
export function readMaps(home) {
  try { return JSON.parse(readFileSync(mapsFile(home), 'utf8')); } catch { return {}; }
}
function saveMaps(home, tables) {
  const all = readMaps(home);
  let changed = false;
  for (const t of tables) if (t.fix && !t.skip) { all[signature(t.headers)] = { map: t.fix.map, statuses: t.fix.statuses, dayFirst: t.fix.dayFirst, noStatus: t.fix.noStatus }; changed = true; }
  if (changed) writeFileSync(mapsFile(home), `${JSON.stringify(all, null, 2)}\n`);
}

/** Text of a file saved by Excel or an old program: UTF-8, UTF-16, Chinese GBK or Western. */
export function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { /* another encoding */ }
  // In GBK the high bytes come in pairs; in Western text an accented letter stands alone.
  let high = 0, paired = 0;
  for (let i = 0; i < buf.length; i += 1) if (buf[i] > 0x7f) { high += 1; if (buf[i - 1] > 0x7f || buf[i + 1] > 0x7f) paired += 1; }
  return new TextDecoder(paired / high > 0.6 ? 'gb18030' : 'windows-1252').decode(buf);
}

// ---- readers ---------------------------------------------------------------

function parseDelimited(text, sep) {
  const out = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i += 1; } else if (ch === '"') q = false; else cur += ch; continue; }
    // A quote opens a quoted cell only at its start: 3.5" disk is plain text.
    if (ch === '"' && !cur.trim()) { q = true; cur = ''; } else if (ch === sep) { row.push(cur); cur = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i += 1; row.push(cur); out.push(row); row = []; cur = ''; } else cur += ch;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return out.filter((r) => r.some((c) => c.trim()));
}

const mdCell = (c) => { const m = c.match(/^\[([^\]]*)\]\((https?:[^\s)]+)\)$/); return m ? { text: m[1], hyperlink: m[2] } : c; };
function markdownTables(text) {
  const tables = []; let cur = null;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*\|.*\|\s*$/.test(line)) {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue; // separator row
      (cur ||= []).push(line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map((c) => mdCell(c.replace(/\\\|/g, '|').trim())));
    } else if (cur) { tables.push(cur); cur = null; }
  }
  if (cur) tables.push(cur);
  return tables;
}

// Minimal .xlsx reader on JSZip: workbook → sheets → cells (shared and inline
// strings, numbers, hyperlinks). Works on files other tools refuse to open.
const xmlText = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
// Text runs of a cell, without the reading aid (furigana) that Japanese Excel stores beside them.
const plain = (xml) => [...String(xml || '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((t) => xmlText(t[1])).join('');
const colIndex = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export async function readXlsx(file) {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(readFileSync(file));
  // Some writers prefix every element (<x:sheet>, <x:row>); drop element prefixes, keep attributes such as r:id.
  const size = Object.values(zip.files).reduce((n, f) => n + (f._data?.uncompressedSize || 0), 0);
  if (size > 3e8) throw new Error('the workbook is too large');
  const read = async (p) => (zip.file(p) ? (await zip.file(p).async('string')).replace(/<(\/?)[A-Za-z]\w*:(?=[A-Za-z])/g, '<$1') : '');
  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => plain(m[1]));
  const rels = Object.fromEntries([...(await read('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => [tag.match(/Id="([^"]+)"/)?.[1], tag.match(/Target="([^"]+)"/)?.[1]]));
  const sheets = [...(await read('xl/workbook.xml')).matchAll(/<sheet\b[^>]*>/g)].map(([tag]) => ({ name: xmlText(tag.match(/name="([^"]+)"/)?.[1]), rid: tag.match(/r:id="([^"]+)"/)?.[1] }));
  const out = [];
  for (const s of sheets) {
    const target = rels[s.rid] || '';
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const xml = await read(path);
    if (!xml) continue;
    // Hyperlinks live outside the cells: <hyperlink ref="E7" r:id="rId3"/> → sheet rels.
    const sheetRels = Object.fromEntries([...(await read(path.replace(/([^/]+)$/, '_rels/$1.rels'))).matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => [tag.match(/Id="([^"]+)"/)?.[1], tag.match(/Target="([^"]+)"/)?.[1]]));
    const links = Object.fromEntries([...xml.matchAll(/<hyperlink\b[^>]*>/g)].map(([tag]) => [tag.match(/ref="([^"]+)"/)?.[1], sheetRels[tag.match(/r:id="([^"]+)"/)?.[1]]]).filter(([k, v]) => k && v));
    const table = [];
    for (const [, row] of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const cells = [];
      for (const m of (row || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = m[1], body = m[2] || '';
        const ref = attrs.match(/r="([A-Z]+\d+)"/)?.[1];
        const type = attrs.match(/t="([^"]+)"/)?.[1];
        const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let val = type === 's' ? shared[Number(v)] : type === 'inlineStr' ? plain(body) : type === 'str' || type === 'b' ? xmlText(v) : v !== undefined ? Number(v) : '';
        if (ref && links[ref]) val = { text: String(val ?? ''), hyperlink: links[ref] };
        cells[ref ? colIndex(ref) : cells.length] = val;
      }
      table.push(Array.from(cells, (c) => (c === undefined ? '' : c)));
    }
    out.push({ sheet: s.name, table });
  }
  return out;
}

async function readSqlite(file) {
  let DatabaseSync;
  try { ({ DatabaseSync } = await import('node:sqlite')); } catch { throw new Error('reading SQLite needs Node 22.5 or later'); }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((t) => t.name);
    return tables.map((name) => {
      const rows = db.prepare(`SELECT * FROM "${name.replace(/"/g, '""')}" LIMIT 50000`).all();
      const cols = rows.length ? Object.keys(rows[0]) : [];
      return { sheet: name, table: [cols, ...rows.map((r) => cols.map((c) => r[c]))] };
    });
  } finally { db.close(); }
}

export async function readSource(file, { fixes = {}, maps = {} } = {}) {
  const ext = extname(file).toLowerCase();
  const name = basename(file);
  const results = [];
  const push = (sheet, table) => {
    const key = sheet ? `${name} › ${sheet}` : name;
    let fix = fixes[key] || null;
    let r = rowsFromTable(table, key, fix);
    const kept = !fix && r.table && maps[signature(r.table.headers)];
    if (kept) { fix = kept; r = rowsFromTable(table, key, fix); }
    if (r.table) results.push({ file, sheet: sheet || null, ...r, table: { key, ...r.table, fix } });
  };
  if (ext === '.md' || ext === '.markdown') {
    const text = decodeText(readFileSync(file));
    const native = isPlainTracker(file);
    if (native || (text.split(/\r?\n/).some((l) => l.trim() === HEADER) && Buffer.from(text).equals(readFileSync(file)))) {
      // apply-pilot / career-ops tracker: keep the exact fields.
      const rows = new Tracker(file).rows().map((r) => {
        // More cells than columns: a "|" inside the notes, or a column of the user's own. Nothing is left out.
        const tail = r.extra.length ? [r.notes, r.url, ...r.extra] : null;
        const at = tail ? tail.findLastIndex((v) => /^https?:/.test(v)) : -1;
        return { company: r.company, role: r.role, status: mapStatus(r.status), statusRaw: r.status, date: normDate(r.date), score: r.score === '-' ? '' : r.score, url: tail ? tail[at] || '' : /^https?:/.test(r.url) ? r.url : '', notes: tail ? tail.filter((v, i) => i !== at && v && v !== '-').join(' / ') : r.notes, source: name };
      });
      if (rows.length) results.push({ file, sheet: null, rows, mapping: { format: 'apply-pilot / career-ops tracker' }, native });
    } else markdownTables(text).forEach((t, i) => push(`table ${i + 1}`, t));
  } else if (ext === '.csv' || ext === '.tsv') {
    const text = decodeText(readFileSync(file)).replace(/^\uFEFF/, '').replace(/^sep=.\r?\n/i, '');
    // Over several lines: the first one may be a title with no separator at all.
    const top = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 20).map((l) => l.replace(/"[^"]*"/g, ''));
    const sep = [',', ';', '\t', '|'].map((c) => [c, top.reduce((n, l) => n + l.split(c).length - 1, 0) * (c === ',' ? 0.7 : 1)]).sort((a, b) => b[1] - a[1])[0][0]; // commas also occur in text
    push(null, parseDelimited(text, sep));
  } else if (ext === '.json') {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    const list = Array.isArray(data) ? data : (data.rows || data.applications || data.data || data.jobs || []);
    if (Array.isArray(list) && list.length && typeof list[0] === 'object') {
      const cols = [...new Set(list.flatMap((o) => Object.keys(o)))];
      push(null, [cols, ...list.map((o) => cols.map((c) => o[c]))]);
    }
  } else if (ext === '.xlsx' || ext === '.xlsm') {
    for (const { sheet, table } of await readXlsx(file)) push(sheet, table);
  } else if (ext === '.db' || ext === '.sqlite' || ext === '.sqlite3') {
    for (const { sheet, table } of await readSqlite(file)) push(sheet, table);
  }
  return results;
}

/** Expand "~", accept a file or a folder; folders are searched two levels deep. */
export function findSources(input) {
  const p = resolve(String(input).replace(/^~(?=$|[\\/])/, homedir()));
  if (!existsSync(p)) throw new Error(`not found: ${p}`);
  if (statSync(p).isFile()) return [p];
  const out = [];
  const walk = (dir, depth) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || /^~\$/.test(e.name)) continue; // skip Office lock files
      const full = join(dir, e.name);
      if (e.isDirectory() && depth < 2) walk(full, depth + 1);
      else if (e.isFile() && EXTS.has(extname(e.name).toLowerCase())) out.push(full);
    }
  };
  walk(p, 0);
  return out;
}

/** Read everything under `input` and compare it with the tracker. Changes nothing. */
export async function previewImport(input, trackerFile, { fixes = {}, home = null, all = false } = {}) {
  const files = findSources(input);
  const found = [], errors = [];
  const maps = home ? readMaps(home) : {};
  for (const f of files) {
    try {
      const got = await readSource(f, { fixes, maps });
      if (!got.length && files.length === 1) errors.push(`${basename(f)}: no table found`);
      found.push(...got);
    } catch (e) { errors.push(`${basename(f)}: ${e.message}`); }
  }
  const sources = found.filter((s) => s.rows.length);
  // Left out only when it is certainly the same row: same link and role, or the same employer and role
  // without two different links. Rows that merely look alike are imported and listed.
  const byUrl = new Map(), byName = new Map(), byWord = new Map();
  const nameKey = (r) => `${norm(r.company)}|${r.role === '?' ? `?${r.date || ''}` : norm(r.role) || r.role}`;
  const put = (map, k, r) => { if (!k) return; if (map.has(k)) map.get(k).push(r); else map.set(k, [r]); };
  const remember = (r, label) => { const x = { ...r, label, link: normalizeUrl(r.url) }; put(byUrl, x.link, x); put(byName, nameKey(r), x); put(byWord, norm(r.company).split(' ')[0], x); };
  const twinOf = (r) => {
    const link = normalizeUrl(r.url);
    return (byUrl.get(link) || []).find((x) => x.role === '?' || r.role === '?' || similarity(x.role, r.role) >= 0.5 || norm(x.role) === norm(r.role))
      || (norm(r.company) && (byName.get(nameKey(r)) || []).find((x) => !link || !x.link || x.link === link));
  };
  for (const r of new Tracker(trackerFile).rows()) remember(r, `#${r.num}`);
  const fresh = [], duplicates = [], similar = [];
  for (const s of sources) {
    for (const r of s.rows) {
      const same = twinOf(r);
      if (same) { duplicates.push({ ...r, matches: same.label }); if (!all) continue; }
      else { const near = (byWord.get(norm(r.company).split(' ')[0]) || []).slice(-200).find((x) => findDuplicates([x], r).length); if (near) similar.push({ ...r, matches: near.label, matchRole: near.role }); }
      remember(r, 'earlier row in this import');
      fresh.push(r);
    }
  }
  return {
    input: resolve(String(input).replace(/^~(?=$|[\\/])/, homedir())), files: files.length,
    sources: sources.map((s) => ({ file: s.file, sheet: s.sheet, rows: s.rows.length, mapping: s.mapping, native: Boolean(s.native) })),
    tables: found.filter((s) => s.table).map((s) => ({ ...s.table, rows: s.rows.length })).sort((a, b) => Number(b.recognised) - Number(a.recognised)).slice(0, 30),
    fresh, duplicates, similar, errors,
  };
}

/** Append the fresh rows from a preview to the tracker, and keep the user's corrections. */
export function writeImport(preview, trackerFile, { home = null } = {}) {
  if (home) saveMaps(home, preview.tables);
  if (existsSync(trackerFile) && preview.fresh.length) copyFileSync(trackerFile, `${trackerFile.replace(/\.md$/, '')}.backup-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}.md`);
  const t = new Tracker(trackerFile);
  const today = localDate();
  const added = preview.fresh.map((r) => t.add({
    // An unknown day stays empty: today's date would claim an application that was not sent today.
    date: r.date || '', company: r.company, role: r.role, score: r.score || '-', status: r.status, url: r.url,
    // In brackets and first: an import is not contact with the employer, so it must not reset follow-ups.
    notes: [`[imported from ${r.source} on ${today}${r.statusRaw && r.statusRaw !== r.status ? ` · status there: "${r.statusRaw.replace(/[[\];]/g, ' ')}"` : ''}]`, r.notes].filter(Boolean).join('; '),
  }));
  t.save();
  return added.map((r) => r.num);
}
