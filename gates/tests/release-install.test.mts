// PACT-105 C32 and C22, and PACT-238 C6 and C7: through the bootstrap, a release installs
// with the printed apply line or via the interactive TTY prompt, and a lower release or
// an older checkout warns that it is behind the last install. A throwaway local repo
// stands in for the pact's own. These also hold the launcher's reading of this repo's
// real install output, which a later release must keep (PACT-238 R1).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { WIN, commitAll, git, home, install, makeRepo, nodeEnv, passed, spawnNodeInstall } from './install-harness.mts';
import { REPO } from './text.mts';
import { tempDir } from './tree.mts';

const { main } = await import(pathToFileURL(join(REPO, 'bin', 'pact.mjs')).href);

/** The bootstrap run against `repo`, as { code, out, prompts }. */
async function bootstrap(t, repo, dir, { tty = false, answer = 'no', choice = ['--default'], env: extra = {}, argv = [] } = {}) {
  const lines = [];
  const prompts = [];
  const env: NodeJS.ProcessEnv = { ...process.env, ...extra };
  delete env.NODE_OPTIONS;
  const code = await main({
    argv: [...choice, '--home', dir, ...argv],
    env,
    url: pathToFileURL(repo).href,
    tty,
    ask: async prompt => {
      prompts.push(prompt);
      return answer;
    },
    say: l => lines.push(l),
    stdio: 'pipe',
  });
  return { code, out: lines.join('\n'), prompts };
}

/** Runs the apply line a dry run printed, word for word, from a folder that is neither the clone nor the repo. */
function apply(t, dry) {
  const line = dry.out.split('\n').map(l => l.trim()).find(l => l.includes(' --apply '));
  assert.ok(line, dry.out);
  const words = line.slice(line.indexOf(' node ') + 6).match(/'[^']*'|\S+/g).map(w => w.replace(/^'|'$/g, ''));
  assert.equal(line.startsWith(WIN ? '$env:NODE_OPTIONS = $null; node ' : 'env -u NODE_OPTIONS node '), true, line);
  const r = spawnNodeInstall(words, { cwd: tempDir(t, 'pact-elsewhere-'), encoding: 'utf8', env: nodeEnv(), timeout: 180_000 });
  passed({ code: r.status, stdout: r.stdout, out: `${r.stdout}${r.stderr}` });
}

const BEHIND = /behind the last install/;

// PACT-238 C6, C7
test('release install: the printed line applies from another folder, and only an older release or checkout warns it is behind', async t => {
  const repo = makeRepo(t);
  git(repo, 'config', 'tag.gpgsign', 'false');
  git(repo, 'tag', 'v1.1.0');
  const dir = home(t);
  mkdirSync(join(dir, '.pact'));
  const config = '{"schema": 1}\n';
  writeFileSync(join(dir, '.pact', 'config.json'), config);
  const record = () => JSON.parse(readFileSync(join(dir, '.pact', 'install.json'), 'utf8'));

  const first = await bootstrap(t, repo, dir);
  assert.equal(first.code, 0, first.out);
  assert.doesNotMatch(first.out, BEHIND);
  assert.match(first.out, /^Prompt: ready \(warnings: 0, security-defaults: no, identity: no\)$/m);
  assert.equal(first.prompts.length, 0);
  apply(t, first);
  assert.equal(record().release, 'v1.1.0');
  assert.equal(readFileSync(join(dir, '.pact', 'config.json'), 'utf8'), config);

  writeFileSync(join(repo, 'note.md'), 'two\n');
  commitAll(repo, 'two');
  git(repo, 'tag', 'v1.2.0');
  const higher = await bootstrap(t, repo, dir, { tty: true, answer: 'yes' });
  assert.equal(higher.code, 0, higher.out);
  assert.doesNotMatch(higher.out, /behind the last install|can't tell/);
  assert.equal(higher.prompts.length, 1);
  assert.doesNotMatch(higher.prompts[0], /warning/);
  assert.equal(record().release, 'v1.2.0');

  git(repo, 'tag', '-d', 'v1.2.0');
  const lower = await bootstrap(t, repo, dir, { tty: true, answer: 'yes' });
  assert.equal(lower.code, 0, lower.out);
  assert.match(lower.out, /^WARN: the release v1\.1\.0 is lower than the last install's v1\.2\.0: this install is behind the last install/m);
  assert.match(lower.out, /^Prompt: skip \(behind; /m);
  assert.equal(lower.prompts.length, 0);
  assert.equal(record().release, 'v1.2.0');

  git(repo, 'checkout', '-q', 'v1.1.0');
  const checkout = install(repo, dir);
  passed(checkout);
  assert.match(checkout.out, /^Prompt: skip \(behind; /m);
  assert.match(checkout.out, /^WARN: the last install's commit [0-9a-f]{40} is not in this checkout's history/m);
});

// PACT-393 C4: main's clone holds the history, so the install sees that main is ahead of the last install.
test('main install: reaches the question after an older main install, also where the plain command left a cut-down clone of the same commit', async t => {
  const repo = makeRepo(t);
  git(repo, 'config', 'tag.gpgsign', 'false');
  git(repo, 'branch', '-M', 'main');
  const dir = home(t);
  const record = () => JSON.parse(readFileSync(join(dir, '.pact', 'install.json'), 'utf8'));
  const first = await bootstrap(t, repo, dir, { tty: true, answer: 'yes', argv: ['--main'] });
  assert.equal(first.code, 0, first.out);
  assert.equal(first.prompts.length, 1, first.out);
  assert.equal(record().release ?? null, null);
  assert.equal(existsSync(join(dir, '.pact', 'source', record().commit, '.git', 'shallow')), false, 'a first --main clone holds the history');

  writeFileSync(join(repo, 'note.md'), 'two\n');
  commitAll(repo, 'two');
  git(repo, 'tag', 'v1.1.0');
  // Going back to the release: it warns and asks nothing.
  const plain = await bootstrap(t, repo, dir, { tty: true, answer: 'yes' });
  assert.equal(plain.code, 0, plain.out);
  assert.match(plain.out, /can't tell whether v1\.1\.0 is older/);
  assert.match(plain.out, /^Prompt: skip \(behind; /m);
  assert.equal(plain.prompts.length, 0);
  const head = /^Release: v1\.1\.0 \(commit ([0-9a-f]{40})\)$/m.exec(plain.out)[1];
  const clone = join(dir, '.pact', 'source', head);
  assert.equal(existsSync(join(clone, '.git', 'shallow')), true, 'the plain command cuts its clone to one commit');

  const second = await bootstrap(t, repo, dir, { tty: true, answer: 'yes', argv: ['--main'] });
  assert.equal(second.code, 0, second.out);
  assert.doesNotMatch(second.out, BEHIND);
  assert.equal(second.prompts.length, 1, second.out);
  assert.equal(record().commit, head);
  assert.equal(existsSync(join(clone, '.git', 'shallow')), false);
});

// PACT-238 C6: fresh default-config install in TTY emits SECURITY DEFAULTS and applies on exact yes.
test('release install: default-config TTY install names SECURITY DEFAULTS in prompt and applies on yes', async t => {
  const repo = makeRepo(t);
  git(repo, 'config', 'tag.gpgsign', 'false');
  git(repo, 'tag', 'v1.1.0');
  const dir = home(t);
  const got = await bootstrap(t, repo, dir, { tty: true, answer: 'yes' });
  assert.equal(got.code, 0, got.out);
  assert.match(got.out, /^Prompt: ready \(warnings: [1-9]\d*, security-defaults: yes, identity: no\)$/m);
  assert.equal(got.prompts.length, 1);
  assert.match(got.prompts[0], /including SECURITY DEFAULTS/);
  const manifest = JSON.parse(readFileSync(join(dir, '.pact', 'install.json'), 'utf8'));
  assert.equal(manifest.release, 'v1.1.0');
});

// PACT-396: the launcher's Scriptorium choice, with this repo's real builder and the real npm, in a fresh clone that holds no packages.
test('release install: --builder writes the page from a fresh clone, and reads the person\'s own builder file when there is one', async t => {
  const repo = makeRepo(t, undefined, { npm: 'real' });
  git(repo, 'tag', 'v1.2.0');
  const page = dir => join(dir, '.pact', 'scriptorium.html');
  const fresh = home(t);
  const first = await bootstrap(t, repo, fresh, { choice: ['--builder'] });
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /^Packages: npm .* from the cache only$/m);
  assert.match(readFileSync(page(fresh), 'utf8'), /<html/i);
  assert.equal(existsSync(join(fresh, '.pact', 'deps')), false, 'nothing is installed');

  // npm's answers are planted from here: --fetch reaches the package step, and the person's own file reaches the builder.
  const planted = makeRepo(t);
  git(planted, 'tag', 'v1.2.0');
  const fetched = await bootstrap(t, planted, home(t), { choice: ['--builder', '--fetch'] });
  assert.equal(fetched.code, 0, fetched.out);
  assert.match(fetched.out, /^Packages: npm .* fetching what the cache lacks \(--fetch\)$/m);
  const own = home(t);
  mkdirSync(join(own, '.pact'));
  const example = readFileSync(join(REPO, 'examples', 'pact-config', 'builder.json'), 'utf8');
  writeFileSync(join(own, '.pact', 'builder.json'), example.slice(0, example.lastIndexOf('}')) + ', "no-such-key": 1 }');
  const refused = await bootstrap(t, planted, own, { choice: ['--builder'] });
  assert.equal(refused.code, 1, refused.out);
  assert.match(refused.out, /^REFUSE a top-level key that is not schema/m, 'it read the person\'s own file');
  assert.equal(existsSync(page(own)), false);
});

// PACT-396: npm runs offline without --fetch, so an empty cache refuses and names the flag.
test('release install: --builder with an empty npm cache fetches nothing, refuses and names --fetch', async t => {
  const repo = makeRepo(t, undefined, { npm: 'real' });
  git(repo, 'tag', 'v1.2.0');
  const dir = home(t);
  const got = await bootstrap(t, repo, dir, { choice: ['--builder'], env: { npm_config_cache: tempDir(t, 'pact-cache-') } });
  assert.equal(got.code, 1, got.out);
  assert.match(got.out, /^REFUSED: .*\[deps-not-cached\]\nNEXT: .*--builder and --fetch\.\nRESULT: refused$/m);
  assert.equal(existsSync(join(dir, '.pact', 'scriptorium.html')), false);
});
