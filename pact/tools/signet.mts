#!/usr/bin/env node
// signet: runs the password manager's CLI, Proton Pass's pass-cli or
// 1Password's op, as one provider's agent identity, so a session uses a secret
// by reference and never sees its value. Each provider's access token is kept in the pact's key store
// (keystore.mjs, namespace signet). With Proton Pass it goes into exactly one
// process, the pass-cli login; with 1Password, into each op call that needs it.
//
// The password manager is a backend: one row of BACKENDS, the one
// whose token the provider holds. The configuration's `password-manager` setting
// is setup's default only.
// The rest of signet reaches the manager only through the row's members.
//
//   node signet.mjs setup  --provider <p> [--manager proton-pass|1password] [--store file] [--program <path>]
//   node signet.mjs run    --provider <p> --reason "<text>" --secret NAME=<pass://... or op://...> [--secret ...] -- <command> [args...]
//   node signet.mjs list   --provider <p> --reason "<text>" [--vault <name> [--item <name>]]
//   node signet.mjs status [--provider <p>]
//   node signet.mjs forget --provider <p>
//   node signet.mjs help
//
// <p> is claude, codex, antigravity or a name the owner picks. A closed command
// set: each mode runs a fixed list of manager calls, with options signet
// builds, so no mode prints a value or the token. Every refusal prints one fixed line,
// `signet: <words>`, on stderr. run exits 125 on its own refusal and the
// command's status otherwise; the other modes exit 2 for a usage fault and 1
// for any other refusal.
//
// Node 24.15 or later, ESM. setup reads the token through @inquirer/password,
// one of the pact's npm packages (pact/deps). Every side
// effect goes through one `io` object, so a test injects fakes. Importing this
// file does nothing; main runs only when it is the entry script.

import { createHash } from 'node:crypto';
import { spawn as spawnAsync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { constants as osConstants, tmpdir, userInfo } from 'node:os';
import { isAbsolute, join, parse, resolve } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { DEPS_NEXT, depsRequire } from '../deps-load.mts';
import { readArgs } from './args.mts';
import { absoluteEntries, findProgram as lookUp } from './program.mts';
import { Refusal, deletePassCliKey, envGet, isLocked, keyFolder, keyFolderInUse, leftTemps, lockedAt, makeStore, startDeadline, tidyKeyFolder, timeLeft } from './keystore.mts';

// The harness names. A provider may also take any name the rule below takes.
export const PROVIDERS = Object.freeze(['claude', 'codex', 'antigravity']);
// A provider's name: lower case only, so two names never share a folder on a file system that ignores
// case, and no `.`, `/` or `\`, so a name is one folder and one store target part, never a path.
const PROVIDER_RE = /^[a-z](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
// The managers' program names, and Windows device names, since the name becomes a folder.
const RESERVED = new Set(['pass-cli', 'op', 'con', 'prn', 'aux', 'nul', ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap(n => [`com${n}`, `lpt${n}`])]);
/** Whether a name is a provider's: the rule's, and not reserved. */
export const providerName = (p: unknown) => typeof p === 'string' && PROVIDER_RE.test(p) && !RESERVED.has(p);
const NS = 'signet';
const PASS_NAMES = Object.freeze(['pass-cli', 'pass-cli.exe']);
const OP_NAMES = Object.freeze(['op', 'op.exe']);
// The first op with service accounts.
const OP_MIN = Object.freeze([2, 18, 0]);
const LIMIT_MS = 60 * 1000;
const STALE_MS = 120 * 1000;
/** The time all the work under a lease may take: under STALE_MS less the 30 s refresh, with room to spare. */
const LEASE_WORK_MS = 80 * 1000;
const SIGNALS: readonly NodeJS.Signals[] = Object.freeze(['SIGINT', 'SIGTERM', 'SIGHUP']);
// Words no signet call but readFieldNames's gives pass-cli before a `--`: each could print a value or the token, or change the vault.
export const FORBIDDEN_ARGS = Object.freeze(['view', 'totp', 'inject', 'export', 'agent', 'personal-access-token', 'create', 'update', 'trash', '--pat', '--show-secrets', '--no-masking']);
// The words no call of signet's but readFieldNames's gives op before its first `--`.
export const OP_FORBIDDEN_ARGS = Object.freeze(['read', 'inject', 'get', 'create', 'edit', 'delete', 'share', 'move', 'document', 'service-account', 'connect', 'signin', 'account', 'user', 'group', 'plugin', '--reveal', '--no-masking', '--debug', '--session', '--account', '--config']);

// ---------------------------------------------------------------- reasons

/** The fixed words a refusal can print. A refusal carries an id from here, never a message. */
// PACT-322, D18: setup and status say where Windows keeps the tokens.
const ROAMING_NOTE =
  "NOTE: on Windows the key store keeps its items with Enterprise persistence: a roaming profile, AppData folder redirection or the domain's Credential Roaming copies them off this machine, and a token set up before this pact moves there on its next write. Rotate the tokens if one of those applies.";

export const REASONS = Object.freeze({
  usage: 'usage: run node signet.mjs help',
  mode: 'unknown mode: run node signet.mjs help',
  provider: 'the provider name is not 1 to 32 lower-case letters, digits or dashes starting with a letter, or it is reserved',
  platform: 'signet runs on Windows, macOS and Linux only',
  cloud: 'a cloud session keeps no Proton Pass token',
  'node-debug': 'NODE_DEBUG is set: Node would print the login\'s environment, with the token, to stderr',
  tty: 'setup reads the token from a terminal only: run it in your own terminal',
  deps: "setup's prompt package, @inquirer/password, would not load from the pact's npm packages",
  'token/shape': 'that is not a Proton Pass access token (pst_<token>::<key>)',
  'token/missing': 'this provider has no token: run setup in your own terminal',
  'pass-cli/missing': 'pass-cli was not found, or setup has not run',
  'pass-cli/moved': 'pass-cli is no longer at the path setup saved: an update or a reinstall moved it',
  'pass-cli/name': 'that program is not pass-cli (on Windows, pass-cli.exe)',
  'pass-cli/here': 'the pass-cli found is inside the working folder: run setup from another folder, or give --pass-cli with the full path of the one you installed',
  login: "the agent identity can't log in; its token may have expired: renew it in Proton Pass and run setup again",
  'login/slow': 'the login and its checks ran past their 80 s under the login lock, so they were stopped',
  'store/slow': 'the key store took over 60 s on one step, so the step was stopped',
  'store/locked': 'the keyring is locked, so what it holds could not be read or changed',
  reason: 'a reason is required: one line, 1 to 300 printable characters, with no pass:// in it',
  secret: 'each --secret is NAME=pass://<vault>/<item>/<field>, with a name in capitals and digits not starting PROTON_PASS_, OP_, NODE_, LD_, DYLD_, OPENSSL_, LC_ or XDG_ and not one signet sets or strips, each name once',
  'secret/env': 'a variable in the environment holds pass://; unset it, and pass references with --secret only',
  command: 'the command was not found on PATH, is pass-cli, or holds pass://',
  'command/shell': 'that program needs a shell: name the shell, as in pwsh -NoProfile -Command ... or sh -c ...',
  log: 'the use log could not be written, so nothing ran',
  list: 'pass-cli could not list',
  'list/shape': "pass-cli's list output was not the expected shape, so it is withheld",
  store: 'the key store failed',
  'store-migrate': 'the key store could not copy an item to its new name; the item under its old name is untouched',
  'store/none': 'no secret store answers here: start a Secret Service (such as gnome-keyring), or run setup with --store file to keep the token and the login key in files only you can read',
  'store/file': 'a key folder is in use at ~/.local/share/the-pact-signet: run setup with --store file to keep the token and the login key in files, or forget every provider to move it',
  forget: 'forget did not finish: the lines above say which step failed',
  manager: 'the password-manager setting is not proton-pass or 1password',
  'manager/other': "this provider holds the other password manager's token",
  'program/old': 'the password manager program is older than signet needs',
  refused: 'refused: that is not a call signet makes; run node signet.mjs help',
});

const SIGNET = 'node "$HOME/.pact/tools/signet.mjs"';

/**
 * The next step each refusal names (PACT-209), printed as a `NEXT:` line straight after the reason line: fixed
 * words, one per id in REASONS, never a value. A test holds the two tables to the same ids.
 */
export const NEXT = Object.freeze({
  usage: `NEXT: run ${SIGNET} help for the modes and their options, fix the command line and run again.`,
  mode: `NEXT: the modes are setup, run, list, status, forget and help; run ${SIGNET} help.`,
  provider: 'NEXT: give --provider your harness\'s name (claude, codex or antigravity), or another name only when the owner names it for the task; then run again.',
  platform: 'NEXT: run it on Windows, macOS or Linux; elsewhere, ask the owner how to reach the secret.',
  cloud: "NEXT: a cloud session gets no secret through signet. Hand the step that needs it back to the owner's local session.",
  'node-debug': 'NEXT: unset NODE_DEBUG in the shell that runs signet, then run it again.',
  tty: 'NEXT: the owner runs setup in their own terminal; a session never pastes or pipes the token.',
  deps: DEPS_NEXT,
  'token/shape': "NEXT: copy the agent identity's access token from Proton Pass again, whole, and paste it at setup's prompt.",
  'token/missing': `NEXT: the owner runs ${SIGNET} setup --provider <p> in their own terminal; then run again.`,
  'pass-cli/missing': `NEXT: the owner runs ${SIGNET} setup --provider <p> again, with --pass-cli <path> if pass-cli is not on PATH.`,
  'pass-cli/moved': `NEXT: the owner runs ${SIGNET} setup --provider <p> --manager proton-pass --program <path> in their own terminal, naming the program where it is now, or its installer's link; docs/signet.md lists them.`,
  'pass-cli/name': 'NEXT: give --pass-cli the full path of pass-cli itself (pass-cli.exe on Windows), not a wrapper or another program.',
  'pass-cli/here': 'NEXT: run setup from a folder outside every repo, or give --pass-cli with the full path of the pass-cli you installed.',
  login: 'NEXT: the owner renews the agent identity\'s token in Proton Pass and runs setup again in their own terminal.',
  'login/slow': 'NEXT: run the same command again; if the password manager or the key store is slow to answer, wait for it first.',
  'store/slow': 'NEXT: unlock the key store if it asks, in your own terminal, then run the same command again.',
  'store/locked': 'NEXT: unlock the keyring in your desktop session or your own terminal, then run the same command again.',
  reason: 'NEXT: give --reason one line saying why the secret is needed, 1 to 300 printable characters with no pass://, and run again.',
  secret: 'NEXT: write each --secret as NAME=pass://<vault>/<item>/<field>, the name in capitals and digits, not starting PROTON_PASS_, OP_, NODE_, LD_, DYLD_, OPENSSL_, LC_ or XDG_, not PATH, HOME or another name signet sets or strips, each name once.',
  'secret/env': 'NEXT: unset the variable that holds pass://, pass the reference with --secret, and run again.',
  command: 'NEXT: name a program on PATH after `--`, not pass-cli, with no pass:// in its arguments; pass references with --secret.',
  'command/shell': 'NEXT: name the shell after `--`, as in pwsh -NoProfile -Command ... or sh -c ..., and run again.',
  log: `NEXT: check that signet's data folder, which holds the log ${SIGNET} status --provider <p> names, may be written and has room, then run again; nothing ran.`,
  list: `NEXT: run ${SIGNET} status --provider <p>; if it is ready, run list again, else the owner runs setup.`,
  'list/shape': 'NEXT: pass-cli may have changed its output. Tell the owner; name the secret by its reference with run instead.',
  store: `NEXT: run ${SIGNET} status --provider <p>; if the store still fails, tell the owner, whose own terminal may unlock it.`,
  'store-migrate': `NEXT: keep using signet: the old item is untouched and still read. If this repeats, run ${SIGNET} status --provider <p> and tell the owner.`,
  'store/none': 'NEXT: start a Secret Service (such as gnome-keyring), or run setup with --store file, then run again.',
  'store/file': 'NEXT: run setup with --store file, or forget every provider first, then run setup again.',
  forget: 'NEXT: fix the step the lines above name, then run forget again.',
  manager: 'NEXT: pass setup --manager proton-pass or 1password, or set settings.password-manager in ~/.pact/config.json to one of them, or remove it.',
  'manager/other': `NEXT: the owner runs ${SIGNET} forget --provider <p>, then setup --provider <p> --manager <id> in their own terminal.`,
  'program/old': 'NEXT: the owner updates the password manager program, then runs setup again.',
  refused: `NEXT: run ${SIGNET} help and use one of the calls it lists.`,
});

/**
 * The lines a refusal prints on stderr: the reason, then its next step. A backend's `words` may give its own
 * reason or next step for an id that names the manager; every other id prints the table's.
 */
export const refusalLines = (id: string, backend?: { words?: { reasons?: Record<string, string>, next?: Record<string, string> } }): string[] => {
  const key = (Object.hasOwn(REASONS, id) ? id : 'refused') as keyof typeof REASONS;
  const own = backend?.words;
  return [`signet: ${own?.reasons?.[key] ?? REASONS[key]}`, own?.next?.[key] ?? NEXT[key]];
};

const refuse = id => {
  throw new Refusal(Object.hasOwn(REASONS, id) ? id : 'refused');
};
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---------------------------------------------------------------- io

/** Run a program with the standard streams passed through, passing signals on; resolves its exit status. */
function runThrough(file, args, { cwd, env, onSignal }) {
  return new Promise(resolve => {
    let child;
    const handlers: Array<[NodeJS.Signals, () => void]> = SIGNALS.map(sig => [
      sig,
      () => {
        onSignal?.();
        try {
          child.kill(sig);
        } catch {
          // gone already
        }
      },
    ]);
    // Set before the start: a signal in between would end signet and leave the program running. The start does not
    // yield, so a signal that comes during it is handled once there is a child to pass it to.
    for (const [sig, h] of handlers) process.on(sig, h);
    const done = status => {
      for (const [sig, h] of handlers) process.off(sig, h);
      resolve(status);
    };
    try {
      child = spawnAsync(file, args, { cwd, env, stdio: 'inherit', shell: false, windowsHide: false });
    } catch {
      done(127);
      return;
    }
    child.on('error', () => done(127));
    child.on('exit', (code, signal) => done(code ?? (signal ? 128 + (osConstants.signals[signal] ?? 0) : 1)));
  });
}

// The prompt package, through the pact's one loader (pact/deps in a clone, ~/.pact/deps installed).
let password: any = null;

/** Loads @inquirer/password now. setup calls it before it prints anything, so a missing package never refuses with the prompt already up. */
export function loadPrompt() {
  if (password !== null) return;
  try {
    password = depsRequire('@inquirer/password').default;
  } catch {
    throw new Refusal('deps');
  }
}

/**
 * Read one line from the terminal with echo off, through
 * @inquirer/password. The prompt reads a stream of signet's own, which passes the terminal's input on, so signet adds and removes every listener the terminal gets, and readline's keypress decoder never stays on it. readline turns raw mode on through it when the prompt starts, before the first render and before the terminal is read; what the prompt renders goes to a sink, so nothing typed, masked or not, reaches the screen, and setup's own prompt on stderr is the only one. Its mask toggle (Ctrl+T) is off. Ctrl+C, Ctrl+D or Ctrl+Z anywhere in the line, and the end of input refuse.
 */
export async function readHidden(input: any = process.stdin, write: (s: string) => any = s => process.stderr.write(s)): Promise<string> {
  loadPrompt();
  const relay: any = Object.assign(new PassThrough(), { isTTY: true, isRaw: false });
  relay.setRawMode = (on: boolean) => {
    input.setRawMode(on);
    relay.isRaw = on;
    return relay;
  };
  const sink = new Writable({ write: (_chunk, _enc, done) => done() });
  const onData = (chunk: any) => {
    const text = String(chunk);
    // Ctrl+D ends the read anywhere in the line; so does Ctrl+Z, which readline would take as a suspend and never resume from.
    if (/[\u0004\u001a]/.test(text)) relay.end();
    else relay.write(text);
  };
  const onEnd = () => relay.end();
  try {
    const answer = password({ message: '', mask: false, toggleMask: false }, { input: relay, output: sink });
    input.setEncoding('utf8');
    input.on('data', onData);
    input.on('end', onEnd);
    input.resume();
    return await answer;
  } catch {
    throw new Refusal('tty');
  } finally {
    input.off('data', onData);
    input.off('end', onEnd);
    input.pause();
    try {
      input.setRawMode(false);
    } catch {
      // not a terminal any more
    }
    write('\n');
  }
}

/** The real io. A test passes its own, with only what it fakes. */
export function realIo(overrides = {}): any {
  const io: any = {
    platform: process.platform,
    env: { ...process.env },
    // The account record's home, never HOME or USERPROFILE.
    home: userInfo().homedir,
    tmp: tmpdir(),
    cwd: process.cwd(),
    execPath: process.execPath,
    script: fileURLToPath(import.meta.url),
    now: () => Date.now(),
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    spawn: (file, args, opts) => spawnSync(file, args, opts),
    runThrough,
    fs,
    terminal: () => Boolean(process.stdin.isTTY && process.stderr.isTTY),
    readHidden,
    loadPrompt,
    out: s => process.stdout.write(s),
    err: s => process.stderr.write(s),
    ...overrides,
  };
  io.secrets ??= new Set();
  io.dropPassCliKey ??= (target: string) => deletePassCliKey(io, target);
  return io;
}

/** Remember a value that must never be printed or written. */
function guard(io, ...values) {
  for (const v of values) if (typeof v === 'string' && v.length >= 8) io.secrets.add(v);
}

/** One line out, unless it holds a value this run read from the store. */
function say(io, line, stream = 'out') {
  const text = String(line);
  io[stream](`${[...io.secrets].some(s => text.includes(s)) ? '(withheld)' : text}\n`);
}

/** A name someone else wrote, with control, format and separator characters shown as `?`. */
export const plain = s => String(s).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '?');

// ---------------------------------------------------------------- places

/** signet's data folder under the account's home: outside ~/.pact, which sessions read as routine. */
export const dataDir = io => (io.platform === 'win32' ? join(io.home, 'AppData', 'Local', 'the-pact-signet-data') : join(io.home, '.local', 'share', 'the-pact-signet-data'));
const providerDir = (io, p) => join(dataDir(io), p);
export const sessionDir = (io, p) => join(providerDir(io, p), 'session');
/** The provider's login lease, a folder proper-lockfile makes; a new name, so an old signet's `login.lock` never meets it. */
const lockPath = (io, p) => join(providerDir(io, p), 'login.lease');
export const pinFile = io => join(dataDir(io), 'pass-cli.json');
export const logFile = io => join(dataDir(io), 'uses.jsonl');
export const tokenTarget = p => `the-pact/signet/${p}/token`;
// 1Password's own token, saved path and folder, so one manager's token never goes to the other's program.
export const opTokenTarget = p => `the-pact/signet/${p}/1password-token`;
/** The hash record signet kept for op while it compared programs: nothing reads it, and the last 1Password forget drops it. */
const OP_OLD_RECORD = 'the-pact/signet/op';
/** What a failed forget leaves in the file store, with no secret in it: it keeps the key folder there for the retry. */
const unfinishedTarget = p => `the-pact/signet/${p}/forget`;
export const opPinFile = io => join(dataDir(io), 'op.json');
/** pass-cli's key file under its `fs` key provider, beside the session it encrypts. */
export const keyFile = (io: any, p: string) => join(sessionDir(io, p), '.session', 'local.key');
export const opConfigDir = (io, p) => join(providerDir(io, p), 'op-config');

const makeDir = (io, path) => io.fs.mkdirSync(path, { recursive: true, mode: 0o700 });
const removeTree = (io, path) => {
  try {
    io.fs.rmSync(path, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
};
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
/** A path's last part, by either separator, so a Windows path reads the same on any host. */
const baseOf = p => p.split(/[\\/]/).at(-1);
// The program's own name: on Windows only pass-cli.exe, since a spawn of an extensionless path runs another file than the one named.
const pinName = (io, p) => (io.platform === 'win32' ? baseOf(p).toLowerCase() === 'pass-cli.exe' : baseOf(p) === 'pass-cli');
const opPinName = (io, p) => (io.platform === 'win32' ? baseOf(p).toLowerCase() === 'op.exe' : baseOf(p) === 'op');

/** Atomic text write, owner-only (write-file-atomic). */
function writeText(io, path, text) {
  depsRequire('write-file-atomic').sync(path, text, { mode: 0o600 });
}

// ---------------------------------------------------------------- environments

const ALLOWED = new Set(['PATH', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR', 'SYSTEMROOT', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'LANG', 'LANGUAGE']);
// What run strips from the caller's environment, for every manager: the managers' log, debug, proxy and
// TLS variables, Go's for op, and NODE_OPTIONS, which would steer the shim, a Node process, while it holds a token.
// NODE_DEBUG too: its child_process output prints the shim's spawn environment, the resolved values, in a form masking
// can miss (PACT-235 Test round 1, data-lens F2; attacker: a session's mistake).
const RUN_STRIPPED = new Set(['PASS_LOG_LEVEL', 'RUST_LOG', 'RUST_BACKTRACE', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'SSLKEYLOGFILE', 'GODEBUG', 'GOTRACEBACK', 'NODE_OPTIONS', 'NODE_DEBUG']);
// The caller's NODE_OPTIONS rides past the manager and the shim under this name, and the shim puts it back for the command only.
export const NODE_OPTIONS_CARRIER = 'PACT_SIGNET_NODE_OPTIONS';
const isPassVar = k => k.toUpperCase().startsWith('PROTON_PASS_');
const isManagerVar = (k: string) => isPassVar(k) || k.toUpperCase().startsWith('OP_');
/** Whether run drops a caller variable: either manager's own, the stripped names, or the carrier. */
const stripped = (k: string) => isManagerVar(k) || RUN_STRIPPED.has(k.toUpperCase()) || k.toUpperCase() === NODE_OPTIONS_CARRIER;
const HOME_NAMES = Object.freeze(['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']);

/** Whether pass-cli keeps its session key in a file: on Linux with the file store (setup --store file), and nowhere else. */
const fileKey = (io: any) => io.platform === 'linux' && io.credStore?.kind === 'file';

/** What every pass-cli call gets: its log level, where the session key is kept, the provider's session folder, and the reason. */
function baseEnv(io, p, reason) {
  return { PASS_LOG_LEVEL: 'error', PROTON_PASS_KEY_PROVIDER: fileKey(io) ? 'fs' : 'keyring', PROTON_PASS_SESSION_DIR: sessionDir(io, p), ...(reason === undefined ? {} : { PROTON_PASS_AGENT_REASON: reason }) };
}

/** The allow-list environment: a few system variables, the account's own home variables, and the base. */
export function allowEnv(io: any, p: string, reason?: string, backend: Backend = PROTON) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(io.env ?? {})) if (typeof v === 'string' && (ALLOWED.has(k.toUpperCase()) || /^LC_/i.test(k))) out[k] = v;
  const home = { HOME: io.home, USERPROFILE: io.home, APPDATA: join(io.home, 'AppData', 'Roaming'), LOCALAPPDATA: join(io.home, 'AppData', 'Local') };
  return { ...out, ...home, ...backend.baseEnv(io, p, reason) };
}

/**
 * run's environment: the caller's, less what would redirect, reveal or steer the manager or the
 * shim; then the --secret references, which the manager resolves; then the caller's NODE_OPTIONS under the carrier's
 * name; then the backend's base variables, so none of those is ever overridden. A caller variable whose name matches a
 * secret's in another case is dropped, so the program sees one of each name.
 */
export function runEnv(io: any, p: string, reason: string, refs: Array<{ name: string, ref: string }> = [], backend: Backend = PROTON) {
  const out: Record<string, string> = {};
  const names = new Set(refs.map(s => s.name.toUpperCase()));
  let nodeOptions;
  for (const [k, v] of Object.entries(io.env ?? {})) {
    if (typeof v !== 'string') continue;
    if (k.toUpperCase() === 'NODE_OPTIONS') nodeOptions = v;
    if (!backend.strip(k) && !names.has(k.toUpperCase())) out[k] = v;
  }
  for (const s of refs) out[s.name] = s.ref;
  if (nodeOptions !== undefined) out[NODE_OPTIONS_CARRIER] = nodeOptions;
  return { ...out, ...backend.baseEnv(io, p, reason) };
}

// Either manager's reference, any case: refused anywhere but a --secret, whatever the setting.
const ANY_REF = /(?:pass|op):\/\//i;

// ---------------------------------------------------------------- pass-cli

/**
 * A check of signet's own words before the first `--` against a manager's forbidden words; the vault name list takes
 * is a value, not a word.
 */
const argsCheck = (forbidden: readonly string[], vaultFlag: string) => (args: string[]) => {
  const end = args.indexOf('--');
  const words = end < 0 ? args : args.slice(0, end);
  words.forEach((a, i) => {
    if (words[i - 1] !== vaultFlag && forbidden.includes(a)) refuse('refused');
  });
};
const checkArgs = argsCheck(FORBIDDEN_ARGS, '--vault-name');
const opCheckArgs = argsCheck(OP_FORBIDDEN_ARGS, '--vault');

/** One timed pass-cli call in a fresh empty folder, standard input closed, its output discarded unless kept. */
function pass(io, pin, args, env, { keepOut = false } = {}) {
  checkArgs(args);
  return spawnIn(io, pin, args, env, keepOut);
}

/** One timed op call, as pass's, against op's forbidden words. */
function opCall(io, pin, args, env, { keepOut = false } = {}) {
  opCheckArgs(args);
  return spawnIn(io, pin, args, env, keepOut);
}

/**
 * The program by the path setup saved, in a fresh empty folder with no shell and standard input closed, for 60 seconds,
 * or the time left under the login lease when that is less; with none left, or run out, it refuses `login/slow`.
 */
function spawnIn(io, pin, args, env, keepOut) {
  const left = Math.min(LIMIT_MS, timeLeft());
  if (left <= 0) refuse('login/slow');
  const cwd = io.fs.mkdtempSync(join(io.tmp, 'pact-signet-'));
  try {
    const r = io.spawn(pin.path, args, { cwd, env, input: '', encoding: 'utf8', shell: false, timeout: left, windowsHide: true, maxBuffer: 16 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] });
    if (left < LIMIT_MS && (r?.error as any)?.code === 'ETIMEDOUT') refuse('login/slow');
    return { ok: !r?.error && r?.status === 0, stdout: keepOut && typeof r?.stdout === 'string' ? r.stdout : '' };
  } finally {
    removeTree(io, cwd);
  }
}

/**
 * The program at the path setup saved (pass-cli.json or op.json), which the owner saw before pasting the token.
 * No saved path refuses `pass-cli/missing`, and nothing at it `pass-cli/moved`. PATH is never searched here: a
 * project's own copy could be found there.
 */
function loadPin(io, b: Backend = PROTON) {
  let v;
  try {
    v = JSON.parse(io.fs.readFileSync(b.targets.pinFile(io), 'utf8'));
  } catch {
    return refuse('pass-cli/missing');
  }
  if (!isObject(v) || typeof v.path !== 'string' || !fullPath(io, v.path) || typeof v.version !== 'string') refuse('pass-cli/missing');
  if (!io.fs.existsSync(v.path)) refuse('pass-cli/moved');
  return { path: v.path, version: v.version };
}

/** The provider's token from the store, withheld from every line, or null. */
function readToken(io, p, b: Backend = PROTON) {
  const bytes = io.credStore.read(b.targets.token(p));
  if (!bytes) return null;
  const token = bytes.toString('utf8');
  guard(io, token);
  return token;
}

/**
 * The one call that gets the token: a login with it in its environment only, never as --pat. With the key in a file, a
 * login that fails clears the session folder and tries once more: pass-cli can't log in over a session whose key was in
 * the keyring, or whose key file is damaged. Only a failed login clears it, since another signet's run may be using it.
 */
function login(io, p, pin, reason?) {
  const token = readToken(io, p);
  if (!token) refuse('token/missing');
  const attempt = () => pass(io, pin, ['login'], { ...allowEnv(io, p, reason), PROTON_PASS_PERSONAL_ACCESS_TOKEN: token }).ok;
  if (attempt() || !fileKey(io)) return;
  removeTree(io, sessionDir(io, p));
  attempt();
}

const lockFsCopies: WeakMap<object, object> = new WeakMap();
/** io.fs as proper-lockfile takes it: an object it can note its mtime precision on, so a module namespace is copied once. */
const lockFs = io => {
  if (Object.isExtensible(io.fs)) return io.fs;
  if (!lockFsCopies.has(io.fs)) lockFsCopies.set(io.fs, { ...io.fs });
  return lockFsCopies.get(io.fs);
};

/**
 * One login under the provider's lease (proper-lockfile, PACT-293), taken by trying every 250 ms for up to
 * LIMIT_MS. A lease not refreshed for STALE_MS is abandoned. Everything done under it (the session check, the token
 * read, the login) shares one LEASE_WORK_MS deadline from the take, refusing `login/slow` past it: these
 * calls block the refresh, so the lease is never older than that while its signet lives, and is never taken. Under the lease the session is checked
 * first: a signet that waited behind another's login logs in only if the session is still closed. A lease still
 * held by another after the wait returns, and the caller checks the session again.
 */
async function loginOnce(io, p, pin, reason): Promise<void> {
  makeDir(io, providerDir(io, p));
  let release;
  try {
    release = await depsRequire('proper-lockfile').lock(join(providerDir(io, p), 'login'), {
      realpath: false,
      lockfilePath: lockPath(io, p),
      stale: STALE_MS,
      update: 30 * 1000,
      fs: lockFs(io),
      retries: { retries: Math.ceil(LIMIT_MS / 250), factor: 1, minTimeout: 250, maxTimeout: 250 },
      // A lost lease can't be seen in time here: the work under it is all synchronous. The deadline keeps it from being lost.
      onCompromised: () => {},
    });
  } catch (e) {
    if ((e as { code?: string })?.code === 'ELOCKED') return undefined;
    return refuse('login');
  }
  const done = startDeadline(LEASE_WORK_MS);
  try {
    if (pass(io, pin, ['info'], allowEnv(io, p, reason)).ok) return undefined;
    login(io, p, pin, reason);
  } finally {
    done();
    try {
      await release();
    } catch {
      // lost, or gone already
    }
  }
  return undefined;
}

/** An open session, by `info`'s exit status, with one login if it is closed. */
async function ensureSession(io, p, pin, reason?) {
  const env = allowEnv(io, p, reason);
  if (pass(io, pin, ['info'], env).ok) return;
  await loginOnce(io, p, pin, reason);
  if (!pass(io, pin, ['info'], env).ok) refuse('login');
}

// ---------------------------------------------------------------- checks

const REASON_RE = /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]{1,300}$/u;
/** A reason: one printable line of 1 to 300 characters, with no reference in it. */
export function checkReason(reason) {
  if (typeof reason !== 'string' || !REASON_RE.test(reason) || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(reason) || reason.trim() === '' || ANY_REF.test(reason)) refuse('reason');
  return reason;
}

const NAME_RE = /^[A-Z_][A-Z0-9_]*$/;
// A Proton Pass reference part: no control, format or separator character, no `/`, never a
// leading dash, never empty or only spaces. With no env file, nothing parses quotes, $, backslash, = or # any more.
const PART_RE = /^(?!-)[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}/]+$/u;
export const goodPart = (s: unknown) => typeof s === 'string' && PART_RE.test(s) && s.trim() !== '';

/**
 * A --secret name that steers the manager or the shim: since signet sets each secret on the manager's
 * own run call, a name may not be one signet strips or sets, nor start like a loader's, a runtime's or a manager's.
 * Attacker: a steered session, and a session's mistake.
 */
export function refusedName(name: string) {
  const n = name.toUpperCase();
  return /^(?:PROTON_PASS_|OP_|NODE_|LD_|DYLD_|OPENSSL_|LC_|XDG_)/.test(n) || stripped(n) || ALLOWED.has(n) || HOME_NAMES.includes(n);
}

/**
 * The --secret values as [{ name, ref }], each reference in the backend's scheme and part rule, or refused `secret`.
 */
export function checkSecrets(values: string[], backend: Backend = PROTON) {
  if (values.length === 0) refuse('secret');
  const out: Array<{ name: string, ref: string }> = [];
  for (const v of values) {
    const at = v.indexOf('=');
    const name = v.slice(0, at);
    const ref = v.slice(at + 1);
    if (at < 1 || !NAME_RE.test(name) || refusedName(name) || out.some(s => s.name === name) || !backend.checkRef(ref)) refuse('secret');
    out.push({ name, ref });
  }
  return out;
}

/** A Proton Pass reference: pass://<vault>/<item>/<field>, each part as goodPart says. */
const protonRef = (ref: string) => {
  const parts = ref.startsWith('pass://') ? ref.slice('pass://'.length).split('/') : [];
  return parts.length === 3 && parts.every(goodPart);
};

/**
 * Whether a path names either manager's program, pass-cli or op, whatever the setting. In any case but
 * on Linux: Windows and macOS file systems ignore case by default, so `OP` finds op there.
 */
const managerProgram = (io: any, path: string) => ['pass-cli', 'pass-cli.exe', 'op', 'op.exe'].includes(io.platform === 'linux' ? baseOf(path) : baseOf(path).toLowerCase());

/** A full path: absolute, and on Windows with its drive or share, so the file named is the file run. */
const fullPath = (io, p) => isAbsolute(p) && (io.platform !== 'win32' || /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/])/.test(p));

/** A path's real form, links and case resolved where the file system can; the path itself where it can't. */
function realOf(io, p) {
  try {
    return (io.fs.realpathSync.native ?? io.fs.realpathSync)(p);
  } catch {
    return resolve(p);
  }
}

/**
 * Whether a folder is the working folder or inside it, by real path, case ignored on Windows and macOS.
 * A working folder that is the home folder or a drive's root is the owner's own: nothing is inside it, so a
 * program installed under home is found from a terminal that opens there.
 */
export function insideHere(io, dir) {
  const fold = s => (io.platform === 'win32' || io.platform === 'darwin' ? s.toLowerCase() : s);
  const trim = s => s.replace(/[\\/]+$/, '');
  const here = fold(trim(realOf(io, io.cwd)));
  if (here === '' || here === fold(trim(realOf(io, io.home))) || here === fold(trim(parse(here).root))) return false;
  const d = fold(trim(realOf(io, dir)));
  return d === here || (d.startsWith(here) && /^[\\/]/.test(d.slice(here.length)));
}

/**
 * A program on PATH (with PATHEXT on Windows, in the shell's order), passing over the entries insideHere
 * finds (program.mts); a name with a separator is taken as given.
 */
export function findProgram(io, name) {
  if (/[\\/]/.test(name)) {
    try {
      return io.fs.statSync(name).isFile() ? name : null;
    } catch {
      return null;
    }
  }
  const win = io.platform === 'win32';
  const dirs = absoluteEntries(io.env, io.platform).filter(d => fullPath(io, d) && !insideHere(io, d));
  const exts = [envGet(io.env, 'PATHEXT') ?? '.COM;.EXE;.BAT;.CMD'] as string[];
  return lookUp(name, { env: { PATH: dirs.join(win ? ';' : ':') }, platform: io.platform, exts });
}

// ---------------------------------------------------------------- the use log

/** One JSON line per use, in a single write, before anything runs; never a value, an argument or the token. */
function logUse(io, entry) {
  try {
    makeDir(io, dataDir(io));
    const fd = io.fs.openSync(logFile(io), 'a', 0o600);
    try {
      io.fs.writeSync(fd, `${JSON.stringify({ time: new Date(io.now()).toISOString(), ...entry })}\n`);
    } finally {
      io.fs.closeSync(fd);
    }
  } catch {
    refuse('log');
  }
}

// ---------------------------------------------------------------- the modes

const needPlatform = io => {
  if (!['win32', 'darwin', 'linux'].includes(io.platform)) refuse('platform');
};

/** setup: the owner's own step, in their own terminal. */
async function setup(io, p, b, { store, passCli }) {
  if (!io.terminal()) refuse('tty');
  // The prompt package loads before any line is printed (PACT-294).
  io.loadPrompt();
  // Which store takes the token, before any spawn or file write.
  let makeFolder = false;
  if (store === 'file') {
    if (io.platform !== 'linux') refuse('usage');
    makeFolder = !keyFolderInUse(io, NS);
    io.credStore = makeStore(io, { namespace: NS, file: true });
  } else if (io.platform === 'linux') {
    if (keyFolderInUse(io, NS)) refuse('store/file');
    try {
      io.credStore.read(b.targets.token(p));
    } catch (e) {
      refuse(isLocked(e) ? e.id : 'store/none');
    }
  }
  // One provider holds a token for one manager at most, so setup for another manager refuses until forget has run.
  // The other manager's folder counts too: a Proton session can outlive its token (PACT-236 Test round 1, E2).
  for (const row of Object.values(BACKENDS)) {
    if (row === b) continue;
    try {
      io.credStore.read(row.targets.token(p));
    } catch (e) {
      refuse(isLocked(e) ? e.id : 'store');
    }
    if (hasState(io, p, row)) refuse('manager/other');
  }
  // The program: an absolute --program (or --pass-cli), taken wherever it is, or PATH.
  if (passCli !== undefined && !fullPath(io, passCli)) refuse('usage');
  const path = passCli ?? findProgram(io, b.program);
  // A PATH entry a project tool put inside the working folder (a clone's bin, a venv) can't supply the program the token goes to:
  // findProgram skips such entries, and a pass-cli found only there is named, so the owner knows why.
  if (passCli === undefined && !path && findProgram({ ...io, cwd: io.home }, b.program)) refuse('pass-cli/here');
  if (!path || !io.fs.existsSync(path)) refuse('pass-cli/missing');
  if (!b.pinName(io, path)) refuse('pass-cli/name');
  const version = b.version(io, { path }, p);
  if (!version) refuse('pass-cli/missing');

  // The owner sees which program gets the token before pasting it.
  say(io, `signet: ${b.program} found at ${plain(path)}, version ${plain(version)}; if that is not the one you installed, press Ctrl+C`, 'err');
  io.err(`signet: paste the ${b.label} token for ${p}, then Enter (it is not shown): `);
  const token = String(await io.readHidden()).trim();
  if (!b.checkToken(token)) refuse('token/shape');
  guard(io, token);

  // A provider that already has a token: its old session is ended first.
  const pin = { path, version };
  if (readToken(io, p, b)) b.retire(io, p, pin);
  if (makeFolder) {
    try {
      io.fs.mkdirSync(join(io.home, '.local', 'share'), { recursive: true });
      io.fs.mkdirSync(keyFolder(io.home, NS), { mode: 0o700 });
    } catch {
      refuse('store');
    }
  }
  makeDir(io, b.targets.folder(io, p));
  // The saved path is shared by every provider: a failed setup puts back the one it found.
  const pinBefore = readOptionalText(io, b.targets.pinFile(io));
  let ok = false;
  let locked = false;
  try {
    writeText(io, b.targets.pinFile(io), `${JSON.stringify({ path, version }, null, 2)}\n`);
    io.credStore.write(b.targets.token(p), Buffer.from(token));
    ok = b.activate(io, p, pin);
  } catch (e) {
    locked = isLocked(e);
  }
  if (!ok) {
    try {
      io.credStore.delete(b.targets.token(p));
    } catch (e) {
      // said by the refusal below
      locked ||= isLocked(e);
    }
    if (io.credStore.kind === 'file') for (const path of leftTemps(io, NS, b.targets.token(p))) sayTemp(io, path);
    removeTree(io, b.targets.folder(io, p));
    restorePin(io, pinBefore, b);
    refuse(locked ? 'store/locked' : 'login');
  }
  say(io, `signet: ${p} ready`);
  // PACT-322, D18: the package writes Windows credentials with Enterprise persistence.
  if (io.platform === 'win32' && io.credStore.kind === 'credential-manager') say(io, ROAMING_NOTE);
}

function readOptionalText(io, path) {
  try {
    return io.fs.readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/** Puts back the saved path file a failed setup found, or removes the one it made. */
function restorePin(io, before, b) {
  try {
    if (before === null) io.fs.rmSync(b.targets.pinFile(io), { force: true });
    else writeText(io, b.targets.pinFile(io), before);
  } catch {
    // said by the refusal that follows
  }
}

/**
 * run: one command with the named secrets in its environment, by reference. The references go in the manager's own
 * run call's environment, and no file holds them; the manager resolves them for the shim, which starts
 * the command.
 */
async function run(io, p, b, { reason, secrets, command }) {
  const refs = checkSecrets(secrets, b);
  const program = findProgram(io, command[0]);
  if (!program || managerProgram(io, program)) refuse('command');
  if (io.platform === 'win32' && /\.(?:cmd|bat)$/i.test(program)) refuse('command/shell');
  const pin = loadPin(io, b);
  logUse(io, { provider: p, manager: b.id, mode: 'run', reason, secrets: refs, command: baseOf(program) });
  await b.ready(io, p, pin, reason);

  // The manager runs in an empty folder of signet's own, gone when the run ends however it ends.
  const work = io.fs.mkdtempSync(join(io.tmp, 'pact-signet-'));
  const tidy = () => removeTree(io, work);
  try {
    const args = b.runArgs([io.execPath, io.script, '--child', io.cwd, '--', program, ...command.slice(1)]);
    b.checkArgs(args);
    return await io.runThrough(pin.path, args, { cwd: work, env: { ...runEnv(io, p, reason, refs, b), ...b.tokenEnv(io, p) }, onSignal: tidy });
  } finally {
    tidy();
  }
}

/** list: vault names, one vault's item titles with their ids, or one item's field names, and nothing else from the JSON. */
async function list(io, p, b, { reason, vault, item }) {
  for (const name of [vault, item]) if (name !== undefined && !b.checkPart(name)) refuse('usage');
  const pin = loadPin(io, b);
  logUse(io, { provider: p, manager: b.id, mode: 'list', reason, ...(vault === undefined ? {} : { vault }), ...(item === undefined ? {} : { item }) });
  await b.ready(io, p, pin, reason);
  const env = { ...allowEnv(io, p, reason, b), ...b.tokenEnv(io, p) };
  if (item !== undefined) {
    for (const name of readFieldNames(io, b, pin, env, vault, item)) say(io, name);
    return;
  }
  const r = b.call(io, pin, b.listArgs(vault), env, { keepOut: true });
  if (!r.ok) refuse('list');
  let v;
  try {
    v = JSON.parse(r.stdout);
  } catch {
    return refuse('list/shape');
  }
  const lines = b.listRows(v, vault);
  if (lines === null) refuse('list/shape');
  for (const l of lines) say(io, l);
}

/**
 * One item's field names. This function alone reads an item, and hands back only the names: never the answer, the
 * parsed item or a parse error, whose message quotes the text. It goes past checkArgs, whose forbidden words stay for
 * every other call; its arguments are the row's itemArgs. A failed call refuses before its output is looked at.
 */
function readFieldNames(io: any, b: Backend, pin: any, env: any, vault: string, item: string): string[] {
  const r = spawnIn(io, pin, b.itemArgs(vault, item), env, true);
  if (!r.ok) refuse('list');
  let names: string[] | null = null;
  try {
    names = b.fieldNames(JSON.parse(r.stdout));
  } catch {
    names = null;
  }
  // An invisible character plain lets through could hide text in a name, or make one look like another.
  return names === null ? refuse('list/shape') : names.map(n => plain(n).replace(/\p{Default_Ignorable_Code_Point}/gu, '?'));
}

// A login's own fields: the name a reference takes, and its key in the JSON.
const LOGIN_FIELDS = Object.freeze([['username', 'username'], ['email', 'email'], ['password', 'password'], ['totp', 'totp_uri']]);

/**
 * The field names in Proton Pass's item JSON, each as a reference takes it; null for any other shape. It copies names
 * only: a built-in field is one of signet's own words, left out when empty, since a reference to it fails.
 */
function protonFieldNames(v: any): string[] | null {
  const c = v?.item?.content;
  if (!isObject(c) || !isObject(c.content) || typeof c.note !== 'string') return null;
  const types = Object.entries(c.content);
  if (types.length !== 1) return null;
  const [type, data] = types[0];
  // A note or an alias has no content of its own.
  if (data !== null && !isObject(data)) return null;
  const names: string[] = [];
  if (type === 'Login') {
    for (const [name, key] of LOGIN_FIELDS) {
      if (typeof data?.[key] !== 'string') return null;
      if (data[key] !== '') names.push(name);
    }
  }
  if (c.note !== '') names.push('note');
  const lists = [{ prefix: '', fields: c.extra_fields }];
  for (const key of ['sections', 'extra_sections']) {
    if (data?.[key] === undefined) continue;
    if (!Array.isArray(data[key])) return null;
    for (const s of data[key]) {
      if (typeof s?.section_name !== 'string') return null;
      lists.push({ prefix: `${s.section_name}.`, fields: s.section_fields });
    }
  }
  for (const { prefix, fields } of lists) {
    if (!Array.isArray(fields) || !fields.every(f => typeof f?.name === 'string')) return null;
    names.push(...fields.map(f => prefix + f.name));
  }
  return names;
}

/** Proton Pass's list JSON as printed lines: vault names, or item titles with their ids; null for any other shape. */
function protonRows(v, vault) {
  const rows = Array.isArray(v) ? v : isObject(v) ? (vault === undefined ? v.vaults : v.items) : null;
  if (!Array.isArray(rows)) return null;
  const lines = rows.map(row => {
    if (!isObject(row)) return null;
    if (vault === undefined) return typeof row.name === 'string' ? plain(row.name) : null;
    const title = row.title ?? row.content?.title;
    const id = row.id ?? row.item_id;
    return typeof title === 'string' && typeof id === 'string' ? `${plain(title)}  ${plain(id)}` : null;
  });
  return lines.some(l => l === null) ? null : lines;
}

/**
 * The provider's manager, from the store alone: the row whose token target holds a token for it.
 * 'none' with no token, 'both' when more than one row holds one, 'unknown' when any row's read fails, 'locked' when the keyring is. No setting.
 */
function managerFor(io: any, p: string): { state: 'one', row: Backend } | { state: 'none' | 'both' | 'unknown' | 'locked', row: null } {
  const held = [];
  try {
    for (const row of Object.values(BACKENDS)) if (io.credStore.read(row.targets.token(p))) held.push(row);
  } catch (e) {
    return { state: isLocked(e) ? 'locked' : 'unknown', row: null };
  }
  if (held.length > 1) return { state: 'both', row: null };
  return held.length ? { state: 'one', row: held[0] } : { state: 'none', row: null };
}

/** The provider's manager for run and list: fails closed on a store that doesn't answer, both tokens or none. */
function providerManager(io: any, p: string) {
  const m = managerFor(io, p);
  if (m.state === 'unknown') refuse('store');
  if (m.state === 'locked') refuse('store/locked');
  if (m.state === 'both') refuse('manager/other');
  if (m.state === 'none') refuse('token/missing');
  return m.row as Backend;
}

/** A row's program line: the saved path and the version setup saw, or missing. */
function pinLine(io: any, b: Backend) {
  let pin = null;
  try {
    pin = loadPin(io, b);
  } catch {
    pin = null;
  }
  return { pin, line: `${b.program}: ${pin ? `${pin.path} (${pin.version} at setup)` : 'missing'}` };
}

/**
 * The providers that may hold a token: the harness names, and each folder in signet's data folder
 * whose name the rule takes. setup makes `<data>/<p>/` for every provider it sets up. A data folder that can't be read
 * (but missing) throws, so a caller keeps what it would drop.
 */
function candidates(io: any) {
  let names: string[] = [];
  try {
    const entries: import('node:fs').Dirent[] = io.fs.readdirSync(dataDir(io), { withFileTypes: true });
    names = entries.filter(d => d.isDirectory()).map(d => d.name);
  } catch (e) {
    if ((e as any)?.code !== 'ENOENT') throw e;
  }
  return [...new Set([...PROVIDERS, ...names.filter(providerName)])].sort();
}

/** status: never a value. With no provider, one line per provider that may hold a token, and its manager. */
function status(io, p) {
  if (p === undefined) {
    for (const q of candidates(io)) {
      const m = managerFor(io, q);
      say(io, `${q}: ${m.state === 'one' ? (m.row as Backend).id : m.state === 'both' ? 'both' : m.state}`);
    }
    return;
  }
  const m = managerFor(io, p);
  if (m.state === 'both') refuse('manager/other');
  if (m.state !== 'one') {
    // No manager, or a store that doesn't answer: both managers' programs, and no session to ask about.
    say(io, `manager: ${m.state}`);
    say(io, `token: ${m.state === 'none' ? 'absent' : m.state === 'locked' ? 'unknown (the keyring is locked)' : 'unknown'}`);
    say(io, `store: ${io.credStore.kind ?? 'none'}${m.state === 'none' ? '' : ' (not answering)'}`);
    for (const row of Object.values(BACKENDS)) say(io, pinLine(io, row).line);
    say(io, 'session: closed');
    say(io, `log: ${logFile(io)}`);
    return;
  }
  const b = m.row as Backend;
  say(io, `manager: ${b.id}`);
  say(io, 'token: present');
  say(io, `store: ${io.credStore.kind ?? 'none'}`);
  if (io.platform === 'win32' && io.credStore.kind === 'credential-manager') say(io, ROAMING_NOTE);
  const { pin, line } = pinLine(io, b);
  say(io, line);
  say(io, `session: ${pin && b.open(io, p, pin) ? 'open' : 'closed'}`);
  say(io, `log: ${logFile(io)}`);
}

/**
 * pass-cli's own keyring entry for a provider's session (as found with pass-cli 2.7.1): on Windows a
 * generic credential named for the SHA-256 of the session's `.session` folder, in its canonical `\\?\` form. It is the
 * session's alone, and `logout` leaves it. Off Windows its form is unknown: null.
 */
export function passCliKeyName(io: any, p: string): string | null {
  if (io.platform !== 'win32') return null;
  let base;
  try {
    base = (io.fs.realpathSync.native ?? io.fs.realpathSync)(dataDir(io));
  } catch {
    return null;
  }
  const dir = [String(base).replace(/\\+$/, ''), p, 'session', '.session'].join('\\');
  const canonical = dir.startsWith('\\\\') ? `\\\\?\\UNC\\${dir.slice(2)}` : `\\\\?\\${dir}`;
  return `cli-local-key:${sha256(Buffer.from(canonical, 'utf8'))}.ProtonPassCLI`;
}

/**
 * Proton Pass's forget steps: log out, delete the session folder and pass-cli's key for it, delete the token. Each step
 * runs whatever the one before did, so a retry after a part-failed forget still clears what was left.
 * @returns the steps that failed
 */
function protonForget(io, p): string[] {
  const failed = [];
  const key = passCliKeyName(io, p);
  // Looked for before the logout, which may remove it.
  const hadKeyFile = io.fs.existsSync(keyFile(io, p));
  // Only the logout needs pass-cli's saved path: with none there is no pass-cli to log out with, and with no
  // session folder there is no session to log out of, so it is skipped; the folder, key and token steps still run.
  let pin = null;
  try {
    pin = io.fs.existsSync(sessionDir(io, p)) ? loadPin(io, PROTON) : null;
  } catch {
    pin = null;
  }
  if (pin) {
    try {
      if (!pass(io, pin, ['logout', '--force'], allowEnv(io, p)).ok) failed.push('logout');
    } catch {
      failed.push('logout');
    }
  }
  if (!removeTree(io, sessionDir(io, p))) failed.push(hadKeyFile ? "session folder, which holds pass-cli's key file," : 'session folder');
  else if (hadKeyFile) say(io, `signet: pass-cli's key file for ${p} removed`);
  if (key) {
    try {
      io.dropPassCliKey(key);
    } catch {
      failed.push('pass-cli key');
    }
  }
  try {
    io.credStore.delete(tokenTarget(p));
  } catch {
    failed.push('token');
  }
  return failed;
}

/** Whether a manager holds any state for the provider (its token or its folder), or the store doesn't answer. */
function hasState(io, p, row) {
  try {
    if (io.credStore.read(row.targets.token(p))) return true;
  } catch {
    return true;
  }
  return io.fs.existsSync(row.targets.folder(io, p));
}

/** Name a temporary key file that stays: by its path, never its content. */
const sayTemp = (io, path) => say(io, `signet: a temporary key file is left, and it can hold a token: delete ${path}`, 'err');

/**
 * With the file store in use, delete the provider's tokens from the Secret Service, where a setup before `--store file`
 * put them. A machine that needs the file store often has none, so one that doesn't answer is said, and is no failed step.
 * @returns the managers whose token was there, and the steps that failed
 */
function forgetInService(io, p) {
  const service = makeStore(io, { namespace: NS, service: true });
  const found: Backend[] = [];
  const failed: string[] = [];
  let answers = true;
  for (const row of Object.values(BACKENDS)) {
    try {
      if (!service.read(row.targets.token(p))) continue;
    } catch (e) {
      // Locked: the token is there, and stays.
      if (isLocked(e)) failed.push('token in the Secret Service');
      else answers = false;
      continue;
    }
    found.push(row);
    try {
      service.delete(row.targets.token(p));
    } catch {
      failed.push('token in the Secret Service');
    }
  }
  if (!answers) say(io, 'NOTE: the Secret Service did not answer, so a token saved there before --store file may still be there');
  return { found, failed };
}

/**
 * forget, whatever the setting: the steps of each manager that holds state for the provider, or a
 * leftover a part-failed forget may have left (Proton's keyring key, op's saved path), then the key folder tidied; names
 * each failed step. A retry finds the file store by the key folder, so a failed forget leaves an entry there, and the
 * folder stays until the retry removes it, whatever other providers are forgotten in between. The closing line names each
 * manager that held a token or folder, or the setting's.
 */
function forget(io, p, b) {
  const held = Object.values(BACKENDS).filter(row => hasState(io, p, row));
  const rows = Object.values(BACKENDS).filter(row => held.includes(row) || row.leftover(io, p));
  const failed = rows.flatMap(row => row.forget(io, p));
  if (io.credStore.kind === 'file') {
    const service = forgetInService(io, p);
    failed.push(...service.failed);
    held.push(...service.found.filter(row => !held.includes(row)));
    try {
      if (failed.length) io.credStore.write(unfinishedTarget(p), Buffer.from('unfinished'));
      else {
        io.credStore.delete(unfinishedTarget(p));
        for (const path of tidyKeyFolder(io, NS)) {
          sayTemp(io, path);
          failed.push('temporary key file');
        }
      }
    } catch {
      failed.push('key folder');
    }
  }
  for (const step of failed) say(io, `forget: ${step} failed`, 'err');
  if (failed.length) {
    const store = io.credStore.kind === 'file' ? makeStore(io, { namespace: NS, service: true }) : io.credStore;
    refuse(Object.values(BACKENDS).some(row => lockedAt(store, row.targets.token(p))) ? 'store/locked' : 'forget');
  }
  for (const row of held.length ? held : [b]) say(io, `signet: ${p} forgotten; ${row.revoke}`);
}

/**
 * 1Password's forget steps: the config folder, the token, and op's saved path and old hash record once no
 * provider has a 1Password token left. No logout: a service account has no session. Each step runs whatever the one before did.
 * @returns the steps that failed
 */
function opForget(io, p): string[] {
  const failed = [];
  if (!removeTree(io, opConfigDir(io, p))) failed.push('op-config folder');
  try {
    io.credStore.delete(opTokenTarget(p));
  } catch {
    failed.push('token');
  }
  try {
    if (candidates(io).every(q => !io.credStore.read(opTokenTarget(q)))) {
      // The record first: if its delete fails, op.json is still there, so a retry finds the step left over.
      io.credStore.delete(OP_OLD_RECORD);
      io.fs.rmSync(opPinFile(io), { force: true });
    }
  } catch {
    failed.push('op.json');
  }
  return failed;
}

export const HELP = `signet: use a secret from your password manager by reference, as your provider's agent identity

  node signet.mjs run    --provider <p> --reason "<text>" --secret NAME=<reference> [--secret ...] -- <command> [args...]
  node signet.mjs list   --provider <p> --reason "<text>" [--vault <name> [--item <name>]]   (vaults, a vault's items, or an item's field names)
  node signet.mjs status [--provider <p>]
  node signet.mjs forget --provider <p>
  node signet.mjs setup  --provider <p> [--manager proton-pass|1password] [--store file] [--program <path>]   (the owner's, in their own terminal)

<p> is your harness's name (claude, codex or antigravity), or another only when the owner names it for the task.
A provider uses the password manager it was set up with: status --provider <p> names it. Its references:
- Proton Pass: pass://<vault>/<item>/<field>, each part with no / and no control character, not starting with a dash.
- 1Password: op://<vault>/<item>/[<section>/]<field>, each part letters, digits, spaces, dots, underscores or dashes, not starting with a dash. A part with other characters is given by its ID, which list prints for items.

Rules for an agent:
- Give a reason on every use, in your own words: "<issue or session>: <what for>". With Proton Pass it leaves the machine; with 1Password it stays in signet's use log on this machine, which any process running as you can rewrite. Put no secret, reference or outside text in it.
- Name secrets by reference only. signet takes no value, and prints none.
- Use a secret only for the task the owner asked for, in a command run on this machine.
- Let the program read the secret from its environment and use it itself. Never copy the value into another command's arguments, a file, or a request you write.
- Never put a value in chat, a file in a repo, an issue, a pull request, a URL or a web form.
- The manager masks values in the command's output (1Password as a best effort), but not one encoded, sliced, written to a file, or short.
- To run a shell line, name the shell: pwsh -NoProfile -Command ..., sh -c ....
- On a refusal, say so in one line and ask the owner. Never work around it.`;

// ---------------------------------------------------------------- the child shim

/**
 * --child <folder> -- <program> [args...]: start the program with neither manager's token, session or config in its
 * environment, and the caller's NODE_OPTIONS back from its carrier. Against accidents only:
 * the shim's own environment, and the manager's, still hold what they were started with.
 */
async function child(io, argv) {
  const [folder, sep, ...command] = argv;
  if (typeof folder !== 'string' || !isAbsolute(folder) || sep !== '--' || command.length === 0) refuse('usage');
  const env: Record<string, string> = {};
  let nodeOptions;
  for (const [k, v] of Object.entries(io.env ?? {})) {
    if (typeof v !== 'string') continue;
    if (k.toUpperCase() === NODE_OPTIONS_CARRIER) nodeOptions = v;
    else if (!isManagerVar(k)) env[k] = v;
  }
  if (nodeOptions !== undefined) {
    for (const k of Object.keys(env)) if (k.toUpperCase() === 'NODE_OPTIONS') delete env[k];
    env.NODE_OPTIONS = nodeOptions;
  }
  const empty = io.fs.mkdtempSync(join(io.tmp, 'pact-signet-none-'));
  env.PROTON_PASS_SESSION_DIR = empty;
  env.OP_CONFIG_DIR = empty;
  try {
    return await io.runThrough(command[0], command.slice(1), { cwd: folder, env });
  } finally {
    removeTree(io, empty);
  }
}

// ---------------------------------------------------------------- the backends

/** A Proton Pass access token: pst_<token>::<key>, printable ASCII. */
const protonToken = (token: string) => {
  const [secret, key, ...more] = token.split('::');
  return !more.length && /^pst_[\x21-\x7e]+$/.test(secret ?? '') && /^[\x21-\x7e]+$/.test(key ?? '') && !token.includes(':::');
};

/**
 * Proton Pass. Every member the modes call is here, so a second manager is one more row. Among them:
 * `program` (the name status prints and PATH is searched for), `pinName`, `checkPart`, `checkArgs`,
 * `call`, `open`, `activate`, `retire` and `targets`, which the modes need to stay free of any one manager.
 */
const PROTON = Object.freeze({
  id: 'proton-pass',
  label: 'Proton Pass',
  program: 'pass-cli',
  programs: PASS_NAMES,
  scheme: 'pass://',
  checkRef: protonRef,
  checkPart: goodPart,
  checkToken: protonToken,
  forbidden: FORBIDDEN_ARGS,
  checkArgs,
  baseEnv,
  strip: stripped,
  pinName,
  /** The version `--version` prints, or null. */
  version: (io: any, pin: any, p: string) => {
    const v = pass(io, pin, ['--version'], allowEnv(io, p), { keepOut: true });
    return (v.ok && /\b(\d+\.\d+\.\d+[0-9A-Za-z.+-]*)/.exec(v.stdout)?.[1]) || null;
  },
  ready: ensureSession,
  open: (io: any, p: string, pin: any) => pass(io, pin, ['info'], allowEnv(io, p)).ok,
  activate: (io: any, p: string, pin: any) => {
    login(io, p, pin);
    return pass(io, pin, ['info'], allowEnv(io, p)).ok;
  },
  retire: (io: any, p: string, pin: any) => {
    pass(io, pin, ['logout', '--force'], allowEnv(io, p));
    removeTree(io, sessionDir(io, p));
  },
  call: pass,
  runArgs: (shim: string[]) => ['run', '--', ...shim],
  listArgs: (vault: string | undefined) => (vault === undefined ? ['vault', 'list', '--output', 'json'] : ['item', 'list', '--vault-name', vault, '--output', 'json']),
  listRows: protonRows,
  itemArgs: (vault: string, item: string) => ['item', 'view', '--vault-name', vault, '--item-title', item, '--output', 'json'],
  fieldNames: protonFieldNames,
  forget: protonForget,
  // Proton's token goes to the login only, never to run or list.
  tokenEnv: () => ({}),
  // pass-cli's keyring key for the session (Windows) may outlive the token and folder after a part-failed forget; its delete succeeds when nothing is there.
  leftover: (io: any, p: string) => passCliKeyName(io, p) !== null,
  revoke: 'revoking the agent itself is yours, in Proton Pass',
  targets: Object.freeze({ token: tokenTarget, pinFile, folder: sessionDir }),
  words: Object.freeze({}),
});

/** A 1Password service account token: ops_ and at least 16 printable ASCII characters, no whitespace. */
const opToken = (token: string) => /^ops_[\x21-\x7e]{16,}$/.test(token);

// A 1Password reference part: 1Password's documented set, never a leading dash, never blank. No `?`
// (no query), no `$` (op would expand it), no `/`.
const OP_PART_RE = /^(?!-)[A-Za-z0-9._ -]+$/;
const opPart = (s: unknown) => typeof s === 'string' && OP_PART_RE.test(s) && s.trim() !== '';
/** A 1Password reference: op://<vault>/<item>/[<section>/]<field>. */
const opRef = (ref: string) => {
  const parts = ref.startsWith('op://') ? ref.slice('op://'.length).split('/') : [];
  return (parts.length === 3 || parts.length === 4) && parts.every(opPart);
};

/** What every op call gets: its own config folder, and no cache daemon shared with the owner's op. */
const opBaseEnv = (io, p) => ({ OP_CONFIG_DIR: opConfigDir(io, p), OP_CACHE: 'false' });

/** The token for one op call that needs it: read from the store just before the call. Never on a command line. */
function opTokenEnv(io, p) {
  const token = readToken(io, p, ONEPASS);
  if (!token) refuse('token/missing');
  return { OP_SERVICE_ACCOUNT_TOKEN: token };
}

/** Whether op.json is still there with no provider holding a 1Password token; a store that doesn't answer counts. */
function opPinLeft(io) {
  try {
    if (candidates(io).some(q => io.credStore.read(opTokenTarget(q)))) return false;
    return io.fs.existsSync(opPinFile(io));
  } catch {
    return true;
  }
}

/** `op whoami` with the token: whether the service account answers. Its output is discarded. */
const opWhoami = (io, p, pin) => opCall(io, pin, ['whoami'], { ...allowEnv(io, p, undefined, ONEPASS), ...opTokenEnv(io, p) }).ok;

/** op's list JSON as printed lines: vault names, or item titles with their ids; null for any other shape. */
function opRows(v, vault) {
  if (!Array.isArray(v)) return null;
  const lines = v.map(row => {
    if (!isObject(row)) return null;
    if (vault === undefined) return typeof row.name === 'string' ? plain(row.name) : null;
    return typeof row.title === 'string' && typeof row.id === 'string' ? `${plain(row.title)}  ${plain(row.id)}` : null;
  });
  return lines.some(l => l === null) ? null : lines;
}

/**
 * The field names in op's item JSON, each as a reference takes it: [<section>/]<field>, a part by its label, or by its
 * ID when no reference can hold the label, with the labels then in brackets. Null for any other shape.
 */
function opFieldNames(v: any): string[] | null {
  if (!Array.isArray(v?.fields)) return null;
  const named = x => isObject(x) && typeof x.id === 'string' && x.id !== '' && ['string', 'undefined'].includes(typeof x.label);
  const names: string[] = [];
  for (const f of v.fields) {
    const parts = isObject(f) && f.section !== undefined ? [f.section, f] : [f];
    if (!parts.every(named)) return null;
    const ref = parts.map(x => (opPart(x.label) ? x.label : x.id)).join('/');
    const byId = parts.some(x => x.label && !opPart(x.label));
    names.push(byId ? `${ref}  [${parts.map(x => x.label).filter(Boolean).join('/')}]` : ref);
  }
  return names;
}

/** A bare version, at least 2.18.0: the version, or `program/old`; null when op gave no bare version. */
function opVersion(io, pin, p) {
  const v = opCall(io, pin, ['--version'], allowEnv(io, p, undefined, ONEPASS), { keepOut: true });
  const m = v.ok ? /^(\d+)\.(\d+)\.(\d+)([0-9A-Za-z.+-]*)$/.exec(v.stdout.trim()) : null;
  if (!m) return null;
  const n = m.slice(1, 4).map(Number);
  const i = n.findIndex((x, k) => x !== OP_MIN[k]);
  if (i >= 0 && n[i] < OP_MIN[i]) refuse('program/old');
  return m[0];
}

/** The words of 1Password's refusals for the ids that name the manager. */
const OP_WORDS = Object.freeze({
  reasons: Object.freeze({
    cloud: 'a cloud session keeps no 1Password token',
    'token/shape': 'that is not a 1Password service account token (ops_<token>)',
    'pass-cli/missing': 'op was not found, did not print a bare version (such as 2.30.0), or setup has not run',
    'pass-cli/moved': 'op is no longer at the path setup saved: an update or a reinstall moved it',
    'pass-cli/name': 'that program is not op (on Windows, op.exe)',
    'pass-cli/here': 'the op found is inside the working folder: run setup from another folder, or give --program with the full path of the one you installed',
    login: "the service account doesn't answer: its token may have expired or been revoked, or its rate limit is used up",
    reason: 'a reason is required: one line, 1 to 300 printable characters, with no op:// or pass:// in it',
    secret: 'each --secret is NAME=op://<vault>/<item>/[<section>/]<field>, each part letters, digits, spaces, dots, underscores or dashes, not starting with a dash, with a name in capitals and digits not starting PROTON_PASS_, OP_, NODE_, LD_, DYLD_, OPENSSL_, LC_ or XDG_ and not one signet sets or strips, each name once',
    'secret/env': 'a variable in the environment holds op:// or pass://; unset it, and pass references with --secret only',
    command: 'the command was not found on PATH, is op or pass-cli, or holds op:// or pass://',
    list: 'op could not list',
    'list/shape': "op's list output was not the expected shape, so it is withheld",
    'program/old': 'op is older than 2.18.0, the first version with service accounts',
  }),
  next: Object.freeze({
    'token/shape': "NEXT: copy the service account's token from 1Password again, whole, and paste it at setup's prompt.",
    'token/missing': `NEXT: the owner runs ${SIGNET} setup --provider <p> in their own terminal with the service account's token; then run again.`,
    'pass-cli/missing': `NEXT: the owner runs ${SIGNET} setup --provider <p> again, with --program <path> if op is not on PATH.`,
    'pass-cli/moved': `NEXT: the owner runs ${SIGNET} setup --provider <p> --manager 1password --program <path> in their own terminal, naming the program where it is now, or its installer's link; docs/signet.md lists them.`,
    'pass-cli/name': 'NEXT: give --program the full path of op itself (op.exe on Windows), not a wrapper or another program.',
    'pass-cli/here': 'NEXT: run setup from a folder outside every repo, or give --program with the full path of the op you installed.',
    login: 'NEXT: the owner checks the service account in 1Password, or waits out its rate limit (op service-account ratelimit), and runs setup again if its token changed.',
    reason: 'NEXT: give --reason one line saying why the secret is needed, 1 to 300 printable characters with no op:// or pass://, and run again.',
    secret: 'NEXT: write each --secret as NAME=op://<vault>/<item>/[<section>/]<field>; give a vault, item, section or field whose name has other characters by its ID, which list prints for items. The name in capitals and digits, not starting PROTON_PASS_, OP_, NODE_, LD_, DYLD_, OPENSSL_, LC_ or XDG_, not PATH, HOME or another name signet sets or strips, each name once.',
    'secret/env': 'NEXT: unset the variable that holds op:// or pass://, pass the reference with --secret, and run again.',
    command: 'NEXT: name a program on PATH after `--`, not op or pass-cli, with no op:// or pass:// in its arguments; pass references with --secret.',
    'list/shape': 'NEXT: op may have changed its output. Tell the owner; name the secret by its reference with run instead.',
    'program/old': 'NEXT: the owner updates op to 2.18.0 or later, then runs setup again.',
  }),
});

/** 1Password, with one read-only service account per provider. */
const ONEPASS = Object.freeze({
  id: '1password',
  label: '1Password',
  program: 'op',
  programs: OP_NAMES,
  scheme: 'op://',
  checkRef: opRef,
  checkPart: opPart,
  checkToken: opToken,
  forbidden: OP_FORBIDDEN_ARGS,
  checkArgs: opCheckArgs,
  baseEnv: opBaseEnv,
  strip: stripped,
  pinName: opPinName,
  version: opVersion,
  ready: async (io: any, p: string, pin: any) => {
    if (!opWhoami(io, p, pin)) refuse('login');
  },
  open: opWhoami,
  activate: opWhoami,
  // A service account has no session: setup again only replaces the token.
  retire: () => undefined,
  call: opCall,
  runArgs: (shim: string[]) => ['run', '--', ...shim],
  listArgs: (vault: string | undefined) => (vault === undefined ? ['vault', 'list', '--format', 'json'] : ['item', 'list', '--vault', vault, '--format', 'json']),
  listRows: opRows,
  itemArgs: (vault: string, item: string) => ['item', 'get', item, '--vault', vault, '--format', 'json'],
  fieldNames: opFieldNames,
  forget: opForget,
  tokenEnv: opTokenEnv,
  // op.json once no provider holds a 1Password token: a part-failed forget may have left it.
  leftover: opPinLeft,
  revoke: 'revoking the service account is yours, in 1Password',
  targets: Object.freeze({ token: opTokenTarget, pinFile: opPinFile, folder: opConfigDir }),
  words: OP_WORDS,
});

/** The managers signet can run, keyed by the `password-manager` setting's value. */
export const BACKENDS = Object.freeze({ 'proton-pass': PROTON, '1password': ONEPASS });
/** A password manager's row: either backend, so a call that takes one is checked against both. */
type Backend = typeof PROTON | typeof ONEPASS;

/** The configuration file, under the account record's home. */
export const configFile = (io: any) => join(io.home, '.pact', 'config.json');

/**
 * The backend the setting names, setup's default: a missing file, unreadable JSON or no setting is Proton
 * Pass; any other value refuses `manager`.
 */
export function managerOf(io: any) {
  let doc;
  try {
    doc = JSON.parse(io.fs.readFileSync(configFile(io), 'utf8'));
  } catch {
    return PROTON;
  }
  const value = isObject(doc) && isObject(doc.settings) ? doc.settings['password-manager'] : undefined;
  if (value === undefined) return PROTON;
  if (typeof value !== 'string' || !Object.hasOwn(BACKENDS, value)) return refuse('manager');
  return BACKENDS[value as keyof typeof BACKENDS];
}

/**
 * The words for a refusal raised before the provider's manager is known, and forget's closing line when no manager held
 * anything: the setting's row, else Proton Pass's. It never refuses.
 */
function wordsRow(io: any): Backend {
  try {
    return io.fs ? managerOf(io) : PROTON;
  } catch {
    return PROTON;
  }
}

// ---------------------------------------------------------------- command line

const FLAGS = Object.freeze({
  setup: ['--provider', '--manager', '--store', '--program', '--pass-cli'],
  run: ['--provider', '--reason', '--secret'],
  list: ['--provider', '--reason', '--vault', '--item'],
  status: ['--provider'],
  forget: ['--provider'],
  help: [],
});

/** The arguments as { mode, flags, secrets, command }, or a usage refusal. Each flag once but --secret; a value never starts with a dash. */
export function parseArgs(argv) {
  const [mode, ...tail] = argv;
  if (typeof mode !== 'string' || !Object.hasOwn(FLAGS, mode)) return refuse('mode');
  const flags: Record<string, string> = {};
  const secrets = [];
  let command: string[] | null = null;
  for (const t of readArgs(tail, Object.fromEntries(FLAGS[mode].map(f => [f.slice(2), 'string'])), { rest: mode === 'run' })) {
    if ('rest' in t) command = t.rest;
    else if (!('name' in t)) return refuse('usage');
    // A value never starts with a dash, so no flag is ever taken for one.
    else if (typeof t.value !== 'string' || t.value === '' || t.value.startsWith('-')) return refuse('usage');
    else if (t.name === 'secret') secrets.push(t.value);
    else if (Object.hasOwn(flags, `--${t.name}`)) return refuse('usage');
    else flags[`--${t.name}`] = t.value;
  }
  if (mode === 'help') return { mode, flags, secrets, command: [] };
  // status alone may leave out the provider, to list the providers set up.
  if (!Object.hasOwn(flags, '--provider') ? mode !== 'status' : !providerName(flags['--provider'])) return refuse('provider');
  // A manager is one of BACKENDS' own keys, so `constructor` is no manager.
  if (flags['--manager'] !== undefined && !Object.hasOwn(BACKENDS, flags['--manager'])) return refuse('usage');
  if (mode === 'run' && command === null) return refuse('usage');
  if (flags['--item'] !== undefined && flags['--vault'] === undefined) return refuse('usage');
  if (flags['--store'] !== undefined && flags['--store'] !== 'file') return refuse('usage');
  // --pass-cli is --program's old name: one of the two, never both.
  if (flags['--program'] !== undefined && flags['--pass-cli'] !== undefined) return refuse('usage');
  return { mode, flags, secrets, command: command ?? [] };
}

/** Run one command line; returns the exit status. Every refusal ends as one fixed line. */
export async function main(argv, io = realIo()) {
  io.secrets ??= new Set();
  const mode = argv[0];
  let b: any;
  try {
    if (mode === '--child') return await child(io, argv.slice(1));
    const { flags, secrets, command } = parseArgs(argv);
    if (mode === 'help') {
      // One text for both managers, whatever the setting.
      io.out(`${HELP}\n`);
      return 0;
    }
    const p = flags['--provider'];
    // A cloud sandbox keeps no token: refused before any store call, spawn or file read.
    if (mode === 'setup' && (envGet(io.env, 'CLAUDE_CODE_REMOTE') ?? '') !== '') refuse('cloud');
    // Node reads NODE_DEBUG at start, and its child_process debug output prints each spawn's environment, the
    // login's token included, to stderr where no masking reaches (PACT-235 Test round 2,
    // data-lens F1). signet can't turn it off once running, so it refuses before any store call or spawn.
    // Attacker: a session's mistake.
    if (Object.entries(io.env ?? {}).some(([k, v]) => k.toUpperCase() === 'NODE_DEBUG' && typeof v === 'string' && v !== '')) refuse('node-debug');
    needPlatform(io);
    // The setting is setup's default manager only: --manager skips it, and a value no row has
    // refuses setup alone. Every other mode reads the provider's manager from the store.
    if (mode === 'setup') b = flags['--manager'] !== undefined ? BACKENDS[flags['--manager'] as keyof typeof BACKENDS] : managerOf(io);
    io.credStore ??= makeStore(io, { namespace: NS });
    // --pass-cli is Proton's old name for --program: with 1Password it is a usage slip.
    if (mode === 'setup' && b !== PROTON && flags['--pass-cli'] !== undefined) refuse('usage');
    if (mode === 'run' || mode === 'list') {
      // What the caller typed is checked before the store is read for the provider's manager: a pass:// or op://
      // value in the reason, the command or the environment refuses with no store call.
      checkReason(flags['--reason']);
      if (mode === 'run') {
        if (command.length === 0 || command.some(w => ANY_REF.test(w))) refuse('command');
        if (Object.values(io.env ?? {}).some(v => typeof v === 'string' && ANY_REF.test(v))) refuse('secret/env');
      }
      b = providerManager(io, p);
    }
    if (mode === 'setup') {
      await setup(io, p, b, { store: flags['--store'], passCli: flags['--program'] ?? flags['--pass-cli'] });
      return 0;
    }
    if (mode === 'run') return await run(io, p, b, { reason: flags['--reason'], secrets, command });
    if (mode === 'list') {
      await list(io, p, b, { reason: flags['--reason'], vault: flags['--vault'], item: flags['--item'] });
      return 0;
    }
    if (mode === 'forget') {
      forget(io, p, wordsRow(io));
      return 0;
    }
    status(io, p);
    return 0;
  } catch (e) {
    const id = e instanceof Refusal && Object.hasOwn(REASONS, e.id) ? e.id : 'refused';
    try {
      for (const line of refusalLines(id, b ?? wordsRow(io))) say(io, line, 'err');
    } catch {
      // nothing more to say
    }
    if (mode === 'run' || mode === '--child') return 125;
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
