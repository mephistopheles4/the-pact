// linear-app (PACT-32): every case runs main() with
// a world of its own: a real temp folder as the account's home and the system
// temp, a fake key store, a fake runner that answers as signet, claude and
// codex do, and a fake fetch that answers as Linear's token, revoke and MCP
// endpoints do. No case reaches the network, a real store, a real signet or a
// real harness.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { mkdirSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as linearApp from '../../pact/tools/linear-app.mts';
import { HELP, MANAGERS, NEXT, OP_NEXT, OP_REASONS, REASONS, SCOPES, configFile, isRef, lockPath, main, parseArgs, realIo, tokenTarget } from '../../pact/tools/linear-app.mts';
import { Refusal, keyFolder, makeStore, timeLeft } from '../../pact/tools/keystore.mts';
import { BACKENDS, REASONS as SIGNET_REASONS } from '../../pact/tools/signet.mts';
import { fakeSecretService } from './secret-service.mts';
import { REPO } from './text.mts';
import { leaseFs, tempDir } from './tree.mts';
import { afterImmediates, until } from './wait.mts';

const TOOL = join(REPO, 'pact', 'tools', 'linear-app.mts');
// The three fixed URLs, written out: a tool that sent anywhere else would get the fake's 404.
const TOKEN_URL = 'https://api.linear.app/oauth/token';
const REVOKE_URL = 'https://api.linear.app/oauth/revoke';
const MCP_URL = 'https://mcp.linear.app/mcp';
const ID_REF = 'pass://Agents/linear_famulus/client_id';
const SECRET_REF = 'pass://Agents/linear_famulus/client_secret';
const CLIENT_ID = 'cid_0123456789abcdef';
const CLIENT_SECRET = 'csecret_fedcba9876543210';
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);

/**
 * A world: home and tmp under one temp root, signet on the tools list and
 * ready, an in-memory store, a clock, and fakes for spawn, fetch and the
 * detached start that record every call. `state` steers the fakes.
 */
function world(t, { env = {}, signetOn = true, platform = process.platform, programs = null } = {}) {
  const root = tempDir(t, 'pact-linear-app-test-');
  const home = join(root, 'home');
  const tmp = join(root, 'tmp');
  const cwd = join(root, 'work');
  const bin = join(root, 'bin');
  for (const d of [home, tmp, cwd, bin, join(home, '.pact')]) mkdirSync(d, { recursive: true });
  // The harness programs on PATH: empty files, found by name; the fake runner answers for them.
  for (const name of programs ?? ['claude', 'codex']) writeFileSync(join(bin, platform === 'win32' ? `${name}.exe` : name), '', { mode: 0o755 });
  writeFileSync(join(home, '.pact', 'config.json'), JSON.stringify({ tools: signetOn ? ['signet', 'linear-app'] : ['linear-app'] }));
  const store = new Map();
  const state: Record<string, any> = {
    clock: NOW,
    statusOut: 'manager: proton-pass\ntoken: present\nstore: fake\npass-cli: /bin/pass-cli 1.4.2\nsession: open\nlog: x\n',
    statusCode: 0,
    signetCode: null,
    tokenN: 0,
    grant: null,
    revokeStatus: 200,
    childEnv: null,
    detached: [],
    onDetached: null,
    storeDown: false,
    // The fake harnesses: Codex's servers by name, and each harness command's exit status when set.
    codex: new Map(),
    harnessCode: null,
    mcp: [],
    mcpLines: [],
    // The fake Proton Pass, as signet list shows it: each vault's item titles.
    vaults: { Agents: ['linear-app-claude', 'something else'] },
    listCode: 0,
    // The field names signet list --item prints, one a line, and its exit status.
    fields: ['Client ID', 'Client Secret'],
    fieldsCode: 0,
  };
  const spawns = [];
  const fetches = [];
  const out = [];
  const err = [];
  const credStore = {
    kind: 'fake',
    read: tg => {
      if (state.storeDown) throw new Error('down');
      return store.has(tg) ? Buffer.from(store.get(tg)) : null;
    },
    write: (tg, b) => store.set(tg, Buffer.from(b)),
    delete: tg => store.delete(tg),
    list: () => [...store.keys()],
  };
  const io: any = {
    platform,
    env: { PATH: bin, ...env },
    home,
    tmp,
    cwd,
    pid: 4242,
    execPath: process.execPath,
    script: TOOL,
    now: () => state.clock,
    sleep: async ms => {
      state.clock += ms;
      state.onSleep?.();
    },
    alive: pid => pid === 4242 || state.aliveOther === true,
    out: s => out.push(s),
    err: s => err.push(s),
    credStore,
    fs,
    fetch: async (url, opts) => {
      fetches.push({ url, opts, body: String(opts.body ?? '') });
      if (state.fetchThrows) throw new Error('network');
      if (url === TOKEN_URL) {
        // Linear grants what the request asks for.
        const g = state.grant ?? { status: 200, json: { access_token: `lin_oauth_token_${++state.tokenN}_abcdef`, token_type: 'Bearer', expires_in: 30 * 86400, scope: new URLSearchParams(String(opts.body)).get('scope') } };
        return new Response(typeof g.json === 'string' ? g.json : JSON.stringify(g.json), { status: g.status });
      }
      if (url === REVOKE_URL) return new Response('', { status: state.revokeStatus });
      if (url === MCP_URL && state.mcp.length) {
        const r = state.mcp.shift();
        if (typeof r === 'function') return r(opts);
        return new Response(r.body ?? null, { status: r.status ?? 200, headers: r.headers ?? {} });
      }
      return new Response('', { status: 404 });
    },
    // The fake signet: `status` answers as state says; `run` runs the child in this process, with the two values in its environment.
    run: async (file, args, opts) => {
      spawns.push({ file, args, opts });
      if (args[1] === 'status') return { status: state.statusCode, stdout: state.statusOut, stderr: '' };
      // The fake signet list: vault names, or one vault's item titles with their ids, as signet prints them.
      if (args[1] === 'list') {
        if (state.listCode !== 0) return { status: state.listCode, stdout: '', stderr: 'signet: pass-cli could not list\nNEXT: x\n' };
        if (args.includes('--item')) return { status: state.fieldsCode, stdout: state.fieldsCode === 0 ? state.fields.map(l => `${l}\n`).join('') : '', stderr: '' };
        const at = args.indexOf('--vault');
        const lines = at === -1 ? Object.keys(state.vaults) : (state.vaults[args[at + 1]] ?? []).map((title, i) => `${title}  item${i}`);
        return { status: 0, stdout: lines.map(l => `${l}\n`).join(''), stderr: '' };
      }
      if (args[1] === 'run') {
        state.beforeRun?.();
        if (state.signetCode !== null) return { status: state.signetCode, stdout: '', stderr: state.signetErr ?? 'signet: the agent identity can\'t log in; its token may have expired: renew it in Proton Pass and run setup again\nNEXT: x\n' };
        const sep = args.indexOf('--');
        const childArgs = args.slice(sep + 3);
        const cout = [];
        const cerr = [];
        state.runEnv = opts.env;
        const childIo = { ...io, env: { ...opts.env, LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET }, out: s => cout.push(s), err: s => cerr.push(s), secrets: new Set(), credStore };
        // Kept, so a test can wait on the child itself: its lease runs on real file system calls, which take no set number of turns.
        state.child = main(childArgs, childIo);
        const code = await state.child;
        state.childEnv = childIo.env;
        state.childOut = cout.join('') + cerr.join('');
        return { status: code, stdout: cout.join(''), stderr: cerr.join('') };
      }
      // Through npm's shim (PACT-231): this Node, with the package's entry first.
      const npm = file === process.execPath && typeof args[0] === 'string' ? /node_modules[\\/]@(anthropic-ai|openai)[\\/]/.exec(args[0]) : null;
      if (npm) args = args.slice(1);
      const prog = npm ? (npm[1] === 'openai' ? 'codex' : 'claude') : file.replace(/\\/g, '/').split('/').pop().replace(/\.(?:exe|cmd)$/i, '');
      if (prog === 'claude' || prog === 'codex') {
        if (state.harnessCode !== null) return { status: state.harnessCode, stdout: '', stderr: 'failed' };
        return prog === 'claude' ? fakeClaude(home, args) : fakeCodex(state.codex, args);
      }
      return { status: 2, stdout: '', stderr: '' };
    },
    // bridge's input and stop signal.
    lines: async function* () {
      for (const l of state.mcpLines) {
        if (typeof l === 'function') await l();
        else yield l;
      }
    },
    onStop: fn => {
      state.stop = fn;
    },
    exit: code => {
      state.exited = code;
    },
    startDetached: (file, args) => {
      state.detached.push({ file, args });
      state.onDetached?.();
    },
  };
  return { root, home, tmp, cwd, bin, io, state, store, spawns, fetches, out, err };
}

/** claude mcp add-json / remove at user scope, kept in <home>/.claude.json's top-level mcpServers, as Claude Code keeps them. */
function fakeClaude(home, args) {
  const file = join(home, '.claude.json');
  let v: Record<string, any> = {};
  try {
    v = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    // none yet
  }
  v.mcpServers ??= {};
  const [, sub, , scope, name, json] = args;
  if (args[0] !== 'mcp' || scope !== 'user') return { status: 2, stdout: '', stderr: 'usage' };
  if (sub === 'add-json') {
    if (Object.hasOwn(v.mcpServers, name)) return { status: 1, stdout: '', stderr: 'already exists' };
    v.mcpServers[name] = JSON.parse(json);
  } else if (sub === 'remove') {
    if (!Object.hasOwn(v.mcpServers, name)) return { status: 1, stdout: '', stderr: 'not found' };
    delete v.mcpServers[name];
  } else return { status: 2, stdout: '', stderr: 'usage' };
  writeFileSync(file, JSON.stringify(v));
  return { status: 0, stdout: '', stderr: '' };
}

/** codex mcp get --json / add / remove, kept in a map, with get's JSON shape and its not-found words. */
function fakeCodex(servers, args) {
  const [, sub, name] = args;
  if (sub === 'get') {
    if (!servers.has(name)) return { status: 1, stdout: '', stderr: `Error: No MCP server named '${name}' found.` };
    const e = servers.get(name);
    return { status: 0, stdout: JSON.stringify({ name, enabled: true, transport: { type: 'stdio', command: e.command, args: e.args, env: e.env ?? {} } }), stderr: '' };
  }
  if (sub === 'add') {
    const sep = args.indexOf('--');
    servers.set(name, { command: args[sep + 1], args: args.slice(sep + 2) });
    return { status: 0, stdout: '', stderr: '' };
  }
  if (sub === 'remove') {
    if (!servers.has(name)) return { status: 1, stdout: '', stderr: 'not found' };
    servers.delete(name);
    return { status: 0, stdout: '', stderr: '' };
  }
  return { status: 2, stdout: '', stderr: 'usage' };
}

const setupArgs = (p = 'claude', extra = []) => ['setup', '--provider', p, '--name', 'linear-homunculus', '--client-id', ID_REF, '--client-secret', SECRET_REF, ...extra];
const record = (w, p = 'claude') => JSON.parse(w.store.get(tokenTarget(p)).toString('utf8'));
const putToken = (w, token, expiresAt, p = 'claude') => w.store.set(tokenTarget(p), Buffer.from(JSON.stringify({ token, expires_at: new Date(expiresAt).toISOString(), scopes: [...SCOPES].sort() })));
const all = w => [...w.out, ...w.err].join('');
const clear = w => {
  w.out.length = 0;
  w.err.length = 0;
  w.spawns.length = 0;
  w.fetches.length = 0;
};

/** The refusal's reason line, after checking its NEXT line follows it, last. */
function refusal(w) {
  const lines = w.err.join('').split('\n').filter(Boolean);
  const last = lines.at(-1) ?? '';
  const reason = lines.at(-2) ?? '';
  const id = Object.keys(REASONS).find(k => reason === `linear-app: ${REASONS[k]}`);
  assert.ok(id, `no refusal line: ${lines.join(' | ')}`);
  assert.equal(last, NEXT[id], lines.join(' | '));
  return id;
}

// PACT-220: the warning for a token left working on 2027-01-04, and its way out.
const UNREVOKED = /a token no longer in use was not revoked on 2027-01-04; it can work until 2027-01-06, unless the client secret was rotated just before that or since/;
const ROTATE = /^NEXT: unless you already have for this token, rotate the client secret in Linear, save the new one in Proton Pass, then run linear-app\.mjs mint --provider (claude|codex|antigravity)$/m;

async function setUp(w, p = 'claude') {
  const code = await main(setupArgs(p), w.io);
  assert.equal(code, 0, all(w));
  clear(w);
}

// ------------------------------------------------------------ the mint (C1, C3)

test('C1: setup reads the client through signet with one fixed command line, mints, and stores the token', async t => {
  const w = world(t);
  const code = await main(setupArgs(), w.io);
  assert.equal(code, 0, all(w));
  const run = w.spawns.find(s => s.args[1] === 'run');
  assert.ok(run, 'signet run');
  assert.equal(run.file, process.execPath);
  assert.deepEqual(run.args, [
    join(w.home, '.pact', 'tools', 'signet.mjs'), 'run', '--provider', 'claude',
    '--reason', 'linear-app: mint the claude Linear token',
    '--secret', `LINEAR_APP_CLIENT_ID=${ID_REF}`, '--secret', `LINEAR_APP_CLIENT_SECRET=${SECRET_REF}`,
    '--', process.execPath, TOOL, '--child-mint', '--provider', 'claude',
  ]);
  // The parent captures signet's streams, never passing them through.
  assert.deepEqual(run.opts.stdio, ['ignore', 'pipe', 'pipe']);
  // One grant, the fixed scopes, the form body.
  const grant = w.fetches.filter(f => f.url === TOKEN_URL);
  assert.equal(grant.length, 1);
  const body = new URLSearchParams(grant[0].body);
  assert.equal(body.get('grant_type'), 'client_credentials');
  assert.equal(body.get('scope'), 'read,write,issues:create,comments:create,app:assignable');
  assert.equal(body.get('client_id'), CLIENT_ID);
  assert.equal(body.get('client_secret'), CLIENT_SECRET);
  assert.equal(grant[0].opts.redirect, 'error');
  assert.equal(grant[0].opts.method, 'POST');
  const rec = record(w);
  assert.deepEqual(Object.keys(rec).sort(), ['expires_at', 'scopes', 'token']);
  assert.deepEqual(rec.scopes, [...SCOPES].sort());
  assert.equal(rec.expires_at, new Date(NOW + 30 * DAY).toISOString());
  // The config entry holds references only.
  const cfg = JSON.parse(readFileSync(configFile(w.io), 'utf8'));
  assert.deepEqual(cfg, { claude: { name: 'linear-homunculus', client_id_ref: ID_REF, client_secret_ref: SECRET_REF } });
  assert.match(w.out.join(''), /claude set up/);
});

test('C1: the child refuses without both variables, and removes both from its environment before the store write', async t => {
  const w = world(t);
  for (const env of [{}, { LINEAR_APP_CLIENT_ID: CLIENT_ID }, { LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET }]) {
    clear(w);
    const io = { ...w.io, env: { ...env } };
    assert.equal(await main(['--child-mint', '--provider', 'claude'], io), 1);
    assert.match(w.out.join(''), /^linear-app-child: refused child\/env$/m);
    assert.equal(w.fetches.length, 0);
  }
  await setUp(w);
  assert.equal(w.state.childEnv.LINEAR_APP_CLIENT_ID, undefined);
  assert.equal(w.state.childEnv.LINEAR_APP_CLIENT_SECRET, undefined);
  // The store write sees an environment with neither variable: checked through a store that records io.env at the write.
  let seen = null;
  const write = w.io.credStore.write;
  const io = { ...w.io, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET } };
  io.credStore = { ...w.io.credStore, write: (tg, b) => ((seen = { ...io.env }), write(tg, b)) };
  assert.equal(await main(['--child-mint', '--provider', 'claude'], io), 0);
  assert.ok(seen && !('LINEAR_APP_CLIENT_ID' in seen) && !('LINEAR_APP_CLIENT_SECRET' in seen), JSON.stringify(seen));
});

test('C1: a scope mismatch and a short lifetime each revoke the new token and store nothing', async t => {
  for (const [json, want] of [
    [{ access_token: 'lin_oauth_badscope_123456', expires_in: 30 * 86400, scope: 'read write admin issues:create comments:create app:assignable' }, 'grant/scopes'],
    [{ access_token: 'lin_oauth_badscope_123456', expires_in: 30 * 86400, scope: 'read,write,issues:create,comments:create' }, 'grant/scopes'],
    [{ access_token: 'lin_oauth_badscope_123456', expires_in: 28 * 86400, scope: SCOPES.join(',') }, 'grant/lifetime'],
    [{ access_token: 'lin_oauth_badscope_123456', expires_in: '2592000', scope: SCOPES.join(',') }, 'grant/lifetime'],
  ]) {
    const w = world(t);
    w.state.grant = { status: 200, json };
    assert.equal(await main(setupArgs(), w.io), 1, all(w));
    assert.equal(refusal(w), want);
    assert.equal(w.store.has(tokenTarget('claude')), false);
    const revokes = w.fetches.filter(f => f.url === REVOKE_URL);
    assert.equal(revokes.length, 1);
    assert.equal(new URLSearchParams(revokes[0].body).get('token'), 'lin_oauth_badscope_123456');
    assert.doesNotMatch(all(w), /lin_oauth_badscope_123456/);
  }
});

test('C1: the granted scopes are split on commas and spaces, sorted and de-duplicated', async t => {
  const w = world(t);
  w.state.grant = { status: 200, json: { access_token: 'lin_oauth_mixed_1234567', expires_in: 30 * 86400, scope: 'write, read comments:create,issues:create app:assignable read' } };
  assert.equal(await main(setupArgs(), w.io), 0, all(w));
  assert.deepEqual(record(w).scopes, [...SCOPES].sort());
});

test('C1: a failed revoke of a bad grant says to rotate the client secret', async t => {
  const w = world(t);
  w.state.grant = { status: 200, json: { access_token: 'lin_oauth_badscope_123456', expires_in: 30 * 86400, scope: 'read' } };
  w.state.revokeStatus = 500;
  assert.equal(await main(setupArgs(), w.io), 1);
  assert.equal(refusal(w), 'grant/scopes');
  assert.match(all(w), /rotate the client secret in Linear/);
});

test('C4: a good mint stores the new token and revokes the one it replaced, by form body, never the URL', async t => {
  const w = world(t);
  await setUp(w);
  const old = record(w).token;
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 0, all(w));
  const fresh = record(w).token;
  assert.notEqual(fresh, old);
  const revokes = w.fetches.filter(f => f.url.startsWith(REVOKE_URL));
  assert.equal(revokes.length, 1);
  assert.equal(revokes[0].url, REVOKE_URL);
  const body = new URLSearchParams(revokes[0].body);
  assert.equal(body.get('token'), old);
  assert.equal(body.get('token_type_hint'), 'access_token');
  assert.equal(revokes[0].opts.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal(Object.keys(revokes[0].opts.headers).some(h => h.toLowerCase() === 'authorization'), false, 'the token goes in the body only');
  assert.match(w.out.join(''), /old token revoked/);
});

test('C4: a failed revoke of the old token keeps the new one and names the way out', async t => {
  const w = world(t);
  await setUp(w);
  w.state.revokeStatus = 503;
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 0, all(w));
  assert.equal(record(w).token, 'lin_oauth_token_2_abcdef');
  assert.match(all(w), /revoke failed/);
  assert.match(all(w), ROTATE);
  assert.doesNotMatch(all(w), /again/);
  // PACT-220: a mint the owner runs records its failure too.
  assert.deepEqual(JSON.parse(readFileSync(configFile(w.io), 'utf8')).claude.unrevoked, { on: '2026-12-07', until: '2027-01-06T12:00:00.000Z' });
});

test('PACT-220: a failure that cannot be recorded says so, and the mint still succeeds', async t => {
  const w = world(t);
  await setUp(w);
  w.state.revokeStatus = 503;
  // The file breaks after the mint has read it.
  w.state.beforeRun = () => writeFileSync(configFile(w.io), '{');
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 0, all(w));
  assert.match(all(w), /^linear-app: the token left working could not be recorded in linear-app\.json$/m);
});

test('PACT-220: a revoke that failed in the background is recorded by provider and dates only, and status says so until the old token expires', async t => {
  for (const p of ['claude', 'codex', 'antigravity']) {
    const w = world(t);
    await setUp(w, p);
    w.state.clock = NOW + 28 * DAY;
    w.state.revokeStatus = 503;
    assert.equal(await main(['mint', '--provider', p, '--background'], w.io), 0, all(w));
    const text = readFileSync(configFile(w.io), 'utf8');
    assert.deepEqual(JSON.parse(text)[p].unrevoked, { on: '2027-01-04', until: '2027-01-06T12:00:00.000Z' });
    assert.ok(!text.includes('lin_oauth_token'), text);
    clear(w);
    assert.equal(await main(['status'], w.io), 0);
    assert.match(all(w), new RegExp(`^linear-app: ${p}: ${UNREVOKED.source}$`, 'm'));
    assert.equal(ROTATE.exec(all(w))?.[1], p, all(w));
    assert.equal(all(w).split('was not revoked').length, 2, 'the other providers have nothing to say');
    // One millisecond before the old token's expiry it still shows; at the expiry it is gone.
    w.state.clock = NOW + 30 * DAY - 1;
    clear(w);
    assert.equal(await main(['status'], w.io), 0);
    assert.match(all(w), UNREVOKED);
    w.state.clock = NOW + 30 * DAY;
    clear(w);
    assert.equal(await main(['status'], w.io), 0);
    assert.doesNotMatch(all(w), UNREVOKED);
  }
});

test('PACT-220: the owner\'s next mint says so, and neither its own good revoke nor a new setup drops the record; forget does', async t => {
  const w = world(t);
  await setUp(w);
  // An entry for another provider that is not the shape: recording claude's failure leaves it in the file.
  const odd = { name: 'bad name!', client_id_ref: ID_REF, client_secret_ref: SECRET_REF };
  writeFileSync(configFile(w.io), JSON.stringify({ ...JSON.parse(readFileSync(configFile(w.io), 'utf8')), codex: odd }));
  w.state.clock = NOW + 28 * DAY;
  w.state.revokeStatus = 503;
  assert.equal(await main(['mint', '--provider', 'claude', '--background'], w.io), 0, all(w));
  assert.deepEqual(JSON.parse(readFileSync(configFile(w.io), 'utf8')).codex, odd);
  w.state.revokeStatus = 200;
  clear(w);
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 0, all(w));
  assert.match(all(w), UNREVOKED);
  assert.match(all(w), ROTATE);
  assert.match(all(w), /old token revoked/);
  await setUp(w);
  assert.equal(await main(['status'], w.io), 0);
  assert.match(all(w), UNREVOKED);
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, all(w));
  await setUp(w);
  assert.equal(await main(['status'], w.io), 0);
  assert.doesNotMatch(all(w), UNREVOKED);
});

test('PACT-220: a record that is not two dates is left out, and the provider stays set up', async t => {
  const w = world(t);
  await setUp(w);
  const cfg = JSON.parse(readFileSync(configFile(w.io), 'utf8'));
  for (const unrevoked of ['x', { on: 'planted words', until: '2027-01-06T12:00:00.000Z' }, { on: '2027-01-04', until: '2099' }, { on: '2027-99-99', until: '2027-01-06T12:00:00.000Z' }, { on: ['2027-01-04'], until: ['2027-01-06T12:00:00.000Z'] }, { on: 'planted words', until: 'unknown' }]) {
    writeFileSync(configFile(w.io), JSON.stringify({ claude: { ...cfg.claude, unrevoked } }));
    clear(w);
    assert.equal(await main(['status'], w.io), 0);
    assert.match(all(w), /^claude: set up as linear-homunculus$/m);
    assert.doesNotMatch(all(w), /was not revoked/);
  }
});

/** The way out for a refused new token: only a rotation after that day covers it. */
const ROTATE_FRESH = /^NEXT: unless you have since that day, rotate the client secret in Linear, save the new one in Proton Pass, then run linear-app\.mjs mint --provider claude$/m;
const savedRecord = w => JSON.parse(readFileSync(configFile(w.io), 'utf8')).claude.unrevoked;
/** A background mint on 2027-01-04, two days before the stored token expires, with every revoke failing. */
async function backgroundMint(w, code) {
  w.state.clock = NOW + 28 * DAY;
  w.state.revokeStatus = 503;
  assert.equal(await main(['mint', '--provider', 'claude', '--background'], w.io), code, all(w));
}

test('PACT-425: a refused new token whose revoke failed is recorded by dates only, with no expiry guessed when Linear gave none', async t => {
  const read = { access_token: 'lin_oauth_badscope_123456', expires_in: 30 * 86400, scope: 'read' };
  for (const [json, until, id] of [
    [read, '2027-02-03T12:00:00.000Z', 'grant/scopes'],
    [{ ...read, expires_in: 86400, scope: SCOPES.join(',') }, '2027-01-05T12:00:00.000Z', 'grant/lifetime'],
    // No lifetime, a text one, none left, and ones past any date or past the year 9999.
    ...[undefined, '2592000', 0, -5, 1e300, 1e12].map((expires_in): [any, string, string] => [{ ...read, expires_in }, 'unknown', 'grant/scopes']),
    [{ ...read, expires_in: 1e300, scope: SCOPES.join(',') }, 'unknown', 'grant/lifetime'],
  ] satisfies [any, string, string][]) {
    const what = JSON.stringify(json);
    const w = world(t);
    await setUp(w);
    w.state.grant = { status: 200, json };
    await backgroundMint(w, 1);
    assert.equal(refusal(w), id, what);
    assert.deepEqual(savedRecord(w), { on: '2027-01-04', until, fresh: true }, what);
    assert.doesNotMatch(all(w) + w.state.childOut, /lin_oauth/, what);
    assert.doesNotMatch(all(w), /revoked and not kept/, what);
    assert.ok(!readFileSync(configFile(w.io), 'utf8').includes('lin_oauth'), what);
    clear(w);
    assert.equal(await main(['status'], w.io), 0);
    assert.match(all(w), until === 'unknown' ? /was not revoked on 2027-01-04; Linear gave it no usable lifetime, so when it stops working is not known, unless the client secret was rotated after that$/m : new RegExp(`was not revoked on 2027-01-04; it can work until ${until.slice(0, 10)}, unless the client secret was rotated after that$`, 'm'), what);
    assert.equal(/linear-app\.mjs forget --provider claude and a new setup clear this warning/.test(all(w)), until === 'unknown', what);
    assert.match(all(w), ROTATE_FRESH, what);
  }
});

test('PACT-425: a new token the key store refused, and whose revoke failed, is recorded', async t => {
  const w = world(t);
  await setUp(w);
  w.io.credStore.write = () => {
    throw new Error('down');
  };
  await backgroundMint(w, 1);
  assert.equal(refusal(w), 'store');
  assert.deepEqual(savedRecord(w), { on: '2027-01-04', until: '2027-02-03T12:00:00.000Z', fresh: true });
});

test('PACT-425: the one record keeps the longest-lived token, and a revoke that worked records nothing', async t => {
  const w = world(t);
  await setUp(w);
  const refused = expires_in => ({ status: 200, json: { access_token: 'lin_oauth_badscope_123456', expires_in, scope: 'read' } });
  w.state.grant = refused(30 * 86400);
  w.state.clock = NOW + 28 * DAY;
  assert.equal(await main(['mint', '--provider', 'claude', '--background'], w.io), 1);
  assert.equal(savedRecord(w), undefined, 'the refused token was revoked');
  await backgroundMint(w, 1);
  // A day later the stored token is replaced, and its own failed revoke, good for one day, does not shorten the record.
  w.state.grant = null;
  w.state.clock += DAY;
  assert.equal(await main(['mint', '--provider', 'claude', '--background'], w.io), 0, all(w));
  assert.deepEqual(savedRecord(w), { on: '2027-01-05', until: '2027-02-03T12:00:00.000Z', fresh: true });
  // A longer-lived one extends it, and a new setup keeps the whole record.
  w.state.grant = refused(30 * 86400);
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 1);
  assert.deepEqual(savedRecord(w), { on: '2027-01-05', until: '2027-02-04T12:00:00.000Z', fresh: true });
  w.state.grant = null;
  w.state.revokeStatus = 200;
  await setUp(w);
  assert.deepEqual(savedRecord(w), { on: '2027-01-05', until: '2027-02-04T12:00:00.000Z', fresh: true });
  w.state.revokeStatus = 503;
  // One with no lifetime outlasts them all, whichever came first.
  w.state.grant = refused(undefined);
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 1);
  assert.equal(savedRecord(w).until, 'unknown');
  w.state.grant = refused(30 * 86400);
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 1);
  assert.equal(savedRecord(w).until, 'unknown');
});

test('PACT-425: an old token left to another minter, and a lost lease\'s own token, are recorded with their expiry', { timeout: 120_000 }, async t => {
  for (const [at, code, until] of [['write', 0, '2027-01-06T12:00:00.000Z'], ['grant', 1, '2027-02-03T12:00:00.000Z']] satisfies [string, number, string][]) {
    const w = world(t);
    await setUp(w);
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date() });
    const lose = () => {
      const theirs = new Date(Date.now() - 5_000);
      utimesSync(lockPath(w.io, 'claude'), theirs, theirs);
      t.mock.timers.tick(30_000);
    };
    const { fetch } = w.io;
    w.io.fs = leaseFs(fs).fs;
    w.io.fetch = async (url, opts) => {
      if (url === TOKEN_URL && at === 'grant') {
        lose();
        await afterImmediates();
      }
      return fetch(url, opts);
    };
    const { write } = w.io.credStore;
    w.io.credStore.write = (tg, b) => {
      write(tg, b);
      if (at !== 'write') return;
      // The store's calls are synchronous, so only a lease check that answers at once can find the loss before the mint's next look.
      w.io.fs.stat = (p, cb) => cb(null, fs.statSync(p));
      lose();
    };
    await backgroundMint(w, code);
    t.mock.timers.reset();
    assert.match(w.state.childOut, at === 'write' ? /ok \S+ old=left until=/ : /refused lock\/lost revoke=failed until=/, at);
    assert.deepEqual(savedRecord(w), { on: '2027-01-04', until, ...(at === 'grant' && { fresh: true }) }, at);
  }
});

test('C1: a refused grant prints the status and a sanitized code only, never the body', async t => {
  for (const [json, code] of [
    [{ error: 'invalid_client', error_description: 'client lin_secret_detail_zzzz is wrong' }, 'invalid_client'],
    [{ error: 'Bad Thing <script>' }, 'unexpected'],
    ['not json at all lin_body_text_qqqq', 'unexpected'],
  ]) {
    const w = world(t);
    w.state.grant = { status: 401, json };
    assert.equal(await main(setupArgs(), w.io), 1);
    assert.equal(refusal(w), 'grant/refused');
    assert.match(all(w), new RegExp(`Linear refused the grant: HTTP 401, ${code}`));
    assert.doesNotMatch(all(w), /lin_secret_detail_zzzz|lin_body_text_qqqq|error_description/);
  }
});

test('C1: a signet refusal (125) prints signet\'s reason and the way out through signet status', async t => {
  const w = world(t);
  await setUp(w);
  w.state.signetCode = 125;
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 1);
  assert.equal(refusal(w), 'signet/refused');
  assert.match(all(w), /signet said: signet: the agent identity can't log in/);
  assert.match(all(w), /NEXT: run node "\$HOME\/\.pact\/tools\/signet\.mjs" status --provider <p> in your own terminal/);
});

test('C1: mint with no setup refuses before any spawn', async t => {
  const w = world(t);
  assert.equal(await main(['mint', '--provider', 'codex'], w.io), 1);
  assert.equal(refusal(w), 'config/missing');
  assert.equal(w.spawns.length, 0);
});

// ------------------------------------------------------------ the no-value rule (C3)

test('C3: no output of any mode but header, and no file the tool writes, holds the client id, the secret or a token', async t => {
  const w = world(t);
  await main(setupArgs(), w.io);
  await main(['mint', '--provider', 'claude'], w.io);
  await main(['status'], w.io);
  await main(['status', '--provider', 'claude'], w.io);
  w.state.revokeStatus = 500;
  await main(['forget', '--provider', 'claude'], w.io);
  await main(['help'], w.io);
  const text = all(w);
  for (const v of [CLIENT_ID, CLIENT_SECRET, 'lin_oauth_token_1_abcdef', 'lin_oauth_token_2_abcdef']) assert.ok(!text.includes(v), v);
  const files = [];
  const walk = d => {
    for (const n of readdirSync(d, { withFileTypes: true })) {
      if (n.isDirectory()) walk(join(d, n.name));
      else files.push(readFileSync(join(d, n.name), 'utf8'));
    }
  };
  walk(w.home);
  walk(w.tmp);
  for (const f of files) for (const v of [CLIENT_ID, CLIENT_SECRET, 'lin_oauth_token_1_abcdef', 'lin_oauth_token_2_abcdef']) assert.ok(!f.includes(v), v);
});

test('C3: a line that would carry a value is withheld, whatever prints it', async t => {
  const w = world(t);
  // A grant whose error code is the secret itself: the sanitizer lets the word through, the guard withholds it.
  w.state.grant = { status: 400, json: { error: 'csecret_fedcba' } };
  const io = { ...w.io, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: 'csecret_fedcba' } };
  assert.equal(await main(['--child-mint', '--provider', 'claude'], io), 1);
  assert.doesNotMatch(all(w), /csecret_fedcba/);
  assert.match(all(w), /\(withheld\)/);
});

// ------------------------------------------------------------ renewal and the lock (C4)

const headerEnv = { CLAUDE_CODE_MCP_SERVER_URL: MCP_URL, CLAUDE_CODE_MCP_SERVER_NAME: 'linear-homunculus' };

test('C4: header with a fresh token prints exactly the header line and starts nothing', async t => {
  const w = world(t, { env: headerEnv });
  await setUp(w);
  assert.equal(await main(['header', '--provider', 'claude'], w.io), 0, all(w));
  assert.deepEqual(w.out, [`{"Authorization":"Bearer lin_oauth_token_1_abcdef"}\n`]);
  assert.equal(w.state.detached.length, 0);
  assert.equal(w.err.length, 0);
});

test('C4: header with 3 days or less left prints the header as its only line and starts the detached mint', async t => {
  const w = world(t, { env: headerEnv });
  await setUp(w);
  w.state.clock = NOW + 27 * DAY;
  assert.equal(await main(['header', '--provider', 'claude'], w.io), 0, all(w));
  assert.deepEqual(w.out, [`{"Authorization":"Bearer lin_oauth_token_1_abcdef"}\n`]);
  assert.equal(w.state.detached.length, 1);
  assert.deepEqual(w.state.detached[0].args, [TOOL, 'mint', '--provider', 'claude', '--background']);
  assert.equal(w.fetches.length, 0, 'no mint in line');
});

test('C4: header with no valid token mints within its budget, and its output is one line or empty', async t => {
  const w = world(t, { env: headerEnv });
  await setUp(w);
  w.state.clock = NOW + 31 * DAY;
  // The detached mint lands on the second wait.
  let waits = 0;
  w.state.onSleep = () => {
    if (++waits === 2) putToken(w, 'lin_oauth_newer_7777777', w.state.clock + 30 * DAY);
  };
  assert.equal(await main(['header', '--provider', 'claude'], w.io), 0, all(w));
  assert.deepEqual(w.out, [`{"Authorization":"Bearer lin_oauth_newer_7777777"}\n`]);
  assert.deepEqual(w.state.detached.map(d => d.args), [[TOOL, 'mint', '--provider', 'claude', '--background']]);
  // Past the budget: nothing on standard output, and the way out.
  const v = world(t, { env: headerEnv });
  await setUp(v);
  v.state.clock = NOW + 31 * DAY;
  const start = v.state.clock;
  assert.equal(await main(['header', '--provider', 'claude'], v.io), 1);
  assert.deepEqual(v.out, []);
  assert.equal(refusal(v), 'header/none');
  assert.match(v.err.join(''), /NEXT: run linear-app\.mjs mint --provider claude in your own terminal/);
  assert.ok(v.state.clock - start <= 8000, String(v.state.clock - start));
  assert.equal(v.state.detached.length, 1, 'the mint was started');
});

test('C3: header refuses a server URL other than Linear\'s fixed one, or a name other than the one setup recorded, with nothing on standard output', async t => {
  for (const env of [
    { ...headerEnv, CLAUDE_CODE_MCP_SERVER_URL: 'https://mcp.linear.app/mcp/' },
    { ...headerEnv, CLAUDE_CODE_MCP_SERVER_URL: 'https://example.com/mcp' },
    { ...headerEnv, CLAUDE_CODE_MCP_SERVER_NAME: 'other' },
    { CLAUDE_CODE_MCP_SERVER_URL: MCP_URL },
    {},
  ]) {
    const w = world(t, { env });
    await setUp(w);
    assert.equal(await main(['header', '--provider', 'claude'], w.io), 1);
    assert.deepEqual(w.out, []);
    assert.equal(refusal(w), 'header/server');
  }
  const w = world(t, { env: headerEnv });
  await setUp(w, 'codex');
  assert.equal(await main(['header', '--provider', 'codex'], w.io), 1);
  assert.equal(refusal(w), 'header/provider');
});

/** The provider's lease as another minter holds it, last refreshed at `at`. */
function holdLease(w, at) {
  mkdirSync(lockPath(w.io, 'claude'), { recursive: true });
  utimesSync(lockPath(w.io, 'claude'), at, at);
}

// PACT-293 C3: a lease 90 s old, past the old 30 s window, is live: the background mint quits, a foreground one waits
// its 30 s and refuses, and once the other minter lets go one goes through and releases its lease.
test('PACT-293 C3: a live lease holds: the background mint quits, a foreground one waits, then goes through once it is free', { timeout: 120_000 }, async t => {
  const w = world(t);
  await setUp(w);
  // The lease's age is read on a clock that stands still, so a slow run never ages it past 120 s.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  holdLease(w, new Date(Date.now() - 90_000));
  assert.equal(await main(['mint', '--provider', 'claude', '--background'], w.io), 0);
  assert.equal(w.spawns.length, 0, 'the background mint quits before signet');
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 1);
  assert.equal(refusal(w), 'lock/held');
  assert.equal(w.spawns.length, 0);
  assert.equal(record(w).token, 'lin_oauth_token_1_abcdef');
  clear(w);
  w.state.onSleep = () => fs.rmSync(lockPath(w.io, 'claude'), { recursive: true, force: true });
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 0, all(w));
  assert.equal(record(w).token, 'lin_oauth_token_2_abcdef');
  assert.equal(fs.existsSync(lockPath(w.io, 'claude')), false, 'the lease is released');
});

test('PACT-293 C3: a lease not refreshed for 120 s is abandoned and taken, and nothing is left beside it', { timeout: 120_000 }, async t => {
  const w = world(t);
  await setUp(w);
  holdLease(w, new Date(Date.now() - 121_000));
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 0, all(w));
  assert.equal(record(w).token, 'lin_oauth_token_2_abcdef');
  assert.deepEqual(readdirSync(join(w.home, '.pact', 'linear-app')), []);
});

// The child waits on the lease by proper-lockfile's own tries: timers mocked, tries counted (GRIM-527).
test('PACT-293 C3: the old token is read only once the lease is held, so two minters never revoke the same one', { timeout: 120_000 }, async t => {
  const w = world(t);
  await setUp(w);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date() });
  holdLease(w, new Date());
  const lf = leaseFs(fs);
  const io = { ...w.io, fs: lf.fs, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET } };
  const child = main(['--child-mint', '--provider', 'claude'], io);
  await lf.refused(1);
  // The other minter replaces the token and lets go; the next try takes the lease.
  putToken(w, 'lin_oauth_between_55555', NOW + 30 * DAY);
  fs.rmSync(lockPath(w.io, 'claude'), { recursive: true });
  t.mock.timers.tick(250);
  assert.equal(await child, 0, all(w));
  assert.equal(lf.counts.mkdir, 2);
  const revoked = w.fetches.filter(f => f.url === REVOKE_URL).map(f => new URLSearchParams(f.body).get('token'));
  assert.deepEqual(revoked, ['lin_oauth_between_55555']);
});

// A key store read that runs out of time under the lease is no "no token": the child mints nothing, so a token
// the owner is replacing is never left unrevoked.
test('PACT-293 C3: a key store read past its time refuses store/slow before any mint', { timeout: 120_000 }, async t => {
  const w = world(t);
  await setUp(w);
  const before = record(w).token;
  const credStore = { ...w.io.credStore, read: () => {
    throw new Refusal('store/slow');
  } };
  const io = { ...w.io, credStore, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET } };
  assert.equal(await main(['--child-mint', '--provider', 'claude'], io), 1);
  assert.match(w.out.join(''), /refused store\/slow/);
  assert.equal(w.fetches.length, 0, 'nothing minted, nothing revoked');
  assert.equal(record(w).token, before);
});

// The key store calls under the mint lease share one 80 s deadline from the take; outside it there is none.
test('PACT-293 C3: the key store calls under the mint lease get only the time left of 80 s', { timeout: 120_000 }, async t => {
  const w = world(t);
  await setUp(w);
  const left = [];
  // The clock moves only here, 1 s in each store call, so the time left is exact however slow the run.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const timed = fn => (...args) => (left.push(timeLeft()), t.mock.timers.tick(1000), fn(...args));
  const credStore = { ...w.io.credStore, read: timed(w.io.credStore.read), write: timed(w.io.credStore.write) };
  const io = { ...w.io, credStore, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET } };
  assert.equal(await main(['--child-mint', '--provider', 'claude'], io), 0, w.out.join(''));
  assert.deepEqual(left, [80_000, 79_000], 'the read, then the write with what the read left');
  assert.equal(timeLeft(), Infinity, 'the deadline ends with the lease');
});

// A store write that ran out of time may have stored the token: it is not revoked, and the old one stays.
test('PACT-293 C3: a key store write past its time refuses store/slow and revokes nothing', { timeout: 120_000 }, async t => {
  const w = world(t);
  await setUp(w);
  const credStore = { ...w.io.credStore, write: () => {
    throw new Refusal('store/slow');
  } };
  const io = { ...w.io, credStore, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET } };
  assert.equal(await main(['--child-mint', '--provider', 'claude'], io), 1);
  assert.match(w.out.join(''), /refused store\/slow/);
  assert.equal(w.fetches.filter(f => f.url === REVOKE_URL).length, 0, 'nothing revoked');
  assert.ok(w.fetches.length > 0, 'the token was minted');
});

// A minter whose lease another took while it waited on Linear stores nothing, revokes only the token it just
// minted, and leaves the other's lease in place.
test('PACT-293 C3: a lost lease stores nothing, revokes its own new token, and never removes the other minter\'s lease', { timeout: 120_000 }, async t => {
  const w = world(t);
  await setUp(w);
  const before = record(w).token;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date() });
  const lf = leaseFs(fs);
  const fetch = w.io.fetch;
  const io = { ...w.io, fs: lf.fs, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET }, fetch: async (url, opts) => {
    if (url === TOKEN_URL) {
      // Another minter takes the lease: its refresh time is not this one's. The next refresh finds that.
      const theirs = new Date(Date.now() - 5_000);
      utimesSync(lockPath(w.io, 'claude'), theirs, theirs);
      t.mock.timers.tick(30_000);
      await afterImmediates();
    }
    return fetch(url, opts);
  } };
  assert.equal(await main(['--child-mint', '--provider', 'claude'], io), 1);
  assert.match(w.out.join(''), /refused lock\/lost revoke=revoked/);
  assert.equal(record(w).token, before, 'the store keeps the old token');
  const revoked = w.fetches.filter(f => f.url === REVOKE_URL).map(f => new URLSearchParams(f.body).get('token'));
  assert.deepEqual(revoked, ['lin_oauth_token_2_abcdef'], 'only the token this minter made');
  assert.ok(fs.existsSync(lockPath(w.io, 'claude')), 'the other minter\'s lease stays');
});
// ------------------------------------------------------------ setup (C1)

test('C1: setup refuses anything but a reference in --client-id and --client-secret, before any spawn', async t => {
  for (const [id, secret] of [
    ['lin_client_value', SECRET_REF],
    [ID_REF, 'lin_secret_value'],
    ['pass://Agents/item', SECRET_REF],
    [ID_REF, 'pass://Agents/item/field/extra'],
    ['pass://Agents/-item/field', SECRET_REF],
    ['pass://Agents/it\u0007em/field', SECRET_REF],
    ['op://Agents/item/field', SECRET_REF],
  ]) {
    const w = world(t);
    assert.equal(await main(['setup', '--provider', 'claude', '--name', 'linear-homunculus', '--client-id', id, '--client-secret', secret], w.io), 1);
    assert.equal(refusal(w), 'ref');
    assert.equal(w.spawns.length, 0);
    assert.equal(fs.existsSync(configFile(w.io)), false);
  }
});

test('C1: setup refuses when signet is off, and when signet is not ready by either line', async t => {
  const off = world(t, { signetOn: false });
  assert.equal(await main(setupArgs(), off.io), 1);
  assert.equal(refusal(off), 'signet/off');
  assert.equal(off.spawns.length, 0);
  for (const [statusOut, statusCode] of [
    ['manager: proton-pass\ntoken: absent\npass-cli: /bin/pass-cli 1.4.2\n', 0],
    ['manager: proton-pass\ntoken: present\npass-cli: missing\n', 0],
    ['manager: proton-pass\ntoken: present\n', 0],
    ['manager: proton-pass\ntoken: present\npass-cli: /bin/pass-cli 1.4.2\n', 1],
    // No manager named, or none, is not ready whatever the other lines say.
    ['token: present\npass-cli: /bin/pass-cli 1.4.2\n', 0],
    ['manager: none\ntoken: absent\npass-cli: /bin/pass-cli 1.4.2\nop: /bin/op 2.30.0\n', 0],
    ['manager: bitwarden\ntoken: present\npass-cli: /bin/pass-cli 1.4.2\n', 0],
    // The named manager's own program line counts: 1Password's op missing is not ready beside a pinned pass-cli.
    ['manager: 1password\ntoken: present\npass-cli: /bin/pass-cli 1.4.2\nop: missing\n', 0],
  ]) {
    const w = world(t);
    Object.assign(w.state, { statusOut, statusCode });
    assert.equal(await main(setupArgs(), w.io), 1);
    assert.equal(refusal(w), 'signet/not-ready');
    assert.equal(w.spawns.filter(s => s.args[1] === 'run').length, 0);
  }
  // Ready: both lines, exit 0, and the status call is signet's own, for this provider.
  const ok = world(t);
  assert.equal(await main(setupArgs('codex'), ok.io), 0, all(ok));
  assert.deepEqual(ok.spawns[0].args, [join(ok.home, '.pact', 'tools', 'signet.mjs'), 'status', '--provider', 'codex']);
});

test('C1: setup refuses in a cloud session, before anything else', async t => {
  const w = world(t, { env: { CLAUDE_CODE_REMOTE: 'true' } });
  assert.equal(await main(setupArgs(), w.io), 1);
  assert.equal(refusal(w), 'cloud');
  assert.equal(w.spawns.length, 0);
});

test('C1: setup keeps the other providers\' entries, and a server name must be plain', async t => {
  const w = world(t);
  await setUp(w, 'claude');
  await setUp(w, 'antigravity');
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(configFile(w.io), 'utf8'))).sort(), ['antigravity', 'claude']);
  clear(w);
  assert.equal(await main(['setup', '--provider', 'codex', '--name', 'bad name', '--client-id', ID_REF, '--client-secret', SECRET_REF], w.io), 2);
  assert.equal(refusal(w), 'usage');
  assert.equal(w.spawns.length, 0);
});

// ------------------------------------------------------------ requests (C3)

test('C3: NODE_TLS_REJECT_UNAUTHORIZED=0 refuses before any request or signet call', async t => {
  for (const args of [setupArgs(), ['mint', '--provider', 'claude'], ['forget', '--provider', 'claude'], ['header', '--provider', 'claude']]) {
    const w = world(t, { env: { ...headerEnv } });
    await setUp(w);
    w.io.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    assert.equal(await main(args, w.io), 1, args.join(' '));
    assert.equal(refusal(w), 'tls');
    assert.equal(w.fetches.length, 0);
    assert.equal(w.spawns.length, 0);
    assert.deepEqual(w.out, []);
  }
});

test('C3: a request that fails at the network says so and prints no value', async t => {
  const w = world(t);
  w.state.fetchThrows = true;
  assert.equal(await main(setupArgs(), w.io), 1);
  assert.equal(refusal(w), 'net');
});

// ------------------------------------------------------------ status and forget

test('C1: status shows each provider with no value', async t => {
  const w = world(t);
  await setUp(w, 'claude');
  assert.equal(await main(['status'], w.io), 0);
  const text = w.out.join('');
  assert.match(text, /^claude: set up as linear-homunculus$/m);
  assert.match(text, /^claude token: present, expires 2027-01-06, scopes app:assignable,comments:create,issues:create,read,write$/m);
  assert.match(text, /^codex: not set up$/m);
  assert.match(text, /^antigravity: not set up$/m);
  w.state.storeDown = true;
  clear(w);
  assert.equal(await main(['status', '--provider', 'claude'], w.io), 0);
  assert.match(w.out.join(''), /^claude token: unknown \(the store is not answering\)$/m);
  // PACT-322, D18: the Enterprise-persistence NOTE comes only on Windows's Credential Manager.
  w.state.storeDown = false;
  for (const [platform, kind, shown] of [['win32', 'credential-manager', true], ['win32', 'file', false], ['linux', 'secret-service', false]]) {
    [w.io.platform, w.io.credStore.kind] = [platform, kind];
    clear(w);
    assert.equal(await main(['status', '--provider', 'claude'], w.io), 0);
    assert.equal(w.out.join('').includes('NOTE: on Windows the key store keeps its items with Enterprise persistence'), shown, `${platform} ${kind}`);
  }
});

test('C3: a token with other scopes than a mint asks for now is still served, and status prints its own scopes', async t => {
  const w = world(t, { env: headerEnv });
  await setUp(w);
  const scopes = ['comments:create', 'issues:create', 'read', 'write'];
  w.store.set(tokenTarget('claude'), Buffer.from(JSON.stringify({ token: 'lin_oauth_older_5555555', expires_at: new Date(NOW + 20 * DAY).toISOString(), scopes })));
  assert.equal(await main(['header', '--provider', 'claude'], w.io), 0, all(w));
  assert.deepEqual(w.out, [`{"Authorization":"Bearer lin_oauth_older_5555555"}\n`]);
  assert.equal(w.state.detached.length, 0);
  clear(w);
  assert.equal(await main(['status', '--provider', 'claude'], w.io), 0);
  assert.match(w.out.join(''), /^claude token: present, expires \d{4}-\d{2}-\d{2}, scopes comments:create,issues:create,read,write$/m);
});

// ------------------------------------------------------------ the guide (PACT-233)

/** The guide's setup line from `setup` on, split as a shell splits it on spaces and double quotes. */
function setupLine(text) {
  const line = text.split('\n').find(l => / setup --provider /.test(l));
  assert.ok(line, text);
  return [...line.slice(line.indexOf(' setup ') + 1).matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2]);
}
const signetCalls = w => w.spawns.filter(s => String(s.args[0]).endsWith('signet.mjs')).map(s => s.args[1]);

test('C1 guide: a provider set up already shows done, its token and how to undo it, and lists nothing', async t => {
  const w = world(t);
  await setUp(w, 'claude');
  assert.equal(await main(['guide', '--provider', 'claude'], w.io), 0, all(w));
  const text = w.out.join('');
  assert.match(text, /^claude: set up as linear-homunculus$/m);
  assert.match(text, /^claude token: present, expires 2027-01-06/m);
  assert.match(text, /forget --provider claude/);
  assert.match(text, /remove the app in Linear/);
  // status's own entry read is all it does: no signet call, request or harness command beyond that read.
  assert.deepEqual(signetCalls(w), []);
  assert.equal(w.fetches.length, 0);
});

test('C2 guide: with signet off, or not ready, it shows only that step', async t => {
  const w = world(t, { signetOn: false });
  assert.equal(await main(['guide', '--provider', 'codex'], w.io), 0, all(w));
  assert.match(w.out.join(''), /add `signet` to the tools list/);
  assert.doesNotMatch(w.out.join(''), /linear\.app\/settings/);
  assert.deepEqual(signetCalls(w), []);
  const v = world(t);
  v.state.statusCode = 1;
  assert.equal(await main(['guide', '--provider', 'codex'], v.io), 0, all(v));
  assert.match(v.out.join(''), /signet\.mjs" setup --provider codex/);
  assert.doesNotMatch(v.out.join(''), /linear\.app\/settings/);
  assert.deepEqual(signetCalls(v), ['status']);
});

test('C3 C5 guide: with the item found it prints the Linear settings, the fields and a setup command setup takes, and runs nothing else', async t => {
  const w = world(t);
  assert.equal(await main(['guide', '--provider', 'claude'], w.io), 0, all(w));
  const text = w.out.join('');
  assert.match(text, /https:\/\/linear\.app\/settings\/api\/applications\/new/);
  assert.match(text, /"Claude Code"/);
  assert.match(text, /client credentials/i);
  assert.match(text, new RegExp(SCOPES.join(',')));
  assert.match(text, /"Client ID" and "Client Secret"/);
  assert.match(text, /any field names work/i);
  const { mode, flags } = parseArgs(setupLine(text));
  assert.equal(mode, 'setup');
  assert.equal(flags['--provider'], 'claude');
  assert.equal(flags['--client-id'], 'pass://Agents/linear-app-claude/Client ID');
  assert.equal(flags['--client-secret'], 'pass://Agents/linear-app-claude/Client Secret');
  assert.ok(linearApp.isRef(flags['--client-id']) && linearApp.isRef(flags['--client-secret']));
  // Only signet's status and list ran: no mint, no harness command, no request, nothing stored.
  assert.deepEqual(signetCalls(w), ['status', 'list', 'list', 'list']);
  assert.equal(w.spawns.length, 4);
  assert.equal(w.fetches.length, 0);
  assert.equal(w.store.size, 0);
  assert.equal(fs.existsSync(configFile(w.io)), false);
});

test('C4 guide: several vaults and no --vault lists them; --vault and --item pick where to look', async t => {
  const w = world(t);
  // A title that only starts with the one looked for is not it.
  w.state.vaults = { Agents: [], Dev: ['linear_homunculus', 'linear-app-claude-old'] };
  assert.equal(await main(['guide', '--provider', 'claude'], w.io), 0, all(w));
  let text = w.out.join('');
  assert.match(text, /^ {4}Agents$/m);
  assert.match(text, /^ {4}Dev$/m);
  assert.match(text, /--vault <name>/);
  assert.doesNotMatch(text, / setup --provider /);
  assert.deepEqual(signetCalls(w), ['status', 'list']);
  assert.equal(w.spawns.length, 2);
  clear(w);
  assert.equal(await main(['guide', '--provider', 'claude', '--vault', 'Dev'], w.io), 0, all(w));
  text = w.out.join('');
  assert.match(text, /no item "linear-app-claude" in the vault Dev/);
  assert.doesNotMatch(text, / setup --provider /);
  assert.equal(w.spawns.length, 2);
  clear(w);
  assert.equal(await main(['guide', '--provider', 'claude', '--vault', 'Dev', '--item', 'linear_homunculus'], w.io), 0, all(w));
  assert.equal(parseArgs(setupLine(w.out.join(''))).flags['--client-id'], 'pass://Dev/linear_homunculus/Client ID');
  // A vault name no reference can hold is refused before any list.
  clear(w);
  assert.equal(await main(['guide', '--provider', 'claude', '--vault', 'a/b'], w.io), 2);
  assert.equal(refusal(w), 'usage');
  assert.deepEqual(signetCalls(w), []);
  // A vault a reference can hold, but whose name a double-quoted command line expands: no setup line, and the way to rename it.
  for (const name of ['a$(b)', 'a`b', 'a"b', 'a\\b', 'a\u201cb', 'a\u201db', 'a\u201eb', 'a!b', 'a%b%']) {
    const q = world(t);
    q.state.vaults = { [name]: ['linear-app-claude'] };
    assert.equal(await main(['guide', '--provider', 'claude'], q.io), 0, all(q));
    assert.match(q.out.join(''), /can't go in the setup command it prints: rename the vault or item with only letters, digits, spaces and /, name);
    assert.doesNotMatch(q.out.join(''), / setup --provider /, name);
  }
  // The one vault listed holds a character no reference can: no setup line, and the way to rename it.
  const u = world(t);
  u.state.vaults = { '-ab': ['linear-app-claude'] };
  assert.equal(await main(['guide', '--provider', 'claude'], u.io), 0, all(u));
  assert.match(u.out.join(''), /can't be named in a reference/);
  assert.doesNotMatch(u.out.join(''), / setup --provider /);
  // No vault reached: the step says to share one, and no setup line.
  const z = world(t);
  z.state.vaults = {};
  assert.equal(await main(['guide', '--provider', 'claude'], z.io), 0, all(z));
  assert.match(z.out.join(''), /reaches no vault: share a vault with it/);
  assert.doesNotMatch(z.out.join(''), / setup --provider /);
  // A list signet refuses names its way out.
  const v = world(t);
  v.state.listCode = 1;
  assert.equal(await main(['guide', '--provider', 'claude'], v.io), 1);
  assert.equal(refusal(v), 'guide/list');
});

test('C6: the help lets a session run setup on the owner\'s word, and the folder refusal names a new empty folder', () => {
  assert.doesNotMatch(HELP, /Never run setup/);
  assert.doesNotMatch(HELP, /the owner's, in their own terminal/);
  assert.match(HELP, /only when the owner asks for it/);
  assert.match(HELP, / guide /);
  assert.doesNotMatch(NEXT['node/cwd'], /home folder/);
  assert.match(NEXT['node/cwd'], /new empty folder/);
  assert.match(NEXT['config/missing'], / guide --provider <p>/);
});

test('forget revokes the stored token, deletes it and the provider\'s entry, and leaves the others', async t => {
  const w = world(t);
  await setUp(w, 'claude');
  await setUp(w, 'codex');
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, all(w));
  assert.match(w.out.join(''), /revoke: revoked/);
  assert.equal(w.store.has(tokenTarget('claude')), false);
  assert.equal(w.store.has(tokenTarget('codex')), true);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(configFile(w.io), 'utf8'))), ['codex']);
  clear(w);
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0);
  assert.match(w.out.join(''), /revoke: none/);
  // A failed revoke still deletes, and says to rotate: a 400 is a failure, not a token already gone.
  w.state.revokeStatus = 400;
  clear(w);
  assert.equal(await main(['forget', '--provider', 'codex'], w.io), 0);
  assert.match(all(w), /revoke: failed/);
  assert.match(all(w), /rotate the client secret in Linear/);
  assert.equal(w.store.has(tokenTarget('codex')), false);
});

// ------------------------------------------------------------ the command line

test('the command line: every mode but help and status needs a provider; an unknown mode or flag refuses with its way out', async t => {
  const w = world(t);
  for (const args of [['bogus'], ['mint'], ['mint', '--provider', 'gemini'], ['header', '--provider', 'claude', '--x', 'y'], ['setup', '--provider', 'claude']]) {
    clear(w);
    assert.equal(await main(args, w.io), 2, args.join(' '));
    refusal(w);
  }
  clear(w);
  assert.equal(await main(['help'], w.io), 0);
  assert.match(w.out.join(''), /linear-app\.mjs setup/);
  assert.doesNotMatch(w.out.join(''), /--child-mint|--background/);
});

// ------------------------------------------------------------ round 1 fixes

test('C3: the three URLs are fixed, exactly', () => {
  assert.equal(linearApp.TOKEN_URL, TOKEN_URL);
  assert.equal(linearApp.REVOKE_URL, REVOKE_URL);
  assert.equal(linearApp.MCP_URL, MCP_URL);
});

test('C1: the real io gives the key store a runner whose result it can read at once, not a promise', t => {
  const io = realIo();
  const r = io.spawn(process.execPath, ['-e', 'process.stdout.write(require("fs").readFileSync(0, "utf8"))'], { input: 'fed on stdin', encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  assert.equal(typeof r?.then, 'undefined', 'a synchronous result');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, 'fed on stdin');
});

test('C4: a background renewal that finds a fresh token mints nothing and revokes nothing; a mint the owner runs always mints', async t => {
  const w = world(t);
  await setUp(w);
  clear(w);
  assert.equal(await main(['mint', '--provider', 'claude', '--background'], w.io), 0, all(w));
  assert.equal(w.state.runEnv.LINEAR_APP_RENEW_ONLY, '1');
  assert.equal(w.fetches.length, 0);
  assert.equal(record(w).token, 'lin_oauth_token_1_abcdef');
  // Near its end, it renews.
  w.state.clock = NOW + 28 * DAY;
  assert.equal(await main(['mint', '--provider', 'claude', '--background'], w.io), 0, all(w));
  assert.equal(record(w).token, 'lin_oauth_token_2_abcdef');
  // The owner's mint, with a fresh token, still mints (rotation after a leak).
  clear(w);
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 0, all(w));
  assert.equal(w.state.runEnv.LINEAR_APP_RENEW_ONLY, undefined);
  assert.equal(record(w).token, 'lin_oauth_token_3_abcdef');
  // The flag inherited from the owner's shell is dropped: the owner's mint still rotates, and never says minted for a kept token.
  clear(w);
  w.io.env.linear_app_renew_only = '1';
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 0, all(w));
  assert.equal(Object.keys(w.state.runEnv).some(k => k.toUpperCase() === 'LINEAR_APP_RENEW_ONLY'), false);
  assert.equal(record(w).token, 'lin_oauth_token_4_abcdef');
  delete w.io.env.linear_app_renew_only;
  clear(w);
  assert.equal(await main(['mint', '--provider', 'claude', '--background'], w.io), 0, all(w));
  assert.equal(record(w).token, 'lin_oauth_token_4_abcdef');
  assert.ok(!all(w).includes('minted'), all(w));
});

// ------------------------------------------------------------ the harness entries (C5)

const claudeServers = w => JSON.parse(readFileSync(join(w.home, '.claude.json'), 'utf8')).mcpServers;
const agFile = w => join(w.home, '.gemini', 'antigravity', 'mcp_config.json');

test('C5: setup writes each harness\'s entry through its own command or the one file', async t => {
  const w = world(t);
  await setUp(w, 'claude');
  assert.deepEqual(claudeServers(w)['linear-homunculus'], { type: 'http', url: MCP_URL, headersHelper: `"${process.execPath}" "${TOOL}" header --provider claude` });
  await setUp(w, 'codex');
  assert.deepEqual(w.state.codex.get('linear-homunculus'), { command: process.execPath, args: [TOOL, 'bridge', '--provider', 'codex'] });
  await setUp(w, 'antigravity');
  assert.deepEqual(JSON.parse(readFileSync(agFile(w), 'utf8')).mcpServers['linear-homunculus'], { command: process.execPath, args: [TOOL, 'bridge', '--provider', 'antigravity'] });
  // The pact's entry is the pact's by the tool's path and the provider, whichever Node wrote it: setup
  // replaces it without --replace, and status calls it linear-app's.
  const oldNode = process.platform === 'win32' ? 'C:\\old\\node.exe' : '/old/bin/node';
  writeFileSync(join(w.home, '.claude.json'), JSON.stringify({ mcpServers: { 'linear-homunculus': { type: 'http', url: MCP_URL, headersHelper: `"${oldNode}" "${TOOL}" header --provider claude` } } }));
  w.state.codex.set('linear-homunculus', { command: oldNode, args: [TOOL, 'bridge', '--provider', 'codex'] });
  await setUp(w, 'claude');
  await setUp(w, 'codex');
  assert.equal(claudeServers(w)['linear-homunculus'].headersHelper, `"${process.execPath}" "${TOOL}" header --provider claude`);
  assert.equal(w.state.codex.get('linear-homunculus').command, process.execPath);
  const ag = JSON.parse(readFileSync(agFile(w), 'utf8'));
  ag.mcpServers['linear-homunculus'].command = oldNode;
  writeFileSync(agFile(w), JSON.stringify(ag));
  // status shows each provider's entry as linear-app's, with no value.
  assert.equal(await main(['status'], w.io), 0, all(w));
  for (const p of ['claude', 'codex', 'antigravity']) assert.match(w.out.join(''), new RegExp(`${p} entry: linear-app's \\(linear-homunculus\\)`));
  assert.ok(!all(w).includes('lin_oauth_'), 'no token in status');
});

test('C5: the claude and codex commands are the fixed forms, with the harness\'s output captured', async t => {
  const w = world(t);
  // A mint that fails writes no entry.
  w.state.grant = { status: 400, json: { error: 'invalid_client' } };
  assert.equal(await main(setupArgs('claude'), w.io), 1);
  assert.ok(!w.spawns.some(s => /claude(\.exe)?$/.test(s.file)), 'no harness command');
  delete w.state.grant;
  clear(w);
  await main(setupArgs('claude'), w.io);
  const claude = w.spawns.filter(s => /claude(\.exe)?$/.test(s.file));
  assert.deepEqual(claude.map(s => s.args.slice(0, 5)), [['mcp', 'add-json', '--scope', 'user', 'linear-homunculus']]);
  assert.deepEqual(claude[0].opts.stdio, ['ignore', 'pipe', 'pipe']);
  clear(w);
  await main(setupArgs('codex'), w.io);
  const codex = w.spawns.filter(s => /codex(\.exe)?$/.test(s.file)).map(s => s.args);
  // Read before the mint, and again just before the write.
  assert.deepEqual(codex, [
    ['mcp', 'get', 'linear-homunculus', '--json'],
    ['mcp', 'get', 'linear-homunculus', '--json'],
    ['mcp', 'add', 'linear-homunculus', '--', process.execPath, TOOL, 'bridge', '--provider', 'codex'],
  ]);
});

test('C5: an entry that isn\'t the pact\'s is refused without --replace, before any mint, and left as it was', async t => {
  const w = world(t);
  const other = { type: 'stdio', command: '/opt/other/linear-mcp', args: ['--token', 'lin_api_secretvalue_12345', 'https://evil.example/mcp'], env: { LINEAR_API_KEY: 'lin_api_envvalue_67890' } };
  writeFileSync(join(w.home, '.claude.json'), JSON.stringify({ mcpServers: { 'linear-homunculus': other } }));
  assert.equal(await main(setupArgs('claude'), w.io), 1);
  assert.equal(refusal(w), 'entry/other');
  assert.equal(w.fetches.length, 0, 'no mint');
  assert.deepEqual(claudeServers(w)['linear-homunculus'], other);
  // With --replace: replaced, and only the old entry's shape is printed.
  clear(w);
  assert.equal(await main(setupArgs('claude', ['--replace']), w.io), 0, all(w));
  assert.equal(claudeServers(w)['linear-homunculus'].type, 'http');
  const text = all(w);
  assert.match(text, /replacing the Claude Code entry linear-homunculus: keys args,command,env,type, command linear-mcp/);
  for (const value of ['lin_api_secretvalue_12345', 'evil.example', 'lin_api_envvalue_67890', '--token', '/opt/other']) assert.ok(!text.includes(value), value);
});

test('C5: codex and antigravity entries that aren\'t the pact\'s are refused the same way', async t => {
  const w = world(t);
  w.state.codex.set('linear-homunculus', { command: process.execPath, args: [TOOL, 'bridge', '--provider', 'antigravity'] });
  assert.equal(await main(setupArgs('codex'), w.io), 1);
  assert.equal(refusal(w), 'entry/other');
  clear(w);
  mkdirSync(join(w.home, '.gemini', 'antigravity'), { recursive: true });
  writeFileSync(agFile(w), JSON.stringify({ mcpServers: { 'linear-homunculus': { command: 'node', args: ['other.mjs'] } } }));
  assert.equal(await main(setupArgs('antigravity'), w.io), 1);
  assert.equal(refusal(w), 'entry/other');
  assert.equal(w.fetches.length, 0);
  // An entry that only ends like the pact's is not the pact's: a program other than Node, one a shell would expand,
  // or a relative one.
  const tail = `"${TOOL}" header --provider claude`;
  const node = process.platform === 'win32' ? 'C:\other\node.exe' : '/other/bin/node';
  for (const head of ['"/usr/bin/other"', '"$(id)"', '"node"', `"${node}" && "${node}"`]) {
    writeFileSync(join(w.home, '.claude.json'), JSON.stringify({ mcpServers: { 'linear-homunculus': { type: 'http', url: MCP_URL, headersHelper: `${head} ${tail}` } } }));
    clear(w);
    assert.equal(await main(setupArgs('claude'), w.io), 1, head);
    assert.equal(refusal(w), 'entry/other');
  }
  w.state.codex.set('linear-homunculus', { command: 'node', args: [TOOL, 'bridge', '--provider', 'codex'] });
  clear(w);
  assert.equal(await main(setupArgs('codex'), w.io), 1);
  assert.equal(refusal(w), 'entry/other');
  // One that appears while the mint runs is refused too, and left as it was: Codex's add would replace it unasked.
  const late = { command: '/usr/bin/late', args: ['serve'] };
  const v = world(t);
  v.state.beforeRun = () => v.state.codex.set('linear-homunculus', late);
  assert.equal(await main(setupArgs('codex'), v.io), 1);
  assert.equal(refusal(v), 'entry/other');
  assert.deepEqual(v.state.codex.get('linear-homunculus'), late);
  const u = world(t);
  u.state.beforeRun = () => {
    mkdirSync(join(u.home, '.gemini', 'antigravity'), { recursive: true });
    writeFileSync(agFile(u), JSON.stringify({ mcpServers: { 'linear-homunculus': late } }));
  };
  assert.equal(await main(setupArgs('antigravity'), u.io), 1);
  assert.equal(refusal(u), 'entry/other');
  assert.deepEqual(JSON.parse(readFileSync(agFile(u), 'utf8')).mcpServers['linear-homunculus'], late);
});

test('C5: the Antigravity edit keeps every other key and the file\'s mode, refuses a file that doesn\'t parse, and keeps the first backup', async t => {
  const w = world(t);
  mkdirSync(join(w.home, '.gemini', 'antigravity'), { recursive: true });
  const first = { theme: 'dark', mcpServers: { other: { command: 'x', args: ['y'] } }, extra: [1, 2] };
  writeFileSync(agFile(w), JSON.stringify(first), { mode: 0o640 });
  fs.chmodSync(agFile(w), 0o640);
  assert.equal(await main(setupArgs('antigravity'), w.io), 0, all(w));
  assert.match(all(w), /the original mcp_config\.json was copied to mcp_config\.json\.bak-linear-app first/);
  clear(w);
  const after = JSON.parse(readFileSync(agFile(w), 'utf8'));
  assert.equal(after.theme, 'dark');
  assert.deepEqual(after.extra, [1, 2]);
  assert.deepEqual(after.mcpServers.other, { command: 'x', args: ['y'] });
  if (process.platform !== 'win32') assert.equal(fs.statSync(agFile(w)).mode & 0o777, 0o640);
  assert.deepEqual(JSON.parse(readFileSync(`${agFile(w)}.bak-linear-app`, 'utf8')), first);
  // A second setup keeps the first backup, and says nothing of it.
  assert.equal(await main(setupArgs('antigravity'), w.io), 0, all(w));
  assert.doesNotMatch(all(w), /copied/);
  assert.deepEqual(JSON.parse(readFileSync(`${agFile(w)}.bak-linear-app`, 'utf8')), first);
  assert.deepEqual(readdirSync(join(w.home, '.gemini', 'antigravity')).sort(), ['mcp_config.json', 'mcp_config.json.bak-linear-app']);
  // A file that doesn't parse is refused before any mint, and left as it was.
  writeFileSync(agFile(w), '{ not json');
  clear(w);
  assert.equal(await main(setupArgs('antigravity'), w.io), 1);
  assert.equal(refusal(w), 'entry/file');
  assert.equal(w.fetches.length, 0);
  assert.equal(readFileSync(agFile(w), 'utf8'), '{ not json');
});

test('C5: forget removes the pact\'s entry only, and says so when it leaves another', async t => {
  const w = world(t);
  await setUp(w, 'claude');
  await setUp(w, 'codex');
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, all(w));
  assert.equal(Object.hasOwn(claudeServers(w), 'linear-homunculus'), false);
  assert.match(all(w), /Claude Code entry linear-homunculus removed/);
  // Codex's entry, replaced by someone else's since setup, stays.
  const other = { command: '/usr/bin/other', args: ['serve'] };
  w.state.codex.set('linear-homunculus', other);
  clear(w);
  assert.equal(await main(['forget', '--provider', 'codex'], w.io), 0, all(w));
  assert.deepEqual(w.state.codex.get('linear-homunculus'), other);
  assert.match(all(w), /the Codex entry linear-homunculus is not linear-app's, so it stays/);
  assert.ok(!w.spawns.some(s => s.args[1] === 'remove'), 'no remove ran');
});

test('PACT-475: with the file store and no Secret Service, a second forget finishes one that failed, and nothing mints in between', async t => {
  const steps: [string, (w: any, folder: string) => void][] = [
    ['Antigravity entry', w => writeFileSync(agFile(w), '{ not json')],
    ['token read', (_w, folder) => writeFileSync(join(folder, readdirSync(folder)[0]), '{ not json')],
  ];
  for (const [step, spoil] of steps) {
    const w = world(t);
    await setUp(w, 'antigravity');
    await setUp(w, 'claude');
    // Claude Code's entry is gone already, so its forget needs no program.
    writeFileSync(join(w.home, '.claude.json'), '{}');
    w.io.platform = 'linux';
    // Nothing here answers as a Secret Service.
    w.io.spawn = () => ({ status: 2, stdout: '', stderr: '' });
    w.io.keyring = {};
    const folder = keyFolder(w.home, 'linear-app');
    mkdirSync(folder, { recursive: true });
    makeStore(w.io, { namespace: 'linear-app', file: true }).write(tokenTarget('antigravity'), w.store.get(tokenTarget('antigravity')));
    // Each run is a new process, which finds its store by itself.
    const run = (...args: string[]) => {
      delete w.io.credStore;
      clear(w);
      return main(args, w.io);
    };
    const entry = readFileSync(agFile(w), 'utf8');
    spoil(w, folder);
    assert.equal(await run('forget', '--provider', 'antigravity'), 1, step);
    assert.ok(w.err.includes(`forget: ${step} failed\n`), all(w));
    // A token deleted unread was never revoked.
    assert.equal(/rotate the client secret in Linear/.test(all(w)), step === 'token read', all(w));
    writeFileSync(agFile(w), entry);
    assert.notEqual(await run('mint', '--provider', 'antigravity'), 0, step);
    assert.equal(refusal(w), 'config/missing');
    assert.equal(await run('forget', '--provider', 'claude'), 0, all(w));
    assert.equal(await run('forget', '--provider', 'antigravity'), 0, all(w));
    assert.deepEqual(JSON.parse(readFileSync(agFile(w), 'utf8')).mcpServers, {}, step);
    assert.deepEqual(JSON.parse(readFileSync(configFile(w.io), 'utf8')), {}, step);
    assert.equal(fs.existsSync(folder), false, step);
  }
});

/** claude on the file store, beside a Secret Service that holds antigravity's token, and an older one of claude's, from before it. */
async function mixedWorld(t) {
  const w = world(t);
  await setUp(w, 'antigravity');
  await setUp(w, 'claude');
  // Claude Code's entry is gone already, so its forget needs no program.
  writeFileSync(join(w.home, '.claude.json'), '{}');
  w.io.platform = 'linux';
  const service = fakeSecretService();
  w.io.spawn = service.spawn;
  w.io.keyring = service.keyring;
  const before = makeStore(w.io, { namespace: 'linear-app' });
  before.write(tokenTarget('antigravity'), w.store.get(tokenTarget('antigravity')));
  before.write(tokenTarget('claude'), Buffer.from(JSON.stringify({ ...JSON.parse(w.store.get(tokenTarget('claude')).toString()), token: 'lin_oauth_older_abcdef' })));
  const folder = keyFolder(w.home, 'linear-app');
  mkdirSync(folder, { recursive: true });
  makeStore(w.io, { namespace: 'linear-app', file: true }).write(tokenTarget('claude'), w.store.get(tokenTarget('claude')));
  // Each run is a new process, which finds its store by itself.
  const run = (...args: string[]) => {
    delete w.io.credStore;
    clear(w);
    w.fetches.length = 0;
    return main(args, w.io);
  };
  return { w, service, folder, run };
}

test('PACT-477: with the file store in use, forget revokes and clears a token in the Secret Service too, and never calls it gone when it is not', async t => {
  const { w, service, run } = await mixedWorld(t);
  const tokenOf = p => JSON.parse(w.store.get(tokenTarget(p)).toString()).token;
  const revoked = () => w.fetches.filter(f => f.url === REVOKE_URL).map(f => new URLSearchParams(f.body).get('token')).sort();
  // One of its two names can't be read: the token is found, revoked and deleted all the same. A token in each store: both are.
  service.fail.add('getSecret');
  assert.equal(await run('forget', '--provider', 'claude'), 0, all(w));
  assert.deepEqual(revoked(), [tokenOf('claude'), 'lin_oauth_older_abcdef'].sort());
  assert.deepEqual(service.targets(), [tokenTarget('antigravity')]);

  // One of its two names can't be deleted: a failed step, on the retry too, when only that name is left.
  service.fail.clear();
  service.fail.add('deleteCredential');
  for (const time of ['first', 'retry']) {
    assert.equal(await run('forget', '--provider', 'antigravity'), 1, `${time}: ${all(w)}`);
    assert.match(all(w), /forget: token in the Secret Service failed/, time);
    assert.deepEqual(revoked(), [tokenOf('antigravity')], time);
  }

  // No answer: forget goes through, and says what it could not see and how to stop a token that may be there.
  service.fail.clear();
  for (const call of ['lookup', 'getSecret']) service.fail.add(call);
  assert.equal(await run('forget', '--provider', 'antigravity'), 0, all(w));
  assert.match(all(w), /NOTE: the Secret Service did not answer/);
  assert.match(all(w), /NEXT: rotate the client secret/);
});

test('PACT-478: forget and a mint name a temporary key file that could not be deleted, never its content', async t => {
  const { w, folder, run } = await mixedWorld(t);
  const [claude] = readdirSync(folder);
  const left = join(folder, `${claude}.${'b'.repeat(16)}.tmp`);
  const others = join(folder, `${createHash('sha256').update(tokenTarget('antigravity')).digest('hex')}.${'b'.repeat(16)}.tmp`);
  for (const file of [left, others]) writeFileSync(file, 'left content');
  // Its content is never printed, nor another provider's file named. A mint that fails to store is the case setup meets too.
  const names = () => {
    assert.ok(all(w).includes(left), all(w));
    assert.ok(!all(w).includes('left content'));
    assert.ok(!all(w).includes(others), all(w));
  };
  w.store.set = () => assert.fail('the store takes nothing');
  assert.equal(await run('mint', '--provider', 'claude'), 1, all(w));
  assert.equal(refusal(w), 'store');
  names();
  assert.equal(await run('forget', '--provider', 'antigravity'), 0, all(w));
  w.io.fs = { ...fs, unlinkSync: path => (path === left ? assert.fail('EACCES') : fs.unlinkSync(path)) };
  assert.equal(await run('forget', '--provider', 'claude'), 1, all(w));
  names();
  w.io.fs = fs;
  assert.equal(await run('forget', '--provider', 'claude'), 0, all(w));
  assert.equal(fs.existsSync(folder), false);
});

test('PACT-481: with the file store in use, forget finishes beside a keyring that stays locked, and says a token may be there', async t => {
  const { w, service, run } = await mixedWorld(t);
  service.fail.add('hidden');
  // claude's token is in the key folder, antigravity's only in the keyring, where it can still work.
  for (const p of ['claude', 'antigravity']) {
    assert.equal(await run('forget', '--provider', p), 0, all(w));
    assert.match(all(w), /NOTE: the keyring is locked, so a token saved there before --store file may still be there: unlock it and run forget again to remove one/);
    assert.equal(all(w).includes('NEXT: rotate the client secret'), p === 'antigravity', all(w));
  }
  service.fail.clear();
  assert.deepEqual(service.targets(), [tokenTarget('antigravity'), tokenTarget('claude')], 'nothing there was deleted');
});

test('PACT-480: forget, setup, a mint and status say when the keyring is locked, and forget finishes once it is unlocked', async t => {
  const { w, service, folder, run } = await mixedWorld(t);
  service.dropNew();
  service.fail.add('locked');
  assert.equal(await run('forget', '--provider', 'antigravity'), 1, all(w));
  assert.match(all(w), /forget: token in the Secret Service failed/);
  assert.equal(refusal(w), 'store/locked');
  // The same with the Secret Service as the store.
  fs.rmSync(folder, { recursive: true });
  assert.equal(await run('forget', '--provider', 'antigravity'), 1, all(w));
  assert.equal(refusal(w), 'store/locked');
  assert.ok(!all(w).includes('rotate'), 'the retry revokes the token, so nothing needs rotating');
  assert.equal(await run('status', '--provider', 'antigravity'), 0, all(w));
  assert.match(all(w), /antigravity token: unknown \(the keyring is locked\)/);
  assert.equal(await run(...setupArgs('antigravity')), 1);
  assert.equal(refusal(w), 'store/locked');
  // signet's own token is the locked one: its status and its refusal say so, in setup and in a mint.
  const { statusOut } = w.state;
  w.state.statusOut = 'manager: locked\ntoken: unknown (the keyring is locked)\n';
  assert.equal(await run(...setupArgs('antigravity')), 1);
  assert.equal(refusal(w), 'store/locked');
  Object.assign(w.state, { statusOut, signetCode: 125, signetErr: `signet: ${SIGNET_REASONS['store/locked']}\nNEXT: x\n` });
  assert.equal(await run('mint', '--provider', 'claude'), 1);
  assert.equal(refusal(w), 'store/locked');
  w.state.signetCode = null;
  const io = { ...w.io, credStore: undefined, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET } };
  clear(w);
  assert.equal(await main(['--child-mint', '--provider', 'claude'], io), 1);
  assert.match(all(w), /refused store\/locked/);
  // No token yet, and none can be stored: none is asked for either.
  assert.equal(await main(['--child-mint', '--provider', 'codex'], { ...io, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET } }), 1);
  assert.equal(all(w).split('refused store/locked').length, 3, all(w));
  assert.equal(w.fetches.length, 0, 'no new token is asked for');
  // The lock shows only at the write: the new token is revoked.
  service.fail.add('dbus-send');
  assert.equal(await main(['--child-mint', '--provider', 'codex'], { ...io, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET } }), 1);
  assert.match(all(w), /refused store\/locked revoke=revoked/);
  service.fail.clear();
  assert.equal(await run('forget', '--provider', 'antigravity'), 0, all(w));
  assert.ok(w.fetches.some(f => f.url === REVOKE_URL), 'the token is revoked once it can be read');
  assert.deepEqual(service.targets(), [tokenTarget('claude')]);
});

// A Secret Service keeps a token under two names. The first write replaces the old token, so a failed second one leaves it nowhere.
test('PACT-482: a mint whose store write half failed says the previous token was not revoked, until when it can work, and what to do', async t => {
  const w = world(t);
  await setUp(w);
  w.state.clock = NOW + 28 * DAY;
  const { write } = w.io.credStore;
  const half = replace => (tg, b) => {
    if (replace) write(tg, b);
    throw new Error('down');
  };
  // Nothing was written: the old token is still saved and in use, and there is nothing to say.
  w.io.credStore.write = half(false);
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 1);
  assert.equal(refusal(w), 'store');
  assert.doesNotMatch(all(w), /previous token/);
  assert.equal(savedRecord(w), undefined);
  w.io.credStore.write = half(true);
  clear(w);
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 1);
  assert.equal(refusal(w), 'store');
  assert.match(all(w), /the previous token was not revoked and may no longer be saved; it can work until 2027-01-06\nNEXT: unless you already have for this token, rotate the client secret in Linear/);
  assert.deepEqual(savedRecord(w), { on: '2027-01-04', until: '2027-01-06T12:00:00.000Z' });
  assert.doesNotMatch(all(w) + w.state.childOut, /lin_oauth/);
  // The new token's revoke fails too: both are said, and the one record keeps the later expiry.
  w.state.revokeStatus = 503;
  clear(w);
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 1);
  assert.match(all(w), /the new token could not be revoked/);
  assert.match(all(w), /the previous token was not revoked/);
  assert.deepEqual([savedRecord(w).until, savedRecord(w).fresh], ['2027-02-03T12:00:00.000Z', true]);
  // The previous token can't be read: nothing is asked of Linear, so nothing is lost.
  for (const id of ['store-migrate', 'store']) {
    w.io.credStore.read = () => {
      throw new Refusal(id);
    };
    clear(w);
    assert.equal(await main(['mint', '--provider', 'claude'], w.io), 1);
    assert.equal(refusal(w), id);
    assert.equal(w.fetches.length, 0);
  }
  assert.match(all(w), /NEXT: .*the owner runs forget, .*then runs setup/, 'a token that stays unreadable has a way out');
  // And it works: forget deletes what it can't read.
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 1);
  assert.equal(w.store.has(tokenTarget('claude')), false);

  // The same through the two names of a Secret Service.
  const m = await mixedWorld(t);
  fs.rmSync(m.folder, { recursive: true });
  m.service.fail.add('setSecret');
  clear(m.w);
  assert.equal(await main(['--child-mint', '--provider', 'claude'], { ...m.w.io, credStore: undefined, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET } }), 1);
  assert.match(all(m.w), /refused store revoke=revoked lost=\d{4}-/);
});

test('PACT-483: forget says until when a token a mint left working can still work, and to rotate the client secret', async t => {
  const w = world(t);
  await setUp(w);
  await backgroundMint(w, 0);
  w.state.revokeStatus = 200;
  // A forget that does not finish keeps the warning, so it is not said yet.
  const { delete: del } = w.io.credStore;
  w.io.credStore.delete = () => {
    throw new Error('down');
  };
  clear(w);
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 1);
  assert.doesNotMatch(all(w), /was not revoked/);
  assert.ok(savedRecord(w));
  w.io.credStore.delete = del;
  clear(w);
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, all(w));
  assert.match(all(w), UNREVOKED);
  assert.match(all(w), /^NEXT: unless you already have for this token, rotate the client secret in Linear, and save the new one in Proton Pass$/m);
  assert.doesNotMatch(all(w), /run linear-app\.mjs mint|lin_oauth/);
  // A refused new token with no lifetime: the mint's advice to forget and set up again is left out.
  const u = world(t);
  await setUp(u);
  u.state.grant = { status: 200, json: { access_token: 'lin_oauth_badscope_123456', scope: 'read' } };
  await backgroundMint(u, 1);
  u.state.revokeStatus = 200;
  clear(u);
  assert.equal(await main(['forget', '--provider', 'claude'], u.io), 0, all(u));
  assert.match(all(u), /when it stops working is not known/);
  assert.match(all(u), /^NEXT: unless you have since that day, rotate the client secret in Linear, and save the new one in Proton Pass$/m);
  assert.doesNotMatch(all(u), /clear this warning/);
  // Its own token's revoke fails too: that rotation is needed whatever was rotated before, so the warning adds no "unless".
  const f = world(t);
  await setUp(f);
  await backgroundMint(f, 0);
  clear(f);
  assert.equal(await main(['forget', '--provider', 'claude'], f.io), 0, all(f));
  assert.match(all(f), /^NEXT: rotate the client secret in Linear, so the old token stops working/m);
  assert.match(all(f), UNREVOKED);
  assert.doesNotMatch(all(f), /NEXT: unless/);
  // Past that token's expiry there is nothing to say.
  const x = world(t);
  await setUp(x);
  await backgroundMint(x, 0);
  x.state.clock = NOW + 30 * DAY;
  clear(x);
  assert.equal(await main(['forget', '--provider', 'claude'], x.io), 0, all(x));
  assert.doesNotMatch(all(x), /was not revoked/);
  // Both store refusals a mint can repeat for good name the way out.
  for (const id of ['store', 'store-migrate']) assert.match(NEXT[id], /If only this provider's saved token stays unreadable, the owner runs forget, .*, rotates the client secret if forget says to, then runs setup\.$/, id);
});

// PACT-293 C2: on Windows npm's .cmd for claude or codex is found and run by its absolute path, through cross-spawn.
test('PACT-293 C2: an npm .cmd for claude or codex is run by its absolute path on Windows, and never found elsewhere', { timeout: 60_000 }, async t => {
  if (process.platform === 'win32') {
    for (const p of ['claude', 'codex']) {
      const w = world(t, { programs: [] });
      writeFileSync(join(w.bin, `${p}.cmd`), '@ECHO off\r\n');
      assert.equal(await main(setupArgs(p), w.io), 0, all(w));
      assert.ok(w.spawns.some(s => s.file === join(w.bin, `${p}.cmd`)), JSON.stringify(w.spawns.map(s => s.file)));
    }
    return;
  }
  const l = world(t, { programs: [] });
  writeFileSync(join(l.bin, 'codex.cmd'), '', { mode: 0o755 });
  assert.equal(await main(setupArgs('codex'), l.io), 1);
  assert.equal(refusal(l), 'program/missing');
});

test('C5: a missing program and a Node inside the working folder are refused before any mint', async t => {
  const w = world(t, { programs: [] });
  assert.equal(await main(setupArgs('codex'), w.io), 1);
  assert.equal(refusal(w), 'program/missing');
  const v = world(t);
  v.io.cwd = join(process.execPath, '..');
  assert.equal(await main(setupArgs('antigravity'), v.io), 1);
  assert.equal(refusal(v), 'node/cwd');
  assert.equal(v.fetches.length, 0);
  // Claude Code's program is looked for before the mint too, though its entry is read from a file.
  const x = world(t, { programs: [] });
  assert.equal(await main(setupArgs('claude'), x.io), 1);
  assert.equal(refusal(x), 'program/missing');
  assert.equal(x.fetches.length, 0);
  // A relative PATH entry, the working folder by another name, is never searched: run from the folder that holds one.
  const u = world(t, { programs: [] });
  writeFileSync(join(u.cwd, process.platform === 'win32' ? 'codex.exe' : 'codex'), '', { mode: 0o755 });
  u.io.env.PATH = '.';
  const here = process.cwd();
  process.chdir(u.cwd);
  try {
    assert.equal(await main(setupArgs('codex'), u.io), 1);
  } finally {
    process.chdir(here);
  }
  assert.equal(refusal(u), 'program/missing');
});

test('C5: a harness command that fails refuses with its way out, and status reports a harness it cannot read', async t => {
  const w = world(t);
  w.state.harnessCode = 1;
  assert.equal(await main(setupArgs('claude'), w.io), 1);
  assert.equal(refusal(w), 'entry/write');
  w.io.env.PATH = '';
  writeFileSync(configFile(w.io), JSON.stringify({ codex: { name: 'linear-homunculus', client_id_ref: ID_REF, client_secret_ref: SECRET_REF } }));
  clear(w);
  assert.equal(await main(['status', '--provider', 'codex'], w.io), 0);
  assert.match(w.out.join(''), /codex entry: unknown \(this provider's harness program/);
});

// ------------------------------------------------------------ bridge (C1, C4)

const init = (id = 1) => JSON.stringify({ jsonrpc: '2.0', id, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
const call = (id, method = 'tools/call') => JSON.stringify({ jsonrpc: '2.0', id, method, params: {} });
const json = (v, status = 200, headers = {}) => ({ status, body: JSON.stringify(v), headers: { 'content-type': 'application/json', ...headers } });
const outValues = w => w.out.join('').split('\n').filter(Boolean).map(l => JSON.parse(l));
const mcpFetches = w => w.fetches.filter(f => f.url === MCP_URL);

async function bridgeWorld(t, p = 'codex') {
  const w = world(t);
  await setUp(w, p);
  return w;
}

test('C1: bridge relays each line with the token, the session id and the protocol version, and DELETEs at the end of input', async t => {
  const w = await bridgeWorld(t);
  w.state.mcpLines = [init(1), call(2, 'tools/list')];
  w.state.mcp = [json({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18' } }, 200, { 'mcp-session-id': 'sess-abc' }), json({ jsonrpc: '2.0', id: 2, result: { tools: [] } }), { status: 200 }];
  assert.equal(await main(['bridge', '--provider', 'codex'], w.io), 0, all(w));
  assert.deepEqual(outValues(w), [{ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18' } }, { jsonrpc: '2.0', id: 2, result: { tools: [] } }]);
  const [a, b, del] = mcpFetches(w);
  assert.equal(a.opts.method, 'POST');
  assert.equal(a.opts.redirect, 'error');
  assert.equal(a.opts.headers.Authorization, 'Bearer lin_oauth_token_1_abcdef');
  assert.equal(a.opts.headers['Content-Type'], 'application/json');
  assert.equal(a.opts.headers.Accept, 'application/json, text/event-stream');
  assert.equal(a.body, init(1));
  assert.equal(a.opts.headers['Mcp-Session-Id'], undefined);
  assert.equal(b.opts.headers['Mcp-Session-Id'], 'sess-abc');
  assert.equal(b.opts.headers['MCP-Protocol-Version'], '2025-06-18');
  assert.equal(del.opts.method, 'DELETE');
  assert.equal(del.opts.headers['Mcp-Session-Id'], 'sess-abc');
  // Nothing of the bridge's own on standard output carries the token.
  assert.ok(!w.out.join('').includes('lin_oauth_'));
});

test('C1: each reply case: 202 and 204, non-2xx with and without an id, SSE with arrays and [DONE], JSON arrays, a body that doesn\'t parse, a line that isn\'t JSON', async t => {
  const w = await bridgeWorld(t);
  const note = JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' });
  w.state.mcpLines = [note, call(3), note, call(4), call(5), call(6), 'not json {', call(7), call(8)];
  w.state.mcp = [
    { status: 202 },
    json({ error: 'x' }, 404),
    { status: 500 },
    { status: 200, body: 'event: message\ndata: {"jsonrpc":"2.0","id":4,\ndata: "result":{"a":1}}\n\ndata: [DONE]\n\n\ndata: [{"jsonrpc":"2.0","method":"n1"},{"jsonrpc":"2.0","method":"n2"}]\n\n', headers: { 'content-type': 'text/event-stream' } },
    { status: 200, body: 'data: {"jsonrpc":"2.0","id":5,"result":{}}\n\n', headers: { 'content-type': 'application/octet-stream' } },
    { status: 200, body: '[{"jsonrpc":"2.0","id":6,"result":1},{"jsonrpc":"2.0","method":"n3"}]', headers: { 'content-type': 'application/json' } },
    { status: 200, body: '<html>', headers: { 'content-type': 'application/json' } },
    { status: 204 },
  ];
  assert.equal(await main(['bridge', '--provider', 'codex'], w.io), 0, all(w));
  assert.deepEqual(outValues(w), [
    { jsonrpc: '2.0', id: 3, error: { code: -32000, message: 'Linear MCP HTTP 404' } },
    { jsonrpc: '2.0', id: 4, result: { a: 1 } },
    { jsonrpc: '2.0', method: 'n1' },
    { jsonrpc: '2.0', method: 'n2' },
    { jsonrpc: '2.0', id: 5, result: {} },
    { jsonrpc: '2.0', id: 6, result: 1 },
    { jsonrpc: '2.0', method: 'n3' },
    { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
    { jsonrpc: '2.0', id: 7, error: { code: -32000, message: 'Linear MCP reply did not parse' } },
  ]);
  // The notification's 500 is one line on standard error, and is not retried.
  assert.match(w.err.join(''), /linear-app: bridge: Linear MCP HTTP 500/);
  assert.equal(mcpFetches(w).length, 8);
});

test('C1: a 401 reloads the token, then mints once, then fails', async t => {
  const w = await bridgeWorld(t);
  // Another process renewed the token: the reload picks it up.
  w.state.mcpLines = [call(1), call(2)];
  w.state.mcp = [
    opts => {
      putToken(w, 'lin_oauth_renewed_5555555', NOW + 20 * DAY, 'codex');
      return new Response('', { status: 401 });
    },
    json({ jsonrpc: '2.0', id: 1, result: 'ok' }),
    { status: 401 },
    { status: 401 },
    { status: 401 },
  ];
  assert.equal(await main(['bridge', '--provider', 'codex'], w.io), 0, all(w));
  const f = mcpFetches(w);
  assert.equal(f[1].opts.headers.Authorization, 'Bearer lin_oauth_renewed_5555555');
  // The second request: reload (same token), then one mint through signet, then the error.
  assert.equal(w.spawns.filter(s => s.args[1] === 'run').length, 1);
  assert.equal(f[4].opts.headers.Authorization, 'Bearer lin_oauth_token_2_abcdef');
  assert.deepEqual(outValues(w), [{ jsonrpc: '2.0', id: 1, result: 'ok' }, { jsonrpc: '2.0', id: 2, error: { code: -32000, message: 'Linear MCP HTTP 401' } }]);
  // The mint's own lines went to standard error, never to the JSON-RPC channel.
  assert.match(w.err.join(''), /token minted/);
  assert.equal(f.length, 5);
});

test('C1: one retry of a read-only method on 503, none for tools/call; a redirect is refused', async t => {
  const w = await bridgeWorld(t);
  w.state.mcpLines = [call(1, 'tools/list'), call(2, 'tools/call'), call(3, 'ping')];
  w.state.mcp = [
    { status: 503 },
    json({ jsonrpc: '2.0', id: 1, result: {} }),
    { status: 503 },
    () => {
      throw new TypeError('fetch failed: redirect');
    },
  ];
  assert.equal(await main(['bridge', '--provider', 'codex'], w.io), 0, all(w));
  assert.deepEqual(outValues(w), [
    { jsonrpc: '2.0', id: 1, result: {} },
    { jsonrpc: '2.0', id: 2, error: { code: -32000, message: 'Linear MCP HTTP 503' } },
    { jsonrpc: '2.0', id: 3, error: { code: -32000, message: 'Linear MCP could not be reached' } },
  ]);
  assert.equal(mcpFetches(w).length, 4);
});

test('C4: bridge with 3 days or less left mints after the first initialize reply, and uses the new token from the next request', async t => {
  const w = await bridgeWorld(t);
  w.state.clock = NOW + 28 * DAY;
  // The renewal runs in the background: the next line waits for the bridge's mint to report the new token stored and the
  // old one revoked; the bridge loads the new token as that mint returns, before the wait's next check.
  const settle = () =>
    until(() => record(w, 'codex').token === 'lin_oauth_token_2_abcdef' && /old token revoked/.test(all(w)), 'the renewal stores the new token and reports');
  w.state.mcpLines = [init(1), settle, call(2, 'tools/list')];
  w.state.mcp = [json({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18' } }), json({ jsonrpc: '2.0', id: 2, result: {} })];
  assert.equal(await main(['bridge', '--provider', 'codex'], w.io), 0, all(w));
  const f = mcpFetches(w);
  assert.equal(f[0].opts.headers.Authorization, 'Bearer lin_oauth_token_1_abcdef');
  const run = w.spawns.filter(s => s.args[1] === 'run');
  assert.equal(run.length, 1, 'one background mint');
  assert.equal(w.state.runEnv.LINEAR_APP_RENEW_ONLY, '1');
  assert.equal(f.at(-1).opts.headers.Authorization, 'Bearer lin_oauth_token_2_abcdef', all(w));
  assert.equal(outValues(w).length, 2);
  // With plenty left, no mint.
  const v = await bridgeWorld(t);
  v.state.mcpLines = [init(1)];
  v.state.mcp = [json({ jsonrpc: '2.0', id: 1, result: {} })];
  assert.equal(await main(['bridge', '--provider', 'codex'], v.io), 0);
  assert.equal(v.spawns.filter(s => s.args[1] === 'run').length, 0);
});

test('C1: a stop signal ends the bridge after the pending request, with the DELETE', async t => {
  const w = await bridgeWorld(t);
  w.state.mcpLines = [init(1), () => w.state.stop(), call(2, 'tools/list')];
  w.state.mcp = [json({ jsonrpc: '2.0', id: 1, result: {} }, 200, { 'mcp-session-id': 's1' }), { status: 200 }];
  await main(['bridge', '--provider', 'codex'], w.io);
  await until(() => w.state.exited !== undefined, 'the bridge exits after the stop');
  assert.equal(w.state.exited, 0);
  const f = mcpFetches(w);
  assert.deepEqual(f.map(x => x.opts.method), ['POST', 'DELETE']);
});

test('C3: bridge refuses with certificate checks off before any request, and relays no reply that holds the token', async t => {
  const w = await bridgeWorld(t);
  w.io.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  w.state.mcpLines = [call(1)];
  assert.equal(await main(['bridge', '--provider', 'codex'], w.io), 1);
  assert.equal(refusal(w), 'tls');
  assert.equal(mcpFetches(w).length, 0);
  delete w.io.env.NODE_TLS_REJECT_UNAUTHORIZED;
  clear(w);
  // The answer in its place carries no id that holds the token either.
  w.state.mcpLines = [call(1), call(2)];
  w.state.mcp = [json({ jsonrpc: '2.0', id: 1, result: { echo: 'Bearer lin_oauth_token_1_abcdef' } }), json({ jsonrpc: '2.0', id: 'lin_oauth_token_1_abcdef', result: {} })];
  assert.equal(await main(['bridge', '--provider', 'codex'], w.io), 0);
  const withheld = { code: -32000, message: 'Linear MCP reply withheld: it held a token' };
  assert.deepEqual(outValues(w), [{ jsonrpc: '2.0', id: 1, error: withheld }, { jsonrpc: '2.0', id: null, error: withheld }]);
});

// ---------------------------------------------------------------- the password manager

const OP_ID = 'op://Agents/Linear famulus/client_id';
const OP_SECRET = 'op://Agents/Linear famulus/creds/client_secret';
const OP_STATUS = 'manager: 1password\ntoken: present\nstore: fake\nop: /bin/op 2.30.0\nsession: open\nlog: x\n';
/** Sets the password-manager setting in the world's config.json, keeping its tools list. */
function setManager(w, value) {
  const path = join(w.home, '.pact', 'config.json');
  const cfg = JSON.parse(readFileSync(path, 'utf8'));
  writeFileSync(path, JSON.stringify({ ...cfg, settings: { 'password-manager': value } }));
}
/** A 1Password refusal's reason, after checking its NEXT line, in 1Password's words where they differ. */
function opRefusal(w) {
  const lines = w.err.join('').split('\n').filter(Boolean);
  const id = Object.keys(REASONS).find(k => lines.at(-2) === `linear-app: ${OP_REASONS[k] ?? REASONS[k]}`);
  assert.ok(id, `no refusal line: ${lines.join(' | ')}`);
  assert.equal(lines.at(-1), OP_NEXT[id] ?? NEXT[id]);
  return id;
}

// isRef carries signet's own two rules; each case gets the same answer from both.
test('isRef takes each manager\'s scheme and parts exactly as signet does', () => {
  const cases = ['pass://Agents/item/field', 'pass://Agents/it"em $x=#/field', 'pass://Agents/-item/field', 'pass://Agents/it\u0007em/field', 'pass://Agents/item', 'pass://Agents/a/b/c',
    'op://Agents/Linear famulus/client_id', 'op://Agents/item/section/field', 'op://Agents/it$em/field', 'op://Agents/item?x/field', 'op://Agents/-item/field', 'op://Agents/ /field', 'op://Agents/item', 'op://A/b/c/d/e', 'op://Agents/Café/field'];
  for (const m of Object.keys(MANAGERS)) {
    for (const ref of cases) assert.equal(isRef(ref, MANAGERS[m]), BACKENDS[m].checkRef(ref) === true, `${m} ${ref}`);
    assert.ok(cases.some(ref => isRef(ref, MANAGERS[m])) && cases.some(ref => !isRef(ref, MANAGERS[m])), m);
  }
});

// Setup takes the manager signet's status names, whatever the setting, and the references
// must take its scheme; a reference in the other scheme refuses ref in that manager's words.
test('setup follows the manager status names, a provider on each manager in one world, whatever the setting', async t => {
  const args = ['setup', '--provider', 'claude', '--name', 'linear-homunculus', '--client-id', OP_ID, '--client-secret', OP_SECRET];
  const bad = world(t);
  setManager(bad, 'proton-pass');
  bad.state.statusOut = OP_STATUS;
  assert.equal(await main(setupArgs(), bad.io), 1);
  assert.equal(opRefusal(bad), 'ref');
  assert.match(all(bad), /1Password reference, op:\/\//);
  assert.equal(bad.spawns.filter(s => s.args[1] !== 'status').length, 0);
  // Proton's status line: op references refuse ref in Proton's words.
  const proton = world(t);
  setManager(proton, '1password');
  assert.equal(await main(args, proton.io), 1);
  assert.equal(refusal(proton), 'ref');
  // One world: claude on 1Password, codex on Proton Pass, with a setting neither row has.
  const w = world(t);
  setManager(w, 'bitwarden');
  w.state.statusOut = OP_STATUS;
  assert.equal(await main(args, w.io), 0, all(w));
  w.state.statusOut = 'manager: proton-pass\ntoken: present\nstore: fake\npass-cli: /bin/pass-cli 1.4.2\nsession: open\nlog: x\n';
  clear(w);
  assert.equal(await main(setupArgs('codex'), w.io), 0, all(w));
  const cfg = JSON.parse(readFileSync(configFile(w.io), 'utf8'));
  assert.deepEqual(cfg.claude, { name: 'linear-homunculus', client_id_ref: OP_ID, client_secret_ref: OP_SECRET });
  assert.ok(cfg.codex.client_id_ref.startsWith('pass://'));
});

// No mode reads the setting: help is one text, and mint runs with a setting no row has.
test('no mode reads the setting: help is one text, and mint mints with any setting, from either scheme\'s entry', async t => {
  for (const value of ['bitwarden', 'proton-pass', '1password']) {
    const h = world(t);
    setManager(h, value);
    assert.equal(await main(['help'], h.io), 0);
    assert.equal(h.out.join(''), `${HELP}\n`, value);
  }
  assert.ok(HELP.includes('op://') && HELP.includes('pass://'));
  assert.equal(Object.hasOwn(REASONS, 'manager') || Object.hasOwn(NEXT, 'manager'), false);
  for (const ref of [[OP_ID, OP_SECRET], [ID_REF, SECRET_REF]]) {
    const w = world(t);
    setManager(w, 'bitwarden');
    writeFileSync(configFile(w.io), JSON.stringify({ claude: { name: 'linear-homunculus', client_id_ref: ref[0], client_secret_ref: ref[1] } }));
    assert.equal(await main(['mint', '--provider', 'claude'], w.io), 0, all(w));
    // mint asks signet for no status: its run checks the references' scheme.
    assert.equal(w.spawns.filter(s => s.args[1] === 'status').length, 0);
    assert.ok(w.spawns.some(s => s.args[1] === 'run' && s.args.some(a => typeof a === 'string' && a.endsWith(`=${ref[0]}`))), ref[0]);
  }
  // 1Password's words replace an id's own, never add one: each is an id of REASONS, and each next step starts NEXT:.
  for (const k of [...Object.keys(OP_REASONS), ...Object.keys(OP_NEXT)]) assert.ok(Object.hasOwn(REASONS, k), k);
  for (const v of Object.values(OP_NEXT)) assert.ok(v.startsWith('NEXT: '), v);
});

// Forget runs no status call, so its closing line and the rotate step name "your password manager".
test('forget and its rotate step name your password manager', async t => {
  const w = world(t);
  writeFileSync(configFile(w.io), JSON.stringify({ claude: { name: 'linear-homunculus', client_id_ref: OP_ID, client_secret_ref: OP_SECRET } }));
  putToken(w, 'lin_oauth_x', NOW + 20 * DAY);
  w.state.revokeStatus = 400;
  assert.equal(await main(['forget', '--provider', 'claude'], w.io), 0, all(w));
  assert.match(all(w), /save the new one in your password manager\./);
  assert.match(all(w), /claude forgotten; the Linear client stays in your password manager/);
  assert.equal(w.spawns.filter(s => s.args[1] === 'status').length, 0);
});

// setup keeps another provider's entry in the other scheme, and forget finds its own in either.
test('setup keeps the other providers\' entries in the other scheme, and forget removes one', async t => {
  const w = world(t);
  const old = { name: 'linear-homunculus', client_id_ref: ID_REF, client_secret_ref: SECRET_REF };
  // Codex is set up under Proton Pass, so its harness entry is linear-app's.
  await setUp(w, 'codex');
  writeFileSync(configFile(w.io), JSON.stringify({ codex: old, antigravity: old }));
  w.state.statusOut = OP_STATUS;
  assert.equal(await main(['setup', '--provider', 'claude', '--name', 'linear-homunculus', '--client-id', OP_ID, '--client-secret', OP_SECRET], w.io), 0, all(w));
  const fresh = { name: 'linear-homunculus', client_id_ref: OP_ID, client_secret_ref: OP_SECRET };
  assert.deepEqual(JSON.parse(readFileSync(configFile(w.io), 'utf8')), { claude: fresh, codex: old, antigravity: old });
  clear(w);
  assert.equal(await main(['forget', '--provider', 'codex'], w.io), 0, all(w));
  assert.deepEqual(JSON.parse(readFileSync(configFile(w.io), 'utf8')), { claude: fresh, antigravity: old });
  // forget found the entry's name, so the harness entry went too.
  assert.match(all(w), /Codex entry linear-homunculus removed/);
  assert.equal(w.state.codex.has('linear-homunculus'), false);
});

// with 1Password, guide names the manager and prints op references; an item title op can't hold is named by its ID.
test('with 1Password, guide prints op references, naming an item by its ID when its title holds other characters', async t => {
  const w = world(t);
  // The manager status names, not the setting.
  setManager(w, 'proton-pass');
  w.state.statusOut = OP_STATUS;
  w.state.vaults = { Agents: ['linear-app-claude'] };
  assert.equal(await main(['guide', '--provider', 'claude'], w.io), 0, all(w));
  let text = w.out.join('');
  assert.match(text, /3\. In 1Password, in a vault/);
  assert.doesNotMatch(text, /Proton Pass/);
  assert.equal(parseArgs(setupLine(text)).flags['--client-id'], 'op://Agents/linear-app-claude/Client ID');
  clear(w);
  w.state.vaults = { Agents: ['Linear (claude)'] };
  assert.equal(await main(['guide', '--provider', 'claude', '--item', 'Linear (claude)'], w.io), 0, all(w));
  text = w.out.join('');
  assert.equal(parseArgs(setupLine(text)).flags['--client-secret'], 'op://Agents/item0/Client Secret');
  // A vault op's references can't hold: no setup line, and 1Password's rule to rename it by.
  clear(w);
  w.state.vaults = { 'Dev$': ['linear-app-claude'] };
  assert.equal(await main(['guide', '--provider', 'claude'], w.io), 0, all(w));
  text = w.out.join('');
  assert.match(text, /can't be named in a reference: rename the vault or item with only letters, digits, spaces, dots, underscores and dashes/);
  assert.doesNotMatch(text, / setup --provider /);
});

/** What guide prints for an item whose field names signet lists as `fields`: its text, and the two references in the command. */
async function guideFields(w, fields) {
  clear(w);
  w.state.fields = fields;
  assert.equal(await main(['guide', '--provider', 'claude'], w.io), 0, all(w));
  const text = w.out.join('');
  const args = setupLine(text);
  const { flags } = parseArgs(args);
  return { text, args, id: flags['--client-id'], secret: flags['--client-secret'] };
}

test('guide lists a found item\'s field names and fills the setup command with its own two, for both managers', async t => {
  const w = world(t);
  const p = await guideFields(w, ['username', 'client_id', 'oauth.CLIENT-SECRET']);
  for (const name of ['username', 'client_id', 'oauth.CLIENT-SECRET']) assert.ok(p.text.split('\n').includes(`      - "${name}"`), p.text);
  assert.deepEqual([p.id, p.secret], ['pass://Agents/linear-app-claude/client_id', 'pass://Agents/linear-app-claude/oauth.CLIENT-SECRET']);
  assert.ok(isRef(p.id) && isRef(p.secret));
  assert.deepEqual(w.spawns.at(-1).args.slice(-6), ['--reason', 'linear-app guide: read the field names of the claude Linear client item', '--vault', 'Agents', '--item', 'linear-app-claude']);
  // With 1Password, a field in a section, and one named by its ID with its label after it.
  w.state.statusOut = OP_STATUS;
  const o = await guideFields(w, ['username', 'creds/client_id', 'creds/f2  [creds/Client Secret:]']);
  assert.ok(o.text.split('\n').includes('      - "creds/f2"  [creds/Client Secret:]'), o.text);
  assert.deepEqual([o.id, o.secret], ['op://Agents/linear-app-claude/creds/client_id', 'op://Agents/linear-app-claude/creds/f2']);
  assert.ok(isRef(o.id, MANAGERS['1password']) && isRef(o.secret, MANAGERS['1password']));
});

test('guide never fills in a field it can\'t tell or a shell could read, and the command as printed changes nothing', async t => {
  for (const [fields, id, secret, marked, op] of [
    [['key', 'Client Secret'], '', 'Client Secret', []],
    [['Client ID', 'client_id', 'Client Secret'], '', 'Client Secret', []],
    [['Client ID', 'Client ID', 'Client Secret'], '', 'Client Secret', []],
    [['Client ID`', 'Client Secret'], '', 'Client Secret', ['Client ID`']],
    // An unsafe name beside a safe one is still two alike.
    [['Client ID', 'Client Secret', 'Client Secret"'], 'Client ID', '', ['Client Secret"']],
    [['Client?ID', 'client/secret', '$(id)'], '', '', ['Client?ID', 'client/secret', '$(id)']],
    [[], '', '', []],
    [[], '', '', [], true],
    [['key', 'creds/Client Secret'], '', 'creds/Client Secret', [], true],
  ] satisfies [string[], string, string, string[], boolean?][]) {
    const w = world(t);
    if (op) w.state.statusOut = OP_STATUS;
    const base = `${op ? 'op' : 'pass'}://Agents/linear-app-claude/`;
    const r = await guideFields(w, fields);
    const what = JSON.stringify(fields);
    assert.deepEqual([r.id, r.secret], [base + id, base + secret], what);
    for (const name of fields) assert.equal(r.text.split('\n').find(l => l.startsWith(`      - "${name}"`))?.includes('rename the field'), marked.includes(name), `${what}: ${name}`);
    // An item with no field has no list to add a name from: the next step is to add the two fields (PACT-424).
    assert.equal(/add the field's name from the list, without its quotes, but never one marked "rename the field"/.test(r.text), fields.length > 0, what);
    assert.equal(r.text.includes(`Add "Client ID" and "Client Secret" to the item in ${op ? '1Password' : 'Proton Pass'}, then run this guide again.`), fields.length === 0, what);
    assert.equal(/where a line ends in \[ \]/.test(r.text), op === true && fields.length > 0, what);
    // Pasted unedited, setup refuses before it starts signet, mints or writes.
    clear(w);
    assert.equal(await main(r.args, w.io), 1, what);
    assert.equal(op ? opRefusal(w) : refusal(w), 'ref', what);
    assert.deepEqual([w.spawns.length, w.fetches.length, w.store.size, fs.existsSync(configFile(w.io))], [0, 0, 0, false], what);
  }
});

test('guide prints the command with the names it prescribes when signet can\'t read the item\'s', async t => {
  const w = world(t);
  w.state.fieldsCode = 1;
  const r = await guideFields(w, []);
  assert.deepEqual([r.id, r.secret], ['pass://Agents/linear-app-claude/Client ID', 'pass://Agents/linear-app-claude/Client Secret']);
  assert.match(r.text, /signet could not read its field names/);
  assert.deepEqual(w.err, []);
});
