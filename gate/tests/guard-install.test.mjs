// The guard through the install: the files and hooks one apply
// writes into Codex and Antigravity, the trust step it prints, the person's
// own hooks it keeps, drift, and taking the guard out again (PACT-105 C15, C16). The
// guard itself, run through the hook's command, is in guard.test.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import * as core from '../install-core.mjs';
import { applyBound, basePath, commitAll, home, install, makeRepo, passed, refused, sharedRepo } from './install-harness.mjs';
import { REPO } from './text.mjs';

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
// No command, so no skill is asked on: the table holds the switches' rules alone.
const ON = { tools: ['cleaner'], commands: [] };
// The usage hook is off where a test checks the guard alone; C15 has both on.
const NO_USAGE = { settings: { 'usage-pause': false } };
const OFF = { tools: [], commands: [], ...NO_USAGE };
const COMMAND_MATCHER = 'run_command|manage_task|send_command_input';
const MINE = { matcher: '^Bash$', hooks: [{ type: 'command', command: 'echo mine', timeout: 5 }] };
const MY_GROUP = { PreToolUse: [{ matcher: 'run_command', hooks: [{ command: 'echo mine' }] }] };
const record = h => json(h, '.pact/install.json');
const guardEntries = h => record(h).entries.filter(e => e.key.startsWith('guard.'));
const WIN = process.platform === 'win32';
// On Windows each wrapper has a launcher beside it.
// #PACT-121 #PACT-119 C7
const GUARD_FILES = [...(WIN ? ['antigravity.cmd', 'codex.cmd'] : []), 'antigravity.mjs', 'claude.mjs', 'codex.mjs', 'guard.mjs', 'rules.json'].sort();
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

test('C15, C16: one apply writes the guard and merges each hook beside the person\'s, prints Codex\'s trust step, and the next run has nothing to do', t => {
  const repo = makeRepo(t);
  const h = three(t);
  const dry = install(repo, h);
  passed(dry);
  assert.match(dry.stdout, TRUST, dry.out);
  assert.match(dry.stdout, /^\.codex\/hooks\.json: would be merged\r?\n {2}pact-guard hook: added\r?$/m, dry.out);
  assert.match(dry.stdout, /^\.gemini\/config\/hooks\.json: would be merged\r?$/m, dry.out);
  assert.match(dry.stdout, /^Guard rules \(\.pact\/guard\/rules\.json\): worktree-remove \(deny\), .*cleaner-override \(ask\)\r?$/m, dry.out);
  assert.deepEqual(guardFiles(h), [], 'a dry run writes nothing');
  const r = applyBound(repo, h);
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

  const again = install(repo, h);
  passed(again);
  assert.doesNotMatch(again.stdout, TRUST, again.out);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);

  // A changed guard script is installed with the hook entry as it was, so no new trust.
  writeFileSync(join(repo, 'pact', 'guard', 'guard.mjs'), `${readFileSync(join(repo, 'pact', 'guard', 'guard.mjs'), 'utf8')}// changed\n`);
  commitAll(repo);
  const update = applyBound(repo, h);
  passed(update);
  assert.match(update.stdout, /^installed \.pact\/guard\/guard\.mjs\r?$/m, update.out);
  assert.doesNotMatch(update.stdout, TRUST, update.out);
});

test('C16: the apply backs up each hooks file it changes, and with every rule off removes only the pact\'s entry and the guard', t => {
  const repo = sharedRepo();
  const h = three(t);
  const before = readFileSync(at(h, CODEX), 'utf8');
  const first = applyBound(repo, h);
  passed(first);
  const name = /backed up \d+ file\(s\) to \.pact\/backups\/(\S+)/.exec(first.stdout)[1];
  assert.equal(readFileSync(at(h, `.pact/backups/${name}/.codex/hooks.json`), 'utf8'), before);
  config(h, OFF);
  const dry = install(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^ {2}pact-guard hook: removed\r?$/m, dry.out);
  const off = applyBound(repo, h);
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

test('C16: a hooks file the record doesn\'t list is merged, not refused; one that doesn\'t exist is made; a harness taken out loses only the pact\'s entry', t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(join(h, '.codex'));
  mkdirSync(join(h, '.gemini', 'config'), { recursive: true });
  put(h, AG, { mine: MY_GROUP });
  config(h, { ...ON, ...NO_USAGE });
  passed(applyBound(repo, h));
  assert.equal(json(h, CODEX).hooks.PreToolUse.length, 1);
  assert.deepEqual(Object.keys(json(h, AG)), ['mine', 'pact-guard']);
  config(h, { ...ON, ...NO_USAGE, harnesses: { install: ['claude', 'antigravity'] } });
  const out = applyBound(repo, h);
  passed(out);
  assert.deepEqual(json(h, CODEX), {});
  assert.deepEqual(Object.keys(json(h, AG)), ['mine', 'pact-guard']);
  assert.deepEqual(guardEntries(h).map(e => e.harness), ['antigravity']);
  // With Codex out there is no hook of its to run, so no launcher for it either; GUARD_FILES holds launchers on Windows alone.
  assert.deepEqual(guardFiles(h), GUARD_FILES.filter(f => f !== 'codex.cmd'), 'no launcher for a harness with no hook');
});

test("C12: a skill that stands for the owner's answer installs no guard, and no hook of the cleaner's meets a read tool", t => {
  const repo = sharedRepo();
  const h = three(t);
  const entry = () => json(h, AG)['pact-guard']?.PreToolUse[0];
  config(h, { tools: [], commands: ['finis'] });
  const dry = install(repo, h);
  passed(dry);
  assert.doesNotMatch(dry.stdout, /Guard rules/, dry.out);
  passed(applyBound(repo, h));
  assert.equal(entry(), undefined);
  assert.deepEqual(guardFiles(h), []);

  // With the cleaner on beside such a skill, the table holds the cleaner's rules alone, and no hook meets a read.
  config(h, { tools: ['cleaner'], commands: ['finis'] });
  const both = install(repo, h);
  passed(both);
  assert.doesNotMatch(both.stdout, /owner-skill/, both.out);
  passed(applyBound(repo, h));
  assert.equal(entry().matcher, COMMAND_MATCHER);
  assert.equal(json(h, '.pact/guard/rules.json').rules.some(r => r.skills), false);
});

test('with no rule on, no guard file or hook is written', t => {
  const repo = sharedRepo();
  const h = three(t);
  config(h, OFF);
  const before = readFileSync(at(h, CODEX), 'utf8');
  const r = applyBound(repo, h);
  passed(r);
  assert.doesNotMatch(r.stdout, TRUST, r.out);
  assert.equal(readFileSync(at(h, CODEX), 'utf8'), before);
  assert.deepEqual(guardFiles(h), []);
});

// A hook written by a Linux or macOS node can't run where the home is a Windows one (a WSL node, say).
test('bad case: a node that is not Windows\'s refuses to write a guard into a Windows home', t => {
  const repo = sharedRepo();
  const h = three(t);
  mkdirSync(at(h, 'AppData/Local'), { recursive: true });
  const before = readFileSync(at(h, CODEX), 'utf8');
  const r = install(repo, h);
  if (WIN) {
    passed(r);
    return;
  }
  refused(r, /^REFUSED: this home holds AppData, so it is a Windows one, /m);
  assert.equal(readFileSync(at(h, CODEX), 'utf8'), before);
  assert.deepEqual(guardFiles(h), []);
  // With every rule off there is no hook to write, so the install goes on.
  config(h, OFF);
  passed(install(repo, h));
});

test('bad case: a changed pact hook is drift, a hooks file that is not a strict JSON object refuses, and so does a list of another shape', t => {
  const repo = sharedRepo();
  const h = three(t);
  passed(applyBound(repo, h));
  const codex = json(h, CODEX);
  codex.hooks.PreToolUse[1].hooks[0].timeout = 1;
  put(h, CODEX, codex);
  const dry = install(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^ {2}\.codex\/hooks\.json \(the pact's guard hook changed since the install\)\r?$/m, dry.out);
  refused(applyBound(repo, h), /installed files or settings entries changed since the last install/);
  assert.deepEqual(json(h, CODEX), codex, 'nothing was written');
  for (const [text, says] of [['{ // a comment\n}', /\.codex\/hooks\.json is not a strict JSON object/], ['{"hooks": {"PreToolUse": 1}}', /is not the list the harness reads/]]) {
    const fresh = three(t);
    put(fresh, CODEX, text);
    refused(install(repo, fresh), says);
    assert.equal(readFileSync(at(fresh, CODEX), 'utf8'), text);
    assert.deepEqual(guardFiles(fresh), []);
  }
});

// The undo steps are followed by hand, so they must allow what the guard's apply backs up.
test('bad case: the undo steps allow each hooks file the apply backs up, one it made included', t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(join(h, '.codex'));
  put(h, AG, { mine: MY_GROUP });
  config(h, ON);
  const r = applyBound(repo, h);
  passed(r);
  const name = /backed up \d+ file\(s\) to \.pact\/backups\/(\S+)/.exec(r.stdout)[1];
  const hooksFile = e => [CODEX, AG].includes(e.path);
  const listed = json(h, `.pact/backups/${name}/manifest.json`).entries.filter(hooksFile).map(e => [e.path, e.was]);
  assert.deepEqual(listed, [[CODEX, 'absent'], [AG, 'file']]);
  // The record names a hooks file under its entries, never its files.
  assert.deepEqual(record(h).files.filter(hooksFile), []);
  const undo = readFileSync(join(REPO, 'docs', 'install.md'), 'utf8').replaceAll('\r\n', '\n').split('\n## Undo an apply\n')[1].split('\n## ')[0];
  const rule = start => undo.split(/\n(?=   - |\d\. )/).find(b => b.startsWith(`   - ${start}`)).replace(/\s+/g, ' ');
  assert.match(rule('each path is under'),/hooks file \(`~\/\.codex\/hooks\.json`, `~\/\.gemini\/config\/hooks\.json`/);
  assert.match(rule('each `was: absent` path'), /a hooks file under its `entries`/);
});

test('bad case: a hooks path only the install record names is held to the same bound, under a harness that isn\'t found or that the install doesn\'t have', t => {
  const repo = sharedRepo();
  // `codex` is a harness the pact knows and doesn't find here; `gone` is one of the owner's own, since dropped.
  for (const harness of ['codex', 'gone']) {
    const h = home(t);
    put(h, AG, { mine: MY_GROUP });
    config(h, ON);
    passed(applyBound(repo, h));
    assert.ok(!existsSync(join(h, '.codex')), 'Codex is not found here');
    const doc = record(h);
    doc.entries.push({ harness, path: '.ssh/hooks.json', key: 'guard.codex', value: { matcher: '^Bash$', hooks: [] }, sha256: '0'.repeat(64) });
    put(h, '.pact/install.json', doc);
    refused(install(repo, h), /unsafe path for a hooks file: \.ssh\/hooks\.json/);
  }
});

test('bad case: a commit that holds a guard table or an unknown guard file, or lacks one, installs nothing', t => {
  for (const [mutate, says] of [
    [root => writeFileSync(join(root, 'pact', 'guard', 'rules.json'), '{"rules": []}\n'), /guard-file-name/],
    [root => writeFileSync(join(root, 'pact', 'guard', 'other.mjs'), '// other\n'), /guard-file-name/],
    // A missing guard file is refused only where the guard installs.
    [root => rmSync(join(root, 'pact', 'guard', 'codex.mjs')), /guard-not-in-pact/],
  ]) {
    const h = three(t);
    refused(install(makeRepo(t, mutate), h), says);
    assert.deepEqual(guardFiles(h), []);
  }
});

test('bad case: a hooks file that is settings.json, or sits behind a link, refuses', t => {
  const repo = sharedRepo();
  const shared = home(t);
  mkdirSync(join(shared, '.codex'));
  config(shared, { ...ON, harnesses: { own: [{ id: 'codex', hooks: { file: '~/.claude/Settings.json', format: 'codex' } }] } });
  refused(install(repo, shared), /the path of settings\.json for a hooks file/);
  const linked = home(t);
  mkdirSync(join(linked, 'elsewhere'));
  mkdirSync(join(linked, '.gemini', 'config'), { recursive: true });
  // The hooks file alone sits behind the link: an agent behind it would refuse first.
  symlinkSync(join(linked, 'elsewhere'), join(linked, '.gemini', 'hooks-link'), 'junction');
  config(linked, { ...ON, harnesses: { own: [{ id: 'antigravity', hooks: { file: '~/.gemini/hooks-link/hooks.json', format: 'antigravity' } }] } });
  refused(install(repo, linked), /path through a link for a hooks file: \.gemini\/hooks-link\/hooks\.json/);
  assert.deepEqual(readdirSync(join(linked, 'elsewhere')), []);
});

// The shell policy is the owner's: the install only removes the one line an older install wrote, and only when its record marks it.
const POLICY = '.codex/config.toml';
const POLICY_LINE = 'shell_environment_policy.ignore_default_excludes = false # the pact: secret-named variables stay out of the shells Codex starts';
/** A home that took Codex once, then a record that marks the line and a config.toml with `text`. */
function markedHome(t, repo, text) {
  const h = home(t);
  mkdirSync(at(h, '.codex'));
  config(h, { ...OFF, harnesses: { install: ['codex'] } });
  passed(applyBound(repo, h));
  put(h, '.pact/install.json', { ...record(h), shellPolicy: true });
  put(h, POLICY, text);
  return h;
}

test('shell policy: a recorded pact line is removed, the rest of config.toml is kept byte for byte and backed up, and the new record drops the mark', t => {
  const repo = sharedRepo();
  const mine = '# mine\r\nmodel = "m"\r\n\r\n[history]\r\npersistence = "none"\r\n';
  const h = markedHome(t, repo, `${POLICY_LINE}\r\n${mine}`);
  const dry = install(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^Codex shell policy: the pact's line would be removed; Codex's shells then get every variable$/m, dry.out);
  const applied = applyBound(repo, h);
  passed(applied);
  assert.match(applied.stdout, /^removed the pact's shell-policy line from \.codex\/config\.toml$/m, applied.out);
  assert.equal(readFileSync(at(h, POLICY), 'utf8'), mine);
  assert.ok(!('shellPolicy' in record(h)));
  const saved = readdirSync(at(h, '.pact/backups')).map(b => at(h, `.pact/backups/${b}/${POLICY}`)).filter(f => existsSync(f));
  assert.deepEqual(saved.map(f => readFileSync(f, 'utf8')), [`${POLICY_LINE}\r\n${mine}`]);
});

test('bad case: a recorded but edited pact line is left alone, with no drift stop and no warning', t => {
  const repo = sharedRepo();
  const edited = `${POLICY_LINE.replace('= false', '= true')}\n[shell_environment_policy]\ninherit = "all"\n`;
  const h = markedHome(t, repo, edited);
  const r = applyBound(repo, h);
  passed(r);
  assert.doesNotMatch(r.stdout, /shell policy|WARN: Codex/i, r.out);
  assert.equal(readFileSync(at(h, POLICY), 'utf8'), edited);
});

test('shell policy: taking Codex with no mark in the record leaves config.toml, the exact pact line in it included, byte for byte, prints no shell policy line, and records no shellPolicy key', t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(at(h, '.codex'));
  config(h, { ...OFF, harnesses: { install: ['codex'] } });
  // Bad case: the very line an older install wrote, with no mark to say the pact wrote it.
  const text = `${POLICY_LINE}\n[history]\npersistence = "none"\n`;
  put(h, POLICY, text);
  const dry = install(repo, h);
  passed(dry);
  assert.doesNotMatch(dry.stdout, /shell policy/i, dry.out);
  passed(applyBound(repo, h));
  assert.equal(readFileSync(at(h, POLICY), 'utf8'), text);
  assert.ok(!('shellPolicy' in record(h)));
  // Bad case: a record now exists, and still says nothing of the line; the next run reads that as no mark, not as a mark that was never set to false.
  const again = install(repo, h);
  passed(again);
  assert.doesNotMatch(again.stdout, /shell policy/i, again.out);
  passed(applyBound(repo, h));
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
const ALL_GUARD_FILES = [...(WIN ? ['antigravity.cmd', 'claude.cmd', 'codex.cmd'] : []), 'antigravity.mjs', 'claude.mjs', 'codex.mjs', 'guard.mjs', 'rules.json'].sort();

const asClaude = (hook, input, opts = {}) => spawnSync(hook.command, hook.args, {
  input: typeof input === 'string' ? input : JSON.stringify(input),
  encoding: 'utf8',
  cwd: opts.cwd,
  env: { ...process.env, PATH: `${dirname(process.execPath)}${WIN ? ';' : ':'}${process.env.PATH ?? ''}`, ...(opts.env ?? {}) },
});

async function seedIdentityHome(t, extraConfig = {}, extraLive = {}) {
  const { gitconfigText } = await import('../../pact/tools/gh-app.mjs');
  const h = home(t);
  const cfgText = gitconfigText({ home: h, nodePath: process.execPath, app: APP_PINS.apps.claude, provider: 'claude', xdg: false });
  put(h, '.pact/github.json', APP_PINS);
  put(h, '.pact/gh-app-claude.gitconfig', cfgText);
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
test('C8, C9, C12: three-harness identity apply installs all launchers and rules within caps, suppresses pin login prints, and invokes all three rendered hooks end-to-end', async t => {
  const repo = makeRepo(t);
  const h = await seedIdentityHome(t, { tools: ['cleaner', 'poster'] }, { permissions: { defaultMode: 'auto' } });
  put(h, CODEX, { hooks: { PreToolUse: [MINE] } });
  put(h, AG, { mine: MY_GROUP });

  const offHome = home(t);
  put(offHome, '.pact/config.json', { schema: 1, tools: ['cleaner', 'poster'], commands: [], settings: { 'agent-identity': false, 'auto-compact-window': 0 }, harnesses: { install: ['claude', 'codex', 'antigravity'] } });
  passed(applyBound(repo, offHome));
  const claudeOffRules = readFileSync(at(offHome, '.claude/CLAUDE.md'));

  const dry = install(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^Guard rules \(\.pact\/guard\/rules\.json\): worktree-remove \(deny\), .*identity-gh \(deny\), identity-git \(overwrite-ask\/deny\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}hook PreToolUse: added\r?$/m, dry.out);
  assert.match(dry.stdout, /literal home path/, dry.out);
  assert.doesNotMatch(dry.stdout, /example-owner-claude|example-owner-codex|example-owner-antigravity/, dry.out);

  const applied = applyBound(repo, h);
  passed(applied);
  assert.doesNotMatch(applied.stdout, /example-owner-claude|example-owner-codex|example-owner-antigravity/, applied.out);
  assert.deepEqual(guardFiles(h), ALL_GUARD_FILES);

  // Byte caps and rendered identity guidance across Claude Code, Codex and Antigravity.
  const claudeOnText = readFileSync(at(h, '.claude/CLAUDE.md'), 'utf8');
  assert.match(claudeOnText, /plain `gh` failing with 401 is expected/);
  assert.match(claudeOnText, /--provider claude/);
  assert.doesNotMatch(claudeOffRules.toString('utf8'), /Use your pinned GitHub App|--provider/);
  assert.ok(readFileSync(at(h, '.gemini/AGENTS.md')).length <= 24000);
  assert.ok(readFileSync(at(h, '.codex/AGENTS.md')).length <= 32768);
  const cleanerPath = `${h.replaceAll('\\', '/')}/.pact/tools/cleaner.mjs`;
  const cleanerArg = cleanerPath.includes(' ') ? `'${cleanerPath}'` : cleanerPath;
  assert.match(readFileSync(at(h, '.gemini/AGENTS.md'), 'utf8'), /gh-app\.mjs'? git --provider antigravity -- <git args>/);
  assert.ok(readFileSync(at(h, '.gemini/AGENTS.md'), 'utf8').includes(`- **Remove worktrees only through the cleaner,** \`node ${cleanerArg} show\``), 'antigravity literal cleaner path');
  assert.match(readFileSync(at(h, '.codex/AGENTS.md'), 'utf8'), /--provider codex/);
  assert.match(readFileSync(at(h, '.codex/AGENTS.md'), 'utf8'), /Remove worktrees only through the cleaner/);

  const claudeSettings = json(h, CLAUDE_SETTINGS);
  assert.equal(claudeSettings.autoCompactWindow, undefined);
  const preGroup = claudeSettings.hooks.PreToolUse.find(g => g.matcher === 'Bash|PowerShell|Agent');
  assert.ok(preGroup, 'Claude PreToolUse group installed');
  const recHooks = record(h).entries.filter(e => e.path === CLAUDE_SETTINGS && e.key === 'hooks.PreToolUse');
  assert.equal(recHooks.length, 1);

  // Seed sibling provider gitconfigs and invoke every rendered launcher against an owner git repository.
  const { gitconfigText } = await import('../../pact/tools/gh-app.mjs');
  for (const p of ['codex', 'antigravity']) {
    put(h, `.pact/gh-app-${p}.gitconfig`, gitconfigText({ home: h, nodePath: process.execPath, app: APP_PINS.apps[p], provider: p, xdg: false }));
  }
  const ownerDir = makeOwnerGitRepo(t);
  const claudeHook = preGroup.hooks[0];
  // A session's environment holds the gh environment's keys where the install wrote them (Claude Code on Windows), PATH aside.
  const ghSessionKeys = Object.fromEntries(Object.entries(claudeSettings.env ?? {}).filter(([k]) => core.GH_ENV_KEYS.includes(k) && k !== 'PATH'));
  const claudeEnv = { ...ghSessionKeys, HOME: h, USERPROFILE: h, GIT_CONFIG_GLOBAL: `${h.replaceAll('\\', '/')}/.pact/gh-app-claude.gitconfig`, GIT_TERMINAL_PROMPT: '0' };
  // PACT-259: where the install recorded Claude Code's gh environment (Windows), the parser is off and a
  // plain gh write runs as the app; the hook still denies end to end through a row. Elsewhere the parser denies it.
  const ghEnvHolds = json(h, '.pact/guard/rules.json').identity?.ghEnv?.claude === true;
  assert.equal(ghEnvHolds, ghSessionKeys.GH_CONFIG_DIR !== undefined, 'the record and the session keys agree');
  const ghWrite = asClaude(claudeHook, { tool_name: 'Bash', tool_input: { command: 'gh pr create -t test -b body' }, cwd: ownerDir }, { cwd: ownerDir, env: claudeEnv });
  assert.equal(ghWrite.status, 0, ghWrite.stderr);
  if (ghEnvHolds) {
    assert.equal(ghWrite.stdout.trim(), '');
    const ghToken = asClaude(claudeHook, { tool_name: 'Bash', tool_input: { command: 'gh auth token' }, cwd: ownerDir }, { cwd: ownerDir, env: claudeEnv });
    assert.equal(ghToken.status, 0, ghToken.stderr);
    const tokenParsed = JSON.parse(ghToken.stdout).hookSpecificOutput;
    assert.equal(tokenParsed.permissionDecision, 'deny');
    assert.match(tokenParsed.permissionDecisionReason, /identity-gh-auth-token/);
  } else {
    const ghParsed = JSON.parse(ghWrite.stdout).hookSpecificOutput;
    assert.equal(ghParsed.permissionDecision, 'deny');
    assert.match(ghParsed.permissionDecisionReason, /poster\.mjs.*gh-app\.mjs" gh --provider claude/);
  }
  const gitClean = asClaude(claudeHook, { tool_name: 'Bash', tool_input: { command: 'git commit -m ok' }, cwd: ownerDir }, { cwd: ownerDir, env: claudeEnv });
  assert.equal(gitClean.status, 0, gitClean.stderr);
  assert.equal(gitClean.stdout.trim(), '');

  const codexCmd = json(h, CODEX).hooks.PreToolUse.find(g => g.matcher === '^Bash$' && g.hooks?.[0]?.statusMessage === 'pact-guard').hooks[0].command;
  const codexOut = spawnSync(WIN ? 'powershell.exe' : '/bin/sh', WIN ? ['-NoProfile', '-Command', codexCmd] : ['-c', codexCmd], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: ownerDir, tool_input: { command: 'git commit -m ok' } }),
    encoding: 'utf8',
    env: { ...process.env, HOME: h, USERPROFILE: h, PATH: `${dirname(process.execPath)}${WIN ? ';' : ':'}${process.env.PATH ?? ''}` },
  });
  assert.equal(codexOut.status, 2, `${codexOut.stdout}${codexOut.stderr}`);
  assert.match(codexOut.stderr, /Plain git writes are blocked while agent-identity is on for codex/, codexOut.stderr);

  const agCmd = json(h, AG)['pact-guard'].PreToolUse[0].hooks[0].command;
  const agOut = spawnSync(WIN ? (process.env.ComSpec ?? 'cmd.exe') : '/bin/sh', WIN ? ['/d', '/s', '/c', `"${agCmd}"`] : ['-c', agCmd], {
    input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m ok', Cwd: ownerDir } } }),
    encoding: 'utf8',
    windowsVerbatimArguments: WIN,
    env: { ...process.env, HOME: h, USERPROFILE: h, PATH: `${dirname(process.execPath)}${WIN ? ';' : ':'}${process.env.PATH ?? ''}` },
  });
  assert.equal(agOut.status, 0, agOut.stderr);
  const agParsed = JSON.parse(agOut.stdout);
  assert.equal(agParsed.decision, 'allow');
  assert.ok(agParsed.overwrite?.CommandLine?.includes('gh-app-antigravity.gitconfig'), agOut.stdout);
  assert.ok(agParsed.overwrite?.CommandLine?.includes("PACT_GH_PROVIDER='antigravity'"), agOut.stdout);

  // PACT-245 C5: Antigravity literal-path cleaner --override triggers force_ask, and Codex cleaner --override denies.
  const agOverride = spawnSync(WIN ? (process.env.ComSpec ?? 'cmd.exe') : '/bin/sh', WIN ? ['/d', '/s', '/c', `"${agCmd}"`] : ['-c', agCmd], {
    input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: `node '${cleanerPath}' remove --override w1=0123456789abcdef`, Cwd: ownerDir } } }),
    encoding: 'utf8',
    windowsVerbatimArguments: WIN,
    env: { ...process.env, HOME: h, USERPROFILE: h, PATH: `${dirname(process.execPath)}${WIN ? ';' : ':'}${process.env.PATH ?? ''}` },
  });
  assert.equal(agOverride.status, 0, agOverride.stderr);
  assert.equal(JSON.parse(agOverride.stdout).decision, 'force_ask');

  const codexOverride = spawnSync(WIN ? 'powershell.exe' : '/bin/sh', WIN ? ['-NoProfile', '-Command', codexCmd] : ['-c', codexCmd], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: ownerDir, tool_input: { command: 'node ~/.pact/tools/cleaner.mjs remove --override w1=0123456789abcdef' } }),
    encoding: 'utf8',
    env: { ...process.env, HOME: h, USERPROFILE: h, PATH: `${dirname(process.execPath)}${WIN ? ';' : ':'}${process.env.PATH ?? ''}` },
  });
  assert.equal(codexOverride.status, 2, `${codexOverride.stdout}${codexOverride.stderr}`);
  assert.match(codexOverride.stderr, /cleaner-override/, codexOverride.stderr);

  // Re-running dry run is clean.
  assert.match(install(repo, h).stdout, /^Nothing to do\.\r?$/m);
});

// PACT-179 C1: signet's rules reach Claude Code's guard hook, so signet alone installs it.
test('PACT-179 C1: with signet on and agent-identity off, Claude Code gets the guard hook, its files and signet\'s rows; signet off takes them out', t => {
  const repo = sharedRepo();
  const h = home(t);
  const settings = { 'agent-identity': false, 'auto-compact-window': 0 };
  config(h, { tools: ['signet'], commands: [], settings });
  passed(applyBound(repo, h));
  assert.deepEqual((json(h, CLAUDE_SETTINGS).hooks?.PreToolUse ?? []).map(g => g.matcher), ['Bash|PowerShell|Agent']);
  assert.deepEqual(guardFiles(h), [...(WIN ? ['claude.cmd'] : []), 'antigravity.mjs', 'claude.mjs', 'codex.mjs', 'guard.mjs', 'rules.json'].sort());
  const table = json(h, '.pact/guard/rules.json');
  assert.ok(table.rules.some(r => r.id === 'pass-cli'), JSON.stringify(table));
  assert.equal(table.identity, undefined, 'no identity rules with agent-identity off');
  // The cleaner alone keeps Claude Code to its permission rules (S5.2): no hook, no guard files.
  config(h, { tools: ['cleaner'], commands: [], settings });
  passed(applyBound(repo, h));
  assert.deepEqual(json(h, CLAUDE_SETTINGS).hooks?.PreToolUse ?? [], []);
  assert.deepEqual(guardFiles(h), []);
});

// #PACT-122 #PACT-119 C8: Claude PreToolUse lifecycle stays independent of auto-compact-window, preserves user hooks, detects drift, writes before delete, and handles malformed live settings.
test('C8: Claude PreToolUse stays independent of auto-compact-window, refuses matcher drift, merges before delete, and keeps bad settings untouched', async t => {
  const repo = makeRepo(t);
  const ownerHook = { type: 'command', command: 'echo owner', timeout: 5 };
  const h = await seedIdentityHome(t, { settings: { 'agent-identity': true, 'auto-compact-window': 400000 } }, {
    permissions: { defaultMode: 'auto' },
    hooks: { PreToolUse: [{ matcher: 'Edit', hooks: [ownerHook] }] },
  });
  passed(applyBound(repo, h));
  const afterBoth = json(h, CLAUDE_SETTINGS);
  assert.ok(afterBoth.hooks.PreCompact && afterBoth.hooks.PreToolUse.length === 2);

  // Turning auto-compact-window off keeps PreToolUse and removes PreCompact.
  config(h, { ...OFF, settings: { 'agent-identity': true, 'auto-compact-window': 0 } });
  passed(applyBound(repo, h));
  const afterZeroWindow = json(h, CLAUDE_SETTINGS);
  assert.equal(afterZeroWindow.hooks.PreCompact, undefined);
  assert.equal(afterZeroWindow.hooks.PreToolUse.length, 2);

  // Changing the matcher triggers drift refusal on reinstall.
  afterZeroWindow.hooks.PreToolUse[1].matcher = 'Bash';
  put(h, CLAUDE_SETTINGS, afterZeroWindow);
  const driftRes = applyBound(repo, h);
  refused(driftRes, /installed files or settings entries changed/);
  assert.match(driftRes.out, /hooks\.PreToolUse/);

  // Repairing drift, then turning agent-identity off with compact on preserves compact hooks and user PreToolUse hook, and merges before deleting guard files.
  afterZeroWindow.hooks.PreToolUse[1].matcher = 'Bash|PowerShell|Agent';
  put(h, CLAUDE_SETTINGS, afterZeroWindow);
  config(h, { ...OFF, settings: { 'agent-identity': false, 'auto-compact-window': 400000 } });
  const offRes = applyBound(repo, h);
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
  refused(install(repo, h), /hooks is not a JSON object/);

  // Turning agent-identity on when live settings is non-strict JSON warns and leaves settings untouched.
  const badHome = await seedIdentityHome(t);
  const corrupt = '{/* comment */ "permissions": {"defaultMode": "auto"}}';
  put(badHome, CLAUDE_SETTINGS, corrupt);
  const warnRes = install(repo, badHome);
  passed(warnRes);
  assert.match(warnRes.stdout, /WARN: settings\.json is not a strict JSON object/);
  assert.equal(readFileSync(at(badHome, CLAUDE_SETTINGS), 'utf8'), corrupt);
});

// ------------------------------------------------------------ PACT-186 C1: the measured gate

const rowIds = h => json(h, '.pact/guard/rules.json').rules.map(r => r.id).filter(id => id.startsWith('identity-'));
const liveDeny = h => [...(json(h, CLAUDE_SETTINGS).permissions?.deny ?? [])];
// The identity rows' old Claude Code deny rules (PACT-186), which PACT-258 retired: the gh auth and --config-env patterns.
const OLD_ROW_DENY = core.RETIRED_DENY.filter(r => r.includes('gh auth') || r.includes('--config-env'));
const ghKeys = h => Object.keys(json(h, CLAUDE_SETTINGS).env ?? {}).filter(k => core.GH_ENV_KEYS.includes(k));

/**
 * A repo with the runner's gh environment seams planted over; the bootstrap's
 * refresh is the harness's stand-in, as in every repo it builds. The settings
 * writer throws while <home>/settings-throws exists; with `gate`, no gh
 * environment is planned while <home>/gate-shut is there; with `stray`, the
 * runner prints the refresh line and then "stray planted" on stdout right after
 * CHECKS DONE, and the refresh line on stderr right before its pass.
 */
function ghRepo(t, { gate = false, stray = false } = {}) {
  const plant = [
    ...(gate ? ["if (io.present(join(home, 'gate-shut'))) ghPlan = { providers: [], lines: [] };"] : []),
    ...(stray ? [`{ const w = process.stdout.write.bind(process.stdout); process.stdout.write = s => { if (s === 'RESULT: pass\\n') process.stderr.write('REFRESH: claude\\n'); return w(s === 'CHECKS DONE\\n' ? 'CHECKS DONE\\nREFRESH: claude\\nstray planted\\n' : s); }; }`] : []),
    "writeSettings = (file, bytes) => { if (io.present(join(home, 'settings-throws'))) throw new Error('planted'); io.writeReplacing(file, bytes); };",
  ].join('\n  ');
  return makeRepo(t, root => {
    const p = join(root, 'gate', 'install-run.mjs');
    const s = readFileSync(p, 'utf8');
    assert.equal(s.split('// @@TEST-GH-ENV-HOOK@@').length, 2);
    writeFileSync(p, s.replace('// @@TEST-GH-ENV-HOOK@@', () => plant));
  });
}
const NO_SESSION = { CLAUDECODE: undefined, CLAUDE_CODE_REMOTE: undefined };

// PACT-258 C1: the identity rows install with the switch for every harness, on every platform, with no env row and no
// deny rule of their own; PACT-254 S5.1: the gh environment goes on Claude Code on every OS but in Claude Code cloud.
test('PACT-258 C1: the identity rows install with agent-identity on every platform and harness, with no identity-env row and no gh auth deny rule; an old install\'s rules leave in the dry run', async t => {
  // The refresh is the harness's stand-in, since the gh environment is written here.
  const repo = ghRepo(t);
  const run = (h, env) => {
    const dry = install(repo, h, { env });
    passed(dry);
    passed(applyBound(repo, h, { env }));
    return dry;
  };
  const rows = h => {
    assert.ok(rowIds(h).includes('identity-gh-auth-token') && rowIds(h).includes('identity-git-config'), JSON.stringify(rowIds(h)));
    assert.deepEqual(rowIds(h).filter(id => id.startsWith('identity-env-')), []);
    // The install keeps permissions.deny in its own order, so both sides are sorted: agent-identity's rules, nothing else.
    assert.deepEqual(liveDeny(h).sort(), [...core.SWITCH_DENY['agent-identity']].sort());
  };
  // Under CLAUDE_CODE_REMOTE, on any platform: the rows, and no gh environment, said so.
  const remote = await seedIdentityHome(t);
  const dryRemote = run(remote, { CLAUDE_CODE_REMOTE: '1', CLAUDECODE: undefined });
  assert.match(dryRemote.stdout, /^ {2}gh environment: not installed for claude \(Claude Code cloud, CLAUDE_CODE_REMOTE is set\)\r?$/m, dryRemote.out);
  assert.deepEqual(ghKeys(remote), []);
  assert.equal(existsSync(at(remote, '.pact/gh-shim')) || existsSync(at(remote, '.pact/gh-config')), false);
  rows(remote);
  // Without it, on every OS: the gh environment. The rows are the same.
  const h = await seedIdentityHome(t);
  const dry = run(h, { CLAUDE_CODE_REMOTE: undefined, CLAUDECODE: undefined });
  assert.doesNotMatch(dry.stdout, /gh environment: not installed/, dry.out);
  assert.deepEqual(ghKeys(h).sort(), [...core.GH_ENV_KEYS].sort());
  rows(h);
  // An old install's row deny rules, live and recorded, each leave in the dry run, and are gone after the apply.
  const settings = json(h, CLAUDE_SETTINGS);
  settings.permissions.deny = [...settings.permissions.deny, ...OLD_ROW_DENY];
  put(h, CLAUDE_SETTINGS, settings);
  // Recorded as the install records a deny rule: a settings entry under identityDeny, beside identity-keystore's.
  const rec = record(h);
  const kept = rec.entries.find(e => e.key === 'permissions.deny' && e.recordKey === 'identityDeny');
  assert.ok(kept && kept.sha256 === createHash('sha256').update(core.canonical(kept.value)).digest('hex'), JSON.stringify(kept));
  rec.entries.push(...OLD_ROW_DENY.map(value => ({ ...kept, value, sha256: createHash('sha256').update(core.canonical(value)).digest('hex') })));
  put(h, '.pact/install.json', rec);
  const leaving = run(h, { CLAUDE_CODE_REMOTE: undefined, CLAUDECODE: undefined });
  const dropped = leaving.stdout.split(/\r?\n/).filter(l => l.startsWith('  - permissions.deny: '));
  assert.equal(dropped.length, OLD_ROW_DENY.length, leaving.out);
  assert.ok(OLD_ROW_DENY.length === 18 && dropped.every(l => /gh auth|--config-env/.test(l)), dropped.join('\n'));
  rows(h);
  assert.deepEqual(record(h).entries.filter(e => OLD_ROW_DENY.includes(e.value)), []);
  // Codex and Antigravity without Claude Code: the same rows; Codex's gh environment in ghEnvState (S4.1, S5.2), and Antigravity's in ghEnvRewrite (PACT-281).
  const two = await seedIdentityHome(t, { harnesses: { install: ['codex', 'antigravity'] } });
  put(two, CODEX, { hooks: {} });
  put(two, AG, {});
  const dryTwo = run(two, { CLAUDE_CODE_REMOTE: undefined, CLAUDECODE: undefined });
  assert.match(dryTwo.stdout, /^\.codex\/config\.toml: gh environment would be written\r?$/m, dryTwo.out);
  assert.match(readFileSync(at(two, '.codex/config.toml'), 'utf8'), /^PACT_GH_PROVIDER = "codex"$/m);
  assert.deepEqual(json(two, '.pact/guard/rules.json'), JSON.parse(core.guardTableText(core.guardRules(['agent-identity']), { enabled: true, posterOn: false, ghEnvState: { codex: true }, ghEnvRewrite: { antigravity: true } })));
  assert.ok(rowIds(two).includes('identity-gh-auth-token'));
});

// ------------------------------------------------------------ PACT-186 S2.5: the gh environment, with the gate planted open

const GH_FILES = core.GH_ENV_FILES.map(([, dest]) => dest);
const envOf = h => json(h, CLAUDE_SETTINGS).env ?? {};
const recordedKeys = h => record(h).entries.filter(e => e.key.startsWith('env.')).map(e => e.key.slice(4));
/** Each refresh run, in order, as the harness's stand-in recorded it: { keys, home, userprofile }. */
const refreshes = h => (existsSync(at(h, 'refresh-runs')) ? readFileSync(at(h, 'refresh-runs'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
const runs = h => refreshes(h).length;
// What the owner's shell holds beside KEEP: a key of their own, and gh's token, host, config and pact keys and NODE_OPTIONS, which the refresh never gets.
const OWNER_ENV = { PACT_TEST_OWNER_KEY: '1', GH_TOKEN: 'x', GITHUB_TOKEN: 'x', GH_ENTERPRISE_TOKEN: 'x', GITHUB_ENTERPRISE_TOKEN: 'x', GH_HOST: 'example.invalid', GH_CONFIG_DIR: '/elsewhere', PACT_GH_PROVIDER: 'codex', NODE_OPTIONS: '--no-deprecation' };
const DROPPED = /^(GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN|GITHUB_ENTERPRISE_TOKEN|GH_HOST|GH_CONFIG_DIR|PACT_GH_.*|NODE_OPTIONS)$/i;
const TOKEN = `ghp_${'Zq8'.repeat(12)}`;
const holdsPartOf = (text, secret) => [...Array(secret.length - 5).keys()].some(i => text.includes(secret.slice(i, i + 6)));

// PACT-186 C2, C3, C4, C5, C7: on, the files then the keys, refreshed once; drift by path or key; off, the keys then the files.
test('PACT-186 C2, C3, C4, C5, C7: the gh environment installs its four files and seven keys with refresh run once, shows no PATH or GH_CONFIG_DIR value, reports drift by name, and goes on off with gh-path.json kept', async t => {
  const repo = ghRepo(t, { gate: true });
  const h = await seedIdentityHome(t);
  put(h, '.pact/gh-path.json', { gh: '/usr/bin/gh' });
  const dry = install(repo, h, { env: NO_SESSION });
  passed(dry);
  const configDir = core.ghConfigDir(h);
  assert.match(dry.stdout, /^ {2}set env\.GH_CONFIG_DIR \(the pact's gh config folder\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set env\.PATH \(the shim folder, then your PATH\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set env\.GITHUB_ENTERPRISE_TOKEN = ""\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}the apply runs gh-app\.mjs refresh for claude, which calls GitHub as you \(the pin check\)\r?$/m, dry.out);
  assert.ok(!dry.stdout.includes(configDir) && !dry.stdout.includes(core.ghConfigDir(h).replaceAll('/', '\\')), 'no GH_CONFIG_DIR value');
  const applied = applyBound(repo, h, { env: { ...NO_SESSION, ...OWNER_ENV } });
  passed(applied);
  assert.equal(runs(h), 1, 'refresh ran once');
  // C7: the bootstrap runs it, with the owner's environment beyond the runner's KEEP, less gh's token, config and pact keys.
  const [{ keys: given, home: givenHome, userprofile }] = refreshes(h);
  assert.ok(given.includes('PACT_TEST_OWNER_KEY'), JSON.stringify(given));
  if (process.env.APPDATA !== undefined) assert.ok(given.some(k => k.toUpperCase() === 'APPDATA'), JSON.stringify(given));
  assert.deepEqual(given.filter(k => DROPPED.test(k)), []);
  // It acts on the home the apply wrote to, --home's, not the test process's own.
  assert.deepEqual([givenHome, userprofile], [h, h]);
  assert.doesNotMatch(applied.stdout, /^REFRESH: /m, 'the refresh line is not shown');
  assert.deepEqual(refreshes(h).map(r => r.provider), ['claude']);
  assert.match(applied.stdout, /RESULT: pass\r?\n?$/, 'the pass comes last');
  assert.match(applied.stdout, /^restart open Claude Code sessions; they keep the environment they started with\r?$/m);
  // C2: the seven keys, each recorded, and PATH not printed.
  const env = envOf(h);
  assert.equal(env.GH_CONFIG_DIR, configDir);
  for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']) assert.equal(env[k], '', k);
  assert.equal(env.PACT_GH_PROVIDER, 'claude');
  assert.ok(env.PATH.startsWith(`${join(h, '.pact', 'gh-shim')}${WIN ? ';' : ':'}`), 'the shim folder first');
  assert.ok(!dry.stdout.includes(env.PATH) && !applied.stdout.includes(env.PATH), 'no PATH value');
  assert.deepEqual(recordedKeys(h).sort(), [...core.IDENTITY_ENV_KEYS].sort());
  // C3: the files hold the install's texts, with its Node, and the table says ghEnv.
  const node = /^Node: (.*) \(v[\d.]+\)\r?$/m.exec(dry.stdout)[1];
  for (const [rel, text] of core.ghEnvTexts(node)) assert.equal(readFileSync(at(h, rel), 'utf8'), text, rel);
  assert.deepEqual(json(h, '.pact/guard/rules.json').identity.ghEnv, { claude: true });
  if (WIN) assert.equal(readFileSync(at(h, '.pact/guard/claude.cmd'), 'utf8'), core.guardLauncherText('claude', { node }));
  assert.match(install(repo, h, { env: NO_SESSION }).stdout, /^Nothing to do\.\r?$/m);
  // C4: a token-shaped hosts.yml, and a changed key, are named by path or key only.
  const hostsText = readFileSync(at(h, '.pact/gh-config/hosts.yml'), 'utf8');
  put(h, '.pact/gh-config/hosts.yml', `github.com:\n    oauth_token: ${TOKEN}\n`);
  const drifted = install(repo, h, { env: NO_SESSION });
  assert.match(drifted.stdout, /^ {2}\.pact\/gh-config\/hosts\.yml\b/m, drifted.out);
  assert.equal(holdsPartOf(drifted.out, TOKEN), false, 'no part of the token');
  put(h, '.pact/gh-config/hosts.yml', hostsText);
  const settingsText = readFileSync(at(h, CLAUDE_SETTINGS), 'utf8');
  put(h, CLAUDE_SETTINGS, { ...json(h, CLAUDE_SETTINGS), env: { ...env, GH_TOKEN: TOKEN } });
  const keyed = install(repo, h, { env: NO_SESSION });
  assert.match(keyed.out, /\bGH_TOKEN\b/, keyed.out);
  assert.equal(holdsPartOf(keyed.out, TOKEN), false, 'no part of the token');
  put(h, CLAUDE_SETTINGS, settingsText);
  // C5: off, the keys go before the files; an unknown file keeps its folder, with a WARN naming the folder only.
  put(h, '.pact/gh-config/state.yml', 'x');
  config(h, { ...OFF, settings: { 'agent-identity': false, 'auto-compact-window': 0 } });
  const offDry = install(repo, h, { env: NO_SESSION });
  passed(offDry);
  assert.match(offDry.stdout, /^ {2}WARN: \.pact\/gh-config holds files the pact didn't write, so it stays when the gh environment goes\r?$/m, offDry.out);
  assert.ok(!offDry.stdout.includes('state.yml'), 'the file is not named');
  const off = applyBound(repo, h, { env: NO_SESSION });
  passed(off);
  assert.ok(off.stdout.indexOf('merged settings.json') < off.stdout.indexOf('deleted .pact/gh-config/hosts.yml'), off.out);
  assert.deepEqual(Object.keys(envOf(h)).filter(k => core.IDENTITY_ENV_KEYS.includes(k)), []);
  assert.deepEqual(recordedKeys(h), []);
  assert.deepEqual(liveDeny(h).filter(r => core.SWITCH_DENY['agent-identity'].includes(r) || OLD_ROW_DENY.includes(r)), []);
  assert.equal(existsSync(at(h, '.pact/gh-shim')), false);
  assert.deepEqual(readdirSync(at(h, '.pact/gh-config')), ['state.yml']);
  assert.ok(existsSync(at(h, '.pact/gh-path.json')), 'gh-path.json stays');
  assert.equal(runs(h), 1, 'no refresh on off');
  // With the unknown file gone, a second on and off leaves neither folder.
  rmSync(at(h, '.pact/gh-config'), { recursive: true });
  config(h, { ...OFF, settings: { 'agent-identity': true, 'auto-compact-window': 0 } });
  passed(applyBound(repo, h, { env: NO_SESSION }));
  config(h, { ...OFF, settings: { 'agent-identity': false, 'auto-compact-window': 0 } });
  passed(applyBound(repo, h, { env: NO_SESSION }));
  assert.equal(existsSync(at(h, '.pact/gh-config')) || existsSync(at(h, '.pact/gh-shim')), false);
  for (const rel of GH_FILES) assert.equal(existsSync(at(h, rel)), false, rel);
  // C7: a failing refresh exits 1 after the writes, with the recovery line.
  const failing = await seedIdentityHome(t);
  put(failing, 'refresh-fails', '');
  const r = applyBound(repo, failing, { env: NO_SESSION });
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /^REFUSED: the gh-app refresh for claude failed after the install wrote its files\.\r?\nNEXT: run node "\$HOME\/\.pact\/tools\/gh-app\.mjs" refresh --provider claude, or tell the owner, who can turn agent-identity off and apply\.\r?$/m, r.out);
  assert.match(r.stdout, / off and apply\.\r?\nRESULT: refused\r?\n?$/, 'the run ends refused');
  assert.doesNotMatch(r.stdout, /^RESULT: pass/m, r.out);
  assert.equal(envOf(failing).GH_CONFIG_DIR, core.ghConfigDir(failing), 'the writes stand');
  assert.equal(runs(failing), 1);
});

// PACT-186 C7, bad case: the bootstrap takes the refresh line only as the runner's stdout line right before its pass.
test('PACT-186 C7: a refresh line the runner prints anywhere but right before its pass on stdout runs no refresh', async t => {
  const repo = ghRepo(t, { stray: true });
  const h = await seedIdentityHome(t);
  // Under CLAUDE_CODE_REMOTE Claude Code gets no gh environment, so the runner's own refresh line never comes.
  const applied = applyBound(repo, h, { env: { CLAUDE_CODE_REMOTE: '1', CLAUDECODE: undefined } });
  passed(applied);
  assert.match(applied.stdout, /^stray planted\r?$/m, 'the plant ran');
  assert.equal(runs(h), 0);
});

// PACT-186 C2: an owner's own key, in any letter case, refuses before any write.
test('PACT-186 C2: an owner\'s own GH_CONFIG_DIR, PATH or Path in settings.json refuses identity-env, and nothing is written', async t => {
  const repo = ghRepo(t, { gate: true });
  for (const own of [{ GH_CONFIG_DIR: '/mine' }, { PATH: '/usr/bin' }, { Path: 'C:\\mine' }]) {
    const h = await seedIdentityHome(t, {}, { env: own });
    const before = readFileSync(at(h, CLAUDE_SETTINGS), 'utf8');
    refused(install(repo, h, { env: NO_SESSION }), new RegExp(`already sets env ${Object.keys(own)[0].toUpperCase()}\\b`));
    assert.equal(readFileSync(at(h, CLAUDE_SETTINGS), 'utf8'), before);
    for (const rel of GH_FILES) assert.equal(existsSync(at(h, rel)), false, rel);
  }
});

// PACT-186 C6: PATH comes from the install's own terminal; inside a session the recorded literal stands.
test('PACT-186 C6: outside a session PATH is cleaned and counted, and a changed tail is reported and rewritten; inside one the literal is kept, and with none nothing of the gh environment is planned', async t => {
  const repo = ghRepo(t, { gate: true });
  // Inside a session with no record: skipped, with the WARN, and nothing of it written.
  const first = await seedIdentityHome(t);
  const inSession = install(repo, first, { env: { CLAUDECODE: '1', CLAUDE_CODE_REMOTE: undefined } });
  passed(inSession);
  assert.match(inSession.stdout, /^ {2}WARN: gh environment: skipped, since this runs inside a Claude Code session and no PATH is recorded; run the install from your own terminal to take your PATH now\r?$/m, inSession.out);
  assert.doesNotMatch(inSession.stdout, /env\.(?:GH_|PATH|PACT_GH)/, inSession.out);
  passed(applyBound(repo, first, { env: { CLAUDECODE: '1', CLAUDE_CODE_REMOTE: undefined } }));
  assert.deepEqual(ghKeys(first), []);
  for (const rel of GH_FILES) assert.equal(existsSync(at(first, rel)), false, rel);
  assert.equal(json(first, '.pact/guard/rules.json').identity.ghEnv, undefined);
  // Outside: an empty and a relative entry are left out and counted.
  const h = await seedIdentityHome(t);
  const path = [dirname(process.execPath), ...basePath()];
  const dry = install(repo, h, { env: NO_SESSION, path: [...path, '', 'relative-dir'] });
  passed(dry);
  assert.match(dry.stdout, /^ {2}PATH: 2 entries left out \(empty, relative, the shim folder, or inside the working folder\)\r?$/m, dry.out);
  passed(applyBound(repo, h, { env: NO_SESSION, path: [...path, '', 'relative-dir'] }));
  const literal = envOf(h).PATH;
  assert.equal(literal, [join(h, '.pact', 'gh-shim'), ...path].join(WIN ? ';' : ':'));
  // Inside a session, with Git Bash's prefixes on PATH: kept as installed.
  const prefixed = ['/mingw64/bin', '/usr/bin', ...path];
  const kept = install(repo, h, { env: { CLAUDECODE: '1', CLAUDE_CODE_REMOTE: undefined }, path: prefixed });
  passed(kept);
  assert.match(kept.stdout, /^ {2}PATH: kept as installed; run the install from your own terminal to take your PATH now\r?$/m, kept.out);
  assert.match(kept.stdout, /^Nothing to do\.\r?$/m, kept.out);
  // Outside again, with a new folder: changed since install, and rewritten.
  const extra = join(h, 'tools-bin');
  const changed = install(repo, h, { env: NO_SESSION, path: [...path, extra] });
  passed(changed);
  assert.match(changed.stdout, /^ {2}PATH: changed since install\r?$/m, changed.out);
  passed(applyBound(repo, h, { env: NO_SESSION, path: [...path, extra] }));
  assert.equal(envOf(h).PATH, `${literal}${WIN ? ';' : ':'}${extra}`);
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
  assert.equal(applyBound(repo, h, { env: NO_SESSION }).code, 1);
  assert.ok(holds(), 'on, stopped');
  assert.ok(existsSync(at(h, '.pact/gh-config/hosts.yml')), 'the files are written before the keys');
  rmSync(at(h, 'settings-throws'));
  passed(applyBound(repo, h, { env: NO_SESSION }));
  assert.equal(envOf(h).GH_CONFIG_DIR, core.ghConfigDir(h));
  // Off with agent-identity still on, the gate shut: the guard hook stays, so only the gh environment's order puts the keys first.
  put(h, 'settings-throws', '');
  put(h, 'gate-shut', '');
  assert.equal(applyBound(repo, h, { env: NO_SESSION }).code, 1);
  assert.ok(holds(), 'off, stopped');
  assert.ok(existsSync(at(h, '.pact/gh-config/hosts.yml')), 'the files stay until the keys are gone');
  rmSync(at(h, 'settings-throws'));
  const off = applyBound(repo, h, { env: NO_SESSION });
  passed(off);
  assert.ok(off.stdout.indexOf('merged settings.json') < off.stdout.indexOf('deleted .pact/gh-config/hosts.yml'), off.out);
  assert.deepEqual(ghKeys(h), []);
  assert.ok(holds());
});

// ------------------------------------------------------------ PACT-254 T4: Codex's gh environment, and the POSIX cells

const CODEX_CONFIG = '.codex/config.toml';
const withCodex = { harnesses: { install: ['claude', 'codex'] } };

// PACT-254 S5.2, C6, C7: Codex's keys in config.toml, recorded; each provider refreshed once; off takes out only its keys.
test('PACT-254 S5.2, C6: with Claude Code and Codex taken, the apply writes Codex\'s nine keys after the owner\'s config.toml bytes, keeps its mode, records them, refreshes each provider once and leaves Codex unrecorded in the table; a changed key refuses; off restores the file', async t => {
  const repo = ghRepo(t);
  const h = await seedIdentityHome(t, withCodex);
  put(h, CODEX, { hooks: {} });
  const owner = '# mine\nmodel = "x"\n\n[tui]\ntheme = "dark"\n';
  put(h, CODEX_CONFIG, owner);
  if (!WIN) chmodSync(at(h, CODEX_CONFIG), 0o600);
  const dry = install(repo, h, { env: NO_SESSION });
  passed(dry);
  assert.match(dry.stdout, /^\.codex\/config\.toml: gh environment would be written\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set shell_environment_policy\.set\.PATH \(the shim folder, then your PATH\)\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set shell_environment_policy\.set\.PACT_GH_PROVIDER = "codex"\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set allow_login_shell = false \(no login shell, so no profile runs after these keys\)\r?$/m, dry.out);
  // The gitconfig's path holds the owner's home: named, never printed, as in Claude Code's block.
  assert.match(dry.stdout, /^ {2}set shell_environment_policy\.set\.GIT_CONFIG_GLOBAL \(the agent gitconfig\)\r?$/m, dry.out);
  assert.ok(!dry.stdout.includes(core.identityGitconfigPath(h, 'codex')), 'no gitconfig path');
  assert.match(dry.stdout, /the apply runs gh-app\.mjs refresh for claude and codex, which calls GitHub as you once for each \(the pin check\)/, dry.out);
  const applied = applyBound(repo, h, { env: NO_SESSION });
  passed(applied);
  const text = readFileSync(at(h, CODEX_CONFIG), 'utf8');
  // PACT-260: the login line goes before the owner's first header, the table after their bytes.
  assert.ok(text.startsWith(`${owner.replace('[tui]', 'allow_login_shell = false\n[tui]')}\n[shell_environment_policy.set]\n`), text);
  for (const [k, v] of core.identityEnvWanted(h, { path: envOf(h).PATH }, 'codex')) assert.ok(text.includes(`\n${k} = ${core.tomlString(v)}\n`), k);
  if (!WIN) assert.equal(statSync(at(h, CODEX_CONFIG)).mode & 0o777, 0o600, 'the mode is kept');
  assert.deepEqual(record(h).entries.filter(core.isCodexEnvEntry).map(e => e.key.split('.').at(-1)).sort(), [...core.IDENTITY_ENV_KEYS, core.CODEX_LOGIN_KEY].sort());
  assert.ok(record(h).entries.filter(core.isCodexEnvEntry).every(e => e.harness === 'codex'), 'C7: status reads these entries as Codex\'s');
  assert.deepEqual(refreshes(h).map(r => r.provider), ['claude', 'codex']);
  assert.deepEqual(json(h, '.pact/guard/rules.json').identity.ghEnv, { claude: true }, 'Codex is not recorded as holding (S4.1)');
  // S5.2's C10-negative branch: Codex is named as written, and the installed guard reads the config.toml this apply
  // wrote as intact, for a Codex session whose environment lacks the values.
  assert.deepEqual(json(h, '.pact/guard/rules.json').identity.ghEnvState, { codex: true });
  const { answerCall } = await import(pathToFileURL(at(h, '.pact/guard/guard.mjs')).href);
  const codexAsk = command => answerCall({ command, provider: 'codex', cwd: h, env: { HOME: h, USERPROFILE: h }, tableFile: at(h, '.pact/guard/rules.json'), platform: process.platform });
  assert.equal(codexAsk('gh pr list'), null, 'the guard reads the install\'s own config.toml as intact');
  const intact = readFileSync(at(h, CODEX_CONFIG), 'utf8');
  writeFileSync(at(h, CODEX_CONFIG), intact.replace(/^GH_TOKEN = .*\r?\n/m, ''));
  assert.match(codexAsk('gh pr list')?.reason ?? '', /\(GH_TOKEN\)/, 'and refuses once a key is gone');
  writeFileSync(at(h, CODEX_CONFIG), intact);
  assert.match(applied.stdout, /^restart open Claude Code and Codex sessions; they keep the environment they started with\r?$/m, applied.out);
  assert.match(install(repo, h, { env: NO_SESSION }).stdout, /^Nothing to do\.\r?$/m);
  // C6: a recorded key the owner changed since is theirs, and the dry run refuses naming the key only.
  const secret = `ghp_${'Zq8'.repeat(12)}`;
  put(h, CODEX_CONFIG, text.replace('GH_TOKEN = ""', `GH_TOKEN = "${secret}"`));
  const conflict = install(repo, h, { env: NO_SESSION });
  refused(conflict, /already sets shell_environment_policy\.set\.GH_TOKEN;/);
  assert.match(conflict.stdout, /^NEXT: take the setting the line names out of ~\/\.codex\/config\.toml's \[shell_environment_policy\.set\] table/m, conflict.out);
  assert.equal(holdsPartOf(conflict.out, secret), false, 'no part of the value');
  put(h, CODEX_CONFIG, text);
  if (!WIN) chmodSync(at(h, CODEX_CONFIG), 0o600);
  // Off: Codex's keys go before the files, and the owner's bytes and mode stay.
  config(h, { ...OFF, settings: { 'agent-identity': false, 'auto-compact-window': 0 }, ...withCodex });
  const off = applyBound(repo, h, { env: NO_SESSION });
  passed(off);
  assert.equal(readFileSync(at(h, CODEX_CONFIG), 'utf8'), owner);
  if (!WIN) assert.equal(statSync(at(h, CODEX_CONFIG)).mode & 0o777, 0o600);
  assert.ok(off.stdout.indexOf('merged .codex/config.toml') >= 0 && off.stdout.indexOf('merged .codex/config.toml') < off.stdout.indexOf('deleted .pact/gh-config/hosts.yml'), off.out);
  assert.deepEqual(record(h).entries.filter(core.isCodexEnvEntry), []);
  assert.equal(refreshes(h).length, 2, 'no refresh on off');
});

// PACT-254 S5.1: with no codex app pinned, Codex's gh environment is left out, with a line saying how to pin one.
test('PACT-254 S5.1: with no codex app pinned, the dry run says so in Codex\'s block and nothing of Codex\'s gh environment is written', async t => {
  const repo = ghRepo(t);
  const h = await seedIdentityHome(t, withCodex);
  put(h, CODEX, { hooks: {} });
  put(h, '.pact/github.json', { ...APP_PINS, apps: { claude: APP_PINS.apps.claude } });
  const dry = install(repo, h, { env: NO_SESSION });
  passed(dry);
  assert.match(dry.stdout, /^ {2}gh environment: not installed for codex \(no codex app is pinned; node "\$HOME\/\.pact\/tools\/gh-app\.mjs" setup --provider codex pins one\)\r?$/m, dry.out);
  passed(applyBound(repo, h, { env: NO_SESSION }));
  assert.equal(existsSync(at(h, CODEX_CONFIG)), false);
  assert.deepEqual(refreshes(h).map(r => r.provider), ['claude']);
});

// PACT-254 C5: what a POSIX shell finds and runs under the installed environment; the login-shell lines are measured
// and reported (t.diagnostic), since a login profile can reorder PATH or export a token (S2's residuals).
test('PACT-254 C5: on macOS and Linux the shim is mode 0755 and sh -c finds it first; it reaches gh-app.mjs with each provider, the placeholder folder and empty tokens; the login shell and a profile\'s GH_TOKEN are measured; the runner\'s real gh with the placeholder login fails', { skip: WIN && 'POSIX shells: gate and gate-macos run it' }, async t => {
  const repo = ghRepo(t);
  const h = await seedIdentityHome(t, withCodex);
  put(h, CODEX, { hooks: {} });
  passed(applyBound(repo, h, { env: NO_SESSION }));
  const shim = at(h, '.pact/gh-shim/gh');
  assert.equal(statSync(shim).mode & 0o777, 0o755);
  assert.equal(statSync(at(h, `.pact/gh-shim/${core.GH_SHIM_MARKER}`)).mode & 0o777, 0o644);
  // A1: the guard hook names the install's Node, so a Node that leaves the PATH snapshot can't stop the hook.
  const guardHook = JSON.parse(readFileSync(at(h, '.claude/settings.json'), 'utf8')).hooks.PreToolUse.flatMap(g => g.hooks).find(x => x.command === '/usr/bin/env');
  assert.equal(realpathSync(guardHook.args[2]), realpathSync(process.execPath), 'the install\'s own Node');
  assert.equal(guardHook.args[2], core.hookNodeOnPath({ path: envOf(h).PATH, execPath: process.execPath, realpath: realpathSync, isFile: p => existsSync(p) }), 'as the PATH names it, its link unresolved');
  // A stub gh-app.mjs in the temporary home: its arguments, and for named keys only present, empty or matches.
  const cfg = core.ghConfigDir(h);
  put(h, '.pact/tools/gh-app.mjs', `const v = k => process.env[k] === undefined ? 'absent' : process.env[k] === '' ? 'empty' : 'present';\nconsole.log(JSON.stringify({ args: process.argv.slice(2), GH_TOKEN: v('GH_TOKEN'), GITHUB_TOKEN: v('GITHUB_TOKEN'), GH_CONFIG_DIR: process.env.GH_CONFIG_DIR === ${JSON.stringify(cfg)} ? 'matches' : v('GH_CONFIG_DIR') }));\n`);
  const codexEnv = Object.fromEntries(record(h).entries.filter(core.isCodexEnvEntry).map(e => [e.key.split('.').at(-1), e.value]));
  const cells = { claude: envOf(h), codex: codexEnv };
  assert.equal(cells.claude.PATH, cells.codex.PATH, 'Codex gets the same PATH as Claude Code');
  for (const [provider, env] of Object.entries(cells)) {
    const shellEnv = { HOME: h, ...env };
    const found = spawnSync('sh', ['-c', 'command -v gh'], { env: shellEnv, encoding: 'utf8' });
    assert.equal(found.stdout.trim(), shim, `${provider}: sh -c finds the shim`);
    const ran = spawnSync('sh', ['-c', 'gh pr list --limit 1'], { env: shellEnv, encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    assert.deepEqual(JSON.parse(ran.stdout), { args: ['gh', '--provider', provider, '--shim', '--', 'pr', 'list', '--limit', '1'], GH_TOKEN: 'empty', GITHUB_TOKEN: 'empty', GH_CONFIG_DIR: 'matches' }, provider);
  }
  // The login shell, with no profile of the home's own, then with one that exports a dummy GH_TOKEN. A system profile
  // may rebuild PATH (Debian's /etc/profile, macOS's path_helper), so which gh it finds is measured and reported; what
  // holds either way is the fail-closed part: the placeholder folder and the empty tokens reach the login shell.
  const [login, profile] = process.platform === 'darwin' ? ['zsh', '.zprofile'] : ['bash', '.bash_profile'];
  const loginRun = () => spawnSync(login, ['-lc', 'printf "%s|%s|%s\\n" "$GH_CONFIG_DIR" "${GH_TOKEN-unset}" "$(command -v gh)"'], { env: { HOME: h, ...cells.claude }, encoding: 'utf8' });
  const [dir, token, firstGh] = loginRun().stdout.trim().split('|');
  t.diagnostic(`${login} -lc finds: ${firstGh === shim ? 'the shim' : firstGh ? 'another gh first' : 'no gh'}`);
  // Measured in CI: Ubuntu's login profile keeps PATH, so there it must find the shim; macOS's path_helper puts its own
  // folders first and finds another gh (recorded above), where the placeholder below is what holds.
  if (process.platform === 'linux' && process.env.CI) assert.equal(firstGh, shim, 'bash -lc finds the shim on the Linux runner');
  assert.deepEqual([dir, token], [cfg, ''], 'the placeholder folder and an empty GH_TOKEN reach the login shell');
  put(h, profile, 'export GH_TOKEN=pact-dummy-token\n');
  const [, profiled] = loginRun().stdout.trim().split('|');
  t.diagnostic(`a login profile's GH_TOKEN reaches the login shell: ${profiled === '' ? 'no' : 'yes'}`);
  assert.equal(profiled, 'pact-dummy-token', 'the residual S2 names: a profile export overrides the installed empty token');
  rmSync(at(h, profile));
  // The runner's real gh, with the placeholder folder and empty tokens: no login.
  const real = spawnSync('sh', ['-c', 'command -v gh'], { encoding: 'utf8' }).stdout.trim();
  if (!real) {
    assert.ok(!process.env.CI, 'CI runners carry gh, so the placeholder login is measured there');
    t.diagnostic('no gh on this runner: the placeholder login is not measured here');
    return;
  }
  const status = spawnSync(real, ['auth', 'status'], { encoding: 'utf8', env: { HOME: h, PATH: process.env.PATH, GH_CONFIG_DIR: cfg, GH_TOKEN: '', GITHUB_TOKEN: '', GH_ENTERPRISE_TOKEN: '', GITHUB_ENTERPRISE_TOKEN: '', GH_PROMPT_DISABLED: '1' }, timeout: 60_000 });
  t.diagnostic(`the real gh with the placeholder login: ${status.status === 0 ? 'SUCCEEDED' : 'failed'}`);
  assert.notEqual(status.status, 0, 'S14 stop condition: the placeholder login must not reach a login');
});

// PACT-186 C18: the session's PATH is the recorded literal, so Claude Code's launcher names its Node.
test('PACT-186 C18: with the gh environment applied, claude.cmd names the install\'s Node and, under the literal PATH without Node\'s folder, answers a row\'s command with its rule', { skip: !WIN && 'claude.cmd is Windows\'s launcher (gate-windows runs it)' }, async t => {
  const repo = ghRepo(t);
  const h = await seedIdentityHome(t, {}, { permissions: { defaultMode: 'auto' } });
  passed(applyBound(repo, h, { env: NO_SESSION }));
  const node = process.execPath;
  assert.ok(readFileSync(at(h, '.pact/guard/claude.cmd'), 'utf8').includes(`call "${node}" "%~dp0claude.mjs"`));
  const literal = envOf(h).PATH;
  const nodeDir = dirname(node).toLowerCase();
  const path = literal.split(';').filter(d => d.replace(/[\\/]+$/, '').toLowerCase() !== nodeDir).join(';');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH'));
  const hook = json(h, CLAUDE_SETTINGS).hooks.PreToolUse.find(g => g.matcher === 'Bash|PowerShell|Agent').hooks[0];
  const r = spawnSync(hook.command, hook.args, { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'gh auth token' }, cwd: h }), encoding: 'utf8', env: { ...env, ...envOf(h), PATH: path, USERPROFILE: h, HOME: h } });
  assert.equal(r.status, 0, r.stderr);
  const reason = JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason;
  assert.match(reason, /\(rule identity-gh-auth-token\)/);
  assert.doesNotMatch(reason, /could not start/);
});

// PACT-281 C1, C2: Antigravity-only install writes the shared gh-env files, records ghEnvRewrite.antigravity, refreshes antigravity, and cleans up on off; unpinned prints notice.
test('PACT-281 C1, C2: with Antigravity taken and pinned, apply writes gh-env files, sets ghEnvRewrite.antigravity, refreshes antigravity, and cleans up on off; unpinned prints notice', async t => {
  const repo = ghRepo(t);
  const h = await seedIdentityHome(t, { harnesses: { install: ['antigravity'] } });
  put(h, AG, {});
  const dry = install(repo, h, { env: NO_SESSION });
  passed(dry);
  assert.match(dry.stdout, /the apply runs gh-app\.mjs refresh for antigravity, which calls GitHub as you \(the pin check\)/, dry.out);
  const applied = applyBound(repo, h, { env: NO_SESSION });
  passed(applied);
  for (const [, dest] of core.GH_ENV_FILES) assert.ok(existsSync(at(h, dest)), `${dest} exists`);
  if (!WIN) assert.equal(statSync(at(h, '.pact/gh-shim/gh')).mode & 0o777, 0o755, 'POSIX shim is executable');
  const table = json(h, '.pact/guard/rules.json');
  assert.equal(table.identity.ghEnv, undefined, 'Antigravity never lands in ghEnv');
  assert.equal(table.identity.ghEnvState, undefined, 'Antigravity never lands in ghEnvState');
  assert.deepEqual(table.identity.ghEnvRewrite, { antigravity: true });
  assert.deepEqual(refreshes(h).map(r => r.provider), ['antigravity']);
  // Second dry run is a no-op and does not plan another refresh; CLAUDECODE=1 still works without a recorded PATH.
  const again = install(repo, h, { env: NO_SESSION });
  passed(again);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m);
  assert.doesNotMatch(again.stdout, /gh-app\.mjs refresh/);
  const inClaude = install(repo, h, { env: { ...NO_SESSION, CLAUDECODE: '1' } });
  passed(inClaude);
  assert.doesNotMatch(inClaude.stdout, /WARN: gh environment: skipped/);
  // C2: turning agent-identity off removes ghEnvRewrite and cleans up gh-env files and folders.
  put(h, '.pact/config.json', { ...json(h, '.pact/config.json'), settings: { 'agent-identity': false } });
  passed(applyBound(repo, h, { env: NO_SESSION }));
  for (const [, dest] of core.GH_ENV_FILES) assert.ok(!existsSync(at(h, dest)), `${dest} removed`);
  for (const dir of core.GH_ENV_FOLDERS) assert.ok(!existsSync(at(h, dir)), `${dir} removed`);
  assert.ok(!existsSync(at(h, '.pact/guard/rules.json')), 'guard table removed when no switch stays on');
  // Unpinned Antigravity prints the notice and sets no ghEnvRewrite.
  const u = await seedIdentityHome(t, { harnesses: { install: ['antigravity'] } });
  put(u, AG, {});
  const pin = json(u, '.pact/github.json');
  delete pin.apps.antigravity;
  put(u, '.pact/github.json', pin);
  const uDry = install(repo, u, { env: NO_SESSION });
  passed(uDry);
  assert.match(uDry.stdout, /gh environment: not installed for antigravity \(no antigravity app is pinned;/, uDry.out);
  passed(applyBound(repo, u, { env: NO_SESSION }));
  assert.equal(json(u, '.pact/guard/rules.json').identity.ghEnvRewrite, undefined);
  for (const [, dest] of core.GH_ENV_FILES) assert.ok(!existsSync(at(u, dest)), `unpinned writes no ${dest}`);
});
