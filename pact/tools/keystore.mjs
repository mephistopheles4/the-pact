// The pact's shared key store:
// one interface { kind, read, write, delete, list } over the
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
// Every side effect goes through the caller's `io` object (platform, env, home,
// tmp, spawn, fs, secrets), so a test injects fakes. Refusals carry an id,
// `store` or `platform`, never a store's own output. Node 24 or later, ESM,
// node: built-ins only.

import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';

/** The callers the store serves; each keeps its targets under the-pact/<namespace>/. */
export const NAMESPACES = Object.freeze(['signet', 'linear-app']);

/** A refusal: an id the calling tool turns into its own fixed words, never a message. */
export class Refusal extends Error {
  constructor(id) {
    super(id);
    this.id = id;
  }
}
const refuse = id => {
  throw new Refusal(id);
};
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Remember a value that must never be printed or written (the caller's io.secrets). */
function guard(io, ...values) {
  for (const v of values) if (typeof v === 'string' && v.length >= 8) io.secrets.add(v);
}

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
/** @type {number | undefined} the deadline of the store operation, or of the work under a lease, this process is in */
let deadline;
/** Runs one store operation with its deadline set; inside a lease's deadline, that one holds. @template T @param {() => T} fn @returns {T} */
function timed(fn) {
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
 * @param {number} ms
 * @returns {() => void}
 */
export function startDeadline(ms) {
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
      if (/** @type {any} */ (r?.error)?.code === 'ETIMEDOUT') refuse('store/slow');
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

// ---------------------------------------------------------------- the credential store (Windows Credential Manager)

// One fixed script, passed with -EncodedCommand. Its text holds no secret.
// It reads three lines on standard input (the operation, the target and the
// data, each base64) and answers on standard output; it touches a secret only
// through .NET calls, never as a cmdlet parameter, a pipeline value or host
// output, so no script-block, module or transcript log records one.
const PS_SOURCE = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class PactCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct CREDENTIAL {
    public uint Flags; public uint Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize; public IntPtr CredentialBlob; public uint Persist;
    public uint AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredReadW(string t, uint type, uint flags, out IntPtr p);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredWriteW(ref CREDENTIAL c, uint flags);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredDeleteW(string t, uint type, uint flags);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredEnumerateW(string f, uint flags, out uint count, out IntPtr p);
  [DllImport("advapi32.dll")] static extern void CredFree(IntPtr p);
  static string Text(string b64) { return Encoding.UTF8.GetString(Convert.FromBase64String(b64)); }
  public static void Run() {
    string op = Console.In.ReadLine(), target = Text(Console.In.ReadLine() ?? ""), data = Console.In.ReadLine() ?? "";
    int err;
    if (op == "read") {
      IntPtr p;
      if (!CredReadW(target, 1, 0, out p)) { err = Marshal.GetLastWin32Error(); Console.Out.Write(err == 1168 ? "NONE" : "ERR " + err); return; }
      CREDENTIAL c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
      byte[] blob = new byte[c.CredentialBlobSize];
      if (c.CredentialBlobSize > 0) Marshal.Copy(c.CredentialBlob, blob, 0, blob.Length);
      CredFree(p);
      Console.Out.Write("OK " + Convert.ToBase64String(blob));
    } else if (op == "write") {
      byte[] blob = Convert.FromBase64String(data);
      IntPtr buf = Marshal.AllocHGlobal(blob.Length);
      try {
        Marshal.Copy(blob, 0, buf, blob.Length);
        CREDENTIAL c = new CREDENTIAL();
        c.Type = 1; c.TargetName = target; c.UserName = "the-pact"; c.CredentialBlobSize = (uint)blob.Length; c.CredentialBlob = buf; c.Persist = 2;
        if (!CredWriteW(ref c, 0)) { Console.Out.Write("ERR " + Marshal.GetLastWin32Error()); return; }
      } finally { Marshal.FreeHGlobal(buf); }
      Console.Out.Write("OK");
    } else if (op == "delete") {
      if (!CredDeleteW(target, 1, 0)) { err = Marshal.GetLastWin32Error(); Console.Out.Write(err == 1168 ? "OK" : "ERR " + err); return; }
      Console.Out.Write("OK");
    } else if (op == "list") {
      uint n; IntPtr arr;
      if (!CredEnumerateW(target + "*", 0, out n, out arr)) { err = Marshal.GetLastWin32Error(); Console.Out.Write(err == 1168 ? "OK" : "ERR " + err); return; }
      StringBuilder sb = new StringBuilder("OK");
      for (int i = 0; i < n; i++) {
        IntPtr q = Marshal.ReadIntPtr(arr, i * IntPtr.Size);
        CREDENTIAL c = (CREDENTIAL)Marshal.PtrToStructure(q, typeof(CREDENTIAL));
        sb.Append("\n").Append(Convert.ToBase64String(Encoding.UTF8.GetBytes(c.TargetName)));
      }
      CredFree(arr);
      Console.Out.Write(sb.ToString());
    } else { Console.Out.Write("ERR usage"); }
  }
}
'@
[PactCred]::Run()`;

/** The encoded form of the script, as -EncodedCommand wants it: base64 of UTF-16LE. */
export const PS_ENCODED = Buffer.from(PS_SOURCE, 'utf16le').toString('base64');
export const PS_SCRIPT = PS_SOURCE;

/**
 * A namespace's backend, picked by platform: an object
 * { kind, read, write, delete, list }. read gives a Buffer, or null when
 * nothing is stored; delete succeeds when nothing is stored; any other failure
 * refuses `store`, and no call prints or carries a store's own output. It
 * checks a target's characters, not its namespace: makeStore does that.
 */
function makeBackend(io, namespace) {
  if (!NAMESPACES.includes(namespace)) refuse('store');
  if (io.platform === 'win32') return credentialManager(io);
  if (io.platform === 'darwin') return keychain(io);
  if (io.platform === 'linux') return keyFolderInUse(io, namespace) ? fileStore(io, namespace) : secretService(io, namespace);
  const no = () => refuse('platform');
  return { kind: null, read: no, write: no, delete: no, list: no };
}

/**
 * The store a tool keeps its secrets in: its namespace's
 * backend, or with `file` the key folder whatever is there, behind a check
 * that refuses `store` for any target or list prefix outside
 * `the-pact/<namespace>/` before a backend runs.
 * @param {any} io
 * @param {{ namespace?: string, file?: boolean }} [options]
 */
export function makeStore(io, { namespace, file = false } = {}) {
  if (!NAMESPACES.includes(namespace)) refuse('store');
  const root = `the-pact/${namespace}/`;
  const inside = t => {
    // A dot segment never names a target: refused, so no backend that ever read paths could step out of the namespace.
    if (typeof t !== 'string' || !t.startsWith(root) || !TARGET_RE.test(t) || t.split('/').some(s => s === '.' || s === '..')) refuse('store');
  };
  const backend = file ? fileStore(io, namespace) : makeBackend(io, namespace);
  return {
    kind: backend.kind,
    read: t => (inside(t), timed(() => backend.read(t))),
    write: (t, bytes) => (inside(t), timed(() => backend.write(t, bytes))),
    delete: t => (inside(t), timed(() => backend.delete(t))),
    list: prefix => (inside(prefix), timed(() => backend.list(prefix))),
  };
}

/**
 * pass-cli's own keyring entry for one signet session: the one target outside
 * `the-pact/<namespace>/` the store touches, and only to delete it, only on Windows, only by this exact shape.
 */
export const PASS_CLI_KEY_RE = /^cli-local-key:[0-9a-f]{64}\.ProtonPassCLI$/;
/** @param {any} io @param {unknown} target */
export function deletePassCliKey(io, target) {
  if (io.platform !== 'win32' || typeof target !== 'string' || !PASS_CLI_KEY_RE.test(target)) refuse('store');
  credentialManager(io).delete(/** @type {string} */ (target));
}

/** Every target is ASCII from this set; a store refuses any other. */
const TARGET_RE = /^[A-Za-z0-9._/-]{1,200}$/;
const checkTarget = t => {
  if (typeof t !== 'string' || !TARGET_RE.test(t)) refuse('store');
};
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * The macOS Keychain, through /usr/bin/security: generic passwords under
 * account the-pact, service <target>, the bytes as base64 text. A write goes
 * as one command line on `security -i`'s standard input, so the key is never
 * in an argument; -i exits 0 whatever its command did, so the write reads the
 * item back. `io.keychain` names a throwaway keychain for the tests; a run
 * from the command line never sets it, and no environment variable does, so
 * the user's default keychain is used. A locked keychain fails every call.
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
    if (!r.ok || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return refuse('store');
    return Buffer.from(text, 'base64');
  };
  return {
    kind: 'keychain',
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
    list(prefix) {
      // Without -d, dump-keychain decrypts nothing: it prints each item's attributes only.
      const r = security(['dump-keychain']);
      if (!r.ok) return refuse('store');
      const found = [];
      for (const record of r.stdout.split(/^keychain: /m)) {
        if (!/^\s*"acct"<blob>="the-pact"$/m.test(record)) continue;
        const svce = /^\s*"svce"<blob>="([^"]*)"$/m.exec(record)?.[1];
        if (svce !== undefined && TARGET_RE.test(svce) && svce.startsWith(prefix)) found.push(svce);
      }
      return [...new Set(found)];
    },
  };
}

/**
 * A Secret Service (Linux and WSL), such as gnome-keyring, through libsecret's
 * secret-tool. Each item carries two attributes, pact-store=the-pact-<namespace>
 * and pact-target=<target>, and holds the bytes as base64 text. secret-tool needs
 * DBUS_SESSION_BUS_ADDRESS and XDG_RUNTIME_DIR, which the cleaned environment
 * keeps. Its stderr is kept to tell "nothing stored" (exit 1, no output at all)
 * from a failure, and is never printed.
 */
const SECRET_TOOL = '/usr/bin/secret-tool';
function secretService(io, namespace) {
  const run = makeRun(io);
  // Each namespace's items carry their own pact-store value, so a list decrypts no other tool's secrets.
  const STORE = `the-pact-${namespace}`;
  const tool = (args, input = '') => run(SECRET_TOOL, args, { input, keep: true });
  const quiet = r => r.status === 1 && r.stdout === '' && r.stderr.trim() === '';
  const read = t => {
    checkTarget(t);
    const r = tool(['lookup', 'pact-store', STORE, 'pact-target', t]);
    if (quiet(r)) return null;
    const text = r.stdout.trim();
    if (!r.ok || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return refuse('store');
    return Buffer.from(text, 'base64');
  };
  return {
    kind: 'secret-service',
    read,
    write(t, bytes) {
      checkTarget(t);
      const data = Buffer.from(bytes);
      if (!tool(['store', `--label=the-pact ${t}`, 'pact-store', STORE, 'pact-target', t], data.toString('base64')).ok) refuse('store');
      // A store that answered 0 but kept something else, or nothing, is a failure.
      if (!read(t)?.equals(data)) refuse('store');
    },
    delete(t) {
      checkTarget(t);
      const r = tool(['clear', 'pact-store', STORE, 'pact-target', t]);
      if (!r.ok && !(r.status === 1 && r.stderr.trim() === '')) refuse('store');
    },
    list(prefix) {
      const r = tool(['search', '--all', 'pact-store', STORE]);
      if (quiet(r)) return [];
      if (!r.ok) return refuse('store');
      // search prints every item's secret: each is withheld before anything prints.
      const lines = `${r.stdout}\n${r.stderr}`.split(/\r?\n/);
      for (const l of lines) if (l.startsWith('secret = ')) guard(io, l.slice('secret = '.length).trim());
      // The target attributes, on whichever stream this secret-tool prints them; else the labels setup wrote.
      const pick = re => lines.map(l => re.exec(l)?.[1]).filter(v => v !== undefined);
      const attrs = pick(/^attribute\.pact-target = (\S+)$/);
      const found = attrs.length ? attrs : pick(/^label = the-pact (\S+)$/);
      return [...new Set(found)].filter(t => TARGET_RE.test(t) && t.startsWith(prefix));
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
    list(prefix) {
      if (!present()) return [];
      let names;
      try {
        names = io.fs.readdirSync(dir);
      } catch {
        return refuse('store');
      }
      return names.filter(n => ENTRY_RE.test(n)).map(n => readEntry(join(dir, n))?.target).filter(t => typeof t === 'string' && t.startsWith(prefix));
    },
  };
}

/** After forget: remove the file store's leftover temp files, then the folder if it is empty. 'removed', 'left', or 'none' when there is no folder. */
export function tidyKeyFolder(io, namespace) {
  const dir = keyFolder(io.home, namespace);
  let names;
  try {
    names = io.fs.readdirSync(dir);
  } catch (e) {
    if (e?.code === 'ENOENT') return 'none';
    return refuse('store');
  }
  for (const n of names.filter(x => TEMP_RE.test(x))) {
    try {
      io.fs.unlinkSync(join(dir, n));
    } catch {
      // left; the folder then stays, and forget says so
    }
  }
  try {
    io.fs.rmdirSync(dir);
    return 'removed';
  } catch {
    return 'left';
  }
}

/** Windows Credential Manager: read, write, delete and list generic credentials, each one PowerShell call. */
function credentialManager(io) {
  const run = makeRun(io);
  const root = envGet(io.env, 'SYSTEMROOT');
  const ps = `${/^[A-Za-z]:\\[A-Za-z0-9 _.\\-]{1,120}$/.test(root ?? '') ? root : 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
  const call = (op, target, data) => {
    const input = `${op}\n${Buffer.from(target, 'utf8').toString('base64')}\n${data ? data.toString('base64') : ''}\n`;
    const r = run(ps, ['-NoProfile', '-NonInteractive', '-NoLogo', '-EncodedCommand', PS_ENCODED], { input });
    const lines = r.stdout.trim().split(/\r?\n/);
    if (!r.ok || !lines.length) refuse('store');
    return lines;
  };
  return {
    kind: 'credential-manager',
    read(target) {
      const [first] = call('read', target);
      if (first === 'NONE') return null;
      const m = /^OK ([A-Za-z0-9+/]*={0,2})$/.exec(first);
      if (!m) refuse('store');
      return Buffer.from(m[1], 'base64');
    },
    write(target, bytes) {
      if (call('write', target, bytes)[0] !== 'OK') refuse('store');
    },
    delete(target) {
      if (call('delete', target)[0] !== 'OK') refuse('store');
    },
    list(prefix) {
      const [first, ...rest] = call('list', prefix);
      if (first !== 'OK') refuse('store');
      return rest.filter(l => l).map(l => Buffer.from(l, 'base64').toString('utf8'));
    },
  };
}
