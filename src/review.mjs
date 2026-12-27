// Review queue (data/review.json). Everything the AI produces waits here, and
// only the user's decision changes the tracker or the pipeline. Nothing in this
// file sends anything: "sent" records that the user sent a follow-up themselves.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { closePipeline } from './additions.mjs';
import { localDate } from './config.mjs';
import { lintText } from './lint.mjs';
import { MAIL_KINDS, noteFor, statusFor } from './mail.mjs';
import { Tracker, findDuplicates } from './tracker.mjs';

export const reviewFile = (home) => join(home, 'data', 'review.json');

export class ReviewQueue {
  constructor(file) {
    this.file = file;
    this.items = this.read();
    this.remember();
  }

  read() { return existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : []; }

  remember() { this.base = new Map(this.items.map((i) => [i.id, JSON.stringify(i)])); }

  /**
   * A run holds its queue for minutes while the user decides items in the panel.
   * Only what this instance changed is written over the file; the rest is kept as it is there.
   */
  merge() {
    const mine = new Map(this.items.map((i) => [i.id, i]));
    const saved = this.read();
    const known = new Set(saved.map((i) => i.id));
    const kept = saved.filter((i) => mine.has(i.id) || !this.base.has(i.id)).map((i) => {
      const own = mine.get(i.id);
      return own && JSON.stringify(own) !== this.base.get(i.id) ? own : i;
    });
    this.items = [...kept, ...this.items.filter((i) => !known.has(i.id) && JSON.stringify(i) !== this.base.get(i.id))];
  }

  pending() { return this.items.filter((i) => i.status === 'pending'); }

  get(id) { return this.items.find((i) => i.id === id) || null; }

  /** A key is reviewed once: a rejected draft does not come back the next day. */
  has(key) { return this.items.some((i) => i.key === key); }

  /** Remove the pending items under a key, so a fresh result can take their place. */
  drop(key) { this.items = this.items.filter((i) => !(i.key === key && i.status === 'pending')); }

  add({ type, key, title, payload }) {
    const item = { id: randomBytes(4).toString('hex'), type, key, title, payload, status: 'pending', created: new Date().toISOString() };
    this.items.push(item);
    return item;
  }

  save() {
    this.merge();
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(this.items, null, 2)}\n`);
    renameSync(tmp, this.file);
    this.remember();
  }
}

function approveEvaluation(item, { trackerFile, pipelineFile, today }) {
  const e = item.payload;
  const tracker = new Tracker(trackerFile);
  const dupe = findDuplicates(tracker.rows(), { company: e.company, role: e.role, url: e.url })[0];
  let num = dupe?.num;
  if (!dupe) {
    const row = tracker.add({ date: today, company: e.company || '?', role: e.role || '?', score: e.by === 'rules' ? '' : `${e.score100}/100`, status: e.decision === 'Skip' ? 'SKIP' : 'Evaluated', url: e.url, notes: `${e.by === 'rules' ? `screened by rules, match ${e.score100}/100${e.filters?.length ? `: ${e.filters.join(', ')}` : ''}` : `${e.decision}: ${e.summary || ''}`}${e.details?.deadline ? ` [deadline ${e.details.deadline}]` : ''}` });
    tracker.save();
    num = row.num;
  }
  closePipeline(pipelineFile, e.url);
  return { num, duplicate: Boolean(dupe) };
}

function recordFollowup(item, edits, { trackerFile, profile, today }) {
  const draft = { ...item.payload, ...edits };
  const blocked = lintText(draft.body, profile).issues.filter((i) => i.rule === 'forbidden-claim');
  if (blocked.length) throw new Error(`forbidden claim in the draft: ${blocked[0].detail}`);
  const tracker = new Tracker(trackerFile);
  const row = tracker.get(draft.num);
  if (!row) throw new Error(`row #${draft.num} not found`);
  tracker.setStatus(row.num, row.status, `${today}: follow-up sent${draft.to ? ` to ${draft.to}` : ''}: ${draft.subject}`);
  tracker.save();
  item.payload = draft;
  return { num: row.num };
}

// "log" records the message; "replied" also records that the user sent the reply themselves.
function recordMail(item, edits, action, { trackerFile, profile, today }) {
  const m = { ...item.payload, reply: String(edits.reply ?? item.payload.reply ?? '') };
  if (m.choices) {
    // Mail that could be about several applications: the user names the application and the kind.
    const chosen = m.choices.find((c) => c.num === Number(edits.num ?? (m.choices.length === 1 ? m.choices[0].num : NaN)));
    if (!chosen || !MAIL_KINDS.includes(edits.kind)) throw new Error('choose the application and the kind of message in the panel first');
    Object.assign(m, chosen, { kind: edits.kind, summary: m.subject });
    delete m.choices;
  }
  if (action === 'replied') {
    if (!m.reply.trim()) throw new Error('the reply is empty');
    const blocked = lintText(m.reply, profile).issues.filter((i) => i.rule === 'forbidden-claim');
    if (blocked.length) throw new Error(`forbidden claim in the reply: ${blocked[0].detail}`);
  }
  const tracker = new Tracker(trackerFile);
  const row = tracker.get(m.num);
  if (!row) throw new Error(`row #${m.num} not found`);
  const status = statusFor(m.kind, row.status) || row.status;
  tracker.setStatus(row.num, status, noteFor(m, m.kind, m.summary, today));
  if (action === 'replied') tracker.setStatus(row.num, status, `${today}: reply sent to ${String(m.from).match(/[^\s<>]+@[^\s<>]+/)?.[0] || m.from}: ${m.subject}`);
  tracker.save();
  item.payload = m;
  return { num: row.num, status };
}

/** action: approve | reject for evaluations, log | replied | reject for mail, sent | reject for follow-ups, retry | reject for unread pages. */
export function applyDecision({ queue, id, action, edits = {}, home, profile, trackerFile, today = localDate() }) {
  const item = queue.get(id);
  if (!item) throw new Error(`no review item ${id}`);
  if (item.status !== 'pending') throw new Error(`already ${item.status}`);
  if (action === 'retry') {
    // A posting screened by rules can go to the AI later.
    if (item.type !== 'unread' && !(item.type === 'evaluation' && item.payload.by === 'rules')) throw new Error(`cannot retry a ${item.type}`);
    // Forgetting the item puts the posting back in line for the next run.
    queue.items.splice(queue.items.indexOf(item), 1);
    queue.save();
    return { ok: true, status: 'retry' };
  }
  const pipelineFile = join(home, 'data', 'pipeline.md');
  let result = {};
  if (action === 'reject') {
    if (!['followup', 'letter', 'mail'].includes(item.type)) closePipeline(pipelineFile, item.payload.url);
  } else if (item.type === 'evaluation' && action === 'approve') {
    result = approveEvaluation(item, { trackerFile, pipelineFile, today });
  } else if (item.type === 'followup' && action === 'sent') {
    result = recordFollowup(item, edits, { trackerFile, profile, today });
  } else if (item.type === 'mail' && ['log', 'replied'].includes(action)) {
    result = recordMail(item, edits, action, { trackerFile, profile, today });
  } else throw new Error(`cannot ${action} a ${item.type}`);
  item.status = action === 'reject' ? 'rejected' : ['sent', 'replied'].includes(action) ? 'sent' : 'approved';
  item.decided = new Date().toISOString();
  queue.save();
  return { ok: true, status: item.status, ...result };
}
