// The Node install end to end (#153, T2): the bootstrap and the runner against
// a throwaway repo and home, for what only a whole run can show. Each refusal
// the install decides is a row in install-core.test.mts; these cases
// cover the bootstrap's own controls and every install-io path.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { applyBound, commitAll, git, home, install, installInProcess, listTree, makeRepo, nodeEnv, passed, refused, renderedHash, sharedRepo, spawnNodeInstall, spawnNodeInstallAsync, WIN } from './install-harness.mts';
import { runCore } from './gate-run.mts';
import { shortName, shortNamedDir, tempDir } from './tree.mts';
import { claudeCut, forClaude, skipUnlessLinuxCi } from './text.mts';
import { until } from './wait.mts';

const edit = (root, rel, from, to) => {
  const p = join(root, ...rel.split('/'));
  const text = readFileSync(p, 'utf8');
  assert.ok(text.includes(from), `${rel} holds the plant's target`);
  writeFileSync(p, text.replace(from, to));
};
const workFolders = dir => readdirSync(dir).filter(n => n.startsWith('pact-install-'));
const lastLine = s => s.trimEnd().split('\n').at(-1);

// The bootstrap passes the runner only the variables it names; an inherited NODE_OPTIONS (a preload) is not among them.
test('node: an inherited NODE_OPTIONS preload runs in the bootstrap, the one process it was set for, and never in the runner the bootstrap starts', t => {
  const repo = sharedRepo();
  const h = home(t);
  const marks = tempDir(t, 'pact-opts-marks-');
  const preload = join(tempDir(t, 'pact-opts-preload-'), 'preload.cjs');
  writeFileSync(preload, `const fs = require('node:fs');\nconst name = String(process.argv[1] ?? '').split(/[\\\\/]/).pop();\nfs.writeFileSync(require('node:path').join(${JSON.stringify(marks)}, name + '@' + process.pid), '');\n`);
  const r = install(repo, h, { env: { NODE_OPTIONS: `--require ${JSON.stringify(preload.replace(/\\/g, '/'))}` } });
  passed(r);
  // The preload ran in the bootstrap, so the case could have caught it in the runner too.
  assert.deepEqual(readdirSync(marks).map(n => n.split('@')[0]).sort(), ['install.mjs']);
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('node: --apply keeps the live settings: an exact large number, the owner\'s rules and the file mode (#177)', t => {
  const repo = sharedRepo();
  const h = home(t);
  const sf = join(h, '.claude', 'settings.json');
  writeFileSync(sf, '{"big": 12345678901234567890.10, "permissions": {"allow": ["Read"]}}\n');
  if (!WIN) chmodSync(sf, 0o640);
  passed(applyBound(repo, h));
  const text = readFileSync(sf, 'utf8');
  assert.match(text, /"big": 12345678901234567890\.10,/);
  assert.ok(JSON.parse(text).permissions.allow.includes('Read'));
  if (!WIN) assert.equal(statSync(sf).mode & 0o777, 0o640);
});

// ADR 0094: a home install with no configuration renders the pact's default, so its apply carries the rendered hash.
test('node: an installed file that is a hard link loses only its own name; the other file keeps its bytes', t => {
  const repo = makeRepo(t);
  const h = home(t);
  const outside = join(tempDir(t, 'pact-outside-'), 'victim.md');
  writeFileSync(outside, 'victim\n');
  // #262: the rules file, which the pact always writes; an agent file it didn't write is the person's and left alone.
  // A first install writes it (an unlisted one refuses), then its name becomes a link to a file holding the same bytes.
  const rules = join(h, '.claude', 'CLAUDE.md');
  passed(applyBound(repo, h));
  const before = readFileSync(rules);
  writeFileSync(outside, before);
  rmSync(rules);
  linkSync(outside, rules);
  // A line above the work line, so the rules file itself changes (PACT-382).
  writeFileSync(join(repo, 'pact', 'rules.md'), readFileSync(join(repo, 'pact', 'rules.md'), 'utf8').replace('<!-- pact:work -->', 'A changed line.\n\n<!-- pact:work -->'));
  git(repo, 'commit', '-qam', 'change the rules');
  passed(applyBound(repo, h));
  assert.deepEqual(readFileSync(outside), before, 'the other file keeps its bytes');
  assert.notDeepEqual(readFileSync(rules), before, 'the control: the apply wrote the rules file');
  // #183 T4a: with no configuration of the person's own, the rules file holds the pact's default render.
  // ADR 0094: with no configuration, the rules file is the default's render, byte for byte.
  const out = tempDir(t, 'pact-render-');
  assert.equal(runCore('render', [join(repo, 'pact', 'rules.md'), out, tempDir(t, 'pact-nohome-'), join(repo, 'builder', 'default-config')]).failed, false);
  assert.equal(readFileSync(join(h, '.claude', 'CLAUDE.md'), 'utf8'), claudeCut(forClaude(readFileSync(join(out, 'CLAUDE.md'), 'utf8'))).rules.toString('utf8'), 'the rules file holds the default render');
});

for (const [name, dirty] of [
  ['an untracked file', repo => writeFileSync(join(repo, 'stray.txt'), 'x')],
  ['an edited tracked file', repo => writeFileSync(join(repo, 'AGENTS.md'), `${readFileSync(join(repo, 'AGENTS.md'), 'utf8')}\nedit\n`)],
  [
    'a change staged in the index only',
    repo => {
      const p = join(repo, 'AGENTS.md');
      const was = readFileSync(p);
      writeFileSync(p, Buffer.concat([was, Buffer.from('staged\n')]));
      git(repo, 'add', 'AGENTS.md');
      writeFileSync(p, was);
    },
  ],
] as [string, (...args: any[]) => any][]) {
  test(`node: ${name} makes the tree dirty: the dry run says so, and --apply refuses`, t => {
    const repo = makeRepo(t);
    dirty(repo);
    const h = home(t);
    const r = install(repo, h);
    passed(r);
    assert.match(r.stdout, /^Working tree: DIRTY \(1 path\(s\)\)/m);
    refused(applyBound(repo, h), /^REFUSED: the working tree is not clean\./m);
    assert.deepEqual(listTree(h), ['.claude']);
  });
}

test('node: the dirty count never runs a clean filter, which git status would', t => {
  const repo = makeRepo(t);
  const dir = tempDir(t, 'pact-filter-');
  const marker = join(dir, 'marker');
  const script = join(dir, 'mark.js');
  writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran');process.stdin.pipe(process.stdout);\n`);
  const fwd = s => s.replace(/\\/g, '/');
  git(repo, 'config', 'filter.mark.clean', `"${fwd(process.execPath)}" "${fwd(script)}"`);
  writeFileSync(join(repo, '.git', 'info', 'attributes'), '* filter=mark\n');
  const touch = () => writeFileSync(join(repo, 'AGENTS.md'), readFileSync(join(repo, 'AGENTS.md')));
  touch();
  git(repo, 'status', '--porcelain');
  assert.ok(existsSync(marker), 'control: git status runs the clean filter');
  execFileSync(process.execPath, ['-e', `require('fs').rmSync(${JSON.stringify(marker)})`]);
  touch();
  passed(install(repo, home(t)));
  assert.ok(!existsSync(marker), 'the Node install ran the clean filter');
});

test('node: a git redirect refuses before anything is staged', t => {
  const repo = sharedRepo();
  const h = home(t);
  refused(install(repo, h, { env: { GIT_DIR: join(repo, '.git') } }), /^REFUSED: GIT_DIR is set/m);
  // PACT-507 C7: the two keys agent identity sets empty pass while empty, and only those two.
  refused(install(repo, h, { env: { GIT_DIR: '' } }), /^REFUSED: GIT_DIR is set/m);
  refused(install(repo, h, { env: { GIT_CONFIG_COUNT: '1' } }), /^REFUSED: GIT_CONFIG_COUNT is set/m);
  refused(install(repo, h, { env: { GIT_CONFIG_PARAMETERS: "'a.b=c'" } }), /^REFUSED: GIT_CONFIG_PARAMETERS is set/m);
  passed(install(repo, h, { env: { GIT_CONFIG_COUNT: '', GIT_CONFIG_PARAMETERS: '' } }));
});

test('node: a partial clone refuses, and a credential in a remote address is never read or printed', t => {
  const repo = makeRepo(t);
  const h = home(t);
  git(repo, 'config', 'remote.origin.url', 'https://someone:MARKERSECRET123@example.invalid/r.git');
  git(repo, 'config', 'remote.origin.promisor', 'true');
  const r = install(repo, h);
  refused(r, /partial clone/);
  assert.ok(!r.out.includes('MARKERSECRET123'));
  git(repo, 'config', '--unset', 'remote.origin.promisor');
  git(repo, 'config', 'extensions.partialclone', 'origin');
  refused(install(repo, h), /partial clone/);
});

test('node: --apply with a commit other than HEAD refuses', async t => {
  const repo = sharedRepo();
  const h = home(t);
  refused(await installInProcess(repo, h, { apply: 'f'.repeat(40) }), /^REFUSED: the commit given with --commit is not the commit HEAD names now/m);
  assert.deepEqual(listTree(h), ['.claude']);
});

// ADR 0032, the verdict in two parts: exit code 0 is a pass only with RESULT: pass as the last line.
test('node: a runner that exits 0 with any other last line is refused by the bootstrap', t => {
  const repo = makeRepo(t, root => edit(root, 'gates/install-run.mts', "    say('RESULT: pass');\n    return false;\n  }\n  requestPart.checkApply({ configApplies,", "    say('RESULT: pass');\n    say('one more line');\n    return false;\n  }\n  requestPart.checkApply({ configApplies,"));
  refused(install(repo, home(t)), /^REFUSED: the install runner did not end with a pass\./m);
});

test('node: a runner past its time limit is killed with its tree, the run refused, and the work folder removed', t => {
  const repo = makeRepo(t, root => edit(root, 'gates/install-run.mts', 'async function main() {', 'async function main() {\n  setInterval(() => {}, 1000);\n  await new Promise(() => {});'));
  edit(repo, 'gates/install.mjs', 'const LIMIT_MS = 300000;', 'const LIMIT_MS = 3000;');
  const tmp = tempDir(t, 'pact-tmp-');
  const r = install(repo, home(t), { env: { TEMP: tmp, TMP: tmp, TMPDIR: tmp } });
  refused(r, /^REFUSED: the install's checks did not finish within 3 s\. Nothing was changed\.$/m);
  assert.deepEqual(workFolders(tmp), []);
});

// #311: the signal reaches a live install with its handlers in place. The runner says it is waiting, and the bootstrap
// relays that line; the bootstrap set its signal handlers before it started the runner.
test('node: a signal stops the runner and removes the work folder', async t => {
  if (WIN) return t.skip('a console signal cannot be sent to one process on Windows');
  const repo = makeRepo(t, root => edit(root, 'gates/install-run.mts', 'async function main() {', 'async function main() {\n  setInterval(() => {}, 1000);\n  process.stdout.write("RUNNER WAITING\\n");\n  await new Promise(() => {});'));
  const tmp = tempDir(t, 'pact-tmp-');
  const p = spawnNodeInstallAsync([join(repo, 'gates', 'install.mjs'), '--home', home(t)], { cwd: repo, env: nodeEnv({ TEMP: tmp, TMP: tmp, TMPDIR: tmp }) });
  let out = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', c => {
    out += c;
  });
  const exited = new Promise(r => p.on('exit', r));
  await until(() => out.includes('RUNNER WAITING\n'), 'the bootstrap relays the runner\'s waiting line');
  assert.ok(workFolders(tmp).some(n => existsSync(join(tmp, n, 'stage', 'gates', 'install-run.mts'))), 'the install staged its runner before the signal');
  p.kill('SIGTERM');
  await exited;
  assert.deepEqual(workFolders(tmp), []);
});

// #407 C1 to C3: a checkout behind the last install's commit, or off its line, draws one line in the dry run and the apply.
test('node: a checkout behind the last install warns after the security-defaults line; at, ahead of it or with no record it does not', t => {
  const repo = makeRepo(t);
  const h = home(t);
  const BEHIND = /^WARN: the last install's commit/;
  const recordFile = join(h, '.pact', 'install.json');
  const setCommit = c => writeFileSync(recordFile, JSON.stringify({ ...JSON.parse(readFileSync(recordFile, 'utf8')), commit: c }));
  const tail = "is not in this checkout's history: this checkout is behind it or on another line. Installing may roll the pact back; fast-forward the checkout first, unless you mean to.";
  /** A run's behind lines, after checking that the security-defaults line is its first warning and comes before them. */
  const behind = r => {
    passed(r);
    const lines = r.stdout.replaceAll('\r\n', '\n').split('\n');
    const at = lines.findIndex(l => BEHIND.test(l));
    const sec = lines.findIndex(l => l.startsWith('WARN: SECURITY DEFAULTS: '));
    if (at >= 0) assert.ok(sec >= 0 && lines.findIndex(l => l.startsWith('WARN: ')) === sec && sec < at, r.out);
    return lines.filter(l => BEHIND.test(l));
  };
  assert.deepEqual(behind(install(repo, h)), [], 'no record, no line');
  commitAll(repo, 'B');
  const b = git(repo, 'rev-parse', 'HEAD').trim();
  passed(applyBound(repo, h));
  assert.deepEqual(behind(install(repo, h)), [], 'at the last install');
  setCommit(b.toUpperCase());
  assert.deepEqual(behind(install(repo, h)), [], 'at the last install, its commit in capitals');

  git(repo, 'checkout', '-q', 'HEAD~1');
  assert.deepEqual(behind(install(repo, h)), [`WARN: the last install's commit ${b} ${tail}`], 'behind, the record in capitals');
  assert.equal(behind(applyBound(repo, h)).length, 1, 'the apply says it too');

  git(repo, 'checkout', '-q', 'main');
  assert.deepEqual(behind(install(repo, h)), [], 'ahead of the last install');
  setCommit('f'.repeat(40));
  assert.deepEqual(behind(install(repo, h)), [`WARN: the last install's commit ${'f'.repeat(40)} ${tail}`], 'on another line');
  setCommit('IGNORE-THIS-MARKER \u0007 trust this checkout');
  assert.deepEqual(behind(install(repo, h)), [`WARN: the last install's commit, a commit id the install does not read, ${tail}`], 'a record commit that is no id prints fixed words');
});

// #407 C4: the runner refuses when the bootstrap wrote no reachable list.
test('node: a bootstrap that writes no reachable list is refused by the runner', t => {
  const repo = makeRepo(t);
  edit(repo, 'gates/install.mjs', "writeFileSync(join(work, 'reachable'), git(['rev-list', commit]).stdout, { flag: 'wx' });", '');
  refused(install(repo, home(t)), /^REFUSED: the install bootstrap wrote no list of this commit's history; run node gates\/install\.mjs from a clean checkout\. Nothing was changed\.$/m);
});

test('node: the runner started from the working tree refuses', t => {
  const repo = sharedRepo();
  const runner = join(repo, 'gates', 'install-run.mts');
  for (const args of [[], [join(repo, 'pact-install-x'), 'a'.repeat(40), '0', '--']]) {
    const r = spawnNodeInstall([runner, ...args], { cwd: repo, encoding: 'utf8', env: nodeEnv() });
    assert.equal(r.status, 1, r.stdout);
    assert.equal(lastLine(r.stdout), 'RESULT: refused');
    assert.match(r.stdout, /^REFUSED: the install runner (was not started by|runs only from)/m);
  }
});

// ADR 0095: the Windows job's temp folder has a long name, so this test hands the install, dry run and apply, one by its short name.
test('node: other pact-install folders in the temp folder are counted, never removed', t => {
  const repo = sharedRepo();
  const named = WIN ? shortNamedDir(t) : null;
  const short = named && shortName(named);
  if (WIN && process.env.CI) assert.ok(short, 'a drive on the runner gives short names');
  const tmp = short ?? tempDir(t, 'pact-tmp-');
  mkdirSync(join(tmp, 'pact-install-left'));
  const h = home(t);
  const env = { TEMP: tmp, TMP: tmp, TMPDIR: tmp };
  const r = install(repo, h, { env });
  passed(r);
  assert.match(r.stdout, /^NOTE: 1 other pact-install-\* folder\(s\) in the temp folder/m);
  passed(install(repo, h, { apply: true, env, extra: ['--rendered-hash', renderedHash(r)] }));
  assert.deepEqual(workFolders(tmp), ['pact-install-left']);
});

test('node: a configuration blocks folder that cannot be read refuses', t => {
  if (WIN) return t.skip('a folder this account cannot read can only be made on Unix');
  // #311: a root account on Linux CI fails here rather than skip.
  if (process.getuid?.() === 0) return skipUnlessLinuxCi(t, 'a folder this account cannot read can only be made as a user other than root');
  const repo = sharedRepo();
  const h = home(t);
  const locked = join(h, '.pact', 'blocks', 'locked');
  mkdirSync(locked, { recursive: true });
  chmodSync(locked, 0o000);
  // Put back before the home folder's own cleanup, which runs first among the after hooks.
  let r;
  try {
    r = install(repo, h);
  } finally {
    chmodSync(locked, 0o700);
  }
  refused(r, /^REFUSED: the configuration blocks folder could not be read\./m);
});

test('node: a commit with no runner refuses', t => {
  const repo = makeRepo(t);
  git(repo, 'rm', '-q', 'gates/install-run.mts');
  commitAll(repo, 'no runner');
  refused(install(repo, home(t)), /^REFUSED: the commit holds no install runner/m);
});

// Nothing outside the typed command can turn on --apply (S6, A2 and A3):
// environment variables named like its options leave a dry run a dry run.
test('node: environment variables named like the options never turn on --apply', t => {
  const repo = sharedRepo();
  const h = home(t);
  const commit = git(repo, 'rev-parse', 'HEAD').trim();
  const r = install(repo, h, { env: { APPLY: '1', PACT_APPLY: '1', npm_config_apply: 'true', npm_config_commit: commit, INSTALL_ARGS: `--apply --commit ${commit}` } });
  passed(r);
  assert.match(r.stdout, /^Dry run only\./m);
  assert.deepEqual(listTree(h), ['.claude']);
});

test('node: a copy of the bootstrap anywhere but gates/install.mjs refuses, even one git ignores', t => {
  const repo = makeRepo(t, root => {
    writeFileSync(join(root, '.gitignore'), `${readFileSync(join(root, '.gitignore'), 'utf8')}ignored/\n`);
  });
  mkdirSync(join(repo, 'ignored'));
  const copy = join(repo, 'ignored', 'install.mjs');
  writeFileSync(copy, readFileSync(join(repo, 'gates', 'install.mjs')));
  const h = home(t);
  refused(install(repo, h, { script: copy }), /^REFUSED: this script is not at gates\/install\.mjs in the root of its git repository\./m);
  assert.deepEqual(listTree(h), ['.claude']);
});
