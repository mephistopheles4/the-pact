// The one list of the files an apply changes (PACT-470): the backup, the final
// check and the undo guide follow it.
// Each install runs into a throwaway home with every harness, tool and switch
// on, and the real agent-identity step runs after it against a stand-in for gh.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { findProgram, identityStep } from '../install-identity.mts';
import { DEFAULT_COMMANDS, PACT_COMMANDS, PACT_TOOLS } from '../shared.mts';
import { applyBoundInProcess, home, installInProcess, makeRepo, passed, sharedRepo, sharedRepoFor } from './install-harness.mts';
import { core } from './install-modules.mts';
import { REPO } from './text.mts';
import { tempDir, writeTree } from './tree.mts';

type Entry = { path: string, harness: string, was: string };
const PROVIDERS = ['claude', 'codex', 'antigravity'];
const realGit = findProgram('git', process.env, process.platform);
const NO_GIT = { skip: realGit === null && 'no git on PATH' };
const at = (h: string, rel: string) => join(h, ...rel.split('/'));
const sha = (data: string) => createHash('sha256').update(data).digest('hex');
const ENV = { env: { CLAUDECODE: undefined, CLAUDE_CODE_REMOTE: undefined } } as any;

const ON = { schema: 1, tools: PACT_TOOLS, commands: PACT_COMMANDS.filter(c => !DEFAULT_COMMANDS.includes(c)), settings: { 'agent-identity': true, 'usage-pause': 95, 'auto-compact-window': 400000 }, harnesses: { install: PROVIDERS } };
const OFF = { schema: 1, tools: [], commands: [], settings: { 'agent-identity': false, 'auto-compact-window': 0 }, harnesses: { install: ['claude'] } };

/** A home with every harness and switch on, as the owner's setup leaves it, and files of the owner's in the shared places. */
function fullHome(t: TestContext) {
  const h = home(t);
  for (const dir of ['.codex', '.gemini/config', dirname(core.AG_CLI_SETTINGS)]) mkdirSync(at(h, dir), { recursive: true });
  writeTree(h, {
    ...Object.fromEntries(PROVIDERS.map(p => [core.ghAppAuthConfigRel(p), 'version: "1"\n'])),
    '.pact/config.json': JSON.stringify(ON),
    '.claude/settings.json': '{"env": {"MINE": "1"}}\n',
    '.codex/config.toml': 'model = "mine"\n',
    '.gemini/config/config.json': '{"userSettings": {"globalPermissionGrants": {"allow": ["command(mine)"]}}}\n',
  });
  return h;
}

/** Runs the real identity step for each provider, against a stand-in for gh that keeps its own files outside the home. */
function realSteps(t: TestContext, h: string) {
  const data = tempDir(t, 'pact-gh-data-');
  const ext = join(data, 'extensions', core.GH_APP_AUTH.name);
  const binary = join(ext, `${core.GH_APP_AUTH.name}${process.platform === 'win32' ? '.exe' : ''}`);
  mkdirSync(ext, { recursive: true });
  writeFileSync(binary, 'stand-in');
  writeFileSync(join(ext, 'manifest.yml'), `owner: ${core.GH_APP_AUTH.owner}\nname: gh-app-auth\nhost: github.com\ntag: ${core.GH_APP_AUTH.tag}\nispinned: true\npath: ${binary}\n`);
  const env = { ...process.env, HOME: h, USERPROFILE: h, GH_DATA_DIR: data, DBUS_SESSION_BUS_ADDRESS: 'unix:path=/fake' };
  for (const [i, provider] of PROVIDERS.entries()) {
    const slug = `example-owner-${provider}`;
    const answers: Record<string, unknown> = {
      [`users/${encodeURIComponent(`${slug}[bot]`)}`]: { login: `${slug}[bot]`, id: 3000 + i, type: 'Bot' },
      [`apps/${slug}`]: { id: 2000 + i, slug, owner: { login: 'example-owner', id: 1000, type: 'User' }, events: [], permissions: {} },
    };
    const run = (cmd: string, args: string[], opts: any): any => {
      if (cmd !== 'gh') return spawnSync(cmd, args, { ...opts, encoding: 'utf8', timeout: 60000 });
      const done = (v: unknown) => ({ status: v === undefined ? 1 : 0, stdout: JSON.stringify(v ?? null), stderr: '' });
      if (args[0] === 'app-auth' && args[1] === 'list') return done({ github_apps: [{ name: slug, app_id: 2000 + i, installation_id: 77, private_key_source: 'keyring', patterns: ['github.com/example-owner/'], priority: 5 }], pats: null });
      if (args[0] === 'app-auth') return done({ repositories: [] });
      return done(answers[args[1]]);
    };
    const out: string[] = [];
    const code = identityStep({ home: h, provider, env, run, realpath: p => p, find: name => (name === 'gh' ? 'gh' : realGit), out: l => out.push(l), digests: { [core.ghAppAuthAsset(process.platform, process.arch) as string]: sha('stand-in') } });
    assert.equal(code, 0, out.join('\n'));
  }
}

/** Every file and link in the home, by its path, with its bytes or target; a link is never followed. */
function snapshot(h: string, rel = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of readdirSync(join(h, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${d.name}` : d.name;
    // The backups are the install's copies, npm makes the packages, and the harness's stand-in step leaves identity-runs.
    if (['.pact/backups', '.pact/deps/node_modules', 'identity-runs'].includes(r)) continue;
    if (d.isSymbolicLink()) out.set(r, `link ${readlinkSync(join(h, r))}`);
    else if (d.isDirectory()) for (const [k, v] of snapshot(h, r)) out.set(k, v);
    else out.set(r, readFileSync(join(h, r), 'base64'));
  }
  return out;
}
const backups = (h: string) => (existsSync(at(h, '.pact/backups')) ? readdirSync(at(h, '.pact/backups')).sort() : []);
const newest = (h: string): Entry[] => JSON.parse(readFileSync(join(at(h, '.pact/backups'), backups(h).at(-1) as string, 'manifest.json'), 'utf8')).entries;

/** The paths `act` changed in the home that the newest backup's manifest doesn't list; a copied skill folder is listed as one path. */
async function unlisted(h: string, act: () => Promise<void>) {
  const before = snapshot(h);
  await act();
  const after = snapshot(h);
  const listed = newest(h).map(e => e.path);
  return [...new Set([...before.keys(), ...after.keys()])].filter(rel => before.get(rel) !== after.get(rel) && !listed.some(l => rel === l || rel.startsWith(`${l}/`))).sort();
}

/** Replaces the one `from` in a file of `root`. */
function plant(root: string, rel: string, from: string, to: string) {
  const s = readFileSync(at(root, rel), 'utf8');
  assert.equal(s.split(from).length, 2, `${rel} holds the plant's target once`);
  writeFileSync(at(root, rel), s.replace(from, () => to));
}

/** The paths the guide's tables give, those ending in a slash as folders, and those it marks as not in the record. */
function guide() {
  const doc = readFileSync(join(REPO, 'docs', 'install.md'), 'utf8').replaceAll('\r\n', '\n');
  const section = /^### What a backup can list\n([\s\S]*?)^\*\*Full uninstall/m.exec(doc);
  assert.ok(section, 'docs/install.md has the section');
  const named = (text: string) => [...text.matchAll(/`([^`]+)`/g)].flatMap(m => (m[1].includes('<harness>') ? PROVIDERS.map(p => m[1].replace('<harness>', p)) : [m[1]]));
  const rows = section[1].split('\n').filter(l => l.startsWith('| `'));
  const step = /^Under `\.pact\/`, ([\s\S]*?)\. A backup/m.exec(section[1]);
  assert.ok(step?.[1].includes('*not in the record*'), 'the guide names the identity step\'s files');
  const paths = (ls: string[]) => ls.flatMap(l => named(l.split('|')[1]));
  return { paths: paths(rows), unrecorded: [...paths(rows.filter(l => l.includes('*not in the record*'))), ...named(step[1]).map(p => `.pact/${p}`)] };
}
const covers = (paths: string[], p: string) => paths.some(g => (g.endsWith('/') ? p.startsWith(g) : p === g));

// PACT-470 C1, C4
test('PACT-470: every file an install with everything on changes, the identity step\'s included, is in its backup\'s manifest and the undo guide, and so is each it takes out when all is switched off', NO_GIT, async t => {
  const h = fullHome(t);
  const before = snapshot(h);
  assert.deepEqual(await unlisted(h, async () => {
    passed(await applyBoundInProcess(sharedRepo(), h, ENV));
    realSteps(t, h);
  }), []);

  // Each entry says what was there, and a file that was has its copy.
  const entries = newest(h);
  const folder = join(at(h, '.pact/backups'), backups(h).at(-1) as string);
  for (const e of entries) {
    assert.equal(e.was, before.has(e.path) ? 'file' : 'absent', e.path);
    if (e.was === 'file') assert.equal(readFileSync(at(folder, e.path), 'base64'), before.get(e.path), e.path);
  }

  // The guide's step 3 takes each entry, and each file shared with the owner has a row of its own.
  const { paths, unrecorded } = guide();
  const record = JSON.parse(readFileSync(at(h, core.RECORD_REL), 'utf8'));
  const recorded = [...record.files, ...record.links, ...record.entries].map((e: Entry) => e.path);
  const absent = entries.filter(e => e.was === 'absent' && e.path !== core.RECORD_REL).map(e => e.path);
  assert.deepEqual(entries.map(e => e.path).filter(p => !covers(paths, p)), []);
  assert.deepEqual(absent.filter(p => !recorded.some(r => r === p || r.startsWith(`${p}/`)) && !covers(unrecorded, p)), []);
  const never = ['.pact/blocks/', '.pact/presets/', '.pact/backups/', '.pact/handoffs/', '.pact/config.json', '.pact/builder.json', '.pact/last-setup.json'];
  assert.deepEqual(entries.map(e => e.path).filter(p => covers(never, p)), []);
  const shared = [...record.entries.map((e: Entry) => e.path), ...PROVIDERS.flatMap(p => core.identityStepFiles(p).map(f => f.path))].filter(p => !p.startsWith('.pact/'));
  assert.deepEqual([...new Set(shared)].filter(p => !paths.includes(p)), []);
  for (const p of new Set(shared)) assert.ok(entries.some(e => e.path === p), `${p} is in the manifest`);

  // Full uninstall's first apply takes out what no record lists: Codex's rules files and Antigravity's command grants.
  writeFileSync(at(h, '.pact/config.json'), JSON.stringify({ ...ON, tools: [], settings: { ...ON.settings, 'agent-identity': false } }));
  assert.deepEqual(await unlisted(h, async () => passed(await applyBoundInProcess(sharedRepo(), h, ENV))), []);
  for (const rel of ['.codex/rules/pact-cleaner.rules', '.codex/rules/pact-identity.rules']) assert.ok(!existsSync(at(h, rel)), rel);
  for (const rel of [core.ANTIGRAVITY_CONFIG_REL, core.AG_CLI_SETTINGS]) assert.doesNotMatch(readFileSync(at(h, rel), 'utf8'), /gh app-auth|poster/, rel);

  writeFileSync(at(h, '.pact/config.json'), JSON.stringify(OFF));
  assert.deepEqual(await unlisted(h, async () => passed(await applyBoundInProcess(sharedRepo(), h, ENV))), []);
});

// PACT-470 C1
test('PACT-470 bad case: a write the list doesn\'t name shows, from the runner and from the identity step', NO_GIT, async t => {
  const repo = makeRepo(t, root => {
    plant(root, 'gates/install-run.mts', "  writing = true;\n  say('Applying.');\n  for", "  writing = true;\n  say('Applying.');\n  writeFileSync(join(home, '.codex', 'stray.txt'), 'x');\n  for");
    plant(root, 'gates/install-list.mts', '    { path: IDENTITY_RECORD_REL, harness: PACT_ID },\n', '');
  });
  const h = fullHome(t);
  assert.deepEqual(await unlisted(h, async () => {
    passed(await applyBoundInProcess(repo, h, ENV));
    realSteps(t, h);
  }), ['.codex/stray.txt', core.IDENTITY_RECORD_REL].sort());
});

// Edits the files <home>/edits.json names after the last write and before the final check; `$1` in an edit is its first group.
const LOOK = '  // Verify: each file on the list, by its own look (X7).';
const editing = () => sharedRepoFor('edits', root => plant(root, 'gates/install-run.mts', LOOK, `  for (const [rel, from, to] of JSON.parse(readFileSync(join(home, 'edits.json'), 'utf8'))) {
    const was = readFileSync(live(home, rel), 'utf8');
    const now = was.replace(new RegExp(from), to);
    if (now === was) say(\`NOT EDITED \${rel}\`);
    writeFileSync(live(home, rel), now);
  }
${LOOK}`));
const mismatches = (r: { stdout: string }) => r.stdout.split(/\r?\n/).filter(l => /^(MISMATCH|NOT EDITED)/.test(l)).sort();

// PACT-470 C2, C7
test('PACT-470: the final check reports each file whose pact entry is gone, whole files and the record included', async t => {
  const h = fullHome(t);
  const cuts = [
    ['.claude/settings.json', '"autoCompactWindow"', '"other"'],
    ['.codex/hooks.json', '"PreToolUse"', '"Other"'],
    ['.codex/config.toml', 'GH_CONFIG_DIR =', 'OTHER ='],
    ['.codex/rules/pact-cleaner.rules', '^', '# '],
    ['.gemini/config/hooks.json', '"PreToolUse"', '"Other"'],
    ['.gemini/config/config.json', 'poster', 'other'],
    [core.AG_CLI_SETTINGS, 'poster', 'other'],
    [core.AG_CLI_SETTINGS, '"statusLine"', '"other"'],
    ['.pact/gh-app-claude.gitconfig', 'helper =', 'other ='],
    [core.RECORD_REL, '"commit"', '"other"'],
  ];
  writeFileSync(join(h, 'edits.json'), JSON.stringify(cuts));
  const r = await applyBoundInProcess(editing(), h, ENV);
  assert.equal(r.code, 1, r.out);
  const found = mismatches(r);
  assert.equal(found.length, cuts.length, found.join('\n'));
  for (const rel of new Set(cuts.map(([p]) => p))) {
    const name = rel === '.claude/settings.json' ? 'settings.json' : rel;
    assert.equal(found.filter(l => l === `MISMATCH ${name}` || l.startsWith(`MISMATCH ${name} (`)).length, cuts.filter(([p]) => p === rel).length, `${rel}\n${found.join('\n')}`);
  }
  assert.doesNotMatch(r.stdout, /all files verified/, r.out);

  // The other key the pact keeps in config.toml, alone: its folder among the writable roots.
  const roots = fullHome(t);
  writeFileSync(join(roots, 'edits.json'), JSON.stringify([['.codex/config.toml', 'handoffs', 'other']]));
  assert.match(mismatches(await applyBoundInProcess(editing(), roots, ENV)).join('\n'), /^MISMATCH \.codex\/config\.toml \([^\n]*$/);
});

// PACT-470 C3, C7
test('PACT-470: an edit of the owner\'s in a shared file is no mismatch', async t => {
  const h = fullHome(t);
  writeFileSync(join(h, 'edits.json'), JSON.stringify([
    ['.claude/settings.json', '^\\{', '{"mine": 1,'],
    ['.codex/hooks.json', '^\\{', '{"mine": {},'],
    ['.codex/config.toml', '^', 'mine = "x"\n'],
    ['.gemini/config/hooks.json', '^\\{', '{"mine": {},'],
    ['.gemini/config/config.json', '"command\\(mine\\)"', '"command(mine)", "command(mine too)"'],
    [core.AG_CLI_SETTINGS, '"allow": \\[', '"allow": ["command(mine)",'],
    // The list's last grant, one of the pact's, moved to the front and repeated.
    ...['.gemini/config/config.json', core.AG_CLI_SETTINGS].map(rel => [rel, '"allow": \\[([\\s\\S]*?),\\s*("(?:[^"\\\\]|\\\\.)*")\\s*\\]', '"allow": [$2, $1, $2]']),
    ['.pact/gh-app-claude.gitconfig', '$', '[alias]\n\tx = y\n'],
  ]));
  const r = await applyBoundInProcess(editing(), h, ENV);
  passed(r);
  assert.deepEqual(mismatches(r), []);
  assert.match(r.stdout, /; all files verified, and the agent-identity step checks its own next\.\r?$/m, r.out);
});

// PACT-470 C2
test('PACT-470: with all switched off, an entry the apply took out that is back is reported', async t => {
  const h = fullHome(t);
  writeFileSync(join(h, 'edits.json'), '[]');
  passed(await applyBoundInProcess(editing(), h, ENV));
  const rels = ['.claude/settings.json', '.codex/hooks.json', '.codex/config.toml', '.gemini/config/hooks.json', '.gemini/config/config.json', core.AG_CLI_SETTINGS];
  const before = rels.map(rel => [rel, '^[\\s\\S]*$', readFileSync(at(h, rel), 'utf8').replaceAll('$', '$$$$')]);
  writeFileSync(at(h, '.pact/config.json'), JSON.stringify(OFF));
  writeFileSync(join(h, 'edits.json'), JSON.stringify(before));
  const r = await applyBoundInProcess(editing(), h, ENV);
  assert.equal(r.code, 1, r.out);
  const found = mismatches(r).join('\n');
  for (const rel of rels) assert.ok(found.includes(`MISMATCH ${rel === rels[0] ? 'settings.json' : rel} (`), `${rel}\n${found}`);
  // The CLI's settings file has two parts, the status line and the grants.
  assert.equal(found.split(`MISMATCH ${core.AG_CLI_SETTINGS} (`).length - 1, 2, found);
});

// ADR 0242
test('PACT-470: a file only the identity step writes, reached through a link, is left out of the backup with a note, and the install still passes', async t => {
  const h = fullHome(t);
  const rel = core.ghAppAuthConfigRel('antigravity');
  const elsewhere = tempDir(t, 'pact-dotfiles-');
  writeFileSync(join(elsewhere, 'config.yml'), 'version: "1"\n');
  const folder = dirname(at(h, rel));
  // Only the folder that holds the file is a link, as a dotfiles tool leaves it.
  rmSync(folder, { recursive: true });
  symlinkSync(elsewhere, folder, process.platform === 'win32' ? 'junction' : 'dir');
  const dry = await installInProcess(sharedRepo(), h, ENV);
  passed(dry);
  const notes = dry.stdout.split(/\r?\n/).filter(l => l.includes('the backup holds no copy'));
  assert.equal(notes.length, 1, notes.join('\n'));
  assert.ok(notes[0].startsWith(`NOTE: ~/${rel} `), notes[0]);
  passed(await applyBoundInProcess(sharedRepo(), h, ENV));
  assert.ok(!newest(h).some(e => e.path === rel));
});

// PACT-473 C1, C2
test('PACT-473: with agent-identity off, each file that keeps its permissions is named with what to do, and the install still passes', async t => {
  const h = fullHome(t);
  const rel = core.CODEX_IDENTITY_RULES_REL;
  const warned = (r: { stdout: string }) => r.stdout.split(/\r?\n/).filter(l => l.startsWith(`WARN: ~/${rel} stays`) && l.includes('delete it by hand'));
  passed(await applyBoundInProcess(sharedRepo(), h, ENV));
  writeFileSync(at(h, rel), 'left\n');
  writeFileSync(at(h, '.pact/config.json'), JSON.stringify(OFF));

  const plain = await installInProcess(sharedRepo(), h, ENV);
  passed(plain);
  assert.deepEqual(warned(plain), []);
  assert.ok(plain.stdout.includes(`  ~/${rel}: would be removed`), plain.out);

  const elsewhere = tempDir(t, 'pact-dotfiles-');
  writeFileSync(join(elsewhere, 'pact-identity.rules'), 'left\n');
  rmSync(at(h, '.codex/rules'), { recursive: true });
  symlinkSync(elsewhere, at(h, '.codex/rules'), process.platform === 'win32' ? 'junction' : 'dir');
  // Antigravity stays, with a config the install can't read.
  const agConfig = at(h, core.ANTIGRAVITY_CONFIG_REL);
  const readable = readFileSync(agConfig, 'utf8');
  writeFileSync(agConfig, '{ not json');
  writeFileSync(at(h, '.pact/config.json'), JSON.stringify({ ...OFF, harnesses: { install: PROVIDERS } }));
  // The dry run, the apply that switches off, and a dry run after it.
  for (const run of [installInProcess, applyBoundInProcess, installInProcess]) {
    const r = await run(sharedRepo(), h, ENV);
    passed(r);
    assert.equal(warned(r).length, 1, r.out);
    assert.equal(r.stdout.split(/\r?\n/).filter(l => l.includes(`WARN: ~/${core.ANTIGRAVITY_CONFIG_REL} is not`) && l.includes('Delete by hand')).length, 1, r.out);
    assert.equal(readFileSync(at(h, rel), 'utf8'), 'left\n');
  }

  writeFileSync(agConfig, readable);
  const silent = async (config: object) => {
    writeFileSync(at(h, '.pact/config.json'), JSON.stringify(config));
    const r = await installInProcess(sharedRepo(), h, ENV);
    passed(r);
    assert.deepEqual(warned(r), []);
  };
  await silent(ON);
  rmSync(at(h, rel));
  await silent(OFF);
});

// PACT-474 C1, C2, C3
test('PACT-474: with agent-identity off, each file that still holds permissions like the pact\'s is named on every install, and none is changed', async t => {
  const h = fullHome(t);
  const grants = core.antigravityIdentityGrants('/x/.pact/gh-app-antigravity.gitconfig');
  const named = (r: { stdout: string }) => [core.CODEX_IDENTITY_RULES_REL, core.ANTIGRAVITY_CONFIG_REL, core.AG_CLI_SETTINGS].map(rel => r.stdout.split(/\r?\n/).filter(l => l.startsWith(`WARN: ~/${rel} st`) && l.includes('by hand, unless you wrote')).length);
  const off = { ...OFF, settings: { ...OFF.settings, 'usage-pause': false }, harnesses: { install: PROVIDERS } };
  writeFileSync(at(h, '.pact/config.json'), JSON.stringify(off));
  const clean = await applyBoundInProcess(sharedRepo(), h, ENV);
  passed(clean);
  assert.deepEqual(named(clean), [0, 0, 0], clean.out);

  // The files as a repair after the switch-off leaves them, with what the install put there still in them.
  const left = [core.CODEX_IDENTITY_RULES_REL, core.ANTIGRAVITY_CONFIG_REL, core.AG_CLI_SETTINGS];
  writeTree(h, { [left[0]]: 'left\n' });
  for (const [rel, ...keys] of [[left[1], 'userSettings', 'globalPermissionGrants'], [left[2], 'permissions']]) {
    const doc = existsSync(at(h, rel)) ? JSON.parse(readFileSync(at(h, rel), 'utf8')) : {};
    let to = doc;
    for (const k of keys) to = to[k] ??= {};
    to.allow = [...(to.allow ?? []), 'command(mine)', ...grants];
    writeFileSync(at(h, rel), JSON.stringify(doc));
  }
  const held = left.map(rel => readFileSync(at(h, rel), 'utf8'));
  for (const run of [installInProcess, applyBoundInProcess]) {
    const r = await run(sharedRepo(), h, ENV);
    passed(r);
    assert.deepEqual(named(r), [1, 1, 1], r.out);
    assert.deepEqual(left.map(rel => readFileSync(at(h, rel), 'utf8')), held);
  }

  // Antigravity's two files can't be read, with Antigravity kept and then taken out.
  for (const rel of left.slice(1)) writeFileSync(at(h, rel), '{ not json');
  for (const install of [PROVIDERS, ['claude', 'codex']]) {
    writeFileSync(at(h, '.pact/config.json'), JSON.stringify({ ...off, harnesses: { install } }));
    const r = await installInProcess(sharedRepo(), h, ENV);
    passed(r);
    for (const rel of left.slice(1)) assert.equal(r.stdout.split(/\r?\n/).filter(l => l.includes(`WARN: ~/${rel} is not`) && l.includes('Delete by hand')).length, 1, r.out);
  }

  for (const [i, rel] of left.entries()) writeFileSync(at(h, rel), held[i]);
  writeFileSync(at(h, '.pact/config.json'), JSON.stringify(ON));
  const on = await installInProcess(sharedRepo(), h, ENV);
  passed(on);
  assert.deepEqual(named(on), [0, 0, 0], on.out);
});
