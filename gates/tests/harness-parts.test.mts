// Every part the install puts into a harness has a recorded check there, or a
// recorded gap (PACT-379). One install into a home with every known harness,
// tool, setting and command on; each bad case edits the files read from it, in
// memory. How a part and its form are read is in harness-parts.mts.
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { core } from './install-modules.mts';
import { SETTINGS } from '../render-core.mjs';
import { DEFAULT_COMMANDS, PACT_COMMANDS, PACT_TOOLS } from '../shared.mts';
import { check, partsOf } from './harness-parts.mts';
import { applyBoundInProcess, home, passed, sharedRepo } from './install-harness.mts';
import { REPO } from './text.mts';
import { writeTree } from './tree.mts';

const json = rel => JSON.parse(readFileSync(join(REPO, ...rel.split('/')), 'utf8'));
const KNOWN = json('harnesses/known.json');
const RECORD = json('harnesses/verified.json');
// Each setting at a value that turns it on. A setting the renderer gains and this lacks fails C1.
const SETTINGS_ON = { 'usage-pause': 95, 'usage-pause-session': 90, 'auto-compact-window': 400000, 'agent-identity': true, 'password-manager': 'proton-pass' };
const app = (id, n) => ({ app_id: 2000000 + n, slug: `example-owner-${id}`, bot_login: `example-owner-${id}[bot]`, bot_id: 3000000 + n });
const APPS = Object.fromEntries(KNOWN.map((h, i) => [h.id, app(h.id, i + 1)]));

/** Every file under `dir` of the home but the pact's own folder, by its path there, a file reached through a linked folder marked. */
function filesUnder(root, dir = '', link = false) {
  return Object.assign({}, ...readdirSync(join(root, dir)).filter(name => dir || name !== '.pact').map(name => {
    const rel = dir ? `${dir}/${name}` : name;
    const linked = link || lstatSync(join(root, rel)).isSymbolicLink();
    try {
      return { [rel]: { text: readFileSync(join(root, rel), 'utf8'), link: linked } };
    } catch (e) {
      if (e.code !== 'EISDIR') throw e;
      return filesUnder(root, rel, linked);
    }
  }));
}

let installed: Record<string, { text: string; link?: boolean }> | null = null;
/** The harness files one full install writes. */
async function files(t) {
  if (installed !== null) return structuredClone(installed);
  const h = home(t);
  // The CLI's folder too: without it the install writes no status line and no CLI allow rules for Antigravity.
  for (const dir of ['.codex', '.gemini/config', dirname(core.AG_CLI_SETTINGS)]) mkdirSync(join(h, dir), { recursive: true });
  writeTree(h, {
    '.pact/github.json': JSON.stringify({ schema: 1, owner: { login: 'example-owner', id: 1000001 }, apps: APPS }),
    '.pact/gh-app-claude.gitconfig': core.identityGitconfigText({ userHome: h, binary: join(h, 'gh-app-auth'), app: APPS.claude, xdg: false }),
    ...Object.fromEntries(core.GH_ENV_PROVIDERS.map(p => [core.ghAppAuthConfigRel(p), 'version: "1"\n'])),
    '.pact/config.json': JSON.stringify({ schema: 1, tools: PACT_TOOLS, commands: PACT_COMMANDS.filter(c => !DEFAULT_COMMANDS.includes(c)), settings: SETTINGS_ON }),
  });
  const planted = Object.keys(filesUnder(h));
  passed(await applyBoundInProcess(sharedRepo(), h, { env: { CLAUDECODE: undefined, CLAUDE_CODE_REMOTE: undefined } } as any));
  installed = filesUnder(h);
  // Not the install's: what this test put there, and the mark left by the stand-in for the identity step.
  for (const rel of [...planted, 'identity-runs']) delete installed[rel];
  // The real identity step writes this file, so its text comes from its builder.
  installed[core.CODEX_IDENTITY_RULES_REL] = { text: core.codexIdentityRulesText() };
  return structuredClone(installed);
}
const exists = rel => existsSync(join(REPO, ...rel.split('/')));
const failures = (found, record = RECORD) => check(partsOf(found, KNOWN), record, exists);
/** Edits one JSON file of the set. */
function edit(found, rel, change) {
  const doc = JSON.parse(found[rel].text);
  change(doc);
  found[rel].text = JSON.stringify(doc);
}
const CLAUDE = '.claude/settings.json';
const AG = '.gemini/config/hooks.json';
const hook = (script, args = []) => ({ type: 'command', command: 'node', args: [`/home/user/.pact/hooks/${script}`, ...args], timeout: 15 });
/** Asserts one failure per [part, harness], in that order, each naming the record; returns them. */
function named(out, pairs) {
  assert.deepEqual(out.map(f => /^(.+) on (\w+): /.exec(f)?.slice(1)), pairs, out.join('\n'));
  for (const f of out) assert.match(f, /\(harnesses\/verified\.json\)[\s\S]*\nNEXT: /);
  return out;
}

// PACT-379 C1, C7.
test('every part the install writes is recorded for every known harness, in the form it is written now', async t => {
  assert.deepEqual(Object.keys(SETTINGS_ON).sort(), [...SETTINGS.keys()].sort(), 'NEXT: give the new setting a value that turns it on in SETTINGS_ON.');
  const found = await files(t);
  assert.ok(found[core.AG_CLI_SETTINGS], 'the Antigravity CLI settings are among the files read');
  const out = failures(found);
  assert.equal(out.length, 0, out.join('\n\n'));
});

// PACT-379 C2: PACT-247's mistake, a hook Antigravity was never seen to take.
test('an Antigravity hook with no record fails, and so does one written grouped where the record has it flat', async t => {
  const fresh = await files(t);
  edit(fresh, AG, d => { d['pact-hooks'].SessionStart = [{ type: 'command', command: 'node "/home/user/.pact/hooks/run.mjs" --weekly 95', timeout: 15 }]; });
  assert.match(named(failures(fresh), [['usage', 'antigravity']])[0], /\+ \.gemini\/config\/hooks\.json: pact-hooks\.SessionStart\[\]\.command: string/);
  const grouped = await files(t);
  edit(grouped, AG, d => { d['pact-hooks'].Stop = [{ hooks: d['pact-hooks'].Stop }]; });
  named(failures(grouped), [['hand-off', 'antigravity']]);
});

// PACT-379 C3: PACT-360's mistake, a hook built for Claude Code alone.
test('a hook only Claude Code has names the other harnesses, as a new script and as a new event of a known hook', async t => {
  // In an entry of its own, and in one it shares with a known hook, as the install writes a second hook on an event.
  for (const add of [d => d.hooks.Stop.push({ hooks: [hook('new-thing.mjs')] }), d => d.hooks.Stop[0].hooks.push(hook('new-thing.mjs'))]) {
    const script = await files(t);
    edit(script, CLAUDE, add);
    named(failures(script), [['hook new-thing', 'claude'], ['hook new-thing', 'codex'], ['hook new-thing', 'antigravity']]);
  }
  const event = await files(t);
  edit(event, CLAUDE, d => { d.hooks.PostCompact = [{ hooks: [hook('run.mjs', ['--handoff', '400000'])] }]; });
  assert.match(named(failures(event), [['hand-off', 'claude']])[0], /new hook event: PostCompact\. Do codex and antigravity need the same\?/);
});

// PACT-379 C4: the record asks for no upkeep.
test('an ordinary edit needs no new record: a deny rule, a command\'s folder and limit, an agent\'s description, the rules text', async t => {
  const found = await files(t);
  edit(found, CLAUDE, d => {
    d.permissions.deny.push('Bash(one more *)');
    d.hooks.Stop[0].hooks[0].command = '/opt/node/bin/node';
    d.hooks.Stop[0].hooks[0].args = ['/srv/elsewhere/.pact/hooks/run.mjs', '--handoff', '300000'];
  });
  const scout = found['.codex/agents/scout.toml'];
  const described = scout.text;
  scout.text = described.replace(/^description = .*$/m, 'description = "Something else."');
  assert.notEqual(scout.text, described);
  found['.gemini/AGENTS.md'].text += '\nOne more rule.\n';
  assert.deepEqual(failures(found), []);
});

// #PACT-398 C1, C8: Antigravity's skills are links on Windows and copies elsewhere, so each system is held to its own form.
test('a form recorded by system is held to the system it was installed on, and needs both', async t => {
  const found = await files(t);
  const here = process.platform === 'win32' ? 'windows' : 'posix';
  assert.deepEqual(check(partsOf(found, KNOWN), RECORD, exists, here), []);
  assert.match(named(check(partsOf(found, KNOWN), RECORD, exists, here === 'windows' ? 'posix' : 'windows'), [['commands', 'antigravity']])[0], /its form is not the one recorded/);
  const { commands } = RECORD.antigravity.parts;
  const oneOnly = { ...RECORD, antigravity: { ...RECORD.antigravity, parts: { ...RECORD.antigravity.parts, commands: { ...commands, form: { [here]: commands.form[here] } } } } };
  assert.match(named(failures(found, oneOnly), [['commands', 'antigravity']])[0], /its form by system is not a list for windows and one for posix/);
});

// PACT-379 C5.
test('a file or a key no part covers fails and is named', async t => {
  const found = await files(t);
  found['.codex/prompts.json'] = { text: '{}' };
  found['.newtool.json'] = { text: '{}' };
  found['.codex/rules/new.rules'] = { text: '  prefix_rule(\n    pattern = ["x"],\n  )\n' };
  edit(found, CLAUDE, d => { d.outputStyle = 'x'; d.sandbox = {}; d.hooks.Notification = []; });
  const out = failures(found);
  assert.deepEqual(out.map(f => f.split('\n')[0]).sort(), [
    'no part covers .claude/settings.json: hooks.Notification[]',
    'no part covers .claude/settings.json: outputStyle: string',
    'no part covers .claude/settings.json: sandbox: {}',
    'no part covers .codex/prompts.json',
    'no part covers .codex/rules/new.rules: text that is no rule this test can read',
    'no part covers .newtool.json',
  ]);
});

// PACT-379 C6.
test('an entry that is incomplete, not from a probe, or wrong about what is written fails; an old date does not', async t => {
  const found = await files(t);
  const form = partsOf(found, KNOWN).forms.codex.guard;
  const good = { status: 'checked', form, claim: 'c', date: '2001-01-01', version: 'v', os: 'windows', how: 'probe', evidence: 'AGENTS.md' };
  const withGuard = entry => ({ ...RECORD, codex: { ...RECORD.codex, parts: { ...RECORD.codex.parts, guard: entry } } });
  assert.deepEqual(failures(found, withGuard(good)), []);
  const bad: [any, RegExp][] = [
    [{ ...good, version: '' }, /a checked entry lacks version/],
    [{ ...good, version: { x: 1 } }, /a checked entry lacks version/],
    [{ ...good, form: { windows: form, posix: [] } }, /its form by system is not a list for windows and one for posix/],
    [{ ...good, how: 'docs' }, /its how is not probe/],
    [{ ...good, evidence: 'docs/log/none.md' }, /its evidence file does not exist/],
    [{ status: 'unproved', form, claim: 'c' }, /an? unproved entry lacks issue/],
    [{ status: 'unproved', form, claim: 'c', issue: 'later' }, /its issue is not a PACT- id/],
    [{ status: 'missing', claim: 'c', issue: 'PACT-1' }, /says it is missing, and it is written/],
  ];
  for (const [entry, says] of bad) assert.match(named(failures(found, withGuard(entry)), [['guard', 'codex']])[0], says);
  edit(found, '.codex/hooks.json', d => { d.hooks.PreToolUse = d.hooks.PreToolUse.filter(g => g.hooks[0].statusMessage !== 'pact-guard'); });
  assert.match(named(failures(found, withGuard(good)), [['guard', 'codex']])[0], /it is no longer written/);
});
