// Fakes of what the key store reaches its platform stores through: the @napi-rs/keyring package and, on Linux,
// secret-tool. The key store's own tests use them, and the tools' tests that need a Secret Service.
import assert from 'node:assert/strict';

export const SECRET = 'a-secret-the-package-carried';

/**
 * A fake @napi-rs/keyring: one Map, keyed by service and account, or by target
 * for a withTarget entry (Windows). Every call is counted; `fail` makes a named
 * call throw an error that carries a secret, which must never surface, and
 * `locked` in it makes every call on an item there fail as a locked keyring's do;
 * with `hidden`, a locked keyring that shows nothing it holds, every item reads as missing.
 */
export function fakeKeyring(fail = new Set<string>()) {
  const items = new Map();
  const calls = [];
  const act = (name, fn, key?) => {
    calls.push(name);
    if (fail.has('hidden') && name !== 'setSecret') return name === 'getSecret' ? null : false;
    if (fail.has(name)) throw new Error(`keyring said ${SECRET}`);
    if (fail.has('locked') && (name === 'setSecret' || items.has(key))) throw new Error("Couldn't access platform storage: Secret Service: unlock prompt was dismissed");
    return fn();
  };
  class Entry {
    declare key: string;
    constructor(service, account, options) {
      calls.push(['new', service, account, options]);
      this.key = `${service}|${account}`;
    }
    static withTarget(target, service, account) {
      calls.push(['withTarget', target, service, account]);
      const e = Object.create(Entry.prototype);
      e.key = `target|${target}`;
      return e;
    }
    getSecret() {
      return act('getSecret', () => (items.has(this.key) ? [...items.get(this.key)] : null), this.key);
    }
    setSecret(u8) {
      assert.ok(u8 instanceof Uint8Array);
      act('setSecret', () => items.set(this.key, Buffer.from(u8)));
    }
    getPassword() {
      return act('getPassword', () => (items.has(this.key) ? items.get(this.key).toString('utf8') : null));
    }
    setPassword(text) {
      act('setPassword', () => items.set(this.key, Buffer.from(text, 'utf8')));
    }
    deleteCredential() {
      return act('deleteCredential', () => items.delete(this.key), this.key);
    }
  }
  return { keyring: { Entry, findCredentials: () => assert.fail('no call lists') }, items, calls, fail };
}

/**
 * A fake secret-tool on a Map keyed by pact-store and pact-target, as the Linux old names are. `locked` in `fail`
 * is a locked keyring, whose items search also lists, and `hidden` one that lists none. It is dbus-send too, for the lock itself.
 */
export function fakeSecretTool(fail = new Set<string>()) {
  const items = new Map();
  const spawns = [];
  const spawn = (file, args, opts) => {
    spawns.push([file, args, opts]);
    if (file === '/usr/bin/dbus-send') return fail.has('dbus-send') ? { status: null, stdout: '', stderr: '', error: new Error('ENOENT') } : { status: 0, stdout: `   variant       boolean ${fail.has('locked') || fail.has('hidden')}\n`, stderr: '' };
    assert.equal(file, '/usr/bin/secret-tool');
    if (fail.has(args[0])) return { status: 2, stdout: '', stderr: 'secret-tool failed' };
    const key = `${args[args.indexOf('pact-store') + 1]}|${args[args.indexOf('pact-target') + 1]}`;
    if (fail.has('hidden') && args[0] !== 'store') return { status: args[0] === 'search' ? 0 : 1, stdout: '', stderr: '' };
    if (args[0] === 'search') return { status: 0, stdout: items.has(key) ? `[/1]\nlabel = the-pact\n${fail.has('locked') ? '' : `secret = ${items.get(key)}\n`}` : '', stderr: '' };
    if (fail.has('locked')) return { status: 1, stdout: '', stderr: args[0] === 'store' ? 'secret-tool: Cannot create an item in a locked collection\n' : '' };
    if (args[0] === 'lookup') return items.has(key) ? { status: 0, stdout: `${items.get(key)}\n`, stderr: '' } : { status: 1, stdout: '', stderr: '' };
    if (args[0] === 'store') return items.set(key, opts.input), { status: 0, stdout: '', stderr: '' };
    if (args[0] === 'clear') return items.delete(key), { status: 0, stdout: '', stderr: '' };
    return assert.fail(`secret-tool ${args[0]}`);
  };
  return { items, spawns, spawn, fail };
}

/** A whole Secret Service: both fakes, with one `fail` set for the package's calls and secret-tool's commands. */
export function fakeSecretService() {
  const fail = new Set<string>();
  const kr = fakeKeyring(fail);
  const st = fakeSecretTool(fail);
  /** The targets that hold anything, under either name. */
  const targets = () => [...new Set([...kr.items.keys(), ...st.items.keys()].map(k => k.split('|')[1]))].sort();
  /** Drop every item's new name, as if a build without the package had stored it. */
  const dropNew = () => kr.items.clear();
  return { keyring: kr.keyring, spawn: st.spawn, fail, targets, dropNew };
}
