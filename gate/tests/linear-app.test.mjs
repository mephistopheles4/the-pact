// linear-app (PACT-32): every case runs main() with
// a world of its own: a real temp folder as the account's home and the system
// temp, a fake key store, a fake runner that answers as signet, claude and
// codex do, and a fake fetch that answers as Linear's token, revoke and MCP
// endpoints, and its API, do. No case reaches the network, a real store, a real signet or a
// real harness.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { mkdirSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as linearApp from '../../pact/tools/linear-app.mjs';
import { HELP, MANAGERS, NEXT, OP_NEXT, OP_REASONS, REASONS, SCOPES, configFile, isRef, lockPath, main, parseArgs, realIo, tokenTarget } from '../../pact/tools/linear-app.mjs';
import { BACKENDS } from '../../pact/tools/signet.mjs';
import { REPO } from './text.mjs';
import { tempDir } from './tree.mjs';

const TOOL = join(REPO, 'pact', 'tools', 'linear-app.mjs');
// The four fixed URLs, written out: a tool that sent anywhere else would get the fake's 404.
const TOKEN_URL = 'https://api.linear.app/oauth/token';
const REVOKE_URL = 'https://api.linear.app/oauth/revoke';
const MCP_URL = 'https://mcp.linear.app/mcp';
const API_URL = 'https://api.linear.app/graphql';
const ID_REF = 'pass://Agents/linear_famulus/client_id';
const SECRET_REF = 'pass://Agents/linear_famulus/client_secret';
const CLIENT_ID = 'cid_0123456789abcdef';
const CLIENT_SECRET = 'csecret_fedcba9876543210';
const WORKSPACE = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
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
  for (const name of programs ?? ['claude', 'codex']) writeFileSync(join(bin, platform === 'win32' ? `${name}.exe` : name), '');
  writeFileSync(join(home, '.pact', 'config.json'), JSON.stringify({ tools: signetOn ? ['signet', 'linear-app'] : ['linear-app'] }));
  const store = new Map();
  const state = {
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
    // The fake git: origin's address, or null for none. The fake Linear workspace: its projects, a page at a time.
    origin: null,
    workspace: { id: WORKSPACE, name: 'the workspace' },
    projects: [{ id: PROJECT, name: 'The-Pact' }, { id: OTHER, name: 'website' }],
    pageSize: 100,
    api: null,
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
  /** @type {any} */
  const io = {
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
      if (url === API_URL) {
        if (state.api) return new Response(state.api.body, { status: state.api.status });
        const at = Number(JSON.parse(String(opts.body)).variables.after ?? 0);
        const end = at + state.pageSize;
        const pageInfo = { hasNextPage: end < state.projects.length, endCursor: String(end) };
        return new Response(JSON.stringify({ data: { organization: state.workspace, projects: { nodes: state.projects.slice(at, end), pageInfo } } }), { status: 200 });
      }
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
        const at = args.indexOf('--vault');
        const lines = at === -1 ? Object.keys(state.vaults) : (state.vaults[args[at + 1]] ?? []).map((title, i) => `${title}  item${i}`);
        return { status: 0, stdout: lines.map(l => `${l}\n`).join(''), stderr: '' };
      }
      if (args[1] === 'run') {
        state.beforeRun?.();
        if (state.signetCode !== null) return { status: state.signetCode, stdout: '', stderr: 'signet: the agent identity can\'t log in; its token may have expired: renew it in Proton Pass and run setup again\nNEXT: x\n' };
        const sep = args.indexOf('--');
        const childArgs = args.slice(sep + 3);
        const cout = [];
        const cerr = [];
        state.runEnv = opts.env;
        const childIo = { ...io, env: { ...opts.env, LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET }, out: s => cout.push(s), err: s => cerr.push(s), secrets: new Set(), credStore };
        const code = await main(childArgs, childIo);
        state.childEnv = childIo.env;
        return { status: code, stdout: cout.join(''), stderr: cerr.join('') };
      }
      // Through npm's shim (PACT-231): this Node, with the package's entry first.
      const npm = file === process.execPath && typeof args[0] === 'string' ? /node_modules[\\/]@(anthropic-ai|openai)[\\/]/.exec(args[0]) : null;
      if (npm) args = args.slice(1);
      const prog = npm ? (npm[1] === 'openai' ? 'codex' : 'claude') : file.replace(/\\/g, '/').split('/').pop().replace(/\.exe$/, '');
      if (prog === 'git') return state.origin === null || args.join(' ') !== 'config --get remote.origin.url' || opts.cwd !== cwd ? { status: 1, stdout: '', stderr: '' } : { status: 0, stdout: `${state.origin}\n`, stderr: '' };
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
  let v = {};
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
  assert.match(all(w), /NEXT: run linear-app\.mjs mint --provider claude again, or rotate the client secret in Linear/);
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

test('C4: two minters: the lock lets one through, and the background mint quits when it is held', async t => {
  const w = world(t);
  await setUp(w);
  mkdirSync(join(w.home, '.pact', 'linear-app'), { recursive: true });
  // A live lock held by another minter.
  w.state.aliveOther = true;
  writeFileSync(lockPath(w.io, 'claude'), '9999');
  utimesSync(lockPath(w.io, 'claude'), new Date(NOW / 1000 * 1000), new Date(NOW));
  assert.equal(await main(['mint', '--provider', 'claude', '--background'], w.io), 0);
  assert.equal(w.spawns.length, 0, 'the background mint quits before signet');
  // A foreground mint waits up to 30 seconds, then refuses: the store keeps one token.
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 1);
  assert.equal(refusal(w), 'lock/held');
  assert.equal(w.spawns.length, 0);
  assert.equal(record(w).token, 'lin_oauth_token_1_abcdef');
  // The holder finishes while this one waits: it goes through.
  clear(w);
  w.state.onSleep = () => fs.rmSync(lockPath(w.io, 'claude'), { force: true });
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 0, all(w));
  assert.equal(record(w).token, 'lin_oauth_token_2_abcdef');
  assert.equal(fs.existsSync(lockPath(w.io, 'claude')), false, 'the lock is released');
});

test('C4: a stale lock is taken over: older than 120 seconds, dated in the future, or its process gone', async t => {
  for (const [mtime, alive] of [
    [NOW - 121 * 1000, true],
    [NOW + 60 * 1000, true],
    [NOW, false],
  ]) {
    const w = world(t);
    await setUp(w);
    w.state.aliveOther = alive;
    mkdirSync(join(w.home, '.pact', 'linear-app'), { recursive: true });
    writeFileSync(lockPath(w.io, 'claude'), '9999');
    utimesSync(lockPath(w.io, 'claude'), new Date(mtime), new Date(mtime));
    assert.equal(await main(['mint', '--provider', 'claude'], w.io), 0, all(w));
    assert.equal(record(w).token, 'lin_oauth_token_2_abcdef');
    assert.deepEqual(readdirSync(join(w.home, '.pact', 'linear-app')), [], 'no lock or renamed leftover');
  }
});

test('C4: the old token is read only once the lock is held, so two minters never revoke the same one', async t => {
  const w = world(t);
  await setUp(w);
  // While the child waits on the lock, another minter replaces the token: the child revokes that one, not the first.
  mkdirSync(join(w.home, '.pact', 'linear-app'), { recursive: true });
  const io = { ...w.io, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET } };
  w.state.aliveOther = true;
  writeFileSync(lockPath(w.io, 'claude'), '9999');
  utimesSync(lockPath(w.io, 'claude'), new Date(NOW), new Date(NOW));
  w.state.onSleep = () => {
    putToken(w, 'lin_oauth_between_55555', NOW + 30 * DAY);
    fs.rmSync(lockPath(w.io, 'claude'), { force: true });
    w.state.onSleep = null;
  };
  assert.equal(await main(['--child-mint', '--provider', 'claude'], io), 0, all(w));
  const revoked = w.fetches.filter(f => f.url === REVOKE_URL).map(f => new URLSearchParams(f.body).get('token'));
  assert.deepEqual(revoked, ['lin_oauth_between_55555']);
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
  assert.deepEqual(signetCalls(w), ['status', 'list', 'list']);
  assert.equal(w.spawns.length, 3);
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

test('C3: the four URLs are fixed, exactly', () => {
  assert.equal(linearApp.TOKEN_URL, TOKEN_URL);
  assert.equal(linearApp.REVOKE_URL, REVOKE_URL);
  assert.equal(linearApp.MCP_URL, MCP_URL);
  assert.equal(linearApp.API_URL, API_URL);
});

test('C1: the real io gives the key store a runner whose result it can read at once, not a promise', t => {
  const io = realIo();
  const r = io.spawn(process.execPath, ['-e', 'process.stdout.write(require("fs").readFileSync(0, "utf8"))'], { input: 'fed on stdin', encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  assert.equal(typeof r?.then, 'undefined', 'a synchronous result');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, 'fed on stdin');
});

test('C4: a stale lock whose rename moves another minter\'s fresh lock puts it back, so only one minter holds it', async t => {
  const w = world(t);
  await setUp(w);
  const lock = lockPath(w.io, 'claude');
  mkdirSync(join(w.home, '.pact', 'linear-app'), { recursive: true });
  writeFileSync(lock, '999');
  utimesSync(lock, new Date(NOW - 200 * 1000), new Date(NOW - 200 * 1000));
  // B takes the stale lock between A's look and A's rename: A's rename then moves B's fresh lock.
  const fsA = { ...fs };
  let once = true;
  fsA.renameSync = (from, to) => {
    if (once && from === lock) {
      once = false;
      fs.rmSync(lock);
      fs.writeFileSync(lock, '200', { flag: 'wx' });
      utimesSync(lock, new Date(NOW), new Date(NOW));
    }
    return fs.renameSync(from, to);
  };
  w.state.alive = pid => pid === 200;
  const io = { ...w.io, fs: fsA, alive: pid => pid === 200, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: CLIENT_SECRET } };
  // B finishes while A waits: A then takes the lock and mints.
  let waitedOnB = false;
  w.state.onSleep = () => {
    if (readFileSync(lock, 'utf8') === '200') {
      waitedOnB = true;
      assert.equal(w.fetches.length, 0, 'A did not mint while B held the lock');
      fs.rmSync(lock);
    }
  };
  assert.equal(await main(['--child-mint', '--provider', 'claude'], io), 0, all(w));
  assert.equal(w.fetches.filter(f => f.url === TOKEN_URL).length, 1);
  assert.ok(waitedOnB, "A put B's lock back and waited for it, rather than removing it");
});

test('C4: a lock that holds no process id is stale; one being written is held', async t => {
  const w = world(t);
  await setUp(w);
  mkdirSync(join(w.home, '.pact', 'linear-app'), { recursive: true });
  w.state.aliveOther = true;
  writeFileSync(lockPath(w.io, 'claude'), 'not a pid');
  utimesSync(lockPath(w.io, 'claude'), new Date(NOW), new Date(NOW));
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 0, all(w));
  assert.equal(record(w).token, 'lin_oauth_token_2_abcdef');
  writeFileSync(lockPath(w.io, 'claude'), '');
  utimesSync(lockPath(w.io, 'claude'), new Date(NOW), new Date(NOW));
  clear(w);
  assert.equal(await main(['mint', '--provider', 'claude', '--background'], w.io), 0);
  assert.equal(w.spawns.length, 0, 'a lock being written is held');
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

/** npm's global layout in `bin`: `<name>.cmd`, and `node_modules/<pkg>` with its package.json and entry files. */
function npmIn(bin, name, pkg, meta, files) {
  writeFileSync(join(bin, `${name}.cmd`), '@ECHO off\r\n');
  const root = join(bin, 'node_modules', ...pkg.split('/'));
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify(meta));
  for (const f of files) {
    mkdirSync(join(root, f, '..'), { recursive: true });
    writeFileSync(join(root, f), '');
  }
  return fs.realpathSync(root);
}

// PACT-231 C1: on Windows, npm's .cmd for claude or codex runs as this Node and the package's entry; the .cmd never runs.
test('PACT-231 C1: an npm .cmd for claude or codex is run through its package entry; a .cmd that leads to none is refused with its NEXT', async t => {
  const cases = [
    ['claude', '@anthropic-ai/claude-code', 'cli.js'],
    ['codex', '@openai/codex', 'bin/codex.js'],
  ];
  for (const [p, pkg, entry] of cases) {
    const w = world(t, { platform: 'win32', programs: [] });
    const root = npmIn(w.bin, p, pkg, { name: pkg, bin: { [p]: entry } }, [entry]);
    assert.equal(await main(setupArgs(p), w.io), 0, all(w));
    const through = w.spawns.filter(s => s.file === process.execPath && s.args[0] === join(root, ...entry.split('/')));
    assert.ok(through.length > 0, JSON.stringify(w.spawns.map(s => [s.file, s.args[0]])));
    assert.ok(w.spawns.every(s => !/\.(?:cmd|bat)$/i.test(s.file) && !s.opts?.shell), 'the shim never runs, and no shell');
    if (p === 'codex') assert.ok(w.state.codex.has('linear-homunculus'));
    else assert.ok(Object.hasOwn(JSON.parse(readFileSync(join(w.home, '.claude.json'), 'utf8')).mcpServers, 'linear-homunculus'));
  }
  // A package that bundles its own .exe runs it as itself.
  const x = world(t, { platform: 'win32', programs: [] });
  const xr = npmIn(x.bin, 'codex', '@openai/codex', { name: '@openai/codex', bin: { codex: 'bin/codex.exe' } }, ['bin/codex.exe']);
  assert.equal(await main(setupArgs('codex'), x.io), 0, all(x));
  assert.ok(x.spawns.some(s => s.file === join(xr, 'bin', 'codex.exe')));
  // On Windows, a .cmd that leads to no package entry is refused with its NEXT.
  const bad = [
    ['another package', { name: 'codex', bin: { codex: 'bin/codex.js' } }],
    ['an entry that climbs out', { name: '@openai/codex', bin: { codex: '../../../work/evil.js' } }],
    ['an entry of another kind', { name: '@openai/codex', bin: { codex: 'bin/codex.ps1' } }],
    ['a missing entry', { name: '@openai/codex', bin: { codex: 'bin/gone.js' } }],
    ['a bin string', { name: '@openai/codex', bin: 'bin/codex.js' }],
    ['an entry through a link out of the package', { name: '@openai/codex', bin: { codex: 'out/evil.js' } }],
  ];
  for (const [why, meta] of bad) {
    const v = world(t, { platform: 'win32', programs: [] });
    const root = npmIn(v.bin, 'codex', '@openai/codex', meta, ['bin/codex.js', 'bin/codex.ps1']);
    writeFileSync(join(v.cwd, 'evil.js'), '');
    if (why.includes('link')) fs.symlinkSync(v.cwd, join(root, 'out'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.equal(await main(setupArgs('codex'), v.io), 1, why);
    assert.equal(refusal(v), 'program/cmd', why);
    assert.match(all(v), /^NEXT: .*npm.*\.exe/m, why);
    assert.equal(v.fetches.length, 0, why);
  }
  // Off Windows a .cmd is never read.
  const l = world(t, { platform: 'linux', programs: [] });
  npmIn(l.bin, 'codex', '@openai/codex', { name: '@openai/codex', bin: { codex: 'bin/codex.js' } }, ['bin/codex.js']);
  assert.equal(await main(setupArgs('codex'), l.io), 1);
  assert.equal(refusal(l), 'program/missing');
});

test('C5: a .cmd program that leads to no npm package entry, a missing program and a Node inside the working folder are refused before any mint', async t => {
  const w = world(t, { platform: 'win32', programs: [] });
  writeFileSync(join(w.bin, 'codex.cmd'), '');
  assert.equal(await main(setupArgs('codex'), w.io), 1);
  assert.equal(refusal(w), 'program/cmd');
  fs.rmSync(join(w.bin, 'codex.cmd'));
  clear(w);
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
  writeFileSync(join(u.cwd, process.platform === 'win32' ? 'codex.exe' : 'codex'), '');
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
  // The renewal runs in the background: the next line waits for it to land.
  const settle = async () => {
    for (let i = 0; i < 200; i += 1) await new Promise(r => setImmediate(r));
  };
  w.state.mcpLines = [init(1), settle, call(2, 'tools/list')];
  w.state.mcp = [json({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18' } }), json({ jsonrpc: '2.0', id: 2, result: {} })];
  assert.equal(await main(['bridge', '--provider', 'codex'], w.io), 0, all(w));
  const f = mcpFetches(w);
  assert.equal(f[0].opts.headers.Authorization, 'Bearer lin_oauth_token_1_abcdef');
  const run = w.spawns.filter(s => s.args[1] === 'run');
  assert.equal(run.length, 1, 'one background mint');
  assert.equal(w.state.runEnv.LINEAR_APP_RENEW_ONLY, '1');
  assert.equal(f.at(-1).opts.headers.Authorization, 'Bearer lin_oauth_token_2_abcdef');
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
  await new Promise(r => setImmediate(r));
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

// ------------------------------------------------------------ link: a repo and its Linear project (PACT-274)

/** A world in a repo: git on PATH, origin set, and a good token for each named provider. */
function repoWorld(t, { providers = ['claude'], origin = 'https://github.com/Owner/the-pact.git' } = {}) {
  const w = world(t, { programs: ['claude', 'codex', 'git'] });
  w.state.origin = origin;
  for (const p of providers) putToken(w, `lin_oauth_${p}_0123456789`, NOW + 20 * DAY, p);
  return w;
}
const pairFile = w => join(w.home, '.pact', 'linear.json');
const pairs = w => JSON.parse(readFileSync(pairFile(w), 'utf8'));

test('PACT-274 C1: link with no options pairs the repo with the project of its name, through the first provider with a good token', async t => {
  const w = repoWorld(t, { providers: ['codex', 'antigravity'] });
  putToken(w, 'lin_oauth_old_0123456789', NOW - DAY, 'claude');
  assert.equal(await main(['link'], w.io), 0, all(w));
  assert.deepEqual(pairs(w), { workspace: WORKSPACE, repos: { 'owner/the-pact': PROJECT } });
  assert.deepEqual(w.fetches.map(f => f.url), [API_URL]);
  assert.equal(w.fetches[0].opts.headers.Authorization, 'Bearer lin_oauth_codex_0123456789');
  assert.equal(w.fetches[0].opts.redirect, 'error');
  assert.doesNotMatch(w.fetches[0].body, /mutation/);
  assert.match(w.out.join(''), /owner\/the-pact is linked to the Linear project The-Pact, in the workspace the workspace/);
  assert.doesNotMatch(all(w), /lin_oauth_/);
});

test('PACT-274 C1: the repo comes from each form of origin, with no sign-in part, port or .git', async t => {
  for (const origin of ['https://user:hunter2secret@github.com/Owner/the-pact.git', 'git@github.com:owner/the-pact.git', 'ssh://git@github.com:22/owner/the-pact', 'https://github.com/owner/the-pact/']) {
    const w = repoWorld(t, { origin });
    assert.equal(await main(['link'], w.io), 0, `${origin}: ${all(w)}`);
    assert.deepEqual(Object.keys(pairs(w).repos), ['owner/the-pact'], origin);
    assert.doesNotMatch(all(w), /hunter2secret/);
  }
  for (const origin of [null, 'C:\\src\\the-pact', '/src/the-pact', 'file:///src/the-pact', '../the-pact']) {
    const w = repoWorld(t, { origin });
    assert.equal(await main(['link'], w.io), 1, String(origin));
    assert.equal(refusal(w), 'link/repo', String(origin));
    assert.equal(w.fetches.length, 0);
    assert.equal(fs.existsSync(pairFile(w)), false);
  }
});

test('PACT-274 C1: --project names a project by name or id, --provider whose token asks, and a project on a later page is found', async t => {
  for (const given of ['Website', OTHER.toUpperCase()]) {
    const w = repoWorld(t, { providers: ['claude', 'codex'] });
    w.state.pageSize = 1;
    assert.equal(await main(['link', '--provider', 'codex', '--project', given], w.io), 0, all(w));
    assert.equal(w.fetches.length, 2);
    for (const f of w.fetches) assert.equal(f.opts.headers.Authorization, 'Bearer lin_oauth_codex_0123456789');
    assert.equal(pairs(w).repos['owner/the-pact'], OTHER);
  }
});

test('PACT-274 C3: with no project of that name, or two, link writes nothing and lists what to choose from', async t => {
  const none = repoWorld(t, { origin: 'git@github.com:owner/elsewhere.git' });
  none.state.projects.push({ id: WORKSPACE, name: 'two\nlines\u001b[31m' });
  assert.equal(await main(['link'], none.io), 1);
  assert.match(all(none), new RegExp(`${OTHER}  website`));
  assert.match(all(none), new RegExp(`^  ${WORKSPACE}  two lines \\[31m$`, 'm'));
  assert.equal(refusal(none), 'link/project');
  assert.equal(fs.existsSync(pairFile(none)), false);
  const two = repoWorld(t);
  two.state.projects.push({ id: OTHER, name: 'the-pact' });
  assert.equal(await main(['link'], two.io), 1);
  assert.equal(refusal(two), 'link/project');
  for (const id of [PROJECT, OTHER]) assert.match(all(two), new RegExp(`${id}  the-pact`, 'i'));
  assert.equal(fs.existsSync(pairFile(two)), false);
});

test('PACT-274 C2: link keeps other pairs, runs again unchanged, and replaces a different pair or workspace only with --replace', async t => {
  const w = repoWorld(t);
  const write = v => writeFileSync(pairFile(w), JSON.stringify(v));
  write({ workspace: WORKSPACE, repos: { 'owner/website': OTHER } });
  assert.equal(await main(['link'], w.io), 0, all(w));
  assert.deepEqual(pairs(w).repos, { 'owner/website': OTHER, 'owner/the-pact': PROJECT });
  const once = readFileSync(pairFile(w), 'utf8');
  assert.equal(await main(['link'], w.io), 0, all(w));
  assert.equal(readFileSync(pairFile(w), 'utf8'), once);

  // Another project for this repo, its name in other letter case.
  const other = { workspace: WORKSPACE, repos: { 'Owner/The-Pact': OTHER, 'owner/website': OTHER } };
  write(other);
  clear(w);
  assert.equal(await main(['link'], w.io), 1);
  assert.equal(refusal(w), 'link/other');
  assert.deepEqual(pairs(w), other);
  assert.match(all(w), new RegExp(`now holds the workspace ${WORKSPACE}, and for owner/the-pact the project ${OTHER}`));
  assert.match(all(w), new RegExp(`would write the workspace ${WORKSPACE} .* the project ${PROJECT}`));
  assert.doesNotMatch(all(w), /drop/);
  assert.equal(await main(['link', '--replace'], w.io), 0, all(w));
  assert.deepEqual(pairs(w).repos, { 'owner/website': OTHER, 'owner/the-pact': PROJECT });
  assert.doesNotMatch(all(w), /drop/);

  // Listed twice by hand, the first the same project: the second still counts as another.
  write({ workspace: WORKSPACE, repos: { 'Owner/The-Pact': PROJECT, 'owner/the-pact': OTHER } });
  clear(w);
  assert.equal(await main(['link'], w.io), 1);
  assert.equal(refusal(w), 'link/other');

  // Another workspace: its pairs name projects the new one doesn't hold, so they go with it.
  const elsewhere = { workspace: OTHER, repos: { 'owner/website': OTHER } };
  write(elsewhere);
  clear(w);
  assert.equal(await main(['link'], w.io), 1);
  assert.equal(refusal(w), 'link/other');
  assert.deepEqual(pairs(w), elsewhere);
  assert.match(all(w), /would drop the old workspace's pairs of other repos: owner\/website$/m);
  assert.equal(await main(['link', '--replace'], w.io), 0, all(w));
  assert.deepEqual(pairs(w), { workspace: WORKSPACE, repos: { 'owner/the-pact': PROJECT } });
  assert.match(all(w), /dropped the old workspace's pairs of other repos: owner\/website;/);
});

test('PACT-274 C2: a linear.json that isn\'t the shape is left as it was, with --replace too', async t => {
  for (const text of ['{', '[]', '{"workspace":1,"repos":{}}', `{"workspace":"${WORKSPACE}","repos":{"owner/the-pact":7}}`]) {
    const w = repoWorld(t);
    writeFileSync(pairFile(w), text);
    assert.equal(await main(['link', '--replace'], w.io), 1, text);
    assert.equal(refusal(w), 'link/file');
    assert.equal(readFileSync(pairFile(w), 'utf8'), text);
  }
});

test('PACT-274 C1: link refuses with no good token, in a cloud session, with certificate checks off, and on an answer that isn\'t Linear\'s', async t => {
  const w = repoWorld(t, { providers: [] });
  assert.equal(await main(['link'], w.io), 1);
  assert.equal(refusal(w), 'link/token');
  const cloud = repoWorld(t);
  cloud.io.env.CLAUDE_CODE_REMOTE = 'true';
  assert.equal(await main(['link'], cloud.io), 1);
  assert.equal(refusal(cloud), 'cloud');
  const tls = repoWorld(t);
  tls.io.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  assert.equal(await main(['link'], tls.io), 1);
  assert.equal(refusal(tls), 'tls');
  assert.equal(w.fetches.length + cloud.fetches.length + tls.fetches.length, 0);
  for (const api of [{ status: 401, body: '{}' }, { status: 200, body: '<html>' }, { status: 200, body: '{"errors":[{"message":"no"}]}' }]) {
    const bad = repoWorld(t);
    bad.state.api = api;
    assert.equal(await main(['link'], bad.io), 1);
    assert.equal(refusal(bad), 'link/linear');
    assert.match(all(bad), /asking Linear with claude's token/);
    assert.equal(fs.existsSync(pairFile(bad)), false);
  }
  const down = repoWorld(t);
  down.state.fetchThrows = true;
  assert.equal(await main(['link'], down.io), 1);
  assert.equal(refusal(down), 'link/net');
  assert.equal(fs.existsSync(pairFile(down)), false);
});

test('PACT-274 C4: status and guide say whether this repo is linked, with the command when it isn\'t, and setup names link next', async t => {
  const w = repoWorld(t, { providers: [] });
  await setUp(w, 'claude');
  w.out.length = 0;
  assert.equal(await main(setupArgs(), w.io), 0, all(w));
  assert.match(w.out.join(''), /linear-app\.mjs" link$/m);
  for (const mode of ['status', 'guide']) {
    clear(w);
    fs.rmSync(pairFile(w), { force: true });
    assert.equal(await main([mode, '--provider', 'claude'], w.io), 0, all(w));
    assert.match(w.out.join(''), /^this repo \(owner\/the-pact\): not linked to a Linear project.* link$/m, mode);
    assert.equal(await main(['link'], w.io), 0, all(w));
    clear(w);
    assert.equal(await main([mode, '--provider', 'claude'], w.io), 0, all(w));
    assert.match(w.out.join(''), new RegExp(`^this repo \\(owner/the-pact\\): linked to the Linear project ${PROJECT}$`, 'm'), mode);
    assert.equal(w.out.join('').match(/this repo/g)?.length, 1, mode);
  }
  // A guide that stops at signet's refusal still says it.
  w.state.listCode = 1;
  clear(w);
  assert.equal(await main(['guide', '--provider', 'codex'], w.io), 1);
  assert.match(w.out.join(''), /^this repo \(owner\/the-pact\): linked/m);
  writeFileSync(pairFile(w), '[]');
  clear(w);
  assert.equal(await main(['status'], w.io), 0);
  assert.match(w.out.join(''), /^linear\.json: not the expected shape$/m);
  w.state.origin = null;
  clear(w);
  assert.equal(await main(['status'], w.io), 0);
  assert.doesNotMatch(w.out.join(''), /this repo|linear\.json/);
});
