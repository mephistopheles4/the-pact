#!/usr/bin/env node
// linear-app: one Linear app per AI provider. It mints each
// provider's app-actor token by Linear's client-credentials grant, reading the
// app's client id and secret from the password manager signet set the provider up
// with (Proton Pass or 1Password) through signet's `run`, keeps the
// token in the pact's key store (keystore.mjs, namespace linear-app), and
// serves it to Claude Code's Linear connector as a header helper, and to Codex's
// and Antigravity's as a stdio bridge. setup writes each harness's server entry.
// link pairs the repo it runs in with its Linear project, in ~/.pact/linear.json.
//
//   node linear-app.mjs setup  --provider <p> --name <server name> --client-id <ref> --client-secret <ref> [--replace] [--store file]
//   node linear-app.mjs mint   --provider <p>
//   node linear-app.mjs header --provider claude
//   node linear-app.mjs bridge --provider <p>
//   node linear-app.mjs status [--provider <p>]
//   node linear-app.mjs link   [--provider <p>] [--project <name or id>] [--replace]
//   node linear-app.mjs forget --provider <p>
//   node linear-app.mjs help
//
// <p> is claude, codex or antigravity. The client id and secret stay in the
// password manager: ~/.pact/linear-app.json keeps only their references. No mode prints a
// value or a token, but header, whose one line is the header itself;
// bridge relays Linear's MCP replies, and adds none of its own to them.
// Every refusal prints `linear-app: <words>`, then a NEXT: line, on stderr.
// Exit 2 for a usage fault, 1 for any other refusal.
//
// Node 24 or later, ESM, node: built-ins and keystore.mjs only. Every side
// effect goes through one `io` object, so a test injects fakes. Importing this
// file does nothing; main runs only when it is the entry script.

import { randomBytes } from 'node:crypto';
import { spawn as spawnAsync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { basename, delimiter, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Refusal, cleanEnv, envGet, keyFolder, keyFolderInUse, makeStore, tidyKeyFolder } from './keystore.mjs';

export const PROVIDERS = Object.freeze(['claude', 'codex', 'antigravity']);
const NS = 'linear-app';
/** The four places a request goes. No argument, variable or file changes them. */
export const TOKEN_URL = 'https://api.linear.app/oauth/token';
export const REVOKE_URL = 'https://api.linear.app/oauth/revoke';
export const MCP_URL = 'https://mcp.linear.app/mcp';
/** Linear's API, which link alone reads, for the workspace and its projects. */
export const API_URL = 'https://api.linear.app/graphql';
/** The scopes every mint asks for, never admin. Linear lets an app be an issue's delegate only with app:assignable. */
export const SCOPES = Object.freeze(['read', 'write', 'issues:create', 'comments:create', 'app:assignable']);
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_LIFE_S = 29 * 24 * 60 * 60;
const RENEW_MS = 3 * DAY_MS;
const REQUEST_MS = 15 * 1000;
const LOCK_WAIT_MS = 30 * 1000;
const STALE_MS = 120 * 1000;
const HEADER_BUDGET_MS = 8 * 1000;
// How long a mint's signet run may take before it is stopped: signet's login, the grant, the revoke and the lock wait.
const MINT_LIMIT_MS = 120 * 1000;
const ID_VAR = 'LINEAR_APP_CLIENT_ID';
const SECRET_VAR = 'LINEAR_APP_CLIENT_SECRET';
const CHILD = 'linear-app-child:';
// Set by a background mint for its child: mint only when the stored token is near its end or gone (renewal, not rotation).
const RENEW_VAR = 'LINEAR_APP_RENEW_ONLY';
// bridge: each request's limit, the in-line mint's budget after a 401, and the closing DELETE's limit.
const BRIDGE_MS = 60 * 1000;
const BRIDGE_MINT_MS = 15 * 1000;
const DELETE_MS = 2 * 1000;
// The methods bridge sends again once after a 500, 502 or 503: none of them changes anything at Linear.
const READ_ONLY = Object.freeze(['initialize', 'tools/list', 'resources/list', 'prompts/list', 'ping']);
// A harness command (claude mcp, codex mcp) may take this long.
const HARNESS_MS = 30 * 1000;

// ---------------------------------------------------------------- reasons

/** The fixed words a refusal can print. A refusal carries an id from here, never a message. */
export const REASONS = Object.freeze({
  usage: 'usage: run node linear-app.mjs help',
  mode: 'unknown mode: run node linear-app.mjs help',
  provider: 'the provider is not claude, codex or antigravity',
  platform: 'linear-app runs on Windows, macOS and Linux only',
  cloud: 'a cloud session keeps no Linear token',
  tls: 'NODE_TLS_REJECT_UNAUTHORIZED is 0, so certificate checks are off and no request goes to Linear',
  ref: '--client-id and --client-secret each take a Proton Pass reference, pass://<vault>/<item>/<field>, never a value',
  'signet/off': 'signet is not on the tools list, and linear-app reads the Linear client through it',
  'signet/not-ready': "signet is not ready for this provider: it has no token, or no password manager's program",
  'signet/refused': 'signet refused the mint',
  'config/missing': 'this provider is not set up',
  'child/env': 'the mint ran without the client id and secret in its environment',
  'grant/refused': 'Linear refused the grant',
  'grant/shape': "Linear's answer to the grant was not the expected shape; the new token, if any, was not kept",
  'grant/scopes': 'Linear granted other scopes than the ones asked for, so the token was revoked and not kept',
  'grant/lifetime': 'Linear granted a token with under 29 days to run, so it was revoked and not kept',
  net: 'Linear could not be reached',
  'lock/held': 'another mint for this provider is running',
  'mint/failed': 'the mint did not finish',
  'header/provider': 'header serves Claude Code only: give --provider claude',
  'header/server': "the server URL or name Claude Code passed is not this provider's Linear connector",
  'header/none': 'there is no valid Linear token, and none could be minted in time',
  store: 'the key store failed',
  'store/none': 'no secret store answers here: start a Secret Service (such as gnome-keyring), or run setup with --store file to keep the token in a file only you can read',
  'store/file': 'a key folder is in use at ~/.local/share/the-pact-linear-app: run setup with --store file to keep the token there, or forget every provider to move it',
  forget: 'forget did not finish: the lines above say which step failed',
  'program/missing': "this provider's harness program (claude or codex) is not on PATH",
  'program/cmd': "this provider's harness program on PATH is a .cmd or .bat file that leads to no npm package entry linear-app can run, and linear-app never runs the file itself",
  'node/cwd': 'the running Node is inside the working folder, so a harness entry would name a program a project placed',
  'entry/other': "a server entry of that name is there and is not linear-app's, so setup left it alone",
  'entry/file': "Antigravity's mcp_config.json is not a JSON object with an mcpServers object, so setup left it alone",
  'entry/read': "the harness's server entry could not be read",
  'entry/write': "the harness's server entry could not be written",
  'guide/list': "signet could not list this provider's vaults or items",
  'link/repo': 'this folder is in no git repository with an origin address linear-app can read',
  'link/token': 'no valid Linear token is stored to ask Linear with',
  'link/linear': 'Linear did not answer with the workspace and its projects',
  'link/net': 'Linear could not be reached, so nothing was written',
  'link/project': 'no single Linear project has that name or id, so nothing was written',
  'link/other': '~/.pact/linear.json names another workspace, or another project for this repo, so it was left alone',
  'link/write': '~/.pact/linear.json could not be written',
  'link/file': '~/.pact/linear.json is not the expected shape, so it was left alone',
  refused: 'refused: that is not a call linear-app makes; run node linear-app.mjs help',
});

const TOOL = 'node "$HOME/.pact/tools/linear-app.mjs"';
const SIGNET = 'node "$HOME/.pact/tools/signet.mjs"';

/** The next step each refusal names, printed straight after its reason: fixed words, one per id in REASONS. */
export const NEXT = Object.freeze({
  usage: `NEXT: run ${TOOL} help for the modes and their options, fix the command line and run again.`,
  mode: `NEXT: the modes are guide, setup, link, mint, header, bridge, status, forget and help; run ${TOOL} help.`,
  provider: 'NEXT: give --provider claude, codex or antigravity, and run again.',
  platform: 'NEXT: run it on Windows, macOS or Linux.',
  cloud: "NEXT: a cloud session reaches Linear through its own connector. Hand the step back to the owner's local session.",
  tls: 'NEXT: unset NODE_TLS_REJECT_UNAUTHORIZED and any other setting that turns certificate checks off, then run again.',
  ref: 'NEXT: save the client id and secret in Proton Pass and give each as pass://<vault>/<item>/<field>; signet reads them.',
  'signet/off': 'NEXT: add `signet` to the tools list in ~/.pact/config.json, install, and set signet up for this provider in your own terminal.',
  'signet/not-ready': `NEXT: run ${SIGNET} setup --provider <p> in your own terminal, then ${SIGNET} status --provider <p>.`,
  'signet/refused': `NEXT: run ${SIGNET} status --provider <p> in your own terminal`,
  'config/missing': `NEXT: run ${TOOL} guide --provider <p>, which walks the setup.`,
  'child/env': `NEXT: run ${TOOL} mint --provider <p>, which starts the mint through signet.`,
  'grant/refused': "NEXT: check the app's client id and secret in Proton Pass, and that the client-credentials grant is on in the app's settings in Linear; on `invalid_scope`, check the app's scopes there; then mint again.",
  'grant/shape': `NEXT: run ${TOOL} mint --provider <p> again; if it fails the same way, tell the owner.`,
  'grant/scopes': "NEXT: check the app's scopes in Linear's settings, then mint again; if the token could not be revoked, rotate the client secret in Linear.",
  'grant/lifetime': 'NEXT: tell the owner: Linear changed its token lifetime, so the tool needs a change; if the token could not be revoked, rotate the client secret in Linear.',
  net: `NEXT: check the network, then run ${TOOL} mint --provider <p> again.`,
  'lock/held': `NEXT: wait for the other mint to finish, then run ${TOOL} status --provider <p>; mint again only if the token is still old.`,
  'mint/failed': `NEXT: run ${TOOL} mint --provider <p> in your own terminal and read its lines.`,
  'header/provider': 'NEXT: Claude Code runs header --provider claude; Codex and Antigravity reach Linear another way.',
  'header/server': `NEXT: the owner checks the Linear server entry in Claude Code against linear-app.json, or runs ${TOOL} setup --provider claude again.`,
  'header/none': 'NEXT: run linear-app.mjs mint --provider claude in your own terminal',
  store: `NEXT: run ${TOOL} status --provider <p>; if the store still fails, tell the owner, whose own terminal may unlock it.`,
  'store/none': 'NEXT: start a Secret Service (such as gnome-keyring), or run setup with --store file, then run again.',
  'store/file': 'NEXT: run setup with --store file, or forget every provider first, then run setup again.',
  forget: 'NEXT: fix the step the lines above name, then run forget again.',
  'program/missing': 'NEXT: install the harness, or put the folder that holds its program on PATH, then run setup again.',
  'program/cmd': "NEXT: reinstall with npm install -g @anthropic-ai/claude-code or @openai/codex, so the package beside the .cmd names a .js or .exe entry inside itself, or use the harness's native installer, or put the program's own .exe on PATH; then run setup again.",
  'node/cwd': 'NEXT: make a new empty folder, change to it, and run linear-app again: the folder you ran from holds the Node it runs on.',
  'entry/other': `NEXT: run setup again with another --name, or with --replace to replace that entry; ${TOOL} status shows what is there.`,
  'entry/file': 'NEXT: fix ~/.gemini/antigravity/mcp_config.json so it parses, or move it aside, then run setup again.',
  'entry/read': `NEXT: run the harness's own command (claude mcp list, codex mcp list) to check it works, then run ${TOOL} status again.`,
  'entry/write': `NEXT: run the harness's own command (claude mcp list, codex mcp list) to check it works, then run ${TOOL} setup again; the token is minted already.`,
  'guide/list': `NEXT: run ${SIGNET} status --provider <p>; once it is ready, run ${TOOL} guide again.`,
  'link/repo': `NEXT: change to a folder in the repo, check that git remote get-url origin prints its address, then run ${TOOL} link again.`,
  'link/token': `NEXT: run ${TOOL} status, then mint --provider <p> for a provider that is set up, or guide to set one up; then run link again.`,
  'link/linear': `NEXT: run ${TOOL} link --provider <p> with another provider that is set up, or run ${TOOL} mint --provider <p> for the one named above, then link again.`,
  'link/net': `NEXT: check the network, then run ${TOOL} link again.`,
  'link/project': `NEXT: run ${TOOL} link --project <name or id> with one of the projects listed above, or make the project in Linear first.`,
  'link/other': `NEXT: run ${TOOL} link --replace if what it would write above is right and what it would lose can go; otherwise leave it.`,
  'link/write': `NEXT: check that ~/.pact/linear.json and its folder can be written, then run ${TOOL} link again.`,
  'link/file': 'NEXT: fix ~/.pact/linear.json so it parses as {"workspace": "<id>", "repos": {"<owner>/<repo>": "<project id>"}}, or move it aside, then run link again.',
  refused: `NEXT: run ${TOOL} help and use one of the calls it lists.`,
});

// The words that name the manager when it is 1Password; every other id's words serve both.
export const OP_REASONS = Object.freeze({
  ref: '--client-id and --client-secret each take a 1Password reference, op://<vault>/<item>/[<section>/]<field>, never a value',
});
export const OP_NEXT = Object.freeze({
  ref: 'NEXT: save the client id and secret in 1Password and give each as op://<vault>/<item>/[<section>/]<field>, with each name only letters, digits, spaces, dots, underscores and dashes (an ID where a name holds anything else); signet reads them.',
  'grant/refused': "NEXT: check the app's client id and secret in 1Password, and that the client-credentials grant is on in the app's settings in Linear; on `invalid_scope`, check the app's scopes there; then mint again.",
});

/**
 * The lines a refusal prints on stderr: the reason, then its next step, in the provider's manager's words when known.
 * @param {string} id @param {{ id: string } | null} [m] @returns {string[]}
 */
export const refusalLines = (id, m = null) => {
  const key = /** @type {keyof typeof REASONS} */ (Object.hasOwn(REASONS, id) ? id : 'refused');
  const op = m?.id === '1password';
  return [`linear-app: ${(op && OP_REASONS[key]) || REASONS[key]}`, (op && OP_NEXT[key]) || NEXT[key]];
};

/** @param {string} id @returns {never} */
const refuse = id => {
  throw new Refusal(Object.hasOwn(REASONS, id) ? id : 'refused');
};
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---------------------------------------------------------------- io

/**
 * Run a program with its standard input closed and its output captured, never passed through; resolves
 * { status, stdout, stderr }. A run past its limit is stopped and counts as failed.
 */
function runCaptured(file, args, opts) {
  return new Promise(resolve => {
    let child;
    try {
      child = spawnAsync(file, args, { ...opts, shell: false, windowsHide: true });
    } catch {
      resolve({ status: 127, stdout: '', stderr: '' });
      return;
    }
    const out = [];
    const err = [];
    child.stdout?.on('data', b => out.push(b));
    child.stderr?.on('data', b => err.push(b));
    const timer = setTimeout(() => child.kill(), opts.timeout ?? MINT_LIMIT_MS);
    const done = status => {
      clearTimeout(timer);
      resolve({ status, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    };
    child.on('error', () => done(127));
    child.on('close', code => done(code ?? 1));
  });
}

/** Start a program on its own, its standard streams ignored, and let this process exit without it. */
function startDetached(file, args, { cwd, env }) {
  const child = spawnAsync(file, args, { cwd, env, detached: true, stdio: 'ignore', shell: false, windowsHide: true });
  child.on('error', () => {});
  child.unref();
}

/** Whether a process id names a running process. */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code === 'EPERM';
  }
}

/**
 * The real io. A test passes its own, with only what it fakes.
 * @returns {any}
 */
export function realIo(overrides = {}) {
  /** @type {any} */
  const io = {
    platform: process.platform,
    env: { ...process.env },
    // The account record's home, never HOME or USERPROFILE, as signet takes it.
    home: userInfo().homedir,
    tmp: tmpdir(),
    cwd: process.cwd(),
    pid: process.pid,
    execPath: process.execPath,
    script: fileURLToPath(import.meta.url),
    now: () => Date.now(),
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    alive,
    fetch: (/** @type {Parameters<typeof fetch>} */ ...a) => fetch(...a),
    // The key store's helper programs run through spawn, whose result it reads at once: spawnSync, as signet and gh-app give it.
    spawn: (file, args, opts) => spawnSync(file, args, opts),
    // signet's calls run through run, captured and timed.
    run: runCaptured,
    startDetached,
    // bridge's input, one line at a time, and its stop signals.
    lines: () => createInterface({ input: process.stdin, crlfDelay: Infinity }),
    onStop: fn => {
      process.once('SIGINT', fn);
      process.once('SIGTERM', fn);
    },
    exit: code => process.exit(code),
    fs,
    out: s => process.stdout.write(s),
    err: s => process.stderr.write(s),
    ...overrides,
  };
  io.secrets ??= new Set();
  return io;
}

/** Remember a value that must never be printed or written. */
function guard(io, ...values) {
  for (const v of values) if (typeof v === 'string' && v.length >= 8) io.secrets.add(v);
}

/** One line out, unless it holds a value this run has seen. */
function say(io, line, stream = 'out') {
  const text = String(line);
  io[stream](`${[...io.secrets].some(s => text.includes(s)) ? '(withheld)' : text}\n`);
}

// ---------------------------------------------------------------- places

/** The references, the server name per provider: ~/.pact/linear-app.json, written by setup alone. */
export const configFile = io => join(io.home, '.pact', 'linear-app.json');
/** The lock folder, never inside the key store's own folder, whose existence would switch Linux to the file store. */
const lockDir = io => join(io.home, '.pact', 'linear-app');
export const lockPath = (io, p) => join(lockDir(io), `${p}.lock`);
export const tokenTarget = p => `the-pact/linear-app/${p}/token`;
const signetScript = io => join(io.home, '.pact', 'tools', 'signet.mjs');
const pactConfig = io => join(io.home, '.pact', 'config.json');

/** Atomic text write: a sibling temp file, then a rename. */
function writeText(io, path, text) {
  const temp = `${path}.${randomBytes(8).toString('hex')}.tmp`;
  io.fs.writeFileSync(temp, text, { mode: 0o600, flag: 'wx' });
  try {
    io.fs.renameSync(temp, path);
  } catch (e) {
    try {
      io.fs.unlinkSync(temp);
    } catch {
      // never made, or gone
    }
    throw e;
  }
}

// ---------------------------------------------------------------- references and the config file

// Each password manager's reference rule, the same as signet's own; linear-app imports nothing from
// signet, and a test holds the two to the same cases. Proton: no control or format character, line or paragraph
// separator, or `/`, never a leading dash, three parts. 1Password: letters, digits, spaces, dots, underscores and dashes,
// never a leading dash, three parts or four with a section.
const PROTON_PART_RE = /^(?!-)[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}/]+$/u;
/** The vault and item names guide prints a setup line for: none a shell expands or ends a double-quoted string on. */
const SHELL_SAFE_RE = /^[\p{L}\p{M}\p{N} ._\-(),:'+@#]+$/u;
const SHELL_SAFE_WORDS = "letters, digits, spaces and . _ - ( ) , : ' + @ #";
const OP_PART_RE = /^(?!-)[A-Za-z0-9._ -]+$/;
export const MANAGERS = Object.freeze({
  'proton-pass': Object.freeze({ id: 'proton-pass', label: 'Proton Pass', scheme: 'pass://', parts: Object.freeze([3]), part: PROTON_PART_RE, program: 'pass-cli' }),
  '1password': Object.freeze({ id: '1password', label: '1Password', scheme: 'op://', parts: Object.freeze([3, 4]), part: OP_PART_RE, program: 'op' }),
});
/** @typedef {typeof MANAGERS['proton-pass'] | typeof MANAGERS['1password']} Manager */

/**
 * The manager whose scheme an entry's references take, or null: the words of a mint's refusal follow
 * it, so a mode that runs no signet status reads no setting.
 * @param {{ client_id_ref: string, client_secret_ref: string } | undefined} e @returns {Manager | null}
 */
function managerOfRefs(e) {
  return Object.values(MANAGERS).find(m => e !== undefined && isRef(e.client_id_ref, m) && isRef(e.client_secret_ref, m)) ?? null;
}

/**
 * A reference of signet's form for the manager, and nothing else.
 * @param {unknown} v @param {Manager} [m]
 */
export function isRef(v, m = MANAGERS['proton-pass']) {
  if (typeof v !== 'string' || !v.startsWith(m.scheme)) return false;
  const parts = v.slice(m.scheme.length).split('/');
  return m.parts.includes(parts.length) && parts.every(s => typeof s === 'string' && m.part.test(s) && s.trim() !== '');
}
const NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * linear-app.json's entries, each with both references in one manager's scheme, either manager: a
 * provider's manager is signet's, and no mode but setup and guide asks signet for it. A file that is missing reads as
 * none; one that is not the shape refuses.
 * @param {any} io
 */
function readConfig(io) {
  let text;
  try {
    text = io.fs.readFileSync(configFile(io), 'utf8');
  } catch (e) {
    if (e?.code === 'ENOENT') return {};
    return refuse('config/missing');
  }
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return refuse('config/missing');
  }
  if (!isObject(v)) refuse('config/missing');
  const out = {};
  for (const p of PROVIDERS) {
    const e = v[p];
    if (e === undefined) continue;
    if (isObject(e) && typeof e.name === 'string' && NAME_RE.test(e.name) && Object.values(MANAGERS).some(m => isRef(e.client_id_ref, m) && isRef(e.client_secret_ref, m))) out[p] = { name: e.name, client_id_ref: e.client_id_ref, client_secret_ref: e.client_secret_ref };
  }
  return out;
}

function entryFor(io, p) {
  const e = readConfig(io)[p];
  return e ?? refuse('config/missing');
}

function writeConfig(io, cfg) {
  io.fs.mkdirSync(join(io.home, '.pact'), { recursive: true });
  writeText(io, configFile(io), `${JSON.stringify(cfg, null, 2)}\n`);
}

// ---------------------------------------------------------------- the stored token

const TOKEN_RE = /^[\x21-\x7e]{8,4096}$/;

/** The provider's stored token record, or null when there is none or it is not the shape; the token is withheld from every line. */
function readRecord(io, p) {
  const bytes = io.credStore.read(tokenTarget(p));
  if (!bytes) return null;
  let v;
  try {
    v = JSON.parse(bytes.toString('utf8'));
  } catch {
    return null;
  }
  if (!isObject(v) || typeof v.token !== 'string' || !TOKEN_RE.test(v.token)) return null;
  guard(io, v.token);
  const expires = Date.parse(v.expires_at);
  if (!Number.isFinite(expires) || !Array.isArray(v.scopes) || !v.scopes.every(s => typeof s === 'string')) return null;
  return { token: v.token, expires, scopes: v.scopes };
}

// ---------------------------------------------------------------- requests

const noTls = io => {
  if (envGet(io.env, 'NODE_TLS_REJECT_UNAUTHORIZED') === '0') refuse('tls');
};

/**
 * One form POST to a fixed Linear URL: no redirect followed, a 15-second limit. Resolves { status, text }, or refuses `net`.
 * @param {any} io @param {string} url @param {Record<string, string>} form
 */
async function postForm(io, url, form) {
  if (url !== TOKEN_URL && url !== REVOKE_URL) refuse('refused');
  noTls(io);
  let res;
  let text;
  try {
    res = await io.fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_MS),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        'User-Agent': 'the-pact-linear-app',
      },
      body: new URLSearchParams(form).toString(),
    });
    text = await res.text();
  } catch {
    return refuse('net');
  }
  return { status: res.status, text: text.length > 1024 * 1024 ? '' : text };
}

/**
 * Revoke a token at Linear, the token in the form body only: Linear's docs forbid combining it with the legacy
 * Authorization header. 'revoked' for a 2xx, or a 401 (the token no longer authenticates); anything else, a 400
 * included, is 'failed', so the caller says to rotate the client secret. Never throws.
 */
async function revoke(io, token) {
  guard(io, token);
  try {
    const r = await postForm(io, REVOKE_URL, { token, token_type_hint: 'access_token' });
    return (r.status >= 200 && r.status < 300) || r.status === 401 ? 'revoked' : 'failed';
  } catch {
    return 'failed';
  }
}

/** The granted scopes, split on commas and spaces, sorted and de-duplicated. */
const scopeSet = v => [...new Set((Array.isArray(v) ? v.join(' ') : String(v ?? '')).split(/[\s,]+/).filter(Boolean))].sort();
const sameSet = (a, b) => a.length === b.length && a.every((s, i) => s === b[i]);

// ---------------------------------------------------------------- the lock

/**
 * Whether a lock file is held by a live minter: there, under 120 s old and not dated in the future, holding the
 * process id of a running process. One being written (empty, under 2 s old) is held; anything else is stale.
 */
function heldFile(io, path) {
  let st;
  try {
    st = io.fs.lstatSync(path);
  } catch {
    return false;
  }
  const age = io.now() - st.mtimeMs;
  if (age > STALE_MS || age < -2000) return false;
  let text;
  try {
    text = io.fs.readFileSync(path, 'utf8');
  } catch {
    return false;
  }
  if (text === '') return age < 2000;
  if (!/^[1-9][0-9]{0,9}$/.test(text)) return false;
  return Boolean(io.alive(Number(text)));
}

/** Whether the provider's lock is held by a live minter; a stale lock counts as free. */
const lockHeld = (io, p) => heldFile(io, lockPath(io, p));

/** Wait up to `ms` for the lock to be free; true when it is. */
async function waitFree(io, p, ms) {
  const until = io.now() + ms;
  while (lockHeld(io, p)) {
    if (io.now() >= until) return false;
    await io.sleep(250);
  }
  return true;
}

/** Take the provider's lock, waiting up to `ms`; a stale one is renamed away and the take tried once more. */
async function takeLock(io, p, ms) {
  io.fs.mkdirSync(lockDir(io), { recursive: true, mode: 0o700 });
  const path = lockPath(io, p);
  const until = io.now() + ms;
  for (;;) {
    for (let tries = 0; tries < 2; tries += 1) {
      try {
        io.fs.writeFileSync(path, String(io.pid), { flag: 'wx', mode: 0o600 });
        return;
      } catch (e) {
        if (e?.code !== 'EEXIST') return refuse('lock/held');
      }
      if (lockHeld(io, p)) break;
      // Stale: renamed to a name of its own first, so of two minters that both saw it stale only one removes it.
      const gone = `${path}.${randomBytes(8).toString('hex')}.stale`;
      try {
        io.fs.renameSync(path, gone);
      } catch {
        continue; // another minter moved it first
      }
      // What was moved may be another minter's fresh lock, taken after this one looked: it goes back, unless a newer one is there.
      const fresh = heldFile(io, gone);
      if (fresh) {
        try {
          io.fs.linkSync(gone, path);
        } catch {
          // a newer lock holds the name
        }
      }
      try {
        io.fs.unlinkSync(gone);
      } catch {
        // gone already
      }
      if (fresh) break;
    }
    if (io.now() >= until) return refuse('lock/held');
    await io.sleep(250);
  }
}

function dropLock(io, p) {
  const path = lockPath(io, p);
  try {
    if (io.fs.readFileSync(path, 'utf8') === String(io.pid)) io.fs.unlinkSync(path);
  } catch {
    // gone already
  }
}

// ---------------------------------------------------------------- the child: runs inside signet's run

/** One status line for the parent, on standard output: fixed words, never a value. */
const childSay = (io, words) => say(io, `${CHILD} ${words}`);

/** --child-mint: the request, the checks, the store write and the old token's revoke. */
async function childMint(io, p) {
  const id = envGet(io.env, ID_VAR);
  const secret = envGet(io.env, SECRET_VAR);
  const renewOnly = envGet(io.env, RENEW_VAR) === '1';
  // Both values leave this process's environment before any other spawn, so the store's helper programs never inherit them.
  for (const k of Object.keys(io.env ?? {})) if ([ID_VAR, SECRET_VAR, RENEW_VAR].includes(k.toUpperCase())) delete io.env[k];
  if (io.env !== process.env) for (const k of [ID_VAR, SECRET_VAR, RENEW_VAR]) delete process.env[k];
  if (typeof id !== 'string' || id === '' || typeof secret !== 'string' || secret === '') {
    childSay(io, 'refused child/env');
    return 1;
  }
  guard(io, id, secret);
  try {
    noTls(io);
    await takeLock(io, p, LOCK_WAIT_MS);
  } catch (e) {
    childSay(io, `refused ${e instanceof Refusal ? e.id : 'mint/failed'}`);
    return 1;
  }
  try {
    // The token to replace is read only now, with the lock held.
    let old = null;
    try {
      old = readRecord(io, p);
    } catch {
      old = null;
    }
    // A background renewal that queued behind another mint finds a fresh token: it mints nothing, so the token
    // another connector was just served is not revoked.
    if (renewOnly && old && old.expires - io.now() > RENEW_MS) {
      childSay(io, `ok ${new Date(old.expires).toISOString()} old=kept`);
      return 0;
    }
    const r = await postForm(io, TOKEN_URL, { grant_type: 'client_credentials', scope: SCOPES.join(','), client_id: id, client_secret: secret });
    let v = null;
    try {
      v = JSON.parse(r.text);
    } catch {
      v = null;
    }
    if (r.status !== 200) {
      const code = isObject(v) && typeof v.error === 'string' && /^[a-z_]{1,40}$/.test(v.error) ? v.error : 'unexpected';
      childSay(io, `refused grant/refused ${r.status} ${code}`);
      return 1;
    }
    const token = isObject(v) && typeof v.access_token === 'string' && TOKEN_RE.test(v.access_token) ? v.access_token : null;
    if (token) guard(io, token);
    const life = isObject(v) ? v.expires_in : undefined;
    let failed = null;
    if (!token) failed = 'grant/shape';
    else if (!sameSet(scopeSet(v.scope), [...SCOPES].sort())) failed = 'grant/scopes';
    else if (typeof life !== 'number' || !Number.isFinite(life) || life < MIN_LIFE_S) failed = 'grant/lifetime';
    if (failed) {
      const gone = token ? await revoke(io, token) : 'none';
      childSay(io, `refused ${failed} revoke=${gone}`);
      return 1;
    }
    const expiresAt = new Date(io.now() + life * 1000).toISOString();
    try {
      io.credStore.write(tokenTarget(p), Buffer.from(JSON.stringify({ token, expires_at: expiresAt, scopes: [...SCOPES].sort() })));
    } catch {
      const gone = await revoke(io, token);
      childSay(io, `refused store revoke=${gone}`);
      return 1;
    }
    const oldState = old && old.token !== token ? await revoke(io, old.token) : 'none';
    childSay(io, `ok ${expiresAt} old=${oldState}`);
    return 0;
  } catch (e) {
    childSay(io, `refused ${e instanceof Refusal ? e.id : 'mint/failed'}`);
    return 1;
  } finally {
    dropLock(io, p);
  }
}

// ---------------------------------------------------------------- the parent: the mint through signet

/**
 * The environment for signet's run: the renew-only flag is set by a background mint alone. One inherited from the
 * caller's shell is dropped, so a mint the owner runs (a rotation after a leak) always mints.
 */
function childEnv(io, wait) {
  const env = cleanEnv(io.env);
  for (const k of Object.keys(env)) if (k.toUpperCase() === RENEW_VAR) delete env[k];
  if (!wait) env[RENEW_VAR] = '1';
  return env;
}

const CHILD_OK_RE = /^linear-app-child: ok (\d{4}-\d{2}-\d{2})T[0-9:.]+Z old=(revoked|failed|none|kept)$/;
const CHILD_NO_RE = /^linear-app-child: refused ([a-z]+(?:\/[a-z-]+)?)(?: (\d{3}) ([a-z_]{1,40}))?(?: revoke=(revoked|failed|none))?$/;

/** The signet command line that runs the child, with references only. */
export function signetArgs(io, p, entry) {
  return [
    signetScript(io), 'run', '--provider', p,
    '--reason', `linear-app: mint the ${p} Linear token`,
    '--secret', `${ID_VAR}=${entry.client_id_ref}`, '--secret', `${SECRET_VAR}=${entry.client_secret_ref}`,
    '--', io.execPath, io.script, '--child-mint', '--provider', p,
  ];
}

/** A fresh, empty folder for a spawn, so nothing planted in the caller's folder runs; removed afterwards. */
async function inEmptyFolder(io, fn) {
  const cwd = io.fs.mkdtempSync(join(io.tmp, 'pact-linear-app-'));
  try {
    return await fn(cwd);
  } finally {
    try {
      io.fs.rmSync(cwd, { recursive: true, force: true });
    } catch {
      // an empty folder left behind
    }
  }
}

/**
 * Mint the provider's token: signet runs the child with the client in its environment; this process reads only the
 * child's status line and the exit status. `wait` false quits quietly when another mint holds the lock.
 */
async function mint(io, p, { wait, limit = MINT_LIMIT_MS }) {
  noTls(io);
  const entry = entryFor(io, p);
  // A refusal's words follow the manager the references name; this mode asks signet nothing first.
  io.manager = managerOfRefs(entry);
  if (!(await waitFree(io, p, wait ? Math.min(LOCK_WAIT_MS, limit) : 0))) {
    if (!wait) return false;
    refuse('lock/held');
  }
  const r = await inEmptyFolder(io, cwd => io.run(io.execPath, signetArgs(io, p, entry), { cwd, env: childEnv(io, wait), stdio: ['ignore', 'pipe', 'pipe'], timeout: limit }));
  const lines = String(r?.stdout ?? '').split(/\r?\n/);
  const ok = lines.map(l => CHILD_OK_RE.exec(l)).find(Boolean);
  if (r?.status === 0 && ok) {
    say(io, ok[2] === 'kept' ? `linear-app: ${p} token kept, good until ${ok[1]}` : `linear-app: ${p} token minted, good until ${ok[1]}`);
    if (ok[2] === 'revoked') say(io, 'linear-app: old token revoked');
    if (ok[2] === 'failed') {
      say(io, 'linear-app: old token revoke failed', 'err');
      say(io, `NEXT: run linear-app.mjs mint --provider ${p} again, or rotate the client secret in Linear`, 'err');
    }
    return true;
  }
  const no = lines.map(l => CHILD_NO_RE.exec(l)).find(Boolean);
  if (no && Object.hasOwn(REASONS, no[1])) {
    if (no[1] === 'grant/refused' && no[2]) say(io, `linear-app: Linear refused the grant: HTTP ${no[2]}, ${no[3] ?? 'unexpected'}`, 'err');
    if (no[4] === 'failed') say(io, 'linear-app: the new token could not be revoked: rotate the client secret in Linear', 'err');
    refuse(no[1]);
  }
  if (r?.status === 125) {
    const line = String(r?.stderr ?? '').split(/\r?\n/).find(l => /^signet: [\x20-\x7e]{1,300}$/.test(l));
    if (line) say(io, `linear-app: signet said: ${line}`, 'err');
    refuse('signet/refused');
  }
  return refuse('mint/failed');
}

// ---------------------------------------------------------------- the harness entries

const HARNESS = Object.freeze({ claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' });
/** Claude Code's own file, read only: its user-scope servers are its top-level mcpServers. */
const claudeJson = io => join(envGet(io.env, 'CLAUDE_CONFIG_DIR') || io.home, '.claude.json');
/** Antigravity's server file, the same path under the home folder on every platform. */
export const agConfig = io => join(io.home, '.gemini', 'antigravity', 'mcp_config.json');
const AG_BACKUP = '.bak-linear-app';

const isFile = (io, path) => {
  try {
    return io.fs.statSync(path).isFile();
  } catch {
    return false;
  }
};

/** Each harness's npm package, whose `.cmd` shim findProgram reads on Windows (PACT-231). */
/** @type {Record<string, string>} */
const NPM_PACKAGES = { claude: '@anthropic-ai/claude-code', codex: '@openai/codex' };

/**
 * On Windows, npm's `<name>.cmd` in `dir`, resolved to what it would start without running it (PACT-231), as cleaner's
 * npmShim reads one: the entry `bin.<name>` of `dir/node_modules/<pkg>`, a file inside the package's real folder. A
 * .js, .cjs or .mjs entry runs as `<node> <entry>`, run by this Node, a .exe as itself; anything else is null. A change
 * to one is made in both.
 * @param {any} io
 * @param {string} dir
 * @param {string} name
 * @returns {{ file: string, args: string[] } | null}
 */
function npmShim(io, dir, name) {
  const pkg = NPM_PACKAGES[name];
  try {
    if (!pkg || !isFile(io, join(dir, `${name}.cmd`))) return null;
    const root = join(dir, 'node_modules', ...pkg.split('/'));
    const meta = JSON.parse(io.fs.readFileSync(join(root, 'package.json'), 'utf8'));
    const bin = meta?.name === pkg && meta.bin !== null && typeof meta.bin === 'object' ? meta.bin[name] : undefined;
    if (typeof bin !== 'string' || bin === '' || isAbsolute(bin)) return null;
    const real = io.fs.realpathSync(root);
    const entry = io.fs.realpathSync(resolve(root, bin));
    const rel = relative(real, entry);
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel) || !isFile(io, entry)) return null;
    const ext = extname(entry).toLowerCase();
    if (ext === '.exe') return { file: entry, args: [] };
    if (ext === '.js' || ext === '.cjs' || ext === '.mjs') return { file: io.execPath, args: [entry] };
  } catch {
    // no package here, or one that doesn't read
  }
  return null;
}

/**
 * A harness program on PATH, as cleaner's findClaude finds claude: absolute PATH entries only, never the working
 * folder; `<name>.exe` on Windows, on any entry, first. Then, on Windows, the first npm `.cmd` that resolves (npmShim);
 * a .cmd or .bat that resolves to no package entry is refused. The file to run, and the arguments that go first.
 */
function findProgram(io, name) {
  const win = io.platform === 'win32';
  const dirs = String(envGet(io.env, 'PATH') ?? '').split(win ? ';' : delimiter).filter(dir => dir && isAbsolute(dir));
  for (const dir of dirs) {
    const file = join(dir, win ? `${name}.exe` : name);
    if (isFile(io, file)) return { file, args: [] };
  }
  if (!win) return refuse('program/missing');
  for (const dir of dirs) {
    const found = npmShim(io, dir, name);
    if (found) return found;
  }
  return refuse(dirs.some(dir => isFile(io, join(dir, `${name}.cmd`)) || isFile(io, join(dir, `${name}.bat`))) ? 'program/cmd' : 'program/missing');
}

/** The running Node, which every entry names, is never inside the working folder. */
function nodeOutsideCwd(io) {
  const rel = relative(io.cwd, io.execPath);
  if (rel && !rel.startsWith('..') && !isAbsolute(rel)) refuse('node/cwd');
}

const quoteArg = a => `"${a}"`;
/** Claude Code's entry for the provider: the header helper, with Node and the tool by their absolute paths. */
const claudeEntry = io => ({ type: 'http', url: MCP_URL, headersHelper: `${quoteArg(io.execPath)} ${quoteArg(io.script)} header --provider claude` });
const bridgeArgs = (io, p) => [io.script, 'bridge', '--provider', p];

/**
 * Whether a program is a Node by an absolute path a shell leaves as it is: any Node, so an upgrade keeps the entry
 * the pact's, but never a relative name or a path a shell would expand.
 */
const isNodePath = command =>
  typeof command === 'string' && isAbsolute(command) && /^node(\.exe)?$/i.test(basename(command.replace(/\\/g, '/'))) && !/[$`%!"\r\n]/.test(command);

/** Whether a command and its arguments run this tool's mode, as installed, for this provider, with a Node. */
function runsTool(io, p, command, args, mode) {
  if (!Array.isArray(args) || !args.every(a => typeof a === 'string')) return false;
  const at = args.indexOf('--provider');
  return isNodePath(command) && args[0] === io.script && args[1] === mode && at > 0 && args[at + 1] === p;
}

/** An old entry's shape for --replace: its key names and its command's base name, never a value. */
function shapeOf(entry, command) {
  const keys = isObject(entry) ? Object.keys(entry).filter(k => /^[A-Za-z0-9_-]{1,40}$/.test(k)).sort() : [];
  const base = typeof command === 'string' ? basename(command.replace(/\\/g, '/')) : '';
  return `keys ${keys.join(',') || 'none'}, command ${/^[A-Za-z0-9._-]{1,64}$/.test(base) ? base : 'none'}`;
}

/** Run a harness command with its output captured and never printed. */
const runHarness = (io, program, args) =>
  inEmptyFolder(io, cwd => io.run(program.file, [...program.args, ...args], { cwd, env: cleanEnv(io.env), stdio: ['ignore', 'pipe', 'pipe'], timeout: HARNESS_MS }));

/** Read a JSON file that may be missing: undefined when missing, a refusal `id` when it doesn't parse. */
function readJsonFile(io, path, id) {
  let text;
  try {
    text = io.fs.readFileSync(path, 'utf8');
  } catch (e) {
    if (e?.code === 'ENOENT') return undefined;
    return refuse(id);
  }
  try {
    return JSON.parse(text);
  } catch {
    return refuse(id);
  }
}

/**
 * Antigravity's mcp_config.json, changed in one key only: read and parsed, refused when it doesn't parse; a
 * temporary file beside it with the original's mode, renamed over it; the original copied once, never overwritten.
 */
function editAgConfig(io, change) {
  const path = agConfig(io);
  const v = readJsonFile(io, path, 'entry/file') ?? {};
  if (!isObject(v) || (v.mcpServers !== undefined && !isObject(v.mcpServers))) refuse('entry/file');
  let mode = 0o600;
  let existed = false;
  try {
    mode = io.fs.statSync(path).mode & 0o777;
    existed = true;
  } catch {
    // a new file
  }
  const servers = { ...(v.mcpServers ?? {}) };
  change(servers);
  const next = { ...v, mcpServers: servers };
  let copied = false;
  try {
    io.fs.mkdirSync(join(io.home, '.gemini', 'antigravity'), { recursive: true });
    if (existed) {
      try {
        io.fs.copyFileSync(path, `${path}${AG_BACKUP}`, io.fs.constants.COPYFILE_EXCL);
        io.fs.chmodSync(`${path}${AG_BACKUP}`, mode);
        copied = true;
      } catch (e) {
        if (e?.code !== 'EEXIST') throw e;
      }
    }
    const temp = `${path}.${randomBytes(8).toString('hex')}.tmp`;
    io.fs.writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, { mode, flag: 'wx' });
    try {
      io.fs.chmodSync(temp, mode);
      io.fs.renameSync(temp, path);
    } catch (e) {
      try {
        io.fs.unlinkSync(temp);
      } catch {
        // never made, or gone
      }
      throw e;
    }
  } catch {
    refuse('entry/write');
  }
  return copied;
}

/**
 * The provider's harness: read the entry of a name ({ kind: 'none' | 'ours' | 'other', shape }), write the pact's
 * entry, and remove it. Programs are found when first needed.
 */
function harnessFor(io, p) {
  if (p === 'claude') {
    let program = null;
    const claude = () => (program ??= findProgram(io, 'claude'));
    return {
      read: name => {
        const v = readJsonFile(io, claudeJson(io), 'entry/read');
        const servers = isObject(v) && isObject(v.mcpServers) ? v.mcpServers : {};
        if (!Object.hasOwn(servers, name)) return { kind: 'none' };
        const e = servers[name];
        // The pact's by the tool's path and the provider, whichever Node runs it: a Node upgrade changes that path.
        const tail = ` ${quoteArg(io.script)} header --provider claude`;
        const helper = isObject(e) && typeof e.headersHelper === 'string' ? e.headersHelper : '';
        const ours = isObject(e) && e.type === 'http' && e.url === MCP_URL && helper.endsWith(tail) && /^"[^"]+"$/.test(helper.slice(0, -tail.length)) && isNodePath(helper.slice(1, -tail.length - 1));
        return { kind: ours ? 'ours' : 'other', shape: shapeOf(e, isObject(e) ? e.command : undefined) };
      },
      ready: () => {
        claude();
      },
      write: async (name, replace) => {
        if (replace && (await runHarness(io, claude(), ['mcp', 'remove', '--scope', 'user', name]))?.status !== 0) refuse('entry/write');
        if ((await runHarness(io, claude(), ['mcp', 'add-json', '--scope', 'user', name, JSON.stringify(claudeEntry(io))]))?.status !== 0) refuse('entry/write');
        return false;
      },
      remove: async name => {
        if ((await runHarness(io, claude(), ['mcp', 'remove', '--scope', 'user', name]))?.status !== 0) refuse('entry/write');
      },
    };
  }
  if (p === 'codex') {
    let program = null;
    const codex = () => (program ??= findProgram(io, 'codex'));
    return {
      read: async name => {
        const r = await runHarness(io, codex(), ['mcp', 'get', name, '--json']);
        if (r?.status !== 0) {
          if (/No MCP server named/.test(String(r?.stderr ?? ''))) return { kind: 'none' };
          return refuse('entry/read');
        }
        let v;
        try {
          v = JSON.parse(String(r.stdout));
        } catch {
          return refuse('entry/read');
        }
        const tr = isObject(v) && isObject(v.transport) ? v.transport : {};
        const ours = tr.type === 'stdio' && runsTool(io, p, tr.command, tr.args, 'bridge') && tr.args.length === 4;
        return { kind: ours ? 'ours' : 'other', shape: shapeOf(tr, tr.command) };
      },
      write: async (name, replace) => {
        if (replace && (await runHarness(io, codex(), ['mcp', 'remove', name]))?.status !== 0) refuse('entry/write');
        if ((await runHarness(io, codex(), ['mcp', 'add', name, '--', io.execPath, ...bridgeArgs(io, p)]))?.status !== 0) refuse('entry/write');
        return false;
      },
      ready: () => {
        codex();
      },
      remove: async name => {
        if ((await runHarness(io, codex(), ['mcp', 'remove', name]))?.status !== 0) refuse('entry/write');
      },
    };
  }
  return {
    read: name => {
      const v = readJsonFile(io, agConfig(io), 'entry/file');
      if (v !== undefined && (!isObject(v) || (v.mcpServers !== undefined && !isObject(v.mcpServers)))) refuse('entry/file');
      const servers = v?.mcpServers ?? {};
      if (!Object.hasOwn(servers, name)) return { kind: 'none' };
      const e = servers[name];
      const ours = isObject(e) && runsTool(io, p, e.command, e.args, 'bridge') && e.args.length === 4;
      return { kind: ours ? 'ours' : 'other', shape: shapeOf(e, isObject(e) ? e.command : undefined) };
    },
    ready: () => {},
    write: async name => editAgConfig(io, servers => {
      servers[name] = { command: io.execPath, args: bridgeArgs(io, p) };
    }),
    remove: async name => editAgConfig(io, servers => {
      delete servers[name];
    }),
  };
}

// ---------------------------------------------------------------- bridge

const SESSION_RE = /^[\x21-\x7e]{1,256}$/;

/** A reply body's JSON-RPC values: an SSE stream's data blocks, or one JSON value; an array gives its elements. Throws when one doesn't parse. */
export function replyValues(type, text) {
  const out = [];
  const push = v => (Array.isArray(v) ? out.push(...v) : out.push(v));
  const sse = /^text\/event-stream/i.test(type) || /^(event:|data:|id:|:)/.test(text);
  if (!sse) {
    push(JSON.parse(text));
    return out;
  }
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter(l => l.startsWith('data:'))
      .map(l => l.slice(5).replace(/^ /, ''))
      .join('\n');
    if (data === '' || data === '[DONE]') continue;
    push(JSON.parse(data));
  }
  return out;
}

/**
 * bridge: relay JSON-RPC between standard input and output and Linear's MCP server, one value per line each way. The
 * token is read from the store in this process and sent in the Authorization header only; nothing the bridge adds to
 * standard output carries it. Its own lines, a mint's included, go to standard error.
 */
async function bridge(io, p) {
  noTls(io);
  entryFor(io, p);
  // A mint's lines go to standard error: standard output is the JSON-RPC channel.
  const side = { ...io, out: s => io.err(s) };
  let token = null;
  let expires = 0;
  const load = () => {
    try {
      const rec = readRecord(io, p);
      if (rec && rec.expires > io.now()) {
        token = rec.token;
        expires = rec.expires;
        return;
      }
    } catch {
      // the store is not answering: the request goes without, and a 401 mints
    }
    token = null;
  };
  const mintHere = async opts => {
    try {
      await mint(side, p, opts);
    } catch (e) {
      const id = e instanceof Refusal && Object.hasOwn(REASONS, e.id) ? e.id : 'mint/failed';
      say(io, `linear-app: bridge: ${REASONS[id]}`, 'err');
    }
    load();
  };
  load();
  let session = null;
  let protocol = null;
  let renewal = null;

  const write = v => {
    const text = JSON.stringify(v);
    // A reply that would carry the token is not relayed; a request still gets its answer, as an error.
    if ([...io.secrets].some(x => text.includes(x))) {
      const id = isObject(v) && Object.hasOwn(v, 'id') && [...io.secrets].some(x => JSON.stringify(v.id ?? null).includes(x)) ? null : v?.id;
      if (isObject(v) && Object.hasOwn(v, 'id')) io.out(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message: 'Linear MCP reply withheld: it held a token' } })}\n`);
      return;
    }
    io.out(`${text}\n`);
  };
  const post = async (line, method = 'POST') => {
    noTls(io);
    /** @type {Record<string, string>} */
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'User-Agent': 'the-pact-linear-app' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (session) headers['Mcp-Session-Id'] = session;
    if (protocol) headers['MCP-Protocol-Version'] = protocol;
    const res = await io.fetch(MCP_URL, { method, redirect: 'error', signal: AbortSignal.timeout(method === 'DELETE' ? DELETE_MS : BRIDGE_MS), headers, ...(line === undefined ? {} : { body: line }) });
    const sid = res.headers?.get?.('mcp-session-id');
    if (typeof sid === 'string' && SESSION_RE.test(sid)) session = sid;
    const text = method === 'DELETE' ? '' : await res.text();
    return { status: res.status, type: res.headers?.get?.('content-type') ?? '', text };
  };

  const handle = async line => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    const hasId = isObject(msg) && Object.hasOwn(msg, 'id');
    const method = isObject(msg) && typeof msg.method === 'string' ? msg.method : '';
    const fail = text => (hasId ? write({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: text } }) : say(io, `linear-app: bridge: ${text}`, 'err'));
    let r;
    try {
      r = await post(line);
      if (r.status === 401) {
        load();
        r = await post(line);
        if (r.status === 401) {
          await mintHere({ wait: true, limit: BRIDGE_MINT_MS });
          r = await post(line);
        }
      } else if ([500, 502, 503].includes(r.status) && READ_ONLY.includes(method)) {
        await io.sleep(250);
        r = await post(line);
      }
    } catch {
      fail('Linear MCP could not be reached');
      return;
    }
    if (r.status === 202 || r.status === 204) return;
    if (r.status < 200 || r.status > 299) {
      fail(`Linear MCP HTTP ${r.status}`);
      return;
    }
    let values;
    try {
      values = replyValues(r.type, r.text);
    } catch {
      fail('Linear MCP reply did not parse');
      return;
    }
    for (const v of values) {
      write(v);
      if (method === 'initialize' && isObject(v) && hasId && v.id === msg.id && isObject(v.result) && typeof v.result.protocolVersion === 'string' && SESSION_RE.test(v.result.protocolVersion)) protocol = v.result.protocolVersion;
    }
    // Renewal: after the first initialize reply, in this process, in the background; the next request uses the new token.
    if (method === 'initialize' && !renewal && token && expires - io.now() <= RENEW_MS) renewal = mintHere({ wait: false });
  };

  let busy = false;
  let stopping = false;
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    if (session) {
      try {
        await post(undefined, 'DELETE');
      } catch {
        // the session ends at Linear on its own
      }
    }
  };
  io.onStop?.(() => {
    stopping = true;
    if (!busy) close().then(() => io.exit?.(0));
  });
  for await (const raw of io.lines()) {
    if (stopping) break;
    const line = String(raw).trim();
    if (line === '') continue;
    busy = true;
    await handle(line);
    busy = false;
    if (stopping) break;
  }
  if (!stopping && renewal) await renewal;
  await close();
  if (stopping) io.exit?.(0);
}

// ---------------------------------------------------------------- the modes

const needPlatform = io => {
  if (!['win32', 'darwin', 'linux'].includes(io.platform)) refuse('platform');
};

/** Whether signet is on the configuration's tools list. */
function signetOn(io) {
  try {
    const v = JSON.parse(io.fs.readFileSync(pactConfig(io), 'utf8'));
    return isObject(v) && Array.isArray(v.tools) && v.tools.includes('signet');
  } catch {
    return false;
  }
}

/**
 * The provider's manager when signet says it is ready for the provider, else null: status exits 0,
 * holds a token, names a manager on its `manager:` line, and that manager's program line isn't missing.
 * @param {any} io @param {string} p @returns {Promise<Manager | null>}
 */
async function signetManager(io, p) {
  const st = await inEmptyFolder(io, cwd => io.run(io.execPath, [signetScript(io), 'status', '--provider', p], { cwd, env: cleanEnv(io.env), stdio: ['ignore', 'pipe', 'pipe'], timeout: 60 * 1000 }));
  const lines = String(st?.stdout ?? '').split(/\r?\n/).map(l => l.trim());
  const id = lines.find(l => l.startsWith('manager: '))?.slice('manager: '.length);
  const m = id !== undefined && Object.hasOwn(MANAGERS, id) ? MANAGERS[/** @type {keyof typeof MANAGERS} */ (id)] : null;
  const ready = st?.status === 0 && m !== null && lines.includes('token: present') && lines.some(l => l.startsWith(`${m.program}: `) && l !== `${m.program}: missing`);
  return ready ? m : null;
}

/** setup: references only, signet ready, then the first mint. Run on the owner's word. */
async function setup(io, p, { name, idRef, secretRef, store, replace }) {
  noTls(io);
  if (!NAME_RE.test(name)) refuse('usage');
  // Two references not of one manager's form refuse before any spawn; the provider's own scheme is checked once status names it.
  if (!Object.values(MANAGERS).some(m => isRef(idRef, m) && isRef(secretRef, m))) refuse('ref');
  if (!signetOn(io)) refuse('signet/off');
  const m = await signetManager(io, p);
  if (!m) refuse('signet/not-ready');
  io.manager = m;
  if (!isRef(idRef, m) || !isRef(secretRef, m)) refuse('ref');
  // The harness entry is checked before the mint: one that isn't the pact's is never replaced without --replace.
  nodeOutsideCwd(io);
  const h = harnessFor(io, p);
  const before = await h.read(name);
  if (before.kind === 'other' && !replace) refuse('entry/other');
  h.ready();
  // Which store takes the token, before the first mint (as signet's and gh-app's setup).
  if (store === 'file') {
    if (io.platform !== 'linux') refuse('usage');
    io.credStore = makeStore(io, { namespace: NS, file: true });
    if (!keyFolderInUse(io, NS)) {
      try {
        io.fs.mkdirSync(join(io.home, '.local', 'share'), { recursive: true });
        io.fs.mkdirSync(keyFolder(io.home, NS), { mode: 0o700 });
      } catch {
        refuse('store');
      }
    }
  } else if (io.platform === 'linux') {
    if (keyFolderInUse(io, NS)) refuse('store/file');
    try {
      io.credStore.read(tokenTarget(p));
    } catch {
      refuse('store/none');
    }
  }
  const cfg = readConfig(io);
  cfg[p] = { name, client_id_ref: idRef, client_secret_ref: secretRef };
  try {
    writeConfig(io, cfg);
  } catch {
    refuse('store');
  }
  await mint(io, p, { wait: true });
  // The entry is written only once the mint has passed, and read again first: Codex's add and the Antigravity
  // edit replace a name without asking, so one that appeared during the mint is refused as before.
  const now = await h.read(name);
  if (now.kind === 'other' && before.kind !== 'other') refuse('entry/other');
  if (now.kind === 'other') say(io, `linear-app: replacing the ${HARNESS[p]} entry ${name}: ${now.shape}`);
  const copied = await h.write(name, now.kind !== 'none');
  say(io, `linear-app: ${HARNESS[p]} entry ${name} written`);
  if (copied) say(io, `linear-app: the original ${basename(agConfig(io))} was copied to ${basename(agConfig(io))}${AG_BACKUP} first`);
  say(io, `linear-app: ${p} set up`);
  say(io, `linear-app: next, in each repo whose issues are on Linear, run ${TOOL} link`);
}

/** header: exactly one line, the header, on standard output; renewal starts on its own. */
async function header(io, p) {
  if (p !== 'claude') refuse('header/provider');
  noTls(io);
  const entry = entryFor(io, p);
  // A refusal's words follow the manager the references name; this mode asks signet nothing first.
  io.manager = managerOfRefs(entry);
  if (envGet(io.env, 'CLAUDE_CODE_MCP_SERVER_URL') !== MCP_URL || envGet(io.env, 'CLAUDE_CODE_MCP_SERVER_NAME') !== entry.name) refuse('header/server');
  const startMint = () => {
    try {
      io.startDetached(io.execPath, [io.script, 'mint', '--provider', p, '--background'], { cwd: io.tmp, env: cleanEnv(io.env) });
    } catch {
      // the next connect tries again
    }
  };
  const valid = () => {
    try {
      const rec = readRecord(io, p);
      return rec && rec.expires > io.now() ? rec : null;
    } catch {
      return null;
    }
  };
  let rec = valid();
  if (rec) {
    if (rec.expires - io.now() <= RENEW_MS) startMint();
  } else {
    startMint();
    const until = io.now() + HEADER_BUDGET_MS;
    while (!rec && io.now() < until) {
      await io.sleep(250);
      rec = valid();
    }
    if (!rec) refuse('header/none');
  }
  // The one line that carries a token: the header Claude Code sends to Linear.
  io.out(`${JSON.stringify({ Authorization: `Bearer ${rec.token}` })}\n`);
}

/** status: each provider's setup and token, never a value. */
/** The provider's harness entry, in words, never a value. */
async function entryLine(io, p, name) {
  try {
    const e = await harnessFor(io, p).read(name);
    return e.kind === 'ours' ? `linear-app's (${name})` : e.kind === 'other' ? `${name} is there and is not linear-app's` : 'absent';
  } catch (e) {
    const id = e instanceof Refusal ? e.id : '';
    return id === 'program/missing' || id === 'program/cmd' ? `unknown (${REASONS[id]})` : 'unknown (it could not be read)';
  }
}

async function status(io, only) {
  let cfg;
  try {
    cfg = readConfig(io);
  } catch {
    cfg = {};
    say(io, 'linear-app.json: not the expected shape');
  }
  for (const p of only ? [only] : PROVIDERS) {
    say(io, cfg[p] ? `${p}: set up as ${cfg[p].name}` : `${p}: not set up`);
    let line;
    try {
      const rec = readRecord(io, p);
      const day = rec ? new Date(rec.expires).toISOString().slice(0, 10) : '';
      if (!rec) line = 'absent';
      else if (rec.expires <= io.now()) line = `expired ${day}`;
      else line = `present, expires ${day}, scopes ${[...rec.scopes].sort().join(',')}`;
    } catch {
      line = 'unknown (the store is not answering)';
    }
    say(io, `${p} token: ${line}`);
    if (cfg[p]) say(io, `${p} entry: ${await entryLine(io, p, cfg[p].name)}`);
  }
  say(io, `store: ${io.credStore.kind ?? 'none'}`);
}

// ---------------------------------------------------------------- guide (PACT-233)

const APPS_URL = 'https://linear.app/settings/api/applications/new';
// The field names the guide prescribes: the labels Linear's app page shows. Any name works if setup names it.
const FIELDS = Object.freeze(['Client ID', 'Client Secret']);
const SERVER = 'linear';

/** signet list for the provider: vault names, or one vault's item titles with their ids; a refusal names its way out. */
async function signetList(io, p, vault) {
  const args = [signetScript(io), 'list', '--provider', p, '--reason', `linear-app guide: find the ${p} Linear client item`];
  if (vault !== undefined) args.push('--vault', vault);
  const r = await inEmptyFolder(io, cwd => io.run(io.execPath, args, { cwd, env: cleanEnv(io.env), stdio: ['ignore', 'pipe', 'pipe'], timeout: 2 * 60 * 1000 }));
  if (r?.status !== 0) refuse('guide/list');
  return String(r?.stdout ?? '').split(/\r?\n/).filter(l => l.trim() !== '');
}

/**
 * guide: for each provider, what is done and the next step. It reads signet's status and list, never a value, and
 * runs no setup, mint or forget: the setup command it prints is the user's, or a session's on the owner's word.
 */
async function guide(io, only, { vault, item }) {
  let cfg;
  try {
    cfg = readConfig(io);
  } catch {
    cfg = {};
  }
  for (const p of only ? [only] : PROVIDERS) {
    if (cfg[p]) {
      await status(io, p);
      say(io, `${p}: done. To undo: ${TOOL} forget --provider ${p}, or remove the app in Linear's settings.`);
      continue;
    }
    say(io, `${p}: not set up. The steps:`);
    if (!signetOn(io)) {
      say(io, `  1. signet: add \`signet\` to the tools list in ~/.pact/config.json, with linear-app, apply the install, then set signet up for ${p} (docs/signet.md), and run this guide again.`);
      continue;
    }
    const m = await signetManager(io, p);
    if (!m) {
      say(io, `  1. signet: not ready for ${p}. Run ${SIGNET} setup --provider ${p} (docs/signet.md), then this guide again.`);
      continue;
    }
    io.manager = m;
    const title = item ?? `linear-app-${p}`;
    say(io, '  1. signet: ready.');
    say(io, `  2. In Linear, open ${APPS_URL} and make an OAuth app named "${HARNESS[p]}": its name is the author of what ${HARNESS[p]} sessions write. Linear asks for a callback URL: give http://localhost, which client credentials never use. Turn on client credentials. The mint asks for the scopes ${SCOPES.join(',')}, never admin.`);
    say(io, `  3. In ${io.manager.label}, in a vault ${p}'s signet identity reaches, make an item titled "${title}" holding the app's client id and secret in two fields named "${FIELDS[0]}" and "${FIELDS[1]}", the secret as a hidden field. Any field names work, as long as the setup command names them.`);
    let where = vault;
    if (where === undefined) {
      const vaults = await signetList(io, p);
      if (vaults.length === 0) {
        say(io, `  4. ${p}'s signet identity reaches no vault: share a vault with it in ${io.manager.label}, save the item there (step 3), then run this guide again.`);
        continue;
      }
      if (vaults.length !== 1) {
        say(io, `  4. ${p}'s signet identity reaches ${vaults.length} vaults: run this guide again with --vault <name>, one of:`);
        for (const v of vaults) say(io, `    ${v}`);
        continue;
      }
      where = vaults[0];
    }
    const items = await signetList(io, p, where);
    const found = items.find(l => l === title || l.startsWith(`${title}  `));
    if (!found) {
      say(io, `  4. There is no item "${title}" in the vault ${where} yet: make it (step 3), or name yours with --item <title>, then run this guide again.`);
      continue;
    }
    // 1Password's references take a part only of letters, digits, spaces, dots, underscores and dashes; an item whose
    // title has others is named by the ID list printed.
    const named = io.manager.id === '1password' && !io.manager.part.test(title) ? found.slice(title.length).trim() : title;
    const [idRef, secretRef] = FIELDS.map(f => `${io.manager.scheme}${where}/${named}/${f}`);
    // The setup line puts each reference in double quotes, where shells expand or end the string on more characters
    // than one list keeps up with ($, backticks, backslashes, bash's !, PowerShell's curly quotes): it is printed only
    // for names of letters, digits, spaces and a few marks no shell reads inside double quotes.
    if (isRef(idRef, io.manager) && isRef(secretRef, io.manager) && ![where, named].every(n => SHELL_SAFE_RE.test(n))) {
      say(io, `  4. "${title}" in ${where} can't go in the setup command it prints: rename the vault or item with only ${SHELL_SAFE_WORDS}, then run this guide again.`);
      continue;
    }
    if (!isRef(idRef, io.manager) || !isRef(secretRef, io.manager)) {
      const rule = io.manager.id === '1password' ? 'only letters, digits, spaces, dots, underscores and dashes' : 'no control or format characters, no /, and no leading dash';
      say(io, `  4. "${title}" in ${where} can't be named in a reference: rename the vault or item with ${rule}, then run this guide again.`);
      continue;
    }
    say(io, `  4. Found "${title}" in ${where}. Run setup from a new empty folder (it refuses one that holds its Node):`);
    say(io, `    ${TOOL} setup --provider ${p} --name ${SERVER} --client-id "${idRef}" --client-secret "${secretRef}"`);
    say(io, `    It mints the first token and writes ${HARNESS[p]}'s server entry "${SERVER}". If an entry of that name is there and isn't linear-app's, it leaves it: give another --name, or add --replace.`);
    say(io, `  5. Then run ${TOOL} status --provider ${p}, and reconnect ${HARNESS[p]}'s Linear connector. To undo: ${TOOL} forget --provider ${p}, or remove the app in Linear's settings.`);
  }
}

/** forget (store only): revoke the stored token, delete it and the provider's entry. */
async function forget(io, p) {
  noTls(io);
  const failed = [];
  let name = null;
  try {
    name = readConfig(io)[p]?.name ?? null;
  } catch {
    // forget goes on with the token
  }
  let rec = null;
  try {
    rec = readRecord(io, p);
  } catch {
    failed.push('token read');
  }
  const gone = rec ? await revoke(io, rec.token) : 'none';
  say(io, `linear-app: revoke: ${gone}`);
  if (gone === 'failed') say(io, `NEXT: rotate the client secret in Linear, so the old token stops working, and save the new one in ${io.manager?.label ?? 'your password manager'}.`, 'err');
  try {
    io.credStore.delete(tokenTarget(p));
    if (io.credStore.kind === 'file') tidyKeyFolder(io, NS);
  } catch {
    failed.push('token');
  }
  // Only the pact's own entry is removed.
  if (name) {
    try {
      const h = harnessFor(io, p);
      const e = await h.read(name);
      if (e.kind === 'ours') {
        await h.remove(name);
        say(io, `linear-app: ${HARNESS[p]} entry ${name} removed`);
      } else if (e.kind === 'other') say(io, `linear-app: the ${HARNESS[p]} entry ${name} is not linear-app's, so it stays`);
    } catch {
      failed.push(`${HARNESS[p]} entry`);
    }
  }
  try {
    const cfg = readConfig(io);
    if (cfg[p]) {
      delete cfg[p];
      writeConfig(io, cfg);
    }
  } catch {
    failed.push('linear-app.json');
  }
  for (const step of failed) say(io, `forget: ${step} failed`, 'err');
  if (failed.length) refuse('forget');
  say(io, `linear-app: ${p} forgotten; the Linear client stays in ${io.manager?.label ?? 'your password manager'}`);
}

// ---------------------------------------------------------------- link: a repo and its Linear project (PACT-274)

/** The owner's pairs, which a repo's tracker rule reads: { workspace: <id>, repos: { "<owner>/<repo>": <project id> } }. */
const pairFile = io => join(io.home, '.pact', 'linear.json');
const ID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// origin as a URL or in git's scp form; the path is all that is kept, never a sign-in part. A one-letter host is a Windows drive.
const ORIGIN_RES = Object.freeze([/^(?:https?|ssh|git):\/\/[^/]+\/(.+)$/i, /^(?:[^/:@\s]+@)?[^/:@\s]{2,}:(?!\/\/)(.+)$/]);
const REPO_RE = /^[a-z0-9._-]+(?:\/[a-z0-9._-]+)+$/;
const PAGES = 50;
const PROJECTS_QUERY = 'query($after: String) { organization { id name } projects(first: 100, after: $after) { nodes { id name } pageInfo { hasNextPage endCursor } } }';
/** A name from Linear as one plain line. */
const plain = v => String(v).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').trim();

/** The working folder's repo as `<owner>/<repo>` in lower case, from origin; null with none. */
async function repoHere(io) {
  let git;
  try {
    git = findProgram(io, 'git');
  } catch {
    return null;
  }
  const r = await io.run(git.file, [...git.args, 'config', '--get', 'remote.origin.url'], { cwd: io.cwd, env: cleanEnv(io.env), stdio: ['ignore', 'pipe', 'pipe'], timeout: HARNESS_MS });
  if (r?.status !== 0) return null;
  const url = String(r.stdout ?? '').trim();
  const path = ORIGIN_RES.map(re => re.exec(url)?.[1]).find(Boolean)?.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '').toLowerCase();
  return path && REPO_RE.test(path) ? path : null;
}

/** linear.json, or null when there is none; one that is not the shape refuses. */
function readPairs(io) {
  let v;
  try {
    v = JSON.parse(io.fs.readFileSync(pairFile(io), 'utf8'));
  } catch (e) {
    return e?.code === 'ENOENT' ? null : refuse('link/file');
  }
  const id = x => typeof x === 'string' && ID_RE.test(x);
  if (!isObject(v) || !id(v.workspace) || !isObject(v.repos) || !Object.values(v.repos).every(id)) refuse('link/file');
  return v;
}

/** The repo's project ids in linear.json, whatever the letter case of its name there: one, or more in a file edited by hand. */
const idsOf = (pairs, repo) => Object.entries(pairs?.repos ?? {}).filter(([k]) => k.toLowerCase() === repo).map(([, id]) => id);

/** The token's workspace and every project in it, read from Linear's API. */
async function workspaceOf(io, token) {
  noTls(io);
  const projects = [];
  /** @type {string | null} */
  let after = null;
  for (let page = 0; page < PAGES; page += 1) {
    let data;
    try {
      const res = await io.fetch(API_URL, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_MS),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'the-pact-linear-app', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ query: PROJECTS_QUERY, variables: { after } }),
      });
      data = res.status === 200 ? JSON.parse(await res.text())?.data : null;
    } catch (e) {
      return refuse(e instanceof SyntaxError ? 'link/linear' : 'link/net');
    }
    const org = data?.organization;
    const nodes = data?.projects?.nodes;
    if (!ID_RE.test(org?.id) || typeof org.name !== 'string' || !Array.isArray(nodes) || !nodes.every(n => ID_RE.test(n?.id) && typeof n.name === 'string')) return refuse('link/linear');
    projects.push(...nodes);
    const next = data.projects.pageInfo;
    if (next?.hasNextPage !== true) return { id: org.id, name: org.name, projects };
    after = next.endCursor;
  }
  return refuse('link/linear');
}

/** link: pair the working folder's repo with its Linear project. Run on the owner's word: the pair says whose text counts. */
async function link(io, only, { project, replace }) {
  const repo = (await repoHere(io)) ?? refuse('link/repo');
  const pairs = readPairs(io);
  let from = null;
  try {
    from = (only ? [only] : PROVIDERS).map(p => ({ p, rec: readRecord(io, p) })).find(x => x.rec && x.rec.expires > io.now()) ?? null;
  } catch {
    refuse('store');
  }
  if (!from?.rec) return refuse('link/token');
  say(io, `linear-app: asking Linear with ${from.p}'s token`);
  const ws = await workspaceOf(io, from.rec.token);
  const want = (project ?? repo.slice(repo.lastIndexOf('/') + 1)).trim().toLowerCase();
  const found = ws.projects.filter(x => x.id.toLowerCase() === want || x.name.trim().toLowerCase() === want);
  if (found.length !== 1) {
    say(io, `The projects in the workspace ${plain(ws.name)}:`);
    for (const x of ws.projects) say(io, `  ${x.id}  ${plain(x.name)}`);
    return refuse('link/project');
  }
  const [to] = found;
  const moved = pairs !== null && pairs.workspace.toLowerCase() !== ws.id.toLowerCase();
  const old = idsOf(pairs, repo);
  // Another workspace's pairs name projects this one doesn't hold, so they go with it.
  const others = Object.entries(pairs?.repos ?? {}).filter(([k]) => k.toLowerCase() !== repo);
  const lost = moved ? others.map(([k]) => plain(k)) : [];
  if ((moved || old.some(id => id.toLowerCase() !== to.id.toLowerCase())) && !replace) {
    say(io, `linear-app: the file now holds the workspace ${pairs?.workspace}, and for ${repo} ${old.length ? `the project ${old.join(' and ')}` : 'no project'}`);
    say(io, `linear-app: link would write the workspace ${ws.id} (${plain(ws.name)}), and for ${repo} the project ${to.id} (${plain(to.name)})`);
    if (lost.length) say(io, `linear-app: it would drop the old workspace's pairs of other repos: ${lost.join(', ')}`);
    return refuse('link/other');
  }
  try {
    io.fs.mkdirSync(join(io.home, '.pact'), { recursive: true });
    writeText(io, pairFile(io), `${JSON.stringify({ ...pairs, workspace: ws.id, repos: { ...Object.fromEntries(moved ? [] : others), [repo]: to.id } }, null, 2)}\n`);
  } catch {
    return refuse('link/write');
  }
  if (lost.length) say(io, `linear-app: dropped the old workspace's pairs of other repos: ${lost.join(', ')}; run link in each again`);
  say(io, `linear-app: ${repo} is linked to the Linear project ${plain(to.name)}, in the workspace ${plain(ws.name)}`);
}

/** The working folder's repo and whether it is linked; nothing outside a repo. */
async function linkLine(io) {
  const repo = await repoHere(io);
  if (!repo) return;
  let id;
  try {
    id = idsOf(readPairs(io), repo)[0];
  } catch {
    say(io, 'linear.json: not the expected shape');
    return;
  }
  say(io, id ? `this repo (${repo}): linked to the Linear project ${id}` : `this repo (${repo}): not linked to a Linear project. If its issues are on Linear, run ${TOOL} link`);
}

export const HELP = `linear-app: each provider writes to Linear as its own Linear app

  node linear-app.mjs guide  [--provider <p>] [--vault <name>] [--item <title>]   (start here: what is done, and the next step)
  node linear-app.mjs status [--provider <p>]
  node linear-app.mjs help
  node linear-app.mjs setup  --provider <p> --name <server name> --client-id <ref> --client-secret <ref> [--replace] [--store file]
  node linear-app.mjs link   [--provider <p>] [--project <name or id>] [--replace]   (in a repo: link it to its Linear project)
  node linear-app.mjs mint   --provider <p>
  node linear-app.mjs forget --provider <p>
  node linear-app.mjs header --provider claude   (Claude Code runs it, as the Linear connector's header helper)
  node linear-app.mjs bridge --provider <p>      (Codex and Antigravity run it, as the Linear connector)

setup also writes the provider's server entry in its harness, under --name: Claude Code's
through claude mcp, Codex's through codex mcp, Antigravity's in its mcp_config.json. It
never replaces an entry that isn't linear-app's without --replace, and forget removes
only linear-app's own.

link asks Linear for the workspace and its projects, and writes the repo's pair to
~/.pact/linear.json: this repo's origin and its project, the one named like the repo
unless --project names another. A repo whose tracker rule reads that file follows its
Linear rules only with a pair. It replaces a different pair only with --replace.

<p> is claude, codex or antigravity. A <ref> is in the scheme of the password manager
signet set the provider up with: pass://<vault>/<item>/<field> for Proton Pass, or
op://<vault>/<item>/[<section>/]<field> for 1Password. The client id and secret stay
there, and each mint reads them through signet. guide
prints the Linear app's settings, the item and field names to save, and the setup command
with the references it found through signet list; it runs no setup itself.

Rules for an agent:
- Reach Linear through your harness's Linear connector. Never run header or bridge.
- guide, status and help print no value: run them when it helps.
- Run setup, link, mint or forget only when the owner asks for it in this session, or says yes to your offer.
- On a refusal, say so in one line and ask the owner. Never work around it.`;

// ---------------------------------------------------------------- command line

const FLAGS = Object.freeze({
  guide: ['--provider', '--vault', '--item'],
  setup: ['--provider', '--name', '--client-id', '--client-secret', '--replace', '--store'],
  link: ['--provider', '--project', '--replace'],
  mint: ['--provider', '--background'],
  header: ['--provider'],
  bridge: ['--provider'],
  status: ['--provider'],
  forget: ['--provider'],
  help: [],
  '--child-mint': ['--provider'],
});
// Flags that take no value.
const SWITCHES = Object.freeze(['--background', '--replace']);

/** The arguments as { mode, flags }, or a usage refusal. Each flag once; a value never starts with a dash. */
export function parseArgs(argv) {
  const [mode, ...tail] = argv;
  if (typeof mode !== 'string' || !Object.hasOwn(FLAGS, mode)) return refuse('mode');
  const flags = {};
  for (let i = 0; i < tail.length; i += 1) {
    const a = tail[i];
    if (!FLAGS[mode].includes(a) || Object.hasOwn(flags, a)) return refuse('usage');
    if (SWITCHES.includes(a)) {
      flags[a] = true;
      continue;
    }
    const v = tail[i + 1];
    if (typeof v !== 'string' || v === '' || v.startsWith('-')) return refuse('usage');
    flags[a] = v;
    i += 1;
  }
  if (mode === 'help') return { mode, flags };
  const p = flags['--provider'];
  // A vault or item the guide names goes into a reference, so it takes a reference part's form.
  // A name some manager's reference can hold: Proton Pass's rule, the wider of the two; guide checks the configured one.
  for (const f of ['--vault', '--item']) if (flags[f] !== undefined && !(PROTON_PART_RE.test(flags[f]) && flags[f].trim() !== '')) return refuse('usage');
  if (p === undefined && ['status', 'guide', 'link'].includes(mode)) return { mode, flags };
  if (!PROVIDERS.includes(p)) return refuse('provider');
  if (mode === 'setup' && ['--name', '--client-id', '--client-secret'].some(f => flags[f] === undefined)) return refuse('usage');
  if (flags['--store'] !== undefined && flags['--store'] !== 'file') return refuse('usage');
  return { mode, flags };
}

/** Run one command line; returns the exit status. Every refusal ends as one fixed reason line and its NEXT line. */
export async function main(argv, io = realIo()) {
  io.secrets ??= new Set();
  const mode = argv[0];
  try {
    const { flags } = parseArgs(argv);
    if (mode === 'help') {
      // One text for both managers: no mode reads the setting.
      io.out(`${HELP}\n`);
      return 0;
    }
    const p = flags['--provider'];
    // A cloud sandbox keeps no token: refused before any store call, spawn or file read.
    if ((mode === 'setup' || mode === 'link') && (envGet(io.env, 'CLAUDE_CODE_REMOTE') ?? '') !== '') refuse('cloud');
    needPlatform(io);
    io.credStore ??= makeStore(io, { namespace: NS });
    if (mode === '--child-mint') return await childMint(io, p);
    if (mode === 'setup') await setup(io, p, { name: flags['--name'], idRef: flags['--client-id'], secretRef: flags['--client-secret'], store: flags['--store'], replace: flags['--replace'] === true });
    else if (mode === 'mint') await mint(io, p, { wait: flags['--background'] !== true });
    else if (mode === 'header') await header(io, p);
    else if (mode === 'bridge') await bridge(io, p);
    else if (mode === 'forget') await forget(io, p);
    else if (mode === 'link') await link(io, p, { project: flags['--project'], replace: flags['--replace'] === true });
    else {
      // A guide that stops at a refusal still says whether the repo is linked.
      try {
        await (mode === 'guide' ? guide(io, p, { vault: flags['--vault'], item: flags['--item'] }) : status(io, p));
      } finally {
        await linkLine(io);
      }
    }
    return 0;
  } catch (e) {
    const id = e instanceof Refusal && Object.hasOwn(REASONS, e.id) ? e.id : 'refused';
    try {
      for (const line of refusalLines(id, io.manager ?? null)) say(io, line, 'err');
    } catch {
      // nothing more to say
    }
    return id === 'usage' || id === 'mode' || id === 'provider' ? 2 : 1;
  }
}

/** Whether this file is the entry script. */
function isEntry() {
  if (typeof import.meta.main === 'boolean') return import.meta.main;
  try {
    return typeof process.argv[1] === 'string' && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) process.exitCode = await main(process.argv.slice(2));
