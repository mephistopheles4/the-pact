// The guard through the install: the files and hooks one apply
// writes into Codex and Antigravity, the trust step it prints, the person's
// own hooks it keeps, drift, and taking the guard out again (PACT-105 C15, C16). The
// guard itself, run through the hook's command, is in guard.test.mts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { core } from './install-modules.mts';
import { applyBound, applyBoundInProcess, commitAll, home, install, installInProcess, listTree, makeRepo, passed, refused, sharedRepo, sharedRepoFor } from './install-harness.mts';
import { REPO } from './text.mts';

/** A grant in the form older installs wrote to config.json. */
const oldForm = g => {
  assert.match(g, /^command\(regex:/);
  return g.replace(/^command\((.*)\)$/s, 'command(unsandboxed($1))');
};

const TRUST = /^(?: )*Codex: open \/hooks and trust pact-guard; until then Codex runs unguarded\.\r?$/m;
const CODEX = '.codex/hooks.json';
const AG = '.gemini/config/hooks.json';
const at = (h, rel) => join(h, ...rel.split('/'));
const json = (h, rel) => JSON.parse(readFileSync(at(h, rel), 'utf8'));
const put = (h, rel, doc) => {
  mkdirSync(dirname(at(h, rel)), { recursive: true });
  writeFileSync(at(h, rel), typeof doc === 'string' ? doc : `${JSON.stringify(doc, null, 2)}\n`);
};
const config = (h, doc) => put(h, '.pact/config.json', { schema: 1, ...doc });
// The usage and hand-off hooks are off where a test checks the guard alone.
const NO_USAGE = { settings: { 'usage-pause': false, 'auto-compact-window': 0 } };
// No command, so no skill is asked on: the table holds the switches' rules alone.
const ON = { tools: ['cleaner'], commands: [], ...NO_USAGE };
const OFF = { tools: [], commands: [], ...NO_USAGE };
const COMMAND_MATCHER = 'run_command|manage_task|send_command_input';
const MINE = { matcher: '^Bash$', hooks: [{ type: 'command', command: 'echo mine', timeout: 5 }] };
const MY_GROUP = { PreToolUse: [{ matcher: 'run_command', hooks: [{ command: 'echo mine' }] }] };
const record = h => json(h, '.pact/install.json');
const guardEntries = h => record(h).entries.filter(e => e.key.startsWith('guard.'));
const WIN = process.platform === 'win32';
// On Windows each wrapper has a launcher beside it.
// #PACT-121 #PACT-119 C7
const GUARD_FILES = [...(WIN ? ['antigravity.cmd', 'codex.cmd'] : []), 'antigravity.mjs', 'claude.mjs', 'codex.mjs', 'env-glob.mjs', 'github-commands.mjs', 'guard.mjs', 'rules.json'].sort();
/** The hook's command run through the platform's shell: on Windows, Windows PowerShell, since Codex runs hooks under PowerShell. */
const asCodex = (command, input) => (WIN
  ? spawnSync('powershell.exe', ['-NoProfile', '-Command', command], { input, encoding: 'utf8' })
  : spawnSync('/bin/sh', ['-c', command], { input, encoding: 'utf8', env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH}` } }));
/** The hook's command run as Antigravity runs it here. */
const asAntigravity = (command, call) => (WIN
  ? spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${command}"`], { input: JSON.stringify(call), encoding: 'utf8', windowsVerbatimArguments: true })
  : spawnSync('/bin/sh', ['-c', command], { input: JSON.stringify(call), encoding: 'utf8', env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH}` } }));
const guardFiles = h => (existsSync(at(h, '.pact/guard')) ? readdirSync(at(h, '.pact/guard')).sort() : []);

/** A home with Claude Code, Codex and Antigravity found in it, the person's own hooks in the last two, and the cleaner on. */
function three(t) {
  const h = home(t);
  put(h, CODEX, { hooks: { PreToolUse: [MINE], Stop: [MINE] } });
  put(h, AG, { mine: MY_GROUP });
  config(h, ON);
  return h;
}

// #PACT-419: before its first write, the install runs the new guard once on a harmless command.
test('bad case: a guard that breaks, gives no answer or blocks a harmless command refuses the dry run and the apply, and nothing is written', async t => {
  const plants: [string, string, (text: string) => string, RegExp][] = [
    ['breaks', 'pact/guard/guard.mts', s => `${s}\nthrow new Error('planted');\n`, /^REFUSED: .* it stopped with an error\. /m],
    ['no answer', 'pact/guard/guard.mts', s => `${s}\nprocess.exit(0);\n`, /^REFUSED: .* it gave no answer\. /m],
    ['blocks', 'pact/guard/guard.mts', s => s.replace(/^(export function answerCall\(.*\{)$/m, "$1\n  return { decision: 'deny', id: 'planted-row' };"), /^REFUSED: .* it blocked the command \(rule planted-row\)\. /m],
    // The rules this install would write, so a row of the commit's own that blocks the command shows.
    ['a row blocks', 'gates/install-core.mts', s => s.replace(/^(export const GUARD_RULES: .*\[)$/m, "$1\n  deny('planted-rule', 'cleaner', 'ls', WHY_WORKTREE),"), /^REFUSED: .* it blocked the command \(rule planted-rule\)\. /m],
  ];
  const seeded = [CODEX, AG, '.pact/config.json'];
  for (const [name, rel, plant, says] of plants) {
    const repo = makeRepo(t, root => {
      const p = at(root, rel);
      const text = readFileSync(p, 'utf8');
      assert.notEqual(plant(text), text, name);
      writeFileSync(p, plant(text));
    });
    const h = three(t);
    const state = () => [listTree(h), seeded.map(f => readFileSync(at(h, f), 'utf8'))];
    const before = state();
    for (const apply of [false, true]) {
      const r = await installInProcess(repo, h, { apply });
      refused(r, says);
      assert.ok(r.stdout.includes(core.nextFor('guard-trial')), r.out);
    }
    assert.deepEqual(state(), before, name);
  }
});

// #PACT-419: each way the run can end, a slow one included, which no test waits for.
for (const [name, ran, says] of [
  ['a run cut off for time', { status: null, stdout: '', error: Object.assign(new Error(), { code: 'ETIMEDOUT' }) }, 'gave no answer'],
  ['a run that would not start', { status: null, stdout: '', error: Object.assign(new Error(), { code: 'ENOENT' }) }, 'stopped with an error'],
  ['a break after an answer', { status: 1, stdout: 'null' }, 'stopped with an error'],
  ['a block with a rule id that is not one', { status: 0, stdout: '{"decision":"ask","id":"A b"}' }, 'blocked the command.'],
] as [string, Parameters<typeof core.checkGuardTrial>[0], string][]) test(`the guard's trial run: ${name}`, () => {
  assert.throws(() => core.checkGuardTrial(ran), e => e instanceof core.Refusal && e.rule === 'guard-trial' && e.message.includes(says));
});

test('C15, C16: one apply writes the guard and merges each hook beside the person\'s, prints Codex\'s trust step, and the next run has nothing to do', async t => {
  const repo = makeRepo(t);
  const h = three(t);
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, TRUST, dry.out);
  assert.match(dry.stdout, /^\.codex\/hooks\.json: would be merged\r?\n {2}pact-guard hook: added\r?$/m, dry.out);
  assert.match(dry.stdout, /^\.gemini\/config\/hooks\.json: would be merged\r?$/m, dry.out);
  assert.match(dry.stdout, /^Guard rules \(\.pact\/guard\/rules\.json\): worktree-remove \(deny\), .*cleaner-override \(ask\), cleaner-override-mts \(ask\)\r?$/m, dry.out);
  assert.deepEqual(guardFiles(h), [], 'a dry run writes nothing');
  const r = await applyBoundInProcess(repo, h);
  passed(r);
  assert.match(r.stdout, TRUST, r.out);
  assert.deepEqual(guardFiles(h), GUARD_FILES);

  const codex = json(h, CODEX);
  assert.deepEqual(codex.hooks.Stop, [MINE]);
  assert.deepEqual(codex.hooks.PreToolUse[0], MINE);
  const [pact] = codex.hooks.PreToolUse.slice(1);
  assert.equal(codex.hooks.PreToolUse.length, 2);
  assert.deepEqual([pact.matcher, pact.hooks[0].timeout, pact.hooks[0].statusMessage], ['^Bash$', 15, 'pact-guard']);
  const ag = json(h, AG);
  assert.deepEqual(ag.mine, MY_GROUP);
  assert.deepEqual(ag['pact-guard'].PreToolUse.map(g => [g.matcher, g.hooks.length, g.hooks[0].timeout]), [[COMMAND_MATCHER, 1, 15]]);

  assert.deepEqual(guardEntries(h).map(e => [e.harness, e.path, e.key, e.value]).sort(), [['antigravity', AG, 'guard.antigravity', ag['pact-guard'].PreToolUse[0]], ['codex', CODEX, 'guard.codex', pact]], 'only the pact\'s entries are recorded');

  // The command the entry holds, run as the harness would, denies a guarded command.
  const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git worktree remove w' } });
  const command = pact.hooks[0].command;
  const run = asCodex(command, input);
  assert.equal(run.status, 2, `${run.stdout}${run.stderr}`);
  assert.match(run.stderr, /rule worktree-remove/);
  const typed = asAntigravity(ag['pact-guard'].PreToolUse[0].hooks[0].command, { toolCall: { name: 'manage_task', args: { Action: 'send_input', Input: 'git worktree remove w\n' } } });
  assert.equal(typed.status, 0, `${typed.stdout}${typed.stderr}`);
  assert.deepEqual(JSON.parse(typed.stdout), { decision: 'deny', reason: `The pact's guard blocks this command (rule worktree-remove). ${core.GUARD_RULES.find(r => r.id === 'worktree-remove').why}` });

  const again = await installInProcess(repo, h);
  passed(again);
  assert.doesNotMatch(again.stdout, TRUST, again.out);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);

  // A changed guard script is installed with the hook entry as it was, so no new trust.
  writeFileSync(join(repo, 'pact', 'guard', 'guard.mts'), `${readFileSync(join(repo, 'pact', 'guard', 'guard.mts'), 'utf8')}// changed\n`);
  commitAll(repo);
  const update = await applyBoundInProcess(repo, h);
  passed(update);
  assert.match(update.stdout, /^installed \.pact\/guard\/guard\.mjs\r?$/m, update.out);
  assert.doesNotMatch(update.stdout, TRUST, update.out);
});

test('C16: the apply backs up each hooks file it changes, and with every rule off removes only the pact\'s entry and the guard', async t => {
  const repo = sharedRepo();
  const h = three(t);
  const before = readFileSync(at(h, CODEX), 'utf8');
  const first = await applyBoundInProcess(repo, h);
  passed(first);
  const name = /backed up \d+ file\(s\) to \.pact\/backups\/(\S+)/.exec(first.stdout)[1];
  assert.equal(readFileSync(at(h, `.pact/backups/${name}/.codex/hooks.json`), 'utf8'), before);
  config(h, OFF);
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^ {2}pact-guard hook: removed\r?$/m, dry.out);
  const off = await applyBoundInProcess(repo, h);
  passed(off);
  assert.doesNotMatch(off.stdout, TRUST, off.out);
  assert.deepEqual(json(h, CODEX), { hooks: { PreToolUse: [MINE], Stop: [MINE] } });
  assert.deepEqual(json(h, AG), { mine: MY_GROUP });
  assert.deepEqual(guardEntries(h), []);
  assert.deepEqual(guardFiles(h), []);
  // The hooks come out before the files they run are deleted.
  const merged = off.stdout.indexOf(`merged ${CODEX}`);
  assert.ok(merged >= 0 && merged < off.stdout.indexOf('deleted .pact/guard/codex.mjs'), off.out);
});

test('C16: a hooks file the record doesn\'t list is merged, not refused; one that doesn\'t exist is made; a harness taken out loses only the pact\'s entry', async t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(join(h, '.codex'));
  mkdirSync(join(h, '.gemini', 'config'), { recursive: true });
  put(h, AG, { mine: MY_GROUP });
  config(h, { ...ON, ...NO_USAGE });
  passed(await applyBoundInProcess(repo, h));
  assert.equal(json(h, CODEX).hooks.PreToolUse.length, 1);
  assert.deepEqual(Object.keys(json(h, AG)), ['mine', 'pact-guard']);
  config(h, { ...ON, ...NO_USAGE, harnesses: { install: ['claude', 'antigravity'] } });
  const out = await applyBoundInProcess(repo, h);
  passed(out);
  assert.deepEqual(json(h, CODEX), {});
  assert.deepEqual(Object.keys(json(h, AG)), ['mine', 'pact-guard']);
  assert.deepEqual(guardEntries(h).map(e => e.harness), ['antigravity']);
  // With Codex out there is no hook of its to run, so no launcher for it either; GUARD_FILES holds launchers on Windows alone.
  assert.deepEqual(guardFiles(h), GUARD_FILES.filter(f => f !== 'codex.cmd'), 'no launcher for a harness with no hook');
});

test("C12: a skill that stands for the owner's answer installs no guard, and no hook of the cleaner's meets a read tool", async t => {
  const repo = sharedRepo();
  const h = three(t);
  const entry = () => json(h, AG)['pact-guard']?.PreToolUse[0];
  config(h, { tools: [], commands: ['finis'] });
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.doesNotMatch(dry.stdout, /Guard rules/, dry.out);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(entry(), undefined);
  assert.deepEqual(guardFiles(h), []);

  // With the cleaner on beside such a skill, the table holds the cleaner's rules alone, and no hook meets a read.
  config(h, { tools: ['cleaner'], commands: ['finis'] });
  const both = await installInProcess(repo, h);
  passed(both);
  assert.doesNotMatch(both.stdout, /owner-skill/, both.out);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(entry().matcher, COMMAND_MATCHER);
  assert.equal(json(h, '.pact/guard/rules.json').rules.some(r => r.skills), false);
});

// A hook written by a Linux or macOS node can't run where the home is a Windows one (a WSL node, say).
test('bad case: a node that is not Windows\'s refuses to write a guard into a Windows home', async t => {
  const repo = sharedRepo();
  const h = three(t);
  mkdirSync(at(h, 'AppData/Local'), { recursive: true });
  const before = readFileSync(at(h, CODEX), 'utf8');
  const r = await installInProcess(repo, h);
  if (WIN) {
    passed(r);
    return;
  }
  refused(r, /^REFUSED: this home holds AppData, so it is a Windows one, /m);
  assert.equal(readFileSync(at(h, CODEX), 'utf8'), before);
  assert.deepEqual(guardFiles(h), []);
  // With every rule off there is no hook to write, so the install goes on.
  config(h, OFF);
  passed(await installInProcess(repo, h));
});

test('bad case: a changed pact hook is drift, a hooks file that is not a strict JSON object refuses, and so does a list of another shape', async t => {
  const repo = sharedRepo();
  const h = three(t);
  passed(await applyBoundInProcess(repo, h));
  const codex = json(h, CODEX);
  codex.hooks.PreToolUse[1].hooks[0].timeout = 1;
  put(h, CODEX, codex);
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^ {2}\.codex\/hooks\.json \(the pact's guard hook changed since the install\)\r?$/m, dry.out);
  refused(await applyBoundInProcess(repo, h), /installed files or settings entries changed since the last install/);
  assert.deepEqual(json(h, CODEX), codex, 'nothing was written');
  for (const [text, says] of [['{ // a comment\n}', /\.codex\/hooks\.json is not a strict JSON object/], ['{"hooks": {"PreToolUse": 1}}', /is not the list the harness reads/]]) {
    const fresh = three(t);
    put(fresh, CODEX, text);
    refused(await installInProcess(repo, fresh), says);
    assert.equal(readFileSync(at(fresh, CODEX), 'utf8'), text);
    assert.deepEqual(guardFiles(fresh), []);
  }
});

// The undo steps are followed by hand, so they must allow what the guard's apply backs up (PACT-470 C4).
test('bad case: the undo steps allow each hooks file the apply backs up, one it made included', async t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(join(h, '.codex'));
  put(h, AG, { mine: MY_GROUP });
  config(h, ON);
  const r = await applyBoundInProcess(repo, h);
  passed(r);
  const name = /backed up \d+ file\(s\) to \.pact\/backups\/(\S+)/.exec(r.stdout)[1];
  const hooksFile = e => [CODEX, AG].includes(e.path);
  const listed = json(h, `.pact/backups/${name}/manifest.json`).entries.filter(hooksFile).map(e => [e.path, e.was]);
  assert.deepEqual(listed, [[CODEX, 'absent'], [AG, 'file']]);
  // The record names a hooks file under its entries, never its files.
  assert.deepEqual(record(h).files.filter(hooksFile), []);
  const undo = readFileSync(join(REPO, 'docs', 'install.md'), 'utf8').replaceAll('\r\n', '\n').split('\n## Undo an apply\n')[1].split('\n## ')[0];
  const rule = start => undo.split(/\n(?=   - |\d\. )/).find(b => b.startsWith(`   - ${start}`)).replace(/\s+/g, ' ');
  assert.match(rule('each path is in'), /\(#what-a-backup-can-list\)/);
  assert.ok(undo.includes(`\n| \`${CODEX}\`, \`${AG}\` |`), 'a row for the hooks files');
  assert.match(rule('each `was: absent` path'), /a shared file under its `entries`/);
});

test('bad case: a hooks path only the install record names is held to the same bound, under a harness that isn\'t found or that the install doesn\'t have', async t => {
  const repo = sharedRepo();
  // `codex` is a harness the pact knows and doesn't find here; `gone` is one of the owner's own, since dropped.
  for (const harness of ['codex', 'gone']) {
    const h = home(t);
    put(h, AG, { mine: MY_GROUP });
    config(h, ON);
    passed(await applyBoundInProcess(repo, h));
    assert.ok(!existsSync(join(h, '.codex')), 'Codex is not found here');
    const doc = record(h);
    doc.entries.push({ harness, path: '.ssh/hooks.json', key: 'guard.codex', value: { matcher: '^Bash$', hooks: [] }, sha256: '0'.repeat(64) });
    put(h, '.pact/install.json', doc);
    refused(await installInProcess(repo, h), /unsafe path for a hooks file: \.ssh\/hooks\.json/);
  }
});

test('bad case: a hooks file that is settings.json, or sits behind a link, refuses', async t => {
  const repo = sharedRepo();
  const shared = home(t);
  mkdirSync(join(shared, '.codex'));
  config(shared, { ...ON, harnesses: { own: [{ id: 'codex', hooks: { file: '~/.claude/Settings.json', format: 'codex' } }] } });
  refused(await installInProcess(repo, shared), /the path of settings\.json for a hooks file/);
  const linked = home(t);
  mkdirSync(join(linked, 'elsewhere'));
  mkdirSync(join(linked, '.gemini', 'config'), { recursive: true });
  // The hooks file alone sits behind the link: an agent behind it would refuse first.
  symlinkSync(join(linked, 'elsewhere'), join(linked, '.gemini', 'hooks-link'), 'junction');
  config(linked, { ...ON, harnesses: { own: [{ id: 'antigravity', hooks: { file: '~/.gemini/hooks-link/hooks.json', format: 'antigravity' } }] } });
  refused(await installInProcess(repo, linked), /path through a link for a hooks file: \.gemini\/hooks-link\/hooks\.json/);
  assert.deepEqual(readdirSync(join(linked, 'elsewhere')), []);
});

// The shell policy is the owner's: the install only removes the one line an older install wrote, and only when its record marks it.
const POLICY = '.codex/config.toml';
const POLICY_LINE = 'shell_environment_policy.ignore_default_excludes = false # the pact: secret-named variables stay out of the shells Codex starts';
/** A home that took Codex once, then a record that marks the line and a config.toml with `text`. */
async function markedHome(t, repo, text) {
  const h = home(t);
  mkdirSync(at(h, '.codex'));
  config(h, { ...OFF, harnesses: { install: ['codex'] } });
  passed(await applyBoundInProcess(repo, h));
  put(h, '.pact/install.json', { ...record(h), shellPolicy: true });
  put(h, POLICY, text);
  return h;
}

test('shell policy: a recorded pact line is removed, the rest of config.toml is kept byte for byte and backed up, and the new record drops the mark', async t => {
  const repo = sharedRepo();
  const mine = '# mine\r\nmodel = "m"\r\n\r\n[history]\r\npersistence = "none"\r\n';
  const h = await markedHome(t, repo, `${POLICY_LINE}\r\n${mine}`);
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^Codex shell policy: the pact's line would be removed; Codex's shells then get every variable$/m, dry.out);
  const applied = await applyBoundInProcess(repo, h);
  passed(applied);
  assert.match(applied.stdout, /^removed the pact's shell-policy line from \.codex\/config\.toml$/m, applied.out);
  assert.equal(readFileSync(at(h, POLICY), 'utf8'), mine);
  assert.ok(!('shellPolicy' in record(h)));
  const saved = readdirSync(at(h, '.pact/backups')).map(b => at(h, `.pact/backups/${b}/${POLICY}`)).filter(f => existsSync(f));
  assert.deepEqual(saved.map(f => readFileSync(f, 'utf8')), [`${POLICY_LINE}\r\n${mine}`]);
});

test('bad case: a recorded but edited pact line is left alone, with no drift stop and no warning', async t => {
  const repo = sharedRepo();
  const edited = `${POLICY_LINE.replace('= false', '= true')}\n[shell_environment_policy]\ninherit = "all"\n`;
  const h = await markedHome(t, repo, edited);
  const r = await applyBoundInProcess(repo, h);
  passed(r);
  assert.doesNotMatch(r.stdout, /shell policy|WARN: Codex/i, r.out);
  assert.equal(readFileSync(at(h, POLICY), 'utf8'), edited);
});

test('shell policy: taking Codex with no mark in the record leaves config.toml, the exact pact line in it included, byte for byte, prints no shell policy line, and records no shellPolicy key', async t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(at(h, '.codex'));
  config(h, { ...OFF, harnesses: { install: ['codex'] } });
  // Bad case: the very line an older install wrote, with no mark to say the pact wrote it.
  const text = `${POLICY_LINE}\n[history]\npersistence = "none"\n`;
  put(h, POLICY, text);
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.doesNotMatch(dry.stdout, /shell policy/i, dry.out);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(readFileSync(at(h, POLICY), 'utf8'), text);
  assert.ok(!('shellPolicy' in record(h)));
  // Bad case: a record now exists, and still says nothing of the line; the next run reads that as no mark, not as a mark that was never set to false.
  const again = await installInProcess(repo, h);
  passed(again);
  assert.doesNotMatch(again.stdout, /shell policy/i, again.out);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(readFileSync(at(h, POLICY), 'utf8'), text);
  assert.ok(!('shellPolicy' in record(h)));
});

// ------------------------------------------------------------ #PACT-122 #PACT-119 C8, C9, C12

const CLAUDE_SETTINGS = '.claude/settings.json';
const APP_PINS = {
  owner: { login: 'example-owner', id: 1000001 },
  apps: {
    claude: { app_id: 2000001, slug: 'example-owner-claude', bot_login: 'example-owner-claude[bot]', bot_id: 3000001 },
    codex: { app_id: 2000002, slug: 'example-owner-codex', bot_login: 'example-owner-codex[bot]', bot_id: 3000002 },
    antigravity: { app_id: 2000003, slug: 'example-owner-antigravity', bot_login: 'example-owner-antigravity[bot]', bot_id: 3000003 },
  },
};
const ALL_GUARD_FILES = [...(WIN ? ['antigravity.cmd', 'claude.cmd', 'codex.cmd'] : []), 'antigravity.mjs', 'claude.mjs', 'codex.mjs', 'env-glob.mjs', 'github-commands.mjs', 'guard.mjs', 'rules.json', 'toml.cjs'].sort();

const asClaude = (hook, input, opts: Record<string, any> = {}) => spawnSync(hook.command, hook.args, {
  input: typeof input === 'string' ? input : JSON.stringify(input),
  encoding: 'utf8',
  cwd: opts.cwd,
  env: { ...process.env, PATH: `${dirname(process.execPath)}${WIN ? ';' : ':'}${process.env.PATH ?? ''}`, ...(opts.env ?? {}) },
});

/**
 * A home with agent-identity on, the pin and Claude Code's agent gitconfig, and a gh-app-auth config for each
 * provider in `configured` (by default all three), as the owner's setup leaves them.
 */
async function seedIdentityHome(t, extraConfig = {}, extraLive = {}, configured = core.GH_ENV_PROVIDERS, h = home(t)) {
  const cfgText = core.identityGitconfigText({ userHome: h, binary: join(h, 'gh-app-auth'), app: APP_PINS.apps.claude, xdg: false });
  put(h, '.pact/github.json', APP_PINS);
  put(h, '.pact/gh-app-claude.gitconfig', cfgText);
  for (const p of configured) put(h, core.ghAppAuthConfigRel(p), 'version: "1"\n');
  if (Object.keys(extraLive).length) put(h, CLAUDE_SETTINGS, extraLive);
  config(h, { ...OFF, settings: { 'agent-identity': true, 'auto-compact-window': 0 }, ...extraConfig });
  return h;
}

function makeOwnerGitRepo(t) {
  const dir = join(home(t), 'owner-repo');
  mkdirSync(dir, { recursive: true });
  const r = spawnSync('git', ['init'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const r2 = spawnSync('git', ['remote', 'add', 'origin', 'https://github.com/example-owner/example-repo.git'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r2.status, 0, r2.stderr);
  return dir;
}

// #PACT-122 #PACT-119 C8, C9, C12
test('C8, C9, C12: three-harness identity apply installs all launchers and rules, antigravity within its cap, suppresses pin login prints, and invokes all three rendered hooks end-to-end', async t => {
  const repo = sharedRepo();
  const h = await seedIdentityHome(t, { tools: ['cleaner', 'poster'] }, { permissions: { defaultMode: 'auto' } });
  put(h, CODEX, { hooks: { PreToolUse: [MINE] } });
  put(h, AG, { mine: MY_GROUP });

  const offHome = home(t);
  put(offHome, '.pact/config.json', { schema: 1, tools: ['cleaner', 'poster'], commands: [], settings: { 'agent-identity': false, 'auto-compact-window': 0 }, harnesses: { install: ['claude', 'codex', 'antigravity'] } });
  passed(await applyBoundInProcess(repo, offHome));
  const claudeOffRules = readFileSync(at(offHome, '.claude/CLAUDE.md'));

  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^Guard rules \(\.pact\/guard\/rules\.json\): worktree-remove \(deny\), .*identity-gh-config-set \(deny\), identity-state \(deny\), identity-app-auth \(deny\), identity-token-reach \(deny\), identity-antigravity-gh \(deny\), identity-antigravity-git \(deny\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}hook PreToolUse: added\r?$/m, dry.out);
  assert.match(dry.stdout, /literal home path/, dry.out);
  // PACT-168: the switch never turns signet on, so the dry run says how.
  assert.match(dry.stdout, /^ {2}INFO: signet, the agent's password-manager tool, is off: add `signet` to tools to turn it on \(docs\/signet\.md\)\r?$/m, dry.out);
  assert.doesNotMatch(dry.stdout, /example-owner-claude|example-owner-codex|example-owner-antigravity/, dry.out);

  const applied = await applyBoundInProcess(repo, h);
  passed(applied);
  assert.doesNotMatch(applied.stdout, /example-owner-claude|example-owner-codex|example-owner-antigravity/, applied.out);
  assert.deepEqual(guardFiles(h), ALL_GUARD_FILES);

  // Antigravity's byte cap, and rendered identity guidance across Claude Code, Codex and Antigravity.
  const claudeOnText = readFileSync(at(h, '.claude/CLAUDE.md'), 'utf8');
  assert.match(claudeOnText, /Plain `gh` failing with 401 is expected/);
  assert.ok(claudeOnText.includes('`gh app-auth exec --repo github.com/<owner>/<repo> "--" gh <args>`'), 'the gh form');
  assert.doesNotMatch(claudeOffRules.toString('utf8'), /Use your pinned GitHub App|--provider/);
  assert.ok(readFileSync(at(h, '.gemini/AGENTS.md')).length <= 24000);
  const cleanerPath = `${h.replaceAll('\\', '/')}/.pact/tools/cleaner.mjs`;
  const cleanerArg = cleanerPath.includes(' ') ? `'${cleanerPath}'` : cleanerPath;
  assert.ok(readFileSync(at(h, '.gemini/AGENTS.md'), 'utf8').includes(`\`git -c "include.path=${h.replaceAll('\\', '/')}/.pact/gh-app-antigravity.gitconfig" <args>\``), 'antigravity git form');
  assert.ok(readFileSync(at(h, '.gemini/AGENTS.md'), 'utf8').includes(`- **Remove worktrees only through the cleaner,** \`node ${cleanerArg} show\``), 'antigravity literal cleaner path');
  assert.match(readFileSync(at(h, '.codex/AGENTS.md'), 'utf8'), /Plain `gh` failing with 401 is expected/);
  assert.match(readFileSync(at(h, '.codex/AGENTS.md'), 'utf8'), /Remove worktrees only through the cleaner/);

  const claudeSettings = json(h, CLAUDE_SETTINGS);
  assert.equal(claudeSettings.autoCompactWindow, undefined);
  const preGroup = claudeSettings.hooks.PreToolUse.find(g => g.matcher === 'Bash|PowerShell|Agent');
  assert.ok(preGroup, 'Claude PreToolUse group installed');
  const recHooks = record(h).entries.filter(e => e.path === CLAUDE_SETTINGS && e.key === 'hooks.PreToolUse');
  assert.equal(recHooks.length, 1);

  // The table names the providers set up; the stand-in identity step writes none of their files, so the test puts
  // each provider's agent gitconfig and the record of it and its gh-app-auth config as the step leaves them.
  assert.deepEqual(json(h, '.pact/guard/rules.json').identity, { enabled: true, posterOn: true, providers: { antigravity: true, claude: true, codex: true } });
  const sha = data => createHash('sha256').update(data).digest('hex');
  let idRecord = null;
  for (const p of core.GH_ENV_PROVIDERS) {
    const text = core.identityGitconfigText({ userHome: h, binary: at(h, 'gh-app-auth'), app: APP_PINS.apps[p], xdg: false });
    put(h, `.pact/gh-app-${p}.gitconfig`, text);
    idRecord = core.identityRecordNext(idRecord, p, { gitconfig: sha(core.identityGitconfigSplit(text).pact), config: sha(readFileSync(core.ghAppAuthConfigPath(h, p))) });
  }
  put(h, core.IDENTITY_RECORD_REL, idRecord);
  // Invoke every rendered launcher against an owner git repository, with none of this process's git or gh keys.
  const ownerDir = makeOwnerGitRepo(t);
  const claudeHook = preGroup.hooks[0];
  const noKeys = Object.fromEntries(Object.keys(process.env).filter(k => /^(?:GIT_|GH_|GCM_|GITHUB_TOKEN$)/i.test(k)).map(k => [k, undefined]));
  // A session's environment holds the keys the install wrote to settings.json.
  const ghSessionKeys = Object.fromEntries(Object.entries(claudeSettings.env ?? {}).filter(([k]) => core.IDENTITY_ENV_KEYS.includes(k)));
  assert.deepEqual(Object.keys(ghSessionKeys).sort(), [...core.IDENTITY_ENV_KEYS].sort());
  const claudeEnv = { ...noKeys, ...ghSessionKeys, HOME: h, USERPROFILE: h };
  const claudeRun = command => asClaude(claudeHook, { tool_name: 'Bash', tool_input: { command }, cwd: ownerDir }, { cwd: ownerDir, env: claudeEnv });
  for (const command of ['gh pr create -t test -b body', 'git commit -m ok']) {
    const r = claudeRun(command);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), '', command);
  }
  const ghToken = claudeRun('gh auth token');
  assert.equal(ghToken.status, 0, ghToken.stderr);
  const tokenParsed = JSON.parse(ghToken.stdout).hookSpecificOutput;
  assert.equal(tokenParsed.permissionDecision, 'deny');
  assert.match(tokenParsed.permissionDecisionReason, /identity-gh-auth-token/);
  // The state check reads the hook's own environment.
  const lost = asClaude(claudeHook, { tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: ownerDir }, { cwd: ownerDir, env: { ...claudeEnv, GIT_CONFIG_GLOBAL: '' } });
  assert.match(JSON.parse(lost.stdout).hookSpecificOutput.permissionDecisionReason, /agent identity is not as the install wrote it \(GIT_CONFIG_GLOBAL\)\. NEXT: /);

  const codexCmd = json(h, CODEX).hooks.PreToolUse.find(g => g.matcher === '^Bash$' && g.hooks?.[0]?.statusMessage === 'pact-guard').hooks[0].command;
  const codexRun = command => spawnSync(WIN ? 'powershell.exe' : '/bin/sh', WIN ? ['-NoProfile', '-Command', codexCmd] : ['-c', codexCmd], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: ownerDir, tool_input: { command } }),
    encoding: 'utf8',
    env: { ...process.env, ...noKeys, HOME: h, USERPROFILE: h, PATH: `${dirname(process.execPath)}${WIN ? ';' : ':'}${process.env.PATH ?? ''}` },
  });
  // Codex's state check reads the keys the install wrote to its config.toml.
  const codexOut = codexRun('git commit -m ok');
  assert.equal(codexOut.status, 0, `${codexOut.stdout}${codexOut.stderr}`);
  assert.equal(codexOut.stdout.trim(), '');
  const codexToken = codexRun('git credential fill');
  assert.equal(codexToken.status, 2, `${codexToken.stdout}${codexToken.stderr}`);
  assert.match(codexToken.stderr, /git credential.*NEXT: /, codexToken.stderr);

  const agCmd = json(h, AG)['pact-guard'].PreToolUse[0].hooks[0].command;
  const agOut = spawnSync(WIN ? (process.env.ComSpec ?? 'cmd.exe') : '/bin/sh', WIN ? ['/d', '/s', '/c', `"${agCmd}"`] : ['-c', agCmd], {
    input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m ok', Cwd: ownerDir } } }),
    encoding: 'utf8',
    windowsVerbatimArguments: WIN,
    env: { ...process.env, ...noKeys, HOME: h, USERPROFILE: h, PATH: `${dirname(process.execPath)}${WIN ? ';' : ':'}${process.env.PATH ?? ''}` },
  });
  assert.equal(agOut.status, 0, agOut.stderr);
  const agParsed = JSON.parse(agOut.stdout);
  // In Antigravity a bare git call is refused, naming the form that includes the agent gitconfig.
  assert.equal(agParsed.decision, 'deny', agOut.stdout);
  assert.match(agParsed.reason, /identity-antigravity-git|include\.path=/, agOut.stdout);

  // PACT-245 C5: Antigravity literal-path cleaner --override triggers force_ask, and Codex cleaner --override denies.
  const agOverride = spawnSync(WIN ? (process.env.ComSpec ?? 'cmd.exe') : '/bin/sh', WIN ? ['/d', '/s', '/c', `"${agCmd}"`] : ['-c', agCmd], {
    input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: `node '${cleanerPath}' remove --override w1=0123456789abcdef`, Cwd: ownerDir } } }),
    encoding: 'utf8',
    windowsVerbatimArguments: WIN,
    env: { ...process.env, ...noKeys, HOME: h, USERPROFILE: h, PATH: `${dirname(process.execPath)}${WIN ? ';' : ':'}${process.env.PATH ?? ''}` },
  });
  assert.equal(agOverride.status, 0, agOverride.stderr);
  assert.equal(JSON.parse(agOverride.stdout).decision, 'force_ask');

  const codexOverride = spawnSync(WIN ? 'powershell.exe' : '/bin/sh', WIN ? ['-NoProfile', '-Command', codexCmd] : ['-c', codexCmd], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: ownerDir, tool_input: { command: 'node ~/.pact/tools/cleaner.mjs remove --override w1=0123456789abcdef' } }),
    encoding: 'utf8',
    env: { ...process.env, ...noKeys, HOME: h, USERPROFILE: h, PATH: `${dirname(process.execPath)}${WIN ? ';' : ':'}${process.env.PATH ?? ''}` },
  });
  assert.equal(codexOverride.status, 2, `${codexOverride.stdout}${codexOverride.stderr}`);
  assert.match(codexOverride.stderr, /cleaner-override/, codexOverride.stderr);

  // #PACT-456: with the packages folder gone, the same hook still answers a Codex call, by the parser file beside it.
  renameSync(at(h, '.pact/deps/node_modules'), at(h, '.pact/deps/aside'));
  const [bareOk, bareToken] = [codexRun('node gates/install.mjs'), codexRun('git credential fill')];
  assert.deepEqual([bareOk.status, bareOk.stderr], [0, '']);
  assert.deepEqual([bareToken.status, bareToken.stderr], [codexToken.status, codexToken.stderr]);
  renameSync(at(h, '.pact/deps/aside'), at(h, '.pact/deps/node_modules'));

  // Re-running dry run is clean once the sibling gitconfigs are as the identity step writes them; gh-app's helper line would be replaced.
  for (const p of ['codex', 'antigravity']) put(h, `.pact/gh-app-${p}.gitconfig`, core.identityGitconfigText({ userHome: h, binary: at(h, 'gh-app-auth'), app: APP_PINS.apps[p], xdg: false }));
  assert.match((await installInProcess(repo, h)).stdout, /^Nothing to do\.\r?$/m);
});

// PACT-179 C1: signet's rules reach Claude Code's guard hook, so signet alone installs it.
test('PACT-179 C1: with signet on and agent-identity off, Claude Code gets the guard hook, its files and signet\'s rows; signet off takes them out', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const settings = { 'agent-identity': false, 'auto-compact-window': 0 };
  config(h, { tools: ['signet'], commands: [], settings });
  passed(await applyBoundInProcess(repo, h));
  assert.deepEqual((json(h, CLAUDE_SETTINGS).hooks?.PreToolUse ?? []).map(g => g.matcher), ['Bash|PowerShell|Agent']);
  assert.deepEqual(guardFiles(h), [...(WIN ? ['claude.cmd'] : []), 'antigravity.mjs', 'claude.mjs', 'codex.mjs', 'env-glob.mjs', 'github-commands.mjs', 'guard.mjs', 'rules.json'].sort());
  const table = json(h, '.pact/guard/rules.json');
  assert.ok(table.rules.some(r => r.id === 'pass-cli'), JSON.stringify(table));
  assert.equal(table.identity, undefined, 'no identity rules with agent-identity off');
  // The cleaner alone keeps Claude Code to its permission rules (S5.2): no hook, no guard files.
  config(h, { tools: ['cleaner'], commands: [], settings });
  passed(await applyBoundInProcess(repo, h));
  assert.deepEqual(json(h, CLAUDE_SETTINGS).hooks?.PreToolUse ?? [], []);
  assert.deepEqual(guardFiles(h), []);
});

// #PACT-122 #PACT-119 C8: Claude PreToolUse lifecycle stays independent of auto-compact-window, preserves user hooks, detects drift, writes before delete, and handles malformed live settings.
test('C8: Claude PreToolUse stays independent of auto-compact-window, refuses matcher drift, merges before delete, and keeps bad settings untouched', async t => {
  const repo = sharedRepo();
  const ownerHook = { type: 'command', command: 'echo owner', timeout: 5 };
  const h = await seedIdentityHome(t, { settings: { 'agent-identity': true, 'auto-compact-window': 400000 } }, {
    permissions: { defaultMode: 'auto' },
    hooks: { PreToolUse: [{ matcher: 'Edit', hooks: [ownerHook] }] },
  });
  passed(await applyBoundInProcess(repo, h));
  const afterBoth = json(h, CLAUDE_SETTINGS);
  assert.ok(afterBoth.hooks.PreCompact && afterBoth.hooks.PreToolUse.length === 2);

  // Turning auto-compact-window off keeps PreToolUse and removes PreCompact.
  config(h, { ...OFF, settings: { 'agent-identity': true, 'auto-compact-window': 0 } });
  passed(await applyBoundInProcess(repo, h));
  const afterZeroWindow = json(h, CLAUDE_SETTINGS);
  assert.equal(afterZeroWindow.hooks.PreCompact, undefined);
  assert.equal(afterZeroWindow.hooks.PreToolUse.length, 2);

  // Changing the matcher triggers drift refusal on reinstall.
  afterZeroWindow.hooks.PreToolUse[1].matcher = 'Bash';
  put(h, CLAUDE_SETTINGS, afterZeroWindow);
  const driftRes = await applyBoundInProcess(repo, h);
  refused(driftRes, /installed files or settings entries changed/);
  assert.match(driftRes.out, /hooks\.PreToolUse/);

  // Repairing drift, then turning agent-identity off with compact on preserves compact hooks and user PreToolUse hook, and merges before deleting guard files.
  afterZeroWindow.hooks.PreToolUse[1].matcher = 'Bash|PowerShell|Agent';
  put(h, CLAUDE_SETTINGS, afterZeroWindow);
  config(h, { ...OFF, settings: { 'agent-identity': false, 'auto-compact-window': 400000 } });
  const offRes = await applyBoundInProcess(repo, h);
  passed(offRes);
  const mergedIdx = offRes.stdout.indexOf('merged settings.json');
  const deletedIdx = offRes.stdout.indexOf('deleted .pact/guard/claude.mjs');
  assert.ok(mergedIdx >= 0 && deletedIdx >= 0 && mergedIdx < deletedIdx, offRes.out);
  const afterIdOff = json(h, CLAUDE_SETTINGS);
  assert.ok(afterIdOff.hooks.PreCompact);
  assert.deepEqual(afterIdOff.hooks.PreToolUse, [{ matcher: 'Edit', hooks: [ownerHook] }]);
  assert.deepEqual(guardFiles(h), []);

  // Turning agent-identity back on when live hooks is an array refuses hooks-shape before writes.
  config(h, { ...OFF, settings: { 'agent-identity': true, 'auto-compact-window': 0 } });
  put(h, CLAUDE_SETTINGS, { permissions: { defaultMode: 'auto' }, hooks: [] });
  refused(await installInProcess(repo, h), /hooks is not a JSON object/);

  // Turning agent-identity on when live settings is non-strict JSON warns and leaves settings untouched.
  const badHome = await seedIdentityHome(t);
  const corrupt = '{/* comment */ "permissions": {"defaultMode": "auto"}}';
  put(badHome, CLAUDE_SETTINGS, corrupt);
  const warnRes = await installInProcess(repo, badHome);
  passed(warnRes);
  assert.match(warnRes.stdout, /WARN: settings\.json is not a strict JSON object/);
  assert.match(warnRes.stdout, /^WARN: settings\.json is left untouched, so the agent-identity switch's env keys are not set/m, warnRes.out);
  assert.match(warnRes.stdout, /^WARN: settings\.json is left untouched, so the deny rules of agent-identity are not added;/m, warnRes.out);
  assert.equal(readFileSync(at(badHome, CLAUDE_SETTINGS), 'utf8'), corrupt);
});

// ------------------------------------------------------------ PACT-186 C1: the measured gate

const rowIds = h => json(h, '.pact/guard/rules.json').rules.map(r => r.id).filter(id => id.startsWith('identity-'));
const liveDeny = h => [...(json(h, CLAUDE_SETTINGS).permissions?.deny ?? [])];
// The rows' old Claude Code deny rules: the gh auth and --config-env patterns (retired by PACT-258) and the patterns on a name (by PACT-427).
const OLD_ROW_DENY = core.RETIRED_DENY.filter(r => !r.includes('(claude '));
const ghKeys = h => Object.keys(json(h, CLAUDE_SETTINGS).env ?? {}).filter(k => core.GH_ENV_KEYS.includes(k));

/**
 * A repo with the runner's gh environment seams planted over; the bootstrap's
 * identity step is the harness's stand-in, as in every repo it builds. The
 * settings writer throws while <home>/settings-throws exists; with `gate`, no
 * provider is set up while <home>/gate-shut is there; with `stray`, the runner
 * prints the step's line and then "stray planted" on stdout right after CHECKS
 * DONE, and the step's line on stderr right before its pass.
 */
// Shared per file for each shape: no test changes the repo it gets (PACT-326).
function ghRepo(t, { gate = false, stray = false } = {}) {
  const plant = [
    ...(gate ? ["if (io.present(join(home, 'gate-shut'))) idPlan = { providers: [], missing: [], lines: [] };"] : []),
    ...(stray ? [`{ const w = process.stdout.write.bind(process.stdout); process.stdout.write = s => { if (s === 'RESULT: pass\\n') process.stderr.write('IDENTITY: claude\\n'); return w(s === 'CHECKS DONE\\n' ? 'CHECKS DONE\\nIDENTITY: claude\\nstray planted\\n' : s); }; }`] : []),
    "writeSettings = (file, bytes) => { if (io.present(join(home, 'settings-throws'))) throw new Error('planted'); io.writeReplacing(file, bytes); };",
  ].join('\n  ');
  return sharedRepoFor(`gh gate=${gate} stray=${stray}`, root => {
    const p = join(root, 'gates', 'install-run.mts');
    const s = readFileSync(p, 'utf8');
    assert.equal(s.split('// @@TEST-GH-ENV-HOOK@@').length, 2);
    writeFileSync(p, s.replace('// @@TEST-GH-ENV-HOOK@@', () => plant));
  });
}
const NO_SESSION = { CLAUDECODE: undefined, CLAUDE_CODE_REMOTE: undefined };
/** Each identity step run, in order, as the harness's stand-in recorded it: { keys, home, userprofile, provider, script }. */
const stepRuns = h => (existsSync(at(h, 'identity-runs')) ? readFileSync(at(h, 'identity-runs'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);

// PACT-258 C1: the identity rows install with the switch for every harness, on every platform, with no env row and no
// deny rule of their own; PACT-287: agent identity is set up for Claude Code on every OS but in Claude Code cloud.
test('PACT-258 C1: the identity rows install with agent-identity on every platform and harness, with no identity-env row and no gh auth deny rule; an old install\'s rules leave in the dry run', async t => {
  const repo = ghRepo(t);
  const run = async (h, env) => {
    const dry = await installInProcess(repo, h, { env });
    passed(dry);
    passed(await applyBoundInProcess(repo, h, { env }));
    return dry;
  };
  const rows = h => {
    assert.ok(rowIds(h).includes('identity-gh-auth-token') && rowIds(h).includes('identity-git-config'), JSON.stringify(rowIds(h)));
    assert.deepEqual(rowIds(h).filter(id => id.startsWith('identity-env-')), []);
    // The install keeps permissions.deny in its own order, so both sides are sorted: agent-identity's rules, nothing else.
    assert.deepEqual(liveDeny(h).sort(), [...core.SWITCH_DENY['agent-identity']].sort());
  };
  // Under CLAUDE_CODE_REMOTE, on any platform: the rows, and no agent identity for Claude Code, said so.
  const remote = await seedIdentityHome(t);
  const dryRemote = await run(remote, { CLAUDE_CODE_REMOTE: '1', CLAUDECODE: undefined });
  assert.match(dryRemote.stdout, /^ {2}agent identity: not set up for claude \(Claude Code cloud, CLAUDE_CODE_REMOTE is set\)\r?$/m, dryRemote.out);
  assert.deepEqual(ghKeys(remote), []);
  assert.equal(existsSync(at(remote, '.pact/gh-config')), false);
  assert.equal(stepRuns(remote).length, 0);
  rows(remote);
  // Without it, on every OS: the keys. The rows are the same.
  const h = await seedIdentityHome(t);
  const dry = await run(h, NO_SESSION);
  assert.doesNotMatch(dry.stdout, /agent identity: not set up/, dry.out);
  assert.deepEqual(ghKeys(h).sort(), [...core.GH_ENV_KEYS].sort());
  rows(h);
  // An old install's row deny rules, live and recorded, each leave in the dry run, and are gone after the apply.
  const settings = json(h, CLAUDE_SETTINGS);
  settings.permissions = { ...settings.permissions, deny: OLD_ROW_DENY };
  put(h, CLAUDE_SETTINGS, settings);
  // Recorded as the install records a permission rule, in the terminal ask rule's form, under identityDeny.
  const rec = record(h);
  const kept = rec.entries.find(e => e.key === 'permissions.ask');
  assert.ok(kept && kept.sha256 === createHash('sha256').update(core.canonical(kept.value)).digest('hex'), JSON.stringify(kept));
  rec.entries.push(...OLD_ROW_DENY.map(value => ({ ...kept, key: 'permissions.deny', recordKey: 'identityDeny', value, sha256: createHash('sha256').update(core.canonical(value)).digest('hex') })));
  put(h, '.pact/install.json', rec);
  const leaving = await run(h, NO_SESSION);
  const dropped = leaving.stdout.split(/\r?\n/).filter(l => l.startsWith('  - permissions.deny: '));
  assert.equal(dropped.length, OLD_ROW_DENY.length, leaving.out);
  assert.ok(OLD_ROW_DENY.length === 32 && OLD_ROW_DENY.every(r => dropped.some(l => l.includes(r))), dropped.join('\n'));
  rows(h);
  assert.deepEqual(record(h).entries.filter(e => OLD_ROW_DENY.includes(e.value)), []);
  // Codex and Antigravity without Claude Code: the same rows, Codex's keys in its config.toml, and a table with no gh environment state.
  const two = await seedIdentityHome(t, { harnesses: { install: ['codex', 'antigravity'] } });
  put(two, CODEX, { hooks: {} });
  put(two, AG, {});
  const dryTwo = await run(two, NO_SESSION);
  assert.match(dryTwo.stdout, /^\.codex\/config\.toml: gh environment would be written\r?$/m, dryTwo.out);
  assert.match(readFileSync(at(two, '.codex/config.toml'), 'utf8'), /^GH_APP_AUTH_CONFIG = ".*\/\.pact\/gh-app-auth\/codex\.yml"$/m);
  assert.deepEqual(json(two, '.pact/guard/rules.json'), JSON.parse(core.guardTableText(core.guardRules(['agent-identity']), { enabled: true, posterOn: false, providers: { antigravity: true, codex: true } })));
  assert.ok(rowIds(two).includes('identity-gh-auth-token'));
  assert.deepEqual(stepRuns(two).map(r => r.provider), ['codex', 'antigravity']);
});

// ------------------------------------------------------------ PACT-287: agent identity through gh-app-auth, with the gate planted open

const GH_FILES = core.GH_ENV_FILES.map(([, dest]) => dest);
const envOf = h => json(h, CLAUDE_SETTINGS).env ?? {};
const recordedKeys = h => record(h).entries.filter(e => e.key.startsWith('env.')).map(e => e.key.slice(4));
// What the owner's shell holds beside KEEP: a key of their own, and gh's token, host, config and pact keys and NODE_OPTIONS, which the step never gets.
const OWNER_ENV = { PACT_TEST_OWNER_KEY: '1', GH_TOKEN: 'x', GITHUB_TOKEN: 'x', GH_ENTERPRISE_TOKEN: 'x', GITHUB_ENTERPRISE_TOKEN: 'x', GH_HOST: 'example.invalid', GH_CONFIG_DIR: '/elsewhere', PACT_GH_PROVIDER: 'codex', NODE_OPTIONS: '--no-deprecation' };
const DROPPED = /^(GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN|GITHUB_ENTERPRISE_TOKEN|GH_HOST|GH_CONFIG_DIR|PACT_GH_.*|NODE_OPTIONS)$/i;
const TOKEN = `ghp_${'Zq8'.repeat(12)}`;
const holdsPartOf = (text, secret) => [...Array(secret.length - 5).keys()].some(i => text.includes(secret.slice(i, i + 6)));
const IDENTITY_OFF = { ...OFF, settings: { 'agent-identity': false, 'auto-compact-window': 0 } };
const removedLine = rel => new RegExp(`^ {2}~/${rel.replaceAll('.', '\\.')}: would be removed\\r?$`, 'm');

// PACT-287 claims 2, 5, 12: on, the placeholder login then the keys, the step run once; drift by path or key; off, the keys then the files.
// PACT-307: the drift guard for the harness's identitySteps, so never cut as a duplicate: installInProcess runs the
// identity step as the bootstrap does: the same lines, and the same step runs with the
// same environment keys, on a pass and on a failing step.
test('PACT-307: an identity apply in this process prints and runs what the bootstrap does, on a pass and on a failing step', async t => {
  const repo = ghRepo(t, { gate: true });
  const env = { ...NO_SESSION, ...OWNER_ENV };
  const mask = (r, h) => r.stdout.replace(/\.pact\/backups\/\d{8}T\d{9}Z-/g, '.pact/backups/<time>-').replace(/^NOTE: \d+ other pact-install-\* folder\(s\).*\n/gm, '').split(h).join('<home>');
  const runs = h => stepRuns(h).map(x => ({ ...x, keys: [...x.keys].sort(), home: x.home === h, userprofile: x.userprofile === h }));
  for (const fails of [false, true]) {
    const real = await seedIdentityHome(t);
    const here = await seedIdentityHome(t);
    if (fails) for (const h of [real, here]) writeFileSync(at(h, 'identity-fails'), '');
    const a = applyBound(repo, real, { env });
    const b = await applyBoundInProcess(repo, here, { env });
    assert.equal(b.code, a.code, b.out);
    assert.equal(a.code, fails ? 1 : 0, a.out);
    assert.equal(mask(b, here), mask(a, real));
    assert.ok(stepRuns(real).length > 0, 'the step ran');
    assert.deepEqual(runs(here), runs(real));
  }
});

// PACT-210: the identity step runs as its own process from the commit's files, where the program finder has the repo's ending.
test('PACT-210: with Codex in, an identity apply plans config.toml, and each provider\'s step finds a program', async t => {
  const probe = "const { writeFileSync } = await import('node:fs'); const { pathToFileURL } = await import('node:url'); const [script, home, provider] = process.argv.slice(1); let said; try { said = (await import(pathToFileURL(script).href)).findProgram('node', process.env, process.platform) ? 'found' : 'no node on PATH'; } catch (e) { said = e.message; } writeFileSync(home + '/finder-' + provider, said);";
  const head = 'stepRun = (node, script, env, home, provider) => { ';
  const repo = makeRepo(t, root => {
    const p = join(root, 'gates', 'install.mjs');
    const s = readFileSync(p, 'utf8');
    assert.equal(s.split(head).length, 2, 'the bootstrap holds the stand-in once');
    writeFileSync(p, s.replace(head, () => `${head}spawnSync(node, ['--input-type=module', '-e', ${JSON.stringify(probe)}, script, home, provider], { env }); `));
  });
  const h = await seedIdentityHome(t);
  put(h, CODEX, { hooks: {} });
  const dry = install(repo, h, { env: NO_SESSION });
  passed(dry);
  assert.match(dry.stdout, /^\.codex\/config\.toml: gh environment would be written\r?$/m, dry.out);
  passed(applyBound(repo, h, { env: NO_SESSION }));
  assert.match(readFileSync(at(h, POLICY), 'utf8'), /GH_CONFIG_DIR/);
  for (const provider of ['claude', 'codex']) assert.equal(readFileSync(at(h, `finder-${provider}`), 'utf8'), 'found', provider);
});

test('PACT-287: agent identity writes the placeholder login and nine keys with the identity step run once, shows no path value, reports drift by name, and on off removes what it wrote and names the owner\'s steps', async t => {
  const repo = ghRepo(t, { gate: true });
  const h = await seedIdentityHome(t);
  const dry = await installInProcess(repo, h, { env: NO_SESSION });
  passed(dry);
  const configDir = core.ghConfigDir(h);
  assert.match(dry.stdout, /^Agent identity: on\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}the apply installs gh-app-auth v0\.2\.0, checks its sha256 and reads each app from GitHub, all with your own gh login, which it also finds when an agent session runs it; then it reads the helpers back\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}claude: the apply rewrites the pact part of ~\/\.pact\/gh-app-claude\.gitconfig, pins the app in ~\/\.pact\/github\.json, writes the gh-app-auth config ~\/\.pact\/gh-app-auth\/claude\.yml as one entry for all of github\.com, and records the sha256 of the pact part and of that config in ~\/\.pact\/identity\.json\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set env\.GH_CONFIG_DIR \(the pact's gh config folder\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set env\.GH_APP_AUTH_CONFIG \(the provider's gh-app-auth config\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set env\.GCM_INTERACTIVE = never\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set env\.GITHUB_ENTERPRISE_TOKEN = ""\r?$/m, dry.out);
  assert.doesNotMatch(dry.stdout, /env\.(?:PATH|PACT_GH_PROVIDER)\b/, dry.out);
  assert.ok(!dry.stdout.includes(configDir) && !dry.stdout.includes(configDir.replaceAll('/', '\\')), 'no GH_CONFIG_DIR value');
  assert.ok(!dry.stdout.includes(core.ghAppAuthConfigPath(h, 'claude')), 'no config path value');
  const applied = await applyBoundInProcess(repo, h, { env: { ...NO_SESSION, ...OWNER_ENV } });
  passed(applied);
  // The step runs with the owner's environment beyond the runner's KEEP, less gh's token, config and pact keys. In this
  // process that is the harness's copy of the bootstrap's step; the PACT-307 identity test holds it equal to the bootstrap.
  const [run] = stepRuns(h);
  assert.equal(stepRuns(h).length, 1, 'the step ran once');
  assert.equal(run.script, 'gates/install-identity.mts');
  assert.ok(run.keys.includes('PACT_TEST_OWNER_KEY'), JSON.stringify(run.keys));
  if (process.env.APPDATA !== undefined) assert.ok(run.keys.some(k => k.toUpperCase() === 'APPDATA'), JSON.stringify(run.keys));
  assert.deepEqual(run.keys.filter(k => DROPPED.test(k)), []);
  // It acts on the home the apply wrote to, --home's, not the test process's own.
  assert.deepEqual([run.home, run.userprofile, run.provider], [h, h, 'claude']);
  assert.doesNotMatch(applied.stdout, /^IDENTITY: /m, 'the step\'s line is not shown');
  assert.match(applied.stdout, /^agent identity \(claude\): planted\r?$/m, 'the step\'s own lines are shown');
  assert.match(applied.stdout, /RESULT: pass\r?\n?$/, 'the pass comes last');
  assert.match(applied.stdout, /^restart open Claude Code sessions; they keep the environment they started with\r?$/m);
  // The nine keys, each recorded.
  const env = envOf(h);
  assert.equal(env.GH_CONFIG_DIR, configDir);
  assert.equal(env.GH_APP_AUTH_CONFIG, core.ghAppAuthConfigPath(h, 'claude'));
  for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']) assert.equal(env[k], '', k);
  assert.deepEqual(recordedKeys(h).sort(), [...core.IDENTITY_ENV_KEYS].sort());
  // The placeholder login alone, and the table naming the provider set up.
  for (const [rel, text] of core.ghEnvTexts()) assert.equal(readFileSync(at(h, rel), 'utf8'), text, rel);
  assert.equal(existsSync(at(h, '.pact/gh-shim')), false);
  // PACT-287 S3.D12: the switch turns no pact tool on.
  assert.deepEqual(record(h).files.map(f => f.path).filter(p => p.startsWith('.pact/tools/')), []);
  assert.deepEqual(json(h, '.pact/guard/rules.json').identity, { enabled: true, posterOn: false, providers: { claude: true } });
  assert.match((await installInProcess(repo, h, { env: NO_SESSION })).stdout, /^Nothing to do\.\r?$/m);
  // A token-shaped hosts.yml, and a changed key, are named by path or key only.
  const hostsText = readFileSync(at(h, '.pact/gh-config/hosts.yml'), 'utf8');
  put(h, '.pact/gh-config/hosts.yml', `github.com:\n    oauth_token: ${TOKEN}\n`);
  const drifted = await installInProcess(repo, h, { env: NO_SESSION });
  assert.match(drifted.stdout, /^ {2}\.pact\/gh-config\/hosts\.yml\b/m, drifted.out);
  assert.equal(holdsPartOf(drifted.out, TOKEN), false, 'no part of the token');
  put(h, '.pact/gh-config/hosts.yml', hostsText);
  const settingsText = readFileSync(at(h, CLAUDE_SETTINGS), 'utf8');
  put(h, CLAUDE_SETTINGS, { ...json(h, CLAUDE_SETTINGS), env: { ...env, GH_TOKEN: TOKEN } });
  const keyed = await installInProcess(repo, h, { env: NO_SESSION });
  assert.match(keyed.out, /\bGH_TOKEN\b/, keyed.out);
  assert.equal(holdsPartOf(keyed.out, TOKEN), false, 'no part of the token');
  put(h, CLAUDE_SETTINGS, settingsText);
  // Off: the keys go before the files; an unknown file keeps its folder, with a WARN naming the folder only; the pin
  // and the gitconfig go; the owner's gh-app-auth steps are printed, and nothing of gh-app-auth is run.
  put(h, '.pact/gh-config/state.yml', 'x');
  config(h, IDENTITY_OFF);
  const offDry = await installInProcess(repo, h, { env: NO_SESSION });
  passed(offDry);
  assert.match(offDry.stdout, /^WARN: \.pact\/gh-config holds files the pact didn't write, so it stays when the gh environment goes\r?$/m, offDry.out);
  assert.ok(!offDry.stdout.includes('state.yml'), 'the file is not named');
  assert.match(offDry.stdout, /^Agent identity: off\r?$/m, offDry.out);
  for (const rel of ['.pact/github.json', '.pact/gh-app-claude.gitconfig']) assert.match(offDry.stdout, removedLine(rel), offDry.out);
  for (const l of core.IDENTITY_OFF_STEPS) assert.ok(offDry.stdout.includes(l), l);
  const off = await applyBoundInProcess(repo, h, { env: NO_SESSION });
  passed(off);
  assert.ok(off.stdout.indexOf('merged settings.json') < off.stdout.indexOf('deleted .pact/gh-config/hosts.yml'), off.out);
  assert.deepEqual(Object.keys(envOf(h)).filter(k => core.IDENTITY_ENV_KEYS.includes(k)), []);
  assert.deepEqual(recordedKeys(h), []);
  assert.deepEqual(liveDeny(h).filter(r => core.SWITCH_DENY['agent-identity'].includes(r) || OLD_ROW_DENY.includes(r)), []);
  assert.deepEqual(readdirSync(at(h, '.pact/gh-config')), ['state.yml']);
  for (const rel of ['.pact/github.json', '.pact/gh-app-claude.gitconfig']) assert.equal(existsSync(at(h, rel)), false, rel);
  assert.ok(existsSync(at(h, core.ghAppAuthConfigRel('claude'))), 'gh-app-auth\'s config is the owner\'s');
  assert.equal(stepRuns(h).length, 1, 'no step on off');
  // With the unknown file gone, a second on and off leaves no folder.
  rmSync(at(h, '.pact/gh-config'), { recursive: true });
  config(h, { ...IDENTITY_OFF, settings: { 'agent-identity': true, 'auto-compact-window': 0 } });
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  config(h, IDENTITY_OFF);
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  assert.equal(existsSync(at(h, '.pact/gh-config')), false);
  for (const rel of GH_FILES) assert.equal(existsSync(at(h, rel)), false, rel);
  // A failing step exits 1 after the writes, with its own REFUSED and NEXT lines.
  const failing = await seedIdentityHome(t);
  put(failing, 'identity-fails', '');
  const r = await applyBoundInProcess(repo, failing, { env: NO_SESSION });
  refused(r, /^REFUSED: agent identity \(claude\): planted\.\r?\nNEXT: planted\.\r?\nRESULT: refused\r?$/m);
  assert.doesNotMatch(r.stdout, /^RESULT: pass/m, r.out);
  assert.equal(envOf(failing).GH_CONFIG_DIR, core.ghConfigDir(failing), 'the writes stand');
  assert.equal(stepRuns(failing).length, 1);
});

// PACT-287, bad case: a first install whose identity step refuses still leaves the keys naming a gitconfig that
// exists and resets the helper list, so no helper of the system's or the owner's answers for the agent.
test('PACT-287: a refused first install leaves the agent gitconfig the keys name, and under it git\'s helper list is the reset alone', async t => {
  const repo = ghRepo(t, { gate: true });
  const h = await seedIdentityHome(t, { harnesses: { install: ['claude', 'codex'] } });
  put(h, CODEX, { hooks: {} });
  for (const p of ['claude', 'codex']) rmSync(at(h, `.pact/gh-app-${p}.gitconfig`), { force: true });
  put(h, 'identity-fails', '');
  const dry = await installInProcess(repo, h, { env: NO_SESSION });
  passed(dry);
  assert.match(dry.stdout, /^ {2}claude: the apply writes ~\/\.pact\/gh-app-claude\.gitconfig \(first the helper reset alone, before the keys that name it\)/m, dry.out);
  const r = await applyBoundInProcess(repo, h, { env: NO_SESSION });
  refused(r, /^REFUSED: agent identity \(claude\): planted\.\r?$/m);
  assert.ok(r.stdout.indexOf('wrote ~/.pact/gh-app-claude.gitconfig') < r.stdout.indexOf('merged settings.json'), r.out);
  assert.ok(r.stdout.indexOf('wrote ~/.pact/gh-app-codex.gitconfig') < r.stdout.indexOf('merged .codex/config.toml'), r.out);
  const codexGlobal = record(h).entries.find(e => e.key.endsWith('set.GIT_CONFIG_GLOBAL'))?.value;
  // A system config with a helper of its own, which the reset must clear.
  put(h, 'system.gitconfig', '[credential]\n\thelper = system-helper\n[credential "https://github.com"]\n\thelper = system-github-helper\n');
  for (const global of [envOf(h).GIT_CONFIG_GLOBAL, codexGlobal]) {
    assert.ok(typeof global === 'string' && existsSync(global), String(global));
    assert.equal(readFileSync(global, 'utf8'), core.IDENTITY_GITCONFIG_PLACEHOLDER);
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k))), GIT_CONFIG_SYSTEM: at(h, 'system.gitconfig'), GIT_CONFIG_GLOBAL: global };
    const read = spawnSync('git', ['config', '-z', '--get-regexp', '^credential\\..*helper$'], { cwd: h, env, encoding: 'utf8' });
    assert.equal(read.status, 0, read.stderr);
    const values = read.stdout.split('\0').filter(Boolean).map(e => e.split('\n'));
    // Every helper the system names comes before the reset, so the list git runs after it is empty.
    const last = values.findLastIndex(([k, v]) => k === 'credential.helper' && (v ?? '') === '');
    assert.ok(last >= 0 && values.slice(last + 1).length === 0, JSON.stringify(values));
  }
});

// PACT-186 C7, bad case: the bootstrap takes the step's line only as the runner's stdout line right before its pass.
test('PACT-287: a step line the runner prints anywhere but right before its pass on stdout runs no identity step', async t => {
  const repo = ghRepo(t, { stray: true });
  const h = await seedIdentityHome(t);
  // Under CLAUDE_CODE_REMOTE Claude Code gets no agent identity, so the runner's own step line never comes.
  const applied = applyBound(repo, h, { env: { CLAUDE_CODE_REMOTE: '1', CLAUDECODE: undefined } });
  passed(applied);
  assert.match(applied.stdout, /^stray planted\r?$/m, 'the plant ran');
  assert.equal(stepRuns(h).length, 0);
});

// PACT-186 C2, PACT-287 claim 5: an owner's own key, in any letter case, and a gh-app-auth key of their own, refuse before any write.
test('PACT-287: an owner\'s own GH_CONFIG_DIR or gh_app_auth_config, or another GH_APP_ key, in settings.json refuses, and nothing is written', async t => {
  const repo = ghRepo(t, { gate: true });
  for (const [own, says] of [
    [{ GH_CONFIG_DIR: '/mine' }, /already sets env GH_CONFIG_DIR\b/],
    [{ gh_app_auth_config: '/mine' }, /already sets env GH_APP_AUTH_CONFIG\b/],
    [{ GH_APP_TEST_KEY: 'a-value-never-shown' }, /sets env GH_APP_TEST_KEY, a gh-app-auth key the pact doesn't use/],
  ]) {
    const h = await seedIdentityHome(t, {}, { env: own });
    const before = readFileSync(at(h, CLAUDE_SETTINGS), 'utf8');
    const r = await installInProcess(repo, h, { env: NO_SESSION });
    refused(r, says);
    assert.ok(!r.out.includes('a-value-never-shown'), 'no value');
    assert.equal(readFileSync(at(h, CLAUDE_SETTINGS), 'utf8'), before);
    for (const rel of GH_FILES) assert.equal(existsSync(at(h, rel)), false, rel);
  }
});

// PACT-287: Claude Code's gh-app-auth config is required; the refusal prints the setup command first.
test('PACT-287: with no gh-app-auth config for Claude Code the install refuses, printing the setup command with the pinned owner, and writes nothing', async t => {
  const repo = ghRepo(t, { gate: true });
  const h = await seedIdentityHome(t, {}, {}, []);
  const r = await installInProcess(repo, h, { env: NO_SESSION });
  refused(r, /^REFUSED: .*Claude Code's gh-app-auth config ~\/\.pact\/gh-app-auth\/claude\.yml is missing/m);
  assert.match(r.stdout, /^setup for claude \(POSIX\): GH_APP_AUTH_CONFIG=~\/\.pact\/gh-app-auth\/claude\.yml gh app-auth setup --app-id <app id> --key-file <key file> --patterns github\.com\/example-owner\/ --name <app slug>\r?$/m, r.out);
  assert.match(r.stdout, /^NEXT: the owner runs gh-app-auth setup with the command the dry run printed, in their own terminal, or turns agent-identity off;/m, r.out);
  assert.equal(existsSync(at(h, CLAUDE_SETTINGS)), false);
});

// PACT-287 claim 4: the owner lines the install refuses below the marker, and a github.com rewrite in a file the owner's gitconfig includes.
test('PACT-287: a url section below the agent gitconfig\'s marker refuses by section name; a github.com rewrite in a file ~/.gitconfig includes is a warning', async t => {
  const repo = ghRepo(t, { gate: true });
  const h = await seedIdentityHome(t);
  const cfg = readFileSync(at(h, '.pact/gh-app-claude.gitconfig'), 'utf8');
  put(h, '.pact/gh-app-claude.gitconfig', `${cfg}[url "https://tok-never-shown@example.org/"]\n\tinsteadOf = https://github.com/\n`);
  const r = await installInProcess(repo, h, { env: NO_SESSION });
  refused(r, /holds, below its marker, url; the install refuses those there\./);
  assert.ok(!r.out.includes('tok-never-shown'), 'no subsection');
  put(h, '.pact/gh-app-claude.gitconfig', `${cfg}[credential "https://example.org"]\n\thelper = store\n`);
  put(h, 'more.gitconfig', '[url "git@github.com:"]\n\tinsteadOf = https://github.com/\n');
  put(h, '.gitconfig', `[include]\n\tpath = ${at(h, 'more.gitconfig').replaceAll('\\', '/')}\n`);
  const ok = await installInProcess(repo, h, { env: NO_SESSION });
  passed(ok);
  assert.match(ok.stdout, /^WARN: your global git config rewrites github\.com addresses \(url\.\*\.insteadOf\), so git sends those pushes another way, as you, around the app\.\r?$/m, ok.out);
});

// PACT-287: an older install's gh-app files, keys and shim go; its key folder and keys are named, never touched.
test('PACT-287: over an older install, the dry run names gh-app\'s files, its helper line, its key folder and the owner\'s key steps; the apply removes the files, the shim, the helper line and the old keys, and leaves the key folder', async t => {
  const repo = ghRepo(t, { gate: true });
  const h = await seedIdentityHome(t);
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  // What gh-app and the older install left: its two files, the shim folder, the key folder and the two old keys.
  put(h, '.pact/gh-path.json', { gh: '/usr/bin/gh' });
  put(h, '.pact/gh-app-calls.json', {});
  put(h, '.pact/gh-shim/gh', '#!/bin/sh\n');
  put(h, `${core.IDENTITY_OLD_KEY_FOLDER}/claude.pem`, 'KEY-NEVER-SHOWN');
  // The agent gitconfig as gh-app.mjs wrote it, with its helper line.
  const oldLine = `  helper = !"/usr/bin/node" "${at(h, '.pact/tools/gh-app.mjs').replaceAll('\\', '/')}" git-credential --provider claude`;
  put(h, '.pact/gh-app-claude.gitconfig', `[user]\n  name = pact-agent[bot]\n[credential "https://github.com"]\n  helper =\n${oldLine}\n`);
  const settings = json(h, CLAUDE_SETTINGS);
  settings.env = { ...settings.env, PATH: 'old-path', PACT_GH_PROVIDER: 'claude' };
  put(h, CLAUDE_SETTINGS, settings);
  const rec = record(h);
  const keyEntry = rec.entries.find(e => e.key === 'env.GH_TOKEN');
  // The shim, as the older install recorded it, so the plan deletes it as a file no longer in the copy set.
  rec.files.push({ harness: core.PACT_ID, path: '.pact/gh-shim/gh', sha256: createHash('sha256').update('#!/bin/sh\n').digest('hex') });
  rec.entries.push(...[['PATH', 'old-path'], ['PACT_GH_PROVIDER', 'claude']].map(([k, v]) => ({ ...keyEntry, key: `env.${k}`, value: v, sha256: createHash('sha256').update(core.canonical(v)).digest('hex') })));
  put(h, '.pact/install.json', rec);
  const dry = await installInProcess(repo, h, { env: NO_SESSION });
  passed(dry);
  for (const rel of core.IDENTITY_OLD_FILES) assert.match(dry.stdout, new RegExp(`^ {2}~/${rel.replaceAll('.', '\\.')}: would be removed \\(left by gh-app\\)\\r?$`, 'm'), dry.out);
  assert.match(dry.stdout, /^ {2}~\/\.local\/share\/the-pact-gh-app\/: gh-app's old key folder; the install leaves it for you\r?$/m, dry.out);
  for (const l of core.IDENTITY_OLD_KEY_STEPS) assert.ok(dry.stdout.includes(l), l);
  assert.match(dry.stdout, /^ {2}- env\.PATH\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}claude: the apply rewrites the pact part of ~\/\.pact\/gh-app-claude\.gitconfig, replacing the old gh-app helper line, /m, dry.out);
  assert.ok(!dry.out.includes('KEY-NEVER-SHOWN'));
  const applied = await applyBoundInProcess(repo, h, { env: NO_SESSION });
  passed(applied);
  for (const l of core.IDENTITY_OLD_KEY_STEPS) assert.ok(applied.stdout.includes(l), l);
  assert.ok(!readFileSync(at(h, '.pact/gh-app-claude.gitconfig'), 'utf8').includes('gh-app.mjs'), 'the old helper line is gone');
  for (const rel of core.IDENTITY_OLD_FILES) assert.equal(existsSync(at(h, rel)), false, rel);
  assert.equal(existsSync(at(h, '.pact/gh-shim')), false, 'the shim folder goes once empty');
  assert.ok(existsSync(at(h, `${core.IDENTITY_OLD_KEY_FOLDER}/claude.pem`)), 'the key folder stays');
  assert.deepEqual(['PATH', 'PACT_GH_PROVIDER'].filter(k => Object.hasOwn(envOf(h), k)), []);
  assert.deepEqual(recordedKeys(h).sort(), [...core.IDENTITY_ENV_KEYS].sort());
});

// PACT-287: a retired identity key the owner already took out of settings.json is not drift; one changed in place is.
test('PACT-287: a retired identity key already gone from settings.json is not drift, and one changed in place still is', async t => {
  const repo = ghRepo(t, { gate: true });
  const h = await seedIdentityHome(t);
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  const rec = record(h);
  const keyEntry = rec.entries.find(e => e.key === 'env.GH_TOKEN');
  rec.entries.push(...[['PATH', 'old-path'], ['PACT_GH_PROVIDER', 'claude']].map(([k, v]) => ({ ...keyEntry, key: `env.${k}`, value: v, sha256: createHash('sha256').update(core.canonical(v)).digest('hex') })));
  put(h, '.pact/install.json', rec);
  const settings = json(h, CLAUDE_SETTINGS);
  settings.env = { ...settings.env, PACT_GH_PROVIDER: 'codex' };
  delete settings.env.PATH;
  put(h, CLAUDE_SETTINGS, settings);
  const changed = await installInProcess(repo, h, { env: NO_SESSION });
  assert.match(changed.stdout, /^Drift: 1\r?\n {2}\.claude\/settings\.json env\.PACT_GH_PROVIDER \(the pact's entry changed since the install\)\r?$/m, changed.out);
  delete settings.env.PACT_GH_PROVIDER;
  put(h, CLAUDE_SETTINGS, settings);
  const gone = await installInProcess(repo, h, { env: NO_SESSION });
  passed(gone);
  assert.doesNotMatch(gone.stdout, /env\.(?:PATH|PACT_GH_PROVIDER) \(the pact's entry changed/, gone.out);
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  assert.deepEqual(['PATH', 'PACT_GH_PROVIDER'].filter(k => Object.hasOwn(envOf(h), k)), []);
});

// PACT-287 decision 253, PACT-370: off takes out what the identity step wrote for Codex and Antigravity (in both config.json and settings.json), and nothing of the owner's.
test('PACT-287 decision 253: turning agent-identity off removes Codex\'s rules file and the pact\'s Antigravity grants, and keeps the owner\'s grants', async t => {
  const repo = ghRepo(t, { gate: true });
  const h = await seedIdentityHome(t);
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  put(h, core.CODEX_IDENTITY_RULES_REL, core.codexIdentityRulesText());
  const grantsCli = core.antigravityIdentityGrants('/x/.pact/gh-app-antigravity.gitconfig');
  put(h, core.ANTIGRAVITY_CONFIG_REL, { userSettings: { globalPermissionGrants: { allow: ['read_url(github.com)', ...grantsCli, ...grantsCli.map(oldForm)] } } });
  put(h, core.AG_CLI_SETTINGS, { permissions: { allow: ['command(regex:^athanor run changed$)', ...grantsCli], deny: ['d'] }, model: 'auto' });
  // A gitconfig already gone does not stop the switch turning off.
  rmSync(at(h, '.pact/gh-app-claude.gitconfig'));
  config(h, IDENTITY_OFF);
  const dry = await installInProcess(repo, h, { env: NO_SESSION });
  passed(dry);
  assert.match(dry.stdout, removedLine(core.CODEX_IDENTITY_RULES_REL), dry.out);
  assert.match(dry.stdout, /^ {2}~\/\.gemini\/config\/config\.json: the pact's grants would be removed\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}~\/\.gemini\/antigravity-cli\/settings\.json: the pact's grants would be removed\r?$/m, dry.out);
  const off = await applyBoundInProcess(repo, h, { env: NO_SESSION });
  passed(off);
  for (const r of [dry, off]) assert.doesNotMatch(r.stdout, /still lets Antigravity/, r.out);
  assert.equal(existsSync(at(h, core.CODEX_IDENTITY_RULES_REL)), false);
  const s2 = core.antigravitySandboxReadPlan({ home: h, nodeDir: dirname(realpathSync(process.execPath)), platform: process.platform });
  assert.deepEqual(json(h, core.ANTIGRAVITY_CONFIG_REL).userSettings.globalPermissionGrants.allow, process.platform === 'win32' ? ['read_url(github.com)'] : ['read_url(github.com)', ...s2.wanted]);
  const cli = json(h, core.AG_CLI_SETTINGS);
  assert.deepEqual(cli.permissions.allow, process.platform === 'win32' ? ['command(regex:^athanor run changed$)'] : ['command(regex:^athanor run changed$)', ...s2.wanted]);
  assert.deepEqual(cli.permissions.deny, ['d']);
  assert.equal(cli.model, 'auto');
});

// #PACT-398 C7: with Antigravity taken out, its gh and git rules leave both files while agent-identity stays on.
test('PACT-398: taking Antigravity out removes the pact\'s gh and git rules from both its files, and a config.json it can\'t change is warned about', async t => {
  const repo = ghRepo(t, { gate: true });
  const h = await seedIdentityHome(t, { harnesses: { install: ['claude', 'antigravity'] } });
  mkdirSync(at(h, '.gemini/config'), { recursive: true });
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  const grants = core.antigravityIdentityGrants('/x/.pact/gh-app-antigravity.gitconfig');
  put(h, core.ANTIGRAVITY_CONFIG_REL, { userSettings: { globalPermissionGrants: { allow: ['read_url(github.com)', ...grants] } } });
  put(h, core.AG_CLI_SETTINGS, { permissions: { allow: ['read_url(github.com)', ...grants] } });
  const whole = readFileSync(at(h, core.ANTIGRAVITY_CONFIG_REL), 'utf8');
  config(h, { ...OFF, settings: { 'agent-identity': true, 'auto-compact-window': 0 }, harnesses: { install: ['claude'] } });
  writeFileSync(at(h, core.ANTIGRAVITY_CONFIG_REL), '{ not json');
  const bad = await applyBoundInProcess(repo, h, { env: NO_SESSION });
  passed(bad);
  assert.match(bad.stdout, /WARN: ~\/\.gemini\/config\/config\.json is not a plain JSON object the install reads .*, with any of the pact's allow rules in it\./, bad.out);
  // Repaired after Antigravity left the record, the file still loses the rules.
  writeFileSync(at(h, core.ANTIGRAVITY_CONFIG_REL), whole);
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  assert.deepEqual(json(h, core.ANTIGRAVITY_CONFIG_REL).userSettings.globalPermissionGrants.allow, ['read_url(github.com)']);
  assert.deepEqual(json(h, core.AG_CLI_SETTINGS).permissions.allow, ['read_url(github.com)']);
});

// PACT-370: with Antigravity allow rules and the owner's two athanor rules in settings.json,
// a second install prints "Nothing to do.", poster off removes only the poster rule from both files,
// statusLine coexists with poster, and invalid JSON in settings.json warns and leaves the file untouched.
test('PACT-370: poster rule writes to both files, keeps owner athanor rules, removes cleanly, preserves statusLine, warns on bad JSON, and a second install prints Nothing to do.', async t => {
  const repo = ghRepo(t, { gate: true });
  const h = await seedIdentityHome(t);
  mkdirSync(join(h, '.gemini', 'config'), { recursive: true });
  const athanor1 = 'command(regex:^athanor run(?: --untracked)?(?: (?:changed|check|fast|brigade|validate|plugin-test|scan))?(?: --untracked)?$)';
  const athanor2 = 'command(regex:^athanor run (?:--|\'--\'|"--") node --test [A-Za-z0-9_/-]+\\.test\\.mjs$)';
  // A rule of the owner's own on another of the pact's tools, which stays.
  const otherTool = `command(regex:^node '${h.replaceAll('\\', '/')}/\\.pact/tools/cleaner\\.mjs' show$)`;
  // The grants an install from before PACT-390 wrote, which this one replaces.
  const posterAt = dir => `${dir.replaceAll('\\', '/')}/.pact/tools/poster.mjs`;
  const posterPath = posterAt(h);
  const beforeAt = dir => `regex:^node ${posterAt(dir).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} [^;&|\`$()<>\\r\\n]+$`;
  put(h, core.AG_CLI_SETTINGS, { permissions: { allow: [athanor1, athanor2, otherTool, `command(${beforeAt(h)})`] } });
  put(h, core.ANTIGRAVITY_CONFIG_REL, { userSettings: { globalPermissionGrants: { allow: [`command(unsandboxed(${beforeAt(h)}))`] } } });
  config(h, { ...OFF, tools: ['poster'], settings: { 'usage-pause': 95, 'auto-compact-window': 0 } });
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  const [posterCli] = core.antigravityPosterGrant(posterPath);
  const s2 = core.antigravitySandboxReadPlan({ home: h, nodeDir: dirname(realpathSync(process.execPath)), platform: process.platform });
  assert.deepEqual(json(h, core.ANTIGRAVITY_CONFIG_REL).userSettings.globalPermissionGrants.allow, [posterCli, ...(process.platform === 'win32' ? [] : s2.wanted)]);
  const cliAfter = json(h, core.AG_CLI_SETTINGS);
  assert.deepEqual(cliAfter.permissions.allow, [athanor1, athanor2, otherTool, posterCli, ...(process.platform === 'win32' ? [] : s2.wanted)]);
  assert.ok(cliAfter.statusLine, 'statusLine preserved alongside poster rule');
  const second = await installInProcess(repo, h, { env: NO_SESSION });
  passed(second);
  assert.match(second.stdout, /^Nothing to do\.\r?$/m, second.out);
  // Turning poster off removes the poster rule from both files while keeping owner athanor rules.
  config(h, { ...OFF, tools: [], settings: { 'usage-pause': 95, 'auto-compact-window': 0 } });
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  assert.deepEqual(json(h, core.ANTIGRAVITY_CONFIG_REL).userSettings.globalPermissionGrants.allow, process.platform === 'win32' ? [] : s2.wanted);
  assert.deepEqual(json(h, core.AG_CLI_SETTINGS).permissions.allow, [athanor1, athanor2, otherTool, ...(process.platform === 'win32' ? [] : s2.wanted)]);
  // PACT-390: a home whose path needs quotes, where the grants are checked against the path the install gives them.
  const spaced = join(home(t), 'John Smith');
  mkdirSync(join(spaced, '.claude'), { recursive: true });
  await seedIdentityHome(t, {}, {}, core.GH_ENV_PROVIDERS, spaced);
  mkdirSync(join(spaced, '.gemini', 'config'), { recursive: true });
  put(spaced, core.AG_CLI_SETTINGS, { permissions: { allow: [`command(${beforeAt(spaced)})`] } });
  put(spaced, core.ANTIGRAVITY_CONFIG_REL, { userSettings: { globalPermissionGrants: { allow: [`command(unsandboxed(${beforeAt(spaced)}))`] } } });
  config(spaced, { ...OFF, tools: ['poster'], settings: { 'usage-pause': false, 'auto-compact-window': 0 } });
  passed(await applyBoundInProcess(repo, spaced, { env: NO_SESSION }));
  const posterRules = allow => allow.filter(core.isPosterGrant);
  assert.deepEqual(posterRules(json(spaced, core.AG_CLI_SETTINGS).permissions.allow), core.antigravityPosterGrant(posterAt(spaced)));
  assert.deepEqual(posterRules(json(spaced, core.ANTIGRAVITY_CONFIG_REL).userSettings.globalPermissionGrants.allow), core.antigravityPosterGrant(posterAt(spaced)));
  // Invalid JSON in settings.json during main install (with usage-pause never recorded on this file) warns and leaves it untouched.
  const hBad = await seedIdentityHome(t);
  mkdirSync(join(hBad, '.gemini', 'config'), { recursive: true });
  config(hBad, { ...OFF, tools: ['poster'], settings: { 'usage-pause': false, 'auto-compact-window': 0 } });
  put(hBad, core.AG_CLI_SETTINGS, '{ not json');
  const badDry = await installInProcess(repo, hBad, { env: NO_SESSION });
  passed(badDry);
  assert.match(badDry.stdout, /WARN: .*antigravity-cli\/settings\.json is not a valid JSON object/, badDry.out);
  assert.equal(readFileSync(at(hBad, core.AG_CLI_SETTINGS), 'utf8'), '{ not json');
});

// PACT-370 (decision 805): a dangling symlink at settings.json must warn and stay untouched on dry run and apply.
test('PACT-370: a dangling symlink at settings.json warns and stays untouched on dry run and apply', async t => {
  const repo = ghRepo(t, { gate: true });
  const h = await seedIdentityHome(t);
  mkdirSync(join(h, '.gemini', 'config'), { recursive: true });
  const cliDir = join(h, '.gemini', 'antigravity-cli');
  const cliPath = at(h, core.AG_CLI_SETTINGS);
  mkdirSync(cliDir, { recursive: true });
  let linked = false;
  try {
    symlinkSync(join(h, 'does-not-exist.json'), cliPath);
    linked = true;
  } catch {
    linked = false;
  }
  if (!linked) return t.skip('symlinks are not permitted on this host');
  config(h, { ...OFF, tools: ['poster'], settings: { 'usage-pause': false, 'auto-compact-window': 0 } });
  const dry = await installInProcess(repo, h, { env: NO_SESSION });
  passed(dry);
  assert.match(dry.stdout, /WARN: .*antigravity-cli\/settings\.json is not a valid JSON object/, dry.out);
  assert.equal(lstatSync(cliPath).isSymbolicLink(), true, 'dangling symlink kept after dry run');
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  assert.equal(lstatSync(cliPath).isSymbolicLink(), true, 'dangling symlink kept after apply');
  assert.equal(existsSync(join(h, 'does-not-exist.json')), false, 'dangling target not created');
});

// PACT-350 C1, C2: Codex runs the cleaner's show, and nothing else of it, outside its sandbox while the cleaner is on.
test('PACT-350: with the cleaner on and Codex in, the apply writes a rules file that allows show alone, in the form Codex\'s rules give; with Codex out or the cleaner off, it goes', async t => {
  const repo = makeRepo(t);
  const h = three(t);
  const rel = core.CODEX_CLEANER_RULES_REL;
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^ {2}~\/\.codex\/rules\/pact-cleaner\.rules: would be written/m, dry.out);
  assert.equal(existsSync(at(h, rel)), false, 'a dry run writes nothing');
  passed(await applyBoundInProcess(repo, h));
  const text = readFileSync(at(h, rel), 'utf8');
  const path = `${h.replaceAll('\\', '/')}/.pact/tools/cleaner.mjs`;
  assert.deepEqual([...text.matchAll(/^ {4}pattern = (.+),$/gm)].map(m => JSON.parse(m[1])), [['node', path, 'show']]);
  assert.deepEqual([...text.matchAll(/^ {4}decision = (.+),$/gm)].map(m => JSON.parse(m[1])), ['allow']);
  // Codex reads a path to any file named node as node, unless the file says which paths count.
  assert.deepEqual([...text.matchAll(/^host_executable\(name = "node", paths = (.+)\)$/gm)].map(m => JSON.parse(m[1])), [[realpathSync(process.execPath)]]);
  const rules = readFileSync(at(h, '.codex/AGENTS.md'), 'utf8');
  assert.ok([path, `'${path}'`].some(p => rules.includes(`node ${p} show`)), 'the rules line gives the form the rule allows');
  const again = await installInProcess(repo, h);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);
  writeFileSync(at(h, rel), text.replace('"show"]', '"remove"]'));
  const edited = await installInProcess(repo, h);
  assert.match(edited.stdout, /^ {2}~\/\.codex\/rules\/pact-cleaner\.rules: would be written/m, edited.out);
  assert.doesNotMatch(edited.stdout, /^Nothing to do\./m, edited.out);
  writeFileSync(at(h, rel), text);

  config(h, { ...ON, harnesses: { install: ['claude', 'antigravity'] } });
  const out = await installInProcess(repo, h);
  assert.match(out.stdout, removedLine(rel), out.out);
  config(h, OFF);
  const off = await installInProcess(repo, h);
  assert.match(off.stdout, removedLine(rel), off.out);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(existsSync(at(h, rel)), false);
});

// PACT-350: a rules folder that is a link is neither written through nor removed through, and the install says so both ways.
test('PACT-350: with Codex\'s rules folder a link, the cleaner\'s rules file is not written, and one left there is named when the cleaner goes off', async t => {
  const repo = makeRepo(t);
  const h = three(t);
  const rel = core.CODEX_CLEANER_RULES_REL;
  const elsewhere = join(h, 'elsewhere');
  mkdirSync(elsewhere);
  mkdirSync(at(h, '.codex'), { recursive: true });
  symlinkSync(elsewhere, at(h, '.codex/rules'), process.platform === 'win32' ? 'junction' : 'dir');
  const on = await applyBoundInProcess(repo, h);
  passed(on);
  assert.match(on.stdout, /^WARN: ~\/\.codex\/rules\/pact-cleaner\.rules is not written/m, on.out);
  assert.equal(existsSync(join(elsewhere, 'pact-cleaner.rules')), false);

  writeFileSync(join(elsewhere, 'pact-cleaner.rules'), 'left\n');
  config(h, OFF);
  const off = await applyBoundInProcess(repo, h);
  passed(off);
  assert.match(off.stdout, /^WARN: ~\/\.codex\/rules\/pact-cleaner\.rules is not removed.*delete it by hand/m, off.out);
  assert.equal(readFileSync(join(elsewhere, 'pact-cleaner.rules'), 'utf8'), 'left\n');
});

// PACT-186 C20: an apply stopped between the file and key steps never leaves GH_CONFIG_DIR naming a missing hosts.yml.
test('PACT-186 C20: with the settings writer throwing, on and off, settings.json never names a GH_CONFIG_DIR whose hosts.yml is missing', async t => {
  const repo = ghRepo(t, { gate: true });
  const h = await seedIdentityHome(t);
  const holds = () => {
    const named = existsSync(at(h, CLAUDE_SETTINGS)) ? envOf(h).GH_CONFIG_DIR : undefined;
    return named === undefined || existsSync(at(h, '.pact/gh-config/hosts.yml'));
  };
  put(h, 'settings-throws', '');
  assert.equal((await applyBoundInProcess(repo, h, { env: NO_SESSION })).code, 1);
  assert.ok(holds(), 'on, stopped');
  assert.ok(existsSync(at(h, '.pact/gh-config/hosts.yml')), 'the files are written before the keys');
  rmSync(at(h, 'settings-throws'));
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  assert.equal(envOf(h).GH_CONFIG_DIR, core.ghConfigDir(h));
  // Off with agent-identity still on, the gate shut: the guard hook stays, so only the gh environment's order puts the keys first.
  put(h, 'settings-throws', '');
  put(h, 'gate-shut', '');
  assert.equal((await applyBoundInProcess(repo, h, { env: NO_SESSION })).code, 1);
  assert.ok(holds(), 'off, stopped');
  assert.ok(existsSync(at(h, '.pact/gh-config/hosts.yml')), 'the files stay until the keys are gone');
  rmSync(at(h, 'settings-throws'));
  const off = await applyBoundInProcess(repo, h, { env: NO_SESSION });
  passed(off);
  assert.ok(off.stdout.indexOf('merged settings.json') < off.stdout.indexOf('deleted .pact/gh-config/hosts.yml'), off.out);
  assert.deepEqual(ghKeys(h), []);
  assert.ok(holds());
});

// ------------------------------------------------------------ PACT-254 T4: Codex's keys

const CODEX_CONFIG = '.codex/config.toml';
const withCodex = { harnesses: { install: ['claude', 'codex'] } };

// PACT-254 S5.2, C6, C7: Codex's keys in config.toml, recorded; each provider's step once; off takes out only its keys.
test('PACT-254 S5.2, C6: with Claude Code and Codex taken, the apply writes Codex\'s keys after the owner\'s config.toml bytes, keeps its mode, records them and runs each provider\'s step once; a changed key refuses; off restores the file', async t => {
  const repo = ghRepo(t);
  const h = await seedIdentityHome(t, withCodex);
  put(h, CODEX, { hooks: {} });
  const owner = '# mine\nmodel = "x"\n\n[tui]\ntheme = "dark"\n';
  put(h, CODEX_CONFIG, owner);
  if (!WIN) chmodSync(at(h, CODEX_CONFIG), 0o600);
  const dry = await installInProcess(repo, h, { env: NO_SESSION });
  passed(dry);
  assert.match(dry.stdout, /^\.codex\/config\.toml: gh environment would be written\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set shell_environment_policy\.set\.GH_APP_AUTH_CONFIG \(the provider's gh-app-auth config\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set allow_login_shell = false \(no login shell, so no profile runs after these keys\)\r?$/m, dry.out);
  // The gitconfig's path holds the owner's home: named, never printed, as in Claude Code's block.
  assert.match(dry.stdout, /^ {2}set shell_environment_policy\.set\.GIT_CONFIG_GLOBAL \(the agent gitconfig\)\r?$/m, dry.out);
  assert.ok(!dry.stdout.includes(core.identityGitconfigPath(h, 'codex')), 'no gitconfig path');
  assert.match(dry.stdout, /^ {2}codex: the apply writes ~\/\.pact\/gh-app-codex\.gitconfig \(first the helper reset alone, before the keys that name it\), pins the app in ~\/\.pact\/github\.json, writes the gh-app-auth config ~\/\.pact\/gh-app-auth\/codex\.yml as one entry for all of github\.com, and records the sha256 of the pact part and of that config in ~\/\.pact\/identity\.json\r?$/m, dry.out);
  const applied = await applyBoundInProcess(repo, h, { env: NO_SESSION });
  passed(applied);
  const text = readFileSync(at(h, CODEX_CONFIG), 'utf8');
  // PACT-260: the login line goes before the owner's first header, the table after their bytes.
  assert.ok(text.startsWith(`${owner.replace('[tui]', 'allow_login_shell = false\n[tui]')}\n[shell_environment_policy.set]\n`), text);
  for (const [k, v] of core.identityEnvWanted(h, 'codex')) assert.ok(text.includes(`\n${k} = ${core.tomlString(v)}\n`), k);
  if (!WIN) assert.equal(statSync(at(h, CODEX_CONFIG)).mode & 0o777, 0o600, 'the mode is kept');
  // #PACT-456: the guard's parser file is recorded, and goes with the guard below.
  assert.ok(record(h).files.some(f => f.path === '.pact/guard/toml.cjs'));
  assert.deepEqual(record(h).entries.filter(core.isCodexEnvEntry).map(e => e.key.split('.').at(-1)).sort(), [...core.IDENTITY_ENV_KEYS, core.CODEX_LOGIN_KEY].sort());
  assert.ok(record(h).entries.filter(core.isCodexEnvEntry).every(e => e.harness === 'codex'), 'C7: status reads these entries as Codex\'s');
  assert.deepEqual(stepRuns(h).map(r => r.provider), ['claude', 'codex']);
  assert.match(applied.stdout, /^restart open Claude Code and Codex sessions; they keep the environment they started with\r?$/m, applied.out);
  assert.match((await installInProcess(repo, h, { env: NO_SESSION })).stdout, /^Nothing to do\.\r?$/m);
  // C6: a recorded key the owner changed since is theirs, and the dry run refuses naming the key only.
  const secret = `ghp_${'Zq8'.repeat(12)}`;
  put(h, CODEX_CONFIG, text.replace('GH_TOKEN = ""', `GH_TOKEN = "${secret}"`));
  const conflict = await installInProcess(repo, h, { env: NO_SESSION });
  refused(conflict, /already sets shell_environment_policy\.set\.GH_TOKEN;/);
  assert.match(conflict.stdout, /^NEXT: take the setting the line names out of ~\/\.codex\/config\.toml's \[shell_environment_policy\.set\] table/m, conflict.out);
  assert.equal(holdsPartOf(conflict.out, secret), false, 'no part of the value');
  // A gh-app-auth key of the owner's own in Codex's table refuses by name.
  put(h, CODEX_CONFIG, text.replace('GH_TOKEN = ""', 'GH_TOKEN = ""\nGH_APP_TEST_KEY = "x"'));
  refused(await installInProcess(repo, h, { env: NO_SESSION }), /GH_APP_TEST_KEY/);
  put(h, CODEX_CONFIG, text);
  if (!WIN) chmodSync(at(h, CODEX_CONFIG), 0o600);
  // Off: Codex's keys go before the files, and the owner's bytes and mode stay.
  config(h, { ...IDENTITY_OFF, ...withCodex });
  const off = await applyBoundInProcess(repo, h, { env: NO_SESSION });
  passed(off);
  assert.equal(readFileSync(at(h, CODEX_CONFIG), 'utf8'), owner);
  if (!WIN) assert.equal(statSync(at(h, CODEX_CONFIG)).mode & 0o777, 0o600);
  assert.ok(off.stdout.indexOf('merged .codex/config.toml') >= 0 && off.stdout.indexOf('merged .codex/config.toml') < off.stdout.indexOf('deleted .pact/gh-config/hosts.yml'), off.out);
  assert.deepEqual(record(h).entries.filter(core.isCodexEnvEntry), []);
  assert.equal(stepRuns(h).length, 2, 'no step on off');
  assert.deepEqual(guardFiles(h), []);
});

// PACT-287: with no gh-app-auth config for Codex, its agent identity is left out, with the setup command.
test('PACT-287: with no gh-app-auth config for Codex, the dry run says so with the setup command, and nothing of Codex\'s keys is written', async t => {
  const repo = ghRepo(t);
  const h = await seedIdentityHome(t, withCodex, {}, ['claude']);
  put(h, CODEX, { hooks: {} });
  const dry = await installInProcess(repo, h, { env: NO_SESSION });
  passed(dry);
  assert.match(dry.stdout, /^ {2}agent identity: not set up for codex \(no gh-app-auth config at ~\/\.pact\/gh-app-auth\/codex\.yml; the setup command below makes one\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}setup for codex \(PowerShell\): \$env:GH_APP_AUTH_CONFIG = "\$HOME\/\.pact\/gh-app-auth\/codex\.yml"; gh app-auth setup .* --patterns github\.com\/example-owner\/ .*; Remove-Item Env:GH_APP_AUTH_CONFIG\r?$/m, dry.out);
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  assert.equal(existsSync(at(h, CODEX_CONFIG)), false);
  assert.deepEqual(stepRuns(h).map(r => r.provider), ['claude']);
});

// PACT-281, PACT-287: Antigravity alone: the placeholder login, the step, and clean-up on off; with no config, the setup command.
test('PACT-287: with Antigravity taken and set up, the apply writes the placeholder login and runs its step; off cleans up; with no config it prints the setup command', async t => {
  const repo = ghRepo(t);
  const h = await seedIdentityHome(t, { harnesses: { install: ['antigravity'] } });
  put(h, AG, {});
  const dry = await installInProcess(repo, h, { env: NO_SESSION });
  passed(dry);
  assert.match(dry.stdout, /^ {2}antigravity: the apply writes ~\/\.pact\/gh-app-antigravity\.gitconfig, pins the app in ~\/\.pact\/github\.json, writes the gh-app-auth config ~\/\.config\/gh\/extensions\/gh-app-auth\/config\.yml as one entry for all of github\.com, and records the sha256 of the pact part and of that config in ~\/\.pact\/identity\.json\r?$/m, dry.out);
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  for (const [, dest] of core.GH_ENV_FILES) assert.ok(existsSync(at(h, dest)), `${dest} exists`);
  assert.deepEqual(json(h, '.pact/guard/rules.json').identity, { enabled: true, posterOn: false, providers: { antigravity: true } });
  assert.deepEqual(stepRuns(h).map(r => r.provider), ['antigravity']);
  const again = await installInProcess(repo, h, { env: { ...NO_SESSION, CLAUDECODE: '1' } });
  passed(again);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m);
  put(h, '.pact/config.json', { ...json(h, '.pact/config.json'), settings: { 'agent-identity': false } });
  passed(await applyBoundInProcess(repo, h, { env: NO_SESSION }));
  for (const [, dest] of core.GH_ENV_FILES) assert.ok(!existsSync(at(h, dest)), `${dest} removed`);
  for (const dir of core.GH_ENV_FOLDERS) assert.ok(!existsSync(at(h, dir)), `${dir} removed`);
  assert.ok(!existsSync(at(h, '.pact/guard/rules.json')), 'guard table removed when no switch stays on');
  // With no config at gh-app-auth's default path: the line and the command, with no variable, and nothing written.
  const u = await seedIdentityHome(t, { harnesses: { install: ['antigravity'] } }, {}, []);
  put(u, AG, {});
  const uDry = await installInProcess(repo, u, { env: NO_SESSION });
  passed(uDry);
  assert.match(uDry.stdout, /^ {2}agent identity: not set up for antigravity \(no gh-app-auth config at ~\/\.config\/gh\/extensions\/gh-app-auth\/config\.yml;/m, uDry.out);
  assert.match(uDry.stdout, /^ {2}setup for antigravity: gh app-auth setup /m, uDry.out);
  passed(await applyBoundInProcess(repo, u, { env: NO_SESSION }));
  assert.equal(stepRuns(u).length, 0);
  for (const [, dest] of core.GH_ENV_FILES) assert.ok(!existsSync(at(u, dest)), `no ${dest}`);
});
