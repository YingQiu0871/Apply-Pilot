// What the user is looking for: "job" (jobs and internships) or "phd" (PhD
// positions). The two differ in what matters in a posting, where postings are
// found, how a letter is written and when a follow-up makes sense. Everything
// that differs is here; a profile without a focus works as it did before.
import { localDate } from './config.mjs';
import { editProfile } from './home.mjs';

export const FOCUSES = ['job', 'phd'];

const RUBRIC = {
  job: [
    { id: 'core_fit', label: 'Core skill fit', weight: 30, guide: 'How much of the daily work matches the candidate facts' },
    { id: 'learning', label: 'What I would learn', weight: 15, guide: 'New methods or domain that matter for the next step' },
    { id: 'language', label: 'Working language', weight: 20, guide: '5 = English working language stated; 2 = local language only' },
    { id: 'timing', label: 'Start date and duration', weight: 20, guide: '5 = start and duration match the target window exactly' },
    { id: 'employer', label: 'Employer and supervision', weight: 15, guide: 'Named supervisor, team size, track record with interns' },
  ],
  phd: [
    { id: 'research_fit', label: 'Research topic and methods', weight: 30, guide: 'How closely the topic and methods match the candidate target and facts; 5 = same field with methods already used, 3 = neighbouring field, 1 = another field' },
    { id: 'funding', label: 'Funding', weight: 25, guide: '5 = salary or stipend for the whole period stated, with any tuition covered; 3 = not stated; 2 = partial, or a scholarship still has to be won; 0 = self-funded' },
    { id: 'eligibility', label: 'Formal requirements', weight: 20, guide: 'Degree, field, grades, language test, nationality or mobility rules; 5 = every stated requirement is met by the facts, 3 = nothing stated or unclear, 1 = a stated requirement is not met' },
    { id: 'timeline', label: 'Start and deadline', weight: 15, guide: '5 = the start fits the target and there is time to apply; 3 = not stated; 1 = the start does not fit' },
    { id: 'supervision', label: 'Supervisor and group', weight: 10, guide: 'Named supervisor, described group, training or graduate school' },
  ],
};
const FOLLOW_DAYS = { job: 14, phd: 21 };
const LINKEDIN = {
  job: { jobs: [{ q: 'internship data analysis 2027', geo: 'FR' }, { q: 'internship research and development', geo: 'EU' }], posts: ['internship opportunity 2027', 'we are looking for an intern'] },
  phd: { jobs: [{ q: 'PhD position', geo: 'EU' }, { q: 'doctoral researcher', geo: 'EU' }], posts: ['PhD position 2027', 'we are looking for a PhD student'] },
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const shape = (dims) => dims.map(({ id, label, guide }) => ({ id, label, guide }));
const builtIn = (dims) => !dims.length || Object.values(RUBRIC).some((r) => same(shape(r), shape(dims)));

/** Save the focus. Only settings still at a built-in default change; a rubric the user wrote stays. */
export function setFocus(home, focus) {
  if (!FOCUSES.includes(focus)) throw new Error(`the focus is one of: ${FOCUSES.join(', ')}`);
  let ownRubric = false;
  editProfile(home, (raw) => {
    const before = raw.focus;
    raw.focus = focus;
    const dims = raw.scoring?.dimensions || [];
    const own = dims.filter((d) => d.id !== 'preference');
    ownRubric = !builtIn(own);
    if (!ownRubric && FOCUSES.includes(before) && before !== focus) raw.focusWeights = { ...raw.focusWeights, [before]: Object.fromEntries(own.map((d) => [d.id, d.weight])) };
    const weights = raw.focusWeights?.[focus] || {};
    // Weights the user gave the built-in points are kept, also for a later change back.
    if (!ownRubric && !same(shape(own), shape(RUBRIC[focus]))) raw.scoring = { ...raw.scoring, dimensions: [...RUBRIC[focus].map((d) => ({ ...d, weight: weights[d.id] ?? d.weight })), ...dims.filter((d) => d.id === 'preference')] };
    const wait = raw.followUp?.afterDays;
    const after = raw.followUp?.afterDeadline;
    raw.followUp = { ...raw.followUp, afterDays: wait === undefined || wait === FOLLOW_DAYS[before || 'job'] ? FOLLOW_DAYS[focus] : wait, afterDeadline: after === undefined || after === (before === 'phd') ? focus === 'phd' : after };
    if (focus === 'phd') raw.filters = { ...raw.filters, fundedOnly: raw.filters?.fundedOnly ?? true };
    const li = raw.sources?.linkedin;
    if (li && Object.values(LINKEDIN).some((x) => same(x.jobs, li.jobs) && same(x.posts, li.posts))) Object.assign(li, structuredClone(LINKEDIN[focus]));
  });
  return { focus, ownRubric };
}

// ---- which postings belong to the other focus --------------------------------
const PHD_POST = /(?<!post[- ]?)\b(ph\.?\s?d\.?|doctoral|doctorate)[\s-]+(students?|candidates?|positions?|fellow\w*|scholar\w*|studentships?|projects?|thesis|program\w*|opportunit\w+|researchers?|vacanc\w+|openings?)\b|\bstudentship|\bdoktorand|\bdoktorarbeit|\bdoctorant|\bcontrat doctoral|\b(sujet|offre|contrat|financement) de th[eè]se\b|^[^\p{L}]*th[eè]se\b|promotionsstelle|promovierende|\(PhD\)\s*$|\byears? ph\.?d\b|^[^\p{L}]*博士|博士(生|研究生)?(岗位|职位|项目|招生)|学博士(?=学习|[（(]|\s*$)/iu;
// A title that begins with "PhD" is a PhD position, unless the word only names a degree or a level.
const PHD_FIRST = /^[^\p{L}]*((fully[- ]?)?funded\s+|\d+[- ]year\s+)*ph\.?d\b(?![\s-]+(level|scientist|chemist|engineer|required|preferred|intern\w*|degree|graduates?|holders?|or)\b)/iu;
const PHD_WORD = /\bph\.?\s?d\b|\bdoctora|\bdoktora|\bdoktorand|\bpromo(tion|vier)|\bth[eè]se\b|\bstudentship|博士/i;
const INTERN_POST = /\b(interns?|internships?|stagiaires?)\b|^[^\p{L}]*(offre de )?stage\b|实习/iu;
const TRAINEE_POST = /\b(praktik\w*|werkstudent\w*|alternan\w+|apprentic\w*|technicians?|technicien\w*|laborant\w*|master'?s? (students?|thesis|internship)|master-?(thesis|arbeit)|masterand\w*|diplomarbeit|diplomand\w*|bachelor\w*|stage m[12])\b|\(Master\)\s*$/i;

/** True when the title is clearly for the other kind of search; unclear titles stay. */
export function wrongKind(title, focus) {
  if (focus === 'job') return (PHD_POST.test(title) || PHD_FIRST.test(title)) && !INTERN_POST.test(title);
  if (focus === 'phd') return (INTERN_POST.test(title) && !PHD_POST.test(title) && !PHD_FIRST.test(title)) || (TRAINEE_POST.test(title) && !PHD_WORD.test(title));
  return false;
}

// ---- what the AI is asked ----------------------------------------------------
export const isPhd = (profile) => profile.focus === 'phd';
/** "a job or internship application", "a PhD application" */
export const kindOf = (profile) => (isPhd(profile) ? 'PhD' : 'job or internship');

/** Extra fields of the evaluation answer, as JSON text for the prompt. */
export function askedDetails(profile) {
  const deadline = '"deadline": "application deadline as YYYY-MM-DD, empty if the posting gives none; a date without a year is the next one after TODAY"';
  if (isPhd(profile)) return `${deadline},\n "funding": {"status": "full, partial, none or unclear; none only when the posting says there is no funding or the student pays", "detail": "what the posting says, in a few words"},\n "supervisor": "name as written, or empty", "unmet": ["stated formal requirement that the facts do not clearly meet"], "documents": ["document the application must contain"]`;
  if (profile.focus === 'job') return `${deadline},\n "contract": "kind of contract as stated, or empty", "pay": "as stated, or empty"`;
  return '';
}

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanList = (v, n, max) => (Array.isArray(v) ? v : []).map((x) => clean(x, max)).filter(Boolean).slice(0, n);

/** The model's date counts only when it is a real date whose day stands in the posting. */
export function checkedDeadline(value, posting) {
  const m = String(value || '').match(/^(20\d\d)-(\d\d)-(\d\d)$/);
  if (!m) return { deadline: '', sure: false };
  const d = new Date(`${m[0]}T00:00:00Z`);
  if (Number.isNaN(+d) || d.toISOString().slice(0, 10) !== m[0]) return { deadline: '', sure: false };
  if (!new RegExp(`(^|\\D)0?${Number(m[3])}(\\D|$)`).test(posting)) return { deadline: '', sure: false };
  // The year must stand next to the day; a year elsewhere in the posting may be the start or the publication.
  const [day, between] = [`0?${Number(m[3])}(?:st|nd|rd|th|er|\\.)?(?:\\s+(?:of|de))?`, '(?:\\D{1,13}|\\D{1,3}\\d{1,2}\\D{1,3})'];
  return { deadline: m[0], sure: new RegExp(`(?<!\\d)${day}${between}${m[1]}(?!\\d)|(?<!\\d)${m[1]}\\s*[-/.,年]?\\s*(?:\\d{1,2}|\\p{L}{3,9}\\.?)\\s*[-/.月]?\\s*0?${Number(m[3])}(?!\\d)`, 'u').test(posting) };
}

/** Checked details for the review card, and reasons to rule the posting out. */
export function readDetails(profile, answer, posting = '', today = localDate()) {
  if (!FOCUSES.includes(profile.focus)) return { details: {}, filters: [] };
  const { deadline: found, sure } = checkedDeadline(answer.deadline, String(posting));
  const deadline = sure || found >= today ? found : ''; // a past date with a guessed year is no deadline
  const filters = deadline && sure && deadline < today ? [`the deadline has passed: ${deadline}`] : [];
  if (!isPhd(profile)) return { details: { deadline, contract: clean(answer.contract, 120), pay: clean(answer.pay, 120) }, filters };
  const status = clean(typeof answer.funding === 'object' ? answer.funding?.status : answer.funding, 20).toLowerCase();
  const funding = { status: ['full', 'partial', 'none'].includes(status) ? status : 'unclear', detail: clean(answer.funding?.detail, 240) };
  if (profile.filters?.fundedOnly && funding.status === 'none') filters.push(`no funding${funding.detail ? `: ${funding.detail}` : ''}`);
  return { details: { deadline, funding, supervisor: clean(answer.supervisor, 160), unmet: cleanList(answer.unmet, 6, 240), documents: cleanList(answer.documents, 10, 120) }, filters };
}

/** How the letter is to be written; the rules on facts are the same for both. */
export function letterStyle(profile) {
  if (!isPhd(profile)) return { what: 'cover letter for a job or internship applicant', open: "Start with a greeting to the hiring team, in that language. Open the first paragraph with the team's work or project, not with the candidate.", length: '3 to 4 short paragraphs and under 300 words' };
  return {
    what: 'motivation letter for an applicant to a PhD position',
    open: 'Greet the supervisor by name if the posting names one, else the selection committee, in that language. Open the first paragraph with the research question or project as the posting describes it, not with the candidate. Then connect the candidate\'s research experience and methods to that project, one concrete fact each. Say why this topic only as far as the target or the facts give a reason. Mention the possible start date if the facts give one. Never say or imply that the candidate has read the group\'s papers, met its members or knows its results.',
    length: '4 short paragraphs and under 380 words',
  };
}
const PAPERS = '(papers?|publications?|articles?|work|research|studies)';
const READ_CLAIM = new RegExp([
  `\\b(I|I've|having)( (?!not\\b|never\\b)\\w+){0,2} read (?![^.,;]{0,25}\\b(posting|advert\\w*|announcement|description|ad|call)\\b)(your|the|his|her|their|several|some|many|all|both|two|a few|recent|papers?|publications?)\\b[^.,;]{0,40}`,
  `\\breading (?![^.,;]{0,25}\\b(posting|advert\\w*|announcement|description|ad|call)\\b)(your|the group's|the|several|some|many|recent)\\b[^.,;]{0,40}`,
].map((s) => `${s}\\b${PAPERS}\\b`).join('|') + `|\\b(j'ai lu|avoir lu|en lisant|la lecture de)\\b(?! votre (annonce|offre))[^.]{0,50}(articles?|publications?|travaux|recherches)\\b|(Publikation|Artikel|Arbeit|Veröffentlichung|Paper)[^.]{0,60}(?<!nicht )\\bgelesen\\b|\\bgelesen\\b[^.]{0,40}\\b(Artikel|Publikation|Arbeit)|拜读|(?<!没|没有|未)(读过|阅读过?了?|读了|看过)[^。，；]{0,10}(论文|文章|研究|工作|著作)|读过(您|贵)`, 'i');
/** A PhD letter must not claim reading the user may not have done. */
export const claimsReading = (profile, body) => (isPhd(profile) ? String(body).replace(/[\u2018\u2019]/g, "'").match(READ_CLAIM)?.[0] || null : null);
