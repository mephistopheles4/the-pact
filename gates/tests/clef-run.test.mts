// PACT-64, T2: the supervisor, ensure, stop, status and remove.
// A stub stands in for llama-server: a node script that checks the key it is
// given, records its arguments and environment, and answers by a mode. Nothing
// here downloads or runs the real server.

import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync as clefRm, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { fork, spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createServer, request } from 'node:http';
import { Server } from 'node:net';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import * as clef from '../../pact/tools/clef.mts';
import { REPO } from './text.mts';
import { longTmp, tempDir } from './tree.mts';
import { afterImmediates, alive, until } from './wait.mts';

/** What serverArgs takes; the tests leave out the fields a case has no use for. */
type ServerArgs = Parameters<typeof clef.serverArgs>[0];

const CLEF_PATH = join(REPO, 'pact', 'tools', 'clef.mts');
const WIN = process.platform === 'win32';

const STUB = `
import { createServer } from 'node:http';
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
const [cfgPath, ...args] = process.argv.slice(2);
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const arg = n => args[args.indexOf(n) + 1];
const key = readFileSync(arg('--api-key-file'), 'utf8').trim();
// Moved into place whole, so a test that sees the file can read it. Windows can refuse a move for a moment.
writeFileSync(cfg.record + '.partial', JSON.stringify({ args, cwd: process.cwd(), env: process.env, pid: process.pid, key }));
for (;;) {
  try { renameSync(cfg.record + '.partial', cfg.record); break; } catch (e) { if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; }
}
if (cfg.exitAfterMs) setTimeout(() => process.exit(1), cfg.exitAfterMs);
if (cfg.ignoreTerm) process.on('SIGTERM', () => {});
// A server busy on the keeper's pipes: a broken pipe is an error event, which this one ignores, so only a signal ends it.
if (cfg.writeLoop) { process.stdout.on('error', () => {}); setInterval(() => process.stdout.write('loading\\n'), 5); }
createServer(async (req, res) => {
  // /props as b12211 answers it: the ready check comes before the key check.
  if (req.url === '/props') {
    const how = req.headers.authorization === undefined ? 'none' : req.headers.authorization === 'Bearer ' + key ? 'right' : 'wrong';
    if (cfg.propsLog) appendFileSync(cfg.propsLog, how + '\\n');
    if (cfg.anyBearer) { res.writeHead(200); return res.end('{}'); }
    if (cfg.stranger) { res.writeHead(cfg.stranger === 'any key' && how !== 'none' ? 200 : 401); return res.end('{}'); }
    if (cfg.propsNotReady || cfg.notReady || (cfg.readyWhen && !existsSync(cfg.readyWhen))) { res.writeHead(503); return res.end('{}'); }
    res.writeHead(how === 'right' ? 200 : 401);
    return res.end('{}');
  }
  if (req.headers.authorization !== 'Bearer ' + key) { res.writeHead(401); return res.end('no'); }
  if (req.url === '/health') {
    if (cfg.notReady || (cfg.readyWhen && !existsSync(cfg.readyWhen))) { res.writeHead(503); return res.end('{}'); }
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end('{"status":"ok"}');
  }
  let b = '';
  req.on('data', c => (b += c));
  // 'arrived' is written as the forward reaches the stub, before its answer delay: the forward is in flight from then.
  req.on('end', () => {
    if (cfg.arrived) appendFileSync(cfg.arrived, 'x\\n');
    const answer = () => {
    appendFileSync(cfg.requests, 'x\\n');
    if (cfg.mode === 'status500') { res.writeHead(500); return res.end('SECRET-SERVER-TEXT'); }
    if (cfg.mode === 'text') { res.writeHead(200); return res.end('SECRET-SERVER-TEXT'); }
    const { questions } = JSON.parse(b);
    const out = {};
    for (const [id, q] of Object.entries(questions)) {
      // The shapes below are b12211's own: each answer carries its question's type and a confidence.
      if (cfg.mode === 'range') out[id] = q.type === 'choice' ? { type: 'choice', choice: Object.keys(q.criteria)[0], probabilities: Object.fromEntries(Object.keys(q.criteria).map(k => [k, 5])) } : { type: q.type, [q.type]: 5 };
      else if (q.type === 'noul') out[id] = { type: 'noul', noul: 0.5, confidence: 0.5 };
      else if (q.type === 'score') out[id] = { type: 'score', score: 0.25 };
      else {
        const ks = Object.keys(q.criteria);
        out[id] = { type: 'choice', choice: cfg.mode === 'badchoice' ? 'zzz' : ks[0], probabilities: Object.fromEntries(ks.map(k => [k, 1 / ks.length])), confidence: 0.5 };
        if (cfg.mode === 'extra') out[id].extra = 'SECRET-SERVER-TEXT';
      }
    }
    if (cfg.mode === 'extraid') out.zzz = { type: 'noul', noul: 0.5 };
    // 'bare' is the shape the first build assumed: the answers without b12211's wrapper.
    const reply = cfg.mode === 'bare' ? out : { model: 'SECRET-SERVER-TEXT', answers: out, usage: { input_tokens: 1, output_tokens: 0 } };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(reply));
    };
    // 'release' holds the answer until the test writes that file; one it never writes holds it for good.
    const held = () => (cfg.release && !existsSync(cfg.release) ? setTimeout(held, 5) : answer());
    setTimeout(held, cfg.answerDelayMs || 0);
  });
}).listen(Number(arg('--port')), '127.0.0.1', function () {
  if (cfg.listening) writeFileSync(cfg.listening, this.address().port + '\\n');
});
`;

/** The fixture's own folder. On Windows a stopped server can hold it for a moment, so the removal retries, for about 3 s at most, then fails the test. */
function fixtureDir(t) {
  const d = mkdtempSync(join(longTmp(), 'clef-run-'));
  t.after(() => clefRm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  return d;
}

/** A set-up clef folder with placeholder files, the stub, and its config. */
function fixture(t, cfgExtra = {}) {
  // Registered before the folder's own clean-up, so the servers stop first: a running server holds its folder on Windows.
  const stoppers = [];
  t.after(async () => {
    for (const s of stoppers.reverse()) await Promise.resolve(s()).catch(() => {});
  });
  const root = fixtureDir(t);
  const cfgHome = join(root, 'cfg');
  const dir = join(cfgHome, 'pact-clef');
  const key = Object.keys(clef.SERVER.archives)[0];
  const a = clef.SERVER.archives[key];
  const p = clef.paths(dir);
  mkdirSync(p.runtime, { recursive: true });
  mkdirSync(p.models, { recursive: true });
  writeFileSync(join(p.runtime, clef.destName(a.exe, a.exe)), 'x');
  writeFileSync(p.model, 'x');
  writeFileSync(p.setup, JSON.stringify({ platform: key, tag: clef.SERVER.tag, model: clef.MODEL.sha256, backend: 'cpu', node: process.execPath }));
  const stub = join(root, 'stub.mjs');
  const cfg = join(root, 'stub.json');
  const record = join(root, 'record.json');
  const requests = join(root, 'requests.txt');
  writeFileSync(stub, STUB);
  writeFileSync(cfg, JSON.stringify({ record, requests, ...cfgExtra }));
  const forwarded = () => (existsSync(requests) ? readFileSync(requests, 'utf8').split('\n').filter(Boolean).length : 0);
  // On macOS serve runs its server through the keeper, whose own limit to name it is 10 s; this one only ends a hang.
  const exe = { exe: process.execPath, exePrefix: [stub, cfg], pdeathsig: false, keeperPidMs: 60_000 };
  const recorded = () => until(() => JSON.parse(readFileSync(record, 'utf8')), 'the stub records its arguments');
  const setCfg = extra => writeFileSync(cfg, JSON.stringify({ record, requests, ...cfgExtra, ...extra }));
  return { root, cfgHome, dir, p, stub, cfg, record, exe, recorded, setCfg, forwarded, stoppers, run: clef.runPaths(dir) };
}

async function startServe(t, f, opts = {}) {
  const h = await clef.serve({ dir: f.dir, ...f.exe, idleMs: 60_000, checkMs: 60_000, pollMs: 50, ...opts });
  f.stoppers.push(() => h.stop('test'));
  return h;
}

const ready = f => until(async () => {
  const live = await clef.liveSupervisor(f.dir);
  return live?.health.ready && live;
}, 'the supervisor gets ready');
const started = f => until(() => clef.liveSupervisor(f.dir), 'the supervisor writes run.json');

function call({ port, path = '/v1/systemone', method = 'POST', headers = {}, body, host = `127.0.0.1:${port}`, raw, chunked = false }: any) {
  return new Promise<any>((resolveP, reject) => {
    const data = raw ?? (body === undefined ? null : Buffer.from(JSON.stringify(body)));
    const h = { host, ...headers };
    if (data) {
      if (!('content-type' in h)) h['content-type'] = 'application/json';
      // without a content-length node sends the body chunked
      if (!chunked) h['content-length'] = String(data.length);
    }
    const req = request({ host: '127.0.0.1', port, path, method, headers: h, agent: false }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolveP({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

const QUESTIONS = {
  a: { type: 'noul', instructions: 'x' },
  b: { type: 'score', instructions: 'y' },
  c: { type: 'choice', instructions: 'z', criteria: { yes: 'ok', no: 'not ok' } },
};

// ------------------------------------------------------------ pure pieces

// #PACT-106 C1: the list is fixed, with -c 65536 -ub 8192 -b 8192 on every backend.
test('serverArgs: the list is fixed, the key is a file, and Vulkan adds -ngl 99', () => {
  const a = clef.serverArgs({ port: 4242, keyFile: '/k/run.key', modelPath: '/m/x.gguf', vulkan: false } as ServerArgs);
  assert.deepEqual(a, ['--host', '127.0.0.1', '--port', '4242', '--api-key-file', '/k/run.key', '--no-webui', '--no-slots', '--cors-origins', 'http://127.0.0.1.invalid', '-c', '65536', '-ub', '8192', '-b', '8192', '-m', '/m/x.gguf']);
  const v = clef.serverArgs({ port: 4242, keyFile: '/k/run.key', modelPath: '/m/x.gguf', vulkan: true } as ServerArgs);
  assert.deepEqual(v, [...a.slice(0, 10), '-ngl', '99', ...a.slice(10)]);
  assert.ok(!a.includes('--api-key'), 'no key on the command line');
  // Metal offloads as Vulkan does; macOS's CPU key names no device, so Metal is never used.
  assert.deepEqual(clef.serverArgs({ port: 4242, keyFile: '/k/run.key', modelPath: '/m/x.gguf', metal: true } as ServerArgs), v);
  const c = clef.serverArgs({ port: 4242, keyFile: '/k/run.key', modelPath: '/m/x.gguf', noDevice: true } as ServerArgs);
  assert.deepEqual(c, [...a.slice(0, 10), '--device', 'none', ...a.slice(10)]);
  assert.ok(!c.includes('-ngl'));
});

// #PACT-91 C-U11: `-nr` ends the list on a CPU backend, after `--device none`, and never appears on Vulkan or Metal.
test('serverArgs: a CPU backend ends with -nr, after --device none, and a GPU backend never holds it', () => {
  const base = { port: 4242, keyFile: '/k/run.key', modelPath: '/m/x.gguf' };
  const cpu = clef.serverArgs({ ...base, cpu: true } as ServerArgs);
  assert.deepEqual(cpu.slice(-3), ['-m', '/m/x.gguf', '-nr']);
  assert.deepEqual(cpu.slice(0, -1), clef.serverArgs(base as ServerArgs), 'the CPU list is the plain list plus -nr');
  const mac = clef.serverArgs({ ...base, cpu: true, noDevice: true } as ServerArgs);
  assert.deepEqual(mac.slice(0, -1), clef.serverArgs({ ...base, noDevice: true } as ServerArgs), 'the macOS CPU list is the no-device list plus -nr');
  assert.equal(mac.at(-1), '-nr');
  assert.ok(mac.indexOf('--device') < mac.indexOf('-nr'));
  for (const gpu of [{ vulkan: true }, { metal: true }, {}]) assert.ok(!clef.serverArgs({ ...base, ...gpu } as ServerArgs).includes('-nr'), JSON.stringify(gpu));
});

// #PACT-91 C-U11: serve passes the setup's backend, so every CPU key (macOS arm64 CPU included) launches with -nr last and no GPU key does.
for (const [backend, nr] of [['cpu', true], ['vulkan', false], ['metal', false]]) {
  test(`serve: a ${backend} setup launches the server ${nr ? 'with -nr last' : 'without -nr'}`, async t => {
    const f = fixture(t);
    const setup = JSON.parse(readFileSync(f.p.setup, 'utf8'));
    writeFileSync(f.p.setup, JSON.stringify({ ...setup, backend }));
    await startServe(t, f);
    const rec = await f.recorded();
    if (nr) assert.equal(rec.args.at(-1), '-nr');
    else assert.ok(!rec.args.includes('-nr'));
  });
}

test('launchCommand: Linux goes through /usr/bin/setpriv --pdeathsig KILL, and the seam drops it', () => {
  const args = ['--x'];
  assert.deepEqual(clef.launchCommand({ platform: 'linux', exe: '/r/llama-server', args }), { file: '/usr/bin/setpriv', args: ['--pdeathsig', 'KILL', '--', '/r/llama-server', '--x'] });
  assert.deepEqual(clef.launchCommand({ platform: 'win32', exe: 'C:\\r\\llama-server.exe', args }), { file: 'C:\\r\\llama-server.exe', args });
  assert.deepEqual(clef.launchCommand({ platform: 'linux', exe: '/r/llama-server', args, pdeathsig: false }), { file: '/r/llama-server', args });
});

test('serveEnv: only the named names pass, PATH is set, LD_LIBRARY_PATH only on Linux', () => {
  const env = { SYSTEMROOT: 'C:\\W', HOME: '/h', PATH: '/evil', GGML_BACKEND_PATH: '/e', LLAMA_ARG_X: '1', HF_TOKEN: 's', VK_ICD_FILENAMES: '/e', NODE_OPTIONS: '--require x', SECRET: 's' };
  const w = clef.serveEnv(env, 'win32', 'C:\\r');
  assert.deepEqual(Object.keys(w).sort(), ['HOME', 'PATH', 'SYSTEMROOT']);
  assert.equal(w.PATH, 'C:\\W\\System32;C:\\W');
  const l = clef.serveEnv(env, 'linux', '/r');
  assert.deepEqual(Object.keys(l).sort(), ['HOME', 'LD_LIBRARY_PATH', 'PATH', 'SYSTEMROOT']);
  assert.equal(l.PATH, '/usr/bin:/bin');
  assert.equal(l.LD_LIBRARY_PATH, '/r');
  assert.equal(clef.serveEnv({ ...env, TMPDIR: '/t' }, 'linux', '/r').TMPDIR, undefined, 'TMPDIR passes on macOS only');
  // On macOS the caller's TMPDIR passes, and no DYLD_* or library path is set.
  const m = clef.serveEnv({ ...env, TMPDIR: '/var/folders/x/T/', DYLD_INSERT_LIBRARIES: '/e.dylib', DYLD_LIBRARY_PATH: '/e' }, 'darwin', '/r');
  assert.deepEqual(Object.keys(m).sort(), ['HOME', 'PATH', 'SYSTEMROOT', 'TMPDIR']);
  assert.equal(m.PATH, '/usr/bin:/bin');
  assert.equal(m.TMPDIR, '/var/folders/x/T/');
});

test('checkedAnswer: a body built from checked values, and every other shape is null', () => {
  const ok = { a: { noul: 0.5 }, b: { score: 1 }, c: { choice: 'yes', probabilities: { yes: 0.4, no: 0.6 } } };
  assert.deepEqual(clef.checkedAnswer(QUESTIONS, ok), ok);
  const bad = [
    { ...ok, a: { noul: 1.5 } },
    { ...ok, a: { noul: -0.1 } },
    { ...ok, a: { noul: '0.5' } },
    { ...ok, a: { noul: null } },
    { ...ok, a: { noul: 0.5, extra: 1 } },
    { ...ok, a: { score: 0.5 } },
    { ...ok, b: { score: NaN } },
    { ...ok, c: { choice: 'maybe', probabilities: { yes: 0.4, no: 0.6 } } },
    { ...ok, c: { choice: 'yes', probabilities: { yes: 0.4 } } },
    { ...ok, c: { choice: 'yes', probabilities: { yes: 0.4, no: 0.6, maybe: 0.1 } } },
    { ...ok, c: { choice: 'yes', probabilities: { yes: 2, no: 0.6 } } },
    { ...ok, c: { choice: 'yes' } },
    { ...ok, c: { choice: 'yes', probabilities: { yes: 0.4, no: 0.6 }, extra: 'x' } },
    { a: ok.a, b: ok.b },
    { ...ok, d: { noul: 0.5 } },
    { ...ok, a: 'text' },
    [],
    null,
  ];
  for (const b of bad) assert.equal(clef.checkedAnswer(QUESTIONS, b), null, JSON.stringify(b));
  assert.equal(clef.checkedAnswer(QUESTIONS, JSON.parse('{"a":{"noul":0.5},"b":{"score":1},"__proto__":{"x":1}}')), null);
  const odd = { constructor: { type: 'noul' } };
  assert.equal(clef.checkedAnswer(odd, {}), null, 'a name inherited from Object.prototype is not an answer');
  assert.equal(clef.checkedAnswer({ a: { type: 'noul' } }, { a: { noul: 0.5 } }).a.noul, 0.5);
  assert.equal(clef.checkedAnswer({ a: { type: 'weird' } }, { a: { noul: 0.5 } }), null);
});

test('serverAnswer: b12211\'s own reply shape gives the checked body, and the bare shape and any other wrapper are null', () => {
  // The reply b12211 sent for a noul and a choice question on the owner's machine (T4), with the numbers shortened.
  const real = {
    model: 'a-path-that-never-reaches-a-caller.gguf',
    answers: {
      a: { type: 'noul', noul: 0.0085 },
      c: { type: 'choice', choice: 'no', probabilities: { yes: 0.015, no: 0.97 }, confidence: 0.957 },
    },
    usage: { input_tokens: 251, output_tokens: 0 },
  };
  const qs = { a: QUESTIONS.a, c: QUESTIONS.c };
  assert.deepEqual(clef.serverAnswer(qs, real), { a: { noul: 0.0085 }, c: { choice: 'no', probabilities: { yes: 0.015, no: 0.97 } } });
  const bare = real.answers;
  assert.equal(clef.serverAnswer(qs, bare), null, 'the answers without the wrapper');
  const bad = [
    { ...real, answers: undefined },
    { ...real, answers: null },
    { ...real, answers: [] },
    { ...real, answers: 'text' },
    { ...real, answers: { ...real.answers, a: { type: 'choice', noul: 0.5 } } },
    { ...real, answers: { ...real.answers, a: { type: 'noul', noul: 0.5, confidence: 2 } } },
    { ...real, answers: { ...real.answers, a: { type: 'noul', noul: 0.5, confidence: -0.1 } } },
    { ...real, answers: { ...real.answers, a: { type: 'noul', noul: 0.5, legend: { 0: 'x' } } } },
    { ...real, answers: { ...real.answers, a: { type: 'noul', noul: 0.5, extra: 'x' } } },
    { ...real, answers: { ...real.answers, c: { type: 'noul', choice: 'no', probabilities: { yes: 0.1, no: 0.9 } } } },
    { ...real, answers: { ...real.answers, zzz: { type: 'noul', noul: 0.5 } } },
    [],
    null,
    'text',
  ];
  for (const b of bad) assert.equal(clef.serverAnswer(qs, b), null, JSON.stringify(b));
});

// ------------------------------------------------------------ the supervisor, in process

test('serve: an answer is built from checked values, with the fixed server arguments and a named environment', async t => {
  const f = fixture(t);
  await startServe(t, f);
  const live = await ready(f);
  const { port } = live.run;
  const r = await call({ port, body: { state: { s: 1 }, questions: QUESTIONS } });
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.text), { a: { noul: 0.5 }, b: { score: 0.25 }, c: { choice: 'yes', probabilities: { yes: 0.5, no: 0.5 } } });
  const rec = await f.recorded();
  const i = n => rec.args.indexOf(n);
  assert.equal(rec.args[i('--host') + 1], '127.0.0.1');
  assert.notEqual(Number(rec.args[i('--port') + 1]), port, 'the server has its own port');
  assert.equal(rec.args[i('--api-key-file') + 1], f.run.key);
  for (const flag of ['--no-webui', '--no-slots']) assert.ok(rec.args.includes(flag), flag);
  assert.ok(!rec.args.includes(rec.key), 'no key on the command line');
  assert.equal(readFileSync(f.run.key, 'utf8').trim(), rec.key);
  assert.equal(statSync(f.p.runtime).isDirectory(), true);
  assert.equal(rec.cwd.toLowerCase(), f.p.runtime.toLowerCase(), 'the server runs from runtime/<tag>/');
  const allowed = new Set([...'SYSTEMROOT WINDIR TEMP TMP HOME USERPROFILE LOCALAPPDATA XDG_RUNTIME_DIR PATH LD_LIBRARY_PATH'.split(' ')]);
  // Windows itself fills in these when it starts a process for the user; none comes from the caller.
  if (WIN) for (const n of ['HOMEDRIVE', 'HOMEPATH', 'LOGONSERVER', 'SYSTEMDRIVE', 'USERDOMAIN', 'USERNAME']) allowed.add(n);
  // macOS's own runtime sets this one in each process it starts, when it is missing; it never comes from the caller.
  if (process.platform === 'darwin') for (const n of [MAC_OWN, 'TMPDIR']) allowed.add(n);
  for (const k of Object.keys(rec.env)) assert.ok(allowed.has(k.toUpperCase()), `${k} is not on the list`);
  const run = JSON.parse(readFileSync(f.run.run, 'utf8'));
  assert.deepEqual(Object.keys(run).sort(), ['pid', 'port', 'run', 'serverPid', 'started']);
  assert.equal(run.serverPid, rec.pid);
});

// PACT-381: the port is free from the pick until the server binds it, so it lies below the range the system gives other sockets from.
test('serve: the server\'s port is one the system hands to no other socket', async t => {
  const f = fixture(t);
  await startServe(t, f);
  const { args } = await f.recorded();
  const port = Number(args[args.indexOf('--port') + 1]);
  // Windows and macOS hand out ports from 49152 up; Linux says where its range starts.
  const first = process.platform === 'linux' ? Number(readFileSync('/proc/sys/net/ipv4/ip_local_port_range', 'utf8').trim().split(/\s+/)[0]) : 49152;
  assert.ok(port >= 1024 && port < first, `port ${port} is below ${first}`);
});

test('serve: the environment a caller holds never reaches the server', async t => {
  const f = fixture(t);
  const env = { ...process.env, GGML_BACKEND_PATH: '/evil', LLAMA_ARG_HOST: '0.0.0.0', HF_TOKEN: 'secret', NODE_OPTIONS: '--require x', VK_ICD_FILENAMES: '/evil' };
  await startServe(t, f, { env });
  const rec = await f.recorded();
  for (const k of Object.keys(rec.env)) assert.doesNotMatch(k, /^(GGML_|LLAMA_|HF_|VK_|NODE_)/i, k);
});

test('serve: each request is checked, refused with a fixed reason, and never echoed', async t => {
  const f = fixture(t);
  await startServe(t, f);
  const { port } = (await ready(f)).run;
  const body = { state: {}, questions: QUESTIONS };
  const refused = async (word, status, o) => {
    const r = await call({ port, ...o });
    assert.equal(r.status, status, word);
    assert.deepEqual(JSON.parse(r.text), { error: word });
  };
  await refused('host', 400, { body, host: 'localhost' });
  await refused('host', 400, { body, host: `127.0.0.1:${port + 1}` });
  await refused('origin', 403, { body, headers: { origin: 'http://evil.example' } });
  // A page served from another port on this machine is still another origin.
  await refused('origin', 403, { body, headers: { origin: `http://127.0.0.1:${port}` } });
  await refused('route', 404, { path: '/v1/other', body });
  await refused('route', 404, { path: '/props', method: 'GET' });
  await refused('method', 405, { method: 'GET', path: '/v1/systemone' });
  await refused('content-type', 415, { body, headers: { 'content-type': 'text/plain' } });
  await refused('too-large', 413, { raw: Buffer.alloc(300 * 1024, 0x20) });
  await refused('body', 400, { raw: Buffer.from('not json') });
  await refused('body', 400, { body: { state: {} } });
  await refused('body', 400, { body: { state: {}, questions: {} } });
  await refused('body', 400, { body: { state: {}, questions: { a: { type: 'other' } } } });
  await refused('body', 400, { body: { state: {}, questions: { a: { type: 'choice' } } } });
  await refused('too-large', 413, { raw: Buffer.alloc(300 * 1024, 0x20), chunked: true });
  assert.equal(f.forwarded(), 0, 'no refused request reached the server');
  const ok = await call({ port, path: '/health', method: 'GET' });
  assert.equal(ok.status, 200);
  assert.deepEqual(Object.keys(JSON.parse(ok.text)).sort(), ['pid', 'ready', 'run', 'serverPid']);
});

test('serve: a server body that is not an exact answer becomes 502 no-answer, and none of its text reaches the caller', async t => {
  for (const mode of ['range', 'badchoice', 'extra', 'extraid', 'bare', 'text', 'status500']) {
    const f = fixture(t, { mode });
    const h = await startServe(t, f);
    const { port } = (await ready(f)).run;
    const r = await call({ port, body: { state: {}, questions: QUESTIONS } });
    assert.equal(r.status, 502, mode);
    assert.deepEqual(JSON.parse(r.text), { error: 'no-answer' }, mode);
    assert.doesNotMatch(r.text, /SECRET/, mode);
    assert.doesNotMatch(readFileSync(f.run.log, 'utf8'), /SECRET/, `${mode}: not in the log`);
    await h.stop('test');
  }
});

test('serve: serve.log holds reason words and counts, never a token, key, body or argument, and is capped', async t => {
  const f = fixture(t);
  writeFileSync(f.run.log, 'x'.repeat(1_200_000));
  await startServe(t, f);
  const live = await ready(f);
  await call({ port: live.run.port, body: { state: { secret: 'BODY-TEXT' }, questions: QUESTIONS } });
  const log = readFileSync(f.run.log, 'utf8');
  assert.ok(log.length < 100_000, 'a log past 1 MB starts again');
  const rec = await f.recorded();
  for (const bad of [rec.key, 'BODY-TEXT', 'SECRET-SERVER-TEXT', f.p.model, 'api-key-file']) assert.ok(!log.includes(bad), bad);
  assert.match(log, /forward answer ms \d+/);
});

test('serve: ends the server and itself after the idle time, removing run.json and run.key', async t => {
  const f = fixture(t);
  const clock = testClock();
  const h = await startServe(t, f, { idleMs: 400, checkMs: 20, now: clock.now });
  await ready(f);
  const rec = await f.recorded();
  clock.at += 401;
  assert.equal(await h.done, 'idle');
  assert.equal(existsSync(f.run.run), false);
  assert.equal(existsSync(f.run.key), false);
  await gone(rec.pid, 'the server is gone');
  assert.equal(await clef.liveSupervisor(f.dir), null);
});

/**
 * A clock for serve that moves only when the test moves it, so a busy runner cannot use up the idle time. `checked()` waits
 * for a check to read the clock: before ready each ready check reads it, and once ready, with no forward in flight, each idle
 * check does.
 */
function testClock() {
  const c: Record<string, any> = { at: Date.now(), reads: 0 };
  c.now = () => (c.reads++, c.at);
  c.checked = async () => {
    const n = c.reads;
    await until(() => c.reads > n, 'a check reads the clock');
  };
  return c;
}

test('serve: a forwarded request keeps it alive past the idle time', async t => {
  const f = fixture(t);
  const clock = testClock();
  const h = await clef.serve({ dir: f.dir, ...f.exe, idleMs: 700, checkMs: 20, pollMs: 50, now: clock.now });
  f.stoppers.push(() => h.stop('test'));
  const { port } = (await ready(f)).run;
  // 1200 ms pass in all, past the idle time, but never 700 without a request.
  for (let i = 0; i < 4; i++) {
    clock.at += 300;
    await clock.checked();
    const r = await call({ port, body: { state: {}, questions: QUESTIONS } });
    assert.equal(r.status, 200, `request ${i}`);
  }
});

// PACT-82: the idle time counts from the last forward's end, and never runs out while one is in flight.
test('serve: a forward slower than the idle time is answered, and the idle time counts from its end', async t => {
  const arrived = join(fixtureDir(t), 'arrived.txt');
  const f = fixture(t, { answerDelayMs: 300, arrived });
  const clock = testClock();
  const h = await clef.serve({ dir: f.dir, ...f.exe, idleMs: 400, checkMs: 20, pollMs: 50, now: clock.now });
  f.stoppers.push(() => h.stop('test'));
  const { port } = (await ready(f)).run;
  const body = { state: {}, questions: QUESTIONS };
  const slow = call({ port, body });
  // Once the forward reaches the stub it is in flight; the clock then moves past the idle time, and the stub's 300 ms
  // answer delay lets the idle checks run meanwhile. No check reads the clock while a forward is in flight, so none can be
  // waited for: a runner stalled past those 300 ms can make this half pass wrongly, never fail wrongly.
  await until(() => existsSync(arrived), 'the forward reaches the stub');
  clock.at += 1000;
  assert.equal((await slow).status, 200, 'the slow forward is answered');
  await clock.checked();
  assert.equal((await call({ port, body })).status, 200, 'still up after the forward ended');
});

test('serve: a server that exits ends the supervisor and records run.fail with a fixed word', async t => {
  const f = fixture(t, { exitAfterMs: 500 });
  const h = await clef.serve({ dir: f.dir, ...f.exe, idleMs: 60_000, checkMs: 60_000, pollMs: 50 });
  assert.equal(await h.done, 'exit');
  const fail = JSON.parse(readFileSync(f.run.fail, 'utf8'));
  assert.equal(fail.reason, 'exit');
  assert.equal(existsSync(f.run.run), false);
  assert.equal(existsSync(f.run.key), false);
  const rec = await f.recorded();
  const log = readFileSync(f.run.log, 'utf8');
  for (const bad of [rec.key, 'api-key-file', f.p.model, f.dir]) assert.ok(!log.includes(bad), `the log after a failed start holds no ${bad === rec.key ? 'key' : bad}`);
  assert.match(log, /stopped exit lines \d+/);
});

test('serve: a failure after the server is spawned ends the server and clears run.key before it is rethrown', async t => {
  const f = fixture(t);
  let calls = 0;
  const now = () => {
    calls += 1;
    if (calls === 2) {
      // The failure comes once the server has started and recorded itself, so the test can name its pid. This hook is
      // synchronous, so a child waits for the record and the hook waits for the child; the child's limit only ends a hang.
      const waiter = `const { existsSync } = await import('node:fs'); while (!existsSync(${JSON.stringify(f.record)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);`;
      const waited = spawnSync(process.execPath, ['--input-type=module', '-e', waiter], { timeout: 90_000 });
      if (waited.status !== 0) throw new Error('the server never recorded itself');
      throw new Error('boom');
    }
    return Date.now();
  };
  await assert.rejects(clef.serve({ dir: f.dir, ...f.exe, idleMs: 60_000, checkMs: 60_000, pollMs: 50, now }), /boom/);
  const rec = await f.recorded();
  await gone(rec.pid, 'the server is not left running');
  assert.equal(existsSync(f.run.key), false);
  assert.equal(JSON.parse(readFileSync(f.run.fail, 'utf8')).reason, 'exit');
});

test('serve: a stop leaves a newer run\'s key and run.json alone', async t => {
  const f = fixture(t);
  const h = await startServe(t, f);
  await ready(f);
  writeFileSync(f.run.key, 'another-runs-key\n');
  const newer = JSON.stringify({ port: 1, run: 'another-run', pid: 1, serverPid: 1, started: 'now' });
  writeFileSync(f.run.run, newer);
  await h.stop('test');
  assert.equal(readFileSync(f.run.key, 'utf8'), 'another-runs-key\n');
  assert.equal(readFileSync(f.run.run, 'utf8'), newer);
});

test('takeLock: a stale lock is taken over under run.lock.take, and not while another caller holds that step', t => {
  const f = fixture(t);
  writeFileSync(f.run.lock, '2000000000\n');
  mkdirSync(`${f.run.lock}.take`);
  assert.equal(clef.takeLock(f.dir), false, 'a caller is already taking it over');
  assert.equal(readFileSync(f.run.lock, 'utf8'), '2000000000\n', 'the lock is untouched');
  clefRm(`${f.run.lock}.take`, { recursive: true });
  assert.equal(clef.takeLock(f.dir), true);
  assert.equal(Number.parseInt(readFileSync(f.run.lock, 'utf8'), 10), process.pid);
  assert.equal(existsSync(`${f.run.lock}.take`), false, 'the step is released');
  assert.equal(clef.takeLock(f.dir, process.pid + 1), false, 'a live holder keeps it');
  clefRm(f.run.lock);
  writeFileSync(f.run.lock, '');
  assert.equal(clef.takeLock(f.dir), false, 'an empty lock that is being written is not stale');
  const aged = new Date(Date.now() - 60_000);
  utimesSync(f.run.lock, aged, aged);
  assert.equal(clef.takeLock(f.dir), true, 'an old empty lock is');
  clefRm(f.run.lock);
  mkdirSync(`${f.run.lock}.take`);
  writeFileSync(f.run.lock, '2000000000\n');
  const old = new Date(Date.now() - 60_000);
  utimesSync(`${f.run.lock}.take`, old, old);
  assert.equal(clef.takeLock(f.dir), false, 'this try is lost, but a step left by a dead caller is cleared');
  assert.equal(existsSync(`${f.run.lock}.take`), false);
  assert.equal(clef.takeLock(f.dir), true, 'the next try wins');
  clefRm(f.run.lock);
});

test('serve: a server that never gets ready times out with run.fail timeout', async t => {
  const f = fixture(t, { notReady: true });
  const h = await clef.serve({ dir: f.dir, ...f.exe, idleMs: 60_000, checkMs: 60_000, pollMs: 50, startTimeoutMs: 400 });
  assert.equal(await h.done, 'timeout');
  assert.equal(JSON.parse(readFileSync(f.run.fail, 'utf8')).reason, 'timeout');
  const live = await clef.liveSupervisor(f.dir);
  assert.equal(live, null);
});

test('serve: a request before the server is ready is 503 not-ready and is not forwarded', async t => {
  const f = fixture(t, { notReady: true });
  await startServe(t, f);
  const live = await started(f);
  const r = await call({ port: live.run.port, body: { state: {}, questions: QUESTIONS } });
  assert.equal(r.status, 503);
  assert.deepEqual(JSON.parse(r.text), { error: 'not-ready' });
  assert.equal(live.health.ready, false);
});

test('serve: when its own script changes it answers nothing more, ends the server and exits (off the list)', async t => {
  const f = fixture(t);
  const script = join(f.root, 'clef-copy.mjs');
  writeFileSync(script, '// a copy\n');
  const h = await clef.serve({ dir: f.dir, ...f.exe, idleMs: 60_000, checkMs: 60_000, pollMs: 50, scriptUrl: pathToFileURL(script).href });
  const { port } = (await ready(f)).run;
  const rec = await f.recorded();
  writeFileSync(script, '// a copy, changed\n');
  const r = await call({ port, body: { state: {}, questions: QUESTIONS } });
  assert.equal(r.status, 503);
  assert.deepEqual(JSON.parse(r.text), { error: 'stopping' });
  assert.equal(await h.done, 'changed');
  assert.equal(existsSync(f.run.run), false);
  assert.equal(existsSync(f.run.key), false);
  await gone(rec.pid, 'the server is gone');
});

test('serve: the once-a-minute check also ends it when its script is gone or only its mtime moved', async t => {
  const f = fixture(t);
  const script = join(f.root, 'clef-copy.mjs');
  writeFileSync(script, '// a copy\n');
  const h = await clef.serve({ dir: f.dir, ...f.exe, idleMs: 60_000, checkMs: 100, pollMs: 50, scriptUrl: pathToFileURL(script).href });
  await ready(f);
  const when = new Date(Date.now() + 5000);
  utimesSync(script, when, when);
  assert.equal(await h.done, 'changed');
  const g = fixture(t);
  const script2 = join(g.root, 'clef-copy.mjs');
  writeFileSync(script2, '// a copy\n');
  const h2 = await clef.serve({ dir: g.dir, ...g.exe, idleMs: 60_000, checkMs: 100, pollMs: 50, scriptUrl: pathToFileURL(script2).href });
  await ready(g);
  clefRm(script2);
  assert.equal(await h2.done, 'changed');
});

test('serve: a folder that is not set up fails with clef-setup and run.fail setup, and starts no server', async t => {
  const f = fixture(t);
  writeFileSync(f.p.setup, JSON.stringify({ platform: 'x', tag: 'b1', model: 'y' }));
  await assert.rejects(clef.serve({ dir: f.dir, ...f.exe }), e => e instanceof clef.Refused && e.code === 'clef-setup');
  assert.equal(JSON.parse(readFileSync(f.run.fail, 'utf8')).reason, 'exit');
  assert.equal(existsSync(f.record), false, 'the stub never started');
});

// ------------------------------------------------------------ the forward timeout

// #PACT-93 C-U12
test('forwardTimeoutMs: 180 s on a CPU backend, 60 s on each GPU backend', () => {
  assert.deepEqual(['cpu', 'vulkan', 'metal'].map(clef.forwardTimeoutMs), [180_000, 60_000, 60_000]);
});

// #PACT-93 C-U12: the forward's bound is its backend's: an idle bound, no bytes for 180 s on a CPU or 60 s on a GPU. serve shows
// the test each forward's request, whose timeout is that bound. The test reads it, and where 100 s on its own clock passes it,
// fires the request's own timeout, as the socket would; otherwise it lets the stub's held answer go. No real time decides the
// result. A serve that set no timeout, or the wrong one, fails the first assert.
for (const [backend, status] of [['cpu', 200], ['vulkan', 502]]) {
  test(`serve: on a ${backend} setup, an answer between the two bounds is ${status}`, async t => {
    const dir = fixtureDir(t);
    const [arrived, release] = [join(dir, 'arrived'), join(dir, 'release')];
    const f = fixture(t, { arrived, release });
    const setup = JSON.parse(readFileSync(f.p.setup, 'utf8'));
    writeFileSync(f.p.setup, JSON.stringify({ ...setup, backend }));
    const forwards = [];
    await startServe(t, f, { onForward: req => forwards.push(req) });
    const { port } = (await ready(f)).run;
    const r = call({ port, body: { state: {}, questions: QUESTIONS } });
    await until(() => existsSync(arrived), 'the forward reaches the stub');
    assert.deepEqual(forwards.map(req => req.timeout), [clef.forwardTimeoutMs(backend)], 'the forward\'s idle bound is its backend\'s');
    if (100_000 >= forwards[0].timeout) forwards[0].emit('timeout');
    else writeFileSync(release, '');
    const res = await r;
    assert.equal(res.status, status, res.text);
    if (status === 502) assert.deepEqual(JSON.parse(res.text), { error: 'no-answer' });
  });
}

// ------------------------------------------------------------ a server that ends while loading

// #PACT-93 C-U13: the exit code is known on the setpriv and job-object lines; the keeper's message carries none.
for (const [line, code] of [['setpriv', 1], ['keeper', 'unknown']]) {
  test(`serve on the ${line} line: a server that exits before ready records stage load and code ${code}`, async t => {
    const f = fixture(t, { exitAfterMs: 300, notReady: true });
    const h = await startServe(t, f, { line });
    assert.equal(await h.done, 'exit');
    const { time, ...fail } = JSON.parse(readFileSync(f.run.fail, 'utf8'));
    assert.deepEqual(fail, { reason: 'exit', stage: 'load', code, platform: Object.keys(clef.SERVER.archives)[0] });
  });
}

// #PACT-93 C-U13: a later exit is stage serve, and the load line is a load crash's alone
test('serve: a server that ends after ready records stage serve, and no load line is said', async t => {
  const f = fixture(t);
  const h = await startServe(t, f);
  const live = await ready(f);
  const said = async () => (await clef.statusRun({ dir: f.dir })).lines.filter(l => l.startsWith('the server stopped while loading'));
  // An earlier load crash's record says nothing once a server is ready.
  writeFileSync(f.run.fail, JSON.stringify({ time: Date.now(), reason: 'exit', stage: 'load', code: 1, platform: Object.keys(clef.SERVER.archives)[0] }));
  assert.deepEqual(await said(), []);
  process.kill(live.run.serverPid, 'SIGKILL');
  assert.equal(await h.done, 'exit');
  assert.equal(JSON.parse(readFileSync(f.run.fail, 'utf8')).stage, 'serve');
  assert.deepEqual(await said(), []);
  assert.deepEqual(await ensure(f), { out: { state: 'failed', reason: 'exit' }, code: 4 });
});

const loadLine = (key, code) => `the server stopped while loading the model on ${key} (${code}); this build may not support this CPU or system. See docs/clef.md`;

// #PACT-93 C-U13: the whole line is compared, so it can hold no server text, run id or run.key value.
test('ensure and status: after a load crash both say the fixed line, and add setup --cpu on a GPU backend only', async t => {
  const f = fixture(t, { exitAfterMs: 300, notReady: true });
  const key = Object.keys(clef.SERVER.archives)[0];
  const line = loadLine(key, 1);
  const supervisorCommand = wrapperFor(f, `, line: 'setpriv'`);
  f.stoppers.push(() => stopFixture(f));
  assert.deepEqual(await ensure(f, { wait: LONG_WAIT, supervisorCommand }), { out: { state: 'failed', reason: 'exit' }, code: 4, note: line });
  const said = [];
  const errs = [];
  // CLAUDE_CONFIG_DIR names the fixture's own home, so main works on the same clef folder.
  assert.equal(await clef.main(['ensure'], { env: { CLAUDE_CONFIG_DIR: f.cfgHome }, cwd: fixtureDir(t), chdir: () => {}, out: l => said.push(l), err: l => errs.push(l) }), 4);
  assert.deepEqual(said, ['{"state":"failed","reason":"exit"}']);
  assert.deepEqual(errs, [line]);
  assert.ok((await clef.statusRun({ dir: f.dir })).lines.includes(line));
  const setup = JSON.parse(readFileSync(f.p.setup, 'utf8'));
  writeFileSync(f.p.setup, JSON.stringify({ ...setup, backend: 'vulkan' }));
  const gpu = `${line}; try \`clef setup --cpu\``;
  assert.equal((await ensure(f, { supervisorCommand })).note, gpu);
  assert.ok((await clef.statusRun({ dir: f.dir })).lines.includes(gpu));
  // A record another build left, as before a new setup, is not said of this one.
  const fail = JSON.parse(readFileSync(f.run.fail, 'utf8'));
  writeFileSync(f.run.fail, JSON.stringify({ ...fail, platform: 'another-key' }));
  assert.equal((await ensure(f, { supervisorCommand })).note, undefined);
  assert.ok(!(await clef.statusRun({ dir: f.dir })).lines.some(l => l.startsWith('the server stopped while loading')));
});

// ------------------------------------------------------------ ensure, stop, status, remove

function wrapperFor(f, extra = '') {
  const wrapper = join(f.root, 'supervise.mjs');
  writeFileSync(wrapper, `import { serve } from ${JSON.stringify(pathToFileURL(CLEF_PATH).href)};
import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(join(f.root, 'supervisor-env.json'))}, JSON.stringify({ env: process.env, cwd: process.cwd() }));
const h = await serve({ dir: ${JSON.stringify(f.dir)}, exe: ${JSON.stringify(process.execPath)}, exePrefix: ${JSON.stringify(f.exe.exePrefix)}, pdeathsig: false, idleMs: 60000, checkMs: 60000, pollMs: 50, keeperPidMs: 60000 ${extra} });
await h.done;
`);
  return () => ({ file: process.execPath, args: [wrapper] });
}

/** Waits for a supervisor that is still starting to write run.json, then stops it. */
async function stopFixture(f) {
  const lockPid = () => Number.parseInt(existsSync(f.run.lock) ? readFileSync(f.run.lock, 'utf8') : '', 10);
  await until(() => !existsSync(f.run.lock) || existsSync(f.run.run) || !alive(lockPid()), 'a starting supervisor writes run.json or lets go of run.lock');
  await clef.stopRun({ dir: f.dir });
}

/** Seconds an ensure waits for ready: the most it takes, so it only ends a hang. */
const LONG_WAIT = 60;
const ensure = (f, o: Record<string, any> = {}): Promise<any> => clef.ensure({ dir: f.dir, ...o, supervisorCommand: o.supervisorCommand ?? wrapperFor(f) });

/** A live process that is not a supervisor, ended when the fixture is. */
function sleeperProcess(f) {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore' });
  f.stoppers.push(() => child.kill());
  return child;
}
/** Waits for the process to end; a test fails here, naming `what`, only if it never does. */
const gone = (pid, what) => until(() => !alive(pid), `${what} (pid ${pid})`);

test('ensure: not set up is state not-set-up and exit 3, never a fetch and never a token', async t => {
  const f = fixture(t);
  writeFileSync(f.p.setup, JSON.stringify({ platform: Object.keys(clef.SERVER.archives)[0], tag: 'b1', model: clef.MODEL.sha256 }));
  assert.deepEqual(await ensure(f), { out: { state: 'not-set-up', reason: 'pin-changed' }, code: 3 });
  writeFileSync(f.p.setup, '{');
  assert.deepEqual(await ensure(f), { out: { state: 'not-set-up', reason: 'missing' }, code: 3 });
  const g = fixture(t);
  assert.equal(readdirSync(g.p.models).length, 1);
  writeFileSync(g.p.model, 'x');
  const key = Object.keys(clef.SERVER.archives)[0];
  const a = clef.SERVER.archives[key];
  const exePath = join(g.p.runtime, clef.destName(a.exe, a.exe));
  clefRm(exePath);
  assert.deepEqual(await ensure(g), { out: { state: 'not-set-up', reason: 'missing' }, code: 3 });
});

test('ensure: starts a detached supervisor, waits for ready, and a second ensure finds it live; stop ends supervisor and server', async t => {
  const f = fixture(t);
  f.stoppers.push(() => stopFixture(f));
  const first = await ensure(f, { wait: LONG_WAIT });
  assert.equal(first.code, 0);
  assert.equal(first.out.state, 'ready');
  assert.match(first.out.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.deepEqual(Object.keys(first.out).sort(), ['state', 'url']);
  const run = JSON.parse(readFileSync(f.run.run, 'utf8'));
  const again = await ensure(f);
  assert.deepEqual(again.out, first.out);
  const rec = await f.recorded();
  assert.equal(rec.pid, run.serverPid);
  const status = await clef.statusRun({ dir: f.dir });
  assert.ok(status.lines.includes('run: ready'));
  assert.ok(!status.lines.join('\n').includes(rec.key), 'status prints no key');
  assert.ok(!status.lines.join('\n').includes(f.root), 'status prints no path');
  const stopped = await clef.stopRun({ dir: f.dir });
  assert.deepEqual(stopped.lines, ['stopped']);
  await gone(run.pid, 'the supervisor is gone');
  await gone(run.serverPid, 'the server is gone with it');
  for (const p of [f.run.run, f.run.key, f.run.fail]) assert.equal(existsSync(p), false);
  assert.equal(await clef.liveSupervisor(f.dir), null);
  assert.deepEqual((await clef.stopRun({ dir: f.dir })).lines, ['none running']);
});

test('ensure: with --wait 0 it prints starting and does not wait', async t => {
  const f = fixture(t, { notReady: true });
  f.stoppers.push(() => stopFixture(f));
  const r = await ensure(f, { wait: 0 });
  assert.deepEqual(r, { out: { state: 'starting' }, code: 0 });
});

test('ensure: a start that failed less than 10 minutes ago is state failed with the reason, exit 4, and starts nothing; stop clears it', async t => {
  const f = fixture(t);
  writeFileSync(f.run.fail, `${JSON.stringify({ time: Date.now() - 60_000, reason: 'exit' })}\n`);
  const r = await ensure(f, { wait: 1 });
  assert.deepEqual(r, { out: { state: 'failed', reason: 'exit' }, code: 4 });
  assert.equal(existsSync(f.record), false);
  assert.ok((await clef.statusRun({ dir: f.dir })).lines.includes('last failure: exit'));
  writeFileSync(f.run.fail, `${JSON.stringify({ time: Date.now() - 9 * 60_000, reason: 'timeout' })}\n`);
  assert.deepEqual(await ensure(f, { wait: 1 }), { out: { state: 'failed', reason: 'timeout' }, code: 4 }, 'still held at 9 minutes');
  assert.equal(existsSync(f.record), false, 'nothing was started');
  await clef.stopRun({ dir: f.dir });
  assert.equal(existsSync(f.run.fail), false);
  writeFileSync(f.run.fail, `${JSON.stringify({ time: Date.now() - 11 * 60_000, reason: 'exit' })}\n`);
  f.stoppers.push(() => stopFixture(f));
  assert.equal((await ensure(f, { wait: LONG_WAIT })).out.state, 'ready', 'a failure older than 10 minutes does not hold');
});

test('ensure: a run.json that does not match a live supervisor (a dead pid, a wrong run id) is removed and a fresh start follows', async t => {
  const f = fixture(t);
  f.stoppers.push(() => stopFixture(f));
  writeFileSync(f.run.run, JSON.stringify({ port: 1, run: 'y', pid: 2_000_000_000, serverPid: 1, started: 'now' }));
  const r = await ensure(f, { wait: LONG_WAIT });
  assert.equal(r.out.state, 'ready');
  const run = JSON.parse(readFileSync(f.run.run, 'utf8'));
  assert.notEqual(run.pid, 2_000_000_000);
  // a live pid that is not a supervisor (this test process) with a wrong health answer
  await clef.stopRun({ dir: f.dir });
  writeFileSync(f.run.run, JSON.stringify({ port: run.port, run: 'y', pid: process.pid, serverPid: 1, started: 'now' }));
  assert.equal(await clef.liveSupervisor(f.dir), null, 'a live pid alone is not a supervisor');
});

test('liveSupervisor: an answering /health that disagrees with run.json on run, pid or serverPid is not a live supervisor', async t => {
  const f = fixture(t);
  await startServe(t, f);
  const live = await ready(f);
  const good = JSON.parse(readFileSync(f.run.run, 'utf8'));
  assert.ok(await clef.liveSupervisor(f.dir));
  const sleeper = sleeperProcess(f);
  for (const change of [{ run: 'other' }, { serverPid: good.serverPid + 1 }, { pid: sleeper.pid }, { port: live.run.port + 1 }]) {
    writeFileSync(f.run.run, JSON.stringify({ ...good, ...change }));
    assert.equal(await clef.liveSupervisor(f.dir), null, JSON.stringify(Object.keys(change)));
  }
  writeFileSync(f.run.run, JSON.stringify(good));
  assert.ok(await clef.liveSupervisor(f.dir));
});

test('ensure: a stale lock is removed, and a live lock makes a losing ensure wait instead of spawning', async t => {
  const f = fixture(t);
  writeFileSync(f.run.lock, '2000000000\n');
  f.stoppers.push(() => stopFixture(f));
  assert.equal((await ensure(f, { wait: LONG_WAIT })).out.state, 'ready', 'a lock whose pid is gone is stale');
  await clef.stopRun({ dir: f.dir });
  clefRm(f.record);
  writeFileSync(f.run.lock, `${process.pid}\n`);
  let asked = 0;
  const wrapper = wrapperFor(f);
  const r = await ensure(f, { wait: 1, supervisorCommand: () => { asked += 1; return wrapper(); } });
  assert.deepEqual(r, { out: { state: 'starting' }, code: 0 });
  assert.equal(asked, 0, 'the losing ensure never asked for a supervisor');
  assert.equal(existsSync(f.record), false, 'the losing ensure never spawned');
  clefRm(f.run.lock);
});

test('remove: without --yes it deletes nothing; with --yes it stops a live supervisor and deletes the folder without following a link out of it', async t => {
  const f = fixture(t);
  const outside = join(f.root, 'outside');
  mkdirSync(outside);
  writeFileSync(join(outside, 'keep.txt'), 'x');
  writeFileSync(join(f.cfgHome, 'sibling.txt'), 'x');
  let linked = true;
  try {
    symlinkSync(outside, join(f.dir, 'trap'), 'junction');
  } catch {
    linked = false;
  }
  const plan = await clef.removeRun({ dir: f.dir });
  assert.match(plan.lines.join('\n'), /clef folder: /);
  assert.match(plan.lines.join('\n'), /size: [0-9.]+ MB/);
  assert.equal(existsSync(f.dir), true, 'nothing deleted without --yes');
  assert.match(plan.lines.at(-1), /--yes/);
  assert.equal((await ensure(f, { wait: LONG_WAIT })).out.state, 'ready');
  const run = JSON.parse(readFileSync(f.run.run, 'utf8'));
  const done = await clef.removeRun({ dir: f.dir, yes: true });
  assert.equal(done.lines.at(-1), 'removed');
  assert.equal(existsSync(f.dir), false);
  await gone(run.pid, 'the supervisor ends');
  await gone(run.serverPid, 'the server ends with it');
  assert.equal(readFileSync(join(f.cfgHome, 'sibling.txt'), 'utf8'), 'x', 'only the clef folder is deleted, not the folder it sits in');
  if (linked) assert.equal(readFileSync(join(outside, 'keep.txt'), 'utf8'), 'x', 'the link target is untouched');
});

// ------------------------------------------------------------ the orphan sweep (Linux's /proc)

// #PACT-92 C-U5: a keeper is told by its own parent, read from its stat, and never by its command line.
test('sweepOrphans: ends a process whose exe lies under runtime/ and whose parent is not the live supervisor, and nothing else', t => {
  if (WIN) return t.skip('/proc is Linux only');
  const f = fixture(t);
  const proc = join(f.root, 'proc');
  const mk = (pid, exe, ppid) => {
    mkdirSync(join(proc, String(pid)), { recursive: true });
    writeFileSync(join(proc, String(pid), 'stat'), `${pid} (llama (server)) S ${ppid} 1 1 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 1 1 1 1\n`);
    if (exe !== null) symlinkSync(exe, join(proc, String(pid), 'exe'));
  };
  const under = `${f.dir.split('\\').join('/')}/runtime`;
  try {
    mk(101, `${under}/b1/llama-server`, 1);
    mk(102, `${under}/b0/llama-server (deleted)`, 1);
    mk(103, `${under}/b1/llama-server`, 555);
    mk(104, '/usr/bin/node', 1);
    mk(105, `${under}x/llama-server`, 1);
    mk(106, null, 1);
    // 107's parent is a child of the live supervisor and has no command line to read. 108's parent reads like a keeper and is not its child.
    mk(107, `${under}/b1/llama-server`, 700);
    mk(700, null, 555);
    mk(108, `${under}/b1/llama-server`, 800);
    mk(800, null, 1);
    writeFileSync(join(proc, '800', 'cmdline'), 'node\0clef.mjs\0keep\0');
  } catch {
    return t.skip('this machine cannot make a link');
  }
  const killed = [];
  const ended = clef.sweepOrphans({ dir: f.dir, procRoot: proc, kill: (pid): any => killed.push(pid), liveSupervisorPid: 555 });
  assert.deepEqual([...ended].sort(), [101, 102, 108]);
  assert.deepEqual(killed.sort(), [101, 102, 108]);
});

// #PACT-128 C14: the recorded variant picks the served model, and it changes only after a stop.
test('a full setup is served from the full model file, and main refuses a variant change while that supervisor runs', async t => {
  const f = fixture(t);
  f.stoppers.push(() => stopFixture(f));
  const full = clef.paths(f.dir, clef.SERVER, clef.MODELS.full as any).model;
  writeFileSync(full, 'x');
  writeFileSync(f.p.setup, JSON.stringify({ ...JSON.parse(readFileSync(f.p.setup, 'utf8')), model: clef.MODELS.full.sha256, variant: 'full' }));
  await startServe(t, f);
  await ready(f);
  const { args } = await f.recorded();
  assert.equal(args[args.indexOf('-m') + 1], full);
  const out = [];
  const base: any = { env: { CLAUDE_CONFIG_DIR: f.cfgHome }, cwd: tempDir(t, 'clef-start-'), chdir: () => {}, transport: { request: () => { throw new Error('a request was made'); } }, account: f.cfgHome, platform: 'win32', arch: 'x64', exists: () => true, out: l => out.push(l) };
  assert.equal(await clef.main(['setup', '--variant', 'flash', '--yes'], base), 2);
  assert.equal(out.at(-1), 'RESULT: refused clef-running');
});

// ------------------------------------------------------------ setup's new refusals (main)

test('main: setup refuses clef-running while a supervisor is live, on Linux without /usr/bin/setpriv too, before any fetch', async t => {
  const f = fixture(t);
  f.stoppers.push(() => stopFixture(f));
  const base: any = { env: { CLAUDE_CONFIG_DIR: f.cfgHome }, cwd: tempDir(t, 'clef-start-'), chdir: () => {}, transport: { request: () => { throw new Error('a request was made'); } }, account: f.cfgHome };
  const out = [];
  // #PACT-92 C-U6: with nothing running, setup's plan on Linux without setpriv gets past every check of main's own. A host with no glibc is refused for that, by the plan.
  const code = await clef.main(['setup'], { ...base, platform: 'linux', arch: 'x64', exists: () => false, free: Number.MAX_SAFE_INTEGER, out: l => out.push(l) });
  assert.equal(out.at(-1), clef.runtimeGlibc() === null ? 'RESULT: refused clef-platform' : 'RESULT: pass', out.join('\n'));
  assert.equal(code, clef.runtimeGlibc() === null ? 2 : 0);
  assert.ok(!out.join('\n').includes('clef-setpriv'));
  out.length = 0;
  await startServe(t, f);
  await ready(f);
  // #PACT-92 C-U6: Linux without setpriv is not refused for it, so setup reaches the next check.
  assert.equal(await clef.main(['setup', '--yes'], { ...base, platform: 'linux', arch: 'x64', exists: () => false, out: l => out.push(l) }), 2);
  assert.equal(out.at(-1), 'RESULT: refused clef-running');
  assert.ok(!out.join('\n').includes('clef-setpriv'));
  out.length = 0;
  assert.equal(await clef.main(['setup', '--yes'], { ...base, platform: 'win32', arch: 'x64', exists: () => true, out: l => out.push(l) }), 2);
  assert.equal(out.at(-1), 'RESULT: refused clef-running');
  assert.match(out.at(-3), /clef stop/);
  out.length = 0;
  assert.equal(await clef.main(['setup'], { ...base, platform: 'win32', arch: 'x64', exists: () => true, out: l => out.push(l) }), 2, 'the plan refuses too');
  assert.equal(out.at(-1), 'RESULT: refused clef-running');
});

test('main: ensure, status, stop and remove run from the clef folder (remove from its parent), and ensure prints one JSON line', async t => {
  const f = fixture(t);
  const moved = [];
  const base: any = { env: { CLAUDE_CONFIG_DIR: f.cfgHome }, cwd: tempDir(t, 'clef-start-'), chdir: d => moved.push(d), account: f.cfgHome };
  const out = [];
  writeFileSync(f.p.setup, '{');
  assert.equal(await clef.main(['ensure'], { ...base, out: l => out.push(l) }), 3);
  assert.deepEqual(out, ['{"state":"not-set-up","reason":"missing"}']);
  out.length = 0;
  assert.equal(await clef.main(['status'], { ...base, out: l => out.push(l) }), 0);
  assert.equal(out.at(-1), 'RESULT: pass');
  assert.ok(out.includes('setup: none'));
  out.length = 0;
  assert.equal(await clef.main(['stop'], { ...base, out: l => out.push(l) }), 0);
  assert.equal(out[0], 'none running');
  out.length = 0;
  assert.equal(await clef.main(['remove'], { ...base, out: l => out.push(l) }), 0);
  assert.equal(existsSync(f.dir), true);
  assert.equal(moved.at(-1), f.cfgHome, 'remove starts from the parent, so the folder can be deleted');
  assert.deepEqual(moved.slice(0, 3), [f.dir, f.dir, f.dir]);
  assert.equal(await clef.main(['remove', '--yes'], { ...base, out: l => out.push(l) }), 0);
  assert.equal(existsSync(f.dir), false);
});

// ------------------------------------------------------------ the real start path, the lock and the kill (round 1)

const NAMED_ENV = new Set('SYSTEMROOT WINDIR TEMP TMP HOME USERPROFILE LOCALAPPDATA XDG_RUNTIME_DIR PATH LD_LIBRARY_PATH'.split(' '));
/** The one name macOS's runtime sets in every process it starts when it is missing; the caller's copy never passes. */
const MAC_OWN = '__CF_USER_TEXT_ENCODING';
/** On macOS, that name, and TMPDIR, which clef passes there. */
const macOwn = k => process.platform === 'darwin' && (k === MAC_OWN || k === 'TMPDIR');
// Windows itself fills in these when it starts a process for the user; Node copies them from the caller's own environment.
if (WIN) for (const n of ['HOMEDRIVE', 'HOMEPATH', 'LOGONSERVER', 'SYSTEMDRIVE', 'USERDOMAIN', 'USERNAME']) NAMED_ENV.add(n);
const sameFolder = (a, b) => realpathSync.native(a).toLowerCase() === realpathSync.native(b).toLowerCase();
const POISON = { NODE_OPTIONS: '--no-warnings', GGML_BACKEND_PATH: '/evil', LLAMA_ARG_HOST: '0.0.0.0', HF_TOKEN: 'secret', VK_ICD_FILENAMES: '/evil', SECRET_X: 's', DYLD_INSERT_LIBRARIES: '/evil.dylib', DYLD_LIBRARY_PATH: '/evil', [MAC_OWN]: 'POISON' };

test('supervisorEnv: the named list plus CLAUDE_CONFIG_DIR when set; the server\'s list never carries it', () => {
  const env = { HOME: '/h', CLAUDE_CONFIG_DIR: '/c', NODE_OPTIONS: '--x' };
  assert.deepEqual(Object.keys(clef.supervisorEnv(env, 'linux', '/r')).sort(), ['CLAUDE_CONFIG_DIR', 'HOME', 'LD_LIBRARY_PATH', 'PATH']);
  assert.equal(clef.supervisorEnv({ HOME: '/h' }, 'linux', '/r').CLAUDE_CONFIG_DIR, undefined);
  assert.equal(clef.serveEnv(env, 'linux', '/r').CLAUDE_CONFIG_DIR, undefined);
});

test('ensure: the supervisor it starts is `node <script> serve` run from runtime/<tag>/, with a named environment and CLAUDE_CONFIG_DIR', async t => {
  const f = fixture(t);
  const recorder = join(f.root, 'recorder.mjs');
  const seenFile = join(f.root, 'launched.json');
  writeFileSync(recorder, `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(seenFile)}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), env: process.env }));\n`);
  f.stoppers.push(() => stopFixture(f));
  const r = await clef.ensure({ dir: f.dir, wait: 0, scriptPath: recorder, env: { ...process.env, ...POISON, CLAUDE_CONFIG_DIR: f.cfgHome } });
  assert.deepEqual(r, { out: { state: 'starting' }, code: 0 });
  // The file exists before its content does (PACT-223): it is read until it parses.
  const seen = await until(() => JSON.parse(readFileSync(seenFile, 'utf8')), 'the started supervisor records its argv, folder and environment');
  assert.deepEqual(seen.argv, ['serve']);
  assert.ok(sameFolder(seen.cwd, f.p.runtime), 'started from runtime/<tag>/');
  const named = new Set([...NAMED_ENV, 'CLAUDE_CONFIG_DIR']);
  for (const k of Object.keys(seen.env)) assert.ok(named.has(k.toUpperCase()) || macOwn(k), `${k} is not on the list`);
  assert.notEqual(seen.env[MAC_OWN], 'POISON', 'the caller\'s own copy of the macOS name is not passed');
  assert.ok(Object.keys(seen.env).some(k => k.toUpperCase() === 'PATH'), 'the named environment is passed, not an empty one');
  assert.equal(seen.env.CLAUDE_CONFIG_DIR, f.cfgHome, 'the supervisor gets the variable so it works out the same folder');
});

test('main: serve runs only from runtime/<tag>/ of the clef folder the other modes work out, and refuses any other folder, even one of the right shape', async t => {
  const f = fixture(t);
  const env = { ...process.env, CLAUDE_CONFIG_DIR: f.cfgHome };
  const out = [];
  const code = await clef.main(['serve'], { env, cwd: f.p.runtime, account: f.cfgHome, out: l => out.push(l), chdir: () => { throw new Error('serve does not change folder'); }, serveOptions: { ...f.exe, idleMs: 500, checkMs: 100, pollMs: 50 } });
  assert.equal(code, 0, out.join('\n'));
  assert.match(readFileSync(f.run.log, 'utf8'), /stopped idle/);
  // a folder of the right shape that is not the account's (what a clone could carry), and folders of the wrong shape
  const decoy = fixture(t);
  for (const cwd of [decoy.p.runtime, f.dir, f.p.models, tempDir(t, 'clef-start-')]) {
    const lines = [];
    assert.equal(await clef.main(['serve'], { env, cwd, account: f.cfgHome, out: l => lines.push(l), chdir: () => {}, serveOptions: { ...decoy.exe } }), 2, cwd);
    assert.equal(lines.at(-1), 'RESULT: refused clef-home');
  }
  assert.equal(existsSync(decoy.record), false, 'the decoy folder\'s program was never started');
  assert.equal(existsSync(decoy.run.run) || existsSync(decoy.run.key), false, 'nothing was written in the decoy');
  const fail = JSON.parse(readFileSync(f.run.fail, 'utf8'));
  assert.equal(fail.reason, 'exit', 'a refused start is recorded in the account\'s folder so ensure does not respawn without end');
});

test('ensure: the supervisor and the server get only the named environment, and the server\'s PATH is the fixed one', async t => {
  const f = fixture(t);
  f.stoppers.push(() => stopFixture(f));
  const env = { ...process.env, ...POISON, CLAUDE_CONFIG_DIR: f.cfgHome };
  assert.equal((await ensure(f, { wait: LONG_WAIT, env })).out.state, 'ready');
  const sup = JSON.parse(readFileSync(join(f.root, 'supervisor-env.json'), 'utf8'));
  for (const k of Object.keys(sup.env)) assert.ok(NAMED_ENV.has(k.toUpperCase()) || k === 'CLAUDE_CONFIG_DIR' || macOwn(k), `the supervisor got ${k}`);
  assert.ok(sameFolder(sup.cwd, f.p.runtime));
  const rec = await f.recorded();
  const pathKey = Object.keys(rec.env).find(k => k.toUpperCase() === 'PATH');
  assert.equal(rec.env[pathKey].toLowerCase(), clef.serveEnv(env, process.platform, f.p.runtime).PATH.toLowerCase(), 'the server\'s PATH is the fixed one, not the caller\'s');
  for (const k of Object.keys(rec.env)) assert.ok(NAMED_ENV.has(k.toUpperCase()) || macOwn(k), `the server got ${k}`);
  for (const e of [sup.env, rec.env]) assert.notEqual(e[MAC_OWN], 'POISON', 'the caller\'s own copy of the macOS name is not passed');
});

test('ensure: with --wait N and a supervisor that is already starting, it waits for ready', async t => {
  // The stub stays not ready until the test writes readyWhen, so no runner is slow enough to find it ready early.
  const readyWhen = join(fixtureDir(t), 'ready-now');
  const f = fixture(t, { readyWhen });
  await startServe(t, f);
  const live = await started(f);
  assert.equal(live.health.ready, false);
  assert.equal((await ensure(f, { wait: 0 })).out.state, 'starting');
  // The stub turns ready only once this ensure's first check has found it not ready, so a ready answer shows ensure waited.
  let firstSaw: any;
  const waiting = ensure(f, { wait: LONG_WAIT, liveCheck: async dir => (firstSaw = await clef.liveSupervisor(dir)) });
  await until(() => firstSaw, 'ensure checks the supervisor');
  assert.equal(firstSaw.health.ready, false);
  writeFileSync(readyWhen, '');
  const r = await waiting;
  assert.equal(r.out.state, 'ready');
  assert.equal(r.code, 0);
});

test('ensure and stop leave alone a live process that run.json names but that is not a supervisor', async t => {
  const f = fixture(t);
  f.stoppers.push(() => stopFixture(f));
  const sleeper = sleeperProcess(f);
  const decoy = () => writeFileSync(f.run.run, JSON.stringify({ port: 1, run: 'y', pid: sleeper.pid, serverPid: 1, started: 'now' }));
  decoy();
  assert.equal((await ensure(f, { wait: LONG_WAIT })).out.state, 'ready');
  assert.ok(alive(sleeper.pid), 'ensure left it');
  await clef.stopRun({ dir: f.dir });
  assert.ok(alive(sleeper.pid), 'stop left it');
  decoy();
  assert.deepEqual((await clef.stopRun({ dir: f.dir })).lines, ['none running']);
  assert.ok(alive(sleeper.pid), 'stop with none live left it');
});

test('a supervisor that is killed outright leaves no server behind', async t => {
  if (!WIN && !existsSync('/usr/bin/setpriv')) return t.skip('no /usr/bin/setpriv on this machine');
  const f = fixture(t);
  f.stoppers.push(() => stopFixture(f));
  assert.equal((await ensure(f, { wait: LONG_WAIT, supervisorCommand: wrapperFor(f, ', pdeathsig: true') })).out.state, 'ready');
  const run = JSON.parse(readFileSync(f.run.run, 'utf8'));
  assert.ok(alive(run.serverPid));
  process.kill(run.pid, 'SIGKILL');
  await gone(run.serverPid, 'the server went with its supervisor');
});

test('ensure: the orphan sweep runs only while it holds run.lock', async t => {
  if (WIN) return t.skip('/proc is Linux only');
  const f = fixture(t);
  const proc = join(f.root, 'proc');
  try {
    mkdirSync(join(proc, '201'), { recursive: true });
    writeFileSync(join(proc, '201', 'stat'), '201 (llama-server) S 1 1 1 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 1 1 1 1\n');
    symlinkSync(`${f.dir}/runtime/b1/llama-server`, join(proc, '201', 'exe'));
  } catch {
    return t.skip('this machine cannot make a link');
  }
  const killed = [];
  writeFileSync(f.run.lock, `${process.pid}\n`);
  await ensure(f, { wait: 0, platform: 'linux', procRoot: proc, kill: (p): any => killed.push(p) });
  assert.deepEqual(killed, [], 'someone else holds the lock: nothing is ended');
  clefRm(f.run.lock);
  f.stoppers.push(() => stopFixture(f));
  await ensure(f, { wait: LONG_WAIT, platform: 'linux', procRoot: proc, kill: (p): any => killed.push(p) });
  assert.deepEqual(killed, [201], 'holding the lock: the orphan is ended');
});

test('ensure: callers at the same moment over a stale lock start exactly one supervisor', async t => {
  const f = fixture(t);
  f.stoppers.push(() => stopFixture(f));
  const launches = join(f.root, 'launches.txt');
  const runner = join(f.root, 'ensure-once.mjs');
  const command = wrapperFor(f)();
  writeFileSync(runner, `import { ensure } from ${JSON.stringify(pathToFileURL(CLEF_PATH).href)};
import { appendFileSync } from 'node:fs';
const r = await ensure({ dir: ${JSON.stringify(f.dir)}, wait: 0, supervisorCommand: () => { appendFileSync(${JSON.stringify(launches)}, 'x\\n'); return ${JSON.stringify(command)}; } });
process.stdout.write(JSON.stringify(r.out));
process.exitCode = r.code;
`);
  for (let round = 0; round < 3; round++) {
    await clef.stopRun({ dir: f.dir });
    clefRm(launches, { force: true });
    writeFileSync(f.run.lock, '2000000000\n');
    const results = await Promise.all(Array.from({ length: 12 }, () => new Promise<any>(resolveP => {
      const c = spawn(process.execPath, [runner], { stdio: ['ignore', 'pipe', 'inherit'] });
      let text = '';
      c.stdout.on('data', d => (text += d));
      c.on('close', code => resolveP({ code, text }));
    })));
    for (const r of results) assert.equal(r.code, 0, r.text);
    const n = existsSync(launches) ? readFileSync(launches, 'utf8').split('\n').filter(Boolean).length : 0;
    assert.equal(n, 1, `round ${round}: one supervisor was started`);
    await stopFixture(f);
  }
});

/** Lets a stranger that answers 200 take the first port serve finds free, as soon as serve lets it go. With `hold`, the next port's check waits for `held.go()`. */
function takeFirstPort(t, f, { hold = false } = {}) {
  const taker = createServer((req, res) => res.end('{}'));
  f.stoppers.push(() => new Promise(done => taker.close(done)));
  const { listen } = Server.prototype;
  const state = { taken: 0, held: null, taker };
  t.mock.method(Server.prototype, 'listen', function (port, ...rest) {
    if (!state.taken) {
      this.once('listening', () => {
        state.taken = port;
        this.once('close', () => listen.call(taker, port, '127.0.0.1'));
      });
    } else if (hold && port !== 0 && port !== state.taken) {
      state.held = { check: this, go: () => listen.call(this, port, ...rest) };
      return this;
    }
    return listen.call(this, port, ...rest);
  });
  return state;
}

// PACT-381: between the pick and the server's own bind, another program can take the port, and answer 200 to anything on it.
for (const line of ['setpriv', 'keeper']) {
  test(`serve on the ${line} line: a port taken before the server binds it is left to its taker, and the server runs on another`, async t => {
    const f = fixture(t);
    const port1 = takeFirstPort(t, f);
    await startServe(t, f, { line });
    const { run } = await ready(f);
    assert.equal((await call({ port: run.port, body: { state: {}, questions: QUESTIONS } })).status, 200, 'the answer comes from its own server');
    const rec = await f.recorded();
    const port = Number(rec.args[rec.args.indexOf('--port') + 1]);
    assert.equal(run.serverPid, rec.pid);
    assert.ok(port1.taker.listening, 'the first port was taken');
    assert.notEqual(port, port1.taken);
    if (line === 'keeper') {
      const kept = JSON.parse(readFileSync(f.run.server, 'utf8'));
      assert.deepEqual([kept.pid, kept.port], [rec.pid, port], 'run.server names the new server');
    }
    assert.equal(existsSync(f.run.fail), false);
  });
}

// PACT-381: any program can answer on the port, so only one that refuses the wrong keys and takes this run's is the server.
for (const [what, cfg, asked] of [
  ['answers 200 whatever the key', { anyBearer: true }, ['none']],
  ['takes any key', { stranger: 'any key' }, ['none', 'wrong']],
  ['refuses every key', { stranger: 'no key' }, ['none', 'wrong', 'right']],
] satisfies [string, Record<string, any>, string[]][]) {
  test(`serve: a program that ${what} is never ready`, async t => {
    const propsLog = join(fixtureDir(t), 'props.txt');
    const f = fixture(t, { ...cfg, propsLog });
    await startServe(t, f);
    const seen = () => readFileSync(propsLog, 'utf8').trim().split('\n');
    await until(() => seen().filter(how => how === asked.at(-1)).length >= 3, 'three whole ready checks reach the program');
    assert.deepEqual([...new Set(seen())], asked, 'the run\'s key goes only to a program that refused the others');
    assert.equal((await started(f)).health.ready, false);
  });
}

// PACT-381: the stop lands while the new start looks for a port, after the first server has gone.
test('serve: a stop while it starts its server again starts no other server', async t => {
  const f = fixture(t);
  const state = takeFirstPort(t, f, { hold: true });
  let starts = 0;
  const h = await startServe(t, f, { line: 'keeper', onKeeperOptions: () => (starts += 1) });
  const held = await until(() => state.held, 'the new start checks another port');
  assert.equal(await h.stop('test'), 'test');
  const checked = new Promise(done => held.check.once('close', done));
  held.go();
  await checked;
  await afterImmediates();
  assert.equal(starts, 1, 'only the first server was started');
  for (const p of [f.run.run, f.run.key]) assert.equal(existsSync(p), false);
});

/** Holds the second keeper before it runs, ignoring a stop, until the test writes `go`; `stuck` is there once it is held. */
function holdSecondKeeper(f) {
  const state = { go: join(f.root, 'go'), stuck: join(f.root, 'stuck'), keys: [] };
  const hold = join(f.root, 'hold.mjs');
  writeFileSync(hold, `import { existsSync, writeFileSync } from 'node:fs';
process.on('SIGTERM', () => {});
writeFileSync(${JSON.stringify(state.stuck)}, '');
while (!existsSync(${JSON.stringify(state.go)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
`);
  const onKeeperOptions = options => {
    state.keys.push(readFileSync(f.run.key, 'utf8'));
    if (state.keys.length === 2) options.execArgv = ['--import', pathToFileURL(hold).href];
  };
  return { state, onKeeperOptions };
}

// PACT-381: read as dead, it would get a second supervisor from ensure, and "none running" from stop.
test('serve: a supervisor that starts its server again, with a new key, reads as live meanwhile', async t => {
  const f = fixture(t);
  takeFirstPort(t, f);
  const { state, onKeeperOptions } = holdSecondKeeper(f);
  await startServe(t, f, { line: 'keeper', onKeeperOptions });
  await until(() => existsSync(state.stuck), 'the second keeper is held');
  assert.equal((await started(f)).health.ready, false);
  assert.notEqual(state.keys[0], state.keys[1]);
  writeFileSync(state.go, '');
  await ready(f);
});

// PACT-381: the start gives up on its keeper while the stop waits for that same keeper. Windows ends the keeper at the stop itself.
test('serve: a stop ends cleanly when the keeper of a new start is stuck and given up on', async t => {
  // Serve's limits on a keeper run on the mocked clock, so no keeper races a real one.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(t);
  takeFirstPort(t, f);
  const { state, onKeeperOptions } = holdSecondKeeper(f);
  const h = await startServe(t, f, { line: 'keeper', keeperPidMs: 5000, onKeeperOptions });
  await until(() => existsSync(state.stuck), 'the second keeper is held');
  const stopped = h.stop('test');
  t.mock.timers.tick(5000);
  // After a stop that failed, the clean-up's own stop would wait for good.
  await stopped.catch(e => {
    f.stoppers.pop();
    throw e;
  });
  for (const p of [f.run.run, f.run.key, f.run.server]) assert.equal(existsSync(p), false);
});

// PACT-381: the killed keeper's server can hold the port for a moment, which is no other program's doing.
test('serve on the keeper line: a keeper killed while the server loads ends the run, and nothing is started again', async t => {
  const f = fixture(t, { notReady: true });
  const { listen } = Server.prototype;
  let first = 0;
  t.mock.method(Server.prototype, 'listen', function (port, ...rest) {
    if (port !== 0 && port === first) {
      process.nextTick(() => this.emit('error', Object.assign(new Error('in use'), { code: 'EADDRINUSE' })));
      return this;
    }
    if (port !== 0) this.once('listening', () => (first ||= port));
    return listen.call(this, port, ...rest);
  });
  let starts = 0;
  let startedAgain;
  const again = new Promise(r => (startedAgain = r));
  const onKeeperOptions = () => (++starts === 2 ? startedAgain('started again') : undefined);
  const h = await startServe(t, f, { line: 'keeper', onKeeperOptions });
  await f.recorded();
  process.kill(h.keeperPid, 'SIGKILL');
  assert.equal(await Promise.race([h.done, again]), 'exit');
});

// PACT-381: a stop that read a run.json still being written saw no supervisor, and took the key from the one starting.
test('serve: run.json is never there without its content', async t => {
  const f = fixture(t);
  f.stoppers.push(() => stopFixture(f));
  const seen = join(f.root, 'seen.txt');
  const preload = join(f.root, 'split-write.mjs');
  // Splits each write of the run record into its two steps, and notes between them whether run.json is there.
  writeFileSync(preload, `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const whole = fs.writeFileSync;
fs.writeFileSync = (path, data, options) => {
  if (!String(path).startsWith(${JSON.stringify(f.run.run)})) return whole(path, data, options);
  whole(path, '', options);
  whole(${JSON.stringify(seen)}, String(fs.existsSync(${JSON.stringify(f.run.run)})));
  whole(path, data, options);
};
syncBuiltinESMExports();
`);
  const { file, args } = wrapperFor(f)();
  const r = await ensure(f, { wait: LONG_WAIT, supervisorCommand: () => ({ file, args: ['--import', pathToFileURL(preload).href, ...args] }) });
  assert.equal(r.out.state, 'ready');
  assert.equal(readFileSync(seen, 'utf8'), 'false', 'run.json was there before its content was');
});

test('ensure: a caller that saw no supervisor, then finds the lock free, starts no second one and keeps run.json', async t => {
  const f = fixture(t);
  f.stoppers.push(() => stopFixture(f));
  assert.equal((await ensure(f, { wait: LONG_WAIT })).out.state, 'ready');
  await until(() => !existsSync(f.run.lock), 'the supervisor lets go of run.lock');
  const before = readFileSync(f.run.run, 'utf8');
  // This caller's first check ran just before the supervisor wrote run.json; the check is held back to that moment.
  let checks = 0;
  const launches = [];
  const r: any = await clef.ensure({
    dir: f.dir,
    wait: 0,
    liveCheck: dir => (checks++ === 0 ? null : clef.liveSupervisor(dir)),
    supervisorCommand: () => {
      launches.push('launched');
      return { file: process.execPath, args: ['-e', ''] };
    },
  });
  assert.equal(checks, 2, 'ensure checked twice, both through liveCheck: once before the lock and once after');
  assert.deepEqual(launches, [], 'no second supervisor was started');
  assert.equal(r.out.state, 'ready');
  assert.equal(readFileSync(f.run.run, 'utf8'), before, 'the live run.json was not removed');
  assert.equal(existsSync(f.run.lock), false, 'the caller let go of the lock it took');
});

// PACT-399: the supervisor is held once its server has its key and before run.json is written, the first moments of a start.
test('stop: during a start it leaves the key alone, then ends that start, and the next ensure is not held back', async t => {
  const f = fixture(t);
  f.stoppers.push(() => stopFixture(f));
  const go = join(f.root, 'go');
  const held = join(f.root, 'held');
  f.stoppers.push(() => writeFileSync(go, ''));
  const preload = join(f.root, 'hold-listen.mjs');
  writeFileSync(preload, `import { existsSync, writeFileSync } from 'node:fs';
import { Server } from 'node:http';
const { listen } = Server.prototype;
Server.prototype.listen = function (...args) {
  writeFileSync(${JSON.stringify(held)}, '');
  const timer = setInterval(() => {
    if (!existsSync(${JSON.stringify(go)})) return;
    clearInterval(timer);
    listen.apply(this, args);
  }, 5);
  return this;
};
`);
  const { file, args } = wrapperFor(f)();
  await ensure(f, { supervisorCommand: () => ({ file, args: ['--import', pathToFileURL(preload).href, ...args] }) });
  await until(() => existsSync(held), 'the supervisor is about to listen');
  const { pid } = await f.recorded();
  const early = await clef.stopRun({ dir: f.dir, waitMs: 0 });
  assert.equal(early.code, 1);
  assert.match(early.lines.join('\n'), /^NEXT: /m);
  assert.ok(existsSync(f.run.key), 'the starting server keeps its key');
  // The call looks at run.lock and run.json before it returns, so this stop has seen the start still under way.
  const stopping = clef.stopRun({ dir: f.dir, waitMs: 60_000 });
  writeFileSync(go, '');
  assert.deepEqual(await stopping, { lines: ['stopped'], code: 0 });
  await gone(pid, 'the server went with its supervisor');
  for (const p of [f.run.run, f.run.key, f.run.fail, f.run.lock]) assert.equal(existsSync(p), false);
  assert.equal((await ensure(f, { wait: LONG_WAIT })).out.state, 'ready');
  // Another caller takes the lock as this one is ended: what is in the folder then is that caller's.
  writeFileSync(f.run.lock, `${process.pid}\n`);
  writeFileSync(f.run.fail, '{}');
  assert.deepEqual((await clef.stopRun({ dir: f.dir })).lines, ['stopped']);
  assert.ok(existsSync(f.run.fail), 'the other caller\'s files are left');
  clefRm(f.run.lock);
});

// PACT-399: a lock that can't be taken but that no caller holds is no start under way.
test('stop: with no clef folder, or a lock that can not be written, none is running', async t => {
  const none = { lines: ['none running'], code: 0 };
  assert.deepEqual(await clef.stopRun({ dir: join(fixtureDir(t), 'none'), waitMs: 0 }), none);
  const f = fixture(t);
  mkdirSync(f.run.lock);
  assert.deepEqual(await clef.stopRun({ dir: f.dir, waitMs: 0 }), none);
});

// PACT-399: a caller that reads the last line must not take a stop that ended nothing for one that did.
test('main: a stop or a remove that leaves things as they were ends in RESULT: fail', async t => {
  const f = fixture(t);
  for (const argv of [['stop'], ['remove', '--yes']]) {
    const out = [];
    const code = await clef.main(argv, { env: { CLAUDE_CONFIG_DIR: f.cfgHome }, cwd: tempDir(t, 'clef-start-'), chdir: () => {}, account: f.cfgHome, platform: 'darwin', out: l => out.push(l), sweep: async () => ({ result: 'kept', pid: 1 }) });
    assert.deepEqual([code, out.at(-1)], [1, `RESULT: fail ${argv[0]}`]);
  }
});

// ------------------------------------------------------------ the keeper

/** A fake keeper process: its sends are recorded, and a send's callback runs on the next turn. */
function fakeProc() {
  const p: any = new EventEmitter();
  p.sent = [];
  p.exits = [];
  p.send = (m, cb) => {
    p.sent.push(m);
    // The callback comes after the send returns, as a channel's does.
    if (cb) queueMicrotask(cb);
  };
  p.exit = code => p.exits.push(code);
  return p;
}
/** A fake server child that records the signals it is sent. */
function fakeServer(pid = 4242) {
  const c: any = new EventEmitter();
  c.pid = pid;
  c.signals = [];
  c.kill = sig => c.signals.push(sig);
  return c;
}
const MSG = { file: '/r/llama-server', args: ['--x'], cwd: '/r', env: { PATH: '/usr/bin:/bin' } };

test('keep: refuses clef-keep without an IPC channel', () => {
  const p: any = new EventEmitter();
  assert.throws(() => clef.keep({ proc: p }), e => e instanceof clef.Refused && e.code === 'clef-keep');
});

test('keep: spawns what the one message names, sends {pid}, and on the server\'s exit leaves only from {gone}\'s send callback', async () => {
  const p = fakeProc();
  const srv = fakeServer();
  let spawned: any;
  clef.keep({ proc: p, spawnFn: (file: any, args: any, o?: any): any => ((spawned = { file, args, o }), srv) });
  p.emit('message', MSG);
  assert.deepEqual([spawned.file, spawned.args, spawned.o.cwd, spawned.o.env, spawned.o.shell], [MSG.file, MSG.args, MSG.cwd, MSG.env, false]);
  assert.deepEqual(spawned.o.stdio, ['ignore', 'inherit', 'inherit']);
  assert.deepEqual(p.sent, [{ pid: 4242 }]);
  srv.emit('exit', 0);
  assert.deepEqual(p.sent.at(-1), { gone: true });
  assert.deepEqual(p.exits, [], 'not straight after the send');
  await until(() => p.exits.length, 'the keeper leaves from the send\'s callback');
  assert.deepEqual(p.exits, [0]);
});

test('keep: the channel closing sends the server SIGKILL and the keeper leaves', () => {
  const p = fakeProc();
  const srv = fakeServer();
  clef.keep({ proc: p, spawnFn: () => srv });
  p.emit('message', MSG);
  p.emit('disconnect');
  assert.deepEqual(srv.signals, ['SIGKILL']);
  assert.deepEqual(p.exits, [0]);
});

// PACT-410: the supervisor was killed before the keeper could send the server's pid.
test('keep: a {pid} that cannot be sent sends the server SIGKILL and the keeper leaves', async () => {
  const p = fakeProc();
  const srv = fakeServer();
  p.send = (m, cb) => queueMicrotask(() => cb?.(new Error('the channel is closed')));
  clef.keep({ proc: p, spawnFn: () => srv });
  p.emit('message', MSG);
  await afterImmediates();
  assert.deepEqual(srv.signals, ['SIGKILL']);
  assert.deepEqual(p.exits, [0]);
});

// PACT-410: the same over a real channel, closed while the keeper is still loading, as a supervisor's death closes it.
test('keep: a channel closed before the keeper reads its message leaves no server behind', async t => {
  const f = fixture(t);
  writeFileSync(f.run.key, `${randomHex()}\n`);
  let piped = true;
  f.stoppers.push(async () => piped && process.kill((await f.recorded()).pid, 'SIGKILL'));
  // Notes the keeper's spawn: its server can be ended before it writes anything itself.
  const spawned = join(f.root, 'spawned');
  const preload = join(f.root, 'note-spawn.mjs');
  writeFileSync(preload, `import cp from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const { spawn } = cp;
cp.spawn = (...args) => {
  const child = spawn(...args);
  writeFileSync(${JSON.stringify(spawned)}, String(child.pid));
  return child;
};
syncBuiltinESMExports();
`);
  const keeper = fork(CLEF_PATH, ['keep'], { stdio: ['ignore', 'pipe', 'ignore', 'ipc'], execArgv: ['--import', pathToFileURL(preload).href] });
  // The server holds the keeper's stdout, so the pipe ends only once both have gone.
  keeper.stdout.resume().once('close', () => (piped = false));
  let code = null;
  keeper.once('exit', c => (code = c));
  keeper.send({ file: process.execPath, args: [f.stub, f.cfg, '--port', '0', '--api-key-file', f.run.key], cwd: f.root, env: clef.serveEnv(process.env, process.platform, f.p.runtime) }, () => keeper.disconnect());
  await until(() => code !== null, 'the keeper leaves');
  assert.equal(code, 0, 'the keeper did not crash');
  assert.ok(existsSync(spawned), 'it had started the server');
  await until(() => !piped, 'the server is gone');
});

test('keep: SIGTERM sends the server SIGTERM, then SIGKILL after the wait', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = fakeProc();
  const srv = fakeServer();
  clef.keep({ proc: p, spawnFn: () => srv, termWaitMs: 20 });
  p.emit('message', MSG);
  p.emit('SIGTERM');
  t.mock.timers.tick(19);
  assert.deepEqual(srv.signals, ['SIGTERM']);
  t.mock.timers.tick(1);
  assert.deepEqual(srv.signals, ['SIGTERM', 'SIGKILL']);
});

// #PACT-82 C-M6: the keeper waits 5 seconds after SIGTERM, which the supervisor's 7-second wait must outlast.
test('keep: the default wait after SIGTERM is 5 seconds', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = fakeProc();
  const srv = fakeServer();
  clef.keep({ proc: p, spawnFn: () => srv });
  p.emit('message', MSG);
  p.emit('SIGTERM');
  t.mock.timers.tick(4999);
  assert.deepEqual(srv.signals, ['SIGTERM']);
  t.mock.timers.tick(1);
  assert.deepEqual(srv.signals, ['SIGTERM', 'SIGKILL']);
});

test('bad case: keep ends the server on a second message', () => {
  const p = fakeProc();
  const srv = fakeServer();
  clef.keep({ proc: p, spawnFn: () => srv });
  p.emit('message', MSG);
  p.emit('message', MSG);
  assert.deepEqual(srv.signals, ['SIGKILL']);
});

for (const [label, m] of [['a shell string for args', { ...MSG, args: 'rm -rf /' }], ['a number in the environment', { ...MSG, env: { X: 1 } }], ['a missing folder', { file: MSG.file, args: MSG.args, env: MSG.env }], ['an extra key', { ...MSG, extra: 1 }]]) {
  test(`bad case: keep spawns nothing and leaves on a first message with ${label}`, () => {
    const p = fakeProc();
    let spawned = false;
    clef.keep({ proc: p, spawnFn: () => ((spawned = true), fakeServer()) });
    p.emit('message', m);
    assert.equal(spawned, false);
    assert.deepEqual(p.exits, [1]);
  });
}

test('keep: a spawn that throws sends {error: spawn} and leaves from its callback', async () => {
  const p = fakeProc();
  clef.keep({ proc: p, spawnFn: () => { throw new Error('ENOENT'); } });
  p.emit('message', MSG);
  assert.deepEqual(p.sent, [{ error: 'spawn' }]);
  await until(() => p.exits.length, 'the keeper leaves from the send\'s callback');
  assert.deepEqual(p.exits, [1]);
});

test('main: keep without an IPC channel refuses clef-keep and works out no folder', async t => {
  const out = [];
  const code = await clef.main(['keep'], { env: { CLAUDE_CONFIG_DIR: 'not absolute' }, out: l => out.push(l), chdir: () => assert.fail('no folder work') });
  assert.equal(code, 2);
  assert.equal(out.at(-1), 'RESULT: refused clef-keep');
  // From a command line there is no message to act on, so no program is started.
  const children = () => (process as any)._getActiveHandles().filter(h => h.constructor?.name === 'ChildProcess').length;
  const before = children();
  await clef.main(['keep'], { out: () => {}, chdir: () => assert.fail('no folder work') });
  assert.equal(children(), before, 'no child process was started');
});

// #PACT-92 C-U5
test('lifetimeLine: a job object on Windows, the keeper on macOS, and on Linux setpriv where it exists, else the keeper', () => {
  assert.equal(clef.lifetimeLine({ platform: 'win32' }), 'job-object');
  assert.equal(clef.lifetimeLine({ platform: 'darwin' }), 'keeper');
  assert.equal(clef.lifetimeLine({ platform: 'linux', exists: p => p === '/usr/bin/setpriv' }), 'setpriv');
  assert.equal(clef.lifetimeLine({ platform: 'linux', exists: p => p !== '/usr/bin/setpriv' }), 'keeper');
});

const KEEPER = { line: 'keeper' };

test('serve on the keeper line: the server answers, its pid is the keeper\'s child, and a stop ends it', async t => {
  const f = fixture(t);
  const h = await startServe(t, f, KEEPER);
  const live = await ready(f);
  const r = await call({ port: live.run.port, body: { state: { s: 1 }, questions: QUESTIONS } });
  assert.equal(r.status, 200);
  const sp = live.run.serverPid;
  assert.equal((await f.recorded()).pid, sp, 'serverPid is the server, not the keeper');
  assert.ok(h.keeperPid !== sp && h.keeperPid !== process.pid);
  await h.stop('test');
  await gone(sp, 'the server is ended');
});

// #PACT-82 C-M4: the keeper itself runs in the named environment, not the supervisor's.
// #PACT-92 C-U5: on Linux it also gets no LD_LIBRARY_PATH, so its node loads no kept library, while the server still gets it.
test('serve on the keeper line: the keeper is forked in serveEnv\'s environment, on Linux without LD_LIBRARY_PATH, and with no node flags', async t => {
  for (const platform of new Set([process.platform, 'linux'])) {
    const f = fixture(t);
    const env = { ...process.env, ...POISON, CLAUDE_CONFIG_DIR: f.cfgHome };
    let seen: any;
    await startServe(t, f, { ...KEEPER, platform, env, onKeeperOptions: o => (seen = o) });
    await ready(f);
    const named = Object.keys(clef.serveEnv(env, platform, f.p.runtime)).filter(k => platform !== 'linux' || k !== 'LD_LIBRARY_PATH');
    assert.deepEqual(Object.keys(seen.env).sort(), named.sort(), platform);
    for (const k of Object.keys(POISON)) assert.ok(!(k in seen.env) || seen.env[k] !== POISON[k], `the keeper got ${k}`);
    assert.equal('CLAUDE_CONFIG_DIR' in seen.env, false);
    assert.deepEqual(seen.execArgv, []);
    if (platform === 'linux') assert.equal((await f.recorded()).env.LD_LIBRARY_PATH, f.p.runtime, 'the server gets the library path');
  }
});

// #PACT-82 C-M5: the darwin rows of setup.json reach the server's arguments through serve.
for (const [row, backend, flags] of [['darwin-arm64-cpu', 'cpu', ['--device', 'none']], ['darwin-arm64-metal', 'metal', ['-ngl', '99']]] satisfies [string, string, string[]][]) {
  test(`serve: a ${row} setup gives the server ${flags.join(' ')}`, async t => {
    const f = fixture(t);
    const a = clef.SERVER.archives[row];
    writeFileSync(join(f.p.runtime, clef.destName(a.exe, a.exe)), 'x');
    writeFileSync(f.p.setup, JSON.stringify({ ...JSON.parse(readFileSync(f.p.setup, 'utf8')), platform: row, backend }));
    await startServe(t, f, { platform: 'darwin', line: 'job-object', env: { ...process.env } });
    const rec = await f.recorded();
    const at = rec.args.indexOf(flags[0]);
    assert.ok(at >= 0, `${flags[0]} is among the arguments`);
    assert.deepEqual(rec.args.slice(at, at + 2), flags);
    assert.equal(rec.args.includes('--device') || rec.args.includes('-ngl'), true);
    assert.equal(rec.args.includes(flags[0] === '-ngl' ? '--device' : '-ngl'), false, 'only the one that row names');
  });
}

test('serve on the keeper line: with the keeper sent SIGKILL, the supervisor ends the server, records run.fail and stops', async t => {
  const f = fixture(t);
  const h = await startServe(t, f, KEEPER);
  const live = await ready(f);
  process.kill(h.keeperPid, 'SIGKILL');
  assert.equal(await h.done, 'exit');
  await gone(live.run.serverPid, 'the server went with its keeper');
  assert.equal(JSON.parse(readFileSync(f.run.fail, 'utf8')).reason, 'exit');
});

test('serve on the keeper line: a supervisor killed outright leaves no server behind', async t => {
  // The server is busy writing to the keeper's pipes, which break when the supervisor dies.
  const f = fixture(t, { writeLoop: true });
  f.stoppers.push(() => stopFixture(f));
  const { out, code } = await ensure(f, { wait: LONG_WAIT, supervisorCommand: wrapperFor(f, ", line: 'keeper'") });
  assert.equal(out.state, 'ready', `keeper startup state ${out.state}, exit ${code}, reason ${out.reason ?? 'none'}`);
  const run = JSON.parse(readFileSync(f.run.run, 'utf8'));
  assert.ok(alive(run.serverPid));
  process.kill(run.pid, 'SIGKILL');
  await gone(run.serverPid, 'the keeper ended the server when its channel closed');
});

test('serve on the keeper line: a server that exits on its own gets no signal from the supervisor', async t => {
  const runs = process.platform === 'darwin' ? 50 : 3;
  for (let i = 0; i < runs; i++) {
    const f = fixture(t, { exitAfterMs: 300 });
    const sent = [];
    const h = await startServe(t, f, { ...KEEPER, kill: (pid, sig) => sent.push([pid, sig]) });
    assert.equal(await h.done, 'exit');
    assert.deepEqual(sent, [], `run ${i + 1}: no signal after {gone}`);
  }
});

test('serve on the keeper line: a stop sends the server no signal from the supervisor, and a server that ignores SIGTERM is still ended', { skip: WIN && 'Windows has no SIGTERM to catch; its line is the job object (not run)' }, async t => {
  const f = fixture(t, { ignoreTerm: true });
  const sent = [];
  const h = await startServe(t, f, { ...KEEPER, kill: (pid, sig) => sent.push([pid, sig]) });
  const live = await ready(f);
  await h.stop('test');
  assert.deepEqual(sent, [], 'the keeper reaped it and said {gone}');
  await gone(live.run.serverPid, 'SIGKILL after the keeper\'s wait');
});

test('serve on the keeper line: the idle time ends the server, counted from ready, not from start', async t => {
  // PACT-82: a slow start (the keeper hop on macOS) must not use up the idle time. The stub stays not ready until the
  // test writes readyWhen, and the clock passes the idle time before that.
  const readyWhen = join(fixtureDir(t), 'ready-now');
  const f = fixture(t, { readyWhen });
  const clock = testClock();
  const h = await startServe(t, f, { ...KEEPER, idleMs: 400, checkMs: 20, now: clock.now });
  clock.at += 1000;
  await clock.checked();
  writeFileSync(readyWhen, '');
  const live = await ready(f);
  await clock.checked();
  assert.ok(await started(f), 'an idle check after ready leaves it up');
  clock.at += 401;
  assert.equal(await h.done, 'idle');
  await gone(live.run.serverPid, 'the idle server ends');
});

test('serve on the keeper line: a missing server executable leaves run.fail (exit) and no keeper', async t => {
  const f = fixture(t);
  await assert.rejects(clef.serve({ dir: f.dir, exe: join(f.root, 'no-such-server'), pdeathsig: false, idleMs: 60_000, checkMs: 60_000, pollMs: 50, ...KEEPER, keeperPidMs: 5000 }), (e: any) => e.code === 'clef-setup');
  assert.ok(existsSync(f.run.fail));
  assert.equal(existsSync(f.run.key), false);
});

// ------------------------------------------------------------ the keeper line on Linux

// These run on Linux alone: they read /proc, and setpriv is hidden through the exists seam. pdeathsig stays on, as in production, so a start through setpriv would show.
const NOT_LINUX = process.platform !== 'linux' && 'reads Linux /proc (runs on gate)';

/** The parent pid /proc/<pid>/stat names. */
const parentOf = pid => Number(readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\) /s, '').split(' ')[1]);

/** A supervisor, started by ensure, for a Linux machine without setpriv. Its stub server runs from a copy of node under runtime/, where the /proc sweep looks. */
async function startWithoutSetpriv(t) {
  const f = fixture(t);
  const exe = join(f.p.runtime, 'stub-node');
  copyFileSync(process.execPath, exe);
  chmodSync(exe, 0o755);
  const line = clef.lifetimeLine({ platform: 'linux', exists: () => false });
  const supervisorCommand = wrapperFor(f, `, exe: ${JSON.stringify(exe)}, pdeathsig: true, exists: () => false`);
  f.stoppers.push(() => stopFixture(f));
  assert.equal((await ensure(f, { wait: LONG_WAIT, line, supervisorCommand })).out.state, 'ready');
  const run = JSON.parse(readFileSync(f.run.run, 'utf8'));
  f.stoppers.push(() => {
    try {
      process.kill(run.serverPid, 'SIGKILL');
    } catch (e) {
      if (e.code !== 'ESRCH') throw e; // already gone
    }
  });
  const keeper = parentOf(run.serverPid);
  assert.notEqual(keeper, run.pid, 'a keeper stands between the supervisor and its server');
  assert.equal(parentOf(keeper), run.pid, 'the supervisor is the server\'s grandparent');
  return { f, run, keeper, line, supervisorCommand };
}

// #PACT-92 C-U5
test('Linux without setpriv: a sweep leaves a live supervisor\'s server, and a supervisor killed outright leaves no server behind', { skip: NOT_LINUX }, async t => {
  const { f, run } = await startWithoutSetpriv(t);
  const sweep = liveSupervisorPid => clef.sweepOrphans({ dir: f.dir, kill: (): any => {}, liveSupervisorPid });
  assert.deepEqual(sweep(run.pid), [], 'its grandparent is the live supervisor');
  assert.deepEqual(sweep(null), [run.serverPid], 'the sweep does see this server: with no supervisor named it would end it');
  process.kill(run.pid, 'SIGKILL');
  await gone(run.serverPid, 'the keeper ended the server when its channel closed');
});

// #PACT-92 C-U5
test('Linux without setpriv: with the keeper sent SIGKILL, the supervisor ends the server, records run.fail and stops', { skip: NOT_LINUX }, async t => {
  const f = fixture(t);
  const h = await startServe(t, f, { pdeathsig: true, exists: () => false });
  const live = await ready(f);
  process.kill(h.keeperPid, 'SIGKILL');
  assert.equal(await h.done, 'exit');
  await gone(live.run.serverPid, 'the server went with its keeper');
  assert.equal(JSON.parse(readFileSync(f.run.fail, 'utf8')).reason, 'exit');
});

// #PACT-92 C-U5, with decision 90's keyed probe
test('Linux without setpriv: with the supervisor and the keeper both killed, ensure under another\'s lock leaves the orphan, the keyed probe finds it, and the next ensure ends it through the /proc sweep', { skip: NOT_LINUX }, async t => {
  const { f, run, keeper, line, supervisorCommand } = await startWithoutSetpriv(t);
  // Both are stopped first, so neither can end the server in the moment the other dies.
  for (const pid of [run.pid, keeper]) process.kill(pid, 'SIGSTOP');
  for (const pid of [keeper, run.pid]) process.kill(pid, 'SIGKILL');
  await gone(keeper, 'the killed keeper ends');
  await gone(run.pid, 'the killed supervisor ends');
  // Nothing signals that a process did not end, so this check alone could pass for a server about to go; the keyed probe
  // and the sweep below find and end this same server, which a server that had gone would fail.
  assert.ok(alive(run.serverPid), 'the server outlived both');
  const ended = [];
  const kill = pid => {
    ended.push(pid);
    process.kill(pid, 'SIGKILL');
  };
  writeFileSync(f.run.lock, `${process.pid}\n`);
  await ensure(f, { wait: 0, line, kill, supervisorCommand });
  assert.deepEqual(ended, [], 'someone else holds the lock: nothing is ended');
  assert.ok(alive(run.serverPid));
  clefRm(f.run.lock);
  // The keyed probe, its kill only recorded, so the orphan is still there for the /proc sweep.
  const keyed = [];
  assert.deepEqual(await clef.sweepServer({ dir: f.dir, boundMs: 60_000, kill: (p): any => keyed.push(p) }), { result: 'ended', pid: run.serverPid });
  assert.deepEqual(keyed, [run.serverPid]);
  assert.equal((await ensure(f, { wait: LONG_WAIT, line, kill, supervisorCommand })).out.state, 'ready');
  assert.deepEqual(ended, [run.serverPid], 'the /proc sweep ended it');
  await gone(run.serverPid, 'the swept orphan ends');
});

// ------------------------------------------------------------ the server record and keyed probe

/** A stub server left running as an orphan, with run.server and run.key written as its supervisor would have. It names its own port once it listens. */
async function orphan(f, cfgExtra = {}, { started = new Date().toISOString() } = {}) {
  const key = randomHex();
  const propsLog = join(f.root, 'props.txt');
  const listening = join(f.root, 'listening');
  writeFileSync(f.run.key, `${key}\n`);
  f.setCfg({ propsLog, listening, ...cfgExtra });
  const child = spawn(process.execPath, [f.stub, f.cfg, '--port', '0', '--api-key-file', f.run.key], { stdio: 'ignore' });
  f.stoppers.push(() => child.kill('SIGKILL'));
  const port = await until(() => Number(/^(\d+)\n$/.exec(readFileSync(listening, 'utf8'))?.[1]), 'the orphan listens');
  writeFileSync(f.run.server, JSON.stringify({ run: 'old', pid: child.pid, port, started }));
  return { pid: child.pid, key, props: () => (existsSync(propsLog) ? readFileSync(propsLog, 'utf8').split('\n').filter(Boolean) : []) };
}
const noSpawn = () => assert.fail('nothing is spawned beside a loading orphan');
const randomHex = () => Array.from({ length: 64 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
test('serve on the keeper line: run.server names the server, is mode 0600, and goes with run.key on a stop', async t => {
  const f = fixture(t);
  const h = await startServe(t, f, { line: 'keeper' });
  const live = await ready(f);
  const rec = JSON.parse(readFileSync(f.run.server, 'utf8'));
  assert.deepEqual(Object.keys(rec).sort(), ['pid', 'port', 'run', 'started']);
  assert.equal(rec.pid, live.run.serverPid);
  assert.equal(rec.run, live.run.run);
  await h.stop('test');
  assert.equal(existsSync(f.run.server), false);
  assert.equal(existsSync(f.run.key), false);
});

// PACT-217: each question waits for the answer to the one before, so the run's key goes only to a server that refused the others.
test('sweep: an orphan is ended only after it refuses no key and a wrong key and takes the run\'s key', async t => {
  const f = fixture(t);
  const o = await orphan(f);
  const steps = [];
  const probe = async q => {
    const how = q.key === undefined ? 'none' : q.key === o.key ? 'right' : 'wrong';
    steps.push(how);
    const status = await clef.probeProps(q);
    steps.push(status);
    return status;
  };
  assert.deepEqual(await clef.sweepServer({ dir: f.dir, boundMs: 0, probe }), { result: 'ended', pid: o.pid });
  assert.deepEqual(steps, ['none', 401, 'wrong', 401, 'right', 200]);
  assert.deepEqual(o.props(), ['none', 'wrong', 'right'], 'and the server saw the same');
  await gone(o.pid, 'the sweep ended the orphan');
  for (const p of [f.run.server, f.run.key]) assert.equal(existsSync(p), false);
});

// PACT-217
for (const [label, cfgExtra, rec, asked] of [
  ['whose listener takes any key', { stranger: 'any key' }, {}, ['none', 'wrong']],
  ['dated before boot', {}, { started: new Date(0).toISOString() }, []],
] satisfies [string, Record<string, any>, Record<string, any>, any[]][]) {
  test(`sweep: a record ${label} ends nothing and is removed`, async t => {
    const f = fixture(t);
    const o = await orphan(f, cfgExtra, rec);
    const killed = [];
    const r = await clef.sweepServer({ dir: f.dir, boundMs: 0, kill: (p): any => killed.push(p) });
    assert.equal(r.result, 'dropped');
    assert.deepEqual(killed, []);
    assert.deepEqual(o.props(), asked, 'the run\'s key never went out');
    assert.equal(existsSync(f.run.server), false);
  });
}

// PACT-217
test('sweep: an orphan still loading keeps its record: ensure starts nothing, stop and remove exit 1, status names it, and no output holds the key', async t => {
  const f = fixture(t);
  const o = await orphan(f, { propsNotReady: true });
  const e = await clef.ensure({ dir: f.dir, wait: 0, line: 'keeper', supervisorCommand: noSpawn });
  assert.deepEqual(e, { out: { state: 'starting' }, code: 0 });
  assert.deepEqual(o.props(), ['none', 'wrong'], 'it asked once and did not wait');
  const loading = `orphan still loading (pid ${o.pid}); run stop again`;
  const st = await clef.stopRun({ dir: f.dir, line: 'keeper', orphanWaitMs: 0 });
  assert.deepEqual(st, { lines: [loading], code: 1 });
  const rm = await clef.removeRun({ dir: f.dir, yes: true, line: 'keeper', orphanWaitMs: 0 });
  assert.equal(rm.code, 1);
  assert.equal(rm.lines.at(-1), loading);
  for (const p of [f.run.server, f.run.key]) assert.ok(existsSync(p), 'nothing is removed');
  const status = await clef.statusRun({ dir: f.dir });
  assert.ok(status.lines.includes(`orphan: pid ${o.pid}`));
  assert.ok(alive(o.pid));
  assert.ok(!JSON.stringify([e, st, rm, status]).includes(o.key), 'no output holds the run key');
});

// PACT-217: the orphan finishes loading in the sweep's own pause between two rounds.
test('sweep: an orphan that finishes loading during the sweep is ended', async t => {
  const f = fixture(t);
  const readyWhen = join(f.root, 'loaded');
  const o = await orphan(f, { readyWhen });
  const r = await clef.sweepServer({ dir: f.dir, boundMs: 60_000, pause: async () => writeFileSync(readyWhen, '') });
  assert.deepEqual(r, { result: 'ended', pid: o.pid });
  assert.deepEqual(o.props(), ['none', 'wrong', 'none', 'wrong', 'right']);
  await gone(o.pid, 'the sweep ended the orphan');
});

test('sweep: a live pid whose port stays closed for 2 s ends nothing and is removed', async t => {
  const f = fixture(t);
  const other = sleeperProcess(f);
  writeFileSync(f.run.key, `${randomHex()}\n`);
  writeFileSync(f.run.server, JSON.stringify({ run: 'old', pid: other.pid, port: 1, started: new Date().toISOString() }));
  const killed = [];
  // The sweep's own clock and pause, so the 2 s pass on the clock it reads and the test spends none of them.
  let clock = Date.now();
  const t1 = clock;
  const sweep = clef.sweepServer({ dir: f.dir, boundMs: 5000, kill: (p): any => killed.push(p), now: () => clock, pause: async ms => { clock += ms; } });
  assert.equal((await sweep).result, 'dropped');
  assert.ok(clock - t1 >= 2000, 'it waited the 2 s');
  assert.ok(clock - t1 < 3000, 'and not much past them');
  assert.deepEqual(killed, []);
  assert.ok(alive(other.pid));
});

// PACT-217
test('stop on the keeper line: under another holder\'s lock, a loading record and its key are left and nothing is asked or ended', async t => {
  const f = fixture(t);
  const o = await orphan(f, { propsNotReady: true });
  writeFileSync(f.run.lock, `${process.pid}\n`);
  assert.equal((await clef.stopRun({ dir: f.dir, line: 'keeper', waitMs: 0 })).code, 1);
  for (const p of [f.run.server, f.run.key]) assert.ok(existsSync(p));
  assert.ok(alive(o.pid));
  assert.deepEqual(o.props(), [], 'a sweep without the lock sends nothing');
});

// PACT-217
test('remove --yes on the keeper line: an orphan is swept and ended, then the folder is deleted, and no output holds the key', async t => {
  const f = fixture(t);
  const o = await orphan(f);
  const r = await clef.removeRun({ dir: f.dir, yes: true, line: 'keeper' });
  assert.equal(r.code, 0);
  assert.deepEqual(o.props(), ['none', 'wrong', 'right']);
  await gone(o.pid, 'remove ended the orphan');
  assert.equal(existsSync(f.dir), false);
  assert.ok(!r.lines.join('\n').includes(o.key));
});

// PACT-217
test('main: setup on the keeper line (macOS, and Linux without setpriv) refuses clef-orphan while a recorded server is still loading, before any fetch', async t => {
  const f = fixture(t);
  const o = await orphan(f, { propsNotReady: true });
  const base: any = { env: { CLAUDE_CONFIG_DIR: f.cfgHome }, cwd: tempDir(t, 'clef-start-'), chdir: () => {}, transport: { request: () => { throw new Error('a request was made'); } }, account: f.cfgHome, orphanWaitMs: 0 };
  const machines = [{ platform: 'darwin', arch: 'arm64', exists: () => true }, { platform: 'linux', arch: 'x64', exists: p => p !== '/usr/bin/setpriv' }];
  for (const machine of machines) {
    for (const argv of [['setup', '--yes'], ['setup']]) {
      const out = [];
      const label = `${machine.platform} ${argv.join(' ')}`;
      assert.equal(await clef.main(argv, { ...base, ...machine, out: l => out.push(l) }), 2, label);
      assert.equal(out.at(-1), 'RESULT: refused clef-orphan', label);
      assert.ok(!out.join('\n').includes(o.key), `${label}: no output holds the run key`);
    }
  }
  assert.ok(existsSync(f.run.server) && alive(o.pid), 'the record and the server are left');
});

// `setup --yes` sweeps with the 60-second bound, as stop does, and the tests that need less inject it.
test('main: setup --yes on macOS sweeps an old server with a 60 second bound', async t => {
  const f = fixture(t);
  const seen = [];
  const base: any = { env: { CLAUDE_CONFIG_DIR: f.cfgHome }, cwd: tempDir(t, 'clef-start-'), chdir: () => {}, transport: { request: () => { throw new Error('a request was made'); } }, account: f.cfgHome, platform: 'darwin', arch: 'arm64', exists: () => true, out: () => {} };
  assert.equal(await clef.main(['setup', '--yes'], { ...base, sweep: async o => (seen.push(o.boundMs), { result: 'kept', pid: 1 }) }), 2);
  assert.deepEqual(seen, [60_000]);
  assert.equal(await clef.main(['setup', '--yes'], { ...base, orphanWaitMs: 300, sweep: async o => (seen.push(o.boundMs), { result: 'kept', pid: 1 }) }), 2);
  assert.deepEqual(seen, [60_000, 300], 'a test can inject a shorter bound');
});

// #PACT-82 C-M11: macOS folds case, so the runtime folder named in another case is the same folder and serve starts from it.
test('main: on macOS, serve from the runtime folder named in another case is accepted', { skip: process.platform !== 'darwin' && 'needs the case-folding macOS file system (runs on gate-macos)' }, async t => {
  const f = fixture(t);
  const env = { ...process.env, CLAUDE_CONFIG_DIR: f.cfgHome };
  const cased = f.p.runtime.replace(/runtime(?=\/[^/]*$)/, 'RunTime');
  assert.notEqual(cased, f.p.runtime);
  const out = [];
  const code = await clef.main(['serve'], { env, cwd: cased, account: f.cfgHome, out: l => out.push(l), chdir: () => {}, serveOptions: { ...f.exe, idleMs: 500, checkMs: 100, pollMs: 50 } });
  assert.equal(code, 0, out.join('\n'));
  assert.match(readFileSync(f.run.log, 'utf8'), /stopped idle/);
});

// The same check on every job: `real` stands for a file system that keeps case, so only the fold in `norm` can make the two spellings equal.
test('main: on macOS, serve from the runtime folder named in another case is accepted, on any file system', async t => {
  const f = fixture(t);
  const env = { ...process.env, CLAUDE_CONFIG_DIR: f.cfgHome };
  const cased = f.p.runtime.replace(/runtime(?=[\\/][^\\/]*$)/, 'RunTime');
  assert.notEqual(cased, f.p.runtime);
  const out = [];
  const code = await clef.main(['serve'], { env, platform: 'darwin', cwd: cased, account: f.cfgHome, real: p => p, out: l => out.push(l), chdir: () => {}, serveOptions: { ...f.exe, idleMs: 500, checkMs: 100, pollMs: 50 } });
  assert.equal(code, 0, out.join('\n'));
  assert.match(readFileSync(f.run.log, 'utf8'), /stopped idle/);
});

// gate-macos on 020f852 (run 45221886335): every test here passed, then the file never exited, and the job ran to its
// 45-minute cap. Something a test started outlived it. This names whatever child process or pipe is still open once
// every test has ended, ends it, and fails the file, so a leak fails fast with its name instead of holding the job.
after(async () => {
  const own = new Set([process.stdin, process.stdout, process.stderr]);
  const open = () => (process as any)._getActiveHandles().filter(h => !own.has(h) && (h.constructor?.name === 'ChildProcess' || (h.constructor?.name === 'Socket' && !h.destroyed)));
  // A process a test has just ended can take a moment to be reaped; one still open at HANG_MS is a leak, named below.
  await until(() => !open().length, 'every child and pipe the tests opened is closed').catch(() => {});
  const left = open();
  const names = left.map(h => (h.constructor.name === 'ChildProcess' ? `child ${h.pid} ${(h.spawnargs ?? []).slice(-2).join(' ')}` : `pipe ${h._handle?.fd ?? '?'}`));
  for (const h of left) {
    try {
      if (h.constructor.name === 'ChildProcess') {
        h.disconnect?.();
        h.kill('SIGKILL');
      } else h.destroy();
    } catch {
      // gone already
    }
  }
  assert.deepEqual(names, [], 'nothing a test started is left open');
});
