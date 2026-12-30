// The neutral home and a list of harnesses, end to end:
// PACT-105 C2-C4, C17, C18, C30 and C31, with an own harness of the claude-md format in
// a throwaway home. harnesses.test.mts holds the pure checks on descriptions.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { applyBound, applyBoundInProcess, commitAll, git, home, installInProcess, makeRepo, passed, refused, sharedRepo } from './install-harness.mts';
import { REPO, claudeCut, forClaude, withoutOpenMarks } from './text.mts';
import { tempDir } from './tree.mts';

const MINE = Object.freeze({
  id: 'mine',
  name: 'Mine',
  detect: '~/.mine',
  rules: { path: '~/.mine/RULES.md' },
  agents: { dir: '~/.mine/agents', format: 'claude-md' },
  hooks: { file: '~/.mine/hooks.json', format: 'claude' },
});

const at = (h, rel) => join(h, ...rel.split('/'));
const read = (h, rel) => readFileSync(at(h, rel), 'utf8');
const record = h => JSON.parse(read(h, '.pact/install.json'));

/** Writes the home's configuration: an install list, the own harness, and any tools. */
function configure(h, list, tools = []) {
  mkdirSync(at(h, '.pact'), { recursive: true });
  writeFileSync(at(h, '.pact/config.json'), `${JSON.stringify({ schema: 1, ...(tools.length ? { tools } : {}), harnesses: { install: list, own: [MINE] } })}\n`);
}

/** Replaces one text in a file of the throwaway repo. */
function edit(root, rel, from, to) {
  const p = join(root, ...rel.split('/'));
  const s = readFileSync(p, 'utf8');
  assert.equal(s.split(from).length, 2, `${rel} holds the plant\'s target once`);
  writeFileSync(p, s.replace(from, () => to));
}

/** The dry run's block for one harness: its heading's lines up to the next heading. */
function block(r, id) {
  const lines = r.stdout.split(/\r?\n/);
  const from = lines.findIndex(l => l.startsWith(`== ${id} (`));
  assert.ok(from >= 0, r.out);
  const to = lines.findIndex((l, i) => i > from && l.startsWith('== '));
  return lines.slice(from, to < 0 ? lines.length : to).join('\n');
}

// ------------------------------------------------------------ C3: what Claude Code gets

const CONFIG = '{"schema": 1, "commands": ["make-it-so", "finis", "scry"]}\n';
const lf = text => text.replaceAll('\r\n', '\n');
const source = rel => lf(readFileSync(join(REPO, 'pact', ...rel.split('/')), 'utf8'));
/** Every string in a settings value, depth first. */
const strings = v => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);

// #PACT-251 C1: PACT-105 C3 held as behaviour, not as old wording. The rules and commands are today's
// source rendered for Claude Code apart from the renderer (the agents are install-smoke's #261 C3), and
// every path the settings name is an installed file under ~/.pact.
test('C3: the rules, commands and settings written for Claude Code are the source rendered for it, its paths in ~/.pact', async t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(at(h, '.pact'));
  writeFileSync(at(h, '.pact/config.json'), CONFIG);
  passed(applyBound(repo, h));

  const rules = lf(read(h, '.claude/CLAUDE.md'));
  assert.equal(rules.replace(/\n\*\*Configuration in effect\.\*\*[^\n]*\nValues set: [^\n]*\n/, ''), claudeCut(forClaude(withoutOpenMarks(source('rules.md')))).rules.toString('utf8'));

  const claudeCmd = s => s.replace(/<!-- pact:unless archive -->\n[\s\S]*?<!-- pact:end -->\n/g, '').replace(/<!-- pact:if archive -->\n|<!-- pact:end -->\n/g, '');
  const wantCommands = readdirSync(join(REPO, 'pact', 'commands')).sort();
  assert.deepEqual(readdirSync(at(h, '.claude/commands/pact')).sort(), wantCommands);
  for (const f of wantCommands) assert.equal(lf(read(h, `.claude/commands/pact/${f}`)), claudeCmd(source(`commands/${f}`)), `commands/pact/${f}`);

  // The settings are the overlay, key for key, with each placeholder filled: nothing added, dropped or changed.
  const settings = JSON.parse(read(h, '.claude/settings.json'));
  const overlay = JSON.parse(source('settings.overlay.json'));
  // The athanor tool is off here, and its hook is the only one on this event.
  delete overlay.hooks.PreToolUse;
  const filled = (want, got, at) => {
    if (typeof want === 'string' && want.includes('__PACT_')) return assert.equal(typeof got, 'string', at);
    if (want === null || typeof want !== 'object') return assert.deepEqual(got, want, at);
    assert.ok(got !== null && typeof got === 'object' && Array.isArray(got) === Array.isArray(want), at);
    assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort(), at);
    for (const k of Object.keys(want)) filled(want[k], got[k], `${at}.${k}`);
  };
  // The install adds two keys: the terminal ask rule (PACT-240), and the compact window, which the compact hook is handed too.
  const { autoCompactWindow, ...fromOverlay } = settings;
  filled({ ...overlay, permissions: { ...overlay.permissions, ask: ['mcp__terminal__run_in_terminal'] } }, fromOverlay, 'settings');
  assert.ok(Number.isInteger(autoCompactWindow) && autoCompactWindow > 0, String(autoCompactWindow));
  for (const group of settings.hooks.Stop) for (const hook of group.hooks) assert.equal(hook.args.at(-1), String(autoCompactWindow), 'the compact hook has the window');
  const all = strings(settings);
  assert.deepEqual(all.filter(s => s.includes('__PACT_')), [], 'no placeholder is left');
  // A path may be quoted (the status line's command), so it may hold spaces.
  const paths = all.flatMap(s => [...s.matchAll(/"([^"]+\.m?js)"|([^\s"]+\.m?js)/g)].map(m => m[1] ?? m[2]));
  assert.ok(paths.length >= 2, all.join('\n'));
  // Windows paths may come with either separator (the status line's are forward), so both sides are read with slashes.
  const slashed = p => p.replaceAll('\\', '/');
  const pact = `${slashed(at(h, '.pact'))}/`;
  for (const p of paths) {
    assert.ok(slashed(p).startsWith(pact), `${p} is under ~/.pact`);
    assert.ok(existsSync(p), `${p} is installed`);
  }
});

// ------------------------------------------------------------ C17, C2, C4: one apply, every harness

test('C17: one apply writes every harness in the list, records and backs up each file by harness, and reports drift per harness', async t => {
  const repo = makeRepo(t);
  const h = home(t);
  mkdirSync(at(h, '.codex'));
  configure(h, ['claude', 'mine']);

  const dry = await installInProcess(repo, h);
  passed(dry);
  // C2: each detected known harness and each own one is listed, in or out.
  assert.match(dry.stdout, /^ {2}claude \(Claude Code\): in\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}codex \(Codex\): out\r?$/m, dry.out);
  assert.match(dry.stdout, /^ {2}mine \(Mine\): in, not found\r?$/m, dry.out);
  // C4: an own harness with hooks.
  assert.match(dry.stdout, /^guards unverified for mine: /m, dry.out);
  assert.match(block(dry, 'mine'), /^ {2}\.mine\/RULES\.md$/m);

  passed(await applyBoundInProcess(repo, h));
  // C7, C10, C29: an own harness that names no models gets no models line, one with no subagents gets the separate-session line,
  // and one that can't hold an agent to its tools gets the scout's tree check.
  const mine = read(h, '.mine/RULES.md');
  // PACT-382: the work file is one text for every harness, so it says what to do where a capability is missing.
  assert.match(read(h, '.pact/work.md').replace(/\s+/g, ' '), /where it has no subagents, run each lens in its own session/);
  assert.equal(mine, read(h, '.claude/CLAUDE.md').replace(/\nHere the planning model is [^\n]*\n/, ''));
  const files = record(h).files;
  for (const [id, path] of [['claude', '.claude/CLAUDE.md'], ['claude', '.claude/agents/scout.md'], ['mine', '.mine/RULES.md'], ['mine', '.mine/agents/scout.md'], ['pact', '.pact/review.md']]) {
    assert.ok(files.some(f => f.harness === id && f.path === path), `${id} ${path}`);
  }

  // A changed source replaces the file in both harnesses, each copied first.
  const scout = join(repo, 'pact', 'agents', 'scout.md');
  writeFileSync(scout, `${readFileSync(scout, 'utf8')}\nOne more line.\n`);
  commitAll(repo);
  const old = read(h, '.mine/agents/scout.md');
  const before = new Set(readdirSync(at(h, '.pact/backups')));
  passed(await applyBoundInProcess(repo, h));
  const [name] = readdirSync(at(h, '.pact/backups')).filter(n => !before.has(n));
  const manifest = JSON.parse(read(h, `.pact/backups/${name}/manifest.json`));
  for (const [id, path] of [['claude', '.claude/agents/scout.md'], ['mine', '.mine/agents/scout.md']]) {
    assert.ok(manifest.entries.some(e => e.harness === id && e.path === path && e.was === 'file'), `${id} ${path}`);
  }
  assert.equal(read(h, `.pact/backups/${name}/.mine/agents/scout.md`), old);

  writeFileSync(at(h, '.mine/RULES.md'), 'edited\n');
  writeFileSync(at(h, '.claude/CLAUDE.md'), 'edited\n');
  // A settings entry the install recorded, changed by hand, is that harness's drift too.
  writeFileSync(at(h, '.claude/settings.json'), read(h, '.claude/settings.json').replace('"autoCompactWindow": 400000', '"autoCompactWindow": 500000'));
  const drift = await installInProcess(repo, h);
  assert.match(block(drift, 'mine'), /^Drift: 1\n {2}\.mine\/RULES\.md \(changed since the install\)$/m);
  assert.match(block(drift, 'claude'), /^Drift: 2\n {2}\.claude\/CLAUDE\.md \(changed since the install\)\n {2}\.claude\/settings\.json autoCompactWindow \(the pact's entry changed since the install\)$/m);
});

// ------------------------------------------------------------ C5, C8, C9: each harness's own render

// #PACT-141 C2, C7
test('C5, C8, C9, C29: one apply writes each harness its own render, binds every rules file, and warns on a model named outright', async t => {
  const repo = makeRepo(t);
  const h = home(t);
  for (const dir of ['.codex', '.gemini/config', '.pact']) mkdirSync(at(h, dir), { recursive: true });
  writeFileSync(at(h, '.pact/config.json'), '{"schema": 1, "commands": ["finis"], "agents": {"scout": {"model": "my-model"}}, "sensitive": {"items": ["auth", "payments"], "tier": "Thorough", "plan": "planning model, high", "build": "executor model, medium"}, "harnesses": {"install": ["claude", "codex", "antigravity"]}}\n');

  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^WARN: `\.codex\/agents\/scout\.toml` names model `my-model`, which Codex may not have\r?$/m, dry.out);
  assert.doesNotMatch(dry.stdout, /`\.claude\/[^`]*` names model/);
  assert.doesNotMatch(dry.stdout, /does not build Antigravity/);
  passed(await applyBoundInProcess(repo, h, { fresh: true }));

  // PACT-374 C1, C3: no harness's rules file holds the list; the workflow files, which every harness reads, hold the labels.
  for (const f of ['.claude/CLAUDE.md', '.codex/AGENTS.md', '.gemini/AGENTS.md']) {
    const flat = lf(read(h, f)).replace(/\s+/g, ' ');
    assert.ok(!/payments|data migrations|Labels under "Sensitive work"/.test(flat), f);
  }
  for (const id of ['software-delivery', 'social-media-post', 'website', 'article']) assert.match(lf(read(h, `.pact/workflows/${id}.md`)), /^\*\*Sensitive work:\*\* auth and payments, and any label/m, id);
  const rules = read(h, '.codex/AGENTS.md');
  assert.match(rules, /^Here the planning model is `gpt-6\.3-astra`, the executor model `gpt-6\.3-astra` and the light model `gpt-6\.2-sol`\.$/m);
  assert.doesNotMatch(rules, /\b(?:Opus|Sonnet|Haiku)\b|<!-- pact:(?:if|unless|end -->|models)/);
  assert.match(read(h, '.gemini/AGENTS.md'), /the planning model is `gemini-4-neon-<effort>`, the executor model `gemini-helium-<effort>`/);
  // PACT-384 C8: the rules name each lens's model and its file names none; scout, on a model of its own, keeps it in its file.
  assert.match(read(h, '.gemini/AGENTS.md'), /^When you start an agent, set its Model: `Gemini Neon \(High\)` for `adversarial-lens` and `data-lens`, and `Gemini Neon \(Medium\)` for `behaviour-lens`, .* and `unstated-lens`\.$/m);
  assert.doesNotMatch(lf(read(h, '.gemini/config/agents/behaviour-lens.md')), /^model:/m);
  assert.match(lf(read(h, '.gemini/config/agents/scout.md')), /^model: my-model$/m);
  assert.match(read(h, '.codex/agents/data-lens.toml'), /^model = "gpt-6\.3-astra"$/m);
  assert.match(lf(read(h, '.gemini/config/agents/data-lens.md')), /^description: .*\ntools: \[read_file\]\ninheritMcp: false\nmcpServers:\n {2}- name: pact-search\n {4}command: ".*[\\/]node(?:\.exe)?"\n {4}args: \["(?!<home>).*\/\.pact\/tools\/search-mcp\.mjs"\]\n---$/m);
  for (const f of ['search-mcp.mjs', 'program.mjs']) assert.ok(existsSync(at(h, `.pact/tools/${f}`)), f);
  // C9: the skill is the command's body with its no-archive branches, under a skill's frontmatter. Claude Code's archive branch is C3's.
  const finis = lf(read(h, '.pact/skills/pact-finis/SKILL.md'));
  assert.match(finis, /^---\nname: pact-finis\n(?:.*\n)disable-model-invocation: true\n---\n/);
  const noArchive = text => text.replace(/<!-- pact:if archive -->\n[\s\S]*?<!-- pact:end -->\n/g, '').replace(/<!-- pact:unless archive -->\n|<!-- pact:end -->\n/g, '');
  const body = text => {
    assert.ok(text.includes('\n# finis '), 'the heading the body starts at is there');
    return text.slice(text.indexOf('\n# finis '));
  };
  assert.equal(body(finis), body(noArchive(source('commands/finis.md'))));
  assert.equal(read(h, '.pact/skills/pact-finis/agents/openai.yaml'), 'policy:\n  allow_implicit_invocation: false\n');
  // Opt-in make-it-so stays off unless listed; defaults like help install as skills.
  assert.ok(!existsSync(at(h, '.pact/skills/pact-make-it-so')));
  assert.ok(existsSync(at(h, '.pact/skills/pact-help/SKILL.md')));
  const files = record(h).files;
  for (const [id, path] of [['codex', '.codex/AGENTS.md'], ['codex', '.codex/agents/scout.toml'], ['antigravity', '.gemini/AGENTS.md'], ['antigravity', '.gemini/config/agents/scout.md'], ['pact', '.pact/skills/pact-finis/SKILL.md']]) {
    assert.ok(files.some(f => f.harness === id && f.path === path), `${id} ${path}`);
  }

  // The bound hash covers every harness's rules, so one harness's change alone refuses an old apply.
  const bound = r => /--rendered-hash ([0-9a-f]{64})/.exec(r.stdout)[1];
  const first = await installInProcess(repo, h);
  assert.match(first.stdout, new RegExp(`^  rendered rules of antigravity, claude, codex and the work file, one hash over them all: sha256 ${bound(first)}$`, 'm'));
  const was = bound(first);
  edit(repo, 'harnesses/known.json', '"planning": "gpt-6.3-astra"', '"planning": "gpt-7"');
  commitAll(repo);
  const next = bound(await installInProcess(repo, h));
  assert.notEqual(next, was);

  // PACT-382 C11: a change to the work text alone refuses an old apply too.
  edit(repo, 'pact/rules.md', '\n## Guards\n', '\n## Guards\n\nOne line more.\n');
  commitAll(repo);
  const stale = await installInProcess(repo, h, { apply: true, extra: ['--rendered-hash', next] });
  refused(stale, /^REFUSED: the hash given with --rendered-hash is not the full hash of the rules this run rendered/m);
});

// #262 for Codex's agents, which are .toml files: the record check, the owner's own file and the removal.
test('bad case: Codex\'s .toml agents are the record\'s to check, the owner\'s to keep, and go with Codex', async t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(at(h, '.codex/agents'), { recursive: true });
  writeFileSync(at(h, '.codex/agents/data-lens.toml'), 'mine\n');
  configure(h, ['codex']);
  const first = await applyBoundInProcess(repo, h);
  passed(first);
  assert.match(block(first, 'codex'), /^Yours, left as is: 1\n {2}\.codex\/agents\/data-lens\.toml$/m);
  assert.equal(read(h, '.codex/agents/data-lens.toml'), 'mine\n');

  const again = await installInProcess(repo, h);
  passed(again);
  assert.doesNotMatch(again.stdout, /in the install record, skipped/, again.out);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);

  writeFileSync(at(h, '.codex/agents/scout.toml'), 'changed by hand\n');
  const kept = await applyBoundInProcess(repo, h);
  passed(kept);
  assert.match(block(kept, 'codex'), /^ {2}\.codex\/agents\/scout\.toml$/m);
  assert.equal(read(h, '.codex/agents/scout.toml'), 'changed by hand\n');

  configure(h, []);
  passed(await applyBoundInProcess(repo, h));
  assert.deepEqual(readdirSync(at(h, '.codex/agents')).sort(), ['data-lens.toml', 'scout.toml'], 'the pact\'s own went; the owner\'s two stay');
});

// #PACT-141 C4
test('bad case: a skill file already in ~/.pact/skills that the record does not list refuses', async t => {
  const repo = sharedRepo();
  const h = home(t);
  for (const dir of ['.codex', '.pact/skills/pact-scriptorium']) mkdirSync(at(h, dir), { recursive: true });
  writeFileSync(at(h, '.pact/skills/pact-scriptorium/SKILL.md'), 'mine\n');
  const r = await installInProcess(repo, h);
  refused(r, /^REFUSED: \.pact\/skills\/pact-scriptorium\/SKILL\.md already exists, and the install record does not list it/m);
  assert.equal(read(h, '.pact/skills/pact-scriptorium/SKILL.md'), 'mine\n');
});

test('C6: rules over a harness cap refuse the whole install', async t => {
  const repo = makeRepo(t);
  const h = home(t);
  mkdirSync(at(h, '.gemini/config'), { recursive: true });
  edit(repo, 'harnesses/known.json', '"cap": 24000', '"cap": 2000');
  commitAll(repo);
  const r = await installInProcess(repo, h);
  refused(r, /^REFUSED: the rules for antigravity take \d+ bytes, over its cap of 2000\./m);
});

// ------------------------------------------------------------ C18: what is not the record's, and a harness taken out

test('C18: an unrecorded rules file refuses, an unrecorded agent stays yours, and a harness dropped from the list loses its recorded files', async t => {
  const repo = sharedRepo();
  const h = home(t);
  configure(h, ['claude', 'mine']);
  mkdirSync(at(h, '.mine/agents'), { recursive: true });
  writeFileSync(at(h, '.mine/RULES.md'), 'my own rules\n');
  writeFileSync(at(h, '.mine/agents/scout.md'), 'my own scout\n');

  const no = await applyBoundInProcess(repo, h);
  refused(no, /^REFUSED: .*\.mine\/RULES\.md already exists and the install record does not list it/m);
  assert.equal(read(h, '.mine/RULES.md'), 'my own rules\n');
  assert.ok(!existsSync(at(h, '.claude/CLAUDE.md')) && !existsSync(at(h, '.pact/install.json')), no.out);

  rmSync(at(h, '.mine/RULES.md'));
  const yes = await applyBoundInProcess(repo, h);
  passed(yes);
  assert.match(block(yes, 'mine'), /^Yours, left as is: 1\n {2}\.mine\/agents\/scout\.md$/m);
  assert.equal(read(h, '.mine/agents/scout.md'), 'my own scout\n');
  assert.ok(existsSync(at(h, '.mine/agents/data-lens.md')));

  configure(h, ['claude']);
  passed(await applyBoundInProcess(repo, h));
  assert.ok(!existsSync(at(h, '.mine/RULES.md')) && !existsSync(at(h, '.mine/agents/data-lens.md')));
  assert.equal(read(h, '.mine/agents/scout.md'), 'my own scout\n');
  assert.ok(existsSync(at(h, '.claude/CLAUDE.md')));
  assert.deepEqual(record(h).files.filter(f => f.harness === 'mine'), []);
});

// ------------------------------------------------------------ C31: an empty install list

test('C31: after an apply with an empty install list the record lists nothing and every recorded target is gone', async t => {
  const repo = sharedRepo();
  const h = home(t);
  // The cleaner on: its deny and ask rules leave with Claude Code, and none of them reads as drift.
  configure(h, ['claude', 'mine'], ['cleaner']);
  passed(await applyBoundInProcess(repo, h));
  const was = record(h);
  assert.ok(was.files.length > 10);
  assert.deepEqual([...new Set(was.entries.map(e => e.key))].sort(), ['autoCompactWindow', 'hooks.PostToolBatch', 'hooks.PreCompact', 'hooks.SessionStart', 'hooks.Stop', 'hooks.UserPromptSubmit', 'permissions.ask', 'permissions.defaultMode', 'permissions.deny', 'skipAutoPermissionPrompt', 'statusLine']);

  // Auto mode turned off by hand is not drift: the apply sets it again.
  writeFileSync(at(h, '.claude/settings.json'), read(h, '.claude/settings.json').replace('"auto"', '"plan"'));
  passed(await applyBoundInProcess(repo, h));
  assert.equal(JSON.parse(read(h, '.claude/settings.json')).permissions.defaultMode, 'auto');

  configure(h, [], ['cleaner']);
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(block(dry, 'claude'), /^Drift: 0$/m);
  assert.match(block(dry, 'claude'), /^ {2}- permissions\.defaultMode$/m);
  passed(await applyBoundInProcess(repo, h));
  const now = record(h);
  assert.deepEqual([now.files, now.entries, now.harnesses], [[], [], []]);
  for (const f of was.files) assert.ok(!existsSync(at(h, f.path)), f.path);
  assert.doesNotMatch(read(h, '.claude/settings.json'), /compact-handoff|usage-pause|statusLine|autoCompactWindow|defaultMode|skipAutoPermissionPrompt|cleaner|worktree/);
  assert.ok(existsSync(at(h, '.pact/config.json')), 'the configuration stays');
});

// Auto mode the owner had set before the install is theirs, and stays when Claude Code is taken out.
test('C31: an overlay key the settings already held is not recorded, and stays', async t => {
  const repo = sharedRepo();
  const h = home(t);
  writeFileSync(at(h, '.claude/settings.json'), '{"permissions": {"defaultMode": "auto"}}\n');
  passed(await applyBoundInProcess(repo, h));
  assert.ok(!record(h).entries.some(e => e.key === 'permissions.defaultMode'));
  configure(h, []);
  passed(await applyBoundInProcess(repo, h));
  assert.deepEqual(JSON.parse(read(h, '.claude/settings.json')), { permissions: { defaultMode: 'auto' } });
});

test('C31: an overlay key changed by hand after the install stays when Claude Code is taken out', async t => {
  const repo = sharedRepo();
  const h = home(t);
  passed(await applyBoundInProcess(repo, h));
  writeFileSync(at(h, '.claude/settings.json'), read(h, '.claude/settings.json').replace('"auto"', '"plan"'));
  configure(h, []);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(JSON.parse(read(h, '.claude/settings.json')).permissions.defaultMode, 'plan');
});

test('bad case: an install record that is a link refuses', async t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(at(h, '.pact'));
  const elsewhere = join(tempDir(t, 'pact-else-'), 'record.json');
  writeFileSync(elsewhere, '{}\n');
  try {
    symlinkSync(elsewhere, at(h, '.pact/install.json'), 'file');
  } catch (e) {
    if (e.code === 'EPERM') return t.skip('this account may not make a link here');
    throw e;
  }
  refused(await installInProcess(repo, h), /^REFUSED: the user configuration file, or the \.pact folder that holds it, is a link/m);
});

// ------------------------------------------------------------ the known harnesses come from the commit

test('bad case: a commit without harnesses/known.json refuses', async t => {
  const repo = makeRepo(t, root => rmSync(join(root, 'harnesses', 'known.json')));
  refused(await installInProcess(repo, home(t)), /^REFUSED: the commit holds no harnesses\/known\.json/m);
});

// ------------------------------------------------------------ C30

test('C30: --home inside a git work tree refuses, and writes nothing', async t => {
  const repo = sharedRepo();
  const tree = tempDir(t, 'pact-tree-');
  git(tree, 'init', '-q');
  const h = join(tree, 'home');
  mkdirSync(join(h, '.claude'), { recursive: true });
  refused(await installInProcess(repo, h, { apply: true }), /^REFUSED: --home is inside a git work tree/m);
  assert.deepEqual(readdirSync(h, { recursive: true }).map(String), ['.claude']);
});
