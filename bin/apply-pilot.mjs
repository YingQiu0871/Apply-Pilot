#!/usr/bin/env node
// apply-pilot command line. Run `apply-pilot help` for the command list.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { homeDir, homeSource, loadEnv, loadProfile, paths, saveHome, settingsFile } from '../src/config.mjs';
import { initHome, inspectHome } from '../src/home.mjs';
import { Tracker, findDuplicates, lastActivity } from '../src/tracker.mjs';
import { buildPrompt, evaluateText, finishEvaluation, parseModelJson } from '../src/evaluate.mjs';
import { dueFollowUps } from '../src/followups.mjs';
import { lintText } from '../src/lint.mjs';
import { buildDocx, readParagraphs } from '../src/docx.mjs';
import { triage } from '../src/triage.mjs';

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('='); // only the first one: links contain more
      const k = a.slice(2, eq < 0 ? undefined : eq);
      opt[k] = eq >= 0 ? a.slice(eq + 1) : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true);
    } else pos.push(a);
  }
  return { pos, opt };
}

/** All sources, in a process of its own; the lines go to `log` or straight to the terminal. */
const scanAll = (log) => new Promise((done) => {
  const child = spawn(process.execPath, [join(PKG, 'bin', 'apply-pilot.mjs'), 'scan', 'all', '--pipeline', '--cloud'], { stdio: log ? ['ignore', 'pipe', 'pipe'] : 'inherit', windowsHide: true });
  child.on('error', () => done(1)).on('close', done);
  if (log) for (const s of [child.stdout, child.stderr]) createInterface({ input: s }).on('line', (l) => l && log(l));
});

const HELP = `Apply-Pilot: local tool for job, internship and PhD applications

Data folder: APPLY_PILOT_HOME, else the folder saved with "home PATH" or in the panel, else ./apply-data.
It holds profile.json, data/applications.md, inbox/, output/.

  focus [job|phd]                       what you look for: jobs and internships, or PhD positions
  init [--example NAME] [--focus F]     create the data directory (examples: ${['generic', 'pharma-m2-europe'].join(', ')})
  home [PATH] [--init [EXAMPLE]]        show the data folder, or save PATH as the default (--init creates it)
  doctor                                check setup (node, profile, tracker, optional tools, API keys)
  ui [--port 4321] [--open]             dashboard + control panel (scans, checks, export) in your browser
  shortcut [--dir DIR]                  put a double-click launcher for the panel on your desktop
  import PATH [--write] [--json]        read an existing database (file or folder): applications.md, Markdown tables,
                                        Excel .xlsx, CSV/TSV, JSON, SQLite; preview first, --write appends new rows
  list [--status S] [--q TEXT]          print tracker rows
  add --company C --role R [--url U] [--score N] [--status S] [--notes N] [--force]
  status NUM STATUS [--note TEXT]       change status and append a dated note
  note NUM TEXT                         append a dated note without changing status
  followups [--json]                    applications due a follow-up (rules: profile.followUp)
  eval prompt JD.txt                    print the scoring prompt for your agent to answer
  eval score ANSWER.json [--jd JD.txt]  weighted score from the agent's JSON answer
  eval run JD.txt [--provider deepseek|openai|openrouter|ollama|anthropic] [--model M] [--add]
  agent [claude|codex|deepseek|dsh|opencode|anthropic|compatible] [--model M] [--base-url URL] [--test]
        [--backup NAME|none] [--models] show or choose the AI agent; --test sends one short request. --backup takes
                                        over when the first is signed out or out of quota; --models lists the service's models.
                                        compatible = any OpenAI-style API, e.g. Ollama at http://localhost:11434/v1
  prefill NUM [--next]                  open the application page and fill it from your answers; you submit.
                                        --next fills the page you moved to in the window that is still open
  mail [test]                           mailbox settings (set up in the panel), or one read-only connection test
  login URL | login list | login remove SITE | login clear   sign in to a site in a separate browser profile
  sources [test ID]                     show job sources, or send one small test request
  today [--no-scan] [--only scan,mail,evaluate,followups,letters] [URL...]   scan, check mail, evaluate and draft; with URLs, evaluate those postings only
  daily [--log]                         what the scheduled run does: cloud results, scan, today's work, then the report by email if it is on
  report [show|send] [--counts] [--lang en|zh]   today's report; "send" mails it to the address in the settings
  schedule [HH:MM|off]                  run "daily" every day with the system's own scheduler
  cloud init DIR [--server]             write a search folder for a private GitHub repository, or for your own server
  cloud run DIR                         one search in that folder (this is what GitHub or the server runs)
  cloud from PATH|URL|off               where this computer fetches the results
  cloud pull                            fetch them now
  mcp                                   serve the data folder to an agent over the Model Context Protocol
  review [approve|reject ID]            list the review queue, or decide one item
  jd URL [--out FILE] [--browser] [--json]   fetch a job description (ATS APIs, page text, optional browser)
  keywords REPORT.md [--cv cv.md] [--json]   which "## Keywords extracted" items your CV covers
  lint FILE...                          plain-writing check for letters and emails
  docx list FILE.docx                   show paragraph indices of a template
  docx build TEMPLATE OUT CHANGES.json  fill paragraphs, keep everything else identical
  scan portals [--only NAME] [--pipeline [FILE]]  company career sites: Workday, SuccessFactors, Phenom, Eightfold, SmartRecruiters,
                                        Personio, Greenhouse, Lever, Ashby, Teamtailor, Recruitee, Workable
  scan boards [--pipeline]              job boards, public APIs and academic sources turned on in profile.sources.boards
  scan websearch [--engine E] [--pipeline]  search queries through Brave, Mojeek or your SearXNG
  scan all [--pipeline]                 portals + boards + websearch
  linkedin login | linkedin scan [--jobs|--posts] [--pipeline]
  triage SCAN.json [--json OUT] [--pipeline [FILE]]   new candidates, minus tracked and filtered; optionally append to data/pipeline.md
  merge-additions [DIR] [--dry-run]     merge batch TSV tracker additions (default DIR: batch/tracker-additions)
  export xlsx OUT.xlsx                  tracker to a fresh spreadsheet

Nothing here submits forms or writes to employers. The only email it can send is the daily report,
to the one address you entered. Agents must get your approval first (see AGENTS.md).`;

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { pos, opt } = parseArgs(rest);
  const home = homeDir();
  loadEnv(home);
  const profile = loadProfile(home);
  const p = paths(home, profile);
  const tracker = () => new Tracker(p.tracker);

  switch (cmd) {
    case 'init': {
      const { wrote } = initHome(home, opt.example || 'generic');
      for (const f of wrote) console.log(`wrote ${f}`);
      if (!wrote.length) console.log(`kept existing files in ${home}`);
      if (opt.focus) { const { setFocus } = await import('../src/focus.mjs'); console.log(`focus: ${setFocus(home, opt.focus).focus}`); }
      console.log('Next: edit profile.json, then `apply-pilot ui`.');
      break;
    }
    case 'focus': {
      const { setFocus } = await import('../src/focus.mjs');
      if (!pos[0]) { console.log(profile.focus || 'not chosen: apply-pilot focus job|phd'); break; }
      const r = setFocus(home, pos[0]);
      console.log(`focus: ${r.focus}${r.ownRubric ? ' (your own scoring criteria were kept)' : ''}`);
      break;
    }
    case 'home': {
      if (pos[0]) {
        const info = inspectHome(pos[0]);
        if (info.isFile) throw new Error(`${info.home} is a file, not a folder`);
        if (info.problem) throw new Error(`the tracker in this folder cannot be used as it is: ${info.problem}. Choose a new folder and import the file there`);
        if (!info.hasProfile && !info.hasTracker) {
          if (!opt.init) throw new Error(`${info.home} has no Apply-Pilot data; add --init to create it there`);
          initHome(info.home, typeof opt.init === 'string' ? opt.init : 'generic');
        }
        console.log(`saved ${info.home} in ${saveHome(info.home)}`);
        if (process.env.APPLY_PILOT_HOME) console.log(`note: APPLY_PILOT_HOME is set (${process.env.APPLY_PILOT_HOME}) and still takes precedence`);
        break;
      }
      const info = inspectHome(home);
      const from = { env: 'from APPLY_PILOT_HOME', settings: `from ${settingsFile()}`, default: 'default ./apply-data' }[homeSource()];
      console.log(`${home}  (${from})`);
      console.log(info.hasTracker ? `${info.rows} tracked rows` : 'no tracker yet: run `apply-pilot init` or `apply-pilot home PATH --init`');
      break;
    }
    case 'doctor': {
      const ok = (b, msg) => console.log(`${b ? '✓' : '✗'} ${msg}`);
      ok(Number(process.versions.node.split('.')[0]) >= 20, `node ${process.versions.node} (need >= 20)`);
      ok(existsSync(p.profile), `profile ${p.profile}`);
      ok(existsSync(p.tracker), `tracker ${p.tracker} (${existsSync(p.tracker) ? tracker().rows().length + ' rows' : 'missing'})`);
      ok(profile.scoring.dimensions.length > 0, `${profile.scoring.dimensions.length} scoring dimensions`);
      for (const mod of ['playwright']) {
        let has = true; try { await import(mod); } catch { has = false; }
        ok(has, `${mod} ${has ? 'installed' : 'not installed (optional)'}`);
      }
      const { findBrowser } = await import('../src/browser.mjs');
      const browserFile = findBrowser();
      ok(Boolean(browserFile), browserFile ? `browser for JavaScript pages: ${browserFile}` : 'no Chrome or Edge found: pages that need JavaScript will be listed for you to open');
      const { detectAgents, readAgent } = await import('../src/agents.mjs');
      const chosen = detectAgents(home)[readAgent(home)];
      if (profile.daily.ai === 'off') ok(true, 'AI: switched off, working by rules');
      else ok(Boolean(chosen?.ready), chosen ? `AI agent: ${chosen.label} ${chosen.ready ? `(${chosen.cli || chosen.baseUrl || 'API key set'})` : 'is not installed or not set up'}` : 'no AI agent chosen: apply-pilot agent NAME --test');
      for (const k of ['DEEPSEEK_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY']) if (process.env[k]) ok(true, `${k} set`);
      break;
    }
    case 'ui': {
      const { serve } = await import('../src/ui/server.mjs');
      serve({ home, port: Number(opt.port || process.env.PORT || 4321), open: Boolean(opt.open) });
      break;
    }
    case 'agent': {
      const { clearVerified, agentOptions, detectAgents, markVerified, readAgent, readAgentState, saveAgent, saveAgentOptions, saveBackup } = await import('../src/agents.mjs');
      if (pos[0]) console.log(`selected ${saveAgent(home, pos[0])}`);
      const sel = readAgent(home);
      if (opt.model !== undefined || opt['base-url'] !== undefined) {
        if (!sel) throw new Error('choose an agent first');
        const text = (v) => (v === true ? '' : v); // a bare --model goes back to the default
        saveAgentOptions(home, sel, { model: text(opt.model), baseUrl: text(opt['base-url']) });
      }
      if (opt.backup !== undefined) console.log(`backup: ${saveBackup(home, ['none', 'off', true].includes(opt.backup) ? '' : opt.backup) || 'none'}`);
      if (opt.models) {
        const { listModels } = await import('../src/evaluate.mjs');
        const { baseUrl } = agentOptions(home, 'compatible');
        if (sel !== 'compatible' || !baseUrl) throw new Error('--models needs the compatible agent and its --base-url');
        for (const m of await listModels(baseUrl, process.env.APPLY_PILOT_AI_KEY)) console.log(m);
        break;
      }
      if (opt.test) {
        if (!sel) throw new Error('choose an agent first');
        const { testAgent } = await import('../src/worker.mjs');
        const r = await testAgent(sel, { home });
        if (r.ok) markVerified(home, sel);
        else if (['login', 'missing', 'model'].includes(r.reason)) clearVerified(home, sel);
        console.log(r.ok ? `${sel} answered in ${Math.round(r.ms / 1000)} s` : `${sel} failed (${r.reason}): ${r.detail}`);
        process.exitCode = r.ok ? 0 : 1;
      }
      for (const a of Object.values(detectAgents(home))) {
        console.log(`${a.id === sel ? '●' : '○'} ${a.id.padEnd(10)} ${a.label.padEnd(21)} ${a.ready ? 'ready' : 'not set up'}${a.cli ? `  cli: ${a.cli}` : ''}${a.apiKey === null ? '' : `  api key: ${a.apiKey ? 'set' : a.keyOptional ? 'not set (optional)' : 'missing'}`}${a.baseUrl ? `  address: ${a.baseUrl}` : ''}${a.model ? `  model: ${a.model}` : ''}`);
      }
      break;
    }
    case 'today': {
      const { readAgent } = await import('../src/agents.mjs');
      const { pickUrls, runToday } = await import('../src/daily.mjs');
      const urls = pickUrls(pos.join('\n')); // `today URL...` evaluates those postings only
      const steps = urls.length ? ['evaluate'] : opt.only ? String(opt.only).split(',') : [...(opt['no-scan'] ? [] : ['scan']), 'mail', 'evaluate', 'followups', 'letters'];
      const res = await runToday({ home, profile, agent: readAgent(home), steps, urls, scan: () => scanAll() });
      console.log(`${res.mail} mail(s) sorted${res.mailUnsure ? `, ${res.mailUnsure} for you to read` : ''}, ${res.evaluated} evaluated, ${res.unread} unreadable, ${res.drafted} follow-ups and ${res.letters} letters drafted, ${res.errors.length} problem(s). Review them in the panel or with "apply-pilot review".`);
      process.exitCode = res.stopped ? 1 : 0;
      break;
    }
    case 'daily': {
      const { readAgent } = await import('../src/agents.mjs');
      const { saveAuto } = await import('../src/auto.mjs');
      const { runToday } = await import('../src/daily.mjs');
      const { sendReport } = await import('../src/report.mjs');
      const file = join(home, 'daily.log');
      if (opt.log && existsSync(file) && statSync(file).size > 1e6) writeFileSync(file, '');
      const log = (l) => { if (opt.log) appendFileSync(file, `${l}\n`); else console.log(l); };
      log(`== ${new Date().toISOString()}`);
      let error = null;
      try {
        const res = await runToday({ home, profile, agent: readAgent(home), scan: () => scanAll(log), log });
        error = res.stopped || (res.errors.length ? res.errors[0] : null);
        log(`${res.evaluated} evaluated, ${res.screened} screened by rules, ${res.mail} mails sorted, ${res.drafted} follow-ups, ${res.letters} letters, ${res.errors.length} problem(s)`);
      } catch (e) { error = e.message; log(`! ${e.message}`); }
      // The report goes out even when a step failed.
      const sent = await sendReport({ home, profile: loadProfile(home), auto: true });
      log(sent.ok ? 'report sent' : `report: ${sent.skipped || `${sent.reason}: ${sent.detail}`}`);
      saveAuto(home, 'last', { at: new Date().toISOString(), error: error ? String(error).slice(0, 300) : undefined });
      process.exitCode = error || (!sent.ok && !sent.skipped) ? 1 : 0;
      break;
    }
    case 'report': {
      const { collectReport, renderReport, reportState, sendReport } = await import('../src/report.mjs');
      if (pos[0] === 'send') { const r = await sendReport({ home, profile }); console.log(r.ok ? `sent to ${r.to}` : `not sent (${r.reason}): ${r.detail}`); process.exitCode = r.ok ? 0 : 1; break; }
      const state = reportState(home);
      console.log(renderReport(collectReport({ home, profile }), { lang: opt.lang || state.lang, detail: opt.counts ? 'counts' : state.detail }).text);
      break;
    }
    case 'schedule': {
      const { addSchedule, removeSchedule, scheduleState } = await import('../src/schedule.mjs');
      if (!pos[0]) console.log(scheduleState(home).time ? `every day at ${scheduleState(home).time}` : 'off');
      else if (pos[0] === 'off') { removeSchedule(home); console.log('off'); }
      else console.log(`every day at ${addSchedule(home, pos[0]).time}; the log is ${join(home, 'daily.log')}`);
      break;
    }
    case 'cloud': {
      const c = await import('../src/cloud.mjs');
      if (pos[0] === 'init' && pos[1]) {
        const r = c.initCloud(profile, pos[1], opt.server ? 'server' : 'github');
        console.log(`wrote ${r.folder}\nIt lists your sources and search terms, nothing else about you.`);
        if (r.keys.length) console.log(`Keys to add as ${opt.server ? 'environment variables' : 'repository secrets'}: ${r.keys.join(', ')}`);
        console.log(opt.server ? `Run once a day there: apply-pilot cloud run ${pos[1]}` : 'Push it to a PRIVATE GitHub repository, then run the "search" workflow once by hand.');
      } else if (pos[0] === 'run' && pos[1]) await c.runCloud(pos[1]);
      else if (pos[0] === 'from' && pos[1]) console.log(c.saveCloud(home, pos[1] === 'off' ? '' : pos[1]) ? `results come from ${pos[1]}` : 'off');
      else if (pos[0] === 'pull') { const r = await c.pullCloud({ home, profile }); console.log(`${r.added} new of ${r.total}, ${r.tracked} already tracked, ${r.filtered} filtered${r.failed.length ? `; failed there: ${r.failed.join(', ')}` : ''}`); }
      else if (!pos[0]) console.log(JSON.stringify(c.cloudState(home), null, 2));
      else throw new Error('cloud init DIR | cloud run DIR | cloud from PATH|URL|off | cloud pull');
      break;
    }
    case 'mcp': {
      const { serveMcp } = await import('../src/mcp.mjs');
      serveMcp({ home });
      break;
    }
    case 'review': {
      const { ReviewQueue, applyDecision, reviewFile } = await import('../src/review.mjs');
      const queue = new ReviewQueue(reviewFile(home));
      if (!pos[0] || pos[0] === 'list') {
        const open = queue.pending();
        for (const i of open) console.log(`${i.id}\t${i.type}\t${i.title}`);
        console.log(`${open.length} waiting`);
        break;
      }
      if (!['approve', 'reject'].includes(pos[0]) || !pos[1]) throw new Error('review [list] | review approve ID | review reject ID');
      const item = queue.get(pos[1]);
      if (!item) throw new Error(`no review item ${pos[1]}`);
      if (item.type === 'letter' && pos[0] === 'approve') {
        const { saveLetter } = await import('../src/letters.mjs');
        console.log(JSON.stringify(await saveLetter({ queue, id: pos[1], home, profile, output: p.output, trackerFile: p.tracker })));
        break;
      }
      const action = pos[0] === 'reject' ? 'reject' : item.type === 'followup' ? 'sent' : item.type === 'mail' ? 'log' : 'approve';
      console.log(JSON.stringify(applyDecision({ queue, id: pos[1], action, home, profile, trackerFile: p.tracker })));
      break;
    }
    case 'sources': {
      const { sourceState, testSource } = await import('../src/sources.mjs');
      if (pos[0] === 'test') { console.log(JSON.stringify(await testSource(profile, pos[1]))); break; }
      for (const s of sourceState(profile)) console.log(`${s.on ? '●' : '○'} ${s.label.padEnd(18)} ${s.ready ? 'ready' : `needs ${s.keys.filter((k) => !k.set).map((k) => k.name).join(', ')}`}`);
      break;
    }
    case 'prefill': {
      const { readAgent } = await import('../src/agents.mjs');
      const { prefill } = await import('../src/forms.mjs');
      const { askAgent } = await import('../src/worker.mjs');
      const agent = readAgent(home);
      if (!agent) throw new Error('choose an AI agent first');
      const row = tracker().get(pos[0]);
      if (!row) throw new Error('prefill NUM: the application number from the tracker');
      const r = await prefill({ home, profile, row, next: Boolean(opt.next), ask: (q) => askAgent(agent, q, { home }), log: console.log });
      console.log(JSON.stringify(r, null, 2));
      console.log('The window stays open: check every field, complete the rest, then submit it yourself.');
      break;
    }
    case 'mail': {
      const { mailState, openImap, testMail } = await import('../src/mail.mjs');
      if (pos[0] === 'test') { console.log(JSON.stringify(await testMail(home, openImap))); break; }
      console.log(JSON.stringify(mailState(home), null, 2));
      break;
    }
    case 'login': {
      const { clearLogins, openLogin, readSites, removeSite } = await import('../src/browser.mjs');
      if (!pos[0] || pos[0] === 'list') { for (const s of readSites(home)) console.log(s); break; }
      if (pos[0] === 'remove') { removeSite(home, pos[1]); break; }
      if (pos[0] === 'clear') { clearLogins(home); console.log('all sign-ins deleted'); break; }
      console.log(`signing in to ${openLogin(home, pos[0]).site}: finish in the window, then close it`);
      break;
    }
    case 'shortcut': {
      const { createShortcut } = await import('../src/shortcut.mjs');
      console.log(`created ${createShortcut({ home, cli: join(PKG, 'bin', 'apply-pilot.mjs'), port: Number(opt.port || 4321), dir: opt.dir })}`);
      console.log('Double-click it to start the panel and open it in your browser. Use the panel\'s Quit button to stop it.');
      break;
    }
    case 'list': {
      const q = String(opt.q || '').toLowerCase();
      for (const r of tracker().rows()) {
        if (opt.status && r.status.toLowerCase() !== String(opt.status).toLowerCase()) continue;
        if (q && !`${r.company} ${r.role} ${r.notes}`.toLowerCase().includes(q)) continue;
        console.log(`#${r.num}\t${r.status}\t${lastActivity(r)}\t${r.company} | ${r.role}`.slice(0, 160));
      }
      break;
    }
    case 'add': {
      if (!opt.company || !opt.role) throw new Error('add needs --company and --role');
      const t = tracker();
      const dupes = findDuplicates(t.rows(), { company: opt.company, role: opt.role, url: opt.url });
      if (dupes.length && !opt.force) {
        console.log(`possible duplicate of ${dupes.map((d) => `#${d.num} (${d.status})`).join(', ')}; re-run with --force to add anyway`);
        process.exitCode = 2; break;
      }
      const row = t.add({ company: opt.company, role: opt.role, url: opt.url, score: opt.score, status: opt.status, notes: opt.notes || '' });
      t.save();
      console.log(`added #${row.num} ${row.status} ${row.company} | ${row.role}`);
      break;
    }
    case 'status':
    case 'note': {
      const t = tracker();
      const num = Number(pos[0]);
      const status = cmd === 'note' ? t.get(num)?.status : pos[1];
      const text = cmd === 'note' ? pos.slice(1).join(' ') : opt.note;
      const { before, after, row } = t.setStatus(num, status, text);
      t.save();
      console.log(`#${row.num} ${row.company}: ${before} → ${after}${text ? ` (+ note)` : ''}`);
      break;
    }
    case 'followups': {
      const due = dueFollowUps(tracker().rows(), profile.followUp);
      if (opt.json) { console.log(JSON.stringify(due.map(({ row, f }) => ({ ...f, company: row.company, role: row.role })), null, 2)); break; }
      if (!due.length) { console.log('nothing due'); break; }
      for (const { row, f } of due) console.log(`#${row.num}\t${f.silentDays}d quiet\t${f.channel}\t${row.company} | ${row.role}`.slice(0, 160));
      break;
    }
    case 'eval': {
      const [sub, file] = pos;
      if (sub === 'prompt') { const pr = buildPrompt(profile, readFileSync(file, 'utf8')); console.log(`${pr.system}\n\n${pr.user}`); break; }
      if (sub === 'score') {
        const answer = parseModelJson(readFileSync(file, 'utf8'));
        console.log(JSON.stringify(finishEvaluation(profile, answer, opt.jd ? readFileSync(opt.jd, 'utf8') : ''), null, 2));
        break;
      }
      if (sub === 'run') {
        const jd = readFileSync(file, 'utf8');
        const res = await evaluateText(profile, jd, { provider: opt.provider || 'deepseek', model: opt.model, baseUrl: opt['base-url'] });
        console.log(JSON.stringify(res, null, 2));
        if (opt.add) {
          const t = tracker();
          const status = res.decision === 'Skip' ? 'SKIP' : 'Evaluated';
          const row = t.add({ company: res.company || '?', role: res.role || '?', score: `${res.score100}/100`, status, url: opt.url, notes: `${res.decision}; ${res.summary || ''}` });
          t.save();
          console.log(`added #${row.num}`);
        }
        break;
      }
      throw new Error('eval prompt|score|run');
    }
    case 'lint': {
      let bad = 0;
      for (const f of pos) {
        const { issues, stats } = lintText(readFileSync(f, 'utf8'), profile);
        console.log(`${f}: ${issues.length} issue(s), ${stats.words} words, ${stats.sentences} sentences, mean ${stats.meanWords}`);
        for (const i of issues) console.log(`  - ${i.rule}: ${i.detail}`);
        bad += issues.length;
      }
      process.exitCode = bad ? 1 : 0;
      break;
    }
    case 'docx': {
      const [sub, a, b, c] = pos;
      if (sub === 'list') { (await readParagraphs(a)).forEach((t, i) => console.log(i, t.slice(0, 110))); break; }
      if (sub === 'build') { console.log('template sha256', await buildDocx(a, b, JSON.parse(readFileSync(c, 'utf8')))); break; }
      throw new Error('docx list|build');
    }
    case 'linkedin': {
      const li = await import('../src/scan/linkedin.mjs');
      if (pos[0] === 'login') { await li.login(profile, home); break; }
      if (pos[0] === 'scan') {
        const res = await li.scan(profile, home, { only: opt.jobs ? 'jobs' : opt.posts ? 'posts' : undefined });
        if (res.requiresLogin) { console.log('LOGIN_REQUIRED: run `apply-pilot linkedin login` and sign in yourself'); process.exitCode = 2; break; }
        console.log(`saved ${li.saveScan(res, p.inbox)}`);
        if (opt.pipeline) {
          const { appendPipeline } = await import('../src/additions.mjs');
          const t = triage(res, tracker().rows(), profile);
          console.log(`triage: ${t.fresh.length} new, ${t.tracked.length} already tracked; ${appendPipeline(join(home, 'data', 'pipeline.md'), t.fresh)} appended to data/pipeline.md`);
        }
        break;
      }
      throw new Error('linkedin login|scan');
    }
    case 'scan': {
      const kinds = pos[0] === 'all' ? ['portals', 'boards', 'websearch'] : [pos[0]];
      if (!kinds.every((k) => ['portals', 'boards', 'websearch'].includes(k))) throw new Error('scan portals|boards|websearch|all [--only NAME] [--engine brave|mojeek|searxng] [--pipeline]');
      const portals = await import('../src/scan/portals.mjs');
      const boards = await import('../src/scan/boards.mjs');
      let using = profile;
      if (opt.cloud) {
        // Results from the cloud search first; what it read well is not read again here.
        const { cloudState, pullCloud, withoutCloud } = await import('../src/cloud.mjs');
        const { readAuto } = await import('../src/auto.mjs');
        if (cloudState(home)) {
          console.log('\n== cloud');
          try { const r = await pullCloud({ home, profile }); console.log(`${r.added} new of ${r.total}`); } catch (e) { console.log(`! cloud: ${e.message}`); }
          const cut = withoutCloud(profile, readAuto(home).cloud);
          using = cut.profile;
          if (cut.covered.length) console.log(`already searched there: ${cut.covered.join(', ')}`);
        }
      }
      for (const kind of kinds) {
        console.log(`\n== ${kind}`);
        const res = kind === 'portals' ? await portals.scanPortals(using, { only: opt.only })
          : kind === 'boards' ? await boards.scanBoards(using, { only: opt.only })
          : await boards.scanWebsearch(using, { only: opt.only, engine: opt.engine });
        const file = boards.saveScan(res, p.inbox, kind);
        console.log(`${res.jobs.length} kept, ${Object.entries(res.skipped).map(([k, v]) => `${v} ${k}`).join(', ') || 'none filtered'}, ${res.errors.length} errors`);
        const silent = (res.perCompany || []).filter((c) => !c.error && c.found === 0).map((c) => c.company);
        if (silent.length) console.log(`0 found (check the board is still live): ${silent.join(', ')}`);
        if (res.websearch?.length) console.log(`${res.websearch.length} queries are for "apply-pilot scan websearch" (or your agent)`);
        console.log(`saved ${file}`);
        if (opt.pipeline) {
          const { appendPipeline } = await import('../src/additions.mjs');
          const t = triage(res, tracker().rows(), profile);
          const target = opt.pipeline === true ? join(home, 'data', 'pipeline.md') : resolve(opt.pipeline);
          console.log(`triage: ${t.fresh.length} new, ${t.tracked.length} already tracked, ${t.filtered.length} filtered; ${appendPipeline(target, t.fresh)} appended to ${target}`);
        }
      }
      break;
    }
    case 'import': {
      if (!pos[0]) throw new Error('import PATH [--write] [--json] [--map "company=Firma,role=Titel"]  (a file or a folder)');
      const { previewImport, writeImport } = await import('../src/importer.mjs');
      // --map "company=Firma,role=Titel": the user's own column names, for every table that has them.
      let fixes = {};
      if (opt.map) {
        const wanted = Object.fromEntries(String(opt.map).split(',').map((x) => x.split('=').map((y) => y.trim())));
        for (const t of (await previewImport(pos[0], p.tracker)).tables) {
          const map = Object.fromEntries(Object.entries(wanted).map(([f, h]) => [f, t.headers.indexOf(h)]).filter(([, i]) => i >= 0));
          if (Object.keys(map).length) fixes[t.key] = { map };
        }
        if (!Object.keys(fixes).length) throw new Error(`no table has these columns: ${Object.values(wanted).join(', ')}`);
      }
      const pv = await previewImport(pos[0], p.tracker, { fixes, home: p.home });
      if (opt.json) { console.log(JSON.stringify(pv, null, 2)); if (!opt.write) break; }
      else {
        console.log(`${pv.input}: ${pv.files} file(s) scanned, ${pv.sources.length} table(s) recognised`);
        for (const s of pv.sources) console.log(`  - ${s.file}${s.sheet ? ` › ${s.sheet}` : ''}: ${s.rows} rows  ${JSON.stringify(s.mapping)}`);
        for (const t of pv.tables.filter((x) => !x.recognised)) console.log(`  ? ${t.key}: columns not recognised (${t.headers.filter(Boolean).join(', ')}); name them with --map "company=...,role=..."`);
        for (const e of pv.errors) console.log(`  ! ${e}`);
        console.log(`${pv.fresh.length} new, ${pv.duplicates.length} already in the tracker or repeated`);
        for (const r of pv.fresh.slice(0, 12)) console.log(`  + ${r.status.padEnd(9)} ${r.company} | ${r.role}`.slice(0, 150));
        if (pv.fresh.length > 12) console.log(`  … ${pv.fresh.length - 12} more`);
      }
      if (opt.write) {
        if (!existsSync(p.tracker)) tracker().save();
        const nums = writeImport(pv, p.tracker, { home: p.home });
        console.log(`imported ${nums.length} row(s)${nums.length ? ` as #${nums[0]}–#${nums.at(-1)}` : ''} into ${p.tracker}`);
      } else console.log('Preview only. Add --write to append the new rows to the tracker.');
      break;
    }
    case 'jd': {
      const { fetchJd } = await import('../src/jd.mjs');
      const { loginProfile, readSites } = await import('../src/browser.mjs');
      const r = await fetchJd(pos[0], { browser: Boolean(opt.browser), session: { profile: loginProfile(home), sites: readSites(home) } });
      if (opt.out) { writeFileSync(opt.out, `${r.url}\n\n${r.text}\n`); console.log(`${r.source}: ${r.text.length} chars → ${opt.out}`); }
      else console.log(opt.json ? JSON.stringify(r, null, 2) : r.text);
      break;
    }
    case 'keywords': {
      const { extractKeywords, coverage, coverageMarkdown, htmlToText } = await import('../src/keywords.mjs');
      const cvFile = opt.cv || join(home, 'cv.md');
      const cv = readFileSync(cvFile, 'utf8');
      const cov = coverage(extractKeywords(readFileSync(pos[0], 'utf8')), /\.html?$/i.test(cvFile) ? htmlToText(cv) : cv);
      console.log(opt.json ? JSON.stringify(cov, null, 2) : coverageMarkdown(cov, opt.cv ? cvFile : 'cv.md (base CV, before per-role tailoring)'));
      break;
    }
    case 'merge-additions': {
      // Tab-separated tracker additions (header row: # Date Company Role Score Status PDF Report Notes ... url),
      // the batch format career-ops evaluations produce. Existing postings get a re-evaluation note instead.
      const { mergeAdditions } = await import('../src/additions.mjs');
      const res = mergeAdditions(tracker(), pos[0] || join(home, 'batch', 'tracker-additions'), { dryRun: Boolean(opt['dry-run']) });
      console.log(`${res.added.length} added, ${res.updated.length} updated, ${res.files} file(s)${opt['dry-run'] ? ' (dry run)' : ''}`);
      break;
    }
    case 'triage': {
      const res = triage(JSON.parse(readFileSync(pos[0], 'utf8')), tracker().rows(), profile);
      console.log(`${res.fresh.length} new, ${res.tracked.length} already tracked, ${res.filtered.length} filtered out`);
      for (const c of res.fresh) console.log(`- [${c.kind}] ${c.role} | ${c.company} ${c.url || c.people?.[0] || ''}`.slice(0, 200));
      if (opt.json) writeFileSync(opt.json, JSON.stringify(res, null, 2));
      if (opt.pipeline) {
        const { appendPipeline } = await import('../src/additions.mjs');
        const file = opt.pipeline === true ? join(home, 'data', 'pipeline.md') : resolve(opt.pipeline);
        console.log(`${appendPipeline(file, res.fresh)} appended to ${file}`);
      }
      break;
    }
    case 'export': {
      const { exportXlsx } = await import('../src/excel.mjs');
      console.log(`wrote ${await exportXlsx(tracker().rows(), resolve(pos[1] || 'applications.xlsx'))}`);
      break;
    }
    case undefined:
    case 'help':
    case '--help':
      console.log(HELP);
      break;
    default:
      throw new Error(`unknown command "${cmd}" (try: apply-pilot help)`);
  }
}

main().catch((e) => { console.error(`error: ${e.message}`); process.exitCode = 1; });
