// Runs the paired AI as a worker: one prompt in, one answer out. The worker gets
// no tools. It starts in an empty temporary folder, Claude Code runs with its
// tools switched off, Codex with its shell, plugins and MCP servers off and in its
// read-only sandbox, DeepSeek Harness with every
// tool plugin disabled, opencode with every tool off and denied, and the rest are
// plain API calls. Apply-Pilot itself does all reading, fetching and writing, so text in
// a job posting cannot make the worker change a file or send anything.
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { AGENTS, agentOptions, envFor, which } from './agents.mjs';
import { callModel, parseModelJson } from './evaluate.mjs';

const TIMEOUT = 180000;
// Windows limits one command line to 32767 characters.
const DSH_MAX_PROMPT = 28000;

const FAILURES = [
  ['model', /model[^\n]{0,80}(?:not found|not exist|not supported|not available)|(?:unknown|invalid|unsupported) model|model_not_found/i],
  ['login', /not logged in|please run \/login|\blogin\b|unauthori[sz]ed|authentication|invalid[ _-]?(api[ _-]?)?key|incorrect api key|\b401\b/i],
  ['quota', /quota|rate[ _-]?limit|usage limit|insufficient|balance|billing|\b402\b|\b429\b/i],
  ['network', /enotfound|econn|etimedout|eai_again|fetch failed|network|getaddrinfo/i],
];

/** Sort a failure message into model, login, quota, network or other. */
export function classifyFailure(text) {
  return FAILURES.find(([, re]) => re.test(text))?.[0] || 'other';
}

function failure(reason, detail) {
  return Object.assign(new Error(String(detail).trim().slice(0, 400)), { reason });
}

// The read-only sandbox does not cover MCP servers or stop reading: without these a
// posting could talk Codex into reading a file. Older versions ignore unknown names.
const CODEX_OFF = ['shell_tool', 'unified_exec', 'plugins', 'apps', 'computer_use', 'browser_use', 'browser_use_external', 'in_app_browser', 'image_generation', 'view_image', 'goals', 'hooks', 'memories', 'multi_agent', 'tool_suggest', 'skill_mcp_dependency_install', 'code_mode_host']
  .flatMap((f) => ['-c', `features.${f}=false`]).concat('-c', 'web_search=disabled');

/** One switch per MCP server in the user's Codex settings, from `codex mcp list --json`. */
export function codexMcpOff(listed) {
  let names;
  try { names = JSON.parse(listed).map((m) => m.name); } catch { throw failure('other', 'could not read the MCP servers of Codex, so it was not started; update Codex and try again'); }
  return names.flatMap((n) => {
    if (!/^[\w-]+$/.test(n)) throw failure('other', `cannot switch off the Codex MCP server "${n}"; rename it with letters, digits and dashes`);
    return ['-c', `mcp_servers.${n}.enabled=false`];
  });
}

/** Fixed command lines. The prompt goes through stdin; only dsh, which cannot read it there, is different (see dshArgs). */
export function workerCommand(agent, outFile, model = '', mcpOff = []) {
  if (agent === 'claude') return ['-p', '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--setting-sources', 'user', '--output-format', 'text', ...(model ? ['--model', model] : [])];
  if (agent === 'codex') return ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', '--ephemeral', ...CODEX_OFF, ...mcpOff, ...(model ? ['-m', model] : []), '-o', outFile, '-'];
  // The title keeps opencode from asking a second model to name the session.
  if (agent === 'opencode') return ['run', '--pure', '--title', 'apply-pilot', ...(model ? ['-m', model] : [])];
  throw new Error(`${agent} does not run as a command-line worker`);
}

/** Laid over the user's own opencode settings for one run: no tool is offered to the model, and none may run. */
export const OPENCODE_OFF = { permission: 'deny', tools: { '*': false }, share: 'disabled', autoupdate: false };

/**
 * Patch for one dsh run: every tool plugin in its composed profile is disabled,
 * also ones added by a later dsh version. Sessions go to the temporary folder.
 */
export function dshPatch(config, sessions) {
  // The native registry holds no tool itself, and dsh does not start without it.
  const tools = [...new Set([...config.matchAll(/^- id: (tool-[\w-]+|mcp-resources)\s*$/gm)].map((m) => m[1]))].filter((id) => id !== 'tool-registry-native');
  if (!tools.length) throw failure('other', 'could not read the tool list of dsh');
  const lines = tools.map((id) => `- id: ${id}\n  disabled: true`);
  return `${lines.join('\n')}\n- id: session-title-llm\n  disabled: true\n- id: session-projection-cache\n  disabled: true\n- id: session-persistence-jsonl\n  config:\n    root: '${sessions.replace(/'/g, "''")}'\n`;
}

/** dsh 0.1.5 takes the task only as an argument, so it is one argument and no shell is involved. */
export function dshArgs(patchFile, text) {
  if (text.length > DSH_MAX_PROMPT) throw failure('other', `the request is too long for dsh (${text.length} characters)`);
  return ['--profile', 'headless', '--patch', patchFile, text];
}

// Node cannot look inside an app.asar archive from outside Electron, so the archive itself is checked.
const scriptExists = (file) => existsSync(file) || existsSync(file.replace(/(\.asar)[\\/].*$/i, '$1'));

/**
 * How to start dsh without cmd.exe: its Windows launcher names a program and a script.
 * Three layouts are known: NODE_BIN / DSH_BIN variables, the desktop app running
 * itself as Node, and npm's own launcher.
 */
export function dshStart(bin) {
  if (!/\.cmd$/i.test(bin)) return { file: bin, pre: [], env: {} };
  const shim = readFileSync(bin, 'utf8');
  const get = (name) => shim.match(new RegExp(`set "${name}=([^"]+)"`))?.[1];
  const [bundled, script, home] = [get('NODE_BIN'), get('DSH_BIN'), get('DSH_HOME')];
  if (script && existsSync(script)) {
    // The launcher falls back to the Node on PATH, and the bundled one may not exist.
    const node = bundled && existsSync(bundled) ? bundled : which('node');
    if (node) return { file: node, pre: [script], env: home ? { DSH_HOME: home } : {} };
  }
  const full = (p) => resolve(p.replace(/%~dp0|%dp0%/gi, () => `${dirname(bin)}${sep}`));
  for (const [, program, flags, js] of shim.matchAll(/("[^"\r\n]+"|\bnode)[ \t]+((?:--[\w-]+[ \t]+)*)"([^"\r\n]+\.[cm]?js)"[ \t]+%\*/g)) {
    const own = program.startsWith('"') && !/%_prog%/i.test(program) ? full(program.slice(1, -1)) : which('node');
    if (!own || !existsSync(own) || !scriptExists(full(js))) continue;
    return { file: own, pre: [...flags.trim().split(/\s+/).filter(Boolean), full(js)], env: get('ELECTRON_RUN_AS_NODE') ? { ELECTRON_RUN_AS_NODE: '1' } : {} };
  }
  throw failure('missing', 'cannot start dsh directly; open DeepSeek Harness once, then try again');
}

const dshConfigs = new Map();
function dshConfig({ file, pre }, cwd, env) {
  const key = [file, ...pre].join(' ');
  if (!dshConfigs.has(key)) {
    dshConfigs.set(key, new Promise((resolve, reject) => {
      execFile(file, [...pre, '--profile', 'headless', '--dump-config'], { cwd, env, windowsHide: true, timeout: 60000, maxBuffer: 1 << 24 }, (e, out, err) => {
        if (e) { dshConfigs.delete(key); reject(failure(classifyFailure(err || e.message), err || e.message)); } else resolve(out);
      });
    }));
  }
  return dshConfigs.get(key);
}

function kill(child) {
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else child.kill('SIGTERM');
}

async function prepareDsh(bin, dir, text) {
  const start = dshStart(bin);
  const env = { ...envFor(bin), ...start.env, DSH_PERMISSION_MODE: 'read-only', DSH_TELEMETRY_DISABLED: '1' };
  const patchFile = join(dir, 'no-tools.yml');
  writeFileSync(patchFile, dshPatch(await dshConfig(start, dir, env), join(dir, 'sessions')));
  return { file: start.file, args: [...start.pre, ...dshArgs(patchFile, text)], env, input: '' };
}

// Windows starts .cmd launchers only through a shell. The arguments are fixed strings.
function startCli(file, args, opts) {
  const quoted = (v) => (v === '' ? '""' : /\s/.test(v) ? `"${v}"` : v);
  return /\.(cmd|bat)$/i.test(file) ? spawn(quoted(file), args.map(quoted), { ...opts, shell: true, windowsHide: true }) : spawn(file, args, { ...opts, windowsHide: true });
}

// Read on every run: a server added since the last one must be off too.
const listCodexMcp = (bin, cwd) => new Promise((resolve) => {
  const child = startCli(bin, ['mcp', 'list', '--json', '-c', 'features.plugins=false'], { cwd, env: envFor(bin), stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  const timer = setTimeout(() => kill(child), 30000);
  child.stdout.setEncoding('utf8').on('data', (c) => { out += c; });
  child.on('error', () => { clearTimeout(timer); resolve(''); });
  child.on('close', (code) => { clearTimeout(timer); resolve(code === 0 ? out : ''); });
});

async function runCli(agent, text, timeoutMs, model) {
  const bin = which(AGENTS[agent].bin);
  if (!bin) throw failure('missing', `${AGENTS[agent].label} is not installed`);
  const dir = mkdtempSync(join(tmpdir(), 'apply-pilot-worker-'));
  const outFile = join(dir, 'answer.txt');
  let run;
  try {
    run = agent === 'dsh' ? await prepareDsh(bin, dir, text) : { file: bin, args: workerCommand(agent, outFile, model, agent === 'codex' ? codexMcpOff(await listCodexMcp(bin, dir)) : []), env: { ...envFor(bin), ...(agent === 'opencode' ? { OPENCODE_CONFIG_CONTENT: JSON.stringify(OPENCODE_OFF) } : {}) }, input: text };
  } catch (e) { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); throw e; }
  const { file, args, env, input } = run;
  const child = startCli(file, args, { cwd: dir, env });
  // Whole characters only: an accent or a Chinese character can be split over two chunks.
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  return new Promise((resolve, reject) => {
    let out = '', err = '', late = false, over = false;
    const done = (fn, v) => { if (over) return; over = true; clearTimeout(timer); try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still in use; the system clears its temporary folder */ } fn(v); };
    const tooLate = () => done(reject, failure('timeout', `no answer after ${Math.round(timeoutMs / 1000)} s`));
    // A process that survives the kill must not hold up the rest of the run.
    const timer = setTimeout(() => { late = true; kill(child); setTimeout(tooLate, 5000).unref(); }, timeoutMs);
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.stdin.on('error', () => {});
    child.on('error', (e) => done(reject, failure('missing', e.message)));
    child.on('close', (code) => {
      if (late) return tooLate();
      // dsh streams its reasoning to stderr, so the error is at the end. A Node
      // module error names the module near the start and a stack after it.
      if (code !== 0) {
        const raw = err.trim() || out.trim() || `exit code ${code}`;
        const cause = raw.match(/^.*Cannot find .*$/m)?.[0].trim();
        const detail = `${cause ? `${cause}\n` : ''}${raw.slice(cause ? -200 : -400)}`;
        // Seen when an installer started the app: its protection blocks the junctions dsh depends on.
        if (agent === 'dsh' && /Cannot find package/.test(raw)) return done(reject, failure('restart', detail));
        return done(reject, failure(classifyFailure(detail), detail));
      }
      let answer = out;
      if (agent === 'codex') { try { answer = readFileSync(outFile, 'utf8'); } catch { /* fall back to stdout */ } }
      done(resolve, answer);
    });
    child.stdin.end(input);
  });
}

/** Send one prompt ({ system, user }) to the chosen agent and return its text answer. `home` holds its model and address. */
export async function askAgent(agent, prompt, { timeoutMs = TIMEOUT, home = null } = {}) {
  if (!AGENTS[agent]) throw failure('missing', `unknown agent "${agent}"`);
  const { model, baseUrl } = agentOptions(home, agent);
  if (AGENTS[agent].keyEnv) {
    try {
      return await callModel({ provider: agent, prompt, model, baseUrl, timeoutMs });
    } catch (e) { throw failure(e.reason || (/^set [A-Z_]+ to use/.test(e.message) ? 'login' : classifyFailure(e.message)), e.message); }
  }
  return runCli(agent, `${prompt.system}\n\n${prompt.user}`, timeoutMs, model);
}

/**
 * Ask for JSON and check it. A bad answer is sent back once with the reason.
 * `validate` returns the value to keep or throws. Connection problems are not retried.
 */
export async function askJson(ask, prompt, validate) {
  let extra = '', last = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const reply = await ask({ ...prompt, user: prompt.user + extra });
    try {
      return validate(parseModelJson(reply));
    } catch (e) {
      last = e;
      // A CLI can print "Not logged in" with exit code 0; that is not a bad answer to retry.
      const reason = classifyFailure(reply);
      if (reply.length < 300 && !reply.includes('{') && reason !== 'other') throw failure(reason, reply);
      extra = `\n\nYour previous answer was rejected: ${e.message}. Answer again with corrected JSON only.`;
    }
  }
  throw failure('invalid', `the answer failed its check: ${last.message}`);
}

/** One short request. Returns { ok, ms } or { ok: false, reason, detail }. */
export async function testAgent(agent, { home = null, ask = (p) => askAgent(agent, p, { timeoutMs: 120000, home }) } = {}) {
  const t0 = Date.now();
  try {
    await askJson(ask, { system: 'You answer with JSON only.', user: 'Reply with exactly this JSON and nothing else: {"ok":true}' }, (v) => {
      if (v.ok !== true) throw new Error('expected {"ok":true}');
      return v;
    });
    return { ok: true, ms: Date.now() - t0 };
  } catch (e) { return { ok: false, reason: e.reason || 'other', detail: e.message }; }
}
