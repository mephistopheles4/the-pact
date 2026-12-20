#!/usr/bin/env node
// The keyring's provenance check (PACT-322, PACT-315 spec V4 D8): each
// @napi-rs/keyring entry in pact/deps/package-lock.json, whatever the runner's
// OS, has an npm attestation signed by keyring-node's CI on its main branch,
// on a GitHub-hosted runner, for the very file the lockfile pins.
//
//   node gate/deps-provenance.mjs [--lock <file>] [--root <file>]
//
// For each entry it fetches the SLSA provenance bundle from npm's registry and
// verifies it with sigstore against the pinned trust root,
// gate/provenance/trusted_root.json, never one fetched over TUF: the signature,
// the certificate chain and the transparency log entry. The signer comes from
// the verified certificate and is compared here exactly (signerProblem): the
// issuer, the full workflow identity with its ref, and the runner environment. From the signed statement only the
// subject's sha512 digest is read, and it must equal the lockfile's integrity.
// No repository, workflow or ref is ever read from the payload.
//
// sigstore and its packages live in gate/provenance/, a locked, CI-only
// folder that users never install. CI's gate job fetches them after the suite,
// as it does the type checker's, and then runs this. The fetch is handed in, so
// the tests run offline on fixtures; the real fetch runs only when CI is set.
// Its only network calls are the attestation fetches to registry.npmjs.org; it
// reads no npm config or credential. Node 24, ESM.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
export const PROVENANCE_DIR = join(REPO, 'gate', 'provenance');
const DEFAULT_LOCK = join(REPO, 'pact', 'deps', 'package-lock.json');
const DEFAULT_ROOT = join(PROVENANCE_DIR, 'trusted_root.json');

/** Who may have signed a keyring binary: keyring-node's CI.yml on refs/heads/main, on a GitHub-hosted runner. */
export const SIGNER = Object.freeze({
  issuer: 'https://token.actions.githubusercontent.com',
  san: 'https://github.com/Brooooooklyn/keyring-node/.github/workflows/CI.yml@refs/heads/main',
  runner: 'github-hosted',
});
// Fulcio's Runner Environment extension, whose value is a DER UTF8String.
const RUNNER_OID = '1.3.6.1.4.1.57264.1.11';

/**
 * Why a verified signer is not keyring-node's CI on main, or null. Compared
 * here, exactly: sigstore's own policy matches the SAN as an unanchored
 * regular expression, and compares an extension's raw DER bytes.
 * @param {any} identity sigstore's signer identity, read from the certificate
 */
export function signerProblem(identity) {
  if (identity?.extensions?.issuer !== SIGNER.issuer) return 'issuer';
  if (identity?.subjectAlternativeName !== SIGNER.san) return 'identity';
  const runner = (identity?.oids ?? []).filter(o => Array.isArray(o?.oid?.id) && o.oid.id.join('.') === RUNNER_OID);
  const want = Buffer.from(SIGNER.runner, 'utf8');
  const der = Buffer.concat([Buffer.from([0x0c, want.length]), want]);
  if (runner.length !== 1 || !Buffer.isBuffer(runner[0].value) || !runner[0].value.equals(der)) return 'runner';
  return null;
}
const SLSA = 'https://slsa.dev/provenance/v1';
const ENTRY_RE = /^node_modules\/(@napi-rs\/keyring(?:-[a-z0-9-]+)?)$/;
const SHA512 = /^sha512-([A-Za-z0-9+/]{86}==)$/;

/** Each failure id, and what to do. */
export const NEXT_FOR = Object.freeze({
  'provenance-usage': 'NEXT: run node gate/deps-provenance.mjs with no argument, or with --lock <file> and --root <file>.',
  'provenance-deps': "NEXT: fetch the check's packages first: npm ci --prefix gate/provenance --ignore-scripts --no-audit --no-fund, then run it again.",
  'provenance-ci': "NEXT: this check fetches from npm's registry and runs only in CI's gate job; push the branch and read that job's result.",
  'provenance-network': 'NEXT: the registry did not answer; re-run the gate job. If it repeats, check https://status.npmjs.org.',
  'provenance-lock': 'NEXT: pact/deps/package-lock.json must name each @napi-rs/keyring package with a version and a sha512 integrity; run npm install --package-lock-only in pact/deps and review the change. If gate/provenance/trusted_root.json is what would not read, restore it from git.',
  'provenance-missing': 'NEXT: npm holds no SLSA provenance for the package the line names; do not take that version. Pin one keyring-node published with provenance.',
  'provenance-signature':
    "NEXT: the attestation did not verify against the pinned trust root. If every entry fails this way, gate/provenance/trusted_root.json may be stale: refresh it from Sigstore's TUF repository in a reviewed change. Otherwise do not take that version.",
  'provenance-signer': "NEXT: the attestation was signed by someone other than keyring-node's CI.yml on refs/heads/main on a GitHub-hosted runner; do not take that version.",
  'provenance-digest': 'NEXT: the attested file is not the one the lockfile pins; do not take that version, and read how the lockfile changed.',
});

class Fail extends Error {
  constructor(/** @type {string} */ id, /** @type {string} */ what) {
    super(id);
    this.id = id;
    this.what = what;
  }
}

/** sigstore's pieces, from gate/provenance/node_modules. @param {string} dir */
export function loadSigstore(dir = PROVENANCE_DIR) {
  try {
    const req = createRequire(join(dir, 'package.json'));
    return { verify: req('@sigstore/verify'), bundle: req('@sigstore/bundle'), specs: req('@sigstore/protobuf-specs') };
  } catch {
    throw new Fail('provenance-deps', "gate/provenance's packages are not installed.");
  }
}

/** The fetch CI uses: npm's attestation endpoint, nothing else. Outside CI it refuses. */
export function registryFetch(/** @type {Record<string, string | undefined>} */ env = process.env) {
  return async (/** @type {string} */ name, /** @type {string} */ version) => {
    if (!env.CI) throw new Fail('provenance-ci', 'the real fetch runs only in CI.');
    let r;
    try {
      r = await fetch(`https://registry.npmjs.org/-/npm/v1/attestations/${encodeURIComponent(name)}@${encodeURIComponent(version)}`, { redirect: 'error', signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new Fail('provenance-network', `the fetch for ${name}@${version} failed.`);
    }
    if (r.status === 404) return null;
    if (!r.ok) throw new Fail('provenance-network', `the registry answered ${r.status} for ${name}@${version}.`);
    try {
      return await r.json();
    } catch {
      throw new Fail('provenance-network', `the registry's answer for ${name}@${version} was not JSON.`);
    }
  };
}

/** The keyring entries of a lockfile: name, version and the sha512 digest as hex. @param {any} lock */
export function keyringEntries(lock) {
  const out = [];
  for (const [path, e] of Object.entries(lock?.packages ?? {})) {
    const m = ENTRY_RE.exec(path);
    if (!m) continue;
    const digest = SHA512.exec(e?.integrity ?? '')?.[1];
    if (typeof e?.version !== 'string' || !digest) throw new Fail('provenance-lock', `${path} has no version or no sha512 integrity.`);
    out.push({ name: m[1], version: e.version, sha512: Buffer.from(digest, 'base64').toString('hex') });
  }
  if (!out.length) throw new Fail('provenance-lock', 'the lockfile names no @napi-rs/keyring package.');
  return out;
}

/**
 * Check every keyring entry. Returns one line per entry and the result.
 * @param {{ lock: any, root: any, fetch: (name: string, version: string) => Promise<any>, sigstore?: any }} args
 * @returns {Promise<{ ok: boolean, lines: string[], failures: { id: string, what: string }[] }>}
 */
export async function check({ lock, root, fetch, sigstore = loadSigstore() }) {
  const lines = [];
  const failures = [];
  let entries;
  try {
    entries = keyringEntries(lock);
  } catch (e) {
    if (!(e instanceof Fail)) throw e;
    return { ok: false, lines: [`FAIL ${e.id}: ${e.what}`], failures: [{ id: e.id, what: e.what }] };
  }
  // The pinned root is JSON; sigstore takes the decoded message, as its TUF client hands it over.
  const material = sigstore.verify.toTrustMaterial(sigstore.specs.TrustedRoot.fromJSON(root));
  const verifier = new sigstore.verify.Verifier(material);
  for (const { name, version, sha512 } of entries) {
    const at = `${name}@${version}`;
    try {
      const doc = await fetch(name, version);
      const found = Array.isArray(doc?.attestations) ? doc.attestations.filter(a => a?.predicateType === SLSA) : [];
      if (found.length !== 1) throw new Fail('provenance-missing', `${at} has ${found.length ? 'more than one' : 'no'} SLSA provenance attestation.`);
      const { bundle } = found[0];
      let entity;
      try {
        entity = sigstore.verify.toSignedEntity(sigstore.bundle.bundleFromJSON(bundle));
      } catch {
        throw new Fail('provenance-signature', `${at}'s attestation is not a bundle sigstore reads.`);
      }
      // The signature, the chain to the pinned root, the log entry, then the signer, all read from the certificate.
      let signer;
      try {
        signer = verifier.verify(entity);
      } catch {
        throw new Fail('provenance-signature', `${at}'s attestation did not verify against the pinned trust root.`);
      }
      const wrong = signerProblem(signer?.identity);
      if (wrong) throw new Fail('provenance-signer', `${at}'s attestation was signed by another ${wrong}.`);
      // Only now, from a verified envelope: the subject digests, nothing else.
      let subjects;
      try {
        subjects = JSON.parse(Buffer.from(bundle.dsseEnvelope.payload, 'base64').toString('utf8')).subject;
      } catch {
        subjects = null;
      }
      if (!Array.isArray(subjects) || !subjects.some(s => s?.digest?.sha512 === sha512)) throw new Fail('provenance-digest', `${at}'s attested digest is not the lockfile's.`);
      lines.push(`ok ${at}`);
    } catch (e) {
      if (!(e instanceof Fail)) throw e;
      lines.push(`FAIL ${e.id}: ${e.what}`);
      failures.push({ id: e.id, what: e.what });
    }
  }
  return { ok: failures.length === 0, lines, failures };
}

/** The command line: prints a line per entry, each failure's NEXT line, and a last RESULT line. Exit 0 pass, 1 fail, 2 usage. */
export async function main(/** @type {string[]} */ argv, { env = process.env, out = (/** @type {string} */ s) => process.stdout.write(`${s}\n`), fetch = registryFetch(env) } = {}) {
  const say = (/** @type {keyof typeof NEXT_FOR} */ id, /** @type {string} */ what, /** @type {string} */ result) => (out(`FAIL ${id}: ${what}`), out(NEXT_FOR[id]), out(`RESULT: provenance ${result}`));
  // The real fetch runs only in CI: refused before anything is read or loaded.
  if (!env.CI) return say('provenance-ci', 'the real fetch runs only in CI.', 'fail'), 1;
  const opts = { lock: DEFAULT_LOCK, root: DEFAULT_ROOT };
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    const v = argv[i + 1];
    if ((k !== '--lock' && k !== '--root') || typeof v !== 'string') return say('provenance-usage', 'an unknown argument.', 'refused'), 2;
    opts[k === '--lock' ? 'lock' : 'root'] = resolve(v);
  }
  let r;
  try {
    r = await check({ lock: JSON.parse(readFileSync(opts.lock, 'utf8')), root: JSON.parse(readFileSync(opts.root, 'utf8')), fetch });
  } catch (e) {
    if (!(e instanceof Fail)) return say('provenance-lock', 'the lockfile or the trust root would not read as JSON.', 'fail'), 1;
    return say(/** @type {keyof typeof NEXT_FOR} */ (e.id), e.what, 'fail'), 1;
  }
  for (const l of r.lines) out(l);
  for (const id of new Set(r.failures.map(f => f.id))) out(NEXT_FOR[/** @type {keyof typeof NEXT_FOR} */ (id)]);
  out(`RESULT: provenance ${r.ok ? 'pass' : 'fail'}`);
  return r.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main(process.argv.slice(2));
