// A fake Secret Service for the tools' tests: the package's Entry and secret-tool over one Map, keyed by which of the
// key store's two names it is and by target. `fail` holds the secret-tool commands that fail, `lookup` for one that doesn't answer.
export function fakeSecretService() {
  const items = new Map<string, string>();
  const fail = new Set<string>();
  class Entry {
    declare key: string;
    constructor(_service: string, account: string) {
      this.key = `new|${account}`;
    }
    getSecret() {
      return items.has(this.key) ? [...Buffer.from(items.get(this.key)!, 'base64')] : null;
    }
    setSecret(bytes: Uint8Array) {
      items.set(this.key, Buffer.from(bytes).toString('base64'));
    }
    deleteCredential() {
      return items.delete(this.key);
    }
  }
  const answer = (status: number, stdout = '', stderr = '') => ({ status, stdout, stderr });
  const spawn = (_file: string, args: string[], opts: { input?: string }) => {
    const key = `old|${args[args.indexOf('pact-target') + 1]}`;
    if (fail.has(args[0])) return answer(2, '', 'failed');
    if (args[0] === 'store') items.set(key, opts.input ?? '');
    if (args[0] === 'clear') items.delete(key);
    if (args[0] !== 'lookup') return answer(0);
    return items.has(key) ? answer(0, `${items.get(key)}\n`) : answer(1);
  };
  /** The targets that hold anything, under either name. */
  const targets = () => [...new Set([...items.keys()].map(k => k.slice(4)))].sort();
  return { keyring: { Entry }, spawn, fail, targets };
}
