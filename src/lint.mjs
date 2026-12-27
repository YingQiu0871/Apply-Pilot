// Plain-writing checks for cover letters and emails. Recruiters and lab heads
// read many letters; stock phrases and invented claims cost more than they add.
// The checks are deliberately simple and explainable.

export const STOCK_PHRASES = [
  'passionate', 'dynamic', 'leverage', 'spearhead', 'cutting-edge', 'cutting edge', 'synergy', 'delve',
  'tapestry', 'testament to', 'i am writing to express', 'thrilled', 'excited to apply', 'unique opportunity',
  'perfect fit', 'ideal candidate', 'hit the ground running', 'fast-paced', 'results-driven', 'go-getter',
  'this experience taught me', 'taught me the importance', 'i firmly believe', 'in today\'s',
  'deeply passionate', 'strong passion', 'navigate the complexities', 'ever-evolving', 'pivotal role',
];

// Technical uses of a word that is a stock phrase elsewhere.
const TECHNICAL = { dynamic: "(?!s\\b|ally\\b| (?:light scattering|vapou?r sorption|mechanical|viscosity|range|simulation|contrast|headspace))" };
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Word edges are checked only next to Latin letters: Chinese writes no spaces.
const LATIN = /[\p{Script=Latin}\p{N}]/u;

const sentences = (text) => text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).filter((s) => /[a-z]/i.test(s));

export function lintText(raw, profile = { writing: {} }) {
  const text = String(raw).replace(/[\u2018\u2019]/g, "'");
  const w = profile.writing || {};
  const lower = text.toLowerCase();
  const issues = [];
  for (const p of new Set([...STOCK_PHRASES, ...(w.bannedPhrases || [])].map((x) => x.toLowerCase()))) {
    // From the start of a word: "thermodynamic" is not "dynamic".
    if (new RegExp(`(?<![\\p{Script=Latin}\\p{N}])${escape(p)}${TECHNICAL[p] || ''}`, 'u').test(lower)) issues.push({ rule: 'stock-phrase', detail: p });
  }
  for (const claim of w.forbiddenClaims || []) {
    // A forbidden claim may still appear in an honest negation ("I have not used X").
    const re = new RegExp(`[^.。!！?？;；\\n]*${LATIN.test(claim[0]) ? '(?<![\\p{Script=Latin}\\p{N}_])' : ''}${escape(claim)}${LATIN.test(claim.at(-1)) ? '(?![\\p{Script=Latin}\\p{N}_])' : ''}[^.。!！?？;；\\n]*`, 'giu');
    for (const m of text.matchAll(re)) {
      if (!/\b(not(?! (?:only|just|merely|simply))|never|no(?! (?:doubt|problem|question))|haven't|hasn't|wasn't|didn't|don't|cannot|can't|lack|without(?! (?:hesitation|doubt|problem|difficulty|any (?:doubt|problem)))|yet to|would learn|new to me|pas|jamais|nicht|keine?)\b|没(?!问题)|未(?![来必])|不曾|不会|不懂|无[^，,]{0,12}经验/i.test(m[0])) {
        issues.push({ rule: 'forbidden-claim', detail: `${claim}: "${m[0].trim().slice(0, 120)}"` });
      }
    }
  }
  const semis = (text.match(/;/g) || []).length;
  if (semis > (w.maxSemicolons ?? 0)) issues.push({ rule: 'semicolons', detail: `${semis} semicolon(s)` });
  const dashes = (text.match(/—/g) || []).length;
  if (dashes > 1) issues.push({ rule: 'em-dashes', detail: `${dashes} em dashes` });
  for (const s of sentences(text)) {
    const commas = (s.match(/,/g) || []).length;
    if (commas >= 4 && / and /.test(s)) issues.push({ rule: 'long-list', detail: s.slice(0, 120) });
    if (s.split(' ').length > 40) issues.push({ rule: 'long-sentence', detail: s.slice(0, 120) });
  }
  const lens = sentences(text).map((s) => s.split(' ').length);
  const mean = lens.reduce((a, b) => a + b, 0) / (lens.length || 1);
  return { issues, stats: { sentences: lens.length, meanWords: Math.round(mean * 10) / 10, words: text.split(/\s+/).filter(Boolean).length } };
}
