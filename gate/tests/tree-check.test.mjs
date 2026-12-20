// The tree check (PACT-337, the PACT-336 spec's C1 and C2): review.md's two
// forms, POSIX and PowerShell, run here exactly as a session runs them, with
// only the top folder and the scratch file put in their places.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { childEnv } from './gate-run.mjs';
import { REPO } from './text.mjs';
import { tempDir } from './tree.mjs';

const REVIEW = readFileSync(join(REPO, 'pact', 'review.md'), 'utf8').replaceAll('\r\n', '\n');
const WIN = process.platform === 'win32';

/** The tree check's bullet in review.md, up to the next bullet. */
const bullet = () => {
  const m = /^- \*\*The tree check,\*\*[\s\S]*?(?=^- \*\*)/m.exec(REVIEW);
  assert.ok(m, 'review.md holds the tree check');
  return m[0];
};

/** The bullet's one fenced block in `lang`, without its list indent. */
function form(lang) {
  const blocks = [...bullet().matchAll(new RegExp(`^( *)\`\`\`${lang}\\n([\\s\\S]*?)\\n\\1\`\`\`$`, 'gm'))];
  assert.equal(blocks.length, 1, `the tree check holds one ${lang} form`);
  const [, indent, body] = blocks[0];
  return `${body.split('\n').map(l => l.slice(indent.length)).join('\n')}\n`;
}

const env = () => Object.fromEntries(Object.entries(childEnv()).filter(([k]) => !/^GIT_/i.test(k)));
const slash = p => p.replaceAll('\\', '/');

/** The POSIX shell: `sh`, or on Windows the Git Bash that Git for Windows ships. Missing fails the test. */
function posixShell() {
  if (!WIN) return 'sh';
  const exec = spawnSync('git', ['--exec-path'], { env: env(), encoding: 'utf8' }).stdout.trim();
  // <git>/mingw64/libexec/git-core, so <git>/bin/bash.exe.
  const bash = join(dirname(dirname(dirname(exec))), 'bin', 'bash.exe');
  assert.ok(existsSync(bash), `Git Bash not found beside ${exec}`);
  return bash;
}

// CI's runners and every Windows host carry pwsh 7.4 or later, so there a missing
// one fails. Only off CI, with no pwsh at all (athanor's Linux image leaves it
// out on purpose, #210), do the PowerShell cases skip, saying so.
const PWSH_REQUIRED = WIN || Boolean(process.env.CI);
const NO_PWSH = !PWSH_REQUIRED && spawnSync('pwsh', ['-v'], { env: env() }).error !== undefined;
const skip = lang => (lang === 'powershell' && NO_PWSH ? 'no pwsh here, off CI (athanor’s image leaves it out, #210); CI and Windows run it' : false);

const SHELLS = {
  sh: { file: 'check.sh', argv: file => [posixShell(), [file]] },
  powershell: { file: 'check.ps1', argv: file => ['pwsh', ['-NoProfile', '-NonInteractive', '-File', file]] },
};

let runs = 0;
/** One run of `lang`'s form on `tree`, writing its scratch file in `scratch`. */
function check(lang, tree, scratch) {
  const out = join(scratch, `run-${++runs}`);
  const text = form(lang).replace('"<top folder>"', `"${slash(tree)}"`).replace('"<scratch file>"', `"${slash(out)}"`);
  const file = join(scratch, `${runs}-${SHELLS[lang].file}`);
  writeFileSync(file, text);
  const [cmd, args] = SHELLS[lang].argv(file);
  const r = spawnSync(cmd, args, { cwd: scratch, env: env(), encoding: 'utf8' });
  assert.equal(r.error, undefined, `${cmd} could not start: a CI runner carries it, so this fails, never skips`);
  return { out: r.stdout.replaceAll('\r\n', '\n') + r.stderr, status: out };
}

/** The pass stands: four hashes and nothing else. */
const stands = run => /^(?:[0-9a-f]{40,64}\n){4}$/.test(run.out);

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, env: env(), encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args[0]} failed: ${r.stderr}`);
}

/** A repo with a tracked file, an ignored folder and a scratch folder beside it. */
function repo(t, { commit = true } = {}) {
  const root = tempDir(t, 'pact-tree-check-');
  const tree = join(root, 'tree');
  const scratch = join(root, 'scratch');
  mkdirSync(tree);
  mkdirSync(scratch);
  git(tree, 'init', '-q', '-b', 'main');
  for (const [k, v] of [['core.autocrlf', 'false'], ['user.name', 't'], ['user.email', 't@example.invalid'], ['commit.gpgsign', 'false']]) git(tree, 'config', k, v);
  writeFileSync(join(tree, '.gitignore'), 'ignored/\n');
  writeFileSync(join(tree, 'tracked.txt'), 'one\n');
  mkdirSync(join(tree, 'ignored'));
  if (commit) {
    git(tree, 'add', '.');
    git(tree, 'commit', '-q', '-m', 'start');
  }
  return { root, tree, scratch };
}

for (const lang of Object.keys(SHELLS)) {
  test(`C2 (${lang}): the hash changes after each change a commit would take, and stays after a no-op pass and an ignored write`, { skip: skip(lang) }, t => {
    const { tree, scratch } = repo(t);
    const run = () => {
      const r = check(lang, tree, scratch);
      assert.ok(stands(r), r.out);
      return r.out;
    };
    let before = run();
    assert.equal(run(), before, 'a no-op pass');
    writeFileSync(join(tree, 'ignored', 'cache'), 'a\n');
    assert.equal(run(), before, 'an ignored write');
    const changes = {
      'a tracked edit': () => writeFileSync(join(tree, 'tracked.txt'), 'two\n'),
      'a staged change': () => git(tree, 'add', 'tracked.txt'),
      'a new untracked file': () => writeFileSync(join(tree, 'untracked.txt'), 'mine\n'),
      'an untracked edit': () => writeFileSync(join(tree, 'untracked.txt'), 'theirs\n'),
      'a non-ASCII untracked name': () => writeFileSync(join(tree, 'näme-ü.txt'), 'a\n'),
      'its edit': () => writeFileSync(join(tree, 'näme-ü.txt'), 'b\n'),
      'a commit': () => git(tree, 'commit', '-q', '-m', 'next'),
      'a branch switch': () => git(tree, 'switch', '-q', '-c', 'other'),
      'a stash': () => {
        writeFileSync(join(tree, 'tracked.txt'), 'three\n');
        before = run();
        git(tree, 'stash', 'push', '-q');
      },
    };
    for (const [what, change] of Object.entries(changes)) {
      change();
      const after = run();
      assert.notEqual(after, before, what);
      before = after;
    }
  });

  test(`C2 (${lang}): no textconv or clean filter runs, no commit is fine, a git error is inconclusive, and a difference names its path`, { skip: skip(lang) }, t => {
    const { root, tree, scratch } = repo(t);
    // Each prints something new every run, so the hash would move if git ran it.
    const noisy = join(root, 'noisy.cjs');
    writeFileSync(noisy, "process.stdin.resume(); process.stdin.on('end', () => process.stdout.write(`${Math.random()}\\n`));\n");
    const program = `node "${slash(noisy)}"`;
    git(tree, 'config', 'diff.x.textconv', program);
    git(tree, 'config', 'filter.x.clean', program);
    writeFileSync(join(tree, '.gitattributes'), '*.txt diff=x\n*.dat filter=x\n');
    writeFileSync(join(tree, 'tracked.txt'), 'two\n');
    writeFileSync(join(tree, 'untracked.dat'), 'u\n');
    const first = check(lang, tree, scratch);
    assert.ok(stands(first), first.out);
    assert.equal(check(lang, tree, scratch).out, first.out, 'two no-op runs with a textconv driver and a clean filter configured');

    const fresh = repo(t, { commit: false });
    const empty = check(lang, fresh.tree, fresh.scratch);
    assert.ok(stands(empty), `no commit: ${empty.out}`);
    git(fresh.tree, 'add', 'tracked.txt');
    const staged = check(lang, fresh.tree, fresh.scratch);
    assert.ok(stands(staged), staged.out);
    assert.equal(check(lang, fresh.tree, fresh.scratch).out, staged.out, 'no commit, a no-op pass after staging');

    const away = join(root, 'not-a-repo');
    mkdirSync(away);
    // GIT_CEILING_DIRECTORIES isn't needed: the temp folder sits in no repo, and the forced error must show.
    const error = check(lang, away, scratch);
    assert.ok(!stands(error), `a git error outside a repo must be inconclusive: ${error.out}`);
    assert.match(error.out, /exit \d+/);

    const before = check(lang, fresh.tree, fresh.scratch);
    writeFileSync(join(fresh.tree, 'new.txt'), 'x\n');
    const after = check(lang, fresh.tree, fresh.scratch);
    assert.notEqual(after.out, before.out);
    const lines = file => new Set(readFileSync(file, 'utf8').split('\n'));
    const [a, b] = [lines(before.status), lines(after.status)];
    const differ = [...b].filter(l => !a.has(l));
    assert.ok(differ.some(l => l.includes('new.txt')), `the differing status lines name the path: ${differ.join(' | ')}`);
  });
}

test('C1, C2: the forms agree on one tree, take under 10 s on this repo, and the node script is gone', t => {
  assert.doesNotMatch(bullet(), /node -e/);
  const { tree, scratch } = repo(t);
  writeFileSync(join(tree, 'tracked.txt'), 'two\n');
  writeFileSync(join(tree, 'näme.bin'), Buffer.from([0, 0xff, 0x80, 0x0a, 0x0d]));
  const langs = Object.keys(SHELLS).filter(lang => !skip(lang));
  if (!skip('powershell')) {
    const [sh, ps] = ['sh', 'powershell'].map(lang => check(lang, tree, scratch).out);
    assert.equal(ps, sh, 'PowerShell passes git’s bytes on unchanged');
  } else t.diagnostic(skip('powershell'));
  for (const lang of langs) {
    const start = Date.now();
    const r = check(lang, REPO, scratch);
    const took = Date.now() - start;
    t.diagnostic(`${lang} on this repo: ${took} ms`);
    assert.ok(stands(r), r.out);
    assert.ok(took < 10_000, `${lang} took ${took} ms on this repo, over the 10 s budget`);
  }
});
