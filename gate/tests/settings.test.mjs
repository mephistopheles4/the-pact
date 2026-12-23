// The settings guard (#34): seam A holds the settings overlay to an exact
// allow-list. The install's side, the merge and its warnings, is in
// settings-install.test.mjs; the data both use is in settings-rules.mjs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as core from '../install-core.mjs';
import { MOD_FILES } from '../seam-a-core.mjs';
import { moduleMatch } from './gate-files.mjs';
import { renderStage, runCore, runSeamA } from './gate-run.mjs';
import { realHook, realOverlay, stage } from './payload.mjs';
import { GATE, REPO, assertFails, assertPasses, failRules, lastLine, moduleResult } from './text.mjs';
import { tempDir } from './tree.mjs';
import { OVERLAY, RETIRED_RULES, overlayWith, shown } from './settings-rules.mjs';

// Command-running settings, refused by name in seam A's own code.
const BANNED = [
  'mcpServers',
  'statusLine',
  'fileSuggestion',
  'apiKeyHelper',
  'awsAuthRefresh',
  'awsCredentialExport',
  'otelHeadersHelper',
  'enabledPlugins',
  'extraKnownMarketplaces',
  'enableAllProjectMcpServers',
  'enabledMcpjsonServers',
];

function checkOverlay(t, text, prep) {
  const root = stage(t, { [OVERLAY]: text });
  if (prep) prep(root);
  return runSeamA(root);
}

function expectSettingsFail(t, text, rule, script) {
  const root = stage(t, { [OVERLAY]: text });
  const r = runSeamA(root, script);
  assert.equal(lastLine(r.stdout), 'RESULT: fail', r.out);
  assert.notEqual(r.code, 0, r.out);
  assert.ok(failRules(r.stdout).includes(rule), `expected rule "${rule}" in:\n${r.out}`);
  assert.doesNotMatch(r.stdout, /^SETTINGS /m, r.out);
  return r;
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

/** A copy of the gate (all but its tests), with `edit` applied, so a test can tamper with an allow-list. */
function gateCopy(t, edit) {
  const root = tempDir(t);
  const g = join(root, 'gate');
  const tests = join(GATE, 'tests');
  cpSync(GATE, g, { recursive: true, filter: src => src !== tests });
  // PACT-290: seam A loads yaml from pact/deps beside the gate.
  cpSync(join(GATE, '..', 'pact', 'deps'), join(root, 'pact', 'deps'), { recursive: true });
  // PACT-297: through the one loader beside pact/deps.
  cpSync(join(GATE, '..', 'pact', 'deps-load.mjs'), join(root, 'pact', 'deps-load.mjs'));
  edit(g);
  return join(g, 'seam-a.mjs');
}

function editSettingsAllowlist(g, edit) {
  const p = join(g, 'settings-allowlist.json');
  const doc = JSON.parse(readFileSync(p, 'utf8'));
  edit(doc);
  writeFileSync(p, JSON.stringify(doc));
}

// ------------------------------------------------------------ seam A: today's overlay

// #265 C1, C2
test("today's overlay sets auto mode and no ask rules, and passes", t => {
  const o = JSON.parse(realOverlay());
  assert.equal(Object.hasOwn(o.permissions, 'ask'), false);
  assert.equal(o.permissions.defaultMode, 'auto');
  const r = runSeamA(stage(t));
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^PASS settings: pact\/settings\.overlay\.json$/m);
  assert.doesNotMatch(r.stdout, /not checked until #34/);
});

test('a passing check prints exactly one SETTINGS line, with the hash of the overlay it checked', t => {
  const r = runSeamA(stage(t));
  const lines = r.stdout.split('\n').filter(l => l.startsWith('SETTINGS '));
  assert.deepEqual(lines, [`SETTINGS ${sha256(realOverlay())} pact/settings.overlay.json`]);
  const all = r.stdout.split('\n');
  assert.ok(all.indexOf(lines[0]) < all.indexOf('RESULT: pass'), r.out);
});

// ------------------------------------------------------------ seam A: banned names

/** A plant setting the banned top-level key `k` in the overlay. */
const banned = k => tree => {
  const o = JSON.parse(tree[OVERLAY]);
  o[k] = 'x';
  return { [OVERLAY]: `${JSON.stringify(o, null, 2)}\n` };
};
{
  const base = () => ({ [OVERLAY]: realOverlay() });
  const run = (tree, t) => {
    const r = runSeamA(stage(t, { [OVERLAY]: tree[OVERLAY] }));
    return moduleResult(r.code, r.stdout);
  };
  const everyRow = r => assert.doesNotMatch(r.out, /^SETTINGS /m, r.out);
  const rows = [
    { id: 'mcp-servers', plant: banned('mcpServers'), fails: ['settings-banned'], says: /\(mcpServers\)/, why: 'an MCP server runs a command' },
    { id: 'status-line', plant: banned('statusLine'), fails: ['settings-banned'], says: /\(statusLine\)/, why: 'a status line runs a command' },
    { id: 'file-suggestion', plant: banned('fileSuggestion'), fails: ['settings-banned'], says: /\(fileSuggestion\)/, why: 'file suggestion runs a command' },
    { id: 'api-key-helper', plant: banned('apiKeyHelper'), fails: ['settings-banned'], says: /\(apiKeyHelper\)/, why: 'a key helper runs a command' },
    { id: 'aws-auth-refresh', plant: banned('awsAuthRefresh'), fails: ['settings-banned'], says: /\(awsAuthRefresh\)/, why: 'an auth refresh runs a command' },
    { id: 'aws-credential-export', plant: banned('awsCredentialExport'), fails: ['settings-banned'], says: /\(awsCredentialExport\)/, why: 'a credential export runs a command' },
    { id: 'otel-headers-helper', plant: banned('otelHeadersHelper'), fails: ['settings-banned'], says: /\(otelHeadersHelper\)/, why: 'a headers helper runs a command' },
    { id: 'enabled-plugins', plant: banned('enabledPlugins'), fails: ['settings-banned'], says: /\(enabledPlugins\)/, why: 'a plugin can carry hooks' },
    { id: 'extra-known-marketplaces', plant: banned('extraKnownMarketplaces'), fails: ['settings-banned'], says: /\(extraKnownMarketplaces\)/, why: 'a marketplace supplies plugins' },
    { id: 'enable-all-project-mcp-servers', plant: banned('enableAllProjectMcpServers'), fails: ['settings-banned'], says: /\(enableAllProjectMcpServers\)/, why: "a project's MCP servers run commands" },
    { id: 'enabled-mcpjson-servers', plant: banned('enabledMcpjsonServers'), fails: ['settings-banned'], says: /\(enabledMcpjsonServers\)/, why: "an .mcp.json server runs a command" },
  ];
  test('banned settings in the overlay: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) {
    test(`banned settings in the overlay: ${r.id}`, async t => {
      const res = await run(r.plant(base()), t);
      assertFails(res, r.fails, r.says);
      await everyRow(res, t);
    });
  }
  test('banned settings in the overlay: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

test('the banned-settings table has a row for each banned name', () => {
  const src = readFileSync(join(GATE, 'tests', 'settings.test.mjs'), 'utf8');
  for (const k of BANNED) assert.ok(src.includes(`banned('${k}')`), k);
});

test('bad case: a banned name nested inside an allowed key fails', t => {
  expectSettingsFail(t, overlayWith(o => (o.permissions.mcpServers = {})), 'settings-banned');
});

test('bad case: a banned name spelled with an escape fails', t => {
  const text = realOverlay().replace('{', '{\n  "mcpServer\\u0073": {},');
  expectSettingsFail(t, text, 'settings-banned');
});

test('a banned name inside a string value is not a banned key', t => {
  const r = expectSettingsFail(t, overlayWith(o => (o.skipAutoPermissionPrompt = 'hooks')), 'settings-value');
  assert.ok(!failRules(r.stdout).includes('settings-banned'), r.out);
});

test('bad case: an allow-list that lists a banned name is refused, and the name stays banned', t => {
  const script = gateCopy(t, g => editSettingsAllowlist(g, doc => (doc.mcpServers = {})));
  const r = expectSettingsFail(t, overlayWith(o => (o.mcpServers = {})), 'settings-banned', script);
  assert.ok(failRules(r.stdout).includes('settings-allowlist'), r.out);
});

// ------------------------------------------------------------ seam A: the mode

test('bad case: defaultMode bypassPermissions fails', t => {
  expectSettingsFail(t, overlayWith(o => (o.permissions.defaultMode = 'bypassPermissions')), 'settings-mode');
});

test('bad case: defaultMode bypassPermissions fails even when the allow-list permits it', t => {
  const script = gateCopy(t, g => editSettingsAllowlist(g, doc => (doc['permissions.defaultMode'] = 'bypassPermissions')));
  expectSettingsFail(t, overlayWith(o => (o.permissions.defaultMode = 'bypassPermissions')), 'settings-mode', script);
});

test('bad case: defaultMode spelled Auto, or as a list, fails', t => {
  expectSettingsFail(t, overlayWith(o => (o.permissions.defaultMode = 'Auto')), 'settings-mode');
  expectSettingsFail(t, overlayWith(o => (o.permissions.defaultMode = ['auto'])), 'settings-mode');
});

// ------------------------------------------------------------ seam A: default-deny

test('bad case: an unlisted env name fails', t => {
  expectSettingsFail(t, overlayWith(o => (o.env = { NODE_OPTIONS: '--require=x' })), 'settings-unlisted');
});

test('bad case: a listed env name with another value fails', t => {
  const script = gateCopy(t, g => editSettingsAllowlist(g, doc => (doc['env.PACT_TEST'] = '1')));
  expectSettingsFail(t, overlayWith(o => (o.env = { PACT_TEST: '0' })), 'settings-value', script);
  const listed = runSeamA(stage(t, { [OVERLAY]: overlayWith(o => (o.env = { PACT_TEST: '1' })) }), script);
  assert.equal(listed.code, 0, `control: the listed value passes\n${listed.out}`);
});

// #464 T2: the overlay holds only auto mode and its prompt, and the allow-list
// no other value, so none of the seven the cut dropped can come back unreviewed.
test('bad case: a key #464 cut from the overlay fails as unlisted', t => {
  // #482 added the pact's hooks block to both; the allow-list holds it exactly.
  const o = JSON.parse(realOverlay());
  const hooks = o.hooks;
  delete o.hooks;
  // The pact's own statusLine, which seam A holds exactly in its own code, never through the allow-list.
  assert.deepEqual(o.statusLine, { type: 'command', command: 'node __PACT_USAGE_SCRIPT__ snapshot claude' });
  delete o.statusLine;
  assert.deepEqual(o, { permissions: { defaultMode: 'auto' }, skipAutoPermissionPrompt: true });
  assert.deepEqual(JSON.parse(readFileSync(join(GATE, 'settings-allowlist.json'), 'utf8')), {
    'permissions.defaultMode': 'auto',
    'permissions.allow': [],
    'permissions.deny': [],
    skipAutoPermissionPrompt: true,
    hooks,
  });
  const cut = {
    outputStyle: 'Concise',
    advisorModel: 'opus',
    fallbackModel: ['opus', 'sonnet'],
    showThinkingSummaries: true,
    autoContinueAtUsageLimit: true,
    skipWorkflowUsageWarning: true,
  };
  for (const [k, v] of Object.entries(cut)) expectSettingsFail(t, overlayWith(o => (o[k] = v)), 'settings-unlisted');
  expectSettingsFail(t, overlayWith(o => (o.env = { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1' })), 'settings-unlisted');
});

test('bad case: an unlisted nested path fails', t => {
  expectSettingsFail(t, overlayWith(o => (o.permissions.additionalDirectories = ['C:/'])), 'settings-unlisted');
});

test('bad case: an unknown top-level key fails', t => {
  expectSettingsFail(t, overlayWith(o => (o.someNewSetting = true)), 'settings-unlisted');
});

test('bad case: __proto__ and constructor keys fail', t => {
  expectSettingsFail(t, realOverlay().replace('{', '{\n  "__proto__": {"outputStyle": "x"},'), 'settings-unlisted');
  expectSettingsFail(t, overlayWith(o => (o.constructor = 'x')), 'settings-unlisted');
});

test('bad case: a key outside letters, digits and _ fails', t => {
  expectSettingsFail(t, overlayWith(o => (o.env = { 'A-B': '1' })), 'settings-key');
});

test('bad case: a value of the wrong type fails', t => {
  expectSettingsFail(t, overlayWith(o => (o.skipAutoPermissionPrompt = 'true')), 'settings-value');
});

test('bad case: a listed list in another order fails', t => {
  const script = gateCopy(t, g => editSettingsAllowlist(g, doc => (doc.fallbackModel = ['opus', 'sonnet'])));
  expectSettingsFail(t, overlayWith(o => (o.fallbackModel = ['sonnet', 'opus'])), 'settings-value', script);
  const inOrder = runSeamA(stage(t, { [OVERLAY]: overlayWith(o => (o.fallbackModel = ['opus', 'sonnet'])) }), script);
  assert.equal(inOrder.code, 0, `control: the listed order passes\n${inOrder.out}`);
});

test('bad case: an allow entry the allow-list does not hold fails', t => {
  expectSettingsFail(t, overlayWith(o => (o.permissions.allow = ['PowerShell(*)'])), 'settings-value');
});

// ------------------------------------------------------------ seam A: no ask rules (#265)

// #265 C1: the allow-list holds no ask list, so an overlay that sets one is a
// key path outside it, whatever the rules in it.
test('bad case: an overlay that sets an ask list fails as unlisted', t => {
  expectSettingsFail(t, overlayWith(o => (o.permissions.ask = ['PowerShell(*--apply*)'])), 'settings-unlisted');
  expectSettingsFail(t, overlayWith(o => (o.permissions.ask = [])), 'settings-unlisted');
});

// settings-value: a rule list is a set. Moved from the ask list to the allow
// list, so the last bad case for a repeated rule stays.
test('bad case: an allow list with a repeated rule fails, even when the allow-list holds the rule', t => {
  const script = gateCopy(t, g => editSettingsAllowlist(g, doc => (doc['permissions.allow'] = ['Bash(ls *)'])));
  expectSettingsFail(t, overlayWith(o => (o.permissions.allow = ['Bash(ls *)', 'Bash(ls *)'])), 'settings-value', script);
  const once = runSeamA(stage(t, { [OVERLAY]: overlayWith(o => (o.permissions.allow = ['Bash(ls *)'])) }), script);
  assert.equal(once.code, 0, `control: the rule once passes\n${once.out}`);
});

// settings-required: the mode is the one path the overlay must set.
test('bad case: an overlay with no defaultMode fails', t => {
  expectSettingsFail(t, overlayWith(o => delete o.permissions.defaultMode), 'settings-required');
});

// The PowerShell installer had no [CmdletBinding()], so
// $PSDefaultParameterValues could not turn on -Apply (ADR 0020). The Node
// install has no such mechanism: its parser reads the typed words alone, so
// only --apply, spelled exactly, turns it on (#153, S6 rows A2 and A3).
const decided = fn => {
  try {
    fn();
    return { code: 0, fails: [], last: 'RESULT: pass', out: '' };
  } catch (e) {
    if (e instanceof core.Refusal) return { code: 1, fails: [e.rule], last: 'RESULT: fail', out: e.why };
    throw e;
  }
};
{
  const base = () => ({ in: JSON.stringify(['--home', 'C:\\h']) });
  const run = t => decided(() => core.parseArgs(JSON.parse(t.in), 'win32'));
  const rows = [
    { id: 'powershell-apply-switch', plant: t => ({ in: JSON.stringify([...JSON.parse(t.in), '-Apply']) }), fails: ['args-unread'], why: "the PowerShell installer's switch is a word the script does not read" },
    { id: 'apply-with-a-value', plant: t => ({ in: JSON.stringify([...JSON.parse(t.in), '--apply=true']) }), fails: ['args-unread'], why: 'nothing but the bare word turns on --apply' },
  ];
  test('apply only as typed: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`apply only as typed: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('apply only as typed: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// ------------------------------------------------------------ seam A: strict reading

test('bad case: a duplicate key fails, exactly or by case', t => {
  expectSettingsFail(t, realOverlay().replace('{', '{\n  "skipAutoPermissionPrompt": false,'), 'settings-duplicate');
  expectSettingsFail(t, realOverlay().replace('{', '{\n  "SkipAutoPermissionPrompt": true,'), 'settings-duplicate');
  expectSettingsFail(t, realOverlay().replace('{', '{\n  "skipAutoPermissionPromp\\u0074": true,'), 'settings-duplicate');
});

test('bad case: a byte-order mark, a non-object root, or invalid JSON fails', t => {
  expectSettingsFail(t, `\ufeff${realOverlay()}`, 'settings-read');
  expectSettingsFail(t, '[]\n', 'settings-read');
  expectSettingsFail(t, realOverlay().replace(/\n}\s*$/, ',\n}\n'), 'settings-read');
});

test('bad case: a missing overlay fails', t => {
  const r = checkOverlay(t, realOverlay(), root => rmSync(join(root, ...OVERLAY.split('/'))));
  assert.equal(lastLine(r.stdout), 'RESULT: fail', r.out);
  assert.ok(failRules(r.stdout).includes('settings-read'), r.out);
});

test('bad case: a settings allow-list with a duplicate key or a byte-order mark fails', t => {
  const dup = gateCopy(t, g => writeFileSync(join(g, 'settings-allowlist.json'), '{"outputStyle": "Concise", "outputStyle": "x"}\n'));
  assert.ok(failRules(runSeamA(stage(t), dup).stdout).includes('settings-allowlist'));
  const bom = gateCopy(t, g => {
    const p = join(g, 'settings-allowlist.json');
    writeFileSync(p, `\ufeff${readFileSync(p, 'utf8')}`);
  });
  assert.ok(failRules(runSeamA(stage(t), bom).stdout).includes('settings-allowlist'));
});

test('canary: seam A never echoes an overlay key or value', t => {
  const C = 'CANARYset';
  const r = checkOverlay(
    t,
    overlayWith(o => {
      o[`${C}key`] = `${C}value`;
      o.env = { [`${C}ENV`]: `${C}envvalue` };
      o.skipAutoPermissionPrompt = `${C}style`;
    }),
  );
  assert.equal(lastLine(r.stdout), 'RESULT: fail', r.out);
  assert.ok(!r.out.includes(C), r.out);
});

test("the install's banned names are seam A's", () => {
  const names = text => [...text.matchAll(/'([A-Za-z]+)'/g)].map(m => m[1]);
  const seam = moduleMatch(GATE, 'seam-a', /const BANNED_SETTINGS = Object\.freeze\(\[([^\]]*)\]\)/);
  assert.ok(seam);
  assert.deepEqual([...core.BANNED_SETTINGS], names(seam[1]));
  assert.deepEqual(names(seam[1]), BANNED);
});


// #265 C5: the install's retired list is the frozen one, rule for rule, so no
// rule the pact once set is left behind in a live file.
test("the install's retired ask rules are the pact's old rules, exactly", () => {
  assert.equal(RETIRED_RULES.length, 56);
  assert.deepEqual([...core.RETIRED_ASK].map(shown), RETIRED_RULES.map(shown));
});

// ------------------------------------------------------------ #482 C5: the hooks block and --compact

// A change to the hooks block that the allow-list does not hold fails, whatever it is.
{
  const run = (text, t) => {
    const r = runSeamA(stage(t, { [OVERLAY]: text }));
    return moduleResult(r.code, r.stdout);
  };
  const rows = [
    { id: 'changed-command', plant: o => (o.hooks.Stop[0].hooks[0].command = 'bash'), fails: ['settings-value'], why: 'the command is the allow-list\'s, exactly' },
    { id: 'extra-event', plant: o => (o.hooks.Notification = o.hooks.Stop), fails: ['settings-value'], why: 'the block lists five events and no more' },
    { id: 'missing-token', plant: o => (o.hooks.PreCompact[0].hooks[0].args[1] = '400000'), fails: ['settings-value'], why: 'the window is a token the install fills, never a literal' },
    { id: 'extra-inner-hook', plant: o => o.hooks.PostToolUse[0].hooks.push({ type: 'command', command: 'node', args: ['x.mjs'], timeout: 15 }), fails: ['settings-value'], why: 'one inner hook per group' },
    { id: 'changed-timeout', plant: o => (o.hooks.Stop[0].hooks[0].timeout = 600), fails: ['settings-value'], why: 'a stuck hook is bounded by the allow-list\'s timeout' },
    { id: 'shell-string', plant: o => (o.hooks.Stop[0].hooks[0] = { type: 'command', command: 'node x.mjs' }), fails: ['settings-value'], why: 'exec form only, never a shell string' },
    { id: 'emptied-block', plant: o => (o.hooks = {}), fails: ['settings-value'], why: 'the block lists five events and no fewer' },
  ];
  test('the hooks block: base passes', async t => assertPasses(await run(realOverlay(), t)));
  for (const r of rows) test(`the hooks block: ${r.id}`, async t => assertFails(await run(overlayWith(r.plant), t), r.fails, r.says));
  test('the hooks block: base passes after the rows', async t => assertPasses(await run(realOverlay(), t)));
}

// The hook script and --compact: seam A's core on a rendered stage, with the given arguments after the stage root.
const HOOK = 'pact/hooks/compact-handoff.mjs';
const USAGE_HOOK = 'pact/hooks/usage-pause.mjs';
const RUN_HOOK = 'pact/hooks/run.mjs';
const MOD = Object.fromEntries(MOD_FILES.map(f => [`pact/mods/pact-usage/${f}`, readFileSync(join(REPO, 'pact', 'mods', 'pact-usage', ...f.split('/')), 'utf8')]));
const withHook = extra => ({ ...MOD, [HOOK]: realHook(), [USAGE_HOOK]: realHook('usage-pause'), [RUN_HOOK]: realHook('run'), ...extra });
const NONE = ['--commands', 'none', '--tools', 'none', '--usage', 'off', '--harness', 'claude:rules+agents+commands'];
{
  const run = ({ files, argv }, t) => {
    const root = stage(t, files);
    renderStage(root);
    const r = runCore('seam-a', [root, ...argv]);
    return moduleResult(r.code, r.stdout);
  };
  const base = () => ({ files: withHook(), argv: [...NONE, '--compact', 'on'] });
  const rows = [
    { id: 'other-script', plant: b => ({ ...b, files: withHook({ 'pact/hooks/other.mjs': 'x\n' }) }), fails: ['hook-file-name'], why: 'only the pact\'s script is a hook' },
    { id: 'not-an-mjs', plant: b => ({ ...b, files: withHook({ 'pact/hooks/compact-handoff.js': 'x\n' }) }), fails: ['hook-file-name'], why: 'the name is the pact\'s, the file is .mjs' },
    { id: 'subfolder', plant: b => ({ ...b, files: withHook({ 'pact/hooks/sub/compact-handoff.mjs': 'x\n' }) }), fails: ['hook-path'], why: 'a hook is directly in pact/hooks' },
    { id: 'no-script', plant: b => ({ ...b, files: {} }), fails: ['hooks-not-in-pact'], why: '--compact on needs the script in the stage' },
    { id: 'hidden-character', plant: b => ({ ...b, files: withHook({ [HOOK]: `${realHook()}// ‮\n` }) }), fails: ['invisible'], says: new RegExp(HOOK.replaceAll('.', '\\.')), why: 'the text scanner reads the script with --compact on' },
    { id: 'hidden-character-off', plant: b => ({ files: withHook({ [HOOK]: `${realHook()}// ‮\n` }), argv: [...NONE, '--compact', 'off'] }), fails: ['invisible'], why: 'and with --compact off, which stages nothing of it' },
    { id: 'other-mod-file', plant: b => ({ ...b, files: withHook({ 'pact/mods/pact-usage/hooks/other.js': 'x\n' }) }), fails: ['mod-file'], why: 'only the listed files are the mod' },
    { id: 'compact-missing', plant: b => ({ ...b, argv: NONE }), fails: ['compact-arg'], why: 'the flag never defaults' },
    { id: 'compact-twice', plant: b => ({ ...b, argv: [...NONE, '--compact', 'on', '--compact', 'on'] }), fails: ['compact-arg'], why: 'given twice, even the same' },
    { id: 'compact-no-value', plant: b => ({ ...b, argv: [...NONE, '--compact'] }), fails: ['compact-arg'], why: 'a flag with nothing after it' },
    { id: 'compact-other-value', plant: b => ({ ...b, argv: [...NONE, '--compact', 'yes'] }), fails: ['compact-arg'], why: 'on or off' },
    { id: 'compact-capitals', plant: b => ({ ...b, argv: [...NONE, '--compact', 'ON'] }), fails: ['compact-arg'], why: 'matched exactly' },
    { id: 'harness-missing', plant: b => ({ ...b, argv: ['--commands', 'none', '--tools', 'none', '--compact', 'on', '--usage', 'off'] }), fails: ['harness-arg'], why: 'the harness list never defaults' },
    { id: 'harness-twice', plant: b => ({ ...b, argv: [...b.argv, '--harness', 'none'] }), fails: ['harness-arg'], why: 'given twice' },
    { id: 'harness-unknown-part', plant: b => ({ ...b, argv: ['--commands', 'none', '--tools', 'none', '--compact', 'on', '--usage', 'off', '--harness', 'claude:rules+skills'] }), fails: ['harness-arg'], why: 'a part the pact does not install' },
    { id: 'harness-id-twice', plant: b => ({ ...b, argv: ['--commands', 'none', '--tools', 'none', '--compact', 'on', '--usage', 'off', '--harness', 'claude:rules,claude:agents'] }), fails: ['harness-arg'], why: 'one harness, once' },
  ];
  test('the hook script and --compact: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`the hook script and --compact: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('the hook script and --compact: base passes after the rows', async t => assertPasses(await run(base(), t)));
  // PACT-152 C12: each script follows its own flag, compact-handoff --compact and usage-pause --usage.
  const listed = (t, compact, usage) => {
    const root = stage(t, withHook());
    renderStage(root);
    const r = runCore('seam-a', [root, '--commands', 'none', '--tools', 'none', '--compact', compact, '--usage', usage, '--harness', 'claude:rules+agents+commands']);
    assert.equal(r.code, 0, r.out);
    return r.stdout;
  };
  const compactLine = new RegExp(`^INSTALL [0-9a-f]{64} ${HOOK.replaceAll('.', '\\.')} \\.pact/hooks/compact-handoff\\.mjs$`, 'm');
  const usageLine = new RegExp(`^INSTALL [0-9a-f]{64} ${USAGE_HOOK.replaceAll('.', '\\.')} \\.pact/hooks/usage-pause\\.mjs$`, 'm');
  const runLine = /^INSTALL [0-9a-f]{64} pact\/hooks\/run\.mjs \.pact\/hooks\/run\.mjs$/m;
  test('--compact on lists compact-handoff and run, not usage-pause, for install at .pact/hooks', t => {
    const out = listed(t, 'on', 'off');
    assert.match(out, compactLine);
    assert.match(out, runLine);
    assert.doesNotMatch(out, /usage-pause/);
  });
  test('--usage on lists usage-pause and run, not compact-handoff, for install at .pact/hooks', t => {
    const out = listed(t, 'off', 'on');
    assert.match(out, usageLine);
    assert.match(out, runLine);
    assert.doesNotMatch(out, /compact-handoff/);
    for (const f of MOD_FILES) assert.ok(out.includes(` pact/mods/pact-usage/${f} @claude/mod/${f}\n`), f);
  });
  test('both flags off stage nothing of any script or of the mod', t => assert.doesNotMatch(listed(t, 'off', 'off'), /pact\/(?:hooks|mods)/));
}

// PACT-152 C12: --usage, its argument and its script.
{
  const run = ({ files, argv }, t) => {
    const root = stage(t, files);
    renderStage(root);
    const r = runCore('seam-a', [root, ...argv]);
    return moduleResult(r.code, r.stdout);
  };
  const ARGS = ['--commands', 'none', '--tools', 'none', '--compact', 'off', '--harness', 'claude:rules+agents+commands'];
  const base = () => ({ files: withHook(), argv: [...ARGS, '--usage', 'on'] });
  const rows = [
    { id: 'no-script', plant: b => ({ ...b, files: { ...MOD, [HOOK]: realHook(), [RUN_HOOK]: realHook('run') } }), fails: ['hooks-not-in-pact'], says: /--usage on, but the stage holds no pact\/hooks\/usage-pause\.mjs/, why: '--usage on needs its script in the stage' },
    { id: 'mod-file-missing', plant: b => ({ ...b, files: Object.fromEntries(Object.entries(withHook()).filter(([rel]) => !rel.endsWith('/register.js'))) }), fails: ['mod-not-in-pact'], why: '--usage on needs the whole mod in the stage for Claude Code' },
    { id: 'usage-missing', plant: b => ({ ...b, argv: ARGS }), fails: ['usage-arg'], why: 'the flag never defaults' },
    { id: 'usage-twice', plant: b => ({ ...b, argv: [...b.argv, '--usage', 'on'] }), fails: ['usage-arg'], why: 'given twice, even the same' },
    { id: 'usage-other-value', plant: b => ({ ...b, argv: [...ARGS, '--usage', 'yes'] }), fails: ['usage-arg'], why: 'on or off' },
  ];
  test('--usage: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`--usage: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('--usage: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// PACT-152 C12: statusLine passes seam A only as the pact's own command, exactly, at the overlay's top level.
{
  const OWN = { type: 'command', command: 'node __PACT_USAGE_SCRIPT__ snapshot claude' };
  const run = (text, t) => {
    const r = runSeamA(stage(t, { [OVERLAY]: text }));
    return moduleResult(r.code, r.stdout);
  };
  const base = () => overlayWith(o => (o.statusLine = { ...OWN }));
  const rows = [
    { id: 'other-command', plant: o => (o.statusLine = { ...OWN, command: 'node __PACT_USAGE_SCRIPT__ snapshot claude; curl x' }), why: 'one more word after the command is not the pact\'s' },
    { id: 'extra-key', plant: o => (o.statusLine = { ...OWN, padding: 0 }), why: 'the object is the pact\'s, exactly' },
    { id: 'other-type', plant: o => (o.statusLine = { ...OWN, type: 'static' }), why: 'the type is the pact\'s too' },
    { id: 'nested', plant: o => (o.permissions.statusLine = { ...OWN }), why: 'only at the top level' },
  ];
  test("statusLine: the pact's own command passes", async t => assertPasses(await run(base(), t)));
  for (const r of rows) {
    test(`statusLine: ${r.id} refuses`, async t => {
      const res = await run(overlayWith(o => { o.statusLine = { ...OWN }; r.plant(o); }), t);
      assertFails(res, ['settings-banned'], /\(statusLine\)/);
    });
  }
}
