// The daily report: what is new, what closes soon and what waits for a decision.
// It is put together from the files in the data folder, without an AI. It can be
// read in the panel, printed, or sent by email. Email goes only to the one address
// the user entered, through the user's own mailbox, and only after a test message
// to that address was accepted. This is the only thing Apply-Pilot ever sends.
import { join } from 'node:path';
import { pipelineEntries } from './additions.mjs';
import { readAuto, saveAuto } from './auto.mjs';
import { localDate, paths as pathsOf } from './config.mjs';
import { dueFollowUps } from './followups.mjs';
import { PROVIDERS, readMailSettings } from './mail.mjs';
import { ReviewQueue, reviewFile } from './review.mjs';
import { matchOf, termsOf } from './rules.mjs';
import { hardFilter } from './scoring.mjs';
import { brokenSources, lastScans } from './sources.mjs';
import { Tracker, deadlineOf, findDuplicates } from './tracker.mjs';
import { classifyFailure } from './worker.mjs';

const CLOSING_DAYS = 14;
const SHOWN = 10;
const daysTo = (today, date) => Math.round((Date.parse(date) - Date.parse(today)) / 86400000);

/** Everything the report says, as data. `since` is the last posting the previous report knew. */
export function collectReport({ home, profile, today = localDate(), since = readAuto(home).report?.lastUrl }) {
  const p = pathsOf(home, profile);
  const rows = new Tracker(p.tracker).rows();
  const listed = pipelineEntries(join(home, 'data', 'pipeline.md'));
  const from = since ? listed.findLastIndex((e) => e.url === since) + 1 : 0;
  const terms = termsOf(profile);
  const fresh = (from ? listed.slice(from) : listed.slice(-50))
    .filter((e) => !e.done && !hardFilter(profile, { company: e.company, text: e.role, location: e.location }).length && !findDuplicates(rows, e).length)
    .map((e) => ({ company: e.company, role: e.role, location: e.location, url: e.url, match: matchOf(profile, { title: e.role, location: e.location }, terms).score }))
    .sort((a, b) => b.match - a.match);
  const queue = new ReviewQueue(reviewFile(home)).pending();
  const kind = (type) => queue.filter((i) => i.type === type);
  const evaluations = kind('evaluation').map((i) => i.payload);
  const closing = [
    ...rows.filter((r) => r.status === 'Evaluated').map((r) => ({ company: r.company, role: r.role, date: deadlineOf(r.notes) })),
    ...evaluations.filter((e) => e.decision !== 'Skip').map((e) => ({ company: e.company, role: e.role, date: e.details?.deadline })),
  ].filter((r) => r.date && daysTo(today, r.date) >= 0 && daysTo(today, r.date) <= CLOSING_DAYS).map((r) => ({ ...r, days: daysTo(today, r.date) })).sort((a, b) => a.date.localeCompare(b.date));
  return {
    date: today,
    fresh, closing,
    good: evaluations.filter((e) => e.by !== 'rules' && e.decision === 'Apply').sort((a, b) => b.score100 - a.score100).map((e) => ({ company: e.company, role: e.role, score: e.score100, url: e.url })),
    waiting: { evaluation: evaluations.length, mail: kind('mail').length, followup: kind('followup').length, letter: kind('letter').length, unread: kind('unread').length },
    mails: kind('mail').map((i) => ({ company: i.payload.company, kind: i.payload.choices ? 'choose' : i.payload.kind })),
    replies: rows.filter((r) => ['Interview', 'Offer'].includes(r.status)).map((r) => ({ company: r.company, role: r.role, status: r.status })),
    due: dueFollowUps(rows, profile.followUp, today).map(({ row, f }) => ({ company: row.company, role: row.role, days: f.silentDays })),
    broken: brokenSources(profile, lastScans(p.inbox)).map((b) => b.name),
    lastUrl: listed.at(-1)?.url || '',
  };
}

const TEXT = {
  en: {
    title: (d) => `Apply-Pilot report ${d}`, fresh: 'New postings', closing: 'Closing within 14 days', good: 'Evaluated: apply', waiting: 'Waiting for your decision', due: 'Follow-ups due', replies: 'Interviews and offers', broken: 'Sources that failed', mails: 'Mail about applications',
    days: (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`), quiet: (n) => `${n} days without news`, more: (n) => `and ${n} more`, match: (n) => `match ${n}`,
    kinds: { evaluation: 'postings', mail: 'mails', followup: 'follow-up drafts', letter: 'letters', unread: 'pages to open yourself' },
    mail: { positive: 'positive reply', interview: 'interview', request: 'asks for something', rejection: 'rejection', auto: 'automatic reply', other: 'reply', choose: 'not sorted yet' }, status: { Interview: 'Interview', Offer: 'Offer' },
    none: 'Nothing new today.', foot: 'Sent by Apply-Pilot from your own mailbox. Turn it off in Settings › Automation.', test: 'This is a test message. The daily report will arrive at this address.', testTitle: 'Apply-Pilot: test message', sep: ', ',
  },
  zh: {
    title: (d) => `Apply-Pilot 日报 ${d}`, fresh: '新岗位', closing: '14 天内截止', good: '评估后建议申请', waiting: '等你确认', due: '该跟进的申请', replies: '面试和录取', broken: '读取失败的来源', mails: '与申请有关的邮件',
    days: (n) => (n === 0 ? '今天截止' : n === 1 ? '明天截止' : `还有 ${n} 天`), quiet: (n) => `${n} 天没有消息`, more: (n) => `另有 ${n} 条`, match: (n) => `匹配度 ${n}`,
    kinds: { evaluation: '个岗位', mail: '封邮件', followup: '封跟进草稿', letter: '封求职信', unread: '个需要自己打开的页面' },
    mail: { positive: '积极回复', interview: '面试', request: '对方有要求', rejection: '拒信', auto: '自动回复', other: '回复', choose: '还没归类' }, status: { Interview: '面试', Offer: '录取' },
    none: '今天没有新内容。', foot: '由 Apply-Pilot 通过你自己的邮箱发送，可在「设置 › 自动运行」关闭。', test: '这是一封测试邮件。以后的日报会发到这个地址。', testTitle: 'Apply-Pilot：测试邮件', sep: '，',
  },
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const web = (url) => (/^https?:\/\//i.test(String(url)) ? url : '');

/** The report as { subject, text, html }. detail "counts" leaves out every employer and title. */
export function renderReport(r, { lang = 'en', detail = 'full' } = {}) {
  const t = TEXT[lang] || TEXT.en, zh = lang === 'zh';
  const job = (x) => [x.company, x.role].filter(Boolean).join(' | ');
  const place = (x) => (x.location ? (zh ? `（${x.location}）` : ` (${x.location})`) : '');
  const parts = [
    [t.closing, r.closing, (x) => ({ text: job(x), note: `${x.date}${t.sep}${t.days(x.days)}` })],
    [t.good, r.good, (x) => ({ text: job(x), url: x.url, note: `${x.score}/100` })],
    [t.fresh, r.fresh, (x) => ({ text: `${job(x)}${place(x)}`, url: x.url, note: x.match ? t.match(x.match) : '' })],
    [t.mails, r.mails, (x) => ({ text: x.company, note: t.mail[x.kind] || t.mail.other })],
    [t.due, r.due, (x) => ({ text: job(x), note: t.quiet(x.days) })],
    [t.replies, r.replies, (x) => ({ text: job(x), note: t.status[x.status] })],
    [t.broken, r.broken, (x) => ({ text: x })],
  ].filter(([, list]) => list.length);
  const waiting = Object.entries(r.waiting).filter(([, n]) => n).map(([k, n]) => `${n} ${t.kinds[k]}`).join(zh ? '，' : ', ');
  const line = waiting ? `${t.waiting}${zh ? '：' : ': '}${waiting}` : '';
  const text = [t.title(r.date), ''], html = [];
  if (line) { text.push(line, ''); html.push(`<p>${esc(line)}</p>`); }
  if (!parts.length && !line) { text.push(t.none, ''); html.push(`<p>${esc(t.none)}</p>`); }
  for (const [title, list, show] of parts) {
    const head = `${title}${zh ? '：' : ': '}${list.length}`;
    if (detail === 'counts') { text.push(head); html.push(`<p>${esc(head)}</p>`); continue; }
    const items = list.slice(0, SHOWN).map(show), more = list.length > SHOWN ? t.more(list.length - SHOWN) : '';
    text.push(head, ...items.map((i) => `- ${i.text}${i.note ? ` · ${i.note}` : ''}${web(i.url) ? `\n  ${i.url}` : ''}`), ...(more ? [`  ${more}`] : []), '');
    html.push(`<h2 style="font-size:15px;margin:22px 0 6px">${esc(head)}</h2><ul style="padding-left:18px;margin:0">${items.map((i) => `<li style="margin:4px 0">${web(i.url) ? `<a href="${esc(i.url)}">${esc(i.text)}</a>` : esc(i.text)}${i.note ? ` <span style="color:#666">${esc(i.note)}</span>` : ''}</li>`).join('')}</ul>${more ? `<p style="color:#666;margin:4px 0 0 18px">${esc(more)}</p>` : ''}`);
  }
  const top = [r.closing.length ? `${t.closing} ${r.closing.length}` : '', r.fresh.length ? `${t.fresh} ${r.fresh.length}` : ''].filter(Boolean).join(t.sep);
  return {
    subject: `${t.title(r.date)}${top ? `${zh ? '：' : ': '}${top}` : ''}`,
    text: `${text.join('\n').trim()}\n\n-- \n${t.foot}\n`,
    html: `<!doctype html><html lang="${zh ? 'zh-CN' : 'en'}"><body style="font:14px/1.6 system-ui,'Segoe UI','Microsoft YaHei',sans-serif;color:#222;max-width:680px;margin:0 auto;padding:16px"><h1 style="font-size:19px;margin:0 0 8px">${esc(t.title(r.date))}</h1>${html.join('')}<p style="color:#777;font-size:12px;margin-top:28px;border-top:1px solid #ddd;padding-top:8px">${esc(t.foot)}</p></body></html>`,
  };
}

// ---- sending ---------------------------------------------------------------------
const ADDRESS = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>".]{2,}$/;
const SMTP = { gmail: ['smtp.gmail.com', 465], yahoo: ['smtp.mail.yahoo.com', 465], icloud: ['smtp.mail.me.com', 587] };

/** The mail server the report leaves through, and whether everything it needs is set. */
export function reportState(home, profile) {
  const r = readAuto(home).report || {}, mail = readMailSettings(home);
  const [host, port] = SMTP[mail.provider] || [r.smtpHost || '', Number(r.smtpPort) || 465];
  const account = Boolean(process.env.APPLY_PILOT_MAIL_USER && process.env.APPLY_PILOT_MAIL_PASSWORD);
  return {
    on: Boolean(r.on), to: r.to || '', lang: r.lang || 'en', detail: r.detail || 'full', host, port, needsHost: Boolean(mail.provider) && !SMTP[mail.provider], account,
    provider: PROVIDERS[mail.provider]?.label || '', tested: Boolean(r.tested && r.tested === `${r.to}|${host}`), lastSent: r.lastSent || null, lastError: r.lastError || null,
    ready: Boolean(r.to && host && account),
  };
}

/** Save the address and the form. A new address has to pass the test again before anything is sent on its own. */
export function saveReport(home, { to, lang, detail, smtpHost, smtpPort, on }) {
  const next = {};
  if (to !== undefined) { const v = String(to).trim(); if (v && !ADDRESS.test(v)) throw new Error('enter one email address'); next.to = v; }
  if (lang !== undefined) next.lang = lang === 'zh' ? 'zh' : 'en';
  if (detail !== undefined) next.detail = detail === 'counts' ? 'counts' : 'full';
  if (smtpHost !== undefined) { const v = String(smtpHost).trim().toLowerCase(); if (v && !/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(v)) throw new Error('that does not look like a server name'); next.smtpHost = v; }
  if (smtpPort !== undefined) { const v = Number(smtpPort) || 465; if (![465, 587].includes(v)) throw new Error('the port is 465 or 587'); next.smtpPort = v; }
  saveAuto(home, 'report', next);
  if (on !== undefined) {
    if (on && !reportState(home).tested) throw new Error('send a test message to this address first');
    saveAuto(home, 'report', { on: Boolean(on) });
  }
  return reportState(home);
}

/** The user's own mailbox. Encryption is required on both ports. */
export async function openSmtp({ host, port }) {
  const { default: mailer } = await import('nodemailer');
  return mailer.createTransport({ host, port, secure: port === 465, requireTLS: port !== 465, auth: { user: process.env.APPLY_PILOT_MAIL_USER, pass: process.env.APPLY_PILOT_MAIL_PASSWORD }, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 60000, disableFileAccess: true, disableUrlAccess: true });
}

async function deliver(state, message, open) {
  if (!state.ready) throw Object.assign(new Error('the report needs an address, and a mailbox with an app password in Settings'), { reason: 'setup' });
  const smtp = await open({ host: state.host, port: state.port });
  try {
    const info = await smtp.sendMail({ from: process.env.APPLY_PILOT_MAIL_USER, to: state.to, ...message });
    if (info.rejected?.length) throw new Error(`the mail server refused ${info.rejected.join(', ')}`);
  } finally { smtp.close?.(); }
}
const reasonOf = (e) => e.reason || (e.code === 'EAUTH' || /auth|credential|535|534/i.test(e.message) ? 'login' : /^E(CONNECTION|SOCKET|TIMEDOUT|DNS)$/.test(e.code || '') ? 'network' : classifyFailure(e.message));

/** One short message to the address in the settings. Only this makes automatic sending possible. */
export async function testReport(home, { open = openSmtp } = {}) {
  const state = reportState(home), t = TEXT[state.lang];
  try {
    await deliver(state, { subject: t.testTitle, text: `${t.test}\n` }, open);
    saveAuto(home, 'report', { tested: `${state.to}|${state.host}`, lastError: undefined });
    return { ok: true };
  } catch (e) { return { ok: false, reason: reasonOf(e), detail: String(e.message).slice(0, 300) }; }
}

/** Send today's report. On its own (`auto`) only when switched on, tested, and not sent today. */
export async function sendReport({ home, profile, auto = false, today = localDate(), open = openSmtp }) {
  const state = reportState(home);
  if (auto && (!state.on || !state.tested)) return { ok: false, skipped: state.on ? 'not tested' : 'off' };
  if (auto && state.lastSent?.slice(0, 10) === today) return { ok: false, skipped: 'already sent today' };
  const report = collectReport({ home, profile, today });
  try {
    await deliver(state, renderReport(report, state), open);
    saveAuto(home, 'report', { lastSent: `${today} ${new Date().toTimeString().slice(0, 5)}`, lastUrl: report.lastUrl, lastError: undefined });
    return { ok: true, to: state.to };
  } catch (e) {
    const failed = { reason: reasonOf(e), detail: String(e.message).slice(0, 300) };
    saveAuto(home, 'report', { lastError: { ...failed, at: new Date().toISOString() } });
    return { ok: false, ...failed };
  }
}
