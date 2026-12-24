// Scratch: 1.3.0's own installer, this tree's over it, the rollback, and this one again, in one throwaway home.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import * as now from './gates/tests/install-harness.mts';
const HERE = import.meta.dirname;
if (!existsSync(join(HERE, 'old130/pact/deps/node_modules'))) symlinkSync(join(HERE, 'pact/deps/node_modules'), join(HERE, 'old130/pact/deps/node_modules'), 'junction');
const old: any = await import(pathToFileURL(['mts', 'mjs'].map(e => join(HERE, `old130/gates/tests/install-harness.${e}`)).find(f => existsSync(f))!).href);
// Each installed adapter answers: a harmless command passes, a direct password-manager call is refused, and the hooks' entry runs.
const answers = h => {
  const run = (rel, args, input) => spawnSync(process.execPath, [join(h, '.pact', rel), ...args], { input: JSON.stringify(input), encoding: 'utf8' });
  const call = command => ({ tool_name: 'Bash', tool_input: { command }, toolCall: { name: 'run_command', args: { CommandLine: command } } });
  for (const name of ['claude', 'codex', 'antigravity']) {
    const ok = run(`guard/${name}.mjs`, [], call('ls'));
    assert.deepEqual([ok.status, ok.stderr], [0, ''], name); assert.doesNotMatch(ok.stdout, /deny|failed/, name);
    const no = run(`guard/${name}.mjs`, [], call('pass-cli item list'));
    assert.match(no.stdout + no.stderr, /rule pass-cli/, `${name}: ${no.stdout}${no.stderr}`);
  }
  const hook = run('hooks/run.mjs', ['--handoff', '400000', '--weekly', '75', '--session', 'off'], { hook_event_name: 'Stop', session_id: 'abc-123', transcript_path: join(h, 'none.jsonl') });
  assert.deepEqual([hook.status, hook.stderr], [0, '']);
};
const ALL = ['poster', 'cleaner', 'clef', 'signet', 'linear-app'];
test('1.3.0, this, back, and this again', t => {
  const h = now.home(t);
  for (const d of ['.codex', '.gemini/config', '.pact']) mkdirSync(join(h, d), { recursive: true });
  const conf = tools => writeFileSync(join(h, '.pact/config.json'), `${JSON.stringify({ schema: 1, tools, commands: ['finis'], harnesses: { install: ['claude', 'codex', 'antigravity'] } })}\n`);
  const repos = { old: old.sharedRepo(), now: now.sharedRepo() };
  assert.ok(existsSync(join(repos.old, 'gates/install-run.mjs')) && existsSync(join(repos.now, 'gates/install-run.mts')), 'the control: two different installers');
  const step = (name, which, tools) => {
    conf(tools); const x = which === 'old' ? old : now; const repo = repos[which];
    const dry = x.install(repo, h); x.passed(dry);
    x.passed(x.applyBound(repo, h, { fresh: true }));
    const after = x.install(repo, h); x.passed(after);
    const files = JSON.parse(readFileSync(join(h, '.pact/install.json'), 'utf8')).files.map(f => f.path).sort();
    const code = Object.fromEntries(files.map(f => [f, existsSync(join(h, f))]));
    const ask = (JSON.parse(readFileSync(join(h, '.claude/settings.json'), 'utf8')).permissions?.ask ?? []).filter(r => /cleaner/.test(r)).length;
    console.log(`${name}: drift ${x.total(dry, 'Drift')}, delete ${x.total(dry, 'Delete')}, then ${/^Nothing to do\./m.test(after.stdout) ? 'nothing to do' : 'MORE TO DO'}; ask rules ${ask}; files ${files.length}`);
    assert.equal(x.total(dry, 'Drift'), 0, dry.out); assert.match(after.stdout, /^Nothing to do\./m, after.out);
    assert.ok(Object.values(code).every(Boolean)); assert.ok(!now.listTree(h).some(f => f.endsWith('.mts')));
    answers(h);
    return files;
  };
  const OFF = ALL.filter(x => x !== 'cleaner');
  const a = step('1.3.0, first install', 'old', ALL);
  const b = step('new over 1.3.0', 'now', ALL);
  console.log('paths only in 1.3.0:', a.filter(f => !b.includes(f)), 'only in new:', b.filter(f => !a.includes(f)));
  step('new, cleaner off', 'now', OFF);
  step('1.3.0 over new', 'old', OFF);
  assert.deepEqual(step('1.3.0, cleaner back on', 'old', ALL), a);
  assert.deepEqual(step('new again over 1.3.0', 'now', ALL), b);
  assert.deepEqual(step('1.3.0 directly over new, cleaner on', 'old', ALL), a);
  assert.deepEqual(step('new again over that', 'now', ALL), b);
});
