// The usage-pause hook through the install (spec 0030 S5): its own switch
// (D8, C12), apart from the auto-compact window; its hook groups and the
// pact's status line in Claude Code's settings; and an owner's status line
// wrapped, then put back byte for byte (C13). Seam A's side is in
// settings.test.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { config, live, writeLive } from './compact-harness.mjs';
import { applyBound, home, install, sharedRepo } from './install-harness.mjs';

const usageScript = h => join(h, '.pact', 'hooks', 'usage-pause.mjs');
const compactScript = h => join(h, '.pact', 'hooks', 'compact-handoff.mjs');
const settings = values => ({ settings: values });
const usageOff = settings({ 'usage-pause': false });
/** The usage hook's inner hooks in the live settings, by event. */
const usageHooks = h => Object.fromEntries(Object.entries(live(h).hooks ?? {}).map(([e, gs]) => [e, gs.flatMap(g => g.hooks).filter(x => x.args?.[0] === usageScript(h))]).filter(([, hs]) => hs.length));
const passed = r => assert.equal(r.code, 0, r.out);

test('spec 0030 C12: usage-pause.mjs installs while a usage line is set, with the window off, and goes when both lines are off', t => {
  const repo = sharedRepo();
  const h = home(t);
  config(h, settings({ 'auto-compact-window': 0 }));
  passed(applyBound(repo, h));
  assert.equal(existsSync(usageScript(h)), true, 'the default weekly line is on');
  assert.equal(existsSync(compactScript(h)), false, 'the window is off');
  assert.deepEqual(Object.keys(usageHooks(h)).sort(), ['PostToolUse', 'UserPromptSubmit'], "the window off leaves the usage hook's groups in place");
  config(h, settings({ 'auto-compact-window': 0, 'usage-pause': false, 'usage-pause-session': 80 }));
  passed(applyBound(repo, h));
  assert.equal(existsSync(usageScript(h)), true, 'the session line alone keeps it');
  config(h, usageOff);
  passed(applyBound(repo, h));
  assert.equal(existsSync(usageScript(h)), false, 'both lines off');
  assert.equal(existsSync(compactScript(h)), true, 'the window, on by default, follows its own switch');
});

test("spec 0030 S5: the hook groups carry the configuration's lines, the pact's status line is set where there was none, and off takes both out", t => {
  const repo = sharedRepo();
  const h = home(t);
  config(h, settings({ 'usage-pause': 90, 'usage-pause-session': 80 }));
  const dry = install(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^usage-pause: on, weekly 90, session 80$/m, dry.out);
  assert.match(dry.stdout, /^ {2}set statusLine \(the pact's snapshot command\)$/m, dry.out);
  passed(applyBound(repo, h));
  const args = [usageScript(h), 'hook', '--weekly', '90', '--session', '80'];
  assert.deepEqual(usageHooks(h), Object.fromEntries(['PostToolUse', 'UserPromptSubmit'].map(e => [e, [{ type: 'command', command: 'node', args, timeout: 15 }]])));
  const quoted = process.platform === 'win32' ? usageScript(h).replaceAll('\\', '/') : usageScript(h);
  assert.deepEqual(live(h).statusLine, { type: 'command', command: `node "${quoted}" snapshot claude` });
  // A second install changes nothing.
  const again = install(repo, h);
  passed(again);
  assert.doesNotMatch(again.stdout, /statusLine|hook (PostToolUse|UserPromptSubmit): /, again.out);
  config(h, usageOff);
  const offDry = install(repo, h);
  passed(offDry);
  assert.match(offDry.stdout, /^ {2}- statusLine$/m, offDry.out);
  passed(applyBound(repo, h));
  assert.deepEqual(usageHooks(h), {});
  assert.equal(Object.hasOwn(live(h), 'statusLine'), false);
});

// C13: the owner's status line, wrapped and put back. Its command holds a character past ASCII and quotes, and it has a field of its own.
test("spec 0030 C13: an owner's status line is wrapped, still shows, and comes back byte for byte when usage-pause goes off", t => {
  const repo = sharedRepo();
  const h = home(t);
  const owner = { type: 'command', command: 'node -e "process.stdout.write(\'mine\')" # é', padding: 2 };
  writeLive(h, { theme: 'dark', statusLine: owner });
  const before = JSON.stringify(owner);
  const dry = install(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^ {2}statusLine: wraps your command$/m, dry.out);
  assert.match(dry.stdout, /^ {2}WARN: the pact's snapshot command now runs your status line command/m, dry.out);
  assert.doesNotMatch(dry.stdout, /process\.stdout|WARN: settings\.json holds statusLine/, "the owner's command is never printed, and the old warning gives way");
  passed(applyBound(repo, h));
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
  passed(applyBound(repo, h));
  assert.deepEqual(live(h).statusLine, wrapped);
  config(h, usageOff);
  const offDry = install(repo, h);
  assert.match(offDry.stdout, /^ {2}statusLine: your command put back as it was$/m, offDry.out);
  passed(applyBound(repo, h));
  assert.equal(JSON.stringify(live(h).statusLine), before);
  assert.equal(live(h).theme, 'dark');
});

test('spec 0030 C13: taking Claude Code out puts the owner\'s status line back too', t => {
  const repo = sharedRepo();
  const h = home(t);
  const owner = { type: 'command', command: 'echo mine' };
  writeLive(h, { statusLine: owner });
  passed(applyBound(repo, h));
  assert.notDeepEqual(live(h).statusLine, owner);
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, harnesses: { install: [] } })}\n`);
  passed(applyBound(repo, h));
  assert.equal(JSON.stringify(live(h).statusLine), JSON.stringify(owner));
  assert.deepEqual(usageHooks(h), {});
});

test("spec 0030 S5: a status line the pact can't wrap is left as it is, with a warning, and the hooks still install", t => {
  const repo = sharedRepo();
  const h = home(t);
  const owner = { type: 'static', text: 'mine' };
  writeLive(h, { statusLine: owner });
  const dry = install(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^ {2}WARN: settings\.json statusLine is not a command the pact can wrap; it is left as it is/m, dry.out);
  passed(applyBound(repo, h));
  assert.deepEqual(live(h).statusLine, owner);
  assert.equal(Object.keys(usageHooks(h)).length, 2);
});
