// PACT-322, S9 T2: the checks made first, on CI's three OSes, before the key
// store moves onto @napi-rs/keyring. A temporary file: its findings go on the
// issue, and it is removed before Test. It runs only when CI and
// PACT_KEYRING_TESTS=1 are both set, and touches only probe items under
// the-pact/signet/probe-<random>, removed in finally. No value it reads is printed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { depsRequire } from '../../pact/deps-load.mjs';

const REAL = Boolean(process.env.CI) && process.env.PACT_KEYRING_TESTS === '1';
const SVC = 'the-pact/signet';
const probe = () => `${SVC}/probe-${randomBytes(6).toString('hex')}`;
const bytes = () => randomBytes(24);
const say = (/** @type {string} */ line) => process.stdout.write(`# S9 ${process.platform}: ${line}\n`);

// Windows: the base's writer, as a test-only CredWriteW call: Persist 2, UserName the-pact, the raw bytes.
const PS_WRITE = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ProbeCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct CREDENTIAL {
    public uint Flags; public uint Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize; public IntPtr CredentialBlob; public uint Persist;
    public uint AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredWriteW(ref CREDENTIAL c, uint flags);
  public static void Write(string target, string b64, string user) {
    byte[] blob = Convert.FromBase64String(b64);
    IntPtr buf = Marshal.AllocHGlobal(blob.Length);
    try {
      Marshal.Copy(blob, 0, buf, blob.Length);
      CREDENTIAL c = new CREDENTIAL();
      c.Type = 1; c.TargetName = target; c.UserName = user; c.CredentialBlobSize = (uint)blob.Length; c.CredentialBlob = buf; c.Persist = 2;
      if (!CredWriteW(ref c, 0)) throw new Exception("CredWriteW " + Marshal.GetLastWin32Error());
    } finally { Marshal.FreeHGlobal(buf); }
  }
}
'@
$t = [Console]::In.ReadLine(); $b = [Console]::In.ReadLine(); $u = [Console]::In.ReadLine()
[ProbeCred]::Write($t, $b, $u)`;
const winWrite = (/** @type {string} */ target, /** @type {Buffer} */ data, user = 'the-pact') => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS_WRITE, 'utf16le').toString('base64')], { input: `${target}\n${data.toString('base64')}\n${user}\n`, encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, 'the fixture writer ran');
};

test('S9 T2 probe: @napi-rs/keyring against the base names, on this OS', { skip: !REAL && 'CI and PACT_KEYRING_TESTS=1 only' }, () => {
  const { Entry, findCredentials } = depsRequire('@napi-rs/keyring');
  const opts = { linux: { store: 'secret-service' } };
  const made = [];
  try {
    // findCredentials filters by service: a decoy under another service never shows.
    const decoySvc = `the-pact-probe-decoy-${randomBytes(4).toString('hex')}`;
    const t = probe();
    const data = bytes();
    const entry = process.platform === 'win32' ? Entry.withTarget(t, SVC, t) : new Entry(SVC, t, opts);
    const decoy = process.platform === 'win32' ? Entry.withTarget(`${decoySvc}/x`, decoySvc, `${decoySvc}/x`) : new Entry(decoySvc, 'x', opts);
    made.push(entry, decoy);
    entry.setSecret(data);
    decoy.setSecret(bytes());
    assert.deepEqual(Buffer.from(entry.getSecret() ?? []), data, 'the new name reads back its bytes');
    // Reported, not asserted: upstream's Windows filter is `*.<service>` (D12, the lead decides).
    for (const [label, args] of [['service', [SVC]], ['service and target filter', [SVC, `${SVC}/*`]]]) {
      try {
        const found = findCredentials(...args);
        say(`findCredentials(${label}) returned ${found.length} item(s); the probe's: ${found.some(c => c.account === t)}; the decoy's: ${found.some(c => c.account.startsWith(decoySvc) || c.account === 'x')}`);
      } catch {
        say(`findCredentials(${label}) threw`);
      }
    }

    if (process.platform === 'win32') {
      // The base's item: the same TargetName, Persist 2, UserName the-pact.
      const base = probe();
      const baseData = bytes();
      winWrite(base, baseData);
      const baseEntry = Entry.withTarget(base, SVC, base);
      made.push(baseEntry);
      assert.deepEqual(Buffer.from(baseEntry.getSecret() ?? []), baseData, 'withTarget reads the base-written item');
      // CredReadW's Persist field: 2 local machine, 3 enterprise (cmdkey prints no persistence for generic items).
      const PS_PERSIST = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ProbeCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct CREDENTIAL {
    public uint Flags; public uint Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize; public IntPtr CredentialBlob; public uint Persist;
    public uint AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CredReadW(string t, uint type, uint flags, out IntPtr c);
  [DllImport("advapi32.dll")] static extern void CredFree(IntPtr c);
  public static uint Persist(string target) {
    IntPtr p;
    if (!CredReadW(target, 1, 0, out p)) return 0;
    try { return ((CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL))).Persist; } finally { CredFree(p); }
  }
}
'@
[ProbeCred]::Persist([Console]::In.ReadLine())`;
      const persistOf = target => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS_PERSIST, 'utf16le').toString('base64')], { input: `${target}\n`, encoding: 'utf8', timeout: 60_000 }).stdout.trim();
      const persist = persistOf(t);
      say(`the package's write has Persist ${persist} (2 local machine, 3 enterprise)`);
      say(`the base fixture has Persist ${persistOf(base)} before the package rewrites it`);
      baseEntry.setSecret(baseData);
      say(`a base item rewritten by the package has Persist ${persistOf(base)}`);
      assert.equal(persist, '3');
    }

    if (process.platform === 'darwin') {
      const base = probe();
      const baseData = bytes();
      const add = spawnSync('/usr/bin/security', ['add-generic-password', '-a', 'the-pact', '-s', base, '-w', baseData.toString('base64')], { encoding: 'utf8', timeout: 30_000 });
      assert.equal(add.status, 0, 'security wrote the base item');
      made.push({ deleteCredential: () => spawnSync('/usr/bin/security', ['delete-generic-password', '-a', 'the-pact', '-s', base], { timeout: 30_000 }) });
      // In a child under a 10-second limit, so an access prompt shows as a timeout, never a hang.
      const loader = new URL('../../pact/deps-load.mjs', import.meta.url).href;
      const code = `const { depsRequire } = await import(${JSON.stringify(loader)}); const { Entry } = depsRequire('@napi-rs/keyring'); const v = new Entry(process.argv[1], 'the-pact').getPassword(); process.stdout.write(v === ${JSON.stringify(baseData.toString('base64'))} ? 'same' : 'differs');`;
      const started = Date.now();
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', code, base], { encoding: 'utf8', timeout: 10_000 });
      say(`the base item read through Entry(target, 'the-pact'): ${r.error ? `no answer in 10 s (${r.error.code})` : r.stdout} in ${Date.now() - started} ms`);
      // Recorded on PACT-322 (it timed out: the access prompt); macOS stays on /usr/bin/security, so this is reported only.
      const login = join(homedir(), 'Library', 'Keychains', 'login.keychain-db');
      const where = spawnSync('/usr/bin/security', ['find-generic-password', '-s', SVC, '-a', t, login], { encoding: 'utf8', timeout: 30_000 });
      say(`the package's item is in the login keychain file: ${where.status === 0}; default keychain: ${spawnSync('/usr/bin/security', ['default-keychain'], { encoding: 'utf8', timeout: 30_000 }).stdout.trim().split('/').at(-1)}`);
      assert.equal(where.status, 0, 'the package wrote to the login keychain file, which iCloud does not sync');
    }

    if (process.platform === 'linux') {
      const base = probe();
      const baseData = bytes();
      const st = spawnSync('secret-tool', ['store', `--label=the-pact ${base}`, 'pact-store', 'the-pact-signet', 'pact-target', base], { input: baseData.toString('base64'), encoding: 'utf8', timeout: 30_000 });
      assert.equal(st.status, 0, 'secret-tool wrote the base item');
      made.push({ deleteCredential: () => spawnSync('secret-tool', ['clear', 'pact-store', 'the-pact-signet', 'pact-target', base], { timeout: 30_000 }) });
      const lk = spawnSync('secret-tool', ['lookup', 'pact-store', 'the-pact-signet', 'pact-target', base], { encoding: 'utf8', timeout: 30_000 });
      assert.equal(lk.stdout.trim(), baseData.toString('base64'), 'secret-tool reads it back');
      // What the package's write shows to secret-tool: the attributes it stores.
      const seen = spawnSync('secret-tool', ['search', '--all', 'service', SVC], { encoding: 'utf8', timeout: 30_000 });
      const attrs = `${seen.stdout}\n${seen.stderr}`.split('\n').filter(l => l.startsWith('attribute.')).map(l => l.replace(/ = .*/, ''));
      say(`the package's item carries the attributes: ${[...new Set(attrs)].sort().join(', ')}`);
      entry.deleteCredential();
      const keys = existsSync('/proc/keys') ? readFileSync('/proc/keys', 'utf8') : '';
      say(`/proc/keys holds a the-pact key after write, read, list and delete: ${keys.includes('the-pact')}`);
      assert.equal(keys.includes('the-pact'), false);
    }
  } finally {
    for (const e of made) {
      try {
        e.deleteCredential();
      } catch {
        // already gone
      }
    }
  }
});
