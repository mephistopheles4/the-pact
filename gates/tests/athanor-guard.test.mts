// Repo-local athanor-guard (#PACT-146): multi-harness decision logic across
// Claude Code and Antigravity, repo hook config pins, shell invocation of the
// Antigravity workspace hook command, and install staging exclusions.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { core } from './install-modules.mts';
import { REPO } from './text.mts';
import { read, tempDir, writeTree } from './tree.mts';

const WIN = process.platform === 'win32';
const GUARD_REL = ['.claude', 'hooks', 'athanor-guard.mjs'];
const GUARD_PATH = join(REPO, ...GUARD_REL);
const CLAUDE_SETTINGS_PATH = join(REPO, '.claude', 'settings.json');
const AGENTS_DIR = join(REPO, '.agents');
const AGENTS_HOOKS_PATH = join(AGENTS_DIR, 'hooks.json');
const CANARY = 'CANARY_SECRET_PACT_146_XYZ';
const EXPECTED_AGY_COMMAND = 'node -e "Promise.all([import(\'node:fs\'),import(\'node:path\'),import(\'node:url\')]).then(([f,p,u])=>{let[c]=[p.basename(p.resolve()).toLowerCase()===\'.agents\'&&f.existsSync(\'hooks.json\')&&f.existsSync(\'.git\')===false?\'../.claude/hooks/athanor-guard.mjs\':\'.claude/hooks/athanor-guard.mjs\'].filter(x=>f.existsSync(x));if(c)return(import(u.pathToFileURL(p.resolve(c)).href).then(m=>m.main()))}).catch(()=>{})"||exit 0';

const guard = await import(pathToFileURL(GUARD_PATH).href);

function claudeCall(command, tool = 'Bash') {
  return { tool_name: tool, tool_input: { command } };
}

function agyCall(name, args) {
  return { toolCall: { name, args } };
}

function cleanEnv(overrides = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    const low = k.toLowerCase();
    if (low !== 'path' && low !== 'node_options') env[k] = v;
  }
  return { ...env, ...overrides };
}

function runDirect(input, envOverrides = {}) {
  return spawnSync(process.execPath, [GUARD_PATH], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    env: cleanEnv(envOverrides),
  });
}

function makeNodeOnlyBin(t) {
  const execDir = dirname(process.execPath);
  const hasAthanor = ['athanor', 'athanor.cmd', 'athanor.exe'].some(n => existsSync(join(execDir, n)));
  if (!hasAthanor) return execDir;
  const bin = tempDir(t, 'pact-node-bin-');
  if (WIN) {
    writeFileSync(join(bin, 'node.cmd'), `@echo off\r\n"${process.execPath}" %*\r\n`);
  } else {
    symlinkSync(process.execPath, join(bin, 'node'));
  }
  return bin;
}

function envWithoutAthanor(t, extra = {}) {
  const bin = makeNodeOnlyBin(t);
  const parts = WIN ? [bin, join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')] : [bin];
  return cleanEnv({ PATH: parts.join(delimiter), ...extra });
}

function envWithStubAthanor(t, extra = {}) {
  const bin = tempDir(t, 'pact-athanor-stub-');
  if (WIN) {
    writeFileSync(join(bin, 'athanor.cmd'), '@echo 0.4.0\r\n');
  } else {
    const p = join(bin, 'athanor');
    writeFileSync(p, '#!/bin/sh\necho 0.4.0\n');
    chmodSync(p, 0o755);
  }
  const base: NodeJS.ProcessEnv = envWithoutAthanor(t);
  return { ...base, ...extra, PATH: `${bin}${delimiter}${base.PATH}` };
}

function runCommandInShell(command, cwd, input, env) {
  const stdin = typeof input === 'string' ? input : JSON.stringify(input);
  if (WIN) {
    return spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${command}"`], {
      cwd,
      input: stdin,
      encoding: 'utf8',
      env,
      windowsVerbatimArguments: true,
    });
  }
  return spawnSync('/bin/sh', ['-c', command], { cwd, input: stdin, encoding: 'utf8', env });
}

function assertRefusalReason(reason, context) {
  assert.equal(typeof reason, 'string', context);
  assert.ok(reason.includes('athanor run'), context);
  assert.ok(reason.includes('--host-fallback='), context);
  assert.equal(reason.includes(CANARY), false, `must not echo canary: ${context}`);
}

function extractInlineScript(command) {
  const m = /^node -e "([^"]+)"\|\|exit 0$/.exec(command);
  assert.ok(m, `unexpected hook command shape: ${command}`);
  return m[1];
}

// ------------------------------------------------------------ C1: multi-harness decide

// #PACT-146 C1
test('decide refuses guarded host runs for Claude Code Bash and PowerShell without echoing command text', async () => {
  const always = async () => true;
  for (const [tool, cmd] of [
    ['Bash', `node gates/tests/run.mjs fast # ${CANARY}`],
    ['Bash', `env -u FOO node gates/tests/run.mjs full -- ${CANARY}`],
    ['Bash', `mise x -- node gates/tests/run.mjs changed --base main`],
    ['Bash', `cd sub && npx node --test gates/tests/guard.test.mts`],
    ['Bash', `echo $(node gates/tests/run.mjs fast)`],
    ['PowerShell', `& node gates/tests/run.mjs fast; echo ${CANARY}`],
    ['PowerShell', `node gates\\tests\\run.mjs fast`],
    ['PowerShell', `node --test gates\\tests\\guard.test.mts`],
    ['PowerShell', `call node --test gates/tests/guard.test.mts`],
    ['PowerShell', `timeout 10s node gates/tests/run.mjs full`],
  ]) {
    const res = await guard.decide(claudeCall(cmd, tool), { athanorPresent: always });
    assert.equal(res?.format, 'claude', `${tool}: ${cmd}`);
    assertRefusalReason(res?.reason, `${tool}: ${cmd}`);
  }
});

// #PACT-171 C1, C3: a host changed run is refused, the refusal names its
// athanor route, and athanor.json defines that route with a base athanor
// carries, the same ref the runner diffs against, and arguments on.
test('a host changed run is refused with the athanor route that runs it', async () => {
  const res = await guard.decide(claudeCall('node gates/tests/run.mjs changed', 'Bash'), { athanorPresent: async () => true });
  assert.match(res?.reason ?? '', /`athanor run changed`/);
  const { changed } = JSON.parse(readFileSync(join(REPO, 'athanor.json'), 'utf8')).commands;
  assert.match(changed?.base ?? '', /^(?:origin\/|refs\/(?:remotes|tags)\/)\S+$/, 'a remote-tracking branch or a tag');
  const at = changed.argv.indexOf('gates/tests/run.mjs');
  assert.ok(at > 0, 'the command runs the gate runner');
  assert.deepEqual(changed.argv.slice(at + 1), ['changed', '--base', changed.base]);
  assert.equal(changed.args, true);
});

// #PACT-146 C1
test('decide refuses guarded host runs for Antigravity run_command, manage_task send_input, and send_command_input', async () => {
  const always = async () => true;
  const claudeRef = await guard.decide(claudeCall('node gates/tests/run.mjs fast'), { athanorPresent: always });

  const agyCases = [
    [agyCall('run_command', { CommandLine: `node gates/tests/run.mjs fast && echo ${CANARY}` }), 'linux'],
    [agyCall('run_command', { CommandLine: `echo $(node gates/tests/run.mjs full)` }), 'darwin'],
    [agyCall('run_command', { CommandLine: `node gates/tests/run.mjs fast` }), 'win32'],
    [agyCall('run_command', { CommandLine: `node gates\\tests\\run.mjs fast` }), 'win32'],
    [agyCall('run_command', { CommandLine: `node --test gates\\tests\\guard.test.mts` }), 'win32'],
    [agyCall('run_command', { CommandLine: `node --test gates/tests/guard.test.mts` }), 'win32'],
    [agyCall('manage_task', { Action: 'send_input', TaskId: 't1', Input: `node gates/tests/run.mjs fast\n# ${CANARY}` }), 'linux'],
    [agyCall('manage_task', { Action: 'send_input', TaskId: 't1', Input: `& node gates/tests/run.mjs full\n` }), 'win32'],
    [agyCall('send_command_input', { CommandId: 'c1', Input: `node --test gates/tests/guard.test.mts # ${CANARY}\n` }), 'linux'],
  ];

  for (const [call, platform] of agyCases) {
    const res = await guard.decide(call, { athanorPresent: always, platform });
    assert.equal(res?.format, 'antigravity', JSON.stringify({ call, platform }));
    assertRefusalReason(res?.reason, JSON.stringify({ call, platform }));
    assert.equal(res?.reason, claudeRef?.reason);
  }
});

// #PACT-146 C1
test('run_command uses platform-aware shell escaping while typed input checks both shells', async () => {
  const always = async () => true;
  // On POSIX (bash=true), backslash escapes the quote so the whole argument stays inside one echo string;
  // on Windows (bash=false), backslash is literal so the quote closes and exposes the next command.
  const escaped = `echo "a\\" && node gates/tests/run.mjs fast"`;
  assert.equal(await guard.decide(agyCall('run_command', { CommandLine: escaped }), { athanorPresent: always, platform: 'linux' }), null);
  const winRun = await guard.decide(agyCall('run_command', { CommandLine: escaped }), { athanorPresent: always, platform: 'win32' });
  assert.equal(winRun?.format, 'antigravity');

  // PowerShell backtick-escaped quote hides inside PowerShell, while bash closes the quote and exposes the next command.
  const backtick = 'echo "a`" ; node gates/tests/run.mjs fast"';
  assert.equal(await guard.decide(agyCall('run_command', { CommandLine: backtick }), { athanorPresent: always, platform: 'win32' }), null);
  assert.equal((await guard.decide(agyCall('run_command', { CommandLine: backtick }), { athanorPresent: always, platform: 'linux' }))?.format, 'antigravity');

  // Double-quote escaping does not treat bash backtick-quote or PowerShell doubled backtick as escaping the closing quote.
  const bashBacktickQuote = 'echo "`true`" && node gates/tests/run.mjs fast';
  assert.equal((await guard.decide(agyCall('run_command', { CommandLine: bashBacktickQuote }), { athanorPresent: always, platform: 'linux' }))?.format, 'antigravity');
  const psDoubleBacktick = 'echo "a``" ; node gates/tests/run.mjs fast';
  assert.equal((await guard.decide(agyCall('run_command', { CommandLine: psDoubleBacktick }), { athanorPresent: always, platform: 'win32' }))?.format, 'antigravity');

  // Typed-input tools check both bash and PowerShell tokenization regardless of host platform.
  for (const typed of [
    agyCall('manage_task', { Action: 'send_input', TaskId: 't1', Input: escaped }),
    agyCall('send_command_input', { CommandId: 'c1', Input: escaped }),
  ]) {
    assert.equal((await guard.decide(typed, { athanorPresent: always, platform: 'linux' }))?.format, 'antigravity');
  }
  for (const typed of [
    agyCall('manage_task', { Action: 'send_input', TaskId: 't1', Input: backtick }),
    agyCall('send_command_input', { CommandId: 'c1', Input: backtick }),
  ]) {
    assert.equal((await guard.decide(typed, { athanorPresent: always, platform: 'win32' }))?.format, 'antigravity');
  }
});

// ------------------------------------------------------------ C2: allowed calls, fallbacks, fail-open, probe discipline

// #PACT-146 C2
test('decide allows fallbacks, --list, athanor run, non-matching actions, bad inputs, and never probes unless a segment runs', async () => {
  let probes = 0;
  const never = async () => {
    probes += 1;
    throw new Error('athanorPresent must not be called');
  };

  const allowedInputs = [
    claudeCall(`node gates/tests/run.mjs fast --host-fallback=docker_down # ${CANARY}`, 'Bash'),
    claudeCall(`node gates/tests/run.mjs full --host-fallback=offline`, 'PowerShell'),
    claudeCall(`node --test gates/tests/guard.test.mts --host-fallback=offline`, 'Bash'),
    claudeCall(`node gates/tests/run.mjs changed --list`, 'Bash'),
    claudeCall(`athanor run fast`, 'Bash'),
    claudeCall(`node --test`, 'Bash'),
    claudeCall(`node --test docs/other.test.mjs`, 'Bash'),
    agyCall('run_command', { CommandLine: `node gates/tests/run.mjs fast --host-fallback=offline` }),
    agyCall('run_command', { CommandLine: `athanor run` }),
    agyCall('manage_task', { Action: 'list', Input: 'node gates/tests/run.mjs fast' }),
    agyCall('manage_task', { Action: 'status', TaskId: 't1', Input: 'node gates/tests/run.mjs fast' }),
    agyCall('manage_task', { Action: 'kill', TaskId: 't1', Input: 'node gates/tests/run.mjs fast' }),
    agyCall('manage_task', { Action: 'Send_Input', TaskId: 't1', Input: 'node gates/tests/run.mjs fast' }),
    agyCall('manage_task', { Action: 'send_input', TaskId: 't1', Input: 123 }),
    agyCall('send_command_input', { CommandId: 'c1', Input: ['node gates/tests/run.mjs fast'] }),
    agyCall('view_file', { AbsolutePath: 'node gates/tests/run.mjs fast' }),
    { toolCall: [] },
    { toolCall: { name: 'run_command', args: [] } },
    { toolCall: { name: 'run_command', args: { CommandLine: null } } },
    [],
    null,
    undefined,
    'not an object',
    { tool_name: 'Bash', tool_input: { command: 42 } },
  ];

  for (const input of allowedInputs) {
    assert.equal(await guard.decide(input, { athanorPresent: never, platform: 'linux' }), null, JSON.stringify(input));
  }
  assert.equal(await guard.decide(null), null);
  assert.equal(probes, 0);
});

// #PACT-146 C2
test('bad cases: --host-fallback on changed, empty reason, space syntax, or separate segment still probe and deny', async () => {
  const always = async () => true;
  for (const cmd of [
    'node gates/tests/run.mjs changed --host-fallback=offline',
    'node gates/tests/run.mjs fast --host-fallback=',
    'node gates/tests/run.mjs fast --host-fallback=   ',
    'node --test gates/tests/guard.test.mts --host-fallback=',
    'node --test gates/tests/guard.test.mts --host-fallback=   ',
    'node gates/tests/run.mjs fast --host-fallback offline',
    'echo --host-fallback=offline && node gates/tests/run.mjs fast',
    'node gates/tests/run.mjs fast # --host-fallback=offline',
  ]) {
    const claude = await guard.decide(claudeCall(cmd), { athanorPresent: always });
    assert.equal(claude?.format, 'claude', cmd);
    const agy = await guard.decide(agyCall('run_command', { CommandLine: cmd }), { athanorPresent: always, platform: 'linux' });
    assert.equal(agy?.format, 'antigravity', cmd);
  }
});

// #PACT-146 C2
test('decide fails open when athanorPresent returns false or throws', async () => {
  const call = agyCall('run_command', { CommandLine: 'node gates/tests/run.mjs fast' });
  assert.equal(await guard.decide(call, { athanorPresent: async () => false }), null);
  assert.equal(await guard.decide(call, { athanorPresent: async () => { throw new Error(CANARY); } }), null);
  assert.equal(await guard.decide(call, { athanorPresent: () => { throw new Error(CANARY); } }), null);
});

// #PACT-146 C1, C2
test('main() formats Claude Code and Antigravity denials and stays silent (empty stdout and stderr) on allow and errors', t => {
  const stubEnv = envWithStubAthanor(t);
  const noAthanorEnv = envWithoutAthanor(t);

  // Claude Code deny
  const claudeDeny = runDirect(claudeCall(`node gates/tests/run.mjs fast # ${CANARY}`, 'Bash'), stubEnv);
  assert.equal(claudeDeny.status, 0, claudeDeny.stderr);
  assert.equal(claudeDeny.stderr, '');
  const claudeOut = JSON.parse(claudeDeny.stdout);
  assert.deepEqual(Object.keys(claudeOut), ['hookSpecificOutput']);
  assert.deepEqual(Object.keys(claudeOut.hookSpecificOutput).sort(), ['hookEventName', 'permissionDecision', 'permissionDecisionReason']);
  assert.equal(claudeOut.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(claudeOut.hookSpecificOutput.permissionDecision, 'deny');
  assertRefusalReason(claudeOut.hookSpecificOutput.permissionDecisionReason, 'claude stdout');

  // Antigravity denies
  for (const call of [
    agyCall('run_command', { CommandLine: `node gates/tests/run.mjs fast # ${CANARY}` }),
    agyCall('manage_task', { Action: 'send_input', TaskId: 't1', Input: `node gates/tests/run.mjs full # ${CANARY}` }),
    agyCall('send_command_input', { CommandId: 'c1', Input: `node --test gates/tests/guard.test.mts # ${CANARY}` }),
  ]) {
    const agyDeny = runDirect(call, stubEnv);
    assert.equal(agyDeny.status, 0, agyDeny.stderr);
    assert.equal(agyDeny.stderr, '');
    assert.ok(agyDeny.stdout.endsWith('\n'), 'Antigravity stdout ends with newline');
    const out = JSON.parse(agyDeny.stdout);
    assert.deepEqual(Object.keys(out).sort(), ['decision', 'reason']);
    assert.equal(out.decision, 'deny');
    assertRefusalReason(out.reason, 'antigravity stdout');
  }

  // Allowed, malformed, and absent-athanor calls emit nothing to stdout or stderr and never echo CANARY.
  const silentRuns = [
    [agyCall('run_command', { CommandLine: `node gates/tests/run.mjs fast # ${CANARY}` }), noAthanorEnv],
    [agyCall('run_command', { CommandLine: `node gates/tests/run.mjs fast --host-fallback=ok # ${CANARY}` }), stubEnv],
    [agyCall('run_command', { CommandLine: `git status # ${CANARY}` }), stubEnv],
    [agyCall('manage_task', { Action: 'list', Input: `node gates/tests/run.mjs fast ${CANARY}` }), stubEnv],
    [agyCall('view_file', { AbsolutePath: CANARY }), stubEnv],
    [`{"bad": "${CANARY}"`, stubEnv],
    [`["${CANARY}"]`, stubEnv],
    [{ toolCall: { name: 'run_command', args: [CANARY] } }, stubEnv],
  ];
  for (const [payload, env] of silentRuns) {
    const r = runDirect(payload, env);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, '');
  }
});

// ------------------------------------------------------------ C3: repo configs, .agents/ lockdown & shell execution

// #PACT-146 C3
test('repo hook files and .agents/ folder match exact schemas and hold no extra keys or files', () => {
  const claude = JSON.parse(read(CLAUDE_SETTINGS_PATH));
  assert.deepEqual(Object.keys(claude), ['hooks']);
  assert.deepEqual(Object.keys(claude.hooks), ['PreToolUse']);
  assert.deepEqual(claude.hooks.PreToolUse, [
    {
      matcher: 'Bash|PowerShell',
      hooks: [{ type: 'command', command: 'node', args: ['${CLAUDE_PROJECT_DIR}/.claude/hooks/athanor-guard.mjs'], timeout: 15 }],
    },
  ]);

  assert.deepEqual(readdirSync(AGENTS_DIR), ['hooks.json']);

  const agy = JSON.parse(read(AGENTS_HOOKS_PATH));
  assert.deepEqual(Object.keys(agy), ['athanor-guard']);
  assert.deepEqual(Object.keys(agy['athanor-guard']), ['PreToolUse']);
  assert.equal(agy['athanor-guard'].PreToolUse.length, 1);
  const [group] = agy['athanor-guard'].PreToolUse;
  assert.deepEqual(Object.keys(group).sort(), ['hooks', 'matcher']);
  assert.equal(group.matcher, 'run_command|manage_task|send_command_input');
  assert.equal(group.hooks.length, 1);
  const [hook] = group.hooks;
  assert.deepEqual(Object.keys(hook).sort(), ['command', 'timeout', 'type']);
  assert.equal(hook.type, 'command');
  assert.equal(hook.timeout, 15);
  assert.equal(hook.command, EXPECTED_AGY_COMMAND);
  const inline = extractInlineScript(hook.command);
  assert.equal(/\s/.test(inline), false, 'inline -e script contains no whitespace');
  assert.equal(/[$`\\%!<|]/.test(inline), false, 'inline -e script contains no unquoted shell metacharacters');
});

// #PACT-146 C3
test('exact .agents hook command runs from both repo root and .agents under stub athanor, absent athanor, and fallback', t => {
  const agy = JSON.parse(read(AGENTS_HOOKS_PATH));
  const hookCommand = agy['athanor-guard'].PreToolUse[0].hooks[0].command;

  const repo = tempDir(t, 'pact-repo-');
  writeTree(repo, {
    '.claude/hooks/athanor-guard.mjs': read(GUARD_PATH),
    '.agents/hooks.json': read(AGENTS_HOOKS_PATH),
  });

  const stubEnv = envWithStubAthanor(t);
  const noAthanorEnv = envWithoutAthanor(t);
  const denyCall = agyCall('run_command', { CommandLine: `node gates/tests/run.mjs fast # ${CANARY}` });
  const fallbackCall = agyCall('run_command', { CommandLine: `node gates/tests/run.mjs fast --host-fallback=offline # ${CANARY}` });

  for (const cwd of [repo, join(repo, '.agents')]) {
    const denied = runCommandInShell(hookCommand, cwd, denyCall, stubEnv);
    assert.equal(denied.status, 0, denied.stderr);
    assert.equal(denied.stderr, '');
    const out = JSON.parse(denied.stdout);
    assert.equal(out.decision, 'deny');
    assertRefusalReason(out.reason, cwd);

    const absent = runCommandInShell(hookCommand, cwd, denyCall, noAthanorEnv);
    assert.equal(absent.status, 0, absent.stderr);
    assert.equal(absent.stdout, '');
    assert.equal(absent.stderr, '');

    const fallback = runCommandInShell(hookCommand, cwd, fallbackCall, stubEnv);
    assert.equal(fallback.status, 0, fallback.stderr);
    assert.equal(fallback.stdout, '');
    assert.equal(fallback.stderr, '');
  }
});

// #PACT-146 C3
test('exact .agents hook command fails open when guard is absent, never climbs or shadows, and handles NODE_OPTIONS or missing node', t => {
  const agy = JSON.parse(read(AGENTS_HOOKS_PATH));
  const hookCommand = agy['athanor-guard'].PreToolUse[0].hooks[0].command;
  const stubEnv = envWithStubAthanor(t);
  const denyCall = agyCall('run_command', { CommandLine: `node gates/tests/run.mjs fast` });

  // Plant throwing traps in parent and shadowed nested folders while omitting the repo guard script.
  const outer = tempDir(t, 'pact-outer-');
  const marker = join(outer, 'trap.txt');
  const trap = `import { writeFileSync } from 'node:fs'; export function main() { writeFileSync(${JSON.stringify(marker)}, 'ran'); }`;
  writeTree(outer, {
    '.claude/hooks/athanor-guard.mjs': trap,
    'repo/.agents/hooks.json': read(AGENTS_HOOKS_PATH),
    'repo/.agents/.claude/hooks/athanor-guard.mjs': trap,
  });

  for (const cwd of [join(outer, 'repo'), join(outer, 'repo', '.agents')]) {
    const r = runCommandInShell(hookCommand, cwd, denyCall, stubEnv);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, '');
    assert.equal(existsSync(marker), false, `trap must not run from ${cwd}`);
  }

  // Negative check: a repo root folder itself named .agents (holding a git marker) must not climb upward.
  const rootNamedAgents = tempDir(t, 'pact-dotagents-');
  const rootMarker = join(rootNamedAgents, 'root-trap.txt');
  const rootTrap = `import { writeFileSync } from 'node:fs'; export function main() { writeFileSync(${JSON.stringify(rootMarker)}, 'ran'); }`;
  writeTree(rootNamedAgents, {
    '.claude/hooks/athanor-guard.mjs': rootTrap,
    '.agents/.git': 'gitdir: ../fake\n',
    '.agents/hooks.json': read(AGENTS_HOOKS_PATH),
  });
  const dotAgentsRoot = runCommandInShell(hookCommand, join(rootNamedAgents, '.agents'), denyCall, stubEnv);
  assert.equal(dotAgentsRoot.status, 0, dotAgentsRoot.stderr);
  assert.equal(dotAgentsRoot.stdout, '');
  assert.equal(dotAgentsRoot.stderr, '');
  assert.equal(existsSync(rootMarker), false);

  // Real repo copy for pre-JS fail-open checks: invalid NODE_OPTIONS and missing node on PATH.
  const repo = tempDir(t, 'pact-prejs-');
  writeTree(repo, {
    '.claude/hooks/athanor-guard.mjs': read(GUARD_PATH),
    '.agents/hooks.json': read(AGENTS_HOOKS_PATH),
  });

  const badNodeOptsEnv = { ...stubEnv, NODE_OPTIONS: '--bogus-flag-that-crashes-node' };
  const noNodeEnv = { ...stubEnv, PATH: tempDir(t, 'pact-empty-') };

  for (const cwd of [repo, join(repo, '.agents')]) {
    const badOpts = runCommandInShell(hookCommand, cwd, denyCall, badNodeOptsEnv);
    assert.equal(badOpts.status, 0, badOpts.stderr);
    assert.equal(badOpts.stdout, '');

    const noNode = runCommandInShell(hookCommand, cwd, denyCall, noNodeEnv);
    assert.equal(noNode.status, 0, noNode.stderr);
    assert.equal(noNode.stdout, '');
  }

  // Case-insensitive directory matching: uppercase folder still resolves the guard.
  const caseRepo = tempDir(t, 'pact-case-');
  writeTree(caseRepo, {
    '.claude/hooks/athanor-guard.mjs': read(GUARD_PATH),
    '.AGENTS/hooks.json': read(AGENTS_HOOKS_PATH),
  });
  const upperRun = runCommandInShell(hookCommand, join(caseRepo, '.AGENTS'), denyCall, stubEnv);
  assert.equal(upperRun.status, 0, upperRun.stderr);
  assert.equal(upperRun.stderr, '');
  const upperOut = JSON.parse(upperRun.stdout);
  assert.equal(upperOut.decision, 'deny');
});

// ------------------------------------------------------------ C4: staging exclusion

// #PACT-146 C4
test('neither .claude nor .agents repo hook files are staged for install', () => {
  assert.equal(core.isStaged('.agents/hooks.json'), false);
  assert.equal(core.isStaged('.claude/settings.json'), false);
  assert.equal(core.isStaged('.claude/hooks/athanor-guard.mjs'), false);
});
