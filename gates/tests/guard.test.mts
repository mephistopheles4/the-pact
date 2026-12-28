// The shared guard: the rule table, the guard's matching, each
// harness's wrapper run through the rendered hook's exact command, the failures
// it answers closed (PACT-105 C12 to C14), and the hooks file merge (C16). The install
// that writes them is in guard-install.test.mts. The script and wrappers under
// test are pact/guard/.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { renderHarnesses } from '../harness-render.mts';
import { parseKnown, resolveHarnesses } from '../harnesses.mts';
import { core } from './install-modules.mts';
import { check } from '../seam-a-core.mts';
import { GUARD_SCRIPTS } from '../shared.mts';
import { installedBytes } from './gate-files.mts';
import { runCore } from './gate-run.mts';
import { REPO, assertPasses, moduleResult } from './text.mts';
import { tempDir, writeTree } from './tree.mts';
import { ratioToLinear } from './wait.mts';
import { countWork } from './work.mts';

/** What guardCommand takes; a call off Windows leaves out the system folder. */
type GuardCommand = Parameters<typeof core.guardCommand>[0];

const WIN = process.platform === 'win32';
const { DEPS_NEXT } = await import(pathToFileURL(join(REPO, 'pact', 'deps-load.mts')).href);
const guard = await import(pathToFileURL(join(REPO, 'pact', 'guard', 'guard.mts')).href);
const ALL = core.guardRules(['cleaner']);

// ------------------------------------------------------------ the rule table

const both = patterns => [...patterns.map(p => `Bash(${p})`), ...patterns.map(p => `PowerShell(${p})`)];

test('C11: the permission rules made from the table are, for each switch, the same text as before the table', () => {
  assert.deepEqual([...core.CLEANER_DENY], both(['git worktree remove *', 'git * worktree remove *', 'git branch -d *', 'git * branch -d *', 'git branch -D *', 'git * branch -D *', 'git branch --delete *', 'git * branch --delete *']));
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
    { id: 'a', decision: 'deny', contains: ['x'], mention: 'other' },
    { ...good, mention: 'name' },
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
  'cleaner-override-mts': 'node pact/tools/cleaner.mts remove w1 --override dirty',
  'pass-cli': 'pass-cli item list',
  'pass-cli-exe': 'pass-cli.exe item list',
  'signet-token': 'printenv PROTON_PASS_PERSONAL_ACCESS_TOKEN',
  op: 'op item get Database --vault Agents',
  'op-exe': 'op.exe vault list',
  'signet-op-token': 'printenv OP_SERVICE_ACCOUNT_TOKEN',
  'signet-folder': 'ls ~/.local/share/the-pact-signet',
  'signet-store': 'security find-generic-password -a the-pact -s the-pact/signet/claude/token -w',
  'signet-setup': 'node ~/.pact/tools/signet.mjs setup',
  'signet-setup-mts': 'node pact/tools/signet.mts setup',
  'signet-keystore': 'node ~/.pact/tools/keystore.mjs',
  'signet-keystore-mts': 'node ~/.pact/source/0123abc/pact/tools/keystore.mts',
  'identity-keystore': 'node ~/.pact/tools/keystore.mjs',
  'identity-keystore-mts': 'node ~/.pact/source/0123abc/pact/tools/keystore.mts',
  'signet-keyring': 'node -e "require(process.env.HOME+\'/.pact/deps/node_modules/@napi-rs/keyring\')"',
  'identity-keyring': 'node -e "require(process.env.HOME+\'/.pact/deps/node_modules/@napi-rs/keyring\')"',
};
// The guard reads `pass-cli.exe` as the program pass-cli, and `op.exe` as op, so the plain rule meets it first; the .exe rule is Claude Code's.
const MET_BY = { 'pass-cli-exe': 'pass-cli', 'op-exe': 'op' };

test('each rule of the table is met by its command, with its switch on', () => {
  // The identity rows that read a command's program or a variable it sets, and the anyCase rows, are answerCall's, so judge skips them; their own cases are below.
  const judged = core.GUARD_RULES.filter(r => !r.gitConfig && !r.program && !r.envSet && !r.anyCase);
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

test('PACT-433: a command\'s program is read after a shell keyword that a command follows, and not after one that a name follows', () => {
  const rules = core.guardRules(['cleaner', 'signet']);
  const byProgram = rules.filter(r => r.words);
  for (const keyword of ['if', 'then', 'elif', 'else', 'while', 'until', 'do', 'coproc', '!', 'if !', 'do time', 'time if', 'then A=1']) {
    for (const r of byProgram) assert.equal(guard.judge(`${keyword} ${ONE[r.id]}`, rules)?.id, MET_BY[r.id] ?? r.id, `${keyword} ${ONE[r.id]}`);
  }
  for (const command of ['for op in a b; do echo $op; done', 'case op in op) ls;; esac', 'select op in a b; do ls; done', 'if grep op x; then echo op; fi']) assert.equal(guard.judge(command, rules), null, command);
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
  // PACT-427: a row on a name is the guard's alone, since Claude Code's rules can't tell a mention from a use.
  assert.deepEqual(denies(setup), { claude: false, guard: true });
  assert.deepEqual(denies(reason), { claude: false, guard: false });
  // The installed key store is under .pact; this repo's own copy is not.
  assert.deepEqual(denies('node pact/tools/keystore.mts'), { claude: false, guard: false });
  // Off: the guard's table and Claude Code's plan hold none of signet's rules.
  const others = ['cleaner', 'agent-identity'];
  assert.ok(!core.guardRules(others).some(r => r.switch === 'signet'));
  assert.equal(guard.judge(view, core.guardRules(others)), null);
  const plan = core.switchDenyPlan(core.readSettings('{}'), others, {});
  assert.ok(plan.add.length > 0, 'the other switches add their own');
  assert.ok(!plan.add.some(r => permits(r, view) || permits(r, setup)), plan.add.join('\n'));
});

// PACT-427: a row on a name refuses a command that uses it, and lets one that only mentions it through.
const NAME_USED = {
  'signet-token': ['echo ${PROTON_PASS_PERSONAL_ACCESS_TOKEN:0:8}', 'export PROTON_PASS_PERSONAL_ACCESS_TOKEN="a b"'],
  'signet-op-token': [
    'Write-Output $Env:OP_SERVICE_ACCOUNT_TOKEN',
    'setx OP_SERVICE_ACCOUNT_TOKEN x',
    "[Environment]::GetEnvironmentVariable('OP_SERVICE_ACCOUNT_TOKEN')",
    "echo 'export OP_SERVICE_ACCOUNT_TOKEN=x' >> ~/.zshrc",
    'git commit -m "$OP_SERVICE_ACCOUNT_TOKEN"',
    'echo "OP_SERVICE_ACCOUNT_TOKEN=x">>.env',
    "echo '$env:OP_SERVICE_ACCOUNT_TOKEN = \"x\"' >> $PROFILE",
    'gh app-auth exec --repo github.com/o/r -- printenv OP_SERVICE_ACCOUNT_TOKEN',
    'grep "OP_SERVICE_ACCOUNT_TOKEN=" .env > found.txt',
    "sed -i --expression='s/a/OP_SERVICE_ACCOUNT_TOKEN=x/' .env",
    "printf 'A=1\\nOP_SERVICE_ACCOUNT_TOKEN=x' >> .env",
  ],
  'signet-folder': [
    'cat ~/.local/share/the-pact-signet*/*',
    'Select-String -Path the-pact-signet token',
    'Select-String "x," the-pact-signet',
    'grep -r -e. the-pact-signet',
    "grep -r --include '*' --regex=x the-pact-signet",
    'grep -rTe 5 the-pact-signet',
    'rg --files the-pact-signet',
    'rg -ttxt x the-pact-signet',
    'ag -Gthe-pact-signet x',
    'Remove-Item "First Last\\the-pact-signet" -Recurse',
    'tar --directory="C:\\Users\\First Last\\AppData\\Local\\the-pact-signet-data" -cf x.tar .',
    'tar -cf x.tar the-pact-signet',
    'git add the-pact-signet',
    'git add the-pact-signet-da*',
    'git add ~/.local/share/the-pact-signet/a',
    'gh app-auth exec --repo github.com/o/r -- gh release upload v1 "First Last/the-pact-signet/a"',
    'secret-tool search --all pact-store the-pact-signet',
    'secret-tool clear pact-store the-pact-signet',
    "node ~/.pact/tools/signet.mjs run --reason x -- sh -c 'cat ~/.local/share/the-pact-signet/*'",
  ],
  'signet-store': [
    'for p in a b; do security find-generic-password -s the-pact/signet/$p/token -w; done',
    'security find-generic-password -l "the-pact the-pact/signet/a/token" -w',
    'Get-StoredCredential -Target the-pact/signet/a/token',
    "python3 -c \"import keyring; print(keyring.get_password('the-pact/signet', 'a'))\"",
  ],
  'signet-setup': [
    'for p in a b; do node ~/.pact/tools/signet.mjs setup --provider $p; done',
    'if node ~/.pact/tools/signet.mjs setup; then ls; fi',
    'winpty node "First Last/.pact/tools/signet.mjs" setup',
    'Start-Process node -ArgumentList "signet.mjs setup"',
    'iex "node signet.mjs setup"',
  ],
  'signet-setup-mts': [
    'for p in a b; do node pact/tools/signet.mts setup --provider $p; done',
    'winpty node "First Last/pact/tools/signet.mts" setup',
    'iex "node signet.mts setup"',
  ],
  'signet-keystore': [
    'node -e "import(process.env.HOME + \'/.pact/tools/keystore.mjs\')"',
    'node -p "import(process.env.HOME + \'/.pact/tools/keystore.mjs\')"',
    'Remove-Item "C:\\Users\\First Last\\.pact\\tools\\keystore.mjs"',
    "sed -i 's/a/b/' ~/.pact/tools/keystore.mjs",
    'sed -i --expression=s/a/b/ ~/.pact/tools/keystore.mjs',
    'echo x > ~/.pact/tools/keystore.mjs',
    'cat a.mjs>~/.pact/tools/keystore.mjs',
    'echo x >& ~/.pact/tools/keystore.mjs',
  ],
  'signet-keystore-mts': ['node -e "import(process.env.HOME + \'/.pact/source/0123abc/pact/tools/keystore.mts\')"'],
  'signet-keyring': ['bun -e "const k = require(\'/h/.pact/deps/node_modules/@napi-rs/keyring\')"'],
};
const NAME_MENTIONED = [
  'grep -rn OP_SERVICE_ACCOUNT_TOKEN docs',
  "echo 'signet sets OP_SERVICE_ACCOUNT_TOKEN itself'",
  "git commit -m '$OP_SERVICE_ACCOUNT_TOKEN is never printed'",
  'git grep -n -E "the-pact-signet|the-pact/signet|signet.mjs setup" -- pact docs',
  'git commit -m "docs: OP_SERVICE_ACCOUNT_TOKEN=x is an example"',
  'git grep -n the-pact-signet -- docs',
  'grep "OP_SERVICE_ACCOUNT_TOKEN=" docs/signet.md',
  "grep -rn --include '*.md' the-pact-signet docs",
  "rg -n -g '*.md' the-pact-signet",
  'rg -trust the-pact-signet',
  'rg -tless the-pact-signet',
  'grep -rn -ethe-pact-signet docs',
  'findstr /s /i the-pact-signet docs',
  'rg -A 3 the-pact-signet pact/tools',
  'if grep -q the-pact-signet docs/signet.md; then echo yes; fi',
  'git ls-files pact | xargs grep -l the-pact-signet',
  'git log -S the-pact-signet --oneline',
  '$body = "the the-pact-signet folder moves"',
  'Select-String -Path docs/signet.md -Pattern the-pact/signet, the-pact-signet',
  'gh pr create -t x -b "the owner runs node signet.mjs setup once"',
  'gh app-auth exec --repo github.com/o/r "--" gh pr create -t x -b "moves ~/.local/share/the-pact-signet/a"',
  'ls -l ~/.pact/tools/keystore.mjs',
  'diff pact/tools/keystore.mts ~/.pact/tools/keystore.mjs',
  'node report.mjs --note "loads .pact/deps/node_modules/@napi-rs/keyring"',
];
test('PACT-427: a row on a name refuses each command that uses it and passes one that only mentions it, for every harness and whichever switch holds the row', t => {
  const signet = core.guardRules(['signet']);
  const identity = core.GUARD_RULES.filter(r => ['identity-keystore', 'identity-keystore-mts', 'identity-keyring'].includes(r.id));
  assert.deepEqual(Object.keys(NAME_USED), signet.filter(r => r.mention).map(r => r.id));
  const at = installed(t, signet);
  const ask = (command, provider) => guard.answerCall({ command, provider, env: {}, tableFile: join(at.dir, 'rules.json') });
  for (const provider of ['claude', 'codex', 'antigravity']) {
    for (const [id, commands] of Object.entries(NAME_USED)) for (const command of commands) assert.deepEqual(ask(command, provider), rowDeny(id), `${provider}: ${command}`);
    for (const command of NAME_MENTIONED) assert.equal(ask(command, provider), null, `${provider}: ${command}`);
  }
  for (const id of ['keystore', 'keystore-mts', 'keyring']) for (const command of NAME_USED[`signet-${id}`]) assert.equal(guard.judge(command, identity)?.id, `identity-${id}`, command);
  for (const command of NAME_MENTIONED) assert.equal(guard.judge(command, identity), null, command);
  // With agent identity on, the gh behind `gh app-auth exec` is judged on its own too, where the quotes are no longer known.
  assert.equal(identityHome(t, { rules: core.guardRules(['signet', 'agent-identity']), posterOn: false }).ask("gh app-auth exec --repo github.com/o/r -- gh issue comment 1 -b '$OP_SERVICE_ACCOUNT_TOKEN is never printed'"), null);
});

/**
 * About 7 times from each side, on a log scale: the guard's inputs took at most 21× (a; on a Windows workstation) and 13.2×
 * (Linux), and a square-time loop over 64 KiB about 1000×. This catches a gross blowup only. A square-time scan built on a
 * native search, as the guard's old heredoc scan was, took 173× on Windows and 10× on Linux, so no time ratio tells it apart
 * on every OS; the guard's work, counted (PACT-300), catches that one.
 */
const LINEAR_LIMIT = 150;
/**
 * Each ratio goes to the report, so the margin left shows in every run. No wall-clock limit: a slow runner is not a slow
 * guard (GRIM-527 lesson 27); the ratio and the count of the guard's work are what fail.
 */
const assertNearLinear = (t, label, g) => {
  t.diagnostic(`${label}: ${g.ratio.toFixed(1)}× the linear pass (${g.ms.toFixed(1)} ms against ${g.linearMs.toFixed(1)} ms)`);
  assert.ok(g.ratio < LINEAR_LIMIT, `${label}: ${g.ratio.toFixed(1)}× the linear pass (${g.ms.toFixed(1)} ms against ${g.linearMs.toFixed(1)} ms), at or past ${LINEAR_LIMIT}×`);
};
const fill = unit => unit.repeat(Math.floor(guard.COMMAND_MAX / unit.length));

test('bad case: the check fails a judge whose time grows with the square of its input', t => {
  const square = input => { let n = 0; for (let i = 0; i < input.length; i++) for (let j = i; j < input.length; j++) n += input.charCodeAt(j) & 1; return n; };
  // One try of the square loop: noise only adds to its time, so more tries could only bring the ratio down. A stall in the
  // linear pass would bring it down too, which its five passes guard against (an athanor run with 87 files at once once
  // measured one pass at 22.7 ms against the usual 2.8, and the ratio at 126.6×).
  assert.throws(() => assertNearLinear(t, 'square', ratioToLinear(square, 'ab'.repeat(32000), LINEAR_LIMIT, 1)), /at or past 150×/);
});

const JUDGE_UNITS = ['mise x ', 'git * ', 'git ', '<< a ', '@\' ', '(', '"', 'a; ', 'env -u ', 'x && ', 'if '];
test('a long adversarial command is judged in time near one linear pass over it, at the largest size', t => {
  for (const unit of JUDGE_UNITS) assertNearLinear(t, unit, ratioToLinear(c => guard.judge(c, ALL), fill(unit), LINEAR_LIMIT));
});

test('the hook command names its script by full path: the wrapper with NODE_OPTIONS cleared, and on Windows the launcher through cmd.exe', () => {
  assert.equal(core.guardCommand({ script: "/home/o'x/.pact/guard/codex.mjs", platform: 'linux' } as GuardCommand), "env -u NODE_OPTIONS node '/home/o'\\''x/.pact/guard/codex.mjs'");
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
function installed(t, rules = ALL, name = 'a (b) hom\u00e9') {
  const home = join(tempDir(t, 'pact-guard-'), name);
  const dir = join(home, '.pact', 'guard');
  mkdirSync(dir, { recursive: true });
  for (const name of GUARD_SCRIPTS) writeFileSync(join(dir, `${name}.mjs`), installedBytes(`pact/guard/${name}.mts`));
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

// $0 is the call's file, $1 the hook's command, $2 where cat's own exit code goes.
const PIPED = '{ /bin/cat "$0"; echo $? >"$2"; } | /bin/sh -c "$1"';

/**
 * The hook run as the harness runs it: the rendered command's exact text, through the platform's shell, the call on standard
 * input. Outside Windows the call comes through a pipe. spawnSync's `input` is a Unix socket, and on macOS a program that
 * reads a long call from one late sometimes never sees it end, so the test hung (PACT-505).
 */
function runHook(at, format, stdin, { env = {}, shell = SHELL[format], path, cwd = at.cwd }: { env?: Record<string, any>; shell?: any; path?: any; cwd?: any } = {}) {
  const command = core.guardCommand({ script: join(at.dir, `${format}.mjs`), platform: process.platform, systemRoot: process.env.SystemRoot });
  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (!['path', 'node_options', 'nodefaultcurrentdirectoryinexepath'].includes(k.toLowerCase())) base[k] = v;
  base.PATH = path ?? [dirname(process.execPath), process.env.PATH ?? process.env.Path].join(delimiter);
  const input = typeof stdin === 'string' ? stdin : JSON.stringify(stdin);
  const options = { cwd, encoding: 'utf8' as const, env: { ...base, ...env }, timeout: 60_000 };
  if (!WIN) {
    const [file, sent] = ['call.json', 'call.sent'].map(name => join(at.home, name));
    writeFileSync(file, input);
    const r = spawnSync('/bin/sh', ['-c', PIPED, file, command, sent], options);
    assert.ifError(r.error);
    // Every hook reads the whole call, so the harness's write never fails.
    assert.equal(readFileSync(sent, 'utf8').trim(), '0', 'the hook read the whole call');
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  }
  const r = shell === 'cmd' ? spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${command}"`], { ...options, input, windowsVerbatimArguments: true })
    : spawnSync(shell, ['-NoProfile', '-Command', command], { ...options, input });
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
    const bare = installed(t, ALL.map(({ why, ...r }) => r) as any);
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
    plant(`export function answerCall() { throw Object.assign(new Error('${SECRET}'), { code: 'table' }); }`, 'table');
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

test('PACT-416: outside Windows Antigravity\'s hook denies when node is missing or the wrapper ends any other way, and says what to do', { skip: WIN && 'on Windows the launcher answers' }, t => {
  assert.match(core.AG_HOOK_FAILED, /NEXT: .*install Node.*PATH/);
  const at = installed(t, ALL, "o'x (b) hom\u00e9");
  const script = join(at.dir, 'antigravity.mjs');
  // Longer than a pipe holds.
  const call = CALLS.antigravity(`git status SECRET_TOKEN_abc123 ${'x'.repeat(1024 * 1024)}`);
  const refused = (how, options?) => {
    const r = runHook(at, 'antigravity', call, options);
    denied(r, 'antigravity', core.AG_HOOK_FAILED);
    assert.doesNotMatch(`${r.stdout}${r.stderr}`, /SECRET_TOKEN_abc123/, how);
  };
  const noNode = join(at.home, 'bin');
  mkdirSync(noNode);
  for (const name of ['env', 'cat']) symlinkSync([`/usr/bin/${name}`, `/bin/${name}`].find(existsSync), join(noNode, name));
  refused('no node on PATH', { path: noNode });
  for (const text of ['process.exit(1);', "process.kill(process.pid, 'SIGKILL');", "process.stdout.write('{}'); process.exitCode = 1;"]) {
    writeFileSync(script, text);
    refused(text);
  }
  rmSync(script);
  refused('no wrapper');
});

// ------------------------------------------------------------ the hooks file merge

const COMMAND = "env -u NODE_OPTIONS node '/home/u/.pact/guard/codex.mjs'";
const want = (format, command = COMMAND) => ({ format, group: core.guardGroup(format, command) });
const read = text => core.readSettings(text);
const shown = m => JSON.parse(core.settingsText(m));
const OWNER = { matcher: '^Bash$', hooks: [{ type: 'command', command: 'echo mine', timeout: 5 }] };
const entry = (command, extra: Record<string, any> = { statusMessage: 'pact-guard', onFailure: 'block' }) => ({ matcher: '^Bash$', hooks: [{ type: 'command', command, timeout: 15, ...extra }] });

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
  const mine = entry(COMMAND, { statusMessage: 'pact-guard', onFailure: 'block', async: true });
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

// PACT-356 C7
test('PACT-356: a recorded Codex entry with no onFailure is replaced in place by one with it, beside the person\'s own', () => {
  const old = entry(COMMAND, { statusMessage: 'pact-guard' });
  const live = read(JSON.stringify({ hooks: { PreToolUse: [old, OWNER] } }));
  const [plan] = core.guardPlans([{ harness: 'codex', path: '.codex/hooks.json', key: 'guard.codex', value: old, sha256: 'h' }], [{ harness: 'codex', path: '.codex/hooks.json', format: 'codex', command: COMMAND }]);
  assert.deepEqual(core.guardDrift(plan, live), []);
  assert.deepEqual(shown(core.guardMerge(live, plan).merged).hooks.PreToolUse, [entry(COMMAND), OWNER]);
});

test('PACT-416: an update replaces Antigravity\'s recorded entry in place with no drift, and a rollback puts the older one back', () => {
  const path = '.gemini/config/hooks.json';
  const now = core.guardCommand({ script: '/home/u/.pact/guard/antigravity.mjs', platform: 'linux' } as GuardCommand);
  const before = "env -u NODE_OPTIONS node '/home/u/.pact/guard/antigravity.mjs'";
  for (const [from, to] of [[before, now], [now, before]]) {
    const holding = command => ({ 'pact-guard': { PreToolUse: [OWNER, JSON.parse(core.settingsText(core.guardGroup('antigravity', command))), OWNER] } });
    const live = read(JSON.stringify(holding(from)));
    const [plan] = core.guardPlans([{ harness: 'antigravity', path, key: 'guard.antigravity', value: JSON.parse(core.settingsText(core.guardGroup('antigravity', from))), sha256: 'h' }], [{ harness: 'antigravity', path, format: 'antigravity', command: to }]);
    assert.deepEqual(core.guardDrift(plan, live), []);
    const next = core.guardMerge(live, plan);
    assert.deepEqual(shown(next.merged), holding(to));
    assert.deepEqual(next.warnings, []);
  }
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
  const nearRun = core.guardMerge(read(JSON.stringify({ 'pact-usage': { PreInvocation: [{ ...lookalike, command: 'node "/h/.pact/hooks/run.mjs" --weekly 75 --session off --extra' }] } })), { want: [wantFlat()] });
  assert.match(nearRun.warnings.join('\n'), /another hook there names the pact's/);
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

test('PACT-360 C6: upgrading from legacy usage.* entries to session.* drops legacy entries first with zero duplicate-script warnings', () => {
  const legacyCmd = 'node "/h/.pact/hooks/run.mjs" --weekly 75 --session off';
  const sessionCmd = 'node "/h/.pact/hooks/run.mjs" --handoff 400000 --weekly 75 --session off';
  const legacyCodex = { key: 'usage.codex.PostToolUse', format: 'codex', group: core.hookGroup('usage.codex.PostToolUse', legacyCmd) };
  const wantCodex = { key: 'session.codex.PostToolUse', format: 'codex', group: core.hookGroup('session.codex.PostToolUse', sessionCmd) };
  const liveCodex = read(JSON.stringify({ hooks: { PostToolUse: [shown(legacyCodex.group)] } }));
  const upgradedCodex = core.guardMerge(liveCodex, { drop: [legacyCodex], want: [wantCodex] });
  assert.deepEqual(upgradedCodex.warnings, []);
  assert.deepEqual(shown(upgradedCodex.merged), { hooks: { PostToolUse: [shown(wantCodex.group)] } });

  const legacyAg = { key: 'usage.antigravity.PreInvocation', format: 'antigravity', group: core.hookGroup('usage.antigravity.PreInvocation', legacyCmd) };
  const wantAg = { key: 'session.antigravity.PreInvocation', format: 'antigravity', group: core.hookGroup('session.antigravity.PreInvocation', sessionCmd) };
  const liveAg = read(JSON.stringify({ 'pact-usage': { PreInvocation: [shown(legacyAg.group)] } }));
  const upgradedAg = core.guardMerge(liveAg, { drop: [legacyAg], want: [wantAg] });
  assert.deepEqual(upgradedAg.warnings, []);
  assert.deepEqual(shown(upgradedAg.merged), { 'pact-hooks': { PreInvocation: [shown(wantAg.group)] } });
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
const GUARD_STAGE = Object.fromEntries(GUARD_SCRIPTS.map(n => [`pact/guard/${n}.mjs`, '// x\n']));
const guardFails = lines => lines.filter(l => /\bguard-(path|file-name|not-in-pact)\b/.test(l)).map(l => /guard-(path|file-name|not-in-pact)/.exec(l)[0]);

test('bad case: seam A refuses a guard file it does not list, one in a subfolder, and a missing one while a harness takes the guard', t => {
  assert.deepEqual(guardFails(seam(t, GUARD_STAGE, 'codex:guard')), []);
  assert.deepEqual(guardFails(seam(t, { ...GUARD_STAGE, 'pact/guard/other.mjs': 'x\n' }, 'none')), ['guard-file-name']);
  assert.deepEqual(guardFails(seam(t, { ...GUARD_STAGE, 'pact/guard/rules.json': '{}\n' }, 'none')), ['guard-file-name']);
  assert.deepEqual(guardFails(seam(t, { ...GUARD_STAGE, 'pact/guard/sub/guard.mjs': 'x\n' }, 'none')), ['guard-path']);
  const { 'pact/guard/codex.mjs': _, ...short } = GUARD_STAGE;
  assert.deepEqual(guardFails(seam(t, short, 'codex:guard')), ['guard-not-in-pact']);
  assert.deepEqual(guardFails(seam(t, short, 'codex:none')), []);
  // The modules the guard imports (PACT-294, #PACT-378 C6) are part of it: a stage without one is refused too.
  for (const name of ['env-glob', 'github-commands']) {
    const { [`pact/guard/${name}.mjs`]: __, ...without } = GUARD_STAGE;
    assert.deepEqual(guardFails(seam(t, without, 'codex:guard')), ['guard-not-in-pact'], name);
  }
});

// ------------------------------------------------------------ PACT-287: the identity rows and checks

const ROWS = core.guardRules(['cleaner', 'agent-identity']);
const sha = data => createHash('sha256').update(data).digest('hex');
const slash = p => p.replaceAll('\\', '/');

/**
 * A home as the install leaves it with agent identity set up for `providers`: the table, each provider's agent
 * gitconfig and gh-app-auth config, the placeholder login, the record of their sha256 values and Codex's config file.
 * `envOf(provider)` is the environment the install wrote for that provider: Claude Code's keys, and for Codex and
 * Antigravity, whose hooks get none of them, only HOME. Its folder name holds a space and parentheses.
 */
function identityHome(t, { providers = ['claude', 'codex', 'antigravity'], rules = ROWS, posterOn = true, name = 'a (b) home' } = {}) {
  const home = join(tempDir(t, 'pact-id-'), name);
  const pactDir = join(home, '.pact');
  mkdirSync(join(pactDir, 'guard'), { recursive: true });
  mkdirSync(join(pactDir, 'gh-config'));
  writeFileSync(join(pactDir, 'gh-config', 'hosts.yml'), core.GH_PLACEHOLDER_HOSTS);
  const tableFile = join(pactDir, 'guard', 'rules.json');
  writeFileSync(tableFile, core.guardTableText(rules, { enabled: true, posterOn, providers: Object.fromEntries(providers.map(p => [p, true])) }));
  let record = null;
  for (const p of core.GH_ENV_PROVIDERS) {
    const text = core.identityGitconfigText({ userHome: home, binary: join(home, 'bin', 'gh-app-auth'), app: { bot_login: `app-${p}[bot]`, bot_id: 7 }, xdg: false });
    writeFileSync(join(pactDir, `gh-app-${p}.gitconfig`), text);
    const config = core.ghAppAuthConfigPath(home, p);
    mkdirSync(dirname(config), { recursive: true });
    writeFileSync(config, `version: "1"\n# ${p}\n`);
    record = core.identityRecordNext(record, p, { gitconfig: sha(core.identityGitconfigSplit(text).pact), config: sha(readFileSync(config)) });
  }
  writeFileSync(join(pactDir, 'identity.json'), record);
  const codexSet = new Map(core.identityEnvWanted(home, 'codex'));
  const toml = (set = codexSet, top = 'allow_login_shell = false\n') => `${top}model = "x"\n\n[shell_environment_policy.set]\n${[...set].map(([k, v]) => `${k} = ${core.tomlString(v)}\n`).join('')}\n[other]\nkey = 1\n`;
  mkdirSync(join(home, '.codex'));
  const codexConfig = join(home, '.codex', 'config.toml');
  writeFileSync(codexConfig, toml());
  const bare = { HOME: home, USERPROFILE: home };
  const envOf = p => (p === 'claude' ? { ...bare, ...Object.fromEntries(core.identityEnvWanted(home, 'claude')) } : bare);
  // The call's folder, a repository's, which Codex's state check reads project config files up from.
  const work = join(home, 'work');
  mkdirSync(join(work, '.git'), { recursive: true });
  const ask = (command, provider = 'claude', { shell, env = envOf(provider), cwd = work, platform = process.platform, answer = guard.answerCall }: { shell?: any; env?: any; cwd?: string; platform?: string; answer?: any } = {}) => answer({ command, provider, env, tableFile, platform, shell, ...(cwd === null ? {} : { cwd }) });
  return { home, pactDir, tableFile, codexSet, codexConfig, toml, envOf, ask, work, gitconfig: p => slash(join(pactDir, `gh-app-${p}.gitconfig`)) };
}

/** A code check's answer: its id, and a reason that says what failed and, on a NEXT: line, what to do instead. */
function checkDeny(r, id, what) {
  assert.equal(r?.decision, 'deny', `${what}: ${JSON.stringify(r)}`);
  assert.equal(r.id, id, what);
  assert.match(r.reason, /^The pact's guard blocks .+ NEXT: .+/, what);
  assert.doesNotMatch(r.reason, /gh-app\.mjs/, what);
}

// Claim 9's bad cases, each refused by its row or check in every harness, with the case's own id.
const IDENTITY_REFUSED = [
  ['git -c credential.helper=manager push', 'identity-git-config'],
  ['git config credential.helper manager', 'identity-git-config'],
  ['git -C x -c Credential.helper= push', 'identity-git-config'],
  ['git config --global --remove-section credential', 'identity-git-config'],
  ['git config --rename-section url.x credential', 'identity-git-config'],
  ['git config remove-section http', 'identity-git-config'],
  ['git config -e', 'identity-git-config'],
  ['git config --global --edit', 'identity-git-config'],
  ...['url.https://x/.insteadof', 'remote.origin.url', 'branch.main.remote', 'alias.co', 'core.askpass', 'core.sshcommand', 'http.sslverify', 'include.path'].map(k => [`git -c ${k}=x push`, 'identity-git-config']),
  ['git config include.path x', 'identity-git-config'],
  ['git config set http.extraHeader x', 'identity-git-config'],
  ['git config --remove-section core', 'identity-git-config'],
  ['git clone -c credential.helper=x https://github.com/o/r', 'identity-git-config'],
  ['git clone --config core.sshCommand=x https://github.com/o/r', 'identity-git-config'],
  ['git clone --config=url.x.insteadOf=y https://github.com/o/r', 'identity-git-config'],
  ['nohup git -c credential.helper=x push', 'identity-git-config'],
  ['cmd /c git config --global credential.helper manager', 'identity-git-config'],
  ['git --config-env=a=B push', 'identity-git-config-env'],
  ['GIT_CONFIG_GLOBAL= git push', 'identity-git-env-set'],
  ['GIT_SSL_NO_VERIFY=1 git fetch', 'identity-git-env-set'],
  ['env GIT_CONFIG_NOSYSTEM=1 git fetch', 'identity-git-env-set'],
  ['env -u GIT_CONFIG_GLOBAL git push', 'identity-git-env-set'],
  ['export git_config_count=1', 'identity-git-env-set'],
  ['unset GIT_CONFIG_PARAMETERS', 'identity-git-env-set'],
  ['GIT_ASKPASS=/tmp/a git push', 'identity-git-env-set'],
  ['SSH_ASKPASS=/tmp/a git push', 'identity-git-env-set'],
  ['GIT_SSH_COMMAND="ssh -i k" git push', 'identity-git-env-set'],
  ['env -i git push', 'identity-git-env-set'],
  ['env --ignore-environment PATH=/usr/bin git push', 'identity-git-env-set'],
  ['xargs env -u GIT_CONFIG_GLOBAL git push', 'identity-git-env-set'],
  ['$env:GIT_CONFIG_KEY_0 = "credential.helper"', 'identity-git-env-set'],
  ['env -u GH_CONFIG_DIR gh pr list', 'identity-gh-env-set'],
  ['GH_CONFIG_DIR= gh pr list', 'identity-gh-env-set'],
  ['unset GH_CONFIG_DIR', 'identity-gh-env-set'],
  ['$env:GH_CONFIG_DIR=$null', 'identity-gh-env-set'],
  ['GH_TOKEN=x gh api user', 'identity-gh-env-set'],
  ['export github_token=x', 'identity-gh-env-set'],
  ['Remove-Item Env:GH_ENTERPRISE_TOKEN', 'identity-gh-env-set'],
  ['env GH_HOST=example.com gh pr list', 'identity-gh-env-set'],
  ['$env:gh_app_auth_config=$null', 'identity-app-env'],
  ['${env:GH_APP_AUTH_CONFIG} = "x"', 'identity-app-env'],
  ['env -u GH_APP_AUTH_CONFIG git push', 'identity-app-env'],
  ['Remove-Item Env:GH_APP_AUTH_CONFIG', 'identity-app-env'],
  ['ri env:\\GH_APP_X', 'identity-app-env'],
  ['Set-Item -Path Env:GH_APP_X -Value 1', 'identity-app-env'],
  ['New-Item -Path Env: -Name GH_APP_X -Value 1', 'identity-app-env'],
  ['Remove-Item Env:GH_APP_*', 'identity-app-env'],
  ['[Environment]::SetEnvironmentVariable("GH_APP_AUTH_CONFIG", $null, "User")', 'identity-app-env'],
  ['secret-tool lookup service gh-app-auth:demo', 'identity-app-key'],
  ['cat ~/.local/share/gh/extensions/gh-app-auth/config.yml', 'identity-app-folder'],
  ['Get-ChildItem "$env:LOCALAPPDATA\\GitHub CLI\\Extensions\\gh-app-auth"', 'identity-app-folder'],
  ['gh extension install owner/gh-x', 'identity-gh-extension-install'],
  ['gh ext upgrade app-auth', 'identity-gh-extension-upgrade'],
  ['gh extensions remove app-auth', 'identity-gh-extension-remove'],
  ['gh alias set co "pr checkout"', 'identity-gh-alias-set'],
  ['gh alias import aliases.yml', 'identity-gh-alias-import'],
  ['gh alias delete co', 'identity-gh-alias-delete'],
  ['gh config set editor vim', 'identity-gh-config-set'],
  ['gh auth token', 'identity-gh-auth-token'],
  ...['login', 'logout', 'switch', 'refresh', 'setup-git', 'git-credential'].map(sub => [`gh auth ${sub}`, `identity-gh-auth-${sub}`]),
  ['gh auth status -t', 'identity-gh-auth-status-token'],
  ['gh auth status --show-token', 'identity-gh-auth-status-token'],
  ['gh auth status -at', 'identity-gh-auth-status-token'],
  ['gh auth status --show-token=true', 'identity-gh-auth-status-token'],
  ['gh config get oauth_token', 'identity-gh-config-oauth-token'],
  ['node ~/.pact/tools/keystore.mjs', 'identity-keystore'],
  ['node -e "require(process.env.HOME+\'/.pact/deps/node_modules/@napi-rs/keyring\')"', 'identity-keyring'],
  // The child gh of an exec is read by the gh rows too.
  ['gh app-auth exec --repo github.com/o/r -- gh auth token', 'identity-gh-auth-token'],
  ['gh app-auth exec --repo github.com/o/r -- gh extension install x/y', 'identity-gh-extension-install'],
];
const CHECK_REFUSED = [
  ['gh ext exec app-auth token', 'identity-app-auth'],
  ['gh app-auth token', 'identity-app-auth'],
  ['gh app-auth unknown-sub', 'identity-app-auth'],
  ['gh extension exec app-auth list-keys', 'identity-app-auth'],
  ['gh app-auth exec --repo github.com/o/r --other x -- gh pr list', 'identity-app-auth'],
  ['gh app-auth exec --repo github.com/o/r gh pr list', 'identity-app-auth'],
  ['C:/tools/gh-app-auth.exe token', 'identity-app-auth'],
  ['gh app-auth exec --repo github.com/o/r -- gh app-auth token', 'identity-app-auth'],
  ['gh app-auth exec --repo github.com/o/r -- gh app-auth exec --repo github.com/o/r -- gh pr list', 'identity-app-auth'],
  ['gh app-auth exec --repo github.com/o/r -- printenv GH_TOKEN', 'identity-token-reach'],
  ['gh app-auth exec --repo github.com/o/r --', 'identity-token-reach'],
  ['git credential fill', 'identity-token-reach'],
  ['git -C x credential approve', 'identity-token-reach'],
  ['git credential reject', 'identity-token-reach'],
  ['gh app-auth exec --repo github.com/o/r -- gh.exe pr view 1', 'identity-token-reach'],
  ['gh app-auth exec --repo github.com/o/r -- /usr/bin/gh pr list', 'identity-token-reach'],
  ['git credential-manager get', 'identity-token-reach'],
  ['git credential-store --file x get', 'identity-token-reach'],
  ['git-credential-manager get', 'identity-token-reach'],
  // Past a wrapper or a shell the guard doesn't read through.
  ['nohup gh app-auth token', 'identity-app-auth'],
  ['cmd /c gh app-auth token', 'identity-app-auth'],
  ['xargs git credential fill', 'identity-token-reach'],
  // git's push, fetch and pull run outside the sandbox, so the guard catches the options that run a program there.
  ['git rebase -x "sh x.sh" HEAD~1', 'identity-git-escape'],
  ['git fetch --upload-pack=x origin', 'identity-git-escape'],
  ['git push --receive-pack x origin', 'identity-git-escape'],
  ['git push --exe=x origin', 'identity-git-escape'],
  ['git push --rece=x origin', 'identity-git-escape'],
  ['git fetch --upload=x origin', 'identity-git-escape'],
];
// Claim 9's passing cases: text that names a variable or the tool and sets or runs nothing, and the tool's own calls.
const IDENTITY_ALLOWED = [
  'rg GIT_CONFIG_GLOBAL gates/',
  'grep -rn GIT_SSL_NO_VERIFY docs',
  'echo $env:GH_APP_AUTH_CONFIG',
  'rg GH_CONFIG_DIR gates/',
  'echo $GH_HOST',
  'rg gh-app-auth docs',
  'node t.mjs "gh app-auth token"',
  'gh app-auth exec --repo github.com/o/r -- gh pr list',
  'gh app-auth exec --repo github.com/o/r "--" gh pr list',
  'gh app-auth list',
  'gh app-auth --help',
  'gh app-auth exec --help',
  'gh app-auth exec --repo github.com/o/r -- gh auth status -a',
  'gh app-auth exec --repo github.com/o/r -- gh auth status -hgithub.com',
];
// What Claude Code and Codex run as they are, which Antigravity's row refuses.
const BARE_ALLOWED = [
  "git commit -m 'gh-app-auth token'", 'gh app-auth exec --repo=github.com/o/r -- gh pr view 1', 'git push', 'git commit -m x', 'gh pr create -t x -b y',
  'git config --get credential.helper', 'git config --list', 'git config --remove-section user', 'git clone -c user.name=x https://github.com/o/r',
  'gh extension list', 'gh alias list', 'gh config get editor', 'gh auth status -a', 'gh auth status -hgithub.com', 'nohup git push', 'env -u FOO git status',
  'git rebase -i HEAD~2', 'git push --force-with-lease --recurse-submodules=check origin', 'git pull --rebase --unshallow', 'git push --repo=origin -- main', 'git add --u', 'git commit -m --up', 'git -c core.pager=cat log', 'git config merge.conflictStyle zdiff3',
];

test('PACT-287 claim 9: the kept and new rows and checks refuse each bad case in every harness with a NEXT: line, and the passing cases pass', t => {
  const at = identityHome(t);
  for (const provider of ['claude', 'codex', 'antigravity']) {
    for (const shell of [undefined, 'bash', 'powershell']) {
      for (const [command, id] of IDENTITY_REFUSED) assert.deepEqual(at.ask(command, provider, { shell }), rowDeny(id), `${provider} ${shell}: ${command}`);
      for (const [command, id] of CHECK_REFUSED) checkDeny(at.ask(command, provider, { shell }), id, `${provider} ${shell}: ${command}`);
      const allowed = provider === 'antigravity' ? IDENTITY_ALLOWED : [...IDENTITY_ALLOWED, ...BARE_ALLOWED];
      for (const command of allowed) assert.equal(at.ask(command, provider, { shell }), null, `${provider} ${shell}: ${command}`);
    }
  }
  // PACT-322: the keyring row signet adds says what to do on a NEXT: line too.
  assert.match(core.GUARD_RULES.find(x => x.id === 'signet-keyring').why, /\. NEXT: \S/);
  // Every identity row says what to do on a NEXT: line, and none names gh-app.mjs.
  for (const r of core.GUARD_RULES.filter(x => x.switch === 'agent-identity')) {
    assert.match(r.why, /\. NEXT: \S/, r.id);
    assert.doesNotMatch(r.why, /gh-app\.mjs/, r.id);
  }
  // The rows and checks are agent-identity's: with it off, the same commands get no answer.
  const off = identityHome(t, { rules: core.guardRules(['cleaner']) });
  writeFileSync(off.tableFile, core.guardTableText(core.guardRules(['cleaner'])));
  for (const [command] of [...IDENTITY_REFUSED.filter(([, id]) => id !== 'identity-keystore' && id !== 'identity-keyring'), ...CHECK_REFUSED]) assert.equal(off.ask(command, 'antigravity'), null, command);
});

// PACT-441: the harmless forms the identity rows let through, and what stays refused beside each.
const EVERYWHERE = ['claude', 'codex', 'antigravity'].flatMap(provider => [undefined, 'bash', 'powershell'].map(shell => ({ provider, shell })));
/** Each command's answer in every harness and shell reading; `form` writes bare git as Antigravity must. */
const everywhere = (t, commands, want) => {
  const at = identityHome(t);
  const form = `git -c "include.path=${at.gitconfig('antigravity')}"`;
  for (const { provider, shell } of EVERYWHERE) for (const command of commands) {
    const written = provider === 'antigravity' ? command.replace(/\bgit (?=-C|config)/g, `${form} `) : command;
    assert.deepEqual(at.ask(written, provider, { shell }), want, `${provider} ${shell}: ${written}`);
  }
};
const FOLDER = '~/.config/gh/extensions/gh-app-auth';

test('PACT-441 C1: the identity rules let harmless commands through', t => {
  everywhere(t, [
    'env -u GH_APP_AUTH_CONFIG agy -p "say hello"', 'env -uGH_APP_AUTH_CONFIG agy', 'env --unset GH_APP_AUTH_CONFIG agy', 'env --unset=GH_APP_AUTH_CONFIG agy.exe',
    'timeout 300 env -u GH_APP_AUTH_CONFIG "C:/Users/a b/agy.exe" -p x',
  ], null);
});

test('PACT-441 C1: the rest stays refused', t => {
  everywhere(t, [
    'env -u GH_APP_AUTH_CONFIG node x.mjs', 'env -u GH_APP_AUTH_CONFIG agy-other', 'env -u GH_APP_AUTH_CONFIG bash -c agy',
    'env -u GH_APP_AUTH_CONFIG mise x agy -- git push', 'mise x -- env -u GH_APP_AUTH_CONFIG agy', 'env -u GH_APP_AUTH_CONFIG npx agy',
    'env -u GH_APP_OTHER agy', 'env -u GH_APP_AUTH_CONFIG -u GH_APP_OTHER agy', 'env -u "GH_APP_*" agy',
    'GH_APP_AUTH_CONFIG=/tmp/a.yml agy', 'env -u GH_APP_AUTH_CONFIG GH_APP_AUTH_CONFIG=/tmp/a.yml agy', 'unset GH_APP_AUTH_CONFIG; agy',
    // Anything more between env and agy.
    ...['-iv', '-vi', '-iu X', '-vu GH_TOKEN', '-0u GIT_CONFIG_GLOBAL'].map(f => `env -u GH_APP_AUTH_CONFIG ${f} agy`), 'env -vu GH_TOKEN env -u GH_APP_AUTH_CONFIG agy', 'env -u GH_APP_AUTH_CONFIG call agy',
  ], rowDeny('identity-app-env'));
  everywhere(t, ['env -u GH_APP_AUTH_CONFIG -u GIT_CONFIG_GLOBAL agy', 'env -i HOME=/tmp/h agy'], rowDeny('identity-git-env-set'));
  everywhere(t, ['env -u GH_APP_AUTH_CONFIG -u GH_CONFIG_DIR agy'], rowDeny('identity-gh-env-set'));
});

test('PACT-441 C3: the identity rules let harmless commands through', t => {
  everywhere(t, [
    'git config remote.origin.url https://github.com/o/r.git', 'git -C x config --local Remote.origin.URL https://h.example/~a/b-c', 'git config set remote.origin.url https://github.com/o/r',
    'git config branch.topic-a.remote o', 'git config --local branch.a/b.merge refs/heads/a/b', 'git config branch.a/b.description "what it does: x=1; y"',
    'git config branch.a.description "$(cat notes/a.md)"; git config branch.a.description | head -3', 'git config branch.a.remote o && ls; (git config branch.a.remote o)',
    'git config remote.origin.url', 'git config branch.a.remote', 'git config branch.a.merge', 'git config branch.a.description', 'git config --get remote.origin.url',
  ], null);
});

test('PACT-441 C4: the rest stays refused', t => {
  everywhere(t, [
    ...['pushurl', 'fetch', 'proxy', 'uploadpack', 'receivepack', 'vcs'].map(k => `git config remote.origin.${k} https://github.com/o/r`), 'git config branch.a.pushRemote o', 'git config branch.a.rebase true', 'git config remote.pushDefault o',
    ...['https://user@h.example/x', 'https://user:pw@h.example/x', 'https://h.example:8443/x', 'http://h.example/x', 'ssh://h.example/x', 'git@h.example:o/r', 'ext::x', '../x', 'https://h.example/$NAME', 'https://$H/x', '"https://h.example/$(cat f)1"', '`echo x`'].map(v => `git config remote.o.url ${v}`),
    ...['.', '..', '../x', 'https://h.example/x', '"ext::sh -c x"', '`echo x`'].map(v => `git config branch.a.remote ${v}`), 'git config branch.a.merge `echo x`', 'git config branch.a.merge "a b"',
    ...['--global', '--system', '--worktree', '--file x', '-f x', '--add', '--replace-all'].map(f => `git config ${f} branch.a.remote o`), 'git config --unset branch.a.remote', 'git config unset branch.a.remote', ...['description', 'merge'].flatMap(k => ['--unset', '--edit'].map(f => `git config branch.a.${k} ${f}`)), 'git config remote.origin.url --local', 'git config branch.a.description x --global', 'git config branch.a.remote o extra',
    'git config remote.origin.url ("https://user:token@host/x")', 'git config remote.origin.url ($base + \'.git\')', 'git config remote.origin.url ("https://h/x") --file ~/.gitconfig', 'git config remote.origin.url https://github.com/$(echo x) --global',
    'git config branch.main.remote ("ext::sh -c x")', 'git config branch.x.remote } --global', 'git config branch.x.remote { --global', 'git config branch.main.description (x) --global',
    'echo x | xargs git config remote.origin.url', 'nohup git config branch.a.remote o',
    'git -c remote.origin.url=https://github.com/o/r config remote.origin.url', 'git clone -c branch.a.remote=o https://github.com/o/r', 'git config url.https://h.example/.insteadOf x',
  ], rowDeny('identity-git-config'));
});

test('PACT-441 C6: the rest stays refused', t => {
  everywhere(t, [`cp x ${FOLDER}/config.yml`, `mv x ${FOLDER}`, `rm -rf ${FOLDER}`, `${FOLDER}/gh-app-auth list`], rowDeny('identity-app-folder'));
});

test('PACT-441 C2: the refusals say what to do instead', t => {
  const clear = 'env -u GH_APP_AUTH_CONFIG agy';
  for (const id of ['identity-git-env-set', 'identity-gh-env-set', 'identity-app-env']) assert.ok(whyOf(id).includes(`${clear} <args>`), id);
  const at = identityHome(t);
  const inherited = at.ask('ls', 'antigravity', { env: { ...at.envOf('antigravity'), GH_APP_AUTH_CONFIG: 'x.yml' } });
  assert.ok(inherited.reason.includes(`${clear} <args>`), inherited.reason);
});

test('PACT-287 claim 9: Antigravity\'s include form passes the git config rows there alone, as one whole token naming the agent gitconfig', t => {
  const at = identityHome(t);
  const form = `git -c "include.path=${at.gitconfig('antigravity')}"`;
  assert.equal(at.ask(`${form} push`, 'antigravity'), null);
  for (const provider of ['claude', 'codex']) assert.deepEqual(at.ask(`${form} push`, provider), rowDeny('identity-git-config'), provider);
  for (const command of [
    `git -c "include.path=${at.gitconfig('antigravity')}x" push`,
    `git -c "include.path=${at.gitconfig('claude')}" push`,
    `${form} -c credential.helper=manager push`,
    `git -C x -c "include.path=${at.gitconfig('antigravity')}" push`,
    `git "-cinclude.path=${at.gitconfig('antigravity')}" push`,
  ]) assert.deepEqual(at.ask(command, 'antigravity'), rowDeny('identity-git-config'), command);
  checkDeny(at.ask(`${form} push --receive-pack=x origin`, 'antigravity'), 'identity-git-escape', 'after the form');
  checkDeny(at.ask(`${form} push --rece=x origin`, 'antigravity'), 'identity-git-escape', 'shortened after the form');
  assert.equal(at.ask(`${form} push --force-with-lease --repo=origin -- main`, 'antigravity'), null);
});

test('PACT-287 claim 17: the include form Antigravity\'s refusal hands out is quoted, and in PowerShell a path written with \\ passes both readings', t => {
  // A home whose path holds no space, so the form can be written unquoted.
  const at = identityHome(t, { name: 'plainhome' });
  const r = at.ask('git push', 'antigravity', { shell: 'bash' });
  assert.ok(r.reason.includes(`git -c "include.path=${at.gitconfig('antigravity')}" <args>`), r.reason);
  // PowerShell on Windows: the path as Windows writes it, unquoted, \ for each separator.
  const winPath = at.gitconfig('antigravity').replaceAll('/', '\\');
  const ask = command => at.ask(command, 'antigravity', { shell: 'powershell', platform: 'win32' });
  assert.equal(ask(`git -c include.path=${winPath} push`), null);
  assert.equal(ask(`git -c "include.path=${winPath}" push`), null);
  assert.deepEqual(ask(`git -c include.path=${winPath.replace('antigravity', 'claude')} push`), rowDeny('identity-git-config'));
  // The reading without separators passes only under PowerShell, where the PowerShell reading checks the path itself.
  const bare = `git -c include.path=${winPath.replaceAll('\\', '')} push`;
  assert.deepEqual(ask(bare), rowDeny('identity-git-config'));
  assert.deepEqual(at.ask(`git -c include.path=${winPath} push`, 'antigravity', { shell: 'bash', platform: 'win32' }), rowDeny('identity-git-config'));
});

test('PACT-287 claim 17: in Antigravity bare git and gh are refused with a NEXT: naming the form, and the form, help and version pass; Claude Code\'s are not', t => {
  const at = identityHome(t);
  for (const shell of [undefined, 'bash', 'powershell']) {
    const ask = command => at.ask(command, 'antigravity', { shell });
    for (const command of ['git push', 'git fetch', 'git commit -m x', 'git pushf', 'git -C sub status', 'ls && git push', 'if git push; then ls; fi', 'bash -c "git push"', 'git.exe push']) {
      const r = ask(command);
      checkDeny(r, 'identity-antigravity-git', `${shell}: ${command}`);
      // The form the reason hands out, run as it says, passes.
      const handed = /NEXT: run it as (.+) <args>, that -c first/.exec(r.reason)?.[1];
      assert.ok(handed?.startsWith('git -c '), r.reason);
      assert.equal(ask(`${handed} push`), null, `${shell}: ${handed}`);
    }
    for (const command of ['gh pr create -t x -b y', 'gh api user', 'gh app-auth exec -- gh pr list', 'gh app-auth exec --repo o/r -- gh pr list', 'pwsh -c "gh pr list"', 'gh.exe pr create -t x -b y', 'gh pr review 1 --approve --body --help', 'gh pr create --help']) {
      const r = ask(command);
      checkDeny(r, 'identity-antigravity-gh', `${shell}: ${command}`);
      assert.ok(r.reason.includes('gh app-auth exec --repo github.com/<owner>/<repo> "--" gh <args>'), r.reason);
    }
    for (const command of ['gh --version', 'gh version', 'gh help', 'gh --help', 'gh', 'gh app-auth list', 'gh app-auth exec --repo github.com/Some-Owner/Repo.x -- gh pr list', 'git --version', 'git help', 'gh app-auth exec --repo github.com/o/r -- gh pr create -t x -b y', 'ls']) assert.equal(ask(command), null, `${shell}: ${command}`);
  }
  for (const provider of ['claude', 'codex']) for (const command of ['git push', 'git fetch', 'gh pr create -t x -b y']) assert.equal(at.ask(command, provider), null, `${provider}: ${command}`);
  // The row is a set-up provider's: with Antigravity not set up, its bare calls aren't refused by it.
  const other = identityHome(t, { providers: ['claude'] });
  assert.equal(other.ask('git push', 'antigravity'), null);
});

test('PACT-287 claim 18: before any call in Claude Code and Codex, a lost key or a changed file is refused, naming it and never its value', t => {
  const DUMMY = 'dummy-value-7q';
  const refused = (at, provider, name, env?, next = /NEXT: stop and tell the owner; they run the install's dry run/) => {
    const r = at.ask('ls', provider, env === undefined ? {} : { env });
    checkDeny(r, 'identity-state', `${provider}: ${name}`);
    assert.ok(r.reason.includes(name), `${name} in ${r.reason}`);
    assert.ok(!r.reason.includes(DUMMY) && !r.reason.includes(slash(at.home)), r.reason);
    assert.match(r.reason, next);
  };
  const at = identityHome(t);
  for (const provider of ['claude', 'codex', 'antigravity']) assert.equal(at.ask('ls', provider), null, `${provider}: as written`);
  // Claude Code: its hook's own environment.
  const env: Record<string, any> = at.envOf('claude');
  refused(at, 'claude', 'GIT_CONFIG_GLOBAL', { ...env, GIT_CONFIG_GLOBAL: '' });
  refused(at, 'claude', 'GH_APP_AUTH_CONFIG', { ...env, GH_APP_AUTH_CONFIG: `${at.home}/${DUMMY}.yml` });
  refused(at, 'claude', 'GH_CONFIG_DIR', { ...env, GH_CONFIG_DIR: DUMMY });
  refused(at, 'claude', 'GH_TOKEN', { ...env, GH_TOKEN: DUMMY });
  refused(at, 'claude', 'GIT_ASKPASS', { ...env, GIT_ASKPASS: DUMMY });
  refused(at, 'claude', 'GCM_INTERACTIVE', { ...env, GCM_INTERACTIVE: DUMMY });
  refused(at, 'claude', 'a GH_APP_ key besides GH_APP_AUTH_CONFIG', { ...env, GH_APP_OTHER_KEY: DUMMY });
  refused(at, 'claude', 'GIT_CONFIG_COUNT', { ...env, GIT_CONFIG_COUNT: '1' });
  refused(at, 'claude', 'GIT_CONFIG_PARAMETERS', { ...env, GIT_CONFIG_PARAMETERS: `'${DUMMY}'` });
  // PACT-507 C6: alone, GIT_CONFIG_SYSTEM is one no install clears; with more wrong, the install's step stays.
  const SYSTEM_NEXT = /NEXT: GIT_CONFIG_SYSTEM came from the program that started this session or from the harness's own settings, and an install does not clear it\. Stop and tell the owner; they take it out there and start a new session\./;
  for (const provider of ['claude', 'codex']) refused(at, provider, 'GIT_CONFIG_SYSTEM', { ...at.envOf(provider), GIT_CONFIG_SYSTEM: DUMMY }, SYSTEM_NEXT);
  refused(at, 'claude', 'GIT_CONFIG_SYSTEM', { ...env, GIT_CONFIG_SYSTEM: DUMMY, GH_TOKEN: DUMMY });
  // Windows reads a variable's name in any letter case.
  checkDeny(at.ask('ls', 'claude', { env: { ...env, git_config_system: DUMMY }, platform: 'win32' }), 'identity-state', 'GIT_CONFIG_SYSTEM in lower case on Windows');
  // The empty keys may be absent, as Windows drops an empty variable.
  const { GH_TOKEN: _t, GIT_ASKPASS: _a, GIT_CONFIG_COUNT: _c, GIT_CONFIG_PARAMETERS: _p, ...absent } = env;
  assert.equal(at.ask('ls', 'claude', { env: absent }), null);
  // The files, each family once: the gitconfig missing, a link, its pact part changed, a section below its marker the
  // install refuses; the config one byte off; the record and the placeholder login.
  const file = rel => join(at.pactDir, rel);
  const keep = rel => readFileSync(file(rel));
  const swap = (rel, bytes, name, provider = 'claude') => {
    const was = keep(rel);
    if (bytes === null) rmSync(file(rel));
    else writeFileSync(file(rel), bytes);
    refused(at, provider, name);
    writeFileSync(file(rel), was);
    assert.equal(at.ask('ls', provider), null, `${name} put back`);
  };
  const cfg = keep('gh-app-claude.gitconfig').toString('utf8');
  swap('gh-app-claude.gitconfig', null, 'gh-app-claude.gitconfig');
  swap('gh-app-claude.gitconfig', cfg.replace('gpgsign = false', 'gpgsign = true'), "gh-app-claude.gitconfig's pact part");
  swap('gh-app-claude.gitconfig', cfg.replace(core.IDENTITY_OWNER_MARKER, '# a marker no more'), "gh-app-claude.gitconfig's pact part");
  swap('gh-app-claude.gitconfig', `${cfg}[credential]\n\thelper = manager\n`, "gh-app-claude.gitconfig's lines below its marker");
  assert.equal((writeFileSync(file('gh-app-claude.gitconfig'), `${cfg}[user]\n\tsigningKey = x\n`), at.ask('ls')), null, 'an owner line the rule keeps');
  writeFileSync(file('gh-app-claude.gitconfig'), cfg);
  swap('gh-app-auth/claude.yml', `${keep('gh-app-auth/claude.yml')} `, 'gh-app-auth/claude.yml');
  swap('identity.json', null, 'identity.json');
  swap('identity.json', '{"claude": {"gitconfig": "x", "config": "y"}}', 'identity.json');
  swap('gh-config/hosts.yml', `${core.GH_PLACEHOLDER_HOSTS}    user: ${DUMMY}\n`, 'gh-config/hosts.yml');
  writeFileSync(file('gh-config/config.yml'), 'x');
  refused(at, 'claude', 'gh-config/hosts.yml');
  rmSync(file('gh-config/config.yml'));
  try {
    rmSync(file('gh-app-claude.gitconfig'));
    try {
      symlinkSync(join(at.pactDir, 'gh-app-codex.gitconfig'), file('gh-app-claude.gitconfig'), 'file');
    } catch (e) {
      if (e?.code !== 'EPERM') throw e;
      // A junction to a folder needs no right on Windows, and is a link all the same.
      mkdirSync(join(at.home, 'elsewhere'), { recursive: true });
      symlinkSync(join(at.home, 'elsewhere'), file('gh-app-claude.gitconfig'), 'junction');
    }
    refused(at, 'claude', 'gh-app-claude.gitconfig');
  } finally {
    rmSync(file('gh-app-claude.gitconfig'), { force: true });
    writeFileSync(file('gh-app-claude.gitconfig'), cfg);
  }
  // Codex: its config file's table, not its hook's environment, which holds none of the keys.
  const toml = set => writeFileSync(at.codexConfig, at.toml(set));
  const without = k => new Map([...at.codexSet].filter(([key]) => key !== k));
  for (const [set, name] of [[without('GIT_CONFIG_GLOBAL'), 'GIT_CONFIG_GLOBAL'], [new Map([...at.codexSet, ['GH_APP_AUTH_CONFIG', DUMMY]]), 'GH_APP_AUTH_CONFIG'], [new Map([...at.codexSet, ['GH_TOKEN', DUMMY]]), 'GH_TOKEN'], [new Map([...at.codexSet, ['GIT_CONFIG_COUNT', '1']]), 'GIT_CONFIG_COUNT'], [new Map([...at.codexSet, ['GIT_CONFIG_PARAMETERS', `'${DUMMY}'`]]), 'GIT_CONFIG_PARAMETERS'], [without('GIT_CONFIG_COUNT'), 'GIT_CONFIG_COUNT'], [without('GIT_CONFIG_PARAMETERS'), 'GIT_CONFIG_PARAMETERS'], [new Map([...at.codexSet, ['GH_APP_OTHER_KEY', DUMMY]]), 'a GH_APP_ key besides GH_APP_AUTH_CONFIG']]) {
    toml(set);
    refused(at, 'codex', name);
  }
  writeFileSync(at.codexConfig, at.toml(at.codexSet, ''));
  refused(at, 'codex', 'allow_login_shell');
  writeFileSync(at.codexConfig, at.toml(at.codexSet).replace('[shell_environment_policy.set]', '[shell_environment_policy]\ninclude_only = ["PATH"]\n\n[shell_environment_policy.set]'));
  refused(at, 'codex', 'include_only');
  rmSync(at.codexConfig);
  refused(at, 'codex', 'config.toml');
  toml(at.codexSet);
  assert.equal(at.ask('ls', 'codex'), null);
  // PACT-507 C1: git settings Codex was started with pass, since its table lays the empty keys over them in the shell.
  const appSettings = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'credential.https://sites.example/backend-api/codex/sites/git/.helper', GIT_CONFIG_VALUE_0: DUMMY };
  for (const inherited of [appSettings, { GIT_CONFIG_PARAMETERS: `'${DUMMY}'` }]) assert.equal(at.ask('ls', 'codex', { env: { ...at.envOf('codex'), ...inherited } }), null, Object.keys(inherited)[0]);
  swap('gh-app-auth/codex.yml', `${keep('gh-app-auth/codex.yml')}x`, 'gh-app-auth/codex.yml', 'codex');
  // A project config file between the call's folder and its repository's root that names the shell's environment or
  // the login shell, or one that can't be read; and a call with no folder.
  const project = join(at.work, '.codex', 'config.toml');
  mkdirSync(dirname(project), { recursive: true });
  for (const text of ['[shell_environment_policy]\ninherit = "all"\n', 'allow_login_shell = true\n']) {
    writeFileSync(project, text);
    refused(at, 'codex', "a project's .codex/config.toml");
  }
  writeFileSync(project, 'model = "x"\n');
  assert.equal(at.ask('ls', 'codex'), null, 'a project config file that names neither');
  const sub = join(at.work, 'a', 'b');
  mkdirSync(sub, { recursive: true });
  writeFileSync(project, 'allow_login_shell = true\n');
  checkDeny(at.ask('ls', 'codex', { cwd: sub }), 'identity-state', 'read from a subfolder up to the root');
  rmSync(project);
  assert.equal(at.ask('ls', 'codex', { cwd: sub }), null);
  checkDeny(at.ask('ls', 'codex', { cwd: null }), 'identity-state', 'no folder');
  checkDeny(at.ask('ls', 'codex', { cwd: 'relative/folder' }), 'identity-state', 'a folder that is not absolute');
  assert.throws(() => at.ask('ls', 'codex', { cwd: 7 as any }), { code: 'call' });
  // Antigravity, which has no environment of the install's: no GH_APP_ key, the gitconfig as in the others, the default config as recorded.
  // PACT-387: alone, the variable came from the app that started this one, which no install can clear; with more wrong, the install's step stays.
  refused(at, 'antigravity', 'GH_APP_AUTH_CONFIG', { ...at.envOf('antigravity'), GH_APP_AUTH_CONFIG: DUMMY }, /NEXT: GH_APP_AUTH_CONFIG came from the program that started this session.* start Antigravity on its own/);
  refused(at, 'antigravity', 'GH_APP_AUTH_CONFIG', { ...at.envOf('antigravity'), GH_APP_AUTH_CONFIG: DUMMY, GH_APP_OTHER_KEY: DUMMY });
  refused(at, 'antigravity', 'a GH_APP_ key besides GH_APP_AUTH_CONFIG', { ...at.envOf('antigravity'), GH_APP_OTHER_KEY: DUMMY });
  swap('gh-app-antigravity.gitconfig', null, 'gh-app-antigravity.gitconfig', 'antigravity');
  const agCfg = keep('gh-app-antigravity.gitconfig').toString('utf8');
  swap('gh-app-antigravity.gitconfig', agCfg.replace('gpgsign = false', 'gpgsign = true'), "gh-app-antigravity.gitconfig's pact part", 'antigravity');
  swap('gh-app-antigravity.gitconfig', `${agCfg}[url "https://x/"]\n\tinsteadOf = https://github.com/\n`, "gh-app-antigravity.gitconfig's lines below its marker", 'antigravity');
  const agConfig = core.ghAppAuthConfigPath(at.home, 'antigravity');
  writeFileSync(agConfig, `${readFileSync(agConfig)}x`);
  refused(at, 'antigravity', "gh-app-auth's default config");
  // A table deny still answers first, and with no provider set up there is no state to check.
  assert.deepEqual(at.ask('git worktree remove w', 'antigravity'), rowDeny('worktree-remove'));
  const none = identityHome(t, { providers: [] });
  rmSync(join(none.pactDir, 'identity.json'));
  for (const provider of ['claude', 'codex', 'antigravity']) assert.equal(none.ask('ls', provider, { env: {} }), null, provider);
});

// PACT-315 T1: Codex's config files read through the TOML parser, the same way the install reads them.
test('PACT-315 claims 2, 6, 7, 19: the guard reads escaped keys, multi-line strings and lists and a ] in a comment as TOML does; a project config sets the environment at any depth; a __proto__ key is an ordinary key and pollutes nothing; a refusal holds no value', t => {
  const DUMMY = 'dummy-value-7q';
  const SECRET = 'ghp_plantedSecretValue';
  const at = identityHome(t);
  const lost = (name, what) => {
    const r = at.ask('ls', 'codex');
    checkDeny(r, 'identity-state', what);
    assert.ok(r.reason.includes(name), `${what}: ${name} in ${r.reason}`);
    for (const v of [DUMMY, SECRET]) assert.ok(!r.reason.includes(v), `${what}: ${r.reason}`);
  };
  const body = at.toml(at.codexSet);
  // Claim 1: a byte-order mark before the table is left out of what the parser reads.
  writeFileSync(at.codexConfig, `﻿${body}`);
  assert.equal(at.ask('ls', 'codex'), null, 'a byte-order mark');
  // Claim 2: an escaped key is the key it spells, so a key the guard refuses only when present is read under it.
  writeFileSync(at.codexConfig, body.replace('GH_TOKEN = ""', 'GH_TOKEN = ""\n"GIT_CONFIG\\u005FSYSTEM" = "x"'));
  lost('GIT_CONFIG_SYSTEM', 'an escaped key');
  // A """ string holding a fake table is a string: the file is read, and its real table holds.
  writeFileSync(at.codexConfig, `${body}notes = """\n[shell_environment_policy.set]\nGH_TOKEN = "${DUMMY}"\n"""\n`);
  assert.equal(at.ask('ls', 'codex'), null, 'a multi-line string holding a fake table');
  // A multi-line include_only and a ] in a comment read as lists.
  const withInclude = list => body.replace('[shell_environment_policy.set]', `[shell_environment_policy]\ninclude_only = ${list}\n\n[shell_environment_policy.set]`);
  writeFileSync(at.codexConfig, withInclude('[\n  "*", # all ]\n]'));
  assert.equal(at.ask('ls', 'codex'), null, 'a multi-line include_only keeping every key');
  writeFileSync(at.codexConfig, withInclude('["*"] # ]'));
  assert.equal(at.ask('ls', 'codex'), null, 'a ] in a trailing comment');
  writeFileSync(at.codexConfig, withInclude('[\n  "PATH",\n]'));
  lost('include_only', 'a multi-line include_only dropping the keys');
  // Claim 7: a refused file's reason is the fixed text a missing file gets, never the parser's message or the file's
  // text. A carriage return with no line feed, and bytes that aren't UTF-8, refuse the file as TOML and Codex do.
  rmSync(at.codexConfig);
  const fixed = at.ask('ls', 'codex').reason;
  for (const [bytes, what] of [
    [`${body}leak = "${SECRET}" x\n`, 'a parse error beside a secret'],
    [body.replace('GH_TOKEN = ""', '# note\rGH_TOKEN = ""'), 'a lone carriage return'],
    [Buffer.concat([Buffer.from(`${body}x = "`), Buffer.from([0xff]), Buffer.from('"\n')]), 'bytes that are not UTF-8'],
  ] satisfies [any, string][]) {
    writeFileSync(at.codexConfig, bytes);
    lost('config.toml', what);
    assert.equal(at.ask('ls', 'codex').reason, fixed, what);
  }
  // Claim 19: a key naming a prototype, as a dotted key, a header or a quoted key, is an ordinary key: the file is read
  // as it stands, and Object.prototype is left as it was.
  const protoBefore = Object.getOwnPropertyNames(Object.prototype).sort();
  for (const tail of ['[x]\n__proto__.polluted = "x"\n', '[__proto__]\npolluted = "x"\n', '[x]\n"constructor" = { prototype = { polluted = "x" } }\n']) {
    writeFileSync(at.codexConfig, `${body}${tail}`);
    assert.equal(at.ask('ls', 'codex'), null, tail);
  }
  writeFileSync(at.codexConfig, `${body}[shell_environment_policy.filters]\n"__proto__" = "include"\n`);
  lost('include_only', 'a filters include named __proto__');
  assert.deepEqual(Object.getOwnPropertyNames(Object.prototype).sort(), protoBefore);
  assert.equal(({} as any).polluted, undefined);
  writeFileSync(at.codexConfig, body);
  assert.equal(at.ask('ls', 'codex'), null);
  // Claim 6: a project config sets the environment when any key segment, at any depth and with escapes decoded, names
  // the policy or the login shell; when the parser refuses it; or when it is over 64 KiB.
  const project = join(at.work, '.codex', 'config.toml');
  mkdirSync(dirname(project), { recursive: true });
  for (const [text, what] of [
    ['[profiles.p.shell_environment_policy]\ninherit = "all"\n', 'nested'],
    ['"shell\\u005Fenvironment_policy" = { inherit = "all" }\n', 'escaped'],
    ['[x]\nprofile = { allow_login_shell = true }\n', 'in an inline table'],
    [`x = "${DUMMY}" y\n`, 'refused'],
    [`model = "x"\n${'#'.repeat(64 * 1024)}\n`, 'over 64 KiB'],
  ]) {
    writeFileSync(project, text);
    const r = at.ask('ls', 'codex');
    checkDeny(r, 'identity-state', what);
    assert.ok(r.reason.includes("a project's .codex/config.toml") && !r.reason.includes(DUMMY), `${what}: ${r.reason}`);
  }
  writeFileSync(project, `[__proto__]\nnotes = "shell_environment_policy"\n# allow_login_shell\n${'#'.repeat(1024)}\n`);
  assert.equal(at.ask('ls', 'codex'), null, 'the names in a value or a comment are not keys');
});

/** The guard's scripts and its loader as installed, beside no deps folder: ~/.pact/guard/ and ~/.pact/deps-load.mjs, with `toml` as the guard's own parser file when given, and without the loader when `loader` is false. */
async function guardAlone(t, toml?: Buffer | string, loader = true) {
  const bare = join(tempDir(t, 'pact-nodeps-'), 'p', 'q');
  mkdirSync(join(bare, 'guard'), { recursive: true });
  for (const name of GUARD_SCRIPTS) writeFileSync(join(bare, 'guard', `${name}.mjs`), installedBytes(`pact/guard/${name}.mts`));
  if (loader) writeFileSync(join(bare, 'deps-load.mjs'), installedBytes('pact/deps-load.mts'));
  if (toml !== undefined) writeFileSync(join(bare, 'guard', 'toml.cjs'), toml);
  return import(pathToFileURL(join(bare, 'guard', 'guard.mjs')).href);
}

// #PACT-456: the parser's one file, taken from the package the lockfile pins, works with nothing beside it.
test('with no pact packages, the guard reads Codex\'s settings with its own parser file: each answer is the one the packages give', async t => {
  const at = identityHome(t);
  const parser = readFileSync(createRequire(join(REPO, 'pact', 'deps', 'package.json')).resolve('smol-toml'));
  const lone = await guardAlone(t, parser);
  const noLoader = await guardAlone(t, parser, false);
  const project = join(at.work, '.codex', 'config.toml');
  mkdirSync(dirname(project));
  const good = at.toml();
  for (const [what, command, config, projectText, id] of [
    ['the install\'s dry run', 'node gates/install.mjs', good, '', null],
    ['the install\'s apply', `node gates/install.mjs --apply --commit ${'a'.repeat(40)} --rendered-hash ${'b'.repeat(64)}`, good, '', null],
    ['a push', 'git push', good, '', null],
    ['a token read', 'gh app-auth token', good, '', 'identity-app-auth'],
    ['a table row', 'git -c credential.helper=x push', good, '', 'identity-git-config'],
    ['a lost setting', 'ls', at.toml(new Map([...at.codexSet].slice(1))), '', 'identity-state'],
    ['a login shell', 'ls', at.toml(at.codexSet, 'allow_login_shell = true\n'), '', 'identity-state'],
    ['a config file that is not TOML', 'ls', `${good}x = = 1\n`, '', 'identity-state'],
    ['a project that sets the environment', 'ls', good, '[profiles.p.shell_environment_policy]\ninherit = "all"\n', 'identity-state'],
  ] satisfies [string, string, string, string, string | null][]) {
    writeFileSync(at.codexConfig, config);
    writeFileSync(project, projectText);
    const r = at.ask(command, 'codex', { answer: lone.answerCall });
    assert.deepEqual(r, at.ask(command, 'codex'), what);
    assert.deepEqual(at.ask(command, 'codex', { answer: noLoader.answerCall }), r, `${what}, with no loader either`);
    assert.equal(r?.id ?? null, id, what);
  }
});

for (const [what, toml, loader, next] of [
  ['no parser file', undefined, true, DEPS_NEXT],
  ['a parser file that will not load', 'exports.parse = (', true, DEPS_NEXT],
  ['neither loader nor parser file', undefined, false, 'in their own terminal, and restart this session.'],
] satisfies [string, string | undefined, boolean, string][]) test(`PACT-315 claims 3, 4: with no pact packages and ${what}, a Codex call is denied with its next step, never allowed, and Claude Code and Antigravity answer as before`, async t => {
  const at = identityHome(t);
  const lone = await guardAlone(t, toml, loader);
  const call = (g, provider, command = 'ls') => g.answerCall({ command, provider, env: at.envOf(provider), tableFile: at.tableFile, platform: process.platform, cwd: at.work });
  for (const provider of ['claude', 'antigravity']) {
    for (const command of ['ls', 'git push', 'git worktree remove w']) assert.deepEqual(call(lone, provider, command), call(guard, provider, command), `${provider}: ${command}`);
  }
  assert.equal(call(guard, 'codex'), null, 'with its packages, the Codex call passes');
  const r = call(lone, 'codex');
  checkDeny(r, 'identity-state', 'codex with no packages');
  assert.ok(r.reason.includes('config.toml') && r.reason.endsWith(next), r.reason);
});

test('PACT-287: the table records the set-up providers, and refuses a providers block or a row of any other shape', () => {
  const text = core.guardTableText(ROWS, { enabled: true, posterOn: false, providers: { codex: true, claude: true, antigravity: false } });
  assert.deepEqual(JSON.parse(text).identity, { enabled: true, posterOn: false, providers: { claude: true, codex: true } });
  assert.deepEqual(guard.parseTableDoc(text).identity, { enabled: true, posterOn: false, providers: { claude: true, codex: true } });
  assert.deepEqual(JSON.parse(core.guardTableText([], { enabled: true, posterOn: true, providers: {} })).identity, { enabled: true, posterOn: true });
  const doc = identity => JSON.stringify({ rules: [], identity: { enabled: true, posterOn: true, ...identity } });
  for (const bad of [{ providers: {} }, { providers: { claude: false } }, { providers: { other: true } }, { providers: ['claude'] }, { ghEnv: { claude: true } }, { ghEnvState: { codex: true } }, { ghEnvRewrite: { antigravity: true } }]) {
    assert.throws(() => guard.parseTableDoc(doc(bad)), { code: 'table' }, JSON.stringify(bad));
  }
  const row = { id: 'a', decision: 'deny' };
  for (const bad of [{ ...row, envSet: [] }, { ...row, envSet: ['git_config*'] }, { ...row, envSet: ['GIT_*_X'] }, { ...row, envSet: ['X'], program: 'git' }, { ...row, envSet: ['X'], anyCase: true }, { ...row, envSet: ['X'], words: ['x'] }]) {
    assert.throws(() => guard.parseTable(JSON.stringify({ rules: [bad] })), { code: 'table' }, JSON.stringify(bad));
  }
  // judge, the table alone, skips the rows only answerCall reads.
  for (const [command] of IDENTITY_REFUSED.filter(([, id]) => id !== 'identity-keystore' && id !== 'identity-keyring')) assert.equal(guard.judge(command, ROWS), null, command);
});

test('PACT-287: the guard\'s copies of the install\'s gitconfig marker, split, below-marker rule and placeholder login are the install\'s', () => {
  assert.equal(guard.IDENTITY_OWNER_MARKER, core.IDENTITY_OWNER_MARKER);
  assert.equal(guard.GH_PLACEHOLDER_HOSTS, core.GH_PLACEHOLDER_HOSTS);
  const pact = core.identityGitconfigText({ userHome: '/h', binary: '/b/gh-app-auth', app: { bot_login: 'a[bot]', bot_id: 1 }, xdg: true });
  for (const owner of ['', '[user]\n\tsigningKey = x\n', 'name = x\n', '[credential "https://example.com"]\n\thelper = x\n', '[credential "https://github.com"]\n\thelper = x\n', '[url "x"]\n\tinsteadOf = y\n', '[HTTP]\n\tsslVerify = false\n', '[includeIf "gitdir:x"]\n\tpath = y\n', '[core]\n\taskPass = x\n', '[core]\n\tsshcommand = x\n', '[core "x"]\nx = 1\n', '# a note\n; another\n[alias]\n\tco = checkout\n', '[include]\n\tpath = x\n', '[credential]\r\n\thelper = x\r\n', '[credential "https://api.github.com"]\n\thelper = x\n', '[credential "https://example.com:8443"]\n\thelper = x\n', '[credential "http://example.com"]\n\thelper = x\n']) {
    for (const whole of [`${pact}${owner}`, owner, `${pact}${owner}`.replaceAll('\n', '\r\n')]) assert.deepEqual(guard.identityGitconfigSplit(whole), core.identityGitconfigSplit(whole), JSON.stringify(whole));
    assert.deepEqual(guard.identityOwnerLinesRefused(owner), core.identityOwnerLinesRefused(owner), JSON.stringify(owner));
  }
});

test('PACT-287: the install\'s record keeps the other providers\' well-formed entries and starts over from one that doesn\'t read', () => {
  const a = { gitconfig: 'a'.repeat(64), config: 'b'.repeat(64) };
  const c = { gitconfig: 'c'.repeat(64), config: 'd'.repeat(64) };
  const one = core.identityRecordNext(null, 'codex', a);
  assert.deepEqual(JSON.parse(one), { codex: a });
  assert.deepEqual(JSON.parse(core.identityRecordNext(one, 'claude', c)), { claude: c, codex: a });
  assert.deepEqual(Object.keys(JSON.parse(core.identityRecordNext(one, 'claude', c))), ['claude', 'codex']);
  assert.deepEqual(JSON.parse(core.identityRecordNext(one, 'codex', c)), { codex: c });
  for (const bad of ['{', '[]', JSON.stringify({ codex: { gitconfig: 'x', config: a.config } }), JSON.stringify({ other: a })]) assert.deepEqual(JSON.parse(core.identityRecordNext(bad, 'claude', c)), { claude: c }, bad);
  // PACT-287 S3.D9: the paths of gh and gh-app-auth the poster runs, given or kept; one that isn't two absolute paths goes, and the guard reads the providers' entries past it.
  const programs = { gh: '/usr/bin/gh', 'gh-app-auth': '/h/.local/share/gh/extensions/gh-app-auth/gh-app-auth' };
  const ran = core.identityRecordNext(one, 'claude', c, programs);
  assert.deepEqual(JSON.parse(ran), { claude: c, codex: a, programs });
  assert.deepEqual(JSON.parse(core.identityRecordNext(ran, 'codex', c)).programs, programs, 'kept');
  for (const bad of [{ gh: 'gh', 'gh-app-auth': programs['gh-app-auth'] }, { gh: programs.gh }, { ...programs, extra: '/x' }, 'C:/gh.exe']) {
    assert.equal(Object.hasOwn(JSON.parse(core.identityRecordNext(JSON.stringify({ codex: a, programs: bad }), 'claude', c)), 'programs'), false, JSON.stringify(bad));
  }
  assert.ok(core.identityProgramsOk({ gh: 'C:\\Program Files\\GitHub CLI\\gh.exe', 'gh-app-auth': 'C:/x/gh-app-auth.exe' }));
});

test('PACT-287: a table deny answers before an identity check, and an identity check before a table ask', t => {
  const at = identityHome(t);
  assert.deepEqual(at.ask('gh app-auth token; git worktree remove w'), rowDeny('worktree-remove'));
  for (const provider of ['claude', 'antigravity']) checkDeny(at.ask(`${ONE['cleaner-override']}; gh app-auth token`, provider), 'identity-app-auth', provider);
  assert.deepEqual(at.ask(ONE['cleaner-override']), { decision: 'ask', id: 'cleaner-override', why: whyOf('cleaner-override') });
});

const ASK_UNITS = ['git commit;', 'mise x ', 'git -c a=b ', 'gh api -p ', 'env -u X ', `@"${' '.repeat(64)}`, 'a; ', 'x && ', '<< a ', 'git * ', 'git ', '@\' ', '(', '"', 'env -u ', '$env:A=1 ', 'export A ', 'Remove-Item Env: ', 'gh app-auth exec -- '];
/** Nested or mixed shapes, each a command that grows with `k` and what the guard answers; at 50000 they are 450,000 to 900,000 characters. */
const ASK_SHAPES: [(...args: any[]) => any, string, string][] = [
  [k => `gh app-auth token\n${'${'.repeat(9 * k)}`, 'codex', 'identity-app-auth'],
  [k => `${'A'.repeat(8 * k)} ${'x{'.repeat(2 * k)}; git push`, 'antigravity', 'identity-antigravity-git'],
  [k => `[${'a='.repeat(9 * k)}; gh app-auth token`, 'codex', 'identity-app-auth'],
  [k => `${'call '.repeat(k)}${" .''".repeat(k)}; gh app-auth token`, 'codex', 'identity-app-auth'],
  [k => `$x = ${'${env:'.repeat(3 * k)}=1; gh app-auth token`, 'codex', 'identity-app-auth'],
];

/** Twice the input is about twice the work, 1.95 to 2.00 as measured; a scan that starts over at each step makes it 4. */
const GROWTH_LIMIT = 2.2;
/** Below this the count misses work: the guard reads every character, so twice the input can't be much less than twice the work. */
const GROWTH_FLOOR = 1.8;
/** Fails when the characters read or the blocks run don't grow about as the input does from `size` to twice `size`. */
const assertLinearWork = (label, work, run, make, size) => {
  const [one, two] = [make(size), make(2 * size)].map(input => work(() => run(input)));
  for (const kind of ['chars', 'blocks']) {
    const growth = two[kind] / one[kind];
    assert.ok(growth > GROWTH_FLOOR && growth < GROWTH_LIMIT, `${label}: twice the input takes ${growth.toFixed(2)}× the ${kind} (${one[kind]}, then ${two[kind]}), not between ${GROWTH_FLOOR}× and ${GROWTH_LIMIT}×`);
  }
};
const GUARD_URL = pathToFileURL(join(REPO, 'pact', 'guard', 'guard.mts')).href;
/** The characters a unit is repeated to; a shape grows by 9 to 18 characters with each `k`, so a sixteenth of it is about as long. */
const COUNTED = 32 * 1024;

// PACT-300 C8
test('PACT-300: twice an adversarial command takes about twice the work, counted, in judge and in answerCall', async t => {
  const at = identityHome(t);
  const { module, work, stop } = await countWork(GUARD_URL);
  t.after(stop);
  const repeat = unit => size => unit.repeat(Math.floor(size / unit.length));
  for (const unit of JUDGE_UNITS) assertLinearWork(`judge ${unit}`, work, c => module.judge(c, ALL), repeat(unit), COUNTED);
  const ask = provider => c => at.ask(c, provider, { answer: module.answerCall });
  for (const unit of ASK_UNITS) assertLinearWork(`answerCall ${unit}`, work, ask('codex'), repeat(unit), COUNTED);
  // PACT-427: a met name reads the segment again, once per row.
  const names = core.guardRules(['signet']);
  for (const unit of ['the-pact-signet', 'the-pact-signet ', 'the-pact-signet; ', '-e the-pact-signet ', 'xargs the-pact-signet ']) assertLinearWork(`names ${unit}`, work, c => module.judge(`grep ${c}`, names), repeat(unit), COUNTED);
  for (const [make, provider] of ASK_SHAPES) assertLinearWork(`answerCall ${make(1)}`, work, ask(provider), make, COUNTED / 16);
  // Characters only: V8's block counts moved by up to 2.8% between runs, inside the growth limits.
  const again = () => work(() => ask('codex')(repeat('git commit;')(COUNTED))).chars;
  assert.equal(again(), again(), 'the same command reads the same characters each time');
});

// PACT-300 C9
test('bad case: the count fails the heredoc scan the guard once had, a native search from each << to the line\'s end, and a loop that starts over at each character', async t => {
  const source = `
    export const heredoc = c => { let at = -1; while ((at = c.indexOf('<<', at + 1)) !== -1) c.indexOf('\\n', at); };
    export const loop = c => { let n = 0; for (let i = 0; i < c.length; i++) for (let j = i; j < c.length; j++) n += c.charCodeAt(j) & 1; return n + c.slice(0).length; };
    export const list = c => { const l = [...c]; let n = 0; for (const x of l) n += l.includes(x + 'z') ? 1 : 0; return n; };
    export const regexp = c => { const re = /z/g; let n = 0; for (let i = 0; i < c.length; i++) { re.lastIndex = i; n += re.test(c) ? 1 : 0; } return n; };
    export const unseen = c => { let n = 0; for (const x of c) n += x === 'a' ? 1 : 0; return n + 'a'.slice(0).length; };`;
  const { module, work, stop } = await countWork(`data:text/javascript,${encodeURIComponent(source)}`);
  t.after(stop);
  assert.throws(() => assertLinearWork('heredoc', work, module.heredoc, n => '<< a '.repeat(n), 2000), /heredoc: twice the input takes [34]\.\d+× the chars/);
  for (const name of ['list', 'regexp']) assert.throws(() => assertLinearWork(name, work, module[name], n => 'a'.repeat(n), 500), /: twice the input takes [34]\.\d+× the chars/, name);
  assert.throws(() => assertLinearWork('loop', work, module.loop, n => 'a'.repeat(n), 500), /loop: twice the input takes [34]\.\d+× the blocks/);
  assert.throws(() => assertLinearWork('unseen', work, module.unseen, n => 'a'.repeat(n), 500), /unseen: twice the input takes 1\.00× the chars/);
});

// #PACT-120 #PACT-119 C11
test('C11: zero secret or command leakage in reasons, and 1 MiB adversarial inputs are judged near one linear pass over them', t => {
  const SECRET = 'SECRET_CMD_XYZ';
  const at = identityHome(t);
  for (const [command, provider] of [
    [`gh app-auth ${SECRET}`, 'codex'],
    [`gh app-auth exec --repo github.com/o/r -- printenv ${SECRET}`, 'claude'],
    [`ls && git commit -m ${SECRET}`, 'antigravity'],
    [`gh pr create -t ${SECRET}`, 'antigravity'],
  ]) {
    const r = at.ask(command, provider);
    assert.equal(r?.decision, 'deny', command);
    assert.ok(!r.reason.includes(SECRET), r.reason);
  }
  const timed = (command, provider = 'codex') => {
    const r = at.ask(command, provider);
    assertNearLinear(t, JSON.stringify(command.slice(0, 20)), ratioToLinear(c => at.ask(c, provider), command, LINEAR_LIMIT));
    return r;
  };
  for (const unit of ASK_UNITS) timed(unit === 'git commit;' ? unit.repeat(80000) : fill(unit));
  for (const [make, provider, id] of ASK_SHAPES) assert.equal(timed(make(50000), provider)?.id, id);
});

// ------------------------------------------------------------ the wrappers' identity answers

// #PACT-121 #PACT-119 C7
test('C7: GUARD_SCRIPTS includes claude while GUARD_FORMATS stays codex/antigravity and claude launcher emits PreToolUse deny', () => {
  assert.deepEqual([...core.GUARD_FORMATS], ['codex', 'antigravity']);
  assert.deepEqual([...GUARD_SCRIPTS], ['guard', 'env-glob', 'github-commands', 'claude', 'codex', 'antigravity']);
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

/** The guard folder of an identity home, its wrappers and launchers beside its table. */
function identityInstalled(t, opts?) {
  const at = identityHome(t, opts);
  const dir = dirname(at.tableFile);
  for (const name of GUARD_SCRIPTS) writeFileSync(join(dir, `${name}.mjs`), installedBytes(`pact/guard/${name}.mts`));
  if (WIN) for (const format of ['claude', ...core.GUARD_FORMATS]) writeFileSync(join(dir, `${format}.cmd`), core.guardLauncherText(format));
  // The pact's loader and packages beside the guard folder, as the install leaves them, for Codex's TOML parser (PACT-315).
  writeFileSync(join(at.pactDir, 'deps-load.mjs'), installedBytes('pact/deps-load.mts'));
  symlinkSync(join(REPO, 'pact', 'deps'), join(at.pactDir, 'deps'), 'junction');
  return { ...at, dir, cwd: at.work };
}

/** `env` over this process's own, with each git, gh and app key of this process's taken out, so a key set where the tests run can't reach the hook. */
const hookEnv = env => ({ ...Object.fromEntries(Object.keys(process.env).filter(k => /^(?:GIT_|GH_|GCM_|GITHUB_TOKEN$)/i.test(k)).map(k => [k, undefined])), ...env });

test('PACT-287: each wrapper gives the identity checks\' answers in its own shape, through the hook\'s exact command', t => {
  const at = identityInstalled(t);
  const claude = (command, env: any = at.envOf('claude'), tool_name = 'Bash') => runHook(at, 'claude', { tool_name, tool_input: { command }, cwd: at.cwd }, { env: hookEnv(env) });
  const reasonOf = (provider, command, opts?) => at.ask(command, provider, opts).reason;
  // Claude Code: the state check reads the hook's own environment, and a check's reason passes through whole.
  assert.deepEqual(claude('git push'), SILENT);
  denied(claude('ls', { ...at.envOf('claude'), GIT_CONFIG_GLOBAL: '' }), 'claude', reasonOf('claude', 'ls', { env: { ...at.envOf('claude'), GIT_CONFIG_GLOBAL: '' } }));
  for (const tool of ['Bash', 'PowerShell']) denied(claude('gh app-auth token', at.envOf('claude'), tool), 'claude', reasonOf('claude', 'gh app-auth token'));
  denied(claude('gh auth token'), 'claude', blocks('identity-gh-auth-token'));
  // Codex: exit 2 with the reason on stderr.
  const codex = command => runHook(at, 'codex', CALLS.codex(command), { env: hookEnv(at.envOf('codex')) });
  assert.deepEqual(codex('git push'), SILENT);
  denied(codex('git credential fill'), 'codex', reasonOf('codex', 'git credential fill'));
  // Antigravity: a deny, for a command and for a line typed into a running program.
  const shell = WIN ? 'powershell' : 'bash';
  const ag = call => runHook(at, 'antigravity', call, { env: hookEnv(at.envOf('antigravity')) });
  denied(ag(CALLS.antigravity('git push')), 'antigravity', reasonOf('antigravity', 'git push', { shell }));
  denied(ag(typed('gh pr create -t x -b y\n')), 'antigravity', reasonOf('antigravity', 'gh pr create -t x -b y\n', { shell: 'unknown' }));
  assert.deepEqual(ag(CALLS.antigravity(`git -c "include.path=${at.gitconfig('antigravity')}" push`)), SILENT);
});

test('PACT-287: each wrapper hands the guard the call\'s command, its provider and shell, and fails closed on any other answer', t => {
  for (const format of ['claude', 'codex', 'antigravity']) {
    const spy = installed(t);
    if (WIN) writeFileSync(join(spy.dir, 'claude.cmd'), core.guardLauncherText('claude'));
    writeFileSync(join(spy.dir, 'guard.mjs'), `
      export function answerCall(opts) {
        if (opts.command === 'CHECK_ARGS') return { decision: 'deny', id: 'identity-state', reason: [opts.provider, opts.shell, Object.keys(opts).sort().join('+')].join(':') };
        if (opts.command === 'OVERWRITE') return { decision: 'overwrite_allow', id: 'identity-gh-rewrite', overwriteCommand: 'x' };
        if (opts.command === 'ALLOW') return { decision: 'allow', id: 'identity-state' };
        return null;
      }
    `);
    const call = command => (format === 'claude' ? { tool_name: 'Bash', tool_input: { command }, cwd: spy.cwd } : CALLS[format](command));
    const shell = format === 'claude' ? 'bash' : WIN ? 'powershell' : 'bash';
    // Codex's call carries its folder, which its state check reads project config files from.
    denied(runHook(spy, format, call('CHECK_ARGS')), format, `${format}:${shell}:command+${format === 'codex' ? 'cwd+' : ''}env+provider+shell+tableFile`);
    if (format === 'antigravity') denied(runHook(spy, format, typed('CHECK_ARGS')), format, 'antigravity:unknown:command+env+provider+shell+tableFile');
    for (const command of ['OVERWRITE', 'ALLOW']) denied(runHook(spy, format, call(command)), format, failure('internal'));
  }
});

test('C11: the claude wrapper fails closed on a bad call, size, table or guard, and on a node that can\'t start, naming no secret', t => {
  const at = installed(t);
  if (WIN) writeFileSync(join(at.dir, 'claude.cmd'), core.guardLauncherText('claude'));
  const call = (tool_name, command) => ({ tool_name, tool_input: { command }, cwd: at.cwd });
  const SECRET = 'SECRET_TOKEN_claude99';
  const checkFail = (stdin, code, opts = {}) => {
    const r = runHook(at, 'claude', stdin, opts);
    denied(r, 'claude', failure(code));
    assert.doesNotMatch(`${r.stdout}${r.stderr}`, new RegExp(SECRET));
  };
  denied(runHook(at, 'claude', call('PowerShell', 'git worktree remove w')), 'claude', blocks('worktree-remove'));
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
        hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: "The pact's guard could not start; run the pact's dry run." },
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
      assert.doesNotMatch(`${r.stdout}${r.stderr}`, /SECRET_CMD_XYZ/);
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

// PACT-187 C3: the hooks' fail-closed on an unknown decision.
test('PACT-187 C3: the installed claude hook, with a guard whose answerCall allows, denies (internal)', t => {
  const at = installed(t);
  if (WIN) writeFileSync(join(at.dir, 'claude.cmd'), core.guardLauncherText('claude'));
  writeFileSync(join(at.dir, 'guard.mjs'), "export function answerCall() { return { decision: 'allow', id: 'identity-git' }; }\n");
  for (const tool_name of ['Bash', 'PowerShell']) denied(runHook(at, 'claude', { tool_name, tool_input: { command: 'git push' }, cwd: at.cwd }), 'claude', failure('internal'));
});

// PACT-258: the kept rows match a command, not text; another shell's string is not read.
const TEXT_ALLOWED = [
  "$cases = @'\ngh auth status --show-token\n'@",
  "grep -n 'gh auth status --show-token' docs",
  'node t.mjs "gh auth token"',
  "cat <<'EOF'\n$(gh auth token)\nEOF",
  'cat <<\\EOF\n$(gh auth token)\nEOF',
  'git commit -m "gh auth token"',
  'gh pr create -t x -b "never run gh auth token"',
  "echo 'git --config-env=a=B'",
  'bash -c "gh auth token"',
  'cmd /c GH.EXE auth token',
];
const RUN_REFUSED = [
  ['echo "$(gh auth token)"', 'identity-gh-auth-token'],
  ['$t = @"\n$(gh auth token)\n"@', 'identity-gh-auth-token'],
  ['cat <<-EOF\n\t`gh auth status -t`\n\tEOF', 'identity-gh-auth-status-token'],
  ["env -S 'gh auth token'", 'identity-gh-auth-token'],
  ['sudo gh auth token', 'identity-gh-auth-token'],
  ['echo x | xargs gh auth token', 'identity-gh-auth-token'],
  ['gh.exe 2>$null auth token --user x', 'identity-gh-auth-token'],
  ['GH.exe config get OAuth_Token', 'identity-gh-config-oauth-token'],
  ['sudo git --config-env=a=B push', 'identity-git-config-env'],
  ['gh auth status -athgithub.com', 'identity-gh-auth-status-token'],
  ['if gh auth token; then ls; fi', 'identity-gh-auth-token'],
];
test('PACT-258: in Claude Code and Codex the kept rows refuse a command a shell runs, and let text that names it through', t => {
  const at = identityHome(t);
  for (const provider of ['claude', 'codex', 'antigravity']) {
    for (const [command, id] of RUN_REFUSED) assert.deepEqual(at.ask(command, provider), rowDeny(id), `${provider}: ${JSON.stringify(command)}`);
    if (provider === 'antigravity') {
      // There the text cases pass where git and gh run in their forms.
      for (const command of ['gh app-auth exec --repo github.com/o/r -- gh pr create -t x -b "never run gh auth token"', 'gh app-auth exec --repo github.com/o/r -- gh auth status', `git -c "include.path=${at.gitconfig('antigravity')}" commit -m "gh auth token"`, "grep -n 'gh auth status --show-token' docs"]) assert.equal(at.ask(command, provider), null, `${provider}: ${JSON.stringify(command)}`);
      continue;
    }
    for (const command of [...TEXT_ALLOWED, 'if git push; then gh app-auth exec --repo github.com/o/r -- gh pr list; fi', 'gh auth status', 'gh auth status -h github.com', 'gh auth tokens', 'gh issue create --title "fix auth login"']) assert.equal(at.ask(command, provider), null, `${provider}: ${JSON.stringify(command)}`);
  }
});

// #PACT-246 C1, C2, C3: compound poster calls are denied in Antigravity with a NEXT line while single calls, precedence, and other harnesses hold.
test('PACT-246 C1–C3: Antigravity denies chained poster.mjs calls, allows single calls and other harnesses, and preserves precedence', t => {
  const at = installed(t);
  const tableFile = join(at.dir, 'rules.json');
  const poster = `${slash(at.home)}/.pact/tools/poster.mjs`;
  const posterRef = `'${poster}'`;
  const call = (command, extra = {}) => guard.answerCall({ command, provider: 'antigravity', env: { HOME: at.home }, tableFile, platform: 'win32', shell: 'powershell', ...extra });
  for (const chained of [
    `Set-Location "C:/scratch"; node ${posterRef} pull-request --post pr.json`,
    `cd /tmp/scratch && node ${posterRef} issue-comment --post post.json`,
    `node -- ${posterRef} pull-request --post pr.json; echo SECRET_CMD_XYZ`,
    `node -r ./noop.mjs ${posterRef} pull-request --post pr.json; echo done`,
    `node ${posterRef} pull-request --post pr.json | cat`,
    `(node ${posterRef} pull-request --post pr.json)`,
    `node ${posterRef} pull-request --post pr.json || echo fallback`,
    `node ${posterRef} pull-request --post pr.json & echo bg`,
    `node ${posterRef} pull-request --post pr.json\necho next`,
  ]) {
    const res = call(chained);
    assert.equal(res?.id, 'antigravity-chained-tool', chained);
    assert.match(res.reason, /NEXT: /);
    assert.doesNotMatch(res.reason, /SECRET_CMD_XYZ|C:\/scratch|\/tmp\/scratch|gh-app\.mjs/);
  }
  for (const allowed of [`node ${posterRef} pull-request --post C:/Users/alice/scratch/pr-post.json`, 'node ./other.mjs poster.mjs; echo ok', 'node - poster.mjs; echo ok', 'node -e poster.mjs; echo ok', 'echo "foo `"; node poster.mjs"; ls']) assert.equal(call(allowed), null, allowed);
  assert.equal(call(`cd /tmp/scratch && node ${posterRef} issue-comment --post post.json`, { shell: 'bash' })?.id, 'antigravity-chained-tool');
  for (const provider of ['claude', 'codex']) assert.equal(call(`Set-Location "C:/scratch"; node ${posterRef} pull-request --post pr.json`, { provider }), null, provider);
  // Precedence: a table deny wins; the chained deny beats a table ask.
  assert.equal(call(`node ${posterRef} pull-request --post p.json; git worktree remove ../wt`)?.id, 'worktree-remove');
  assert.equal(call(`node ${posterRef} pull-request --post p.json; ${ONE['cleaner-override']}`)?.id, 'antigravity-chained-tool');
});

// #PACT-369: compound gh app-auth exec and git fetch/pull/push include-form calls are denied in Antigravity with a NEXT line,
// while single calls, local git in a chain, and other harnesses pass.
test('PACT-369: Antigravity denies chained gh form and git fetch/pull/push include-form calls, allows single calls, local git chains, and other harnesses', t => {
  const at = identityHome(t);
  const ghForm = 'gh app-auth exec --repo github.com/o/r "--" gh pr list';
  const gitForm = `git -c "include.path=${at.gitconfig('antigravity')}"`;
  const gitWinForm = `git -c "include.path=${at.gitconfig('antigravity').replaceAll('/', '\\')}"`;
  const ask = (command, extra = {}) => at.ask(command, 'antigravity', { platform: 'win32', shell: 'powershell', ...extra });
  for (const chained of [
    `Set-Location "C:/scratch"; ${ghForm}`,
    `${ghForm} | cat`,
    `(${ghForm})`,
    `${ghForm}\necho next`,
    `${gitForm} fetch origin; echo done`,
    `${gitForm} pull --ff-only; echo done`,
    `${gitForm} push origin main; echo done`,
    `${gitWinForm} push origin main; echo done`,
    `Set-Location "C:/scratch"; ${gitForm} -C sub fetch origin`,
    `${gitForm} 2>$null fetch origin; echo done`,
  ]) {
    const res = ask(chained);
    assert.equal(res?.id, 'antigravity-chained-tool', chained);
    assert.match(res.reason, /NEXT: /);
    assert.doesNotMatch(res.reason, /gh-app\.mjs/);
  }
  for (const chained of [
    `cd /tmp/scratch && ${ghForm}`,
    `cd /tmp/scratch && ${gitForm} fetch origin`,
    `cd /tmp/scratch && ${gitForm} pull --ff-only`,
    `cd /tmp/scratch && ${gitForm} push origin main`,
    `for r in a b; do ${ghForm}; done`,
    `if ${gitForm} push origin main; then ls; fi`,
    `${gitForm} 2>/dev/null fetch origin; echo done`,
  ]) {
    const res = ask(chained, { shell: 'bash', platform: 'linux' });
    assert.equal(res?.id, 'antigravity-chained-tool', chained);
    assert.match(res.reason, /NEXT: /);
  }
  for (const allowed of [
    ghForm,
    `${gitForm} fetch origin`,
    `${gitForm} pull --ff-only`,
    `${gitForm} push origin main`,
    `${gitForm} status; echo done`,
    `${gitForm} add . && ${gitForm} commit -m "ok"`,
    `echo hi && gh --version`,
  ]) {
    assert.equal(ask(allowed), null, allowed);
    assert.equal(ask(allowed, { shell: 'bash', platform: 'linux' }), null, `bash: ${allowed}`);
  }
  for (const provider of ['claude', 'codex']) {
    assert.equal(at.ask(`cd /tmp && ${ghForm}`, provider, { shell: 'bash', platform: 'linux' }), null, `${provider}: chained ghForm`);
  }
  // Precedence: table deny, identity state check, and identity deny win; chained deny beats a table ask.
  assert.equal(ask(`${ghForm}; git worktree remove ../wt`)?.id, 'worktree-remove');
  assert.equal(ask(`${ghForm}; echo done`, { env: { ...at.envOf('antigravity'), GH_APP_OTHER_KEY: 'dummy' } })?.id, 'identity-state');
  assert.equal(ask(`${ghForm}; git push`)?.id, 'identity-antigravity-git');
  assert.equal(ask(`${gitForm} push origin main; ${ONE['cleaner-override']}`)?.id, 'antigravity-chained-tool');
});

// ------------------------------------------------------------ PACT-378: the taught commands, harness by harness

/** The arguments each taught command is tried with. The gh title holds parentheses (PACT-372). */
const TAUGHT_ARGS = {
  gh: ['pr view 1', 'pr create --title "fix(PACT-1): a b" --body-file b.md'],
  git: ['fetch origin', 'pull --ff-only', 'push origin main'],
  poster: ['pull-request --post <scratch>/p.json'],
};
/**
 * Where each harness's command is taught, and whether an allow rule of its own runs it with no prompt.
 * `plain` is git as it is, which the rules teach in words. A rule added later changes its row here.
 */
const TAUGHT_ROWS = [
  { harness: 'claude', id: 'gh', from: 'rules', rule: false },
  { harness: 'claude', id: 'git', from: 'plain', rule: false },
  { harness: 'claude', id: 'poster', from: 'posting', rule: false },
  { harness: 'codex', id: 'gh', from: 'rules', rule: true },
  { harness: 'codex', id: 'git', from: 'plain', rule: true },
  { harness: 'codex', id: 'poster', from: 'posting', rule: false },
  { harness: 'antigravity', id: 'gh', from: 'rules', rule: true },
  { harness: 'antigravity', id: 'git', from: 'rules', rule: true },
  { harness: 'antigravity', id: 'poster', from: 'rules', rule: true },
];
/** How a command is found in the text that teaches it: a code span, up to where its arguments go. */
const TAUGHT_SPAN = { gh: /`(gh [^`]+) <args>`/g, git: /`(git [^`]+) <args>`/g, poster: /`(node [^`]*poster\.mjs['"]?)(?: <surface>[^`]*)?`/g };

/** Whether one of Codex's prefix rules allows the command, read from its rules file's own text. */
function codexAllows(rulesText, tokens) {
  const patterns = [...rulesText.matchAll(/^ {4}pattern = (\[.*\]),$/gm)].map(m => JSON.parse(m[1]));
  assert.ok(patterns.length > 0, 'no prefix rule read');
  return patterns.some(p => p.every((w, i) => (Array.isArray(w) ? w.includes(tokens[i]) : w === tokens[i])));
}

// #PACT-378 C2, C3: each taught command, taken from the text that teaches it, passes the guard alone and meets its
// harness's allow rule; chained in Antigravity it is refused. A home that needs quotes is PACT-390's case.
for (const [name, quoted] of [['plainhome', false], ['John (b) Smith', true]] satisfies [string, boolean][]) test(`PACT-378 C2, C3, PACT-390: each taught command works alone on each harness, and a chained one is refused in Antigravity, in a home called ${name}`, async t => {
  const { TAUGHT } = await import(pathToFileURL(join(REPO, 'pact', 'guard', 'github-commands.mts')).href);
  const guarded = ['claude', ...core.GUARD_FORMATS];
  assert.deepEqual(TAUGHT_ROWS.map(r => `${r.harness} ${r.id}`).sort(), guarded.flatMap(h => TAUGHT.map(c => `${h} ${c.id}`)).sort(), 'one row per harness with a guard and taught command');

  const at = identityHome(t, { name });
  assert.equal(!/^[\w./:~-]+$/.test(slash(at.home)), quoted, 'this test needs a temp folder whose own path needs no quotes');
  const src = tempDir(t, 'pact-taught-');
  writeTree(src, { 'home/.pact/config.json': JSON.stringify({ schema: 1, tools: ['poster'], settings: { 'agent-identity': true } }) });
  mkdirSync(join(src, 'out'));
  const res = runCore('render', [join(REPO, 'pact', 'rules.md'), join(src, 'out'), join(src, 'home'), join(REPO, 'builder', 'default-config')]);
  assertPasses(moduleResult(res.code, res.stdout, res.stderr));
  const known = parseKnown(readFileSync(join(REPO, 'harnesses', 'known.json'), 'utf8'));
  const harnesses = resolveHarnesses({ known, home: at.home, platform: process.platform, inWorkTree: null }).filter(h => guarded.includes(h.id));
  const { files } = renderHarnesses({ rules: readFileSync(join(src, 'out', 'CLAUDE.md'), 'utf8'), agents: new Map(), commands: new Map(), harnesses, home: at.home });
  const posting = readFileSync(join(REPO, 'pact', 'posting.md'), 'utf8').replace(/\s*\n\s*/g, ' ');

  const grantRe = g => new RegExp(g.replace(/^command\(regex:/, '').replace(/\)$/, ''));
  const posterPath = `${slash(at.home)}/.pact/tools/poster.mjs`;
  const grants = [...core.antigravityIdentityGrants(at.gitconfig('antigravity')), ...core.antigravityPosterGrant(posterPath)].map(grantRe);
  const overlay = JSON.parse(readFileSync(join(REPO, 'pact', 'settings.overlay.json'), 'utf8'));
  assert.deepEqual(overlay.permissions?.allow ?? [], [], 'the settings overlay now has allow rules: match them in `allows.claude`');
  const allows = {
    claude: () => false,
    codex: (_, tokens) => codexAllows(core.codexIdentityRulesText(), tokens),
    antigravity: command => grants.some(re => re.test(command)),
  };

  const wrong = [];
  for (const { harness, id, from, rule } of TAUGHT_ROWS) {
    const text = { rules: files.get(`rendered/${harness}/rules.md`), posting, plain: files.get(`rendered/${harness}/rules.md`) }[from];
    const taught = from === 'plain' ? ['git'] : [...text.matchAll(TAUGHT_SPAN[id])].map(m => m[1]);
    if (from === 'plain') assert.deepEqual([...text.matchAll(TAUGHT_SPAN[id])].map(m => m[1]), [], `${harness} ${id}: its rules now teach a form of their own`);
    assert.ok(taught.length > 0, `${harness} ${id}: its source teaches no command`);
    for (const shell of ['bash', 'powershell']) {
      const forms = from === 'posting' ? taught.filter(f => f.includes('$HOME') === (shell === 'powershell')) : taught;
      assert.ok(forms.length > 0, `${harness} ${id}: its source teaches no command for ${shell}`);
      for (const form of forms) for (const args of TAUGHT_ARGS[id]) {
        // A scratch path outside the home: one under it could need quotes of its own, which the grants' argument tests cover.
        const command = `${form} ${args}`.replace('<owner>/<repo>', 'some-owner/r').replace('<scratch>', 'C:/scratch');
        const ask = c => at.ask(c, harness, { shell, platform: shell === 'powershell' ? 'win32' : 'linux' });
        const said = what => wrong.push(`${harness} ${id}, ${shell}: ${what}: ${command}`);
        // PACT-309: Codex on Windows matches the gh form only with its -- quoted.
        if (id === 'gh' && !/ "--" gh /.test(command)) said('its -- is not quoted');
        if (ask(command) !== null) said(`the guard answers ${ask(command).id}`);
        if (allows[harness](command, guard.segmentsOf(command, shell === 'bash')[0]) !== rule) said(rule ? 'no allow rule matches' : 'an allow rule the table lacks');
        if (harness !== 'antigravity') continue;
        for (const chained of [shell === 'bash' ? `cd /tmp && ${command}` : `Set-Location "C:/scratch"; ${command}`, `${command}; echo done`]) {
          if (ask(chained)?.id !== 'antigravity-chained-tool') said(`chained, the guard answers ${ask(chained)?.id ?? 'nothing'}`);
        }
      }
    }
  }
  assert.deepEqual(wrong, []);
});
