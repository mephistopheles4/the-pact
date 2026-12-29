// signet (PACT-167, PACT-235): every case runs main() with a world
// of its own: a real temp folder as the account's home and the system temp, a
// fake key store, and a fake spawn that answers as pass-cli does. No case runs
// a real pass-cli or touches a real store; the shim cases run node.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join, parse } from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { BACKENDS, FORBIDDEN_ARGS, HELP, NEXT, NODE_OPTIONS_CARRIER, REASONS, allowEnv, configFile, dataDir, insideHere, keyFile, logFile, main, opConfigDir, opPinFile, opTokenTarget, passCliKeyName, pinFile, readHidden, realIo, refusalLines, sessionDir, tokenTarget } from '../../pact/tools/signet.mts';
import { Refusal, keyFolder, makeStore } from '../../pact/tools/keystore.mts';
import { installedBytes } from './gate-files.mts';
import { fakeSecretService } from './secret-service.mts';
import { REPO } from './text.mts';
import { leaseFs, tempDir, writeTree } from './tree.mts';
import { afterImmediates, alive } from './wait.mts';

const SIGNET = join(REPO, 'pact', 'tools', 'signet.mts');
const TOKEN = 'pst_abcdefghijklmnop::KEYabcdefghijkl';
const REF = 'pass://Work/Database/password';
const REASON = 'PACT-9: migrate the test database';
const NAME = process.platform === 'win32' ? 'pass-cli.exe' : 'pass-cli';
// The command a run starts: an executable file on PATH, as `which` finds one (with its .exe on Windows).
const PROBE = process.platform === 'win32' ? 'probe.exe' : 'probe';

/** What world() hands back: the parts a test swaps or adds to are any. */
type World = {
  root: string; home: string; tmp: string; bin: string; cwd: string; passCli: string;
  io: any; state: Record<string, any>; credStore: any; store: Map<string, string | Buffer>;
  spawns: any[]; runs: any[]; out: string[]; err: string[]; keysDropped: string[];
  /** opWorld's op program. */
  op?: string;
  /** More arguments for setup, set by a case. */
  extra?: string[];
};

/**
 * A world: home, tmp and bin folders under one temp root; pass-cli and a probe
 * command in bin; an in-memory store; spawn and runThrough fakes that record
 * every call. `state` steers the fake pass-cli.
 */
function world(t, { env = {} } = {}): World {
  const root = tempDir(t, 'pact-signet-test-');
  const home = join(root, 'home');
  const tmp = join(root, 'tmp');
  const bin = join(root, 'bin');
  const cwd = join(root, 'work');
  for (const d of [home, tmp, bin, cwd]) mkdirSync(d, { recursive: true });
  const passCli = join(bin, NAME);
  writeFileSync(passCli, 'pass-cli v1', { mode: 0o755 });
  writeFileSync(join(bin, PROBE), 'probe', { mode: 0o755 });
  const store = new Map();
  const state: Record<string, any> = { open: false, loginOk: true, runStatus: 0, listOut: '[]', storeCalls: 0 };
  const spawns = [];
  const runs = [];
  const out = [];
  const err = [];
  const keysDropped = [];
  const credStore = {
    kind: 'fake',
    read: tg => (state.storeCalls++, store.has(tg) ? Buffer.from(store.get(tg)) : null),
    write: (tg, b) => (state.storeCalls++, store.set(tg, Buffer.from(b))),
    delete: tg => (state.storeCalls++, store.delete(tg)),
  };
  const io = {
    platform: process.platform,
    env: { PATH: bin, ...env },
    home,
    tmp,
    cwd,
    execPath: process.execPath,
    script: SIGNET,
    now: () => Date.now(),
    sleep: async () => state.onSleep?.(),
    terminal: () => true,
    readHidden: async () => state.token ?? TOKEN,
    // The lines setup had printed when it loaded the prompt package.
    loadPrompt: () => {
      state.loadedAfter = err.length;
      if (state.noPrompt) throw new Refusal('deps');
    },
    out: s => out.push(s),
    err: s => err.push(s),
    credStore,
    spawn: (file, args, opts) => {
      spawns.push({ file, args, opts });
      const [verb] = args;
      if (verb === '--version') return { status: 0, stdout: 'pass-cli 1.4.2 (abc)' };
      if (verb === 'info') return { status: state.open ? 0 : 1, stdout: 'account details' };
      if (verb === 'login') {
        state.open = state.loginOk && opts.env.PROTON_PASS_PERSONAL_ACCESS_TOKEN === TOKEN;
        return { status: state.open ? 0 : 1, stdout: 'logged in as someone' };
      }
      if (verb === 'logout') return (state.open = false), { status: 0, stdout: '' };
      if (verb === 'vault' || verb === 'item') return state.answer ?? { status: 0, stdout: state.listOut };
      return { status: 2, stdout: '' };
    },
    dropPassCliKey: target => {
      if (state.keyDown) throw new Error('store down');
      keysDropped.push(target);
    },
    runThrough: async (file, args, opts) => {
      runs.push({ file, args, opts });
      return state.runStatus;
    },
    fs,
  };
  return { root, home, tmp, bin, cwd, passCli, io, state, store, spawns, runs, out, err, credStore, keysDropped };
}

/** setup for a provider, as the owner would run it; the record of its calls is then cleared. */
async function setUp(w, provider = 'claude') {
  const status = await main(['setup', '--provider', provider], w.io);
  assert.equal(status, 0, w.err.join(''));
  w.spawns.length = 0;
  w.out.length = 0;
  w.err.length = 0;
}

const runArgs = (extra = []) => ['run', '--provider', 'claude', '--reason', REASON, '--secret', `DB_PASSWORD=${REF}`, ...extra, '--', 'probe', '--flag', 'x'];
/**
 * A refusal's reason line on stderr, after setup's prompt if there was one. It is also the message of
 * asserts on runs that pass, so it checks only a refusal: a `signet:` reason must have its id's NEXT
 * line straight after it, last (PACT-209).
 */
const refusal = w => {
  const last = (w.err.at(-1) ?? '').trim();
  if (!last.startsWith('NEXT: ')) {
    assert.ok(!Object.values(REASONS).some(r => last === `signet: ${r}`), `a refusal with no NEXT line: ${last}`);
    return last;
  }
  const reason = (w.err.at(-2) ?? '').trim();
  const id = Object.keys(REASONS).find(k => reason === `signet: ${REASONS[k]}`);
  assert.equal(last, id === undefined ? last : NEXT[id], w.err.join(''));
  assert.ok(Object.values(NEXT).includes(last), last);
  return reason;
};

// C6, C5, C7: run's exact pass-cli call, the token in one login's environment only, no forbidden word, and the command's status.
test('run calls pass-cli with fixed words, with the token only in the one login call, and returns the command status', async t => {
  const w = world(t);
  await setUp(w);
  w.state.open = false;
  w.state.runStatus = 7;
  const status = await main(runArgs(), w.io);
  assert.equal(status, 7, refusal(w));
  assert.equal(w.runs.length, 1);
  const [r] = w.runs;
  assert.equal(r.file, w.passCli);
  // No env file. The reference is in the run call's environment, and no file or folder is left.
  assert.deepEqual(r.args, ['run', '--', process.execPath, SIGNET, '--child', w.cwd, '--', join(w.bin, PROBE), '--flag', 'x']);
  assert.equal(r.opts.env.DB_PASSWORD, REF);
  assert.deepEqual(readdirSync(w.tmp), [], 'no temp file or folder is left');
  assert.equal(r.opts.timeout, undefined, 'run has no time limit');
  const all = [...w.spawns.map(s => ({ args: s.args, env: s.opts.env })), { args: r.args, env: r.opts.env }];
  for (const s of w.spawns) {
    assert.equal(s.file, w.passCli, 'every spawn runs the path setup saved');
    assert.equal(s.opts.timeout, 60000);
    assert.equal(s.opts.shell, false);
  }
  for (const s of all) {
    assert.ok(!s.args.some(a => a.includes(TOKEN)), 'the token is in no arguments');
    assert.ok(!s.args.some(a => FORBIDDEN_ARGS.includes(a)), s.args.join(' '));
    assert.equal(s.env.PASS_LOG_LEVEL, 'error');
    assert.equal(s.env.PROTON_PASS_KEY_PROVIDER, 'keyring');
    assert.equal(s.env.PROTON_PASS_AGENT_REASON, REASON);
    assert.equal(s.env.PROTON_PASS_SESSION_DIR, sessionDir(w.io, 'claude'));
  }
  const withToken = all.filter(s => Object.values(s.env).includes(TOKEN));
  assert.deepEqual(withToken.map(s => s.args), [['login']]);
  assert.ok(!w.out.join('').includes(TOKEN) && !w.err.join('').includes(TOKEN));
  const log = readFileSync(logFile(w.io), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(log.length, 1);
  assert.deepEqual({ ...log[0], time: 'x' }, { time: 'x', provider: 'claude', manager: 'proton-pass', mode: 'run', reason: REASON, secrets: [{ name: 'DB_PASSWORD', ref: REF }], command: PROBE });
});

// C7, C5: the environments. run's is the caller's less what would redirect or reveal pass-cli; info and login get the allow-list, with the account's home.
test('run strips log, proxy, TLS and PROTON_PASS_ variables in any case; info and login get only the allow-list, with the account home', async t => {
  const planted = { Pass_Log_Level: 'debug', rust_log: 'trace', Https_Proxy: 'http://x', SSL_CERT_FILE: 'c', SSLKEYLOGFILE: 'k', proton_pass_key_provider: 'fs', PROTON_PASS_SESSION_DIR: 'elsewhere', HOME: 'h', USERPROFILE: 'u', LOCALAPPDATA: 'l', OTHER_VAR: 'kept', OP_CONNECT_HOST: 'h', op_run_no_masking: 'true', GODEBUG: 'http2debug=2', gotraceback: 'all', NODE_OPTIONS: '--inspect', [NODE_OPTIONS_CARRIER]: 'planted', db_password: 'caller' };
  const w = world(t, { env: planted });
  await setUp(w);
  w.state.open = false;
  assert.equal(await main(runArgs(), w.io), 0, refusal(w));
  const runEnv = w.runs[0].opts.env;
  // Either manager's own variables, Go's debug ones and NODE_OPTIONS go too, in any case.
  for (const k of ['Pass_Log_Level', 'rust_log', 'Https_Proxy', 'SSL_CERT_FILE', 'SSLKEYLOGFILE', 'proton_pass_key_provider', 'OP_CONNECT_HOST', 'op_run_no_masking', 'GODEBUG', 'gotraceback', 'NODE_OPTIONS', 'db_password']) assert.ok(!(k in runEnv), k);
  assert.equal(runEnv.OTHER_VAR, 'kept');
  // The caller's NODE_OPTIONS rides under the carrier, never the one the caller planted; the secret is the only DB_PASSWORD.
  assert.equal(runEnv[NODE_OPTIONS_CARRIER], '--inspect');
  assert.equal(runEnv.DB_PASSWORD, REF);
  assert.equal(runEnv.PROTON_PASS_SESSION_DIR, sessionDir(w.io, 'claude'), 'the session folder is signet\'s own');
  const allowed = new Set(['PATH', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PASS_LOG_LEVEL', 'PROTON_PASS_KEY_PROVIDER', 'PROTON_PASS_SESSION_DIR', 'PROTON_PASS_AGENT_REASON', 'PROTON_PASS_PERSONAL_ACCESS_TOKEN']);
  for (const s of w.spawns) {
    assert.deepEqual(Object.keys(s.opts.env).filter(k => !allowed.has(k)), [], s.args[0]);
    assert.equal(s.opts.env.HOME, w.home);
    assert.equal(s.opts.env.USERPROFILE, w.home);
    assert.equal(s.opts.env.PROTON_PASS_KEY_PROVIDER, 'keyring');
  }
});

// C6: a pass:// reference anywhere but --secret refuses before any spawn, store call or log line.
test('a pass:// value in the environment, the reason or a command word refuses before any spawn', async t => {
  const cases = [
    [{ SOME_VAR: 'PASS://Work/x/y' }, runArgs(), 'a variable in the environment holds pass://'],
    [{}, ['run', '--provider', 'claude', '--reason', 'see PASS://Work/x/y', '--secret', `A=${REF}`, '--', 'probe'], 'a reason is required'],
    [{}, ['run', '--provider', 'claude', '--reason', REASON, '--secret', `A=${REF}`, '--', 'probe', 'pass://Work/x/y'], 'the command was not found on PATH, is pass-cli, or holds pass://'],
    // Either manager's scheme, whatever the setting.
    [{ OTHER: 'Op://Work/x/y' }, runArgs(), 'a variable in the environment holds pass://'],
    [{}, ['run', '--provider', 'claude', '--reason', 'see op://Work/x/y', '--secret', `A=${REF}`, '--', 'probe'], 'a reason is required'],
    [{}, ['run', '--provider', 'claude', '--reason', REASON, '--secret', `A=${REF}`, '--', 'probe', 'op://Work/x/y'], 'the command was not found on PATH, is pass-cli, or holds pass://'],
  ];
  for (const [env, argv, words] of cases) {
    const w = world(t, { env });
    await setUp(w);
    const calls = w.state.storeCalls;
    assert.equal(await main(argv, w.io), 125);
    assert.ok(refusal(w).startsWith(`signet: ${words}`), refusal(w));
    assert.equal(w.spawns.length + w.runs.length, 0);
    assert.equal(w.state.storeCalls, calls);
    assert.equal(existsSync(logFile(w.io)), false);
  }
  // list checks its reason before the store is read too.
  for (const reason of ['see op://Work/x/y', 'see pass://Work/x/y']) {
    const w = world(t);
    await setUp(w);
    const calls = w.state.storeCalls;
    assert.equal(await main(['list', '--provider', 'claude', '--reason', reason], w.io), 1);
    assert.equal(refusal(w), `signet: ${REASONS.reason}`);
    assert.equal(w.spawns.length + w.runs.length, 0);
    assert.equal(w.state.storeCalls, calls);
  }
});

// C5: the data folder is the account's; a caller's home variables can't move it or plant a pass-cli.
test('home and app-data variables pointing at a planted folder do not move the data folder or the saved pass-cli', async t => {
  const w = world(t);
  const fake = join(w.root, 'planted');
  const plantedBin = join(fake, NAME);
  for (const d of [join(fake, 'AppData', 'Local', 'the-pact-signet-data'), join(fake, '.local', 'share', 'the-pact-signet-data')]) {
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'pass-cli.json'), JSON.stringify({ path: plantedBin, version: '9.9.9' }));
  }
  writeFileSync(plantedBin, 'planted');
  await setUp(w);
  w.io.env = { ...w.io.env, HOME: fake, USERPROFILE: fake, LOCALAPPDATA: join(fake, 'AppData', 'Local'), XDG_DATA_HOME: join(fake, '.local', 'share') };
  assert.equal(await main(runArgs(), w.io), 0, refusal(w));
  assert.ok(pinFile(w.io).startsWith(w.home));
  assert.ok([...w.spawns, ...w.runs].every(s => s.file === w.passCli));
  for (const s of w.spawns) assert.equal(s.opts.env.HOME, w.home);
});

// PACT-415: the program is whatever is at the path setup saved, so an update of it needs no setup.
test('an updated pass-cli logs in, runs and lists with no setup', async t => {
  const w = world(t);
  await setUp(w);
  w.state.open = false;
  writeFileSync(w.passCli, 'pass-cli v2', { mode: 0o755 });
  assert.equal(await main(runArgs(), w.io), 0, refusal(w));
  assert.equal(w.spawns.filter(s => s.args[0] === 'login').length, 1);
  assert.equal(await main(['list', '--provider', 'claude', '--reason', REASON], w.io), 0, refusal(w));
  assert.equal(w.runs.length, 1);
  assert.ok([...w.spawns, ...w.runs].every(s => s.file === w.passCli));
});

// PACT-415: Homebrew, Scoop and winget update by pointing a link at the new version, so setup saves the link, not its target.
test('a pass-cli reached through a link runs after the link moves to a new version and the old one is gone', async t => {
  const w = world(t);
  const [v1, v2, current] = ['v1', 'v2', 'current'].map(d => join(w.root, d));
  for (const d of [v1, v2]) {
    mkdirSync(d);
    writeFileSync(join(d, NAME), d, { mode: 0o755 });
  }
  symlinkSync(v1, current, 'junction');
  assert.equal(await main(['setup', '--provider', 'claude', '--program', join(current, NAME)], w.io), 0, refusal(w));
  rmSync(current, { recursive: true });
  symlinkSync(v2, current, 'junction');
  rmSync(v1, { recursive: true });
  assert.equal(await main(runArgs(), w.io), 0, refusal(w));
  assert.equal(w.runs[0].file, join(current, NAME));
});

// PACT-415: the token, <program>.json and hash record as the version that compared hashes wrote them, with no setup by
// this one. The store names are written out, so a rename that would lose a saved token fails here.
test('a token and path saved by the version that compared hashes work with no setup, for both managers', async t => {
  for (const [make, name, token, target, record, args] of [
    [world, 'pass-cli', TOKEN, 'the-pact/signet/claude/token', 'the-pact/signet/pass-cli', runArgs],
    [opWorld, 'op', OPTOKEN, 'the-pact/signet/claude/1password-token', 'the-pact/signet/op', opRunArgs],
  ] satisfies [(...args: any[]) => any, string, string, string, string, (...args: any[]) => any][]) {
    const w = make(t);
    const path = name === 'op' ? w.op : w.passCli;
    mkdirSync(dataDir(w.io), { recursive: true });
    writeFileSync(join(dataDir(w.io), `${name}.json`), `${JSON.stringify({ path, version: '2.20.0' }, null, 2)}\n`);
    w.store.set(target, Buffer.from(token));
    // The hash is of the program before its update.
    w.store.set(record, Buffer.from(JSON.stringify({ path, sha256: '0'.repeat(64) })));
    assert.equal(await main(args(), w.io), 0, refusal(w));
    assert.equal(w.runs[0].file, path);
  }
});

// PACT-415: PATH is searched at setup only, so a project's own copy never gets the token, the saved program there or gone.
test('a project\'s own pass-cli or op, first on PATH, is never run, and a saved one that is gone refuses pass-cli/moved', async t => {
  for (const [make, file, args, row] of [[world, NAME, runArgs, 'proton-pass'], [opWorld, OPNAME, opRunArgs, '1password']] satisfies [(...args: any[]) => any, string, (...args: any[]) => any, string][]) {
    const w = make(t);
    await setUp(w);
    const saved = join(w.bin, file);
    // The session works in a subfolder; the copy is in its parent's node_modules/.bin, where npm run puts it on PATH.
    const copies = join(w.cwd, 'node_modules', '.bin');
    mkdirSync(copies, { recursive: true });
    writeFileSync(join(copies, file), 'planted', { mode: 0o755 });
    w.io.cwd = join(w.cwd, 'packages');
    mkdirSync(w.io.cwd);
    w.io.env = { ...w.io.env, PATH: [copies, w.bin].join(process.platform === 'win32' ? ';' : ':') };
    assert.equal(await main(args(), w.io), 0, refusal(w));
    assert.ok([...w.spawns, ...w.runs].every(s => s.file === saved), file);
    w.spawns.length = 0;
    w.runs.length = 0;
    rmSync(saved);
    assert.equal(await main(args(), w.io), 125);
    assert.deepEqual(w.err.slice(-2).map(l => l.trim()), refusalLines('pass-cli/moved', BACKENDS[row]));
    assert.equal(w.spawns.length + w.runs.length, 0, file);
    // linear-app reads this word to tell that signet isn't ready.
    w.out.length = 0;
    await main(['status', '--provider', 'claude'], w.io);
    assert.match(w.out.join(''), new RegExp(`^${BACKENDS[row].program}: missing$`, 'm'));
    // The printed step works when the setting names the other manager.
    setManager(w, row === '1password' ? 'proton-pass' : '1password');
    writeFileSync(saved, 'reinstalled', { mode: 0o755 });
    assert.ok(refusalLines('pass-cli/moved', BACKENDS[row])[1].includes(`--manager ${row} --program`), row);
    assert.equal(await main(['setup', '--provider', 'claude', '--manager', row, '--program', saved], w.io), 0, refusal(w));
  }
});

// C4: no saved path, and a --pass-cli that isn't pass-cli.
test('a missing saved path refuses pass-cli/missing, and setup refuses a program not named pass-cli', async t => {
  const w = world(t);
  // The token is kept, so the store names Proton Pass as the manager; then the saved path goes.
  await setUp(w);
  rmSync(pinFile(w.io));
  assert.equal(await main(runArgs(), w.io), 125);
  assert.match(refusal(w), /^signet: pass-cli was not found, or setup has not run/);
  assert.equal(w.spawns.length, 0);
  const other = join(w.bin, 'not-pass');
  writeFileSync(other, 'x');
  w.err.length = 0;
  assert.equal(await main(['setup', '--provider', 'claude', '--pass-cli', other], w.io), 1);
  assert.match(refusal(w), /^signet: that program is not pass-cli/);
  assert.equal(w.spawns.length, 0);
  w.err.length = 0;
  assert.equal(await main(['setup', '--provider', 'claude', '--pass-cli', 'pass-cli'], w.io), 2, 'a relative --pass-cli is a usage fault');

  // A relative or empty PATH entry never supplies the program, and setup shows the one it found before the prompt.
  // The process runs in the folder holding the decoy, where a relative entry would find it.
  const sep = process.platform === 'win32' ? ';' : ':';
  writeFileSync(join(w.cwd, NAME), 'planted');
  w.err.length = 0;
  w.io.env = { ...w.io.env, PATH: ['.', '', w.bin].join(sep) };
  const startedIn = process.cwd();
  process.chdir(w.cwd);
  try {
    assert.equal(await main(['setup', '--provider', 'claude'], w.io), 0, refusal(w));
  } finally {
    process.chdir(startedIn);
  }
  assert.equal(JSON.parse(readFileSync(pinFile(w.io), 'utf8')).path, w.passCli);
  const found = w.err.findIndex(l => l.includes(`pass-cli found at ${w.passCli}, version 1.4.2`));
  assert.ok(found >= 0 && found < w.err.findIndex(l => l.includes('paste the Proton Pass token')), w.err.join(''));

  // An absolute PATH entry inside the working folder (a clone's bin a project tool added) never supplies the program:
  // passed over for one outside it, and named when it is the only one, before any spawn.
  const w2 = world(t);
  const clone = join(w2.cwd, 'node_modules', '.bin');
  mkdirSync(clone, { recursive: true });
  writeFileSync(join(clone, NAME), 'planted', { mode: 0o755 });
  writeFileSync(join(w2.cwd, NAME), 'planted', { mode: 0o755 });
  const upper = process.platform === 'win32' ? w2.cwd.toUpperCase() : w2.cwd;
  w2.io.env = { ...w2.io.env, PATH: [clone, upper].join(sep) };
  assert.equal(await main(['setup', '--provider', 'claude'], w2.io), 1);
  assert.match(refusal(w2), /^signet: the pass-cli found is inside the working folder/);
  assert.equal(w2.spawns.length, 0);
  w2.err.length = 0;
  w2.io.env = { ...w2.io.env, PATH: [clone, upper, w2.bin].join(sep) };
  assert.equal(await main(['setup', '--provider', 'claude'], w2.io), 0, refusal(w2));
  assert.equal(JSON.parse(readFileSync(pinFile(w2.io), 'utf8')).path, w2.passCli);

  // A terminal that opens in the home folder finds a pass-cli installed under it.
  const wh = world(t);
  const local = join(wh.home, '.local', 'bin');
  mkdirSync(local, { recursive: true });
  writeFileSync(join(local, NAME), 'pass-cli v1', { mode: 0o755 });
  Object.assign(wh.io, { cwd: wh.home, env: { ...wh.io.env, PATH: local } });
  assert.equal(await main(['setup', '--provider', 'claude'], wh.io), 0, refusal(wh));
  assert.equal(JSON.parse(readFileSync(pinFile(wh.io), 'utf8')).path, join(local, NAME));

  // A drive's root as the working folder holds nothing; macOS ignores case, Linux doesn't.
  assert.equal(insideHere({ platform: process.platform, cwd: parse(wh.bin).root, home: wh.home, fs }, wh.bin), false);
  const upperBin = join(wh.cwd.toUpperCase(), 'bin');
  assert.equal(insideHere({ platform: 'darwin', cwd: wh.cwd, home: wh.home, fs }, join(wh.cwd, 'bin')), true);
  if (process.platform === 'linux') {
    assert.equal(insideHere({ platform: 'darwin', cwd: wh.cwd, home: wh.home, fs }, upperBin), true);
    assert.equal(insideHere({ platform: 'linux', cwd: wh.cwd, home: wh.home, fs }, upperBin), false);
  }

  if (process.platform !== 'win32') return;
  // On Windows the program is pass-cli.exe only: a spawn of an extensionless path runs another file than the one named.
  const w3 = world(t);
  const bare = join(w3.bin, 'pass-cli');
  writeFileSync(bare, 'x');
  assert.equal(await main(['setup', '--provider', 'claude', '--pass-cli', bare], w3.io), 1);
  assert.match(refusal(w3), /^signet: that program is not pass-cli/);
  assert.equal(w3.spawns.length, 0);
  // A path with no drive is no full path: the file named could be another than the file run.
  assert.equal(await main(['setup', '--provider', 'claude', '--pass-cli', w3.passCli.slice(2)], w3.io), 2);
  // PATHEXT in upper case still saves the path as it is named on disk.
  const w4 = world(t);
  w4.io.env = { ...w4.io.env, PATHEXT: '.EXE;.CMD' };
  assert.equal(await main(['setup', '--provider', 'claude'], w4.io), 0, refusal(w4));
  assert.equal(JSON.parse(readFileSync(pinFile(w4.io), 'utf8')).path, w4.passCli);
  // A PATH entry with no drive is no full path: it supplies no program.
  const w5 = world(t);
  w5.io.env = { ...w5.io.env, PATH: w5.bin.slice(2) };
  assert.equal(await main(['setup', '--provider', 'claude'], w5.io), 1);
  assert.equal(existsSync(pinFile(w5.io)), false);
  assert.equal(w5.spawns.length, 0);
});

// C4, PACT-294 row 18: the token is read through @inquirer/password, in raw mode, and nothing typed is written back.
/** A terminal's input: a stream that says it is a TTY and logs each raw-mode change with whether anything was reading it yet. */
function ttyInput() {
  const s = new PassThrough();
  const log = [];
  Object.assign(s, { isTTY: true, setRawMode: on => (log.push(`raw ${on}, read ${s.listenerCount('data') > 0}`), s) });
  return { s, log };
}
const listeners = s => s.eventNames().map(e => `${String(e)} ${s.listenerCount(e)}`).sort();
// signal-exit hooks these signals and process.emit while a prompt runs, and must give them all back.
const processListeners = () => [...['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT', 'exit'].map(e => process.listenerCount(e)), process.emit];
// The prompt starts on its next immediate after it is called, and drops keys that come sooner; this waits for that start.
const listening = () => afterImmediates();

test('setup reads the token with echo off: raw mode on before the prompt renders or reads a key, nothing typed written back, raw mode off and no listener left after', async t => {
  const { s, log } = ttyInput();
  const before = [listeners(s), processListeners()];
  const written = [];
  // What reaches the real terminal while the prompt runs, passed on, since the test runner writes there too.
  const shown = [];
  for (const out of [process.stdout, process.stderr]) {
    const { write } = out;
    t.mock.method(out, 'write', function (...args) {
      shown.push(String(args[0]));
      return write.apply(out, args);
    });
  }
  const read = readHidden(s, w => written.push(w));
  assert.deepEqual(log, ['raw true, read false'], 'raw mode is on before readHidden returns, so before the first render');
  await listening();
  s.write('pst_ab');
  s.write(`c${String.fromCharCode(127)}d::key\r`);
  assert.equal(await read, 'pst_abd::key');
  assert.equal(log.at(-1), 'raw false, read false');
  assert.deepEqual(written, ['\n'], 'nothing typed is echoed');
  assert.deepEqual(shown.filter(w => /pst_|input is masked/.test(w)), [], 'the package draws nothing on the real terminal');
  assert.deepEqual([listeners(s), processListeners()], before, 'no listener is left on the input or the process');
  const notTty: any = ttyInput().s;
  notTty.setRawMode = () => { throw new Error('not a terminal'); };
  await assert.rejects(readHidden(notTty, () => {}), (e: any) => e.id === 'tty');
});

test('setup refuses the token on Ctrl+D, at the start of a line or after text, on the end of input, on Ctrl+C and on Ctrl+Z, leaving no listener', async () => {
  const cases: [string, (...args: any[]) => any][] = [['Ctrl+D', s => s.write('\u0004')], ['Ctrl+D after text', s => s.write('pst_a\u0004')], ['the end of input', s => s.end()], ['Ctrl+C', s => s.write('\u0003')], ['Ctrl+Z', s => s.write('pst_a\u001a')]];
  for (const [name, feed] of cases) {
    const { s, log } = ttyInput();
    const before = [listeners(s), processListeners()];
    const read = readHidden(s, () => {});
    await listening();
    feed(s);
    await assert.rejects(read, (e: any) => e.id === 'tty', name);
    assert.equal(log.at(-1), 'raw false, read false', name);
    assert.deepEqual([listeners(s), processListeners()], before, name);
  }
  // Control: Ctrl+T, the package's mask toggle, doesn't stop the read.
  const { s } = ttyInput();
  const read = readHidden(s, () => {});
  await listening();
  s.write('ab\u0014cd\r');
  assert.equal(await read, 'abcd');
});

test('setup loads the prompt package before it prints a line, and refuses with the NEXT line that installs it when it will not load', async t => {
  const w = world(t);
  w.state.noPrompt = true;
  assert.equal(await main(['setup', '--provider', 'claude'], w.io), 1);
  assert.equal(w.state.loadedAfter, 0, 'nothing was printed before the load');
  assert.equal(refusal(w), `signet: ${REASONS.deps}`);
  assert.ok(!w.err.some(l => l.includes('paste the')), 'no prompt is printed');
  // A signet with no packages beside it refuses so, for real.
  const tools = join(tempDir(t, 'pact-signet-deps-'), 'tools');
  writeTree(tools, { ...Object.fromEntries(['signet', 'args', 'keystore', 'program'].map(f => [`${f}.mjs`, installedBytes(`pact/tools/${f}.mts`)])), '../deps-load.mjs': installedBytes('pact/deps-load.mts') });
  const copy = await import(pathToFileURL(join(tools, 'signet.mjs')).href);
  assert.throws(() => copy.loadPrompt(), (e: any) => e.id === 'deps');
  // Control: with the package there, setup's own prompt is still the one on stderr, after the load.
  w.state.noPrompt = false;
  w.err.length = 0;
  assert.equal(await main(['setup', '--provider', 'claude'], w.io), 0, w.err.join(''));
  assert.equal(w.state.loadedAfter, 0);
  assert.ok(w.err.some(l => l.includes('paste the Proton Pass token for claude')), w.err.join(''));
});

// NODE_DEBUG in signet's own environment would print the login's token, so every mode but
// help refuses it before any store call or spawn, in any case.
test('a set NODE_DEBUG refuses before any store call or spawn', async t => {
  for (const [key, mode] of [['NODE_DEBUG', ['setup', '--provider', 'claude']], ['node_debug', runArgs()], ['NODE_DEBUG', ['status', '--provider', 'claude']]] satisfies [string, string[]][]) {
    const w = world(t, { env: { [key]: 'child_process' } });
    assert.notEqual(await main(mode, w.io), 0);
    assert.equal(refusal(w), `signet: ${REASONS['node-debug']}`);
    assert.equal(w.state.storeCalls + w.spawns.length + w.runs.length, 0);
  }
});

// C4: setup's refusals and its roll-back.
test('setup refuses cloud before any store call or spawn, refuses with no terminal or a bad token, and rolls back a failed login', async t => {
  const w = world(t, { env: { CLAUDE_CODE_REMOTE: 'true' } });
  assert.equal(await main(['setup', '--provider', 'claude'], w.io), 1);
  assert.match(refusal(w), /^signet: a cloud session keeps no Proton Pass token/);
  assert.equal(w.state.storeCalls + w.spawns.length, 0);
  assert.equal(existsSync(dataDir(w.io)), false);

  const w2 = world(t);
  w2.io.terminal = () => false;
  assert.equal(await main(['setup', '--provider', 'claude'], w2.io), 1);
  assert.match(refusal(w2), /^signet: setup reads the token from a terminal only/);
  assert.equal(w2.spawns.length, 0);

  for (const bad of ['pst_abc', 'abc::def', 'pst_a b::key', 'pst_abc::', 'pst_abc::key::more', '']) {
    const w3 = world(t);
    w3.state.token = bad;
    assert.equal(await main(['setup', '--provider', 'claude'], w3.io), 1);
    assert.match(refusal(w3), /^signet: that is not a Proton Pass access token/, bad);
    assert.equal(w3.store.size, 0);
  }

  const w4 = world(t);
  w4.state.loginOk = false;
  assert.equal(await main(['setup', '--provider', 'claude'], w4.io), 1);
  assert.match(refusal(w4), /^signet: the agent identity can't log in/);
  assert.equal(w4.store.has(tokenTarget('claude')), false);
  assert.equal(existsSync(sessionDir(w4.io, 'claude')), false);
  assert.ok(!w4.err.join('').includes('logged in as'), 'no pass-cli output');

  // A store that fails to take the token rolls back the same way, with no login.
  const w5 = world(t);
  w5.credStore.write = (tg, b) => {
    if (tg === tokenTarget('claude')) throw new Error('store down');
    w5.store.set(tg, Buffer.from(b));
  };
  assert.equal(await main(['setup', '--provider', 'claude'], w5.io), 1);
  assert.match(refusal(w5), /^signet: the agent identity can't log in/);
  assert.equal(existsSync(sessionDir(w5.io, 'claude')), false);
  assert.ok(!w5.spawns.some(s => s.args[0] === 'login'));
  // The saved path, shared by every provider, is put back as it was: here, none.
  assert.equal(existsSync(pinFile(w5.io)), false);
  // With another provider's saved path there first, the failed setup, given another pass-cli, puts it back byte for byte.
  const w6 = world(t);
  await setUp(w6, 'codex');
  const pinText = readFileSync(pinFile(w6.io), 'utf8');
  const other6 = join(w6.root, NAME);
  writeFileSync(other6, 'pass-cli v2', { mode: 0o755 });
  w6.credStore.write = (tg, b) => {
    if (tg === tokenTarget('claude')) throw new Error('store down');
    w6.store.set(tg, Buffer.from(b));
  };
  assert.equal(await main(['setup', '--provider', 'claude', '--program', other6], w6.io), 1);
  assert.equal(readFileSync(pinFile(w6.io), 'utf8'), pinText);
});

// C5: a keyring that doesn't answer fails the login, with no fallback to fs.
test('a login that fails refuses login, and no call sets the key provider to anything but keyring', async t => {
  const w = world(t);
  await setUp(w);
  w.state.open = false;
  w.state.loginOk = false;
  assert.equal(await main(runArgs(), w.io), 125);
  assert.match(refusal(w), /^signet: the agent identity can't log in/);
  assert.equal(w.runs.length, 0);
  assert.ok(w.spawns.every(s => s.opts.env.PROTON_PASS_KEY_PROVIDER === 'keyring'));
  assert.deepEqual(w.spawns.map(s => s.args[0]), ['info', 'info', 'login', 'info'], 'the session is checked again under the lease before the login');
});

/**
 * A Linux world after `setup --store file`, on any host. Its pass-cli keeps state as the real one's source does: `fs`
 * makes a missing key file without a word, nothing opens or logs in over data another key encrypted, and logout
 * deletes `.session`. `state.leased` says of each login whether it ran under the login lease.
 */
async function fileWorld(t) {
  const w = world(t);
  w.io.platform = 'linux';
  w.passCli = join(w.bin, 'pass-cli');
  writeFileSync(w.passCli, 'pass-cli v1', { mode: 0o755 });
  const fake = w.io.spawn;
  let made = 0;
  w.state.leased = [];
  w.io.spawn = (file, args, opts) => {
    const r = fake(file, args, opts);
    const dir = join(opts.env.PROTON_PASS_SESSION_DIR ?? '', '.session');
    if (args[0] === 'logout') rmSync(dir, { recursive: true, force: true });
    if (args[0] === 'login') w.state.leased.push(existsSync(join(dataDir(w.io), 'claude', 'login.lease')));
    if (args[0] !== 'info' && args[0] !== 'login') return r;
    const data = join(dir, 'session.json');
    mkdirSync(dir, { recursive: true });
    let key = 'keyring key';
    if (opts.env.PROTON_PASS_KEY_PROVIDER === 'fs') {
      if (!existsSync(join(dir, 'local.key'))) writeFileSync(join(dir, 'local.key'), `file key ${++made}`);
      key = readFileSync(join(dir, 'local.key'), 'utf8');
    }
    const lockedBy = existsSync(data) ? readFileSync(data, 'utf8') : null;
    if (args[0] === 'info' && w.state.infoDown > 0) return w.state.infoDown--, { status: 1, stdout: '' };
    if (args[0] === 'info') return { status: lockedBy === key ? 0 : 1, stdout: '' };
    if (r.status !== 0 || (lockedBy !== null && lockedBy !== key)) return { status: 1, stdout: '' };
    writeFileSync(data, key);
    return r;
  };
  assert.equal(await main(['setup', '--provider', 'claude', '--store', 'file', '--program', w.passCli], w.io), 0, w.err.join(''));
  // A later signet is a new process, which finds the file store by its key folder.
  delete w.io.credStore;
  w.state.leased.length = 0;
  return w;
}
// The probe by its path: a Windows host's PATH can't be split as Linux's is.
const fileRunArgs = w => ['run', '--provider', 'claude', '--reason', REASON, '--secret', `DB_PASSWORD=${REF}`, '--', join(w.bin, PROBE)];

test('PACT-239: after setup --store file on Linux, every pass-cli call keeps its key in a file', async t => {
  const w = await fileWorld(t);
  assert.equal(await main(fileRunArgs(w), w.io), 0, refusal(w));
  assert.equal(w.runs.length, 1);
  assert.deepEqual([...new Set([...w.spawns, ...w.runs].map(s => s.opts.env.PROTON_PASS_KEY_PROVIDER))], ['fs']);
  assert.equal(logins(w), 1, 'an open session is kept');
});

test('PACT-239: every platform and store but Linux with the file store keeps the key in the keyring, and --store file refuses off Linux', async t => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    for (const kind of ['credential-manager', 'keychain', 'secret-service', 'file']) {
      const want = platform === 'linux' && kind === 'file' ? 'fs' : 'keyring';
      const io = { platform, home: 'home', env: { PROTON_PASS_KEY_PROVIDER: 'fs' }, credStore: { kind } };
      assert.equal((allowEnv(io, 'claude') as Record<string, string>).PROTON_PASS_KEY_PROVIDER, want, `${platform}, ${kind}`);
    }
  }
  for (const platform of ['win32', 'darwin']) {
    const w = world(t);
    w.io.platform = platform;
    assert.equal(await main(['setup', '--provider', 'claude', '--store', 'file'], w.io), 2);
    assert.equal(w.spawns.length, 0);
  }
});

/** The session as an earlier signet left it: its key in the keyring, and no key file. */
const keyringSession = w => {
  rmSync(keyFile(w.io, 'claude'));
  writeFileSync(join(sessionDir(w.io, 'claude'), '.session', 'session.json'), 'keyring key');
  w.spawns.length = 0;
};
const logins = w => w.spawns.filter(s => s.args[0] === 'login').length;

test('PACT-239: with the file store, a session whose key was in the keyring, or whose key file is damaged, is replaced within one run, under the login lease', async t => {
  for (const spoil of [keyringSession, w => writeFileSync(keyFile(w.io, 'claude'), '')]) {
    const w = await fileWorld(t);
    spoil(w);
    assert.equal(await main(fileRunArgs(w), w.io), 0, refusal(w));
    assert.equal(w.runs.length, 1);
    assert.deepEqual(w.state.leased, [true, true], 'the failed login and its retry');
  }
});

test('PACT-239: a session folder is cleared only after a failed login, and only with the file store', async t => {
  // `info` fails twice over a good session, as on a network blip, while another run may be using the folder.
  const w = await fileWorld(t);
  const kept = join(sessionDir(w.io, 'claude'), 'kept');
  writeFileSync(kept, '');
  w.state.infoDown = 2;
  assert.equal(await main(fileRunArgs(w), w.io), 0, refusal(w));
  assert.ok(existsSync(kept));

  const k = world(t);
  await setUp(k);
  const keptToo = join(sessionDir(k.io, 'claude'), 'kept');
  writeFileSync(keptToo, '');
  k.state.open = false;
  k.state.loginOk = false;
  assert.equal(await main(runArgs(), k.io), 125);
  assert.ok(existsSync(keptToo));
});

test('PACT-239: forget removes pass-cli\'s key file and says so, with pass-cli gone too, and names it when it cannot', async t => {
  const said = "signet: pass-cli's key file for claude removed\n";
  const w = await fileWorld(t);
  rmSync(w.passCli);
  const key = keyFile(w.io, 'claude');
  assert.ok(existsSync(key));
  w.io.fs = { ...fs, rmSync: () => { throw new Error('EACCES'); } };
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 1);
  assert.match(w.err.join(''), /forget: session folder, which holds pass-cli's key file, failed/);
  assert.ok(!w.out.includes(said));
  // The retry is a new process too: it still finds the file store.
  w.io.fs = fs;
  delete w.io.credStore;
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, refusal(w));
  assert.ok(!existsSync(key));
  assert.ok(w.out.includes(said));

  // With pass-cli there, its logout has deleted the key file already.
  const l = await fileWorld(t);
  assert.equal(await main(['forget', '--provider', 'claude'], l.io), 0, refusal(l));
  assert.ok(l.spawns.some(s => s.args[0] === 'logout'));
  assert.ok(l.out.includes(said));

  const k = world(t);
  await setUp(k);
  assert.equal(await main(['forget', '--provider', 'claude'], k.io), 0, refusal(k));
  assert.ok(!k.out.join('').includes('key file'));
});

test('PACT-476: with the file store and no Secret Service, a second forget finishes one that failed, with others forgotten in between', async t => {
  const w = await fileWorld(t);
  assert.equal(await main(['setup', '--provider', 'codex', '--store', 'file', '--program', w.passCli], w.io), 0, refusal(w));
  const folder = keyFolder(w.io.home, 'signet');
  // A custom provider on 1Password, and one set up in a Secret Service before the file store, which nobody forgets.
  mkdirSync(opConfigDir(w.io, 'test-1p'), { recursive: true });
  mkdirSync(sessionDir(w.io, 'antigravity'), { recursive: true });
  // Nothing here answers as a Secret Service.
  w.io.keyring = {};
  const passCli = w.io.spawn;
  w.io.spawn = (file, args, opts) => (file === w.passCli ? passCli(file, args, opts) : { status: 2, stdout: '', stderr: '' });
  // Each run is a new process, which finds its store by itself.
  const forget = p => {
    delete w.io.credStore;
    w.err.length = 0;
    return main(['forget', '--provider', p], w.io);
  };
  w.io.fs = { ...fs, rmSync: () => { throw new Error('EACCES'); } };
  assert.equal(await forget('claude'), 1);
  assert.match(w.err.join(''), /forget: session folder, .*failed/);
  assert.equal(await forget('test-1p'), 1);
  assert.match(w.err.join(''), /forget: op-config folder failed/);
  w.io.fs = fs;
  // What a write killed before its rename leaves can hold a token: it goes, though the folder stays.
  const temp = join(folder, `${'a'.repeat(64)}.${'b'.repeat(16)}.tmp`);
  writeFileSync(temp, '');
  assert.equal(await forget('codex'), 0, w.err.join(''));
  assert.ok(!existsSync(temp));
  assert.equal(await forget('claude'), 0, w.err.join(''));
  assert.equal(await forget('test-1p'), 0, w.err.join(''));
  assert.ok(!existsSync(sessionDir(w.io, 'claude')));
  assert.ok(!existsSync(opConfigDir(w.io, 'test-1p')));
  assert.ok(!existsSync(folder), 'a provider with no failed forget does not keep the key folder');
});

/** `fileWorld` beside a Secret Service that holds tokens from before it: codex's for Proton Pass, test-1p's for 1Password. */
async function mixedWorld(t) {
  const w = await fileWorld(t);
  const service = fakeSecretService();
  const passCli = w.io.spawn;
  w.io.keyring = service.keyring;
  w.io.spawn = (file, args, opts) => (file === w.passCli ? passCli(file, args, opts) : service.spawn(file, args, opts));
  const before = makeStore({ ...w.io, home: join(w.io.home, 'before') }, { namespace: 'signet' });
  before.write(tokenTarget('codex'), Buffer.from('codex token'));
  before.write(opTokenTarget('test-1p'), Buffer.from('test-1p token'));
  mkdirSync(sessionDir(w.io, 'codex'), { recursive: true });
  mkdirSync(opConfigDir(w.io, 'test-1p'), { recursive: true });
  // Each run is a new process, which finds its store by itself.
  const run = (...args) => {
    delete w.io.credStore;
    w.out.length = 0;
    w.err.length = 0;
    return main(args, w.io);
  };
  return { w, service, run };
}

test('PACT-477: with the file store in use, forget clears a token in the Secret Service too, and never calls it gone when it is not', async t => {
  const { w, service, run } = await mixedWorld(t);
  assert.equal(await run('forget', '--provider', 'codex'), 0, w.err.join(''));
  assert.deepEqual(service.targets(), [opTokenTarget('test-1p')], w.out.join(''));

  // One of its two names can't be deleted: a failed step, on the retry too, when only that name is left.
  service.fail.add('deleteCredential');
  for (const time of ['first', 'retry']) {
    assert.equal(await run('forget', '--provider', 'test-1p'), 1, `${time}: ${w.out.join('')}`);
    assert.match(w.err.join(''), /forget: token in the Secret Service failed/, time);
  }
  // The other name can't be read: the token is found and deleted all the same.
  service.fail.clear();
  service.fail.add('lookup');
  assert.equal(await run('forget', '--provider', 'test-1p'), 0, w.err.join(''));
  assert.deepEqual(service.targets(), []);

  // A machine with no Secret Service, the file store's usual one: forget goes through, and says what it could not see.
  assert.equal(await run('forget', '--provider', 'claude'), 0, w.err.join(''));
  assert.equal(w.out.join('').split('NOTE: the Secret Service did not answer').length, 2, w.out.join(''));
});

test('PACT-478: forget and setup name a temporary key file they could not delete, never its content', async t => {
  const { w, run } = await mixedWorld(t);
  const folder = keyFolder(w.io.home, 'signet');
  const temps = () => readdirSync(folder).filter(n => n.endsWith('.tmp')).map(n => join(folder, n));
  const stuck = { ...fs, unlinkSync: path => (String(path).endsWith('.tmp') ? assert.fail('EACCES') : fs.unlinkSync(path)) };
  writeFileSync(join(folder, `${'a'.repeat(64)}.${'b'.repeat(16)}.tmp`), 'left content');
  w.io.fs = stuck;
  assert.equal(await run('forget', '--provider', 'codex'), 1, w.out.join(''));
  const [left] = temps();
  assert.ok(w.err.join('').includes(left), w.err.join(''));
  assert.ok(![...w.out, ...w.err].join('').includes('left content'));
  w.io.fs = fs;
  assert.equal(await run('forget', '--provider', 'codex'), 0, w.err.join(''));
  assert.deepEqual(temps(), []);

  // The write of the token itself fails, and its temporary file can't be deleted.
  w.io.fs = { ...stuck, renameSync: (a, b) => (String(a).startsWith(folder) ? assert.fail('EIO') : fs.renameSync(a, b)) };
  assert.equal(await run('setup', '--provider', 'codex', '--store', 'file', '--program', w.passCli), 1);
  const [own] = temps();
  assert.ok(own && w.err.join('').includes(own), w.err.join(''));
  assert.ok(![...w.out, ...w.err].join('').includes(JSON.parse(readFileSync(own, 'utf8')).data));
});

test('PACT-481: with the file store in use, forget finishes beside a keyring that stays locked, and says a token may be there', async t => {
  for (const [how, p] of [['locked', 'claude'], ['hidden', 'claude'], ['hidden', 'codex']]) {
    const { w, service, run } = await mixedWorld(t);
    service.fail.add(how);
    assert.equal(await run('forget', '--provider', p), 0, `${how} ${p}: ${w.err.join('')}`);
    assert.match(w.out.join(''), /NOTE: the keyring is locked, so a token saved there before --store file may still be there: unlock it and run forget again to remove one/);
    assert.deepEqual(service.targets(), [tokenTarget('codex'), opTokenTarget('test-1p')].sort(), 'nothing there was deleted');
  }
});

test('PACT-480: forget, setup, run and status say when the keyring is locked, and forget finishes once it is unlocked', async t => {
  const { w, service, run } = await mixedWorld(t);
  const locked = () => assert.equal(refusal(w), `signet: ${REASONS['store/locked']}`);
  service.dropNew();
  service.fail.add('locked');
  assert.equal(await run('forget', '--provider', 'codex'), 1, w.out.join(''));
  assert.match(w.err.join(''), /forget: token in the Secret Service failed/);
  locked();
  // The same with the Secret Service as the store.
  rmSync(keyFolder(w.io.home, 'signet'), { recursive: true });
  for (const args of [['forget'], ['setup', '--program', w.passCli], ['run', '--reason', 'r', '--secret', `A=${REF}`, '--', 'probe']]) {
    assert.notEqual(await run(args[0], '--provider', 'codex', ...args.slice(1)), 0, args[0]);
    locked();
  }
  // Setup for a provider with no token yet, whose write is what fails, and for one whose other manager's token is there.
  service.fail.add('dbus-send');
  for (const p of ['claude', 'test-1p']) {
    assert.equal(await run('setup', '--provider', p, '--manager', 'proton-pass', '--program', w.passCli), 1, p);
    locked();
  }
  service.fail.delete('dbus-send');
  assert.equal(await run('status', '--provider', 'codex'), 0, w.err.join(''));
  assert.match(w.out.join(''), /token: unknown \(the keyring is locked\)/);
  service.fail.clear();
  assert.equal(await run('forget', '--provider', 'codex'), 0, w.err.join(''));
  assert.deepEqual(service.targets(), [opTokenTarget('test-1p')]);
});

// C6: the reason, the secrets and the command, each checked before any spawn.
test('a bad reason, secret or command refuses before any spawn, and no temp folder is left after a failed command', async t => {
  const w = world(t);
  await setUp(w);
  const run = async (argv, words) => {
    w.err.length = 0;
    assert.equal(await main(argv, w.io), 125, argv.join(' '));
    assert.ok(refusal(w).startsWith(`signet: ${words}`), `${argv.join(' ')}: ${refusal(w)}`);
  };
  const withReason = r => ['run', '--provider', 'claude', ...(r === null ? [] : ['--reason', r]), '--secret', `A=${REF}`, '--', 'probe'];
  for (const r of [null, 'x'.repeat(301), 'line one\nline two', `bidi${String.fromCodePoint(0x202e)}`]) await run(withReason(r), 'a reason is required');
  const withSecret = s => ['run', '--provider', 'claude', '--reason', REASON, ...s.flatMap(v => ['--secret', v]), '--', 'probe'];
  // Names that steer the manager or the shim refuse, one case per family; a part bans only
  // control, format and separator characters, `/` and a leading dash; the other manager's scheme refuses.
  const steering = ['OP_SERVICE_ACCOUNT_TOKEN', 'RUST_LOG', 'GODEBUG', 'PASS_LOG_LEVEL', 'HTTPS_PROXY', 'PATH', 'LC_ALL', 'XDG_CONFIG_HOME', 'HOME', 'APPDATA', NODE_OPTIONS_CARRIER].map(n => [`${n}=pass://V/I/F`]);
  for (const s of [[], ['a=pass://V/I/F'], ['PROTON_PASS_X=pass://V/I/F'], ['NODE_OPTIONS=pass://V/I/F'], ['LD_PRELOAD=pass://V/I/F'], ['DYLD_INSERT_LIBRARIES=pass://V/I/F'], ['OPENSSL_CONF=pass://V/I/F'], ...steering, ['A=pass://V/I/F', 'A=pass://V/I/G'], ['A=pass://V/I'], ['A=pass://V//F'], ['A=pass://V/ /F'], ['A=http://V/I/F'], ['A=op://V/I/F'], ...[String.fromCharCode(7), String.fromCodePoint(0x202e), String.fromCodePoint(0x2028), String.fromCodePoint(0x2029)].map(c => [`A=pass://V/I${c}x/F`]), ['A=pass://V/-I/F'], ['A=pass://V/I/x/F']]) {
    await run(withSecret(s), 'each --secret');
  }
  assert.equal(refusal(w), `signet: ${REASONS.secret}`);
  const withCommand = c => ['run', '--provider', 'claude', '--reason', REASON, '--secret', `A=${REF}`, '--', ...c];
  writeFileSync(join(w.cwd, 'local-only'), 'x');
  await run(withCommand(['local-only']), 'the command was not found');
  await run(withCommand(['pass-cli']), 'the command was not found');
  await run(withCommand([w.passCli]), 'the command was not found');
  // 1Password's op refuses as a command with Proton Pass chosen.
  writeFileSync(join(w.bin, process.platform === 'win32' ? 'op.exe' : 'op'), 'x', { mode: 0o755 });
  await run(withCommand(['op']), 'the command was not found');
  // On Windows a .cmd or .bat needs a shell: refused, with the hint; the PATHEXT name is found before the bare one.
  // A PATH entry that is the working folder, written in full, supplies no command either.
  writeFileSync(join(w.cwd, 'here-only'), 'x');
  const before = { env: w.io.env };
  w.io.env = { ...w.io.env, PATH: [w.cwd, w.bin].join(process.platform === 'win32' ? ';' : ':') };
  await run(withCommand(['here-only']), 'the command was not found');
  Object.assign(w.io, before);
  if (process.platform === 'win32') {
    writeFileSync(join(w.bin, 'tool.cmd'), 'x');
    writeFileSync(join(w.bin, 'tool'), 'x');
    w.io.env = { ...w.io.env, PATHEXT: '.exe;.cmd' };
    await run(withCommand(['tool']), 'that program needs a shell');
    Object.assign(w.io, before);
  }
  assert.equal(w.spawns.length + w.runs.length, 0);

  w.state.open = true;
  w.state.runStatus = 3;
  w.err.length = 0;
  assert.equal(await main(runArgs(), w.io), 3, 'a failed command keeps its status');
  assert.deepEqual(readdirSync(w.tmp), [], 'every temp folder is gone');

  // A run that throws still leaves no temp folder behind.
  w.io.runThrough = async () => {
    throw new Error('spawn failed');
  };
  assert.equal(await main(runArgs(), w.io), 125);
  assert.deepEqual(readdirSync(w.tmp), []);
});

// PACT-293 C3: two logins on one provider don't run at once. A lease 90 s old, past the old 30 s window, is live:
// the second signet waits, never takes it, and once the first is done finds the session open and logs in no more.
// An abandoned lease (past 120 s) is taken. Timers are mocked and attempts counted (GRIM-527).
test('PACT-293 C3: a live login lease is waited on, never taken, and the waiter logs in only if the session is still closed', { timeout: 120_000 }, async t => {
  const w = world(t);
  await setUp(w);
  w.state.open = false;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date() });
  const lease = join(dataDir(w.io), 'claude', 'login.lease');
  mkdirSync(lease);
  const busy = (Date.now() - 90_000) / 1000;
  utimesSync(lease, busy, busy);
  const lf = leaseFs(fs);
  w.io.fs = lf.fs;
  const run = main(runArgs(), w.io);
  await lf.refused(1);
  assert.ok(existsSync(lease), 'the live lease is still there');
  // The other signet logs in and lets go; the next try takes the lease and finds the session open.
  w.state.open = true;
  rmSync(lease, { recursive: true });
  t.mock.timers.tick(250);
  assert.equal(await run, 0, refusal(w));
  assert.equal(lf.counts.eexist, 1);
  assert.equal(lf.counts.mkdir, 2);
  assert.ok(!w.spawns.some(s => s.args[0] === 'login'), 'the waiting signet runs no login');
  assert.equal(existsSync(lease), false, 'the lease is released');

  const w2 = world(t);
  await setUp(w2);
  w2.state.open = false;
  const lease2 = join(dataDir(w2.io), 'claude', 'login.lease');
  mkdirSync(lease2);
  const gone = (Date.now() - 121_000) / 1000;
  utimesSync(lease2, gone, gone);
  w2.io.fs = leaseFs(fs).fs;
  assert.equal(await main(runArgs(), w2.io), 0, refusal(w2));
  assert.deepEqual(w2.spawns.map(s => s.args[0]).slice(0, 4), ['info', 'info', 'login', 'info']);
  assert.equal(existsSync(lease2), false);
});

// PACT-293 C3: the session check and the login under the lease share one 80 s deadline, so the lease can't go stale
// while its signet lives: the login gets only the time the check left, and one that runs out refuses login/slow.
test('PACT-293 C3: the work under the login lease ends within 80 s, and past it refuses login/slow', { timeout: 120_000 }, async t => {
  const w = world(t);
  await setUp(w);
  w.state.open = false;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date() });
  w.io.fs = leaseFs(fs).fs;
  const spawn = w.io.spawn;
  const limits = [];
  let infos = 0;
  w.io.spawn = (file, args, opts) => {
    if (file !== w.passCli) return spawn(file, args, opts);
    limits.push([args[0], opts.timeout]);
    // The check under the lease (the second info) takes 50 s; the login then has 30 s, and runs out.
    if (args[0] === 'info' && ++infos === 2) t.mock.timers.tick(50_000);
    if (args[0] === 'login') return { status: null, stdout: '', stderr: '', error: Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }) };
    return spawn(file, args, opts);
  };
  assert.equal(await main(runArgs(), w.io), 125);
  assert.match(refusal(w), /^signet: the login and its checks ran past their 80 s/);
  assert.deepEqual(limits.slice(0, 3), [['info', 60_000], ['info', 60_000], ['login', 30_000]]);
  assert.equal(existsSync(join(dataDir(w.io), 'claude', 'login.lease')), false, 'the lease is released');
});

// C8: list prints names only, each made plain; output it can't parse is withheld.
test('list prints vault names or item titles only, with control, format and invisible characters as ?, and withholds output of another shape', async t => {
  const w = world(t);
  await setUp(w);
  w.state.open = true;
  const rlo = String.fromCodePoint(0x202e);
  const zw = String.fromCodePoint(0x200b);
  w.state.listOut = JSON.stringify({ vaults: [{ name: `Work${rlo}cod.exe`, vault_id: 'secret-id', share_id: 's' }, { name: `a${zw}b\nc` }, { name: 'c\ufe01d\u3164' }] });
  assert.equal(await main(['list', '--provider', 'claude', '--reason', REASON], w.io), 0, refusal(w));
  assert.deepEqual(w.out.join('').split('\n').filter(Boolean), ['Work?cod.exe', 'a?b?c', 'c?d?']);
  assert.deepEqual(w.spawns.at(-1).args, ['vault', 'list', '--output', 'json']);

  w.out.length = 0;
  w.state.listOut = JSON.stringify([{ id: 'i1', title: 'Database\u115f', content: { password: 'hunter2hunter2' } }]);
  assert.equal(await main(['list', '--provider', 'claude', '--reason', REASON, '--vault', 'Work'], w.io), 0, refusal(w));
  assert.deepEqual(w.out.join('').split('\n').filter(Boolean), ['Database?  i1']);
  assert.deepEqual(w.spawns.at(-1).args, ['item', 'list', '--vault-name', 'Work', '--output', 'json']);
  // C10: each list is a use, with its own log line, and no title in it.
  const log = readFileSync(logFile(w.io), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(log.map(l => [l.mode, l.reason, l.vault]), [['list', REASON, undefined], ['list', REASON, 'Work']]);
  assert.ok(!JSON.stringify(log).includes('Database'));
  // A vault named like a pass-cli word is a value, not a word: it lists.
  w.out.length = 0;
  assert.equal(await main(['list', '--provider', 'claude', '--reason', REASON, '--vault', 'export'], w.io), 0, refusal(w));
  assert.deepEqual(w.spawns.at(-1).args, ['item', 'list', '--vault-name', 'export', '--output', 'json']);

  for (const bad of ['not json', JSON.stringify({ other: [] }), JSON.stringify([{ title: 'no id' }])]) {
    w.out.length = 0;
    w.err.length = 0;
    w.state.listOut = bad;
    assert.equal(await main(['list', '--provider', 'claude', '--reason', REASON, '--vault', 'Work'], w.io), 1);
    assert.match(refusal(w), /^signet: pass-cli's list output was not the expected shape/);
    assert.deepEqual(w.out, []);
  }
  w.err.length = 0;
  assert.equal(await main(['list', '--provider', 'claude', '--reason', REASON, '--vault', '-x'], w.io), 2);
});

// C10: a use log that can't be written stops the use before any spawn.
test('a use log that cannot be written refuses log before any spawn', async t => {
  const w = world(t);
  await setUp(w);
  mkdirSync(logFile(w.io));
  assert.equal(await main(runArgs(), w.io), 125);
  assert.match(refusal(w), /^signet: the use log could not be written/);
  assert.equal(w.spawns.length + w.runs.length, 0);
  // The next step sends the reader to the mode that names the log.
  assert.match(w.err.join(''), /signet's data folder.* status --provider <p> names/);
  await main(['status', '--provider', 'claude'], w.io);
  assert.ok(w.out.join('').includes(`log: ${logFile(w.io)}`));
});

// C8: status and forget print no value, and forget says which step failed.
test('status prints no value; forget logs out, removes the session and the token, and names a failed step', async t => {
  const w = world(t);
  await setUp(w);
  w.state.open = true;
  assert.equal(await main(['status', '--provider', 'claude'], w.io), 0);
  const lines = w.out.join('').split('\n').filter(Boolean);
  assert.deepEqual(lines.map(l => l.split(':')[0]), ['manager', 'token', 'store', 'pass-cli', 'session', 'log']);
  assert.equal(lines[0], 'manager: proton-pass');
  assert.ok(lines.includes('token: present') && lines.includes('session: open'));
  assert.ok(!w.out.join('').includes(TOKEN) && !w.out.join('').includes('account details'));

  w.out.length = 0;
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, refusal(w));
  assert.equal(w.store.has(tokenTarget('claude')), false);
  assert.ok(existsSync(pinFile(w.io)), 'the saved path stays for the other providers');
  assert.equal(existsSync(sessionDir(w.io, 'claude')), false);
  assert.equal(w.spawns.at(-1).args.join(' '), 'logout --force');

  const w2 = world(t);
  await setUp(w2);
  w2.credStore.delete = () => {
    throw new Error('store down');
  };
  assert.equal(await main(['forget', '--provider', 'claude'], w2.io), 1);
  assert.match(w2.err.join(''), /forget: token failed/);
  assert.equal(existsSync(sessionDir(w2.io, 'claude')), false, 'the steps before it ran');
});

// C8, C12 (F-C12-2): with no token, status asks pass-cli nothing, so it never makes a session folder again after forget.
test('status with no token says the session is closed and spawns nothing', async t => {
  const w = world(t);
  await setUp(w);
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, refusal(w));
  w.spawns.length = 0;
  w.out.length = 0;
  assert.equal(await main(['status', '--provider', 'claude'], w.io), 0);
  assert.ok(w.out.join('').includes('token: absent') && w.out.join('').includes('session: closed'));
  assert.deepEqual(w.spawns, []);
});

// C12 (F-C12-1): pass-cli 2.7.1 keeps one keyring entry per session folder, named from the folder's canonical
// path. This name is the one C12 saw for the claude session under C:\Users\mephi.
test('on Windows, pass-cli\'s keyring entry for a session is named from its canonical .session path', () => {
  const io = { platform: 'win32', home: 'C:\\Users\\mephi', fs: { realpathSync: { native: p => p } } };
  if (process.platform === 'win32') {
    assert.equal(passCliKeyName(io, 'claude'), 'cli-local-key:025d601748662e6b7d98db828e9f7f6f06b3438ca2e6be97f276d2646d702110.ProtonPassCLI');
  }
  assert.equal(passCliKeyName({ ...io, platform: 'darwin' }, 'claude'), null, 'unknown off Windows');
  assert.equal(passCliKeyName({ ...io, fs: { realpathSync: { native: () => { throw new Error('ENOENT'); } } } }, 'claude'), null);
});

test('on Windows, forget deletes pass-cli\'s keyring entry for the session after the folder, and names the step when it fails', { skip: process.platform !== 'win32' && 'the entry is named on Windows only' }, async t => {
  const w = world(t);
  await setUp(w);
  const name = passCliKeyName(w.io, 'claude');
  assert.ok(name);
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, refusal(w));
  assert.deepEqual(w.keysDropped, [name]);
  assert.equal(w.store.has(tokenTarget('claude')), false);

  const w2 = world(t);
  await setUp(w2);
  w2.state.keyDown = true;
  assert.equal(await main(['forget', '--provider', 'claude'], w2.io), 1);
  assert.match(w2.err.join(''), /forget: pass-cli key failed/);
  assert.equal(w2.store.has(tokenTarget('claude')), false, 'the token step still ran');
});

// C5, for real: the shim leaves the command no PROTON_PASS_ variable but an empty session folder, and runs it in the folder given.
test('the --child shim starts the command with only empty manager folders, NODE_OPTIONS from its carrier, in the folder given, with no shell', t => {
  const dir = tempDir(t, 'pact-signet-child-');
  const probe = join(dir, 'probe.mjs');
  writeFileSync(probe, "import { readdirSync } from 'node:fs';\nconst names = Object.keys(process.env).filter(k => /^(?:PROTON_PASS_|OP_)/i.test(k)).sort();\nconsole.log(JSON.stringify({ names, empty: readdirSync(process.env.PROTON_PASS_SESSION_DIR).length === 0, same: process.env.OP_CONFIG_DIR === process.env.PROTON_PASS_SESSION_DIR, nodeOptions: process.env.NODE_OPTIONS ?? null, carrier: Object.keys(process.env).some(k => k.toUpperCase() === 'PACT_SIGNET_NODE_OPTIONS'), cwd: process.cwd(), args: process.argv.slice(2) }));\n");
  // Words a shell would change: with no shell, the command gets each one as it was given.
  const words = ['a&b', '$(x)', '"q" %PATH%', 'c|d;e'];
  // A harmless option the command can see: the carrier gives it back as NODE_OPTIONS, and the shim never ran with it.
  const env: NodeJS.ProcessEnv = { ...process.env, PROTON_PASS_PERSONAL_ACCESS_TOKEN: 'dummy-token-value', Proton_Pass_Session_Dir: join(dir, 'session'), PROTON_PASS_AGENT_REASON: 'dummy reason', OP_SERVICE_ACCOUNT_TOKEN: 'dummy-op-token', op_config_dir: join(dir, 'op'), [NODE_OPTIONS_CARRIER]: '--no-warnings' };
  delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, [SIGNET, '--child', dir, '--', process.execPath, probe, ...words], { env, encoding: 'utf8', timeout: 90_000, killSignal: 'SIGKILL' });
  assert.equal(r.status, 0, r.stderr);
  const seen = JSON.parse(r.stdout);
  assert.deepEqual(seen.args, words);
  assert.deepEqual(seen.names, ['OP_CONFIG_DIR', 'PROTON_PASS_SESSION_DIR']);
  assert.equal(seen.empty, true);
  assert.equal(seen.same, true);
  assert.equal(seen.nodeOptions, '--no-warnings');
  assert.equal(seen.carrier, false);
  assert.equal(seen.cwd.toLowerCase(), dir.toLowerCase());
  assert.ok(!`${r.stdout}${r.stderr}`.includes('dummy'));
});

/** The process id a file holds, if the file is there. */
const pidOf = file => (file && existsSync(file) ? Number(readFileSync(file, 'utf8')) : undefined);
/** Ends each process that still runs. */
const end = (...pids) => {
  for (const pid of pids) {
    try {
      if (pid) process.kill(pid, 'SIGKILL');
    } catch {
      // gone already
    }
  }
};

// A time limit, and the shim and the probe killed whatever happens: a lost signal fails the case instead of hanging the
// run with two node processes left behind, as gate-macos once did (PACT-232).
test('the --child shim passes SIGTERM on to the command', { skip: process.platform === 'win32' && 'CI cannot send a console signal to a child on Windows', timeout: 90_000 }, async t => {
  let child;
  let pidFile = '';
  // Set before the folder, whose cleanup takes the pid file with it: hooks run in the order they were set.
  t.after(() => end(child?.pid, pidOf(pidFile)));
  const dir = tempDir(t, 'pact-signet-sig-');
  const probe = join(dir, 'probe.mjs');
  pidFile = join(dir, 'probe.pid');
  writeFileSync(probe, `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nprocess.on('SIGTERM', () => { console.log('got SIGTERM'); process.exit(0); });\nconsole.log('ready');\nsetInterval(() => {}, 1000);\n`);
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  child = spawn(process.execPath, [SIGNET, '--child', dir, '--', process.execPath, probe], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let text = '';
  let sent = false;
  const endedBy = await new Promise(resolve => {
    child.stdout.on('data', d => {
      text += d;
      if (!sent && text.includes('ready')) {
        sent = true;
        child.kill('SIGTERM');
      }
    });
    // 'exit' can come while the last output is still unread, so the end is 'close'. A shim the signal itself
    // ended leaves the command holding the output open, so 'close' would never come: that ends the wait here.
    child.on('exit', (code, signal) => signal && resolve(signal));
    child.on('close', (code, signal) => resolve(signal));
  });
  assert.equal(endedBy, null, 'the signal ended the shim before it passed it on');
  assert.match(text, /got SIGTERM/);
});

// PACT-448: a signal that lands as the program starts. The preload sends it from inside the shim's own call to spawn, so
// nothing depends on time: just before the program exists, or just after.
for (const [when, sig, status] of [['before', 'SIGTERM', 143], ['after', 'SIGINT', 130], ['after', 'SIGHUP', 129]]) {
  test(`a ${sig} that reaches the --child shim just ${when} its program starts leaves no program running`, { skip: process.platform === 'win32' && 'CI cannot send a console signal to a child on Windows', timeout: 90_000 }, async t => {
    let shim;
    let pidFile = '';
    t.after(() => end(shim?.pid, pidOf(pidFile)));
    const dir = tempDir(t, 'pact-signet-start-');
    pidFile = join(dir, 'program.pid');
    const preload = join(dir, 'preload.cjs');
    const send = `process.kill(process.pid, '${sig}');`;
    writeFileSync(preload, `const cp = require('node:child_process');\nconst real = cp.spawn;\ncp.spawn = (...a) => {\n  ${when === 'before' ? send : ''}\n  const c = real(...a);\n  require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));\n  ${when === 'after' ? send : ''}\n  return c;\n};\nrequire('node:module').syncBuiltinESMExports();\n`);
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    shim = spawn(process.execPath, ['--require', preload, SIGNET, '--child', dir, '--', process.execPath, '-e', 'setInterval(() => {}, 1000)'], { env, stdio: 'ignore' });
    const [code, signal] = await new Promise<any[]>(resolve => shim.on('exit', (...how) => resolve(how)));
    assert.deepEqual([code, signal], [status, null], 'signet waits for its program to end, and gives its status');
    const pid = pidOf(pidFile);
    assert.ok(Number.isInteger(pid) && pid > 0, 'the program was started');
    assert.equal(alive(pid), false, 'the program was ended');
  });
}

// A missing program ends in the start's error event, and a name no system call takes makes the start itself throw.
test('a program that cannot be started gives 127, and signet stops listening for signals', async t => {
  const dir = tempDir(t, 'pact-signet-nostart-');
  const before = processListeners();
  for (const program of [join(dir, 'missing'), 'a\0b']) {
    assert.equal(await realIo().runThrough(program, [], { cwd: dir, env: {} }), 127);
    assert.deepEqual(processListeners(), before);
  }
});

// The setting is setup's default; with none, or no file, it is Proton Pass, and a value no row has
// refuses setup alone, before any spawn or store call.
test('the password-manager setting is the default of setup: Proton Pass by default, any other value refused by setup alone', async t => {
  assert.deepEqual(Object.keys(BACKENDS), ['proton-pass', '1password']);
  const members = Object.keys(BACKENDS['proton-pass']).sort();
  assert.deepEqual(Object.keys(BACKENDS['1password']).sort(), members);
  for (const doc of [null, '{not json', { settings: {} }, { settings: { 'password-manager': 'proton-pass' } }]) {
    const w = world(t);
    if (doc !== null) {
      mkdirSync(join(w.home, '.pact'), { recursive: true });
      writeFileSync(configFile(w.io), typeof doc === 'string' ? doc : JSON.stringify(doc));
    }
    await setUp(w);
    assert.equal(await main(['status', '--provider', 'claude'], w.io), 0, refusal(w));
    assert.equal(w.out.join('').split('\n')[0], 'manager: proton-pass');
  }
  for (const value of ['bitwarden', '1Password', 'Proton-Pass', 7]) {
    const w = world(t);
    await setUp(w);
    mkdirSync(join(w.home, '.pact'), { recursive: true });
    writeFileSync(configFile(w.io), JSON.stringify({ settings: { 'password-manager': value } }));
    const calls = w.state.storeCalls;
    assert.equal(await main(['setup', '--provider', 'codex'], w.io), 1);
    assert.equal(refusal(w), `signet: ${REASONS.manager}`);
    assert.equal(w.state.storeCalls, calls);
    assert.equal(w.spawns.length + w.runs.length, 0);
    // Forget runs whatever the setting, so a bad value never keeps the token.
    w.err.length = 0;
    assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, refusal(w));
    assert.equal(w.store.has(tokenTarget('claude')), false);
  }
});

// A Proton part may hold quotes, $, backtick, backslash, = and #, and they reach pass-cli as given.
test('a Proton Pass reference part may hold quotes, $, backtick, backslash, = and #', async t => {
  const w = world(t);
  await setUp(w);
  w.state.open = true;
  const ref = `pass://Work/a"b'c$HOME\`d${String.fromCharCode(92)}e=f#g/pass word`;
  assert.equal(await main(['run', '--provider', 'claude', '--reason', REASON, '--secret', `DB_PASSWORD=${ref}`, '--', 'probe'], w.io), 0, refusal(w));
  assert.equal(w.runs[0].opts.env.DB_PASSWORD, ref);
});

// --program is setup's option, --pass-cli its old name; both at once is a usage fault.
test('setup takes --program, keeps --pass-cli as its synonym, and refuses both at once', async t => {
  // A copy outside PATH, so the saved path is the given one only if the option was read.
  for (const flag of ['--program', '--pass-cli']) {
    const w = world(t);
    const own = join(w.home, 'tools', parse(w.passCli).base);
    mkdirSync(join(w.home, 'tools'), { recursive: true });
    writeFileSync(own, readFileSync(w.passCli));
    assert.equal(await main(['setup', '--provider', 'claude', flag, own], w.io), 0, refusal(w));
    assert.equal(JSON.parse(readFileSync(pinFile(w.io), 'utf8')).path, own);
  }
  const w = world(t);
  assert.equal(await main(['setup', '--provider', 'claude', '--program', w.passCli, '--pass-cli', w.passCli], w.io), 2);
  assert.equal(w.spawns.length, 0);
});

// ---------------------------------------------------------------- 1Password (PACT-236)

const OPTOKEN = 'ops_abcdefghijklmnopqrstuvwxyz012345';
const OPNAME = process.platform === 'win32' ? 'op.exe' : 'op';
const OPREF = 'op://Agents/Database/password';

/** A world whose setting is 1Password, with an op in bin beside pass-cli; the fake op answers as signet's calls expect. */
function opWorld(t, { env = {} } = {}) {
  const w = world(t, { env });
  w.op = join(w.bin, OPNAME);
  writeFileSync(w.op, 'op v1', { mode: 0o755 });
  setManager(w, '1password');
  Object.assign(w.state, { opVersion: '2.30.0', whoamiOk: true, token: OPTOKEN });
  const proton = w.io.spawn;
  w.io.spawn = (file, args, opts) => {
    if (parse(file).name.toLowerCase() !== 'op') return proton(file, args, opts);
    w.spawns.push({ file, args, opts });
    const [verb] = args;
    if (verb === '--version') return { status: 0, stdout: `${w.state.opVersion}\n` };
    if (verb === 'whoami') return { status: w.state.whoamiOk && opts.env.OP_SERVICE_ACCOUNT_TOKEN === OPTOKEN ? 0 : 1, stdout: 'URL: https://x\nIntegration ID: y' };
    if (verb === 'vault' || verb === 'item') return w.state.answer ?? { status: 0, stdout: w.state.listOut };
    return { status: 2, stdout: '' };
  };
  return w;
}

const setManager = (w, value) => {
  mkdirSync(join(w.home, '.pact'), { recursive: true });
  writeFileSync(configFile(w.io), JSON.stringify({ settings: { 'password-manager': value } }));
};
const opRunArgs = (ref = OPREF) => ['run', '--provider', 'claude', '--reason', REASON, '--secret', `DB_PASSWORD=${ref}`, '--', 'probe', '--flag', 'x'];
/** No spawn's or run's arguments hold the token: it goes in an environment only. */
const noTokenOnALine = w => assert.ok(![...w.spawns, ...w.runs].some(c => c.args.some(a => String(a).includes(OPTOKEN))));

// C5, C4, C6: run's op calls, their environment, and the token in an environment only.
test('with 1Password, run checks whoami, then calls op run with the token, its config folder and no cache, and no caller OP_ variable', async t => {
  const env = { OP_CONNECT_HOST: 'https://evil', op_run_no_masking: '1', GODEBUG: 'http2debug=2', NODE_OPTIONS: '--max-old-space-size=99' };
  const w = opWorld(t, { env });
  await setUp(w);
  assert.equal(await main(opRunArgs(), w.io), 0, refusal(w));
  assert.deepEqual(w.spawns.map(c => c.args), [['whoami']]);
  assert.equal(w.spawns[0].opts.env.OP_SERVICE_ACCOUNT_TOKEN, OPTOKEN);
  assert.equal(w.runs.length, 1);
  const { file, args, opts } = w.runs[0];
  assert.equal(file, w.op);
  assert.deepEqual(args, ['run', '--', process.execPath, SIGNET, '--child', w.cwd, '--', join(w.bin, PROBE), '--flag', 'x']);
  assert.ok(!args.includes('--env-file'));
  const e = opts.env;
  assert.equal(e.OP_SERVICE_ACCOUNT_TOKEN, OPTOKEN);
  assert.equal(e.OP_CONFIG_DIR, join(dataDir(w.io), 'claude', 'op-config'));
  assert.equal(e.OP_CACHE, 'false');
  assert.equal(e.DB_PASSWORD, OPREF);
  assert.deepEqual(Object.keys(e).filter(k => /^OP_/i.test(k)).sort(), ['OP_CACHE', 'OP_CONFIG_DIR', 'OP_SERVICE_ACCOUNT_TOKEN']);
  assert.equal(Object.keys(e).some(k => /^(GODEBUG|NODE_OPTIONS)$/i.test(k)), false);
  assert.equal(e[NODE_OPTIONS_CARRIER], env.NODE_OPTIONS);
  noTokenOnALine(w);
  assert.equal(JSON.parse(readFileSync(logFile(w.io), 'utf8').trim().split('\n').at(-1)).manager, '1password');
});

// C3: 1Password parts take 1Password's set, with a section, and nothing else; the other scheme refuses.
test('a 1Password reference takes three or four parts from its set, and refuses $, ?, =, a quote and the Proton scheme', async t => {
  for (const ref of [OPREF, 'op://Agents/Database/Login details/pass word', 'op://abcdefghijklmnopqrstuvwxyz/Item_1/field-2.x']) {
    const w = opWorld(t);
    await setUp(w);
    assert.equal(await main(opRunArgs(ref), w.io), 0, `${ref}: ${refusal(w)}`);
  }
  const op = BACKENDS['1password'];
  for (const ref of ['op://Agents/Data#1/password', 'op://Agents/Caf\u00e9/password', 'op://Agents/a\\b/password', 'op://Agents/Data$HOME/password', 'op://Agents/Database/password?attribute=otp', 'op://Agents/a=b/password', 'op://Agents/"x"/password', 'op://Agents/-x/password', 'op://Agents/ /password', 'op://Agents/password', 'op://a/b/c/d/e', REF]) {
    const w = opWorld(t);
    await setUp(w);
    assert.equal(await main(opRunArgs(ref), w.io), 125, ref);
    assert.deepEqual(w.err.slice(-2).map(l => l.trim()), refusalLines('secret', op), ref);
    assert.match(w.err.at(-1), /by its ID/);
    assert.equal(w.spawns.length + w.runs.length, 0, ref);
  }
});

// C5, C7: list and status with 1Password.
test('with 1Password, list calls op vault list and item list with the token, and status asks whoami', async t => {
  const w = opWorld(t);
  await setUp(w);
  w.state.listOut = JSON.stringify([{ id: 'v1', name: 'Agents\u3164' }]);
  assert.equal(await main(['list', '--provider', 'claude', '--reason', REASON], w.io), 0, refusal(w));
  w.state.listOut = JSON.stringify([{ id: 'abc123', title: 'Data\u0007b\ufe01ase', vault: { id: 'v1' } }]);
  assert.equal(await main(['list', '--provider', 'claude', '--reason', REASON, '--vault', 'read'], w.io), 0, refusal(w));
  assert.deepEqual(w.spawns.map(c => c.args), [['whoami'], ['vault', 'list', '--format', 'json'], ['whoami'], ['item', 'list', '--vault', 'read', '--format', 'json']]);
  for (const c of w.spawns) assert.equal(c.opts.env.OP_SERVICE_ACCOUNT_TOKEN, OPTOKEN);
  assert.deepEqual(w.out.join('').trim().split('\n'), ['Agents?', 'Data?b?ase  abc123']);
  w.out.length = 0;
  w.state.listOut = JSON.stringify({ items: [] });
  assert.equal(await main(['list', '--provider', 'claude', '--reason', REASON], w.io), 1);
  assert.deepEqual(w.err.slice(-2).map(l => l.trim()), refusalLines('list/shape', BACKENDS['1password']));
  w.out.length = 0;
  w.err.length = 0;
  assert.equal(await main(['status', '--provider', 'claude'], w.io), 0, refusal(w));
  assert.deepEqual(w.out.join('').trim().split('\n').slice(0, 5), ['manager: 1password', 'token: present', 'store: fake', `op: ${w.op} (2.30.0 at setup)`, 'session: open']);
  noTokenOnALine(w);
  // PACT-322, D18: the Enterprise-persistence NOTE comes only on Windows's Credential Manager.
  for (const [platform, kind, shown] of [['win32', 'credential-manager', true], ['win32', 'file', false], ['linux', 'secret-service', false], ['darwin', 'keychain', false]] satisfies [string, string, boolean][]) {
    const was = [w.io.platform, w.credStore.kind];
    [w.io.platform, w.credStore.kind] = [platform, kind];
    w.out.length = 0;
    assert.equal(await main(['status', '--provider', 'claude'], w.io), 0, refusal(w));
    assert.equal(w.out.join('').includes('NOTE: on Windows the key store keeps its items with Enterprise persistence'), shown, `${platform} ${kind}`);
    [w.io.platform, w.credStore.kind] = was;
  }
  // op's forbidden words, written out, so a word dropped from the code's list is caught.
  assert.deepEqual([...BACKENDS['1password'].forbidden].sort(), ['read', 'inject', 'get', 'create', 'edit', 'delete', 'share', 'move', 'document', 'service-account', 'connect', 'signin', 'account', 'user', 'group', 'plugin', '--reveal', '--no-masking', '--debug', '--session', '--account', '--config'].sort());
  for (const word of BACKENDS['1password'].forbidden) {
    assert.throws(() => BACKENDS['1password'].checkArgs(['item', word, 'x']), word);
    // After the first `--`, a word is the command's, and after --vault it is a vault's name.
    BACKENDS['1password'].checkArgs(['run', '--', 'probe', word]);
    BACKENDS['1password'].checkArgs(['item', 'list', '--vault', word]);
  }
  callsRefuse(opWorld(t), '1password');
});

// PACT-415: as for pass-cli, an updated op needs no setup.
test('an updated op runs, lists and answers status with no setup', async t => {
  const w = opWorld(t);
  await setUp(w);
  writeFileSync(w.op, 'op v2', { mode: 0o755 });
  for (const argv of [opRunArgs(), ['list', '--provider', 'claude', '--reason', REASON], ['status', '--provider', 'claude']]) assert.equal(await main(argv, w.io), 0, `${argv[0]}: ${refusal(w)}`);
  assert.ok(w.out.join('').includes('session: open'));
  assert.ok([...w.spawns, ...w.runs].every(s => s.file === w.op));
});

// C7: setup's failures leave no token, no config folder and op.json as it was.
test('with 1Password, setup refuses a bad token, a wrong program, an old op and a failed whoami, leaving nothing behind', async t => {
  const op = BACKENDS['1password'];
  const cases: [string, (...args: any[]) => any][] = [
    ['token/shape', w => (w.state.token = 'ops_short')],
    ['token/shape', w => (w.state.token = TOKEN)],
    ['pass-cli/name', w => (w.extra = ['--program', w.passCli])],
    ['program/old', w => (w.state.opVersion = '2.17.9')],
    ['pass-cli/missing', w => (w.state.opVersion = 'op version 2.30.0')],
    ['login', w => Object.assign(w.state, { whoamiOk: false, opVersion: '2.31.0' })],
  ];
  for (const [id, arrange] of cases) {
    const w = opWorld(t);
    // Another provider's setup saved the path this one must leave as it was.
    await setUp(w, 'codex');
    const before = readFileSync(opPinFile(w.io), 'utf8');
    arrange(w);
    assert.equal(await main(['setup', '--provider', 'claude', ...(w.extra ?? [])], w.io), 1, id);
    assert.deepEqual(w.err.slice(-2).map(l => l.trim()), refusalLines(id, op), id);
    assert.equal(w.store.has(opTokenTarget('claude')), false, id);
    assert.equal(existsSync(opConfigDir(w.io, 'claude')), false, id);
    assert.equal(readFileSync(opPinFile(w.io), 'utf8'), before, id);
  }
  // 2.18.0 itself is new enough.
  const edge = opWorld(t);
  edge.state.opVersion = '2.18.0';
  assert.equal(await main(['setup', '--provider', 'claude'], edge.io), 0, refusal(edge));
  // --pass-cli is Proton's: with 1Password it is a usage slip, before any spawn.
  const w = opWorld(t);
  assert.equal(await main(['setup', '--provider', 'claude', '--pass-cli', w.op], w.io), 2);
  assert.equal(w.spawns.length, 0);
});

// one provider holds one manager's token at most.
test('setup refuses manager/other while the provider holds the other manager\'s token', async t => {
  const w = opWorld(t);
  await setUp(w);
  setManager(w, 'proton-pass');
  w.state.token = TOKEN;
  assert.equal(await main(['setup', '--provider', 'claude'], w.io), 1);
  assert.equal(refusal(w), `signet: ${REASONS['manager/other']}`);
  assert.equal(w.spawns.length, 0);
  assert.equal(w.store.has(tokenTarget('claude')), false);
  // The other way round, and forget clears the way.
  w.err.length = 0;
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, refusal(w));
  // A store that doesn't answer refuses store, whose next step is the store's, not forget's.
  const read = w.credStore.read;
  w.credStore.read = tg => {
    if (tg === tokenTarget('claude')) throw new Error('store down');
    return read(tg);
  };
  setManager(w, '1password');
  w.state.token = OPTOKEN;
  w.err.length = 0;
  assert.equal(await main(['setup', '--provider', 'claude'], w.io), 1);
  assert.equal(refusal(w), `signet: ${REASONS.store}`);
  w.credStore.read = read;
  w.err.length = 0;
  // A Proton session folder can outlive its token: it counts as Proton's state too.
  mkdirSync(sessionDir(w.io, 'claude'), { recursive: true });
  setManager(w, '1password');
  w.state.token = OPTOKEN;
  assert.equal(await main(['setup', '--provider', 'claude'], w.io), 1);
  assert.equal(refusal(w), `signet: ${REASONS['manager/other']}`);
  w.err.length = 0;
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, refusal(w));
  setManager(w, 'proton-pass');
  w.state.token = TOKEN;
  await setUp(w);
  setManager(w, '1password');
  w.state.token = OPTOKEN;
  assert.equal(await main(['setup', '--provider', 'claude'], w.io), 1);
  assert.equal(refusal(w), `signet: ${REASONS['manager/other']}`);
});

// C7: forget clears both managers' state, runs every step past a failed one, and drops op.json last.
test('forget clears both managers\' state, runs every step past a failed one, and keeps op.json while a provider uses it', async t => {
  const w = opWorld(t);
  await setUp(w);
  await setUp(w, 'codex');
  // A Proton session folder with no token or pass-cli.json, as after a part-failed forget: removed, and no logout is tried.
  mkdirSync(sessionDir(w.io, 'claude'), { recursive: true });
  // The config folder step fails once: the token step after it still runs.
  const rmSync = fs.rmSync;
  w.io.fs = { ...fs, rmSync: (path, opts) => {
    if (path === opConfigDir(w.io, 'claude') && w.state.failOnce) {
      w.state.failOnce = false;
      throw new Error('busy');
    }
    return rmSync(path, opts);
  } };
  w.state.failOnce = true;
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 1);
  assert.deepEqual(w.err.filter(l => l.startsWith('forget:')).map(l => l.trim()), ['forget: op-config folder failed']);
  assert.equal(w.store.has(opTokenTarget('claude')), false);
  assert.equal(existsSync(sessionDir(w.io, 'claude')), false);
  assert.equal(w.spawns.some(c => c.args[0] === 'logout'), false);
  // The retry clears what was left; codex still holds a 1Password token, so op.json stays.
  w.err.length = 0;
  w.out.length = 0;
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, refusal(w));
  assert.equal(existsSync(opConfigDir(w.io, 'claude')), false);
  assert.ok(existsSync(opPinFile(w.io)));
  assert.deepEqual(w.out.join('').trim().split('\n'), ['signet: claude forgotten; revoking the service account is yours, in 1Password']);
  // The last provider's forget drops op.json; if that step fails, a retry finds it left over and drops it.
  w.io.fs = { ...fs, rmSync: (path, opts) => {
    if (path === opPinFile(w.io) && w.state.failPin) {
      w.state.failPin = false;
      throw new Error('busy');
    }
    return rmSync(path, opts);
  } };
  w.state.failPin = true;
  assert.equal(await main(['forget', '--provider', 'codex'], w.io), 1);
  assert.deepEqual(w.err.filter(l => l.startsWith('forget:')).map(l => l.trim()), ['forget: op.json failed']);
  assert.ok(existsSync(opPinFile(w.io)));
  w.err.length = 0;
  assert.equal(await main(['forget', '--provider', 'codex'], w.io), 0, refusal(w));
  assert.equal(existsSync(opPinFile(w.io)), false);
  // Another provider's token can't be read, so whether op.json is still in use is unknown: it stays, and the step is named.
  const u = opWorld(t);
  await setUp(u);
  const read = u.credStore.read;
  u.credStore.read = tg => {
    if (tg === opTokenTarget('claude')) throw new Error('store down');
    return read(tg);
  };
  assert.equal(await main(['forget', '--provider', 'codex'], u.io), 1);
  assert.deepEqual(u.err.filter(l => l.startsWith('forget:')).map(l => l.trim()), ['forget: op.json failed']);
  assert.ok(existsSync(opPinFile(u.io)));
});

// PACT-415: a leftover record keeps the file store's key folder, so a later setup would refuse store/file.
test('the last 1Password forget drops the old op hash record, and a retry drops one whose delete failed', async t => {
  const old = 'the-pact/signet/op';
  const w = opWorld(t);
  await setUp(w);
  assert.equal(await main(['setup', '--provider', 'codex'], w.io), 0, refusal(w));
  w.store.set(old, Buffer.from('{}'));
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, refusal(w));
  assert.ok(w.store.has(old), 'codex still holds a 1Password token');
  const drop = w.credStore.delete;
  w.credStore.delete = tg => {
    if (tg === old) throw new Error('store down');
    return drop(tg);
  };
  w.err.length = 0;
  assert.equal(await main(['forget', '--provider', 'codex'], w.io), 1);
  assert.deepEqual(w.err.filter(l => l.startsWith('forget:')).map(l => l.trim()), ['forget: op.json failed']);
  w.credStore.delete = drop;
  w.err.length = 0;
  assert.equal(await main(['forget', '--provider', 'codex'], w.io), 0, refusal(w));
  assert.equal(w.store.has(old) || existsSync(opPinFile(w.io)), false);
});

// PACT-236 Test round 1, B1: on Windows, pass-cli's keyring key left by a part-failed forget is dropped by the retry.
test('a forget retry drops a pass-cli keyring key that outlived the token and the session folder', async t => {
  const w = world(t);
  await setUp(w);
  w.io.platform = 'win32';
  // The key's name comes from the Windows data folder's real path.
  mkdirSync(dataDir(w.io), { recursive: true });
  w.state.keyDown = true;
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 1);
  assert.equal(w.store.has(tokenTarget('claude')), false);
  assert.equal(w.keysDropped.length, 0);
  w.state.keyDown = false;
  w.err.length = 0;
  const logouts = w.spawns.filter(c => c.args[0] === 'logout').length;
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, refusal(w));
  assert.deepEqual(w.keysDropped, [passCliKeyName(w.io, 'claude')]);
  // With no session folder there is no session to log out of: no logout, though pass-cli.json is still there.
  assert.equal(w.spawns.filter(c => c.args[0] === 'logout').length, logouts);
});

// 1Password's words cover every id whose words name Proton Pass, pass-cli or pass://, and the help names it.
test('1Password has its own words for every refusal that names Proton Pass', () => {
  const { words } = BACKENDS['1password'];
  for (const table of [words.reasons, words.next]) for (const id of Object.keys(table)) assert.ok(Object.hasOwn(REASONS, id), id);
  for (const id of Object.keys(REASONS)) {
    const printed = refusalLines(id, BACKENDS['1password']).join('\n');
    // Proton's program or scheme may be named beside op's, never alone.
    assert.doesNotMatch(printed, /Proton Pass/, id);
    if (/pass-cli|pass:\/\//.test(printed)) assert.match(printed, /\bop\b|op:\/\//, id);
    assert.match(refusalLines(id, BACKENDS['1password'])[1], /^NEXT: \S/, id);
  }
});

// ---------------------------------------------------------------- custom providers, a manager each (PACT-243)

const runFor = (p, ref) => ['run', '--provider', p, '--reason', REASON, '--secret', `DB_PASSWORD=${ref}`, '--', 'probe'];

// C1: any name the rule takes is a provider, kept apart from the others; reserved and bad names refuse provider.
test('a custom provider name is set up beside claude on its own rows, and a bad or reserved name refuses provider', async t => {
  const w = opWorld(t);
  setManager(w, 'proton-pass');
  w.state.token = TOKEN;
  await setUp(w);
  w.state.token = OPTOKEN;
  assert.equal(await main(['setup', '--provider', 'test-1p', '--manager', '1password'], w.io), 0, refusal(w));
  assert.ok(w.store.has(tokenTarget('claude')) && w.store.has(opTokenTarget('test-1p')));
  assert.equal(w.store.has(opTokenTarget('claude')) || w.store.has(tokenTarget('test-1p')), false);
  assert.ok(existsSync(opConfigDir(w.io, 'test-1p')) && !existsSync(opConfigDir(w.io, 'claude')));
  for (const p of ['Test', 'a.b', 'a/b', 'a-', '9a', 'pass-cli', 'op', 'nul', 'con', 'com1', 'lpt9', 'LPT9', 'a_b', 'a\b', 'a'.repeat(33)]) {
    const v = world(t);
    assert.equal(await main(['status', '--provider', p], v.io), 2, p);
    assert.equal(refusal(v), `signet: ${REASONS.provider}`, p);
    assert.equal(v.state.storeCalls, 0, p);
  }
  for (const p of ['a', 'test-1p', 'a'.repeat(32), 'con-1']) {
    const v = world(t);
    assert.equal(await main(['status', '--provider', p], v.io), 0, p);
  }
});

// C2: run, list and status use the manager whose token the provider holds, and read no setting.
test('each provider runs the manager whose token it holds, whatever the setting says', async t => {
  const w = opWorld(t);
  setManager(w, 'proton-pass');
  w.state.token = TOKEN;
  await setUp(w);
  w.state.token = OPTOKEN;
  assert.equal(await main(['setup', '--provider', 'test-1p', '--manager', '1password'], w.io), 0, refusal(w));
  setManager(w, 'bitwarden');
  w.spawns.length = 0;
  w.state.open = true;
  assert.equal(await main(runFor('test-1p', OPREF), w.io), 0, refusal(w));
  assert.deepEqual(w.spawns.map(c => [parse(c.file).name.toLowerCase(), c.args[0]]), [['op', 'whoami']]);
  assert.equal(parse(w.runs.at(-1).file).name.toLowerCase(), 'op');
  w.spawns.length = 0;
  assert.equal(await main(runFor('claude', REF), w.io), 0, refusal(w));
  assert.equal(parse(w.runs.at(-1).file).name.toLowerCase(), 'pass-cli');
  assert.equal(w.runs.at(-1).opts.env.OP_SERVICE_ACCOUNT_TOKEN, undefined);
  // Each takes its own manager's scheme.
  assert.equal(await main(runFor('claude', OPREF), w.io), 125);
  assert.equal(refusal(w), `signet: ${REASONS.secret}`);
  w.out.length = 0;
  assert.equal(await main(['status', '--provider', 'test-1p'], w.io), 0, refusal(w));
  assert.equal(w.out.join('').split('\n')[0], 'manager: 1password');
});

test('a provider holding both managers\' tokens refuses manager/other, and a failed read of either row refuses store', async t => {
  const w = opWorld(t);
  await setUp(w);
  w.store.set(tokenTarget('claude'), TOKEN);
  for (const args of [opRunArgs(), ['list', '--provider', 'claude', '--reason', REASON], ['status', '--provider', 'claude']]) {
    w.err.length = 0;
    assert.notEqual(await main(args, w.io), 0, args[0]);
    assert.equal(refusal(w), `signet: ${REASONS['manager/other']}`, args[0]);
  }
  assert.match(NEXT['manager/other'], /forget --provider <p>, then setup --provider <p> --manager <id>/);
  assert.doesNotMatch(NEXT['manager/other'] + NEXT.manager, /installs again|the setting names/);
  w.err.length = 0;
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, refusal(w));
  assert.equal(w.store.has(tokenTarget('claude')) || w.store.has(opTokenTarget('claude')), false);
  // The provider's own token reads fine, the other row's read fails: run fails closed.
  await setUp(w);
  const read = w.credStore.read;
  w.credStore.read = tg => {
    if (tg === tokenTarget('claude')) throw new Error('store down');
    return read(tg);
  };
  w.spawns.length = 0;
  assert.equal(await main(opRunArgs(), w.io), 125);
  assert.equal(refusal(w), `signet: ${REASONS.store}`);
  assert.equal(w.spawns.length + w.runs.length, 0);
});

// C3: setup's --manager picks the manager, the setting is its default.
test('setup takes --manager as an own key only, refuses --pass-cli with 1Password, and with no --manager refuses a bad setting', async t => {
  for (const value of ['constructor', 'toString', 'bitwarden', '1Password']) {
    const w = opWorld(t);
    assert.equal(await main(['setup', '--provider', 'claude', '--manager', value], w.io), 2, value);
    assert.equal(refusal(w), `signet: ${REASONS.usage}`, value);
    assert.equal(w.spawns.length, 0);
  }
  const w = opWorld(t);
  assert.equal(await main(['setup', '--provider', 'claude', '--manager', '1password', '--pass-cli', w.op], w.io), 2);
  assert.equal(refusal(w), `signet: ${REASONS.usage}`);
  w.err.length = 0;
  setManager(w, 'bitwarden');
  assert.equal(await main(['setup', '--provider', 'claude'], w.io), 1);
  assert.equal(refusal(w), `signet: ${REASONS.manager}`);
  w.err.length = 0;
  w.state.token = TOKEN;
  assert.equal(await main(['setup', '--provider', 'claude', '--manager', 'proton-pass'], w.io), 0, refusal(w));
  assert.ok(w.err.some(l => l.includes('paste the Proton Pass token for claude')), w.err.join(''));
  // The setting doesn't refuse run or status, which read none.
  w.err.length = 0;
  assert.equal(await main(['status', '--provider', 'claude'], w.io), 0, refusal(w));
});

// status names no manager, or an unknown one, and lists the providers set up.
test('status prints manager none or unknown with both program lines, and with no --provider lists each provider set up', async t => {
  const w = opWorld(t);
  assert.equal(await main(['status', '--provider', 'codex'], w.io), 0, refusal(w));
  const lines = w.out.join('').trim().split('\n');
  assert.deepEqual(lines.slice(0, 3), ['manager: none', 'token: absent', 'store: fake']);
  assert.deepEqual(lines.slice(3, 6), ['pass-cli: missing', 'op: missing', 'session: closed']);
  await setUp(w, 'test-1p');
  const read = w.credStore.read;
  w.credStore.read = tg => {
    if (tg.startsWith('the-pact/signet/test-1p/')) throw new Error('store down');
    return read(tg);
  };
  w.out.length = 0;
  assert.equal(await main(['status', '--provider', 'test-1p'], w.io), 0, refusal(w));
  assert.deepEqual(w.out.join('').trim().split('\n').slice(0, 3), ['manager: unknown', 'token: unknown', 'store: fake (not answering)']);
  w.credStore.read = read;
  w.state.token = TOKEN;
  assert.equal(await main(['setup', '--provider', 'claude', '--manager', 'proton-pass'], w.io), 0, refusal(w));
  mkdirSync(join(dataDir(w.io), 'Not-A-Name'), { recursive: true });
  w.out.length = 0;
  assert.equal(await main(['status'], w.io), 0, refusal(w));
  assert.deepEqual(w.out.join('').trim().split('\n'), ['antigravity: none', 'claude: proton-pass', 'codex: none', 'test-1p: 1password']);
});

// C4: op.json stays while any provider, a custom one included, holds a 1Password token.
test('forgetting a harness provider keeps op.json while a custom provider holds a 1Password token', async t => {
  const w = opWorld(t);
  await setUp(w);
  await setUp(w, 'test-1p');
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, refusal(w));
  assert.ok(existsSync(opPinFile(w.io)));
  // A forget of a provider with no state still leaves op.json while the custom provider holds its token.
  assert.equal(await main(['forget', '--provider', 'codex'], w.io), 0, refusal(w));
  assert.ok(existsSync(opPinFile(w.io)));
  assert.equal(await main(['forget', '--provider', 'test-1p'], w.io), 0, refusal(w));
  assert.equal(existsSync(opPinFile(w.io)), false);
});

// ---------------------------------------------------------------- one item's field names (PACT-234)

const LIST_ITEM = ['list', '--provider', 'claude', '--reason', REASON, '--vault', 'Agents', '--item', 'Linear client'];
/** A Proton Pass item with a marker in every value; content is its type's, as `{ Login: {...} }`. */
const protonItem = (content, { note = 'MARK-note', extra = [] } = {}) => ({
  item: {
    id: 'i1',
    share_id: 's1',
    content: { title: 'Linear client', note, item_uuid: 'u1', content, extra_fields: extra, platform_specific: null, custom_icon: null },
    state: 'Active',
    alias_email: 'MARK-alias',
    password_history: [{ value: 'MARK-history' }],
  },
  attachments: [{ id: 'a1', content: { name: 'MARK-file' } }],
});
const protonLogin = () =>
  protonItem(
    {
      Login: {
        email: 'MARK-email',
        username: 'MARK-username',
        password: 'MARK-password',
        urls: ['https://MARK-url'],
        totp_uri: 'otpauth://totp/x?secret=MARK-totp',
        passkeys: [{ key_id: 'MARK-key', content: [1, 2], user_name: 'MARK-user', note: 'MARK-passkey' }],
        autofill_urls: [{ url: 'https://MARK-autofill' }],
      },
    },
    { extra: [{ name: 'Client ID', content: { Text: 'MARK-text' } }, { name: 'Client Secret', content: { Hidden: 'MARK-hidden' } }, { name: 'Second factor', content: { Totp: 'MARK-extra-totp' } }] },
  );
/** A 1Password item with a marker in every value. */
const opItem = () => ({
  id: 'i1',
  title: 'Linear client',
  urls: [{ href: 'https://MARK-url' }],
  sections: [{ id: 's1', label: 'creds' }],
  fields: [
    { id: 'username', type: 'STRING', purpose: 'USERNAME', label: 'username', value: 'MARK-username', reference: 'op://MARK-reference' },
    { id: 'password', type: 'CONCEALED', purpose: 'PASSWORD', label: 'password', value: 'MARK-password', password_details: { history: ['MARK-history'] } },
    { id: 'notesPlain', type: 'STRING', purpose: 'NOTES', label: 'notesPlain', value: 'MARK-note' },
    { id: 'TOTP_1', type: 'OTP', label: 'one-time password', value: 'otpauth://MARK-totp', totp: 'MARK-code' },
    { id: 'f1', type: 'STRING', label: 'client_id', section: { id: 's1', label: 'creds' }, value: 'MARK-text' },
    { id: 'f2', type: 'CONCEALED', label: 'Client Secret:', section: { id: 's1', label: 'creds' }, value: 'MARK-hidden' },
    { id: 'f3', type: 'STRING', label: 'region', section: { id: 'add more' }, value: 'MARK-region' },
    { id: 'f4', type: 'STRING', value: 'MARK-unlabelled' },
  ],
  passkey: { privateKey: 'MARK-passkey' },
});

/** Each forbidden word sent through the manager's own call is refused, and starts nothing (PACT-424). */
function callsRefuse(w, id) {
  const { forbidden, call } = BACKENDS[id];
  for (const word of forbidden) assert.throws(() => call(w.io, { path: 'x' }, ['item', word, 'x'], {}), { id: 'refused' }, `${id}: ${word}`);
  assert.equal(w.spawns.length + w.runs.length, 0, id);
}

/** No marker on either stream, in a call's arguments or environment, or in any file under the world. */
function noMarker(w, what) {
  assert.doesNotMatch(w.out.join(''), /MARK-/, what);
  assert.doesNotMatch(w.err.join(''), /MARK-/, what);
  assert.doesNotMatch(JSON.stringify(w.spawns.map(c => [c.args, c.opts.env])), /MARK-/, what);
  assert.equal(w.runs.length, 0, what);
  for (const e of readdirSync(w.root, { recursive: true, withFileTypes: true })) {
    if (e.isFile()) assert.doesNotMatch(readFileSync(join(e.parentPath, e.name), 'utf8'), /MARK-/, `${what}: ${e.name}`);
  }
}
/** The call that reads the item, the last one: every stream captured, no shell, 60 s and 16 MB at most. */
function captured(w) {
  const { timeout, maxBuffer, stdio, shell } = w.spawns.at(-1).opts;
  assert.deepEqual({ timeout, maxBuffer, stdio, shell }, { timeout: 60_000, maxBuffer: 16 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'], shell: false });
}
const printed = w => w.out.join('').split('\n').filter(Boolean);

test('with Proton Pass, list --item prints an item\'s field names as a reference takes them, and no value goes anywhere', async t => {
  const section = (section_name, name) => ({ section_name, section_fields: [{ name, content: { Hidden: `MARK-${name}` } }] });
  const cases: [string, any, string[]][] = [
    ['login', protonLogin(), ['username', 'email', 'password', 'totp', 'note', 'Client ID', 'Client Secret', 'Second factor']],
    ['empty built-ins', protonItem({ Login: { email: '', username: '', password: 'MARK-password', urls: [], totp_uri: '', passkeys: [], autofill_urls: [] } }, { note: '' }), ['password']],
    ['custom', protonItem({ Custom: { sections: [section('Staging', 'token'), section('Production', 'token')] } }, { note: '' }), ['Staging.token', 'Production.token']],
    ['identity', protonItem({ Identity: { full_name: 'MARK-name', extra_sections: [section('Work', 'badge')] } }, { note: '' }), ['Work.badge']],
    ['note', protonItem({ Note: null }, { extra: [{ name: 'a\u202eb', content: { Text: 'MARK-text' } }, { name: 'c\ufe01d\u3164', content: { Text: 'MARK-text' } }] }), ['note', 'a?b', 'c?d?']],
  ];
  for (const [what, item, names] of cases) {
    const w = world(t);
    await setUp(w);
    w.state.open = true;
    w.state.answer = { status: 0, stdout: JSON.stringify(item, null, 2) };
    assert.equal(await main(LIST_ITEM, w.io), 0, refusal(w));
    assert.deepEqual(printed(w), names, what);
    assert.deepEqual(w.err, [], what);
    assert.deepEqual(w.spawns.map(c => c.args), [['info'], ['item', 'view', '--vault-name', 'Agents', '--item-title', 'Linear client', '--output', 'json']], what);
    captured(w);
    const { env } = w.spawns.at(-1).opts;
    assert.deepEqual([env.PROTON_PASS_SESSION_DIR, env.PROTON_PASS_AGENT_REASON], [sessionDir(w.io, 'claude'), REASON], what);
    noMarker(w, what);
    // The use log names the vault and the item.
    const { mode, vault, item: logged } = JSON.parse(readFileSync(logFile(w.io), 'utf8').trim());
    assert.deepEqual([mode, vault, logged], ['list', 'Agents', 'Linear client']);
  }
  // Every other call still refuses the forbidden words, written out, so one dropped from the code's list is caught.
  const { forbidden, checkArgs } = BACKENDS['proton-pass'];
  assert.deepEqual([...forbidden].sort(), ['view', 'totp', 'inject', 'export', 'agent', 'personal-access-token', 'create', 'update', 'trash', '--pat', '--show-secrets', '--no-masking'].sort());
  for (const word of forbidden) {
    assert.throws(() => checkArgs(['item', word, 'x']), word);
    checkArgs(['run', '--', 'probe', word]);
    checkArgs(['item', 'list', '--vault-name', word]);
  }
  callsRefuse(world(t), 'proton-pass');
});

test('with 1Password, list --item prints an item\'s field names as a reference takes them, and no value goes anywhere', async t => {
  const w = opWorld(t);
  await setUp(w);
  w.state.answer = { status: 0, stdout: JSON.stringify(opItem(), null, 2) };
  assert.equal(await main(LIST_ITEM, w.io), 0, refusal(w));
  // A part whose label no reference can hold, or that has none, goes by its ID, with the labels after it.
  assert.deepEqual(printed(w), ['username', 'password', 'notesPlain', 'one-time password', 'creds/client_id', 'creds/f2  [creds/Client Secret:]', 'add more/region', 'f4']);
  assert.deepEqual(w.err, []);
  assert.deepEqual(w.spawns.map(c => c.args), [['whoami'], ['item', 'get', 'Linear client', '--vault', 'Agents', '--format', 'json']]);
  captured(w);
  assert.equal(w.spawns.at(-1).opts.env.OP_SERVICE_ACCOUNT_TOKEN, OPTOKEN);
  noMarker(w, 'item');
  noTokenOnALine(w);
  const { mode, vault, item } = JSON.parse(readFileSync(logFile(w.io), 'utf8').trim());
  assert.deepEqual([mode, vault, item], ['list', 'Agents', 'Linear client']);
});

test('list --item prints only the two fixed refusal lines when the manager fails or its answer has another shape', async t => {
  const timedOut = Object.assign(new Error('MARK-error'), { code: 'ETIMEDOUT' });
  const tooBig = Object.assign(new Error('MARK-error'), { code: 'ENOBUFS' });
  const managers: [string, (...args: any[]) => any, (...args: any[]) => any, [string, (...args: any[]) => any][]][] = [
    ['proton-pass', world, protonLogin, [
      ['an extra field', v => { v.item.content.extra_fields[1].name = { is: 'MARK-shape' }; }],
      ['a section field', v => { v.item.content.content = { Custom: { sections: [{ section_name: 'S', section_fields: [{ name: ['MARK-shape'] }] }] } }; }],
      ['a section name', v => { v.item.content.content = { Custom: { sections: [{ section_name: ['MARK-shape'], section_fields: [{ name: 'x', content: { Text: 'MARK-text' } }] }] } }; }],
      ['sections', v => { v.item.content.content = { Custom: { sections: 'MARK-shape' } }; }],
      ['a built-in', v => { v.item.content.content.Login.password = { is: 'MARK-shape' }; }],
      ['the envelope', v => { v.item = 'MARK-shape'; }],
    ]],
    ['1password', opWorld, opItem, [
      ['a label', v => { v.fields[4].label = { is: 'MARK-shape' }; }],
      ['a section', v => { v.fields[4].section = 'MARK-shape'; }],
      ['an ID', v => { v.fields[7].id = ['MARK-shape']; }],
      ['the fields', v => { v.fields = 'MARK-shape'; }],
    ]],
  ];
  for (const [id, make, item, shapes] of managers) {
    const whole = JSON.stringify(item());
    const rows: [string, string, any][] = [
      ['fails after the whole item', 'list', { status: 1, stdout: whole, stderr: 'MARK-stderr' }],
      ['fails after part of it', 'list', { status: 1, stdout: whole.slice(0, 200), stderr: 'MARK-stderr' }],
      ['runs past its time', 'list', { status: null, error: timedOut, stdout: whole, stderr: 'MARK-stderr' }],
      ['prints too much', 'list', { status: null, error: tooBig, stdout: whole, stderr: 'MARK-stderr' }],
      ['is cut short', 'list/shape', { status: 0, stdout: whole.slice(0, -20), stderr: 'MARK-stderr' }],
      // Node's own parse message quotes this text.
      ['is not JSON', 'list/shape', { status: 0, stdout: 'MARK-password', stderr: 'MARK-stderr' }],
      ...shapes.map(([part, spoil]): [string, string, any] => {
        const v = item();
        spoil(v);
        return [`another shape: ${part}`, 'list/shape', { status: 0, stdout: JSON.stringify(v) }];
      }),
    ];
    for (const [what, reason, answer] of rows) {
      const w = make(t);
      await setUp(w);
      w.state.open = true;
      w.state.answer = answer;
      assert.equal(await main(LIST_ITEM, w.io), 1, `${id}: ${what}`);
      assert.deepEqual(w.out, [], `${id}: ${what}`);
      assert.deepEqual(w.err, refusalLines(reason, BACKENDS[id]).map(l => `${l}\n`), `${id}: ${what}`);
      noMarker(w, `${id}: ${what}`);
    }
  }
});

test('list --item needs --vault and a name a reference can hold, and refuses usage before any spawn', async t => {
  for (const [make, bad] of [[world, 'a/b'], [opWorld, 'a$b']] satisfies [(...args: any[]) => any, string][]) {
    const w = make(t);
    await setUp(w);
    for (const tail of [['--item', 'Linear client'], ['--vault', 'Agents', '--item', bad], ['--vault', 'Agents', '--item', '-x']]) {
      assert.equal(await main(['list', '--provider', 'claude', '--reason', REASON, ...tail], w.io), 2, tail.join(' '));
    }
    assert.equal(w.spawns.length, 0);
  }
});

// one help text, both reference forms, whatever the setting.
test('help is one text naming both managers\' references, whatever the setting', async t => {
  for (const value of [undefined, '1password', 'bitwarden']) {
    const w = world(t);
    if (value) setManager(w, value);
    assert.equal(await main(['help'], w.io), 0);
    assert.equal(w.out.join(''), `${HELP}\n`, String(value));
  }
  assert.ok(HELP.includes('pass://<vault>/<item>/<field>') && HELP.includes('op://<vault>/<item>/[<section>/]<field>'));
  assert.ok(HELP.includes('status --provider <p>'));
  assert.ok(!Object.values(BACKENDS).some(b => Object.hasOwn(b, 'help')));
});
