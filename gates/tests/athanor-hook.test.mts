// PACT-497 C6 to C8, PACT-516 C1 to C5, PACT-524: the athanor hook, called with each app's
// input beside a stand-in `docker` that answers or is down. What it matches and what
// frees a call run in this process; what an app reads back runs through run.mts, as
// the installed entries do.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, linkSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { hook } from '../../pact/hooks/athanor.mts';
import { REPO } from './text.mts';
import { tempDir, writeTree } from './tree.mts';

const WIN = process.platform === 'win32';
const RUN = join(REPO, 'pact', 'hooks', 'run.mts');
const COMMANDS = {
  fast: ['bash', '/usr/local/bin/with-deps', 'env', '-u', 'NODE_OPTIONS', 'node', 'tools/run.mjs', 'fast'],
  changed: { argv: ['node', 'tools/run.mjs', 'changed', '--base', 'origin/main'], base: 'origin/main' },
  all: ['sh', '-c', 'git add -A && node scripts/check.mjs'],
  web: ['pnpm', '--filter', 'web', 'test'],
  py: ['uv', 'run', 'python', '-m', 'pytest'],
  vite: ['bash', '/usr/local/bin/with-deps', 'npx', 'vitest'],
  lint: ['env', 'CI=1', 'bash', '-lc', 'npm run lint'],
};
const SETTINGS = JSON.stringify({ commands: COMMANDS });

/** The environment beside a `docker` that answers, fails or hangs, or with none. */
function docker(t, does: 'answers' | 'fails' | 'hangs' | 'missing'): Record<string, string> {
  const bin = tempDir(t, 'pact-docker-');
  const env = { SystemRoot: process.env.SystemRoot ?? '', PATH: bin };
  if (does === 'missing') return env;
  if (!WIN) {
    writeFileSync(join(bin, 'docker'), `#!/bin/sh\n${{ answers: '[ "$*" = version ]', fails: 'exit 1', hangs: 'exec /bin/sleep 30' }[does]}\n`, { mode: 0o755 });
    return env;
  }
  // Windows starts only an .exe by its bare name: Node under docker's name, steered by a module it loads first.
  try {
    linkSync(process.execPath, join(bin, 'docker.exe'));
  } catch {
    copyFileSync(process.execPath, join(bin, 'docker.exe'));
  }
  const steer = join(bin, 'steer.mjs');
  writeFileSync(steer, `if (/docker\\.exe$/i.test(process.execPath)) ${{ answers: 'process.exit(0)', fails: 'process.exit(1)', hangs: 'await new Promise(r => setTimeout(r, 30000))' }[does]};\n`);
  return { ...env, NODE_OPTIONS: `--import=${pathToFileURL(steer).href}` };
}

/** A made-up repo holding `files`, by default athanor.json with the commands above. */
function repo(t, files: Record<string, string> = { 'athanor.json': SETTINGS }) {
  const dir = tempDir(t, 'pact-athanor-repo-');
  mkdirSync(join(dir, '.git'));
  writeTree(dir, { 'tests/a.test.mjs': '', 'sub/b.txt': '', ...files });
  return dir;
}
const claude = (command, cwd, tool = 'Bash') => ({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: { command }, cwd });
const agy = (command, cwd) => ({ toolCall: { name: 'run_command', args: { CommandLine: command, Cwd: cwd } }, workspacePaths: [REPO] });
const refused = a => a?.out.hookSpecificOutput?.permissionDecision === 'deny';

/** Runs `body` with this process's own environment beside the stand-in, for the hook called in it. */
function beside(env, body) {
  const kept = { PATH: process.env.PATH, NODE_OPTIONS: process.env.NODE_OPTIONS };
  Object.assign(process.env, env);
  try {
    body();
  } finally {
    for (const [k, v] of Object.entries(kept)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

// C6, C8: the matching rules.
test("a call that starts one of the repo's test commands is held, a stated reason or not, and any other is not", t => {
  const dir = repo(t);
  const held = [
    'node tools/run.mjs fast', 'env -u NODE_OPTIONS node tools/run.mjs fast --list', 'mise x -- node tools/run.mjs fast', 'cd sub; node tools/run.mjs changed',
    'npm run lint', 'node scripts/check.mjs', 'pnpm --filter web test', 'uv run python -m pytest -k x', 'python -m pytest', 'npx vitest',
    'node --test tests/a.test.mjs', 'node --test tests', 'node --test "tests/*.mjs"', 'node --import ./x.mjs --test tests/a.test.mjs', 'timeout 60 node --test tests',
    'node --test', 'node --test --test-name-pattern "a*"', 'node --test 2>&1 | tail -40', 'git status && node --test', 'node --test && cd sub',
    'node tools/run.mjs fast # host-fallback: athanor ends 125', 'node tools/run.mjs fast --host-fallback=docker', 'node --test tests # host-fallback: not a test run',
  ];
  const free = [
    'git status', 'git add -A', 'test -f package.json', 'node tools/run.mjs --list', 'pnpm --filter web build', 'uv run python migrate.py', 'athanor run fast',
    'cd sub && node --test', 'pushd sub; node --test', 'Set-Location sub; node --test', 'node tools/x.mjs --test tests', 'node --test tests/none.mjs', 'node --test ../elsewhere/*.mjs',
    'node ~/.pact/tools/athanor.mjs run fast', 'node ~/.pact/tools/athanor.mjs run "--" node --test tests', 'echo "node tools/run.mjs fast"', 'git status # host-fallback: not a test run',
  ];
  beside(docker(t, 'answers'), () => {
    for (const c of held) assert.ok(refused(hook(claude(c, dir))), c);
    for (const c of free) assert.equal(hook(claude(c, dir)), null, c);
    assert.ok(refused(hook(claude('node tools\\run.mjs fast', dir, 'PowerShell'))));
    const message = "git commit -m @'\nfix: don't loop\n\nnpx vitest\n'@";
    assert.equal(hook(claude(message, dir, 'PowerShell')), null, 'a test command inside a commit message');
    assert.ok(refused(hook(claude('npx vitest', join(dir, 'sub'), 'PowerShell'))), 'the settings are found from a folder below');
    assert.ok(refused(hook(claude('node --test', join(dir, 'sub')))), 'a run that names nothing, from a folder below');
    assert.equal(hook(claude('node --test', repo(t, {}))), null, 'a run that names nothing, in a repo with no settings');
    assert.equal(hook({ ...claude('npx vitest', dir), tool_name: 'Read' }), null);
    assert.equal(hook({ toolCall: { name: 'manage_task', args: { CommandLine: 'npx vitest', Cwd: dir } } }), null);
  });
});

// C6: the settings grimoire and athanor have, as they stood on 2026-12-27; this repo's own are in the next test.
// Their scripts sit between a `git add` or another script and a closing `echo`.
test('each step of an sh -c command that runs a script is held, and the helpers around it are not', t => {
  const grimoire = repo(t, { 'athanor.json': JSON.stringify({ commands: {
    check: { argv: ['sh', '-c', 'git add -A -f && node scripts/check.mjs && (cp -a . /tmp/plugin && rm -r /tmp/plugin/tests && cd /tmp/plugin || exit 1; failed=0; for t in . .claude-plugin/plugin.json skills; do claude plugin validate --strict "$t" || failed=1; done; exit $failed) && find brigade -name \'*.test.ts*\' ! -name warning.test.tsx -delete && claude plugin test && echo \'ok: the manifests and skills validate, and the mod loads. NOT RUN: the rest of the mod tests. After a change to brigade/, run athanor run plugin-test.\''], base: 'origin/main' },
    typecheck: ['sh', '-c', 'node scripts/engine-types.mts && node scripts/typecheck.mts --tsc /opt/grimoire-typecheck/node_modules/@typescript/typescript-linux-x64/lib/tsc --types /opt/grimoire-typecheck/node_modules/@types --deps /opt/grimoire-deps'],
    'plugin-test': ['sh', '-c', 'claude plugin test .'],
    scan: { argv: ['node', 'scripts/skillspector-scan.mts'], args: true },
  } }) });
  const athanor = repo(t, { 'athanor.json': JSON.stringify({ commands: {
    test: ['node', 'test/run.mjs', 'fast'],
    types: ['sh', '-c', 'node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit && node node_modules/typescript/bin/tsc -p test/tsconfig.json'],
    check: ['node', 'scripts/check-source.mjs'],
  } }) });
  beside(docker(t, 'answers'), () => {
    for (const c of ['node scripts/check.mjs', 'git add -A -f && node scripts/check.mjs', 'node scripts/engine-types.mts', 'claude plugin test .', 'node scripts/skillspector-scan.mts skills']) assert.ok(refused(hook(claude(c, grimoire))), c);
    for (const c of ['git add -A -f', 'cp -a . /tmp/plugin', 'rm -r /tmp/plugin/tests', 'cd /tmp/plugin', 'claude plugin validate --strict .', 'claude plugin test', "echo 'ok: the manifests'", 'node scripts/release.mjs']) assert.equal(hook(claude(c, grimoire)), null, c);
    for (const c of ['node test/run.mjs fast', 'node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit', 'node node_modules/typescript/bin/tsc -p test/tsconfig.json', 'node scripts/check-source.mjs']) assert.ok(refused(hook(claude(c, athanor))), c);
    for (const c of ['node bin/athanor.mjs status', 'node test/run.mjs --list']) assert.equal(hook(claude(c, athanor)), null, c);
  });
});

// PACT-508: a package manager's call is read as the script it runs, looked up once in the nearest package.json.
test('a package.json script that starts an athanor command is held however it is called, and any other goes ahead', t => {
  const scripts = {
    test: 'node tools/run.mjs fast', types: 'tsc && CI=1 node tools/run.mjs fast', list: 'node tools/run.mjs --list', again: 'npm test', toString: 1,
  };
  const pkg = (s: any) => JSON.stringify({ scripts: s });
  const dir = repo(t, {
    'athanor.json': SETTINGS, 'package.json': pkg(scripts), 'web/package.json': pkg({ test: 'vite build' }), 'web/src/a.txt': '',
    'bare/package.json': '{}', 'odd/package.json': pkg('node tools/run.mjs fast'), 'big/package.json': pkg(scripts).padEnd(64 * 1024 + 1),
  });
  const held = [
    'npm test', 'npm t', 'npm tst', 'npm run test', 'npm run-script test', 'npm run types', 'npm -s test', 'npm run --silent test', 'npm test -- --list', 'npm test -- -w', 'npm.cmd test',
    'pnpm test', 'pnpm t', 'pnpm run test', 'pnpm types', 'yarn test', 'yarn run test', 'yarn types', 'bun run test', 'CI=1 npm test', 'git status && npm test',
    'npm test # host-fallback: athanor ends 125',
  ];
  const free = [
    'npm run list', 'npm run again', 'npm run none', 'npm run toString', 'npm run valueOf', 'npm run', 'npm', 'npm types', 'npm --prefix web test', 'npm test --prefix=web', 'npm test -w web', 'npm run test --workspaces', 'pnpm -r test',
    'yarn t', 'echo npm test',
  ];
  beside(docker(t, 'answers'), () => {
    for (const c of held) assert.ok(refused(hook(claude(c, dir))), c);
    for (const c of free) assert.equal(hook(claude(c, dir)), null, c);
    assert.ok(refused(hook(claude('npm test', dir, 'PowerShell'))));
    assert.equal(hook(agy('npm test', dir))?.out.decision, 'deny');
    assert.ok(refused(hook(claude('npm test', join(dir, 'sub')))), 'the package.json is found from a folder below');
    for (const near of ['web', 'web/src', 'bare', 'odd', 'big']) assert.equal(hook(claude('npm test', join(dir, near))), null, `${near}: the nearest package.json decides`);
    const broken = repo(t, { 'athanor.json': SETTINGS, 'package.json': '{' });
    assert.equal(hook(claude('npm test', broken)), null, 'a package.json that is not JSON');
    assert.ok(refused(hook(claude('npm test; node tools/run.mjs fast', broken))), 'and it hides no other step');
    mkdirSync(join(dir, 'inner', '.git'), { recursive: true });
    writeFileSync(join(dir, 'inner', 'athanor.json'), SETTINGS);
    assert.equal(hook(claude('npm test', join(dir, 'inner'))), null, 'a repo with no package.json, inside one that has it');
    assert.ok(refused(hook(claude('npm test', repo(t, { 'package.json': JSON.stringify({ athanor: { commands: COMMANDS }, scripts }) })))), 'settings and scripts in one package.json');
  });
});

// C9: this repo has no hook of its own, so its athanor.json is what holds its runs. `changed` is built on a base athanor carries, with arguments on.
test("this repo's own athanor settings hold its test runs", t => {
  beside(docker(t, 'answers'), () => {
    for (const tier of ['fast', 'full', 'changed']) assert.ok(refused(hook(claude(`node gates/tests/run.mjs ${tier}`, REPO))), tier);
  });
  const { changed } = JSON.parse(readFileSync(join(REPO, 'athanor.json'), 'utf8')).commands;
  assert.match(changed.base, /^(?:origin\/|refs\/(?:remotes|tags)\/)\S+$/, 'a remote-tracking branch or a tag');
  assert.deepEqual(changed.argv.slice(-3), ['changed', '--base', changed.base]);
  assert.equal(changed.args, true);
});

// C8: what the hook can't read never holds a call.
test('settings that are missing, broken, linked or too big hold nothing, and the package.json key counts', t => {
  const linked = repo(t, { 'real.json': SETTINGS });
  let link = true;
  try {
    symlinkSync(join(linked, 'real.json'), join(linked, 'athanor.json'));
  } catch {
    link = false; // Windows without the right to make links; the other systems cover it.
  }
  const dangling = repo(t, { 'package.json': JSON.stringify({ athanor: { commands: COMMANDS } }) });
  if (link) symlinkSync(join(dangling, 'gone.json'), join(dangling, 'athanor.json'));
  const outer = repo(t);
  mkdirSync(join(outer, 'inner', '.git'), { recursive: true });
  const silent = {
    none: repo(t, {}),
    'a repo inside one that has settings': join(outer, 'inner'),
    'not JSON': repo(t, { 'athanor.json': '{' }),
    'no commands': repo(t, { 'athanor.json': '{"commands": 1}' }),
    'odd commands': repo(t, { 'athanor.json': '{"commands": {"a": null, "b": [1], "c": {"argv": "npx vitest"}, "d": []}}' }),
    'too big': repo(t, { 'athanor.json': SETTINGS.padEnd(64 * 1024 + 1) }),
    ...(link ? { linked, 'a link to nothing beside a package.json key': dangling } : {}),
  };
  beside(docker(t, 'answers'), () => {
    for (const [why, dir] of Object.entries(silent)) {
      let a = null;
      try {
        a = hook(claude('npx vitest', dir));
      } catch {
        // run.mjs turns a throw into silence, which the next test runs.
      }
      assert.equal(a, null, why);
    }
    assert.ok(refused(hook(claude('npx vitest', repo(t, { 'athanor.json': SETTINGS.padEnd(64 * 1024) })))), 'at the size limit');
    assert.ok(refused(hook(claude('npx vitest', repo(t, { 'package.json': JSON.stringify({ athanor: { commands: COMMANDS } }) })))), 'the package.json key');
  });
});

// C6, C7: what each app reads back.
test('through run.mjs, each app gets a refusal: how to use athanor with Docker answering, and how to get Docker back with it missing, failing or hanging', t => {
  const dir = repo(t);
  const run = (input, env) => {
    const r = spawnSync(process.execPath, [RUN, '--athanor'], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', env, timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout === '' ? null : JSON.parse(r.stdout);
  };
  const up = docker(t, 'answers');
  const said = run(claude('npx vitest', dir), up).hookSpecificOutput;
  assert.deepEqual({ ...said, permissionDecisionReason: '' }, { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: '' });
  for (const part of ['athanor.mjs run <command>', 'exit 124', 'exit 137', 'exit 125', 'NEXT: ', '`"--" node --test <file>`', "the repo's AGENTS.md", 'only one operating system can show', 'goes to CI', 'tell your lead or the owner']) assert.ok(said.permissionDecisionReason.includes(part), part);
  assert.ok(!said.permissionDecisionReason.includes('host-fallback'), 'it offers no way onto the machine');
  assert.deepEqual(run(agy('npx vitest', dir), up), { decision: 'deny', reason: said.permissionDecisionReason });
  for (const input of [claude('git status', dir), agy('git status', dir), claude('npx vitest', repo(t, { 'athanor.json': '{' })), 'not json', 'null', '']) assert.equal(run(input, up), null, JSON.stringify(input));
  const starts = { win32: "Win32_Process -MethodName Create -Arguments @{CommandLine='docker desktop start'}", darwin: 'open -a Docker', linux: 'systemctl --user start docker-desktop' };
  const mine = starts[process.platform as keyof typeof starts];
  for (const does of ['missing', 'fails', 'hangs'] as const) {
    const env = docker(t, does);
    const { permissionDecision, permissionDecisionReason: reason } = run(claude('npx vitest', dir), env).hookSpecificOutput;
    assert.equal(permissionDecision, 'deny', does);
    for (const part of ['NEXT: ', 'tell your lead or the owner', 'Leave whole suites to CI', 'say so in your report', '# host-fallback: <why']) assert.ok(reason.includes(part), `${does}: ${part}`);
    for (const start of Object.values(starts)) assert.equal(reason.includes(start), does !== 'missing' && start === mine, `${does}: ${start}`);
    assert.equal(reason.includes('untick athanor'), does === 'missing', does);
    if (does !== 'hangs') assert.deepEqual(run(agy('npx vitest', dir), env), { decision: 'deny', reason });
  }
});

// PACT-516 C2, C3; PACT-524.
test('with Docker down a reason frees one test file and nothing more; with it up, nothing at all', t => {
  const commands = { ...COMMANDS, only: ['node', '--test', 'tests/only.test.mjs'] };
  const dir = repo(t, { 'athanor.json': JSON.stringify({ commands }), 'tests/b.test.mjs': '', 'tests/only.test.mjs': '', 'package.json': JSON.stringify({ scripts: { test: 'node tools/run.mjs fast' } }) });
  const one = ['node --test tests/a.test.mjs', 'node --import ./x.mjs --test --test-name-pattern "a b" tests/a.test.mjs', 'cd . && node --test tests/a.test.mjs',
    'node --test tests/a.test.mjs 2>&1 | tail -40', 'node --test tests/a.test.mjs > out.txt', 'node --test tests/a.test.mjs 2>/dev/null', 'node --test tests/only.test.mjs',
  ];
  const more = [
    'node tools/run.mjs fast', 'npx vitest', 'npm test', 'node --test tests', 'node --test "tests/*.mjs"', 'node --test tests/a.test.mjs tests/b.test.mjs', 'node --test tests/a.test.mjs tests/none.mjs',
    'node --test tests/a.test.mjs tests/b.test.mjs > out.txt',
    'node --test tests/a.test.mjs && node --test tests/b.test.mjs', 'node --test tests/a.test.mjs; npx vitest', 'node --test', 'node --test tests/a.test.mjs; node --test',
  ];
  const why = ' # host-fallback: runs only on Windows';
  for (const does of ['answers', 'fails', 'missing'] as const) {
    beside(docker(t, does), () => {
      for (const c of [...one, ...more]) assert.ok(refused(hook(claude(c, dir))), `${does}, no reason: ${c}`);
      for (const c of one) assert.equal(refused(hook(claude(c + why, dir))), does === 'answers', `${does}: ${c}`);
      for (const c of more) assert.ok(refused(hook(claude(c + why, dir))), `${does}: ${c}`);
      assert.ok(refused(hook(claude(`${one[0]} # host-fallback:`, dir))), `${does}: a way out with no reason`);
      assert.equal(hook(agy(one[0] + why, dir))?.out.decision, does === 'answers' ? 'deny' : undefined, `${does}: Antigravity`);
      assert.equal(hook(claude('git status', dir)), null);
    });
  }
});

// PACT-516, the lead's second round: one made-up repo for each shape of test command. Whole suites are held with any
// runner; one test file, named to the runner or after the script, is freed by a reason with Docker down.
test('a whole suite and one test file are told apart with any common test runner, and after a package.json script', t => {
  const tree = { 'src/a.test.ts': '', 'src/b.test.ts': '', 'src/data.json': '', 'tests/test_a.py': '', 'e2e/a.spec.ts': '' };
  const shape = (commands: any, scripts: any) => repo(t, { ...tree, 'athanor.json': JSON.stringify({ commands }), 'package.json': JSON.stringify({ scripts }) });
  // Forward slashes, since Bash drops an unquoted backslash.
  const slashed = (path: string) => path.replaceAll('\\', '/');
  const outside = slashed(repo(t, { 'a.test.ts': '' }));
  const shapes: { dir: string, one: string[], more: string[], free: string[] }[] = [{
    // A script that starts the runner.
    dir: shape({ test: ['pnpm', 'test'], lint: ['pnpm', 'lint'] }, { test: 'vitest run', lint: 'oxlint', watch: 'vitest', two: 'vitest run && playwright test', dir: 'vitest run src' }),
    one: [
      'pnpm test src/a.test.ts', 'pnpm test -- src/a.test.ts', 'pnpm test src/a.test.ts 2>&1 | tail -40', 'npx vitest run src/a.test.ts', 'pnpm vitest run src/a.test.ts -t "a name"',
      'pnpm exec vitest run --reporter verbose src/a.test.ts', 'npx vitest run src/a.test.ts:12', 'pnpm run watch src/a.test.ts',
      'npx vitest run --exclude e2e src/a.test.ts', 'npx vitest run --coverage src/a.test.ts', 'npx vitest run src/a.test.ts --unknown value',
    ],
    more: [
      'pnpm test', 'pnpm lint', 'npx vitest run', 'npx vitest', 'pnpm vitest run', 'pnpm exec vitest run', 'yarn vitest run', 'bunx vitest run', 'npm exec -- vitest run', 'pnpm --filter web vitest run',
      './node_modules/.bin/vitest run', 'pnpm watch', 'pnpm test src', 'pnpm test src/a.test.ts src/b.test.ts', 'pnpm test scoring', 'npx vitest run scoring', 'npx vitest run -t "a name"',
      'npx vitest run "src/*.test.ts"', 'npx vitest related src/a.test.ts', 'pnpm run two src/a.test.ts', 'pnpm run dir src/a.test.ts', 'pnpm test src/data.json', 'npx vitest run src/a.test.ts && npx vitest run src/b.test.ts',
      'npx vitest run src/missing.test.ts', 'npx vitest run --exclude src/a.test.ts', 'npx vitest run --config src/a.test.ts', 'npx vitest run --unknown src/a.test.ts', 'pnpm test --exclude src/a.test.ts',
      'bun x vitest run', 'npx vitest run /nowhere-here/',
    ],
    free: ['npx vitest --version', 'npx vitest list', 'pnpm vite build', 'pnpm add vitest', 'pnpm install', 'cd src && npx vitest run', 'grep -r vitest src', 'npx playwright install',
      'npx vitest -v', 'npm exec --package vitest -- tsc', 'cd src && npx vitest run a.test.ts', `npx vitest run ${outside}/a.test.ts`],
  }, {
    // A script that starts a file of the repo, which starts the runner.
    dir: shape({ test: ['npm', 'test'] }, { test: 'node scripts/test.mjs' }),
    one: ['npm test -- src/a.test.ts', 'npm test src/a.test.ts', 'npm test -- --reporter verbose src/a.test.ts'],
    more: ['npm test', 'npm test -- src', 'npm test -- src/a.test.ts src/b.test.ts', 'npm test -- scoring', 'npm test -- --unknown src/a.test.ts', 'npm test -- "src/*.test.ts"', 'npx vitest run'],
    free: ['npm run none', 'npm install', 'npm exec -- tsc'],
  }, {
    // No package.json script: the other runners, straight.
    dir: shape({ py: ['uv', 'run', 'pytest'] }, {}),
    one: [
      'pytest tests/test_a.py', 'python -m pytest -q tests/test_a.py::test_b', 'uv run pytest -k name tests/test_a.py', 'npx jest src/a.test.ts', 'npx mocha -r ts-node/register src/a.test.ts',
      'npx playwright test e2e/a.spec.ts:12 --project chromium', 'bun test src/a.test.ts', 'deno test -A src/a.test.ts',
      'pytest --deselect tests/test_a.py::test_b tests/test_a.py', 'uv run --with pytest-cov pytest tests/test_a.py',
    ],
    more: ['pytest', 'pytest -k name', 'python3 -m pytest tests', 'uv run pytest', 'npx jest', 'npx jest --findRelatedTests src/a.test.ts', 'npx mocha', 'npx playwright test', 'yarn playwright test', 'bun test', 'deno test',
      'pytest --ignore tests/test_a.py', 'pytest --deselect tests/test_a.py::test_b', 'pytest --unknown tests/test_a.py::test_b', 'npx jest --testPathIgnorePatterns none src/a.test.ts', 'python -u -m pytest',
    ],
    free: ['pytest --version', 'pytest --collect-only', 'python -m http.server', 'bun run build', 'deno run a.ts', 'npx playwright show-report', 'uv sync', 'npx jest --listTests',
      'npx jest -v', 'npx jest --init', 'npx mocha -V', 'npx mocha init .', 'pytest -V', 'pytest --markers', 'deno test --no-run', 'uv run --with pytest ruff check'],
  }];
  const why = ' # host-fallback: runs only on Windows';
  beside(docker(t, 'missing'), () => {
    for (const { dir, one, more, free } of shapes) {
      for (const c of [...one, ...more]) assert.ok(refused(hook(claude(c, dir))), `no reason: ${c}`);
      for (const c of free) assert.equal(hook(claude(c, dir)), null, c);
      for (const c of one) assert.equal(hook(claude(c + why, dir)), null, `with a reason: ${c}`);
      for (const c of more) assert.ok(refused(hook(claude(c + why, dir))), `with a reason: ${c}`);
    }
    // A script's file is looked up from its package.json's folder, wherever the call starts.
    assert.equal(hook(claude('npm test -- src/a.test.ts' + why, join(shapes[1].dir, 'src'))), null);
    if (WIN) assert.ok(refused(hook(claude(`npx vitest run ${slashed(shapes[0].dir).replace(/^(\w):/, '/$1')}/src`, shapes[0].dir))), 'a Git Bash path');
    const none = repo(t, { ...tree, 'package.json': JSON.stringify({ scripts: { test: 'vitest run' } }) });
    for (const c of ['npm test', 'npx vitest run', 'pytest', 'node --test']) assert.equal(hook(claude(c, none)), null, `no athanor settings: ${c}`);
  });
});
