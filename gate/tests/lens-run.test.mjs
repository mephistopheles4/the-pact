// The lens launcher, pact/tools/lens-run.mjs (PACT-352, ticket T1 of PACT-344).
// C1: it takes no flag of the caller's and runs only the pinned Codex program,
// never one a session put on PATH. C2: the codex exec arguments, the prompt on
// stdin, and the report printed. Codex here is a stub that logs what it got.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, isAbsolute, join, relative } from 'node:path';
import { test } from 'node:test';
import * as lens from '../../pact/tools/lens-run.mjs';
import { childEnv } from './gate-run.mjs';
import { REPO } from './text.mjs';
import { tempDir } from './tree.mjs';

const WIN = process.platform === 'win32';
const STUB = `import { writeFileSync } from 'node:fs';
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => { input += c; });
process.stdin.on('end', () => {
  writeFileSync(process.env.LENS_STUB_LOG, JSON.stringify({ who: process.argv[2], args: process.argv.slice(3), input }));
  if (process.env.LENS_STUB_FAIL) process.exit(3);
  process.stdout.write('REPORT line 1\\nline 2\\n');
});
`;

/** A program named codex in a new folder `dir` that runs the stub as `who`. */
function codexIn(dir, stub, who) {
  mkdirSync(dir);
  writeFileSync(join(dir, 'codex'), `#!/bin/sh\nexec '${process.execPath}' '${stub}' ${who} "$@"\n`, { mode: 0o755 });
  writeFileSync(join(dir, 'codex.cmd'), `@"${process.execPath}" "${stub}" ${who} %*\r\n`);
  return join(dir, WIN ? 'codex.cmd' : 'codex');
}

/** A home with rendered agents, a config and the pin; an input folder; a planted codex first on PATH. */
function fixture(t, { pin = true } = {}) {
  const home = tempDir(t, 'pact-lens-home-');
  mkdirSync(join(home, '.codex', 'agents'), { recursive: true });
  for (const a of ['scout', 'adversarial-lens']) writeFileSync(join(home, '.codex', 'agents', `${a}.toml`), `model = "gpt-test-1"\nmodel_reasoning_effort = "low"\ndeveloper_instructions = '''\nYou are ${a}.\n'''\n`);
  writeFileSync(join(home, '.codex', 'config.toml'), WIN ? '[windows]\nsandbox = "unelevated"\n' : '');
  const stubs = tempDir(t, 'pact-lens-stubs-');
  const stub = join(stubs, 'stub.mjs');
  writeFileSync(stub, STUB);
  const pinned = codexIn(join(stubs, 'pinned'), stub, 'pinned');
  const planted = join(stubs, 'planted');
  codexIn(planted, stub, 'planted');
  mkdirSync(join(home, '.pact'));
  if (pin) writeFileSync(join(home, '.pact', 'lens-run.json'), JSON.stringify({ codex: pinned }));
  const input = tempDir(t, 'pact-lens-in-');
  writeFileSync(join(input, 'brief.md'), 'the brief\n');
  const log = join(stubs, 'log.json');
  const env = { ...childEnv(), LENS_STUB_LOG: log };
  const path = env.PATH ?? env.Path ?? '';
  delete env.Path;
  env.PATH = [planted, path].join(delimiter);
  const run = (argv, more = {}) => lens.lensRun(argv, { env: { ...env, ...more }, home, cwd: REPO });
  const logged = () => (existsSync(log) ? JSON.parse(readFileSync(log, 'utf8')) : null);
  return { home, input, run, logged, pinned };
}

function assertRefused(r, rule) {
  assert.match(r.lines[0], new RegExp(`^REFUSED ${rule} `), r.lines.join('\n'));
  assert.deepEqual(r.lines.slice(1), [lens.NEXT_FOR[rule], 'RESULT: refused 1']);
  assert.equal(r.code, 2);
}

test('C2: the codex exec arguments are fixed, and web search is on for the web agents alone, which are the agents whose tools name a web tool', () => {
  const fixed = ['exec', '--sandbox', 'read-only', '--ephemeral', '--ignore-rules', '--ignore-user-config', '--disable', 'apps', '--disable', 'plugins', '-c', 'approval_policy="never"'];
  assert.deepEqual(lens.codexArgs({ agent: 'scout', model: 'm"x', effort: 'low', windowsSandbox: 'mxc' }), [...fixed, '-c', 'model="m\\"x"', '-c', 'model_reasoning_effort="low"', '-c', 'windows.sandbox="mxc"', '-c', 'web_search="disabled"', '-']);
  assert.deepEqual(lens.codexArgs({ agent: 'adversarial-lens' }), [...fixed, '-c', 'web_search="live"', '-']);
  const dir = join(REPO, 'pact', 'agents');
  const web = readdirSync(dir).filter(f => f.endsWith('.md') && /\b(?:WebSearch|WebFetch)\b/.test(/^tools:\s*(.*)$/m.exec(readFileSync(join(dir, f), 'utf8'))?.[1] ?? '')).map(f => f.slice(0, -3));
  assert.deepEqual([...lens.WEB_AGENTS].sort(), web.sort());
});

test('C1, C2: a run starts the pinned codex, never the one first on PATH, with the prompt on stdin, and prints the report', t => {
  const f = fixture(t);
  const r = f.run(['scout', f.input]);
  assert.equal(r.code, 0, r.lines.join('\n'));
  assert.deepEqual(r.lines, ['REPORT line 1\nline 2']);
  const got = f.logged();
  assert.equal(got.who, 'pinned', 'the codex a session put first on PATH ran');
  assert.deepEqual(got.args, lens.codexArgs({ agent: 'scout', model: 'gpt-test-1', effort: 'low', windowsSandbox: WIN ? 'unelevated' : undefined }));
  assert.match(got.input, /^You are scout\.\n[\s\S]*- .*brief\.md\n$/);
  assert.equal(f.run(['adversarial-lens', f.input]).code, 0);
  assert.ok(f.logged().args.includes('web_search="live"'), 'the web agent runs without web search');
});

test('C1: a missing, relative or absent pin refuses, and nothing runs', t => {
  const f = fixture(t, { pin: false });
  assertRefused(f.run(['scout', f.input]), 'pin/codex');
  // A relative pin that names a file that exists, so only the full-path rule refuses it. Across drives on Windows there is none.
  const rel = relative(process.cwd(), f.pinned);
  if (!isAbsolute(rel)) {
    writeFileSync(join(f.home, '.pact', 'lens-run.json'), JSON.stringify({ codex: rel }));
    assertRefused(f.run(['scout', f.input]), 'pin/codex');
  }
  writeFileSync(join(f.home, '.pact', 'lens-run.json'), JSON.stringify({ codex: join(f.home, 'gone', 'codex') }));
  assertRefused(f.run(['scout', f.input]), 'pin/codex');
  assert.equal(f.logged(), null);
});

test('C1: each other refusal: arguments, NODE_OPTIONS, the agent, the Windows sandbox, the input folder, and a failed run', t => {
  const f = fixture(t);
  assertRefused(f.run(['scout']), 'usage/args');
  assertRefused(f.run(['scout', f.input, '--dangerously-bypass-approvals-and-sandbox']), 'usage/args');
  assertRefused(f.run(['scout', f.input], { NODE_OPTIONS: '--require x' }), 'env/node-options');
  assertRefused(f.run(['scout', f.input], { node_options: '--require x' }), 'env/node-options');
  // A file the name would reach exists, so only the name's pattern refuses it.
  writeFileSync(join(f.home, '.codex', 'scout_x.toml'), "developer_instructions = 'x'\n");
  writeFileSync(join(f.home, '.codex', 'agents', 'scout_x.toml'), "developer_instructions = 'x'\n");
  assertRefused(f.run(['../scout_x', f.input]), 'agent/file');
  assertRefused(f.run(['scout_x', f.input]), 'agent/file');
  assertRefused(f.run(['data-lens', f.input]), 'agent/file');
  assertRefused(f.run(['scout', join(f.input, 'none')]), 'input/folder');
  const onlySub = join(f.home, 'only-sub');
  mkdirSync(join(onlySub, 'sub'), { recursive: true });
  assertRefused(f.run(['scout', onlySub]), 'input/folder');
  assert.equal(f.logged(), null);
  if (WIN) {
    writeFileSync(join(f.home, '.codex', 'config.toml'), '');
    assertRefused(f.run(['scout', f.input]), 'config/file');
    writeFileSync(join(f.home, '.codex', 'config.toml'), '[windows]\nsandbox = "unelevated"\n');
  }
  assertRefused(f.run(['scout', f.input], { LENS_STUB_FAIL: '1' }), 'run/exit');
});
