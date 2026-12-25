// The one list of the files an apply changes (PACT-470, gates/install-list.mts):
// the backup, the final check and the undo guide in docs/install.md follow it.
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
import { applyBoundInProcess, home, installInProcess, makeRepo, passed, refused, sharedRepo, sharedRepoFor } from './install-harness.mts';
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
function realSteps(t: TestContext, h: string, step = identityStep) {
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
      if (cmd !== 'gh') return spawnSync(cmd, args, { ...opts, encoding: 'utf8' });
      const done = (v: unknown) => ({ status: v === undefined ? 1 : 0, stdout: JSON.stringify(v ?? null), stderr: '' });
      if (args[0] === 'app-auth' && args[1] === 'list') return done({ github_apps: [{ name: slug, app_id: 2000 + i, installation_id: 77, private_key_source: 'keyring', patterns: ['github.com/example-owner/'], priority: 5 }], pats: null });
      if (args[0] === 'app-auth') return done({ repositories: [] });
      return done(answers[args[1]]);
    };
    const out: string[] = [];
    const code = step({ home: h, provider, env, run, realpath: p => p, find: name => (name === 'gh' ? 'gh' : realGit), out: l => out.push(l), digests: { [core.ghAppAuthAsset(process.platform, process.arch) as string]: sha('stand-in') } });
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

/** The paths the guide's tables give, those ending in a slash as folders. */
function guidePaths() {
  const doc = readFileSync(join(REPO, 'docs', 'install.md'), 'utf8').replaceAll('\r\n', '\n');
  const section = /^### What a backup can list\n([\s\S]*?)^\*\*Full uninstall/m.exec(doc);
  assert.ok(section, 'docs/install.md has the section');
  const cells = section[1].split('\n').filter(l => l.startsWith('| `')).map(l => l.split('|')[1]);
  return cells.flatMap(c => [...c.matchAll(/`([^`]+)`/g)].map(m => m[1]));
}

test('PACT-470: every file an install with everything on changes, the identity step\'s included, is in its backup\'s manifest, and so is each it takes out when all is switched off', NO_GIT, async t => {
  const h = fullHome(t);
  assert.deepEqual(await unlisted(h, async () => {
    passed(await applyBoundInProcess(sharedRepo(), h, ENV));
    realSteps(t, h);
  }), []);

  // The undo guide's tables take each path, and each file shared with the owner has a row of its own.
  const guide = guidePaths();
  const entries = newest(h);
  assert.deepEqual(entries.map(e => e.path).filter(p => !guide.some(g => (g.endsWith('/') ? p.startsWith(g) : p === g))), []);
  const record = JSON.parse(readFileSync(at(h, core.RECORD_REL), 'utf8'));
  const shared = [...record.entries.map((e: Entry) => e.path), ...PROVIDERS.flatMap(p => core.identityStepFiles(p).map(f => f.path))].filter(p => !p.startsWith('.pact/'));
  assert.deepEqual([...new Set(shared)].filter(p => !guide.includes(p)), []);
  for (const p of new Set(shared)) assert.ok(entries.some(e => e.path === p), `${p} is in the manifest`);

  writeFileSync(at(h, '.pact/config.json'), JSON.stringify(OFF));
  assert.deepEqual(await unlisted(h, async () => passed(await applyBoundInProcess(sharedRepo(), h, ENV))), []);
});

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

// Edits the files <home>/edits.json names after the last write and before the final check.
const LOOK = '  // Verify: each file on the list, by its own look (X7).';
const editing = () => sharedRepoFor('edits', root => plant(root, 'gates/install-run.mts', LOOK, `  for (const [rel, from, to] of JSON.parse(readFileSync(join(home, 'edits.json'), 'utf8'))) {
    const was = readFileSync(live(home, rel), 'utf8');
    const now = was.replace(new RegExp(from), () => to);
    if (now === was) say(\`NOT EDITED \${rel}\`);
    writeFileSync(live(home, rel), now);
  }
${LOOK}`));
const mismatches = (r: { stdout: string }) => r.stdout.split(/\r?\n/).filter(l => /^(MISMATCH|NOT EDITED)/.test(l)).sort();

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
});

test('PACT-470: an edit of the owner\'s in a shared file is no mismatch', async t => {
  const h = fullHome(t);
  writeFileSync(join(h, 'edits.json'), JSON.stringify([
    ['.claude/settings.json', '^\\{', '{"mine": 1,'],
    ['.codex/hooks.json', '^\\{', '{"mine": {},'],
    ['.codex/config.toml', '^', 'mine = "x"\n'],
    ['.gemini/config/hooks.json', '^\\{', '{"mine": {},'],
    ['.gemini/config/config.json', '"command\\(mine\\)"', '"command(mine)", "command(mine too)"'],
    [core.AG_CLI_SETTINGS, '"allow": \\[', '"allow": ["command(mine)",'],
    ['.pact/gh-app-claude.gitconfig', '$', '[alias]\n\tx = y\n'],
  ]));
  const r = await applyBoundInProcess(editing(), h, ENV);
  passed(r);
  assert.deepEqual(mismatches(r), []);
  assert.match(r.stdout, /; all files verified, and the agent-identity step checks its own next\.\r?$/m, r.out);
});

test('PACT-470: with all switched off, an entry the apply took out that is back is reported', async t => {
  const h = fullHome(t);
  writeFileSync(join(h, 'edits.json'), '[]');
  passed(await applyBoundInProcess(editing(), h, ENV));
  const rels = ['.claude/settings.json', '.codex/hooks.json', '.codex/config.toml', '.gemini/config/hooks.json', '.gemini/config/config.json', core.AG_CLI_SETTINGS];
  const before = rels.map(rel => [rel, '^[\\s\\S]*$', readFileSync(at(h, rel), 'utf8')]);
  writeFileSync(at(h, '.pact/config.json'), JSON.stringify(OFF));
  writeFileSync(join(h, 'edits.json'), JSON.stringify(before));
  const r = await applyBoundInProcess(editing(), h, ENV);
  assert.equal(r.code, 1, r.out);
  const found = mismatches(r).join('\n');
  for (const rel of rels) assert.ok(found.includes(`MISMATCH ${rel === rels[0] ? 'settings.json' : rel} (`), `${rel}\n${found}`);
});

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
  assert.deepEqual(notes, [`NOTE: ~/${rel} is reached through a link, or is not a file, so the backup holds no copy of it. The agent-identity step still writes it as usual.`]);
  passed(await applyBoundInProcess(sharedRepo(), h, ENV));
  assert.ok(!newest(h).some(e => e.path === rel));
});

test('PACT-470: the check of Codex\'s config.toml reads the pact\'s keys alone, each present with its value or gone', () => {
  const text = 'allow_login_shell = false\n[shell_environment_policy.set]\nA = "1"\nMINE = "x"\n[sandbox_workspace_write]\nwritable_roots = ["/mine", "/pact"]\n';
  const none = { env: {}, envGone: {}, root: null, rootGone: null, policyGone: false };
  const rows: [Partial<typeof none> & Record<string, unknown>, boolean][] = [
    [{ env: { A: '1', allow_login_shell: 'false' }, root: '/pact' }, true],
    [{ env: { A: '2' } }, false],
    [{ env: { B: '1' } }, false],
    [{ root: '/other' }, false],
    [{ envGone: { A: '1' } }, false],
    [{ envGone: { A: '2', B: '1' } }, true],
    [{ envGone: { allow_login_shell: 'false' } }, false],
    [{ rootGone: '/pact' }, false],
    [{ rootGone: '/other' }, true],
  ];
  for (const [kept, holds] of rows) assert.equal(core.codexConfigHolds(text, { ...none, ...kept } as any), holds, JSON.stringify(kept));
  assert.equal(core.codexConfigHolds('not toml [', none), false);
  assert.equal(core.codexConfigHolds(null, none), true);
});
