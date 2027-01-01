// The auto-compact window and the pact's hooks, through the install (#482):
// the default install (C1) and a set window with the keyed merge (C2). Off,
// the refused values and the dry run's warnings (C3, C4, C11) are in the
// install tests of the same name.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { test } from 'node:test';
import { EVENTS, config, files, live, oldGroups, pactGroup, runScript, script, usageScript, windowCfg, writeLive } from './compact-harness.mts';
import { installedBytes } from './gate-files.mts';
import { applyBoundInProcess, home, installInProcess, sharedRepo } from './install-harness.mts';

const passed = r => assert.equal(r.code, 0, r.out);

// C1
test('#482 C1: with no configuration, or one that leaves the key unset, the install writes the default window, the five groups and the script', async t => {
  const repo = sharedRepo();
  const a = home(t);
  const b = home(t);
  config(b, {});
  for (const h of [a, b]) {
    const r = await applyBoundInProcess(repo, h);
    assert.equal(r.code, 0, r.out);
    const s = live(h);
    assert.equal(s.autoCompactWindow, 400000);
    assert.deepEqual(Object.keys(s.hooks), EVENTS);
    // The usage hook is on by default too: one entry an event runs both, by the installing Node's full path (PACT-361 C1).
    for (const e of EVENTS) assert.deepEqual(s.hooks[e], [pactGroup(h, 400000, e, ['75', 'off'])], e);
    const { command } = s.hooks.PostToolBatch[0].hooks[0];
    assert.ok(isAbsolute(command), command);
    assert.equal(realpathSync(command), realpathSync(process.execPath));
    assert.deepEqual(readFileSync(script(h)), installedBytes('pact/hooks/compact-handoff.mts'));
  }
  assert.deepEqual(files(a).filter(p => p !== '.pact/config.json'), files(b).filter(p => p !== '.pact/config.json'));
});

// C2
test('#482 C2: a set window reaches autoCompactWindow and every hook argument; the owner\'s hooks survive in place; a second install updates in place', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const ownerBefore = { hooks: [{ type: 'command', command: 'echo', args: ['before'] }] };
  const ownerAfter = { matcher: 'Bash', hooks: [{ type: 'command', command: 'echo', args: ['after'] }] };
  const ownerOther = { hooks: [{ type: 'command', command: 'echo', args: ['other'] }] };
  // An owner's node hook with the pact's whole shape (type, timeout, a window) on another script of the same name: it differs only in its path.
  const ownerNode = { hooks: [{ type: 'command', command: 'node', args: [join(h, 'elsewhere', 'compact-handoff.mjs'), '400000'], timeout: 15 }] };
  assert.equal((await applyBoundInProcess(repo, h)).code, 0);
  const first = live(h);
  first.hooks.PostToolBatch = [ownerBefore, ...first.hooks.PostToolBatch, ownerAfter];
  first.hooks.Stop = [ownerNode, ...first.hooks.Stop];
  first.hooks.Notification = [ownerOther];
  // An owner's command in the same group as the pact's; a second pact group that also holds an owner command; an event with a long name and an escape.
  const ownerInner = { type: 'command', command: 'echo', args: ['inside the pact group'] };
  const ownerInner2 = { type: 'command', command: 'echo', args: ['inside the second group'] };
  first.hooks.PreCompact[0].hooks.unshift(ownerInner);
  first.hooks.UserPromptSubmit = [...first.hooks.UserPromptSubmit, { hooks: [ownerInner2, structuredClone(first.hooks.UserPromptSubmit[0].hooks[0])] }];
  const weird = `W${'x'.repeat(60)}\u001b[31m`;
  first.hooks[weird] = [ownerOther];
  // Hooks that carry the pact's script path but are not the pact's entry, each differing in one thing.
  const pactHook = structuredClone(first.hooks.SessionStart[0].hooks[0]);
  const old = { ...pactHook, command: 'node', args: [script(h), '400000'] };
  const lookalikes = [
    { ...pactHook, command: 'bash' },
    { ...pactHook, type: 'http' },
    { ...pactHook, timeout: 30 },
    { ...pactHook, statusMessage: 'x' },
    { ...pactHook, args: [...pactHook.args, '--extra'] },
    { ...pactHook, args: [runScript(h), '--handoff', 'abc'] },
    { ...pactHook, args: [runScript(h)] },
    { ...pactHook, args: [runScript(h), '--weekly', '75', '--session', 'off', '--extra'] },
    { ...old, args: [script(h), 'abc'] },
    { ...old, command: pactHook.command },
    { ...old, args: [usageScript(h), 'hook', '--weekly', '75', '--session', 'off', '--extra'] },
  ].map(x => ({ hooks: [x] }));
  first.hooks.Elsewhere = lookalikes;
  writeLive(h, first);
  config(h, windowCfg(600000));
  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.stdout, /^auto-compact-window: on, 600000 tokens$/m, dry.out);
  assert.match(dry.stdout, /^ {2}hook PostToolBatch: updated$/m, dry.out);
  for (const e of ['PostToolBatch', 'Notification', 'Stop', 'Elsewhere', 'PreCompact', 'UserPromptSubmit']) assert.match(dry.stdout, new RegExp(`^WARN: settings\\.json holds a hook the pact did not install: ${e}$`, 'm'), `${e}\n${dry.out}`);
  assert.equal(dry.stdout.split('\n').filter(l => l === 'WARN: settings.json holds a hook the pact did not install: Elsewhere').length, 1, 'once per event');
  assert.match(dry.stdout, /did not install: Wx{39}\.\.\.\r?$/m, 'a live event name is cut at 40 characters');
  assert.doesNotMatch(dry.stdout, /\u001b/, 'and cleaned');
  assert.doesNotMatch(dry.stdout, /did not install: SessionStart/, dry.out);
  assert.equal((await applyBoundInProcess(repo, h)).code, 0);
  const s = live(h);
  assert.equal(s.autoCompactWindow, 600000);
  assert.deepEqual(s.hooks.PostToolBatch, [ownerBefore, pactGroup(h, 600000, 'PostToolBatch'), ownerAfter]);
  assert.deepEqual(s.hooks.Notification, [ownerOther]);
  assert.deepEqual(s.hooks.Stop, [ownerNode, pactGroup(h, 600000, 'Stop')]);
  // Inside the pact's group only the pact's hook is replaced; a second pact hook is taken out of its group, which keeps the owner's command; the look-alikes stay.
  assert.deepEqual(s.hooks.PreCompact, [{ hooks: [ownerInner, pactGroup(h, 600000, 'PreCompact').hooks[0]] }]);
  assert.deepEqual(s.hooks.UserPromptSubmit, [pactGroup(h, 600000, 'UserPromptSubmit'), { hooks: [ownerInner2] }]);
  assert.deepEqual(s.hooks.Elsewhere, lookalikes);
  assert.deepEqual(s.hooks[weird], [ownerOther]);
  for (const e of EVENTS.filter(x => !['PostToolBatch', 'Stop', 'PreCompact', 'UserPromptSubmit'].includes(x))) assert.deepEqual(s.hooks[e], [pactGroup(h, 600000, e)], e);
  // A second install changes nothing.
  const again = await installInProcess(repo, h);
  assert.match(again.stdout, /^settings\.json: unchanged$/m, again.out);
  // Off takes only the pact's hooks: the owner's commands in shared groups, the look-alikes and every owner group stay, in order.
  config(h, windowCfg(0));
  assert.equal((await applyBoundInProcess(repo, h)).code, 0);
  const off = live(h);
  assert.equal(Object.hasOwn(off, 'autoCompactWindow'), false);
  assert.deepEqual(off.hooks, { PostToolBatch: [ownerBefore, ownerAfter], Stop: [ownerNode], PreCompact: [{ hooks: [ownerInner] }], UserPromptSubmit: [{ hooks: [ownerInner2] }], Notification: [ownerOther], Elsewhere: lookalikes, [weird]: [ownerOther] });
});

// PACT-361 C3 and C2
test('PACT-361: an install over the two old entries leaves one, in place, beside the owner\'s hooks; each switch then takes its own part out', async t => {
  const repo = sharedRepo();
  const h = home(t);
  passed(await applyBoundInProcess(repo, h));
  const mine = { hooks: [{ type: 'command', command: 'echo', args: ['mine'] }] };
  const doc = live(h);
  doc.hooks = Object.fromEntries(EVENTS.map(e => [e, [...oldGroups(h, 400000, e), mine]]));
  writeLive(h, doc);
  // The record as the old install left it, so nothing reads as drift.
  const recPath = join(h, '.pact', 'install.json');
  const rec = JSON.parse(readFileSync(recPath, 'utf8'));
  for (const e of rec.entries.filter(x => x.key.startsWith('hooks.') && x.key !== 'hooks.PreToolUse')) [e.value] = doc.hooks[e.key.slice(6)][0].hooks;
  writeFileSync(recPath, JSON.stringify(rec));
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^Drift: 0$/m);
  for (const e of EVENTS) assert.match(dry.stdout, new RegExp(`^ {2}hook ${e}: updated$`, 'm'), dry.out);
  // PACT-509 C5
  assert.doesNotMatch(dry.stdout, /PostToolBatch hook needs/, 'the entry was there already');
  passed(await applyBoundInProcess(repo, h));
  for (const e of EVENTS) assert.deepEqual(live(h).hooks[e], [pactGroup(h, 400000, e, ['75', 'off']), mine], e);
  // Each combination of the two switches: its entries, its scripts.
  for (const [window, lines] of [[400000, null], [0, ['75', 'off']], [0, null], [400000, ['75', 'off']]] as [number, string[]][]) {
    config(h, { settings: { 'auto-compact-window': window, ...(lines ? {} : { 'usage-pause': false }) } });
    passed(await applyBoundInProcess(repo, h));
    for (const e of EVENTS) {
      const want = pactGroup(h, window, e, lines);
      assert.deepEqual(live(h).hooks[e].filter(g => g.hooks[0].command !== 'echo'), want ? [want] : [], `${window} ${lines} ${e}`);
      assert.ok(live(h).hooks[e].some(g => g.hooks[0].command === 'echo'), 'the owner\'s stays');
    }
    assert.deepEqual([script, usageScript, runScript].map(f => existsSync(f(h))), [window > 0, lines !== null, window > 0 || lines !== null], `${window} ${lines}`);
  }
});

// PACT-509 C2, C5
test('PACT-509: an install over a PostToolUse entry moves it to PostToolBatch, leaves the owner\'s PostToolUse hook, and names the Claude Code it needs', async t => {
  const repo = sharedRepo();
  const h = home(t);
  passed(await applyBoundInProcess(repo, h));
  const mine = { hooks: [{ type: 'command', command: 'echo', args: ['mine'] }] };
  const doc = live(h);
  const { PostToolBatch: [entry], ...rest } = doc.hooks;
  doc.hooks = { ...rest, PostToolUse: [entry, ...oldGroups(h, 400000, 'UserPromptSubmit'), mine] };
  writeLive(h, doc);
  const recPath = join(h, '.pact', 'install.json');
  writeFileSync(recPath, readFileSync(recPath, 'utf8').replaceAll('"hooks.PostToolBatch"', '"hooks.PostToolUse"'));
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^Drift: 0$/m);
  assert.match(dry.stdout, /^ {2}hook PostToolBatch: added$/m, dry.out);
  assert.match(dry.stdout, /^ {2}hook PostToolUse: removed$/m, dry.out);
  assert.match(dry.stdout, /^ {2}NOTE: the PostToolBatch hook needs Claude Code 2\.1\.318/m, dry.out);
  passed(await applyBoundInProcess(repo, h));
  assert.deepEqual(live(h).hooks.PostToolBatch, [entry]);
  assert.deepEqual(live(h).hooks.PostToolUse, [mine]);
});

// PACT-361 C6
test('PACT-361 C6: a recorded Node that is gone draws a WARN and a NEXT line, and an apply writes the one in use', async t => {
  const repo = sharedRepo();
  const h = home(t);
  passed(await applyBoundInProcess(repo, h));
  const good = live(h);
  const quiet = await installInProcess(repo, h);
  assert.doesNotMatch(quiet.stdout, /which is gone/, quiet.out);
  const gone = join(h, 'old', process.platform === 'win32' ? 'node.exe' : 'node');
  const recPath = join(h, '.pact', 'install.json');
  const swap = text => text.replaceAll(JSON.stringify(good.hooks.Stop[0].hooks[0].command), JSON.stringify(gone));
  writeLive(h, JSON.parse(swap(JSON.stringify(good))));
  writeFileSync(recPath, swap(readFileSync(recPath, 'utf8')));
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.equal(dry.stdout.split(/\r?\n/).filter(l => l === `WARN: the pact's hooks start ${gone}, which is gone, so none of their warnings or reminders shows.`).length, 1, dry.out);
  assert.match(dry.stdout, /which is gone,[^\n]*\nNEXT: run this install's --apply with the Node you use now;/, dry.out);
  passed(await applyBoundInProcess(repo, h));
  assert.deepEqual(live(h).hooks, good.hooks);
});
