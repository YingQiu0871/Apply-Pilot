// Contact details in a CV: find them for the user's own form answers, and take them out
// before the text goes to an AI service.

const PHONES = [
  // +33 6 …, 0151/…, or a mainland China mobile number.
  /(?<![\p{L}\d./-])(?:\(?\+\d{1,3}\)?|(?<!\d )0(?![.,])(?=[\d\s.()/-]{8}))(?:[\s.()/-]{0,3}\d){7,13}(?!\d)/gu,
  /(?<![\p{L}\d./-])(?<!\d )(?:[2-9]\d{9}|\d{5} \d{5})(?![ ]?\d)/gu, // 5551234567, 98765 43210
  /(?<!\d)1[3-9]\d(?:[\s-]?\d{4}){2}(?!\d)/g,
  // (555) 123-4567
  /(?<![\d.])(?:\(\d{3}\)\s?|\d{3}[-. ])\d{3}[-. ]\d{4}(?!\d)/g,
];
const PHONE_LABEL = /((?<![\p{L}])(?:telephone|t[ée]l[ée]phone|telefon(?:nummer)?|phone|tel|t[ée]l|m[óo]vil|celular|cellulare|tel[ée]fono|mobile|mobil|cell ?phone|cell(?=[ \t]*[:：])|handy|portable|fax|whatsapp|手机号?码?|电话号?码?|联系电话|联系方式|電話番号?)(?:[ \t]*(?:no|number|nr))?\.?[ \t]*[:：]?[ \t\n]*)(\(?\+?\(?\d[\d \t()./-]{5,}\d)/giu;
/** "09.2024 - 06.2025" or "01/09/2024": digits like a phone number, but a period of work. */
const isRange = (s) => /^(?:\d{1,2}[\s./]+){0,2}(?:19|20)\d\d\s*[-–—]\s*(?:\d{1,2}[\s./]+){0,2}(?:19|20)?\d\d$/.test(s.trim());
const labelledPhone = (keep, v) => /[:：]/.test(keep) || !(isRange(v) || isPeriod(v));
const isPeriod = (s) => /^\(?\d{1,2}[\s./-]+(?:\d{1,2}[\s./-]+)?(?:19|20)\d\d(?!\d)/.test(s.trim()) || /^(?:19|20)\d\d[\s./-]+(?:(?:19|20)\d\d|\d{1,2})(?!\d)/.test(s.trim());

const EMAIL = /[\p{L}\d._%+-]{1,64}@[\p{L}\d-]{1,63}(?:\.[\p{L}\d-]{1,63})+/gu;
const LINK = /(?:https?:\/\/|www\.)[^\s<>()，。；]+|\b(?:[a-z]{2,3}\.)?(?:linkedin\.com|github\.com|orcid\.org|researchgate\.net)\/[^\s<>()，。；]+/giu;

const BIRTH = 'dates? (?:and place )?of birth|birth|birth ?dates?|birthday|place of birth|born(?: on| in)?|d\\.?o\\.?b\\.?|date (?:et lieu )?de naissance|lieu de naissance|n[ée](?:e|\\(e\\))?(?: le)?|geburtsdatum|geburtsort|geboren(?: am| in)?|fecha de nacimiento|data di nascita|出生日期|出生年月日?|出生地|生年月日|生日|出生';
const ADDRESS = '(?:home|postal|current|permanent|mailing|contact|street|present) address|address|adresse|anschrift|wohnort|domicile|direcci[óo]n|indirizzo|住址|地址|通讯地址|家庭住址|现居地?|现住址|居住地|居住地址';
const OTHER = 'nie|nif|dni|wechat|skype|telegram|whatsapp|line id|qq|微信号?|nationality|nationalit[ée]|citizenship|staatsangeh[öo]rigkeit|nacionalidad|passport|passeport|reisepass(?:nummer)?|identity card|id card|id (?:no|number|nr)\\.?|国籍|身份证号?码?|护照号?码?';
const START = '(?:^|[|·•;\\t]|(?<=  ))[ \\t*\\-–]*';
const TAIL = '(?:[ \\t]*(?:no|number|nr)\\.?)?[ \\t]*';
const PLACE = '(?:[ \\t]*[/-][^:：\\n\\t|]{0,20})?[ \\t]*'; // Geburtsdatum/-ort
const THEN = '(?:[:：][ \\t\\n]*|\\t[ \\t\\n]*|\\n[ \\t]*\\t[ \\t]*)';
const VALUE = '[^|·•;\\t\\n]*[^|·•;\\s]';
const LABELLED = [
  // "Label: value", also with the value in the next cell or line, as in a Word table.
  new RegExp(`(${START}(?:${BIRTH})${PLACE}${THEN})${VALUE}`, 'gimu'),
  new RegExp(`(${START}(?:${OTHER})${TAIL}${THEN})${VALUE}`, 'gimu'),
  // An address may go on with a postcode line.
  new RegExp(`(${START}(?:${ADDRESS})[ \\t]*${THEN})${VALUE}(?:\\n[ \\t]*(?!(?:19|20)\\d\\d(?!\\d))(?:[A-Z]{1,2}-)?\\d{4,6}[ \\t]+\\p{L}[^|·•;\\t\\n]*)?`, 'gimu'),
  // "Geboren am 01.02.1999", "Date of birth – 12/03/1999", "出生日期 1999年3月"
  new RegExp(`(${START}(?:${BIRTH})[ \\t]*[–—-]?[ \\t]*)(?=\\d)${VALUE}`, 'gimu'),
  // "geb. 01.02.1999", "* 01.02.1999", but not a bullet with a period of work
  /((?:^|[\s(,|])(?:geb\.?:?|\*)[ \t]*)\d{1,2}[./]\d{1,2}[./](?:19|20)\d\d(?!\d|\s*[-–—]|[ \t]+\p{L})/gimu,
  // Chinese CVs put several on one line: "性别：男 出生日期：1999.03 国籍：…"
  // An ID number of mainland China, with or without a label.
  /()(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:[0-2]\d|3[01])\d{3}[\dXx](?!\d)/g,
  // Inside a line: "French, born 12/03/1999", "Date of birth March 12, 1999"
  /(\b(?:born(?: on)?|birth|n[ée]e? le|geboren(?: am)?)[ \t]*[:：]?[ \t]*)(?:\d{1,2}[./ -]\d{1,2}[./ -](?:19|20)\d\d|\d{1,2}\.? \p{L}{3,10}\.? (?:19|20)\d\d|\p{L}{3,10}\.? \d{1,2},? (?:19|20)\d\d|(?:19|20)\d\d-\d\d-\d\d)/giu,
  // "Email: … Phone: … Address: 1 Sample Street" on one line; "ID: AB123456"
  /((?<=[ \t])(?:address|adresse|anschrift)[ \t]*[:：][ \t]*)(?![ \t]*\[)[^|·•;\t\n]+/giu,
  /(\bID[ \t]*[:：][ \t]*)(?=[A-Z]*\d)[A-Z\d-]{5,}/gu,
  // "Address" alone on a line, with the street below it
  /((?:^|\n)[ \t]*(?:address|adresse|anschrift|住址|地址)[ \t]*\n[ \t]*)(?=[^\n]*\d)(?!(?:19|20)\d\d\b)[^\n]+/giu,
  /((?<![\u4e00-\u9fff])(?:微信号?|QQ号?|现住址|居住地址?|出生日期|出生年月日?|出生地|生日|住址|地址|通讯地址|家庭住址|联系地址|现居地?|国籍|籍贯|身份证号?码?|护照号?码?)[ \t]*[:：][ \t\n]*)(?![ \t]*\[)(?:(?![ \t]+[\u4e00-\u9fff]{2,6}[ \t]*[:：])[^|·•;；\t\n])+/gu,
];

// Long runs of blanks say nothing and would make the patterns below very slow.
const tidy = (s) => String(s).replace(/\r\n?/g, '\n').replace(/[^\S\n]{12,}/g, (m) => m.slice(0, 12)).replace(/(?:[ \t]*\n){6,}/g, '\n\n\n');

/**
 * Take contact details out of a CV before it goes to an AI service: email addresses, links,
 * phone numbers, and values labelled as address, birth date, nationality or ID number.
 * A name, or an address without a label, cannot be recognised reliably and stays.
 */
export function redactContacts(cv) {
  let removed = 0;
  const put = (tag) => { removed += 1; return tag; };
  let text = tidy(cv).replace(EMAIL, () => put('[email removed]')).replace(LINK, () => put('[link removed]'));
  for (const re of LABELLED) text = text.replace(re, (m, keep) => (/removed\]$/.test(m) ? m : `${keep}${put('[removed]')}`));
  text = text.replace(PHONE_LABEL, (m, keep, v) => (labelledPhone(keep, v) ? `${keep}${put('[phone removed]')}` : m));
  for (const re of PHONES) text = text.replace(re, (m) => (isPeriod(m) ? m : put('[phone removed]')));
  return { text, removed };
}

/** Contact details as written in the CV, for the user to check. A name is only a guess from the first line. */
export function findDetails(cv) {
  const text = tidy(cv);
  const out = {};
  const put = (k, v) => { const s = String(v || '').trim().replace(/[),.;，。]+$/, ''); if (s) out[k] = s; };
  put('email', text.match(EMAIL)?.[0]);
  const labelled = [...text.matchAll(PHONE_LABEL)].filter((m) => labelledPhone(m[1], m[2])).map((m) => m[2]);
  put('phone', [...labelled, ...PHONES.flatMap((re) => text.match(re) || []).filter((p) => !isPeriod(p))][0]);
  put('linkedin', text.match(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^\s|<>()，。；]+/iu)?.[0]);
  put('website', text.match(/https?:\/\/(?![^\s/]*(?:linkedin|doi)\.)[^\s|<>()，。；]+/i)?.[0]);
  const label = (re) => text.match(new RegExp(`(?:^|[|·•;\\t\\n])[ \\t]*(?:${re})[ \\t]*(?:[:：][ \\t\\n]*|\\n?[ \\t]*\\t[ \\t]*)([^|·•;\\t\\n]+)`, 'iu'))?.[1];
  put('nationality', label('nationality|nationalit[ée]|staatsangeh[öo]rigkeit|国籍'));
  put('dateOfBirth', label('date of birth|birth ?date|date de naissance|geburtsdatum|geboren am|出生日期|出生年月|生日'));
  put('address', label('home address|postal address|address|adresse|anschrift|住址|地址|通讯地址'));
  const first = text.split('\n').map((l) => l.trim()).find(Boolean) || '';
  const heading = /^(curriculum|cv|r[ée]sum[ée]|lebenslauf|个人简历|简历)/i;
  if (/^[\p{Lu}][\p{L}'’-]+(?: [\p{Lu}][\p{L}'’.-]*){1,3}$/u.test(first) && !heading.test(first)) {
    const parts = first.split(' ');
    const upper = parts.filter((p) => p.length > 1 && p === p.toUpperCase());
    // "Jean DUPONT": the part in capitals is the family name.
    const last = upper.length === 1 ? upper[0] : parts.at(-1);
    out.lastName = last; out.firstName = parts.filter((p) => p !== last).join(' ');
  } else if (/^[\u4e00-\u9fff]{2,4}$/.test(first) && !heading.test(first)) out.fullName = first;
  return out;
}
