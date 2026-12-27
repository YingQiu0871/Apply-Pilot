// Which AI agent the user pairs with apply-pilot: Claude Code, Codex CLI,
// DeepSeek, DeepSeek Harness, opencode, the Claude API or an OpenAI-compatible API. The choice is stored in APPLY_PILOT_HOME/agent.json. Background work
// goes through src/worker.mjs; this file only knows what is installed and chosen.
import { spawn } from 'node:child_process';
import { accessSync, constants, lstatSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';

export const AGENTS = {
  claude: { label: 'Claude Code', bin: 'claude', site: 'https://claude.com/claude-code', model: true },
  codex: { label: 'Codex CLI', bin: 'codex', site: 'https://github.com/openai/codex', model: true },
  // Background work calls the API; opencode is only the optional terminal session.
  deepseek: { label: 'DeepSeek', bin: 'opencode', keyEnv: 'DEEPSEEK_API_KEY', site: 'https://platform.deepseek.com', model: true },
  dsh: { label: 'DeepSeek Harness', bin: 'dsh', open: 'dsh web', site: 'https://deepseek-harness.github.io/deepseek-harness/' },
  opencode: { label: 'opencode', bin: 'opencode', site: 'https://opencode.ai', model: true },
  anthropic: { label: 'Claude API', keyEnv: 'ANTHROPIC_API_KEY', site: 'https://platform.claude.com', model: true },
  // Any server that speaks the OpenAI chat API: Ollama, LM Studio, OpenRouter, a company gateway.
  compatible: { label: 'OpenAI-compatible API', keyEnv: 'APPLY_PILOT_AI_KEY', keyOptional: true, endpoint: true, model: true, site: 'https://github.com/YingQiu0871/Apply-Pilot/blob/main/docs/harnesses.md' },
};

/** Addresses of services with an OpenAI-style API, offered to choose from. The user can type any other. */
export const SERVICES = [
  ['OpenAI', 'https://api.openai.com/v1'], ['Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai'],
  ['OpenRouter', 'https://openrouter.ai/api/v1'], ['Mistral', 'https://api.mistral.ai/v1'],
  ['Kimi (Moonshot)', 'https://api.moonshot.cn/v1'], ['Qwen (Alibaba Cloud, China)', 'https://dashscope.aliyuncs.com/compatible-mode/v1'],
  ['Qwen (Alibaba Cloud, international)', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1'], ['Volcengine Ark', 'https://ark.cn-beijing.volces.com/api/v3'],
  ['SiliconFlow', 'https://api.siliconflow.cn/v1'], ['Ollama', 'http://localhost:11434/v1'], ['LM Studio', 'http://localhost:1234/v1'],
].map(([name, url]) => ({ name, url }));

/** Folders where installers put these programs without always adding them to PATH. */
export function installDirs(bin, { env = process.env, platform = process.platform, home = homedir() } = {}) {
  if (platform !== 'win32') return [join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', join(home, '.npm-global', 'bin'), join(home, '.bun', 'bin'), join(home, 'Library', 'pnpm'), join(home, '.local', 'share', 'pnpm')];
  const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const roaming = env.APPDATA || join(home, 'AppData', 'Roaming');
  const own = { dsh: [join(local, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin')], codex: [join(local, 'Programs', 'OpenAI', 'Codex', 'bin')] }[bin] || [];
  return [...own, join(home, '.local', 'bin'), join(roaming, 'npm'), join(local, 'pnpm'), join(home, '.bun', 'bin'), join(home, 'scoop', 'shims'), join(local, 'Microsoft', 'WinGet', 'Links')];
}

function runnable(file, platform) {
  try {
    // Store aliases on Windows cannot be followed by stat, only listed.
    if (platform === 'win32') return !lstatSync(file).isDirectory();
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch { return false; }
}

const pathKey = (env) => Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';

/** Full path of a program: PATH first, then the usual install folders. */
export function which(bin, { env = process.env, platform = process.platform, home = homedir() } = {}) {
  const onPath = String(env[pathKey(env)] || '').split(delimiter).map((d) => d.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean);
  // npm also installs an extensionless shell script, which Windows cannot start.
  const names = platform === 'win32' ? [`${bin}.exe`, `${bin}.cmd`, `${bin}.bat`] : [bin];
  for (const dir of [...onPath, ...installDirs(bin, { env, platform, home })]) {
    const hit = names.map((n) => join(dir, n)).find((f) => runnable(f, platform));
    if (hit) return hit;
  }
  return null;
}

/** The environment for a program, with its own folder on PATH: it may have been found outside it. */
export function envFor(file, env = process.env) {
  const key = pathKey(env);
  return { ...env, [key]: [dirname(file), env[key]].filter(Boolean).join(delimiter) };
}

const agentFile = (home) => join(home, 'agent.json');
export function readAgentState(home) {
  try { return JSON.parse(readFileSync(agentFile(home), 'utf8')); } catch { return {}; }
}
export const readAgent = (home) => readAgentState(home).agent || null;
const writeState = (home, state) => {
  mkdirSync(home, { recursive: true });
  writeFileSync(agentFile(home), `${JSON.stringify({ ...state, updated: new Date().toISOString() }, null, 2)}\n`);
};

/** { model, baseUrl } the user set for one agent. */
export const agentOptions = (home, agent) => (home && readAgentState(home).options?.[agent]) || {};

export function detectAgents(home = null) {
  return Object.fromEntries(Object.entries(AGENTS).map(([id, a]) => {
    const path = a.bin ? which(a.bin) : null;
    const key = a.keyEnv ? Boolean(process.env[a.keyEnv]) : null;
    const { model = '', baseUrl = '' } = agentOptions(home, id);
    const ready = a.endpoint ? Boolean(baseUrl && model) : a.keyEnv ? key : Boolean(path);
    return [id, { id, label: a.label, site: a.site, cli: path, apiKey: key, keyOptional: Boolean(a.keyOptional), endpoint: Boolean(a.endpoint), takesModel: Boolean(a.model), model, baseUrl, ready }];
  }));
}

export function saveAgent(home, agent) {
  if (!AGENTS[agent]) throw new Error(`unknown agent "${agent}"`);
  // A passed connection test belongs to one agent; switching needs a new one.
  const old = readAgentState(home);
  writeState(home, { ...old, agent, verified: old.agent === agent ? old.verified : undefined });
  return agent;
}
/** The AI to go on with when the first one cannot answer; an empty value means none. */
export function saveBackup(home, agent) {
  if (agent && !AGENTS[agent]) throw new Error(`unknown agent "${agent}"`);
  writeState(home, { ...readAgentState(home), backup: agent || undefined });
  return agent || null;
}
export function markVerified(home, agent) {
  saveAgent(home, agent);
  writeState(home, { ...readAgentState(home), verified: new Date().toISOString() });
}
/** The connection stopped working, so the setup steps ask for a new test. */
export function clearVerified(home, agent) {
  const state = readAgentState(home);
  if (state.agent === agent && state.verified) writeState(home, { ...state, verified: undefined });
}

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\]|[\w-]+\.local)$/i;

/** Save the model name and, for an OpenAI-compatible API, its address. Empty means the default. */
export function saveAgentOptions(home, agent, { model, baseUrl }) {
  const a = AGENTS[agent];
  if (!a?.model) throw new Error('this agent has no settings');
  const state = readAgentState(home);
  const next = { ...(state.options?.[agent] || {}) };
  if (model !== undefined) {
    const v = String(model).trim();
    // The name becomes a command-line argument: no spaces, quotes or shell signs, and no leading dash.
    if (v && !/^[\w][\w.:/@[\]-]{0,119}$/.test(v)) throw new Error('that does not look like a model name');
    next.model = v || undefined;
  }
  if (baseUrl !== undefined && a.endpoint) {
    const v = String(baseUrl).trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
    if (v) {
      let url;
      try { url = new URL(v); } catch { throw new Error('the address must start with https:// or http://'); }
      if (url.username || url.password || url.search) throw new Error('put the key in the key field, not in the address');
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL_HOST.test(url.hostname))) throw new Error('use https://; http:// is only for a server on this computer or your own network');
    }
    next.baseUrl = v || undefined;
  }
  const changed = JSON.stringify(next) !== JSON.stringify(state.options?.[agent] || {});
  // Another model or address is another connection: test it again.
  writeState(home, { ...state, verified: changed && state.agent === agent ? undefined : state.verified, options: { ...state.options, [agent]: next } });
  return next;
}

/** Open an interactive session with the agent in a new terminal window, inside the data directory. */
export function launchInteractive(agent, { home, start = spawn }) {
  const { bin, open = bin, label } = AGENTS[agent] || {};
  if (!bin) throw new Error(`"${agent}" has no terminal program`);
  const file = which(bin);
  if (!file) throw new Error(`${label} is not installed`);
  const dir = resolve(home);
  // The program is started by name, with its folder on PATH, so its path needs no quoting.
  const env = { ...envFor(file), APPLY_PILOT_HOME: dir };
  if (process.platform === 'win32') {
    start('cmd.exe', ['/d', '/c', 'start', `"apply-pilot - ${label}"`, '/D', `"${dir}"`, 'cmd', '/k', open], { env, detached: true, stdio: 'ignore', windowsVerbatimArguments: true, windowsHide: true }).unref();
    return true;
  }
  const q = (v) => `'${v.replace(/'/g, "'\\''")}'`;
  const line = `cd ${q(dir)} && export APPLY_PILOT_HOME=${q(dir)} PATH=${q(dirname(file))}:"$PATH" && ${open}`;
  if (process.platform === 'darwin') start('osascript', ['-e', `tell application "Terminal" to do script "${line.replace(/[\\"]/g, '\\$&')}"`], { detached: true, stdio: 'ignore' }).unref();
  else start('x-terminal-emulator', ['-e', 'sh', '-c', `${line}; exec sh`], { env, detached: true, stdio: 'ignore' }).unref();
  return true;
}
