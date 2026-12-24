// The settings guard (#34), the install's side: the install merges the
// overlay without losing the owner's rules, warns about the live file, binds
// the overlay seam A checked, and never prints a live value. Seam A's checks,
// which never install, are in settings.test.mts.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { plantModule } from './gate-files.mts';
import { applyBound, applyBoundInProcess, commitAll, home, installInProcess, listTree, makeRepo, refused, sharedRepo } from './install-harness.mts';
import { OVERLAY, RETIRED_RULES, overlayWith, shown } from './settings-rules.mts';
import { TERMINAL_ASK } from '../install-core.mjs';

// ------------------------------------------------------------ install: the merge

/** The live settings file, owner-only as Claude Code writes it, so the dry run's warning about a widened file stays out of these cases. */
function writeLive(h, doc) {
  writeFileSync(join(h, '.claude', 'settings.json'), typeof doc === 'string' ? doc : JSON.stringify(doc, null, 2), { mode: 0o600 });
}

function readLive(h) {
  return JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8'));
}

// #265 C7: an install into a home whose settings hold every retired rule
// names each removal in the dry run, adds only the terminal ask rule (PACT-240), takes them all out on
// --apply, keeps the owner's own rule, and the next dry run is quiet.
test('--apply removes the retired ask rules, keeps the owner\'s own, sets auto mode, verifies it, and the next dry run is quiet', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeLive(h, { permissions: { ask: [...RETIRED_RULES, 'Bash(git push *)'] } });
  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.stdout, new RegExp(`^NOTE: settings\\.json holds ${RETIRED_RULES.length} of the pact's retired ask rules; --apply removes them\\.$`, 'm'), dry.out);
  const removed = dry.stdout.split('\n').filter(l => l.startsWith('  - permissions.ask: '));
  assert.deepEqual(removed.map(l => l.slice('  - permissions.ask: '.length)).sort(), RETIRED_RULES.map(shown).sort());
  assert.deepEqual(dry.stdout.split('\n').filter(l => l.startsWith('  + permissions.ask: ')),TERMINAL_ASK.map(r => `  + permissions.ask: ${r}`), dry.out);
  const r = applyBound(repo, h);
  assert.equal(r.code, 0, r.out);
  const live = readLive(h);
  assert.deepEqual(live.permissions.ask, ['Bash(git push *)', ...TERMINAL_ASK]);
  assert.equal(live.permissions.defaultMode, 'auto');
  assert.match(r.stdout, /^OK {7}settings\.json \(auto mode, no retired ask rules\)$/m, r.out);
  const again = await installInProcess(repo, h);
  assert.equal(again.code, 0, again.out);
  assert.match(again.stdout, /^settings\.json: unchanged$/m, again.out);
  // The pact's default's security-defaults line shows on every dry run with no configuration of your own (#183 T4a); no other warning does.
  // ADR 0094: the only top-level warning left is the pact's default's own security-defaults line.
  const warns = again.stdout.split(/\r?\n/).filter(l => l.startsWith('WARN: '));
  assert.equal(warns.length, 1, again.out);
  assert.match(warns[0], /^WARN: SECURITY DEFAULTS: you have no configuration of your own, so the pact's default configuration \(Level 3 · Full\) renders; it edits tiers, sensitive, workflow, cost-limits, which changes the pact's security defaults; .* The default is unchanged since the last install\.$/, again.out);
  assert.doesNotMatch(again.stdout, /retired ask rules/m, again.out);
});
// #464 T2: the overlay no longer sets these keys; a live file that holds them keeps them.
test('--apply keeps the keys #464 cut from the overlay in a live file that holds them', async t => {
  const repo = sharedRepo();
  const h = home(t);
  const mine = {
    // Values the overlay never set, so writing the old defaults back would fail here.
    env: { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '0' },
    outputStyle: 'Explanatory',
    advisorModel: 'sonnet',
    fallbackModel: ['sonnet'],
    showThinkingSummaries: false,
    autoContinueAtUsageLimit: false,
    skipWorkflowUsageWarning: false,
  };
  writeLive(h, mine);
  const r = await applyBoundInProcess(repo, h);
  assert.equal(r.code, 0, r.out);
  const live = readLive(h);
  for (const k of Object.keys(mine)) assert.deepEqual(live[k], mine[k], k);
  assert.equal(live.permissions.defaultMode, 'auto');
  assert.equal(live.skipAutoPermissionPrompt, true);
});

test('a live file the merge cannot read draws a plain warning, and -Apply refuses before writing anything', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeLive(h, '[1]\n');
  const dry = await installInProcess(repo, h);
  assert.match(dry.stdout, /^WARN: settings\.json is not a strict JSON object/m, dry.out);
  // PACT-240: the terminal ask rule is not added to a file left untouched, and the dry run names it.
  assert.ok(dry.stdout.includes(`WARN: settings.json is left untouched, so the ask rule on typing into your terminal is not added: ${TERMINAL_ASK.join(', ')}`), dry.out);
  const r = await installInProcess(repo, h, { apply: true });
  refused(r);
  assert.match(r.stdout, /settings\.json/, r.out);
  assert.deepEqual(listTree(h), ['.claude', join('.claude', 'settings.json')]);
  assert.equal(readFileSync(join(h, '.claude', 'settings.json'), 'utf8'), '[1]\n');
});

// PACT-240: the terminal ask rule stays while Claude Code is in, and goes with it; the owner's own copy stays.
test('the terminal ask rule is recorded, kept on a second install, and taken out with Claude Code; an identical rule the owner wrote stays', async t => {
  const repo = sharedRepo();
  const withCodex = ask => {
    const h = home(t);
    mkdirSync(join(h, '.codex'));
    mkdirSync(join(h, '.pact'), { recursive: true });
    writeLive(h, { permissions: { ask } });
    return h;
  };
  const config = (h, harnesses) => writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, harnesses: { install: harnesses } })}\n`);
  const recordedAsk = h => JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8')).entries.filter(e => e.key === 'permissions.ask').map(e => e.value);
  const h = withCodex(['Bash(mine)']);
  config(h, ['claude', 'codex']);
  const first = await applyBoundInProcess(repo, h);
  assert.equal(first.code, 0, first.out);
  assert.deepEqual(readLive(h).permissions.ask, ['Bash(mine)', ...TERMINAL_ASK]);
  assert.deepEqual(recordedAsk(h), [...TERMINAL_ASK]);
  const again = await installInProcess(repo, h);
  assert.equal(again.code, 0, again.out);
  assert.doesNotMatch(again.stdout, /permissions\.ask: mcp__terminal/, again.out);
  config(h, ['codex']);
  const out = await installInProcess(repo, h);
  assert.ok(out.stdout.includes(`  - permissions.ask: ${TERMINAL_ASK[0]}`), out.out);
  const off = await applyBoundInProcess(repo, h);
  assert.equal(off.code, 0, off.out);
  assert.deepEqual(readLive(h).permissions.ask, ['Bash(mine)']);
  // The bad case: a copy the owner wrote before any install is not the pact's, so taking Claude Code out leaves it.
  const own = withCodex([...TERMINAL_ASK]);
  config(own, ['claude', 'codex']);
  const ownIn = await applyBoundInProcess(repo, own);
  assert.equal(ownIn.code, 0, ownIn.out);
  assert.deepEqual(recordedAsk(own), [], 'the owner\'s copy is not recorded');
  config(own, ['codex']);
  const ownOut = await applyBoundInProcess(repo, own);
  assert.equal(ownOut.code, 0, ownOut.out);
  assert.deepEqual(readLive(own).permissions.ask, [...TERMINAL_ASK]);
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('canary: the install never prints a live value, a live env name, a live permission entry or a live key value', async t => {
  const C = 'CANARYlive';
  const repo = sharedRepo();
  const h = home(t);
  writeLive(h, {
    // A live env name is counted, never printed (#210, at Test): one name carries the canary too.
    env: { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: `${C}env`, OTHER: `${C}other`, [`${C}NAME`]: 'x' },
    permissions: { allow: [`Bash(echo ${C}allow)`, 'Bash(a *)'], deny: [`Bash(${C}deny)`], ask: [`Bash(${C}ask)`] },
    outputStyle: `${C}style`,
    theme: `${C}theme`,
  });
  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.ok(!dry.out.includes(C), dry.out);
  const r = await applyBoundInProcess(repo, h);
  assert.equal(r.code, 0, r.out);
  assert.ok(!r.out.includes(C), r.out);
});

// ------------------------------------------------------------ install: binding the checked overlay

function plantSeamA(root, from, to) {
  plantModule(join(root, 'gates'), 'seam-a', from, to);
}

test('bad case: a seam A that reports another overlay hash refuses', async t => {
  const repo = makeRepo(t, root => plantSeamA(root, '// @@TEST-SETTINGS-HOOK@@', "settingsHash = '0'.repeat(64);"));
  const h = home(t);
  const r = await installInProcess(repo, h, { apply: true });
  refused(r);
  assert.match(r.stdout, /^REFUSED: the settings overlay's hash does not match the one the check passed\./m, r.out);
});

test('bad case: a banned key in the committed overlay refuses, and -Apply changes nothing', async t => {
  const repo = makeRepo(t);
  writeFileSync(join(repo, OVERLAY), overlayWith(o => (o.statusLine = { type: 'command', command: 'x' })));
  commitAll(repo);
  const h = home(t);
  const r = await installInProcess(repo, h, { apply: true });
  refused(r);
  assert.match(r.stdout, /^seam-a\| FAIL settings-banned: pact\/settings\.overlay\.json: .*\(statusLine\)$/m, r.out);
  assert.throws(() => readFileSync(join(h, '.claude', 'settings.json')));
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('bad case: an -Apply whose written settings lack the guard reports a mismatch and exits non-zero', async t => {
  // The merge writes what settingsText returns (#153, S8); planted to write an empty object.
  const repo = makeRepo(t, root => {
    const p = join(root, 'gates', 'install-core.mjs');
    const s = readFileSync(p, 'utf8');
    const from = 'export const settingsText = m => `${JSON.stringify(toJsonValue(m), null, 2)}\\n`;';
    assert.equal(s.split(from).length, 2);
    writeFileSync(p, s.replace(from, () => "export const settingsText = () => '{}\\n';"));
  });
  const h = home(t);
  writeLive(h, { theme: 'dark' });
  const r = await applyBoundInProcess(repo, h);
  assert.notEqual(r.code, 0, r.out);
  // #265 C6
  assert.match(r.stdout, /^MISMATCH settings\.json \(auto mode is off or a retired ask rule remains\)$/m, r.out);
});

test('the dry run no longer says the overlay is unchecked', async t => {
  const r = await installInProcess(sharedRepo(), home(t));
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.stdout, /not checked until #34/);
});
