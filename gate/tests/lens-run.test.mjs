// The lens launcher (PACT-344 S2): its pure parts by table, and whole runs
// in-process against a stub Codex on PATH, a throwaway git repository, a
// throwaway home and an input folder under the OS temp folder. Nothing here
// reads ~ or runs the real Codex. C1: each refusal, with a fake token and
// control characters in what it was given, prints neither. C2: the argument
// array, the stdin prompt, the programs it never takes from the working
// folder, and the run folder gone after a success, a refusal and a timeout.
// C8, the launcher's half: S2a's check with its readers stubbed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import * as lens from '../../pact/tools/lens-run.mjs';
import { AGENT_NAMES as INSTALL_AGENTS } from '../install-core.mjs';
import { findProgram } from '../../pact/tools/program.mjs';
import { depsRequire } from '../../pact/deps-load.mjs';
import { childEnv } from './gate-run.mjs';
import { REPO } from './text.mjs';
import { longTmp, tempDir } from './tree.mjs';
import { until } from './wait.mjs';

const WIN = process.platform === 'win32';
const FAKE = 'lens-fake-token-7f3a9c41';
const CTRL = '\u001b[31m\u0007\u202e';
// Windows takes no control character in a file name, so a name carries the direction character alone there.
const NAME_ODD = WIN ? '\u202e' : CTRL;
// The same characters as TOML escapes, so a TOML string parses to them.
const TOML_CTRL = '\\u001b[31m\\u0007\\u202e';
// A raw control, bidi or line-separator character in printed output; the line breaks between lines are the launcher's own.
const RAW = /[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069\u2028\u2029]/;
const GIT = findProgram('git', { env: process.env });

const AGENT_TOML = name => `name = "${name}"\ndescription = "d"\nmodel = "gpt-test-1"\nmodel_reasoning_effort = "low"\ndeveloper_instructions = '''\nYou are ${name}. Read only.\n'''\n\n[features]\napps = false\n`;
const CONFIG_TOML = `${WIN ? '[windows]\nsandbox = "unelevated"\n\n' : ''}web_search = "cached"\n\n[shell_environment_policy]\ninherit = "core"\nexclude = ["*TOKEN*"]\n\n[shell_environment_policy.set]\nLENS_A = "1"\n"B C" = "x y"\n`;

const STUB = `import { writeFileSync } from 'node:fs';
const mode = process.env.LENS_STUB_MODE ?? 'ok';
const args = process.argv.slice(2);
if (args[0] === '--version') {
  process.stdout.write(mode === 'old' ? 'codex-cli 0.172.9\\n' : 'codex-cli 0.173.0\\n');
  process.exit(0);
}
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => { input += c; });
process.stdin.on('end', () => {
  writeFileSync(process.env.LENS_STUB_LOG, JSON.stringify({ args, input, cwd: process.cwd(), pid: process.pid }));
  const ev = o => process.stdout.write(JSON.stringify(o) + '\\n');
  ev({ type: 'thread.started', thread_id: 't' });
  if (mode === 'hang') { setInterval(() => {}, 1000); return; }
  if (mode === 'fail') {
    process.stderr.write('auth failed for ${FAKE}\\n');
    ev({ type: 'error', message: 'stream error \\u001b[31m one' });
    ev({ type: 'turn.failed', error: { message: 'two' } });
    ev({ type: 'error', message: 'three' });
    ev({ type: 'error', message: 'four' });
    process.exit(3);
  }
  if (mode === 'silent') { ev({ type: 'turn.completed' }); return; }
  ev({ type: 'item.completed', item: { id: 'i0', type: 'agent_message', text: 'first message' } });
  ev({ type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'rg x', aggregated_output: '${FAKE}' } });
  ev({ type: 'item.completed', item: { id: 'i2', type: 'agent_message', text: 'REPORT line 1\\nline 2' } });
  ev({ type: 'turn.completed' });
});
`;

/** A git environment with no system or user config. */
function gitBase(t) {
  const cfg = join(tempDir(t, 'pact-lens-cfg-'), 'gitconfig');
  writeFileSync(cfg, '');
  const env = { ...childEnv(), GIT_CONFIG_GLOBAL: cfg, GIT_CONFIG_NOSYSTEM: '1' };
  for (const k of Object.keys(env)) if (/^(GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR)|PATH)$/i.test(k)) delete env[k];
  return env;
}

/**
 * A home with rendered agents and a config, a git repository, an input folder
 * with one brief, and a stub codex on PATH before git's own folder.
 */
function fixture(t, { config = CONFIG_TOML, agents = { scout: AGENT_TOML('scout'), 'adversarial-lens': AGENT_TOML('adversarial-lens') } } = {}) {
  const home = tempDir(t, 'pact-lens-home-');
  mkdirSync(join(home, '.codex', 'agents'), { recursive: true });
  for (const [name, text] of Object.entries(agents)) writeFileSync(join(home, '.codex', 'agents', `${name}.toml`), text);
  if (config !== null) writeFileSync(join(home, '.codex', 'config.toml'), config);
  const repo = tempDir(t, 'pact-lens-repo-');
  const base = gitBase(t);
  const init = spawnSync(GIT, ['init', '-q', repo], { env: base, encoding: 'utf8' });
  assert.equal(init.status, 0, init.stderr);
  const input = tempDir(t, 'pact-lens-in-');
  writeFileSync(join(input, 'brief.md'), 'the brief\n');
  const stubs = tempDir(t, 'pact-lens-stubs-');
  const stub = join(stubs, 'stub.mjs');
  writeFileSync(stub, STUB);
  writeFileSync(join(stubs, 'codex'), `#!/bin/sh\nexec '${process.execPath}' '${stub}' "$@"\n`, { mode: 0o755 });
  writeFileSync(join(stubs, 'codex.cmd'), `@"${process.execPath}" "${stub}" %*\r\n`);
  const log = join(stubs, 'log.json');
  const dirs = [stubs, dirname(GIT), ...(WIN ? [join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')] : [])];
  const env = { ...base, PATH: dirs.join(delimiter), HOME: home, USERPROFILE: home, LENS_STUB_LOG: log, LENS_STUB_MODE: 'ok' };
  const run = (argv, { mode = 'ok', io = {}, envMore = {} } = {}) =>
    lens.lensRun(argv, { env: { ...env, LENS_STUB_MODE: mode, ...envMore }, home, cwd: repo, tmp: longTmp(), readSysctl: () => '0', readProfiles: () => null, hasRouteFile: () => false, ...io });
  const logged = () => (existsSync(log) ? JSON.parse(readFileSync(log, 'utf8')) : null);
  const runs = () => (existsSync(join(home, '.pact', 'lens-runs')) ? readdirSync(join(home, '.pact', 'lens-runs')) : []);
  return { home, repo, input, stubs, env, run, logged, runs, dirs };
}

/** The checks every refusal earns: its rule, a NEXT line after it that says to report the pass as unable to run, and nothing secret or raw printed. */
function assertRefused(r, rule, code = 2) {
  const text = r.lines.join('\n');
  assert.equal(r.code, code, text);
  assert.match(r.lines[0], new RegExp(`^REFUSED ${rule.replace('/', '\\/')} `), text);
  const next = r.lines.find(l => l.startsWith('NEXT: '));
  assert.equal(next, lens.NEXT_FOR[rule], text);
  assert.ok(!text.includes(FAKE), `the fake token is printed: ${text}`);
  assert.doesNotMatch(text, RAW, 'a raw control character is printed');
  assert.match(r.lines.at(-1), code === 2 ? /^RESULT: refused 1$/ : /^RESULT: unavailable$/);
}

// ------------------------------------------------------------ the copies the launcher keeps

test('the launcher keeps the install\'s agent list, and WEB_AGENTS is exactly the agents whose tools name WebSearch or WebFetch', () => {
  assert.deepEqual([...lens.AGENT_NAMES], [...INSTALL_AGENTS]);
  assert.ok(Object.isFrozen(lens.AGENT_NAMES) && Object.isFrozen(lens.WEB_AGENTS));
  const dir = join(REPO, 'pact', 'agents');
  const web = readdirSync(dir).filter(f => f.endsWith('.md')).filter(f => {
    const tools = /^tools:\s*(.*)$/m.exec(readFileSync(join(dir, f), 'utf8'))?.[1] ?? '';
    return /\b(?:WebSearch|WebFetch)\b/.test(tools);
  }).map(f => f.slice(0, -3)).sort();
  assert.deepEqual([...lens.WEB_AGENTS].sort(), web);
  assert.ok(web.includes('adversarial-lens'));
});

test('every NEXT line says to report the pass as unable to run, and never to use a Codex subagent', () => {
  for (const [rule, line] of Object.entries(lens.NEXT_FOR)) {
    assert.match(line, /^NEXT: \S/, rule);
    assert.ok(line.includes('report this lens pass as unable to run') && line.includes('never run the lens as a Codex subagent'), rule);
  }
  assert.match(lens.NEXT_FOR['host/userns'], /sudo apt-get install bubblewrap apparmor-profiles.*sudo cp \/usr\/share\/apparmor\/extra-profiles\/bwrap-userns-restrict \/etc\/apparmor\.d\/.*sudo apparmor_parser -r \/etc\/apparmor\.d\/bwrap-userns-restrict/);
  assert.doesNotMatch(lens.NEXT_FOR['host/userns'], /=0|sysctl -w|sysctl kernel/);
});

// ------------------------------------------------------------ pure parts (C1, C2)

test('C1: the arguments and the environment: an extra argument, too few, NODE_OPTIONS set, an unknown agent', () => {
  assert.deepEqual(lens.checkStart(['scout', 'x', `${FAKE}${CTRL}`], {}), { rule: 'usage/args', where: 'argument 3' });
  assert.deepEqual(lens.checkStart(['scout'], {}), { rule: 'usage/args', where: 'arguments' });
  assert.deepEqual(lens.checkStart(['scout', 'x'], { node_options: `--require ${FAKE}` }), { rule: 'env/node-options', where: 'NODE_OPTIONS' });
  assert.deepEqual(lens.checkStart([`${FAKE}${CTRL}`, 'x'], {}), { rule: 'agent/unknown', where: 'argument 1' });
  assert.deepEqual(lens.checkStart(['../scout', 'x'], {}), { rule: 'agent/unknown', where: 'argument 1' });
  assert.equal(lens.checkStart(['scout', 'x'], { PATH: '/bin' }), null);
});

test('C1: the agent file: a parse failure names the line and never the parser message; a model or effort outside its pattern refuses', () => {
  const bad = lens.readAgent(`name = "scout"\nmodel = ${FAKE} ${CTRL}\n`, '~/.codex/agents/scout.toml');
  assert.deepEqual(bad, { refusal: { rule: 'agent/malformed', where: '~/.codex/agents/scout.toml line 2' } });
  const ok = lens.readAgent(AGENT_TOML('scout'), 'f');
  assert.deepEqual(ok, { instructions: 'You are scout. Read only.\n', model: 'gpt-test-1', effort: 'low' });
  assert.deepEqual(lens.readAgent(`model = "${FAKE}${TOML_CTRL}"\ndeveloper_instructions = "x"\n`, 'f'), { refusal: { rule: 'agent/model', where: 'model' } });
  assert.deepEqual(lens.readAgent(`model = "m"\nmodel_reasoning_effort = "high; rm"\ndeveloper_instructions = "x"\n`, 'f'), { refusal: { rule: 'agent/model', where: 'model_reasoning_effort' } });
  assert.deepEqual(lens.readAgent(`model = "${'m'.repeat(65)}"\ndeveloper_instructions = "x"\n`, 'f'), { refusal: { rule: 'agent/model', where: 'model' } });
  assert.deepEqual(lens.readAgent('model = "m"\n', 'f'), { refusal: { rule: 'agent/malformed', where: 'f developer_instructions' } });
  assert.deepEqual(lens.readAgent('developer_instructions = "x"\n', 'f'), { instructions: 'x', model: null, effort: null });
});

test('C1, C2: the owner\'s config: what is carried, and each value that refuses', () => {
  const at = (text, agent = 'scout', platform = 'linux') => lens.readConfig(text, { agent, platform });
  assert.deepEqual(at(`a = 1\nb = = "${FAKE}"\n`), { refusal: { rule: 'config/malformed', where: '~/.codex/config.toml line 2' } });
  // [windows] sandbox, on Windows only.
  assert.deepEqual(at('', 'scout', 'win32'), { refusal: { rule: 'config/windows-sandbox', where: 'windows.sandbox' } });
  assert.deepEqual(at(`[windows]\nsandbox = "${FAKE}"\n`, 'scout', 'win32'), { refusal: { rule: 'config/windows-sandbox', where: 'windows.sandbox' } });
  assert.deepEqual(at('windows = 3\n', 'scout', 'win32'), { refusal: { rule: 'config/windows-sandbox', where: 'windows.sandbox' } });
  for (const s of lens.WINDOWS_SANDBOXES) assert.deepEqual(at(`[windows]\nsandbox = "${s}"\n`, 'scout', 'win32'), { carried: ['-c', `windows.sandbox="${s}"`, '-c', 'model_provider="openai"', '-c', 'web_search="disabled"'] });
  assert.deepEqual(at(`[windows]\nsandbox = "${FAKE}"\n`, 'scout', 'darwin'), { carried: ['-c', 'model_provider="openai"', '-c', 'web_search="disabled"'] }, 'off Windows it is not read');
  // model_provider: unset means openai, openai passes, anything else refuses.
  assert.deepEqual(at(null), { carried: ['-c', 'model_provider="openai"', '-c', 'web_search="disabled"'] });
  assert.deepEqual(at('model_provider = "openai"\n'), { carried: ['-c', 'model_provider="openai"', '-c', 'web_search="disabled"'] });
  assert.deepEqual(at(`model_provider = "${FAKE}"\n`), { refusal: { rule: 'config/model-provider', where: 'model_provider' } });
  assert.deepEqual(at('model_provider = 1\n'), { refusal: { rule: 'config/model-provider', where: 'model_provider' } });
  // web_search: the owner's value, live when unset, for a web agent; disabled for any other.
  const web = (text, agent) => /** @type {{ carried: string[] }} */ (at(text, agent)).carried.at(-1);
  assert.equal(web('web_search = "cached"\n', 'adversarial-lens'), 'web_search="cached"');
  assert.equal(web('web_search = "disabled"\n', 'adversarial-lens'), 'web_search="disabled"');
  assert.equal(web('web_search = "live"\n', 'adversarial-lens'), 'web_search="live"');
  assert.equal(web('', 'adversarial-lens'), 'web_search="live"');
  for (const agent of lens.AGENT_NAMES.filter(a => !lens.WEB_AGENTS.includes(a))) assert.equal(web('web_search = "live"\n', agent), 'web_search="disabled"', agent);
  assert.deepEqual(at(`web_search = "${FAKE}"\n`, 'adversarial-lens'), { refusal: { rule: 'config/web-search', where: 'web_search' } });
  // shell_environment_policy, carried whole as one inline table that parses back to the owner's value.
  const carried = /** @type {{ carried: string[] }} */ (at(CONFIG_TOML.replace(/^\[windows\][^[]*/, ''))).carried;
  const policy = carried.find(a => a.startsWith('shell_environment_policy='));
  assert.ok(policy && !/[\r\n]/.test(policy), String(policy));
  const toml = depsRequire('smol-toml');
  assert.deepEqual(toml.parse(policy.replace(/^shell_environment_policy=/, 'p = ')).p, toml.parse(CONFIG_TOML).shell_environment_policy);
  assert.deepEqual(at('shell_environment_policy = "core"\n'), { refusal: { rule: 'config/shell-policy', where: 'shell_environment_policy' } });
});

test('C2: the codex exec arguments: every fixed flag, the model and effort, the carried values, the work tree, the prompt on stdin', () => {
  assert.deepEqual(lens.codexArgs({ model: 'm-1', effort: 'low', carried: ['-c', 'model_provider="openai"'], workTree: '/w' }), [
    'exec', '--sandbox', 'read-only', '--ephemeral', '--ignore-rules', '--ignore-user-config', '--disable', 'apps', '--disable', 'plugins', '--json',
    '-c', 'approval_policy="never"', '-c', 'model="m-1"', '-c', 'model_reasoning_effort="low"', '-c', 'model_provider="openai"', '-C', '/w', '-',
  ]);
  const none = lens.codexArgs({ model: null, effort: null, carried: [], workTree: '/w' });
  assert.ok(!none.some(a => a.startsWith('model')), 'no model or effort when the agent file sets none');
  assert.ok(!none.includes('-o'), 'no output file');
});

test('C1: codex below 0.173.0 refuses; the events give the last agent message and at most three error lines', () => {
  for (const [out, ok] of [['codex-cli 0.173.0\n', true], ['codex-cli 0.180.1-alpha.8', true], ['codex-cli 1.0.0', true], ['codex-cli 0.172.9', false], ['codex-cli 0.99.0', false], ['', false], [`codex ${FAKE}`, false]]) assert.equal(lens.versionOk(out), ok, out);
  const ev = o => JSON.stringify(o);
  const lines = [ev({ type: 'item.completed', item: { type: 'agent_message', text: 'a' } }), 'not json', ev({ type: 'error', message: 'e1' }), ev({ type: 'turn.failed', error: { message: 'e2'.repeat(200) } }), ev({ type: 'item.completed', item: { type: 'agent_message', text: 'b' } }), ev({ type: 'error', message: 'e3' }), ev({ type: 'error', message: 'e4' })];
  const r = lens.readEvents(lines);
  assert.equal(r.report, 'b');
  assert.deepEqual(r.errors, ['e1', 'e2'.repeat(150), 'e3']);
  assert.equal(lens.readEvents([ev({ type: 'item.completed', item: { type: 'reasoning', text: 'x' } })]).report, null);
});

test('C1: the input folder: directly under the temp folder, and never inside the work tree', () => {
  const tmp = WIN ? 'C:\\Tmp' : '/tmp';
  const j = (...p) => join(tmp, ...p);
  const platform = process.platform;
  assert.equal(lens.checkInputPlace(j('in'), { tmp, workTree: '/w', platform }), null);
  assert.deepEqual(lens.checkInputPlace(j('a', 'in'), { tmp, workTree: '/w', platform }), { rule: 'input/outside-temp', where: 'argument 2' });
  assert.deepEqual(lens.checkInputPlace(tmp, { tmp, workTree: '/w', platform }), { rule: 'input/outside-temp', where: 'argument 2' });
  assert.deepEqual(lens.checkInputPlace(j('in'), { tmp, workTree: tmp, platform }), { rule: 'input/in-work-tree', where: 'argument 2' });
  assert.deepEqual(lens.checkInputPlace(j('repo', 'in'), { tmp, workTree: j('repo'), platform }), { rule: 'input/in-work-tree', where: 'argument 2' });
  if (WIN) assert.equal(lens.checkInputPlace('c:\\tmp\\in', { tmp, workTree: 'D:\\w', platform }), null, 'the drive and folders fold case on Windows');
});

// C8, the launcher's half
test('C8: S2a\'s check fires only on Linux, with the setting at 1 and no route profile loaded or on disk', () => {
  const at = (platform, sysctl, profiles, file = false) => lens.userNsBlocked({ platform, readSysctl: () => sysctl, readProfiles: () => profiles, hasRouteFile: () => file });
  assert.equal(at('linux', '1\n', 'snap.lxd (enforce)\n'), true);
  assert.equal(at('linux', '1\n', null), true, 'an unreadable list and no profile file');
  assert.equal(at('linux', '0\n', null), false);
  assert.equal(at('linux', null, null), false, 'no setting: an older kernel');
  assert.equal(at('linux', '1\n', 'unpriv_bwrap (enforce)\nbwrap (unconfined)\n'), false);
  assert.equal(at('linux', '1\n', 'bwrap-userns-restrict (enforce)\n'), false);
  assert.equal(at('linux', '1\n', 'notbwrap (enforce)\n'), true);
  assert.equal(at('linux', '1\n', null, true), false, 'the profile file stands in when the list is root-only');
  for (const p of ['darwin', 'win32']) assert.equal(at(p, '1\n', null), false, p);
});

// ------------------------------------------------------------ whole runs against the stub (C1, C2, C8)

test('C2: a run passes the arguments and the prompt, prints the last agent message between the markers, and leaves no run folder', async t => {
  const f = fixture(t);
  // Programs planted in the working folder, and `.` on PATH: none of them runs.
  const mark = join(f.stubs, 'planted-ran');
  for (const n of ['codex', 'git', 'node']) writeFileSync(join(f.repo, n), `#!/bin/sh\necho x > '${mark}'\n`, { mode: 0o755 });
  for (const n of ['codex.cmd', 'codex.bat', 'git.cmd', 'git.exe', 'node.exe', 'node.cmd', 'taskkill.cmd']) writeFileSync(join(f.repo, n), `@echo x > "${mark}"\r\n`);
  const r = await f.run(['adversarial-lens', f.input], { envMore: { PATH: `.${delimiter}${f.env.PATH}` } });
  assert.equal(r.code, 0, r.lines.join('\n'));
  assert.deepEqual(r.lines, [lens.REPORT_BEGIN, 'REPORT line 1', 'line 2', lens.REPORT_END, 'RESULT: report 2 lines']);
  assert.ok(!existsSync(mark), 'a planted program ran');
  const got = f.logged();
  const toml = depsRequire('smol-toml');
  const carried = /** @type {{ carried: string[] }} */ (lens.readConfig(CONFIG_TOML, { agent: 'adversarial-lens', platform: process.platform })).carried;
  const workTree = got.args[got.args.indexOf('-C') + 1];
  assert.deepEqual(got.args, lens.codexArgs({ model: 'gpt-test-1', effort: 'low', carried, workTree }));
  assert.ok(carried.includes('web_search="cached"') && carried.includes('model_provider="openai"'), carried.join(' '));
  assert.equal(toml.parse(carried.find(a => a.startsWith('shell_environment_policy=')).replace(/^shell_environment_policy=/, 'p = ')).p.set['B C'], 'x y');
  if (WIN) assert.ok(carried.includes('windows.sandbox="unelevated"'));
  assert.equal(workTree.toLowerCase(), realpathSync.native(f.repo).toLowerCase());
  assert.ok(got.input.startsWith('You are adversarial-lens. Read only.'), got.input);
  const listed = got.input.split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2));
  assert.equal(listed.length, 1);
  assert.match(listed[0], /[\\/]\.pact[\\/]lens-runs[\\/]run-[^\\/]+[\\/]brief\.md$/);
  assert.ok(!listed[0].includes(f.input), 'the prompt names the copy, not the input folder');
  assert.ok(!existsSync(listed[0]), 'the copy is gone');
  assert.deepEqual(f.runs(), [], 'the run folder is gone after a success');
  // scout gets web search disabled.
  const s = await f.run(['scout', f.input]);
  assert.equal(s.code, 0, s.lines.join('\n'));
  assert.ok(f.logged().args.includes('web_search="disabled"'));
});

test('C1: each refusal before Codex starts prints its NEXT line and nothing it was given', async t => {
  const f = fixture(t);
  const cases = [
    ['extra argument', () => f.run(['scout', f.input, `${FAKE}${CTRL}`]), 'usage/args'],
    ['unknown agent', () => f.run([`${FAKE}${CTRL}`, f.input]), 'agent/unknown'],
    ['NODE_OPTIONS set', () => f.run(['scout', f.input], { envMore: { NODE_OPTIONS: `--require ${FAKE}` } }), 'env/node-options'],
    ['no rendered file', () => f.run(['data-lens', f.input]), 'agent/missing'],
    ['an input folder that is not there', () => f.run(['scout', join(longTmp(), `${FAKE}${NAME_ODD}-none`)]), 'input/not-folder'],
  ];
  for (const [why, go, rule] of cases) assertRefused(await go(), rule, 2);
  // An input folder deeper than the temp folder, and one inside the work tree.
  const deep = join(f.input, `${FAKE}${NAME_ODD}`);
  mkdirSync(deep);
  writeFileSync(join(deep, 'a.md'), 'x');
  assertRefused(await f.run(['scout', deep]), 'input/outside-temp');
  const inTree = join(f.repo, 'inputs');
  mkdirSync(inTree);
  writeFileSync(join(inTree, 'a.md'), 'x');
  assertRefused(await f.run(['scout', inTree]), 'input/in-work-tree');
  // No git work tree.
  const bare = tempDir(t, 'pact-lens-nogit-');
  const outside = await lens.lensRun(['scout', f.input], { env: { ...f.env, GIT_CEILING_DIRECTORIES: dirname(bare) }, home: f.home, cwd: bare, tmp: longTmp(), readSysctl: () => '0', readProfiles: () => null, hasRouteFile: () => false });
  assertRefused(outside, 'git/no-work-tree');
  // Codex missing, and Codex too old.
  assertRefused(await f.run(['scout', f.input], { envMore: { PATH: f.dirs.slice(1).join(delimiter) } }), 'codex/missing', 4);
  assertRefused(await f.run(['scout', f.input], { mode: 'old' }), 'codex/old', 4);
  assert.equal(f.logged(), null, 'codex exec never ran');
  assert.deepEqual(f.runs(), []);
});

test('C1: a malformed agent file or config, a model or provider outside its pattern, and (on Windows) no sandbox setting', async t => {
  const agents = cfg => ({ scout: cfg });
  const cases = [
    [{ agents: agents(`model = ${FAKE}${CTRL}\n`) }, 'agent/malformed'],
    [{ agents: agents(`model = "${FAKE}${TOML_CTRL}"\ndeveloper_instructions = "x"\n`) }, 'agent/model'],
    [{ agents: agents(`model = "m"\nmodel_reasoning_effort = "${FAKE} x"\ndeveloper_instructions = "x"\n`) }, 'agent/model'],
    [{ config: `${CONFIG_TOML}\nbroken = = "${FAKE}${CTRL}"\n` }, 'config/malformed'],
    [{ config: `model_provider = "${FAKE}"\n${CONFIG_TOML}` }, 'config/model-provider'],
    ...(WIN ? [[{ config: 'web_search = "live"\n' }, 'config/windows-sandbox'], [{ config: `[windows]\nsandbox = "${FAKE}${TOML_CTRL}"\n` }, 'config/windows-sandbox']] : []),
  ];
  for (const [opts, rule] of cases) {
    const f = fixture(t, opts);
    const r = await f.run(['scout', f.input]);
    assertRefused(r, rule, 2);
    assert.match(r.lines[0], rule === 'config/malformed' ? /line \d+$/ : /\S$/);
    assert.equal(f.logged(), null);
  }
});

test('C1, C2: a link, a subfolder, over 16 MiB: refused after the run folder is made, and the run folder is gone', async t => {
  const plants = [
    ['input/link', d => symlinkSync(tempDir(t, 'pact-lens-target-'), join(d, `${FAKE}-link`), WIN ? 'junction' : 'dir')],
    ['input/subfolder', d => mkdirSync(join(d, `${FAKE}${NAME_ODD}`))],
    ['input/too-big', d => {
      writeFileSync(join(d, 'big.bin'), '');
      truncateSync(join(d, 'big.bin'), lens.MAX_INPUT_BYTES);
    }],
  ];
  for (const [rule, plant] of plants) {
    const f = fixture(t);
    plant(f.input);
    assertRefused(await f.run(['scout', f.input]), rule, 2);
    assert.ok(existsSync(join(f.home, '.pact', 'lens-runs')), 'the run folder was made');
    assert.deepEqual(f.runs(), [], `the run folder is gone after ${rule}`);
    assert.equal(f.logged(), null);
  }
  // Exactly 16 MiB in all passes the cap.
  const f = fixture(t);
  writeFileSync(join(f.input, 'brief.md'), '');
  truncateSync(join(f.input, 'brief.md'), lens.MAX_INPUT_BYTES);
  const r = await f.run(['scout', f.input]);
  assert.equal(r.code, 0, r.lines.join('\n'));
});

test('C1: a non-zero exit prints at most three escaped error lines and never stderr; no agent message refuses; a report.md entry refuses', async t => {
  const f = fixture(t);
  const fail = await f.run(['scout', f.input], { mode: 'fail' });
  assertRefused(fail, 'run/exit', 4);
  assert.deepEqual(fail.lines.slice(1, 4), ['  codex said: "stream error \\u{1b}[31m one"', '  codex said: "two"', '  codex said: "three"']);
  assert.ok(!fail.lines.join('\n').includes('four'));
  assertRefused(await f.run(['scout', f.input], { mode: 'silent' }), 'run/no-message', 4);
  writeFileSync(join(f.input, 'report.md'), 'an input named report.md');
  assertRefused(await f.run(['scout', f.input]), 'run/report', 4);
  assert.deepEqual(f.runs(), [], 'the run folder is gone after each');
});

test('C1, C2: at the time limit the whole process tree is ended, the run refuses, and the run folder is gone', { timeout: 60_000 }, async t => {
  const f = fixture(t);
  const r = await f.run(['scout', f.input], { mode: 'hang', io: { limitMs: 1500 } });
  assertRefused(r, 'run/time-limit', 4);
  const { pid } = f.logged();
  await until(() => {
    try {
      process.kill(pid, 0);
      return false;
    } catch {
      return true;
    }
  }, 'the stub codex is ended');
  assert.deepEqual(f.runs(), [], 'the run folder is gone after a timeout');
});

test('C8: on Linux, the launcher refuses a restricted host with no route profile, and runs once the profile is loaded', { skip: process.platform !== 'linux' && 'S2a is Linux only' }, async t => {
  const f = fixture(t);
  const blocked = await f.run(['scout', f.input], { io: { readSysctl: () => '1\n', readProfiles: () => null, hasRouteFile: () => false } });
  assertRefused(blocked, 'host/userns', 4);
  assert.equal(f.logged(), null);
  const routed = await f.run(['scout', f.input], { io: { readSysctl: () => '1\n', readProfiles: () => 'unpriv_bwrap (enforce)\n', hasRouteFile: () => false } });
  assert.equal(routed.code, 0, routed.lines.join('\n'));
});
