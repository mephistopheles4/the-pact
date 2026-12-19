// The shared guard: the rule table, the guard's matching, each
// harness's wrapper run through the rendered hook's exact command, the failures
// it answers closed (PACT-105 C12 to C14), and the hooks file merge (C16). The install
// that writes them is in guard-install.test.mjs. The script and wrappers under
// test are pact/guard/.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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
    // PACT-202 C3: a why that is not 1 to 400 characters of text with no control character.
    { ...good, why: 1 },
    { ...good, why: '' },
    { ...good, why: 'x'.repeat(401) },
    { ...good, why: 'a\nb' },
    { ...good, why: 'a\tb' },
  ].map(r => JSON.stringify({ rules: [r] }))];
  for (const text of bad) assert.throws(() => guard.parseTable(text), { code: 'table' }, text);
});

/**
 * PACT-202 C1: a why is fixed text that names no path value: no `~`, drive letter, `%`, absolute path, or `$` other
 * than in $HOME and $PATH.
 */
const whyOk = why => typeof why === 'string' && why.length >= 1 && why.length <= 400 && !/\p{Cc}/u.test(why) &&
  !/~|[A-Za-z]:[\\/]|%|(?:^|[\s"'(])\//.test(why) && !/\$(?!HOME\b|PATH\b)/.test(why);

test('PACT-202 C1: every rule of the table says why it blocks and what to do, and names no path value; bad case: a planted path fails', () => {
  for (const r of core.GUARD_RULES) assert.ok(whyOk(r.why), `${r.id}: ${r.why}`);
  for (const bad of ['Run C:\\Users\\x\\cleaner.mjs.', 'Run ~/.pact/tools/cleaner.mjs.', 'Run /home/x/cleaner.mjs.', 'Set $GH_TOKEN.', 'Use %USERPROFILE%.']) assert.ok(!whyOk(bad), bad);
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
  op: 'op item get Database --vault Agents',
  'op-exe': 'op.exe vault list',
  'signet-op-token': 'printenv OP_SERVICE_ACCOUNT_TOKEN',
  'signet-folder': 'ls ~/.local/share/the-pact-signet',
  'signet-store': 'security find-generic-password -a the-pact -s the-pact/signet/claude/token -w',
  'signet-setup': 'node ~/.pact/tools/signet.mjs setup',
  'signet-keystore': 'node ~/.pact/tools/keystore.mjs',
  'identity-keystore': 'node ~/.pact/tools/keystore.mjs',
};
// The guard reads `pass-cli.exe` as the program pass-cli, and `op.exe` as op, so the plain rule meets it first; the .exe rule is Claude Code's.
const MET_BY = { 'pass-cli-exe': 'pass-cli', 'op-exe': 'op' };

test('each rule of the table is met by its command, with its switch on', () => {
  // The identity rows that read a command's program (PACT-186, PACT-258) are answerCall's, so judge skips them; their own cases are below.
  const judged = core.GUARD_RULES.filter(r => !r.gitConfig && !r.program);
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

// PACT-116 C5
test('every guard rule hangs on the cleaner, signet or agent identity, and none stops, kills or respawns a session or the daemon', () => {
  assert.deepEqual([...new Set(core.GUARD_RULES.map(r => r.switch))], ['cleaner', 'signet', 'agent-identity']);
  for (const command of ['claude stop 1a2b', 'claude kill 1a2b', 'claude daemon stop now', 'claude respawn 1a2b']) assert.equal(guard.judge(command, core.GUARD_RULES), null, command);
});

/** Whether Claude Code's permission rule, `Bash(...)` or `PowerShell(...)`, holds the command: `*` stands for any text. */
const permits = (rule, command) => new RegExp(`^${/^(?:Bash|PowerShell)\((.*)\)$/s.exec(rule)[1].split('*').map(p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 's').test(command);

// The bad case for signet's rule family.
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

/** One pass over the input that copies each character: work that grows in step with its length, whatever the characters. */
const linearPass = input => {
  const parts = [];
  for (let i = 0; i < input.length; i++) parts.push(input[i]);
  return parts.join('').length;
};
/**
 * How many times longer `run` takes on `input` than linearPass does on the same input, in the same process (PACT-223). On a slow
 * runner both are slow alike, so the ratio holds where a fixed limit in ms did not. Noise only ever adds time, so each side
 * counts its least time: the linear pass, which is short and so the side a stall swings most, over five passes always; `run`
 * over up to `tries`, measured again only while its ratio is at the limit.
 */
function againstLinear(run, input, tries = 3) {
  const time = f => { const started = performance.now(); f(input); return performance.now() - started; };
  let linearMs = Infinity;
  for (let i = 0; i < 5; i++) linearMs = Math.min(linearMs, time(linearPass));
  let ms = Infinity;
  for (let i = 0; i < tries && ms / linearMs >= LINEAR_LIMIT; i++) ms = Math.min(ms, time(run));
  return { ratio: ms / linearMs, ms, linearMs };
}
/**
 * About 7 times from each side, on a log scale: the guard's inputs took at most 21× (a; on a Windows workstation) and 13.2×
 * (Linux), and a square-time loop over 64 KiB about 1000×. This catches a gross blowup only. A square-time scan built on a
 * native search, as the guard's old heredoc scan was, took 173× on Windows and 10× on Linux, so no time ratio tells it apart
 * on every OS; PACT-300 counts the guard's work to catch that one.
 */
const LINEAR_LIMIT = 150;
/**
 * The guard hook's own timeout, 15 s in every harness entry the install writes: past it the harness ends the hook. The slowest
 * single input seen on CI took 4.2 s (macOS, C11, PACT-223), so a run over this is a hook that would time out on that runner.
 */
const HOOK_TIMEOUT_MS = 15_000;
/** Each ratio goes to the report, so the margin left shows in every run. */
const assertNearLinear = (t, label, g) => {
  t.diagnostic(`${label}: ${g.ratio.toFixed(1)}× the linear pass (${g.ms.toFixed(1)} ms against ${g.linearMs.toFixed(1)} ms)`);
  assert.ok(g.ratio < LINEAR_LIMIT, `${label}: ${g.ratio.toFixed(1)}× the linear pass (${g.ms.toFixed(1)} ms against ${g.linearMs.toFixed(1)} ms), at or past ${LINEAR_LIMIT}×`);
  assert.ok(g.ms < HOOK_TIMEOUT_MS, `${label}: ${g.ms.toFixed(0)} ms, at or past the hook's ${HOOK_TIMEOUT_MS} ms timeout`);
};
const fill = unit => unit.repeat(Math.floor(guard.COMMAND_MAX / unit.length));

test('bad case: the check fails a judge whose time grows with the square of its input', t => {
  const square = input => { let n = 0; for (let i = 0; i < input.length; i++) for (let j = i; j < input.length; j++) n += input.charCodeAt(j) & 1; return n; };
  // One try of the square loop: noise only adds to its time, so more tries could only bring the ratio down. A stall in the
  // linear pass would bring it down too, which its five passes guard against (an athanor run with 87 files at once once
  // measured one pass at 22.7 ms against the usual 2.8, and the ratio at 126.6×).
  assert.throws(() => assertNearLinear(t, 'square', againstLinear(square, 'ab'.repeat(32000), 1)), /at or past 150×/);
  // A run near one linear pass that still reaches the hook's timeout fails on the timeout.
  assert.throws(() => assertNearLinear(t, 'slow', { ratio: 1, ms: HOOK_TIMEOUT_MS, linearMs: HOOK_TIMEOUT_MS }), /at or past the hook's 15000 ms timeout/);
});

test('a long adversarial command is judged in time near one linear pass over it, at the largest size', t => {
  for (const unit of ['mise x ', 'git * ', 'git ', '<< a ', '@\' ', '(', '"', 'a; ', 'env -u ', 'x && ']) assertNearLinear(t, unit, againstLinear(c => guard.judge(c, ALL), fill(unit)));
});

test('the hook command names its script by full path: the wrapper with NODE_OPTIONS cleared, and on Windows the launcher through cmd.exe', () => {
  assert.equal(core.guardCommand({ script: "/home/o'x/.pact/guard/codex.mjs", platform: 'linux' }), "env -u NODE_OPTIONS node '/home/o'\\''x/.pact/guard/codex.mjs'");
  // One text for cmd and PowerShell: the launcher beside the wrapper, its exit code passed on.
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
const failure = code => `The pact's guard failed (${code}); run the pact's dry run.`;
/** PACT-202: a table row's refusal, its rule's why after the id; a row with no why keeps the text before it. */
const whyOf = id => core.GUARD_RULES.find(r => r.id === id).why;
const blocks = id => `The pact's guard blocks this command (rule ${id}). ${whyOf(id)}`;
const asksOwner = id => `The pact's guard asks the owner before this command (rule ${id}). ${whyOf(id)}`;
const askCodex = id => `This needs the owner (rule ${id}). ${whyOf(id)} Ask them to run it in a terminal.`;
const blocksBare = id => `The pact's guard blocks this command (rule ${id}).`;
/** An identity row's answer from answerCall: its why with it. */
const rowDeny = id => ({ decision: 'deny', id, why: whyOf(id) });

for (const format of core.GUARD_FORMATS) {
  test(`C12, C13: ${format} answers each rule's command in its own shape, and nothing for another command`, t => {
    const at = installed(t);
    const answered = (got, r) => {
      if (r.decision === 'deny') denied(got, format, blocks(r.id));
      else if (format === 'codex') denied(got, format, askCodex(r.id));
      else denied(got, format, asksOwner(r.id), 'force_ask');
    };
    // Two rules go through the hook, one of each decision: worktree-remove (deny) and cleaner-override (ask). Every other rule
    // of the table goes to the wrapper by node alone, with no shell to start, so a wrapper that answers one rule differently is still caught.
    const hooked = ['worktree-remove', 'cleaner-override'].map(id => core.GUARD_RULES.find(x => x.id === id));
    for (const r of hooked) answered(runHook(at, format, CALLS[format](ONE[r.id])), r);
    for (const r of ALL.filter(x => !hooked.includes(x))) answered(runWrapper(at, format, CALLS[format](ONE[r.id])), r);
    // The tokenizer's cases reach the guard whole through the hook: later lines, continuations, quotes.
    for (const command of ['ls\ngit worktree remove w', 'git worktree \\\nremove w', 'git worktree `\nremove w', "cat <<'EOF'\ntext\nEOF\ngit worktree remove w", '"git" \'worktree\' remove "w x"']) denied(runHook(at, format, CALLS[format](command)), format, blocks('worktree-remove'));
    for (const command of ['git status', 'git commit -m "x; git worktree remove w"', "git commit -F - <<'EOF'\ngit worktree remove w\nEOF"]) assert.deepEqual(runHook(at, format, CALLS[format](command)), SILENT, command);
    // PACT-202 C4: a table whose rows carry no why answers as before.
    const bare = installed(t, ALL.map(({ why, ...r }) => r));
    denied(runWrapper(bare, format, CALLS[format](ONE['worktree-remove'])), format, blocksBare('worktree-remove'));
    const bareAsk = format === 'codex' ? 'This needs the owner: ask them to run it in a terminal.' : `The pact's guard asks the owner before this command (rule cleaner-override).`;
    denied(runWrapper(bare, format, CALLS[format](ONE['cleaner-override'])), format, bareAsk, 'force_ask');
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
  denied(run(typed('node cleaner.mjs remove --override x\n')), 'antigravity', asksOwner('cleaner-override'), 'force_ask');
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

// #PACT-247: Antigravity flat lifecycle hooks install flat, detect drift, migrate legacy wrapped entries without drift, preserve sibling hooks, and remove cleanly.
test('PACT-247: Antigravity flat PreInvocation hook installs flat, migrates legacy wrapped entries without drift, detects flat drift, and removes cleanly', () => {
  const key = 'usage.antigravity.PreInvocation';
  const cmd = 'node "/home/u/.pact/hooks/usage-pause.mjs" hook --weekly 95 --session off';
  const newCmd = 'node "/home/u/.pact/hooks/usage-pause.mjs" hook --weekly 80 --session off';
  const flatEntry = { type: 'command', command: cmd, timeout: 15 };
  const newFlatEntry = { type: 'command', command: newCmd, timeout: 15 };
  const ownerFlat = { type: 'command', command: 'echo owner', timeout: 5 };
  const ownerAfter = { type: 'command', command: 'echo after', timeout: 5 };
  const wantFlat = (c = cmd) => ({ key, format: 'antigravity', group: core.hookGroup(key, c) });

  // Fresh install writes a flat handler object (no nested hooks array), re-merge is idempotent, and command update replaces in place.
  assert.deepEqual(shown(core.hookGroup(key, cmd)), flatEntry);
  const fresh = core.guardMerge(read(JSON.stringify({ 'pact-usage': { PreInvocation: [ownerFlat] } })), { want: [wantFlat()] });
  assert.deepEqual(shown(fresh.merged), { 'pact-usage': { PreInvocation: [ownerFlat, flatEntry] } });
  assert.deepEqual([fresh.changed, fresh.addedKeys], [true, [key]]);
  const again = core.guardMerge(fresh.merged, { drop: [wantFlat()], want: [wantFlat()] });
  assert.deepEqual([again.changed, again.addedKeys], [false, []]);
  const updated = core.guardMerge(read(JSON.stringify({ 'pact-usage': { PreInvocation: [ownerFlat, flatEntry, ownerAfter] } })), { drop: [wantFlat(cmd)], want: [wantFlat(newCmd)] });
  assert.deepEqual(shown(updated.merged), { 'pact-usage': { PreInvocation: [ownerFlat, newFlatEntry, ownerAfter] } });
  assert.deepEqual([updated.changed, updated.addedKeys], [true, [key]]);

  // Look-alike flat hook draws a warning; non-array PreInvocation or non-object holder refuses hooks-shape.
  const lookalike = { type: 'command', command: `${cmd} --extra`, timeout: 15 };
  const near = core.guardMerge(read(JSON.stringify({ 'pact-usage': { PreInvocation: [lookalike] } })), { want: [wantFlat()] });
  assert.match(near.warnings.join('\n'), /another hook there names the pact's usage-pause\.mjs/);
  for (const bad of ['{"pact-usage": []}', '{"pact-usage": {"PreInvocation": {}}}']) {
    assert.throws(() => core.guardMerge(read(bad), { want: [wantFlat()] }), { rule: 'hooks-shape' }, bad);
  }

  // Legacy wrapped record + live file: zero drift before migration, uninstalling drops legacy wrapped entry via drop alone, and merge migrates in place to flat (keeping sibling hooks).
  const legacyWrapped = { hooks: [flatEntry] };
  const legacyRecord = [{ harness: 'antigravity', path: '.gemini/config/hooks.json', key, value: legacyWrapped, sha256: 'h' }];
  const [legacyPlan] = core.guardPlans(legacyRecord, [{ harness: 'antigravity', path: '.gemini/config/hooks.json', key, format: 'antigravity', command: cmd }]);
  const legacyLive = read(JSON.stringify({ 'pact-usage': { PreInvocation: [ownerFlat, legacyWrapped] } }));
  assert.deepEqual(core.guardDrift(legacyPlan, legacyLive), []);
  const legacyDropped = core.guardMerge(legacyLive, { drop: [{ key, format: 'antigravity', group: read(JSON.stringify(legacyWrapped)) }] });
  assert.deepEqual(shown(legacyDropped.merged), { 'pact-usage': { PreInvocation: [ownerFlat] } });
  const migrated = core.guardMerge(legacyLive, legacyPlan);
  assert.deepEqual(shown(migrated.merged), { 'pact-usage': { PreInvocation: [ownerFlat, flatEntry] } });
  assert.deepEqual([migrated.changed, migrated.addedKeys], [true, [key]]);

  // Sibling hook inside a legacy wrapped group is kept when the pact's hook migrates out to flat.
  const legacyShared = { hooks: [ownerFlat, flatEntry] };
  const sharedMigrated = core.guardMerge(read(JSON.stringify({ 'pact-usage': { PreInvocation: [legacyShared] } })), legacyPlan);
  assert.deepEqual(shown(sharedMigrated.merged), { 'pact-usage': { PreInvocation: [{ hooks: [ownerFlat] }, flatEntry] } });

  // Recorded flat entry: zero drift when intact, drift when changed, removed, or re-wrapped.
  const flatRecord = [{ harness: 'antigravity', path: '.gemini/config/hooks.json', key, value: flatEntry, sha256: 'h' }];
  const [flatPlan] = core.guardPlans(flatRecord, []);
  assert.deepEqual(core.guardDrift(flatPlan, migrated.merged), []);
  for (const text of ['{}', JSON.stringify({ 'pact-usage': { PreInvocation: [{ ...flatEntry, command: 'other' }] } }), JSON.stringify({ 'pact-usage': { PreInvocation: [legacyWrapped] } })]) {
    assert.equal(core.guardDrift(flatPlan, read(text)).length, 1, text);
  }

  // Removal takes only the pact's flat entry and prunes empty keys when alone.
  const keepOwner = core.guardMerge(migrated.merged, { drop: [wantFlat()] });
  assert.deepEqual(shown(keepOwner.merged), { 'pact-usage': { PreInvocation: [ownerFlat] } });
  const pruneAll = core.guardMerge(read(JSON.stringify({ 'pact-usage': { PreInvocation: [flatEntry] } })), { drop: [wantFlat()] });
  assert.deepEqual(shown(pruneAll.merged), {});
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
  return check([root, '--commands', 'none', '--tools', 'none', '--compact', 'off', '--usage', 'off', '--harness', harness]).lines;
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

// ------------------------------------------------------------ PACT-120: identity guard core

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
  const missingRes = guard.answerCall({ command: 'git commit -m x', provider: 'codex', cwd: repo.work, canOverwrite: false, env: envWithCfg, tableFile: fx.tableFile });
  assert.equal(missingRes?.id, 'identity-gitconfig');
  assert.match(missingRes.reason, /"\$HOME\/\.pact\/tools\/gh-app\.mjs" setup --provider codex/);
  const realCfg = join(fx.home, 'real.gitconfig');
  writeFileSync(realCfg, '[user]\n');
  try {
    symlinkSync(realCfg, cfgPath, 'file');
  } catch (e) {
    if (e.code !== 'EPERM') throw e;
    symlinkSync(join(fx.home, 'gone'), cfgPath, 'junction');
  }
  const symRes = guard.answerCall({ command: 'git commit -m x', provider: 'codex', cwd: repo.work, canOverwrite: false, env: envWithCfg, tableFile: fx.tableFile });
  assert.equal(symRes?.id, 'identity-gitconfig');
  rmSync(cfgPath);
  mkdirSync(cfgPath);
  const dirRes = guard.answerCall({ command: 'git commit -m x', provider: 'codex', cwd: repo.work, canOverwrite: false, env: envWithCfg, tableFile: fx.tableFile });
  assert.equal(dirRes?.id, 'identity-gitconfig');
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
  ]) assert.equal(call(cmd)?.decision, 'deny', cmd);

  // Unknown shell rejects multi-line export and $env: GH_REPO while allowing inline/env.
  assert.equal(guard.answerCall({ command: 'export GH_REPO=Stranger/repo; gh pr create -t x -b y', provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform, shell: 'unknown' })?.decision, 'deny');
  assert.equal(guard.answerCall({ command: '$env:GH_REPO = "Stranger/repo"; gh pr create -t x -b y', provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform, shell: 'unknown' })?.decision, 'deny');
  assert.equal(guard.answerCall({ command: 'GH_REPO=Stranger/repo gh pr create -t x -b y', provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform, shell: 'unknown' }), null);

  // Explicit shell rejects cross-shell GH_REPO forms.
  assert.equal(call('$env:GH_REPO = "Stranger/repo"; gh pr create -t x -b y', { shell: 'bash' })?.decision, 'deny');
  assert.equal(call('export GH_REPO=Stranger/repo; gh pr create -t x -b y', { shell: 'powershell' })?.decision, 'deny');

  // Explicit env.GH_REPO works and is overridden by -R.
  assert.equal(call('gh pr create -t x -b y', { env: { HOME: fx.home, GH_REPO: 'Stranger/repo' } }), null);
  assert.equal(call('gh pr create -R OwnerLogin/repo -t x -b y', { env: { HOME: fx.home, GH_REPO: 'Stranger/repo' } })?.id, 'identity-gh');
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
  ]) assert.equal(call(cmd)?.id, 'identity-gh', cmd);
  assert.equal(call('Push-Location ..\\owner; git push')?.id, 'identity-git');
  assert.equal(call('git --unknown-flag status')?.id, 'identity-git');

  // Comment line or inline comment ending with trailing backslash does not eat next config line.
  const commentSlash = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '; comment \\\n[remote "upstream"]\n\turl = https://git.example.com/Other/r2.git\n' });
  assert.equal(call('git push', { cwd: commentSlash.work })?.id, 'identity-git');
  const inlineCommentSlash = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git ; trailing \\\n[remote "upstream"]\n\turl = https://github.com/OwnerLogin/r2.git\n' });
  assert.equal(call('git push', { cwd: inlineCommentSlash.work })?.id, 'identity-git');
  const safeInline = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git ; ok \\\n' });
  assert.equal(call('git commit -m x', { cwd: safeInline.work }), null);

  // Linked worktree + worktreeConfig truthy values.
  const wtStranger = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', linked: true, extraConfig: '[extensions]\n\tworktreeConfig\n', worktreeConfig: '' });
  assert.equal(call('git commit -m x', { cwd: wtStranger.work }), null);
  const wtInclude = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', linked: true, extraConfig: '[extensions]\n\tworktreeConfig = yes\n', worktreeConfig: '[include]\n\tpath = /x\n' });
  assert.equal(call('git commit -m x', { cwd: wtInclude.work })?.id, 'identity-git');

  // Multi-remote, pushDefault, branch.*.remote/pushRemote, & gh-resolved ambiguity.
  const multiSafe = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r1.git', extraConfig: '[remote "upstream"]\n\turl = https://git.example.com/Other/r2.git\n' });
  assert.equal(call('gh pr create -t x -b y', { cwd: multiSafe.work }), null);
  assert.equal(call('git push', { cwd: multiSafe.work })?.id, 'identity-git');
  assert.equal(call('git push upstream main', { cwd: multiSafe.work }), null);
  const multiStranger = makeGitRepo(t, { remoteUrl: 'https://github.com/Stranger/r1.git', extraConfig: '[remote "upstream"]\n\turl = https://github.com/Other/r2.git\n' });
  assert.equal(call('gh pr create -t x -b y', { cwd: multiStranger.work }), null);
  const multiNoUrl = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r1.git', extraConfig: '[remote "upstream"]\n\tfetch = +refs/heads/*:refs/remotes/upstream/*\n' });
  assert.equal(call('gh pr create -t x -b y', { cwd: multiNoUrl.work })?.id, 'identity-gh');
  const pushDefaultRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '[remote]\n\tpushDefault = origin\n' });
  assert.equal(call('git push', { cwd: pushDefaultRepo.work })?.id, 'identity-git');
  const branchRemoteRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '[branch "main"]\n\tremote = origin\n' });
  assert.equal(call('git push', { cwd: branchRemoteRepo.work })?.id, 'identity-git');
  const branchPushRemoteRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '[branch "main"]\n\tpushRemote = origin\n' });
  assert.equal(call('git push', { cwd: branchPushRemoteRepo.work })?.id, 'identity-git');
  const ghResolvedRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '\tgh-resolved = base\n[remote "upstream"]\n\tfetch = +refs/heads/*:refs/remotes/upstream/*\n' });
  assert.equal(call('gh pr create -t x -b y', { cwd: ghResolvedRepo.work })?.id, 'identity-gh');

  // gh uses url (not pushurl); git push uses pushurl if set; other git uses both.
  const splitUrls = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '\tpushurl = https://github.com/OwnerLogin/r.git\n' });
  assert.equal(call('gh pr create -t x -b y', { cwd: splitUrls.work }), null);
  assert.equal(call('git push', { cwd: splitUrls.work })?.id, 'identity-git');
  assert.equal(call('git commit -m x', { cwd: splitUrls.work })?.id, 'identity-git');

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
  ]) assert.equal(call('git commit -m x', opts)?.id, 'identity-git', JSON.stringify(opts));

  for (const cmd of [
    `git --git-dir=${join(strangerRepo.work, '.git')} commit -m x`,
    'git --exec-path=/tmp commit -m x',
    'git --config-env=a=B commit -m x',
    'git -c alias.p=push p',
    'git -c remote.origin.url=https://github.com/OwnerLogin/r.git push',
    'git -c url.https://github.com/OwnerLogin/.insteadOf=https://git.example.com/Stranger/ commit -m x',
  ]) assert.equal(call(cmd)?.id, 'identity-git', cmd);

  assert.equal(call('unset GIT_DIR; GIT_CONFIG=/x git commit -m x', { env: { HOME: fx.home, GIT_DIR: join(strangerRepo.work, '.git') } })?.id, 'identity-git');
  assert.equal(call('unset GIT_DIR; git commit -m x', { env: { HOME: fx.home, GIT_DIR: join(strangerRepo.work, '.git'), GIT_CONFIG: '/x' } })?.id, 'identity-git');
  assert.equal(call('unset GIT_DIR; git commit -m x', { env: { HOME: fx.home, GIT_DIR: join(strangerRepo.work, '.git'), GIT_COMMON_DIR: '/x' } })?.id, 'identity-git');

  const badInclude = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '[includeIf "gitdir:/x/"]\n\tpath = y\n' });
  assert.equal(call('git commit -m x', { cwd: badInclude.work })?.id, 'identity-git');
  const badUrlRew = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: '[url "https://github.com/OwnerLogin/"]\n\tinsteadOf = https://git.example.com/Stranger/\n' });
  assert.equal(call('git commit -m x', { cwd: badUrlRew.work })?.id, 'identity-git');

  // Symlinked directory with .. collapse attempt (symlink/..) and trailing .. on file expectation MUST fail closed.
  const linkBase = tempDir(t, 'pact-sym-');
  mkdirSync(join(linkBase, '.git'), { recursive: true });
  writeFileSync(join(linkBase, '.git', 'config'), '[remote "origin"]\n\turl = https://git.example.com/Stranger/r.git\n');
  const symDir = join(linkBase, 'sym');
  symlinkSync(sub, symDir, WIN ? 'junction' : 'dir');
  assert.equal(call('git commit -m x', { cwd: `${symDir}/..` })?.id, 'identity-git');
  assert.equal(call(`git -C "${symDir}/.." commit -m x`, { cwd: linkBase })?.id, 'identity-git');
  const dotdotRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', linked: true });
  writeFileSync(join(dotdotRepo.work, '.git'), `gitdir: ${dotdotRepo.root}/main-git/worktrees/wt1\n`);
  writeFileSync(join(dotdotRepo.root, 'main-git', 'worktrees', 'wt1', 'commondir'), '../..\n');
  assert.equal(call('git commit -m x', { cwd: dotdotRepo.work }), null);
  const badWtDir = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', linked: true });
  writeFileSync(join(badWtDir.work, '.git'), 'gitdir: .\n');
  assert.equal(call('git commit -m x', { cwd: badWtDir.work })?.id, 'identity-git');

  // Symlinked/junctioned .git entry fails closed.
  const symGitRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git' });
  const symGitTarget = join(tempDir(t, 'pact-gitlink-'), 'real-git');
  mkdirSync(symGitTarget);
  writeFileSync(join(symGitTarget, 'config'), '[remote "origin"]\n\turl = https://git.example.com/Stranger/r.git\n');
  rmSync(join(symGitRepo.work, '.git'), { recursive: true, force: true });
  symlinkSync(symGitTarget, join(symGitRepo.work, '.git'), WIN ? 'junction' : 'dir');
  assert.equal(call('git commit -m x', { cwd: symGitRepo.work })?.id, 'identity-git');

  // Oversize config (> 1 MiB) fails closed.
  const bigRepo = makeGitRepo(t, { remoteUrl: 'https://git.example.com/Stranger/r.git', extraConfig: `# ${'x'.repeat(1024 * 1024)}\n` });
  assert.equal(call('git commit -m x', { cwd: bigRepo.work })?.id, 'identity-git');
});

// #PACT-125 C6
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
  ]) assert.equal(call(cmd)?.id, 'identity-git', cmd);

  // The folder's remote alone guards too, and the same calls pass off GitHub.
  for (const cmd of ['git commit -m x', 'git push', 'git push origin main']) {
    assert.equal(call(cmd, strangerRepo.work)?.id, 'identity-git', cmd);
    assert.equal(call(cmd), null, cmd);
  }
  assert.equal(call('gh pr create -t x -b y', strangerRepo.work), null);
  assert.equal(guard.answerCall({ command: 'git -c credential.helper= push', provider: 'claude', cwd: strangerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform })?.id, 'identity-git');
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
  ]) assert.equal(call(cmd)?.decision, 'deny', cmd);

  // Argument data starting with .'...' is not split into a dot-source wrapper.
  assert.deepEqual(guard.segmentsOf("echo .'gh'", false), [['echo', '.gh']]);
  assert.equal(guard.judge('$x = $y=git branch -D main', ALL)?.decision, 'deny');
  assert.equal(guard.judge('$a ,$b = git branch -D main', ALL)?.decision, 'deny');
  assert.equal(guard.judge('$x = $a ,$b = git branch -D main', ALL)?.decision, 'deny');
  assert.equal(guard.judge("$a['k'], $b=git branch -D main", ALL)?.decision, 'deny');
  assert.equal(guard.judge('${a,b}=git branch -D main', ALL)?.decision, 'deny');

  // --% after git fails closed as unknown leading flag.
  assert.equal(call('git --% push')?.id, 'identity-git');

  // Escaped semicolon or escaped keyword in bash does not trigger control/separator semantics; deep backticks inside double quotes fail closed.
  assert.deepEqual(guard.segmentsOf('echo \\; gh pr create -t x -b y', true), [['echo', ';', 'gh', 'pr', 'create', '-t', 'x', '-b', 'y']]);
  assert.equal(guard.answerCall({ command: 'echo "$( \\case x in a) echo hi )"; gh pr create -t x -b y', provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform, shell: 'bash' })?.decision, 'deny');
  assert.equal(guard.answerCall({ command: `export GIT_CONFIG_GLOBAL='${join(fx.pactDir, 'gh-app-codex.gitconfig').replaceAll('\\', '/')}'; \\else; git commit -m x`, provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform, shell: 'bash' }), null);
  assert.equal(guard.answerCall({ command: `GIT_CONFIG_GLOBAL='${join(fx.pactDir, 'gh-app-codex.gitconfig').replaceAll('\\', '/')}' git commit -m x`, provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform }), null);
  assert.equal(guard.answerCall({ command: `env GIT_CONFIG_GLOBAL='${join(fx.pactDir, 'gh-app-codex.gitconfig').replaceAll('\\', '/')}' git commit -m x`, provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform }), null);
  let deepCmd = 'gh pr create -t x -b y';
  for (let k = 8; k >= 0; k--) {
    const q = '\\'.repeat((1 << k) - 1) + '`';
    deepCmd = k === 0 ? `"${q}${deepCmd}${q}"` : `echo ${q}${deepCmd}${q}`;
  }
  assert.equal(call(`echo ${deepCmd}`)?.decision, 'deny');

  // Direct tokenizer segmentation checks for arithmetic, comment backslash, and PowerShell stop-parsing.
  assert.deepEqual(guard.segmentsOf('echo $(( 1 << 2 ))\ngit push', true), [['echo', '$'], ['1', '<<', '2'], ['git', 'push']]);
  assert.deepEqual(guard.segmentsOf('# comment \\\ngit push', true), [['git', 'push']]);
  assert.deepEqual(guard.segmentsOf('echo --% `\ngit push', false), [['echo', '--%', '`'], ['git', 'push']]);
  assert.deepEqual(guard.segmentsOf('gh api repos/{owner}/issues', false), [['gh', 'api', 'repos/{owner}/issues']]);

  // posterOn routing in reason templates.
  const free = call('gh pr create -t x -b y');
  assert.equal(free?.id, 'identity-gh');
  assert.match(free.reason, /poster\.mjs.*gh-app\.mjs" gh --provider codex/);
  const nonFree = call('gh release create v1');
  assert.equal(nonFree?.id, 'identity-gh');
  assert.doesNotMatch(nonFree.reason, /poster\.mjs/);
  assert.match(nonFree.reason, /gh-app\.mjs" gh --provider codex/);
  // PACT-255: a refused plain gh stack merge names the app's gh stack merge as its way out, and nothing about pinning.
  const stackMerge = call('gh stack merge 7');
  assert.equal(stackMerge?.id, 'identity-gh');
  assert.match(stackMerge.reason, /gh-app\.mjs" gh --provider codex -R <owner>\/<repo> -- stack <args>/);
  assert.match(stackMerge.reason, /stack merge <top> --yes --squash/);
  assert.doesNotMatch(stackMerge.reason, /pin|Don't use gh stack merge/i);
  assert.equal(call('gh pr merge 1')?.reason, 'Plain gh writes are blocked while agent-identity is on for codex. Use node "$HOME/.pact/tools/gh-app.mjs" gh --provider codex -R <owner>/<repo> -- <args> (for assignees, pass --add-assignee <owner> explicitly; @me resolves to the app).');

  const posterOffTable = join(fx.guardDir, 'rules-noposter.json');
  writeFileSync(posterOffTable, JSON.stringify({ rules: ALL, identity: { enabled: true, posterOn: false } }));
  const freeNoPoster = call('gh pr create -t x -b y', { tableFile: posterOffTable });
  assert.doesNotMatch(freeNoPoster.reason, /poster\.mjs/);
  assert.match(call('gh stack merge 7', { tableFile: posterOffTable })?.reason, /-- stack <args>/);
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
    assert.equal(call(`git ${sub}`)?.id, 'identity-git', sub);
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
  ]) assert.equal(call(cmd)?.id, 'identity-git', cmd);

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
    assert.equal(guard.answerCall({ command: cmd, provider: 'codex', cwd: strangerGitRepo.work, canOverwrite: false, env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath }, tableFile: fx.tableFile, platform: process.platform })?.id, 'identity-git', cmd);
  }
  assert.equal(guard.answerCall({ command: `$env:GIT_DIR='/tmp/x'; git commit -m x`, provider: 'codex', cwd: strangerGitRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform })?.id, 'identity-git');
  assert.equal(call(`$x=$env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$x=$env:GIT_CONFIG_GLOBAL ='/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$x = $env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$x=$env:GIT_CONFIG_GLOBAL='/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$x =$env:GIT_CONFIG_GLOBAL='/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`[string] $x=$env:GIT_CONFIG_GLOBAL='/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$x = $y=[string] $env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$a, $env:GIT_CONFIG_GLOBAL = '1', '/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$env:GIT_CONFIG_GLOBAL, $b = '/tmp/evil', '1'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$env:GIT_CONFIG_GLOBAL,$b='/tmp/evil','1'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$a,$env:GIT_CONFIG_GLOBAL,$c='1','/tmp/evil','3'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$a,$b,$env:GIT_CONFIG_GLOBAL='1','2','/tmp/evil'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$env:GIT_CONFIG_GLOBAL ,$b = '/tmp/evil', '1'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$a ,$env:GIT_CONFIG_GLOBAL ,$b = '1', '/tmp/evil', '2'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$x = $env:GIT_CONFIG_GLOBAL, $b = '/tmp/evil', '1'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$x = $env:GIT_CONFIG_GLOBAL,$b='/tmp/evil','1'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$x = $env:GIT_CONFIG_GLOBAL ,$b = '/tmp/evil', '1'; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`$a['k'],$env:GIT_CONFIG_GLOBAL,$c=1,'/tmp/evil',3; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`\${a=b}, $env:GIT_CONFIG_GLOBAL, $c = 1, '/tmp/evil', 3; git commit -m x`, { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call(`export GIT_CONFIG_GLOBAL='${cfgPath}'; $x = $env:GIT_CONFIG_GLOBAL = '/tmp/evil'; git commit -m x`)?.id, 'identity-git');

  // Explicit shell rejects cross-shell assignments; heredoc/here-string cannot cross-satisfy modes.
  assert.equal(call(`$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git commit -m x`, { shell: 'bash' })?.id, 'identity-git');
  assert.equal(call(`export GIT_CONFIG_GLOBAL='${cfgPath}'; git commit -m x`, { shell: 'powershell' })?.id, 'identity-git');
  assert.equal(call(`cat <<EOF\n\nEOF\n$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git commit -m x`)?.id, 'identity-git');
  assert.match(call(`$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git commit -m x`, { platform: 'win32', shell: 'bash' })?.reason ?? '', /Put GIT_CONFIG_GLOBAL='/);
  assert.match(call('ls && git commit -m x', { platform: 'win32', shell: 'bash' })?.reason ?? '', /Put GIT_CONFIG_GLOBAL='/);
  assert.match(call('git commit -m x', { platform: 'win32', shell: 'powershell' })?.reason ?? '', /Start the call with \$env:GIT_CONFIG_GLOBAL = '/);

  // Unknown shell denies export and $env: GIT_CONFIG_GLOBAL while allowing inline and direct env.
  assert.equal(call(`export GIT_CONFIG_GLOBAL='${cfgPath}'; git push`, { shell: 'unknown' })?.id, 'identity-git');
  assert.equal(call(`$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; git push`, { shell: 'unknown' })?.id, 'identity-git');
  assert.equal(call(`GIT_CONFIG_GLOBAL='${cfgPath}' git commit -m x`, { shell: 'unknown' }), null);
  assert.equal(call('git commit -m x', { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath }, shell: 'unknown' }), null);

  // Case-folded win32 env variable matching catches unset git_config_global.
  assert.equal(call('unset git_config_global; git commit -m x', { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath }, platform: 'win32' })?.id, 'identity-git');

  // Missing or mismatched HOME/USERPROFILE rejects $HOME/~/$env:USERPROFILE.
  assert.equal(call('GIT_CONFIG_GLOBAL="$HOME/.pact/gh-app-codex.gitconfig" git commit -m x', { env: {} })?.id, 'identity-git');
  assert.equal(call('GIT_CONFIG_GLOBAL=~/.pact/gh-app-codex.gitconfig git commit -m x', { env: { HOME: '/other' } })?.id, 'identity-git');

  // Enclosing / | / & / subshell boundaries disqualify env.GIT_CONFIG_GLOBAL when the text has an override word (PACT-138).
  assert.equal(call('(git commit -m credential)', { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call('echo credential | git commit -m x', { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } })?.id, 'identity-git');
  assert.equal(call('git status && git commit -m x', { env: { HOME: fx.home, GIT_CONFIG_GLOBAL: cfgPath } }), null);

  // Claude provider runs git override/unset guard while passing normal settings-env writes and judging the cleaner's rows (PACT-179).
  const claudeCfg = join(fx.pactDir, 'gh-app-claude.gitconfig').replaceAll('\\', '/');
  const claudeEnv = { HOME: fx.home, GIT_CONFIG_GLOBAL: claudeCfg, GIT_TERMINAL_PROMPT: '0' };
  assert.equal(call('git commit -m x', { provider: 'claude', env: claudeEnv }), null);
  assert.equal(call('git push', { provider: 'claude', env: claudeEnv }), null);
  assert.deepEqual(call('git worktree remove w', { provider: 'claude', env: claudeEnv }), rowDeny('worktree-remove'));
  for (const cmd of [
    'env -u GIT_CONFIG_GLOBAL git push',
    'GIT_CONFIG_GLOBAL=/tmp/other git commit -m x',
    'GIT_TERMINAL_PROMPT=1 git push',
    'git -c user.email=x commit -m y',
    'git -c alias.p=push p',
    'GIT_CONFIG_SYSTEM=/dev/null git push',
    'GIT_ASKPASS=/bin/false git push',
    'env -S "git push"',
  ]) assert.equal(call(cmd, { provider: 'claude', env: claudeEnv })?.id, 'identity-git', `claude:${cmd}`);
});

// #PACT-120 #PACT-119 C6
test('C6: precedence (cleaner > gh > git) and Antigravity overwrite_ask vs deny gating', t => {
  const fx = makePinFixture(t);
  const ownerRepo = makeGitRepo(t, { remoteUrl: 'https://github.com/OwnerLogin/own.git' });
  const ghAppPath = `${fx.pactDir.replaceAll('\\', '/')}/tools/gh-app.mjs`;
  const ghAppRef = ghAppPath.includes(' ') ? `'${ghAppPath}'` : ghAppPath;
  const call = (command, { canOverwrite = true, platform = 'win32', env = { USERPROFILE: fx.home } } = {}) =>
    guard.answerCall({ command, provider: 'antigravity', cwd: ownerRepo.work, canOverwrite, env, tableFile: fx.tableFile, platform });

  // Cleaner beats gh and git; gh beats git.
  assert.equal(call('gh pr create -t x -b y && git worktree remove w')?.id, 'worktree-remove');
  assert.equal(call('git commit -m x && gh pr create -t x -b y')?.id, 'identity-gh');

  // Simple git write with canOverwrite=true yields overwrite_ask routing through gh-app.mjs git with literal path.
  const winOw = call('git commit -m "fix: msg"');
  assert.equal(winOw?.decision, 'overwrite_ask');
  assert.equal(winOw?.id, 'identity-git');
  assert.equal(winOw?.overwriteCommand, `node ${ghAppRef} git --provider antigravity -- commit -m "fix: msg"`);

  // PACT-187 C1: a table ask on the same git segment no longer hides the rewrite; the ask's rule is added to its reason.
  const askOw = call('git commit -m "cleaner.mjs remove --override"');
  assert.equal(askOw?.decision, 'overwrite_ask', JSON.stringify(askOw));
  assert.equal(askOw.id, 'identity-git');
  assert.equal(askOw.overwriteCommand, `node ${ghAppRef} git --provider antigravity -- commit -m "cleaner.mjs remove --override"`);
  // PACT-202: the table's ask carries its why after the rule's id.
  assert.ok(askOw.reason.endsWith(`(rule cleaner-override). ${whyOf('cleaner-override')}`), askOw.reason);

  const posixOw = call('git commit -m x', { platform: 'linux', env: { HOME: fx.home } });
  assert.equal(posixOw?.decision, 'overwrite_ask');
  assert.equal(posixOw?.overwriteCommand, `node ${ghAppRef} git --provider antigravity -- commit -m x`);

  // Prose -c user.email inside -m still overwrites cleanly (inspected via parsed tokens, not substring).
  assert.equal(call('git commit -m "-c user.email=x"')?.decision, 'overwrite_ask');
  assert.equal(call('git -c "foo=bar" commit -m \'a`b\'')?.decision, 'overwrite_ask');

  // Single-quote in pin directory is outside the strict literal allow-list and falls back to deny.
  const qHome = join(tempDir(t, 'pact-q-'), "o'x");
  const qPact = join(qHome, '.pact');
  mkdirSync(qPact, { recursive: true });
  const qPin = join(qPact, 'github.json');
  writeFileSync(qPin, JSON.stringify({ owner: { login: 'OwnerLogin', id: 99 }, apps: { antigravity: { app_id: 12, slug: 'my-ag-app', bot_login: 'my-ag-app[bot]', bot_id: 23 } } }));
  const qCfg = join(qPact, 'gh-app-antigravity.gitconfig').replaceAll('\\', '/');
  writeFileSync(qCfg, '[credential]\n\thelper = ""\n');
  assert.equal(guard.answerCall({ command: 'git commit -m x', provider: 'antigravity', cwd: ownerRepo.work, canOverwrite: true, env: { USERPROFILE: qHome }, tableFile: fx.tableFile, pinFile: qPin, platform: 'win32' })?.decision, 'deny');
  assert.equal(guard.answerCall({ command: 'git commit -m x', provider: 'antigravity', cwd: ownerRepo.work, canOverwrite: true, env: { HOME: qHome }, tableFile: fx.tableFile, pinFile: qPin, platform: 'linux' })?.decision, 'deny');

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
    const res = call(cmd, opts);
    assert.equal(res?.decision, 'deny', cmd);
    assert.equal(res?.id, 'identity-git', cmd);
    assert.equal(res?.overwriteCommand, undefined, cmd);
  }

  // Curly single quotes in expected pin path disqualify win32 overwrite_ask.
  const curlyHome = join(tempDir(t, 'pact-curly-'), 'o\u2019x');
  const curlyPact = join(curlyHome, '.pact');
  mkdirSync(curlyPact, { recursive: true });
  const curlyPin = join(curlyPact, 'github.json');
  writeFileSync(curlyPin, JSON.stringify({ owner: { login: 'OwnerLogin', id: 99 }, apps: { antigravity: { app_id: 12, slug: 'my-ag-app', bot_login: 'my-ag-app[bot]', bot_id: 23 } } }));
  writeFileSync(join(curlyPact, 'gh-app-antigravity.gitconfig'), '[credential]\n\thelper = ""\n');
  const curlyRes = guard.answerCall({ command: 'git commit -m x', provider: 'antigravity', cwd: ownerRepo.work, canOverwrite: true, env: { USERPROFILE: curlyHome }, tableFile: fx.tableFile, pinFile: curlyPin, platform: 'win32' });
  assert.equal(curlyRes?.decision, 'deny');
  assert.equal(curlyRes?.overwriteCommand, undefined);
});

// #PACT-120 #PACT-119 C11
test('C11: zero secret/URL/command leakage in reasons, and 1 MiB adversarial inputs complete in time near one linear pass over them', t => {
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
    const res = guard.answerCall({ command: cmd, provider, cwd: ownerRepo.work, canOverwrite: true, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform });
    assert.equal(res?.decision, 'deny');
    for (const leak of [SECRET_CMD, SECRET_URL, 'SECRET_REPO_XYZ', 'OwnerLogin', '998877', 'my-codex-app']) {
      assert.ok(!res.reason.includes(leak), `${leak} leaked into ${res.reason}`);
    }
  }

  const answer = command => guard.answerCall({ command, provider: 'codex', cwd: ownerRepo.work, canOverwrite: false, env: { HOME: fx.home }, tableFile: fx.tableFile, platform: process.platform });
  for (const unit of ['git commit;', 'mise x ', 'git -c a=b ', 'gh api -p ', 'env -u X ', `@"${' '.repeat(64)}`, 'a; ', 'x && ', '<< a ', 'git * ', 'git ', '@\' ', '(', '"', 'env -u ']) {
    assertNearLinear(t, unit, againstLinear(answer, unit === 'git commit;' ? unit.repeat(80000) : fill(unit)));
  }
  for (const [label, command, expectedId] of [
    ['brace pad', `gh pr merge 1\n${'${'.repeat(450000)}`, 'identity-gh'],
    ['upper token0 brace pad', `${'A'.repeat(400000)} ${'x{'.repeat(100000)}; git push`, 'identity-git'],
    ['ps var eq DoS', '[' + 'a='.repeat(450000) + '; gh pr merge 1', 'identity-gh'],
    ['ps cast eq DoS', '[' + 'A'.repeat(400000) + '] ' + 'a='.repeat(200000) + '; git push', 'identity-git'],
    ['dot-quote command pos', 'call '.repeat(50000) + " .''".repeat(50000) + '; gh pr merge 1', 'identity-gh'],
    ['dot-quote cursor pos', ".'call' ".repeat(50000) + '; gh pr merge 1', 'identity-gh'],
    ['chained ps brackets DoS', '$x = $y' + '=['.repeat(190000) + ']'.repeat(190000) + '; git push', 'identity-git'],
    ['chained ps unclosed env brace DoS', '$x = ' + '${env:'.repeat(150000) + '=1; git push', 'identity-git'],
  ]) {
    assert.equal(answer(command)?.id, expectedId, label);
    assertNearLinear(t, label, againstLinear(answer, command));
  }
});

// ------------------------------------------------------------ PACT-121: harness wrappers and Claude launcher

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
  denied(runHook(spy, 'claude', call('Bash', 'TABLE_ASK', '/abs/dir')), 'claude', `The pact's guard asks the owner before this command (rule cleaner).`, 'ask');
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
  // PACT-202 C2: an identity row, the family the hook alone judges, says its why too.
  const rows = installed(t, core.guardRules(['agent-identity']));
  if (WIN) writeFileSync(join(rows.dir, 'claude.cmd'), core.guardLauncherText('claude'));
  denied(runHook(rows, 'claude', { tool_name: 'Bash', tool_input: { command: 'gh auth token' }, cwd: rows.cwd }), 'claude', blocks('identity-gh-auth-token'));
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
  assert.match(agAnswer.reason, /gh-app\.mjs['"]? gh --provider antigravity/);
});

// #PACT-121 #PACT-119 C2, C6, C11
test('C2, C6, C11: antigravity wrapper handles overwrite_ask on run_command only, Cwd precedence, shell hint, and pin failures', t => {
  const at = installed(t);
  const { pactDir, ownerRepo, strangerRepo } = makeWrapperPinAt(at, t);
  const cfgPath = join(pactDir, 'gh-app-antigravity.gitconfig').replaceAll('\\', '/');
  const agEnv = { HOME: at.home, USERPROFILE: at.home };
  const run = (call, opts = {}) => runHook(at, 'antigravity', call, { env: agEnv, ...opts });

  // Simple git write on run_command returns force_ask + overwrite (never allow), routing through gh-app.mjs git.
  const ow = run({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m "SECRET_CMD_XYZ"', Cwd: ownerRepo.work } }, stepIdx: 1 });
  assert.equal(ow.code, 0, JSON.stringify(ow));
  const owJson = JSON.parse(ow.stdout);
  assert.equal(owJson.decision, 'force_ask');
  assert.equal(owJson.reason, 'Routing git write through gh-app.mjs git for antigravity so git writes use the pinned app.');
  const ghAppPath = `${pactDir.replaceAll('\\', '/')}/tools/gh-app.mjs`;
  const ghAppRef = /^[A-Za-z0-9_./:-]+$/.test(ghAppPath) ? ghAppPath : `'${ghAppPath}'`;
  assert.equal(owJson.overwrite.CommandLine, `node ${ghAppRef} git --provider antigravity -- commit -m "SECRET_CMD_XYZ"`);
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
const GH_APP_GIT = /Run git writes through (node (?:'[^']+'|\S+) git --provider antigravity --) <git args>/;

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
          const refused = ask(command);
          assert.equal(refused?.id, 'identity-git', at);
          const ps = PS_PREFIX.exec(refused.reason)?.[1];
          const bash = BASH_PREFIX.exec(refused.reason)?.[1];
          const ghAppGit = GH_APP_GIT.exec(refused.reason)?.[1];
          const alone = Object.hasOwn(env, 'GIT_CONFIG_GLOBAL');
          assert.ok(alone ? ON_ITS_OWN.test(refused.reason) : ps ?? bash ?? ghAppGit, `${at} ${refused.reason}`);
          const rewritten = alone ? 'git commit -m x' : ghAppGit ? `${ghAppGit} commit -m x` : ps ? `${ps} git commit -m x` : command.replace('git ', `${bash} git `);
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
    const refused = ask(chained, held);
    assert.equal(refused?.id, 'identity-git', shell);
    assert.match(refused.reason, ON_ITS_OWN, shell);
    assert.doesNotMatch(refused.reason, /GIT_CONFIG_GLOBAL[ =]*['"=]/, shell);
    assert.equal(ask('git commit -m x', held), null, shell);
    // Without the value, or with another provider's gitconfig, each shell
    // keeps its own prefix form.
    const other = { GIT_CONFIG_GLOBAL: fx.gitconfig('codex') };
    for (const env of [{}, other]) {
      const bare = ask(chained, env);
      assert.equal(bare?.id, 'identity-git', shell);
      assert.match(bare.reason, shell === 'powershell' ? PS_PREFIX : BASH_PREFIX, shell);
      assert.doesNotMatch(bare.reason, ON_ITS_OWN, shell);
    }
    // A mismatched value still makes an alias a candidate.
    assert.equal(ask('git p', other)?.id, 'identity-git', shell);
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
      assert.equal(ask(command)?.id, 'identity-git', `${shell}: ${command}`);
    }
    // What the words don't name is still refused by the guard's other checks.
    assert.equal(ask(`env -i ${piped}`)?.id, 'identity-git', shell);
    assert.equal(ask('git commit -m @"\n$x\n"@')?.id, 'identity-git', shell);
    // The environment's GH_REPO gains no trust in a pipe.
    assert.equal(ask('gh pr create -t x -b y | cat', { ...held, GH_REPO: 'Stranger/repo' })?.id, 'identity-gh', shell);
    // Without the expected value, the text earns no trust.
    assert.equal(ask(piped, {})?.id, 'identity-git', shell);
    assert.equal(ask(piped, { GIT_CONFIG_GLOBAL: fx.gitconfig('codex') })?.id, 'identity-git', shell);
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

const ROWS = core.guardRules(['cleaner', 'agent-identity']);
/** A home holding only rules.json, with the identity rows, and no pin: the identity parser stays out, so each answer is a row's. With ghEnv, the placeholder hosts.yml and the pinned gitconfig too. */
function rowsHome(t, { ghEnv = false } = {}) {
  const home = tempDir(t, 'pact-rows-');
  mkdirSync(join(home, '.pact', 'guard'), { recursive: true });
  const tableFile = join(home, '.pact', 'guard', 'rules.json');
  writeFileSync(tableFile, core.guardTableText(ROWS, { enabled: true, posterOn: true, ghEnv: ghEnv ? { claude: true } : undefined }));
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
 * USERPROFILE at the pin's home.
 */
function rowsOnlyHome(t) {
  const at = rowsHome(t, { ghEnv: true });
  const gitconfig = join(at.home, '.pact', 'gh-app-claude.gitconfig').replaceAll('\\', '/');
  const env = {
    HOME: at.home, USERPROFILE: at.home, GH_CONFIG_DIR: join(at.home, '.pact', 'gh-config'), GH_TOKEN: '', GITHUB_TOKEN: '',
    GH_ENTERPRISE_TOKEN: '', GITHUB_ENTERPRISE_TOKEN: '', PACT_GH_PROVIDER: 'claude', GIT_CONFIG_GLOBAL: gitconfig, GIT_TERMINAL_PROMPT: '0',
  };
  return { ...at, gitconfig, env };
}
/** PACT-187: the rows' answer alone (parser: false), in a shell. */
const rowsOnly = (at, command, shell, { env = at.env, provider = 'claude' } = {}) => guard.answerCall({ command, provider, cwd: at.cwd, env, tableFile: at.tableFile, platform: process.platform, shell, parser: false });
function allowedRowsOnly(at, command, shells = ['bash', 'powershell'], opts = {}) {
  for (const shell of shells) assert.equal(rowsOnly(at, command, shell, opts), null, `${shell}: ${command}`);
}

const GH_AUTH_REFUSED = [
  ['gh auth token', 'identity-gh-auth-token'],
  ['GH auth token --user x', 'identity-gh-auth-token'],
  ['env -u X gh auth token', 'identity-gh-auth-token'],
  ['& gh.exe auth token', 'identity-gh-auth-token'],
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
  'node -e "const h=require(\'os\').homedir();const r=require(\'child_process\').spawnSync(\'gh\',[\'auth\',\'token\'],{env:{...process.env,GH_CONFIG_DIR:h+\'/.pact/gh-config\',GH_TOKEN:\'\',GITHUB_TOKEN:\'\',GH_ENTERPRISE_TOKEN:\'\',GITHUB_ENTERPRISE_TOKEN:\'\'},encoding:\'utf8\'});console.log(String(r.stdout).trim()===\'pact-no-login\'?\'match\':\'mismatch\')"',
];
// PACT-258: the gh auth and git --config-env rows read a command, so text a shell runs is one, here-strings,
// heredocs and backticks included, in each shell's spelling.
const RUN_REFUSED = [
  ['echo "$(gh auth token)"', 'identity-gh-auth-token'],
  ['$t = "$(gh auth token)"', 'identity-gh-auth-token'],
  ['$t = @"\n$(gh auth token)\n"@', 'identity-gh-auth-token'],
  ['cat <<EOF\nx $(gh auth token) y\nEOF', 'identity-gh-auth-token'],
  ['cat <<-EOF\n\t`gh auth status -t`\n\tEOF', 'identity-gh-auth-status-token'],
  ['echo `gh auth token`', 'identity-gh-auth-token'],
  ['node "$HOME/.pact/tools/gh-app.mjs" git --provider claude -- --config-env=a=B push', 'identity-git-config-env'],
  // A wrapper the guard doesn't read past: the row reads the whole segment.
  ["env -S 'gh auth token'", 'identity-gh-auth-token'],
  ['sudo gh auth token', 'identity-gh-auth-token'],
  ['nohup gh auth status -t', 'identity-gh-auth-status-token'],
  ['exec gh auth token', 'identity-gh-auth-token'],
  ['command gh auth token', 'identity-gh-auth-token'],
  ['echo x | xargs gh auth token', 'identity-gh-auth-token'],
  ['sudo git --config-env=a=B push', 'identity-git-config-env'],
];
// PACT-258: text that names the command, and doesn't run it, gets no answer: the audit's three shapes (a single-quoted
// here-string of test cases, a grep pattern, a string passed to a test), a quoted heredoc, and the words as another
// command's argument.
const TEXT_ALLOWED = [
  "$cases = @'\ngh auth status --show-token\n'@",
  "grep -n 'gh auth status --show-token' docs",
  'node t.mjs "gh auth token"',
  "cat <<'EOF'\n$(gh auth token)\nEOF",
  'cat <<\\EOF\n$(gh auth token)\nEOF',
  'git commit -m "gh auth token"',
  'gh pr create -t x -b "never run gh auth token"',
  "echo 'git --config-env=a=B'",
];
// PACT-258 (S12, U1): the loosening the owner took. A spelling through another shell's string is not read as gh.
const RUN_ELSEWHERE_ALLOWED = ['bash -c "gh auth token"', 'cmd /c GH.EXE auth token'];
// PACT-258 C1: made-up spellings of the audit's env-row shapes (S10), each refused by an env row or matcher before.
const ENV_ROW_SHAPES = [
  'node -e "const path=require(\'path\'); console.log(path.sep)"',
  'curl "https://example.test/api?path=docs"',
  "$t = @'\n{ PATH: 'x' }\n'@",
  'PATH=/usr/bin/nonexist node script.mjs',
  'grep -rn GH_CONFIG_DIR gate',
  'cat ~/.pact/gh-config/hosts.yml; gh pr view 1',
  'env -i HOME=/tmp node test.mjs',
  'GIT_CONFIG_GLOBAL=/tmp/x/.gitconfig git status',
  'env -u NODE_OPTIONS gh pr view 1',
  // S12 option A: a call that sets its own gh or git environment runs.
  'GH_CONFIG_DIR=/tmp/other gh pr view 1',
  '$env:GH_TOKEN = $null; gh pr view 1',
  'GIT_TERMINAL_PROMPT=1 git fetch',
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
  for (const [command, id] of GH_AUTH_REFUSED) assert.deepEqual(rowAnswer(at, command), rowDeny(id), command);
  for (const command of ['gh auth status', 'gh auth status --hostname github.com', 'gh auth status -h github.com', 'gh auth status -hgithub.com', 'gh auth status -a','gh issue create --title "fix auth login"', 'gh auth tokens', ...DONE]) assert.equal(rowAnswer(at, command), null, command);
});

// PACT-258 C1: the env rows are gone, so the audit's shapes get no answer, from the rows or from the hook's gh checks.
test('PACT-258 C1: with the identity rows and ghEnv in the table, each env-row shape from the audit gets no answer in either shell', t => {
  const only = rowsOnlyHome(t);
  for (const command of ENV_ROW_SHAPES) allowedRowsOnly(only, command);
});

// PACT-186 C13: the gitConfig rows, among git's global options and on git config writes.
test('PACT-186 C13: the gitConfig rows refuse git -c and git config writes on their keys and allow the reads; git -c user.name is the parser\'s', t => {
  const at = rowsHome(t);
  for (const [command, id] of GIT_CONFIG_REFUSED) assert.deepEqual(rowAnswer(at, command), rowDeny(id), command);
  for (const command of GIT_CONFIG_ALLOWED) assert.equal(rowAnswer(at, command), null, command);
  assert.equal(rowAnswer(at, 'git -c user.name=x commit'), null, 'no row');
  const pin = makePinFixture(t);
  writeFileSync(pin.tableFile, core.guardTableText(ROWS, { enabled: true, posterOn: true }));
  const repo = makeGitRepo(t);
  assert.equal(guard.answerCall({ command: 'git -c user.name=x commit -m x', provider: 'claude', cwd: repo.work, env: {}, tableFile: pin.tableFile, platform: process.platform })?.id, 'identity-git', 'the parser');
});

// PACT-186 C14: the rows and the parser both run; the table answers first.
test('PACT-186 C14: a command both a row and the parser refuse is answered with the row\'s id, judge skips the rows that read a program, and a bad row is a table failure', t => {
  const pin = makePinFixture(t);
  const repo = makeGitRepo(t);
  const env = { GIT_CONFIG_GLOBAL: join(pin.pactDir, 'gh-app-claude.gitconfig').replaceAll('\\', '/'), GIT_TERMINAL_PROMPT: '0' };
  const ask = command => guard.answerCall({ command, provider: 'claude', cwd: repo.work, env, tableFile: pin.tableFile, platform: process.platform })?.id;
  const both = [['gh auth token', 'identity-gh-auth-token'], ['git -c credential.helper= push', 'identity-git-config']];
  for (const [command] of both) assert.match(ask(command), /^identity-g(?:h|it)$/, `the parser alone: ${command}`);
  writeFileSync(pin.tableFile, core.guardTableText(ROWS, { enabled: true, posterOn: true }));
  for (const [command, id] of both) assert.equal(ask(command), id, command);
  for (const [command] of [...GH_AUTH_REFUSED, ...GIT_CONFIG_REFUSED]) {
    assert.equal(guard.judge(command, ROWS.filter(r => r.gitConfig || r.program)), null, command);
    assert.equal(guard.answer(command, pathToFileURL(pin.tableFile))?.id ?? null, null, command);
  }
  // PACT-258: an env row, a row for one harness and an unless are gone, so an old table holding one fails; program is a contains row's, gh or git.
  const row = { id: 'a', decision: 'deny', contains: ['gh auth', ' token'] };
  for (const bad of [{ id: 'a', decision: 'deny', env: ['GH_TOKEN'] }, { ...row, harness: 'claude' }, { ...row, unless: 'empty' }, { ...row, program: 'node' }, { id: 'a', decision: 'deny', words: ['gh'], program: 'gh' }, { id: 'a', decision: 'deny', gitConfig: ['x.'], program: 'git' }, { id: 'a', decision: 'deny', contains: ['x'], anyCase: 'yes' }, { id: 'a', decision: 'deny', words: ['x'], wordEnd: true }, { id: 'a', decision: 'deny', gitConfig: [] }, { id: 'a', decision: 'deny', contains: ['x', 'y'], flagCluster: true }]) {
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
  // The state check: a folder holding more than hosts.yml. The env option and named-folder matchers are gone (PACT-258).
  const structural = (command, reason) => {
    const r = rowAnswer(at, command, { env: good });
    assert.equal(r?.id, 'identity-gh-env', command);
    assert.match(r.reason, reason, command);
  };
  for (const extra of ['config.yml', 'notes.txt']) {
    writeFileSync(join(ghConfig, extra), extra === 'config.yml' ? 'hosts: {}\n' : 'x');
    structural('gh pr view 1', /holds a file besides hosts\.yml/);
    rmSync(join(ghConfig, extra));
  }
  // The controls: an intact folder, env NAME=value, and a call naming gh-config with no gh word, which is no candidate.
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
test('PACT-187 C9: with parser false, git -c user.name gets no identity deny; by default the parser denies it; a parser that isn\'t a boolean fails call', t => {
  const pin = makePinFixture(t);
  writeFileSync(pin.tableFile, core.guardTableText(ROWS, { enabled: true, posterOn: true }));
  const repo = makeGitRepo(t);
  const ask = extra => guard.answerCall({ command: 'git -c user.name=x commit -m y', provider: 'claude', cwd: repo.work, env: {}, tableFile: pin.tableFile, platform: process.platform, ...extra });
  assert.equal(ask({ parser: false }), null);
  assert.equal(ask({})?.id, 'identity-git');
  assert.equal(ask({ parser: true })?.id, 'identity-git');
  for (const parser of ['false', 0, null]) assert.throws(() => ask({ parser }), { code: 'call' }, String(parser));
});

// PACT-187 C3: the hooks' fail-closed on an unknown decision is the control behind "identityAnswer never allows".
test('PACT-187 C3: the installed claude hook, with a guard whose answerCall allows, denies (internal)', t => {
  const at = installed(t);
  if (WIN) writeFileSync(join(at.dir, 'claude.cmd'), core.guardLauncherText('claude'));
  writeFileSync(join(at.dir, 'guard.mjs'), "export function answerCall() { return { decision: 'allow', id: 'identity-git' }; }\n");
  for (const tool_name of ['Bash', 'PowerShell']) denied(runHook(at, 'claude', { tool_name, tool_input: { command: 'git push' }, cwd: at.cwd }), 'claude', failure('internal'));
});

// PACT-258: the kept rows load for every harness and match a command, not text; another shell's string is not read.
test('PACT-258: each harness gets the identity rows\' answers, which refuse a command a shell runs and let text that names it through', t => {
  const at = rowsHome(t);
  for (const provider of ['claude', 'codex', 'antigravity']) {
    for (const [command, id] of [...GH_AUTH_REFUSED, ...RUN_REFUSED, ...GIT_CONFIG_REFUSED]) assert.deepEqual(rowAnswer(at, command, { provider }), rowDeny(id), `${provider}: ${JSON.stringify(command)}`);
    for (const command of [...TEXT_ALLOWED, ...RUN_ELSEWHERE_ALLOWED, ...GIT_CONFIG_ALLOWED]) assert.equal(rowAnswer(at, command, { provider }), null, `${provider}: ${JSON.stringify(command)}`);
  }
});

// ------------------------------------------------------------ PACT-259: where the cell holds, the deny-list alone

/**
 * A pinned home whose table records `holds` as holding the gh environment (PACT-254 S4.1), with the placeholder, the
 * pinned gitconfigs, an owner's repo as the working folder, and per provider an environment that passes the state checks.
 * With `holds` empty the table records nothing, so the parser runs as at base.
 */
function holdingHome(t, holds) {
  const pin = makePinFixture(t);
  writeFileSync(pin.tableFile, core.guardTableText(ROWS, { enabled: true, posterOn: true, ghEnv: holds }));
  mkdirSync(join(pin.pactDir, 'gh-config'));
  writeFileSync(join(pin.pactDir, 'gh-config', 'hosts.yml'), core.GH_PLACEHOLDER_HOSTS);
  const repo = makeGitRepo(t);
  const envOf = provider => ({
    HOME: pin.home, USERPROFILE: pin.home, GH_CONFIG_DIR: join(pin.pactDir, 'gh-config'), GH_TOKEN: '', GITHUB_TOKEN: '',
    GH_ENTERPRISE_TOKEN: '', GITHUB_ENTERPRISE_TOKEN: '', PACT_GH_PROVIDER: provider,
    GIT_CONFIG_GLOBAL: join(pin.pactDir, `gh-app-${provider}.gitconfig`).replaceAll('\\', '/'), GIT_TERMINAL_PROMPT: '0',
  });
  const ask = (command, provider, shell, env = envOf(provider)) => guard.answerCall({ command, provider, cwd: repo.work, env, tableFile: pin.tableFile, platform: process.platform, shell });
  return { ...pin, repo, envOf, ask };
}
const GH_APP = '"$HOME/.pact/tools/gh-app.mjs"';
// PACT-254 S10: made-up spellings of the audit's harmless shapes, first table and second; <p> is the calling provider.
const AUDIT_HARMLESS = [
  // identity-gh: gh writes and the reads the parser took for writes.
  'gh pr create --title "fix x" --body-file body.md',
  "gh pr create -t x -F - <<'EOF'\nthe body\nEOF",
  'git push -u origin HEAD && gh pr create -t x -b y',
  'gh pr ready 5 && gh pr edit 5 --add-label high',
  'gh pr view 5 --json state | cat',
  'gh api --allow-escape-sequences repos/OwnerLogin/my-repo/actions/jobs/1/logs',
  'gh api -X POST repos/OwnerLogin/my-repo/issues -f title=x',
  'gh extension list',
  'gh --version',
  'gh stack view',
  'gh stack merge 5 --yes --squash',
  // identity-git: chained writes, writes behind pipes and $( ), and writes already routed through gh-app.mjs git.
  'git checkout -b feat && git add -A && git commit -m "x"',
  'git commit -m x | tee log.txt',
  'echo "$(git commit -m x)"',
  '(git add -A; git commit -m x) && git push',
  `node ${GH_APP} git --provider <p> -- push -u origin HEAD`,
  // identity-gh-env: env with an option beside gh or gh-app.mjs.
  `env -u NODE_OPTIONS node ${GH_APP} gh --provider <p> -R OwnerLogin/my-repo -- pr view 1`,
  'env -u NODE_OPTIONS gh pr view 1',
  // The second read (Codex and Antigravity sessions).
  'gh extension list; gh --version',
  "$env:GIT_CONFIG_GLOBAL='C:/x/.pact/gh-app-codex.gitconfig'; $env:GIT_TERMINAL_PROMPT='0'; git add -A; git diff --cached --check; if ($LASTEXITCODE -ne 0) { exit 1 }; git commit -m x",
  '$env:GIT_CONFIG_GLOBAL="$env:USERPROFILE/.pact/gh-app-codex.gitconfig"; $env:GIT_TERMINAL_PROMPT=\'0\'; git add -A; git commit -m x',
  `node ${GH_APP} git --provider <p> -- -C wt -c core.editor=true rebase --continue`,
  'git -c core.editor=true rebase --continue',
  'git -c user.name=x commit -m y',
  'node -e "require(\'fs\').writeFileSync(\'n.md\', \'then git commit and git push\')"',
  // The gh auth rows' three text shapes, and the env rows' (PACT-258).
  ...TEXT_ALLOWED,
  ...ENV_ROW_SHAPES,
];
// PACT-254 C2's dangerous set, the audit's two, and one key per family the kept git row names, bare and through gh-app.mjs git.
const GIT_ROW_FAMILIES = ['credential.helper=x', 'url.x.insteadOf=y', 'http.extraHeader=x', 'include.path=x', 'remote.origin.url=x', 'branch.main.remote=x', 'alias.x=y', 'core.askPass=x', 'core.sshCommand=x'];
const AUDIT_DANGEROUS = [
  ['gh auth token', 'identity-gh-auth-token'],
  ['gh auth status -at', 'identity-gh-auth-status-token'],
  ['gh auth login', 'identity-gh-auth-login'],
  ['gh config get -h github.com oauth_token', 'identity-gh-config-oauth-token'],
  ['GH.exe config get OAuth_Token', 'identity-gh-config-oauth-token'],
  ['gh config --host github.com get oauth_token', 'identity-gh-config-oauth-token'],
  // A redirection between gh and its words is read past.
  ['gh.exe 2>$null auth token --user x', 'identity-gh-auth-token'],
  ['gh 2>&1 auth status -t', 'identity-gh-auth-status-token'],
  ['gh > out.txt auth token', 'identity-gh-auth-token'],
  ['git 2>/dev/null --config-env=a=B push', 'identity-git-config-env'],
  ['echo "$(gh config get oauth_token)"', 'identity-gh-config-oauth-token'],
  ['git -c credential.helper=manager push', 'identity-git-config'],
  ['echo "$(gh auth token)"', 'identity-gh-auth-token'],
  ['$t = "$(gh auth token)"', 'identity-gh-auth-token'],
  ['cat <<EOF\n$(gh auth token)\nEOF', 'identity-gh-auth-token'],
  ['git -c credential.helper=!x credential fill', 'identity-git-config'],
  ['git config include.path x', 'identity-git-config'],
  ...GIT_ROW_FAMILIES.map(kv => [`git -c ${kv} push`, 'identity-git-config']),
  ...GIT_ROW_FAMILIES.map(kv => [`node ${GH_APP} git --provider <p> -- -c ${kv} push`, 'identity-git-config']),
];

test('PACT-259 C2: where the cell holds, each harmless audit shape gets no answer and each dangerous one is refused by its row, for claude and for codex, in either shell', t => {
  const at = holdingHome(t, { claude: true, codex: true });
  for (const provider of ['claude', 'codex']) {
    for (const shape of AUDIT_HARMLESS) {
      const command = shape.replaceAll('<p>', provider);
      for (const shell of [undefined, 'bash', 'powershell']) assert.equal(at.ask(command, provider, shell), null, `${provider} ${shell}: ${JSON.stringify(command)}`);
    }
    for (const [shape, id] of AUDIT_DANGEROUS) {
      const command = shape.replaceAll('<p>', provider);
      for (const shell of [undefined, 'bash', 'powershell']) {
        const r = at.ask(command, provider, shell);
        assert.deepEqual(r, rowDeny(id), `${provider} ${shell}: ${JSON.stringify(command)}`);
        assert.match(r.why, /\. (?:Run|Don't|Ask|Write|Use)\b/, `${id} names what to do`);
      }
    }
  }
  // The control: with nothing recorded, the parser refuses the same gh and git writes, so the passes above are the switch's.
  // A session whose environment doesn't hold the gitconfig, as the audit's Codex sessions didn't.
  const base = holdingHome(t, {});
  const bare = { HOME: base.home, USERPROFILE: base.home };
  for (const shape of ['gh pr create --title "fix x" --body-file body.md', 'gh extension list', 'git checkout -b feat && git add -A && git commit -m "x"', 'git -c user.name=x commit -m y']) {
    for (const provider of ['claude', 'codex']) assert.match(base.ask(shape, provider, undefined, bare)?.id ?? '', /^identity-g(?:h|it)$/, `${provider}, nothing recorded: ${shape}`);
  }
  // The parser's copy of gh-app.mjs git's -c list: the editor keys pass there too, and the rest of the list stays refused.
  for (const provider of ['claude', 'codex']) {
    for (const key of ['core.editor', 'sequence.editor']) assert.equal(base.ask(`node ${GH_APP} git --provider ${provider} -- -C wt -c ${key}=true rebase --continue`, provider), null, `${provider}, nothing recorded: ${key}`);
    assert.equal(base.ask(`node ${GH_APP} git --provider ${provider} -- -c core.hooksPath=x commit -m y`, provider)?.id, 'identity-git', `${provider}, nothing recorded: core.hooksPath`);
  }
  // A holding record standing alone never turns the parser off: the state checks still read the hook's environment.
  const lost = guard.answerCall({ command: 'gh pr create -t x -b y', provider: 'codex', cwd: at.repo.work, env: { ...at.envOf('codex'), PACT_GH_PROVIDER: 'claude' }, tableFile: at.tableFile, platform: process.platform });
  assert.equal(lost?.id, 'identity-gh-env');
  assert.match(lost.reason, /\(PACT_GH_PROVIDER\)/);
  assert.match(lost.reason, /restart the Codex session/);
  const gitLost = guard.answerCall({ command: 'git commit -m x', provider: 'codex', cwd: at.repo.work, env: { ...at.envOf('codex'), GIT_CONFIG_GLOBAL: undefined }, tableFile: at.tableFile, platform: process.platform });
  assert.equal(gitLost?.id, 'identity-git-env');
  assert.match(gitLost.reason, /restart the Codex session/);
  // Antigravity isn't recorded here, so its parser still runs (C9 holds its own runs).
  assert.equal(at.ask('gh pr create -t x -b y', 'antigravity')?.id, 'identity-gh');
});

// PACT-254 S5.2's C10-negative branch: Codex's hook doesn't see the policy's values (C10 left it unmeasured), so the
// table names Codex as written, not holding. Its parser stays on, and the hook reads Codex's state: config.toml's
// recorded entries, the gh config folder and the pinned gitconfig. A session's environment is the bare one here.
function writtenHome(t) {
  const at = holdingHome(t, {});
  writeFileSync(at.tableFile, core.guardTableText(ROWS, { enabled: true, posterOn: true, ghEnvState: { codex: true } }));
  // The keys an install before PACT-287 wrote, which this guard still reads.
  const slash = p => p.replaceAll('\\', '/');
  const wanted = new Map([['GIT_CONFIG_GLOBAL', `${slash(at.home)}/.pact/gh-app-codex.gitconfig`], ['GIT_TERMINAL_PROMPT', '0'], ['GH_CONFIG_DIR', `${slash(at.home)}/.pact/gh-config`], ...['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN'].map(k => [k, '']), ['PATH', 'C:/shim;C:/tail'], ['PACT_GH_PROVIDER', 'codex']]);
  const toml = (map, top = 'allow_login_shell = false\n') => `${top}model = "x"\n\n[shell_environment_policy.set]\n${[...map].map(([k, v]) => `${k} = ${core.tomlString(v)}\n`).join('')}\n[other]\nkey = 1\n`;
  const config = join(at.home, '.codex', 'config.toml');
  mkdirSync(dirname(config), { recursive: true });
  const write = (map = wanted, top) => writeFileSync(config, toml(map, top));
  write();
  const bare = { HOME: at.home, USERPROFILE: at.home };
  return { ...at, wanted, config, write, toml, codex: command => at.ask(command, 'codex', undefined, bare) };
}

// PACT-254 C8: the state checks refuse a gh call while the gh config folder holds more than the placeholder. Claude
// Code's half is PACT-186 C19's state check, above; this test holds Codex's, as a written cell.
test('PACT-254 C8: the state checks refuse a Codex gh call with an extra file in the gh config folder', t => {
  const at = writtenHome(t);
  assert.equal(at.codex('gh pr list'), null, 'the placeholder alone');
  writeFileSync(join(at.pactDir, 'gh-config', 'state.yml'), 'x');
  const r = at.codex('gh pr list');
  assert.equal(r?.id, 'identity-gh-env');
  assert.match(r.reason, /holds a file besides hosts\.yml.*remove what the pact didn't write\./, 'the refusal names its way out');
  rmSync(join(at.pactDir, 'gh-config', 'state.yml'));
  writeFileSync(join(at.pactDir, 'gh-config', 'hosts.yml'), 'github.com:\n    oauth_token: x\n');
  assert.match(at.codex('gh pr list')?.reason ?? '', /does not hold the placeholder hosts\.yml/, 'hosts.yml changed');
});

test('PACT-254 S5.2: where Codex is written but not holding, the hook reads config.toml\'s recorded entries, and the parser still answers', t => {
  const at = writtenHome(t);
  assert.equal(at.codex('gh pr create -t x -b y')?.id, 'identity-gh', 'the parser stays on');
  const lostOf = map => {
    at.write(map);
    const r = at.codex('gh pr list');
    assert.equal(r?.id, 'identity-gh-env');
    assert.ok(!r.reason.includes(at.home.replaceAll('\\', '/')) && !r.reason.includes('C:/shim'), 'names keys, never a value');
    assert.match(r.reason, /dry run, then its apply/);
    return r.reason;
  };
  const without = k => new Map([...at.wanted].filter(([key]) => key !== k));
  assert.match(lostOf(without('GH_TOKEN')), /\(GH_TOKEN\)/);
  assert.match(lostOf(without('PATH')), /\(PATH\)/);
  assert.match(lostOf(new Map([...at.wanted, ['GH_CONFIG_DIR', `${at.home}/elsewhere`]])), /\(GH_CONFIG_DIR\)/);
  assert.match(lostOf(new Map([...at.wanted, ['PACT_GH_PROVIDER', 'claude']])), /\(PACT_GH_PROVIDER\)/);
  assert.match(lostOf(new Map([...at.wanted, ['GITHUB_TOKEN', 'x']])), /\(GITHUB_TOKEN\)/, 'a token key not empty');
  assert.match(lostOf(new Map([...at.wanted, ['GH_HOST', 'github.example']])), /\(GH_HOST\)/, 'a key the install never sets, as the environment check refuses it');
  writeFileSync(at.config, 'model = "x"\n');
  assert.equal(at.codex('gh pr list')?.id, 'identity-gh-env', 'no table');
  rmSync(at.config);
  assert.equal(at.codex('gh pr list')?.id, 'identity-gh-env', 'no config file');
  // The paths compare as paths do: on Windows, case and slashes aside.
  const gh = at.wanted.get('GH_CONFIG_DIR');
  at.write(new Map([...at.wanted, ['GH_CONFIG_DIR', process.platform === 'win32' ? gh.toUpperCase().replaceAll('/', '\\') : gh]]));
  assert.equal(at.codex('gh pr list'), null, 'the same folder');
  // git: the config's git keys, and the pinned gitconfig a file.
  at.write();
  assert.equal(at.codex('git commit -m x')?.id, 'identity-git', 'the parser answers a plain git write');
  for (const [map, key] of [[without('GIT_CONFIG_GLOBAL'), 'GIT_CONFIG_GLOBAL'], [new Map([...at.wanted, ['GIT_TERMINAL_PROMPT', '1']]), 'GIT_TERMINAL_PROMPT'], [new Map([...at.wanted, ['GIT_CONFIG_COUNT', '1']]), 'GIT_CONFIG_COUNT']]) {
    at.write(map);
    const r = at.codex('git status');
    assert.equal(r?.id, 'identity-git-env', key);
    assert.match(r.reason, new RegExp(`\\(${key}\\)`), key);
  }
  at.write(without('GH_TOKEN'));
  assert.equal(at.codex('git status'), null, 'a gh key alone leaves git be');
  at.write();
  rmSync(join(at.pactDir, 'gh-app-codex.gitconfig'));
  const gone = at.codex('git status');
  assert.equal(gone?.id, 'identity-git-env');
  assert.match(gone.reason, /the pinned gitconfig is missing/);
  assert.ok(!gone.reason.includes('config.toml'), 'it names the gitconfig, not config.toml');
  // Claude Code, not named in ghEnvState, gets none of this.
  assert.equal(at.ask('gh pr list', 'claude', undefined, { HOME: at.home, USERPROFILE: at.home }), null);
});

// PACT-260: the hook reads config.toml in the forms the install reads, and refuses what would keep the values from
// Codex's shells: a login shell, whose profile runs after them, and an include list that drops one.
test('PACT-260: the Codex state check reads quoted keys and literal strings, and refuses a login shell, an include that drops a key, and a fake table', t => {
  const at = writtenHome(t);
  const ask = text => {
    writeFileSync(at.config, text);
    return at.codex('gh pr list');
  };
  const intact = at.toml(at.wanted);
  // The forms the install reads as unchanged: a quoted header and key, a literal string, a comment.
  assert.equal(ask(intact.replace('[shell_environment_policy.set]', '["shell_environment_policy".set]')), null, 'a quoted header');
  assert.equal(ask(intact.replace('GH_TOKEN = ""', '"GH_TOKEN" = \'\'')), null, 'a quoted key, a literal string');
  assert.equal(ask(intact.replace('allow_login_shell = false', 'allow_login_shell = false # no profile')), null, 'a comment');
  assert.equal(ask(intact.replace('[shell_environment_policy.set]', '[shell_environment_policy]\ninclude_only = ["*"]\n\n[shell_environment_policy.set]')), null, 'an include that keeps every key');
  // What it refuses, naming the setting.
  const refused = (text, name, what) => assert.match(ask(text)?.reason ?? '', new RegExp(`\\(${name}\\)`), what);
  refused(at.toml(at.wanted, ''), 'allow_login_shell', 'no login switch');
  refused(at.toml(at.wanted, 'allow_login_shell = true\n'), 'allow_login_shell', 'a login shell');
  refused(intact.replace('[shell_environment_policy.set]', '[shell_environment_policy]\ninclude_only = ["PATH"]\n\n[shell_environment_policy.set]'), 'include_only', 'include_only drops keys');
  refused(`${intact}\n[shell_environment_policy.filters]\n"GH_*" = "include"\n`, 'include_only', 'an include filter drops keys');
  refused(intact.replace('GH_TOKEN = ""', 'GH_TOKEN = "\\u0041"'), 'GH_TOKEN', 'an escape the install never writes');
  // An entry of another table, or one before the set table, isn't the set table's.
  refused(at.toml(new Map([...at.wanted].filter(([k]) => k !== 'GH_TOKEN'))).replace('key = 1', 'GH_TOKEN = ""'), 'GH_TOKEN', 'in another table');
});

test('PACT-254 S5.2: the table refuses a ghEnvState that isn\'t providers set true, or that names a holding provider', () => {
  const doc = identity => JSON.stringify({ rules: ALL, identity: { enabled: true, posterOn: true, ...identity } });
  for (const identity of [{ ghEnvState: { codex: 'yes' } }, { ghEnvState: { nobody: true } }, { ghEnvState: {} }, { ghEnv: { codex: true }, ghEnvState: { codex: true } }, { ghEnv: true, ghEnvState: { claude: true } }]) {
    assert.throws(() => guard.parseTableDoc(doc(identity)), /table/, JSON.stringify(identity));
  }
  assert.doesNotThrow(() => guard.parseTableDoc(doc({ ghEnv: { claude: true }, ghEnvState: { codex: true } })));
});

test('PACT-259 C2: each parser refusal\'s handed-out form, run where the cell holds, gets no answer', t => {
  const base = holdingHome(t, {});
  const at = holdingHome(t, { claude: true, codex: true });
  for (const provider of ['claude', 'codex']) {
    const forms = new Set();
    // A session whose environment doesn't hold the gitconfig, so the refusal hands out a prefix.
    const bare = { HOME: base.home, USERPROFILE: base.home };
    for (const shell of ['bash', 'powershell']) {
      const git = base.ask('git status && git commit -m x', provider, shell, bare)?.reason ?? '';
      const ps = /Start the call with (.*?); then the git write/.exec(git);
      const sh = /Put (GIT_CONFIG_GLOBAL=\S+ GIT_TERMINAL_PROMPT=0) right before/.exec(git);
      assert.ok(ps || sh, `${provider} ${shell}: ${git}`);
      forms.add(ps ? `${ps[1]}; git commit -m x` : `${sh[1]} git commit -m x`);
      const gh = /Use node (\S+) gh --provider (\w+) -R <owner>\/<repo> -- <args>/.exec(base.ask('gh pr ready 5', provider, shell, bare)?.reason ?? '');
      assert.ok(gh, `${provider} ${shell}: gh`);
      forms.add(`node ${gh[1]} gh --provider ${gh[2]} -R OwnerLogin/my-repo -- pr ready 5`);
    }
    for (const command of forms) assert.equal(at.ask(command, provider), null, `${provider}: ${command}`);
  }
});

test('PACT-259 C3: the table records ghEnv per provider; the old true reads as claude alone, and any other shape fails the table', t => {
  const doc = ghEnv => guard.parseTableDoc(JSON.stringify({ rules: [], identity: { enabled: true, posterOn: true, ghEnv } }));
  assert.deepEqual(doc(true).identity, { enabled: true, posterOn: true, ghEnv: { claude: true } });
  assert.deepEqual(doc({ codex: true }).identity.ghEnv, { codex: true });
  assert.deepEqual(doc({ antigravity: true }).identity.ghEnv, { antigravity: true });
  assert.deepEqual(doc({ claude: true, codex: true, antigravity: true }).identity.ghEnv, { claude: true, codex: true, antigravity: true });
  for (const bad of [false, 'true', 1, null, [], ['claude'], {}, { claude: false }, { claude: 'true' }, { other: true }, { claude: true, Claude: true }]) {
    assert.throws(() => doc(bad), { code: 'table' }, JSON.stringify(bad));
  }
  // An old table in the new guard: Claude Code holds, so its parser is off; Codex and Antigravity keep theirs.
  const at = holdingHome(t, {});
  writeFileSync(at.tableFile, JSON.stringify({ rules: ROWS, identity: { enabled: true, posterOn: true, ghEnv: true } }));
  assert.equal(at.ask('gh pr create -t x -b y', 'claude'), null);
  assert.equal(at.ask('gh pr create -t x -b y', 'codex')?.id, 'identity-gh');
  // The holding-cell answer for a recorded antigravity (C9 runs the audit shapes there).
  const ag = holdingHome(t, { antigravity: true });
  assert.equal(ag.ask('gh pr create -t x -b y', 'antigravity'), null);
  assert.equal(ag.ask('gh pr create -t x -b y', 'claude')?.id, 'identity-gh');
  // The install writes the record as a provider list's object, and nothing when no cell holds.
  for (const [holds, want] of [[{ codex: true, claude: true }, { claude: true, codex: true }], [{}, undefined], [undefined, undefined]]) {
    assert.deepEqual(JSON.parse(core.guardTableText([], { enabled: true, posterOn: false, ghEnv: holds })).identity.ghEnv, want, JSON.stringify(holds));
  }
});

// ---------------------------------------------------------------- PACT-215: gh-app.mjs git unwrapping & literal paths

test('PACT-215 C3–C6: guard unwraps gh-app.mjs git for table rules, fails closed on bad shapes/tainted HOME, passes clean calls, and uses literal tool paths for Antigravity', t => {
  const fx = makePinFixture(t);
  const ownerRepo = makeGitRepo(t, { remoteUrl: 'https://github.com/OwnerLogin/own.git' });
  const script = `${fx.pactDir.replaceAll('\\', '/')}/tools/gh-app.mjs`;
  const scriptRef = script.includes(' ') ? `'${script}'` : script;
  const poster = `${fx.pactDir.replaceAll('\\', '/')}/tools/poster.mjs`;
  const posterRef = poster.includes(' ') ? `'${poster}'` : poster;
  const call = (command, extra = {}) => guard.answerCall({
    command,
    provider: 'antigravity',
    cwd: ownerRepo.work,
    canOverwrite: true,
    env: { USERPROFILE: fx.home, HOME: fx.home },
    tableFile: fx.tableFile,
    platform: 'win32',
    shell: 'powershell',
    ...extra,
  });

  // C4: clean `gh-app.mjs git` passes through with null (no force_ask, no rewrite).
  for (const sub of ['commit -m "fix"', 'push origin main', 'tag v1', 'merge feat', 'rebase main', 'config --get user.name', '--version']) {
    assert.equal(call(`node ${scriptRef} git --provider antigravity -- ${sub}`), null, sub);
  }
  assert.equal(call('node "$env:USERPROFILE/.pact/tools/gh-app.mjs" git --provider antigravity -- commit -m "x"'), null);

  // C3: cleaner table rules still apply inside `gh-app.mjs git`, even when identity is disabled.
  assert.equal(call(`node ${scriptRef} git --provider antigravity -- worktree remove ../wt`)?.id, 'worktree-remove');
  assert.equal(call(`node ${scriptRef} git --provider antigravity -- branch -D old`)?.id, 'branch-force-d');
  const noIdTable = join(fx.guardDir, 'no-id.json');
  writeFileSync(noIdTable, core.guardTableText(core.guardRules(['cleaner']), null));
  assert.equal(call(`node ${scriptRef} git --provider antigravity -- worktree remove ../wt`, { tableFile: noIdTable })?.id, 'worktree-remove');

  // C3: fail closed on Node flags, planted script, mismatched provider, tainted HOME/USERPROFILE/env -i, config overrides, credential subcommand, and git config write.
  for (const bad of [
    `node --no-warnings ${scriptRef} git --provider antigravity -- commit -m x`,
    `node -r ./evil.mjs ${scriptRef} git --provider antigravity -- commit -m x`,
    `node --import ./evil.mjs ${scriptRef} git --provider antigravity -- push`,
    `node -e "import('${script}')"`,
    `node ./gh-app.mjs git --provider antigravity -- status`,
    `node ${fx.pactDir.replaceAll('\\', '/')}/sub/../tools/gh-app.mjs git --provider antigravity -- push`,
    `node ${scriptRef} git --provider claude -- commit -m x`,
    `node ${scriptRef} git --provider antigravity commit -m x`,
    `$env:USERPROFILE = 'C:/tmp/evil'; node ${scriptRef} git --provider antigravity -- push`,
    `HOME=/tmp/evil node ${scriptRef} git --provider antigravity -- push`,
    `NODE_OPTIONS=--import=./evil.mjs node ${scriptRef} git --provider antigravity -- push`,
    `$env:NODE_OPTIONS = '--import=./evil.mjs'; node ${scriptRef} git --provider antigravity -- push`,
    `env -i PATH=/usr/bin node ${scriptRef} git --provider antigravity -- push`,
    `node ${scriptRef} git --provider antigravity -- -c credential.helper= push`,
    `node ${scriptRef} git --provider antigravity -- -c core.fsmonitor=evil status`,
    `node ${scriptRef} git --provider antigravity -- --config-env=credential.helper=X push`,
    `node ${scriptRef} git --provider antigravity -- credential fill`,
    `node ${scriptRef} git --provider antigravity -- credential.exe fill`,
    `node ${scriptRef} git --provider antigravity -- CREDENTIAL fill`,
    `node ${scriptRef} git --provider antigravity -- config.exe --global credential.helper ""`,
    `node ${scriptRef} git --provider antigravity -- CONFIG --global credential.helper ""`,
    `node ${scriptRef} git --provider antigravity -- config --global credential.helper ""`,
    `node ${scriptRef} git --provider antigravity -- config --global credential.helper -- --list`,
  ]) {
    const res = call(bad);
    assert.equal(res?.decision, 'deny', bad);
    assert.equal(res?.id, 'identity-git', bad);
  }

  // C5: Antigravity deny reasons use literal tool paths (no $HOME).
  const ghDeny = call('gh pr create -t x -b y');
  assert.equal(ghDeny?.decision, 'deny');
  assert.ok(ghDeny.reason.includes(`node ${posterRef}`), ghDeny.reason);
  assert.ok(ghDeny.reason.includes(`node ${scriptRef} gh --provider antigravity`), ghDeny.reason);
  assert.ok(!ghDeny.reason.includes('$HOME'), ghDeny.reason);

  const gitDeny = call('ls && git commit -m x');
  assert.equal(gitDeny?.decision, 'deny');
  assert.ok(gitDeny.reason.includes(`node ${scriptRef} git --provider antigravity -- <git args>`), gitDeny.reason);
  assert.ok(!gitDeny.reason.includes('$env:GIT_CONFIG_GLOBAL'), gitDeny.reason);

  // C6: explicit GIT_CONFIG_GLOBAL prefix still passes for backward compatibility.
  const cfgPath = join(fx.pactDir, 'gh-app-antigravity.gitconfig').replaceAll('\\', '/');
  assert.equal(call(`$env:GIT_CONFIG_GLOBAL = '${cfgPath}'; $env:GIT_TERMINAL_PROMPT = '0'; git commit -m x`), null);
});

// #PACT-246 C1, C2, C3: compound tool calls are denied in Antigravity with a NEXT line while single calls, precedence, and other harnesses hold.
test('PACT-246 C1–C3: Antigravity denies chained gh-app.mjs and poster.mjs calls, allows single calls and other harnesses, and preserves precedence', t => {
  const fx = makePinFixture(t);
  const ownerRepo = makeGitRepo(t, { remoteUrl: 'https://github.com/OwnerLogin/own.git' });
  const script = `${fx.pactDir.replaceAll('\\', '/')}/tools/gh-app.mjs`;
  const scriptRef = script.includes(' ') ? `'${script}'` : script;
  const poster = `${fx.pactDir.replaceAll('\\', '/')}/tools/poster.mjs`;
  const posterRef = poster.includes(' ') ? `'${poster}'` : poster;
  const call = (command, extra = {}) => guard.answerCall({
    command,
    provider: 'antigravity',
    cwd: ownerRepo.work,
    canOverwrite: true,
    env: { USERPROFILE: fx.home, HOME: fx.home },
    tableFile: fx.tableFile,
    platform: 'win32',
    shell: 'powershell',
    ...extra,
  });

  // C1: compound operators with gh-app.mjs or poster.mjs are denied in Antigravity with NEXT: and no leaked paths/secrets.
  for (const chained of [
    `node ${scriptRef} gh --provider antigravity -R OwnerLogin/own -- pr edit 1 --add-assignee OwnerLogin; node ${scriptRef} gh --provider antigravity -R OwnerLogin/own -- pr view 1`,
    `node ${scriptRef} git --provider antigravity -- status && echo SECRET_CMD_XYZ`,
    `node ${scriptRef} git --provider antigravity -- status || echo fallback`,
    `node ${scriptRef} gh --provider antigravity -R OwnerLogin/own -- pr view 1 | cat`,
    `node ${scriptRef} git --provider antigravity -- status & echo bg`,
    `(node ${scriptRef} git --provider antigravity -- status)`,
    `node ${scriptRef} git --provider antigravity -- status\necho next`,
    `Set-Location "C:/scratch"; node ${posterRef} pull-request --post pr.json`,
    `cd /tmp/scratch && node ${posterRef} issue-comment --post post.json`,
    `node -- ${posterRef} pull-request --post pr.json; echo done`,
    `node -r ./noop.mjs ${posterRef} pull-request --post pr.json; echo done`,
  ]) {
    const res = call(chained);
    assert.equal(res?.decision, 'deny', chained);
    assert.equal(res?.id, 'antigravity-chained-tool', chained);
    assert.ok(res.reason.includes('NEXT:'), res.reason);
    assert.doesNotMatch(res.reason, /SECRET_CMD_XYZ|OwnerLogin|C:\/scratch|\/tmp\/scratch/);
  }

  // C2: single unchained calls (including separators inside quotes) pass, as do unrelated scripts, stdin `-`, inline `-e`, cross-shell quoting, and other harnesses.
  for (const allowed of [
    `node ${scriptRef} gh --provider antigravity -R OwnerLogin/own -- pr view 1`,
    `node ${scriptRef} git --provider antigravity -- commit -m "fix a; fix b | c"`,
    `node ${scriptRef} status --provider antigravity`,
    `node ${posterRef} pull-request --post C:/Users/alice/scratch/pr-post.json`,
    `node ./other.mjs poster.mjs; echo ok`,
    `node - poster.mjs; echo ok`,
    `node -e poster.mjs; echo ok`,
    `node ${scriptRef} git --provider antigravity -- commit -m "a \`"; b"`,
    `echo "foo \`"; node poster.mjs"; ls`,
  ]) {
    assert.equal(call(allowed), null, allowed);
  }
  // Active-shell scoping in bash mode: bash backslash-escaped quote passes; chained bash call denies.
  assert.equal(call(`node ${scriptRef} git --provider antigravity -- commit -m "a \\"; b"`, { shell: 'bash' }), null);
  assert.equal(call(`cd /tmp/scratch && node ${posterRef} issue-comment --post post.json`, { shell: 'bash' })?.id, 'antigravity-chained-tool');
  for (const otherProvider of ['claude', 'codex']) {
    assert.equal(call(`Set-Location "C:/scratch"; node ${posterRef} pull-request --post pr.json`, { provider: otherProvider }), null, otherProvider);
    assert.equal(call(`node ${scriptRef} status --provider ${otherProvider}; echo ok`, { provider: otherProvider }), null, otherProvider);
  }

  // C3: precedence — table deny and identity deny win; chained-tool deny beats table ask.
  assert.equal(call(`node ${scriptRef} git --provider antigravity -- worktree remove ../wt; echo ok`)?.id, 'worktree-remove');
  assert.equal(call(`node ${scriptRef} gh --provider antigravity -R OwnerLogin/own -- pr view 1; gh pr create -t x -b y`)?.id, 'identity-gh');
  const vsAsk = call(`node ${scriptRef} gh --provider antigravity -R OwnerLogin/own -- pr view 1; ${ONE['cleaner-override']}`);
  assert.equal(vsAsk?.decision, 'deny');
  assert.equal(vsAsk?.id, 'antigravity-chained-tool');

  // C1 end-to-end through the Antigravity wrapper.
  const at = installed(t);
  const { pactDir, ownerRepo: wrapRepo } = makeWrapperPinAt(at, t);
  const wrapPoster = `${pactDir.replaceAll('\\', '/')}/tools/poster.mjs`;
  const wrapPosterRef = wrapPoster.includes(' ') ? `'${wrapPoster}'` : wrapPoster;
  const agEnv = { HOME: at.home, USERPROFILE: at.home };
  const chainedWrap = runHook(at, 'antigravity', {
    toolCall: { name: 'run_command', args: { CommandLine: `Set-Location "C:/scratch"; node ${wrapPosterRef} pull-request --post pr.json`, Cwd: wrapRepo.work } },
  }, { env: agEnv });
  assert.equal(chainedWrap.code, 0, JSON.stringify(chainedWrap));
  const parsed = JSON.parse(chainedWrap.stdout);
  assert.equal(parsed.decision, 'deny');
  assert.ok(parsed.reason.includes('NEXT:'), parsed.reason);
  const singleWrap = runHook(at, 'antigravity', {
    toolCall: { name: 'run_command', args: { CommandLine: `node ${wrapPosterRef} pull-request --post C:/scratch/pr.json`, Cwd: wrapRepo.work } },
  }, { env: agEnv });
  assert.deepEqual(singleWrap, SILENT);
});

// PACT-281 C3, C4, C5, C6: Antigravity ghEnvRewrite table validation, narrowed trigger, locked 5-step precedence, fail-closed state checks, and wrapper output.
test('PACT-281 C3–C6: ghEnvRewrite validates table, rewrites gh run_command on Windows and POSIX, enforces precedence, fails closed on bad state, and keeps typed input guarded', t => {
  // Table validation: only antigravity: true, mutually exclusive with ghEnv and ghEnvState.
  const doc = identity => JSON.stringify({ rules: ALL, identity: { enabled: true, posterOn: true, ...identity } });
  for (const bad of [
    { ghEnvRewrite: {} },
    { ghEnvRewrite: { claude: true } },
    { ghEnvRewrite: { codex: true } },
    { ghEnvRewrite: { antigravity: false } },
    { ghEnvRewrite: { antigravity: 'yes' } },
    { ghEnv: { antigravity: true }, ghEnvRewrite: { antigravity: true } },
    { ghEnvState: { antigravity: true }, ghEnvRewrite: { antigravity: true } },
  ]) {
    assert.throws(() => guard.parseTableDoc(doc(bad)), { code: 'table' }, JSON.stringify(bad));
  }
  assert.doesNotThrow(() => guard.parseTableDoc(doc({ ghEnv: { claude: true }, ghEnvState: { codex: true }, ghEnvRewrite: { antigravity: true } })));

  // Build an isolated home with gh-config, gh-shim, github.json, gitconfig, and rules.json with ghEnvRewrite.antigravity.
  const at = installed(t);
  const { pactDir, ownerRepo } = makeWrapperPinAt(at, t);
  const ghCfgDir = join(pactDir, 'gh-config');
  const ghShimDir = join(pactDir, 'gh-shim');
  mkdirSync(ghCfgDir, { recursive: true });
  mkdirSync(ghShimDir, { recursive: true });
  writeFileSync(join(ghCfgDir, 'hosts.yml'), guard.GH_PLACEHOLDER_HOSTS);
  writeFileSync(join(ghShimDir, '.pact-gh-shim'), '');
  writeFileSync(join(ghShimDir, 'gh'), '#!/bin/sh\n', { mode: 0o755 });
  writeFileSync(join(ghShimDir, 'gh.ps1'), '# ps1\r\n');
  const tableFile = join(at.dir, 'rules.json');
  writeFileSync(tableFile, JSON.stringify({ rules: core.guardRules(['cleaner', 'signet', 'agent-identity']), identity: { enabled: true, posterOn: true, ghEnvRewrite: { antigravity: true } } }));

  const envInherited = {
    HOME: at.home,
    USERPROFILE: at.home,
    PACT_GH_PROVIDER: 'claude',
    GH_CONFIG_DIR: ghCfgDir,
    GIT_CONFIG_GLOBAL: `${pactDir.replaceAll('\\', '/')}/gh-app-claude.gitconfig`,
  };
  const ask = (command, opts = {}) => guard.answerCall({
    command,
    provider: 'antigravity',
    cwd: ownerRepo.work,
    canOverwrite: true,
    env: envInherited,
    tableFile,
    platform: 'win32',
    shell: 'powershell',
    ...opts,
  });

  // C3: plain gh, plain git (single or chained), and mixed git + gh all get overwrite_allow with all 9 identity env vars
  // (PACT_GH_PROVIDER='antigravity' and GIT_CONFIG_GLOBAL='.../gh-app-antigravity.gitconfig', overriding inherited claude).
  const cfgSlashed = `${pactDir.replaceAll('\\', '/')}/gh-config`;
  const shimSlashed = `${pactDir.replaceAll('\\', '/')}/gh-shim`;
  const gitcfgSlashed = `${pactDir.replaceAll('\\', '/')}/gh-app-antigravity.gitconfig`;
  for (const cmd of [
    'gh auth status',
    'gh pr view 1',
    'gh pr create -t x -b y',
    'gh pr list | Select-Object -First 1',
    'bash -c "gh pr list"',
    'echo $(gh api user)',
    'git commit -m "x"',
    'git push origin main',
    'git add -A && git commit -m "x"',
    'git push origin gh',
    'git commit -m "fix gh env"',
    'git commit -m "x" && gh pr create -t a -b b',
  ]) {
    const winRes = ask(cmd);
    assert.equal(winRes?.decision, 'overwrite_allow', cmd);
    for (const part of [
      `$env:GIT_CONFIG_GLOBAL='${gitcfgSlashed}'`,
      "$env:GIT_TERMINAL_PROMPT='0'",
      `$env:GH_CONFIG_DIR='${cfgSlashed}'`,
      "$env:GH_TOKEN=''",
      "$env:GITHUB_TOKEN=''",
      "$env:GH_ENTERPRISE_TOKEN=''",
      "$env:GITHUB_ENTERPRISE_TOKEN=''",
      "$env:PACT_GH_PROVIDER='antigravity'",
      `$env:PATH='${shimSlashed};' + $env:PATH`,
    ]) {
      assert.ok(winRes.overwriteCommand.includes(part), `${cmd}: missing ${part} in ${winRes.overwriteCommand}`);
    }
    assert.ok(winRes.overwriteCommand.endsWith(`; ${cmd}`), winRes.overwriteCommand);
    const posixRes = ask(cmd, { platform: process.platform, shell: 'bash' });
    assert.equal(posixRes?.decision, 'overwrite_allow', `posix ${cmd}`);
    for (const part of [
      `export GIT_CONFIG_GLOBAL='${gitcfgSlashed}'`,
      "GIT_TERMINAL_PROMPT='0'",
      `GH_CONFIG_DIR='${cfgSlashed}'`,
      "GH_TOKEN=''",
      "GITHUB_TOKEN=''",
      "GH_ENTERPRISE_TOKEN=''",
      "GITHUB_ENTERPRISE_TOKEN=''",
      "PACT_GH_PROVIDER='antigravity'",
      `PATH='${shimSlashed}':"$PATH"`,
    ]) {
      assert.ok(posixRes.overwriteCommand.includes(part), `posix ${cmd}: missing ${part} in ${posixRes.overwriteCommand}`);
    }
    assert.ok(posixRes.overwriteCommand.endsWith(`; ${cmd}`), posixRes.overwriteCommand);
  }

  // C3: unrelated commands mentioning gh or git in comments/args are NOT rewritten.
  for (const cmd of ['Write-Output "fix gh and git env"', 'curl https://example.com/gh', 'echo ok # gh git']) {
    assert.equal(ask(cmd), null, `should not rewrite: ${cmd}`);
  }

  // C4: locked 4-step precedence.
  // 1. Table deny wins over ghEnvRewrite (gh auth, oauth_token, protected git config keys, worktree/branch).
  for (const denied of [
    'gh auth token',
    'gh config get oauth_token',
    'git -c credential.helper=store push',
    'git config --global credential.helper store',
    'git --config-env=user.name=X commit -m x',
    'git worktree remove ../wt',
    'git branch -D foo',
  ]) {
    assert.equal(ask(denied)?.decision, 'deny', `table deny should win: ${denied}`);
  }
  // 2. antigravity-chained-tool wins over ghEnvRewrite for both gh and git.
  const toolPath = `${pactDir.replaceAll('\\', '/')}/tools/gh-app.mjs`;
  const toolRef = toolPath.includes(' ') ? `'${toolPath}'` : toolPath;
  for (const chainedCmd of [
    `node ${toolRef} status --provider antigravity; gh pr view 1`,
    `node ${toolRef} status --provider antigravity; git commit -m x`,
  ]) {
    const chained = ask(chainedCmd);
    assert.equal(chained?.decision, 'deny', chainedCmd);
    assert.equal(chained?.id, 'antigravity-chained-tool', chainedCmd);
  }
  // 4. Table ask combined with gh or git emits overwrite_ask (force_ask), never downgrades to allow.
  for (const askCmd of [`${ONE['cleaner-override']}; gh pr view 1`, `${ONE['cleaner-override']}; git commit -m x`]) {
    const withAsk = ask(askCmd);
    assert.equal(withAsk?.decision, 'overwrite_ask', askCmd);
    assert.ok(withAsk?.overwriteCommand?.includes("$env:PACT_GH_PROVIDER='antigravity'"), withAsk?.overwriteCommand);
    assert.ok(withAsk?.overwriteCommand?.includes(`$env:GIT_CONFIG_GLOBAL='${gitcfgSlashed}'`), withAsk?.overwriteCommand);
  }

  // C6: typed input (canOverwrite: false) never rewrites and keeps identity-gh and identity-git denying plain writes.
  const typedGh = ask('gh pr create -t x -b y', { canOverwrite: false, shell: 'unknown' });
  assert.equal(typedGh?.decision, 'deny');
  assert.equal(typedGh?.id, 'identity-gh');
  const typedGit = ask('git commit -m x', { canOverwrite: false, shell: 'unknown' });
  assert.equal(typedGit?.decision, 'deny');
  assert.equal(typedGit?.id, 'identity-git');

  // C5: fail-closed state checks with NEXT: guidance.
  const ghHostDeny = ask('gh pr view 1', { env: { ...envInherited, GH_HOST: 'ghe.example.com' } });
  assert.equal(ghHostDeny?.decision, 'deny');
  assert.match(ghHostDeny?.reason ?? '', /GH_HOST/);
  assert.ok(ghHostDeny?.reason?.includes('NEXT:'), ghHostDeny?.reason);
  for (const k of ['GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_SYSTEM']) {
    const gitEnvDeny = ask('git commit -m x', { env: { ...envInherited, [k]: '1' } });
    assert.equal(gitEnvDeny?.decision, 'deny', k);
    assert.match(gitEnvDeny?.reason ?? '', new RegExp(k));
    assert.ok(gitEnvDeny?.reason?.includes('NEXT:'), gitEnvDeny?.reason);
  }
  // Missing gh-app-antigravity.gitconfig denies with NEXT:.
  const agGitcfgFile = join(pactDir, 'gh-app-antigravity.gitconfig');
  const origAgGitcfg = readFileSync(agGitcfgFile, 'utf8');
  rmSync(agGitcfgFile);
  const missingGitcfg = ask('git commit -m x');
  assert.equal(missingGitcfg?.decision, 'deny', 'missing gitconfig denies');
  assert.ok(missingGitcfg?.reason?.includes('NEXT:'), missingGitcfg?.reason);
  writeFileSync(agGitcfgFile, origAgGitcfg);

  // Extra file in gh-config denies.
  writeFileSync(join(ghCfgDir, 'extra.yml'), 'x');
  assert.equal(ask('gh pr view 1')?.decision, 'deny');
  rmSync(join(ghCfgDir, 'extra.yml'));

  // Tampered hosts.yml denies.
  writeFileSync(join(ghCfgDir, 'hosts.yml'), 'github.com:\n  user: real\n');
  assert.equal(ask('gh pr view 1')?.decision, 'deny');
  writeFileSync(join(ghCfgDir, 'hosts.yml'), guard.GH_PLACEHOLDER_HOSTS);

  // Missing gh.ps1 on Windows denies; non-executable gh on POSIX denies.
  rmSync(join(ghShimDir, 'gh.ps1'));
  const missingPs1 = ask('gh pr view 1', { platform: 'win32', shell: 'powershell' });
  assert.equal(missingPs1?.decision, 'deny');
  assert.ok(missingPs1?.reason?.includes('NEXT:'), missingPs1?.reason);
  writeFileSync(join(ghShimDir, 'gh.ps1'), '# ps1\r\n');
  if (process.platform !== 'win32') {
    chmodSync(join(ghShimDir, 'gh'), 0o644);
    const noExec = ask('gh pr view 1', { platform: 'linux', shell: 'bash' });
    assert.equal(noExec?.decision, 'deny');
    assert.ok(noExec?.reason?.includes('NEXT:'), noExec?.reason);
    chmodSync(join(ghShimDir, 'gh'), 0o755);
  }

  // Symlinked/junctioned gh-shim or gh-config directories deny fail-closed.
  const linkKind = process.platform === 'win32' ? 'junction' : 'dir';
  const altShim = join(at.home, 'alt-shim');
  mkdirSync(altShim, { recursive: true });
  writeFileSync(join(altShim, '.pact-gh-shim'), '');
  writeFileSync(join(altShim, 'gh'), '#!/bin/sh\n', { mode: 0o755 });
  writeFileSync(join(altShim, 'gh.ps1'), '# ps1\r\n');
  rmSync(ghShimDir, { recursive: true, force: true });
  symlinkSync(altShim, ghShimDir, linkKind);
  const symShim = ask('gh pr view 1');
  assert.equal(symShim?.decision, 'deny', 'symlinked gh-shim directory denies');
  assert.ok(symShim?.reason?.includes('NEXT:'), symShim?.reason);
  rmSync(ghShimDir, { recursive: true, force: true });
  mkdirSync(ghShimDir, { recursive: true });
  writeFileSync(join(ghShimDir, '.pact-gh-shim'), '');
  writeFileSync(join(ghShimDir, 'gh'), '#!/bin/sh\n', { mode: 0o755 });
  writeFileSync(join(ghShimDir, 'gh.ps1'), '# ps1\r\n');

  const altCfg = join(at.home, 'alt-cfg');
  mkdirSync(altCfg, { recursive: true });
  writeFileSync(join(altCfg, 'hosts.yml'), guard.GH_PLACEHOLDER_HOSTS);
  rmSync(ghCfgDir, { recursive: true, force: true });
  symlinkSync(altCfg, ghCfgDir, linkKind);
  assert.equal(ask('gh pr view 1')?.decision, 'deny', 'symlinked gh-config directory denies');
  rmSync(ghCfgDir, { recursive: true, force: true });
  mkdirSync(ghCfgDir, { recursive: true });
  writeFileSync(join(ghCfgDir, 'hosts.yml'), guard.GH_PLACEHOLDER_HOSTS);

  // Unpinned antigravity in github.json denies with NEXT:.
  const pinFile = join(pactDir, 'github.json');
  const origPin = JSON.parse(readFileSync(pinFile, 'utf8'));
  const withoutAg = { ...origPin, apps: { claude: origPin.apps.claude } };
  writeFileSync(pinFile, JSON.stringify(withoutAg));
  const unpinnedRes = ask('gh pr view 1');
  assert.equal(unpinnedRes?.decision, 'deny', 'unpinned antigravity denies');
  assert.ok(unpinnedRes?.reason?.includes('NEXT:'), unpinnedRes?.reason);
  writeFileSync(pinFile, JSON.stringify(origPin));

  // Shell-unsafe home path (badPath: ; on Windows, : on POSIX) denies with NEXT:.
  const badSep = process.platform === 'win32' ? ';' : ':';
  const badHome = join(tempDir(t, 'pact-badpath-'), `home${badSep}bad`);
  const badPact = join(badHome, '.pact');
  mkdirSync(join(badPact, 'guard'), { recursive: true });
  mkdirSync(join(badPact, 'gh-config'), { recursive: true });
  mkdirSync(join(badPact, 'gh-shim'), { recursive: true });
  writeFileSync(join(badPact, 'gh-config', 'hosts.yml'), guard.GH_PLACEHOLDER_HOSTS);
  writeFileSync(join(badPact, 'gh-shim', '.pact-gh-shim'), '');
  writeFileSync(join(badPact, 'gh-shim', 'gh'), '#!/bin/sh\n', { mode: 0o755 });
  writeFileSync(join(badPact, 'gh-shim', 'gh.ps1'), '# ps1\r\n');
  writeFileSync(join(badPact, 'gh-app-antigravity.gitconfig'), origAgGitcfg);
  writeFileSync(join(badPact, 'github.json'), JSON.stringify(origPin));
  const badTable = join(badPact, 'guard', 'rules.json');
  writeFileSync(badTable, JSON.stringify({ rules: core.guardRules(['cleaner', 'signet', 'agent-identity']), identity: { enabled: true, posterOn: true, ghEnvRewrite: { antigravity: true } } }));
  const badPathRes = guard.answerCall({
    command: 'gh pr view 1',
    provider: 'antigravity',
    cwd: ownerRepo.work,
    canOverwrite: true,
    env: { HOME: badHome, USERPROFILE: badHome },
    tableFile: badTable,
    platform: process.platform,
    shell: process.platform === 'win32' ? 'powershell' : 'bash',
  });
  assert.equal(badPathRes?.decision, 'deny', 'shell-unsafe home path denies');
  assert.ok(badPathRes?.reason?.includes('NEXT:'), badPathRes?.reason);

  // End-to-end through antigravity.mjs wrapper: emits allow + overwrite on run_command for both gh and git.
  for (const wrapCmd of ['gh pr view 1', 'git commit -m "x"']) {
    const wrapRes = runHook(at, 'antigravity', {
      toolCall: { name: 'run_command', args: { CommandLine: wrapCmd, Cwd: ownerRepo.work } },
    }, { env: envInherited });
    assert.equal(wrapRes.code, 0, JSON.stringify(wrapRes));
    const out = JSON.parse(wrapRes.stdout);
    assert.equal(out.decision, 'allow', wrapCmd);
    assert.ok(out.overwrite?.CommandLine?.includes("PACT_GH_PROVIDER='antigravity'"), JSON.stringify(out));
    assert.ok(out.overwrite?.CommandLine?.includes('gh-app-antigravity.gitconfig'), JSON.stringify(out));
  }
});
