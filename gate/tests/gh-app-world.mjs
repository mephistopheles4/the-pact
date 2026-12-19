// A fake GitHub, Credential Manager, gh and git for the GitHub App helper's
// tests (#599, T1). Nothing here touches the network, the real Credential
// Manager or the real gh and git: the helper's `io` is injected whole. Every
// key and token is built at run time, so this source holds no credential.
// Importing this file touches nothing; `world()` makes a temp home.
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, verify } from 'node:crypto';
import { accessSync, chmodSync, closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { realIo } from '../../pact/tools/gh-app.mjs';
import { tempDir } from './tree.mjs';

/** The fake app's permissions, which its installation holds too, so a gh token minted in this world asks for these. */
export const APP_PERMISSIONS = Object.freeze({ contents: 'write', pull_requests: 'write', issues: 'write', workflows: 'write', actions: 'write', checks: 'read', statuses: 'read', metadata: 'read' });

export const IDS = Object.freeze({ owner: 1000001, app: 2000001, bot: 3000001, inst: 4000001 });
export const OWNER = 'example-owner';
export const SLUG = 'example-owner-claude';
export const BOT = `${SLUG}[bot]`;
export const NODE = 'C:\\Program Files\\nodejs\\node.exe';

let keyCache;
/** One RSA key pair for the file, as a PKCS#1 PEM, a PKCS#8 PEM and the public key. Built once; no key is committed. */
export function keys() {
  if (!keyCache) {
    const a = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    const b = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    keyCache = { a, b };
  }
  return keyCache;
}

const text = v => JSON.stringify(v);
const res = (status, body) => ({ status, text: async () => (body === undefined ? '' : typeof body === 'string' ? body : text(body)) });

/** A new token string the helper's shape check accepts: built from random pieces at run time. */
const newToken = stateless => (stateless
  // GitHub's stateless format: ghs_APPID_JWT, about 520 characters, two dots.
  ? `ghs_${IDS.app}_${randomBytes(30).toString('base64url')}.${randomBytes(300).toString('base64url')}.${randomBytes(60).toString('base64url')}`
  : `ghs_${randomBytes(24).toString('hex')}`);

/**
 * One fake world: a home folder, a fake GitHub, an in-memory credential store
 * and a spy over every process, file write, output line and request.
 * `state` is the fake's knobs; a test changes it before it runs the helper.
 * With `realStore`, the helper picks its own store as makeCredStore does, over
 * the world's real temp home and its fake spawn, instead of the in-memory one.
 * The real gh is an empty file, gh.exe on Windows, in its own folder on PATH;
 * `w.ghPath` is its real path, which gh-path.json records unless `gh` is false.
 * The fake spawn answers that path only, and fails on a bare `gh`. The caller's
 * folder, `io.cwd`, is an empty temp folder.
 */
export function world(t, { platform = 'win32', env = {}, pin = true, key = true, keyPair = 'a', realStore = false, gh = true } = {}) {
  const home = tempDir(t, 'pact-ghapp-home-');
  const tmp = tempDir(t, 'pact-ghapp-tmp-');
  const cwd = tempDir(t, 'pact-ghapp-cwd-');
  const bin = tempDir(t, 'pact-ghapp-bin-');
  const ghFile = join(bin, platform === 'win32' ? 'gh.exe' : 'gh');
  writeFileSync(ghFile, '');
  chmodSync(ghFile, 0o755);
  const ghPath = realpathSync.native(ghFile);
  const gitFile = join(bin, platform === 'win32' ? 'git.exe' : 'git');
  writeFileSync(gitFile, '');
  chmodSync(gitFile, 0o755);
  const gitPath = realpathSync.native(gitFile);
  // The pact folder holds the pin file and the gitconfig; Claude Code's folder holds the settings file the helper reads.
  mkdirSync(join(home, '.pact'), { recursive: true });
  mkdirSync(join(home, '.claude'), { recursive: true });
  const pair = keys()[keyPair];
  const publicKey = createPublicKey(pair.publicKey);
  const store = new Map();
  const spy = { out: [], err: [], fetches: [], spawns: [], writes: [], cwdChecks: [] };
  const state = {
    now: Date.UTC(2026, 10, 21, 12, 0, 0),
    owner: { login: OWNER, id: IDS.owner },
    me: { login: OWNER, id: IDS.owner },
    app: { id: IDS.app, slug: SLUG, owner: { id: IDS.owner }, permissions: { ...APP_PERMISSIONS }, events: [] },
    bot: { id: IDS.bot, login: BOT, type: 'Bot' },
    installation: { id: IDS.inst, app_id: IDS.app, account: { id: IDS.owner }, permissions: { ...APP_PERMISSIONS } },
    // "<owner>/<name>" in lower case: repos no installation of the app covers, which GitHub answers with a 404.
    notInstalled: new Set(),
    // The status GitHub answers an installed repo's lookup with.
    lookupStatus: 200,
    tokens: new Map(),
    revoked: [],
    revokeStatus: null,
    mintStatus: 201,
    stateless: false,
    // An answer for every mint, or (PACT-185) a function of the request body that returns { status, body } or null to mint as usual.
    mintOverride: null,
    // PACT-185: each token minted as usual, with the request body that asked for it.
    minted: [],
    // PACT-185: the repos GET /installation/repositories lists (a name, or a repo object), and the status it answers with; 'throw' makes the fetch reject.
    // PACT-186: a narrowed mint's answer marks a repo private when this list holds it as an object with private: true.
    installationRepos: ['sandbox'],
    listingStatus: 200,
    ghReadFails: new Set(),
    gh: () => ({ status: 0, stdout: '', stderr: '' }),
    git: () => ({ status: 1, stdout: '', stderr: '' }),
    helperReadBack: null,
    // The fake Secret Service behind /usr/bin/secret-tool: 'up', 'down' (no session bus) or 'missing' (no program).
    keyring: 'up',
    // The fake Keychain behind /usr/bin/security: 'up', or 'locked' (every call fails, and -i stores nothing yet exits 0).
    keychain: 'up',
  };
  const knownTokens = new Set();
  const fsSpy = {
    readFileSync,
    writeFileSync: (p, d, o) => {
      spy.writes.push({ path: String(p), data: String(d) });
      return writeFileSync(p, d, o);
    },
    renameSync,
    unlinkSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    rmSync,
    // The file store's calls (PACT-37).
    lstatSync,
    openSync,
    writeSync,
    fsyncSync,
    closeSync,
    readdirSync,
    rmdirSync,
    // The recorded gh and the .git reader (PACT-185).
    statSync,
    accessSync,
    realpathSync,
    readSync,
  };
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const rec = { url: String(url), method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : null, host: u.host };
    spy.fetches.push(rec);
    if (u.host !== 'api.github.com' || u.protocol !== 'https:') return res(500, {});
    const auth = (init.headers?.Authorization ?? '').replace(/^Bearer /, '');
    const path = decodeURIComponent(u.pathname);
    // An issued installation token in the stateless format has two dots too, so it is told from an App JWT by being known.
    const isJwt = auth.split('.').length === 3 && !knownTokens.has(auth);
    let jwt = null;
    if (isJwt) {
      const [h, c, s] = auth.split('.');
      const ok = verify('RSA-SHA256', Buffer.from(`${h}.${c}`), publicKey, Buffer.from(s, 'base64url'));
      if (!ok) return res(401, { message: 'Bad credentials' });
      jwt = JSON.parse(Buffer.from(c, 'base64url').toString('utf8'));
      rec.jwt = jwt;
    } else if (path !== '/installation/token' && !(auth && knownTokens.has(auth) && !state.revoked.includes(auth))) return res(401, { message: 'Bad credentials' });
    if (rec.method === 'DELETE' && path === '/installation/token') {
      if (state.revokeStatus) return res(state.revokeStatus, {});
      if (!knownTokens.has(auth) || state.revoked.includes(auth)) return res(401, {});
      state.revoked.push(auth);
      return res(204);
    }
    if (rec.method === 'GET' && path === '/app') return res(200, state.app);
    if (rec.method === 'GET' && path === `/users/${state.owner.login}/installation`) return res(200, state.installation);
    const repoInst = /^\/repos\/([^/]+\/[^/]+)\/installation$/.exec(path);
    if (rec.method === 'GET' && repoInst) return state.notInstalled.has(repoInst[1].toLowerCase()) ? res(404, { message: 'Not Found' }) : res(state.lookupStatus, state.lookupStatus === 200 ? state.installation : {});
    if (rec.method === 'POST' && path === `/app/installations/${state.installation.id}/access_tokens`) {
      if (state.mintStatus !== 201) return res(state.mintStatus, {});
      if (typeof state.mintOverride === 'function') {
        const o = state.mintOverride(rec.body);
        if (o) return res(o.status, o.body);
      } else if (state.mintOverride !== null) return res(201, state.mintOverride);
      const token = newToken(state.stateless);
      knownTokens.add(token);
      state.minted.push({ body: rec.body, token });
      const expires = new Date(state.now + 3600 * 1000).toISOString();
      const names = rec.body?.repositories;
      return res(201, { token, expires_at: expires, permissions: rec.body?.permissions ?? {}, ...(names ? { repositories: names.map(name => ({ name, private: state.installationRepos.some(x => typeof x === 'object' && x?.name === name && x.private === true) })) } : {}) });
    }
    if (rec.method === 'GET' && path === `/users/${state.bot.login}`) return res(200, state.bot);
    if (rec.method === 'GET' && path === '/installation/repositories') {
      if (state.listingStatus === 'throw') throw new TypeError('fetch failed');
      if (state.listingStatus !== 200) return res(state.listingStatus, {});
      const per = Number(u.searchParams.get('per_page') ?? 30);
      const repos = state.installationRepos.map(r => (typeof r === 'string' ? { name: r, private: false } : r));
      return res(200, { total_count: repos.length, repositories: repos.slice(0, per) });
    }
    return res(404, {});
  };
  const cwdOk = opts => {
    const entries = existsSync(opts.cwd) ? readdirSync(opts.cwd) : ['?'];
    spy.cwdChecks.push({ cwd: opts.cwd, entries, underTmp: String(opts.cwd).startsWith(tmp) });
  };
  // The fake Secret Service's items, target to the base64 text stored. It answers as
  // secret-tool does in the athanor image: lookup prints the secret with no newline,
  // search prints each item's label and secret on stdout and its attributes on stderr.
  const keyring = new Map();
  const secretTool = (args, input) => {
    if (state.keyring === 'missing') return { error: Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }), status: null, stdout: '', stderr: '' };
    if (state.keyring === 'down') return { status: 1, stdout: '', stderr: 'secret-tool: Cannot autolaunch D-Bus without X11 $DISPLAY\n' };
    const [op, ...rest] = args;
    const words = op === 'store' || op === 'search' ? rest.slice(1) : rest;
    const attrs = {};
    for (let i = 0; i + 1 < words.length; i += 2) attrs[words[i]] = words[i + 1];
    if (attrs['pact-store'] !== 'the-pact') return { status: 1, stdout: '', stderr: 'secret-tool: no such attributes\n' };
    const target = attrs['pact-target'];
    if (op === 'store') {
      keyring.set(target, String(input ?? ''));
      return { status: 0, stdout: '', stderr: '' };
    }
    if (op === 'lookup') return keyring.has(target) ? { status: 0, stdout: keyring.get(target), stderr: '' } : { status: 1, stdout: '', stderr: '' };
    if (op === 'clear') return keyring.delete(target) ? { status: 0, stdout: '', stderr: '' } : { status: 1, stdout: '', stderr: '' };
    if (op === 'search') {
      const items = [...keyring.entries()];
      return {
        status: 0,
        stdout: items.map(([t, v], i) => `[/${i + 1}]\nlabel = the-pact ${t}\nsecret = ${v}\ncreated = 2026-11-21 12:00:00\nmodified = 2026-11-21 12:00:00\n`).join(''),
        stderr: items.map(([t]) => `attribute.pact-store = the-pact\nattribute.pact-target = ${t}\n`).join(''),
      };
    }
    return { status: 1, stdout: '', stderr: 'secret-tool: usage\n' };
  };
  // The fake Keychain's items, service (the target) to the base64 text stored, all under account the-pact.
  // It answers as /usr/bin/security does: -i reads commands on stdin and exits 0 whatever they did,
  // find-generic-password -w prints the password and a newline, and 44 is "not found".
  const keychainItems = new Map();
  const NOT_FOUND = { status: 44, stdout: '', stderr: 'security: SecKeychainSearchCopyNext: The specified item could not be found in the keychain.\n' };
  const flag = (words, f) => (words.includes(f) ? words[words.indexOf(f) + 1] : undefined);
  const security = (args, input) => {
    if (args[0] === '-i') {
      if (state.keychain === 'up') {
        for (const line of String(input ?? '').split('\n')) {
          const words = line.trim().split(/\s+/);
          if (words[0] === 'add-generic-password' && flag(words, '-a') === 'the-pact') keychainItems.set(flag(words, '-s'), flag(words, '-w'));
        }
      }
      return { status: 0, stdout: '', stderr: '' };
    }
    if (state.keychain === 'locked') return { status: 36, stdout: '', stderr: 'security: User interaction is not allowed.\n' };
    const target = flag(args, '-s');
    if (args[0] === 'find-generic-password') return keychainItems.has(target) && flag(args, '-a') === 'the-pact' ? { status: 0, stdout: `${keychainItems.get(target)}\n`, stderr: '' } : NOT_FOUND;
    if (args[0] === 'delete-generic-password') return keychainItems.delete(target) ? { status: 0, stdout: '', stderr: '' } : NOT_FOUND;
    if (args[0] === 'dump-keychain') {
      const records = [...keychainItems.keys()].map(t => `keychain: "/Users/example/Library/Keychains/login.keychain-db"\nversion: 512\nclass: "genp"\nattributes:\n    0x00000007 <blob>="${t}"\n    "acct"<blob>="the-pact"\n    "svce"<blob>="${t}"\n`);
      records.push('keychain: "/Users/example/Library/Keychains/login.keychain-db"\nversion: 512\nclass: "genp"\nattributes:\n    "acct"<blob>="someone-else"\n    "svce"<blob>="the-pact/gh-app/claude/token/not/ours/git"\n');
      return { status: 0, stdout: records.join(''), stderr: '' };
    }
    return { status: 1, stdout: '', stderr: 'security: usage\n' };
  };
  const spawn = (file, args, opts = {}) => {
    cwdOk(opts);
    const gh = file === ghPath;
    spy.spawns.push({ file, gh, args: [...args], env: opts.env, input: opts.input, cwd: opts.cwd, stdio: opts.stdio, shell: opts.shell });
    // PACT-185: no gh is found by name.
    if (file === 'gh' || file === 'gh.exe') return { error: Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' }), status: null, stdout: '', stderr: '' };
    if (gh && args[0] === 'api' && args.includes('--method') && args[args.indexOf('--method') + 1] === 'GET') {
      const path = args[args.length - 1];
      if (state.ghReadFails.has(path)) return { status: 1, stdout: '', stderr: 'boom' };
      const body = path === `apps/${state.app.slug}` ? state.app : path === `users/${state.bot.login}` ? state.bot : path === 'user' ? state.me : null;
      return body ? { status: 0, stdout: text(body), stderr: '' } : { status: 1, stdout: '', stderr: '' };
    }
    if (gh) return state.gh(args, opts);
    if (file === 'git' || file === gitPath) return state.git(args, opts);
    if (file === '/usr/bin/secret-tool') return secretTool(args, opts.input);
    if (file === '/usr/bin/security') return security(args, opts.input);
    return { status: 1, stdout: '', stderr: '' };
  };
  const credStore = {
    kind: { win32: 'credential-manager', darwin: 'keychain', linux: 'secret-service' }[platform] ?? null,
    read: tgt => (store.has(tgt) ? Buffer.from(store.get(tgt)) : null),
    write: (tgt, b) => {
      store.set(tgt, Buffer.from(b));
    },
    delete: tgt => {
      store.delete(tgt);
    },
    list: prefix => [...store.keys()].filter(k => k.startsWith(prefix)),
  };
  const io = realIo({
    platform,
    env: { SystemRoot: 'C:\\Windows', PATH: bin, ...env },
    home,
    cwd,
    tmp,
    execPath: NODE,
    now: () => state.now,
    fetch,
    spawn,
    fs: fsSpy,
    stdin: () => state.stdin ?? '',
    out: s => spy.out.push(s),
    err: s => spy.err.push(s),
    ...(realStore ? {} : { credStore }),
  });
  const w = { io, state, spy, store, keyring, keychainItems, home, tmp, cwd, bin, ghPath, gitPath, pair, publicKey, knownTokens, text };
  if (key) store.set('the-pact/gh-app/claude/key', Buffer.from(derOf(pair.privateKey)));
  if (pin) writePin(w);
  if (gh) writeGhPath(w);
  return w;
}

/** gh-path.json in the world's home, recording `path` (the world's own gh by default) as setup does. */
export function writeGhPath(w, path = w.ghPath) {
  writeFileSync(join(w.home, '.pact', 'gh-path.json'), `${JSON.stringify({ gh: path })}\n`);
}

/** A fake git that reads the helper lines of a gitconfig file back, as setup asks it to. */
export function readBack(w) {
  w.state.git = args => {
    if (args[0] === 'config' && args[1] === '--file') {
      const body = readFileSync(args[2], 'utf8');
      const values = [...body.matchAll(/^  helper =(?: (.*))?$/gm)].map(m => {
        const v = (m[1] ?? '').trim();
        return v.startsWith('"') ? v.slice(1, -1).replaceAll('\\"', '"').replaceAll('\\\\', '\\') : v;
      });
      return { status: 0, stdout: values.map(v => `${v}\n`).join(''), stderr: '' };
    }
    return { status: 1, stdout: '', stderr: '' };
  };
}

/** The PKCS#1 DER of a PEM private key, as the helper stores it. */
export function derOf(pem) {
  return createPrivateKey(pem).export({ type: 'pkcs1', format: 'der' });
}

/** The pin file for the fake's owner and claude app, written into the world's home. */
export function writePin(w, apps) {
  const entry = { app_id: IDS.app, slug: SLUG, bot_login: BOT, bot_id: IDS.bot };
  const body = { owner: { login: OWNER, id: IDS.owner }, apps: apps ?? { claude: entry } };
  writeFileSync(join(w.home, '.pact', 'github.json'), `${JSON.stringify(body, null, 2)}\n`);
}

/** Everything the run printed, split by stream, as one string each. */
export const printed = w => ({ out: w.spy.out.join(''), err: w.spy.err.join('') });

/** Every place a secret could land: output, argv, process input, file writes and request bodies. */
export function leakSurface(w) {
  const { out, err } = printed(w);
  return [
    out,
    err,
    ...w.spy.spawns.map(s => `${s.file} ${s.args.join(' ')}`),
    ...w.spy.spawns.map(s => String(s.input ?? '')),
    ...w.spy.writes.map(x => `${x.path}\n${x.data}`),
    ...w.spy.fetches.map(f => `${f.url} ${JSON.stringify(f.body)}`),
  ].join('\n');
}

/** A GitHub-issued PKCS#1 PEM for a key pair `a`, written to `path`. */
export function writePem(w, name = 'download.pem', pem = keys().a.privateKey) {
  const p = join(w.home, name);
  writeFileSync(p, pem);
  return p;
}
