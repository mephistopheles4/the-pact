// linear-app (spec 0033 S3, S4, S5.1, PACT-32 T1): every case runs main() with
// a world of its own: a real temp folder as the account's home and the system
// temp, a fake key store, a fake spawn that answers as signet does, and a fake
// fetch that answers as Linear's token and revoke endpoints do. No case reaches
// the network, a real store or a real signet (S8).
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { mkdirSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as linearApp from '../../pact/tools/linear-app.mjs';
import { NEXT, REASONS, SCOPES, configFile, lockPath, main, realIo, tokenTarget } from '../../pact/tools/linear-app.mjs';
import { REPO } from './text.mjs';
import { tempDir } from './tree.mjs';

const TOOL = join(REPO, 'pact', 'tools', 'linear-app.mjs');
// The spec's three URLs (S3.7), written out: a tool that sent anywhere else would get the fake's 404.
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
function world(t, { env = {}, signetOn = true, platform = process.platform } = {}) {
  const root = tempDir(t, 'pact-linear-app-test-');
  const home = join(root, 'home');
  const tmp = join(root, 'tmp');
  const cwd = join(root, 'work');
  for (const d of [home, tmp, cwd, join(home, '.pact')]) mkdirSync(d, { recursive: true });
  writeFileSync(join(home, '.pact', 'config.json'), JSON.stringify({ tools: signetOn ? ['signet', 'linear-app'] : ['linear-app'] }));
  const store = new Map();
  const state = {
    clock: NOW,
    statusOut: 'token: present\nstore: fake\npass-cli: /bin/pass-cli 1.4.2\nsession: open\nlog: x\n',
    statusCode: 0,
    signetCode: null,
    tokenN: 0,
    grant: null,
    revokeStatus: 200,
    childEnv: null,
    detached: [],
    onDetached: null,
    storeDown: false,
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
    env: { PATH: '/usr/bin', ...env },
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
        const g = state.grant ?? { status: 200, json: { access_token: `lin_oauth_token_${++state.tokenN}_abcdef`, token_type: 'Bearer', expires_in: 30 * 86400, scope: SCOPES.join(' ') } };
        return new Response(typeof g.json === 'string' ? g.json : JSON.stringify(g.json), { status: g.status });
      }
      if (url === REVOKE_URL) return new Response('', { status: state.revokeStatus });
      return new Response('', { status: 404 });
    },
    // The fake signet: `status` answers as state says; `run` runs the child in this process, with the two values in its environment.
    run: async (file, args, opts) => {
      spawns.push({ file, args, opts });
      if (args[1] === 'status') return { status: state.statusCode, stdout: state.statusOut, stderr: '' };
      if (args[1] === 'run') {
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
      return { status: 2, stdout: '', stderr: '' };
    },
    startDetached: (file, args) => {
      state.detached.push({ file, args });
      state.onDetached?.();
    },
  };
  return { root, home, tmp, cwd, io, state, store, spawns, fetches, out, err };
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

// ------------------------------------------------------------ S8.1 the mint (C1, C3)

test('C1 S8.1: setup reads the client through signet with exactly S4.1\'s command line, mints, and stores the token', async t => {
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
  assert.equal(body.get('scope'), 'read,write,issues:create,comments:create');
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

test('C1 S8.1: the child refuses without both variables, and removes both from its environment before the store write', async t => {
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

test('C1 S8.1: a scope mismatch and a short lifetime each revoke the new token and store nothing', async t => {
  for (const [json, want] of [
    [{ access_token: 'lin_oauth_badscope_123456', expires_in: 30 * 86400, scope: 'read write admin issues:create comments:create' }, 'grant/scopes'],
    [{ access_token: 'lin_oauth_badscope_123456', expires_in: 30 * 86400, scope: 'read,issues:create,comments:create' }, 'grant/scopes'],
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

test('C1 S8.1: the granted scopes are split on commas and spaces, sorted and de-duplicated', async t => {
  const w = world(t);
  w.state.grant = { status: 200, json: { access_token: 'lin_oauth_mixed_1234567', expires_in: 30 * 86400, scope: 'write, read comments:create,issues:create read' } };
  assert.equal(await main(setupArgs(), w.io), 0, all(w));
  assert.deepEqual(record(w).scopes, [...SCOPES].sort());
});

test('C1 S8.1: a failed revoke of a bad grant says to rotate the client secret', async t => {
  const w = world(t);
  w.state.grant = { status: 200, json: { access_token: 'lin_oauth_badscope_123456', expires_in: 30 * 86400, scope: 'read' } };
  w.state.revokeStatus = 500;
  assert.equal(await main(setupArgs(), w.io), 1);
  assert.equal(refusal(w), 'grant/scopes');
  assert.match(all(w), /rotate the client secret in Linear/);
});

test('C4 S8.1: a good mint stores the new token and revokes the one it replaced, by form body, never the URL', async t => {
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

test('C4 S8.1: a failed revoke of the old token keeps the new one and names the way out', async t => {
  const w = world(t);
  await setUp(w);
  w.state.revokeStatus = 503;
  assert.equal(await main(['mint', '--provider', 'claude'], w.io), 0, all(w));
  assert.equal(record(w).token, 'lin_oauth_token_2_abcdef');
  assert.match(all(w), /revoke failed/);
  assert.match(all(w), /NEXT: run linear-app\.mjs mint --provider claude again, or rotate the client secret in Linear/);
});

test('C1 S8.1: a refused grant prints the status and a sanitized code only, never the body', async t => {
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

test('C1 S8.1: a signet refusal (125) prints signet\'s reason and the way out through signet status', async t => {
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

// ------------------------------------------------------------ S8.2 the no-value rule (C3)

test('C3 S8.2: no output of any mode but header, and no file the tool writes, holds the client id, the secret or a token', async t => {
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

test('C3 S8.2: a line that would carry a value is withheld, whatever prints it', async t => {
  const w = world(t);
  // A grant whose error code is the secret itself: the sanitizer lets the word through, the guard withholds it.
  w.state.grant = { status: 400, json: { error: 'csecret_fedcba' } };
  const io = { ...w.io, env: { LINEAR_APP_CLIENT_ID: CLIENT_ID, LINEAR_APP_CLIENT_SECRET: 'csecret_fedcba' } };
  assert.equal(await main(['--child-mint', '--provider', 'claude'], io), 1);
  assert.doesNotMatch(all(w), /csecret_fedcba/);
  assert.match(all(w), /\(withheld\)/);
});

// ------------------------------------------------------------ S8.3 renewal and the lock (C4)

const headerEnv = { CLAUDE_CODE_MCP_SERVER_URL: MCP_URL, CLAUDE_CODE_MCP_SERVER_NAME: 'linear-homunculus' };

test('C4 S8.3: header with a fresh token prints exactly the header line and starts nothing', async t => {
  const w = world(t, { env: headerEnv });
  await setUp(w);
  assert.equal(await main(['header', '--provider', 'claude'], w.io), 0, all(w));
  assert.deepEqual(w.out, [`{"Authorization":"Bearer lin_oauth_token_1_abcdef"}\n`]);
  assert.equal(w.state.detached.length, 0);
  assert.equal(w.err.length, 0);
});

test('C4 S8.3: header with 3 days or less left prints the header as its only line and starts the detached mint', async t => {
  const w = world(t, { env: headerEnv });
  await setUp(w);
  w.state.clock = NOW + 27 * DAY;
  assert.equal(await main(['header', '--provider', 'claude'], w.io), 0, all(w));
  assert.deepEqual(w.out, [`{"Authorization":"Bearer lin_oauth_token_1_abcdef"}\n`]);
  assert.equal(w.state.detached.length, 1);
  assert.deepEqual(w.state.detached[0].args, [TOOL, 'mint', '--provider', 'claude', '--background']);
  assert.equal(w.fetches.length, 0, 'no mint in line');
});

test('C4 S8.3: header with no valid token mints within its budget, and its output is one line or empty', async t => {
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

test('C3 S8.7: header refuses a server URL or name other than S5.1\'s, with nothing on standard output', async t => {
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

test('C4 S8.3: two minters: the lock lets one through, and the background mint quits when it is held', async t => {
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

test('C4 S8.3: a stale lock is taken over: older than 120 seconds, dated in the future, or its process gone', async t => {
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

test('C4 S8.3: the old token is read only once the lock is held, so two minters never revoke the same one', async t => {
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

// ------------------------------------------------------------ S8.6 setup (C1)

test('C1 S8.6: setup refuses anything but a reference in --client-id and --client-secret, before any spawn', async t => {
  for (const [id, secret] of [
    ['lin_client_value', SECRET_REF],
    [ID_REF, 'lin_secret_value'],
    ['pass://Agents/item', SECRET_REF],
    [ID_REF, 'pass://Agents/item/field/extra'],
    ['pass://Agents/it"em/field', SECRET_REF],
  ]) {
    const w = world(t);
    assert.equal(await main(['setup', '--provider', 'claude', '--name', 'linear-homunculus', '--client-id', id, '--client-secret', secret], w.io), 1);
    assert.equal(refusal(w), 'ref');
    assert.equal(w.spawns.length, 0);
    assert.equal(fs.existsSync(configFile(w.io)), false);
  }
});

test('C1 S8.6: setup refuses when signet is off, and when signet is not ready by either line', async t => {
  const off = world(t, { signetOn: false });
  assert.equal(await main(setupArgs(), off.io), 1);
  assert.equal(refusal(off), 'signet/off');
  assert.equal(off.spawns.length, 0);
  for (const [statusOut, statusCode] of [
    ['token: absent\npass-cli: /bin/pass-cli 1.4.2\n', 0],
    ['token: present\npass-cli: missing\n', 0],
    ['token: present\n', 0],
    ['token: present\npass-cli: /bin/pass-cli 1.4.2\n', 1],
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

test('C1 S8.6: setup refuses in a cloud session, before anything else', async t => {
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

// ------------------------------------------------------------ S8.7 requests (C3)

test('C3 S8.7: NODE_TLS_REJECT_UNAUTHORIZED=0 refuses before any request or signet call', async t => {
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

test('C3 S3.7: a request that fails at the network says so and prints no value', async t => {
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
  assert.match(text, /^claude token: present, expires 2027-01-06, scopes comments:create,issues:create,read,write$/m);
  assert.match(text, /^codex: not set up$/m);
  assert.match(text, /^antigravity: not set up$/m);
  w.state.storeDown = true;
  clear(w);
  assert.equal(await main(['status', '--provider', 'claude'], w.io), 0);
  assert.match(w.out.join(''), /^claude token: unknown \(the store is not answering\)$/m);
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

test('C3 S3.7: the three URLs are the spec\'s, exactly', () => {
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

test('C4 S4.7: a stale lock whose rename moves another minter\'s fresh lock puts it back, so only one minter holds it', async t => {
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

test('C4 S4.7: a lock that holds no process id is stale; one being written is held', async t => {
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
