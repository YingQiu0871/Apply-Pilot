// The parts of the daily work that fixed rules do without an AI: how well a
// posting matches the user's own search terms and experience, dates and funding
// that are written out in it, plain rejections and acknowledgements in the
// mailbox, and the follow-up email. A rule answers only when the text is clear;
// anything else goes to the AI, or to the user when there is none.
import { localDate } from './config.mjs';
import { isPhd } from './focus.mjs';
import { hardFilter } from './scoring.mjs';
import { events, norm } from './tracker.mjs';

/** How much the AI does: auto = rules first, full = the AI for everything, off = no AI. */
export const AI_MODES = ['auto', 'full', 'off'];
export const aiMode = (profile) => (AI_MODES.includes(profile.daily?.ai) ? profile.daily.ai : 'auto');

const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;
const has = (text, term) => (CJK.test(term) ? text.includes(term) : ` ${text} `.includes(` ${term} `));
const unique = (list) => [...new Set(list)];

// Words that say nothing about a field, in the languages postings are written in.
const COMMON = new Set(`about above after again also always among and are around based been before being below between both but can candidate company could course daily data degree develop development did different does during each english experience field first for from full general good group had has have having help here high how including industry intern internship into its job just knowledge laboratory language large level looking made main make many master masters month months more most must new not now office one only open other our out over own part people phd plan position possible practice process product program project projects provide quality report research results role same school science sciences several short should since skills small some start still student students studies study such support system team than that the their them then there these they this those three through time together training two under university use used user using very was way week weeks well were what when where which while who will with within without work worked working would write written year years you your
avec dans des les une pour sur par est sont nous vous stage mois etude etudes travail equipe entreprise und der die das mit fur von ein eine einer ist sind wir arbeit praktikum monate universitat studium`.split(/\s+/));

const listOf = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v).flat() : []).map(String);

/** What the user searches for and what they have done, as plain words. */
export function termsOf(profile) {
  const s = profile.sources || {};
  const search = [...(s.boards || []).filter((b) => b.enabled !== false).flatMap((b) => listOf(b.keywords)), ...listOf(s.portals?.keywords)];
  const wanted = unique(search.map(norm).filter((t) => t.length > 1 && !/^(ph ?d|phd position|internship|stage|praktikum|intern)$/.test(t)));
  const own = unique(norm(`${profile.candidate?.summary || ''} ${(profile.candidate?.facts || []).join(' ')}`).split(' ').filter((w) => !CJK.test(w) && w.length > 4 && !/\d/.test(w) && !COMMON.has(w)));
  return { wanted, own };
}

/**
 * How well a text matches, 0 to 100, from word matches only. It orders postings
 * and gives a first look; it is not the score of the user's criteria.
 */
export function matchOf(profile, { title = '', text = '', location = '' }, terms = termsOf(profile)) {
  const head = norm(title), body = norm(`${title} ${text}`), place = norm(location);
  // A search phrase counts when all its words are there, in any order.
  const all = (hay, phrase) => phrase.split(' ').filter((w) => CJK.test(w) || !COMMON.has(w)).every((w) => has(hay, w));
  const wanted = terms.wanted.filter((t) => t.split(' ').some((w) => CJK.test(w) || !COMMON.has(w)));
  const inTitle = wanted.filter((t) => all(head, t)), inText = wanted.filter((t) => !inTitle.includes(t) && all(body, t));
  const own = terms.own.filter((w) => has(body, w));
  const pref = profile.preferences || {};
  const named = (list, hay) => (list || []).filter((t) => norm(t) && has(hay, norm(t)));
  const likes = named(pref.likes, body), dislikes = named(pref.dislikes, body), places = named(pref.locations, `${place} ${head}`);
  const topic = Math.min(50, inTitle.length * 35 + inText.length * 20);
  const score = topic + Math.min(35, own.length * 3.5) + Math.min(8, likes.length * 4) + (places.length ? 7 : 0) - Math.min(30, dislikes.length * 15);
  return { score: Math.max(0, Math.min(100, Math.round(score))), wanted: [...inTitle, ...inText], own, likes, dislikes, places };
}

// ---- facts written out in a posting -------------------------------------------
const MONTHS = { jan: 1, january: 1, janvier: 1, januar: 1, feb: 2, february: 2, fevrier: 2, februar: 2, mar: 3, march: 3, mars: 3, marz: 3, apr: 4, april: 4, avril: 4, may: 5, mai: 5, jun: 6, june: 6, juin: 6, juni: 6, jul: 7, july: 7, juillet: 7, juli: 7, aug: 8, august: 8, aout: 8, sep: 9, sept: 9, september: 9, septembre: 9, oct: 10, october: 10, octobre: 10, oktober: 10, okt: 10, nov: 11, november: 11, novembre: 11, dec: 12, december: 12, decembre: 12, dezember: 12, dez: 12 };
const fold = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFKC').toLowerCase();
const iso = (y, m, d) => {
  const v = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const t = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(+t) && t.toISOString().slice(0, 10) === v ? v : null;
};
const DATE = String.raw`(20\d\d)\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})日?|(\d{1,2})(?:st|nd|rd|th|er|\.)?\s+(?:of\s+|de\s+)?([a-z]{3,9})\.?,?\s+(20\d\d)|([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)|(\d{1,2})[./](\d{1,2})[./](20\d\d)`;
const CUE = String.raw`(?:application |submission )?deadline(?: for applications?)?|closing date|apply (?:by|before|until|no later than)|applications? (?:must be (?:received|submitted) |should be (?:received|submitted) |(?:are |will be )?accepted |close[sd]? )(?:by|before|until|on)?|date limite(?: de (?:candidature|depot))?|candidatures? (?:jusqu'au|avant le)|bewerbungs(?:frist|schluss)|bewerben sie sich bis|(?:申请)?截止(?:日期|时间)?`;
const NEAR = new RegExp(String.raw`(?:${CUE})[\s:：\-–(]*(?:(?:is|on|the|by|until|le|du|au|am|den|der|bis|zum|ist|为|是|于|monday|tuesday|wednesday|thursday|friday|saturday|sunday)[\s,:]*){0,4}(?:${DATE})`, 'g');

/** The deadline when the posting writes it next to a word such as "deadline". Two different ones: none is taken. */
export function deadlineIn(text) {
  const found = [...fold(text).matchAll(NEAR)].map((m) => {
    const [, y1, m1, d1, d2, n2, y2, n3, d3, y3, a, b, y4] = m;
    if (y1) return iso(y1, m1, d1);
    if (y2) return MONTHS[n2] ? iso(y2, MONTHS[n2], d2) : null;
    if (y3) return MONTHS[n3] ? iso(y3, MONTHS[n3], d3) : null;
    // 03/04/2027 is read only when one of the two cannot be a month, or with dots, which are day first.
    if (Number(a) > 12 || m[0].includes('.')) return iso(y4, b, a);
    return Number(b) > 12 ? iso(y4, a, b) : a === b ? iso(y4, a, b) : null;
  }).filter(Boolean);
  const dates = unique(found);
  return dates.length === 1 ? dates[0] : '';
}

const UNFUNDED = /\bself[- ]funded (?:students?|applicants?|candidates?|position|phd|project)s? only\b|\b(?:this|the) (?:project|position|phd|studentship) is (?:self[- ]funded|unfunded|not funded)\b|\bno funding is (?:available|provided|attached)\b/i;
const FUNDED = /\bfully[- ]funded\b|\bfully financed\b|\bsalary (?:grade|group|scale)\b|\b(?:TV-?L|TV[öo]D)\b|\bE ?13\b|\bmonthly (?:gross )?(?:salary|stipend)\b|\bcontrat doctoral\b/i;

/** Company, place and title rules, then what the page itself rules out. */
export function rulesOut(profile, item, text = '', today = localDate()) {
  const out = hardFilter(profile, { company: item.company || '', text: item.role || '', location: item.location || '' });
  const deadline = deadlineIn(text);
  if (deadline && deadline < today) out.push(`the deadline has passed: ${deadline}`);
  if (isPhd(profile) && profile.filters?.fundedOnly && UNFUNDED.test(text) && !FUNDED.test(text)) out.push('no funding: the posting says so');
  return { filters: out, deadline };
}

/** A review card made without an AI. `by: 'rules'` keeps it apart from a scored evaluation. */
export function screenPosting(profile, item, text, today = localDate()) {
  const { filters, deadline } = rulesOut(profile, item, text, today);
  const m = matchOf(profile, { title: item.role, text, location: item.location });
  const details = {};
  if (profile.focus) details.deadline = deadline >= today ? deadline : '';
  if (isPhd(profile)) details.funding = { status: UNFUNDED.test(text) && !FUNDED.test(text) ? 'none' : 'unclear', detail: FUNDED.exec(text)?.[0] || '' };
  return {
    by: 'rules', url: item.url, company: item.company || '', role: item.role || '', location: item.location || '',
    score100: m.score, decision: filters.length ? 'Skip' : m.score >= 60 ? 'Look first' : m.score >= 30 ? 'Look' : 'Weak match',
    filters, summary: '', gaps: [], parts: [], details,
    match: { wanted: m.wanted.slice(0, 8), own: m.own.slice(0, 12), likes: m.likes, dislikes: m.dislikes, places: m.places },
  };
}

// ---- mail ------------------------------------------------------------------------
const REJECT = /\b(?:regret to (?:inform|tell|let)|(?:will|have decided|decided|are) not (?:to )?(?:be )?(?:proceed\w*|mov\w+ forward|progress\w*|tak\w+ your application (?:any )?further|consider\w* your application)|not (?:been )?(?:selected|shortlisted|successful)|unsuccessful (?:on this occasion|this time|application)|unable to offer you|(?:decided to )?(?:proceed|move forward|continue) with (?:an)?other (?:candidate|applicant)s?|position has (?:already )?been filled|nous (?:sommes|avons) (?:au )?regret|ne (?:pouvons|pourrons) (?:malheureusement )?(?:pas )?donner (?:une )?suite|n'a pas ete retenue?|candidature (?:non|pas) retenue|leider (?:mitteilen|muessen|mussen|konnen wir ihnen (?:keine|nicht)|nicht berucksichtig\w+)|absage|anderen? (?:bewerber|kandidat)\w* entschieden)\b|很遗憾|未能(?:通过|进入|入选)|不予录用|未被录取|不再推进/;
const ACK = /\b(?:(?:thank you|thanks) for (?:your (?:application|interest|submission)|applying)|(?:have|has) (?:successfully )?(?:received|been received)|successfully (?:submitted|received)|application (?:was |is |has been )?(?:received|submitted)|confirm\w* (?:the )?receipt|merci (?:pour|de) votre (?:candidature|interet)|(?:avons bien recu|bien ete (?:recue?|enregistree?))|vielen dank fur ihre bewerbung|bewerbung (?:ist |wurde )?(?:erfolgreich )?(?:eingegangen|erhalten))\b|已收到您?的?(?:申请|简历)|投递成功|感谢您?的?(?:投递|申请|应聘)/;
const INVITE = /\b(?:invit\w+ (?:you )?(?:to|for) (?:an? |the )?(?:[\w-]+ ){0,3}(?:interview|call|meeting|conversation)|(?:schedule|arrange|book) (?:an? |your |the )?(?:[\w-]+ ){0,2}(?:interview|call|meeting)|would like to (?:meet|speak|talk) (?:with )?you|(?:invitation|convocation|convier|inviter)\b[^.]{0,40}\bentretien|(?:einladung|einladen)\b[^.]{0,40}\b(?:gesprach|vorstellungsgesprach|interview))\b|邀请您?参加.{0,10}面试|面试(?:邀请|通知|安排)/;
const ASKS = /\?|？|\b(?:please (?:send|provide|submit|complete|fill|upload|confirm|reply|let us know)|could you|would you|can you|merci de (?:nous )?(?:envoyer|transmettre|completer|confirmer)|pourriez-vous|bitte (?:senden|schicken|fullen|laden|bestatigen)|konnten sie|within \d+ (?:hours|days))\b|请(?:您)?(?:提供|补充|填写|回复|确认|上传|在)/;
// "If you are shortlisted we will invite you to an interview" is not an invitation.
const IF = /\b(?:if|should you|in case|once|si|falls|sollten|wenn)\b|如果|如有|若/;
const sentences = (t) => t.split(/(?<=[.!?。！？])\s+|\n+/).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);

/**
 * The kind of a message when the wording is plain: rejection, interview, auto, or null.
 * Two signs that disagree, or a question that needs an answer, are not decided here.
 */
export function plainKind(msg) {
  const text = fold(`${msg.subject}.\n${String(msg.text || '').slice(0, 4000)}`).replace(/[\u2018\u2019]/g, "'");
  const lines = sentences(text), sure = lines.filter((l) => !IF.test(l));
  const [reject, invite] = [sure.find((l) => REJECT.test(l)), sure.find((l) => INVITE.test(l))];
  if (reject && invite) return null;
  if (reject) return { kind: 'rejection', line: reject };
  if (invite) return { kind: 'interview', line: invite };
  if (lines.some((l) => REJECT.test(l) || INVITE.test(l)) && !lines.some((l) => ACK.test(l))) return null;
  const ack = lines.find((l) => ACK.test(l));
  return ack && !sure.some((l) => ASKS.test(l)) ? { kind: 'auto', line: ack } : null;
}

/** The sentence as it stands in the message, for the note. */
export function quoteOf(msg, line) {
  const original = sentences(`${msg.subject}.\n${String(msg.text || '')}`).find((l) => fold(l).replace(/[\u2018\u2019]/g, "'") === line);
  return (original || line).slice(0, 240);
}

// ---- follow-up email ---------------------------------------------------------------
const LETTERS = {
  en: {
    subject: '{role}: follow-up on my application', greet: 'Dear {who},',
    body: 'I applied for the position "{role}" at {company} on {date}. I am still interested in it and would like to ask whether it is still open and when you expect to decide.',
    phd: 'I applied for the PhD position "{role}" at {company} on {date}. I am still interested in it and would like to ask how the selection is planned from here.',
    end: 'Please let me know if you need anything else from me.', close: 'Kind regards,', who: 'hiring team', whoPhd: 'members of the selection committee',
  },
  fr: {
    subject: '{role} : suivi de ma candidature', greet: 'Bonjour,',
    body: 'Je vous ai adressé le {date} ma candidature au poste « {role} » chez {company}. Ce poste m\'intéresse toujours. Est-il encore ouvert, et quand pensez-vous prendre votre décision ?',
    phd: 'Je vous ai adressé le {date} ma candidature au doctorat « {role} » ({company}). Ce projet m\'intéresse toujours. Pourriez-vous me dire comment se déroulera la suite de la sélection ?',
    end: 'Je reste à votre disposition pour tout document complémentaire.', close: 'Cordialement,',
  },
  de: {
    subject: '{role}: Nachfrage zu meiner Bewerbung', greet: 'Sehr geehrte Damen und Herren,',
    body: 'am {date} habe ich mich bei {company} auf die Stelle „{role}“ beworben. Ich bin weiterhin interessiert und möchte fragen, ob die Stelle noch offen ist und wann Sie mit einer Entscheidung rechnen.',
    phd: 'am {date} habe ich mich auf die Promotionsstelle „{role}“ ({company}) beworben. Ich bin weiterhin interessiert und möchte fragen, wie das Auswahlverfahren weiter geplant ist.',
    end: 'Weitere Unterlagen sende ich Ihnen gern zu.', close: 'Mit freundlichen Grüßen',
  },
  zh: {
    subject: '{role}：询问申请进展', greet: '您好：',
    body: '我于 {date} 申请了贵单位（{company}）的“{role}”。我仍对这个岗位感兴趣，想请问岗位是否还在招聘，以及大约何时会有结果。',
    phd: '我于 {date} 申请了“{role}”博士岗位（{company}）。我仍对这个项目感兴趣，想请问后续的选拔安排。',
    end: '如需补充材料，请告诉我。', close: '此致',
  },
};
const LANGUAGE = [['fr', /^(fr|french|fran)/i], ['de', /^(de|german|deutsch)/i], ['zh', /^(zh|chinese|中文|简体)/i]];
export const letterLanguage = (profile) => LANGUAGE.find(([, re]) => re.test(profile.writing?.letterLanguage || ''))?.[0] || 'en';
const longDate = (date, lang) => new Date(`${date}T12:00:00Z`).toLocaleDateString({ en: 'en-GB', fr: 'fr-FR', de: 'de-DE', zh: 'zh-CN' }[lang], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The one address the notes say the application was sent to; none when they name several. */
export function addressIn(notes) {
  const all = unique([...String(notes || '').matchAll(/(?:sent|emailed|envoy\p{L}*|发送至|发至|to|à)\s*[^;。]{0,40}?([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/giu)].map((m) => m[1].toLowerCase()));
  return all.length === 1 ? all[0] : '';
}

/**
 * The follow-up email from a fixed text. The user can write their own:
 * profile.writing.followup = { subject, body } with {company}, {role}, {date} and {name}.
 */
export function plainFollowup(profile, row, today = localDate()) {
  const lang = letterLanguage(profile), t = LETTERS[lang], own = profile.writing?.followup || {};
  const sent = events(row, today).find((e) => ['applied', 'outreach'].includes(e.type));
  const name = profile.candidate?.name || '';
  const values = { company: row.company, role: row.role, date: longDate(sent?.date || row.date || today, lang), name, who: isPhd(profile) ? t.whoPhd : t.who };
  const fill = (s) => String(s).replace(/\{(company|role|date|name|who)\}/g, (_, k) => values[k] ?? '').trim();
  const body = own.body ? fill(own.body) : [t.greet, isPhd(profile) ? t.phd : t.body, t.end, `${t.close}${name ? `\n${name}` : ''}`].map(fill).join('\n\n');
  return { num: row.num, company: row.company, role: row.role, to: addressIn(row.notes), subject: fill(own.subject || t.subject).slice(0, 200), body, issues: [], by: 'rules' };
}
