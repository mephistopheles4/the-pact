// Temporary (PACT-450, PACT-451 plan S7): the branch's installer and the merge base's land the same files, print the
// same text and make the same writes in the same order. The merge base's files are in gates/tests/before/, one per
// changed file, saved as .txt. The last commit of the pull request removes this file and that folder.
//
// Every test here backs PACT-451 C4: cutting main() into stages changes nothing an install does. The three plants at the end
// show that the comparison can fail.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import { PACT_COMMANDS, PACT_TOOLS } from '../shared.mts';
import { git, installInProcess, passed, renderedHash, sharedRepo, sharedRepoFor } from './install-harness.mts';
import { core } from './install-modules.mts';
import { REPO } from './text.mts';
import { longTmp } from './tree.mts';

const { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } = fs;

// A temp folder of this file's own, so no other test file's work folder is counted in the printed text.
const TMP = mkdtempSync(join(longTmp(), 'pact-same-'));
for (const k of ['TMPDIR', 'TEMP', 'TMP']) process.env[k] = TMP;
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));
const HOME = join(TMP, 'home');
const PROJECT = join(TMP, 'project');

const at = (root: string, rel: string) => join(root, ...rel.split('/'));
const put = (root: string, rel: string, doc: unknown) => {
  mkdirSync(join(at(root, rel), '..'), { recursive: true });
  writeFileSync(at(root, rel), typeof doc === 'string' ? doc : `${JSON.stringify(doc, null, 2)}\n`);
};
const empty = (dir: string) => {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
};

// ------------------------------------------------------------ the two repos

const BEFORE = join(REPO, 'gates', 'tests', 'before');
/** Puts the merge base's version of each changed file back into the repo at `root`. */
function putBack(root: string) {
  const names = readdirSync(BEFORE);
  assert.ok(names.length > 0, 'before/ holds the merge base\'s files');
  for (const name of names) {
    const rel = name.replace(/\.txt$/, '').replaceAll('__', '/');
    // The harness plants its stand-ins into these three; one put back here would need them planted again.
    assert.ok(!['gates/install.mjs', 'gates/deps.mts', 'gates/install-io.mts'].includes(rel), rel);
    assert.ok(existsSync(at(root, rel)), `${rel} is in the repo`);
    writeFileSync(at(root, rel), readFileSync(join(BEFORE, name)));
  }
}
/** Each line the runner says also goes to this file, as it is said: the harness hands the text over only at the end, without CHECKS DONE. */
function tellLines(root: string) {
  const p = join(root, 'gates', 'install-run.mts');
  const s = readFileSync(p, 'utf8');
  const say = '  ctx.write(`${s}\\n`);\n';
  assert.equal(s.split(say).length, 2, 'the runner says its lines in one place');
  writeFileSync(p, s.replace(say, () => `${say}  (globalThis as any).pactSaid?.(s);\n`));
}
const newRepo = () => sharedRepoFor('now', tellLines);
const oldRepo = () => sharedRepoFor('before', root => {
  putBack(root);
  tellLines(root);
});

// ------------------------------------------------------------ what may differ, by name

const CHANGED = new Set(readdirSync(BEFORE).map(name => name.replace(/\.txt$/, '').replaceAll('__', '/')));

const BACKUP = /\d{8}T\d{9}Z-[0-9a-f]{7}(?:-\d\d)?/g;
const sha = (b: string | Uint8Array) => createHash('sha256').update(b).digest('hex');
const words = (s: string, commit: string) => s.replace(BACKUP, 'BACKUP').replaceAll(commit, 'COMMIT').replace(/pact-install-[A-Za-z0-9]{6}/g, 'WORK');
/** A path under home as compared: `/` between its parts, the backup's name and the atomic writer's temporary ending as fixed words. */
const pathWord = (rel: string) => rel.split(sep).join('/').replace(BACKUP, 'BACKUP').replace(/\.\d{1,10}$/, '.TEMP');

/** A file's bytes as compared, with the allowed differences taken out. */
function content(rel: string, bytes: Uint8Array, commit: string): string {
  const name = pathWord(rel).replace(/\.TEMP$/, '').replace(/^\.pact\/backups\/(?:\.staging-)?BACKUP\//, '');
  if (name === 'manifest.json' || name === core.RECORD_REL) {
    const doc = JSON.parse(Buffer.from(bytes).toString('utf8'));
    assert.equal(typeof doc.commit, 'string', name);
    doc.commit = doc.commit === commit ? 'COMMIT' : doc.commit;
    if (name === 'manifest.json') {
      doc.created = 'CREATED';
      // The backed-up record holds the commit and the gate's fingerprints, so its own hash and size may differ.
      for (const e of doc.entries) if (e.was === 'file' && e.path === core.RECORD_REL) Object.assign(e, { sha256: 'may differ', bytes: 'may differ' });
    } else {
      for (const g of doc.gate) if (CHANGED.has(g.path)) g.sha256 = 'fingerprint';
    }
    return JSON.stringify(doc);
  }
  return sha(bytes);
}

/** Everything under `root`: each folder, link and file, a file with its mode and its content as compared. */
function snapshot(root: string, commit: string, skip: (rel: string) => boolean = () => false) {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const name of readdirSync(join(root, rel)).sort()) {
      const r = rel ? join(rel, name) : name;
      const st = lstatSync(join(root, r));
      const shown = pathWord(r);
      if (skip(shown)) continue;
      if (st.isSymbolicLink()) out.push(`link ${shown} -> ${readlinkSync(join(root, r))}`);
      else if (st.isDirectory()) {
        out.push(`folder ${shown}`);
        walk(r);
      } else out.push(`file ${shown} ${(st.mode & 0o777).toString(8)} ${content(r, readFileSync(join(root, r)), commit)}`);
    }
  };
  walk('');
  return out;
}

// ------------------------------------------------------------ the order of the writes

// node:fs's write calls, wrapped before the first install loads its runner. Each logs what it writes under the
// watched folder; a call one of them makes itself is not logged again.
let watch: { root: string, commit: string, log: string[] } | null = null;
let depth = 0;
const open = new Map<number, string>();
/** The path as the log names it, or null when it is not under the watched folder. */
function under(p: unknown): string | null {
  if (watch === null || (typeof p !== 'string' && !(p instanceof URL) && !Buffer.isBuffer(p))) return null;
  const s = String(p);
  return s === watch.root ? '.' : s.startsWith(watch.root + sep) ? s.slice(watch.root.length + 1) : null;
}
const bytesOf = (data: unknown): Uint8Array => (typeof data === 'string' ? Buffer.from(data, 'utf8') : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : Buffer.from(String(data)));
const note = (what: string, rel: string, data?: Uint8Array) => {
  const now = watch!;
  now.log.push(`${what} ${pathWord(rel)}${data === undefined ? '' : ` ${content(rel, data, now.commit)}`}`);
};
function wrap(name: string, before: (args: any[]) => void, after: (args: any[], result: any) => void = () => {}) {
  const real = (fs as any)[name];
  assert.equal(typeof real, 'function', name);
  (fs as any)[name] = (...args: any[]) => {
    if (watch === null || depth > 0) return real(...args);
    before(args);
    depth += 1;
    let result;
    try {
      result = real(...args);
    } finally {
      depth -= 1;
    }
    after(args, result);
    return result;
  };
}
const target = (p: unknown): string | null => (typeof p === 'number' ? open.get(p) ?? null : under(p));
for (const name of ['writeFileSync', 'appendFileSync']) {
  wrap(name, ([p, data]) => {
    const rel = target(p);
    if (rel !== null) note(name === 'writeFileSync' ? 'write' : 'append', rel, bytesOf(data));
  });
}
wrap('writeSync', ([fd, data, offset, length]) => {
  const rel = open.get(fd);
  if (rel === undefined) return;
  const all = bytesOf(data);
  note('write', rel, typeof data === 'string' || typeof offset !== 'number' ? all : all.subarray(offset, offset + (length ?? all.length - offset)));
});
wrap('openSync', () => {}, ([p, flags], fd) => {
  const rel = under(p);
  if (rel === null || flags === undefined || flags === 'r') return;
  note(`open ${flags}`, rel);
  open.set(fd, rel);
});
wrap('closeSync', ([fd]) => open.delete(fd));
for (const [name, word] of [['unlinkSync', 'delete'], ['rmSync', 'delete'], ['rmdirSync', 'delete folder'], ['mkdirSync', 'folder'], ['truncateSync', 'truncate'], ['chmodSync', 'mode']]) {
  wrap(name, ([p]) => {
    const rel = under(p);
    if (rel !== null) note(word, rel);
  });
}
for (const [name, word] of [['renameSync', 'rename'], ['copyFileSync', 'copy'], ['cpSync', 'copy'], ['linkSync', 'link'], ['symlinkSync', 'link']]) {
  wrap(name, ([from, to]) => {
    const rel = under(to);
    const source = under(from);
    if (rel === null && source === null) return;
    const shown = source === null ? words(String(from), watch!.commit) : pathWord(source);
    note(`${word} ${shown} ->`, rel ?? String(to), name === 'copyFileSync' && rel !== null ? readFileSync(from) : undefined);
  });
}
syncBuiltinESMExports();

// ------------------------------------------------------------ one install, and two compared

type Side = { text: string[], codes: number[], writes: string[], disk: string[] };
type Step = (repo: string) => Promise<{ code: number, out: string, stdout: string }[]>;

const commitOf = (repo: string) => git(repo, 'rev-parse', 'HEAD').trim();

/** The dry run and the apply it binds, into the home folder, both passing. */
const applied = (options = {}): Step => async repo => {
  const dry = await installInProcess(repo, HOME, options);
  passed(dry);
  const r = await installInProcess(repo, HOME, { ...options, apply: true, extra: ['--rendered-hash', renderedHash(dry)] });
  passed(r);
  return [dry, r];
};

/** Runs `steps` with the installer of `repo` over a home and a project `seed` fills, and keeps what the plan compares. */
async function side(repo: string, seed: () => void, steps: Step[], root = HOME): Promise<Side> {
  empty(HOME);
  empty(PROJECT);
  seed();
  const commit = commitOf(repo);
  const out: Side = { text: [], codes: [], writes: [], disk: [] };
  watch = { root, commit, log: out.writes };
  (globalThis as any).pactSaid = (l: unknown) => out.writes.push(`said ${words(String(l), commit)}`);
  try {
    for (const step of steps) {
      for (const r of await step(repo)) {
        out.codes.push(r.code);
        out.text.push(...words(r.out, commit).split('\n'));
      }
    }
  } finally {
    watch = null;
    (globalThis as any).pactSaid = undefined;
    open.clear();
  }
  out.disk = snapshot(root, commit);
  return out;
}

/** Two lists of lines, equal, or a failure that names the first line that differs. */
function sameLines(what: string, before: string[], now: string[]) {
  const i = before.findIndex((l, n) => l !== now[n]);
  const n = i === -1 && now.length > before.length ? before.length : i;
  assert.ok(n === -1, `${what} differ at line ${n + 1} of ${before.length} and ${now.length}:\n  before: ${before[n]}\n  now:    ${now[n]}`);
}
function same(before: Side, now: Side) {
  assert.deepEqual(now.codes, before.codes);
  sameLines('the files', before.disk, now.disk);
  sameLines('the printed lines', before.text, now.text);
  assert.ok(before.writes.some(w => !w.startsWith('said ')), 'the writes were logged');
  assert.ok(before.writes.includes('said CHECKS DONE'), 'the lines were logged with them');
  sameLines('the writes', before.writes, now.writes);
}
async function compare(seed: () => void, steps: Step[], repo = newRepo(), check = () => {}, root = HOME) {
  const was = await side(oldRepo(), seed, steps, root);
  check();
  const now = await side(repo, seed, steps, root);
  check();
  same(was, now);
}

// ------------------------------------------------------------ the home the cases start from

const PINS = {
  owner: { login: 'example-owner', id: 1000001 },
  apps: Object.fromEntries(['claude', 'codex', 'antigravity'].map((p, i) => [p, { app_id: 2000001 + i, slug: `example-owner-${p}`, bot_login: `example-owner-${p}[bot]`, bot_id: 3000001 + i }])),
};
const OWN = { type: 'command', command: 'echo mine', timeout: 5 };
const EVERYTHING = {
  schema: 1,
  tools: [...PACT_TOOLS],
  commands: [...PACT_COMMANDS],
  settings: { 'usage-pause': 80, 'usage-pause-session': 90, 'auto-compact-window': 300000, 'agent-identity': true },
  harnesses: { install: ['claude', 'codex', 'antigravity'] },
};
const seedDefault = () => put(HOME, '.claude/settings.json', { permissions: { allow: ['Bash(ls *)'] }, env: { MINE: '1' } });
/** The three apps' folders and gh-app-auth configurations, the owner's own settings and hooks in each, and every switch on. */
function seedEverything() {
  put(HOME, '.pact/github.json', PINS);
  for (const p of core.GH_ENV_PROVIDERS) put(HOME, core.ghAppAuthConfigRel(p), 'version: "1"\n');
  put(HOME, '.claude/settings.json', { permissions: { defaultMode: 'auto', allow: ['Bash(ls *)'] }, env: { MINE: '1' }, hooks: { PreToolUse: [{ matcher: 'Edit', hooks: [OWN] }] } });
  put(HOME, '.codex/config.toml', 'model = "mine"\n');
  put(HOME, '.codex/hooks.json', { hooks: { PreToolUse: [{ matcher: '^Bash$', hooks: [OWN] }] } });
  put(HOME, '.gemini/config/hooks.json', { mine: { PreToolUse: [{ matcher: 'run_command', hooks: [{ command: 'echo mine' }] }] } });
  put(HOME, core.AG_CLI_SETTINGS, { theme: 'mine' });
  put(HOME, core.CONFIG_REL, EVERYTHING);
}
const recorded = (...ids: string[]) => () => assert.deepEqual(JSON.parse(readFileSync(at(HOME, core.RECORD_REL), 'utf8')).harnesses.map((h: { id: string }) => h.id).sort(), ids);
const ALL = recorded('antigravity', 'claude', 'codex');
/** Takes the configuration away, so the next install is the pact's default. */
const noConfig: Step = async () => {
  rmSync(at(HOME, core.CONFIG_REL));
  return [];
};
const projectOptions = { extra: ['--project-folder', PROJECT] };
const projectApplied: Step = async repo => {
  const dry = await installInProcess(repo, HOME, projectOptions);
  passed(dry);
  const m = /^ {2}rendered project rules file: sha256 ([0-9a-f]{64})\r?$/m.exec(dry.stdout);
  assert.ok(m, dry.out);
  const r = await installInProcess(repo, HOME, { apply: true, extra: [...projectOptions.extra, '--rendered-hash', m[1]] });
  passed(r);
  return [dry, r];
};
function seedProject() {
  seedDefault();
  put(PROJECT, '.claude/pact-config.json', { schema: 1, settings: { 'usage-pause': 60 } });
}
const seeded = () => {
  empty(HOME);
  seedEverything();
};

// ------------------------------------------------------------ the cases

test('same install: Default', async () => {
  await compare(seedDefault, [applied()], newRepo(), recorded('claude'));
});

test('same install: Everything', async () => {
  await compare(seedEverything, [applied()], newRepo(), ALL);
});

test('same install: Turned off', async () => {
  await compare(seedEverything, [applied(), noConfig, applied()], newRepo(), ALL);
});

/** Leaves Codex and Antigravity out of the configuration, so the next install takes them out. */
const claudeAlone: Step = async () => {
  put(HOME, core.CONFIG_REL, { ...EVERYTHING, harnesses: { install: ['claude'] } });
  return [];
};
test('same install: Apps taken out', async () => {
  await compare(seedEverything, [applied(), claudeAlone, applied()], newRepo(), recorded('claude'));
});

test('same install: Project', async () => {
  await compare(seedProject, [projectApplied], newRepo(), () => assert.ok(existsSync(join(PROJECT, '.claude', 'rules', 'pact-project.md'))), PROJECT);
});

test('same install: Upgrade, and back', async () => {
  // Compared with a fresh install by the installer that ran last, outside the backups: the text and the writes differ by design.
  const notBackups = (rel: string) => rel === core.BACKUPS_REL || rel === 'identity-runs';
  for (const [first, last] of [[oldRepo(), newRepo()], [newRepo(), oldRepo()]]) {
    seeded();
    await applied()(first);
    await applied()(last);
    ALL();
    const over = snapshot(HOME, commitOf(last), notBackups);
    seeded();
    await applied()(last);
    ALL();
    sameLines('the files', snapshot(HOME, commitOf(last), notBackups), over);
  }
});

// ------------------------------------------------------------ two faults: the earlier stage's refusal comes first

type Fault = { stage: string, seed?: () => void, options?: { apply?: boolean, extra?: string[] }, says: RegExp };
const FAULTS: Fault[] = [
  { stage: 'openRun', seed: () => git(HOME, 'init', '-q'), says: /REFUSED: .*(?:repository|work ?tree)/ },
  { stage: 'readSource', seed: () => put(HOME, core.RECORD_REL, { commit: 'none', gate: [] }), says: /REFUSED: the install record is not a pact manifest/ },
  { stage: 'runChecks', seed: () => put(HOME, core.CONFIG_REL, { ...EVERYTHING, tools: ['no-such-tool'] }), says: /REFUSED: the renderer failed/ },
  { stage: 'planFiles', seed: () => put(HOME, `.claude/commands/pact/${PACT_COMMANDS[0]}.md`, 'mine\n'), says: /REFUSED: \.claude\/commands\/pact\// },
  { stage: 'planIdentity', seed: () => mkdirSync(at(HOME, '.pact/gh-app-claude.gitconfig'), { recursive: true }), says: /REFUSED: the agent gitconfig .* is not a plain file/ },
  { stage: 'planSettings', seed: () => put(HOME, '.claude/settings.json', { env: { GH_CONFIG_DIR: 'mine' } }), says: /REFUSED: the agent-identity switch is on, but settings\.json already sets env/ },
  { stage: 'planCodex', seed: () => put(HOME, '.codex/config.toml', 'model = \n'), says: /REFUSED: .*config\.toml/ },
  { stage: 'planHooks', seed: () => put(HOME, '.codex/hooks.json', 'not json\n'), says: /REFUSED: .*hooks\.json/ },
  { stage: 'bind', options: { apply: true, extra: ['--rendered-hash', '0'.repeat(64)] }, says: /REFUSED: .*(?:hash|dry run)/ },
];
const refusedBy = (faults: Fault[]) => async (repo: string) => {
  const r = await installInProcess(repo, HOME, Object.assign({}, ...faults.map(f => f.options ?? {})));
  assert.equal(r.code, 1, r.out);
  return [r];
};
const seedFaults = (faults: Fault[]) => () => {
  seedEverything();
  for (const f of faults) f.seed?.();
};
/** Both installers refuse with the first fault's words, and leave the home as it was. */
async function sameRefusal(faults: Fault[], repo = newRepo()) {
  const was = await side(oldRepo(), seedFaults(faults), [refusedBy(faults)]);
  const now = await side(repo, seedFaults(faults), [refusedBy(faults)]);
  assert.match(was.text.join('\n'), faults[0].says);
  sameLines('the printed lines', was.text, now.text);
  sameLines('the files', was.disk, now.disk);
  // `open 0` is an open to read, by its number.
  assert.deepEqual([was, now].map(s => s.writes.filter(w => !/^(?:open 0|said) /.test(w))), [[], []]);
}

for (const f of FAULTS) test(`two faults: ${f.stage}'s fault alone is refused with its own words`, () => sameRefusal([f]));
for (const [i, f] of FAULTS.slice(0, -1).entries()) {
  test(`two faults: ${f.stage} refuses before ${FAULTS[i + 1].stage}`, () => sameRefusal([f, FAULTS[i + 1]]));
}

// ------------------------------------------------------------ the comparison is seen to fail

/** A copy of the branch's repo with one text of the runner changed. */
const planted = (key: string, from: string, to: string) => sharedRepoFor(key, root => {
  const p = join(root, 'gates', 'install-run.mts');
  const s = readFileSync(p, 'utf8');
  assert.equal(s.split(from).length, 2, `${key}: the text to change is there once`);
  writeFileSync(p, s.replace(from, () => to));
  tellLines(root);
});

test('same install: one changed byte in settings.json fails', async () => {
  const from = "  if (settingsWill && !settingsEarly) {\n    writeSettings(settingsFile, jsonPart.settingsText(merged));";
  const repo = planted('byte', from, from.replace('jsonPart.settingsText(merged)', "jsonPart.settingsText(merged).replace(/\\n$/, ' ')"));
  await assert.rejects(compare(seedDefault, [applied()], repo), /the files differ at line \d+ .*\n {2}before: file \.claude\/settings\.json /);
});

test('same install: two swapped writes fail', async () => {
  const from = '    disk.files.set(rel, { harness: harnessId, sha256 });\n    writeRecord();\n    say(`installed ${rel}`);';
  const write = '    io.writeReplacing(live(home, rel), bytes);\n';
  const repo = planted('swap', `${write}${from}`, `${from.replace('    say(', `${write}    say(`)}`);
  await assert.rejects(compare(seedDefault, [applied()], repo), /the writes differ at line \d+ /);
});

test('same install: CHECKS DONE after the first write of a project install fails', async () => {
  const from = "  say('CHECKS DONE');\n  writing = 'project';\n  say('Applying.');\n  for (const l of gateLines) say(l);\n  const report = projectWrite(['write', pc.root, home, projectFile, pr.projectHash]);\n";
  const done = "  say('CHECKS DONE');\n";
  await assert.rejects(compare(seedProject, [projectApplied], planted('marker', from, from.replace(done, '') + done), () => {}, PROJECT), /the writes differ at line \d+ /);
});

test('same install: a record that forgets the apps still on disk fails', async () => {
  const repo = planted('kept', 'harnesses: [...now, ...kept]', 'harnesses: [...now]');
  await assert.rejects(compare(seedEverything, [applied(), claudeAlone, applied()], repo), /the writes differ at line \d+ /);
});

test('same install: the seed left out fails', async () => {
  // The install passes for Claude Code alone, so only the check on the recorded apps can fail.
  await assert.rejects(compare(seedDefault, [applied()], newRepo(), ALL), /Expected values/);
});

test('two faults: a refusal that comes later fails', async () => {
  const repo = planted('order', '  if (codexPlan.refusal) throw refusal(codexPlan.refusal.rule, codexPlan.refusal.why);\n', '');
  await assert.rejects(sameRefusal(FAULTS.filter(f => ['planCodex', 'planHooks'].includes(f.stage)), repo), /the printed lines differ at line/);
});
