// The usage-pause hook through the install: its own switch
// (PACT-152 C12), apart from the auto-compact window; its hook groups and the
// pact's status line in Claude Code's settings; and an owner's status line
// wrapped, then put back byte for byte (C13). Seam A's side is in
// settings.test.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { config, hookNode, live, pactGroup, runScript, usageScript, writeLive } from './compact-harness.mjs';
import { HOOK_NODE_NOTE, MOD_DEST, MOD_FILES, MOD_REL, antigravitySandboxReadPlan, bareNode } from '../install-core.mjs';
import { REPO } from './text.mjs';
import { applyBound, applyBoundInProcess, home, installInProcess, nodeEnv, sharedRepo } from './install-harness.mjs';

const compactScript = h => join(h, '.pact', 'hooks', 'compact-handoff.mjs');
const settings = values => ({ settings: values });
const usageOff = settings({ 'usage-pause': false });
/** The inner hooks in the live settings that run the usage hook, by event. */
const usageHooks = h => Object.fromEntries(Object.entries(live(h).hooks ?? {}).map(([e, gs]) => [e, gs.flatMap(g => g.hooks).filter(x => x.args?.[0] === runScript(h) && x.args.includes('--weekly'))]).filter(([, hs]) => hs.length));
const passed = r => assert.equal(r.code, 0, r.out);
/** Both lines are in the output, `first` before `then`. */
const before = (r, first, then) => {
  const a = r.stdout.indexOf(first);
  const b = r.stdout.indexOf(then);
  assert.ok(a >= 0 && b >= 0 && a < b, `${first} before ${then}\n${r.out}`);
};

test('PACT-152 C12: usage-pause.mjs installs while a usage line is set, with the window off, and goes when both lines are off', async t => {
  const repo = sharedRepo();
  const h = home(t);
  config(h, settings({ 'auto-compact-window': 0 }));
  passed(applyBound(repo, h));
  assert.equal(existsSync(usageScript(h)), true, 'the default weekly line is on');
  assert.equal(existsSync(compactScript(h)), false, 'the window is off');
  assert.deepEqual(Object.keys(usageHooks(h)).sort(), ['PostToolUse', 'UserPromptSubmit'], "the window off leaves the usage hook's groups in place");
  config(h, settings({ 'auto-compact-window': 0, 'usage-pause': false, 'usage-pause-session': 80 }));
  passed(await applyBoundInProcess(repo, h));
  assert.equal(existsSync(usageScript(h)), true, 'the session line alone keeps it');
  config(h, usageOff);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(existsSync(usageScript(h)), false, 'both lines off');
  assert.equal(existsSync(compactScript(h)), true, 'the window, on by default, follows its own switch');
});

// PACT-364: the mod is a plugin folder Claude Code loads by itself, beside skills of the person's own that the install never touches.
test("PACT-364 C10: the usage mod installs into Claude Code's skills folder while a usage line is set, and goes whole, leaving the person's skills", async t => {
  const repo = sharedRepo();
  const h = home(t);
  const own = join(h, '.claude', 'skills', 'mine', 'SKILL.md');
  mkdirSync(dirname(own), { recursive: true });
  writeFileSync(own, 'mine\n');
  passed(applyBound(repo, h));
  for (const f of MOD_FILES) assert.deepEqual(readFileSync(join(h, MOD_DEST, f)), readFileSync(join(REPO, MOD_REL, f)), f);
  const again = await installInProcess(repo, h);
  passed(again);
  assert.doesNotMatch(again.stdout, /^ +[-+~]? ?\.claude\/skills\/pact-usage/m, again.out);
  config(h, usageOff);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(existsSync(join(h, MOD_DEST)), false);
  assert.equal(readFileSync(own, 'utf8'), 'mine\n');
});

test('PACT-364 C11: a folder of that name the pact did not write refuses, and a linked skills folder leaves only the mod out, with a warning', async t => {
  const repo = sharedRepo();
  const taken = home(t);
  const theirs = join(taken, MOD_DEST, 'hooks', 'hooks.json');
  mkdirSync(dirname(theirs), { recursive: true });
  writeFileSync(theirs, '{}');
  const refused = await installInProcess(repo, taken);
  assert.notEqual(refused.code, 0);
  assert.match(refused.out, /pact-usage\/hooks\/hooks\.json already exists/);
  const h = home(t);
  const elsewhere = join(h, 'dotfiles');
  mkdirSync(elsewhere);
  mkdirSync(join(h, '.claude'), { recursive: true });
  symlinkSync(elsewhere, join(h, '.claude', 'skills'), 'junction');
  const r = await applyBoundInProcess(repo, h);
  passed(r);
  assert.match(r.stdout, /^WARN: ~\/\.claude\/skills\/pact-usage goes through a link/m);
  assert.equal(existsSync(usageScript(h)), true);
  assert.deepEqual(readdirSync(elsewhere), []);
});

test('PACT-364 C11: a mod whose folder became a link after the install is named as still running, with usage on or off', async t => {
  const repo = sharedRepo();
  const h = home(t);
  passed(await applyBoundInProcess(repo, h));
  renameSync(join(h, MOD_DEST), join(h, 'moved'));
  symlinkSync(join(h, 'moved'), join(h, MOD_DEST), 'junction');
  for (const values of [settings({}), usageOff]) {
    config(h, values);
    const r = await applyBoundInProcess(repo, h);
    passed(r);
    assert.match(r.stdout, /^WARN: .*Claude Code still runs it\. Delete that folder by hand\.$/m);
  }
});

// PACT-152: the script reads its lines from its own command, so the groups must carry the configuration's.
test("the hook groups carry the configuration's lines, the pact's status line is set where there was none, and off takes both out", async t => {
  const repo = sharedRepo();
  const h = home(t);
  config(h, settings({ 'usage-pause': 90, 'usage-pause-session': 80 }));
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^usage-pause: on, weekly 90, session 80$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set statusLine \(the pact's snapshot command\)$/m, dry.out);
  passed(await applyBoundInProcess(repo, h));
  assert.deepEqual(usageHooks(h), Object.fromEntries(['PostToolUse', 'UserPromptSubmit'].map(e => [e, pactGroup(h, 400000, e, ['90', '80']).hooks])));
  const quoted = process.platform === 'win32' ? usageScript(h).replaceAll('\\', '/') : usageScript(h);
  assert.deepEqual(live(h).statusLine, { type: 'command', command: `node "${quoted}" snapshot claude` });
  // A second install changes nothing.
  const again = await installInProcess(repo, h);
  passed(again);
  assert.doesNotMatch(again.stdout, /statusLine|hook (PostToolUse|UserPromptSubmit): /, again.out);
  config(h, usageOff);
  const offDry = await installInProcess(repo, h);
  passed(offDry);
  assert.match(offDry.stdout, /^ {2}- statusLine$/m, offDry.out);
  const off = await applyBoundInProcess(repo, h);
  passed(off);
  // The settings stop naming the script before it is deleted.
  before(off, 'merged settings.json', 'deleted .pact/hooks/usage-pause.mjs');
  assert.deepEqual(usageHooks(h), {});
  assert.equal(Object.hasOwn(live(h), 'statusLine'), false);
});

// C13: the owner's status line, wrapped and put back. Its command holds a character past ASCII and quotes, and it has a field of its own.
test("PACT-152 C13: an owner's status line is wrapped, still shows, and comes back byte for byte when usage-pause goes off", async t => {
  const repo = sharedRepo();
  const h = home(t);
  const owner = { type: 'command', command: 'node -e "process.stdout.write(\'mine\')" # é', padding: 2 };
  writeLive(h, { theme: 'dark', statusLine: owner });
  const before = JSON.stringify(owner);
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^ {2}statusLine: wraps your command$/m, dry.out);
  assert.match(dry.stdout, /^ {2}WARN: the pact's snapshot command now runs your status line command/m, dry.out);
  assert.doesNotMatch(dry.stdout, /process\.stdout|WARN: settings\.json holds statusLine/, "the owner's command is never printed, and the old warning gives way");
  passed(await applyBoundInProcess(repo, h));
  const wrapped = live(h).statusLine;
  assert.deepEqual(Object.keys(wrapped), ['type', 'command', 'padding'], 'the owner\'s fields stay, in order');
  assert.equal(wrapped.padding, 2);
  const m = /^node "([^"]+)" snapshot claude --wrap ([A-Za-z0-9_-]+)$/.exec(wrapped.command);
  assert.ok(m, wrapped.command);
  assert.equal(Buffer.from(m[2], 'base64url').toString('utf8'), owner.command);
  // The installed command, run through a shell as a harness runs it: the owner's output shows, and the snapshot is written.
  const now = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ rate_limits: { five_hour: { used_percentage: 40, resets_at: now + 3600 }, seven_day: { used_percentage: 20, resets_at: now + 86400 } } });
  const ran = spawnSync(wrapped.command, { shell: true, input: payload, encoding: 'utf8' });
  assert.equal(ran.stdout, 'mine', ran.stderr);
  assert.equal(JSON.parse(readFileSync(join(h, '.pact', 'usage', 'claude.json'), 'utf8')).five_hour.used_pct, 40);
  // A second install keeps the wrap as it is.
  passed(await applyBoundInProcess(repo, h));
  assert.deepEqual(live(h).statusLine, wrapped);
  config(h, usageOff);
  const offDry = await installInProcess(repo, h);
  assert.match(offDry.stdout, /^ {2}statusLine: your command put back as it was$/m, offDry.out);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(JSON.stringify(live(h).statusLine), before);
  assert.equal(live(h).theme, 'dark');
});

test('PACT-152 C13: taking Claude Code out puts the owner\'s status line back too', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const owner = { type: 'command', command: 'echo mine' };
  writeLive(h, { statusLine: owner });
  passed(await applyBoundInProcess(repo, h));
  assert.notDeepEqual(live(h).statusLine, owner);
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, harnesses: { install: [] } })}\n`);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(JSON.stringify(live(h).statusLine), JSON.stringify(owner));
  assert.deepEqual(usageHooks(h), {});
  assert.equal(existsSync(join(h, MOD_DEST)), false, 'the usage mod goes with it');
});

// PACT-152: an owner's status line of another kind is never overwritten.
test("a status line the pact can't wrap is left as it is, with a warning, and the hooks still install", async t => {
  const repo = sharedRepo();
  const h = home(t);
  const owner = { type: 'static', text: 'mine' };
  writeLive(h, { statusLine: owner });
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^ {2}WARN: settings\.json statusLine is not a command the pact can wrap; it is left as it is/m, dry.out);
  passed(await applyBoundInProcess(repo, h));
  assert.deepEqual(live(h).statusLine, owner);
  assert.equal(Object.keys(usageHooks(h)).length, 2);
});

// PACT-152: Codex and Antigravity get the usage hook in their hooks files, beside the person's own hooks.
const CODEX = ['.codex', 'hooks.json'];
const AG = ['.gemini', 'config', 'hooks.json'];
const hooksFile = (h, rel) => JSON.parse(readFileSync(join(h, ...rel), 'utf8'));
test('the usage hook goes into the Codex and Antigravity hooks files with its lines, runs as the harness runs it, and comes out off or with the harness taken out', async t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(join(h, '.codex'));
  mkdirSync(join(h, '.gemini', 'config'), { recursive: true });
  const mine = { matcher: '^Bash$', hooks: [{ type: 'command', command: 'echo mine', timeout: 5 }] };
  writeFileSync(join(h, ...CODEX), JSON.stringify({ hooks: { UserPromptSubmit: [mine] } }));
  writeFileSync(join(h, ...AG), JSON.stringify({ mine: { PreToolUse: [mine] } }));
  config(h, settings({ 'usage-pause': 90, 'usage-pause-session': 80 }));
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^\.codex\/hooks\.json: would be merged\r?\n {2}pact-hooks: added\r?$/m, dry.out);
  assert.match(dry.stdout, /^ *Codex: open \/hooks and trust pact-hooks and pact-handoff; /m, dry.out);
  assert.doesNotMatch(dry.stdout, /trust pact-guard/, 'no guard, so no guard trust step');
  assert.match(dry.stdout, /^\.gemini\/config\/hooks\.json: would be merged\r?\n {2}pact-hooks: added\r?$/m, dry.out);
  passed(await applyBoundInProcess(repo, h));
  const quoted = process.platform === 'win32' ? runScript(h).replaceAll('\\', '/') : runScript(h);
  const command = `${bareNode(hookNode(), process.platform)} "${quoted}" --handoff 400000 --weekly 90 --session 80`;
  const handoffCommand = `${bareNode(hookNode(), process.platform)} "${quoted}" --handoff 400000`;
  const codex = hooksFile(h, CODEX);
  assert.deepEqual(codex.hooks.UserPromptSubmit, [mine, { hooks: [{ type: 'command', command, timeout: 15, statusMessage: 'pact-hooks' }] }], "the person's group stays first");
  assert.deepEqual(codex.hooks.PostToolUse, [{ hooks: [{ type: 'command', command, timeout: 15, statusMessage: 'pact-hooks' }] }]);
  assert.deepEqual(codex.hooks.Stop, [{ hooks: [{ type: 'command', command: handoffCommand, timeout: 15, statusMessage: 'pact-handoff' }] }]);
  assert.deepEqual(codex.hooks.SessionStart, [{ matcher: 'compact', hooks: [{ type: 'command', command: handoffCommand, timeout: 15, statusMessage: 'pact-handoff' }] }]);
  const ag = hooksFile(h, AG);
  assert.deepEqual(ag, { mine: { PreToolUse: [mine] }, 'pact-hooks': { PreInvocation: [{ type: 'command', command, timeout: 15 }], Stop: [{ type: 'command', command: handoffCommand, timeout: 15 }] } });
  const keys = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8')).entries.map(e => e.key).filter(k => k.startsWith('session.')).sort();
  assert.deepEqual(keys, ['session.antigravity.PreInvocation', 'session.antigravity.Stop', 'session.codex.PostToolUse', 'session.codex.SessionStart', 'session.codex.Stop', 'session.codex.UserPromptSubmit']);
  // PACT-360 (H5): Codex writable_roots holds only the exact ~/.pact/handoffs path (never ~/.pact), and the folder exists after apply.
  const codexConfig = readFileSync(join(h, '.codex', 'config.toml'), 'utf8');
  const expectedHandoffs = join(h, '.pact', 'handoffs');
  assert.equal(codexConfig, `[sandbox_workspace_write]\nwritable_roots = ["${expectedHandoffs.replaceAll('\\', '\\\\')}"]\n`, codexConfig);
  assert.ok(existsSync(expectedHandoffs), '~/.pact/handoffs created on apply');
  // PACT-361 C7: the command, run through each shell a harness may use, tells the session past its line.
  const shells = process.platform === 'win32'
    ? [c => ['powershell.exe', ['-NoProfile', '-Command', c]], c => [process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${c}"`], { windowsVerbatimArguments: true }]]
    : [c => ['/bin/sh', ['-c', c]]];
  const now = Math.floor(Date.now() / 1000);
  mkdirSync(join(h, '.pact', 'usage'), { recursive: true });
  writeFileSync(join(h, '.pact', 'usage', 'antigravity.json'), JSON.stringify({ schema: 1, harness: 'antigravity', at: now, five_hour: null, weekly: { used_pct: 95, resets_at: now + 86400 }, unknown: [] }));
  for (const [i, shell] of shells.entries()) {
    const [file, args, opts = {}] = shell(command);
    const ran = spawnSync(file, args, { ...opts, input: JSON.stringify({ hookEventName: 'PreInvocation', conversationId: `c${i}`, invocationNum: 1 }), encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    assert.match(JSON.parse(ran.stdout).injectSteps[0].systemMessage.systemMessage, /^Your weekly usage is at 95% used/);
  }
  // A second install changes nothing.
  const again = await installInProcess(repo, h);
  passed(again);
  assert.doesNotMatch(again.stdout, /pact-hooks|trust pact-hooks/, again.out);
  // Antigravity taken out: only its session hooks group goes.
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, settings: { 'usage-pause': 90, 'usage-pause-session': 80 }, harnesses: { install: ['claude', 'codex'] } })}\n`);
  passed(await applyBoundInProcess(repo, h));
  assert.deepEqual(hooksFile(h, AG), { mine: { PreToolUse: [mine] } });
  assert.equal(hooksFile(h, CODEX).hooks.PostToolUse.length, 1);
  // Off, with the guard on beside it: the Codex groups go before the script does, the guard's stays, and so does the person's hook.
  const on = settings({ 'usage-pause': 90, 'usage-pause-session': 80 });
  config(h, { ...on, tools: ['cleaner'], harnesses: { install: ['claude', 'codex'] } });
  passed(await applyBoundInProcess(repo, h));
  // The guard off with usage on: the guard's group goes, the session hooks stay.
  config(h, { ...on, tools: [], harnesses: { install: ['claude', 'codex'] } });
  passed(await applyBoundInProcess(repo, h));
  assert.equal(hooksFile(h, CODEX).hooks.PreToolUse, undefined, "the guard's group goes");
  assert.equal(hooksFile(h, CODEX).hooks.PostToolUse.length, 1, "the session hooks stay");
  config(h, { ...on, tools: ['cleaner'], harnesses: { install: ['claude', 'codex'] } });
  passed(await applyBoundInProcess(repo, h));
  config(h, { settings: { 'usage-pause': false, 'auto-compact-window': 0 }, tools: ['cleaner'], harnesses: { install: ['claude', 'codex'] } });
  const offDry = await installInProcess(repo, h);
  assert.match(offDry.stdout, /^ {2}pact-hooks: removed\r?$/m, offDry.out);
  assert.doesNotMatch(offDry.stdout, /pact-guard hook/, offDry.out);
  const off = await applyBoundInProcess(repo, h);
  passed(off);
  before(off, 'merged .codex/hooks.json', 'deleted .pact/hooks/usage-pause.mjs');
  const after = hooksFile(h, CODEX).hooks;
  assert.deepEqual(after.UserPromptSubmit, [mine]);
  assert.equal(after.PostToolUse, undefined);
  assert.equal(after.Stop, undefined);
  assert.equal(after.SessionStart, undefined);
  assert.equal(after.PreToolUse.length, 1, "the guard's group stays");
  assert.equal(readFileSync(join(h, '.codex', 'config.toml'), 'utf8'), '', 'writable_roots removed on auto-compact-window: 0');
});

// PACT-361 C7, C10, C11: the PATH's first node is a link under a folder with a space, so each file shows which of the Node's paths it took.
test("PACT-361: Claude Code's entry takes the PATH's link, Codex's rules file the real path, and a hooks file plain node, said in the dry run", t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(join(h, '.codex'));
  config(h, { tools: ['cleaner'], harnesses: { install: ['claude', 'codex'] } });
  const win = process.platform === 'win32';
  const dir = join(h, 'my node');
  // Windows takes no link from the PATH, so there the entry is the one every other test sees.
  if (win) symlinkSync(dirname(process.execPath), dir, 'junction');
  else {
    mkdirSync(dir);
    symlinkSync(process.execPath, join(dir, 'node'));
  }
  const r = applyBound(repo, h, { path: [dir, ...nodeEnv().PATH.split(delimiter)] });
  passed(r);
  const stable = win ? hookNode() : join(realpathSync(dir), 'node');
  assert.equal(live(h).hooks.PostToolUse[0].hooks[0].command, stable);
  const rules = readFileSync(join(h, '.codex', 'rules', 'pact-cleaner.rules'), 'utf8');
  assert.deepEqual([...rules.matchAll(/^host_executable\(name = "node", paths = (.+)\)$/gm)].map(m => JSON.parse(m[1])), [[realpathSync(process.execPath)]]);
  const bare = bareNode(stable, process.platform);
  if (!win) assert.equal(bare, 'node');
  assert.ok(hooksFile(h, CODEX).hooks.PostToolUse[0].hooks[0].command.startsWith(`${bare} "`));
  assert.equal(r.stdout.includes(HOOK_NODE_NOTE), bare === 'node', r.out);
});

// PACT-152 C13: the Antigravity CLI's status line, stacked below its own; an owner's command wrapped and put back.
const AG_CLI = ['.gemini', 'antigravity-cli', 'settings.json'];
// The CLI runs a status line as it splits on spaces, with no shell (PACT-264).
const agyRun = (command, input) => {
  const [file, ...args] = command.split(/\s+/);
  return spawnSync(file, args, { shell: false, input, encoding: 'utf8' });
};
test("PACT-152 C13: the Antigravity CLI's status line is the pact's, stacked; an owner's is wrapped, still shows, and comes back as it was", async t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(join(h, '.gemini', 'config'), { recursive: true });
  // No CLI folder: nothing is written there.
  config(h, {});
  passed(await applyBoundInProcess(repo, h));
  assert.equal(existsSync(join(h, ...AG_CLI)), false, 'no CLI, no status line');
  // The CLI with no status line: the pact's goes in, stacked.
  mkdirSync(join(h, '.gemini', 'antigravity-cli'));
  writeFileSync(join(h, ...AG_CLI), JSON.stringify({ theme: 'dark' }));
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^\.gemini\/antigravity-cli\/settings\.json: would be merged\r?\n {2}set statusLine \(the pact's snapshot command\)\r?$/m, dry.out);
  passed(await applyBoundInProcess(repo, h));
  // PACT-264: the path goes bare, since the CLI splits the line on spaces and runs it with no shell.
  // PACT-370: on POSIX, scoped read_file(...) entries are mirrored into permissions.allow alongside statusLine.
  const bare = process.platform === 'win32' ? usageScript(h).replaceAll('\\', '/') : usageScript(h);
  const posixRead = process.platform === 'win32' ? null : antigravitySandboxReadPlan({ home: h, nodeDir: dirname(realpathSync(process.execPath)), platform: process.platform }).wanted;
  assert.deepEqual(hooksFile(h, AG_CLI), { theme: 'dark', statusLine: { type: 'command', command: `node ${bare} snapshot antigravity`, stack_with_default: true }, ...(posixRead?.length ? { permissions: { allow: posixRead } } : {}) });
  const payload = JSON.stringify({ quota: { 'gemini-weekly': { remaining_fraction: 0.6, reset_in_seconds: 86400 } } });
  const asCli = agyRun(hooksFile(h, AG_CLI).statusLine.command, payload);
  assert.equal(asCli.status, 0, asCli.stderr);
  assert.ok(existsSync(join(h, '.pact', 'usage', 'antigravity.json')), 'run as the CLI runs it, the line writes the snapshot');
  // A line an older install wrote, with the path quoted, is the pact's and is put right.
  const oldLine = { type: 'command', command: `node "${bare}" snapshot antigravity`, stack_with_default: true };
  writeFileSync(join(h, ...AG_CLI), JSON.stringify({ theme: 'dark', statusLine: oldLine }));
  const recPath = join(h, '.pact', 'install.json');
  const rec = JSON.parse(readFileSync(recPath, 'utf8'));
  rec.entries.find(e => e.key === 'usage.antigravity.statusLine').value = oldLine;
  writeFileSync(recPath, JSON.stringify(rec));
  const fix = await installInProcess(repo, h);
  passed(fix);
  assert.match(fix.stdout, /^ {2}statusLine: updated\r?$/m, fix.out);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(hooksFile(h, AG_CLI).statusLine.command, `node ${bare} snapshot antigravity`);
  const entry = JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8')).entries.find(e => e.key === 'usage.antigravity.statusLine');
  assert.deepEqual([entry?.harness, entry?.path, entry?.value], ['antigravity', '.gemini/antigravity-cli/settings.json', hooksFile(h, AG_CLI).statusLine]);
  // Off takes it out (POSIX read_file(...) stays while Antigravity is taken).
  config(h, usageOff);
  passed(await applyBoundInProcess(repo, h));
  assert.deepEqual(hooksFile(h, AG_CLI), { theme: 'dark', ...(posixRead?.length ? { permissions: { allow: posixRead } } : {}) });
  // An owner's line, with no type (the CLI's default) and a field of its own: wrapped, run, and put back when Antigravity goes.
  const owner = { command: 'node -e "process.stdout.write(\'mine\')"', padding: 1 };
  writeFileSync(join(h, ...AG_CLI), JSON.stringify({ theme: 'dark', statusLine: owner }));
  config(h, settings({}));
  const wrapDry = await installInProcess(repo, h);
  passed(wrapDry);
  assert.match(wrapDry.stdout, /^ {2}statusLine: wraps your command\r?$/m, wrapDry.out);
  assert.doesNotMatch(wrapDry.stdout, /process\.stdout/, "the owner's command is never printed");
  passed(await applyBoundInProcess(repo, h));
  const wrapped = hooksFile(h, AG_CLI).statusLine;
  assert.deepEqual(Object.keys(wrapped), ['command', 'padding']);
  const now = Math.floor(Date.now() / 1000);
  const ran = agyRun(wrapped.command, payload);
  assert.equal(ran.stdout, 'mine', ran.stderr);
  assert.ok(JSON.parse(readFileSync(join(h, '.pact', 'usage', 'antigravity.json'), 'utf8')).at >= now - 5, 'the snapshot is written');
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, harnesses: { install: ['claude'] } })}\n`);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(JSON.stringify(hooksFile(h, AG_CLI).statusLine), JSON.stringify(owner));
  // An owner's line switched off is wrapped with a warning; the CLI taken off since is not drift.
  writeFileSync(join(h, ...AG_CLI), JSON.stringify({ statusLine: { ...owner, enabled: false } }));
  config(h, {});
  const offLine = await installInProcess(repo, h);
  passed(offLine);
  assert.match(offLine.stdout, /WARN: .*antigravity-cli\/settings\.json: statusLine there is switched off/, offLine.out);
  passed(await applyBoundInProcess(repo, h));
  rmSync(join(h, '.gemini', 'antigravity-cli'), { recursive: true });
  const gone = await applyBoundInProcess(repo, h);
  passed(gone);
  assert.doesNotMatch(gone.stdout, /changed since the install/, gone.out);
  assert.equal(existsSync(join(h, ...AG_CLI)), false, 'the file is not made again');
});
