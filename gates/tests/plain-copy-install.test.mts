// The plain copy through a whole install (PACT-210): the home gets the same paths and the same code whichever
// ending the repo's scripts have, every installed tool, hook and guard script loads, and a refusal writes nothing. Both repos here hold
// today's installer.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { plainFile } from '../plain-copy.mts';
import { applyBoundInProcess, home, installInProcess, listTree, makeRepo, passed, refused, sharedRepo, sharedRepoFor, total } from './install-harness.mts';

const at = (root: string, rel: string) => join(root, ...rel.split('/'));
const TOOLS = ['poster', 'cleaner', 'clef', 'signet', 'linear-app'];

/** A home holding Claude Code, Codex and Antigravity, with every tool that loads a shared script on. */
function three(t) {
  const h = home(t);
  for (const dir of ['.codex', '.gemini/config', '.pact']) mkdirSync(at(h, dir), { recursive: true });
  writeFileSync(at(h, '.pact/config.json'), `${JSON.stringify({ schema: 1, tools: TOOLS, commands: [], harnesses: { install: ['claude', 'codex', 'antigravity'] } })}\n`);
  return h;
}

/** Today's repo with each shipped script already plain, under its .mjs name. */
const plainRepo = () => sharedRepoFor('plain', (root: string) => {
  const rels = ['pact', 'builder'].flatMap(dir => readdirSync(at(root, dir), { recursive: true }).map(f => `${dir}/${String(f).replaceAll('\\', '/')}`)).filter(rel => /\.m[jt]s$/.test(rel));
  for (const from of rels) {
    const { rel, bytes } = plainFile(from, readFileSync(at(root, from)));
    rmSync(at(root, from));
    writeFileSync(at(root, rel), bytes);
  }
  // The installer runs as committed, so its own loads of those scripts follow them.
  for (const f of readdirSync(at(root, 'gates')).filter(f => /\.m[jt]s$/.test(f))) {
    const p = at(root, `gates/${f}`);
    writeFileSync(p, readFileSync(p, 'utf8').replace(/('\.\.\/pact\/[^']+)\.mts'/g, "$1.mjs'"));
  }
});

const record = (h: string) => JSON.parse(readFileSync(at(h, '.pact/install.json'), 'utf8'));
/** What an install put in the home, by path: the bytes of each script and the record's file list. */
const landed = (h: string) => {
  const files: string[] = record(h).files.map(f => f.path).sort();
  return { files, scripts: Object.fromEntries(files.filter(f => /\.[cm]?[jt]s$/.test(f) && !f.startsWith('.pact/builder/gates/')).map(f => [f, readFileSync(at(h, f), 'utf8')])) };
};

test('the same paths and the same code land in all three harnesses whichever ending the repo has, one follows the other with no drift, and every installed tool, hook and guard script loads', async t => {
  const typed = three(t);
  passed(await applyBoundInProcess(sharedRepo(), typed));
  const old = three(t);
  passed(await applyBoundInProcess(plainRepo(), old));
  const now = landed(typed);
  assert.deepEqual(now, landed(old));
  assert.deepEqual(record(typed).harnesses, record(old).harnesses);
  assert.ok('.pact/tools/args.mjs' in now.scripts && '.pact/tools/program.mjs' in now.scripts, 'the control: both renamed scripts install');
  assert.deepEqual(now.files.filter(f => f.endsWith('.mts')), []);
  assert.deepEqual(listTree(typed).filter(f => f.endsWith('.mts')), []);
  const tools = now.files.filter(f => f.startsWith('.pact/tools/'));
  assert.ok(tools.length > 5, 'the control: the tools are in');
  const wrappers = ['claude', 'codex', 'antigravity'].map(name => `.pact/guard/${name}.mjs`);
  const beside = now.files.filter(f => /^\.pact\/(?:hooks|guard)\/.*\.mjs$/.test(f) && !wrappers.includes(f));
  assert.deepEqual(beside.length, 6, 'the control: the three hooks, and the guard with its two shared scripts, are in');
  // Loaded in a process of its own, from the installed files alone.
  const loads = spawnSync(process.execPath, ['--input-type=module', '-e', "import { pathToFileURL } from 'node:url'; for (const f of process.argv.slice(1)) await import(pathToFileURL(f).href);", ...[...tools, ...beside].map(f => at(typed, f))], { encoding: 'utf8', input: '' });
  assert.equal(loads.status, 0, loads.stderr);
  // A wrapper answers a call it can't read or a guard it can't load, so it is run on a call the guard lets through: no answer.
  const call = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' }, toolCall: { name: 'run_command', args: { CommandLine: 'ls' } } });
  for (const f of wrappers) {
    const r = spawnSync(process.execPath, [at(typed, f)], { encoding: 'utf8', input: call });
    assert.deepEqual([r.status, r.stderr], [0, ''], f);
    assert.doesNotMatch(r.stdout, /deny|failed/, f);
  }
  // One repo's install over the other's.
  for (const [repo, h] of [[plainRepo(), typed], [sharedRepo(), old]]) {
    const dry = await installInProcess(repo, h);
    passed(dry);
    assert.equal(total(dry, 'Drift'), 0, dry.out);
    assert.equal(total(dry, 'Delete'), 0, dry.out);
    passed(await applyBoundInProcess(repo, h));
    const after = await installInProcess(repo, h);
    assert.match(after.stdout, /^Nothing to do\.\r?$/m, after.out);
    assert.deepEqual(landed(h), now);
  }
});

test('a script that names a .mts file in an ordinary string installs', async t => {
  const repo = makeRepo(t, (root: string) => {
    const p = at(root, 'pact/tools/args.mts');
    writeFileSync(p, `${readFileSync(p, 'utf8')}\nexport const NAMES = ['./b.mts', 'cleaner.mts'];\n`);
  });
  const h = three(t);
  passed(await applyBoundInProcess(repo, h));
  assert.match(readFileSync(at(h, '.pact/tools/args.mjs'), 'utf8'), /'\.\/b\.mts', 'cleaner\.mts'/);
});

test('bad case: a script whose types cannot be taken out, a load left ending .mts, or two files with one name refuses, and nothing is written', async t => {
  const plants: [string, string, RegExp][] = [
    ['pact/tools/args.mts', 'enum Planted { A }\n', /^REFUSED: the types in the commit's pact\/tools\/args\.mts could not be taken out\./m],
    ['pact/tools/program.mts', 'export const planted = () => import(`./args.mts`);\n', /^REFUSED: the commit's pact\/tools\/program\.mts loads a \.mts file/m],
    ['pact/tools/args.mjs', 'export {};\n', /^REFUSED: two of the commit's files would install as pact\/tools\/args\.mjs\./m],
  ];
  for (const [rel, text, says] of plants) {
    const repo = makeRepo(t, (root: string) => {
      mkdirSync(dirname(at(root, rel)), { recursive: true });
      writeFileSync(at(root, rel), text, { flag: 'a' });
    });
    const h = three(t);
    const before = listTree(h);
    refused(await installInProcess(repo, h), says);
    refused(await installInProcess(repo, h, { apply: true }), says);
    assert.deepEqual(listTree(h), before, rel);
  }
});
