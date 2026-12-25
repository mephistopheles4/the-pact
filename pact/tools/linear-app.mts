#!/usr/bin/env node
// linear-app: one Linear app per AI provider. It mints each
// provider's app-actor token by Linear's client-credentials grant, reading the
// app's client id and secret from the password manager signet set the provider up
// with (Proton Pass or 1Password) through signet's `run`, keeps the
// token in the pact's key store (keystore.mjs, namespace linear-app), and
// serves it to Claude Code's Linear connector as a header helper, and to Codex's
// and Antigravity's as a stdio bridge. setup writes each harness's server entry.
//
//   node linear-app.mjs setup  --provider <p> --name <server name> --client-id <ref> --client-secret <ref> [--replace] [--store file]
//   node linear-app.mjs mint   --provider <p>
//   node linear-app.mjs header --provider claude
//   node linear-app.mjs bridge --provider <p>
//   node linear-app.mjs status [--provider <p>]
//   node linear-app.mjs forget --provider <p>
//   node linear-app.mjs help
//
// <p> is claude, codex or antigravity. The client id and secret stay in the
// password manager: ~/.pact/linear-app.json keeps their references, and the dates
// of a token a mint left working. No mode prints a value or a token, but header, whose one line is the header itself;
// bridge relays Linear's MCP replies, and adds none of its own to them.
// Every refusal prints `linear-app: <words>`, then a NEXT: line, on stderr.
// Exit 2 for a usage fault, 1 for any other refusal.
//
// Node 24.15 or later, ESM. Every side
// effect goes through one `io` object, so a test injects fakes. Importing this
// file does nothing; main runs only when it is the entry script.

import { spawn as spawnAsync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { basename, isAbsolute, join, relative } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Refusal, cleanEnv, envGet, isLocked, keyFolder, keyFolderInUse, leftTemps, lockedAt, makeStore, startDeadline, tidyKeyFolder, unseenNote } from './keystore.mts';
import { depsRequire } from '../deps-load.mts';
import { readArgs } from './args.mts';
import { findProgram as lookUp, startProgram } from './program.mts';

export const PROVIDERS = Object.freeze(['claude', 'codex', 'antigravity']);
const NS = 'linear-app';
/** The three places a request goes. No argument, variable or file changes them. */
export const TOKEN_URL = 'https://api.linear.app/oauth/token';
export const REVOKE_URL = 'https://api.linear.app/oauth/revoke';
export const MCP_URL = 'https://mcp.linear.app/mcp';
/** The scopes every mint asks for, never admin. Linear lets an app be an issue's delegate only with app:assignable. */
export const SCOPES = Object.freeze(['read', 'write', 'issues:create', 'comments:create', 'app:assignable']);
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_LIFE_S = 29 * 24 * 60 * 60;
const RENEW_MS = 3 * DAY_MS;
const REQUEST_MS = 15 * 1000;
const LOCK_WAIT_MS = 30 * 1000;
const STALE_MS = 120 * 1000;
/** The time the key store calls under a lease may take, together: under STALE_MS less the 30 s refresh, with room to spare. */
const LEASE_WORK_MS = 80 * 1000;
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
// PACT-322, D18: setup and status say where Windows keeps the tokens.
const ROAMING_NOTE =
  "NOTE: on Windows the key store keeps its items with Enterprise persistence: a roaming profile, AppData folder redirection or the domain's Credential Roaming copies them off this machine, and a token set up before this pact moves there on its next write. Rotate the tokens if one of those applies.";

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
  'grant/scopes': 'Linear granted other scopes than the ones asked for, so the token was not kept',
  'grant/lifetime': 'Linear granted a token with under 29 days to run, so it was not kept',
  net: 'Linear could not be reached',
  'lock/held': 'another mint for this provider is running',
  'lock/lost': 'this mint lost its lock to another mint, so it kept no token',
  'store/slow': 'the key store took over 60 s on one step, so the step was stopped',
  'store/locked': 'the keyring is locked, so what it holds could not be read or changed',
  'mint/failed': 'the mint did not finish',
  'header/provider': 'header serves Claude Code only: give --provider claude',
  'header/server': "the server URL or name Claude Code passed is not this provider's Linear connector",
  'header/none': 'there is no valid Linear token, and none could be minted in time',
  store: 'the key store failed',
  'store-migrate': 'the key store could not copy an item to its new name; the item under its old name is untouched',
  'store/none': 'no secret store answers here: start a Secret Service (such as gnome-keyring), or run setup with --store file to keep the token in a file only you can read',
  'store/file': 'a key folder is in use at ~/.local/share/the-pact-linear-app: run setup with --store file to keep the token there, or forget every provider to move it',
  forget: 'forget did not finish: the lines above say which step failed',
  'program/missing': "this provider's harness program (claude or codex) is not on PATH",
  'node/cwd': 'the running Node is inside the working folder, so a harness entry would name a program a project placed',
  'entry/other': "a server entry of that name is there and is not linear-app's, so setup left it alone",
  'entry/file': "Antigravity's mcp_config.json is not a JSON object with an mcpServers object, so setup left it alone",
  'entry/read': "the harness's server entry could not be read",
  'entry/write': "the harness's server entry could not be written",
  'guide/list': "signet could not list this provider's vaults or items",
  refused: 'refused: that is not a call linear-app makes; run node linear-app.mjs help',
});

const TOOL = 'node "$HOME/.pact/tools/linear-app.mjs"';
const SIGNET = 'node "$HOME/.pact/tools/signet.mjs"';

/** The next step each refusal names, printed straight after its reason: fixed words, one per id in REASONS. */
export const NEXT = Object.freeze({
  usage: `NEXT: run ${TOOL} help for the modes and their options, fix the command line and run again.`,
  mode: `NEXT: the modes are guide, setup, mint, header, bridge, status, forget and help; run ${TOOL} help.`,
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
  'lock/lost': `NEXT: run ${TOOL} status --provider <p>; mint again only if the token is still old.`,
  'store/slow': 'NEXT: unlock the key store if it asks, in your own terminal, then run the same command again.',
  'store/locked': 'NEXT: unlock the keyring in your desktop session or your own terminal, then run the same command again.',
  'mint/failed': `NEXT: run ${TOOL} mint --provider <p> in your own terminal and read its lines.`,
  'header/provider': 'NEXT: Claude Code runs header --provider claude; Codex and Antigravity reach Linear another way.',
  'header/server': `NEXT: the owner checks the Linear server entry in Claude Code against linear-app.json, or runs ${TOOL} setup --provider claude again.`,
  'header/none': 'NEXT: run linear-app.mjs mint --provider claude in your own terminal',
  store: `NEXT: run ${TOOL} status --provider <p>; if the store still fails, tell the owner, whose own terminal may unlock it. If only this provider's saved token stays unreadable, the owner runs forget, which deletes it even when it says it did not finish, rotates the client secret if forget says to, then runs setup.`,
  'store-migrate': `NEXT: keep using linear-app: the old item is untouched and still read. If this repeats, run ${TOOL} status --provider <p> and tell the owner. If only this provider's saved token stays unreadable, the owner runs forget, which deletes it even when it says it did not finish, rotates the client secret if forget says to, then runs setup.`,
  'store/none': 'NEXT: start a Secret Service (such as gnome-keyring), or run setup with --store file, then run again.',
  'store/file': 'NEXT: run setup with --store file, or forget every provider first, then run setup again.',
  forget: 'NEXT: fix the step the lines above name, then run forget again.',
  'program/missing': 'NEXT: install the harness, or put the folder that holds its program on PATH, then run setup again.',
  'node/cwd': 'NEXT: make a new empty folder, change to it, and run linear-app again: the folder you ran from holds the Node it runs on.',
  'entry/other': `NEXT: run setup again with another --name, or with --replace to replace that entry; ${TOOL} status shows what is there.`,
  'entry/file': 'NEXT: fix ~/.gemini/antigravity/mcp_config.json so it parses, or move it aside, then run setup again.',
  'entry/read': `NEXT: run the harness's own command (claude mcp list, codex mcp list) to check it works, then run ${TOOL} status again.`,
  'entry/write': `NEXT: run the harness's own command (claude mcp list, codex mcp list) to check it works, then run ${TOOL} setup again; the token is minted already.`,
  'guide/list': `NEXT: run ${SIGNET} status --provider <p>; once it is ready, run ${TOOL} guide again.`,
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
 */
export const refusalLines = (id: string, m: { id: string } | null = null): string[] => {
  const key = (Object.hasOwn(REASONS, id) ? id : 'refused') as keyof typeof REASONS;
  const op = m?.id === '1password';
  return [`linear-app: ${(op && OP_REASONS[key]) || REASONS[key]}`, (op && OP_NEXT[key]) || NEXT[key]];
};

const refuse = (id: string): never => {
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
      child = (isAbsolute(file) ? startProgram : spawnAsync)(file, args, { ...opts, shell: false, windowsHide: true });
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

/** The real io. A test passes its own, with only what it fakes. */
export function realIo(overrides = {}): any {
  const io: any = {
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
    fetch: (...a: Parameters<typeof fetch>) => fetch(...a),
    // The key store's helper programs run through spawn, whose result it reads at once: spawnSync, as signet gives it.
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

/**
 * The references, the server name and any `unrevoked` dates per provider: ~/.pact/linear-app.json, written by setup,
 * by forget, and by a mint that left a token working that nothing uses.
 */
export const configFile = io => join(io.home, '.pact', 'linear-app.json');
/** The lock folder, never inside the key store's own folder, whose existence would switch Linux to the file store. */
const lockDir = io => join(io.home, '.pact', 'linear-app');
/** The provider's lease, a folder proper-lockfile makes; a new name, so an old tool's `<p>.lock` never meets it. */
export const lockPath = (io, p) => join(lockDir(io), `${p}.lease`);
export const tokenTarget = p => `the-pact/linear-app/${p}/token`;
const signetScript = io => join(io.home, '.pact', 'tools', 'signet.mjs');
const pactConfig = io => join(io.home, '.pact', 'config.json');

/** Atomic text write, owner-only (write-file-atomic). */
function writeText(io, path, text) {
  depsRequire('write-file-atomic').sync(path, text, { mode: 0o600 });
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
type Manager = typeof MANAGERS['proton-pass'] | typeof MANAGERS['1password'];

/**
 * The manager whose scheme an entry's references take, or null: the words of a mint's refusal follow
 * it, so a mode that runs no signet status reads no setting.
 */
function managerOfRefs(e: { client_id_ref: string, client_secret_ref: string } | undefined): Manager | null {
  return Object.values(MANAGERS).find(m => e !== undefined && isRef(e.client_id_ref, m) && isRef(e.client_secret_ref, m)) ?? null;
}

/** A reference of signet's form for the manager, and nothing else. */
export function isRef(v: unknown, m: Manager = MANAGERS['proton-pass']) {
  if (typeof v !== 'string' || !v.startsWith(m.scheme)) return false;
  const parts = v.slice(m.scheme.length).split('/');
  return m.parts.includes(parts.length) && parts.every(s => typeof s === 'string' && m.part.test(s) && s.trim() !== '');
}
const NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * linear-app.json's entries, each with both references in one manager's scheme, either manager: a
 * provider's manager is signet's, and no mode but setup and guide asks signet for it. A file that is missing reads as
 * none; one that is not the shape refuses. An `unrevoked` record is left out once its token has expired;
 * one whose token came with no lifetime stays until forget.
 */
function readConfig(io: any) {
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
    if (isObject(e) && typeof e.name === 'string' && NAME_RE.test(e.name) && Object.values(MANAGERS).some(m => isRef(e.client_id_ref, m) && isRef(e.client_secret_ref, m))) {
      out[p] = { name: e.name, client_id_ref: e.client_id_ref, client_secret_ref: e.client_secret_ref };
      const u = unrevokedOf(io, e);
      if (u) out[p].unrevoked = u;
      if (e.forgetting === true) out[p].forgetting = true;
    }
  }
  return out;
}

function entryFor(io, p) {
  const e = readConfig(io)[p];
  // One a forget has not finished with counts as gone, so a harness entry still there can't mint.
  return e && !e.forgetting ? e : refuse('config/missing');
}

/** What an `unrevoked` record, or the child's line, says for a token Linear gave no readable lifetime. */
const NO_LIFETIME = 'unknown';

/** An entry's `unrevoked` record while its token may still work, else null. */
function unrevokedOf(io, e) {
  const u = e.unrevoked;
  return isObject(u) && timeOf(u.on, DAY_RE) > 0 && (u.until === NO_LIFETIME || timeOf(u.until, ISO_RE) > io.now()) ? { on: u.on, until: u.until, ...(u.fresh === true && { fresh: true }) } : null;
}

/**
 * Record that a mint left a token working that nothing uses: the day, and when that token expires. Never the token. The
 * one record covers every such token: it takes the latest day and the latest expiry, and one with no lifetime outlasts any date.
 * `fresh` says one of them is a new token a mint refused: it was made with the secret in use, so a rotation before that
 * mint does not cancel it, as it does an old token.
 */
function noteUnrevoked(io, p, until, fresh) {
  if (until !== NO_LIFETIME && !(timeOf(until, ISO_RE) > io.now())) return;
  try {
    // The file as it stands, not readConfig's: another provider's entry that readConfig leaves out stays in it.
    const cfg = JSON.parse(io.fs.readFileSync(configFile(io), 'utf8'));
    if (!isObject(cfg?.[p])) return;
    const old = unrevokedOf(io, cfg[p]);
    const was = old?.until;
    const longest = [until, was].includes(NO_LIFETIME) ? NO_LIFETIME : was && Date.parse(was) > Date.parse(until) ? was : until;
    cfg[p].unrevoked = { on: new Date(io.now()).toISOString().slice(0, 10), until: longest, ...((fresh || old?.fresh) && { fresh: true }) };
    writeConfig(io, cfg);
  } catch {
    say(io, 'linear-app: the token left working could not be recorded in linear-app.json', 'err');
  }
}

/**
 * The way out for a token that still works and nothing uses: another mint would not cancel it, a rotated client secret does. A
 * secret rotated just before the mint has done so already, and Linear may still answer that revoke with a 400. After a
 * forget there is nothing to mint for.
 */
const rotateNext = (p, entry, fresh = false, forgotten = false) =>
  `NEXT: unless you ${fresh ? 'have since that day' : 'already have for this token'}, rotate the client secret in Linear, ${forgotten ? 'and ' : ''}save the new one in ${managerOfRefs(entry)?.label ?? 'your password manager'}${forgotten ? '' : `, then run linear-app.mjs mint --provider ${p}`}`;

/** Say that an earlier mint left a token working that nothing uses, while it may still work. `forgotten` is forget's last word on it, and `rotate` false when it has already said to rotate the secret. */
function sayUnrevoked(io, p, entry, stream, { forgotten = false, rotate = true } = {}) {
  if (!entry.unrevoked) return;
  const { on, until, fresh } = entry.unrevoked;
  const works = until === NO_LIFETIME ? 'Linear gave it no usable lifetime, so when it stops working is not known' : `it can work until ${until.slice(0, 10)}`;
  say(io, `linear-app: ${p}: a token no longer in use was not revoked on ${on}; ${works}, unless the client secret was rotated ${fresh ? 'after that' : 'just before that or since'}`, stream);
  if (until === NO_LIFETIME && !forgotten) say(io, `linear-app: once the secret is rotated, linear-app.mjs forget --provider ${p} and a new setup clear this warning`, stream);
  if (rotate) say(io, rotateNext(p, entry, fresh, forgotten), stream);
}

function writeConfig(io, cfg) {
  io.fs.mkdirSync(join(io.home, '.pact'), { recursive: true });
  writeText(io, configFile(io), `${JSON.stringify(cfg, null, 2)}\n`);
}

// ---------------------------------------------------------------- the stored token

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/;
/** A date string of the given shape, in milliseconds, else NaN. */
const timeOf = (v, shape) => (typeof v === 'string' && shape.test(v) ? Date.parse(v) : NaN);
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
 */
async function postForm(io: any, url: string, form: Record<string, string>) {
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
 * The lease's options (proper-lockfile, PACT-293). A lease not refreshed for STALE_MS is abandoned; it is refreshed
 * every 30 s, and no step under it blocks for more than the key store's STEP_MS (60 s), so a live minter's lease is
 * never older than about 90 s and never taken.
 */
const lockFsCopies: WeakMap<object, object> = new WeakMap();
/** io.fs as proper-lockfile takes it: an object it can note its mtime precision on, so a module namespace is copied once. */
const lockFs = io => {
  if (Object.isExtensible(io.fs)) return io.fs;
  if (!lockFsCopies.has(io.fs)) lockFsCopies.set(io.fs, { ...io.fs });
  return lockFsCopies.get(io.fs);
};
const leaseOptions = (io, p, extra = {}) => ({ realpath: false, lockfilePath: lockPath(io, p), stale: STALE_MS, update: 30 * 1000, fs: lockFs(io), ...extra });
/** The key proper-lockfile files the lease under: one per provider, never read. */
const leaseKey = (io, p) => join(lockDir(io), p);

/** Whether the provider's lease is held by a live minter; an abandoned one counts as free. */
async function lockHeld(io, p) {
  try {
    return await depsRequire('proper-lockfile').check(leaseKey(io, p), leaseOptions(io, p));
  } catch {
    return false;
  }
}

/** Wait up to `ms` for the lease to be free; true when it is. */
async function waitFree(io, p, ms) {
  const until = io.now() + ms;
  while (await lockHeld(io, p)) {
    if (io.now() >= until) return false;
    await io.sleep(250);
  }
  return true;
}

/**
 * Take the provider's lease, trying every 250 ms for up to `ms`. `lost` turns true when proper-lockfile finds the
 * lease taken or refreshed by another; `release` never throws.
 */
async function takeLock(io, p, ms): Promise<{ lost: () => boolean, release: () => Promise<void> }> {
  io.fs.mkdirSync(lockDir(io), { recursive: true, mode: 0o700 });
  let lost = false;
  let release;
  try {
    release = await depsRequire('proper-lockfile').lock(leaseKey(io, p), leaseOptions(io, p, {
      retries: { retries: Math.ceil(ms / 250), factor: 1, minTimeout: 250, maxTimeout: 250 },
      onCompromised: () => {
        lost = true;
      },
    }));
  } catch {
    return refuse('lock/held');
  }
  return {
    lost: () => lost,
    release: async () => {
      try {
        await release();
      } catch {
        // lost, or gone already
      }
    },
  };
}

// ---------------------------------------------------------------- the child: runs inside signet's run

/** One status line for the parent, on standard output: fixed words, never a value. */
const childSay = (io, words) => say(io, `${CHILD} ${words}`);

/** When a token with `life` seconds to run expires, or null when that is no lifetime, or no date this tool's lines hold. */
function expiryOf(io, life) {
  if (typeof life !== 'number' || !(life > 0)) return null;
  const at = new Date(io.now() + life * 1000);
  return Number.isFinite(at.getTime()) && at.getUTCFullYear() <= 9999 ? at.toISOString() : null;
}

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
  let lease;
  try {
    noTls(io);
    lease = await takeLock(io, p, LOCK_WAIT_MS);
  } catch (e) {
    childSay(io, `refused ${e instanceof Refusal ? e.id : 'mint/failed'}`);
    return 1;
  }
  // Every key store call under the lease ends within LEASE_WORK_MS of the take: those calls block the refresh.
  const done = startDeadline(LEASE_WORK_MS);
  try {
    // The token to replace is read only now, with the lock held. A read that failed is no "no token": the mint stops
    // before it starts, so a token the owner is replacing is never left unrevoked.
    let old = null;
    try {
      old = readRecord(io, p);
    } catch (e) {
      throw e instanceof Refusal ? e : new Refusal('store');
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
    const expiresAt = expiryOf(io, life);
    /** Revoke the new token this mint refuses; the words for the child's line, with its expiry when it still works. */
    const dropNew = async () => {
      const gone = await revoke(io, token);
      return `revoke=${gone}${gone === 'failed' ? ` until=${expiresAt ?? NO_LIFETIME}` : ''}`;
    };
    let failed = null;
    if (!token) failed = 'grant/shape';
    else if (!sameSet(scopeSet(v.scope), [...SCOPES].sort())) failed = 'grant/scopes';
    else if (expiresAt === null || life < MIN_LIFE_S) failed = 'grant/lifetime';
    if (failed) {
      childSay(io, `refused ${failed} ${token ? await dropNew() : 'revoke=none'}`);
      return 1;
    }
    // A lease lost to another minter stores nothing: the token just minted, which nothing will hold, is revoked.
    if (lease.lost()) {
      childSay(io, `refused lock/lost ${await dropNew()}`);
      return 1;
    }
    try {
      io.credStore.write(tokenTarget(p), Buffer.from(JSON.stringify({ token, expires_at: expiresAt, scopes: [...SCOPES].sort() })));
    } catch (e) {
      // A write that ran out of time may have stored the token before its read-back: it is not revoked, since the
      // store may be serving it; the next mint or status settles it.
      if (e instanceof Refusal && e.id === 'store/slow') {
        childSay(io, 'refused store/slow');
        return 1;
      }
      // Revoked first: the read after it may wait on a locked store.
      const revoked = await dropNew();
      // Two names, and one may have been written: unless the store still gives the old token, nothing holds it any more.
      let kept = false;
      try {
        kept = old !== null && readRecord(io, p)?.token === old.token;
      } catch {
        // not known, so it is said
      }
      const lost = old && !kept && old.expires > io.now() ? ` lost=${new Date(old.expires).toISOString()}` : '';
      childSay(io, `refused ${isLocked(e) ? e.id : 'store'} ${revoked}${lost}`);
      return 1;
    }
    // The old token is revoked only while the lease holds; once lost, another minter may be serving it, so it is left to expire.
    const oldState = old && old.token !== token ? (lease.lost() ? 'left' : await revoke(io, old.token)) : 'none';
    const until = old && ['failed', 'left'].includes(oldState) ? ` until=${new Date(old.expires).toISOString()}` : '';
    childSay(io, `ok ${expiresAt} old=${oldState}${until}`);
    return 0;
  } catch (e) {
    childSay(io, `refused ${e instanceof Refusal ? e.id : 'mint/failed'}`);
    return 1;
  } finally {
    done();
    await lease.release();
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

const CHILD_OK_RE = /^linear-app-child: ok (\d{4}-\d{2}-\d{2})T[0-9:.]+Z old=(revoked|failed|none|kept|left)(?: until=(\d{4}-\d{2}-\d{2}T[0-9:.]+Z))?$/;
const CHILD_NO_RE = /^linear-app-child: refused ([a-z-]+(?:\/[a-z-]+)?)(?: (\d{3}) ([a-z_]{1,40}))?(?: revoke=(revoked|failed|none))?(?: until=(\d{4}-\d{2}-\d{2}T[0-9:.]+Z|unknown))?(?: lost=(\d{4}-\d{2}-\d{2}T[0-9:.]+Z))?$/;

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
  if (wait) sayUnrevoked(io, p, entry, 'err');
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
    if (ok[2] === 'left') say(io, 'linear-app: old token left to expire: another mint took the lock');
    if (ok[2] === 'failed') {
      say(io, 'linear-app: old token revoke failed', 'err');
      say(io, rotateNext(p, entry), 'err');
    }
    if (ok[3]) noteUnrevoked(io, p, ok[3], false);
    return true;
  }
  const no = lines.map(l => CHILD_NO_RE.exec(l)).find(Boolean);
  if (no && Object.hasOwn(REASONS, no[1])) {
    if (no[1] === 'grant/refused' && no[2]) say(io, `linear-app: Linear refused the grant: HTTP ${no[2]}, ${no[3] ?? 'unexpected'}`, 'err');
    if (no[4] === 'failed') {
      say(io, 'linear-app: the new token could not be revoked: rotate the client secret in Linear', 'err');
      if (no[5]) noteUnrevoked(io, p, no[5], true);
    }
    if (no[6]) {
      say(io, `linear-app: the previous token was not revoked and may no longer be saved; it can work until ${no[6].slice(0, 10)}`, 'err');
      say(io, rotateNext(p, entry), 'err');
      noteUnrevoked(io, p, no[6], false);
    }
    if (no[1] === 'store' && io.credStore.kind === 'file') for (const path of leftTemps(io, NS, tokenTarget(p))) sayTemp(io, path);
    refuse(no[1]);
  }
  if (r?.status === 125) {
    const line = String(r?.stderr ?? '').split(/\r?\n/).find(l => /^signet: [\x20-\x7e]{1,300}$/.test(l));
    // signet's words for it are the same as here.
    if (line === `signet: ${REASONS['store/locked']}`) refuse('store/locked');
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

/**
 * A harness program from PATH's absolute entries alone (program.mts): `<name>.exe` on Windows on
 * any entry first, then npm's `<name>.cmd`, which startProgram runs through cmd.exe. The file to run, and the
 * arguments that go first.
 */
function findProgram(io, name) {
  const file = lookUp(name, { env: io.env, platform: io.platform, exts: ['.EXE', '.CMD'] });
  return file ? { file, args: [] } : refuse('program/missing');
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
    depsRequire('write-file-atomic').sync(path, `${JSON.stringify(next, null, 2)}\n`, { mode });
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
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'User-Agent': 'the-pact-linear-app' };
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
 * A locked keyring refuses: signet's token is there.
 */
async function signetManager(io: any, p: string): Promise<Manager | null> {
  const st = await inEmptyFolder(io, cwd => io.run(io.execPath, [signetScript(io), 'status', '--provider', p], { cwd, env: cleanEnv(io.env), stdio: ['ignore', 'pipe', 'pipe'], timeout: 60 * 1000 }));
  const lines = String(st?.stdout ?? '').split(/\r?\n/).map(l => l.trim());
  const id = lines.find(l => l.startsWith('manager: '))?.slice('manager: '.length);
  if (id === 'locked') refuse('store/locked');
  const m = id !== undefined && Object.hasOwn(MANAGERS, id) ? MANAGERS[id as keyof typeof MANAGERS] : null;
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
  // Which store takes the token, before the first mint (as signet's setup).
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
    } catch (e) {
      refuse(isLocked(e) ? e.id : 'store/none');
    }
  }
  const cfg = readConfig(io);
  const unrevoked = cfg[p]?.unrevoked;
  cfg[p] = { name, client_id_ref: idRef, client_secret_ref: secretRef, ...(unrevoked && { unrevoked }) };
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
  // PACT-322, D18: the package writes Windows credentials with Enterprise persistence.
  if (io.platform === 'win32' && io.credStore.kind === 'credential-manager') say(io, ROAMING_NOTE);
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
    return id === 'program/missing' ? `unknown (${REASONS[id]})` : 'unknown (it could not be read)';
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
    say(io, cfg[p]?.forgetting ? `${p}: forget did not finish: run ${TOOL} forget --provider ${p} again` : cfg[p] ? `${p}: set up as ${cfg[p].name}` : `${p}: not set up`);
    let line;
    try {
      const rec = readRecord(io, p);
      const day = rec ? new Date(rec.expires).toISOString().slice(0, 10) : '';
      if (!rec) line = 'absent';
      else if (rec.expires <= io.now()) line = `expired ${day}`;
      else line = `present, expires ${day}, scopes ${[...rec.scopes].sort().join(',')}`;
    } catch (e) {
      line = isLocked(e) ? 'unknown (the keyring is locked)' : 'unknown (the store is not answering)';
    }
    say(io, `${p} token: ${line}`);
    if (cfg[p]) {
      say(io, `${p} entry: ${await entryLine(io, p, cfg[p].name)}`);
      sayUnrevoked(io, p, cfg[p], 'out');
    }
  }
  say(io, `store: ${io.credStore.kind ?? 'none'}`);
  if (io.platform === 'win32' && io.credStore.kind === 'credential-manager') say(io, ROAMING_NOTE);
}

// ---------------------------------------------------------------- guide (PACT-233)

const APPS_URL = 'https://linear.app/settings/api/applications/new';
// The field names the guide prescribes: the labels Linear's app page shows. Any name works if setup names it.
const FIELDS = Object.freeze(['Client ID', 'Client Secret']);
const SERVER = 'linear';

/** signet list for the provider: vault names, one vault's item titles with their ids, or one item's field names; a refusal names its way out. */
async function signetList(io, p, vault?, item?) {
  const what = item === undefined ? 'find' : 'read the field names of';
  const args = [signetScript(io), 'list', '--provider', p, '--reason', `linear-app guide: ${what} the ${p} Linear client item`];
  if (vault !== undefined) args.push('--vault', vault);
  if (item !== undefined) args.push('--item', item);
  const r = await inEmptyFolder(io, cwd => io.run(io.execPath, args, { cwd, env: cleanEnv(io.env), stdio: ['ignore', 'pipe', 'pipe'], timeout: 2 * 60 * 1000 }));
  if (r?.status !== 0) refuse('guide/list');
  return String(r?.stdout ?? '').split(/\r?\n/).filter(l => l.trim() !== '');
}

/**
 * An item's field names as signet lists them, or null when it can't read them. Each has the text to show; ref,
 * the part a reference takes; safe, whether the setup command can hold it; and kind, its last part without case, spaces
 * and punctuation. With 1Password a field no reference can name by its label comes as `<IDs>  [<labels>]`.
 */
async function fieldNames(io: any, p: string, where: string, named: string) {
  let lines;
  try {
    lines = await signetList(io, p, where, named);
  } catch (e) {
    if (e instanceof Refusal && e.id === 'guide/list') return null;
    throw e;
  }
  const op = io.manager.id === '1password';
  return lines.map(line => {
    const byId = op && /^([^[\]]*) {2}\[(.*)\]$/.exec(line);
    const [ref, label] = byId ? [byId[1], byId[2]] : [line, line];
    return {
      shown: `"${ref}"${byId ? `  [${label}]` : ''}`,
      ref,
      safe: isRef(`${io.manager.scheme}${where}/${named}/${ref}`, io.manager) && ref.split('/').every(s => SHELL_SAFE_RE.test(s)),
      kind: String(label.split(op ? '/' : '.').at(-1)).toLowerCase().replace(/[\s\p{P}\p{S}]/gu, ''),
    };
  });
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
      if (!cfg[p].forgetting) say(io, `${p}: done. To undo: ${TOOL} forget --provider ${p}, or remove the app in Linear's settings.`);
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
    const fields = await fieldNames(io, p, where, named);
    // One field alone of a kind, with a name the command can hold, fills its reference; else the reference ends in `/`, which setup refuses.
    const refs = fields === null ? [idRef, secretRef] : ['clientid', 'clientsecret'].map(kind => {
      const alike = fields.filter(f => f.kind === kind);
      return `${io.manager.scheme}${where}/${named}/${alike.length === 1 && alike[0].safe ? alike[0].ref : ''}`;
    });
    if (fields === null) say(io, `  4. Found "${title}" in ${where}. signet could not read its field names, so the command names "${FIELDS[0]}" and "${FIELDS[1]}": put in the item's own if they differ.`);
    else {
      say(io, `  4. Found "${title}" in ${where}. ${fields.length ? 'Its field names, as written in the item:' : 'signet lists no field in it.'}`);
      for (const f of fields) say(io, `      - ${f.shown}${f.safe ? '' : `   (can't go in the command: rename the field with only ${SHELL_SAFE_WORDS})`}`);
    }
    say(io, '    Run setup from a new empty folder (it refuses one that holds its Node):');
    say(io, `    ${TOOL} setup --provider ${p} --name ${SERVER} --client-id "${refs[0]}" --client-secret "${refs[1]}"`);
    if (fields?.length === 0) say(io, `    The item has no field to name, so both references end in /, and setup refuses them as they are. Add "${FIELDS[0]}" and "${FIELDS[1]}" to the item in ${io.manager.label}, then run this guide again.`);
    else if (refs.some(r => r.endsWith('/'))) {
      say(io, `    The guide can't tell which field is which, so a reference there ends in /, and setup refuses it as it is. After that /, add the field's name from the list, without its quotes, but never one marked "rename the field"${io.manager.id === '1password' ? '; where a line ends in [ ], add only what the quotes hold' : ''}. If the right field is a marked one, rename it, then run this guide again.`);
    }
    say(io, `    It mints the first token and writes ${HARNESS[p]}'s server entry "${SERVER}". If an entry of that name is there and isn't linear-app's, it leaves it: give another --name, or add --replace.`);
    say(io, `  5. Then run ${TOOL} status --provider ${p}, and reconnect ${HARNESS[p]}'s Linear connector. To undo: ${TOOL} forget --provider ${p}, or remove the app in Linear's settings.`);
  }
}

/** Name a temporary key file that stays: by its path, never its content. */
const sayTemp = (io, path) => say(io, `linear-app: a temporary key file is left, and it can hold a token: delete ${path}`, 'err');

/**
 * forget (store only): revoke the stored token, delete it and the provider's entry. After a failed step the provider
 * stays in linear-app.json, marked, for a retry: it holds the harness entry's name. While any provider is there the key
 * folder stays too, since a retry finds the file store by it. With the file store in use, the Secret Service is cleared
 * too, where a setup before `--store file` put the token; one that doesn't answer is said, and is no failed step.
 */
async function forget(io, p) {
  noTls(io);
  const failed = [];
  let setUp = true;
  let name = null;
  try {
    name = readConfig(io)[p]?.name ?? null;
  } catch {
    // forget goes on with the token
  }
  let rec = null;
  let unread = false;
  let locked = false;
  try {
    rec = readRecord(io, p);
  } catch (e) {
    failed.push('token read');
    // Locked: a token under its old name stays for a retry to revoke, so nothing needs rotating.
    locked = isLocked(e);
    unread = name !== null && !locked;
  }
  const service = io.credStore.kind === 'file' ? makeStore(io, { namespace: NS, service: true }) : null;
  let older = null;
  let answers = service !== null;
  if (service) {
    try {
      older = readRecord({ ...io, credStore: service }, p);
    } catch (e) {
      answers = false;
      // Locked: the token is there, and stays for a retry to revoke. No answer, and an entry with no token in the key
      // folder: its token is likely the one that can't be reached.
      if (isLocked(e)) failed.push('token in the Secret Service');
      else if (!rec && name) unread = true;
      if (!isLocked(e)) say(io, unseenNote(e));
    }
  }
  let gone = rec ? await revoke(io, rec.token) : 'none';
  if (older && older.token !== rec?.token) {
    const olderGone = await revoke(io, older.token);
    if (gone !== 'failed') gone = olderGone;
  }
  say(io, `linear-app: revoke: ${gone}`);
  // A token that could not be read may still work, deleted or not.
  const rotate = gone === 'failed' || unread;
  if (rotate) say(io, `NEXT: rotate the client secret in Linear, so the old token stops working, and save the new one in ${io.manager?.label ?? 'your password manager'}.`, 'err');
  try {
    if (!locked) io.credStore.delete(tokenTarget(p));
  } catch {
    failed.push('token');
  }
  if (service && answers) {
    try {
      service.delete(tokenTarget(p));
    } catch {
      failed.push('token in the Secret Service');
    }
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
    } catch (e) {
      if (e instanceof Refusal && e.id === 'program/missing') say(io, `linear-app: ${REASONS[e.id]}`, 'err');
      failed.push(`${HARNESS[p]} entry`);
    }
  }
  try {
    const cfg = readConfig(io);
    if (cfg[p]) {
      if (failed.length) cfg[p].forgetting = true;
      else {
        // The warning goes with the entry, so it is said before.
        sayUnrevoked(io, p, cfg[p], 'err', { forgotten: true, rotate: !rotate });
        delete cfg[p];
      }
      writeConfig(io, cfg);
    }
    setUp = Object.keys(cfg).length > 0;
  } catch {
    failed.push('linear-app.json');
  }
  try {
    if (!failed.length && !setUp && io.credStore.kind === 'file') {
      for (const path of tidyKeyFolder(io, NS)) {
        sayTemp(io, path);
        failed.push('temporary key file');
      }
    }
  } catch {
    failed.push('token');
  }
  for (const step of failed) say(io, `forget: ${step} failed`, 'err');
  if (failed.length) refuse(lockedAt(service ?? io.credStore, tokenTarget(p)) ? 'store/locked' : 'forget');
  say(io, `linear-app: ${p} forgotten; the Linear client stays in ${io.manager?.label ?? 'your password manager'}`);
}

export const HELP = `linear-app: each provider writes to Linear as its own Linear app

  node linear-app.mjs guide  [--provider <p>] [--vault <name>] [--item <title>]   (start here: what is done, and the next step)
  node linear-app.mjs status [--provider <p>]
  node linear-app.mjs help
  node linear-app.mjs setup  --provider <p> --name <server name> --client-id <ref> --client-secret <ref> [--replace] [--store file]
  node linear-app.mjs mint   --provider <p>
  node linear-app.mjs forget --provider <p>
  node linear-app.mjs header --provider claude   (Claude Code runs it, as the Linear connector's header helper)
  node linear-app.mjs bridge --provider <p>      (Codex and Antigravity run it, as the Linear connector)

setup also writes the provider's server entry in its harness, under --name: Claude Code's
through claude mcp, Codex's through codex mcp, Antigravity's in its mcp_config.json. It
never replaces an entry that isn't linear-app's without --replace, and forget removes
only linear-app's own.

<p> is claude, codex or antigravity. A <ref> is in the scheme of the password manager
signet set the provider up with: pass://<vault>/<item>/<field> for Proton Pass, or
op://<vault>/<item>/[<section>/]<field> for 1Password. The client id and secret stay
there, and each mint reads them through signet. guide
prints the Linear app's settings, the item and field names to save, the field names of the
item it found through signet list, never a value, and the setup command with its
references; it runs no setup itself.

Rules for an agent:
- Reach Linear through your harness's Linear connector. Never run header or bridge.
- guide, status and help print no value: run them when it helps.
- Run setup, mint or forget only when the owner asks for it in this session.
- On a refusal, say so in one line and ask the owner. Never work around it.`;

// ---------------------------------------------------------------- command line

const FLAGS = Object.freeze({
  guide: ['--provider', '--vault', '--item'],
  setup: ['--provider', '--name', '--client-id', '--client-secret', '--replace', '--store'],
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
  for (const t of readArgs(tail, Object.fromEntries(FLAGS[mode].map(f => [f.slice(2), SWITCHES.includes(f) ? 'boolean' : 'string'])))) {
    if (!('name' in t) || Object.hasOwn(flags, `--${t.name}`)) return refuse('usage');
    const a = `--${t.name}`;
    // A value never starts with a dash, so no flag is ever taken for one.
    if (!SWITCHES.includes(a) && (typeof t.value !== 'string' || t.value === '' || t.value.startsWith('-'))) return refuse('usage');
    flags[a] = SWITCHES.includes(a) || t.value;
  }
  if (mode === 'help') return { mode, flags };
  const p = flags['--provider'];
  // A vault or item the guide names goes into a reference, so it takes a reference part's form.
  // A name some manager's reference can hold: Proton Pass's rule, the wider of the two; guide checks the configured one.
  for (const f of ['--vault', '--item']) if (flags[f] !== undefined && !(PROTON_PART_RE.test(flags[f]) && flags[f].trim() !== '')) return refuse('usage');
  if (p === undefined && (mode === 'status' || mode === 'guide')) return { mode, flags };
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
    if (mode === 'setup' && (envGet(io.env, 'CLAUDE_CODE_REMOTE') ?? '') !== '') refuse('cloud');
    needPlatform(io);
    io.credStore ??= makeStore(io, { namespace: NS });
    if (mode === '--child-mint') return await childMint(io, p);
    if (mode === 'setup') await setup(io, p, { name: flags['--name'], idRef: flags['--client-id'], secretRef: flags['--client-secret'], store: flags['--store'], replace: flags['--replace'] === true });
    else if (mode === 'mint') await mint(io, p, { wait: flags['--background'] !== true });
    else if (mode === 'header') await header(io, p);
    else if (mode === 'bridge') await bridge(io, p);
    else if (mode === 'forget') await forget(io, p);
    else if (mode === 'guide') await guide(io, p, { vault: flags['--vault'], item: flags['--item'] });
    else await status(io, p);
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
