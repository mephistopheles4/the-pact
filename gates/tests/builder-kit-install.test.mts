// The builder kit through the install script (#203 S6, C5; #262), end to end
// against a throwaway repo and a throwaway --home folder. Each repo plants the
// builder's files and a /scriptorium command over the shipped ones, so a case
// doesn't depend on the shipped text. Never touches ~/.claude.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { webcrypto } from 'node:crypto';
import { test } from 'node:test';
import vm from 'node:vm';
import { SHELLS, runAbout } from './page-save.mts';
import { applyBoundInProcess, home, installInProcess, listTree, makeRepo, passed, refused } from './install-harness.mts';
import { REPO } from './text.mts';
import { tempDir } from './tree.mts';

const SCRIPTORIUM = ['---', 'description: Build your pact configuration.', 'disable-model-invocation: true', '---', '', 'Build the page.', ''].join('\n');
const KIT_FROM_REPO = ['builder/build.mts', 'builder/parts.mjs', 'builder/save.mts', 'builder/save-core.mts', 'builder/scriptorium.html', 'builder/scriptorium.mjs', 'builder/presets', 'examples/pact-config/builder.json', 'docs/brand/scriptorium/scriptorium-mark.svg'];

/** A repo holding the builder and the scriptorium command, with `more` run after. */
function repoWithKit(t, more?) {
  return makeRepo(t, root => {
    for (const rel of KIT_FROM_REPO) cpSync(join(REPO, rel), join(root, rel), { recursive: true });
    mkdirSync(join(root, 'pact', 'commands'), { recursive: true });
    writeFileSync(join(root, 'pact', 'commands', 'scriptorium.md'), SCRIPTORIUM);
    if (more) more(root);
  });
}

// #203 C5; #262: the kit installs with /scriptorium, with no commands list, and runs from the pact home.
test('the builder kit installs with no commands list, holds the unrendered rules and no CLAUDE.md, and its builder writes a page outside any repo', async t => {
  const repo = repoWithKit(t);
  const h = home(t);
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^ {2}\/pact:scriptorium: on, always: part of the pact, with the builder kit under \.pact\/builder\/\r?$/m, dry.out);
  passed(await applyBoundInProcess(repo, h));
  const kit = join(h, '.pact', 'builder');
  assert.equal(readFileSync(join(h, '.claude', 'commands', 'pact', 'scriptorium.md'), 'utf8'), SCRIPTORIUM);
  assert.equal(readFileSync(join(kit, 'pact', 'rules.source.md'), 'utf8'), readFileSync(join(repo, 'pact', 'rules.md'), 'utf8'), 'the kit holds the unrendered rules');
  assert.ok(!listTree(kit).some(rel => /(^|[\\/])CLAUDE\.md$/.test(rel)), 'the kit holds no file named CLAUDE.md');
  assert.deepEqual(readdirSync(join(kit, 'pact', 'agents')).sort(), readdirSync(join(repo, 'pact', 'agents')).sort());
  assert.deepEqual(readdirSync(join(kit, 'pact', 'workflows')).sort(), readdirSync(join(repo, 'pact', 'workflows')).sort());
  assert.ok(existsSync(join(kit, 'gates', 'render-core.mjs')) && existsSync(join(kit, 'builder', 'presets', 'level-3-full.json')));
  assert.ok(!listTree(h).some(rel => /rules\.source\.md$/.test(rel) && !rel.replaceAll('\\', '/').startsWith('.pact/builder/')), 'the rules source goes only to the kit');

  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.CLAUDE_CONFIG_DIR;
  const work = tempDir(t, 'pact-kit-run-');
  const builder = join(work, 'builder.json');
  // One changed part, so the kit's own renderer runs on it.
  writeFileSync(builder, `${JSON.stringify({ schema: 1, title: 'Mine', moves: [{ lead: 'Mine', text: 'My one move.' }] })}\n`);
  const run = args => spawnSync(process.execPath, [join(kit, 'builder', 'build.mjs'), ...args], { encoding: 'utf8', env, cwd: work });
  const out = join(work, 'page.html');
  const ok = run(['--builder', builder, '--out', out]);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const page = readFileSync(out, 'utf8');
  assert.match(page, /<title>Scriptorium<\/title>/);
  // PACT-154 P9: the command in a setup from the page at the kit's fixed place saves from the kit, as written.
  const atHome = spawnSync(process.execPath, [join(kit, 'builder', 'build.mjs'), '--builder', builder], { encoding: 'utf8', timeout: 120_000, env: { ...env, HOME: h, USERPROFILE: h }, cwd: work });
  assert.equal(atHome.status, 0, atHome.stdout + atHome.stderr);
  const script = [...readFileSync(join(h, '.pact', 'scriptorium.html'), 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)![1];
  const sent = vm.runInContext(`${script}\n;(page => setupText(startState(), page))`, vm.createContext({ TextEncoder, crypto: webcrypto }));
  for (const shell of SHELLS) {
    const text = await sent(shell[0]);
    assert.match(JSON.parse(text).about, /node "\$HOME\/\.pact\/builder\/builder\/save\.mjs" <that file>, and/);
    const setup = join(work, 'setup.json');
    writeFileSync(setup, text);
    const saved = runAbout(shell, text, setup, h);
    assert.equal(saved.status, 0, `${shell[0]}: ${saved.stdout}${saved.stderr}`);
    assert.equal(JSON.parse(readFileSync(join(h, '.pact', 'last-setup.json'), 'utf8')).page, shell[0]);
  }
  // #464 T8 C5: the page shows the kit's own text.
  const { pactText } = JSON.parse(/\/\* pact-data:begin \*\/ ([\s\S]*?) \/\* pact-data:end \*\//.exec(page)[1]);
  const fromRepo = rel => readFileSync(join(repo, ...rel.split('/')), 'utf8');
  assert.equal(pactText.review, fromRepo('pact/review.md'));
  assert.equal(pactText.posting, fromRepo('pact/posting.md'));
  assert.equal(pactText.settings, fromRepo('pact/settings.overlay.json'));
  assert.deepEqual(pactText.commands.map(c => c.name), readdirSync(join(repo, 'pact', 'commands')).sort().map(f => f.slice(0, -3)));
});

// #464 T8 C5, C6: the kit holds the text the page shows, and the live install is what it was.
test('the kit holds review.md, every command and the overlay, and none of them goes live any new way', async t => {
  const repo = repoWithKit(t);
  const h = home(t);
  passed(await applyBoundInProcess(repo, h));
  const kit = join(h, '.pact', 'builder');
  const fromRepo = rel => readFileSync(join(repo, ...rel.split('/')), 'utf8');
  const commands = readdirSync(join(repo, 'pact', 'commands')).sort();
  assert.ok(commands.length > 1, 'the commit holds a command that is off');
  assert.deepEqual(readdirSync(join(kit, 'pact', 'commands')).sort(), commands);
  for (const rel of ['pact/review.md', 'pact/posting.md', 'pact/settings.overlay.json', ...commands.map(f => `pact/commands/${f}`)]) {
    assert.equal(readFileSync(join(kit, ...rel.split('/')), 'utf8'), fromRepo(rel), `${rel} is in the kit`);
  }
  const defaults = commands.filter(f => f !== 'make-it-so.md');
  assert.deepEqual(readdirSync(join(h, '.claude', 'commands', 'pact')).sort(), defaults, 'default commands install while opt-in make-it-so stays out of the live folder');
  assert.equal(readFileSync(join(h, '.pact', 'review.md'), 'utf8'), fromRepo('pact/review.md'));
  assert.ok(!listTree(h).some(rel => /settings\.overlay\.json$/.test(rel) && !rel.replaceAll('\\', '/').includes('.pact/builder/')), 'the overlay is copied only to the kit');
  const overlay = JSON.parse(fromRepo('pact/settings.overlay.json'));
  const merged = JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8'));
  assert.equal(merged.permissions.defaultMode, overlay.permissions.defaultMode, 'the overlay is still merged');
  assert.equal(merged.skipAutoPermissionPrompt, overlay.skipAutoPermissionPrompt, 'the overlay is still merged');
});

// rules-source-in-tree: the rules source is the install's own copy, never a file a commit brings.
test('bad case: a commit holding pact/rules.source.md refuses, and changes nothing', async t => {
  const repo = repoWithKit(t, root => writeFileSync(join(root, 'pact', 'rules.source.md'), 'not the rules\n'));
  const h = home(t);
  const before = listTree(h);
  refused(await installInProcess(repo, h, { apply: true }), /^REFUSED: the commit holds pact\/rules\.source\.md, a file only the install makes/m);
  assert.deepEqual(listTree(h), before);
});

// kit-incomplete: /scriptorium never installs half a kit.
test('bad case: a commit with /scriptorium but without a kit file refuses, and changes nothing', async t => {
  const repo = repoWithKit(t, root => rmSync(join(root, 'builder', 'parts.mjs')));
  const h = home(t);
  const before = listTree(h);
  const r = await installInProcess(repo, h, { apply: true });
  refused(r, /^REFUSED: the commit holds \/scriptorium but not all of its builder kit: builder\/parts\.mjs\./m);
  assert.deepEqual(listTree(h), before);
});

// #PACT-147 C5, C6: upgrading deletes legacy kit files and emptied directories while keeping user files, supports kitless upgrades, and re-upgrades cleanly over leftover rollback folders.
test('C5, C6: upgrading removes legacy kit tree while preserving user files, works with kit off, and re-upgrades over leftover empty folders', async t => {
  const repo = repoWithKit(t);
  const h = home(t);
  passed(await applyBoundInProcess(repo, h));

  const recPath = join(h, '.pact', 'install.json');
  const seedLegacyKit = () => {
    const rec = JSON.parse(readFileSync(recPath, 'utf8'));
    renameSync(join(h, '.pact', 'builder', 'pact'), join(h, '.pact', 'builder', 'claude'));
    for (const f of rec.files) if (f.path?.startsWith('.pact/builder/pact/')) f.path = `.pact/builder/claude/${f.path.slice('.pact/builder/pact/'.length)}`;
    writeFileSync(recPath, `${JSON.stringify(rec, null, 2)}\n`);
  };

  seedLegacyKit();
  const userNote = join(h, '.pact', 'builder', 'claude', 'agents', 'mine.md');
  writeFileSync(userNote, 'keep me\n');
  // Simulate leftover empty directories from an older rollback installer before re-upgrading.
  mkdirSync(join(h, '.pact', 'builder', 'pact', 'commands'), { recursive: true });
  passed(await applyBoundInProcess(repo, h));
  assert.equal(existsSync(join(h, '.pact', 'builder', 'claude', 'rules.source.md')), false);
  assert.equal(existsSync(join(h, '.pact', 'builder', 'claude', 'commands')), false);
  assert.equal(readFileSync(userNote, 'utf8'), 'keep me\n');
  assert.equal(existsSync(join(h, '.pact', 'builder', 'pact', 'rules.source.md')), true);
  assert.equal(existsSync(join(h, '.claude', 'CLAUDE.md')), true);

  rmSync(join(h, '.pact', 'builder', 'claude'), { recursive: true, force: true });
  seedLegacyKit();
  const kitless = makeRepo(t, root => rmSync(join(root, 'pact', 'commands', 'scriptorium.md')));
  passed(await applyBoundInProcess(kitless, h));
  assert.equal(existsSync(join(h, '.pact', 'builder', 'claude')), false);
  assert.equal(existsSync(join(h, '.pact', 'builder', 'pact')), false);
  assert.equal(existsSync(join(h, '.claude', 'CLAUDE.md')), true);
});
