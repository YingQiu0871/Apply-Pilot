import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { agentOptions, clearVerified, detectAgents, envFor, installDirs, launchInteractive, markVerified, readAgentState, saveAgent, saveAgentOptions, which } from '../src/agents.mjs';
import { callModel } from '../src/evaluate.mjs';
import { initHome } from '../src/home.mjs';
import { htmlToText } from '../src/keywords.mjs';
import { lintText } from '../src/lint.mjs';
import { fetchRecent } from '../src/mail.mjs';
import { ReviewQueue } from '../src/review.mjs';
import { setupState } from '../src/daily.mjs';
import { findDuplicates, normalizeUrl } from '../src/tracker.mjs';
import { serve } from '../src/ui/server.mjs';
import { askAgent, classifyFailure, codexMcpOff, dshStart, testAgent, workerCommand } from '../src/worker.mjs';

const WIN = process.platform === 'win32';
const temp = () => mkdtempSync(join(tmpdir(), 'ap-agents-'));
const program = (dir, name, body = '') => {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, WIN ? `${name}.cmd` : name);
  writeFileSync(file, body);
  chmodSync(file, 0o755);
  return file;
};

async function fakeApi(replies) {
  const seen = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
      const [status, reply, headers = {}] = replies[Math.min(seen.length, replies.length) - 1];
      if (status) res.writeHead(status, headers).end(typeof reply === 'string' ? reply : JSON.stringify(reply));
    });
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  return { seen, base: `http://127.0.0.1:${server.address().port}/v1`, close: () => { server.closeAllConnections(); server.close(); } };
}
const says = (content) => ({ choices: [{ message: { content } }] });

test('an agent installed outside PATH is found, and PATH still comes first', () => {
  const home = temp();
  const env = WIN ? { Path: join(home, 'none'), APPDATA: join(home, 'roaming'), LOCALAPPDATA: join(home, 'local') } : { PATH: join(home, 'none') };
  assert.equal(which('ap-fake', { env, home }), null);
  const outside = program(join(home, '.local', 'bin'), 'ap-fake');
  assert.equal(which('ap-fake', { env, home }), outside);
  const first = program(join(home, 'first'), 'ap-fake');
  assert.equal(which('ap-fake', { env: { ...env, [WIN ? 'Path' : 'PATH']: join(home, 'first') }, home }), first);
  const child = envFor(outside, env);
  assert.equal(child[WIN ? 'Path' : 'PATH'], [join(home, '.local', 'bin'), join(home, 'none')].join(delimiter));
  assert.equal(Object.keys(child).length, Object.keys(env).length, 'no second PATH variable');
  if (WIN) assert.ok(installDirs('claude', { env, home }).includes(join(home, 'roaming', 'npm')));
});

test('both newer dsh launchers are understood', { skip: !WIN }, () => {
  const root = temp();
  const bin = join(root, 'resources', 'runtime', 'cli', 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(root, 'DeepSeek Harness.exe'), '');
  writeFileSync(join(root, 'resources', 'app.asar'), '');
  const app = join(bin, 'dsh.cmd');
  writeFileSync(app, '@echo off\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"%~dp0..\\..\\..\\..\\DeepSeek Harness.exe" --expose-internals "%~dp0..\\..\\..\\app.asar\\dsh\\lib\\cli.js" %*\r\n');
  assert.deepEqual(dshStart(app), { file: join(root, 'DeepSeek Harness.exe'), pre: ['--expose-internals', join(root, 'resources', 'app.asar', 'dsh', 'lib', 'cli.js')], env: { ELECTRON_RUN_AS_NODE: '1' } });
  const npm = join(root, 'npm', '.bin');
  mkdirSync(join(root, 'npm', 'dsh'), { recursive: true }); mkdirSync(npm);
  writeFileSync(join(root, 'npm', 'dsh', 'bin.js'), '');
  writeFileSync(join(npm, 'dsh.cmd'), '@IF EXIST "%~dp0\\node.exe" (\r\n  "%~dp0\\node.exe"  "%~dp0\\..\\dsh\\bin.js" %*\r\n) ELSE (\r\n  node  "%~dp0\\..\\dsh\\bin.js" %*\r\n)\r\n');
  assert.deepEqual(dshStart(join(npm, 'dsh.cmd')), { file: which('node'), pre: [join(root, 'npm', 'dsh', 'bin.js')], env: {} });
});

test('agent settings are kept per agent, checked, and ask for a new test', () => {
  const home = temp();
  saveAgent(home, 'claude'); markVerified(home, 'claude');
  saveAgentOptions(home, 'claude', { model: 'sonnet' });
  assert.equal(readAgentState(home).verified, undefined, 'another model is another connection');
  markVerified(home, 'claude');
  saveAgentOptions(home, 'claude', { model: 'sonnet' });
  assert.ok(readAgentState(home).verified, 'saving the same value keeps the test');
  saveAgent(home, 'codex'); saveAgent(home, 'claude');
  assert.equal(agentOptions(home, 'claude').model, 'sonnet');
  for (const model of ['a b', '--tools', 'x"y', 'x&calc', '%PATH%']) assert.throws(() => saveAgentOptions(home, 'claude', { model }), /model name/);
  assert.throws(() => saveAgentOptions(home, 'compatible', { baseUrl: 'http://api.example.com/v1' }), /https/);
  assert.throws(() => saveAgentOptions(home, 'compatible', { baseUrl: 'https://u:p@api.example.com' }), /key field/);
  assert.equal(detectAgents(home).compatible.ready, false);
  assert.equal(saveAgentOptions(home, 'compatible', { baseUrl: 'http://localhost:11434/v1/chat/completions', model: 'qwen2.5:14b' }).baseUrl, 'http://localhost:11434/v1');
  assert.equal(detectAgents(home).compatible.ready, true, 'no key needed');
  assert.deepEqual(workerCommand('claude', 'x', 'sonnet').slice(-2), ['--model', 'sonnet']);
  const codex = workerCommand('codex', 'out', 'm1');
  assert.equal(codex[codex.indexOf('-m') + 1], 'm1');
  assert.equal(codex.at(-1), '-');
  markVerified(home, 'claude'); clearVerified(home, 'codex');
  assert.ok(readAgentState(home).verified, 'another agent does not matter');
  clearVerified(home, 'claude');
  assert.equal(readAgentState(home).verified, undefined);
});

test('codex runs without shell, plugins or MCP servers, or not at all', () => {
  const off = codexMcpOff('[{"name":"node_repl"},{"name":"my-files"}]');
  assert.deepEqual(off, ['-c', 'mcp_servers.node_repl.enabled=false', '-c', 'mcp_servers.my-files.enabled=false']);
  const args = workerCommand('codex', 'out', '', off);
  for (const v of ['features.shell_tool=false', 'features.unified_exec=false', 'features.plugins=false', ...off.filter((x) => x !== '-c')]) assert.equal(args[args.indexOf(v) - 1], '-c', v);
  assert.throws(() => codexMcpOff(''), /not started/);
  assert.throws(() => codexMcpOff('[{"name":"a b"}]'), /rename/);
});

test('an agent that was tested but is gone is not ready', () => {
  const profile = { candidate: { summary: 's', facts: ['f'] }, sources: { boards: [{}] } };
  assert.equal(setupState(profile, { agent: 'dsh', verified: 'x', available: true }).ready, true);
  assert.equal(setupState(profile, { agent: 'dsh', verified: 'x', available: false }).agent, false);
});

test('an OpenAI-compatible API is called with its own address and model, without a key', async () => {
  const api = await fakeApi([[200, says('{"ok":true}')]]);
  const home = temp();
  saveAgentOptions(home, 'compatible', { baseUrl: api.base, model: 'local-model' });
  try {
    assert.equal((await testAgent('compatible', { home })).ok, true);
    assert.equal(api.seen[0].url, '/v1/chat/completions');
    assert.equal(api.seen[0].auth, undefined);
    assert.equal(api.seen[0].body.model, 'local-model');
    assert.ok(!('temperature' in api.seen[0].body));
  } finally { api.close(); }
});

test('a busy API is tried once more; a refusal, an empty answer and silence are reported', async () => {
  const call = (api, extra = {}) => callModel({ provider: 'compatible', baseUrl: api.base, model: 'm', prompt: { system: 's', user: 'u' }, retryMs: 1, ...extra });
  const run = async (replies, check) => { const api = await fakeApi(replies); try { await check(api); } finally { api.close(); } };
  await run([[503, 'busy'], [200, says('hi')]], async (api) => { assert.equal(await call(api), 'hi'); assert.equal(api.seen.length, 2); });
  await run([[429, 'slow down']], async (api) => { await assert.rejects(call(api), /429/); assert.equal(api.seen.length, 2); });
  await run([[401, 'bad key']], async (api) => { await assert.rejects(call(api), /401/); assert.equal(api.seen.length, 1); });
  await run([[200, says('')]], (api) => assert.rejects(call(api), /empty answer/));
  await run([[200, '<html>']], (api) => assert.rejects(call(api), /check the address/));
  await run([[0]], async (api) => {
    const home = temp();
    saveAgentOptions(home, 'compatible', { baseUrl: api.base, model: 'm' });
    await assert.rejects(askAgent('compatible', { system: '', user: '' }, { home, timeoutMs: 100 }), (e) => e.reason === 'timeout');
  });
  assert.equal(classifyFailure('deepseek 400: {"message":"Model Not Exist"}'), 'model');
  assert.equal(classifyFailure('compatible 404: model "x" not found, try pulling it first'), 'model');
});

test('the terminal starts the program in the data folder, with no command after a loose &&', () => {
  const dir = temp();
  program(dir, 'codex');
  const key = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH');
  const old = process.env[key];
  process.env[key] = `${dir}${delimiter}${old}`;
  const calls = [];
  try { launchInteractive('codex', { home: dir, start: (...a) => { calls.push(a); return { unref() {} }; } }); } finally { process.env[key] = old; }
  const [, args, opts] = calls[0];
  if (WIN) {
    assert.ok(!args.join(' ').includes('&&'));
    assert.equal(args.at(-1), 'codex');
    assert.equal(opts.env.APPLY_PILOT_HOME, dir);
  }
  assert.throws(() => launchInteractive('compatible', { home: dir }), /no terminal/);
});

test('a decision made while a run is going is kept when the run saves', () => {
  const file = join(temp(), 'data', 'review.json');
  const run = new ReviewQueue(file);
  const [a, b, c] = ['a', 'b', 'c'].map((key) => run.add({ type: 'evaluation', key, title: key, payload: {} }));
  run.save();
  const panel = new ReviewQueue(file);
  panel.get(a.id).status = 'approved';
  panel.items.splice(panel.items.findIndex((i) => i.id === c.id), 1);
  panel.save();
  run.drop('b');
  run.add({ type: 'evaluation', key: 'd', title: 'd', payload: {} });
  run.save();
  const now = new ReviewQueue(file);
  assert.deepEqual(now.items.map((i) => [i.key, i.status]), [['a', 'approved'], ['d', 'pending']]);
  assert.equal(now.get(b.id), null);
});

test('mail over the limit waits for the next batch instead of being passed over', async () => {
  const client = { mailbox: { uidValidity: 1n }, getMailboxLock: async () => ({ release() {} }), search: async () => [5, 1, 4, 2, 3], fetchOne: async (uid) => ({ source: uid }) };
  const first = await fetchRecent(client, { since: new Date(), limit: 2 });
  assert.deepEqual([first.messages.map((m) => m.uid), first.last.uid, first.waiting], [[1, 2], 2, 3]);
  const next = await fetchRecent(client, { since: new Date(), after: first.last, limit: 10 });
  assert.deepEqual([next.messages.map((m) => m.uid), next.waiting], [[3, 4, 5], 0]);
});

test('postings told apart only by a number in the query are different postings', () => {
  const same = (a, b) => normalizeUrl(a) === normalizeUrl(b);
  assert.ok(!same('https://x.example/careers?gh_jid=1', 'https://x.example/careers?gh_jid=2'));
  assert.ok(!same('https://www.findaphd.com/phds/project/?p203551', 'https://www.findaphd.com/phds/project/?p203531'));
  assert.ok(same('https://x.example/job/1?utm_source=a&ref=b', 'https://x.example/job/1'));
  assert.ok(same('https://x.example/j?utm_source=a&jobId=7', 'https://x.example/j?jobId=7'));
  assert.equal(findDuplicates([{ company: 'A', role: 'Chemist', url: 'https://x.example/?id=1' }], { company: 'B', role: 'Nurse', url: 'https://x.example/?id=2' }).length, 0);
});

test('accents written as entities are read', () => {
  assert.equal(htmlToText('<p>exp&eacute;rience &#233;t&#xe9; &Eacute;cole &unknown; &#99999999;</p>'), 'expérience été École &unknown; &#99999999;');
});

test('lint knows technical terms, curly apostrophes and Chinese claims', () => {
  const rules = (text) => lintText(text, { writing: { bannedPhrases: ['dynamic'], forbiddenClaims: ['electron microscopy', '冷冻电镜'] } }).issues.map((i) => i.rule);
  assert.deepEqual(rules('I measured size by dynamic light scattering and studied pharmacodynamics.'), []);
  assert.deepEqual(rules('I am a dynamic student.'), ['stock-phrase']);
  assert.deepEqual(rules('I haven’t used electron microscopy.'), []);
  assert.deepEqual(rules('I used electron microscopy.'), ['forbidden-claim']);
  assert.deepEqual(rules('我做过冷冻电镜。'), ['forbidden-claim']);
  assert.deepEqual(rules('我没有做过冷冻电镜。'), []);
});

test('the panel answers only to its own name and saves agent settings', async () => {
  const home = join(temp(), 'data-folder');
  initHome(home);
  const panel = await new Promise((resolve) => { const server = serve({ home, port: 0, onListen: (p) => resolve({ ...p, server }) }); });
  const base = `http://127.0.0.1:${panel.port}`;
  try {
    const status = await new Promise((done) => { request({ port: panel.port, host: '127.0.0.1', path: '/api/data', headers: { host: 'evil.example' } }, (r) => { r.resume(); done(r.statusCode); }).end(); });
    assert.equal(status, 403);
    const token = (await (await fetch(base)).text()).match(/[0-9a-f]{32}/)[0];
    const post = async (path, body) => (await fetch(base + path, { method: 'POST', headers: { 'x-token': token }, body: JSON.stringify(body) })).json();
    assert.equal((await post('/api/agent/options', { agent: 'compatible', baseUrl: 'http://localhost:1/v1', model: 'm' })).ok, true);
    assert.match((await post('/api/agent/options', { agent: 'claude', model: 'a b' })).error, /model name/);
    const data = await (await fetch(`${base}/api/data`)).json();
    assert.deepEqual([data.agents.compatible.ready, data.agents.compatible.model], [true, 'm']);
    await post('/api/agent/select', { agent: 'deepseek' });
    if (!process.env.DEEPSEEK_API_KEY) assert.match((await post('/api/run', { task: 'evaluate' })).error, /not installed or not set up/);
  } finally { panel.server.closeAllConnections(); panel.server.close(); }
  assert.ok(!readFileSync(join(home, 'agent.json'), 'utf8').includes('API_KEY'));
  rmSync(home, { recursive: true, force: true });
});
