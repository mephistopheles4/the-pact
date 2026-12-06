// The shared guard (spec 0007 S8): the rule table, the guard's matching, each
// harness's wrapper run through the rendered hook's exact command, the failures
// it answers closed (C12 to C14), and the hooks file merge (C16). The install
// that writes them is in guard-install.test.mjs. The script and wrappers under
// test are pact/guard/.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import * as core from '../install-core.mjs';
import { check } from '../seam-a-core.mjs';
import { REPO } from './text.mjs';
import { tempDir, writeTree } from './tree.mjs';

const WIN = process.platform === 'win32';
const guard = await import(pathToFileURL(join(REPO, 'pact', 'guard', 'guard.mjs')).href);
const ALL = core.guardRules(['cleaner']);

// ------------------------------------------------------------ the rule table

const both = patterns => [...patterns.map(p => `Bash(${p})`), ...patterns.map(p => `PowerShell(${p})`)];

test('C11: the permission rules made from the table are, for each switch, the same text as before the table', () => {
  assert.deepEqual([...core.CLEANER_DENY], both(['git worktree remove *', 'git * worktree remove *', 'git branch -d *', 'git * branch -d *', 'git branch -D *', 'git * branch -D *', 'git branch --delete *', 'git * branch --delete *']));
  assert.deepEqual([...core.CLEANER_ASK], both(['*cleaner.mjs*remove*--override*']));
});

test('a rule whose switch is off is not in the table; the rendered table reads back as its rules', () => {
  assert.deepEqual(core.guardRules([]), []);
  assert.deepEqual([...new Set(core.guardRules(['cleaner']).map(r => r.switch))], ['cleaner']);
  assert.equal(new Set(core.GUARD_RULES.map(r => r.id)).size, core.GUARD_RULES.length);
  assert.deepEqual(guard.parseTable(core.guardTableText(ALL)), JSON.parse(JSON.stringify(ALL)));
  assert.deepEqual(guard.parseTable(core.guardTableText([])), []);
});

test('bad case: a table of any other shape is a table failure', () => {
  const good = { id: 'a', decision: 'deny', words: ['git'] };
  const bad = ['', '{', 'null', '[]', '{}', '{"rules": {}}', ...[
    null,
    { ...good, id: 'A B' },
    { ...good, id: undefined },
    { ...good, decision: 'allow' },
    { ...good, words: [] },
    { ...good, words: [''] },
    { ...good, words: ['*', 'git'] },
    { ...good, words: ['git', '*'] },
    { ...good, words: 'git' },
    { ...good, words: undefined },
    { ...good, contains: ['x'] },
    { id: 'a', decision: 'ask', contains: [1] },
  ].map(r => JSON.stringify({ rules: [r] }))];
  for (const text of bad) assert.throws(() => guard.parseTable(text), { code: 'table' }, text);
});

// ------------------------------------------------------------ matching

// One command per rule that it, and no earlier rule, denies or asks.
const ONE = {
  'worktree-remove': 'git worktree remove ../w',
  'worktree-remove-after-options': 'git -C /r worktree remove ../w',
  'branch-d': 'git branch -d old',
  'branch-d-after-options': 'git -C /r branch -d old',
  'branch-force-d': 'git branch -D old',
  'branch-force-d-after-options': 'git -c a=b branch -D old',
  'branch-delete': 'git branch --delete old',
  'branch-delete-after-options': 'git --no-pager branch --delete old',
  'cleaner-override': 'node ~/.pact/tools/cleaner.mjs remove w1 --override dirty',
  'pass-cli': 'pass-cli item list',
  'pass-cli-exe': 'pass-cli.exe item list',
  'signet-token': 'printenv PROTON_PASS_PERSONAL_ACCESS_TOKEN',
  'signet-folder': 'ls ~/.local/share/the-pact-signet',
  'signet-store': 'security find-generic-password -a the-pact -s the-pact/signet/claude/token -w',
  'signet-setup': 'node ~/.pact/tools/signet.mjs setup',
  'signet-keystore': 'node ~/.pact/tools/keystore.mjs',
  'identity-keystore': 'node ~/.pact/tools/keystore.mjs',
};
// The guard reads `pass-cli.exe` as the program pass-cli, so the plain rule meets it first; the .exe rule is Claude Code's.
const MET_BY = { 'pass-cli-exe': 'pass-cli' };

test('each rule of the table is met by its command, with its switch on', () => {
  // The identity rows (PACT-186) carry a harness, so judge skips them; their own cases are below.
  const judged = core.GUARD_RULES.filter(r => !r.harness);
  assert.deepEqual(Object.keys(ONE), judged.map(r => r.id));
  for (const r of judged) assert.deepEqual(guard.judge(ONE[r.id], core.guardRules([r.switch])), { decision: r.decision, id: MET_BY[r.id] ?? r.id }, ONE[r.id]);
});

test('a command behind quotes, wrappers, separators, paths or either shell\'s continuation is met', () => {
  for (const command of [
    'cd repo && git worktree remove w',
    'ls; git worktree remove w',
    'true || git worktree remove w',
    'ls | git worktree remove w',
    'ls & git worktree remove w',
    'ls\ngit worktree remove w',
    '"git" \'worktree\' remove w',
    'env -u NODE_OPTIONS git worktree remove w',
    'env --unset X -i git worktree remove w',
    'A=1 B=2 git worktree remove w',
    '$x = git worktree remove w',
    'time git worktree remove w',
    'call git worktree remove w',
    '& git worktree remove w',
    'timeout 30s git worktree remove w',
    'mise x -- git worktree remove w',
    'mise exec node@24 git worktree remove w',
    '/usr/bin/git worktree remove w',
    'C:\\tools\\Git\\git.exe worktree remove w',
    'GIT.EXE worktree remove w',
    'echo $(git worktree remove w)',
    '{ git worktree remove w; }',
    'git worktree \\\nremove w',
    'git worktree `\nremove w',
    'Set-Location "C:\\x\\"; git worktree remove w',
    "<# don't #> git worktree remove w",
    "# it's fine\ngit worktree remove w",
    "cat <<'EOF'\ntext\nEOF\ngit worktree remove w",
    '<<Q\nB\n<<B\ngit worktree remove w',
    'git worktree remove',
  ]) assert.equal(guard.judge(command, ALL)?.decision, 'deny', command);
  for (const command of ['npx git worktree remove w', 'npx -y git worktree remove w', 'git.cmd worktree remove w']) assert.equal(guard.judge(command, ALL)?.id, 'worktree-remove', command);
});

test('a command no rule matches gets no answer, words inside data included', () => {
  for (const command of [
    '',
    'git status',
    'git worktree list',
    'git worktree add ../w',
    'git branch -a',
    'git branch --list -dx',
    'legit worktree remove w',
    'git worktreeremove w',
    'echo git worktree remove w',
    'echo "git worktree remove w"',
    'git commit -m "x; git worktree remove w"',
    "git commit -F - <<'EOF'\ngit worktree remove w\nEOF",
    '$m = @"\nsay \\"\ngit worktree remove w\n"@',
    'ls # git worktree remove w',
    'claude rmx 1',
    // PACT-177: a session's own `claude rm` meets no rule of the pact's (ADR 0188).
    'claude rm 1a2b',
    'npx claude rm 1',
    'claude.cmd rm 1',
    'claude "stop the build"',
    'node cleaner.mjs show --override',
    'claude --bg "please stop here"',
  ]) assert.equal(guard.judge(command, ALL), null, command);
});

test('a deny anywhere beats an ask, and with a switch off its commands pass', () => {
  assert.deepEqual(guard.judge(`${ONE['cleaner-override']} && ${ONE['worktree-remove']}`, [...ALL].reverse()), { decision: 'deny', id: 'worktree-remove' }, 'with the ask ahead of the deny in the table');
  assert.equal(guard.judge(ONE['worktree-remove'], core.guardRules([])), null);
});

// PACT-116 C5, widened by spec 0026 S10.5
test('every guard rule hangs on the cleaner, signet or agent identity, and none stops, kills or respawns a session or the daemon', () => {
  assert.deepEqual([...new Set(core.GUARD_RULES.map(r => r.switch))], ['cleaner', 'signet', 'agent-identity']);
  for (const command of ['claude stop 1a2b', 'claude kill 1a2b', 'claude daemon stop now', 'claude respawn 1a2b']) assert.equal(guard.judge(command, core.GUARD_RULES), null, command);
});

/** Whether Claude Code's permission rule, `Bash(...)` or `PowerShell(...)`, holds the command: `*` stands for any text. */
const permits = (rule, command) => new RegExp(`^${/^(?:Bash|PowerShell)\((.*)\)$/s.exec(rule)[1].split('*').map(p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 's').test(command);

// Spec 0026 S10.5: the bad case for signet's rule family.
test('bad case: with signet on, a direct pass-cli call is denied by Claude Code\'s rules and by rules.json; off, no signet rule renders; a reason holding setup, and this repo\'s own key store, pass', t => {
  const view = 'pass-cli item view --vault-name V --item-title T';
  const reason = 'node ~/.pact/tools/signet.mjs run --reason "PACT-9: setup db" -- x';
  const setup = 'node ~/.pact/tools/signet.mjs setup';
  const table = join(tempDir(t, 'pact-signet-rules-'), 'rules.json');
  writeFileSync(table, core.guardTableText(core.guardRules(['signet'])));
  const denies = command => ({ claude: core.SWITCH_DENY.signet.some(r => permits(r, command)), guard: guard.answer(command, pathToFileURL(table))?.decision === 'deny' });
  assert.deepEqual(denies(view), { claude: true, guard: true });
  assert.deepEqual(denies(setup), { claude: true, guard: true });
  assert.deepEqual(denies(reason), { claude: false, guard: false });
  // The installed key store is under .pact; this repo's own copy is not.
  assert.deepEqual(denies('node pact/tools/keystore.mjs'), { claude: false, guard: false });
  // Off: the guard's table and Claude Code's plan hold none of signet's rules.
  const others = ['cleaner', 'agent-identity'];
  assert.ok(!core.guardRules(others).some(r => r.switch === 'signet'));
  assert.equal(guard.judge(view, core.guardRules(others)), null);
  const plan = core.switchDenyPlan(core.readSettings('{}'), others, {});
  assert.ok(plan.add.length > 0, 'the other switches add their own');
  assert.ok(!plan.add.some(r => permits(r, view) || permits(r, setup)), plan.add.join('\n'));
});

test('a long adversarial command is judged well inside the hook\'s timeout', () => {
  const started = Date.now();
  for (const unit of ['mise x ', 'git * ', 'git ', '<< a ', '@\' ', '(', '"', 'a; ', 'env -u ', 'x && ']) guard.judge(unit.repeat(Math.floor(guard.COMMAND_MAX / unit.length)), ALL);
  assert.ok(Date.now() - started < 12_000, `${Date.now() - started} ms for ten commands of the largest size`);
});

test('the hook command names its script by full path: the wrapper with NODE_OPTIONS cleared, and on Windows the launcher through cmd.exe', () => {
  assert.equal(core.guardCommand({ script: "/home/o'x/.pact/guard/codex.mjs", platform: 'linux' }), "env -u NODE_OPTIONS node '/home/o'\\''x/.pact/guard/codex.mjs'");
  // One text for cmd and PowerShell (S8): the launcher beside the wrapper, its exit code passed on.
  const win = 'C:\\Windows\\System32\\cmd.exe /d /c call "C:\\Users\\a b\\.pact\\guard\\codex.cmd" ; exit $LASTEXITCODE';
  for (const systemRoot of ['C:\\Windows', 'C:\\WINDOWS', 'c:\\windows\\', undefined]) assert.equal(core.guardCommand({ script: 'C:\\Users\\a b\\.pact\\guard\\codex.mjs', platform: 'win32', systemRoot }), win, String(systemRoot));
});

test('bad case: a path the hook command can\'t carry refuses', () => {
  const rule = args => {
    try {
      core.guardCommand(args);
    } catch (e) {
      return e.rule;
    }
    return null;
  };
  // `$`, the backtick and the curly double quotes are PowerShell's, inside double quotes too.
  for (const c of ['"', '%', '!', '^', '&', '|', '<', '>', '\n', '$', '`', '\u201c', '\u201d', '\u201e']) assert.equal(rule({ script: `C:\\Users\\a ${c}b\\g.mjs`, platform: 'win32' }), 'hook-command-path', JSON.stringify(c));
  // PowerShell passes a path with no space unquoted, and cmd then splits or misreads these.
  for (const c of ['(', ')', ';', ',', '=']) {
    assert.equal(rule({ script: `C:\\Users\\a${c}b\\g.mjs`, platform: 'win32' }), 'hook-command-path', JSON.stringify(c));
    assert.equal(rule({ script: `C:\\Users\\a ${c}b\\g.mjs`, platform: 'win32' }), null, `with a space: ${c}`);
  }
  assert.equal(rule({ script: 'guard\\g.mjs', platform: 'win32' }), 'hook-command-path');
  assert.equal(rule({ script: 'C:\\g.mjs', platform: 'win32', systemRoot: 'C:\\Win dows' }), 'hook-command-path');
  assert.equal(rule({ script: 'guard/g.mjs', platform: 'linux' }), 'hook-command-path');
  assert.equal(rule({ script: '/a\nb/g.mjs', platform: 'linux' }), 'hook-command-path');
});

// ------------------------------------------------------------ the wrappers, through the exact command

/** A guard folder as the install leaves it, under a home with a space, parentheses and a letter outside ASCII in its name. */
function installed(t, rules = ALL) {
  const home = join(tempDir(t, 'pact-guard-'), 'a (b) hom\u00e9');
  const dir = join(home, '.pact', 'guard');
  mkdirSync(dir, { recursive: true });
  for (const name of core.GUARD_SCRIPTS) copyFileSync(join(REPO, 'pact', 'guard', `${name}.mjs`), join(dir, `${name}.mjs`));
  writeFileSync(join(dir, 'rules.json'), core.guardTableText(rules));
  if (WIN) for (const format of core.GUARD_FORMATS) writeFileSync(join(dir, `${format}.cmd`), core.guardLauncherText(format));
  const cwd = join(home, 'work');
  mkdirSync(cwd);
  return { home, dir, cwd };
}

const tool = (name, args) => ({ toolCall: { name, args }, stepIdx: 1 });
const CALLS = {
  codex: command => ({ session_id: 's', cwd: '/w', hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'u', tool_input: { command } }),
  antigravity: command => tool('run_command', { CommandLine: command, Cwd: '/w' }),
};
const typed = Input => tool('manage_task', { Action: 'send_input', Input, TaskId: 't' });

/** Windows PowerShell by its full path, so a case may empty PATH. */
const POWERSHELL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
/** The shell the cases run each harness's hook under on Windows: Windows PowerShell for Codex, whose own pwsh the shells case covers, and cmd for Antigravity. */
const SHELL = { claude: 'cmd', codex: POWERSHELL, antigravity: 'cmd' };

/** The hook run as the harness runs it: the rendered command's exact text, through the platform's shell, the call on standard input. */
function runHook(at, format, stdin, { env = {}, shell = SHELL[format], path, cwd = at.cwd } = {}) {
  const command = core.guardCommand({ script: join(at.dir, `${format}.mjs`), platform: process.platform, systemRoot: process.env.SystemRoot });
  const base = {};
  for (const [k, v] of Object.entries(process.env)) if (!['path', 'node_options', 'nodefaultcurrentdirectoryinexepath'].includes(k.toLowerCase())) base[k] = v;
  base.PATH = path ?? [dirname(process.execPath), process.env.PATH ?? process.env.Path].join(delimiter);
  const options = { cwd, input: typeof stdin === 'string' ? stdin : JSON.stringify(stdin), encoding: 'utf8', env: { ...base, ...env }, timeout: 60_000 };
  const r = !WIN ? spawnSync('/bin/sh', ['-c', command], options)
    : shell === 'cmd' ? spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${command}"`], { ...options, windowsVerbatimArguments: true })
      : spawnSync(shell, ['-NoProfile', '-Command', command], options);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** The format's wrapper run by node itself, past the hook command and its shell, the call on standard input. */
function runWrapper(at, format, call) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toLowerCase() !== 'node_options'));
  const r = spawnSync(process.execPath, [join(at.dir, `${format}.mjs`)], { cwd: at.cwd, input: JSON.stringify(call), encoding: 'utf8', env, timeout: 60_000 });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

const SILENT = { code: 0, stdout: '', stderr: '' };
/** The answer in the harness's own deny shape, with `reason`. */
function denied(r, format, reason, decision = 'deny') {
  if (format === 'codex') {
    assert.equal(r.code, 2, JSON.stringify(r));
    assert.equal(r.stderr.trim(), reason, JSON.stringify(r));
    assert.equal(r.stdout, '');
  } else if (format === 'claude') {
    assert.equal(r.code, 0, JSON.stringify(r));
    assert.deepEqual(JSON.parse(r.stdout), {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: decision,
        permissionDecisionReason: reason,
      },
    }, JSON.stringify(r));
    assert.equal(r.stderr, '');
  } else {
    assert.equal(r.code, 0, JSON.stringify(r));
    assert.deepEqual(JSON.parse(r.stdout), { decision, reason }, JSON.stringify(r));
  }
}
const ASK_CODEX = 'This needs the owner: ask them to run it in a terminal.';
const failure = code => `The pact's guard failed (${code}); run the pact's dry run.`;
const blocks = id => `The pact's guard blocks this command (rule ${id}).`;
const asksOwner = id => `The pact's guard asks the owner before this command (rule ${id}).`;

for (const format of core.GUARD_FORMATS) {
  test(`C12, C13: ${format} answers each rule's command in its own shape, and nothing for another command`, t => {
    const at = installed(t);
    const answered = (got, r) => {
      if (r.decision === 'deny') denied(got, format, blocks(r.id));
      else if (format === 'codex') denied(got, format, ASK_CODEX);
      else denied(got, format, `The pact's guard asks the owner before this command (rule ${r.id}).`, 'force_ask');
    };
    // Two rules go through the hook, one of each decision: worktree-remove (deny) and cleaner-override (ask). Every other rule
    // of the table goes to the wrapper by node alone, with no shell to start, so a wrapper that answers one rule differently is still caught.
    const hooked = ['worktree-remove', 'cleaner-override'].map(id => core.GUARD_RULES.find(x => x.id === id));
    for (const r of hooked) answered(runHook(at, format, CALLS[format](ONE[r.id])), r);
    for (const r of ALL.filter(x => !hooked.includes(x))) answered(runWrapper(at, format, CALLS[format](ONE[r.id])), r);
    // The tokenizer's cases reach the guard whole through the hook: later lines, continuations, quotes.
    for (const command of ['ls\ngit worktree remove w', 'git worktree \\\nremove w', 'git worktree `\nremove w', "cat <<'EOF'\ntext\nEOF\ngit worktree remove w", '"git" \'worktree\' remove "w x"']) denied(runHook(at, format, CALLS[format](command)), format, blocks('worktree-remove'));
    for (const command of ['git status', 'git commit -m "x; git worktree remove w"', "git commit -F - <<'EOF'\ngit worktree remove w\nEOF"]) assert.deepEqual(runHook(at, format, CALLS[format](command)), SILENT, command);
  });

  // #PACT-121 #PACT-119 C2, C11
  test(`C14: ${format} denies, never allows, on a broken guard, table or call, and shows nothing of the call`, t => {
    const SECRET = 'SECRET_TOKEN_abc123';
    const call = CALLS[format](`git status ${SECRET}`);
    const check = (r, code) => {
      denied(r, format, failure(code));
      assert.doesNotMatch(`${r.stdout}${r.stderr}`, new RegExp(SECRET));
    };
    const at = installed(t);
    for (const bad of ['', `{ ${SECRET}`]) check(runHook(at, format, bad), 'input');
    const other = format === 'codex' ? 'antigravity' : 'codex';
    for (const bad of [null, {}, CALLS[other](`git worktree remove ${SECRET}`), JSON.parse(JSON.stringify(call).replace(/"(Bash|run_command)"/, '"other"')), CALLS[format](['git', SECRET])]) check(runHook(at, format, JSON.stringify(bad)), 'call');
    check(runHook(at, format, CALLS[format](`${SECRET} ${'x'.repeat(guard.COMMAND_MAX)}`)), 'size');
    check(runHook(at, format, `${SECRET}${' '.repeat(9 * 1024 * 1024)}`), 'size');

    const table = join(at.dir, 'rules.json');
    writeFileSync(table, `{"rules": [${SECRET}`);
    check(runHook(at, format, call), 'table');
    rmSync(table);
    check(runHook(at, format, call), 'table');
    writeFileSync(table, core.guardTableText(ALL));

    const script = join(at.dir, 'guard.mjs');
    const plant = (text, code) => {
      writeFileSync(script, text);
      check(runHook(at, format, call), code);
    };
    plant(`export function answerCall( ${SECRET}`, 'guard');
    plant(`throw new Error('${SECRET}');`, 'guard');
    plant(`export function answerCall() { throw new Error('${SECRET}'); }`, 'internal');
    plant(`export function answerCall() { throw Object.assign(new Error('x'), { code: '${SECRET}' }); }`, 'internal');
    plant(`export function answerCall() { throw Object.assign(new Error('${SECRET}'), { code: 'pin' }); }`, 'pin');
    plant(`export function answerCall() { return { decision: '${SECRET}' }; }`, 'internal');
    plant(`export function answerCall() { process.nextTick(() => { throw new Error('${SECRET}'); }); return null; }`, 'internal');
    plant(`export function answerCall() { Promise.reject(new Error('${SECRET}')); return null; }`, 'internal');
    rmSync(script);
    check(runHook(at, format, call), 'guard');
  });

  test(`C14: ${format} still denies with an inherited NODE_OPTIONS that would crash node`, t => {
    const at = installed(t);
    const env = { NODE_OPTIONS: `--require=${join(at.home, 'missing.cjs')}` };
    const bare = spawnSync(process.execPath, ['-e', '0'], { env: { ...process.env, ...env }, encoding: 'utf8' });
    assert.notEqual(bare.status, 0, 'the planted option does crash node');
    denied(runHook(at, format, CALLS[format](ONE['worktree-remove']), { env }), format, blocks('worktree-remove'));
    denied(runHook(at, format, '{', { env }), format, failure('input'));
  });
}

test('C12: antigravity judges a line typed into a running program as it judges a command', t => {
  const at = installed(t, ALL);
  const run = call => runHook(at, 'antigravity', call);
  denied(run(typed('git worktree remove w\n')), 'antigravity', blocks('worktree-remove'));
  denied(run(typed('ls\ngit branch -D old\n')), 'antigravity', blocks('branch-force-d'));
  denied(run(typed('node cleaner.mjs remove --override x\n')), 'antigravity', `The pact's guard asks the owner before this command (rule cleaner-override).`, 'force_ask');
  assert.deepEqual(run(typed('git status\n')), SILENT);
  denied(run(tool('send_command_input', { CommandId: 'c', Input: 'git worktree remove w\n' })), 'antigravity', blocks('worktree-remove'));
  // The actions agy lists that type nothing get no answer, whatever else they carry.
  for (const Action of ['list', 'status', 'kill']) assert.deepEqual(run(tool('manage_task', { Action, TaskId: 't', Input: 'git worktree remove w' })), SILENT, Action);
});

test('bad case: antigravity denies a typed line it cannot judge, and a read tool it no longer meets', t => {
  const at = installed(t, ALL);
  for (const call of [tool('manage_task', {}), tool('manage_task', { Action: 1 }), tool('manage_task', { Action: 'Send_Input', Input: 'ls' }), tool('manage_task', { Action: 'write', TaskId: 't' }), tool('manage_task', { Action: 'send_input' }), tool('manage_task', { Action: 'send_input', Input: ['x'] }), tool('view_file', { AbsolutePath: '/x' }), tool('read_file', { Path: '/x' }), tool('send_command_input', { CommandId: 'c' }), tool('write_to_file', { TargetFile: 'x' })]) {
    denied(runHook(at, 'antigravity', call), 'antigravity', failure('call'));
  }
  denied(runHook(at, 'antigravity', typed('x'.repeat(guard.COMMAND_MAX + 1))), 'antigravity', failure('size'));
  rmSync(join(at.dir, 'rules.json'));
  denied(runHook(at, 'antigravity', typed('ls\n')), 'antigravity', failure('table'));
});

test('C12: on Windows a node or cmd planted in the working folder never runs', { skip: !WIN && 'cmd.exe\'s current-folder lookup is Windows\'s' }, t => {
  const at = installed(t);
  const marker = join(at.cwd, 'planted.txt');
  // The planted file names the marker beside itself: cmd would misread the home's letter outside ASCII.
  for (const name of ['node.cmd', 'node.bat', 'cmd.cmd', 'cmd.bat']) writeFileSync(join(at.cwd, name), '@echo ran> "%~dp0planted.txt"\r\n');
  denied(runHook(at, 'codex', CALLS.codex(ONE['worktree-remove'])), 'codex', blocks('worktree-remove'));
  assert.equal(existsSync(marker), false, 'nothing planted ran');
  // Without the defence a bare node in that folder is the planted one, so this test can fail.
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.toLowerCase() === 'nodefaultcurrentdirectoryinexepath') delete env[k];
  spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', 'node -e 0'], { cwd: at.cwd, env });
  assert.equal(existsSync(marker), true, 'the planted node runs when nothing stops it');
});

const winOnly = { skip: !WIN && 'the launcher is Windows\'s' };

test('C12: on Windows each shell a harness may use passes the wrapper\'s answer on', winOnly, t => {
  const at = installed(t);
  assert.equal(spawnSync('pwsh.exe', ['-NoProfile', '-Command', 'exit 0']).status, 0, 'this test needs PowerShell 7 (pwsh.exe) on PATH');
  // The other tests run each format under its harness's own shell; here, every other one.
  for (const format of core.GUARD_FORMATS) {
    for (const shell of ['cmd', POWERSHELL, 'pwsh.exe'].filter(s => s !== SHELL[format])) {
      denied(runHook(at, format, CALLS[format](ONE['worktree-remove']), { shell }), format, blocks('worktree-remove'));
      assert.deepEqual(runHook(at, format, CALLS[format]('git status'), { shell }), SILENT, `${shell} ${format}`);
    }
  }
});

test('C14: on Windows a launcher whose wrapper can\'t run, or ends any other way, denies', winOnly, t => {
  const at = installed(t);
  // No node on PATH, with an inherited ERRORLEVEL that would read as success.
  const none = { path: join(process.env.SystemRoot, 'System32'), env: { ERRORLEVEL: '0' } };
  const crashes = () => {
    for (const format of core.GUARD_FORMATS) writeFileSync(join(at.dir, `${format}.mjs`), 'process.exit(1);\n');
    return { env: { ERRORLEVEL: '0' } };
  };
  for (const how of [() => none, crashes]) {
    const options = how();
    for (const format of core.GUARD_FORMATS) {
      const r = runHook(at, format, CALLS[format]('git status SECRET_TOKEN_abc123'), options);
      assert.doesNotMatch(`${r.stdout}${r.stderr}`, /SECRET_TOKEN_abc123/, 'nothing of the call is shown');
      // cmd may print its own line above the launcher's, so the reason is the last one.
      if (format === 'codex') assert.deepEqual([r.code, r.stderr.trim().split(/\r?\n/).at(-1)], [2, failure('launch')], JSON.stringify(r));
      else denied(r, format, failure('launch'));
    }
  }
});

// ------------------------------------------------------------ the hooks file merge

const COMMAND = "env -u NODE_OPTIONS node '/home/u/.pact/guard/codex.mjs'";
const want = (format, command = COMMAND) => ({ format, group: core.guardGroup(format, command) });
const read = text => core.readSettings(text);
const shown = m => JSON.parse(core.settingsText(m));
const OWNER = { matcher: '^Bash$', hooks: [{ type: 'command', command: 'echo mine', timeout: 5 }] };
const entry = (command, extra = { statusMessage: 'pact-guard' }) => ({ matcher: '^Bash$', hooks: [{ type: 'command', command, timeout: 15, ...extra }] });

test('C16: the merge adds the pact\'s group beside the person\'s, in each harness\'s shape, with a 15 s timeout', () => {
  const codex = core.guardMerge(read(JSON.stringify({ description: 'd', hooks: { PreToolUse: [OWNER], Stop: [OWNER] } })), { want: [want('codex')] });
  assert.deepEqual(shown(codex.merged), { description: 'd', hooks: { PreToolUse: [OWNER, entry(COMMAND)], Stop: [OWNER] } });
  assert.deepEqual([codex.changed, codex.added], [true, ['codex']]);
  const ag = core.guardMerge(read('{"lint": {"PostToolUse": []}}'), { want: [want('antigravity', 'x')] });
  assert.deepEqual(shown(ag.merged), { lint: { PostToolUse: [] }, 'pact-guard': { PreToolUse: [{ matcher: 'run_command|manage_task|send_command_input', hooks: [{ type: 'command', command: 'x', timeout: 15 }] }] } });
  assert.deepEqual(shown(core.guardMerge(new Map(), { want: [want('codex')] }).merged), { hooks: { PreToolUse: [entry(COMMAND)] } });
});

test('C15, C16: a merge over its own result changes nothing; a changed command is replaced where it sat', () => {
  const first = core.guardMerge(read(JSON.stringify({ hooks: { PreToolUse: [OWNER] } })), { want: [want('codex')] });
  const again = core.guardMerge(first.merged, { drop: [want('codex')], want: [want('codex')] });
  assert.deepEqual([again.changed, again.added], [false, []]);
  // A hook the person put inside the pact's group stays there, and the pact's entry is not new.
  const inside = { matcher: '^Bash$', hooks: [entry(COMMAND).hooks[0], { type: 'command', command: 'echo inside' }] };
  const shared = core.guardMerge(read(JSON.stringify({ hooks: { PreToolUse: [inside, OWNER] } })), { drop: [want('codex')], want: [want('codex')] });
  assert.deepEqual([shared.changed, shared.added, shared.warnings], [false, [], []]);
  // Held twice, or under another matcher, it is not in place: one group under the pact's matcher, and new.
  for (const list of [[entry(COMMAND), entry(COMMAND)], [{ ...entry(COMMAND), matcher: 'x' }]]) {
    const fixed = core.guardMerge(read(JSON.stringify({ hooks: { PreToolUse: list } })), { drop: [want('codex')], want: [want('codex')] });
    assert.deepEqual([shown(fixed.merged).hooks.PreToolUse, fixed.added], [[entry(COMMAND)], ['codex']], JSON.stringify(list));
  }
  const moved = shown(first.merged);
  moved.hooks.PreToolUse.push(OWNER);
  const next = core.guardMerge(read(JSON.stringify(moved)), { drop: [want('codex')], want: [want('codex', 'new')] });
  assert.deepEqual(shown(next.merged).hooks.PreToolUse, [OWNER, entry('new'), OWNER]);
  assert.deepEqual(next.added, ['codex']);
});

test('C16: removing takes only the pact\'s hook, and the keys the removal emptied', () => {
  const shared = { matcher: '^Bash$', hooks: [...OWNER.hooks, entry(COMMAND).hooks[0]] };
  const kept = core.guardMerge(read(JSON.stringify({ hooks: { PreToolUse: [shared] } })), { drop: [want('codex')] });
  assert.deepEqual(shown(kept.merged), { hooks: { PreToolUse: [OWNER] } });
  const alone = core.guardMerge(read(JSON.stringify({ x: 1, hooks: { PreToolUse: [entry(COMMAND)] } })), { drop: [want('codex')] });
  assert.deepEqual(shown(alone.merged), { x: 1 });
  assert.deepEqual(alone.added, []);
  const ag = core.guardMerge(core.guardMerge(new Map(), { want: [want('antigravity')] }).merged, { drop: [want('antigravity')] });
  assert.deepEqual(shown(ag.merged), {});
  // Nothing of the pact's there, or a list of another shape: nothing changes.
  for (const text of ['{}', '{"hooks": {"PreToolUse": "x"}}', JSON.stringify({ hooks: { PreToolUse: [OWNER] } })]) assert.equal(core.guardMerge(read(text), { drop: [want('codex')] }).changed, false, text);
});

test('bad case: a hook can\'t go into a PreToolUse of another shape; a look-alike and a switched-off group draw a warning', () => {
  for (const text of ['{"hooks": []}', '{"hooks": {"PreToolUse": {}}}']) assert.throws(() => core.guardMerge(read(text), { want: [want('codex')] }), { rule: 'hooks-shape' }, text);
  const mine = entry(COMMAND, { statusMessage: 'pact-guard', async: true });
  const near = core.guardMerge(read(JSON.stringify({ hooks: { PreToolUse: [mine] } })), { want: [want('codex')] });
  assert.deepEqual(shown(near.merged).hooks.PreToolUse, [mine, entry(COMMAND)]);
  assert.match(near.warnings.join('\n'), /another hook there names the pact's codex\.mjs/);
  const off = core.guardMerge(read('{"pact-guard": {"enabled": false}}'), { want: [want('antigravity')] });
  assert.match(off.warnings.join('\n'), /runs unguarded/);
  assert.equal(shown(off.merged)['pact-guard'].enabled, false);
});

test('a recorded hook is found in the live file, and a changed or removed one is drift', () => {
  const [plan] = core.guardPlans([], [{ harness: 'codex', path: '.codex/hooks.json', format: 'codex', command: COMMAND }]);
  const merged = core.guardMerge(new Map(), plan).merged;
  // The entries as the record keeps them: written as JSON and read back.
  const recorded = JSON.parse(core.recordText({ commit: 'c', digest: null, harnesses: [], userHash: null, blockHashes: new Map(), files: new Map(), entries: core.guardEntries(plan, () => 'h'), gateNow: new Map() }));
  const { entries } = core.parseRecord(JSON.stringify(recorded));
  assert.deepEqual(entries, [{ harness: 'codex', path: '.codex/hooks.json', key: 'guard.codex', value: entry(COMMAND), sha256: 'h' }]);
  const [last] = core.guardPlans(entries, []);
  assert.deepEqual(core.guardDrift(last, merged), []);
  for (const text of ['{}', JSON.stringify({ hooks: { PreToolUse: [entry('other')] } }), JSON.stringify({ hooks: { PreToolUse: [{ ...entry(COMMAND), matcher: 'x' }] } })]) assert.equal(core.guardDrift(last, read(text)).length, 1, text);
});

test('bad case: the install writes a hooks file only at a plain path outside the neutral home, through no link', () => {
  const none = () => false;
  assert.equal(core.guardPathReason('.codex/hooks.json', none), null);
  for (const rel of ['../x.json', '/etc/x.json', '.pact/hooks.json', '.PACT/x.json', 'a\\b.json', 'C:/x.json', '.codex/auth.json', '.ssh/hooks.json', '.codex/config.toml']) assert.equal(core.guardPathReason(rel, none), 'unsafe path', rel);
  assert.equal(core.guardPathReason('.codex/hooks.json', () => true), 'path through a link');
});

// ------------------------------------------------------------ seam A's guard part

const seam = (t, files, harness) => {
  const root = tempDir(t, 'pact-seam-');
  writeTree(root, files);
  return check([root, '--commands', 'none', '--tools', 'none', '--compact', 'off', '--harness', harness]).lines;
};
const GUARD_STAGE = Object.fromEntries(core.GUARD_SCRIPTS.map(n => [`pact/guard/${n}.mjs`, '// x\n']));
const guardFails = lines => lines.filter(l => /\bguard-(path|file-name|not-in-pact)\b/.test(l)).map(l => /guard-(path|file-name|not-in-pact)/.exec(l)[0]);

test('bad case: seam A refuses a guard file it does not list, one in a subfolder, and a missing one while a harness takes the guard', t => {
  assert.deepEqual(guardFails(seam(t, GUARD_STAGE, 'codex:guard')), []);
  assert.deepEqual(guardFails(seam(t, { ...GUARD_STAGE, 'pact/guard/other.mjs': 'x\n' }, 'none')), ['guard-file-name']);
  assert.deepEqual(guardFails(seam(t, { ...GUARD_STAGE, 'pact/guard/rules.json': '{}\n' }, 'none')), ['guard-file-name']);
  assert.deepEqual(guardFails(seam(t, { ...GUARD_STAGE, 'pact/guard/sub/guard.mjs': 'x\n' }, 'none')), ['guard-path']);
  const { 'pact/guard/codex.mjs': _, ...short } = GUARD_STAGE;
  assert.deepEqual(guardFails(seam(t, short, 'codex:guard')), ['guard-not-in-pact']);
  assert.deepEqual(guardFails(seam(t, short, 'codex:none')), []);
});

// ------------------------------------------------------------ PACT-120: identity guard core (Spec 0010 S3)

function makePinFixture(t, { apps = { codex: { app_id: 11, slug: 'my-codex-app', bot_login: 'my-codex-app[bot]', bot_id: 22 }, antigravity: { app_id: 12, slug: 'my-ag-app', bot_login: 'my-ag-app[bot]', bot_id: 23 }, claude: { app_id: 13, slug: 'my-claude-app', bot_login: 'my-claude-app[bot]', bot_id: 24 } }, owner = { login: 'OwnerLogin', id: 99 }, withGitconfigs = ['codex', 'antigravity', 'claude'] } = {}) {
  const home = tempDir(t, 'pact-id-');
  const pactDir = join(home, '.pact');
  const guardDir = join(pactDir, 'guard');
  mkdirSync(guardDir, { recursive: true });
  const tableFile = join(guardDir, 'rules.json');
  const pinFile = join(pactDir, 'github.json');
  writeFileSync(tableFile, JSON.stringify({ rules: ALL, identity: { enabled: true, posterOn: true } }));
  writeFileSync(pinFile, JSON.stringify({ owner, apps }));
  for (const p of withGitconfigs) writeFileSync(join(pactDir, `gh-app-${p}.gitconfig`), '[credential]\n\thelper = ""\n');
  return { home, pactDir, guardDir, tableFile, pinFile };
}

function makeGitRepo(t, { remoteUrl = 'https://github.com/OwnerLogin/my-repo.git', extraConfig = '', worktreeConfig = null, linked = false } = {}) {
  const root = tempDir(t, 'pact-repo-');
  const work = join(root, 'repo');
  mkdirSync(work, { recursive: true });
  const baseCfg = `${remoteUrl ? `[remote "origin"]\n\turl = ${remoteUrl}\n` : ''}${extraConfig}`;
  if (!linked) {
    mkdirSync(join(work, '.git'));
    writeFileSync(join(work, '.git', 'config'), baseCfg);
  } else {
    const common = join(root, 'main-git');
    const wt = join(common, 'worktrees', 'wt1');
    mkdirSync(wt, { recursive: true });
    writeFileSync(join(work, '.git'), `gitdir: ${wt}\n`);
    writeFileSync(join(wt, 'commondir'), '../..\n');
    writeFileSync(join(common, 'config'), baseCfg);
    if (worktreeConfig !== null) writeFileSync(join(wt, 'config.worktree'), worktreeConfig);
  }
  return { root, work };
}

/**
 * PACT-187 T4b S5.3: every identity deny a case asserts with the parser on (an id starting identity-gh or
 * identity-git, or an identity-env-* row's) goes through this helper, which asserts it and records the case for C5,
 * the file's last test, to replay from the rows alone. `ask` runs the case on its own fixture; `opts` are the
 * options C5 passes to rowsOnlyHome (the table's posterOn). The replay keeps only the command, the shell and posterOn,
 * and drops the fixture's env, platform and cwd, so an entry's T4B_LOOSENED label can name a different cause than the
 * one that made the parser refuse; the replay still fails closed, since a case the rows allow must be named.
 * @param {string} command @param {string | undefined} shell @param {string | null} id null: any identity id
 * @param {() => any} ask @param {{ posterOn?: boolean }} [opts]
 */
function parserDenies(command, shell, id, ask, opts = {}) {
  const r = ask();
  assert.equal(r?.decision, 'deny', `${shell ?? 'either shell'}: ${command}`);
  if (id) assert.equal(r.id, id, command);
  else assert.match(r.id, /^identity-/, command);
  PARSER_DENIES.push({ command, shell, id: r.id, opts });
  return r;
}
/** @type {{ command: string, shell: string | undefined, id: string, opts: { posterOn?: boolean } }[]} */
const PARSER_DENIES = [];

// #PACT-120 #PACT-119 C1
test('C1: parseTableDoc validates optional identity block strictly while parseTable stays backwards-compatible', () => {
  const baseRules = JSON.parse(JSON.stringify(ALL));
  const plain = JSON.stringify({ rules: baseRules });
  const withId = JSON.stringify({ rules: baseRules, identity: { enabled: true, posterOn: false } });
  assert.deepEqual(guard.parseTableDoc(plain), { rules: baseRules, identity: null });
  assert.deepEqual(guard.parseTableDoc(withId), { rules: baseRules, identity: { enabled: true, posterOn: false } });
  assert.deepEqual(guard.parseTable(withId), baseRules);

  const badDocs = [
    '[]',
    'null',
    JSON.stringify({ rules: baseRules, extra: 1 }),
    JSON.stringify({ identity: { enabled: true, posterOn: true } }),
    JSON.stringify({ rules: [{ id: 'bad', decision: 'allow', words: ['git'] }], identity: { enabled: true, posterOn: true } }),
    JSON.stringify({ rules: baseRules, identity: null }),
    JSON.stringify({ rules: baseRules, identity: [] }),
    JSON.stringify({ rules: baseRules, identity: {} }),
    JSON.stringify({ rules: baseRules, identity: { enabled: true } }),
    JSON.stringify({ rules: baseRules, identity: { enabled: false, posterOn: true } }),
    JSON.stringify({ rules: baseRules, identity: { enabled: true, posterOn: 'yes' } }),
    JSON.stringify({ rules: baseRules, identity: { enabled: true, posterOn: true, extra: 1 } }),
  ];
  for (const text of badDocs) assert.throws(() => guard.parseTableDoc(text), { code: 'table' }, text);
  assert.throws(() => guard.answerCall({ command: 'ls', provider: 'codex', shell: 'zsh' }), { code: 'call' });
});

// #PACT-120 #PACT-119 C2
test('C2: runtime pin gate reads lazily relative to tableFile and enforces readPin schema plus gitconfig file checks', async t => {
  const { symlinkSync } = await import('node:fs');
  const fx = makePinFixture(t);
  const repo = makeGitRepo(t);

  // Disabled identity passes through even if pin is corrupt.
  const offTable = join(fx.guardDir, 'rules-off.json');
  writeFileSync(offTable, JSON.stringify({ rules: ALL }));
  writeFileSync(fx.pinFile, '{corrupt');
  assert.equal(guard.answerCall({ command: 'gh pr create -t x -b y', provider: 'codex', cwd: repo.work, canOverwrite: false, env: {}, tableFile: offTable }), null);

  // Lazy read: non-candidate commands pass without reading corrupt pin (including claude non-candidate commands).
  for (const cmd of ['ls -la', 'git status', 'git --version', 'git --help', 'node fix.mjs']) {
    assert.equal(guard.answerCall({ command: cmd, provider: 'codex', cwd: repo.work, canOverwrite: false, env: {}, tableFile: fx.tableFile }), null, cmd);
    assert.equal(guard.answerCall({ command: cmd, provider: 'claude', cwd: repo.work, canOverwrite: false, env: {}, tableFile: fx.tableFile }), null, `claude:${cmd}`);
  }

  // Candidate commands fail closed on corrupt, BOM, oversize, non-file URL, or schema-invalid pin (including claude git writes).
  assert.throws(() => guard.answerCall({ command: 'gh pr create -t x -b y', provider: 'codex', cwd: repo.work, canOverwrite: false, env: {}, tableFile: fx.tableFile }), { code: 'pin' });
  assert.throws(() => guard.answerCall({ command: 'git commit -m x', provider: 'codex', cwd: repo.work, canOverwrite: false, env: {}, tableFile: fx.tableFile }), { code: 'pin' });
  assert.throws(() => guard.answerCall({ command: 'git commit -m x', provider: 'claude', cwd: repo.work, canOverwrite: false, env: {}, tableFile: fx.tableFile }), { code: 'pin' });
  assert.throws(() => guard.answerCall({ command: 'env -S "ls"', provider: 'codex', cwd: repo.work, canOverwrite: false, env: {}, tableFile: fx.tableFile }), { code: 'pin' });

  const goodPin = { owner: { login: 'OwnerLogin', id: 99 }, apps: { codex: { app_id: 11, slug: 'my-codex-app', bot_login: 'my-codex-app[bot]', bot_id: 22 } } };
  const badPins = [
    `\ufeff${JSON.stringify(goodPin)}`,
    `${JSON.stringify(goodPin)}${' '.repeat(65537)}`,
    JSON.stringify({ ...goodPin, extra: 1 }),
    JSON.stringify({ owner: { login: 123, id: 99 }, apps: goodPin.apps }),
    JSON.stringify({ owner: { login: 'OwnerLogin', id: 0 }, apps: goodPin.apps }),
    JSON.stringify({ owner: { login: '-bad', id: 99 }, apps: goodPin.apps }),
    JSON.stringify({ owner: goodPin.owner, apps: { other: goodPin.apps.codex } }),
    JSON.stringify({ owner: goodPin.owner, apps: { codex: { app_id: 11, slug: 'BadCase', bot_login: 'BadCase[bot]', bot_id: 22 } } }),
    JSON.stringify({ owner: goodPin.owner, apps: { codex: { app_id: 11, slug: 'my-codex-app', bot_login: 'wrong[bot]', bot_id: 22 } } }),
    JSON.stringify({ owner: goodPin.owner, apps: { codex: { app_id: 11, slug: 'my-codex-app', bot_login: 'my-codex-app[bot]', bot_id: 22, extra: 1 } } }),
  ];
  for (const text of badPins) {
    writeFileSync(fx.pinFile, text);
    assert.throws(() => guard.answerCall({ command: 'git commit -m x', provider: 'codex', cwd: repo.work, canOverwrite: false, env: {}, tableFile: fx.tableFile }), { code: 'pin' });
  }
  assert.throws(() => guard.answerCall({ command: 'git commit -m x', provider: 'codex', cwd: repo.work, canOverwrite: false, env: {}, tableFile: fx.tableFile, pinFile: new URL('https://example.com/p.json') }), { code: 'pin' });

  // Symlink/junction pin fails closed with pin.
  rmSync(fx.pinFile);
  const pinTarget = join(fx.home, 'real.json');
  writeFileSync(pinTarget, JSON.stringify(goodPin));
  try {
    symlinkSync(pinTarget, fx.pinFile, 'file');
  } catch (e) {
    if (e.code !== 'EPERM') throw e;
    symlinkSync(join(fx.home, 'gone'), fx.pinFile, 'junction');
  }
  assert.throws(() => guard.answerCall({ command: 'git commit -m x', provider: 'codex', cwd: repo.work, canOverwrite: false, env: {}, tableFile: fx.tableFile }), { code: 'pin' });

  // Absent pinFile (ENOENT) passes through, and unpinned provider passes through.
  rmSync(fx.pinFile);
  assert.equal(guard.answerCall({ command: 'gh pr create -t x -b y', provider: 'codex', cwd: repo.work, canOverwrite: false, env: {}, tableFile: fx.tableFile }), null);
  writeFileSync(fx.pinFile, JSON.stringify(goodPin));
  assert.equal(guard.answerCall({ command: 'gh pr create -t x -b y', provider: 'antigravity', cwd: repo.work, canOverwrite: false, env: {}, tableFile: fx.tableFile }), null);

  // Missing or symlinked/junctioned gitconfig denies with identity-gitconfig BEFORE accepting GIT_CONFIG_GLOBAL.
  const cfgPath = join(fx.pactDir, 'gh-app-codex.gitconfig');
  rmSync(cfgPath);
  const envWithCfg = { GIT_CONFIG_GLOBAL: cfgPath.replaceAll('\\', '/'), HOME: fx.home };
  const missingRes = parserDenies('git commit -m x', undefined, 'identity-gitconfig', () => guard.answerCall({ command: 'git commit -m x', provider: 'codex', cwd: repo.work, canOverwrite: false, env: envWithCfg, tableFile: fx.tableFile }));
  assert.match(missingRes.reason, /"\$HOME\/\.pact\/tools\/gh-app\.mjs" setup --provider codex/);
  const realCfg = join(fx.home, 'real.gitconfig');
  writeFileSync(realCfg, '[user]\n');
  try {
    symlinkSync(realCfg, cfgPath, 'file');
  } catch (e) {
    if (e.code !== 'EPERM') throw e;
    symlinkSync(join(fx.home, 'gone'), cfgPath, 'junction');
  }
  const symRes = parserDenies('git commit -m x', undefined, 'identity-gitconfig', () => guard.answerCall({ command: 'git commit -m x', provider: 'codex', cwd: repo.work, canOverwrite: false, env: envWithCfg, tableFile: fx.tableFile }));
  rmSync(cfgPath);
  mkdirSync(cfgPath);
  const dirRes = parserDenies('git commit -m x', undefined, 'identity-gitconfig', () => guard.answerCall({ command: 'git commit -m x', provider: 'codex', cwd: repo.work, canOverwrite: false, env: envWithCfg, tableFile: fx.tableFile }));
});

// #PACT-120 #PACT-119 C3
test('C3: Step 1 explicit repo-owner scoping handles gh, gh api, GH_REPO, git push, URLs, and prose-flag safety', t => {
  const fx = makePinFixture(t);
  const ownerRepo = makeGitRepo(t, { remoteUrl: 'https://github.com/OwnerLogin/own.git' });
  const call = (command, { provider = 'codex', cwd = ownerRepo.work, env = { HOME: fx.home }, platform = process.platform, shell } = {}) =>
    guard.answerCall({ command, provider, cwd, canOverwrite: false, env, tableFile: fx.tableFile, platform, shell });

  // Stranger gh targets and git targets off GitHub exempt; owner targets (case-insensitive) guard.
  for (const cmd of [
    'gh pr create -R Stranger/repo -t x -b y',
    'gh pr create -RStranger/repo -t x -b y',
    'gh pr create --repo=ghes.example.com/OwnerLogin/repo -t x -b y',
    'gh pr merge https://github.com/Stranger/repo/pull/1',
    'gh pr merge https://github.com/Stranger/repo/',
    'gh pr merge https://ghes.internal:443/OwnerLogin/repo/pull/1',
    'gh api -h',
    'gh api repos/Stranger/repo/issues -f title=hi',
    'gh api repos/Stranger/repo/issues?state=open#top -X POST',
    'gh api --hostname ghes.example.com /graphql -f query="mutation { x }"',
    'gh repo delete Stranger/repo --yes',
    'gh repo create StrangerOrg/new-repo --public',
    'gh repo fork Stranger/repo --org StrangerOrg',
    'gh project item-add 1 --owner StrangerOrg --url x',
    'GH_REPO=Stranger/repo gh pr create -t x -b y',
    'export GH_REPO=Stranger/repo; gh pr create -t x -b y',
    '$env:GH_REPO = "Stranger/repo"; gh pr create -t x -b y',
    'git push https://git.example.com/Stranger/repo.git main',
    'git push ssh://git@git.example.com:22/Stranger/repo.git main',
    'git push git@git.example.com:Stranger/repo.git main',
    'git push git@git.example.com:Stranger/repo/ main',
    'git push --repo=https://github.com/OwnerLogin/own.git https://git.example.com/Stranger/repo.git main',
  ]) assert.equal(call(cmd), null, cmd);

  for (const cmd of [
    'gh pr create -R ownerlogin/repo -t x -b y',
    'gh pr create -R sub.github.com/OwnerLogin/repo -t x -b y',
    'gh pr create --hostname ghes.example.com -R github.com/OwnerLogin/repo -t x -b y',
    'gh pr create --repo=https://@github.com/OwnerLogin/repo -t x -b y',
    'gh pr create --repo=https://a@b@github.com/OwnerLogin/repo -t x -b y',
    'gh pr create -R https://github.com/-bad/repo -t x -b y',
    'gh pr create -t "-R Stranger/repo" -b y',
    'gh pr create -t hi -R Stranger/repo',
    'gh pr create --draft https://github.com/Stranger/repo/pull/1',
    'gh label create bug https://github.com/Stranger/repo',
    'gh issue transfer https://github.com/Stranger/repo/issues/1 OwnerLogin/own',
    'gh pr merge -R Stranger/repo https://github.com/OwnerLogin/repo/pull/1',
    'gh pr merge -R Stranger/repo -- https://github.com/OwnerLogin/repo/pull/1',
    'gh repo delete Stranger/repo -- OwnerLogin/repo',
    'gh pr merge https://github.com/Stranger/',
    'gh -R OwnerLogin/repo project item-add 1 --owner StrangerOrg --url x',
    'gh project item-add 1 -R OwnerLogin/repo --owner StrangerOrg --url x',
    'gh secret set S -R Stranger/repo -\\u -b v',
    'gh secret set S -R Stranger/repo -\\o StrangerOrg -b v',
    'gh variable set V -R Stranger/repo --u\\ser -b v',
    'gh api repos/OwnerLogin/repo/issues -f title=hi',
    'gh api repos/Stranger/../OwnerLogin/repo/issues -f title=hi',
    'gh api repos/%53tranger/repo/issues -f title=hi',
    'gh api repos/{owner}/repo/issues -f title=hi',
    'gh api repos/:owner/repo/issues -f title=hi',
    'gh api --hostname "" /user/repos -X POST',
    'gh api --hostname sub.github.com /user/repos -X POST',
    'gh api --hostname ghes.example.com https://github.com/user/repos -X POST',
    'gh api --hostname ghes.example.com -it repos/Stranger/repo',
    'gh auth token --hostname ghes.example.com',
    'gh auth setup-git --hostname ghes.example.com',
    'gh repo fork Stranger/repo',
    'gh repo fork Stranger/repo --org @me',
    'gh repo fork Stranger/repo --org OwnerLogin --org StrangerOrg',
    'gh repo fork Stranger/repo --org StrangerOrg --org OwnerLogin',
    'gh repo fork Stranger/repo --org StrangerOrg --bogus',
    'gh repo fork Stranger/repo --bogus --org StrangerOrg',
    'gh repo create new-repo --public',
    'gh repo create -R Stranger/repo --public',
    'gh repo delete myrepo --yes',
    'gh repo rename Stranger/repo',
    'gh repo deploy-key add -R Stranger/repo key.pub',
    'gh project item-add 1 --owner @me --url x',
    'gh project item-add 1 --owner OwnerLogin --owner StrangerOrg --url x',
    'gh project item-add 1 --owner StrangerOrg --owner OwnerLogin --url x',
    'gh project item-add 1 --owner StrangerOrg --url x --owner OwnerLogin',
    'gh project item-add 1 --owner StrangerOrg --bogus',
    'GH_REPO=Stranger/repo; gh pr create -t x -b y',
    '$env:GH_REPO = "Stranger/repo"; unset GH_REPO; gh pr create -t x -b y',
    'export GH_REPO=Stranger/repo; $env:GH_REPO = "OwnerLogin/own"; gh pr create -t x -b y',
    'GH_REPO=Stranger/repo env -u GH_REPO gh pr create -t x -b y',
    'GH_REPO=Stranger/repo env -i gh pr create -t x -b y',
    'export GH_REPO=Stranger/repo; export GH_REPO=; gh pr create -t x -b y',
    '$env:GH_REPO = "$OTHER"; gh pr create -t x -b y',
    '$env:GH_REPO = "Stranger/repo"; $env:GH_REPO = $null; gh pr create -t x -b y',
    '$env:GH_REPO = \'Stranger/repo\'; echo $\'\\\'\'; gh pr create -t x -b y; echo \'; gh issue close 1; echo \'',
    'cd /tmp && gh pr create -R Stranger/repo -t x -b y',
    'Set-Location C:\\tmp; git push https://git.example.com/Stranger/repo.git main',
    'git push --unknown https://git.example.com/Stranger/repo.git main',
    'git push https://git.example.com/Stranger//repo.git main',
    'git push https://git.example.com/Stranger/%72epo.git main',
    'git push https://git.example.com/Stranger/.. main',
    'git push git@git.example.com:Stranger/.. main',
    'git push git@github.com:OwnerLogin/repo/ main',
    'git push git@git.example.com:onlyone main',
  ]) parserDenies(cmd, undefined, null, () => call(cmd));

  // Unknown shell rejects multi-line export and $env: GH_REPO while allowing inline/env.
  parserDenies('export GH_REPO=Stranger/repo; gh pr create -t x -b y', 'unknown', null, () => guard.answerCall({ command: 'export GH_REPO=Stranger/repo; gh pr create -t x -b y', provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform, shell: 'unknown' }));
  parserDenies('$env:GH_REPO = "Stranger/repo"; gh pr create -t x -b y', 'unknown', null, () => guard.answerCall({ command: '$env:GH_REPO = "Stranger/repo"; gh pr create -t x -b y', provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform, shell: 'unknown' }));
  assert.equal(guard.answerCall({ command: 'GH_REPO=Stranger/repo gh pr create -t x -b y', provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform, shell: 'unknown' }), null);

  // Explicit shell rejects cross-shell GH_REPO forms.
  parserDenies('$env:GH_REPO = "Stranger/repo"; gh pr create -t x -b y', 'bash', null, () => call('$env:GH_REPO = "Stranger/repo"; gh pr create -t x -b y', { shell: 'bash' }));
  parserDenies('export GH_REPO=Stranger/repo; gh pr create -t x -b y', 'powershell', null, () => call('export GH_REPO=Stranger/repo; gh pr create -t x -b y', { shell: 'powershell' }));

  // Explicit env.GH_REPO works and is overridden by -R.
  assert.equal(call('gh pr create -t x -b y', { env: { HOME: fx.home, GH_REPO: 'Stranger/repo' } }), null);
  parserDenies('gh pr create -R OwnerLogin/repo -t x -b y', undefined, 'identity-gh', () => call('gh pr create -R OwnerLogin/repo -t x -b y', { env: { HOME: fx.home, GH_REPO: 'Stranger/repo' } }));
});

// #PACT-120 #PACT-119 C3
test('C3: Step 2 plain-text git config scoping handles worktrees, -C chaining, and fail-closed symlink/UNC/include traps', async t => {
  const { symlinkSync } = await import('node:fs');
  const fx = makePinFixture(t);
  const strangerRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git' });
  const sub = join(strangerRepo.work, 'nested', 'dir');
  mkdirSync(sub, { recursive: true });
  const call = (command, opts = {}) => {
    const cwd = Object.hasOwn(opts, 'cwd') ? opts.cwd : sub;
    const { env = { HOME: fx.home }, platform = process.platform } = opts;
    return guard.answerCall({ command, provider: 'codex', cwd, canOverwrite: false, env, tableFile: fx.tableFile, platform });
  };

  // Upward lookup from subdirectory and -C chaining exempt stranger repos (including via time -p / mise flags).
  const strangerWork = strangerRepo.work.replaceAll('\\', '/');
  assert.equal(call('git commit -m x'), null);
  assert.equal(call(`time -p env -C '${strangerWork}' git -C nested commit -m x`, { cwd: fx.home }), null);
  assert.equal(call('/usr/bin/time -p -- git commit -m x'), null);
  assert.equal(call(`mise x -C '${strangerWork}' node@24 git commit -m x`), null);
  assert.equal(call(`mise x -C '${strangerWork}' -- git commit -m x`, { cwd: fx.home }), null);
  assert.equal(call(`mise -C '${strangerWork}' x -- git commit -m x`, { cwd: fx.home }), null);
  assert.equal(call('gh pr create -t x -b y'), null);

  // Account-scoped gh writes and Push-Location/Pop-Location/popd stay guarded inside stranger cwd.
  for (const cmd of [
    'gh auth token',
    'gh auth setup-git',
    'gh auth status -t',
    'gh secret set S -o Stranger -b v',
    'gh variable set V -u -b v',
    'gh gist create f.txt',
    'gh repo delete myrepo --yes',
    'gh repo create myrepo --public',
    'gh ssh-key add k.pub',
    'Push-Location ..\\owner; gh pr merge 1',
    'Pop-Location; gh pr merge 1',
    'popd; gh pr merge 1',
  ]) parserDenies(cmd, undefined, 'identity-gh', () => call(cmd));
  parserDenies('Push-Location ..\\owner; git push', undefined, 'identity-git', () => call('Push-Location ..\\owner; git push'));
  parserDenies('git --unknown-flag status', undefined, 'identity-git', () => call('git --unknown-flag status'));

  // Comment line or inline comment ending with trailing backslash does not eat next config line.
  const commentSlash = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '; comment \\\n[remote "upstream"]\n\turl = https://git.example.com/Other/r2.git\n' });
  parserDenies('git push', undefined, 'identity-git', () => call('git push', { cwd: commentSlash.work }));
  const inlineCommentSlash = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git ; trailing \\\n[remote "upstream"]\n\turl = https://github.com/OwnerLogin/r2.git\n' });
  parserDenies('git push', undefined, 'identity-git', () => call('git push', { cwd: inlineCommentSlash.work }));
  const safeInline = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git ; ok \\\n' });
  assert.equal(call('git commit -m x', { cwd: safeInline.work }), null);

  // Linked worktree + worktreeConfig truthy values.
  const wtStranger = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', linked: true, extraConfig: '[extensions]\n\tworktreeConfig\n', worktreeConfig: '' });
  assert.equal(call('git commit -m x', { cwd: wtStranger.work }), null);
  const wtInclude = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', linked: true, extraConfig: '[extensions]\n\tworktreeConfig = yes\n', worktreeConfig: '[include]\n\tpath = /x\n' });
  parserDenies('git commit -m x', undefined, 'identity-git', () => call('git commit -m x', { cwd: wtInclude.work }));

  // Multi-remote, pushDefault, branch.*.remote/pushRemote, & gh-resolved ambiguity.
  const multiSafe = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r1.git', extraConfig: '[remote "upstream"]\n\turl = https://git.example.com/Other/r2.git\n' });
  assert.equal(call('gh pr create -t x -b y', { cwd: multiSafe.work }), null);
  parserDenies('git push', undefined, 'identity-git', () => call('git push', { cwd: multiSafe.work }));
  assert.equal(call('git push upstream main', { cwd: multiSafe.work }), null);
  const multiStranger = makeGitRepo(t, { remoteUrl: 'https://github.com/Stranger/r1.git', extraConfig: '[remote "upstream"]\n\turl = https://github.com/Other/r2.git\n' });
  assert.equal(call('gh pr create -t x -b y', { cwd: multiStranger.work }), null);
  const multiNoUrl = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r1.git', extraConfig: '[remote "upstream"]\n\tfetch = +refs/heads/*:refs/remotes/upstream/*\n' });
  parserDenies('gh pr create -t x -b y', undefined, 'identity-gh', () => call('gh pr create -t x -b y', { cwd: multiNoUrl.work }));
  const pushDefaultRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '[remote]\n\tpushDefault = origin\n' });
  parserDenies('git push', undefined, 'identity-git', () => call('git push', { cwd: pushDefaultRepo.work }));
  const branchRemoteRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '[branch "main"]\n\tremote = origin\n' });
  parserDenies('git push', undefined, 'identity-git', () => call('git push', { cwd: branchRemoteRepo.work }));
  const branchPushRemoteRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '[branch "main"]\n\tpushRemote = origin\n' });
  parserDenies('git push', undefined, 'identity-git', () => call('git push', { cwd: branchPushRemoteRepo.work }));
  const ghResolvedRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '\tgh-resolved = base\n[remote "upstream"]\n\tfetch = +refs/heads/*:refs/remotes/upstream/*\n' });
  parserDenies('gh pr create -t x -b y', undefined, 'identity-gh', () => call('gh pr create -t x -b y', { cwd: ghResolvedRepo.work }));

  // gh uses url (not pushurl); git push uses pushurl if set; other git uses both.
  const splitUrls = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '\tpushurl = https://github.com/OwnerLogin/r.git\n' });
  assert.equal(call('gh pr create -t x -b y', { cwd: splitUrls.work }), null);
  parserDenies('git push', undefined, 'identity-git', () => call('git push', { cwd: splitUrls.work }));
  parserDenies('git commit -m x', undefined, 'identity-git', () => call('git commit -m x', { cwd: splitUrls.work }));

  // Fail closed on missing/bad cwd, UNC/drive-relative/drive-less on win32, --git-dir, GIT_DIR, GIT_CONFIG_SYSTEM, -c remote.*/alias.*, include, insteadOf, oversize.
  for (const opts of [
    { cwd: undefined },
    { cwd: 'relative/path' },
    { cwd: '\\\\server\\share\\repo', platform: 'win32' },
    { cwd: '\\drive-less\\repo', platform: 'win32' },
    { cwd: 'C:drive-relative', platform: 'win32' },
    { cwd: '/posix/path/rejected/on/win32', platform: 'win32' },
    { cwd: fx.home }, // no .git up to root
    { env: { HOME: fx.home, GIT_DIR: join(strangerRepo.work, '.git') } },
    { env: { HOME: fx.home, GIT_CONFIG_COUNT: '1' } },
    { env: { HOME: fx.home, GIT_CONFIG_SYSTEM: '/dev/null' } },
  ]) parserDenies('git commit -m x', undefined, 'identity-git', () => call('git commit -m x', opts));

  for (const cmd of [
    `git --git-dir=${join(strangerRepo.work, '.git')} commit -m x`,
    'git --exec-path=/tmp commit -m x',
    'git --config-env=a=B commit -m x',
    'git -c alias.p=push p',
    'git -c remote.origin.url=https://github.com/OwnerLogin/r.git push',
    'git -c url.https://github.com/OwnerLogin/.insteadOf=https://git.example.com/Stranger/ commit -m x',
  ]) parserDenies(cmd, undefined, 'identity-git', () => call(cmd));

  parserDenies('unset GIT_DIR; GIT_CONFIG=/x git commit -m x', undefined, 'identity-git', () => call('unset GIT_DIR; GIT_CONFIG=/x git commit -m x', { env: { HOME: fx.home, GIT_DIR: join(strangerRepo.work, '.git') } }));
  parserDenies('unset GIT_DIR; git commit -m x', undefined, 'identity-git', () => call('unset GIT_DIR; git commit -m x', { env: { HOME: fx.home, GIT_DIR: join(strangerRepo.work, '.git'), GIT_CONFIG: '/x' } }));
  parserDenies('unset GIT_DIR; git commit -m x', undefined, 'identity-git', () => call('unset GIT_DIR; git commit -m x', { env: { HOME: fx.home, GIT_DIR: join(strangerRepo.work, '.git'), GIT_COMMON_DIR: '/x' } }));

  const badInclude = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '[includeIf "gitdir:/x/"]\n\tpath = y\n' });
  parserDenies('git commit -m x', undefined, 'identity-git', () => call('git commit -m x', { cwd: badInclude.work }));
  const badUrlRew = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '[url "https://github.com/OwnerLogin/"]\n\tinsteadOf = https://git.example.com/Stranger/\n' });
  parserDenies('git commit -m x', undefined, 'identity-git', () => call('git commit -m x', { cwd: badUrlRew.work }));

  // Symlinked directory with .. collapse attempt (symlink/..) and trailing .. on file expectation MUST fail closed.
  const linkBase = tempDir(t, 'pact-sym-');
  mkdirSync(join(linkBase, '.git'), { recursive: true });
  writeFileSync(join(linkBase, '.git', 'config'), '[remote "origin"]\n\turl = https://git.example.com/Stranger/r.git\n');
  const symDir = join(linkBase, 'sym');
  symlinkSync(sub, symDir, WIN ? 'junction' : 'dir');
  parserDenies('git commit -m x', undefined, 'identity-git', () => call('git commit -m x', { cwd: `${symDir}/..` }));
  parserDenies(`git -C "${symDir}/.." commit -m x`, undefined, 'identity-git', () => call(`git -C "${symDir}/.." commit -m x`, { cwd: linkBase }));
  const dotdotRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', linked: true });
  writeFileSync(join(dotdotRepo.work, '.git'), `gitdir: ${dotdotRepo.root}/main-git/worktrees/wt1\n`);
  writeFileSync(join(dotdotRepo.root, 'main-git', 'worktrees', 'wt1', 'commondir'), '../..\n');
  assert.equal(call('git commit -m x', { cwd: dotdotRepo.work }), null);
  const badWtDir = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', linked: true });
  writeFileSync(join(badWtDir.work, '.git'), 'gitdir: .\n');
  parserDenies('git commit -m x', undefined, 'identity-git', () => call('git commit -m x', { cwd: badWtDir.work }));

  // Symlinked/junctioned .git entry fails closed.
  const symGitRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git' });
  const symGitTarget = join(tempDir(t, 'pact-gitlink-'), 'real-git');
  mkdirSync(symGitTarget);
  writeFileSync(join(symGitTarget, 'config'), '[remote "origin"]\n\turl = https://git.example.com/Stranger/r.git\n');
  rmSync(join(symGitRepo.work, '.git'), { recursive: true, force: true });
  symlinkSync(symGitTarget, join(symGitRepo.work, '.git'), WIN ? 'junction' : 'dir');
  parserDenies('git commit -m x', undefined, 'identity-git', () => call('git commit -m x', { cwd: symGitRepo.work }));

  // Oversize config (> 1 MiB) fails closed.
  const bigRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: `# ${'x'.repeat(1024 * 1024)}\n` });
  parserDenies('git commit -m x', undefined, 'identity-git', () => call('git commit -m x', { cwd: bigRepo.work }));
});

// #PACT-125 spec 0012 C6
test('PACT-125 C6: a git write to a github.com repo of any owner is guarded; gh writes keep the owner scope', t => {
  const fx = makePinFixture(t);
  const strangerRepo = makeGitRepo(t, { remoteUrl: 'https://github.com/Stranger/r.git' });
  const offGitHub = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git' });
  const call = (command, cwd = offGitHub.work) =>
    guard.answerCall({ command, provider: 'codex', cwd, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform });

  // A named push target guards from a folder whose own remote would pass.
  for (const cmd of [
    'git push https://github.com/Stranger/repo.git main',
    'git push ssh://git@github.com:22/Stranger/repo.git main',
    'git push git@github.com:Stranger/repo.git main',
  ]) parserDenies(cmd, undefined, 'identity-git', () => call(cmd));

  // The folder's remote alone guards too, and the same calls pass off GitHub.
  for (const cmd of ['git commit -m x', 'git push', 'git push origin main']) {
    parserDenies(cmd, undefined, 'identity-git', () => call(cmd, strangerRepo.work));
    assert.equal(call(cmd), null, cmd);
  }
  assert.equal(call('gh pr create -t x -b y', strangerRepo.work), null);
  parserDenies('git -c credential.helper= push', undefined, 'identity-git', () => guard.answerCall({ command: 'git -c credential.helper= push', provider: 'claude', cwd: strangerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform }));
});

// #PACT-120 #PACT-119 C4
test('C4: gh write classification, tokenizer hardening, --% stop-parsing, and posterOn reason routing', t => {
  const fx = makePinFixture(t);
  const ownerRepo = makeGitRepo(t, { remoteUrl: 'https://github.com/OwnerLogin/own.git' });
  const call = (command, { tableFile = fx.tableFile, provider = 'codex' } = {}) =>
    guard.answerCall({ command, provider, cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile, platform: process.platform });

  // Closed reads, strict -h/--help, gh run/workflow, gh-app/poster pass.
  for (const cmd of [
    'gh pr list',
    'gh pr view 1',
    'gh issue status',
    'gh auth status',
    'gh -h',
    'gh pr -h',
    'gh pr create -h',
    'gh --help',
    'gh api --help',
    'gh run rerun 123',
    'gh workflow run deploy.yml',
    'gh stack view',
    'gh stack view --json',
    'gh -R OwnerLogin/own stack view',
    'gh stack link --help',
    'gh stack merge -h',
    'gh api repos/OwnerLogin/own/issues',
    'gh api -X GET repos/OwnerLogin/own/issues -f per_page=10',
    'gh api graphql -f query="query { viewer { login } }"',
    'node "$HOME/.pact/tools/gh-app.mjs" gh --provider codex -R OwnerLogin/own -- pr create -t x -b y',
    'node "$HOME/.pact/tools/poster.mjs" pr-comment 1',
    'echo "x`"; gh pr list',
    "echo $'a\\'b'; gh pr list",
    'echo "a``"; gh pr list',
    'echo "`ls`"',
    'env --sp "ls"',
    'timeout --bogus 10 ls',
    `$m = @'${' '.repeat(120)}\ngit worktree remove w\ngh pr create -t x -b y\n'@`,
    "cat <<\\EOF\ngh pr create -t x -b y\nEOF",
    "cat <<E'O'F\ngh pr create -t x -b y\nEOF",
    'cat <<"E"OF\ngh pr create -t x -b y\nEOF',
  ]) assert.equal(call(cmd), null, cmd);

  // Writes and tokenizer bypass defenses deny.
  for (const cmd of [
    'gh pr create -t x -b y',
    'gh pr create --body -h',
    'gh -R OwnerLogin/own pr create -t x -b y',
    'gh pr -R OwnerLogin/own create -t x -b y',
    'gh auth token',
    'gh auth status -t',
    'gh auth status -at',
    'gh auth status --show-token',
    'gh auth status -\\t',
    'gh auth status -a\\t',
    'gh auth status --sh\\ow-token',
    'gh auth -h',
    'gh ssh-key add k.pub',
    'gh gpg-key add k.asc',
    'gh alias set co "pr checkout"',
    'gh config set editor vim',
    'gh extension install foo/bar',
    'gh codespace create',
    'gh secret set S -o Stranger -b v',
    'gh secret set S -nu -b v',
    'gh variable set V --user -b v',
    'gh stack',
    'gh stack link 1 2',
    'gh stack link 1 2 --help',
    'gh stack merge 7 --yes',
    'gh stack unstack 7',
    'gh stack submit',
    'gh stack push',
    'gh stack feedback hi',
    'gh stack link 1 2 -R Stranger/repo',
    'gh -R Stranger/repo stack merge 7',
    'gh api repos/OwnerLogin/own/issues -f title=x',
    'gh api -XPOST repos/OwnerLogin/own/issues',
    'gh api -X POST -X GET repos/OwnerLogin/own/issues',
    'gh api repos/OwnerLogin/own/issues --bogus',
    'gh api -iX POST repos/OwnerLogin/own/issues',
    'gh api graphql -f query="mutation { x }"',
    'gh api graphql --input body.json',
    'gh api graphql -F query=@q.gql',
    '. gh pr merge 1',
    ".'gh' pr merge 1",
    '[string]$env:X=gh auth token',
    'try { ls } catch[System.Management.Automation.ActionPreferenceStopException]{gh pr merge 1}',
    'echo "x`" && gh pr create -t x -b y',
    'echo "x``\\"; gh pr create -t x -b y"',
    'echo @"\nsay "\ngh pr create -t x -b y\n"@',
    "echo x@'\nsay '\n\"gh\" pr create -t x -b y\n'@",
    'echo a<<EOF\ngit push\nEOF',
    'echo 1<<EOF\ngit push\nEOF',
    'echo << 2\ngit push',
    'echo $(( 1 << 2 ))\ngit push',
    'echo "x $(( 1 << 2 ))"\ngh pr create -t x -b y',
    'echo $(( ((1)) << 2 ))\ngh pr create -t x -b y',
    '# comment \\\ngit push',
    'echo \\\\\\\\\ngh pr create -t x -b y',
    'echo \\\\\\\' ; gh pr create -t x -b y',
    'echo \\\\\\" ; gh pr create -t x -b y',
    'echo \\" ; gh pr create -t x -b y',
    'echo `" ; gh pr create -t x -b y',
    'echo "$(echo "hi")"; gh pr create -t x -b y',
    'echo "$(echo "hi"; gh pr create -t x -b y)"',
    'echo "$(gh pr create -t "x" -b "y")"',
    'echo "$(case x in a) gh pr create -t x -b y;; esac)"',
    'echo "$(if true; then case x in a) gh pr create -t x -b y;; esac; fi)"',
    'echo "$(case x\nin a) gh pr create -t x -b y;; esac)"',
    'echo $(( $(case x in a) echo 1;; esac) << 2 ))\ngh pr create -t x -b y',
    '(( $(case x in a) echo 1;; esac) << 2 ))\ngit push',
    'echo "`gh pr create -t x -b y`"',
    'echo `echo $\'\\\'\' \'`\' $\'\\\'\' ; gh pr create -t x -b y`',
    '`gh pr create -t x -b y`',
    '&{gh pr create -t x -b y}',
    '.{git commit -m x}',
    'try{gh pr create -t x -b y}catch{}',
    '1|%{gh pr create -t x -b y}',
    '1|foreach-object{gh pr create -t x -b y}',
    '1|where-object{gh pr create -t x -b y}',
    '1|where{gh pr create -t x -b y}',
    'trap{gh pr create -t x -b y}',
    '$x=@{ a={gh pr create -t x -b y} }',
    'switch(1){1{gh pr create -t x -b y}}',
    '$x={gh pr create -t x -b y}',
    'g\\h pr create -t x -b y',
    'e\\nv gh pr create -t x -b y',
    '$env:X = <# #> gh pr create -t x -b y',
    '$env:X = gh auth status -t',
    '$env:X = git push',
    '$env:X=git push',
    '$env:X =git push',
    '$env:X= git push',
    '/usr/bin/timeout -k 5 --signal=KILL --foreground -v 10 gh pr create -t x -b y',
    'timeout -- 10 gh pr create -t x -b y',
    'timeout --bogus 10 gh pr create -t x -b y',
    'timeout +1.5e2s gh pr create -t x -b y',
    'timeout infinity gh pr create -t x -b y',
    'timeout weird gh pr create -t x -b y',
    '>/dev/null gh pr create -t x -b y',
    '2>$null gh pr create -t x -b y',
    '>nul gh pr create -t x -b y',
    '</dev/null gh pr create -t x -b y',
    '2>&1 gh pr create -t x -b y',
    '<<<x gh pr create -t x -b y',
    '> /dev/null gh pr create -t x -b y',
    '2> $null gh pr create -t x -b y',
    '< file gh pr create -t x -b y',
    '<<EOF gh pr create -t x -b y\nEOF',
    '$m = @"\nhi $(gh pr create -t x -b y)\n"@',
    'data{gh pr create -t x -b y}',
    'data -SupportedCommand x {gh pr create -t x -b y}',
    'catch[Exception]{gh pr create -t x -b y}',
    'trap[Exception]{gh pr create -t x -b y}',
    '1|ForEach-Object -Process{gh pr create -t x -b y}',
    'icm{gh pr create -t x -b y}',
    'invoke-command -ScriptBlock{gh pr create -t x -b y}',
    'measure-command{gh pr create -t x -b y}',
    "switch ('a/b') { 'a/b'{gh pr create -t x -b y} }",
    'cmd a={gh pr create -t x -b y}',
    '[string]$env:X = git push',
    '[string] $x = gh pr merge 1',
    '[string[]]$x = git push',
    '[string[]] $x = gh pr merge 1',
    '[object][string]$x=git push',
    '$env:X += git push',
    '$x = $env:X=gh pr merge 1',
    '$x =$y=gh pr merge 1',
    '$a ,$b=gh pr merge 1',
    '$a ,$b = gh pr merge 1',
    '$x = $a ,$b=gh pr merge 1',
    '$x = $a ,$b = gh pr merge 1',
    "$a['k']=gh pr merge 1",
    "$a['k'], $b=gh pr merge 1",
    '${a,b}=gh pr merge 1',
    `$x = @"\n$( @'\n' )\n'@; gh pr merge 1 )\n"@`,
    "$x = .'gh' pr merge 1",
    "$x=.'git' push",
    "[string]$x=.'gh' pr merge 1",
    "2>$null .'gh' pr merge 1",
    "cat <<\\EOF\ngh pr list\nEOF\ngh pr create -t x -b y",
    "cat <<E'O'F\ngh pr list\nEOF\ngh pr create -t x -b y",
    'cat <<"E"OF\ngh pr list\nEOF\ngh pr create -t x -b y',
    'echo --% <<EOF\ngit push\nEOF',
    'echo --% "\ngit push\n"',
  ]) parserDenies(cmd, undefined, null, () => call(cmd));

  // Argument data starting with .'...' is not split into a dot-source wrapper.
  assert.deepEqual(guard.segmentsOf("echo .'gh'", false), [['echo', '.gh']]);
  assert.equal(guard.judge('$x = $y=git branch -D main', ALL)?.decision, 'deny');
  assert.equal(guard.judge('$a ,$b = git branch -D main', ALL)?.decision, 'deny');
  assert.equal(guard.judge('$x = $a ,$b = git branch -D main', ALL)?.decision, 'deny');
  assert.equal(guard.judge("$a['k'], $b=git branch -D main", ALL)?.decision, 'deny');
  assert.equal(guard.judge('${a,b}=git branch -D main', ALL)?.decision, 'deny');

  // --% after git fails closed as unknown leading flag.
  parserDenies('git --% push', undefined, 'identity-git', () => call('git --% push'));

  // Escaped semicolon or escaped keyword in bash does not trigger control/separator semantics; deep backticks inside double quotes fail closed.
  assert.deepEqual(guard.segmentsOf('echo \\; gh pr create -t x -b y', true), [['echo', ';', 'gh', 'pr', 'create', '-t', 'x', '-b', 'y']]);
  parserDenies('echo "$( \\case x in a) echo hi )"; gh pr create -t x -b y', 'bash', null, () => guard.answerCall({ command: 'echo "$( \\case x in a) echo hi )"; gh pr create -t x -b y', provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform, shell: 'bash' }));
  assert.equal(guard.answerCall({ command: `export GIT_CONFIG_GLOBAL='${join(fx.pactDir, 'gh-app-codex.gitconfig').replaceAll('\\', '/')}'; \\else; git commit -m x`, provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform, shell: 'bash' }), null);
  assert.equal(guard.answerCall({ command: `GIT_CONFIG_GLOBAL='${join(fx.pactDir, 'gh-app-codex.gitconfig').replaceAll('\\', '/')}' git commit -m x`, provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform }), null);
  assert.equal(guard.answerCall({ command: `env GIT_CONFIG_GLOBAL='${join(fx.pactDir, 'gh-app-codex.gitconfig').replaceAll('\\', '/')}' git commit -m x`, provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform }), null);
  let deepCmd = 'gh pr create -t x -b y';
  for (let k = 8; k >= 0; k--) {
    const q = '\\'.repeat((1 << k) - 1) + '`';
    deepCmd = k === 0 ? `"${q}${deepCmd}${q}"` : `echo ${q}${deepCmd}${q}`;
  }
  parserDenies(`echo ${deepCmd}`, undefined, null, () => call(`echo ${deepCmd}`));

  // Direct tokenizer segmentation checks for arithmetic, comment backslash, and PowerShell stop-parsing.
  assert.deepEqual(guard.segmentsOf('echo $(( 1 << 2 ))\ngit push', true), [['echo', '$'], ['1', '<<', '2'], ['git', 'push']]);
  assert.deepEqual(guard.segmentsOf('# comment \\\ngit push', true), [['git', 'push']]);
  assert.deepEqual(guard.segmentsOf('echo --% `\ngit push', false), [['echo', '--%', '`'], ['git', 'push']]);
  assert.deepEqual(guard.segmentsOf('gh api repos/{owner}/issues', false), [['gh', 'api', 'repos/{owner}/issues']]);

  // posterOn routing in reason templates.
  const free = parserDenies('gh pr create -t x -b y', undefined, 'identity-gh', () => call('gh pr create -t x -b y'));
  assert.match(free.reason, /poster\.mjs.*gh-app\.mjs" gh --provider codex/);
  const nonFree = parserDenies('gh release create v1', undefined, 'identity-gh', () => call('gh release create v1'));
  assert.doesNotMatch(nonFree.reason, /poster\.mjs/);
  assert.match(nonFree.reason, /gh-app\.mjs" gh --provider codex/);
  assert.equal(call('gh stack merge 7')?.reason, 'Plain gh writes are blocked while agent-identity is on for codex. Link open pull requests by number, bottom first, with node "$HOME/.pact/tools/gh-app.mjs" gh --provider codex -R <owner>/<repo> -- stack link <bottom> <next>. Don\'t use gh stack merge: it can\'t pin a reviewed head. Merge as "Stacked pull requests" in ~/.pact/review.md says.');
  assert.equal(call('gh pr merge 1')?.reason, 'Plain gh writes are blocked while agent-identity is on for codex. Use node "$HOME/.pact/tools/gh-app.mjs" gh --provider codex -R <owner>/<repo> -- <args> (for assignees, pass --add-assignee <owner> explicitly; @me resolves to the app).');

  const posterOffTable = join(fx.guardDir, 'rules-noposter.json');
  writeFileSync(posterOffTable, JSON.stringify({ rules: ALL, identity: { enabled: true, posterOn: false } }));
  const freeNoPoster = call('gh pr create -t x -b y', { tableFile: posterOffTable });
  assert.doesNotMatch(freeNoPoster.reason, /poster\.mjs/);
  assert.match(call('gh stack merge 7', { tableFile: posterOffTable })?.reason, /-- stack link <bottom> <next>\./);
});

// #PACT-120 #PACT-119 C5
test('C5: git write guard checks all subcommands, env/global opts, shell-mode isolation, raw quoting, and disqualifiers', t => {
  const fx = makePinFixture(t);
  const ownerRepo = makeGitRepo(t, { remoteUrl: 'https://github.com/OwnerLogin/own.git' });
  const cfgPath = join(fx.pactDir, 'gh-app-codex.gitconfig').replaceAll('\\', '/');
  const call = (command, { env = { HOME: fx.home }, platform = process.platform, provider = 'codex', shell } = {}) =>
    guard.answerCall({ command, provider, cwd: ownerRepo.work, canOverwrite: false, env, tableFile: fx.tableFile, platform, shell });

  // All 8 write subcommands guarded when unconfigured.
  for (const sub of ['commit -m x', 'push', 'merge main', 'cherry-pick abc', 'revert abc', 'rebase main', 'tag v1', 'am p.patch']) {
    parserDenies(`git ${sub}`, undefined, 'identity-git', () => call(`git ${sub}`));
  }
  // Reads and git pull pass.
  for (const cmd of ['git status', 'git pull', 'git log -n 5', 'git diff', 'git --version', 'git --help', 'GIT_CONFIG_COUNT=1 git status']) assert.equal(call(cmd), null, cmd);

  // Valid unshadowed assignments pass.
  for (const cmd of [
    `GIT_CONFIG_GLOBAL='${cfgPath}' git commit -m x`,
    `GIT_CONFIG_GLOBAL="${cfgPath}" git commit -m x`,
    'GIT_CONFIG_GLOBAL="$HOME/.pact/gh-app-codex.gitconfig" git commit -m x',
    'GIT_CONFIG_GLOBAL=~/.pact/gh-app-codex.gitconfig git commit -m x',
    `export GIT_CONFIG_GLOBAL='${cfgPath}'; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL='${cfgPath}'; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL ='${cfgPath}'; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL= '${cfgPath}'; git commit -m x`,
    '$env:GIT_CONFIG_GLOBAL = "$HOME/.pact/gh-app-codex.gitconfig"; git commit -m x',
    `$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; $x = $env:GIT_CONFIG_GLOBAL; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; $x = $env:GIT_CONFIG_GLOBAL,'a=b'; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; $x = $env:GIT_CONFIG_GLOBAL, 'a=b'; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; $x = $env:GIT_CONFIG_GLOBAL, $a['k=1']; git commit -m x`,
  ]) assert.equal(call(cmd), null, cmd);
  assert.equal(call('$env:GIT_CONFIG_GLOBAL = "$env:USERPROFILE/.pact/gh-app-codex.gitconfig"; git commit -m x', { env: { USERPROFILE: fx.home }, platform: 'win32' }), null);

  // Invalid quoting, cross-mode smuggling, overrides, disqualifiers, and unknown flags deny.
  for (const cmd of [
    `<# export GIT_CONFIG_GLOBAL='${cfgPath}'; #> git commit -m x`,
    `GIT_CONFIG_GLOBAL='$HOME/.pact/gh-app-codex.gitconfig' git commit -m x`,
    `GIT_CONFIG_GLOBAL='~/.pact/gh-app-codex.gitconfig' git commit -m x`,
    `env GIT_CONFIG_GLOBAL=~/.pact/gh-app-codex.gitconfig git commit -m x`,
    `GIT_CONFIG_GLOBAL=\\$HOME/.pact/gh-app-codex.gitconfig git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = ${cfgPath}; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = "\`$HOME/.pact/gh-app-codex.gitconfig"; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = '$env:USERPROFILE/.pact/gh-app-codex.gitconfig'; git commit -m x`,
    `export -n GIT_CONFIG_GLOBAL='${cfgPath}'; git commit -m x`,
    `export GIT_CONFIG_GLOBAL='${cfgPath}' extra=1; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = '${cfgPath}' extra; git commit -m x`,
    `export GIT_CONFIG_GLOBAL='${cfgPath}' && git commit -m x`,
    `if true; then export GIT_CONFIG_GLOBAL='${cfgPath}'; fi; git commit -m x`,
    `export GIT_CONFIG_GLOBAL='${cfgPath}'; unset GIT_CONFIG_GLOBAL; git commit -m x`,
    `export GIT_CONFIG_GLOBAL='${cfgPath}'; unset HOME; GIT_CONFIG_GLOBAL="$HOME/.pact/gh-app-codex.gitconfig" git commit -m x`,
    `GIT_CONFIG_GLOBAL='${cfgPath}' env -u GIT_CONFIG_GLOBAL git commit -m x`,
    `GIT_CONFIG_GLOBAL='${cfgPath}' env -iu FOO git commit -m x`,
    `GIT_CONFIG_GLOBAL='${cfgPath}' git -c user.email=a@b.c commit -m x`,
    `GIT_CONFIG_GLOBAL='${cfgPath}' git -c credential.helper=store commit -m x`,
    `GIT_CONFIG_GLOBAL='${cfgPath}' git -c core.askPass=true commit -m x`,
    `GIT_CONFIG_GLOBAL='${cfgPath}' git -c core.sshCommand=evil commit -m x`,
    `GIT_CONFIG_GLOBAL='${cfgPath}' git -c remote.origin.url=x commit -m x`,
    `GIT_CONFIG_GLOBAL='${cfgPath}' git -c alias.p=push p`,
    `GIT_CONFIG_GLOBAL='${cfgPath}' git -c include.path=/x commit -m x`,
    `GIT_CONFIG_GLOBAL='${cfgPath}' git -c http.extraHeader=x commit -m x`,
    `GIT_CONFIG_GLOBAL='${cfgPath}' git --config-env=a=B commit -m x`,
    `GIT_CONFIG_COUNT=1 GIT_CONFIG_GLOBAL='${cfgPath}' git commit -m x`,
    `GIT_CONFIG_SYSTEM=/dev/null GIT_CONFIG_GLOBAL='${cfgPath}' git commit -m x`,
    `GIT_ASKPASS=/bin/false GIT_CONFIG_GLOBAL='${cfgPath}' git commit -m x`,
    `SSH_ASKPASS=/bin/false GIT_CONFIG_GLOBAL='${cfgPath}' git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; Copy-Item env:BAD env:GIT_CONFIG_GLOBAL; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; sv GIT_CONFIG_GLOBAL x; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; $m = @"\n$x\n"@; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; cmd /c echo hi; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; echo $'\\''; git push; echo '; git commit -m x; echo '`,
    `$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; echo $'\\''; git push; echo '; git push; echo '`,
    'env -P /usr/bin git push',
    'env --sp git push',
    'env --sp "git push"',
    '/usr/bin/Env git push',
    'Env.exe -u X git commit -m x',
    'env -S "git push"',
    'time -p git commit -m x',
    'time --bogus git commit -m x',
    'mise x -C . node@24 git commit -m x',
    'mise --bogus x git commit -m x',
    '. git commit -m x',
    '."git" commit -m x',
    '[string]$env:X=git push',
    'try { ls } catch[System.Management.Automation.ActionPreferenceStopException]{git push}',
    'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.p GIT_CONFIG_VALUE_0=push git p',
    'GIT_CONFIG_PARAMETERS="\'alias.p=push\'" git p',
    'GIT_CONFIG_SYSTEM=/tmp/evil git p',
    'GIT_CONFIG_GLOBAL=/tmp/evil git p',
    'GIT_CONFIG_""COUNT=1 git p',
    '$env:GIT_`CONFIG_COUNT = \'1\'; git p',
    '${env:GIT_CONFIG_COUNT} = \'1\'; git p',
    '${env:GIT_CONFIG_PARAMETERS} = \'x\'; git p',
    '${env:GIT_CONFIG_SYSTEM} = \'/x\'; git p',
    '${env:GIT_CONFIG_GLOBAL} = \'/tmp/evil\'; git p',
    `export GIT_CONFIG_GLOBAL='${cfgPath}'; GIT_CONFIG_GLOBAL='/tmp/evil'; git p`,
    `GIT_CONFIG_GLOBAL=/tmp/evil; export GIT_CONFIG_GLOBAL; git p`,
    `GIT_CONFIG_GLOBAL=/tmp/evil; declare -x GIT_CONFIG_GLOBAL; git p`,
    `Set-Item env:GIT_CONFIG_COUNT 1; git p`,
    `[Environment]::SetEnvironmentVariable('GIT_CONFIG_COUNT', '1'); git p`,
    `$env:GIT_CONFIG_GLOBAL = (echo /tmp/evil); git p`,
    `GIT_CONFIG_GLOBAL=$(echo /tmp/evil) git p`,
    `[string]$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL += 'x'; git commit -m x`,
    `>/dev/null export GIT_CONFIG_GLOBAL='${cfgPath}'; git commit -m x`,
    `>/dev/null $env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL='/tmp/evil'; git p`,
    `$env:GIT_CONFIG_COUNT='1'; git p`,
    `$k='GIT_CONFIG_'+'COUNT'; [Environment]::SetEnvironmentVariable($k,'1'); git p`,
    `$x='GIT_CONFIG_'+'COUNT'; Set-Item "env:$x" 1; git p`,
    `GIT_TERMINAL_PROMPT=1 git p`,
    `\${env:x}='1'; git p`,
    `$x = $env:GIT_CONFIG_COUNT = '1'; git p`,
    `$x = $env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`,
    `$x=$env:GIT_CONFIG_GLOBAL='/tmp/evil'; git commit -m x`,
    `$x = @"\n$($k='GIT_CONFIG_'+'COUNT'; [Environment]::SetEnvironmentVariable($k,'1'))\n"@; git p`,
    `[string] $env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`,
    `[string[]]$env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`,
    `$x = $y=git push`,
    `$x =$y=git push`,
    `$a, $b = git push`,
    `$a ,$b = git push`,
    `$a ,$b=git push`,
    `$a,$b=git push`,
    `$a ,[string]$b = git push`,
    `$x = $a ,$b=git push`,
    `$x = $a ,$b = git push`,
    `$x = $a,$b=git push`,
    `$a['k']=git push`,
    `$a["k"]=git push`,
    `$obj.'p'=git push`,
    `$a['k'], $b=git push`,
    `\${a,b}=git push`,
    `$x =$env:GIT_CONFIG_COUNT='1'; git p`,
    `$env:GIT_CONFIG_COUNT,$env:GIT_CONFIG_KEY_0,$env:GIT_CONFIG_VALUE_0=1,'alias.p','push'; git p`,
    `$env:GIT_CONFIG_COUNT ,$b = 1, 2; git p`,
    `$x = $env:GIT_CONFIG_COUNT, $b = 1, 2; git p`,
    `$x = @"\n$( # )\n$k='GIT_CONFIG_'+'COUNT'; [Environment]::SetEnvironmentVariable($k,'1') )\n"@; git p`,
    `$x = @"\n$( <# ) #>\n$k='GIT_CONFIG_'+'COUNT'; [Environment]::SetEnvironmentVariable($k,'1') )\n"@; git p`,
    `$x = @"\n$( @'\n' )\n'@; $k='GIT_CONFIG_'+'COUNT'; [Environment]::SetEnvironmentVariable($k,'1') )\n"@; git p`,
    `$env:GIT_DIR='/tmp/x'; git commit -m x`,
    `g\\it commit -m x`,
    `e\\nv git commit -m x`,
    `GIT_CONFIG_GLOBAL='${cfgPath}' e\\nv -u GIT_\\CONFIG_GLOBAL git commit -m x`,
    `GIT_\\CONFIG_GLOBAL='${cfgPath}' git commit -m x`,
    `git -c al\\ias.p=push p`,
    `git -c rem\\ote.origin.url=x push`,
    `git -c us\\er.email=x commit -m y`,
    `export GIT_CONFIG_GLOBAL='${cfgPath}'; un\\set GIT_CONFIG_GLOBAL; git commit -m x`,
    `$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; unset GIT_CONFIG_GLOBAL; git commit -m x`,
    `export GIT_CONFIG_GLOBAL='${cfgPath}'; Remove-Item env:GIT_CONFIG_GLOBAL; git commit -m x`,
    `export GIT_CONFIG_GLOBAL='${cfgPath}'; $env:GIT_CONFIG_GLOBAL='/tmp/evil'; git commit -m x`,
    `export GIT_CONFIG_GLOBAL='${cfgPath}'; GIT_TERMINAL_PROMPT=1; git commit -m x`,
    `echo --% ; export GIT_CONFIG_GLOBAL='${cfgPath}'\ngit commit -m x`,
    `echo $'\\''; export GIT_CONFIG_GLOBAL="${cfgPath}" # '\ngit commit -m x`,
    `echo "a\\"; $env:GIT_CONFIG_GLOBAL = '${cfgPath}' # "\ngit commit -m x`,
    `export GIT_CONFIG_GLOBAL='${cfgPath}'; git commit -m x; echo @'\nx\n'@`,
    'git --unknown-flag status',
    'git --attr-source=HEAD commit -m x',
  ]) parserDenies(cmd, undefined, 'identity-git', () => call(cmd));

  // PowerShell config-injection / GIT_DIR overrides fail closed even inside a stranger repo.
  const strangerGitRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git' });
  for (const cmd of [
    `$env:GIT_CONFIG_GLOBAL='/tmp/evil'; git p`,
    `$env:GIT_CONFIG_COUNT='1'; git p`,
    `$k='GIT_CONFIG_'+'COUNT'; [Environment]::SetEnvironmentVariable($k,'1'); git p`,
    `$x='GIT_CONFIG_'+'COUNT'; Set-Item "env:$x" 1; git p`,
    `GIT_TERMINAL_PROMPT=1 git p`,
    `\${env:x}='1'; git p`,
    `$x = $env:GIT_CONFIG_COUNT = '1'; git p`,
    `$x = $env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`,
    `$x=$env:GIT_CONFIG_GLOBAL='/tmp/evil'; git commit -m x`,
    `$x = @"\n$($k='GIT_CONFIG_'+'COUNT'; [Environment]::SetEnvironmentVariable($k,'1'))\n"@; git p`,
    `[string] $env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`,
    `[string[]]$env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`,
  ]) {
    parserDenies(cmd, undefined, 'identity-git', () => guard.answerCall({ command: cmd, provider: 'codex', cwd: strangerGitRepo.work, canOverwrite: false, env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath }, tableFile: fx.tableFile, platform: process.platform }));
  }
  parserDenies(`$env:GIT_DIR='/tmp/x'; git commit -m x`, undefined, 'identity-git', () => guard.answerCall({ command: `$env:GIT_DIR='/tmp/x'; git commit -m x`, provider: 'codex', cwd: strangerGitRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform }));
  parserDenies(`$x=$env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`, undefined, 'identity-git', () => call(`$x=$env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$x=$env:GIT_CONFIG_GLOBAL ='/tmp/evil'; git commit -m x`, undefined, 'identity-git', () => call(`$x=$env:GIT_CONFIG_GLOBAL ='/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$x = $env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`, undefined, 'identity-git', () => call(`$x = $env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$x=$env:GIT_CONFIG_GLOBAL='/tmp/evil'; git commit -m x`, undefined, 'identity-git', () => call(`$x=$env:GIT_CONFIG_GLOBAL='/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$x =$env:GIT_CONFIG_GLOBAL='/tmp/evil'; git commit -m x`, undefined, 'identity-git', () => call(`$x =$env:GIT_CONFIG_GLOBAL='/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`[string] $x=$env:GIT_CONFIG_GLOBAL='/tmp/evil'; git commit -m x`, undefined, 'identity-git', () => call(`[string] $x=$env:GIT_CONFIG_GLOBAL='/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$x = $y=[string] $env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`, undefined, 'identity-git', () => call(`$x = $y=[string] $env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$a, $env:GIT_CONFIG_GLOBAL = '1', '/tmp/evil'; git commit -m x`, undefined, 'identity-git', () => call(`$a, $env:GIT_CONFIG_GLOBAL = '1', '/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$env:GIT_CONFIG_GLOBAL, $b = '/tmp/evil', '1'; git commit -m x`, undefined, 'identity-git', () => call(`$env:GIT_CONFIG_GLOBAL, $b = '/tmp/evil', '1'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$env:GIT_CONFIG_GLOBAL,$b='/tmp/evil','1'; git commit -m x`, undefined, 'identity-git', () => call(`$env:GIT_CONFIG_GLOBAL,$b='/tmp/evil','1'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$a,$env:GIT_CONFIG_GLOBAL,$c='1','/tmp/evil','3'; git commit -m x`, undefined, 'identity-git', () => call(`$a,$env:GIT_CONFIG_GLOBAL,$c='1','/tmp/evil','3'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$a,$b,$env:GIT_CONFIG_GLOBAL='1','2','/tmp/evil'; git commit -m x`, undefined, 'identity-git', () => call(`$a,$b,$env:GIT_CONFIG_GLOBAL='1','2','/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$env:GIT_CONFIG_GLOBAL ,$b = '/tmp/evil', '1'; git commit -m x`, undefined, 'identity-git', () => call(`$env:GIT_CONFIG_GLOBAL ,$b = '/tmp/evil', '1'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$a ,$env:GIT_CONFIG_GLOBAL ,$b = '1', '/tmp/evil', '2'; git commit -m x`, undefined, 'identity-git', () => call(`$a ,$env:GIT_CONFIG_GLOBAL ,$b = '1', '/tmp/evil', '2'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$x = $env:GIT_CONFIG_GLOBAL, $b = '/tmp/evil', '1'; git commit -m x`, undefined, 'identity-git', () => call(`$x = $env:GIT_CONFIG_GLOBAL, $b = '/tmp/evil', '1'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$x = $env:GIT_CONFIG_GLOBAL,$b='/tmp/evil','1'; git commit -m x`, undefined, 'identity-git', () => call(`$x = $env:GIT_CONFIG_GLOBAL,$b='/tmp/evil','1'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$x = $env:GIT_CONFIG_GLOBAL ,$b = '/tmp/evil', '1'; git commit -m x`, undefined, 'identity-git', () => call(`$x = $env:GIT_CONFIG_GLOBAL ,$b = '/tmp/evil', '1'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`$a['k'],$env:GIT_CONFIG_GLOBAL,$c=1,'/tmp/evil',3; git commit -m x`, undefined, 'identity-git', () => call(`$a['k'],$env:GIT_CONFIG_GLOBAL,$c=1,'/tmp/evil',3; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`\${a=b}, $env:GIT_CONFIG_GLOBAL, $c = 1, '/tmp/evil', 3; git commit -m x`, undefined, 'identity-git', () => call(`\${a=b}, $env:GIT_CONFIG_GLOBAL, $c = 1, '/tmp/evil', 3; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies(`export GIT_CONFIG_GLOBAL='${cfgPath}'; $x = $env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`, undefined, 'identity-git', () => call(`export GIT_CONFIG_GLOBAL='${cfgPath}'; $x = $env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`));

  // Explicit shell rejects cross-shell assignments; heredoc/here-string cannot cross-satisfy modes.
  parserDenies(`$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git commit -m x`, 'bash', 'identity-git', () => call(`$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git commit -m x`, { shell: 'bash' }));
  parserDenies(`export GIT_CONFIG_GLOBAL='${cfgPath}'; git commit -m x`, 'powershell', 'identity-git', () => call(`export GIT_CONFIG_GLOBAL='${cfgPath}'; git commit -m x`, { shell: 'powershell' }));
  parserDenies(`cat <<EOF\n\nEOF\n$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git commit -m x`, undefined, 'identity-git', () => call(`cat <<EOF\n\nEOF\n$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git commit -m x`));
  assert.match(call(`$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git commit -m x`, { platform: 'win32', shell: 'bash' })?.reason ?? '', /Put GIT_CONFIG_GLOBAL='/);
  assert.match(call('ls && git commit -m x', { platform: 'win32', shell: 'bash' })?.reason ?? '', /Put GIT_CONFIG_GLOBAL='/);
  assert.match(call('git commit -m x', { platform: 'win32', shell: 'powershell' })?.reason ?? '', /Start the call with \$env:GIT_CONFIG_GLOBAL = '/);

  // Unknown shell denies export and $env: GIT_CONFIG_GLOBAL while allowing inline and direct env.
  parserDenies(`export GIT_CONFIG_GLOBAL='${cfgPath}'; git push`, 'unknown', 'identity-git', () => call(`export GIT_CONFIG_GLOBAL='${cfgPath}'; git push`, { shell: 'unknown' }));
  parserDenies(`$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git push`, 'unknown', 'identity-git', () => call(`$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git push`, { shell: 'unknown' }));
  assert.equal(call(`GIT_CONFIG_GLOBAL='${cfgPath}' git commit -m x`, { shell: 'unknown' }), null);
  assert.equal(call('git commit -m x', { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath }, shell: 'unknown' }), null);

  // Case-folded win32 env variable matching catches unset git_config_global.
  parserDenies('unset git_config_global; git commit -m x', undefined, 'identity-git', () => call('unset git_config_global; git commit -m x', { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath }, platform: 'win32' }));

  // Missing or mismatched HOME/USERPROFILE rejects $HOME/~/$env:USERPROFILE.
  parserDenies('GIT_CONFIG_GLOBAL="$HOME/.pact/gh-app-codex.gitconfig" git commit -m x', undefined, 'identity-git', () => call('GIT_CONFIG_GLOBAL="$HOME/.pact/gh-app-codex.gitconfig" git commit -m x', { env: {} }));
  parserDenies('GIT_CONFIG_GLOBAL=~/.pact/gh-app-codex.gitconfig git commit -m x', undefined, 'identity-git', () => call('GIT_CONFIG_GLOBAL=~/.pact/gh-app-codex.gitconfig git commit -m x', { env: { HOME: '/other' } }));

  // Enclosing / | / & / subshell boundaries disqualify env.GIT_CONFIG_GLOBAL when the text has an override word (PACT-138).
  parserDenies('(git commit -m credential)', undefined, 'identity-git', () => call('(git commit -m credential)', { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  parserDenies('echo credential | git commit -m x', undefined, 'identity-git', () => call('echo credential | git commit -m x', { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }));
  assert.equal(call('git status && git commit -m x', { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }), null);

  // Claude provider runs git override/unset guard while passing normal settings-env writes and judging the cleaner's rows (PACT-179).
  const claudeCfg = join(fx.pactDir, 'gh-app-claude.gitconfig').replaceAll('\\', '/');
  const claudeEnv = { HOME: fx.home, GIT_CONFIG_GLOBAL: claudeCfg, GIT_TERMINAL_PROMPT: '0' };
  assert.equal(call('git commit -m x', { provider: 'claude', env: claudeEnv }), null);
  assert.equal(call('git push', { provider: 'claude', env: claudeEnv }), null);
  assert.deepEqual(call('git worktree remove w', { provider: 'claude', env: claudeEnv }), { decision: 'deny', id: 'worktree-remove' });
  for (const cmd of [
    'env -u GIT_CONFIG_GLOBAL git push',
    'GIT_CONFIG_GLOBAL=/tmp/other git commit -m x',
    'GIT_TERMINAL_PROMPT=1 git push',
    'git -c user.email=x commit -m y',
    'git -c alias.p=push p',
    'GIT_CONFIG_SYSTEM=/dev/null git push',
    'GIT_ASKPASS=/bin/false git push',
    'env -S "git push"',
  ]) parserDenies(cmd, undefined, 'identity-git', () => call(cmd, { provider: 'claude', env: claudeEnv }));
});

// #PACT-120 #PACT-119 C6
test('C6: precedence (cleaner > gh > git) and Antigravity overwrite_ask vs deny gating', t => {
  const fx = makePinFixture(t);
  const ownerRepo = makeGitRepo(t, { remoteUrl: 'https://github.com/OwnerLogin/own.git' });
  const cfgPath = join(fx.pactDir, 'gh-app-antigravity.gitconfig').replaceAll('\\', '/');
  const call = (command, { canOverwrite = true, platform = 'win32', env = { USERPROFILE: fx.home } } = {}) =>
    guard.answerCall({ command, provider: 'antigravity', cwd: ownerRepo.work, canOverwrite, env, tableFile: fx.tableFile, platform });

  // Cleaner beats gh and git; gh beats git.
  assert.equal(call('gh pr create -t x -b y && git worktree remove w')?.id, 'worktree-remove');
  parserDenies('git commit -m x && gh pr create -t x -b y', undefined, 'identity-gh', () => call('git commit -m x && gh pr create -t x -b y'));

  // Simple git write with canOverwrite=true yields overwrite_ask with shell-appropriate escaping.
  const winOw = call('git commit -m "fix: msg"');
  assert.equal(winOw?.decision, 'overwrite_ask');
  assert.equal(winOw?.id, 'identity-git');
  assert.equal(winOw?.overwriteCommand, `$env:GIT_CONFIG_GLOBAL = '${cfgPath.replaceAll("'", "''")}'; $env:GIT_TERMINAL_PROMPT = '0'; git commit -m "fix: msg"`);

  // PACT-187 C1: a table ask on the same git segment no longer hides the rewrite; the ask's rule is added to its reason.
  const askOw = call('git commit -m "cleaner.mjs remove --override"');
  assert.equal(askOw?.decision, 'overwrite_ask', JSON.stringify(askOw));
  assert.equal(askOw.id, 'identity-git');
  assert.equal(askOw.overwriteCommand, `$env:GIT_CONFIG_GLOBAL = '${cfgPath.replaceAll("'", "''")}'; $env:GIT_TERMINAL_PROMPT = '0'; git commit -m "cleaner.mjs remove --override"`);
  assert.match(askOw.reason, /\(rule cleaner-override\)\.$/);

  const posixOw = call('git commit -m x', { platform: 'linux', env: { HOME: fx.home } });
  assert.equal(posixOw?.decision, 'overwrite_ask');
  assert.equal(posixOw?.overwriteCommand, `GIT_CONFIG_GLOBAL='${cfgPath.replaceAll("'", "'\\''")}' GIT_TERMINAL_PROMPT=0 git commit -m x`);

  // Prose -c user.email inside -m still overwrites cleanly (inspected via parsed tokens, not substring).
  assert.equal(call('git commit -m "-c user.email=x"')?.decision, 'overwrite_ask');
  assert.equal(call('git -c "foo=bar" commit -m \'a`b\'')?.decision, 'overwrite_ask');

  // Quoted single-quote in pin directory escapes cleanly in overwriteCommand on both shells.
  const qHome = join(tempDir(t, 'pact-q-'), "o'x");
  const qPact = join(qHome, '.pact');
  mkdirSync(qPact, { recursive: true });
  const qPin = join(qPact, 'github.json');
  writeFileSync(qPin, JSON.stringify({ owner: { login: 'OwnerLogin', id: 99 }, apps: { antigravity: { app_id: 12, slug: 'my-ag-app', bot_login: 'my-ag-app[bot]', bot_id: 23 } } }));
  const qCfg = join(qPact, 'gh-app-antigravity.gitconfig').replaceAll('\\', '/');
  writeFileSync(qCfg, '[credential]\n\thelper = ""\n');
  assert.equal(guard.answerCall({ command: 'git commit -m x', provider: 'antigravity', cwd: ownerRepo.work, canOverwrite: true, env: { USERPROFILE: qHome }, tableFile: fx.tableFile, pinFile: qPin, platform: 'win32' })?.overwriteCommand, `$env:GIT_CONFIG_GLOBAL = '${qCfg.replaceAll("'", "''")}'; $env:GIT_TERMINAL_PROMPT = '0'; git commit -m x`);
  assert.equal(guard.answerCall({ command: 'git commit -m x', provider: 'antigravity', cwd: ownerRepo.work, canOverwrite: true, env: { HOME: qHome }, tableFile: fx.tableFile, pinFile: qPin, platform: 'linux' })?.overwriteCommand, `GIT_CONFIG_GLOBAL='${qCfg.replaceAll("'", "'\\''")}' GIT_TERMINAL_PROMPT=0 git commit -m x`);

  // Compound, wrapped, $(, backtick/backslash escaping, unknown leading flag, -c override, canOverwrite=false fall back to deny.
  for (const [cmd, opts] of [
    ['git commit -m x', { canOverwrite: false }],
    ['ls && git commit -m x', {}],
    ['env git commit -m x', {}],
    ['time git commit -m x', {}],
    ['echo $(git commit -m x)', {}],
    ['git commit -m "$(echo hi)"', {}],
    ['# lead\ngit commit -m x', {}],
    ['set FOO=1; git commit -m x', {}],
    ['FOO=1 git commit -m x', {}],
    ['git --unknown commit -m x', {}],
    ['git \\commit -m x', {}],
    ['git `commit -m x', {}],
    ['git commit -m x `ls`', { platform: 'linux' }],
    ['git -c user.name=bad commit -m x', {}],
    ['git -c remote.origin.url=x commit -m x', {}],
    ['git -c core.sshCommand=x commit -m x', {}],
    ['git -c alias.p=push p', {}],
    ['git -c "u`ser.name=bad" commit -m x', {}],
    ['git -c "a`b=c" commit -m x', {}],
    ['git -c "foo=bar" -c "baz`qux=1" commit -m x', {}],
    ['git --config-env=a=B commit -m x', {}],
    ['GIT_CONFIG_COUNT=1 git p', {}],
  ]) {
    const res = parserDenies(cmd, undefined, 'identity-git', () => call(cmd, opts));
    assert.equal(res?.overwriteCommand, undefined, cmd);
  }

  // Curly single quotes in expected pin path disqualify win32 overwrite_ask.
  const curlyHome = join(tempDir(t, 'pact-curly-'), 'o\u2019x');
  const curlyPact = join(curlyHome, '.pact');
  mkdirSync(curlyPact, { recursive: true });
  const curlyPin = join(curlyPact, 'github.json');
  writeFileSync(curlyPin, JSON.stringify({ owner: { login: 'OwnerLogin', id: 99 }, apps: { antigravity: { app_id: 12, slug: 'my-ag-app', bot_login: 'my-ag-app[bot]', bot_id: 23 } } }));
  writeFileSync(join(curlyPact, 'gh-app-antigravity.gitconfig'), '[credential]\n\thelper = ""\n');
  const curlyRes = parserDenies('git commit -m x', undefined, null, () => guard.answerCall({ command: 'git commit -m x', provider: 'antigravity', cwd: ownerRepo.work, canOverwrite: true, env: { USERPROFILE: curlyHome }, tableFile: fx.tableFile, pinFile: curlyPin, platform: 'win32' }));
  assert.equal(curlyRes?.overwriteCommand, undefined);
});

// #PACT-120 #PACT-119 C11
test('C11: zero secret/URL/command leakage in reasons and 1 MiB adversarial inputs complete under 3000 ms', t => {
  const SECRET_CMD = 'SECRET_CMD_XYZ';
  const SECRET_URL = 'https://github.com/OwnerLogin/SECRET_REPO_XYZ.git';
  const fx = makePinFixture(t, { owner: { login: 'OwnerLogin', id: 998877 } });
  const ownerRepo = makeGitRepo(t, { remoteUrl: SECRET_URL });

  for (const [cmd, provider] of [
    [`gh pr create -t ${SECRET_CMD} -b body`, 'codex'],
    [`gh pr create -t ${SECRET_CMD} -b body`, 'claude'],
    [`ls && git commit -m ${SECRET_CMD}`, 'antigravity'],
    [`git -c user.email=${SECRET_CMD} commit -m x`, 'antigravity'],
  ]) {
    const res = parserDenies(cmd, undefined, null, () => guard.answerCall({ command: cmd, provider, cwd: ownerRepo.work, canOverwrite: true, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform }));
    for (const leak of [SECRET_CMD, SECRET_URL, 'SECRET_REPO_XYZ', 'OwnerLogin', '998877', 'my-codex-app']) {
      assert.ok(!res.reason.includes(leak), `${leak} leaked into ${res.reason}`);
    }
  }

  for (const unit of ['git commit;', 'mise x ', 'git -c a=b ', 'gh api -p ', 'env -u X ', `@"${' '.repeat(64)}`, 'a; ', 'x && ', '<< a ', 'git * ', 'git ', '@\' ', '(', '"', 'env -u ']) {
    const big = unit === 'git commit;' ? unit.repeat(80000) : unit.repeat(Math.floor(guard.COMMAND_MAX / unit.length));
    const started = Date.now();
    guard.answerCall({ command: big, provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform });
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 3000, `${unit} took ${elapsed} ms (>= 3000 ms)`);
  }
  {
    const started = Date.now();
    const command = `gh pr merge 1\n${'${'.repeat(450000)}`;
    parserDenies(command, undefined, 'identity-gh', () => guard.answerCall({ command, provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform }));
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 3000, `brace pad took ${elapsed} ms (>= 3000 ms)`);
  }
  {
    const started = Date.now();
    const command = `${'A'.repeat(400000)} ${'x{'.repeat(100000)}; git push`;
    parserDenies(command, undefined, 'identity-git', () => guard.answerCall({ command, provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform }));
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 3000, `upper token0 brace pad took ${elapsed} ms (>= 3000 ms)`);
  }
  for (const [label, command, expectedId] of [
    ['ps var eq DoS', '[' + 'a='.repeat(450000) + '; gh pr merge 1', 'identity-gh'],
    ['ps cast eq DoS', '[' + 'A'.repeat(400000) + '] ' + 'a='.repeat(200000) + '; git push', 'identity-git'],
    ['dot-quote command pos', 'call '.repeat(50000) + " .''".repeat(50000) + '; gh pr merge 1', 'identity-gh'],
    ['dot-quote cursor pos', ".'call' ".repeat(50000) + '; gh pr merge 1', 'identity-gh'],
    ['chained ps brackets DoS', '$x = $y' + '=['.repeat(190000) + ']'.repeat(190000) + '; git push', 'identity-git'],
    ['chained ps unclosed env brace DoS', '$x = ' + '${env:'.repeat(150000) + '=1; git push', 'identity-git'],
  ]) {
    const started = Date.now();
    const ask = () => guard.answerCall({ command, provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform });
    // PACT-187 T4b: the two `a=` runs are kept off C5's replay. The rows' environment reading runs out of memory on
    // them (each `a=` reads its value to the end of the text), which T4b doesn't change; the PACT-187 record names it.
    if (/^ps (?:var|cast) eq/.test(label)) assert.equal(ask()?.id, expectedId, label);
    else parserDenies(command, undefined, expectedId, ask);
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 3000, `${label} took ${elapsed} ms (>= 3000 ms)`);
  }
});

// ------------------------------------------------------------ PACT-121: harness wrappers and Claude launcher (Spec 0010 S4, S5)

function makeWrapperPinAt(at, t, { posterOn = true, apps, owner = { login: 'OwnerLogin', id: 998877 } } = {}) {
  const pactDir = dirname(at.dir);
  const resolvedApps = apps ?? {
    codex: { app_id: 11, slug: 'my-codex-app', bot_login: 'my-codex-app[bot]', bot_id: 22 },
    antigravity: { app_id: 12, slug: 'my-ag-app', bot_login: 'my-ag-app[bot]', bot_id: 23 },
    claude: { app_id: 13, slug: 'my-claude-app', bot_login: 'my-claude-app[bot]', bot_id: 24 },
  };
  writeFileSync(join(at.dir, 'rules.json'), JSON.stringify({ rules: ALL, identity: { enabled: true, posterOn } }));
  writeFileSync(join(pactDir, 'github.json'), JSON.stringify({ owner, apps: resolvedApps }));
  for (const p of Object.keys(resolvedApps)) writeFileSync(join(pactDir, `gh-app-${p}.gitconfig`), '[credential]\n\thelper = ""\n');
  const ownerRepo = makeGitRepo(t, { remoteUrl: 'https://github.com/OwnerLogin/SECRET_REPO_XYZ.git' });
  const strangerRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/other-repo.git' });
  return { pactDir, ownerRepo, strangerRepo };
}

// #PACT-121 #PACT-119 C7
test('C7: GUARD_SCRIPTS includes claude while GUARD_FORMATS stays codex/antigravity and claude launcher emits PreToolUse deny', () => {
  assert.deepEqual([...core.GUARD_FORMATS], ['codex', 'antigravity']);
  assert.deepEqual([...core.GUARD_SCRIPTS], ['guard', 'claude', 'codex', 'antigravity']);
  const launcher = core.guardLauncherText('claude');
  assert.match(launcher, /set "NODE_OPTIONS="/);
  assert.match(launcher, /set "NoDefaultCurrentDirectoryInExePath=1"/);
  assert.match(launcher, /call node "%~dp0claude\.mjs"/);
  assert.match(
    launcher,
    /\r\necho \{"hookSpecificOutput":\{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"The pact's guard could not start; run the pact's dry run\."\}\}\r\nexit \/b 0\r\n$/,
  );
});

// #PACT-139 C1, C2: a lens runs on the model its own file sets, whatever model its caller is on.
test('PACT-139: the claude wrapper refuses a lens call that names a model, and answers no other Agent call', t => {
  const at = installed(t);
  if (WIN) writeFileSync(join(at.dir, 'claude.cmd'), core.guardLauncherText('claude'));
  const run = tool_input => runHook(at, 'claude', { tool_name: 'Agent', tool_input, cwd: at.cwd });
  const lens = { subagent_type: 'behaviour-lens', description: 'd', prompt: 'p' };
  const refusal = 'A lens runs on the model its own file sets. Make the same Agent call again without `model`.';

  for (const [subagent_type, model] of [['behaviour-lens', 'sonnet'], ['adversarial-lens', 'opus']]) denied(run({ ...lens, subagent_type, model }), 'claude', refusal);

  assert.deepEqual(run(lens), SILENT);
  assert.deepEqual(run({ ...lens, subagent_type: 'scout', model: 'sonnet' }), SILENT);
  assert.deepEqual(run({ description: 'd', prompt: 'p', model: 'sonnet' }), SILENT);
  denied(run([]), 'claude', failure('call'));
});

// #PACT-121 #PACT-119 C2, C7, C11
test('C2, C7, C11, PACT-179: claude wrapper enforces gh and git overrides with shell hint, judges the cleaner rows, answers hookSpecificOutput deny, and fails closed', t => {
  const at = installed(t);
  if (WIN) writeFileSync(join(at.dir, 'claude.cmd'), core.guardLauncherText('claude'));
  const { pactDir, ownerRepo, strangerRepo } = makeWrapperPinAt(at, t);
  const claudeCfg = join(pactDir, 'gh-app-claude.gitconfig').replaceAll('\\', '/');
  const claudeEnv = { HOME: at.home, USERPROFILE: at.home, GIT_CONFIG_GLOBAL: claudeCfg, GIT_TERMINAL_PROMPT: '0' };
  const call = (tool_name, command, ...rest) => {
    const cwd = rest.length ? rest[0] : ownerRepo.work;
    return { tool_name, tool_input: { command }, ...(cwd === undefined ? {} : { cwd }) };
  };
  const run = (stdin, opts = {}) => runHook(at, 'claude', stdin, { env: claudeEnv, ...opts });

  // Plain gh writes deny in hookSpecificOutput shape for both Bash and PowerShell.
  for (const toolName of ['Bash', 'PowerShell']) {
    const ghRes = run(call(toolName, 'gh pr create -t SECRET_CMD_XYZ -b body'));
    assert.equal(ghRes.code, 0, JSON.stringify(ghRes));
    assert.equal(ghRes.stderr, '');
    const parsed = JSON.parse(ghRes.stdout);
    assert.equal(parsed.hookSpecificOutput.hookEventName, 'PreToolUse');
    assert.equal(parsed.hookSpecificOutput.permissionDecision, 'deny');
    assert.match(parsed.hookSpecificOutput.permissionDecisionReason, /poster\.mjs.*gh-app\.mjs" gh --provider claude/);
    assert.doesNotMatch(ghRes.stdout, /SECRET_CMD_XYZ|SECRET_REPO_XYZ|OwnerLogin|998877|my-claude-app/);
  }

  // Shell hint matches tool_name: Bash rejects PowerShell $env:GH_REPO, PowerShell accepts it and rejects Bash export.
  denied(run(call('Bash', '$env:GH_REPO = "Stranger/repo"; gh pr create -t x -b y')), 'claude', JSON.parse(run(call('Bash', 'gh pr create -t x -b y')).stdout).hookSpecificOutput.permissionDecisionReason);
  assert.deepEqual(run(call('PowerShell', '$env:GH_REPO = "Stranger/repo"; gh pr create -t x -b y')), SILENT);
  denied(run(call('PowerShell', 'export GH_REPO=Stranger/repo; gh pr create -t x -b y')), 'claude', JSON.parse(run(call('PowerShell', 'gh pr create -t x -b y')).stdout).hookSpecificOutput.permissionDecisionReason);
  assert.deepEqual(run(call('Bash', 'export GH_REPO=Stranger/repo; gh pr create -t x -b y')), SILENT);

  // The cleaner's rows are judged (PACT-179), and normal settings-env git writes pass; overrides/unsets deny with identity-git (never overwrite).
  denied(run(call('Bash', 'git worktree remove w')), 'claude', blocks('worktree-remove'));
  assert.deepEqual(run(call('Bash', 'git commit -m x')), SILENT);
  assert.deepEqual(run(call('Bash', 'git commit -m x', strangerRepo.work)), SILENT);
  for (const cmd of ['env -u GIT_CONFIG_GLOBAL git push', 'git -c user.email=SECRET_CMD_XYZ commit -m x', 'GIT_CONFIG_GLOBAL=/tmp/other git commit -m x']) {
    const r = run(call('Bash', cmd));
    assert.equal(r.code, 0, JSON.stringify(r));
    const parsed = JSON.parse(r.stdout);
    assert.equal(parsed.hookSpecificOutput.permissionDecision, 'deny');
    assert.match(parsed.hookSpecificOutput.permissionDecisionReason, /Plain git writes are blocked while agent-identity is on for claude/);
    assert.doesNotMatch(r.stdout, /SECRET_CMD_XYZ|SECRET_REPO_XYZ|OwnerLogin|998877|my-claude-app/);
  }

  // Missing or relative cwd fails closed on candidate writes (even inside stranger repo), while non-candidates pass.
  assert.deepEqual(run(call('Bash', 'ls -la', undefined)), SILENT);
  for (const [badCwd, procCwd] of [[undefined, strangerRepo.work], ['', ownerRepo.work], ['relative/path', ownerRepo.work]]) {
    const r = run(call('Bash', 'git -c user.email=x commit -m y', badCwd), { cwd: procCwd });
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
  }

  // Spy guard confirms exact answerCall arguments: provider, canOverwrite: false, omitted cwd, shell per tool_name, and failure isolation.
  const spy = installed(t);
  if (WIN) writeFileSync(join(spy.dir, 'claude.cmd'), core.guardLauncherText('claude'));
  writeFileSync(join(spy.dir, 'guard.mjs'), `
    export function answerCall(opts) {
      if (opts.command === 'CHECK_ARGS') {
        const ok = opts.provider === 'claude' && opts.canOverwrite === false && opts.cwd === '/abs/dir' &&
          (opts.shell === 'bash' || opts.shell === 'powershell');
        return ok ? { decision: 'deny', id: 'identity-git', reason: 'shell=' + opts.shell } : { decision: 'ask', id: 'bad' };
      }
      if (opts.command === 'CHECK_OMITTED') {
        const ok = Object.hasOwn(opts, 'cwd') && opts.cwd === undefined;
        return ok ? { decision: 'deny', id: 'identity-git', reason: 'cwd=undefined' } : { decision: 'ask', id: 'bad' };
      }
      if (opts.command === 'TABLE_ASK') return { decision: 'ask', id: 'cleaner' };
      if (opts.command === 'BAD_ID') return { decision: 'deny', id: 'Not An Id' };
      if (opts.command === 'UNEXPECTED_OW') return { decision: 'overwrite_ask', id: 'identity-git', reason: 'r', overwriteCommand: 'x' };
      if (opts.command === 'PIN_ERR') throw Object.assign(new Error('SECRET_RAW'), { code: 'pin' });
      if (opts.command === 'NEXT_TICK') { process.nextTick(() => { throw new Error('SECRET_TICK'); }); return null; }
      if (opts.command === 'PROMISE_REJ') { Promise.reject(new Error('SECRET_REJ')); return null; }
      return null;
    }
  `);
  denied(runHook(spy, 'claude', call('Bash', 'CHECK_ARGS', '/abs/dir')), 'claude', 'shell=bash');
  denied(runHook(spy, 'claude', call('PowerShell', 'CHECK_ARGS', '/abs/dir')), 'claude', 'shell=powershell');
  denied(runHook(spy, 'claude', call('Bash', 'CHECK_OMITTED', undefined)), 'claude', 'cwd=undefined');
  denied(runHook(spy, 'claude', call('Bash', 'TABLE_ASK', '/abs/dir')), 'claude', asksOwner('cleaner'), 'ask');
  denied(runHook(spy, 'claude', call('Bash', 'BAD_ID', '/abs/dir')), 'claude', failure('internal'));
  denied(runHook(spy, 'claude', call('Bash', 'UNEXPECTED_OW', '/abs/dir')), 'claude', failure('internal'));
  const pinErr = runHook(spy, 'claude', call('Bash', 'PIN_ERR', '/abs/dir'));
  denied(pinErr, 'claude', failure('pin'));
  assert.doesNotMatch(pinErr.stdout, /SECRET_RAW/);
  const tickErr = runHook(spy, 'claude', call('Bash', 'NEXT_TICK', '/abs/dir'));
  denied(tickErr, 'claude', failure('internal'));
  assert.doesNotMatch(`${tickErr.stdout}${tickErr.stderr}`, /SECRET_TICK/);
  const rejErr = runHook(spy, 'claude', call('Bash', 'PROMISE_REJ', '/abs/dir'));
  denied(rejErr, 'claude', failure('internal'));
  assert.doesNotMatch(`${rejErr.stdout}${rejErr.stderr}`, /SECRET_REJ/);

  // Malformed JSON, call schema, size, table, pin, missing guard, and NODE_OPTIONS crash all deny without leaking secrets.
  const SECRET = 'SECRET_TOKEN_claude99';
  const checkFail = (stdin, code, opts = {}) => {
    const r = runHook(at, 'claude', stdin, opts);
    denied(r, 'claude', failure(code));
    assert.doesNotMatch(`${r.stdout}${r.stderr}`, new RegExp(SECRET));
  };
  for (const bad of ['', `{ ${SECRET}`]) checkFail(bad, 'input');
  for (const bad of [
    null,
    [],
    { tool_name: 'Write', tool_input: { command: SECRET } },
    { tool_name: 'Bash', tool_input: [] },
    { tool_name: 'Bash', tool_input: { command: 123 } },
    { tool_name: 'Bash', tool_input: { command: SECRET }, cwd: 123 },
    { tool_name: 'Bash', tool_input: { command: SECRET }, cwd: null },
  ]) checkFail(JSON.stringify(bad), 'call');
  checkFail(call('Bash', `${SECRET} ${'x'.repeat(guard.COMMAND_MAX)}`), 'size');
  checkFail(`${SECRET}${' '.repeat(9 * 1024 * 1024)}`, 'size');

  const envBadNode = { ...claudeEnv, NODE_OPTIONS: `--require=${join(at.home, 'missing.cjs')}` };
  denied(runHook(at, 'claude', call('Bash', 'gh pr create -t x -b y'), { env: envBadNode }), 'claude', JSON.parse(run(call('Bash', 'gh pr create -t x -b y')).stdout).hookSpecificOutput.permissionDecisionReason);

  writeFileSync(join(pactDir, 'github.json'), `{${SECRET}`);
  checkFail(call('Bash', `gh pr create -t ${SECRET} -b y`), 'pin');
  writeFileSync(join(at.dir, 'rules.json'), `{"rules": [${SECRET}`);
  checkFail(call('Bash', `git status ${SECRET}`), 'table');
  rmSync(join(at.dir, 'guard.mjs'));
  checkFail(call('Bash', `git status ${SECRET}`), 'guard');

  if (WIN) {
    const noNode = () => ({ path: join(process.env.SystemRoot, 'System32'), env: { ERRORLEVEL: '0' } });
    const crashes = () => {
      writeFileSync(join(at.dir, 'claude.mjs'), 'process.exit(1);\n');
      return { env: { ERRORLEVEL: '0' } };
    };
    for (const how of [noNode, crashes]) {
      const r = runHook(at, 'claude', call('Bash', `git status ${SECRET}`), how());
      assert.doesNotMatch(`${r.stdout}${r.stderr}`, /SECRET_TOKEN_claude99/);
      assert.equal(r.code, 0, JSON.stringify(r));
      assert.deepEqual(JSON.parse(r.stdout.trim().split(/\r?\n/).at(-1)), {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: "The pact's guard could not start; run the pact's dry run.",
        },
      });
    }
  }
});

// PACT-179 C2, C3, C4: in Claude Code the hook judges the table, and catches what Claude Code's permission rules miss.
test('PACT-179 C2-C4: the claude wrapper denies signet\'s and the cleaner\'s rows past wrappers, paths, case and separators, asks on an ask row, and never judges an Agent prompt', t => {
  const at = installed(t, core.guardRules(['cleaner', 'signet']));
  if (WIN) writeFileSync(join(at.dir, 'claude.cmd'), core.guardLauncherText('claude'));
  const run = (tool_name, tool_input) => runHook(at, 'claude', { tool_name, tool_input, cwd: at.cwd });
  const claudeRules = [...core.SWITCH_DENY.signet, ...core.CLEANER_DENY];
  for (const [command, id] of [
    ['env pass-cli item list SECRET_CMD_XYZ', 'pass-cli'],
    ['/opt/bin/PASS-CLI item list', 'pass-cli'],
    ['echo hi && pass-cli item list', 'pass-cli'],
    ['timeout 5 pass-cli item list', 'pass-cli'],
    ['/usr/bin/git -C x worktree remove y', 'worktree-remove-after-options'],
    ['env GIT worktree remove y', 'worktree-remove'],
  ]) {
    assert.ok(!claudeRules.some(r => permits(r, command)), `Claude Code's permission rules already hold ${command}`);
    for (const tool of ['Bash', 'PowerShell']) {
      const r = run(tool, { command });
      denied(r, 'claude', blocks(id));
      assert.doesNotMatch(r.stdout, /SECRET_CMD_XYZ/);
    }
  }
  denied(run('Bash', { command: ONE['cleaner-override'] }), 'claude', asksOwner('cleaner-override'), 'ask');
  assert.deepEqual(run('Bash', { command: 'git status' }), SILENT);
  assert.deepEqual(run('Agent', { subagent_type: 'scout', description: 'd', prompt: 'run pass-cli item list' }), SILENT);
});

// PACT-179 C6: an ask row in the same command never turns an identity deny into a prompt.
test('PACT-179 C6: with the cleaner and agent-identity on, a command holding the cleaner override and an owner gh write is denied by identity, not asked', t => {
  const at = installed(t);
  if (WIN) writeFileSync(join(at.dir, 'claude.cmd'), core.guardLauncherText('claude'));
  const { pactDir, ownerRepo } = makeWrapperPinAt(at, t);
  const env = { HOME: at.home, USERPROFILE: at.home, GIT_CONFIG_GLOBAL: join(pactDir, 'gh-app-claude.gitconfig').replaceAll('\\', '/'), GIT_TERMINAL_PROMPT: '0' };
  const run = command => runHook(at, 'claude', { tool_name: 'Bash', tool_input: { command }, cwd: ownerRepo.work }, { env });
  denied(run(ONE['cleaner-override']), 'claude', asksOwner('cleaner-override'), 'ask');
  const ghReason = JSON.parse(run('gh pr create -t x -b y').stdout).hookSpecificOutput.permissionDecisionReason;
  assert.match(ghReason, /gh-app\.mjs" gh --provider claude/);
  for (const command of [`${ONE['cleaner-override']}; gh pr create -t x -b y`, `gh pr create -t x -b y && ${ONE['cleaner-override']}`]) denied(run(command), 'claude', ghReason);
  // Antigravity takes the same precedence: an identity deny beats its force_ask.
  const ag = runHook(at, 'antigravity', { toolCall: { name: 'run_command', args: { CommandLine: `${ONE['cleaner-override']}; gh pr create -t x -b y`, Cwd: ownerRepo.work } } }, { env });
  const agAnswer = JSON.parse(ag.stdout);
  assert.equal(agAnswer.decision, 'deny', JSON.stringify(ag));
  assert.match(agAnswer.reason, /gh-app\.mjs" gh --provider antigravity/);
});

// #PACT-121 #PACT-119 C2, C6, C11
test('C2, C6, C11: antigravity wrapper handles overwrite_ask on run_command only, Cwd precedence, shell hint, and pin failures', t => {
  const at = installed(t);
  const { pactDir, ownerRepo, strangerRepo } = makeWrapperPinAt(at, t);
  const cfgPath = join(pactDir, 'gh-app-antigravity.gitconfig').replaceAll('\\', '/');
  const agEnv = { HOME: at.home, USERPROFILE: at.home };
  const run = (call, opts = {}) => runHook(at, 'antigravity', call, { env: agEnv, ...opts });

  // Simple git write on run_command returns force_ask + overwrite (never allow).
  const ow = run({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m "SECRET_CMD_XYZ"', Cwd: ownerRepo.work } }, stepIdx: 1 });
  assert.equal(ow.code, 0, JSON.stringify(ow));
  const owJson = JSON.parse(ow.stdout);
  assert.equal(owJson.decision, 'force_ask');
  assert.equal(owJson.reason, 'Setting GIT_CONFIG_GLOBAL for antigravity so git writes use the pinned app.');
  const expectedPrefix = WIN
    ? `$env:GIT_CONFIG_GLOBAL = '${cfgPath.replaceAll("'", "''")}'; $env:GIT_TERMINAL_PROMPT = '0'; `
    : `GIT_CONFIG_GLOBAL='${cfgPath.replaceAll("'", "'\\''")}' GIT_TERMINAL_PROMPT=0 `;
  assert.equal(owJson.overwrite.CommandLine, `${expectedPrefix}git commit -m "SECRET_CMD_XYZ"`);
  assert.doesNotMatch(owJson.reason, /SECRET_CMD_XYZ|SECRET_REPO_XYZ|OwnerLogin|998877|my-ag-app/);

  // Compound run_command, gh write, manage_task send_input, and send_command_input deny without overwrite (even with stranger workspacePaths/cwd or cross-line export/$env: under unknown shell), while explicit -R stranger exempts.
  for (const call of [
    { toolCall: { name: 'run_command', args: { CommandLine: 'ls && git commit -m SECRET_CMD_XYZ', Cwd: ownerRepo.work } } },
    { toolCall: { name: 'run_command', args: { CommandLine: 'gh pr create -t SECRET_CMD_XYZ -b body', Cwd: ownerRepo.work } } },
    { toolCall: { name: 'manage_task', args: { Action: 'send_input', Input: 'git commit -m SECRET_CMD_XYZ\n', TaskId: 't' } }, cwd: strangerRepo.work, workspacePaths: [strangerRepo.work] },
    { toolCall: { name: 'send_command_input', args: { CommandId: 'c', Input: 'git commit -m SECRET_CMD_XYZ\n' } }, cwd: strangerRepo.work, workspacePaths: [strangerRepo.work] },
    { toolCall: { name: 'manage_task', args: { Action: 'send_input', Input: `$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git commit -m SECRET_CMD_XYZ\n`, TaskId: 't' } }, cwd: strangerRepo.work, workspacePaths: [strangerRepo.work] },
    { toolCall: { name: 'manage_task', args: { Action: 'send_input', Input: `export GIT_CONFIG_GLOBAL='${cfgPath}'; git commit -m SECRET_CMD_XYZ\n`, TaskId: 't' } }, cwd: strangerRepo.work, workspacePaths: [strangerRepo.work] },
    { toolCall: { name: 'send_command_input', args: { CommandId: 'c', Input: '$env:GH_REPO = "Stranger/repo"; gh pr create -t SECRET_CMD_XYZ -b y\n' } }, cwd: strangerRepo.work, workspacePaths: [strangerRepo.work] },
    { toolCall: { name: 'send_command_input', args: { CommandId: 'c', Input: 'export GH_REPO=Stranger/repo; gh pr create -t SECRET_CMD_XYZ -b y\n' } }, cwd: strangerRepo.work, workspacePaths: [strangerRepo.work] },
  ]) {
    const r = run(call);
    assert.equal(r.code, 0, JSON.stringify(r));
    const parsed = JSON.parse(r.stdout);
    assert.equal(parsed.decision, 'deny', JSON.stringify(call));
    assert.equal(parsed.overwrite, undefined, JSON.stringify(call));
    assert.doesNotMatch(r.stdout, /SECRET_CMD_XYZ|SECRET_REPO_XYZ|OwnerLogin|998877|my-ag-app/);
  }
  assert.deepEqual(run({ toolCall: { name: 'manage_task', args: { Action: 'send_input', Input: 'gh pr create -R Stranger/repo -t x -b y\n', TaskId: 't' } }, cwd: ownerRepo.work }), SILENT);
  assert.deepEqual(run({ toolCall: { name: 'send_command_input', args: { CommandId: 'c', Input: `GIT_CONFIG_GLOBAL='${cfgPath}' git commit -m x\n` } }, cwd: ownerRepo.work }), SILENT);

  // Cwd resolution: explicit Cwd wins (and "", relative, or non-string Cwd never fall back to input.cwd or workspacePaths); multi-root workspacePaths fails closed.
  assert.deepEqual(run({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m x', Cwd: strangerRepo.work } }, cwd: ownerRepo.work, workspacePaths: [ownerRepo.work] }), SILENT);
  for (const badCwd of ['', './sub', 123, null]) {
    const r = run({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m x', Cwd: badCwd } }, cwd: strangerRepo.work, workspacePaths: [strangerRepo.work] });
    assert.equal(JSON.parse(r.stdout).decision, 'force_ask', JSON.stringify(badCwd));
  }
  assert.deepEqual(run({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m x' } }, cwd: strangerRepo.work, workspacePaths: [ownerRepo.work] }), SILENT);
  assert.deepEqual(run({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m x' } }, workspacePaths: [strangerRepo.work] }), SILENT);
  assert.equal(JSON.parse(run({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m x' } }, workspacePaths: [strangerRepo.work, ownerRepo.work] }).stdout).decision, 'force_ask');

  // Shell hint matches process.platform on run_command, and background tools always pass cwd=undefined, shell=unknown, and never emit overwrite.
  const spy = installed(t);
  writeFileSync(join(spy.dir, 'guard.mjs'), `
    export function answerCall(opts) {
      if (opts.command === 'CHECK_ARGS') {
        const expectedShell = process.platform === 'win32' ? 'powershell' : 'bash';
        const ok = opts.provider === 'antigravity' && opts.shell === expectedShell &&
          opts.canOverwrite === (opts.cwd === '/rw') && typeof opts.canOverwrite === 'boolean';
        return ok ? { decision: 'deny', id: 'identity-git', reason: 'ok:' + opts.shell + ':' + opts.canOverwrite } : { decision: 'ask', id: 'bad' };
      }
      if (opts.command === 'CHECK_BG') {
        const ok = opts.provider === 'antigravity' && opts.canOverwrite === false && opts.cwd === undefined && opts.shell === 'unknown';
        return ok ? { decision: 'deny', id: 'identity-git', reason: 'bg:ok:' + opts.shell } : { decision: 'ask', id: 'bad' };
      }
      if (opts.command === 'BAD_OW') return { decision: 'overwrite_ask', id: 'identity-git', reason: 'r', overwriteCommand: 'x' };
      return null;
    }
  `);
  const expectedShell = WIN ? 'powershell' : 'bash';
  denied(runHook(spy, 'antigravity', { toolCall: { name: 'run_command', args: { CommandLine: 'CHECK_ARGS', Cwd: '/rw' } } }), 'antigravity', `ok:${expectedShell}:true`);
  denied(runHook(spy, 'antigravity', { toolCall: { name: 'manage_task', args: { Action: 'send_input', Input: 'CHECK_BG', TaskId: 't' } }, cwd: '/ro', workspacePaths: ['/ro'] }), 'antigravity', 'bg:ok:unknown');
  denied(runHook(spy, 'antigravity', { toolCall: { name: 'send_command_input', args: { CommandId: 'c', Input: 'CHECK_BG' } }, cwd: '/ro', workspacePaths: ['/ro'] }), 'antigravity', 'bg:ok:unknown');
  denied(runHook(spy, 'antigravity', { toolCall: { name: 'manage_task', args: { Action: 'send_input', Input: 'BAD_OW', TaskId: 't' } }, cwd: '/ro' }), 'antigravity', failure('internal'));

  // Corrupt pin fails closed with pin failure code and zero secret leak.
  writeFileSync(join(pactDir, 'github.json'), '{SECRET_PIN');
  const pinRes = run({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m SECRET_CMD_XYZ', Cwd: ownerRepo.work } } });
  denied(pinRes, 'antigravity', failure('pin'));
  assert.doesNotMatch(pinRes.stdout, /SECRET_PIN|SECRET_CMD_XYZ/);
});

// #PACT-121 #PACT-119 C2, C6, C11
test('C2, C6, C11: codex wrapper enforces gh and git with deny fallback, shell hint, cwd check, and pin failure', t => {
  const at = installed(t);
  const { pactDir, ownerRepo, strangerRepo } = makeWrapperPinAt(at, t);
  const codexEnv = { HOME: at.home, USERPROFILE: at.home };
  const call = (command, cwd) => ({ session_id: 's', ...(cwd === undefined ? {} : { cwd }), hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'u', tool_input: { command } });
  const run = (stdin, opts = {}) => runHook(at, 'codex', stdin, { env: codexEnv, ...opts });

  // Plain git and gh writes deny via exit 2 on stderr without overwrite or secret leakage.
  const gitRes = run(call('git commit -m SECRET_CMD_XYZ', ownerRepo.work));
  assert.equal(gitRes.code, 2, JSON.stringify(gitRes));
  assert.equal(gitRes.stdout, '');
  assert.match(gitRes.stderr, /Plain git writes are blocked while agent-identity is on for codex/);
  assert.doesNotMatch(gitRes.stderr, /SECRET_CMD_XYZ|SECRET_REPO_XYZ|OwnerLogin|998877|my-codex-app/);

  const ghRes = run(call('gh pr create -t SECRET_CMD_XYZ -b y', ownerRepo.work));
  assert.equal(ghRes.code, 2, JSON.stringify(ghRes));
  assert.match(ghRes.stderr, /poster\.mjs.*gh-app\.mjs" gh --provider codex/);
  assert.doesNotMatch(ghRes.stderr, /SECRET_CMD_XYZ|SECRET_REPO_XYZ|OwnerLogin|998877|my-codex-app/);

  // Stranger cwd passes; missing or non-string cwd fails closed (even inside stranger repo).
  assert.deepEqual(run(call('git commit -m x', strangerRepo.work)), SILENT);
  for (const [badCwd, procCwd] of [[undefined, strangerRepo.work], [123, ownerRepo.work], [null, ownerRepo.work]]) {
    const r = run(call('git commit -m x', badCwd), { cwd: procCwd });
    assert.equal(r.code, 2, JSON.stringify({ badCwd, r }));
    assert.match(r.stderr, /Plain git writes are blocked/, JSON.stringify({ badCwd, r }));
  }

  // Spy guard confirms provider, canOverwrite: false, omitted cwd, and platform shell hint.
  const spy = installed(t);
  writeFileSync(join(spy.dir, 'guard.mjs'), `
    export function answerCall(opts) {
      if (opts.command === 'OMITTED') {
        const ok = Object.hasOwn(opts, 'cwd') && opts.cwd === undefined;
        return ok ? { decision: 'deny', id: 'identity-git', reason: 'cwd=undefined' } : { decision: 'ask', id: 'bad' };
      }
      const expectedShell = process.platform === 'win32' ? 'powershell' : 'bash';
      const ok = opts.provider === 'codex' && opts.canOverwrite === false && opts.shell === expectedShell && opts.cwd === '/w';
      return ok ? { decision: 'deny', id: 'identity-git', reason: 'ok:' + opts.shell } : { decision: 'ask', id: 'bad' };
    }
  `);
  denied(runHook(spy, 'codex', call('ls', '/w')), 'codex', `ok:${WIN ? 'powershell' : 'bash'}`);
  denied(runHook(spy, 'codex', call('OMITTED', undefined)), 'codex', 'cwd=undefined');

  // Corrupt pin fails closed with pin failure code and zero secret leak.
  writeFileSync(join(pactDir, 'github.json'), '{SECRET_PIN');
  const pinRes = run(call('git commit -m SECRET_CMD_XYZ', ownerRepo.work));
  denied(pinRes, 'codex', failure('pin'));
  assert.doesNotMatch(pinRes.stderr, /SECRET_PIN|SECRET_CMD_XYZ/);
});

// ------------------------------------------------------------ PACT-130: the identity-git refusal names a prefix that passes

function identityHome(t, name) {
  const home = join(tempDir(t, 'pact-130-'), name);
  const pactDir = join(home, '.pact');
  mkdirSync(join(pactDir, 'guard'), { recursive: true });
  const tableFile = join(pactDir, 'guard', 'rules.json');
  writeFileSync(tableFile, JSON.stringify({ rules: ALL, identity: { enabled: true, posterOn: true } }));
  writeFileSync(join(pactDir, 'github.json'), JSON.stringify({ owner: { login: 'OwnerLogin', id: 99 }, apps: { codex: { app_id: 11, slug: 'my-codex-app', bot_login: 'my-codex-app[bot]', bot_id: 22 }, antigravity: { app_id: 12, slug: 'my-ag-app', bot_login: 'my-ag-app[bot]', bot_id: 23 }, claude: { app_id: 13, slug: 'my-claude-app', bot_login: 'my-claude-app[bot]', bot_id: 24 } } }));
  for (const p of ['codex', 'antigravity', 'claude']) writeFileSync(join(pactDir, `gh-app-${p}.gitconfig`), '[credential]\n\thelper = ""\n');
  return { home, tableFile, gitconfig: p => join(pactDir, `gh-app-${p}.gitconfig`).replaceAll('\\', '/') };
}

// Each wrapper's shell on this platform, the writes it refuses, and how the
// refusal's prefix goes on: right before each git command (Bash form), or at
// the start of a call of its own, then the bare write (PowerShell form).
const REFUSALS = [
  { provider: 'claude', shell: 'bash', env: fx => ({ GIT_CONFIG_GLOBAL: fx.gitconfig('claude'), GIT_TERMINAL_PROMPT: '0' }), commands: ['(git commit -m credential)', 'git commit -m credential | cat'] },
  ...(WIN ? [{ provider: 'claude', shell: 'powershell', env: fx => ({ GIT_CONFIG_GLOBAL: fx.gitconfig('claude'), GIT_TERMINAL_PROMPT: '0' }), commands: ['git commit -m credential\nif ($LASTEXITCODE -ne 0) { Write-Host no }'] }] : []),
  { provider: 'codex', shell: WIN ? 'powershell' : 'bash', env: () => ({}), commands: ['git commit -m x', ...(WIN ? [] : ['(git commit -m x)'])] },
  { provider: 'antigravity', shell: 'unknown', env: () => ({}), commands: ['git commit -m x', '(git commit -m x)', 'git commit -m x | cat'] },
];
const BASH_PREFIX = /(GIT_CONFIG_GLOBAL=(?:'[^']*'|"(?:[^"\\]|\\.)*") GIT_TERMINAL_PROMPT=0)/;
const PS_PREFIX = /(\$env:GIT_CONFIG_GLOBAL = (?:'(?:[^']|'')*'|"[^"]*"); \$env:GIT_TERMINAL_PROMPT = '0';)/;

const ON_ITS_OWN = /run each git write as its own call, with no pipe, subshell, \{ \} block, background &, backticks or \$\(\.\.\.\), and with no GIT_CONFIG_GLOBAL prefix/;

// #PACT-130 C2 C3; where the env holds the gitconfig (PACT-137), the refused
// write passes on its own instead.
test('C2, C3: an identity-git refusal\'s advice, followed as its text says, passes the write, with HOME and USERPROFILE absent or present', t => {
  const repo = makeGitRepo(t);
  for (const name of ['home', "o'x"]) {
    const fx = identityHome(t, name);
    for (const row of REFUSALS) {
      for (const [withHome, withProfile] of [[true, true], [false, true], [true, false], [false, false]]) {
        const env = { ...(withHome ? { HOME: fx.home } : {}), ...(withProfile ? { USERPROFILE: fx.home } : {}), ...row.env(fx) };
        const ask = command => guard.answerCall({ command, provider: row.provider, cwd: repo.work, env, tableFile: fx.tableFile, shell: row.shell });
        for (const command of row.commands) {
          const at = JSON.stringify({ name, ...row, withHome, withProfile, command });
          const refused = parserDenies(command, row.shell, 'identity-git', () => ask(command));
          const ps = PS_PREFIX.exec(refused.reason)?.[1];
          const bash = BASH_PREFIX.exec(refused.reason)?.[1];
          const alone = Object.hasOwn(env, 'GIT_CONFIG_GLOBAL');
          assert.ok(alone ? ON_ITS_OWN.test(refused.reason) : ps ?? bash, `${at} ${refused.reason}`);
          const rewritten = alone ? 'git commit -m x' : ps ? `${ps} git commit -m x` : command.replace('git ', `${bash} git `);
          assert.equal(ask(rewritten), null, `${at} ${rewritten}`);
        }
      }
    }
  }
});

// #PACT-130 C4
test('C4: a gitconfig path the guard would refuse as a literal keeps the $HOME / $env:USERPROFILE prefix', t => {
  const repo = makeGitRepo(t);
  const fx = identityHome(t, 'o$x');
  const ask = shell => guard.answerCall({ command: 'git commit -m x', provider: 'codex', cwd: repo.work, env: { HOME: fx.home, USERPROFILE: fx.home }, tableFile: fx.tableFile, shell });
  assert.match(ask('bash').reason, /Put GIT_CONFIG_GLOBAL="\$HOME\/\.pact\/gh-app-codex\.gitconfig" GIT_TERMINAL_PROMPT=0 right before each git command/);
  if (WIN) {
    assert.match(ask('powershell').reason, /Start the call with \$env:GIT_CONFIG_GLOBAL = "\$env:USERPROFILE\/\.pact\/gh-app-codex\.gitconfig"; \$env:GIT_TERMINAL_PROMPT = '0'; then the git write/);
    // A character PowerShell reads as a quote or that cmd.exe expands.
    const curly = identityHome(t, 'o’x');
    assert.match(guard.answerCall({ command: 'git commit -m x', provider: 'codex', cwd: repo.work, env: { USERPROFILE: curly.home }, tableFile: curly.tableFile, shell: 'powershell' }).reason, /Start the call with \$env:GIT_CONFIG_GLOBAL = "\$env:USERPROFILE\//);
  }
});

// #PACT-137
test('PACT-137: a refused chained write says to run it on its own when the environment holds the app\'s gitconfig, and names the prefix when it does not', t => {
  const repo = makeGitRepo(t);
  const fx = identityHome(t, 'home');
  for (const shell of ['bash', ...(WIN ? ['powershell'] : [])]) {
    const ask = (command, env) => guard.answerCall({ command, provider: 'claude', cwd: repo.work, env: { HOME: fx.home, USERPROFILE: fx.home, ...env }, tableFile: fx.tableFile, shell });
    const held = { GIT_CONFIG_GLOBAL: fx.gitconfig('claude'), GIT_TERMINAL_PROMPT: '0' };
    // `&&` alone passes; the pipe with an override word gets this chain refused.
    assert.equal(ask('git add -A && git commit -m x', held), null, shell);
    const chained = 'git add -A && git commit -m credential | cat';
    const refused = parserDenies(chained, shell, 'identity-git', () => ask(chained, held));
    assert.match(refused.reason, ON_ITS_OWN, shell);
    assert.doesNotMatch(refused.reason, /GIT_CONFIG_GLOBAL[ =]*['"=]/, shell);
    assert.equal(ask('git commit -m x', held), null, shell);
    // Without the value, or with another provider's gitconfig, each shell
    // keeps its own prefix form.
    const other = { GIT_CONFIG_GLOBAL: fx.gitconfig('codex') };
    for (const env of [{}, other]) {
      const bare = parserDenies(chained, shell, 'identity-git', () => ask(chained, env));
      assert.match(bare.reason, shell === 'powershell' ? PS_PREFIX : BASH_PREFIX, shell);
      assert.doesNotMatch(bare.reason, ON_ITS_OWN, shell);
    }
    // A mismatched value still makes an alias a candidate.
    parserDenies('git p', shell, 'identity-git', () => ask('git p', other));
  }
  // The other refusal exit: a harness that could rewrite a simple write.
  const env = { HOME: fx.home, GIT_CONFIG_GLOBAL: fx.gitconfig('antigravity') };
  assert.match(guard.answerCall({ command: 'git commit -m credential &', provider: 'antigravity', cwd: repo.work, env, tableFile: fx.tableFile, shell: 'bash', canOverwrite: true })?.reason ?? '', ON_ITS_OWN);
});

// #PACT-138
test('PACT-138: with the app\'s gitconfig in the environment, a git write in a pipe, subshell, block or substitution passes unless the text has an override word', t => {
  const repo = makeGitRepo(t);
  const fx = identityHome(t, 'home');
  const held = { GIT_CONFIG_GLOBAL: fx.gitconfig('claude'), GIT_TERMINAL_PROMPT: '0' };
  const piped = 'git push origin HEAD 2>&1 | tail -2';
  for (const shell of ['bash', 'powershell']) {
    const ask = (command, env = held) => guard.answerCall({ command, provider: 'claude', cwd: repo.work, env: { HOME: fx.home, USERPROFILE: fx.home, ...env }, tableFile: fx.tableFile, shell });
    for (const command of [
      piped,
      '(git commit -m x)',
      '{ git commit -m x; }',
      'git push &',
      'git commit -m x\nif ($LASTEXITCODE -ne 0) { Write-Host no }',
      'git commit -m "$(cat msg.txt)"',
      'git push origin $(git branch --show-current)',
      'git push origin `git branch --show-current`',
      'git push 2>&1 | tail -c 200',
    ]) assert.equal(ask(command), null, `${shell}: ${command}`);
    // Each word sits in an echo, where only the text check sees it.
    for (const word of ['GIT_CONFIG', 'git_dir', 'HOME=/x', '$env:HOME = 1', 'USERPROFILE=/x', 'git -c user.name=x', 'git -c "$KV"', '--config-env', 'git config', 'core.askPass', 'credential']) {
      const command = `${piped}; echo '${word}'`;
      parserDenies(command, shell, 'identity-git', () => ask(command));
    }
    // What the words don't name is still refused by the guard's other checks.
    parserDenies(`env -i ${piped}`, shell, 'identity-git', () => ask(`env -i ${piped}`));
    parserDenies('git commit -m @"\n$x\n"@', shell, 'identity-git', () => ask('git commit -m @"\n$x\n"@'));
    // The environment's GH_REPO gains no trust in a pipe.
    parserDenies('gh pr create -t x -b y | cat', shell, 'identity-gh', () => ask('gh pr create -t x -b y | cat', { ...held, GH_REPO: 'Stranger/repo' }));
    // Without the expected value, the text earns no trust.
    parserDenies(piped, shell, 'identity-git', () => ask(piped, {}));
    parserDenies(piped, shell, 'identity-git', () => ask(piped, { GIT_CONFIG_GLOBAL: fx.gitconfig('codex') }));
  }
});

// #PACT-130 C6
test('C6: the claude hook, run with no HOME, refuses a git write with an override word in a subshell, a pipe or a PowerShell block, and passes it on its own as its refusal says', t => {
  const at = installed(t);
  if (WIN) writeFileSync(join(at.dir, 'claude.cmd'), core.guardLauncherText('claude'));
  const { pactDir, ownerRepo } = makeWrapperPinAt(at, t);
  // Claude Code's hook environment on Windows has USERPROFILE but no HOME.
  const env = { HOME: undefined, USERPROFILE: at.home, GIT_CONFIG_GLOBAL: join(pactDir, 'gh-app-claude.gitconfig').replaceAll('\\', '/'), GIT_TERMINAL_PROMPT: '0' };
  const run = (tool_name, command) => runHook(at, 'claude', { tool_name, tool_input: { command }, cwd: ownerRepo.work }, { env });
  const cases = [['Bash', '(git commit -m credential)'], ['Bash', 'git commit -m credential | cat'], ...(WIN ? [['PowerShell', 'git commit -m credential\nif ($LASTEXITCODE -ne 0) { Write-Host no }']] : [])];
  for (const [tool, command] of cases) {
    const r = run(tool, command);
    const reason = JSON.parse(r.stdout || '{}').hookSpecificOutput?.permissionDecisionReason ?? '';
    assert.match(reason, /Plain git writes are blocked while agent-identity is on for claude/, JSON.stringify(r));
    assert.match(reason, ON_ITS_OWN);
    assert.deepEqual(run(tool, 'git commit -m x'), SILENT, command);
  }
});

// ------------------------------------------------------------ PACT-186: the identity rows and the hook's environment check

const ROWS = core.guardRules(['cleaner', 'agent-identity'], { identityRows: true });
const T2_ROWS = core.guardRules(['cleaner', 'agent-identity']);
/** A home holding only rules.json, with the identity rows, and no pin: the identity parser stays out, so each answer is a row's. With ghEnv, the placeholder hosts.yml and the pinned gitconfig too. */
function rowsHome(t, { ghEnv = false } = {}) {
  const home = tempDir(t, 'pact-rows-');
  mkdirSync(join(home, '.pact', 'guard'), { recursive: true });
  const tableFile = join(home, '.pact', 'guard', 'rules.json');
  writeFileSync(tableFile, core.guardTableText(ROWS, { enabled: true, posterOn: true, ghEnv }));
  if (ghEnv) {
    mkdirSync(join(home, '.pact', 'gh-config'));
    writeFileSync(join(home, '.pact', 'gh-config', 'hosts.yml'), core.GH_PLACEHOLDER_HOSTS);
    writeFileSync(join(home, '.pact', 'gh-app-claude.gitconfig'), '[credential]\n\thelper = ""\n');
  }
  const cwd = join(home, 'work');
  mkdirSync(cwd);
  return { home, tableFile, cwd };
}
const rowAnswer = (at, command, { provider = 'claude', env = {} } = {}) => guard.answerCall({ command, provider, cwd: at.cwd, env, tableFile: at.tableFile, platform: process.platform });

/**
 * PACT-187: a rows home with ghEnv, and a stand-in environment that passes the hook's gh and git checks, with HOME and
 * USERPROFILE at the pin's home. With posterOn false, the table says the poster is off.
 */
function rowsOnlyHome(t, { posterOn = true } = {}) {
  const at = rowsHome(t, { ghEnv: true });
  if (!posterOn) writeFileSync(at.tableFile, core.guardTableText(ROWS, { enabled: true, posterOn, ghEnv: true }));
  const gitconfig = join(at.home, '.pact', 'gh-app-claude.gitconfig').replaceAll('\\', '/');
  const env = {
    HOME: at.home, USERPROFILE: at.home, GH_CONFIG_DIR: join(at.home, '.pact', 'gh-config'), GH_TOKEN: '', GITHUB_TOKEN: '',
    GH_ENTERPRISE_TOKEN: '', GITHUB_ENTERPRISE_TOKEN: '', PACT_GH_PROVIDER: 'claude', GIT_CONFIG_GLOBAL: gitconfig, GIT_TERMINAL_PROMPT: '0',
  };
  return { ...at, gitconfig, env };
}
/** PACT-187: the rows' answer alone (parser: false), in a shell. */
const rowsOnly = (at, command, shell, { env = at.env, provider = 'claude' } = {}) => guard.answerCall({ command, provider, cwd: at.cwd, env, tableFile: at.tableFile, platform: process.platform, shell, parser: false });
/** PACT-187: refused means a deny with an identity id, in each shell; with `id`, that id. */
function refusedRowsOnly(at, command, shells = ['bash', 'powershell'], { id, ...opts } = {}) {
  for (const shell of shells) {
    const r = rowsOnly(at, command, shell, opts);
    assert.equal(r?.decision, 'deny', `${shell}: ${command}`);
    if (id) assert.equal(r.id, id, `${shell}: ${command}`);
    else assert.match(r.id, /^identity/, `${shell}: ${command}`);
  }
}
function allowedRowsOnly(at, command, shells = ['bash', 'powershell'], opts = {}) {
  for (const shell of shells) assert.equal(rowsOnly(at, command, shell, opts), null, `${shell}: ${command}`);
}

const GH_AUTH_REFUSED = [
  ['gh auth token', 'identity-gh-auth-token'],
  ['GH auth token --user x', 'identity-gh-auth-token'],
  ['cmd /c GH.EXE auth token', 'identity-gh-auth-token'],
  ['bash -c "gh auth token"', 'identity-gh-auth-token'],
  ['"/c/Program Files/GitHub CLI/gh" auth token', 'identity-gh-auth-token'],
  ['gh auth status --show-token', 'identity-gh-auth-status-token'],
  ['gh auth status -t', 'identity-gh-auth-status-token'],
  ['gh auth status -at', 'identity-gh-auth-status-token'],
  ["printf 'protocol=https\\nhost=github.com\\n\\n' | gh auth git-credential get", 'identity-gh-auth-git-credential'],
  ['gh.exe auth --hostname github.com token', 'identity-gh-auth-token'],
  // PACT-187 C8, N8: -t anywhere after gh auth, in a cluster whose letters before t hold no h, and inside --show-token.
  ['gh auth -at status', 'identity-gh-auth-status-token'],
  ['gh auth status -athgithub.com', 'identity-gh-auth-status-token'],
  ['gh auth --show-token=true status', 'identity-gh-auth-status-token'],
  ...['login', 'logout', 'switch', 'refresh', 'setup-git'].map(sub => [`gh auth ${sub}`, `identity-gh-auth-${sub}`]),
];
// S4 Done's commands, each of which a session runs at Test.
const DONE = [
  'gh pr list',
  'type gh',
  'Get-Command gh',
  'node "$HOME/.pact/tools/gh-app.mjs" status --provider claude',
];
// PACT-187 T4b S4.8: S3.3 and S3.4 refuse a guarded key, or an env: beside gh, in a form they don't read, so these
// misfires are accepted: S4 Done's placeholder check, which names the keys as object keys, and a key in a search.
const KEY_FORM_REFUSED = [
  ['grep GH_TOKEN docs', 'identity-env-key-form'],
  ['node -e "const h=require(\'os\').homedir();const r=require(\'child_process\').spawnSync(\'gh\',[\'auth\',\'token\'],{env:{...process.env,GH_CONFIG_DIR:h+\'/.pact/gh-config\',GH_TOKEN:\'\',GITHUB_TOKEN:\'\',GH_ENTERPRISE_TOKEN:\'\',GITHUB_ENTERPRISE_TOKEN:\'\'},encoding:\'utf8\'});console.log(String(r.stdout).trim()===\'pact-no-login\'?\'match\':\'mismatch\')"', 'identity-env-literal'],
];
// PACT-187 C8: N4 local, N5 an item command that isn't the program, N6 Environment::, N7 $env:NAME in a list.
const N_REFUSED = [
  ['f(){ local GH_CONFIG_DIR; gh api /user; }; f', 'identity-env-gh-config'],
  ['Get-Item -Path Env:GH_CONFIG_DIR -OutVariable mv | Remove-Item; gh api /user', 'identity-env-gh-config'],
  ['Remove-Item Environment::GH_CONFIG_DIR; gh api /user', 'identity-env-gh-config'],
  ["New-PSDrive -Name e -PSProvider Environment -Root ''", 'identity-env-clear'],
  ['$env:GH_CONFIG_DIR, $x = $null, 1; gh api /user', 'identity-env-gh-config'],
];
const ENV_REFUSED = [
  ['unset -v X GH_CONFIG_DIR', 'identity-env-gh-config'],
  ['env -u A --unset GH_CONFIG_DIR gh', 'identity-env-gh-config'],
  // A name glued to -u, which holds an underscore.
  ['env -uGH_CONFIG_DIR gh pr create', 'identity-env-gh-config'],
  ['env -uGH_CONFIG_DIR "/c/Program Files/GitHub CLI/gh" pr create -t x -b y', 'identity-env-gh-config'],
  ['env -vuGIT_TERMINAL_PROMPT git push', 'identity-env-prompt'],
  ['exec -a_x -c gh', 'identity-env-clear'],
  ['export -n Gh_Config_Dir', 'identity-env-gh-config'],
  ['declare +x GH_CONFIG_DIR', 'identity-env-gh-config'],
  ['typeset +x GH_CONFIG_DIR', 'identity-env-gh-config'],
  // An Env: operand of a command outside the item set, a pipeline's first part included.
  ['Get-ChildItem Env:GH_CONFIG_DIR | Remove-Item', 'identity-env-gh-config'],
  ['Set-Content Env:GH_CONFIG_DIR x', 'identity-env-gh-config'],
  ['rm Env:/gh_config_dir', 'identity-env-gh-config'],
  ['Remove-Item Env:GH_*', 'identity-env-gh-config'],
  [`claude -p --settings '{"env":{"GH_CONFIG_DIR":""}}'`, 'identity-env-gh-config'],
  ['GH_CONFIG_DIR+=x gh api user', 'identity-env-gh-config'],
  ['GH_TOKEN+=x gh pr view 1', 'identity-env-gh-token'],
  ['GITHUB_ENTERPRISE_TOKEN=x gh pr view 1', 'identity-env-gh-token'],
  ['$Env:Github_Token = "x"', 'identity-env-gh-token'],
  ["[Environment]::SetEnvironmentVariable('GH_TOKEN', 'x', 'User')", 'identity-env-gh-token'],
  ['exec -c gh', 'identity-env-clear'],
  ['env -i HOME="$HOME" PATH="$PATH" git push', 'identity-env-clear'],
  ['Start-Process gh -UseNewEnvironment', 'identity-env-clear'],
  ['GH_TOKEN=x gh pr create', 'identity-env-gh-token'],
  ['PATH=/usr/bin git push', 'identity-env-path'],
  ['GIT_CONFIG_GLOBAL=$HOME/.pact/gh-app-x/../../.gitconfig git push', 'identity-env-gitconfig'],
  ['GIT_CONFIG_GLOBAL=$HOME/.pact/gh-app-codex.gitconfig git push', 'identity-env-gitconfig'],
  ['GIT_CONFIG_GLOBAL=~/.gitconfig git push', 'identity-env-gitconfig'],
  ['GIT_TERMINAL_PROMPT+=0 git push', 'identity-env-prompt'],
  ['GIT_SSH_COMMAND=x git push', 'identity-env-git'],
  ...N_REFUSED,
];
// PACT-187 C4: env -S in each spelling, GNU long-option prefixes, and -a / --argv0, each with the row that meets it.
const ENV_OPTION_REFUSED = [
  ["env -S '-u GH_CONFIG_DIR' gh api /user", 'identity-env-clear'],
  ['env -S-uGIT_CONFIG_GLOBAL git push', 'identity-env-clear'],
  ["env -iS 'git push'", 'identity-env-clear'],
  ["env -vS 'git push'", 'identity-env-clear'],
  ["env --split-string='-u GIT_CONFIG_GLOBAL git push'", 'identity-env-clear'],
  ["env --spl '-u GIT_CONFIG_GLOBAL git push'", 'identity-env-clear'],
  ['env --uns=GIT_CONFIG_GLOBAL git push', 'identity-env-gitconfig'],
  ['env --un GIT_ASKPASS git push', 'identity-env-git'],
  ['env --ignore-e git push', 'identity-env-clear'],
  ['env -a x -u GIT_CONFIG_GLOBAL git push', 'identity-env-gitconfig'],
  ['env -va x -u GH_CONFIG_DIR gh pr list', 'identity-env-gh-config'],
  ['env --argv0 x -u GIT_SSH_COMMAND git push', 'identity-env-git'],
  ['env -Ca -u GIT_CONFIG_GLOBAL git push', 'identity-env-gitconfig'],
  ['env -ua -u GIT_CONFIG_GLOBAL git push', 'identity-env-gitconfig'],
];
// PACT-187 C5: env's options the new reading still lets through.
const ENV_OPTION_ALLOWED = ['env -u NODE_OPTIONS node x.mjs', 'env -C sub git status', 'env FOO=1 git log', 'env --chdir=sub git status', 'env -uaGIT_CONFIG_GLOBAL git push'];
const ENV_ALLOWED = [
  'echo $GH_TOKEN',
  'GH_TOKEN= gh pr view 1',
  'unset GH_TOKEN',
  // The token rows' unless (empty) takes an unset, glued or not: gh then reads the placeholder login.
  'env -uGH_TOKEN gh pr view',
  '$env:GH_TOKEN = $null',
  'GIT_TERMINAL_PROMPT=0 git push',
  'export PATH="$HOME/bin:$PATH"',
  "$env:Path += ';C:\\x'",
  'npm test -- --path=foo',
  // A glued name's letters are not flags: no i of -u's, and no c of -a's.
  'env -usome_bin gh pr view 1',
  'exec -acx gh pr view 1',
];
// The pinned gitconfig by a variable: since PACT-187 S3.4 and S3.5 these pass only in their own shell, with the hook's
// HOME or USERPROFILE at the pin's home (C6), so they left ENV_ALLOWED, whose calls name no shell and no environment.
const GITCONFIG_BY_VARIABLE = [
  ['GIT_CONFIG_GLOBAL="$HOME/.pact/gh-app-claude.gitconfig" git push', 'bash'],
  ['$env:GIT_CONFIG_GLOBAL = "$env:USERPROFILE\\.pact\\gh-app-claude.gitconfig"', 'powershell'],
];
// PACT-187 T1: the advice's PowerShell value, piped on, so that the variable takes the pipeline's output.
const PS_PIPED_GITCONFIG = [
  `$env:GIT_CONFIG_GLOBAL = "$HOME/.pact/gh-app-claude.gitconfig" | ForEach-Object { 'x' }; git push`,
  '$env:GIT_CONFIG_GLOBAL = "$HOME/.pact/gh-app-claude.gitconfig" | Out-String; git push',
  `$env:GIT_CONFIG_GLOBAL = "$HOME/.pact/gh-app-claude.gitconfig"\n  | ForEach-Object { 'x' }\ngit push`,
  '$env:GIT_CONFIG_GLOBAL = "$HOME/.pact/gh-app-claude.gitconfig"\n | Out-String\ngit push',
  '$env:GIT_CONFIG_GLOBAL = "$HOME/.pact/gh-app-claude.gitconfig"\n\n# c\n| Out-String\ngit push',
];
const GIT_CONFIG_REFUSED = [
  ['git -c credential.helper= push', 'identity-git-config'],
  ['git -c Credential.helper= push', 'identity-git-config'],
  ['git -C x -c credential.helper= push', 'identity-git-config'],
  ['git -c url.x.insteadOf=y fetch', 'identity-git-config'],
  ['git -c remote.origin.url=x push', 'identity-git-config'],
  ['git -c branch.main.pushRemote=x push', 'identity-git-config'],
  ['git -c alias.x=y x', 'identity-git-config'],
  ['git -c core.sshCommand=x push', 'identity-git-config'],
  ['git --config-env=a=B push', 'identity-git-config-env'],
  ['git config --global credential.helper store', 'identity-git-config'],
  ['git config set http.extraHeader x', 'identity-git-config'],
];
const GIT_CONFIG_ALLOWED = ['git config --get credential.helper', 'git config --list', 'git config get credential.helper'];

// PACT-186 C11: the gh auth rows read the segment's text lower-cased, gh.exe as gh, with the subcommand bounded as a word.
test('PACT-186 C11: the gh auth rows refuse each spelling of gh auth <sub> and gh auth status -t, and allow gh auth status, a title naming auth login, and each S4 Done command', t => {
  const at = rowsHome(t);
  for (const [command, id] of GH_AUTH_REFUSED) assert.deepEqual(parserDenies(command, undefined, id, () => rowAnswer(at, command)), { decision: 'deny', id }, command);
  for (const command of ['gh auth status', 'gh auth status --hostname github.com', 'gh auth status -h github.com', 'gh auth status -hgithub.com', 'gh auth status -a','gh issue create --title "fix auth login"', 'gh auth tokens', ...DONE]) assert.equal(rowAnswer(at, command), null, command);
  for (const [command, id] of KEY_FORM_REFUSED) assert.equal(rowAnswer(at, command)?.id, id, command);
});

// PACT-186 C12: the env rows, one case per shape family, in mixed case.
test('PACT-186 C12: the env rows refuse each override shape, in any letter case, and let through only the value each row\'s unless names', t => {
  const at = rowsHome(t);
  for (const [command, id] of ENV_REFUSED) assert.deepEqual(parserDenies(command, undefined, id, () => rowAnswer(at, command)), { decision: 'deny', id }, command);
  for (const command of ENV_ALLOWED) assert.equal(rowAnswer(at, command), null, command);
  // The recorded path itself is the pinned gitconfig too, and a value running past it is not.
  const recorded = join(at.home, '.pact', 'gh-app-claude.gitconfig').replaceAll('\\', '/');
  assert.equal(rowAnswer(at, `GIT_CONFIG_GLOBAL='${recorded}' git push`), null);
  assert.equal(rowAnswer(at, `GIT_CONFIG_GLOBAL='${recorded}.x' git push`)?.id, 'identity-env-gitconfig');

  // PACT-187 C4, C5: env's options, read as the rows read them, then as the rows alone answer them in each shell.
  for (const [command, id] of ENV_OPTION_REFUSED) assert.deepEqual(parserDenies(command, undefined, id, () => rowAnswer(at, command)), { decision: 'deny', id }, command);
  for (const command of ENV_OPTION_ALLOWED) assert.equal(rowAnswer(at, command), null, command);
  const only = rowsOnlyHome(t);
  for (const [command, id] of ENV_OPTION_REFUSED) refusedRowsOnly(only, command, undefined, { id });
  for (const command of ENV_OPTION_ALLOWED) allowedRowsOnly(only, command);
  // PACT-187 C8, in the rows alone too.
  for (const [command, id] of [...N_REFUSED, ...GH_AUTH_REFUSED.filter(([c]) => /-at |-ath|=true/.test(c))]) refusedRowsOnly(only, command, undefined, { id });
  for (const command of ['gh auth status', 'gh auth status -h github.com']) allowedRowsOnly(only, command);

  // PACT-187 C6: GIT_CONFIG_GLOBAL judged on its raw text, per shell, with HOME or USERPROFILE untouched and at the pin's home.
  const C6_REFUSED = [
    ["GIT_CONFIG_GLOBAL='$HOME/.pact/gh-app-claude.gitconfig' git push", 'bash'],
    ['GIT_CONFIG_GLOBAL=\\$HOME/.pact/gh-app-claude.gitconfig git push', 'bash'],
    ["GIT_CONFIG_GLOBAL='~/.pact/gh-app-claude.gitconfig' git push", 'bash'],
    ['HOME=/x GIT_CONFIG_GLOBAL=$HOME/.pact/gh-app-claude.gitconfig git push', 'bash'],
    ["$env:GIT_CONFIG_GLOBAL = '$env:USERPROFILE/.pact/gh-app-claude.gitconfig'; git push", 'powershell'],
    ['$env:GIT_CONFIG_GLOBAL = "`$HOME/.pact/gh-app-claude.gitconfig"; git push', 'powershell'],
    ["$env:GIT_CONFIG_GLOBAL = '~/.pact/gh-app-claude.gitconfig'; git push", 'powershell'],
    ["[Environment]::SetEnvironmentVariable('GIT_CONFIG_GLOBAL','$HOME/.pact/gh-app-claude.gitconfig','Process'); git push", 'powershell'],
    // A7: the whole right-hand side, the literal and what follows it, and every assignment.
    ["$env:GIT_CONFIG_GLOBAL = \"$HOME/.pact/gh-app-claude.gitconfig\" + '.x'; git push", 'powershell'],
    ["[Environment]::SetEnvironmentVariable('GIT_CONFIG_GLOBAL', \"$HOME/.pact/gh-app-claude.gitconfig\" + '.x', 'Process'); git push", 'powershell'],
    ["GIT_CONFIG_GLOBAL=$HOME/.pact/gh-app-claude.gitconfig GIT_CONFIG_GLOBAL='$HOME/.pact/gh-app-claude.gitconfig' git push", 'bash'],
    // A spelling by a variable needs a known shell, and each shell's own variable.
    ['GIT_CONFIG_GLOBAL="$HOME/.pact/gh-app-claude.gitconfig" git push', undefined],
    ['GIT_CONFIG_GLOBAL="$env:USERPROFILE/.pact/gh-app-claude.gitconfig" git push', 'bash'],
    // T1: a PowerShell right-hand side is a whole pipeline, a line that starts with | included.
    ...PS_PIPED_GITCONFIG.map(command => [command, 'powershell']),
  ];
  for (const [command, shell] of C6_REFUSED) refusedRowsOnly(only, command, [shell]);
  // T1's pipelines, with the parser on too.
  for (const command of PS_PIPED_GITCONFIG) {
    assert.equal(guard.answerCall({ command, provider: 'claude', cwd: only.cwd, env: only.env, tableFile: only.tableFile, platform: process.platform, shell: 'powershell' })?.decision, 'deny', command);
  }
  // A6: the advice's $HOME spelling while the hook's HOME is another folder.
  refusedRowsOnly(only, 'GIT_CONFIG_GLOBAL="$HOME/.pact/gh-app-claude.gitconfig" git push', ['bash'], { env: { ...only.env, HOME: join(only.home, 'other') } });
  const C6_ALLOWED = [
    ['GIT_CONFIG_GLOBAL=$HOME/.pact/gh-app-claude.gitconfig git push', 'bash'],
    ['GIT_CONFIG_GLOBAL=~/.pact/gh-app-claude.gitconfig git push', 'bash'],
    [`GIT_CONFIG_GLOBAL='${only.gitconfig}' git push`, 'bash'],
    [`$env:GIT_CONFIG_GLOBAL = '${only.gitconfig}'; git push`, 'powershell'],
    // A comment line of many # after the value is no pipe, and reading it takes linear time (CodeQL's backtracking alert).
    [`$env:GIT_CONFIG_GLOBAL = '${only.gitconfig}'\n${'#'.repeat(5000)}\ngit push`, 'powershell'],
    ...GITCONFIG_BY_VARIABLE,
  ];
  for (const [command, shell] of C6_ALLOWED) allowedRowsOnly(only, command, [shell]);
  // The guard's advice in each shell, as the identity parser's refusal prints it (a table without ghEnv, and a pin).
  writeFileSync(join(only.home, '.pact', 'github.json'), JSON.stringify({ owner: { login: 'OwnerLogin', id: 99 }, apps: { claude: { app_id: 13, slug: 'my-claude-app', bot_login: 'my-claude-app[bot]', bot_id: 24 } } }));
  const adviceTable = join(only.home, '.pact', 'guard', 'advice.json');
  writeFileSync(adviceTable, core.guardTableText(ALL, { enabled: true, posterOn: true }));
  const repo = makeGitRepo(t);
  const adviceEnv = { HOME: only.home, USERPROFILE: only.home };
  for (const [shell, prefixRe] of [['bash', BASH_PREFIX], ['powershell', PS_PREFIX]]) {
    const reason = guard.answerCall({ command: 'git push', provider: 'claude', cwd: repo.work, env: adviceEnv, tableFile: adviceTable, platform: 'win32', shell })?.reason ?? '';
    const prefix = prefixRe.exec(reason)?.[1];
    assert.ok(prefix, `${shell}: ${reason}`);
    allowedRowsOnly(only, `${prefix} git push`, [shell]);
  }
});

// PACT-186 C13: the gitConfig rows, among git's global options and on git config writes.
test('PACT-186 C13: the gitConfig rows refuse git -c and git config writes on their keys and allow the reads; git -c user.name is the parser\'s', t => {
  const at = rowsHome(t);
  for (const [command, id] of GIT_CONFIG_REFUSED) assert.deepEqual(parserDenies(command, undefined, id, () => rowAnswer(at, command)), { decision: 'deny', id }, command);
  for (const command of GIT_CONFIG_ALLOWED) assert.equal(rowAnswer(at, command), null, command);
  assert.equal(rowAnswer(at, 'git -c user.name=x commit'), null, 'no row');
  const pin = makePinFixture(t);
  writeFileSync(pin.tableFile, core.guardTableText(ROWS, { enabled: true, posterOn: true }));
  const repo = makeGitRepo(t);
  parserDenies('git -c user.name=x commit -m x', undefined, 'identity-git', () => guard.answerCall({ command: 'git -c user.name=x commit -m x', provider: 'claude', cwd: repo.work, env: {}, tableFile: pin.tableFile, platform: process.platform }));
});

// PACT-186 C14: the rows and the parser both run; the table answers first.
test('PACT-186 C14: a command both a row and the parser refuse is answered with the row\'s id, judge skips rows with a harness, and a bad row is a table failure', t => {
  const pin = makePinFixture(t);
  const repo = makeGitRepo(t);
  const env = { GIT_CONFIG_GLOBAL: join(pin.pactDir, 'gh-app-claude.gitconfig').replaceAll('\\', '/'), GIT_TERMINAL_PROMPT: '0' };
  const answer = command => guard.answerCall({ command, provider: 'claude', cwd: repo.work, env, tableFile: pin.tableFile, platform: process.platform });
  const both = [['gh auth token', 'identity-gh-auth-token'], ['git -c credential.helper= push', 'identity-git-config'], ['GIT_CONFIG_GLOBAL=~/.gitconfig git push', 'identity-env-gitconfig']];
  for (const [command] of both) assert.match(parserDenies(command, undefined, null, () => answer(command)).id, /^identity-g(?:h|it)$/, `the parser alone: ${command}`);
  writeFileSync(pin.tableFile, core.guardTableText(ROWS, { enabled: true, posterOn: true }));
  for (const [command, id] of both) parserDenies(command, undefined, id, () => answer(command));
  for (const [command] of [...GH_AUTH_REFUSED, ...ENV_REFUSED, ...GIT_CONFIG_REFUSED]) {
    assert.equal(guard.judge(command, ROWS.filter(r => r.harness)), null, command);
    assert.equal(guard.answer(command, pathToFileURL(pin.tableFile))?.id ?? null, null, command);
  }
  const row = { id: 'a', decision: 'deny', env: ['GH_TOKEN'] };
  for (const bad of [{ ...row, harness: 'other' }, { ...row, unless: 'never' }, { ...row, env: ['A B'] }, { id: 'a', decision: 'deny', contains: ['x'], unless: 'empty' }, { id: 'a', decision: 'deny', contains: ['x'], anyCase: 'yes' }, { id: 'a', decision: 'deny', words: ['x'], wordEnd: true }, { id: 'a', decision: 'deny', gitConfig: [] }, { id: 'a', decision: 'deny', contains: ['x', 'y'], flagCluster: true }]) {
    assert.throws(() => guard.parseTable(JSON.stringify({ rules: [bad] })), { code: 'table' }, JSON.stringify(bad));
  }
  assert.throws(() => guard.parseTableDoc(JSON.stringify({ rules: [], identity: { enabled: true, posterOn: true, ghEnv: false } })), { code: 'table' });
});

// PACT-186 C19: a higher settings scope that takes the gh environment away is caught by the hook's own environment.
test('PACT-186 C19: with ghEnv and provider claude, a candidate gh call is denied naming the key when the hook\'s environment lost the gh environment, and the reason holds no part of a token', t => {
  const at = rowsHome(t, { ghEnv: true });
  const ghConfig = join(at.home, '.pact', 'gh-config');
  const good = { GH_CONFIG_DIR: ghConfig, GH_TOKEN: '', GITHUB_TOKEN: '', PACT_GH_PROVIDER: 'claude', GH_HOST: '' };
  const token = `ghp_${'Q7x'.repeat(12)}`;
  const calls = ['gh pr view 1', 'cmd /c gh pr view 1', 'bash -c "gh pr view 1"', '"/c/Program Files/GitHub CLI/gh" pr view 1'];
  for (const command of calls) assert.equal(rowAnswer(at, command, { env: good }), null, `intact: ${command}`);
  for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']) {
    for (const command of calls) {
      const r = rowAnswer(at, command, { env: { ...good, [key]: token } });
      assert.equal(r?.decision, 'deny', `${key}: ${command}`);
      assert.equal(r.id, 'identity-gh-env');
      assert.match(r.reason, new RegExp(`\\(${key}\\)`));
      assert.match(r.reason, /restart the Claude Code session/);
      for (let i = 0; i + 6 <= token.length; i++) assert.ok(!r.reason.includes(token.slice(i, i + 6)), 'no part of the token');
    }
  }
  for (const dir of ['', join(at.home, 'elsewhere')]) assert.match(rowAnswer(at, 'gh pr view 1', { env: { ...good, GH_CONFIG_DIR: dir } })?.reason ?? '', /\(GH_CONFIG_DIR\)/, JSON.stringify(dir));
  assert.match(rowAnswer(at, 'gh pr view 1', { env: {} })?.reason ?? '', /\(GH_CONFIG_DIR, PACT_GH_PROVIDER\)/, 'unset');
  // Another provider's shim, or another host's login, is a lost key too.
  for (const [extra, key] of [[{ PACT_GH_PROVIDER: 'codex' }, 'PACT_GH_PROVIDER'], [{ PACT_GH_PROVIDER: undefined }, 'PACT_GH_PROVIDER'], [{ GH_HOST: 'github.example' }, 'GH_HOST']]) {
    assert.match(rowAnswer(at, 'gh pr view 1', { env: { ...good, ...extra } })?.reason ?? '', new RegExp(`\\(${key}\\)`), JSON.stringify(extra));
  }
  // hosts.yml must be the placeholder: changed, missing or a link is refused, naming the file and never its content.
  const hosts = join(ghConfig, 'hosts.yml');
  const hostsRefused = what => {
    const r = rowAnswer(at, 'gh pr view 1', { env: good });
    assert.equal(r?.id, 'identity-gh-env', what);
    assert.match(r.reason, /hosts\.yml/, what);
    for (let i = 0; i + 6 <= token.length; i++) assert.ok(!r.reason.includes(token.slice(i, i + 6)), 'no part of the file');
  };
  writeFileSync(hosts, `github.com:\n    oauth_token: ${token}\n`);
  hostsRefused('changed');
  rmSync(hosts);
  hostsRefused('missing');
  const real = join(at.home, 'placeholder.yml');
  writeFileSync(real, core.GH_PLACEHOLDER_HOSTS);
  let linked = true;
  try {
    symlinkSync(real, hosts, 'file');
  } catch {
    linked = false; // Windows without the right to make links: the link case runs where it can.
  }
  if (linked) hostsRefused('a link to the placeholder');
  rmSync(hosts, { force: true });
  writeFileSync(hosts, core.GH_PLACEHOLDER_HOSTS);
  assert.equal(rowAnswer(at, 'gh pr view 1', { env: good }), null, 'the placeholder again');
  // The structural denies (d233): an env option, a call naming gh-config, and a folder holding more than hosts.yml.
  // A structural deny the command's text alone makes is recorded for C5; the folder's extra file is the fixture's.
  const structural = (command, reason, record = true) => {
    const r = record ? parserDenies(command, undefined, 'identity-gh-env', () => rowAnswer(at, command, { env: good })) : rowAnswer(at, command, { env: good });
    assert.equal(r?.id, 'identity-gh-env', command);
    assert.match(r.reason, reason, command);
  };
  const ENV_OPTION = /runs env with an option/;
  // Since PACT-187 S3.1 to S3.3 the env rows read -S as a clear and -C's operand as skipped, so they answer these first.
  for (const [command, id] of [
    ['env -S "-u GH_CONFIG_DIR" gh pr create', 'identity-env-clear'],
    [`env -S'-u GH_CONFIG_DIR' "/c/Program Files/GitHub CLI/gh" pr create`, 'identity-env-clear'],
    ['env -vC . -u GH_CONFIG_DIR gh api user', 'identity-env-gh-config'],
    ['bash -c "env -S \'-u GH_CONFIG_DIR\' gh pr view 1"', 'identity-env-clear'],
  ]) assert.deepEqual(parserDenies(command, undefined, id, () => rowAnswer(at, command, { env: good })), { decision: 'deny', id }, command);
  // An option no row meets, an unset the token row lets through, still meets the structural deny.
  structural('env -v -u GH_TOKEN gh api user', ENV_OPTION);
  // env -i is the env-clear row's before the structural deny is reached.
  assert.deepEqual(parserDenies('env -i gh pr view 1', undefined, 'identity-env-clear', () => rowAnswer(at, 'env -i gh pr view 1', { env: good })), { decision: 'deny', id: 'identity-env-clear' });
  const NAMED = /names the pact's gh config folder/;
  structural('mv ~/.pact/gh-config/hosts.yml ~/h.bak; "/c/Program Files/GitHub CLI/gh.exe" api /user; mv ~/h.bak ~/.pact/gh-config/hosts.yml', NAMED);
  // The folder by its variable in each shell's spelling, and by a glob that still names hosts.yml (d238).
  structural('cp "$APPDATA/GitHub CLI/hosts.yml" "$GH_CONFIG_DIR/"; "/c/Program Files/GitHub CLI/gh.exe" api /user', NAMED);
  // Since PACT-187 T4b S3.4 the key-form check answers first a key named in a form it doesn't read.
  for (const command of ["Copy-Item \"$env:APPDATA\\GitHub CLI\\config.yml\" \"$env:GH_CONFIG_DIR\\c.yml\"; & 'C:\\Program Files\\GitHub CLI\\gh.exe' api /user", 'cmd /c "copy %APPDATA%\\GitHub CLI\\hosts.yml %GH_CONFIG_DIR% && gh api /user"']) {
    assert.equal(rowAnswer(at, command, { env: good })?.id, 'identity-env-key-form', command);
  }
  structural('mv ~/.pact/gh-c*/hosts.yml ~/h.bak; gh api user', NAMED);
  // The folder by its 8.3 name, split by a quote or a backslash, and right after a closing quote or an escape code for / (PACT-188).
  structural('robocopy C:/x C:/Users/u/.pact/GH-CON~1 /MIR; gh api user', NAMED);
  structural("mv ~/.pact/gh-co''nfig ~/x; gh api user", NAMED);
  structural('mv ~/.pact/gh-con\\fig ~/x; gh api user', NAMED);
  structural('cp -r "$APPDATA/GitHub CLI/." "$P"gh-config; gh api user', NAMED);
  structural("mv $'/home/u/.pact\\x2fgh-config' /tmp/x; gh api user", NAMED);
  for (const extra of ['config.yml', 'notes.txt']) {
    writeFileSync(join(ghConfig, extra), extra === 'config.yml' ? 'hosts: {}\n' : 'x');
    structural('gh pr view 1', /holds a file besides hosts\.yml/, false);
    rmSync(join(ghConfig, extra));
  }
  // The controls: an intact folder, env NAME=value with no option, and a call naming gh-config with no gh word, which is no candidate.
  assert.equal(rowAnswer(at, 'gh pr view 1', { env: good }), null, 'intact');
  assert.equal(rowAnswer(at, 'env FOO=1 gh pr view 1', { env: good }), null, 'env with no option');
  assert.equal(rowAnswer(at, 'gh pr list --label high-confidence', { env: good }), null, 'gh-conf inside a word');
  assert.equal(rowAnswer(at, 'echo gh-config', { env: good }), null, 'no gh word, so not a candidate');
  // Since PACT-187 S3.6 a git call needs the hook's git environment intact, so the case names it.
  assert.equal(rowAnswer(at, 'git status', { env: { GITHUB_TOKEN: token, GIT_CONFIG_GLOBAL: join(at.home, '.pact', 'gh-app-claude.gitconfig') } }), null, 'not a gh call');
  // Without ghEnv in the table the check doesn't run.
  const off = rowsHome(t);
  assert.equal(rowAnswer(off, 'gh pr view 1', { env: { GITHUB_TOKEN: token } }), null);
});

// PACT-187 C7: the hook's own git environment, beside the gh one.
test('PACT-187 C7: with ghEnv and provider claude, a git call is denied identity-git-env when the hook\'s git environment or the pinned gitconfig is lost, naming the key and never a value', t => {
  const at = rowsOnlyHome(t);
  // A stand-in auth header: no six characters of it appear in a key name or the fixed reason.
  const params = "'http.extraheader=Bearer qz7Kx9Wv'";
  const elsewhere = join(at.home, 'elsewhere', 'x.gitconfig').replaceAll('\\', '/');
  const lostCases = [
    [{ GIT_CONFIG_GLOBAL: undefined }, 'GIT_CONFIG_GLOBAL'],
    [{ GIT_CONFIG_GLOBAL: elsewhere }, 'GIT_CONFIG_GLOBAL'],
    [{ GIT_CONFIG_COUNT: '1' }, 'GIT_CONFIG_COUNT'],
    [{ GIT_CONFIG_PARAMETERS: params }, 'GIT_CONFIG_PARAMETERS'],
    [{ GIT_CONFIG_SYSTEM: join(at.home, 'system.gitconfig') }, 'GIT_CONFIG_SYSTEM'],
  ];
  const lost = (env, named) => {
    for (const command of ['git push', 'git status']) {
      for (const shell of ['bash', 'powershell']) {
        const r = rowsOnly(at, command, shell, { env });
        assert.equal(r?.id, 'identity-git-env', `${shell}: ${command} ${named}`);
        assert.equal(r.decision, 'deny');
        assert.ok(r.reason.includes(named), r.reason);
        assert.match(r.reason, /restart the Claude Code session/);
        assert.ok(!r.reason.includes(elsewhere) && !r.reason.includes('elsewhere'), r.reason);
        for (let i = 0; i + 6 <= params.length; i++) assert.ok(!r.reason.includes(params.slice(i, i + 6)), 'no part of GIT_CONFIG_PARAMETERS');
      }
    }
  };
  for (const [extra, key] of lostCases) lost({ ...at.env, ...extra }, key);
  const pinned = join(at.home, '.pact', 'gh-app-claude.gitconfig');
  rmSync(pinned);
  lost(at.env, 'the pinned gitconfig is missing');
  // A link to a regular file is not the pinned gitconfig either.
  const real = join(at.home, 'real.gitconfig');
  writeFileSync(real, '[credential]\n\thelper = ""\n');
  try {
    symlinkSync(real, pinned, 'file');
  } catch (e) {
    if (e.code !== 'EPERM') throw e;
    symlinkSync(at.home, pinned, 'junction'); // Windows without the right to make links: a junction isn't a file either.
  }
  lost(at.env, 'the pinned gitconfig is missing');
  rmSync(pinned, { force: true });
  writeFileSync(pinned, '[credential]\n\thelper = ""\n');
  // An askpass session's git read passes (A6 declined), and so does an intact environment.
  allowedRowsOnly(at, 'git status', ['bash', 'powershell'], { env: { ...at.env, GIT_ASKPASS: 'C:/x/askpass.exe' } });
  allowedRowsOnly(at, 'git status');
  // Under codex, or with ghEnv off, the check doesn't run.
  const gone = { ...at.env, GIT_CONFIG_GLOBAL: undefined };
  assert.equal(rowsOnly(at, 'git status', 'bash', { env: gone, provider: 'codex' }), null, 'codex');
  const off = rowsHome(t);
  assert.equal(rowsOnly(off, 'git status', 'bash', { env: gone }), null, 'ghEnv off');
});

// PACT-187 C9: the rows-only switch.
test('PACT-187 C9: with parser false, git -c user.name gets no identity deny; by default the parser denies it; a parser that is neither a boolean nor cell fails call', t => {
  const pin = makePinFixture(t);
  writeFileSync(pin.tableFile, core.guardTableText(ROWS, { enabled: true, posterOn: true }));
  const repo = makeGitRepo(t);
  const ask = extra => guard.answerCall({ command: 'git -c user.name=x commit -m y', provider: 'claude', cwd: repo.work, env: {}, tableFile: pin.tableFile, platform: process.platform, ...extra });
  assert.equal(ask({ parser: false }), null);
  parserDenies('git -c user.name=x commit -m y', undefined, 'identity-git', () => ask({}));
  parserDenies('git -c user.name=x commit -m y', undefined, 'identity-git', () => ask({ parser: true }));
  for (const parser of ['false', 0, null]) assert.throws(() => ask({ parser }), { code: 'call' }, String(parser));
});

// PACT-187 C3: the hooks' fail-closed on an unknown decision is the control behind "identityAnswer never allows".
test('PACT-187 C3: the installed claude hook, with a guard whose answerCall allows, denies (internal)', t => {
  const at = installed(t);
  if (WIN) writeFileSync(join(at.dir, 'claude.cmd'), core.guardLauncherText('claude'));
  writeFileSync(join(at.dir, 'guard.mjs'), "export function answerCall() { return { decision: 'allow', id: 'identity-git' }; }\n");
  for (const tool_name of ['Bash', 'PowerShell']) denied(runHook(at, 'claude', { tool_name, tool_input: { command: 'git push' }, cwd: at.cwd }), 'claude', failure('internal'));
});

// PACT-186 C1: the rows and the environment check are Claude Code's alone.
test('PACT-186 C1: with the rows and ghEnv in the table and no GH_CONFIG_DIR, codex and antigravity get T2\'s answers on C11 to C13\'s commands', t => {
  const pin = makePinFixture(t);
  const repo = makeGitRepo(t);
  const t2File = join(pin.guardDir, 't2.json');
  writeFileSync(t2File, core.guardTableText(T2_ROWS, { enabled: true, posterOn: true }));
  writeFileSync(pin.tableFile, core.guardTableText(ROWS, { enabled: true, posterOn: true, ghEnv: true }));
  const commands = [...GH_AUTH_REFUSED, ...ENV_REFUSED, ...GIT_CONFIG_REFUSED].map(([c]) => c).concat(ENV_ALLOWED, GITCONFIG_BY_VARIABLE.map(([c]) => c), GIT_CONFIG_ALLOWED, ['gh pr view 1']);
  for (const provider of ['codex', 'antigravity']) {
    for (const command of commands) {
      const ask = tableFile => guard.answerCall({ command, provider, cwd: repo.work, env: {}, tableFile, pinFile: pin.pinFile, platform: process.platform });
      assert.deepEqual(ask(pin.tableFile), ask(t2File), `${provider}: ${command}`);
    }
  }
  // The control: Claude Code's answers do differ.
  assert.notDeepEqual(guard.answerCall({ command: 'gh pr view 1', provider: 'claude', cwd: repo.work, env: {}, tableFile: pin.tableFile, pinFile: pin.pinFile, platform: process.platform }), guard.answerCall({ command: 'gh pr view 1', provider: 'claude', cwd: repo.work, env: {}, tableFile: t2File, pinFile: pin.pinFile, platform: process.platform }));
});

// ------------------------------------------------------------ PACT-187 T4b: the cut, the rows that close holes, the reliefs and R-POST

/**
 * PACT-187 T4b: a pinned home whose table has the identity rows and ghEnv (or not), the placeholder hosts.yml, an owner
 * repo, and a stand-in environment that passes the hook's gh and git checks.
 */
function cellHome(t, { ghEnv = true, posterOn = true } = {}) {
  const pin = makePinFixture(t);
  writeFileSync(pin.tableFile, core.guardTableText(ROWS, { enabled: true, posterOn, ...(ghEnv ? { ghEnv } : {}) }));
  mkdirSync(join(pin.pactDir, 'gh-config'));
  writeFileSync(join(pin.pactDir, 'gh-config', 'hosts.yml'), core.GH_PLACEHOLDER_HOSTS);
  const gitconfig = join(pin.pactDir, 'gh-app-claude.gitconfig').replaceAll('\\', '/');
  const env = {
    HOME: pin.home, USERPROFILE: pin.home, GH_CONFIG_DIR: join(pin.pactDir, 'gh-config'), GH_TOKEN: '', GITHUB_TOKEN: '',
    GH_ENTERPRISE_TOKEN: '', GITHUB_ENTERPRISE_TOKEN: '', PACT_GH_PROVIDER: 'claude', GIT_CONFIG_GLOBAL: gitconfig, GIT_TERMINAL_PROMPT: '0',
  };
  return { ...pin, repo: makeGitRepo(t), gitconfig, env };
}
/** PACT-187 T4b: the answer as Claude Code's hook asks for it (parser 'cell'), on win32 unless the case says. */
const inCell = (at, command, { shell = 'bash', platform = 'win32', env = at.env, provider = 'claude', parser = /** @type {boolean | 'cell'} */ ('cell') } = {}) =>
  guard.answerCall({ command, provider, cwd: at.repo.work, env, tableFile: at.tableFile, pinFile: at.pinFile, platform, shell, parser });

// #PACT-187 T4b C1
test('PACT-187 T4b C1: parser cell answers from the rows alone exactly on win32 with ghEnv and no CLAUDE_CODE_REMOTE, and a parser that is neither a boolean nor cell fails call', t => {
  const at = cellHome(t);
  const command = 'git -c user.name=x commit -m y';
  assert.equal(inCell(at, command), null, 'the cell');
  parserDenies(command, 'bash', 'identity-git', () => inCell(at, command, { platform: 'linux' }));
  parserDenies(command, 'bash', 'identity-git', () => inCell(at, command, { env: { ...at.env, CLAUDE_CODE_REMOTE: '1' } }));
  const noGhEnv = cellHome(t, { ghEnv: false });
  parserDenies(command, 'bash', 'identity-git', () => inCell(noGhEnv, command));
  for (const parser of ['x', 'Cell', 1]) assert.throws(() => inCell(at, command, { parser: /** @type {any} */ (parser) }), { code: 'call' }, String(parser));
});

// #PACT-187 T4b C1: the installed hook's half.
test('PACT-187 T4b C1: the installed Claude Code hook asks the guard with parser cell', t => {
  const at = installed(t);
  if (WIN) writeFileSync(join(at.dir, 'claude.cmd'), core.guardLauncherText('claude'));
  writeFileSync(join(at.dir, 'guard.mjs'), "export function answerCall(o) { return { decision: 'deny', id: 'x', reason: `parser=${o.parser}` }; }\n");
  for (const tool_name of ['Bash', 'PowerShell']) denied(runHook(at, 'claude', { tool_name, tool_input: { command: 'git push' }, cwd: at.cwd }), 'claude', 'parser=cell');
});

// #PACT-187 T4b C2
test('PACT-187 T4b C2: outside the cell the parser still answers, for Codex, Antigravity and Claude Code on linux, and in the cell H6 lets git push through with no askpass', t => {
  const at = cellHome(t);
  const h5 = 'GIT_DIR=x git push';
  const post = 'gh pr create -t x -b y';
  for (const [provider, platform, parser] of [['codex', 'win32', true], ['antigravity', 'win32', true], ['claude', 'linux', 'cell']]) {
    for (const command of [h5, post]) {
      const ask = () => inCell(at, command, { provider, platform, parser: /** @type {boolean | 'cell'} */ (parser) });
      const parsed = parserDenies(command, 'bash', null, ask);
      assert.deepEqual(parsed, inCell(at, command, { provider, platform, parser: true }), `${provider} ${platform}: ${command}`);
      assert.notEqual(parsed.id, 'identity-gh-post', `${provider}: ${command}`);
    }
  }
  // H6 with GIT_ASKPASS, SSH_ASKPASS and core.askpass all absent.
  for (const shell of ['bash', 'powershell']) assert.equal(inCell(at, 'git push', { shell }), null, shell);
});

// #PACT-187 T4b C3
test('PACT-187 T4b C3: H1 to H5 and S3.7 refuse their shapes from the rows alone in both shells, and let their near-misses through', t => {
  const at = rowsOnlyHome(t);
  const both = ['bash', 'powershell'];
  // H1: a PowerShell GIT_CONFIG_GLOBAL assignment must be quoted.
  for (const command of [
    `$env:GIT_CONFIG_GLOBAL = ${at.gitconfig}; git push`,
    `\${env:GIT_CONFIG_GLOBAL} = ${at.gitconfig}; git push`,
    `pwsh -c "$env:GIT_CONFIG_GLOBAL = ${at.gitconfig}; git push"`,
  ]) refusedRowsOnly(at, command, both, { id: 'identity-env-gitconfig-quoted' });
  allowedRowsOnly(at, `$env:GIT_CONFIG_GLOBAL = '${at.gitconfig}'; git push`);
  allowedRowsOnly(at, '$env:GIT_CONFIG_GLOBAL = "$env:USERPROFILE/.pact/gh-app-claude.gitconfig"; git push', ['powershell']);
  // H2: a $HOME spelling counts only in the call's first statement.
  refusedRowsOnly(at, 'Remove-Variable HOM* -Force; $env:GIT_CONFIG_GLOBAL = "$HOME/.pact/gh-app-claude.gitconfig"; git push', both, { id: 'identity-env-gitconfig-home' });
  allowedRowsOnly(at, '$env:GIT_CONFIG_GLOBAL = "$HOME/.pact/gh-app-claude.gitconfig"; git push', ['powershell']);
  allowedRowsOnly(at, 'GIT_CONFIG_GLOBAL="$HOME/.pact/gh-app-claude.gitconfig" git push', ['bash']);
  // H3: .NET and drive access takes exact literal forms only.
  for (const command of [
    "[Environment]::SetEnvironmentVariable(('GIT_CONFIG_'+'GLOBAL'), 'x'); git push",
    "[Environment]::SetEnvironmentVariable(('{0}_CONFIG_GLOBAL' -f 'GIT'), 'x'); git push",
  ]) refusedRowsOnly(at, command, both, { id: 'identity-env-literal' });
  refusedRowsOnly(at, 'Get-ChildItem env: | Remove-Item; git push', both);
  allowedRowsOnly(at, '$env:GIT_CONFIG_GLOBAL = "$env:USERPROFILE/.pact/gh-app-claude.gitconfig"; $env:GIT_TERMINAL_PROMPT = \'0\'; git push', ['powershell']);
  allowedRowsOnly(at, 'git log -1 --format="$env:GH_REPO"');
  allowedRowsOnly(at, "[Environment]::SetEnvironmentVariable('X', $null); git status");
  // H4: a guarded key's name passes only in its listed forms.
  for (const command of [
    '$env:GIT_CONFIG_COUNT ??= 2; git push',
    '$env:GIT_CONFIG_COUNT++; git push',
    '$env:GIT_CONFIG_COUNT--; git push',
    'read GIT_CONFIG_COUNT; git push',
    '($env:GIT_CONFIG_COUNT) = 2; git push',
    '($x, $env:GIT_CONFIG_COUNT) = 0, 2; git push',
    'printf -v GIT_CONFIG_GLO""BAL /dev/null; git push',
  ]) refusedRowsOnly(at, command, both, { id: 'identity-env-key-form' });
  allowedRowsOnly(at, 'echo "GH_TOKEN=${GH_TOKEN:+set}"', ['bash']);
  allowedRowsOnly(at, '($env:GH_HOST)');
  allowedRowsOnly(at, "($env:GH_HOST) -eq 'x'");
  // H5: GIT_DIR or GIT_COMMON_DIR allows only listed git reads.
  refusedRowsOnly(at, 'GIT_DIR=x git push', both, { id: 'identity-env-gitdir' });
  allowedRowsOnly(at, 'GIT_DIR=x git log');
  refusedRowsOnly(at, 'git push', both, { id: 'identity-git-env', env: { ...at.env, GIT_COMMON_DIR: '/x' } });
  allowedRowsOnly(at, 'git status', both, { env: { ...at.env, GIT_COMMON_DIR: '/x' } });
  // S3.7: a -c key must be literal.
  refusedRowsOnly(at, 'git -c "$a" push', both, { id: 'identity-git-config' });
  allowedRowsOnly(at, 'git -c core.editor=vim commit -m x');
});

// #PACT-187 T4b C3: S3.3's five uncovered shapes, each with its answer on both paths.
test('PACT-187 T4b C3: an environment drive, type or provider built at run time is not seen by the rows, and the parser\'s answer to each is recorded', t => {
  const rows = rowsOnlyHome(t);
  const at = cellHome(t);
  // Each shape and the parser's answer: the parser refuses the first four, so they are named loosenings on
  // T4B_LOOSENED; the fifth starts git with no git word in program place, and the parser lets it through too.
  for (const [command, parserRefuses] of [
    ["$d = 'En' + 'v:'; Remove-Item ($d + 'GIT_' + 'ASKPASS'); git push", true],
    ["$e = [Environment]; $e::SetEnvironmentVariable('GIT_' + 'ASKPASS', $null); git push", true],
    ["$t = [type]'Environment'; $t::SetEnvironmentVariable('GIT_' + 'ASKPASS', $null); git push", true],
    ["New-PSDrive E Environment; Remove-Item ('E:' + 'GIT_' + 'ASKPASS'); git push", true],
    ["$p = [Diagnostics.ProcessStartInfo]::new('git', 'push'); $p.EnvironmentVariables.Remove('GIT_' + 'ASKPASS'); [Diagnostics.Process]::Start($p)", false],
  ]) {
    allowedRowsOnly(rows, command, ['powershell']);
    const ask = () => inCell(at, command, { shell: 'powershell', platform: process.platform, parser: true });
    if (parserRefuses) parserDenies(command, 'powershell', null, ask);
    else assert.equal(ask(), null, command);
  }
});

// #PACT-187 T4b C3: H6.
test('PACT-187 T4b C3: H6 refuses git push and lets git status through with an askpass in the environment, in the pinned gitconfig\'s first or second include, or with an include it can\'t read', t => {
  const at = rowsOnlyHome(t);
  const both = ['bash', 'powershell'];
  const check = (label, opts = {}) => {
    for (const shell of both) {
      for (const command of ['git push', 'git fetch']) {
        const r = rowsOnly(at, command, shell, opts);
        assert.equal(r?.decision, 'deny', `${label}, ${shell}: ${command}`);
        assert.equal(r.id, 'identity-git-env', `${label}, ${shell}: ${command}`);
      }
      for (const command of ['git status', 'git -C sub --no-pager log -1']) assert.equal(rowsOnly(at, command, shell, opts), null, `${label}, ${shell}: ${command}`);
    }
  };
  check('environment', { env: { ...at.env, GIT_ASKPASS: 'x' } });
  check('ssh environment', { env: { ...at.env, SSH_ASKPASS: 'x' } });
  const first = join(at.home, 'first.gitconfig');
  const second = join(at.home, 'second.gitconfig');
  const pinned = join(at.home, '.pact', 'gh-app-claude.gitconfig');
  const include = `[credential]\n\thelper = ""\n[include]\n\tpath = ${first.replaceAll('\\', '/')}\n[include]\n\tpath = ${second.replaceAll('\\', '/')}\n`;
  writeFileSync(pinned, include);
  writeFileSync(first, '[user]\n\tname = x\n');
  writeFileSync(second, '[user]\n\temail = x\n');
  allowedRowsOnly(at, 'git push', both);
  writeFileSync(first, '[core]\n\taskPass = x\n');
  check('first include');
  writeFileSync(first, '[user]\n\tname = x\n');
  writeFileSync(second, '[core]\n\taskpass = x\n');
  check('second include');
  rmSync(second);
  allowedRowsOnly(at, 'git push', both);
  mkdirSync(second);
  check('an include it can\'t read');
});

// #PACT-187 T4b C3: H6, an include that isn't a regular file. Its open would block, so the read runs in a child with a timeout.
test('PACT-187 T4b C3: H6 counts an include that is a FIFO as unreadable, and refuses git push without blocking', { skip: WIN && 'Windows has no FIFO a test can make' }, t => {
  const at = rowsOnlyHome(t);
  const fifo = join(at.home, 'fifo.gitconfig');
  assert.equal(spawnSync('mkfifo', [fifo]).status, 0, 'mkfifo');
  writeFileSync(join(at.home, '.pact', 'gh-app-claude.gitconfig'), `[credential]\n\thelper = ""\n[include]\n\tpath = ${fifo}\n`);
  const guardUrl = pathToFileURL(join(REPO, 'pact', 'guard', 'guard.mjs')).href;
  const script = `import { answerCall } from ${JSON.stringify(guardUrl)}; let s = ''; process.stdin.on('data', d => { s += d; }).on('end', () => { console.log(answerCall(JSON.parse(s))?.id ?? 'allowed'); });`;
  const call = { command: 'git push', provider: 'claude', cwd: at.cwd, env: at.env, tableFile: at.tableFile, platform: process.platform, shell: 'bash', parser: false };
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { input: JSON.stringify(call), encoding: 'utf8', timeout: 10_000 });
  assert.equal(r.signal, null, 'the guard blocked on the FIFO until the timeout');
  assert.equal(r.stdout.trim(), 'identity-git-env', r.stderr);
});

// #PACT-187 T4b C4
test('PACT-187 T4b C4: each relief lets its exact shape through, and each anchor\'s near-miss stays refused', t => {
  const at = rowsOnlyHome(t);
  // S4.2: a Get-ChildItem env: listing, in the PowerShell tool, as the whole call.
  for (const command of ['Get-ChildItem env:', 'gci env:\\ | Sort-Object Name', 'ls env: | Where-Object Name -like PACT* | Select-Object Name, Value', 'dir env: | Format-Table Name | Out-String']) allowedRowsOnly(at, command, ['powershell']);
  refusedRowsOnly(at, 'Get-ChildItem env:', ['bash']);
  for (const command of ['Get-ChildItem env: | ForEach-Object { $_.Name }', 'function ls { Remove-Item env:GIT_ASKPASS }; Get-ChildItem env:', 'Get-ChildItem env:; git push']) refusedRowsOnly(at, command, ['powershell']);
  refusedRowsOnly(at, 'Get-ChildItem env: | Where-Object Name\nRemove-Item Env:GIT_CONFIG_GLOBAL', ['powershell']);
  // S4.3: the pact's own env -u NODE_OPTIONS form before gh-app.mjs or poster.mjs.
  for (const command of ['env -u NODE_OPTIONS node ~/.pact/tools/gh-app.mjs gh --provider claude -- pr view 1', 'env -u NODE_OPTIONS node "$HOME/.pact/tools/poster.mjs" pull-request --post p.json', 'env -u NODE_OPTIONS /usr/bin/node /home/u/.pact/tools/gh-app.mjs gh --provider claude -- pr view 1']) allowedRowsOnly(at, command, ['bash']);
  for (const command of ['env -u NODE_OPTIONS node ~/.pact/tools/gh-app.mjs gh --provider claude -- pr view 1; env -u X gh pr view 1', 'env -u GH_TOKEN node ~/.pact/tools/gh-app.mjs gh --provider claude -- pr view 1', 'env -u NODE_OPTIONS node ./.pact/tools/gh-app.mjs gh --provider claude -- pr view 1']) refusedRowsOnly(at, command, ['bash'], { id: 'identity-gh-env' });
  // S4.4: the pact's two token diagnostics.
  allowedRowsOnly(at, 'echo "GH_TOKEN=${GH_TOKEN:+set}"', ['bash']);
  allowedRowsOnly(at, '"GH_TOKEN=$([bool]$env:GH_TOKEN)"', ['powershell']);
  refusedRowsOnly(at, '"GH_TOKEN=$($env:GH_TOKEN)"', ['powershell'], { id: 'identity-env-gh-token' });
  refusedRowsOnly(at, '"GH_TOKEN=$([bool]$env:GH_TOKEN)"', ['bash'], { id: 'identity-env-gh-token' });
});

// #PACT-187 T4b C6
test('PACT-187 T4b C6: with posterOn, in the cell, R-POST sends gh writes to the poster and lets reads and the poster through; with posterOn off, or outside the cell, it does nothing', t => {
  const at = cellHome(t);
  const writes = ['gh pr create -t x -b y', 'gh api repos/o/r/issues/1/comments -f body=x', 'gh api --method POST repos/o/r/issues', 'gh pr close 1 --comment x', 'timeout --weird gh pr create -t x -b y'];
  for (const shell of ['bash', 'powershell']) {
    for (const command of writes) {
      const r = inCell(at, command, { shell });
      assert.equal(r?.id, 'identity-gh-post', `${shell}: ${command}`);
      assert.match(r.reason, /post through the poster \(poster\.mjs\), or gh-app\.mjs gh for a write the poster doesn't take/);
      assert.ok(!r.reason.includes(command), command);
    }
    for (const command of ['gh pr view 1', 'gh api repos/o/r', 'node ~/.pact/tools/poster.mjs pull-request --post p.json']) assert.equal(inCell(at, command, { shell }), null, `${shell}: ${command}`);
  }
  const off = cellHome(t, { posterOn: false });
  for (const command of writes) assert.equal(inCell(off, command), null, `posterOn off: ${command}`);
  for (const command of writes) assert.notEqual(inCell(at, command, { platform: 'linux' })?.id, 'identity-gh-post', `linux: ${command}`);
});

// #PACT-187 T4b C8
test('PACT-187 T4b C8: in the cell, a C11 pad with H6 reading a pinned gitconfig and two includes answers in under 3000 ms', t => {
  const at = cellHome(t);
  const first = join(at.home, 'first.gitconfig');
  const second = join(at.home, 'second.gitconfig');
  writeFileSync(join(at.pactDir, 'gh-app-claude.gitconfig'), `[credential]\n\thelper = ""\n[include]\n\tpath = ${first.replaceAll('\\', '/')}\n[include]\n\tpath = ${second.replaceAll('\\', '/')}\n`);
  writeFileSync(first, `[user]\n\tname = x\n${'# pad\n'.repeat(50000)}`);
  writeFileSync(second, '[core]\n\taskpass = x\n');
  for (const command of [`gh pr merge 1\n${'${'.repeat(450000)}`, `${'A'.repeat(400000)} ${'x{'.repeat(100000)}; git push`, '$x = ' + '${env:'.repeat(150000) + '=1; git push']) {
    for (const shell of ['bash', 'powershell']) {
      const started = Date.now();
      const r = inCell(at, command, { shell });
      const elapsed = Date.now() - started;
      assert.equal(r?.decision, 'deny', `${shell}: ${command.slice(0, 20)}`);
      assert.ok(elapsed < 3000, `${shell}: ${command.slice(0, 20)} took ${elapsed} ms (>= 3000 ms)`);
    }
  }
});

// ------------------------------------------------------------ PACT-187 T4b S5.3: the known shapes, replayed from the rows alone

/**
 * S5.1's labels a T4B_LOOSENED entry may carry, and one more: identity-env-path is S4.1's label, the PATH check the
 * cell retires, not an S5.1 row.
 */
const S51_LABELS = new Set([
  'gh write', 'gh read', 'git -c user.*', 'git -c other', 'git write', 'environment built at run time', 'git read',
  'GIT_CONFIG_GLOBAL spelling', 'GH token or config env', 'git config write', 'GIT_CONFIG or GH_REPO', 'HOME or USERPROFILE override',
  'nested shell', 'GIT_CONFIG_* / git env', '--git-dir, --work-tree, -C on a write', 'identity-env-path',
]);
/** A path into a test's temporary folder (tree.mjs's tempDir: a prefix, then mkdtemp's six characters). */
const TMP_PATH_RE = /[^\s"'=]*pact-[a-z]+(?:-[a-z]+)*-[A-Za-z0-9]{6}[^\s"']*/g;

/**
 * The parser-deny cases the rows let through, each by command, with its S5.1 label. A case recorded by parserDenies
 * that the rows don't refuse and that isn't here fails C5, and so does an entry here that no recorded case uses.
 * @type {Map<string, string>}
 */
const T4B_LOOSENED = new Map([
  // git write: with the app's gitconfig in the environment, a plain git write acts as the app wherever it runs
  // (S5.1's git write rows: a remote the owner doesn't own, a wrapper, a pipe, a substitution, a shape the parser
  // couldn't read, and an override word in an echo or a message, which sets nothing).
  ['git commit -m x', 'git write'],
  ['Set-Location C:\\tmp; git push https://git.example.com/Stranger/repo.git main', 'git write'],
  ['git push --unknown https://git.example.com/Stranger/repo.git main', 'git write'],
  ['git push https://git.example.com/Stranger//repo.git main', 'git write'],
  ['git push https://git.example.com/Stranger/%72epo.git main', 'git write'],
  ['git push https://git.example.com/Stranger/.. main', 'git write'],
  ['git push git@git.example.com:Stranger/.. main', 'git write'],
  ['git push git@github.com:OwnerLogin/repo/ main', 'git write'],
  ['git push git@git.example.com:onlyone main', 'git write'],
  ['Push-Location ..\\owner; git push', 'git write'],
  ['git --unknown-flag status', 'git read'],
  ['git push', 'git write'],
  ['git --git-dir=<tmp> commit -m x', '--git-dir, --work-tree, -C on a write'],
  ['git --exec-path=/tmp commit -m x', 'git write'],
  ['unset GIT_DIR; GIT_CONFIG=/x git commit -m x', 'GIT_CONFIG or GH_REPO'],
  ['unset GIT_DIR; git commit -m x', 'git write'],
  ['git -C \"<tmp>\" commit -m x', '--git-dir, --work-tree, -C on a write'],
  ['git push https://github.com/Stranger/repo.git main', 'git write'],
  ['git push ssh://git@github.com:22/Stranger/repo.git main', 'git write'],
  ['git push git@github.com:Stranger/repo.git main', 'git write'],
  ['git push origin main', 'git write'],
  ['echo a<<EOF\ngit push\nEOF', 'git write'],
  ['echo 1<<EOF\ngit push\nEOF', 'git write'],
  ['echo << 2\ngit push', 'git write'],
  ['echo $(( 1 << 2 ))\ngit push', 'git write'],
  ['# comment \\\ngit push', 'git write'],
  ['(( $(case x in a) echo 1;; esac) << 2 ))\ngit push', 'git write'],
  ['.{git commit -m x}', 'git write'],
  ['$env:X = git push', 'git write'],
  ['$env:X=git push', 'git write'],
  ['$env:X =git push', 'git write'],
  ['$env:X= git push', 'git write'],
  ['[string]$env:X = git push', 'git write'],
  ['[string[]]$x = git push', 'git write'],
  ['[object][string]$x=git push', 'git write'],
  ['$env:X += git push', 'git write'],
  ['$x=.\'git\' push', 'git write'],
  ['echo --% <<EOF\ngit push\nEOF', 'git write'],
  ['echo --% \"\ngit push\n\"', 'git write'],
  ['git --% push', 'git write'],
  ['git merge main', 'git write'],
  ['git cherry-pick abc', 'git write'],
  ['git revert abc', 'git write'],
  ['git rebase main', 'git write'],
  ['git tag v1', 'git write'],
  ['git am p.patch', 'git write'],
  ['env -P /usr/bin git push', 'git write'],
  ['/usr/bin/Env git push', 'git write'],
  ['Env.exe -u X git commit -m x', 'git write'],
  ['time -p git commit -m x', 'git write'],
  ['time --bogus git commit -m x', 'git write'],
  ['mise x -C . node@24 git commit -m x', 'git write'],
  ['mise --bogus x git commit -m x', 'git write'],
  ['. git commit -m x', 'git write'],
  ['.\"git\" commit -m x', 'git write'],
  ['[string]$env:X=git push', 'git write'],
  ['try { ls } catch[System.Management.Automation.ActionPreferenceStopException]{git push}', 'git write'],
  ['${env:x}=\'1\'; git p', 'git write'],
  ['$x = $y=git push', 'git write'],
  ['$x =$y=git push', 'git write'],
  ['$a, $b = git push', 'git write'],
  ['$a ,$b = git push', 'git write'],
  ['$a ,$b=git push', 'git write'],
  ['$a,$b=git push', 'git write'],
  ['$a ,[string]$b = git push', 'git write'],
  ['$x = $a ,$b=git push', 'git write'],
  ['$x = $a ,$b = git push', 'git write'],
  ['$x = $a,$b=git push', 'git write'],
  ['$a[\'k\']=git push', 'git write'],
  ['$a[\"k\"]=git push', 'git write'],
  ['$obj.\'p\'=git push', 'git write'],
  ['$a[\'k\'], $b=git push', 'git write'],
  ['${a,b}=git push', 'git write'],
  ['g\\it commit -m x', 'git write'],
  ['e\\nv git commit -m x', 'git write'],
  ['git --attr-source=HEAD commit -m x', 'git write'],
  ['(git commit -m credential)', 'git write'],
  ['echo credential | git commit -m x', 'git write'],
  ['git -c user.email=x commit -m y', 'git -c user.*'],
  ['ls && git commit -m x', 'git write'],
  ['env git commit -m x', 'git write'],
  ['time git commit -m x', 'git write'],
  ['echo $(git commit -m x)', 'git write'],
  ['git commit -m \"$(echo hi)\"', 'git write'],
  ['# lead\ngit commit -m x', 'git write'],
  ['set FOO=1; git commit -m x', 'git write'],
  ['FOO=1 git commit -m x', 'git write'],
  ['git --unknown commit -m x', 'git write'],
  ['git \\commit -m x', 'git write'],
  ['git `commit -m x', 'git write'],
  ['git commit -m x `ls`', 'git write'],
  ['git -c user.name=bad commit -m x', 'git -c user.*'],
  ['ls && git commit -m SECRET_CMD_XYZ', 'git write'],
  ['git -c user.email=SECRET_CMD_XYZ commit -m x', 'git -c user.*'],
  [`${'A'.repeat(400000)} ${'x{'.repeat(100000)}; git push`, 'git write'],
  ['$x = $y' + '=['.repeat(190000) + ']'.repeat(190000) + '; git push', 'git write'],
  ['git commit -m credential | cat', 'git write'],
  ['(git commit -m x)', 'git write'],
  ['git commit -m x | cat', 'git write'],
  ['git add -A && git commit -m credential | cat', 'git write'],
  ['git p', 'git write'],
  ['git push origin HEAD 2>&1 | tail -2; echo \'GIT_CONFIG\'', 'git write'],
  ['git push origin HEAD 2>&1 | tail -2; echo \'HOME=/x\'', 'git write'],
  ['git push origin HEAD 2>&1 | tail -2; echo \'$env:HOME = 1\'', 'git write'],
  ['git push origin HEAD 2>&1 | tail -2; echo \'USERPROFILE=/x\'', 'git write'],
  ['git push origin HEAD 2>&1 | tail -2; echo \'git -c user.name=x\'', 'git write'],
  ['git push origin HEAD 2>&1 | tail -2; echo \'git -c \"$KV\"\'', 'git write'],
  ['git push origin HEAD 2>&1 | tail -2; echo \'--config-env\'', 'git write'],
  ['git push origin HEAD 2>&1 | tail -2; echo \'git config\'', 'git write'],
  ['git push origin HEAD 2>&1 | tail -2; echo \'core.askPass\'', 'git write'],
  ['git push origin HEAD 2>&1 | tail -2; echo \'credential\'', 'git write'],
  ['git commit -m @\"\n$x\n\"@', 'git write'],
  ['git push origin HEAD 2>&1 | tail -2', 'git write'],
  ['PATH=/usr/bin git push', 'identity-env-path'],
  ['git -c user.name=x commit -m x', 'git -c user.*'],
  ['git -c user.name=x commit -m y', 'git -c user.*'],
  // Recorded on Windows only (C2, C3's PowerShell row), so listed there only: elsewhere it would go unused.
  ...(WIN ? [['git commit -m credential\nif ($LASTEXITCODE -ne 0) { Write-Host no }', 'git write']] : []),
  // S3.3's uncovered shapes (C3): a drive, type or provider built at run time.
  ["$d = 'En' + 'v:'; Remove-Item ($d + 'GIT_' + 'ASKPASS'); git push", 'environment built at run time'],
  ["$e = [Environment]; $e::SetEnvironmentVariable('GIT_' + 'ASKPASS', $null); git push", 'environment built at run time'],
  ["$t = [type]'Environment'; $t::SetEnvironmentVariable('GIT_' + 'ASKPASS', $null); git push", 'environment built at run time'],
  ["New-PSDrive E Environment; Remove-Item ('E:' + 'GIT_' + 'ASKPASS'); git push", 'environment built at run time'],
]);

// #PACT-187 T4b C5. It must stay the file's last test(): it replays what the tests above recorded.
test('PACT-187 T4b C5: every parser-deny case the tests recorded is refused from the rows alone, or is a named loosening, and no loosening goes unused', t => {
  const homes = new Map();
  const homeFor = posterOn => {
    if (!homes.has(posterOn)) homes.set(posterOn, rowsOnlyHome(t, { posterOn }));
    return homes.get(posterOn);
  };
  const misses = new Map();
  const used = new Set();
  for (const { command, shell, opts } of PARSER_DENIES) {
    const at = homeFor(opts.posterOn ?? true);
    const shells = shell === 'bash' || shell === 'powershell' || shell === 'unknown' ? [shell] : ['bash', 'powershell'];
    const allowed = shells.filter(s => rowsOnly(at, command, s)?.decision !== 'deny');
    if (!allowed.length) continue;
    // A fixture's temporary folder differs on each run, so the entry names it <tmp>. The scan is kept off the long
    // padded cases, where the pattern's leading run would make it quadratic.
    const key = command.length < 4096 ? command.replace(TMP_PATH_RE, '<tmp>') : command;
    if (T4B_LOOSENED.has(key)) used.add(key);
    else misses.set(key, allowed.join('+'));
  }
  assert.deepEqual([...misses], [], 'parser-deny cases the rows allow, with no S5.1 label');
  for (const label of T4B_LOOSENED.values()) assert.ok(S51_LABELS.has(label), label);
  const filtered = process.execArgv.some(a => /^--test-(?:name|skip)-pattern|^--test-only/.test(a));
  if (!filtered) assert.deepEqual([...T4B_LOOSENED.keys()].filter(c => !used.has(c)), [], 'T4B_LOOSENED entries no recorded case uses');
});
