// Data directory helpers for `init` and the panel's folder picker: look at a
// folder, create one from a template, and suggest a default location.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { paths } from './config.mjs';
import { ANSWER_KEYS } from './forms.mjs';
import { AI_MODES } from './rules.mjs';
import { Tracker, isPlainTracker, trackerProblem } from './tracker.mjs';

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const expand = (p) => resolve(String(p).trim().replace(/^~(?=$|[\\/])/, homedir()));

/** Documents/Apply-Pilot; the user can type any other folder. */
export function suggestedHome() {
  return join(homedir(), 'Documents', 'Apply-Pilot');
}

/** What is in a folder: does it hold Apply-Pilot data already? */
export function inspectHome(input) {
  const home = expand(input);
  const exists = existsSync(home);
  if (exists && !statSync(home).isDirectory()) return { home, exists, isFile: true, hasProfile: false, hasTracker: false, rows: 0 };
  const p = paths(home);
  const hasProfile = existsSync(p.profile);
  const hasTracker = existsSync(p.tracker);
  return { home, exists, isFile: false, hasProfile, hasTracker, problem: hasTracker ? trackerProblem(readFileSync(p.tracker)) : null, rows: hasTracker ? new Tracker(p.tracker).rows().length : 0 };
}

/**
 * Save what the setup screen collected. Only candidate fields change, and search
 * keywords only become sources when none exist. The old file is kept beside it.
 */
export function updateProfile(home, { summary, facts, languages, keywords = [], cv }) {
  const p = paths(home);
  const raw = existsSync(p.profile) ? JSON.parse(readFileSync(p.profile, 'utf8')) : {};
  if (existsSync(p.profile)) copyFileSync(p.profile, `${p.profile.replace(/\.json$/, '')}.backup-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}.json`);
  raw.candidate = { ...raw.candidate, summary, facts, languages };
  const s = raw.sources || {};
  if (keywords.length && !s.boards?.length && !s.portals?.companies?.length && !s.portals?.searchQueries?.length) {
    // jobRxiv needs no key, searches by keyword and allows feed readers. Other boards need a key,
    // return too much noise, or, like Euraxess, disallow automated reading in robots.txt.
    raw.sources = { ...s, boards: [{ name: 'jobRxiv', provider: 'jobrxiv', academic: true, keywords }] };
  }
  writeFileSync(p.profile, `${JSON.stringify(raw, null, 2)}\n`);
  const cvFile = join(home, 'cv.md');
  const text = cv ? `${cv.trim()}\n` : '';
  if (text.trim() && (!existsSync(cvFile) || readFileSync(cvFile, 'utf8') !== text)) {
    if (existsSync(cvFile)) copyFileSync(cvFile, join(home, `cv.backup-${stamp()}.md`));
    writeFileSync(cvFile, text);
  }
}

const stamp = () => new Date().toISOString().replace(/\D/g, '').slice(0, 14);
// Too much is refused, never cut: a shortened "never claim" list would let a false claim through.
const lines = (v) => {
  const all = (Array.isArray(v) ? v : String(v ?? '').split(/\r?\n/)).map((s) => String(s).trim()).filter(Boolean);
  if (all.length > 1000 || all.some((s) => s.length > 1000)) throw new Error('a list can hold 1000 lines of up to 1000 characters');
  return all;
};

/** Change profile.json through one function; the old file is kept beside it. */
export function editProfile(home, change, { backup = true } = {}) {
  const file = paths(home).profile;
  const raw = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const before = JSON.stringify(raw);
  change(raw);
  if (JSON.stringify(raw) === before) return raw;
  if (backup && existsSync(file)) copyFileSync(file, `${file.replace(/\.json$/, '')}.backup-${stamp()}.json`);
  writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`);
  return raw;
}

/** How much the daily work leaves to the AI: auto, full or off (see rules.mjs). */
export function setAiMode(home, mode) {
  if (!AI_MODES.includes(mode)) throw new Error('choose auto, full or off');
  return editProfile(home, (raw) => { raw.daily = { ...raw.daily, ai: mode }; }, { backup: false });
}

const PREFERENCE = { id: 'preference', label: 'Personal preference', guide: '5 = matches several likes and no dislike; 3 = nothing said about them; 1 = clearly has something the candidate dislikes' };

/**
 * Likes and dislikes. Dislikes lower the score; excluded companies, places and words rule a posting out.
 * The rubric gets one "personal preference" dimension while any like, dislike or preferred place is set.
 */
export function savePreferences(home, body) {
  const weights = Object.fromEntries(Object.entries(body.weights || {}).map(([id, w]) => [id, Number(w)]));
  if (Object.values(weights).some((w) => !Number.isFinite(w) || w < 0 || w > 100)) throw new Error('a weight must be a number from 0 to 100');
  return editProfile(home, (raw) => {
    raw.preferences = { likes: lines(body.likes), dislikes: lines(body.dislikes), locations: lines(body.locations) };
    raw.filters = { ...raw.filters, excludeCompanies: lines(body.excludeCompanies), excludeLocations: lines(body.excludeLocations), excludeKeywords: lines(body.excludeKeywords), ...(typeof body.fundedOnly === 'boolean' ? { fundedOnly: body.fundedOnly } : {}) };
    raw.writing = { ...raw.writing, forbiddenClaims: lines(body.forbiddenClaims) };
    raw.scoring = { ...raw.scoring, dimensions: [...(raw.scoring?.dimensions || [])] };
    const dims = raw.scoring.dimensions;
    const at = dims.findIndex((d) => d.id === PREFERENCE.id);
    const wanted = Object.values(raw.preferences).some((l) => l.length);
    if (wanted && at < 0) dims.push({ ...PREFERENCE, weight: 15 });
    if (!wanted && at >= 0 && dims[at].guide === PREFERENCE.guide) dims.splice(at, 1); // one the user wrote stays
    raw.scoring.dimensions = dims.map((d) => (d.id in weights ? { ...d, weight: weights[d.id] } : d));
    if (raw.scoring.dimensions.length && !raw.scoring.dimensions.some((d) => d.weight > 0)) throw new Error('at least one weight must be above 0');
  });
}

/** Personal details for application forms: given keys change, the others stay. `name` signs letters. */
export function saveDetails(home, { answers = {}, name }) {
  for (const k of Object.keys(answers)) if (!ANSWER_KEYS.includes(k)) throw new Error(`unknown answer "${k}"`);
  return editProfile(home, (raw) => {
    const next = { ...raw.answers };
    for (const [k, v] of Object.entries(answers)) { const s = String(v ?? '').trim().slice(0, 4000); if (s) next[k] = s; else delete next[k]; }
    raw.answers = next;
    if (name !== undefined) { raw.candidate = { ...raw.candidate }; const s = String(name).trim().slice(0, 120); if (s) raw.candidate.name = s; else delete raw.candidate.name; }
  });
}

/** Keep the CV file the user chose in the data folder, and offer it for upload fields in forms. */
export function keepCvFile(home, name, data) {
  const dir = join(home, 'cv');
  mkdirSync(dir, { recursive: true });
  const ext = extname(name).toLowerCase();
  const base = basename(name, extname(name)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 80) || 'cv';
  let file = join(dir, `${base}${ext}`);
  if (existsSync(file) && !readFileSync(file).equals(data)) file = join(dir, `${base}-${stamp()}${ext}`);
  writeFileSync(file, data);
  if (/\.(pdf|docx)$/.test(ext)) editProfile(home, (raw) => {
    const now = raw.answers?.cvFile; // a file chosen by hand somewhere else stays
    if (!now || dirname(now) === dir) raw.answers = { ...raw.answers, cvFile: file };
  });
  return file;
}

/** Track applications in an existing Apply-Pilot / career-ops file, in place. null goes back to data/applications.md. */
export function useTracker(home, input) {
  if (process.env.APPLY_PILOT_TRACKER) throw new Error('APPLY_PILOT_TRACKER is set and decides which tracker is used');
  let file = null;
  if (input) {
    file = expand(input);
    if (!existsSync(file) || !statSync(file).isFile() || !isPlainTracker(file)) throw new Error('only a UTF-8 tracker with exactly the Apply-Pilot columns can be used in place; import other files instead');
    copyFileSync(file, join(home, `tracker.backup-${stamp()}.md`));
  }
  editProfile(home, (raw) => { if (file) raw.tracker = file; else delete raw.tracker; });
  return paths(home).tracker;
}

/** Create the data folder; existing files are kept. Returns what was written. */
export function initHome(input, example = 'generic') {
  const home = expand(input);
  const src = example === 'generic' ? join(PKG, 'config', 'profile.example.json') : join(PKG, 'examples', example, 'profile.json');
  if (!existsSync(src)) throw new Error(`no example "${example}"`);
  mkdirSync(join(home, 'data'), { recursive: true });
  const p = paths(home);
  const wrote = [];
  if (!existsSync(p.profile)) { copyFileSync(src, p.profile); wrote.push(p.profile); }
  if (!existsSync(p.tracker)) { new Tracker(p.tracker).save(); wrote.push(p.tracker); }
  const ignore = join(home, '.gitignore');
  if (!existsSync(ignore)) { writeFileSync(ignore, 'browser/\ncv/\ninbox/\noutput/\n*.xlsx\n.env\n'); wrote.push(ignore); }
  return { home, wrote };
}
