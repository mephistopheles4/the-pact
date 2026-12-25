// The pact's shared key store:
// one interface { kind, read, write, delete } over the
// platform's secret store (Windows Credential Manager, the macOS Keychain, a
// Secret Service on Linux and WSL) or, on Linux with setup --store file, a
// folder only the owner can read, ~/.local/share/the-pact-<namespace>.
//
// A module, not a tool: it has no main, reads no arguments and does nothing on
// import or when run. No mode of any tool reads a value out of it for the
// caller. Each caller has a namespace (signet or linear-app), and makeStore
// refuses any target outside `the-pact/<namespace>/` before a backend runs.
// A process running as the owner can still import it and read any target:
// that is a speed bump, not a control.
//
// Windows and the Secret Service go through @napi-rs/keyring (PACT-322),
// loaded through deps-load.mjs only when a call reaches one, so with --store
// file only forget loads it. The macOS Keychain stays on /usr/bin/security (see keychain).
// On a Secret Service, items keep the names the pact gave them before (the old
// names) and gain the package's own (the new names): service
// `the-pact/<namespace>`, account the target, the raw bytes. While both are
// written the old name decides, so a build without the package still reads
// every current value; only delete removes an old-name item. Windows keeps one
// name, the target.
//
// Every side effect goes through the caller's `io` object (platform, env, home,
// tmp, spawn, fs, keyring), so a test injects fakes. Refusals carry an id,
// `store`, `store/locked`, `store/slow`, `store-migrate` or `platform`, never a store's own output or the
// package's error. Node 24.15 or later, ESM.

import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { depsRequire } from '../deps-load.mts';

/** The callers the store serves; each keeps its targets under the-pact/<namespace>/. */
export const NAMESPACES = Object.freeze(['signet', 'linear-app']);

/** A refusal: an id the calling tool turns into its own fixed words, never a message. */
export class Refusal extends Error {
  declare id: string;
  constructor(id) {
    super(id);
    this.id = id;
  }
}
const refuse = id => {
  throw new Refusal(id);
};
/** Whether a refusal says the item is there, in a locked keyring. */
export const isLocked = e => e instanceof Refusal && e.id === 'store/locked';
/** What forget says of a Secret Service beside a key folder that could not show whether it holds a token: a machine that needs the file store may never answer, or never unlock, so forget goes on. */
export const unseenNote = e => `NOTE: ${e?.id === 'store/unlisted' ? 'the keyring is locked' : 'the Secret Service did not answer'}, so a token saved there before --store file may still be there${e?.id === 'store/unlisted' ? ': unlock it and run forget again to remove one' : ''}`;
/** Whether the store refuses this target as locked: for a forget that failed, to name the way out. */
export function lockedAt(store, target) {
  try {
    store.read(target);
    return false;
  } catch (e) {
    return isLocked(e);
  }
}
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// The variables that carry or redirect a GitHub credential, which no store call inherits.
const STRIPPED_ENV = new Set(['GH_TOKEN', 'GITHUB_TOKEN', 'GH_HOST', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'GH_DEBUG', 'DEBUG']);

// ---------------------------------------------------------------- the runner

/** An environment value by name, any letter case (Windows names are case-insensitive). */
export const envGet = (env, name) => Object.entries(env ?? {}).find(([k]) => k.toUpperCase() === name.toUpperCase())?.[1];

/** The caller's environment without the variables that carry or redirect a GitHub credential. */
export function cleanEnv(env, extra = {}) {
  const out = {};
  for (const [k, v] of Object.entries(env ?? {})) if (!STRIPPED_ENV.has(k.toUpperCase()) && typeof v === 'string') out[k] = v;
  return { ...out, ...extra };
}

/**
 * A store operation's helper calls, together, end within STEP_MS: a tool holding a lock (linear-app's mint, signet's
 * login) keeps every step under the lock's stale window, so no other process takes a lock still in use (PACT-293).
 * A call past it is stopped and refuses `store/slow`.
 */
export const STEP_MS = 60 * 1000;
/** the deadline of the store operation, or of the work under a lease, this process is in */
let deadline: number | undefined;
/** Runs one store operation with its deadline set; inside a lease's deadline, that one holds. */
function timed<T>(fn: () => T): T {
  const outer = deadline;
  if (outer === undefined) deadline = Date.now() + STEP_MS;
  try {
    return fn();
  } finally {
    deadline = outer;
  }
}

/**
 * A deadline over all the work a tool does under a lease (PACT-293): every store helper call inside it, and every
 * call the tool times with timeLeft, gets only the time left. The work under a lease then ends within `ms` of taking
 * it, so a live holder's lease is never older than `ms`, whether or not its refresh got to run. Returns the call
 * that ends it. One per process at a time: the ends restore in order, so two async flows must not overlap.
 */
export function startDeadline(ms: number): () => void {
  const outer = deadline;
  deadline = Math.min(outer ?? Infinity, Date.now() + ms);
  return () => {
    deadline = outer;
  };
}
/** The time left before the deadline this process is in, in ms; Infinity outside one. */
export const timeLeft = () => (deadline ?? Infinity) - Date.now();

/**
 * One process runner: each call runs `file` from a new, empty folder under the
 * temp folder, removed afterwards, with a cleaned environment and no shell, so
 * a file planted in the caller's folder never runs and no program is found by
 * bare name there. Returns { ok, status, stdout, stderr }.
 */
function makeRun(io) {
  return (file, args, { input = '', env = null, keep = false } = {}) => {
    const left = Math.min(STEP_MS, timeLeft());
    if (left <= 0) refuse('store/slow');
    const cwd = io.fs.mkdtempSync(join(io.tmp, 'pact-keystore-'));
    try {
      const r = io.spawn(file, args, { cwd, env: env ?? cleanEnv(io.env), input, encoding: 'utf8', shell: false, timeout: left, maxBuffer: 16 * 1024 * 1024, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      if ((r?.error as any)?.code === 'ETIMEDOUT') refuse('store/slow');
      const stdout = typeof r?.stdout === 'string' ? r.stdout : '';
      const stderr = typeof r?.stderr === 'string' ? r.stderr : '';
      return { ok: !r?.error && r?.status === 0, status: r?.status ?? null, stdout, stderr: keep ? stderr : '' };
    } finally {
      try {
        io.fs.rmSync(cwd, { recursive: true, force: true });
      } catch {
        // an empty run folder left behind
      }
    }
  };
}

// ---------------------------------------------------------------- the platform stores, through @napi-rs/keyring

/** The package: the caller's io.keyring (a test's fake), else loaded once through deps-load. A load that fails refuses `store`. */
function keyringOf(io) {
  if (io.keyring) return io.keyring;
  try {
    io.keyring = depsRequire('@napi-rs/keyring');
  } catch {
    refuse('store');
  }
  return io.keyring;
}

/**
 * A package call: any error it throws becomes the fixed `store` refusal, or `store/locked` for an item in a locked
 * keyring whose unlock prompt was dismissed. Its message, which can carry bytes, is dropped.
 */
function fixed(fn) {
  try {
    return fn();
  } catch (e) {
    if (e instanceof Refusal) throw e;
    return refuse(String(e?.message).includes('unlock prompt was dismissed') ? 'store/locked' : 'store');
  }
}

// On Linux, the Secret Service, never the kernel keyring an unset store falls back to, which doesn't survive a reboot.
const ENTRY_OPTIONS = Object.freeze({ linux: Object.freeze({ store: 'secret-service' }) });

/**
 * The new names (D9): service `the-pact/<namespace>`, account the target, the
 * raw bytes. On Windows the entry is made with the target as its TargetName,
 * the slot the old name already holds, so Windows has one name.
 */
function packageNames(io, namespace) {
  const service = `the-pact/${namespace}`;
  const entry = t => {
    checkTarget(t);
    const { Entry } = keyringOf(io);
    return io.platform === 'win32' ? Entry.withTarget(t, service, t) : new Entry(service, t, ENTRY_OPTIONS);
  };
  return {
    read: t =>
      fixed(() => {
        const v = entry(t).getSecret();
        return v === null || v === undefined ? null : Buffer.from(v);
      }),
    write: (t, bytes) => fixed(() => void entry(t).setSecret(Uint8Array.from(Buffer.from(bytes)))),
    delete: t => fixed(() => void entry(t).deleteCredential()),
  };
}

/**
 * The macOS Keychain, through /usr/bin/security, not the package (PACT-322
 * S9): an item trusts the program that wrote it, and /usr/bin/security is
 * Apple-signed and stays put, while node changes with each upgrade, so an item
 * node wrote, or one it reads, would show an access prompt. Generic passwords
 * under account the-pact, service <target>, the bytes as base64 text. A write
 * goes as one command line on `security -i`'s standard input, so the key is
 * never in an argument; -i exits 0 whatever its command did, so the write
 * reads the item back. `io.keychain` names a throwaway keychain for the tests;
 * a run from the command line never sets it, and no environment variable does,
 * so the user's default keychain is used. A locked keychain fails every call.
 */
const SECURITY = '/usr/bin/security';
const WORD_RE = /^[A-Za-z0-9+/=._-]+$/;
function keychain(io) {
  const run = makeRun(io);
  const kc = typeof io.keychain === 'string' ? [io.keychain] : [];
  const security = (args, input = '') => run(SECURITY, [...args, ...kc], { input });
  const read = t => {
    checkTarget(t);
    const r = security(['find-generic-password', '-a', 'the-pact', '-s', t, '-w']);
    if (r.status === 44) return null;
    const text = r.stdout.trim();
    if (!r.ok || !B64_TEXT_RE.test(text)) return refuse('store');
    return Buffer.from(text, 'base64');
  };
  return {
    read,
    write(t, bytes) {
      checkTarget(t);
      const data = Buffer.from(bytes);
      // security -i splits its line into words itself: each word is checked, so none can carry a quote, a space or a newline.
      const words = ['add-generic-password', '-U', '-a', 'the-pact', '-s', t, '-w', data.toString('base64'), ...kc];
      if (!words.every(w => WORD_RE.test(w))) refuse('store');
      run(SECURITY, ['-i'], { input: `${words.join(' ')}\n` });
      if (!read(t)?.equals(data)) refuse('store');
    },
    delete(t) {
      checkTarget(t);
      const r = security(['delete-generic-password', '-a', 'the-pact', '-s', t]);
      if (!r.ok && r.status !== 44) refuse('store');
    },
  };
}

/**
 * Two names for each target (D11), while the dual write lasts. The old name
 * decides: a build without the package reads and writes only the old name, so
 * after a rollback and a roll-forward the new name follows it. Only delete
 * removes an old-name item.
 */
function dualNames(old, neu) {
  // A copy to the new name, read back: on a failure or a mismatch the old item is left, and the call refuses store-migrate.
  const copy = (t, v) => {
    let back;
    try {
      neu.write(t, v);
      back = neu.read(t);
    } catch {
      refuse('store-migrate');
    }
    if (!back?.equals(v)) refuse('store-migrate');
  };
  return {
    read(t) {
      const o = old.read(t);
      const n = neu.read(t);
      // Old there: it decides. New missing, or holding another value after a rollback rotated the old: copy it over.
      if (o) {
        if (!n?.equals(o)) copy(t, o);
        return o;
      }
      // New there, old gone: a rollback forgot the target, or a delete stopped halfway. It stays forgotten.
      if (n) neu.delete(t);
      return null;
    },
    write(t, bytes) {
      const data = Buffer.from(bytes);
      old.write(t, data);
      neu.write(t, data);
      if (!neu.read(t)?.equals(data)) refuse('store');
    },
    delete(t) {
      old.delete(t);
      neu.delete(t);
    },
  };
}

/** The Secret Service, under both of its names. */
const secretService = (io, namespace) => ({ kind: 'secret-service', ...dualNames(secretServiceNames(io, namespace), packageNames(io, namespace)) });

/**
 * The Secret Service as forget sees it beside a key folder. A value under either name is there, so read changes nothing
 * and refuses only when it found none and a name didn't answer, `store/locked` first: that one says a token is there. A
 * locked keyring that doesn't say so refuses `store/unlisted`. delete tries both names, whatever the first did.
 */
function serviceToClear(io, namespace) {
  const names = [secretServiceNames(io, namespace, 'store/unlisted'), packageNames(io, namespace)];
  /** Calls each name in turn until one gives a value; a refusal waits until all were tried. */
  const each = (fn: (name: any) => any) => {
    let refused = null;
    for (const name of names) {
      try {
        const v = fn(name);
        if (v) return v;
      } catch (e) {
        if (!refused || isLocked(e)) refused = e;
      }
    }
    if (refused) throw refused;
    return null;
  };
  return { kind: 'secret-service', read: t => each(n => n.read(t)), write: () => refuse('store'), delete: t => void each(n => n.delete(t)) };
}

/**
 * A namespace's backend, picked by platform: an object { kind, read, write,
 * delete }. read gives a Buffer, or null when nothing is stored; delete
 * succeeds when nothing is stored; any other failure refuses `store`, and no
 * call prints or carries a store's own output. It checks a target's
 * characters, not its namespace: makeStore does that.
 */
function makeBackend(io, namespace) {
  if (!NAMESPACES.includes(namespace)) refuse('store');
  if (io.platform === 'win32') return { kind: 'credential-manager', ...packageNames(io, namespace) };
  if (io.platform === 'darwin') return { kind: 'keychain', ...keychain(io) };
  if (io.platform === 'linux') return keyFolderInUse(io, namespace) ? fileStore(io, namespace) : secretService(io, namespace);
  const no = () => refuse('platform');
  return { kind: null, read: no, write: no, delete: no };
}

/**
 * The store a tool keeps its secrets in: its namespace's
 * backend, or with `file` the key folder whatever is there, or with `service`
 * the Secret Service beside a key folder (Linux only, to read and delete), behind a check
 * that refuses `store` for any target outside
 * `the-pact/<namespace>/` before a backend runs.
 */
export function makeStore(io: any, { namespace, file = false, service = false }: { namespace?: string, file?: boolean, service?: boolean } = {}) {
  if (!NAMESPACES.includes(namespace)) refuse('store');
  const root = `the-pact/${namespace}/`;
  const inside = t => {
    // A dot segment never names a target: refused, so no backend that ever read paths could step out of the namespace.
    if (typeof t !== 'string' || !t.startsWith(root) || !TARGET_RE.test(t) || t.split('/').some(s => s === '.' || s === '..')) refuse('store');
  };
  if (service && io.platform !== 'linux') refuse('platform');
  const backend = file ? fileStore(io, namespace) : service ? serviceToClear(io, namespace) : makeBackend(io, namespace);
  return {
    kind: backend.kind,
    read: t => (inside(t), timed(() => backend.read(t))),
    write: (t, bytes) => (inside(t), timed(() => backend.write(t, bytes))),
    delete: t => (inside(t), timed(() => backend.delete(t))),
  };
}

/**
 * pass-cli's own keyring entry for one signet session: the one target outside
 * `the-pact/<namespace>/` the store touches, and only to delete it, only on Windows, only by this exact shape.
 */
export const PASS_CLI_KEY_RE = /^cli-local-key:[0-9a-f]{64}\.ProtonPassCLI$/;
export function deletePassCliKey(io: any, target: unknown) {
  if (io.platform !== 'win32' || typeof target !== 'string' || !PASS_CLI_KEY_RE.test(target)) refuse('store');
  fixed(() => void keyringOf(io).Entry.withTarget(target as string, 'the-pact', 'the-pact').deleteCredential());
}

/** Every target is ASCII from this set; a store refuses any other. */
const TARGET_RE = /^[A-Za-z0-9._/-]{1,200}$/;
const checkTarget = t => {
  if (typeof t !== 'string' || !TARGET_RE.test(t)) refuse('store');
};
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
/** An old name's stored text: base64 of at least one byte. */
const B64_TEXT_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * The Secret Service's old names (Linux and WSL), through libsecret's
 * secret-tool, which the package can't address: each item carries two
 * attributes, pact-store=the-pact-<namespace> and pact-target=<target>, and
 * holds the bytes as base64 text, written on standard input, never in an
 * argument. secret-tool needs DBUS_SESSION_BUS_ADDRESS and XDG_RUNTIME_DIR,
 * which the cleaned environment keeps. Its stderr is kept to tell "nothing
 * stored" (exit 1, no output at all) from a failure, and is never printed.
 * Kept until the dual write ends (PACT-315 S10).
 */
const SECRET_TOOL = '/usr/bin/secret-tool';
/** Asks the default collection whether it is locked, which prompts for nothing. */
const LOCKED_ARGS = ['--session', '--print-reply=literal', '--reply-timeout=5000', '--dest=org.freedesktop.secrets', '/org/freedesktop/secrets/aliases/default', 'org.freedesktop.DBus.Properties.Get', 'string:org.freedesktop.Secret.Collection', 'string:Locked'];
function secretServiceNames(io, namespace, unlisted = 'store/locked') {
  const run = makeRun(io);
  // Each namespace's items carry their own pact-store value.
  const STORE = `the-pact-${namespace}`;
  const tool = (args, input = '') => run(SECRET_TOOL, args, { input, keep: true });
  // search also lists locked items. What it prints, which can hold the value, goes no further.
  const refuseLocked = t => {
    // What the list leaves out may still be there in a locked keyring, so the lock itself is asked too.
    const lock = /\bboolean true\b/.test(run('/usr/bin/dbus-send', LOCKED_ARGS).stdout);
    const r = tool(['search', 'pact-store', STORE, 'pact-target', t]);
    if (r.stdout.trim() !== '') refuse('store/locked');
    if (!r.ok && !(r.status === 1 && r.stderr.trim() === '')) refuse('store');
    if (lock) refuse(unlisted);
  };
  const read = t => {
    checkTarget(t);
    const r = tool(['lookup', 'pact-store', STORE, 'pact-target', t]);
    if (r.status === 1 && r.stdout === '' && r.stderr.trim() === '') return refuseLocked(t), null;
    const text = r.stdout.trim();
    if (!r.ok || !B64_TEXT_RE.test(text)) return refuse('store');
    return Buffer.from(text, 'base64');
  };
  return {
    read,
    write(t, bytes) {
      checkTarget(t);
      const data = Buffer.from(bytes);
      const r = tool(['store', `--label=the-pact ${t}`, 'pact-store', STORE, 'pact-target', t], data.toString('base64'));
      if (!r.ok) refuse(r.stderr.includes('locked') ? 'store/locked' : 'store');
      // A store that answered 0 but kept something else, or nothing, is a failure.
      if (!read(t)?.equals(data)) refuse('store');
    },
    delete(t) {
      checkTarget(t);
      const r = tool(['clear', 'pact-store', STORE, 'pact-target', t]);
      if (!r.ok && !(r.status === 1 && r.stderr.trim() === '')) refuse('store');
      refuseLocked(t);
    },
  };
}

// ---------------------------------------------------------------- the key folder (Linux, setup --store file only)

/** A namespace's key folder: a fixed path under the caller's home, outside ~/.pact, which sessions read. */
export const keyFolder = (home, namespace) => join(home, '.local', 'share', `the-pact-${namespace}`);
const ENTRY_RE = /^[0-9a-f]{64}$/;
const TEMP_RE = /^[0-9a-f]{64}\.[0-9a-f]{16}\.tmp$/;

/** Whether anything is at the key folder's path, as lstat sees it: a file, a link or a path lstat cannot read counts, and then every call refuses. */
export function keyFolderInUse(io, namespace) {
  try {
    io.fs.lstatSync(keyFolder(io.home, namespace));
    return true;
  } catch (e) {
    return e?.code !== 'ENOENT';
  }
}

/**
 * The file store: one file per target in the key folder, named by the
 * target's SHA-256 hex, mode 0600, holding {"target": ..., "data": <base64>}.
 * The folder is mode 0700. It checks no owner, mode or link on a read: the
 * threat model puts other local accounts out of scope.
 */
function fileStore(io, namespace) {
  const dir = keyFolder(io.home, namespace);
  /** true when the folder is there, false when nothing is; anything but a folder refuses. */
  const present = () => {
    let st;
    try {
      st = io.fs.lstatSync(dir);
    } catch (e) {
      if (e?.code === 'ENOENT') return false;
      return refuse('store');
    }
    return st.isDirectory() ? true : refuse('store');
  };
  const entry = t => join(dir, createHash('sha256').update(t, 'utf8').digest('hex'));
  const parse = (text, t) => {
    let v;
    try {
      v = JSON.parse(text);
    } catch {
      return refuse('store');
    }
    if (!isObject(v) || typeof v.target !== 'string' || !TARGET_RE.test(v.target) || typeof v.data !== 'string' || !B64_RE.test(v.data)) return refuse('store');
    if (t !== undefined && v.target !== t) return refuse('store');
    return v;
  };
  const readEntry = (path, t) => {
    let text;
    try {
      text = io.fs.readFileSync(path, 'utf8');
    } catch (e) {
      if (e?.code === 'ENOENT') return null;
      return refuse('store');
    }
    return parse(text, t);
  };
  return {
    kind: 'file',
    read(t) {
      checkTarget(t);
      if (!present()) return null;
      const v = readEntry(entry(t), t);
      return v ? Buffer.from(v.data, 'base64') : null;
    },
    write(t, bytes) {
      checkTarget(t);
      if (!present()) refuse('store');
      const final = entry(t);
      const temp = `${final}.${randomBytes(8).toString('hex')}.tmp`;
      let fd = null;
      try {
        fd = io.fs.openSync(temp, 'wx', 0o600);
        io.fs.writeSync(fd, JSON.stringify({ target: t, data: Buffer.from(bytes).toString('base64') }));
        io.fs.fsyncSync(fd);
        io.fs.closeSync(fd);
        fd = null;
        io.fs.renameSync(temp, final);
      } catch {
        try {
          if (fd !== null) io.fs.closeSync(fd);
        } catch {
          // closing is best effort; the removal below is what matters
        }
        try {
          io.fs.unlinkSync(temp);
        } catch {
          // never made, or already gone
        }
        refuse('store');
      }
    },
    delete(t) {
      checkTarget(t);
      if (!present()) return;
      try {
        io.fs.unlinkSync(entry(t));
      } catch (e) {
        if (e?.code !== 'ENOENT') refuse('store');
      }
    },
  };
}

/** The paths of the temp files a write of `target` left in the key folder. Each can hold a token, so a tool names it, and never reads it. */
export function leftTemps(io, namespace, target): string[] {
  const dir = keyFolder(io.home, namespace);
  const own = createHash('sha256').update(target, 'utf8').digest('hex');
  try {
    return io.fs.readdirSync(dir).filter(n => TEMP_RE.test(n) && n.startsWith(own)).map(n => join(dir, n));
  } catch {
    return [];
  }
}

/** After forget: remove the file store's leftover temp files, then the folder if it is empty. The paths of the temp files it could not delete. */
export function tidyKeyFolder(io, namespace): string[] {
  const dir = keyFolder(io.home, namespace);
  let names;
  try {
    names = io.fs.readdirSync(dir);
  } catch (e) {
    if (e?.code === 'ENOENT') return [];
    return refuse('store');
  }
  const stuck: string[] = [];
  for (const n of names.filter(x => TEMP_RE.test(x))) {
    try {
      io.fs.unlinkSync(join(dir, n));
    } catch (e) {
      if (e?.code !== 'ENOENT') stuck.push(join(dir, n));
    }
  }
  try {
    io.fs.rmdirSync(dir);
  } catch {
    // not empty: another provider's entry, or a temp file named above
  }
  return stuck;
}
