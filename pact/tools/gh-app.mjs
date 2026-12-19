#!/usr/bin/env node
// The GitHub App helper (#599, T1). While an app is pinned, a session's
// writes to GitHub go out as the provider's own GitHub App, with tokens minted
// without a prompt from a key kept in the platform's secret store: Windows
// Credential Manager, the macOS Keychain, or a Secret Service on Linux and WSL
// (such as gnome-keyring). On Linux, setup --store file keeps it in a folder
// only the owner can read instead, ~/.local/share/the-pact-gh-app.
// Setup keeps no key in a cloud session.
//
//   node gh-app.mjs setup --provider <p> --app-id <n> --key <downloaded .pem> [--store file]
//   node gh-app.mjs git-credential --provider <p> get|store|erase
//   node gh-app.mjs git --provider <p> -- <git args>
//   node gh-app.mjs gh --provider <p> -R <owner>/<name> -- <gh args>
//   node gh-app.mjs gh --provider <p> --shim -- <gh args>
//   node gh-app.mjs status --provider <p> [--repo <folder>]
//   node gh-app.mjs forget --provider <p>
//   node gh-app.mjs refresh --provider <p>
//
// setup writes the absolute path of the Node it runs under into the gitconfig's
// helper line; after a Node upgrade or move, run refresh under the new Node: it
// checks the pin and rewrites that gitconfig from the pin and the stored key, and
// makes no new key. It also revokes the provider's cached tokens, so run it after
// changing an app's permissions. Setup deletes the downloaded key when it succeeds,
// so running setup again needs a new private key from the app's GitHub page.
//
// setup and refresh also record the real gh, found on PATH, in
// ~/.pact/gh-path.json, and print its path. Every gh this helper runs is that
// recorded file, never a gh found by name: gh mode in the caller's folder, and
// the owner's own reads (the pin check, setup's login read) from an empty folder
// without GH_CONFIG_DIR or any PACT_GH_* variable. After moving or upgrading gh,
// run refresh.
//
// gh mode has two entries. With -R before `--`, it runs gh with the `gh` set for
// that repo: the installation's own grant, less NEVER. With --shim, the entry a `gh` shim calls (shimText), the
// repo comes from -R/--repo in gh's own arguments, then GH_REPO, then, for a
// read only, the folder's origin, read from .git as plain text; a read gets the
// read-only `gh-read` set and a write the `gh` set, and gh reads the caller's
// standard input. A read with no repo named and no .git up the caller's folders
// takes the public-read token below and runs with no GH_REPO. Otherwise gh runs with
// GH_REPO set to that repo and PACT_GH_SHIM set, and a gh entered with
// PACT_GH_SHIM already set is refused, so the shim never loops. Through the shim,
// gh's local commands (--version, --help, -h, help, completion, extension list,
// alias list, config list, config get not naming oauth_token, and auth status
// with no -t) run the recorded gh with no token, on ~/.pact/gh-config and the
// four token keys empty whatever the caller set; every other auth, config, alias
// or extension command is refused (shimLocal). With -R, those four groups and a
// leading flag are refused. In both entries a
// CI watch polling more often than once a minute is refused (pollsTooFast), and
// each run that starts gh is counted in ~/.pact/gh-app-calls.json (countCall).
//
// A token is minted for any repo an installation of the pinned app covers,
// whoever owns it. Where none covers the repo, git-credential answers with the
// owner's own credential (git credential fill under the owner's normal config).
// In gh mode, a shim read there runs as the app with a `metadata: read` token
// narrowed to one repo of the pinned owner's installation (mintPublicRead), so it
// sees what the app sees. That repo is found once, by a short-lived
// installation-wide `metadata: read` token revoked straight after. A write there,
// and any call through -R, is refused.
// The bot stays the commit author.
//
// <p> is claude, codex or antigravity. No mode prints an app token: mintToken is a
// module export only, and git-credential get answers git on git's own pipe, which
// is also where it relays the owner's own credential for a repo the app isn't on.
// gh mode withholds an output line that holds the token, which catches accidents
// only: gh can print the token in another form (`--jq 'env.GH_TOKEN|@base64'`).
// The bound is the token itself, narrowed to one repo and its set.
// Every mode catches every error at its top level and prints one fixed
// reason line, never an error's message, a stack or JSON it failed to parse.
// Exit codes: 0 done (a refused git-credential call too), 1 refused or
// failed, 2 a usage fault.
//
// Node 24 or later, ESM, node: built-ins only. Every side effect goes through
// one `io` object (platform, fetch, credStore, spawn, now, fs, env, cwd, stdin,
// out, err), so a test injects fakes and the suite runs on every platform.
// Paths are this machine's (its separator and PATH delimiter), whatever
// io.platform says; io.platform picks the store and the gh file's name.
// Importing this file does nothing; main runs only when this file is the entry
// script. The only network host is https://api.github.com. Windows, macOS and
// Linux only.

import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { accessSync, closeSync, constants, existsSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, parse, posix, resolve, sep, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Refusal, cleanEnv, envGet, keyFolder, keyFolderInUse, makeBackend, makeRun, makeStore, tidyKeyFolder } from './keystore.mjs';

export const PROVIDERS = Object.freeze(['claude', 'codex', 'antigravity']);
const API = 'https://api.github.com';
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38})$/;
const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;
// An installation token is opaque: the stateless ghs_APPID_JWT format is about 520 characters with dots, the older one 40.
const TOKEN_RE = /^[A-Za-z0-9_.-]{20,2048}$/;
const SKEW_MS = 5 * 60 * 1000;
// How long "the app is not installed on this repo" is remembered, so each git call on such a repo makes no API call.
export const NONE_TTL_MS = 10 * 60 * 1000;
// Set on the git that answers for the owner, so a helper chain that leads back here ends at once.
export const FALLBACK_ENV = 'PACT_GH_APP_OWNER_FALLBACK';
// The fixed sets: each asks for the same permissions whatever the app holds.
export const SETS = Object.freeze({
  git: Object.freeze({ contents: 'write', workflows: 'write' }),
  post: Object.freeze({ issues: 'write', pull_requests: 'write' }),
  // To open a pull request on a private repo, GitHub needs a token that can read the branch.
  'pull-request': Object.freeze({ contents: 'read', issues: 'write', pull_requests: 'write' }),
});
// The sets built from the installation's own grant (installationSet): gh at each key's held level, gh-read (a read
// through the shim) at read, so a write misread as a read fails at GitHub.
const INSTALLATION_SETS = Object.freeze(['gh', 'gh-read']);
// Keys no gh or gh-read token asks for, whatever the owner grants the app: each would let a session steered by outside
// text switch off a GitHub control, leave a route out that outlives the token, read secret values, or reach past the one
// repo (docs/agent-identity.md). A deny list: a key GitHub adds later reaches sessions once granted, until it is named here.
const NEVER = Object.freeze(['administration', 'repository_hooks', 'environments', 'secrets', 'dependabot_secrets', 'codespaces_secrets', 'repository_advisories', 'secret_scanning_alerts', 'actions_variables', 'members', 'team_discussions', 'custom_properties_for_organizations']);
const NEVER_PREFIXES = Object.freeze(['organization_', 'enterprise_']);
// Keys a gh token asks for at read at most: at write a session could post a passing check or status that the
// main ruleset's required checks would take.
const READ_CAP = Object.freeze(['checks', 'statuses']);
// Keys GitHub grants only at write: a read asks for none of them.
const WRITE_ONLY = Object.freeze(['workflows', 'profile']);
const PERMISSION_KEY_RE = /^[a-z][a-z0-9_]{0,63}$/;
const PERMISSION_LEVELS = Object.freeze(['read', 'write', 'admin']);
const GH_FORBIDDEN_FIRST = new Set(['auth', 'extension', 'extensions', 'ext', 'alias', 'config']);

// ---------------------------------------------------------------- reasons

/** The fixed words a refusal can print. A refusal carries an id from here, never a message. */
export const REASONS = Object.freeze({
  usage: 'usage: see the header of gh-app.mjs',
  platform: 'this helper runs on Windows, macOS and Linux only',
  provider: 'the provider is not claude, codex or antigravity',
  'pin/missing': 'there is no pin file, or it is not the pinned shape',
  'pin/unpinned': 'that provider is not pinned',
  'pin/check': "the pin does not match GitHub's records",
  'owner/unavailable': 'your gh login could not be read; run gh auth status',
  'pin/unavailable': "the pin check could not run; nothing was posted as the owner",
  'pin/owner': 'the pinned owner differs from the owner of this login',
  'repo/shape': 'the repository is not <owner>/<name>',
  'repo/needed': 'a gh write needs -R <owner>/<name> or GH_REPO',
  'repo/unknown': "the repository could not be read from this folder's origin; pass -R <owner>/<name>",
  'gh/unrecorded': 'no usable gh is recorded in ~/.pact/gh-path.json; with the real gh on PATH, run node "$HOME/.pact/tools/gh-app.mjs" refresh --provider <p>',
  'gh/loop': 'gh was called from inside gh-app.mjs gh (PACT_GH_SHIM is set); a nested gh is refused',
  'install/owner': "the app's installation is not on the pinned owner's account, or is not the pinned app's",
  'install/none': 'the app is not installed on that repository',
  'key/missing': 'the provider has no key',
  'key/not-rsa': 'the key is not an RSA key of 2048 bits or more',
  'key/read': 'the key file could not be read',
  tls: 'certificate checks are switched off in the environment',
  net: 'GitHub could not be reached or refused the call (the app may not be installed on your account)',
  shape: 'GitHub answered with something that is not the expected shape',
  store: 'the credential store failed',
  'store/none': 'no secret store answers here: start a Secret Service (such as gnome-keyring), or run setup with --store file to keep the key in a file only you can read',
  'store/file': 'a key folder is in use at ~/.local/share/the-pact-gh-app: run setup with --store file to keep the key there, or forget every provider to move it',
  cloud: 'a cloud session keeps no app key',
  app: 'the app does not match: its id or owner is not the one named, or it subscribes to an event',
  gitconfig: 'the gitconfig could not be written or did not read back as expected',
  git: 'git failed',
  'git/override': 'that git option, subcommand or config write is not allowed through gh-app.mjs git',
  left: 'the key and tokens are gone, but the pin entry in ~/.pact/github.json or the file ~/.pact/gh-app-<provider>.gitconfig could not be removed; remove it yourself, then run forget again',
  settings: "the settings env points at this provider's gitconfig, or the settings file cannot be read as settings; remove that setting or fix the file, and apply first",
  mode: 'unknown mode',
  gh: 'that gh command is not allowed here',
  'gh/local': "through the shim, that gh auth, config, alias or extension command would change who gh acts as, change gh's config, run an extension, or print a credential",
  'gh/poll': "a CI watch with no --interval, or one under 60 or not a whole number of seconds, polls GitHub fast enough to spend the app's shared hourly quota",
  refused: 'refused',
});

const HELPER = 'node "$HOME/.pact/tools/gh-app.mjs"';

/**
 * The next step each refusal names (PACT-209), printed as a `NEXT:` line straight after the reason line: fixed
 * words, one per id in REASONS, so no refusal leaves a session guessing. A test holds the two tables to the same ids.
 */
export const NEXT = Object.freeze({
  usage: 'NEXT: the modes and their options are in the header of gh-app.mjs; fix the command line and run again.',
  platform: 'NEXT: run it on Windows, macOS or Linux, or post as the owner through the poster with the agent-identity switch off.',
  provider: 'NEXT: give --provider claude, codex or antigravity, the harness this session runs in, and run again.',
  'pin/missing': 'NEXT: ~/.pact/github.json is written by setup alone. Tell the owner: setup pins the app, and a hand-edited pin file needs setup again.',
  'pin/unpinned': `NEXT: run ${HELPER} status --provider <p> for each provider to see which is pinned and use that one; to pin another, the owner runs setup.`,
  'pin/check': `NEXT: nothing was sent. Run ${HELPER} status --provider <p> and tell the owner what it prints; the app on GitHub and the pin must match again before anything posts.`,
  'owner/unavailable': 'NEXT: run gh auth status; sign gh in as the owner (the owner does, in their own terminal), then run again.',
  'pin/unavailable': 'NEXT: GitHub could not be asked, so nothing was sent. Run again once GitHub answers; if it keeps failing, tell the owner, and post nothing.',
  'pin/owner': 'NEXT: gh is signed in as someone other than the pinned owner. The owner signs gh in as themselves, or runs setup again for this account.',
  'repo/shape': 'NEXT: give the repository as <owner>/<name>, with no URL, path or .git, and run again.',
  'repo/needed': 'NEXT: add -R <owner>/<name> before `--`, or set GH_REPO, and run again.',
  'repo/unknown': 'NEXT: pass -R <owner>/<name> before `--` and run again.',
  'gh/unrecorded': `NEXT: with the real gh on PATH, run ${HELPER} refresh --provider <p>, then run again.`,
  'gh/loop': 'NEXT: call gh-app.mjs gh from the session itself, never from inside a gh it ran (an extension or alias); run the inner command as its own call.',
  'install/owner': "NEXT: install the pinned app on the pinned owner's account, from the app's GitHub page, or tell the owner; then run again.",
  'install/none': "NEXT: install the app on this repository from the app's GitHub page (the owner does), or post as the owner through the poster.",
  'key/missing': `NEXT: the owner runs setup for this provider with a new private key from the app's GitHub page; until then, run ${HELPER} status --provider <p> to see what is pinned.`,
  'key/not-rsa': "NEXT: download a new private key from the app's GitHub page (an RSA key, as GitHub makes them) and run setup with it.",
  'key/read': 'NEXT: give --key the full path of the downloaded .pem file, one this account may read, and run setup again.',
  tls: 'NEXT: unset NODE_TLS_REJECT_UNAUTHORIZED, GIT_SSL_NO_VERIFY and any other setting that turns certificate checks off, then run again.',
  net: `NEXT: check that GitHub answers and that the app is installed on the account; run ${HELPER} status --provider <p>, then run again.`,
  shape: 'NEXT: run again; if GitHub keeps answering this way, tell the owner, and post nothing.',
  store: `NEXT: run ${HELPER} status --provider <p>; if the store still fails, tell the owner, whose own terminal may unlock it.`,
  'store/none': 'NEXT: start a Secret Service (such as gnome-keyring), or run setup with --store file, then run again.',
  'store/file': 'NEXT: run setup with --store file, or forget every provider first, then run setup again.',
  cloud: 'NEXT: run setup on the owner\'s own computer; a cloud session posts through its starter or as the owner.',
  app: "NEXT: check that --app-id is the app's id from its GitHub page, that the app is yours, and that its webhook is off; then run setup again.",
  gitconfig: `NEXT: check that ~/.pact may be written, then run ${HELPER} refresh --provider <p>.`,
  git: 'NEXT: check that git runs (git --version), then run again; if it still fails, tell the owner.',
  'git/override': 'NEXT: drop the config override, credential subcommand, execution option or git config write and run the git command again.',
  left: 'NEXT: remove the file or pin entry the line above names, then run forget again.',
  settings: "NEXT: remove that setting from the settings file, or fix the file so it reads as settings, then run the pact's dry run and show it to the owner, who applies it.",
  mode: 'NEXT: the modes are setup, git-credential, git, gh, status, forget and refresh; the header of gh-app.mjs has their options.',
  gh: 'NEXT: the gh commands this helper runs are listed in its header; run another way, such as through the poster, or ask the owner.',
  'gh/local': `NEXT: gh auth status, gh config list, gh config get <key> (not oauth_token), gh alias list and gh extension list run through the shim; for the app's login run ${HELPER} status --provider <p>; anything else is the owner's, in their own terminal.`,
  'gh/poll': "NEXT: wait for the Brigade pane's PR note, or rerun with --interval 60 (or more).",
  refused: `NEXT: run ${HELPER} status --provider <p> and follow its lines; if that doesn't clear it, tell the owner.`,
});

/** The lines a refusal prints on stderr: the reason, then its next step. @param {string} id @returns {string[]} */
export const refusalLines = id => {
  const key = /** @type {keyof typeof REASONS} */ (Object.hasOwn(REASONS, id) ? id : 'refused');
  return [`gh-app: ${REASONS[key]}`, NEXT[key]];
};

// The key store's refusal (keystore.mjs): its ids, store and platform, are in REASONS too. cleanEnv stays
// gh-app's export as before the lift: the poster cleans its gh calls' environment with it.
export { Refusal, cleanEnv };
const refuse = id => {
  throw new Refusal(Object.hasOwn(REASONS, id) ? id : 'refused');
};

/** The key store's backend for gh-app's namespace, picked by platform, with no namespace check (realIo adds it). */
export const makeCredStore = io => makeBackend(io, 'gh-app');
const NS = 'gh-app';

// ---------------------------------------------------------------- io

/**
 * The real io. A test passes its own, with only what it fakes.
 * @param {Record<string, any>} [overrides]
 * @returns {Record<string, any>}
 */
export function realIo(overrides = {}) {
  /** @type {Record<string, any>} */
  const io = {
    platform: process.platform,
    env: { ...process.env },
    home: homedir(),
    cwd: process.cwd(),
    tmp: tmpdir(),
    execPath: process.execPath,
    now: () => Date.now(),
    fetch: (/** @type {Parameters<typeof fetch>} */ ...a) => fetch(...a),
    spawn: (file, args, opts) => spawnSync(file, args, opts),
    fs: { readFileSync, writeFileSync, renameSync, unlinkSync, existsSync, mkdirSync, mkdtempSync, rmSync, lstatSync, openSync, writeSync, fsyncSync, closeSync, readdirSync, rmdirSync, statSync, accessSync, realpathSync, readSync },
    stdin: () => {
      try {
        return readFileSync(0, 'utf8');
      } catch {
        return '';
      }
    },
    out: s => process.stdout.write(s),
    err: s => process.stderr.write(s),
    ...overrides,
  };
  io.secrets ??= new Set();
  io.credStore ??= makeStore(io, { namespace: NS });
  return io;
}

/** Remember a value that must never be printed or written. */
function guard(io, ...values) {
  for (const v of values) if (typeof v === 'string' && v.length >= 8) io.secrets.add(v);
}
const holdsSecret = (io, text) => [...io.secrets].some(s => text.includes(s));

/** One line out, unless it holds a secret this run saw. */
function say(io, line, stream = 'out') {
  const text = String(line);
  io[stream](`${holdsSecret(io, text) ? '(withheld)' : text}\n`);
}

const keyTarget = p => `the-pact/gh-app/${p}/key`;
const tokenPrefix = p => `the-pact/gh-app/${p}/token/`;
const tokenTarget = (p, owner, name, set) => `${tokenPrefix(p)}${owner.toLowerCase()}/${name.toLowerCase()}/${set}`;

// ---------------------------------------------------------------- shapes

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = v => Number.isSafeInteger(v) && v > 0;
const sameLogin = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
const sameKeys = (o, keys) => isObject(o) && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));

/** A JSON answer, or a refusal; never the parse error, which would quote the answer. */
function parseJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    return refuse('shape');
  }
}

/** { owner, name } for "<owner>/<name>", or a refusal. A trailing .git is dropped when `git` is set. */
export function parseRepo(s, git = false) {
  const m = typeof s === 'string' ? /^([^/]+)\/([^/]+)$/.exec(s) : null;
  if (!m) return refuse('repo/shape');
  let name = m[2];
  if (git && name.endsWith('.git')) name = name.slice(0, -4);
  if (!LOGIN_RE.test(m[1]) || !NAME_RE.test(name) || name === '.' || name === '..') return refuse('repo/shape');
  return { owner: m[1], name };
}

// ---------------------------------------------------------------- the pin file

/** Where the pin file and a provider's gitconfig live under `home`. */
export const pinPath = home => join(home, '.pact', 'github.json');
export const gitconfigPath = (home, p) => join(home, '.pact', `gh-app-${p}.gitconfig`);
export const settingsPath = home => join(home, '.claude', 'settings.json');
export const helperPath = home => `${home.replaceAll('\\', '/')}/.pact/tools/gh-app.mjs`;

/** The pin file's parsed, checked shape, or a refusal. Exactly these fields; nothing is looked up. */
export function readPin(io) {
  let text;
  try {
    text = io.fs.readFileSync(pinPath(io.home), 'utf8');
  } catch {
    return refuse('pin/missing');
  }
  let pin;
  try {
    pin = JSON.parse(text);
  } catch {
    return refuse('pin/missing');
  }
  if (!sameKeys(pin, ['owner', 'apps']) || !sameKeys(pin.owner, ['login', 'id']) || !LOGIN_RE.test(pin.owner.login ?? '') || !isId(pin.owner.id) || !isObject(pin.apps)) return refuse('pin/missing');
  for (const [p, a] of Object.entries(pin.apps)) {
    if (!PROVIDERS.includes(p) || !sameKeys(a, ['app_id', 'slug', 'bot_login', 'bot_id'])) return refuse('pin/missing');
    if (!isId(a.app_id) || !isId(a.bot_id) || typeof a.slug !== 'string' || !SLUG_RE.test(a.slug) || a.bot_login !== `${a.slug}[bot]`) return refuse('pin/missing');
  }
  return pin;
}

// ---------------------------------------------------------------- the recorded gh

/** The file a shim's folder holds, so the search for the real gh skips that folder and a recorded gh there is refused. */
export const SHIM_MARKER = '.pact-gh-shim';
/** gh's config with the placeholder login (T0's text), which GH_CONFIG_DIR names while the gh environment is installed; the install writes the same (a test keeps them equal). */
export const GH_PLACEHOLDER_HOSTS = 'github.com:\n    user: pact-no-login\n    oauth_token: pact-no-login\n    git_protocol: https\n';
const GH_TOKEN_KEYS = Object.freeze(['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']);
/** Where setup and refresh record the real gh: exactly { "gh": "<absolute path>" }, under 4 KiB. */
export const ghPathFile = home => join(home, '.pact', 'gh-path.json');
const GH_PATH_MAX = 4096;

/** An absolute path on this machine: on Windows with its drive or share, never one relative to the current drive. */
const fullPath = p => typeof p === 'string' && isAbsolute(p) && (sep === '/' || /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/])/.test(p));

/** A path's real form, links resolved; throws where it can't be read. */
const realpath = (io, p) => (io.fs.realpathSync.native ?? io.fs.realpathSync)(p);

/**
 * Whether a folder is the working folder or inside it, by real path, case ignored on Windows and macOS
 * (signet's rule). A working folder that is home or a drive's root is the owner's own: nothing is inside it.
 */
function insideHere(io, dir) {
  const real = p => {
    try {
      return realpath(io, p);
    } catch {
      return resolve(p);
    }
  };
  if (typeof io.cwd !== 'string' || io.cwd === '') return false;
  const fold = s => (io.platform === 'win32' || io.platform === 'darwin' ? s.toLowerCase() : s);
  const trim = s => s.replace(/[\\/]+$/, '');
  const here = fold(trim(real(io.cwd)));
  if (here === '' || here === fold(trim(real(io.home))) || here === fold(trim(parse(here).root))) return false;
  const d = fold(trim(real(dir)));
  return d === here || (d.startsWith(here) && /^[\\/]/.test(d.slice(here.length)));
}

/** Whether a folder holds the shim's marker; a folder that can't be looked in counts as one. */
function hasMarker(io, dir) {
  try {
    io.fs.lstatSync(join(dir, SHIM_MARKER));
    return true;
  } catch (e) {
    return e?.code !== 'ENOENT';
  }
}

/** Whether `p` can stand as the recorded gh: its real path, a regular file (gh.exe on Windows), outside a marker folder. */
function usableGh(io, p) {
  if (!fullPath(p) || (io.platform === 'win32' && !/\.exe$/i.test(p))) return false;
  try {
    const st = io.fs.lstatSync(p);
    if (st.isSymbolicLink() || !st.isFile() || realpath(io, p) !== p) return false;
  } catch {
    return false;
  }
  return !hasMarker(io, dirname(p));
}

/**
 * The real gh on PATH, as setup and refresh record it, or null. PATH is read in
 * any letter case; an empty or relative entry, a folder inside the working
 * folder and a shim's marker folder are skipped. Windows takes gh.exe only,
 * never a .cmd, .bat or .ps1; elsewhere gh must be executable. The answer is
 * the file's real path.
 */
export function findGh(io) {
  const win = io.platform === 'win32';
  for (const d of (envGet(io.env, 'PATH') ?? '').split(delimiter)) {
    if (!fullPath(d) || insideHere(io, d) || hasMarker(io, d)) continue;
    const p = join(d, win ? 'gh.exe' : 'gh');
    let real;
    try {
      if (!io.fs.statSync(p).isFile()) continue;
      // On Windows, X_OK is only an existence check.
      if (!win) io.fs.accessSync(p, constants.X_OK);
      real = realpath(io, p);
    } catch {
      continue;
    }
    if (!insideHere(io, dirname(real)) && usableGh(io, real)) return real;
  }
  return null;
}

/** The recorded gh, checked again on every use, or refused gh/unrecorded. */
export function recordedGh(io) {
  let v;
  try {
    const text = io.fs.readFileSync(ghPathFile(io.home), 'utf8');
    v = Buffer.byteLength(text) < GH_PATH_MAX ? JSON.parse(text) : null;
  } catch {
    v = null;
  }
  if (!sameKeys(v, ['gh']) || typeof v.gh !== 'string' || !usableGh(io, v.gh)) return refuse('gh/unrecorded');
  return v.gh;
}

/** Record the real gh for setup and refresh; a failed write is refused gh/unrecorded. */
function writeGhPath(io, gh) {
  try {
    writeText(io, ghPathFile(io.home), `${JSON.stringify({ gh })}\n`);
  } catch {
    refuse('gh/unrecorded');
  }
}

/** The owner calls' environment: cleanEnv without GH_CONFIG_DIR or any PACT_GH_* key, in any letter case, then `extra`. */
export function ownerEnv(env, extra = {}) {
  const out = cleanEnv(env);
  for (const k of Object.keys(out)) if (k.toUpperCase() === 'GH_CONFIG_DIR' || k.toUpperCase().startsWith('PACT_GH_')) delete out[k];
  return { ...out, ...extra };
}

/** One read as the owner's own gh login, by the recorded gh's `gh api <path>`: no token in this process, and the keys it compares only. */
function ownerRead(io, gh, path) {
  const r = makeRun(io)(gh, ['api', '--hostname', 'github.com', '--method', 'GET', path], { env: ownerEnv(io.env) });
  if (!r.ok) return refuse('pin/unavailable');
  const v = parseJson(r.stdout);
  return isObject(v) ? v : refuse('shape');
}

/**
 * The pin checks: the app's public record against the pin (id, owner,
 * no event), the bot's login, id and type, and the owner's own login and id.
 * The app's permissions are not compared: they are the owner's to change, each
 * token asks for its own set, and GitHub grants none the app lacks. A mismatch
 * or a check that cannot run refuses, and never falls back to the owner. mintToken runs this when the cache misses, so a
 * cached token is reused, unchecked, for at most the hour it lives. The reads
 * run the recorded gh, or `gh` when refresh passes the one it just found.
 */
export function checkPin(io, pin, provider, gh = null) {
  const a = pin.apps[provider];
  if (!a) return refuse('pin/unpinned');
  const file = gh ?? recordedGh(io);
  let app;
  let bot;
  let me;
  try {
    app = ownerRead(io, file, `apps/${a.slug}`);
    bot = ownerRead(io, file, `users/${a.bot_login}`);
    me = ownerRead(io, file, 'user');
  } catch (e) {
    if (e instanceof Refusal && e.id === 'pin/unavailable') throw e;
    return refuse('pin/check');
  }
  const events = app.events;
  if (app.id !== a.app_id || app.owner?.id !== pin.owner.id || !Array.isArray(events) || events.length !== 0) return refuse('pin/check');
  if (bot.id !== a.bot_id || bot.type !== 'Bot' || !sameLogin(bot.login, a.bot_login)) return refuse('pin/check');
  if (me.id !== pin.owner.id || !sameLogin(me.login, pin.owner.login)) return refuse('pin/check');
}

// ---------------------------------------------------------------- GitHub

/**
 * One GitHub call. `auth` is a JWT or an installation token; the body is JSON. Returns { status, json }.
 * @param {any} io
 * @param {string} method
 * @param {string} path
 * @param {{ auth?: string, body?: object }} [opts]
 */
async function api(io, method, path, { auth, body } = {}) {
  if (!path.startsWith('/')) refuse('shape');
  // Every request carries a credential, so none goes out with certificate checks off.
  if (envGet(io.env, 'NODE_TLS_REJECT_UNAUTHORIZED') === '0') refuse('tls');
  guard(io, auth);
  let res;
  let text;
  try {
    res = await io.fetch(`${API}${path}`, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'the-pact-gh-app',
        ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    text = await res.text();
  } catch {
    return refuse('net');
  }
  if (text.length > 4 * 1024 * 1024) return refuse('shape');
  return { status: res.status, json: text.trim() === '' ? null : text };
}

const jsonOf = r => {
  const v = parseJson(r.json ?? '');
  return isObject(v) ? v : refuse('shape');
};
const b64url = b => Buffer.from(b).toString('base64url');

/** An RS256 JWT for the app: iat now minus 60 s, exp now plus 540 s, iss the app id. */
export function makeJwt(io, appId, keyDer) {
  const now = Math.floor(io.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }));
  let sig;
  try {
    sig = sign('RSA-SHA256', Buffer.from(`${head}.${claims}`), createPrivateKey({ key: keyDer, format: 'der', type: 'pkcs1' }));
  } catch {
    return refuse('key/not-rsa');
  }
  const jwt = `${head}.${claims}.${b64url(sig)}`;
  guard(io, jwt);
  return jwt;
}

/** A PEM as a PKCS#1 DER buffer, or a refusal: an RSA key of 2048 bits or more. */
export function pemToDer(pem) {
  let key;
  try {
    key = createPrivateKey(pem);
  } catch {
    return refuse('key/not-rsa');
  }
  if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) return refuse('key/not-rsa');
  return key.export({ type: 'pkcs1', format: 'der' });
}

/** The key's public fingerprint as GitHub's key list shows it: SHA256 of the public key's DER, base64. */
export function fingerprint(keyDer) {
  const pub = createPublicKey(createPrivateKey({ key: keyDer, format: 'der', type: 'pkcs1' })).export({ type: 'spki', format: 'der' });
  return `SHA256:${createHash('sha256').update(pub).digest('base64')}`;
}

/** The installation for a repo or an account, as the app's JWT reads it, with its account checked against the pinned owner. */
async function installationFor(io, path, jwt, pin, provider) {
  const r = await api(io, 'GET', path, { auth: jwt });
  if (r.status !== 200) return refuse('net');
  const inst = jsonOf(r);
  if (!isId(inst.id) || inst.account?.id !== pin.owner.id || inst.app_id !== pin.apps[provider].app_id) return refuse('install/owner');
  return inst;
}

/** The result of a revoke: 'revoked' for a 204 or a 401 (already dead), else 'unconfirmed'. Never throws. */
async function revoke(io, token) {
  try {
    const r = await api(io, 'DELETE', '/installation/token', { auth: token });
    return r.status === 204 || r.status === 401 ? 'revoked' : 'unconfirmed';
  } catch {
    return 'unconfirmed';
  }
}

// ---------------------------------------------------------------- mintToken

const PLATFORMS = new Set(['win32', 'darwin', 'linux']);
const needPlatform = io => {
  if (!PLATFORMS.has(io.platform)) refuse('platform');
};

/** The cached token for this target, or null: a malformed or near-expiry entry is a miss, and nothing of it is printed. */
function cachedToken(io, target) {
  let bytes;
  try {
    bytes = io.credStore.read(target);
  } catch {
    return null;
  }
  if (!bytes) return null;
  let v;
  try {
    v = JSON.parse(bytes.toString('utf8'));
  } catch {
    return null;
  }
  if (!sameKeys(v, ['token', 'expires_at']) || typeof v.token !== 'string' || !TOKEN_RE.test(v.token) || typeof v.expires_at !== 'string') return null;
  const at = Date.parse(v.expires_at);
  if (!Number.isFinite(at) || at - SKEW_MS <= io.now()) return null;
  guard(io, v.token);
  return v.token;
}

/** Whether "not installed" is remembered for this repo and still fresh; a malformed entry is a miss. */
function cachedNone(io, target) {
  let v;
  try {
    const bytes = io.credStore.read(target);
    v = bytes ? JSON.parse(bytes.toString('utf8')) : null;
  } catch {
    return false;
  }
  if (!sameKeys(v, ['none', 'until']) || v.none !== true || typeof v.until !== 'string') return false;
  const at = Date.parse(v.until);
  return Number.isFinite(at) && at > io.now() && at - io.now() <= NONE_TTL_MS;
}

/**
 * The app's installation that covers one repo, found through GitHub's API with
 * the app's JWT, whoever owns the repo. A 404 means no installation covers it:
 * that is remembered for NONE_TTL_MS and refused as install/none, which
 * git-credential answers by falling back to the owner; gh mode answers a shim
 * read with mintPublicRead (a `metadata: read` token narrowed to one repo of the
 * owner's installation, found once by a short-lived installation-wide token
 * revoked straight after), and refuses everything else there, as the poster does.
 */
async function repoInstallation(io, { owner, name }, jwt, app, noneTarget) {
  const r = await api(io, 'GET', `/repos/${owner}/${name}/installation`, { auth: jwt });
  if (r.status === 404) {
    try {
      io.credStore.write(noneTarget, Buffer.from(JSON.stringify({ none: true, until: new Date(io.now() + NONE_TTL_MS).toISOString() }), 'utf8'));
    } catch {
      // unremembered: the next call looks again
    }
    return refuse('install/none');
  }
  if (r.status !== 200) return refuse('net');
  const inst = jsonOf(r);
  if (!isId(inst.id) || inst.app_id !== app.app_id) return refuse('install/owner');
  return inst;
}

/**
 * The permissions a gh or gh-read token asks for, from the installation's own grant: every key it holds, less NEVER,
 * gh at the held level (READ_CAP keys at read) and gh-read at read less WRITE_ONLY. A key or level that isn't GitHub's shape is skipped,
 * never printed; with nothing left it asks for metadata read. A grant that isn't an object is refused as shape.
 * @param {string} set
 * @param {unknown} granted
 */
function installationSet(set, granted) {
  if (!isObject(granted)) refuse('shape');
  /** @type {Record<string, string>} */
  const out = {};
  for (const [key, level] of Object.entries(granted)) {
    if (!PERMISSION_KEY_RE.test(key) || !PERMISSION_LEVELS.includes(level)) continue;
    if (NEVER.includes(key) || NEVER_PREFIXES.some(p => key.startsWith(p))) continue;
    if (set === 'gh') out[key] = READ_CAP.includes(key) ? 'read' : level;
    else if (!WRITE_ONLY.includes(key)) out[key] = 'read';
  }
  return Object.keys(out).length ? out : { metadata: 'read' };
}

/**
 * An installation token narrowed to one repo and a permission set (the fixed "git",
 * "post" or "pull-request", or "gh" or "gh-read" from the installation's own grant), for any repo an installation of the pinned app covers,
 * whoever owns it. Module export only: no mode prints it. Refuses a repo no
 * installation covers (install/none), another app's installation, an unpinned
 * provider or one with no key, a pin that fails the pin checks on a cache miss,
 * and certificate checks off.
 */
export async function mintToken({ provider, repo, set }, io = realIo()) {
  needPlatform(io);
  if (!PROVIDERS.includes(provider)) refuse('provider');
  if (!Object.hasOwn(SETS, set) && !INSTALLATION_SETS.includes(set)) refuse('usage');
  if (envGet(io.env, 'NODE_TLS_REJECT_UNAUTHORIZED') === '0') refuse('tls');
  // An object repo is held to the same shape as the text form: callers in code (the poster, T3) pass either.
  const { owner, name } = parseRepo(typeof repo === 'string' ? repo : isObject(repo) ? `${repo.owner}/${repo.name}` : null);
  const pin = readPin(io);
  const app = pin.apps[provider] ?? refuse('pin/unpinned');
  const target = tokenTarget(provider, owner, name, set);
  const hit = cachedToken(io, target);
  if (hit) return hit;
  // Kept beside the tokens, so setup and forget clear it with them.
  const noneTarget = tokenTarget(provider, owner, name, 'none');
  if (cachedNone(io, noneTarget)) refuse('install/none');
  checkPin(io, pin, provider);
  const der = io.credStore.read(keyTarget(provider)) ?? refuse('key/missing');
  guard(io, der.toString('base64'));
  const jwt = makeJwt(io, app.app_id, der);
  const inst = await repoInstallation(io, { owner, name }, jwt, app, noneTarget);
  const permissions = INSTALLATION_SETS.includes(set) ? installationSet(set, inst.permissions) : { ...SETS[/** @type {keyof typeof SETS} */ (set)] };
  const r = await api(io, 'POST', `/app/installations/${inst.id}/access_tokens`, { auth: jwt, body: { repositories: [name], permissions } });
  if (r.status !== 201) return refuse('net');
  const v = jsonOf(r);
  if (typeof v.token !== 'string' || !TOKEN_RE.test(v.token) || typeof v.expires_at !== 'string' || !Number.isFinite(Date.parse(v.expires_at))) return refuse('shape');
  guard(io, v.token);
  if (v.repositories !== undefined && !(Array.isArray(v.repositories) && v.repositories.length === 1 && sameLogin(v.repositories[0]?.name, name))) {
    await revoke(io, v.token);
    return refuse('shape');
  }
  try {
    io.credStore.write(target, Buffer.from(JSON.stringify({ token: v.token, expires_at: v.expires_at }), 'utf8'));
  } catch {
    // an uncached token is still good for this call
  }
  return v.token;
}

// The token a shim read gets on a repo no installation covers: metadata read narrowed to one repo of the owner's own
// installation (the anchor), so it sees what the app sees of a public repo and nothing more of the owner's. Both keys
// sit under the token prefix, where forget and setup clear them, and no repo's key can match them, since an owner
// never starts with a dash. dropCache revokes only an entry that holds a token, so the anchor entry is just deleted.
const PUBLIC_READ = Object.freeze({ metadata: 'read' });
const publicReadTarget = p => `${tokenPrefix(p)}-public/public-read`;
const anchorTarget = p => `${tokenPrefix(p)}-public/anchor`;
const goodName = n => typeof n === 'string' && NAME_RE.test(n) && n !== '.' && n !== '..';

/** The cached anchor name, or null: a malformed entry is a miss. */
function cachedAnchor(io, target) {
  try {
    const bytes = io.credStore.read(target);
    const v = bytes ? JSON.parse(bytes.toString('utf8')) : null;
    return sameKeys(v, ['name']) && goodName(v.name) ? v.name : null;
  } catch {
    return null;
  }
}

/** Revoke a token gh-app will not use, and say so if GitHub did not confirm it. */
async function dropUnused(io, token) {
  if ((await revoke(io, token)) !== 'revoked') say(io, 'gh-app: a token revoke was not confirmed; it lives at most an hour', 'err');
}

/**
 * One repo name the owner's installation covers, found with a short-lived
 * installation-wide `metadata: read` token and one listing call: the first
 * public repo listed, else the first repo. Only that name is kept. The token is
 * revoked in a finally, whatever the listing did, and is never cached, put in
 * an env, given to gh or printed. No repo listed is install/none; a listing
 * GitHub refuses is net; any other bad answer is shape.
 */
async function findAnchor(io, inst, jwt) {
  const r = await api(io, 'POST', `/app/installations/${inst.id}/access_tokens`, { auth: jwt, body: { permissions: { ...PUBLIC_READ } } });
  if (r.status !== 201) return refuse('net');
  let wide = null;
  try {
    const v = jsonOf(r);
    wide = typeof v.token === 'string' && v.token !== '' ? v.token : null;
    guard(io, wide);
    if (!wide || !TOKEN_RE.test(wide)) return refuse('shape');
    const list = await api(io, 'GET', '/installation/repositories?per_page=100', { auth: wide });
    if (list.status !== 200) return refuse('net');
    const repos = jsonOf(list).repositories;
    if (!Array.isArray(repos)) return refuse('shape');
    if (repos.length === 0) return refuse('install/none');
    // A public anchor shows nothing a session couldn't see already.
    const pick = repos.find(x => isObject(x) && x.private === false) ?? repos[0];
    return goodName(pick?.name) ? pick.name : refuse('shape');
  } finally {
    // revoke never throws.
    if (wide) await dropUnused(io, wide);
  }
}

/**
 * A `metadata: read` token narrowed to the anchor, one repo of the pinned
 * owner's own installation, after the same checks as mintToken. The answer must
 * name exactly the anchor: any other answer after a 201 has its token revoked
 * and is refused shape. A 422 means the anchor left the installation: it is
 * forgotten and found again, once, before a refusal (net). So is a cached
 * anchor the answer marks private, after its token is revoked. Module export only:
 * no mode prints it.
 */
export async function mintPublicRead(io, provider) {
  needPlatform(io);
  if (!PROVIDERS.includes(provider)) refuse('provider');
  if (envGet(io.env, 'NODE_TLS_REJECT_UNAUTHORIZED') === '0') refuse('tls');
  const pin = readPin(io);
  const app = pin.apps[provider] ?? refuse('pin/unpinned');
  const target = publicReadTarget(provider);
  const hit = cachedToken(io, target);
  if (hit) return hit;
  checkPin(io, pin, provider);
  const der = io.credStore.read(keyTarget(provider)) ?? refuse('key/missing');
  guard(io, der.toString('base64'));
  const jwt = makeJwt(io, app.app_id, der);
  const inst = await installationFor(io, `/users/${pin.owner.login}/installation`, jwt, pin, provider);
  const anchorKey = anchorTarget(provider);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let anchor = cachedAnchor(io, anchorKey);
    const fresh = !anchor;
    if (!anchor) {
      anchor = await findAnchor(io, inst, jwt);
      try {
        io.credStore.write(anchorKey, Buffer.from(JSON.stringify({ name: anchor }), 'utf8'));
      } catch {
        // unremembered: the next read finds it again
      }
    }
    const r = await api(io, 'POST', `/app/installations/${inst.id}/access_tokens`, { auth: jwt, body: { repositories: [anchor], permissions: { ...PUBLIC_READ } } });
    if (r.status === 422) {
      try {
        io.credStore.delete(anchorKey);
      } catch {
        // a stale anchor that stays is refused again next time
      }
      continue;
    }
    if (r.status !== 201) return refuse('net');
    const v = jsonOf(r);
    const token = typeof v.token === 'string' && v.token !== '' ? v.token : null;
    guard(io, token);
    if (!token || !TOKEN_RE.test(token) || typeof v.expires_at !== 'string' || !Number.isFinite(Date.parse(v.expires_at)) || !Array.isArray(v.repositories) || v.repositories.length !== 1 || !sameLogin(v.repositories[0]?.name, anchor)) {
      if (token) await dropUnused(io, token);
      return refuse('shape');
    }
    // A cached anchor that has turned private may no longer be the public one the listing would pick: its token is revoked,
    // the anchor forgotten, and the listing run again, once. A fresh anchor is taken as found, private or not.
    if (!fresh && v.repositories[0]?.private === true) {
      await dropUnused(io, token);
      try {
        io.credStore.delete(anchorKey);
      } catch {
        // a stale anchor that stays is checked again next time
      }
      continue;
    }
    try {
      io.credStore.write(target, Buffer.from(JSON.stringify({ token, expires_at: v.expires_at }), 'utf8'));
    } catch {
      // an uncached token is still good for this call
    }
    return token;
  }
  return refuse('net');
}

// ---------------------------------------------------------------- the modes

/** Revoke each cached token for a provider and delete its cache entries. Never throws; counts what was not confirmed. */
async function dropCache(io, provider) {
  let unconfirmed = 0;
  let targets = [];
  let listed = true;
  try {
    targets = io.credStore.list(tokenPrefix(provider));
  } catch {
    listed = false;
  }
  for (const t of targets) {
    let token = null;
    let readable = true;
    try {
      const bytes = io.credStore.read(t);
      const v = bytes ? JSON.parse(bytes.toString('utf8')) : null;
      if (isObject(v) && typeof v.token === 'string' && TOKEN_RE.test(v.token)) token = v.token;
    } catch {
      readable = false;
    }
    // A token that could not be read cannot be revoked: it is deleted below and counted as unconfirmed.
    if (!readable || (token && (await revoke(io, token)) !== 'revoked')) unconfirmed += 1;
    try {
      io.credStore.delete(t);
    } catch {
      unconfirmed += 1;
    }
  }
  return { unconfirmed, listed };
}

/** The fixed lines for what dropCache could not do. */
function cacheLines(io, who, { unconfirmed, listed }) {
  if (!listed) say(io, `${who}: the token cache could not be listed, so it was not cleared; each cached token lives at most an hour`);
  if (unconfirmed) say(io, `${who}: a token revoke was not confirmed; each lives at most an hour`);
}

/** Atomic text write: a sibling temp file, then a rename. */
function writeText(io, path, text) {
  io.fs.mkdirSync(join(path, '..'), { recursive: true });
  const tmp = `${path}.tmp`;
  io.fs.writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 });
  io.fs.renameSync(tmp, path);
}

const slash = p => p.replaceAll('\\', '/');
/** One gitconfig value: raw when plain, else quoted with " and \ escaped. */
function iniValue(v, force = false) {
  if (/[\r\n\0]/.test(v)) refuse('gitconfig');
  return force || /["\\#;]|^\s|\s$/.test(v) ? `"${v.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"` : v;
}

/**
 * The last line the pact writes in a provider's gitconfig. In a session
 * GIT_CONFIG_GLOBAL names that file, so `git config --global` writes land in
 * it: setup and refresh keep every line below this one, and the install
 * compares only the text above it.
 */
export const OWNER_MARKER = '# pact: the lines below are yours; setup and refresh keep them';

/**
 * A section below the marker that could change where a credential comes from or
 * goes: a helper, a URL rewrite, an http header or setting, or another file pulled in.
 */
// A header counts at a line's start or straight after another header's `]`, as git reads both.
export const OWNER_LINES_REFUSED = /(?:^|\])\s*\[\s*(?:credential|url|http|include|includeif)\b/im;

/** Whether the owner's lines are refused: such a section, or a key straight under the marker, which git would read into the pact's own credential section. */
export const ownerLinesRefused = tail => OWNER_LINES_REFUSED.test(tail) || /^\s*[^\s#;[]/.test(tail.split(/\r?\n/).find(l => !/^\s*(?:[#;].*)?$/.test(l)) ?? '');

/**
 * The owner's lines of a gitconfig: what follows the marker, or, in a file
 * written before the marker, what follows its last pact line. Lines that open a
 * credential, url, http or include section are refused, so setup and refresh
 * never carry one forward.
 */
export function ownerLines(text) {
  if (typeof text !== 'string') return '';
  // A file saved with Windows line endings keeps its lines too.
  for (const end of [new RegExp(`\\r?\\n${OWNER_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?\\n`), /\r?\n {2}useHttpPath = true\r?\n/]) {
    const m = end.exec(text);
    if (!m) continue;
    const tail = text.slice(m.index + m[0].length);
    if (ownerLinesRefused(tail)) refuse('gitconfig');
    return tail;
  }
  return '';
}

/**
 * The gitconfig setup writes for a provider, as text: the text the install compares against.
 * `nodePath` is the Node setup or refresh runs under (process.execPath), so a Node
 * upgrade is followed by running refresh, which writes the new path.
 */
export function gitconfigText({ home, nodePath, app, provider, xdg = false }) {
  const h = slash(home);
  const node = slash(nodePath);
  const helper = `!"${node}" "${helperPath(home)}" git-credential --provider ${provider}`;
  return [
    '[include]',
    `  path = ${iniValue(`${h}/.gitconfig`)}`,
    ...(xdg ? [`  path = ${iniValue(`${h}/.config/git/config`)}`] : []),
    '[user]',
    `  name = ${iniValue(app.bot_login)}`,
    `  email = ${iniValue(`${app.bot_id}+${app.bot_login}@users.noreply.github.com`)}`,
    '[credential "https://github.com"]',
    '  helper =',
    `  helper = ${iniValue(helper, true)}`,
    '  useHttpPath = true',
    OWNER_MARKER,
    '',
  ].join('\n');
}

/** setup: pin one app and store its key. Nothing is written until the key write, after the owner, app, installation and test-token checks. */
async function setup(io, { provider, appId, keyPath, store }) {
  // Which store takes the key, before any gh call, request or file read.
  let makeFolder = false;
  if (store === 'file') {
    if (io.platform !== 'linux') refuse('usage');
    makeFolder = !keyFolderInUse(io, NS);
    io.credStore = makeStore(io, { namespace: NS, file: true });
  } else if (io.platform === 'linux') {
    if (keyFolderInUse(io, NS)) refuse('store/file');
    try {
      io.credStore.read(keyTarget(provider));
    } catch {
      refuse('store/none');
    }
  }
  // The real gh, found on PATH now: the owner's login is read through it, and it is recorded with the pin.
  const gh = findGh(io) ?? refuse('gh/unrecorded');
  const run = makeRun(io);
  const me = (() => {
    const r = run(gh, ['api', '--hostname', 'github.com', '--method', 'GET', 'user'], { env: ownerEnv(io.env) });
    if (!r.ok) return refuse('owner/unavailable');
    const v = parseJson(r.stdout);
    return isObject(v) && isId(v.id) && LOGIN_RE.test(v.login ?? '') ? { login: v.login, id: v.id } : refuse('shape');
  })();
  let pem;
  try {
    pem = io.fs.readFileSync(keyPath, 'utf8');
  } catch {
    return refuse('key/read');
  }
  guard(io, pem);
  const der = pemToDer(pem);
  guard(io, der.toString('base64'));
  const jwt = makeJwt(io, appId, der);

  // A pin file that exists but is not the pinned shape is never taken for a first run: readPin refuses it, and nothing is written.
  const pinNow = io.fs.existsSync(pinPath(io.home)) ? readPin(io) : null;
  if (pinNow && (pinNow.owner.id !== me.id || !sameLogin(pinNow.owner.login, me.login))) refuse('pin/owner');

  const appRes = await api(io, 'GET', '/app', { auth: jwt });
  if (appRes.status !== 200) return refuse('net');
  const app = jsonOf(appRes);
  if (app.id !== appId || app.owner?.id !== me.id || !Array.isArray(app.events) || app.events.length !== 0 || typeof app.slug !== 'string' || !SLUG_RE.test(app.slug)) return refuse('app');
  const slug = app.slug;
  const fp = fingerprint(der);

  const pinForCheck = { owner: me, apps: { [provider]: { app_id: appId, slug, bot_login: `${slug}[bot]`, bot_id: 0 } } };
  const inst = await installationFor(io, `/users/${me.login}/installation`, jwt, pinForCheck, provider);

  const test = await api(io, 'POST', `/app/installations/${inst.id}/access_tokens`, { auth: jwt, body: { permissions: { metadata: 'read' } } });
  if (test.status !== 201) return refuse('net');
  const testToken = jsonOf(test).token;
  if (typeof testToken !== 'string' || !TOKEN_RE.test(testToken)) return refuse('shape');
  guard(io, testToken);
  let botRes;
  try {
    botRes = await api(io, 'GET', `/users/${slug}%5Bbot%5D`, { auth: testToken });
  } catch (e) {
    // The test token is live: revoke it before the lookup's failure goes on.
    if ((await revoke(io, testToken)) !== 'revoked') say(io, 'setup: the test token revoke was not confirmed; it lives at most an hour', 'err');
    throw e;
  }
  const revoked = await revoke(io, testToken);
  if (botRes.status !== 200) {
    if (revoked !== 'revoked') say(io, 'setup: the test token revoke was not confirmed; it lives at most an hour', 'err');
    return refuse('net');
  }
  const bot = jsonOf(botRes);
  if (!isId(bot.id) || bot.type !== 'Bot' || !sameLogin(bot.login, `${slug}[bot]`)) {
    if (revoked !== 'revoked') say(io, 'setup: the test token revoke was not confirmed; it lives at most an hour', 'err');
    return refuse('shape');
  }
  const entry = { app_id: appId, slug, bot_login: `${slug}[bot]`, bot_id: bot.id };
  const gitconfig = gitconfigText({ home: io.home, nodePath: io.execPath, app: entry, provider, xdg: io.fs.existsSync(join(io.home, '.config', 'git', 'config')) });

  // The checks above wrote nothing. From here each write is put back on a failure.
  let madeFolder = false;
  if (makeFolder) {
    try {
      io.fs.mkdirSync(join(io.home, '.local', 'share'), { recursive: true });
      io.fs.mkdirSync(keyFolder(io.home, NS), { mode: 0o700 });
      madeFolder = true;
    } catch {
      refuse('store');
    }
  }
  const before = { key: io.credStore.read(keyTarget(provider)), pin: (() => { try { return io.fs.readFileSync(pinPath(io.home), 'utf8'); } catch { return null; } })(), gitconfig: (() => { try { return io.fs.readFileSync(gitconfigPath(io.home, provider), 'utf8'); } catch { return null; } })() };
  try {
    io.credStore.write(keyTarget(provider), der);
    const next = pinNow ?? { owner: me, apps: {} };
    next.apps[provider] = entry;
    writeText(io, pinPath(io.home), `${JSON.stringify(next, null, 2)}\n`);
    writeGitconfig(io, provider, gitconfig + ownerLines(before.gitconfig));
    // Last, and written whole or not at all, so a failure before it leaves the old record.
    writeGhPath(io, gh);
  } catch (e) {
    // Each put-back is tried on its own, so one that fails never leaves the others replaced.
    let incomplete = false;
    const attempt = f => {
      try {
        f();
      } catch {
        incomplete = true;
      }
    };
    attempt(() => {
      if (before.key) io.credStore.write(keyTarget(provider), before.key);
      else io.credStore.delete(keyTarget(provider));
    });
    if (madeFolder) attempt(() => io.fs.rmdirSync(keyFolder(io.home, NS)));
    for (const [path, text] of [[pinPath(io.home), before.pin], [gitconfigPath(io.home, provider), before.gitconfig]]) {
      if (text === null) {
        try {
          io.fs.unlinkSync(path);
        } catch (err) {
          // never written is fine; a file that is there and cannot be removed is an incomplete rollback
          if (err?.code !== 'ENOENT') incomplete = true;
        }
      } else attempt(() => writeText(io, path, text));
    }
    if (incomplete) say(io, 'setup: the rollback was incomplete; run status, then setup again', 'err');
    say(io, `setup: the key file is still at ${keyPath}`, 'err');
    throw e instanceof Refusal ? e : new Refusal('refused');
  }
  const dropped = await dropCache(io, provider);
  try {
    io.fs.unlinkSync(keyPath);
  } catch {
    say(io, `setup: the key file could not be deleted; delete it yourself: ${keyPath}`, 'err');
  }
  say(io, `setup: ${provider} pinned as ${entry.bot_login}`);
  say(io, `setup: key fingerprint ${fp}; match it on the app's key list`);
  say(io, `setup: gh recorded at ${gh}`);
  cacheLines(io, 'setup', { ...dropped, unconfirmed: dropped.unconfirmed + (revoked === 'revoked' ? 0 : 1) });
}

/** Write a provider's gitconfig and read its helper lines back through git; a mismatch refuses, and the caller puts the old file back. */
function writeGitconfig(io, provider, text) {
  const path = gitconfigPath(io.home, provider);
  writeText(io, path, text);
  const back = makeRun(io)('git', ['config', '--file', path, '--get-all', 'credential.https://github.com.helper'], { env: ownerEnv(io.env) });
  const want = text.split('\n').filter(l => l.startsWith('  helper =')).map(l => l.slice('  helper ='.length).trim());
  const got = back.stdout.split(/\r?\n/).slice(0, -1);
  const wantHelper = want[1].replace(/^"|"$/g, '').replaceAll('\\"', '"').replaceAll('\\\\', '\\');
  if (!back.ok || got.length !== 2 || got[0] !== '' || got[1] !== wantHelper) refuse('gitconfig');
}

/**
 * refresh: rewrite a pinned provider's gitconfig for the Node this runs under,
 * after the pin check, from the pin and the stored key, keeping the owner's lines
 * below the marker, and record the real gh found on PATH. Once both writes succeed it
 * revokes and deletes the provider's cached tokens, so a change to the app's permissions
 * takes effect at once; revoking ends the current token of any other session using one.
 * It makes no key and mints no token; a failed write puts the old gitconfig back and
 * leaves the cache, as a refusal before the writes does.
 */
async function refresh(io, provider) {
  const pin = readPin(io);
  const entry = pin.apps[provider];
  if (!entry) refuse('pin/unpinned');
  if (!io.credStore.read(keyTarget(provider))) refuse('key/missing');
  // The gh found now runs the pin check, so refresh mends a missing or stale record.
  const gh = findGh(io) ?? refuse('gh/unrecorded');
  checkPin(io, pin, provider, gh);
  const text = gitconfigText({ home: io.home, nodePath: io.execPath, app: entry, provider, xdg: io.fs.existsSync(join(io.home, '.config', 'git', 'config')) });
  const path = gitconfigPath(io.home, provider);
  let before = null;
  try {
    before = io.fs.readFileSync(path, 'utf8');
  } catch (err) {
    // No gitconfig yet: a failed write removes the new one. One that is there but can't be read is never taken as absent.
    if (err?.code !== 'ENOENT') refuse('gitconfig');
  }
  try {
    writeGitconfig(io, provider, text + ownerLines(before));
    writeGhPath(io, gh);
  } catch (e) {
    try {
      if (before !== null) writeText(io, path, before);
      else if (io.fs.existsSync(path)) io.fs.unlinkSync(path);
    } catch {
      say(io, 'refresh: the old gitconfig could not be put back; run status, then refresh again', 'err');
    }
    throw e instanceof Refusal ? e : new Refusal('gitconfig');
  }
  say(io, `refresh: ${provider} gitconfig written for the Node this runs under`);
  say(io, `refresh: gh recorded at ${gh}`);
  cacheLines(io, 'refresh', await dropCache(io, provider));
}

// ---------------------------------------------------------------- git-credential

/**
 * git's request lines as { key: value }, to the first blank line.
 * @returns {Record<string, string>}
 */
function readRequest(text) {
  const out = {};
  for (const l of text.split(/\r?\n/)) {
    if (l === '') break;
    const i = l.indexOf('=');
    if (i > 0) out[l.slice(0, i)] = l.slice(i + 1);
  }
  return out;
}

/** Whether a `git -c` or GIT_CONFIG_COUNT setting in the environment turns http.sslVerify off, for any url. */
function sslVerifyOffByEnv(env) {
  // git reads false, no, off, an empty value and any integer that is zero as false.
  const off = v => /^(?:false|no|off|[+-]?0+)$/i.test(String(v ?? '').trim());
  const key = k => /^http\.(?:[^=\s]*\.)?sslverify$/i.test(k);
  // Git writes `git -c k=v` as 'k=v' (before 2.31) or 'k'='v' (since), and a bare -c k as 'k', which means true.
  const packed = envGet(env, 'GIT_CONFIG_PARAMETERS') ?? '';
  for (const m of packed.matchAll(/'([^']*)'(?:='([^']*)')?/g)) {
    let [k, v] = [m[1], m[2]];
    if (v === undefined && k.includes('=')) [k, v] = [k.slice(0, k.indexOf('=')), k.slice(k.indexOf('=') + 1)];
    if (v !== undefined && key(k) && (v === '' || off(v))) return true;
  }
  const n = Number.parseInt(envGet(env, 'GIT_CONFIG_COUNT') ?? '0', 10);
  for (let i = 0; i < (Number.isSafeInteger(n) ? Math.min(n, 100000) : 0); i += 1) if (key(envGet(env, `GIT_CONFIG_KEY_${i}`) ?? '') && off(envGet(env, `GIT_CONFIG_VALUE_${i}`))) return true;
  return false;
}

/**
 * The owner's own answer for a repo the app does not cover: `git credential
 * fill` under the owner's normal config, with GIT_CONFIG_GLOBAL dropped so this
 * helper's gitconfig is out of the chain, GH_CONFIG_DIR and the PACT_GH_* keys
 * dropped so a gh helper reads the owner's own login, and FALLBACK_ENV set after
 * the drop so a chain that leads back here ends. True when it printed a username
 * and password for git.
 */
function ownerCredential(io, path) {
  // GIT_TERMINAL_PROMPT doesn't stop Git Credential Manager's own login window; GCM_INTERACTIVE does.
  const env = ownerEnv(io.env, { [FALLBACK_ENV]: '1', GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' });
  for (const k of Object.keys(env)) if (k.toUpperCase() === 'GIT_CONFIG_GLOBAL') delete env[k];
  const r = makeRun(io)('git', ['credential', 'fill'], { env, input: `protocol=https\nhost=github.com\npath=${path}\n\n` });
  if (!r.ok) return false;
  const got = readRequest(r.stdout);
  if (typeof got.username !== 'string' || typeof got.password !== 'string' || got.username === '' || got.password === '') return false;
  guard(io, got.password);
  io.out(`username=${got.username}\npassword=${got.password}\n`);
  return true;
}

/**
 * git-credential: `get` answers on git's pipe, with an app token where an
 * installation covers the repo and the owner's own credential where none does;
 * `store` and `erase` do nothing. A refusal prints nothing on stdout and exits 0.
 */
async function gitCredential(io, provider, op) {
  if (op === 'store' || op === 'erase') return;
  if (op !== 'get') refuse('usage');
  /** @type {Record<string, string>} */
  let q = {};
  try {
    if (envGet(io.env, FALLBACK_ENV) !== undefined) refuse('refused');
    q = readRequest(io.stdin());
    if (q.protocol !== 'https' || q.host !== 'github.com' || typeof q.path !== 'string') refuse('repo/shape');
    needPlatform(io);
    // git reads GIT_SSL_NO_VERIFY as set for any value, an empty one included.
    if (envGet(io.env, 'GIT_SSL_NO_VERIFY') !== undefined || sslVerifyOffByEnv(io.env)) refuse('tls');
    const token = await mintToken({ provider, repo: parseRepo(q.path, true), set: 'git' }, io);
    io.out(`username=x-access-token\npassword=${token}\n`);
  } catch (e) {
    const id = e instanceof Refusal ? e.id : 'refused';
    if (id === 'install/none' && ownerCredential(io, q.path)) {
      say(io, 'gh-app: the app is not installed on that repository; git used your own credentials', 'err');
      return;
    }
    for (const line of refusalLines(id)) say(io, line, 'err');
  }
}

// ---------------------------------------------------------------- the folder's origin
//
// A copy of the guard's plain-text .git reader (guard.mjs, resolveCwdRepoScope
// and parseGitIni), with its bounds: bounded reads, no symlink in any part of a
// path, `gitdir:` files, commondir and config.worktree. The guard fails open to
// "guarded"; this copy answers one { owner, name } or refuses repo/unknown, and
// never prints a URL or a path it read. A test holds the two in step until the
// guard's copy goes.

const GITCONFIG_MAX = 1024 * 1024;

/** A file's text, or null when it can't be read or is over maxBytes. */
function readBounded(io, filePath, maxBytes) {
  let fd;
  try {
    fd = io.fs.openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(maxBytes + 1);
    let total = 0;
    while (total <= maxBytes) {
      const n = io.fs.readSync(fd, buf, total, maxBytes + 1 - total, total);
      if (n === 0) break;
      total += n;
    }
    return total > maxBytes ? null : buf.subarray(0, total).toString('utf8');
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        io.fs.closeSync(fd);
      } catch {
        // nothing more to do
      }
    }
  }
}

function rejectUnsafePathShape(rawPath, isWin) {
  if (typeof rawPath !== 'string' || rawPath === '' || /\0/.test(rawPath)) return true;
  if (/^[\\/]{2}/.test(rawPath) || /^[\\/]\?\?[\\/]/.test(rawPath)) return true;
  if (/^[A-Za-z]:(?![\\/])/.test(rawPath)) return true;
  if (isWin && /^[\\/]/.test(rawPath)) return true;
  return false;
}

function parseRootAndParts(rawPath, isWin) {
  if (isWin) {
    const m = /^([A-Za-z]:)[\\/](.*)$/.exec(rawPath);
    if (m) return { isAbs: true, root: `${m[1]}/`, parts: m[2].split(/[\\/]+/) };
    return { isAbs: false, root: null, parts: rawPath.split(/[\\/]+/) };
  }
  if (rawPath.startsWith('/')) return { isAbs: true, root: '/', parts: rawPath.slice(1).split(/\/+/) };
  return { isAbs: false, root: null, parts: rawPath.split(/\/+/) };
}

function splitAbsPath(absPath, isWin) {
  const { root, parts } = parseRootAndParts(absPath, isWin);
  return { root, parts: parts.filter(p => p !== '' && p !== '.') };
}

function buildAbsPath(root, parts) {
  if (parts.length === 0) return root;
  return root.endsWith('/') ? `${root}${parts.join('/')}` : `${root}/${parts.join('/')}`;
}

/** `rawPath` resolved against `baseAbs`, each part checked with lstat before `..` collapses; null on a symlink, a junction or a UNC path. */
function resolveNoSymlinks(io, baseAbs, rawPath, { expectDir = false, expectFile = false } = {}) {
  const isWin = sep === '\\';
  if (rejectUnsafePathShape(rawPath, isWin)) return null;
  const parsed = parseRootAndParts(rawPath, isWin);
  let root;
  let curParts;
  if (parsed.isAbs) {
    root = parsed.root;
    curParts = [];
  } else {
    if (typeof baseAbs !== 'string' || rejectUnsafePathShape(baseAbs, isWin)) return null;
    if (!parseRootAndParts(baseAbs, isWin).isAbs) return null;
    const verifiedBase = resolveNoSymlinks(io, null, baseAbs, { expectDir: true });
    if (!verifiedBase) return null;
    const split = splitAbsPath(verifiedBase, isWin);
    root = split.root;
    curParts = split.parts;
  }
  try {
    const rst = io.fs.lstatSync(root);
    if (rst.isSymbolicLink() || !rst.isDirectory()) return null;
  } catch {
    return null;
  }
  const meaningful = parsed.parts.filter(p => p !== '' && p !== '.');
  for (let i = 0; i < meaningful.length; i += 1) {
    const seg = meaningful[i];
    const isLast = i === meaningful.length - 1;
    if (seg === '..') {
      try {
        const st = io.fs.lstatSync(buildAbsPath(root, curParts));
        if (st.isSymbolicLink() || !st.isDirectory()) return null;
      } catch {
        return null;
      }
      if (curParts.length > 0) curParts.pop();
    } else {
      curParts.push(seg);
      let st;
      try {
        st = io.fs.lstatSync(buildAbsPath(root, curParts));
      } catch {
        return null;
      }
      if (st.isSymbolicLink()) return null;
      if (!isLast) {
        if (!st.isDirectory()) return null;
      } else {
        if (expectDir && !st.isDirectory()) return null;
        if (expectFile && !st.isFile()) return null;
      }
    }
  }
  const finalPath = buildAbsPath(root, curParts);
  try {
    const fst = io.fs.lstatSync(finalPath);
    if (fst.isSymbolicLink()) return null;
    if (expectDir && !fst.isDirectory()) return null;
    if (expectFile && !fst.isFile()) return null;
    if (/^[\\/]{2}/.test(realpath(io, finalPath))) return null;
  } catch {
    return null;
  }
  return finalPath;
}

function parentOf(dirPath, isWin) {
  const { root, parts } = splitAbsPath(dirPath, isWin);
  if (parts.length === 0) return dirPath;
  return buildAbsPath(root, parts.slice(0, -1));
}

/** The parts of one git config file this reader needs: includes, URL rewrites, extensions.worktreeConfig and each remote's urls. */
function parseGitIni(text) {
  let hasInclude = false;
  let hasUrlRewrite = false;
  let worktreeConfigRaw;
  const remotes = new Map();
  const ensureRemote = name => {
    let r = remotes.get(name);
    if (!r) {
      r = { urls: [] };
      remotes.set(name, r);
    }
    return r;
  };
  const result = invalid => ({ invalid, hasInclude, hasUrlRewrite, worktreeConfigRaw, remotes });
  let curSection = '';
  let curSub = '';
  const lines = text.split(/\r?\n/);
  const scanPhysicalLine = (rawLine, inQ) => {
    for (let k = 0; k < rawLine.length; k += 1) {
      const ch = rawLine[k];
      if (inQ) {
        if (ch === '\\' && k + 1 < rawLine.length) k += 1;
        else if (ch === '"') inQ = false;
      } else if (ch === '"') inQ = true;
      else if (ch === '#' || ch === ';') return { text: rawLine.slice(0, k), hasComment: true, inQ };
    }
    return { text: rawLine, hasComment: false, inQ };
  };
  for (let li = 0; li < lines.length; li += 1) {
    let line = '';
    let inQ = false;
    for (;;) {
      const scanned = scanPhysicalLine(lines[li], inQ);
      inQ = scanned.inQ;
      if (scanned.hasComment) {
        line += scanned.text;
        break;
      }
      let trailingSlashes = 0;
      for (let k = scanned.text.length - 1; k >= 0 && scanned.text[k] === '\\'; k -= 1) trailingSlashes += 1;
      if (trailingSlashes % 2 === 1 && li + 1 < lines.length) {
        line += scanned.text.slice(0, -1);
        li += 1;
      } else {
        line += scanned.text;
        break;
      }
    }
    const trimmed = line.trim();
    if (!trimmed || trimmed[0] === '#' || trimmed[0] === ';') continue;
    if (trimmed[0] === '[') {
      const closeIdx = trimmed.indexOf(']');
      if (closeIdx === -1) return result(true);
      const header = trimmed.slice(1, closeIdx).trim();
      const qStart = header.indexOf('"');
      if (qStart === -1) {
        const dot = header.indexOf('.');
        if (dot === -1) {
          curSection = header.toLowerCase();
          curSub = '';
        } else {
          curSection = header.slice(0, dot).trim().toLowerCase();
          curSub = header.slice(dot + 1).trim();
        }
      } else {
        curSection = header.slice(0, qStart).trim().toLowerCase();
        const qEnd = header.lastIndexOf('"');
        if (qEnd <= qStart) return result(true);
        curSub = header.slice(qStart + 1, qEnd).replace(/\\(.)/g, '$1');
      }
      if (curSection === 'include' || curSection === 'includeif') hasInclude = true;
      if (curSection === 'remote' && curSub) ensureRemote(curSub);
      continue;
    }
    const eqIdx = trimmed.indexOf('=');
    const key = (eqIdx === -1 ? trimmed : trimmed.slice(0, eqIdx)).trim().toLowerCase();
    let val = '';
    if (eqIdx === -1) {
      val = null;
    } else {
      const rawVal = trimmed.slice(eqIdx + 1).trimStart();
      if (rawVal.startsWith('"')) {
        let out = '';
        let k = 1;
        while (k < rawVal.length && rawVal[k] !== '"') {
          if (rawVal[k] === '\\' && k + 1 < rawVal.length) {
            const esc = rawVal[k + 1];
            out += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc === 'b' ? '\b' : esc;
            k += 2;
          } else {
            out += rawVal[k];
            k += 1;
          }
        }
        val = out;
      } else {
        let end = rawVal.length;
        for (let k = 0; k < rawVal.length; k += 1) {
          if (rawVal[k] === '#' || rawVal[k] === ';') {
            end = k;
            break;
          }
        }
        val = rawVal.slice(0, end).trimEnd();
      }
    }
    if (curSection === 'url' && (key === 'insteadof' || key === 'pushinsteadof')) hasUrlRewrite = true;
    if (curSection === 'extensions' && key === 'worktreeconfig') worktreeConfigRaw = val;
    // An empty url counts, so two url lines are two whatever their values.
    if (curSection === 'remote' && curSub && key === 'url') ensureRemote(curSub).urls.push(val ?? '');
  }
  return result(false);
}

const isGitTruthy = v => v === null || /^(?:true|yes|on|1)$/i.test(String(v).trim());

// The origin URLs gh mode takes: github.com in any letter case, no user info but git@ over SSH, no port; owner and name are checked by parseRepo.
const ORIGIN_URLS = [/^https:\/\/([^/@:]+)\/([^/]+)\/([^/]+)$/, /^git@([^/@:]+):([^/]+)\/([^/]+)$/, /^ssh:\/\/git@([^/@:]+)\/([^/]+)\/([^/]+)$/];

/**
 * The caller's folder's origin as { owner, name }, read as plain text from
 * .git, or refused repo/unknown: no .git, a symlink on the way, invalid config,
 * an include or includeIf, a url.*.insteadOf or pushInsteadOf, other than one
 * remote.origin.url, or a URL outside ORIGIN_URLS.
 */
export function originRepo(io) {
  const unknown = () => refuse('repo/unknown');
  const isWin = sep === '\\';
  const cwd = io.cwd;
  if (typeof cwd !== 'string' || (isWin ? !/^[A-Za-z]:[\\/]/.test(cwd) : !cwd.startsWith('/'))) return unknown();
  let dir = resolveNoSymlinks(io, null, cwd, { expectDir: true });
  if (!dir) return unknown();
  let gitdir = null;
  let common = null;
  for (;;) {
    const sp = splitAbsPath(dir, isWin);
    const dotGit = buildAbsPath(sp.root, [...sp.parts, '.git']);
    let st;
    try {
      st = io.fs.lstatSync(dotGit);
    } catch (e) {
      if (e?.code !== 'ENOENT') return unknown();
      const parent = parentOf(dir, isWin);
      if (parent === dir) return unknown();
      dir = parent;
      continue;
    }
    if (st.isSymbolicLink()) return unknown();
    if (st.isDirectory()) {
      gitdir = resolveNoSymlinks(io, null, dotGit, { expectDir: true });
      if (!gitdir) return unknown();
      common = gitdir;
      break;
    }
    if (!st.isFile()) return unknown();
    const content = readBounded(io, dotGit, GITCONFIG_MAX);
    const gm = content === null ? null : /^gitdir:\s*(.+?)\s*$/.exec(content.split(/\r?\n/, 1)[0]);
    if (!gm) return unknown();
    gitdir = resolveNoSymlinks(io, dir, gm[1], { expectDir: true });
    if (!gitdir) return unknown();
    const commondirFile = `${gitdir}/commondir`;
    let cst;
    try {
      cst = io.fs.lstatSync(commondirFile);
    } catch (e) {
      if (e?.code !== 'ENOENT') return unknown();
      common = gitdir;
      break;
    }
    if (cst.isSymbolicLink() || !cst.isFile()) return unknown();
    const cText = readBounded(io, commondirFile, GITCONFIG_MAX);
    if (cText === null) return unknown();
    common = resolveNoSymlinks(io, gitdir, cText.split(/\r?\n/, 1)[0].trim(), { expectDir: true });
    if (!common) return unknown();
    break;
  }
  const cfgPath = resolveNoSymlinks(io, common, 'config', { expectFile: true });
  const cfgText = cfgPath ? readBounded(io, cfgPath, GITCONFIG_MAX) : null;
  if (cfgText === null) return unknown();
  const cfg = parseGitIni(cfgText);
  if (cfg.invalid || cfg.hasInclude || cfg.hasUrlRewrite) return unknown();
  const urls = [...(cfg.remotes.get('origin')?.urls ?? [])];
  if (cfg.worktreeConfigRaw !== undefined && cfg.worktreeConfigRaw !== '' && isGitTruthy(cfg.worktreeConfigRaw)) {
    let wst;
    try {
      wst = io.fs.lstatSync(`${gitdir}/config.worktree`);
    } catch (e) {
      if (e?.code !== 'ENOENT') return unknown();
      wst = null;
    }
    if (wst !== null) {
      const wtPath = resolveNoSymlinks(io, gitdir, 'config.worktree', { expectFile: true });
      const wtText = wtPath ? readBounded(io, wtPath, GITCONFIG_MAX) : null;
      if (wtText === null) return unknown();
      const wt = parseGitIni(wtText);
      if (wt.invalid || wt.hasInclude || wt.hasUrlRewrite) return unknown();
      urls.push(...(wt.remotes.get('origin')?.urls ?? []));
    }
  }
  if (urls.length !== 1) return unknown();
  const m = ORIGIN_URLS.map(re => re.exec(urls[0])).find(Boolean);
  if (!m || m[1].toLowerCase() !== 'github.com') return unknown();
  try {
    return parseRepo(`${m[2]}/${m[3]}`, true);
  } catch {
    return unknown();
  }
}

// ---------------------------------------------------------------- the gh mode

// A read through the shim: a group that only reads, or a <group> <verb> pair, copied from the guard's
// GH_READ_ONLY_GROUPS and GH_READ_VERBS without `auth` and `stack`, with run and workflow's reads added.
const GH_READ_GROUPS = new Set(['status', 'browse', 'search', 'completion', 'help', 'version']);
const GH_READ_VERBS = Object.freeze({
  pr: new Set(['list', 'view', 'status', 'diff', 'checks']),
  issue: new Set(['list', 'view', 'status']),
  release: new Set(['list', 'view', 'download', 'verify', 'verify-asset']),
  repo: new Set(['list', 'view', 'clone', 'gitignore', 'license', 'credits']),
  label: new Set(['list']),
  gist: new Set(['list', 'view', 'clone']),
  secret: new Set(['list']),
  variable: new Set(['list', 'get']),
  cache: new Set(['list']),
  ruleset: new Set(['list', 'view', 'check']),
  project: new Set(['list', 'view', 'field-list', 'item-list']),
  org: new Set(['list']),
  attestation: new Set(['verify', 'download', 'inspect', 'trusted-root']),
  run: new Set(['list', 'view', 'watch']),
  workflow: new Set(['list', 'view', 'watch']),
});

const isGitHubHost = v => typeof v === 'string' && v.toLowerCase() === 'github.com';

/** Whether every --hostname in gh's arguments names github.com. */
function hostnamesOk(args) {
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--hostname') {
      if (!isGitHubHost(args[i + 1])) return false;
      i += 1;
    } else if (args[i].startsWith('--hostname=') && !isGitHubHost(args[i].slice('--hostname='.length))) return false;
  }
  return true;
}

/** Whether `gh api` only reads: each flag on the allow-list, the method GET if one is named. Anything else is a write. */
function apiReads(args) {
  for (let i = 1; i < args.length; i += 1) {
    const a = args[i];
    if (!a.startsWith('-')) continue;
    if (['--paginate', '--slurp', '-i', '--include'].includes(a) || a.startsWith('--jq=') || a.startsWith('--template=')) continue;
    if (['--jq', '-q', '--template', '-t'].includes(a) && i + 1 < args.length) i += 1;
    else if ((a === '-X' || a === '--method') && String(args[i + 1]).toUpperCase() === 'GET') i += 1;
    else if (a === '--hostname' && isGitHubHost(args[i + 1])) i += 1;
    else if (!((a.startsWith('-X') && a.slice(2).toUpperCase() === 'GET') || (a.startsWith('--method=') && a.slice('--method='.length).toUpperCase() === 'GET') || (a.startsWith('--hostname=') && isGitHubHost(a.slice('--hostname='.length))))) return false;
  }
  return true;
}

/** The `gh api` flags that take the next argument as their value. */
const API_VALUE_FLAGS = new Set(['-X', '--method', '-H', '--header', '-q', '--jq', '-t', '--template', '--hostname', '--cache', '-p', '--preview', '-f', '--raw-field', '-F', '--field', '--input']);

/**
 * The arguments after `api` up to and including its endpoint: the first one
 * that is neither a flag nor the value of a flag that takes one. With no
 * endpoint, every argument after `api`.
 * @param {string[]} args
 */
function apiHead(args) {
  for (let i = 1; i < args.length; i += 1) {
    if (API_VALUE_FLAGS.has(args[i])) i += 1;
    else if (!args[i].startsWith('-')) return args.slice(1, i + 1);
  }
  return args.slice(1);
}

/** Whether a gh call only reads, by the table above; `pr checkout`, an unknown group or verb, and a flag where the verb goes are writes. */
function ghReads(args) {
  const [group, verb] = args;
  if (group === 'api') return apiReads(args);
  if (GH_READ_GROUPS.has(group)) return true;
  return Object.hasOwn(GH_READ_VERBS, group) && GH_READ_VERBS[group].has(verb);
}

/**
 * The repo -R/--repo names in gh's own arguments (`-R x`, `-Rx`, `--repo x`,
 * `--repo=x`), or null. A second one, a short-flag cluster with R in it
 * (`-wR`), or a value parseRepo refuses (a host part included) is repo/shape.
 */
function argRepo(args) {
  let found = null;
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    let v;
    if (a === '-R' || a === '--repo') {
      v = args[i + 1];
      i += 1;
    } else if (a.startsWith('--repo=')) v = a.slice('--repo='.length);
    else if (a.startsWith('-R')) v = a.slice(a[2] === '=' ? 3 : 2);
    else if (/^-[^-]/.test(a) && a.includes('R')) return refuse('repo/shape');
    else continue;
    if (found) return refuse('repo/shape');
    found = parseRepo(v);
  }
  return found;
}

/**
 * Whether no `.git` entry is found walking up from the caller's absolute folder
 * (PACT-186 L3). A folder that can't be looked in counts as holding one, so the
 * read falls to originRepo and its refusal.
 */
function noCloneUp(io) {
  const cwd = io.cwd;
  if (typeof cwd !== 'string' || !(sep === '\\' ? /^[A-Za-z]:[\\/]/.test(cwd) : cwd.startsWith('/'))) return false;
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    try {
      io.fs.lstatSync(join(dir, '.git'));
      return false;
    } catch (e) {
      if (e?.code !== 'ENOENT' && e?.code !== 'ENOTDIR') return false;
    }
    if (dirname(dir) === dir) return true;
  }
}

/** The shortest interval, in seconds, a CI watch may poll at (PACT-229). */
const POLL_MIN_S = 60;

/**
 * Whether gh's arguments start a CI watch that polls more often than once every
 * POLL_MIN_S seconds (PACT-229): `run watch`, or `pr checks` with --watch on, whose
 * interval is missing, under the floor, or not a whole number. The group and verb are
 * the first two arguments, as in ghReads; only arguments before a bare `--` are read,
 * and the last interval given wins, as in gh.
 * @param {string[]} args
 */
export function pollsTooFast(args) {
  const end = args.indexOf('--');
  const a = end === -1 ? args : args.slice(0, end);
  const runWatch = a[0] === 'run' && a[1] === 'watch';
  if (!runWatch && !(a[0] === 'pr' && a[1] === 'checks')) return false;
  let watching = runWatch;
  let interval = null;
  for (let i = 2; i < a.length; i += 1) {
    const x = a[i];
    if (x === '--watch') watching = true;
    else if (x.startsWith('--watch=')) watching = !/^(?:0|f|false)$/i.test(x.slice('--watch='.length));
    else if (x === '--interval' || x === '-i') {
      interval = a[i + 1] ?? '';
      i += 1;
    } else if (x.startsWith('--interval=')) interval = x.slice('--interval='.length);
    else if (x.startsWith('-i')) interval = x.slice(x[2] === '=' ? 3 : 2);
  }
  return watching && !(interval !== null && /^[0-9]{1,9}$/.test(interval) && Number(interval) >= POLL_MIN_S);
}

/** The local count of gh runs (PACT-229): hours[<UTC hour>][<provider>/<session>], kept for CALLS_HOURS hours. */
export const callsPath = home => join(home, '.pact', 'gh-app-calls.json');
const CALLS_HOURS = 48;
const HOUR_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}$/;
const CALLER_RE = /^(?:claude|codex|antigravity)\/[A-Za-z0-9-]{1,64}$/;
// The variable each harness names its session in; a harness not measured yet counts as `unknown`.
const SESSION_ENV = Object.freeze({ claude: 'CLAUDE_CODE_SESSION_ID' });
const hourOf = ms => new Date(ms).toISOString().slice(0, 13);

/**
 * Add one to this hour's count for the provider and session. It holds only hour keys,
 * caller keys and counts: no call text, token or output. Best effort: a file that
 * fails to read starts afresh, one that fails to write is skipped, and nothing is
 * said either way, so counting never stops a gh call. Two sessions writing at
 * once may lose a count; the temp file and rename keep the file whole.
 */
function countCall(io, provider) {
  try {
    const name = SESSION_ENV[provider];
    const v = name ? envGet(io.env, name) : undefined;
    const session = typeof v === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(v) ? v : 'unknown';
    const now = io.now();
    const oldest = hourOf(now - (CALLS_HOURS - 1) * 3600 * 1000);
    const path = callsPath(io.home);
    let doc = null;
    try {
      doc = JSON.parse(io.fs.readFileSync(path, 'utf8'));
    } catch {
      // a missing or unreadable file starts afresh
    }
    /** @type {Record<string, Record<string, number>>} */
    const hours = {};
    if (isObject(doc) && isObject(doc.hours)) {
      for (const [h, per] of Object.entries(doc.hours)) {
        if (!HOUR_RE.test(h) || h < oldest || !isObject(per)) continue;
        const kept = {};
        for (const [k, n] of Object.entries(per)) if (CALLER_RE.test(k) && Number.isSafeInteger(n) && n > 0) kept[k] = n;
        hours[h] = kept;
      }
    }
    const hour = hourOf(now);
    const key = `${provider}/${session}`;
    hours[hour] ??= {};
    hours[hour][key] = (hours[hour][key] ?? 0) + 1;
    io.fs.mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.${now}.tmp`;
    io.fs.writeFileSync(tmp, `${JSON.stringify({ hours })}\n`);
    try {
      io.fs.renameSync(tmp, path);
    } catch {
      io.fs.unlinkSync(tmp);
    }
  } catch {
    // the count is for diagnosis only
  }
}

/**
 * gh, the recorded file, in the caller's folder, with the minted token in
 * GH_TOKEN, the chosen repo in GH_REPO (whatever the folder's own remote
 * says), GH_CONFIG_DIR kept and PACT_GH_SHIM set. A line of its output that
 * holds the token is withheld, which catches accidents only; the token,
 * narrowed to one repo and its set, is the bound on gh's other arguments. A
 * repo no installation covers is refused (install/none), never run as the
 * owner. Every refusal comes before any mint.
 */
async function ghMode(io, provider, { repoArg, shim }, argv) {
  const args = argv.map(String);
  // PACT-259 (PACT-254 S4.4): through the shim, gh's local commands run with no token, and the rest of auth, config,
  // alias and extension is refused, so the shim still fails closed on what the guard's deny-list names.
  const local = shim ? shimLocal(args) : null;
  if (local === 'refused') refuse('gh/local');
  if (local === 'local') return hostnamesOk(args) ? ghLocal(io, args) : refuse('gh');
  // The first argument is the subcommand: a leading flag could hide a forbidden one from the check.
  if (args.length === 0 || args[0].startsWith('-') || GH_FORBIDDEN_FIRST.has(args[0].toLowerCase()) || !hostnamesOk(args)) refuse('gh');
  // gh api takes a full URL as its endpoint and sends the token to that host: an endpoint, or any argument before it, that holds a scheme is refused, flag values included. A field after the endpoint may hold a URL. This catches accidents only: gh also takes a host from a HOST/OWNER/REPO argument or an alias, and the narrowed token is the bound.
  if (args[0].toLowerCase() === 'api' && apiHead(args).some(a => a.includes('://'))) refuse('gh');
  // PACT-229: a CI watch polling faster than once a minute spends the hourly quota every session on the app shares.
  if (pollsTooFast(args)) refuse('gh/poll');
  const inArgs = argRepo(args);
  const envText = envGet(io.env, 'GH_REPO');
  const inEnv = envText ? parseRepo(envText) : null;
  let repo;
  let set = 'gh';
  if (!shim) {
    // Today's entry names its repo before `--`; a second one in gh's arguments is never taken.
    if (inArgs) refuse('repo/shape');
    repo = parseRepo(repoArg);
  } else {
    const reads = ghReads(args);
    // PACT-186 L3: a read outside any clone, naming no repo, sees what the app sees: the public-read token, with no GH_REPO.
    repo = inArgs ?? inEnv ?? (reads ? (noCloneUp(io) ? null : originRepo(io)) : refuse('repo/needed'));
    if (reads) set = 'gh-read';
  }
  const gh = recordedGh(io);
  let token;
  if (repo === null) token = await mintPublicRead(io, provider);
  else {
    try {
      token = await mintToken({ provider, repo, set }, io);
    } catch (e) {
      // A shim read on a repo no installation covers sees what the app sees there: a metadata token narrowed to one of the owner's repos. Writes, and today's entry, still refuse.
      if (!(shim && set === 'gh-read' && e instanceof Refusal && e.id === 'install/none')) throw e;
      token = await mintPublicRead(io, provider);
    }
  }
  guard(io, token);
  const env = cleanEnv(io.env);
  for (const k of Object.keys(env)) if (k.toUpperCase() === 'GH_REPO' || k.toUpperCase() === 'PACT_GH_SHIM') delete env[k];
  Object.assign(env, { GH_TOKEN: token, ...(repo === null ? {} : { GH_REPO: `${repo.owner}/${repo.name}` }), PACT_GH_SHIM: '1' });
  // Not makeRun: gh runs in the caller's folder, by its full path, so a gh there is never the one found. Through the shim, gh
  // reads the caller's standard input, as a plain gh would; today's entry gives it none.
  const stdin = shim ? { stdio: ['inherit', 'pipe', 'pipe'] } : { input: '', stdio: ['pipe', 'pipe', 'pipe'] };
  countCall(io, provider);
  const r = io.spawn(gh, args, { cwd: io.cwd, env, encoding: 'utf8', shell: false, maxBuffer: 16 * 1024 * 1024, windowsHide: true, ...stdin });
  for (const [text, stream] of [[r?.stdout, 'out'], [r?.stderr, 'err']]) {
    for (const l of (typeof text === 'string' ? text : '').split(/\r?\n/)) if (l !== '') io[stream](`${l.includes(token) ? '(withheld)' : l}\n`);
  }
  return !r?.error && r?.status === 0 ? 0 : 1;
}

// The groups the shim holds to an allow-list (PACT-259): only their local commands below run.
const GH_SHIM_HELD = new Set(['auth', 'config', 'alias', 'extension', 'extensions', 'ext']);

/** Whether gh auth's arguments ask it to print the token: -t in any spelling, a short cluster holding t before any h (whose value follows). */
function showsToken(args) {
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--hostname' || a === '-h') i += 1;
    else if (a === '--show-token' || a.startsWith('--show-token=')) return true;
    else if (/^-[^-]/.test(a)) {
      for (const c of a.slice(1)) {
        if (c === 'h') break;
        if (c === 't') return true;
      }
    }
  }
  return false;
}

/**
 * Through the shim, `local` for a gh command that reaches no repo and needs no token (--version, --help, -h, help,
 * completion, extension list, alias list, config list, config get not naming oauth_token, auth status with no -t),
 * `refused` for any other command of the groups GH_SHIM_HELD names, and null for the rest, which gh mode judges.
 * @param {string[]} args @returns {'local' | 'refused' | null}
 */
function shimLocal(args) {
  const [first = '', verb = ''] = args;
  const group = first.toLowerCase();
  // A root flag first is local only when no held group follows it, which gh would read as the subcommand.
  if (first === '--version' || first === '--help' || first === '-h') return args.slice(1).some(a => GH_SHIM_HELD.has(a.toLowerCase())) ? 'refused' : 'local';
  if (group === 'help' || group === 'completion') return 'local';
  if (!GH_SHIM_HELD.has(group)) return null;
  const lists = verb === 'list' || verb === 'ls';
  if (group === 'auth') return verb === 'status' && !showsToken(args.slice(2)) ? 'local' : 'refused';
  if (group === 'config') return lists || (verb === 'get' && !args.some(a => a.toLowerCase().includes('oauth_token'))) ? 'local' : 'refused';
  return lists ? 'local' : 'refused';
}

/**
 * A local gh command through the shim: the recorded gh, in the caller's folder, with no token minted, on the pact's
 * placeholder gh config folder and the four token keys empty, whatever the caller set, so it never reads the owner's
 * login or an inherited token. PACT_GH_SHIM is set, so a gh it runs meets gh/loop.
 */
function ghLocal(io, args) {
  const gh = recordedGh(io);
  const env = cleanEnv(io.env);
  const replaced = new Set(['GH_REPO', 'PACT_GH_SHIM', 'GH_CONFIG_DIR', ...GH_TOKEN_KEYS]);
  for (const k of Object.keys(env)) if (replaced.has(k.toUpperCase())) delete env[k];
  Object.assign(env, { GH_CONFIG_DIR: join(io.home, '.pact', 'gh-config'), ...Object.fromEntries(GH_TOKEN_KEYS.map(k => [k, ''])), PACT_GH_SHIM: '1' });
  const r = io.spawn(gh, args, { cwd: io.cwd, env, encoding: 'utf8', shell: false, maxBuffer: 16 * 1024 * 1024, windowsHide: true, stdio: ['inherit', 'pipe', 'pipe'] });
  for (const [text, stream] of [[r?.stdout, 'out'], [r?.stderr, 'err']]) {
    for (const l of (typeof text === 'string' ? text : '').split(/\r?\n/)) if (l !== '') io[stream](`${l}\n`);
  }
  return !r?.error && r?.status === 0 ? 0 : 1;
}

/**
 * The real git on PATH, or null. Skips empty/relative entries
 * and folders inside io.cwd; resolves symlinks via realpath before verifying
 * !insideHere and a regular non-symlink file (.exe on Windows).
 */
export function findGit(io) {
  const win = io.platform === 'win32';
  for (const d of (envGet(io.env, 'PATH') ?? '').split(delimiter)) {
    if (!fullPath(d) || insideHere(io, d)) continue;
    const p = join(d, win ? 'git.exe' : 'git');
    let real;
    try {
      if (!io.fs.statSync(p).isFile()) continue;
      if (!win) io.fs.accessSync(p, constants.X_OK);
      real = realpath(io, p);
      if (insideHere(io, dirname(real))) continue;
      if (win && !/\.exe$/i.test(real)) continue;
      const st = io.fs.lstatSync(real);
      if (st.isSymbolicLink() || !st.isFile() || realpath(io, real) !== real) continue;
    } catch {
      continue;
    }
    return real;
  }
  return null;
}

const GIT_MODE_VALUE_OPTS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--list-cmds', '--attr-source']);
const GIT_MODE_NOARG_OPTS = new Set([
  '-p', '--paginate', '-P', '--no-pager', '--bare', '--no-replace-objects', '--no-lazy-fetch',
  '--no-optional-locks', '--no-advice', '--literal-pathspecs', '--glob-pathspecs', '--noglob-pathspecs',
  '--icase-pathspecs', '--version', '-v', '--help', '-h', '--html-path', '--man-path', '--info-path',
]);
// PACT-259 (PACT-254 S12): core.editor and sequence.editor only pick the program git opens for a message, so they pass.
const GIT_MODE_OVERRIDE_KEY_RE = /^(?:credential|user|author|committer|include|includeif|http|url|remote|branch|alias|pager|gpg|filter|difftool|mergetool)(?:\.|$)|^core\.(?:askpass|sshcommand|fsmonitor|hookspath|pager|gitproxy)$|^diff\.external$|^diff\..*\.(?:textconv|command)$|^merge\..*\.driver$|^protocol\..*\.allow$/i;
const GIT_MODE_CONFIG_READ_FLAGS = new Set(['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--list', '-l', '--help', '-h']);
const GIT_MODE_CONFIG_WRITE_FLAGS = new Set(['--add', '--unset', '--unset-all', '--replace-all', '--rename-section', '--remove-section', '--edit', '-e', '--fixed-value']);
const GIT_MODE_CONFIG_WRITE_SUBCMDS = new Set(['set', 'unset', 'rename-section', 'remove-section', 'edit']);
const GIT_MODE_STRIP_ENV = new Set([
  'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_SYSTEM', 'GIT_CONFIG',
  'GIT_ASKPASS', 'SSH_ASKPASS', 'GIT_SSH_COMMAND', 'GIT_SSH',
  'GIT_CONFIG_GLOBAL', 'GIT_TERMINAL_PROMPT',
  'GIT_EXEC_PATH', 'GIT_PAGER', 'GIT_EDITOR', 'GIT_SEQUENCE_EDITOR', 'GIT_EXTERNAL_DIFF',
  'GIT_CURL_VERBOSE', 'GIT_TRACE_CURL', 'GIT_TRACE_REDACT', 'NODE_OPTIONS',
  FALLBACK_ENV,
]);

/**
 * Defense-in-depth check on <git args> for `gh-app.mjs git`:
 * refuses `--config-env`, `--exec-path`, unknown leading options, `--` before
 * the subcommand, guarded `-c` keys, `credential`/`credential-*` subcommands,
 * and non-read-only `git config` calls.
 */
function checkGitArgs(args) {
  const checkCOpt = val => {
    const eq = val.indexOf('=');
    const key = eq === -1 ? '' : val.slice(0, eq).trim();
    if (!key || GIT_MODE_OVERRIDE_KEY_RE.test(key)) refuse('git/override');
  };
  let i = 0;
  while (i < args.length) {
    const a = args[i];
    if (a === '--') refuse('git/override');
    if (!a.startsWith('-') || a === '-') break;
    if (a === '--config-env' || a.startsWith('--config-env=') || a === '--exec-path' || a.startsWith('--exec-path=')) refuse('git/override');
    if (a === '-c') {
      if (i + 1 >= args.length) refuse('git/override');
      checkCOpt(args[i + 1]);
      i += 2;
      continue;
    }
    if (a.startsWith('-c') && a.length > 2) {
      checkCOpt(a.slice(2));
      i += 1;
      continue;
    }
    if (a.startsWith('-C') && a.length > 2) {
      i += 1;
      continue;
    }
    if (GIT_MODE_VALUE_OPTS.has(a)) {
      if (i + 1 >= args.length) refuse('git/override');
      i += 2;
      continue;
    }
    const eq = a.indexOf('=');
    if (eq !== -1 && GIT_MODE_VALUE_OPTS.has(a.slice(0, eq))) {
      i += 1;
      continue;
    }
    if (GIT_MODE_NOARG_OPTS.has(a)) {
      i += 1;
      continue;
    }
    refuse('git/override');
  }
  const rawSub = args[i] ?? '';
  if (rawSub && /[./\\]/.test(rawSub)) refuse('git/override');
  const sub = rawSub.toLowerCase().replace(/\.(?:exe|cmd|bat|com)$/i, '');
  if (sub === 'credential' || sub.startsWith('credential-')) refuse('git/override');
  if (sub === 'config') {
    const rest = args.slice(i + 1);
    const first = (rest[0] ?? '').toLowerCase();
    if (GIT_MODE_CONFIG_WRITE_SUBCMDS.has(first)) refuse('git/override');
    let hasRead = first === 'get' || first === 'list';
    for (let j = hasRead ? 1 : 0; j < rest.length; j += 1) {
      const t = rest[j];
      if (t === '--') break;
      if (GIT_MODE_CONFIG_WRITE_FLAGS.has(t)) refuse('git/override');
      if (GIT_MODE_CONFIG_READ_FLAGS.has(t)) hasRead = true;
    }
    if (!hasRead) refuse('git/override');
  }
}

/**
 * git mode: runs PATH-resolved git in io.cwd with
 * GIT_CONFIG_GLOBAL pinned to the provider's regular gitconfig and
 * GIT_TERMINAL_PROMPT=0, stripping override/trace/exec/NODE_OPTIONS vars.
 */
function gitMode(io, provider, argv) {
  const args = argv.map(String);
  if (args.length === 0) refuse('usage');
  const pin = readPin(io);
  if (!Object.hasOwn(pin.apps, provider)) refuse('pin/unpinned');
  const cfgPath = gitconfigPath(io.home, provider);
  let cfgOk = false;
  try {
    const st = io.fs.lstatSync(cfgPath);
    cfgOk = !st.isSymbolicLink() && st.isFile();
  } catch {
    cfgOk = false;
  }
  if (!cfgOk) refuse('gitconfig');
  if (envGet(io.env, 'GIT_SSL_NO_VERIFY') !== undefined || sslVerifyOffByEnv(io.env)) refuse('tls');
  checkGitArgs(args);
  const git = findGit(io);
  if (!git) refuse('git');
  const env = cleanEnv(io.env);
  for (const k of Object.keys(env)) {
    if (GIT_MODE_STRIP_ENV.has(k.toUpperCase())) delete env[k];
  }
  Object.assign(env, { GIT_CONFIG_GLOBAL: slash(cfgPath), GIT_TERMINAL_PROMPT: '0' });
  const r = io.spawn(git, args, { cwd: io.cwd, env, shell: false, stdio: 'inherit', windowsHide: true });
  if (r?.error) refuse('git');
  return typeof r?.status === 'number' ? r.status : 1;
}

/**
 * The text of a POSIX `sh` launcher named gh that runs gh mode's shim entry for
 * the provider in PACT_GH_PROVIDER, with NODE_OPTIONS cleared, passing its
 * arguments on untouched. It names home through $HOME, so no home path is in
 * it. Its folder also holds SHIM_MARKER; installing both is T3's. With `node`,
 * an absolute path to Node, single-quoted, it runs that Node rather than the
 * first one on PATH; without it, Node is found by name.
 * @param {{ node?: string }} [opts]
 */
export function shimText({ node } = {}) {
  let runner = 'node';
  if (node !== undefined) {
    if (typeof node !== 'string' || !(posix.isAbsolute(node) || win32.isAbsolute(node)) || /[\x00-\x1f\x7f]/.test(node)) throw new TypeError('shimText: node must be an absolute path');
    runner = `'${node.replaceAll("'", "'\\''")}'`;
  }
  return [
    '#!/bin/sh',
    '[ -n "$PACT_GH_PROVIDER" ] || { echo "gh: PACT_GH_PROVIDER is not set, so the pact\'s gh shim cannot run" >&2; exit 1; }',
    `exec /usr/bin/env -u NODE_OPTIONS ${runner} "$HOME/.pact/tools/gh-app.mjs" gh --provider "$PACT_GH_PROVIDER" --shim -- "$@"`,
    '',
  ].join('\n');
}

// ---------------------------------------------------------------- forget

async function forget(io, provider) {
  // A missing settings file is no guard. One that is there is read as the harness reads it (a leading byte-order mark skipped); if it cannot be read as settings, forget cannot tell whether it points at the gitconfig, so it refuses.
  let text = null;
  try {
    text = io.fs.readFileSync(settingsPath(io.home), 'utf8');
  } catch (e) {
    if (e?.code !== 'ENOENT') refuse('settings');
  }
  let env = null;
  if (text !== null) {
    try {
      const v = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
      if (!isObject(v)) throw new Error('settings are not an object');
      env = v.env;
    } catch {
      refuse('settings');
    }
  }
  const mine = slash(gitconfigPath(io.home, provider)).toLowerCase();
  const pointed = isObject(env) && typeof env.GIT_CONFIG_GLOBAL === 'string' && slash(env.GIT_CONFIG_GLOBAL).toLowerCase() === mine;
  if (pointed) refuse('settings');
  const dropped = await dropCache(io, provider);
  try {
    io.credStore.delete(keyTarget(provider));
  } catch {
    refuse('store');
  }
  if (io.credStore.kind === 'file' && tidyKeyFolder(io, NS) === 'left') say(io, "forget: the key folder still holds another provider's entries");
  let pin = null;
  try {
    pin = readPin(io);
  } catch {
    // no pin file, or one that is not the pinned shape, is left for the owner
  }
  // A failed write to a valid pin, or a gitconfig that exists but cannot be deleted, is not "forgotten".
  let left = false;
  if (pin) {
    try {
      delete pin.apps[provider];
      writeText(io, pinPath(io.home), `${JSON.stringify(pin, null, 2)}\n`);
    } catch {
      left = true;
    }
  }
  try {
    io.fs.unlinkSync(gitconfigPath(io.home, provider));
  } catch (e) {
    if (e?.code !== 'ENOENT') left = true;
  }
  cacheLines(io, 'forget', dropped);
  if (left) refuse('left');
  say(io, `forget: ${provider} forgotten`);
}

// ---------------------------------------------------------------- status

/** The class of one helper line. `pact` is the exact line the gitconfig writes, so look-alike text reads as shell. */
const helperClass = (text, pactText) => {
  const body = text.startsWith('!') ? text.slice(1) : text;
  if (text.toLowerCase() === pactText.toLowerCase()) return 'pact';
  if (/(?:^|[\\/"'\s])gh(?:\.exe)?["']?\s+auth\s+git-credential/i.test(body)) return 'github-cli';
  const prog = basename(body.trim().replace(/^["']/, '').split(/["']|\s/)[0] ?? '').replace(/\.exe$/i, '').toLowerCase();
  if (/^(?:manager|manager-core|git-credential-manager(?:-core)?)$/.test(prog)) return 'gcm';
  if (text.startsWith('!')) return 'shell';
  return `other:${prog.replace(/[^a-z0-9._-]/g, '_').slice(0, 40) || 'unknown'}`;
};

/** Whether a credential.<url>.helper key's url applies to https://github.com/<owner>/<name>. */
function urlApplies(url, owner, name) {
  if (url === '') return true;
  const m = /^https:\/\/([^/]+)(\/.*)?$/i.exec(url);
  if (!m) return false;
  // As git's urlmatch reads it: user info and the default port do not change the host.
  const host = m[1].replace(/^[^@]*@/, '').replace(/:443$/, '').toLowerCase();
  const wild = host.includes('*') ? new RegExp(`^${host.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^.]*')}$`) : null;
  if (host !== 'github.com' && !(wild && wild.test('github.com'))) return false;
  const path = (m[2] ?? '').replace(/\/$/, '').toLowerCase();
  return path === '' || `/${owner}/${name}`.toLowerCase() === path || `/${owner}/${name}.git`.toLowerCase() === path || `/${owner}`.toLowerCase() === path;
}

/**
 * The PATH the install writes now (S10.16): the shim folder, then PATH minus the
 * shim folder, empty and relative entries, and entries inside the working folder
 * unless it is home or a drive's root. As the install's ghPathTail, by text.
 */
function ghPathNow(io, shimDir) {
  const win = io.platform === 'win32';
  const fold = s => (win || io.platform === 'darwin' ? s.toLowerCase() : s).replaceAll('\\', '/').replace(/\/+$/, '');
  const absolute = d => (win ? /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/])/.test(d) : d.startsWith('/'));
  const here = fold(String(io.cwd ?? ''));
  const own = here === fold(io.home) || here === '' || (win && /^[a-z]:$/.test(here));
  const inside = d => !own && (fold(d) === here || fold(d).startsWith(`${here}/`));
  const sepChar = win ? ';' : ':';
  const tail = (envGet(io.env, 'PATH') ?? '').split(sepChar).filter(d => absolute(d) && fold(d) !== fold(shimDir) && !inside(d)).join(sepChar);
  return tail ? `${shimDir}${sepChar}${tail}` : shimDir;
}

/**
 * status's five gh environment lines (PACT-186 S2.5). Each names a key, a
 * folder or a count; none prints a token, a file's content or name, or
 * GH_CONFIG_DIR's or PATH's value.
 */
function ghEnvLines(io, provider) {
  const pact = join(io.home, '.pact');
  const read = p => {
    try {
      return io.fs.readFileSync(p, 'utf8');
    } catch {
      return null;
    }
  };
  const win = io.platform === 'win32';
  const same = (a, b) => {
    const norm = p => resolve(p).replaceAll('\\', '/').replace(/\/+$/, '');
    return win ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
  };
  // PACT-254 S5.1: installed is rules.json's ghEnv naming this provider (PACT-259: each true; the old true is Claude
  // Code's alone; any other shape names none), or the install record holding what it wrote for this provider: Claude
  // Code's settings env, or Codex's config.toml entries, each with PATH. Only ghEnv turns the guard's parser off.
  let holds = false;
  let rewrites = false;
  try {
    const id = JSON.parse(read(join(pact, 'guard', 'rules.json')) ?? 'null')?.identity;
    const ghEnv = id?.ghEnv;
    const named = ghEnv === true ? { claude: true } : ghEnv;
    holds = isObject(named) && Object.keys(named).length > 0 && Object.entries(named).every(([k, v]) => PROVIDERS.includes(k) && v === true) && named[provider] === true;
    const rw = id?.ghEnvRewrite;
    rewrites = isObject(rw) && Object.keys(rw).length > 0 && Object.entries(rw).every(([k, v]) => k === 'antigravity' && v === true) && rw[provider] === true;
  } catch {
    holds = false;
    rewrites = false;
  }
  /** @type {any[] | undefined} */
  let entries;
  try {
    const listed = JSON.parse(read(join(pact, 'install.json')) ?? 'null')?.entries;
    entries = Array.isArray(listed) ? listed : undefined;
  } catch {
    entries = undefined;
  }
  const pathKey = provider === 'claude' ? 'env.PATH' : 'shell_environment_policy.set.PATH';
  const recordedPath = entries?.find(e => e?.key === pathKey && e?.harness === provider && typeof e.value === 'string')?.value;
  const installed = holds || recordedPath !== undefined;
  const out = [`gh environment: ${installed ? 'installed' : rewrites ? 'installed (hook rewrite)' : 'not installed'}`];
  const tokens = GH_TOKEN_KEYS.filter(k => (envGet(io.env, k) ?? '') !== '');
  out.push(`gh token in environment: ${tokens.length ? tokens.join(', ') : 'none'}`);
  const cfgDir = join(pact, 'gh-config');
  let names = null;
  try {
    names = io.fs.readdirSync(cfgDir);
  } catch {
    names = null;
  }
  const dirEnv = envGet(io.env, 'GH_CONFIG_DIR');
  const named = dirEnv === undefined || dirEnv === '' ? 'unset' : same(dirEnv, cfgDir) ? "the pact's folder" : 'elsewhere';
  let folder = 'absent';
  if (names !== null) {
    const hostsOk = read(join(cfgDir, 'hosts.yml')) === GH_PLACEHOLDER_HOSTS;
    const others = names.filter(n => n !== 'hosts.yml').length;
    folder = hostsOk && others === 0 ? 'placeholder' : `not the placeholder (hosts.yml ${hostsOk ? 'matches' : 'differs'}; ${others} other file${others === 1 ? '' : 's'})`;
  }
  out.push(`gh config folder: ${folder}; GH_CONFIG_DIR ${named === 'unset' ? 'is unset' : named === 'elsewhere' ? 'names another folder' : "names the pact's folder"}`);
  const sepChar = win ? ';' : ':';
  const dirs = (envGet(io.env, 'PATH') ?? '').split(sepChar).filter(d => d !== '');
  const marked = d => {
    try {
      io.fs.lstatSync(join(d, SHIM_MARKER));
      return true;
    } catch {
      return false;
    }
  };
  const holdsGh = d => ['gh', 'gh.exe', 'gh.ps1'].some(n => {
    try {
      return io.fs.statSync(join(d, n)).isFile();
    } catch {
      return false;
    }
  });
  const at = dirs.findIndex(marked);
  const ahead = at < 0 ? [] : dirs.slice(0, at).filter(holdsGh);
  out.push(`gh shim first: ${at < 0 ? (rewrites ? 'injected per run_command by hook (not in ambient PATH)' : 'no (not on PATH)') : ahead.length ? `no: ${ahead.join(', ')}` : 'yes'}`);
  let since = 'not recorded';
  if (rewrites && recordedPath === undefined) since = 'injected per run_command';
  else if (envGet(io.env, 'CLAUDECODE') !== undefined) since = 'not checked in a session';
  else if (recordedPath !== undefined) since = recordedPath === ghPathNow(io, join(pact, 'gh-shim')) ? 'same' : 'changed';
  out.push(`PATH since install: ${since}`);
  return out;
}

async function status(io, provider, repoDir) {
  const run = makeRun(io);
  const gitEnv = cleanEnv(io.env);
  // git runs from a fresh empty folder, so a relative --repo is resolved against the caller's folder first.
  const git = args => run('git', repoDir ? ['-C', resolve(repoDir), ...args] : args, { env: gitEnv });
  let pin = null;
  let pinned = false;
  try {
    pin = readPin(io);
    pinned = Boolean(pin.apps[provider]);
  } catch {
    pin = null;
  }
  const app = pin?.apps[provider];
  say(io, `provider: ${provider}`);
  say(io, `bot: ${app ? app.bot_login : 'not pinned'}`);
  let check = 'fail';
  if (app) {
    try {
      checkPin(io, pin, provider);
      check = 'pass';
    } catch {
      check = 'fail';
    }
  }
  say(io, `pin check: ${check}`);
  let key = false;
  let answers = true;
  try {
    key = Boolean(io.credStore.read(keyTarget(provider)));
  } catch {
    answers = false;
  }
  say(io, `key: ${key ? 'present' : 'absent'}`);
  say(io, `store: ${io.credStore.kind ?? 'none'}${answers ? '' : ' (not answering)'}`);
  const cfgPath = gitconfigPath(io.home, provider);
  let nodeExists = false;
  let nodeNamed = slash(io.execPath);
  try {
    const text = io.fs.readFileSync(cfgPath, 'utf8');
    const m = /^\s*helper = "!\\"([^"\\]+)\\"/m.exec(text);
    nodeExists = Boolean(m) && io.fs.existsSync(m[1]);
    if (m) nodeNamed = m[1];
  } catch {
    nodeExists = false;
  }
  say(io, `gitconfig node path exists: ${nodeExists ? 'yes' : 'no'}`);

  // The push address, as a push would use it (pushInsteadOf applied), and the configured one, which the rewrite rules are read against.
  const remote = git(['remote', 'get-url', '--push', 'origin']);
  const url = remote.ok ? remote.stdout.trim() : '';
  const configured = git(['config', '--get', 'remote.origin.url']);
  const raw = configured.ok ? configured.stdout.trim() : url;
  let owner = pin?.owner.login ?? 'x';
  let name = 'x';
  let proto = 'none';
  let creds = 'no';
  if (url) {
    const m = /^https:\/\/(?:[^@/]*@)?github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(url);
    proto = /^https:/i.test(url) ? 'https' : /^(?:ssh:|git@)/i.test(url) ? 'ssh' : 'other';
    if (m) [, owner, name] = m;
    for (const each of [url, raw]) {
      try {
        const u = new URL(each);
        if (u.username || u.password) creds = 'yes';
      } catch {
        // a scp-style URL has none
      }
    }
  }
  const list = git(['config', '--show-scope', '--get-regexp', '^credential\\..*helper$']);
  const effective = [];
  for (const l of list.stdout.split(/\r?\n/)) {
    const m = /^(\S+)\s+credential\.(.*?)\.?helper(?:\s(.*))?$/i.exec(l.replace(/\t/g, ' '));
    if (!m) continue;
    if (m[2] !== '' && !urlApplies(m[2], owner, name)) continue;
    const text = (m[3] ?? '').trim();
    if (text === '') {
      effective.length = 0;
      continue;
    }
    effective.push({ scope: m[1], cls: helperClass(text, `!"${nodeNamed}" "${helperPath(io.home)}" git-credential --provider ${provider}`) });
  }
  const at = effective.findIndex(h => h.cls === 'pact');
  say(io, `helpers: ${effective.length}`);
  effective.forEach((h, i) => say(io, `helper ${i + 1}: scope ${h.scope}, ${h.cls}${at >= 0 && i > at ? ', FLAGGED: after the pact helper' : ''}`));
  say(io, `pact helper resolved: ${at >= 0 ? 'yes' : 'no'}`);
  const email = git(['config', '--get', 'user.email']);
  const bot = app ? `${app.bot_id}+${app.bot_login}@users.noreply.github.com` : null;
  say(io, `user.email: ${!email.ok || email.stdout.trim() === '' ? 'unset' : bot && email.stdout.trim().toLowerCase() === bot.toLowerCase() ? 'bot address' : 'something else'}`);
  say(io, `remote protocol: ${proto}`);
  const askpass = git(['config', '--get', 'core.askPass']);
  const askSet = (askpass.ok && askpass.stdout.trim() !== '') || ['GIT_ASKPASS', 'SSH_ASKPASS'].some(k => (envGet(io.env, k) ?? '') !== '');
  say(io, `askpass: ${askSet ? 'set' : 'not set'}`);
  // git reads the pattern as a POSIX extended regex: a plain group, never (?:).
  const rewrites = git(['config', '--get-regexp', '^url\\..*\\.(pushinsteadof|insteadof)$']);
  const rewritten = rewrites.stdout.split(/\r?\n/).some(l => {
    const v = l.replace(/^\S+\s+/, '');
    return v !== '' && raw.toLowerCase().startsWith(v.toLowerCase());
  });
  say(io, `url rewrite applies: ${rewritten ? 'yes' : 'no'}`);
  // URL-specific settings match the address git really uses (a .git suffix included); its user info is left out, and it is never printed.
  let target = `https://github.com/${owner}/${name}`;
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && u.hostname.toLowerCase() === 'github.com') {
      u.username = '';
      u.password = '';
      target = u.href.replace(/\/$/, '');
    }
  } catch {
    // not an https address: the reconstructed one stands
  }
  const ssl = git(['config', '--type=bool', '--get-urlmatch', 'http.sslVerify', target]);
  const noVerify = (ssl.ok && ssl.stdout.trim() === 'false') || envGet(io.env, 'GIT_SSL_NO_VERIFY') !== undefined;
  say(io, `http.sslVerify off: ${noVerify ? 'yes' : 'no'}`);
  say(io, `remote url carries credentials: ${creds}`);
  const header = git(['config', '--get-urlmatch', 'http.extraHeader', target]);
  say(io, `http extraHeader applies: ${header.ok && header.stdout.trim() !== '' ? 'yes' : 'no'}`);
  for (const l of ghEnvLines(io, provider)) say(io, l);
  if (!pinned) return 1;
  return check === 'pass' ? 0 : 1;
}

// ---------------------------------------------------------------- command line

const FLAGS = Object.freeze({
  setup: ['--provider', '--app-id', '--key', '--store'],
  'git-credential': ['--provider'],
  git: ['--provider'],
  gh: ['--provider', '-R'],
  status: ['--provider', '--repo'],
  forget: ['--provider'],
  refresh: ['--provider'],
});
// Flags that take no value.
const SWITCHES = Object.freeze({ gh: ['--shim'] });

/** The arguments as { mode, flags, rest, after }, or a usage refusal. Each flag once; a flag's value never starts with a dash; a switch's value is true. */
export function parseArgs(argv) {
  const [mode, ...tail] = argv;
  if (typeof mode !== 'string' || !Object.hasOwn(FLAGS, mode)) return refuse('mode');
  const flags = {};
  const rest = [];
  let after = [];
  for (let i = 0; i < tail.length; i += 1) {
    const a = tail[i];
    if (a === '--' && (mode === 'gh' || mode === 'git')) {
      after = tail.slice(i + 1);
      break;
    }
    if (SWITCHES[mode]?.includes(a)) {
      if (Object.hasOwn(flags, a)) return refuse('usage');
      flags[a] = true;
    } else if (FLAGS[mode].includes(a)) {
      const v = tail[i + 1];
      if (Object.hasOwn(flags, a) || typeof v !== 'string' || v === '' || v.startsWith('-')) return refuse('usage');
      flags[a] = v;
      i += 1;
    } else if (mode === 'git-credential' && !a.startsWith('-') && rest.length === 0) rest.push(a);
    else return refuse('usage');
  }
  if (!Object.hasOwn(flags, '--provider') || !PROVIDERS.includes(flags['--provider'])) return refuse('provider');
  return { mode, flags, rest, after };
}

/** Run one command line; returns the exit code. Every error ends as one fixed line. */
export async function main(argv, io = realIo()) {
  io.secrets ??= new Set();
  try {
    // A gh entered from inside gh mode (its child, or an extension it ran, called the shim): refused before anything else.
    if (Array.isArray(argv) && argv[0] === 'gh' && envGet(io.env, 'PACT_GH_SHIM') !== undefined) refuse('gh/loop');
    const { mode, flags, rest, after } = parseArgs(argv);
    const provider = flags['--provider'];
    if (mode === 'git-credential') {
      await gitCredential(io, provider, rest[0]);
      return 0;
    }
    // A cloud sandbox is off the machine, and the key is the root of trust: setup keeps none there, before anything else.
    if (mode === 'setup' && (envGet(io.env, 'CLAUDE_CODE_REMOTE') ?? '') !== '') refuse('cloud');
    needPlatform(io);
    if (mode === 'setup') {
      const appId = Number(flags['--app-id']);
      if (!/^[1-9][0-9]{0,15}$/.test(flags['--app-id'] ?? '') || !isId(appId) || !flags['--key']) return refuse('usage');
      if (flags['--store'] !== undefined && flags['--store'] !== 'file') return refuse('usage');
      await setup(io, { provider, appId, keyPath: flags['--key'], store: flags['--store'] });
      return 0;
    }
    if (mode === 'git') {
      return gitMode(io, provider, after);
    }
    if (mode === 'gh') {
      const shim = flags['--shim'] === true;
      if (shim && flags['-R'] !== undefined) refuse('usage');
      return await ghMode(io, provider, { repoArg: flags['-R'] ?? '', shim }, after);
    }
    if (mode === 'forget') {
      await forget(io, provider);
      return 0;
    }
    if (mode === 'refresh') {
      await refresh(io, provider);
      return 0;
    }
    return await status(io, provider, flags['--repo']);
  } catch (e) {
    const id = e instanceof Refusal ? e.id : 'refused';
    try {
      for (const line of refusalLines(id)) say(io, line, 'err');
    } catch {
      // nothing more to say
    }
    return id === 'usage' || id === 'mode' || id === 'provider' ? 2 : 1;
  }
}

/** Whether this file is the entry script. Node added import.meta.main in 24.2; an earlier Node 24 compares the real paths. */
function isEntry() {
  if (typeof import.meta.main === 'boolean') return import.meta.main;
  try {
    return typeof process.argv[1] === 'string' && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) process.exitCode = await main(process.argv.slice(2));
