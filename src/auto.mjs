// Settings and state of the work that runs without the panel: the daily report,
// the daily run, and results from a cloud scan. Kept in APPLY_PILOT_HOME/auto.json.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const file = (home) => join(home, 'auto.json');

export function readAuto(home) {
  try { return JSON.parse(readFileSync(file(home), 'utf8')); } catch { return {}; }
}

/** Change one part ("report", "schedule", "cloud", "last"); null removes it. */
export function saveAuto(home, part, change) {
  const all = readAuto(home);
  const next = { ...all, [part]: change === null ? undefined : { ...all[part], ...change } };
  mkdirSync(home, { recursive: true });
  const tmp = `${file(home)}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
  renameSync(tmp, file(home));
  return next[part] || null;
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const LONGEST = 6 * 3600000; // a process number can be given out again after a restart

/**
 * One run at a time in a data folder: the scheduled run and the panel would
 * otherwise evaluate the same postings twice. Returns a function that ends it.
 */
export function startRun(home) {
  const lock = join(home, 'data', 'run.lock');
  mkdirSync(join(home, 'data'), { recursive: true });
  for (let attempt = 0; ; attempt += 1) {
    try { writeFileSync(lock, String(process.pid), { flag: 'wx' }); break; } catch (e) {
      if (e.code !== 'EEXIST' || attempt) throw e.code === 'EEXIST' ? new Error('another run is in progress') : e;
      let pid = 0, age = 0;
      try { pid = Number(readFileSync(lock, 'utf8')); age = Date.now() - statSync(lock).mtimeMs; } catch { /* just ended */ }
      if (pid && alive(pid) && age < LONGEST) throw new Error('another run is in progress');
      rmSync(lock, { force: true });
    }
  }
  return () => { if (existsSync(lock) && readFileSync(lock, 'utf8') === String(process.pid)) rmSync(lock, { force: true }); };
}
