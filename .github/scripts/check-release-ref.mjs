// Release ref, owner, ancestry, gate status, manifest, and npm check (PACT-238).
// Runs in .github/workflows/release.yml's check job with read-only permissions.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const API_BASE = 'https://api.github.com';
const NPM_REGISTRY = 'https://registry.npmjs.org';
const PACKAGE_NAME = '@mephistopheles4/the-pact';
const ENCODED_PACKAGE = '@mephistopheles4%2fthe-pact';
const TAG_RE = /^v([1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const SHA_RE = /^[0-9a-f]{40}$/;
const ID_RE = /^[1-9]\d*$/;
const REPO_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const FORBIDDEN_PKG_KEYS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
  'bundleDependencies',
  'bundledDependencies',
  'workspaces',
  'scripts',
];
export const EXPECTED_TAR_MEMBERS = Object.freeze([
  'package/LICENSE',
  'package/README.md',
  'package/bin/pact.mjs',
  'package/package.json',
]);

/** Next steps for every refusal rule this script can print. */
export const NEXT_FOR = Object.freeze({
  'release-ref/env': 'NEXT: run this check from .github/workflows/release.yml with GITHUB_TOKEN, GITHUB_REPOSITORY, OWNER_ID, ACTOR_ID, TRIGGERING_ACTOR_ID, REF_NAME and RELEASE_SHA set.',
  'release-ref/actor': 'NEXT: have the repository owner push the release tag and run the release workflow.',
  'release-ref/tag': 'NEXT: push a stable release tag matching v<major>.<minor>.<patch> (for example, v1.1.0).',
  'release-ref/package': 'NEXT: fix root package.json so it names @mephistopheles4/the-pact with zero dependencies and zero scripts, then start a new release.',
  'release-ref/version': 'NEXT: ensure the tag version matches both package.json and .release-please-manifest.json before releasing.',
  'release-ref/ancestry': 'NEXT: tag a commit that is on main history, then run the release workflow again.',
  'release-ref/gate': 'NEXT: wait for the latest gate.yml push run on main for this commit to succeed, then re-run the release workflow.',
  'release-ref/api': 'NEXT: check the GitHub API error above and re-run the release workflow.',
  'release-ref/npm-missing': 'NEXT: make the first publish of @mephistopheles4/the-pact by hand (docs/releasing.md), then use this workflow.',
  'release-ref/npm-exists': 'NEXT: bump the version through a release pull request, merge it, and push a new tag.',
  'release-ref/npm-api': 'NEXT: check the npm registry error above and re-run the release workflow later.',
});

/**
 * @param {keyof typeof NEXT_FOR} rule
 * @param {string} message
 */
const refuse = (rule, message) => ({
  ok: false,
  rule,
  lines: [`REFUSED ${rule}: ${message}`, NEXT_FOR[rule]],
});

/**
 * Checks root package.json and .release-please-manifest.json against the tag version.
 */
export function verifyManifests({ version, pkg, manifest }) {
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
    return refuse('release-ref/package', 'package.json is not a JSON object');
  }
  if (pkg.name !== PACKAGE_NAME) {
    return refuse('release-ref/package', `package.json name ${JSON.stringify(pkg.name)} does not equal ${PACKAGE_NAME}`);
  }
  const bad = FORBIDDEN_PKG_KEYS.filter(k => Object.hasOwn(pkg, k));
  if (bad.length > 0) {
    return refuse('release-ref/package', `package.json holds forbidden fields: ${bad.join(', ')}`);
  }
  if (pkg.version !== version) {
    return refuse('release-ref/version', `package.json version ${JSON.stringify(pkg.version)} does not match tag version ${version}`);
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) || manifest['.'] !== version) {
    return refuse('release-ref/version', `.release-please-manifest.json version ${JSON.stringify(manifest?.['.'])} does not match tag version ${version}`);
  }
  return { ok: true, lines: [`release-ref: manifests match ${version}`] };
}

/**
 * Creates a read-only GitHub REST API client pinned to `base` (defaulting to
 * https://api.github.com) with redirect: 'error'.
 */
export function makeApi({ token, repo, base = API_BASE, fetchImpl = fetch }) {
  if (typeof repo !== 'string' || !REPO_RE.test(repo)) {
    throw new Error(`refused invalid repository ${JSON.stringify(repo)}`);
  }
  const baseUrl = new URL(base);
  if (baseUrl.protocol !== 'https:' && baseUrl.hostname !== '127.0.0.1') {
    throw new Error(`refused non-https API base ${baseUrl.origin}`);
  }
  const origin = baseUrl.origin;
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'the-pact-release-ref-check',
  };

  async function requestJson(url) {
    const parsed = new URL(url);
    if (parsed.origin !== origin) {
      throw new Error(`refused cross-origin request to ${parsed.origin}`);
    }
    const res = await fetchImpl(parsed.toString(), { headers, redirect: 'error' });
    if (!res.ok) {
      throw new Error(`GitHub API ${res.status} on ${parsed.pathname}`);
    }
    try {
      return await res.json();
    } catch {
      throw new Error(`GitHub API invalid JSON on ${parsed.pathname}`);
    }
  }

  return {
    compareToMain: async sha => requestJson(`${base}/repos/${repo}/compare/${encodeURIComponent(sha)}...main`),
    listGateRuns: async sha => requestJson(`${base}/repos/${repo}/actions/workflows/gate.yml/runs?event=push&branch=main&head_sha=${encodeURIComponent(sha)}&per_page=100`),
  };
}

/**
 * Checks that `version` is not yet published on npm (and that the package already exists).
 */
export async function checkNpmVersion({ version, base = NPM_REGISTRY, fetchImpl = fetch }) {
  const baseUrl = new URL(base);
  if (baseUrl.protocol !== 'https:' && baseUrl.hostname !== '127.0.0.1') {
    return refuse('release-ref/npm-api', `refused non-https registry base ${baseUrl.origin}`);
  }
  const url = `${base}/${ENCODED_PACKAGE}`;
  let res;
  try {
    res = await fetchImpl(url, { redirect: 'error' });
  } catch (e) {
    return refuse('release-ref/npm-api', e instanceof Error ? e.message : String(e));
  }
  if (res.status === 404) {
    return refuse('release-ref/npm-missing', `${PACKAGE_NAME} is not on npm yet`);
  }
  if (!res.ok) {
    return refuse('release-ref/npm-api', `npm registry returned HTTP ${res.status}`);
  }
  let doc;
  try {
    doc = await res.json();
  } catch {
    return refuse('release-ref/npm-api', 'npm registry returned invalid JSON');
  }
  const rec = /** @type {Record<string, unknown>} */ (doc);
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || rec.name !== PACKAGE_NAME || !rec.versions || typeof rec.versions !== 'object' || Array.isArray(rec.versions)) {
    return refuse('release-ref/npm-api', 'npm registry returned an unexpected package document');
  }
  if (Object.hasOwn(rec.versions, version)) {
    return refuse('release-ref/npm-exists', `version ${version} is already on npm`);
  }
  return { ok: true, lines: [`release-ref: version ${version} is new on npm`] };
}

/**
 * Picks the newest matching push run on main for `releaseSha`.
 * @param {any} runs
 * @param {string} releaseSha
 */
function pickLatestGateRun(runs, releaseSha) {
  const list = Array.isArray(runs?.workflow_runs) ? runs.workflow_runs : [];
  const matching = list.filter(
    /** @param {any} r */ r => r && typeof r === 'object'
      && r.head_sha === releaseSha
      && r.event === 'push'
      && r.head_branch === 'main',
  );
  if (matching.length === 0) return null;
  matching.sort(/** @param {any} a @param {any} b */ (a, b) => {
    const numDiff = (Number.isFinite(b.run_number) ? b.run_number : 0) - (Number.isFinite(a.run_number) ? a.run_number : 0);
    if (numDiff !== 0) return numDiff;
    const idDiff = (Number.isFinite(b.id) ? b.id : 0) - (Number.isFinite(a.id) ? a.id : 0);
    if (idDiff !== 0) return idDiff;
    return String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''));
  });
  return matching[0];
}

/**
 * CLI entry point for .github/workflows/release.yml.
 */
export async function main({
  env = process.env,
  cwd = process.cwd(),
  fetchImpl = fetch,
  apiBase = API_BASE,
  npmBase = NPM_REGISTRY,
  out = s => console.log(s),
} = {}) {
  const token = env.GITHUB_TOKEN;
  const repo = env.GITHUB_REPOSITORY;
  const ownerRaw = env.OWNER_ID;
  const actorRaw = env.ACTOR_ID;
  const triggeringActorRaw = env.TRIGGERING_ACTOR_ID;
  const refName = env.REF_NAME;
  const releaseSha = env.RELEASE_SHA;

  if (
    !token
    || typeof repo !== 'string' || !REPO_RE.test(repo)
    || typeof ownerRaw !== 'string' || !ID_RE.test(ownerRaw)
    || typeof actorRaw !== 'string' || !ID_RE.test(actorRaw)
    || typeof triggeringActorRaw !== 'string' || !ID_RE.test(triggeringActorRaw)
    || typeof refName !== 'string'
    || typeof releaseSha !== 'string' || !SHA_RE.test(releaseSha)
  ) {
    const r = refuse('release-ref/env', 'missing or invalid required workflow environment variables');
    r.lines.forEach(out);
    return 1;
  }

  if (actorRaw !== ownerRaw || triggeringActorRaw !== ownerRaw) {
    const r = refuse('release-ref/actor', `actor id ${actorRaw} / triggering actor id ${triggeringActorRaw} does not match repository owner id ${ownerRaw}`);
    r.lines.forEach(out);
    return 1;
  }

  const tagMatch = TAG_RE.exec(refName);
  if (!tagMatch) {
    const r = refuse('release-ref/tag', `ref ${JSON.stringify(refName)} is not a stable vX.Y.Z tag`);
    r.lines.forEach(out);
    return 1;
  }
  const version = refName.slice(1);

  let pkg;
  let manifest;
  try {
    pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
    manifest = JSON.parse(readFileSync(join(cwd, '.release-please-manifest.json'), 'utf8'));
  } catch (e) {
    const r = refuse('release-ref/package', e instanceof Error ? e.message : String(e));
    r.lines.forEach(out);
    return 1;
  }

  const manifestResult = verifyManifests({ version, pkg, manifest });
  if (!manifestResult.ok) {
    manifestResult.lines.forEach(out);
    return 1;
  }

  try {
    const api = makeApi({ token, repo, base: apiBase, fetchImpl });
    const cmp = /** @type {{ status?: unknown } | null} */ (await api.compareToMain(releaseSha));
    if (cmp?.status !== 'identical' && cmp?.status !== 'ahead') {
      const r = refuse('release-ref/ancestry', `commit ${releaseSha} is not on main (compare status: ${JSON.stringify(cmp?.status)})`);
      r.lines.forEach(out);
      return 1;
    }
    const runs = await api.listGateRuns(releaseSha);
    const latest = pickLatestGateRun(runs, releaseSha);
    if (!latest || latest.status !== 'completed' || latest.conclusion !== 'success') {
      const why = latest ? `${JSON.stringify(latest.status)}/${JSON.stringify(latest.conclusion)}` : 'none';
      const r = refuse('release-ref/gate', `latest gate.yml push run on main for ${releaseSha} is not green (${why})`);
      r.lines.forEach(out);
      return 1;
    }
  } catch (e) {
    const r = refuse('release-ref/api', e instanceof Error ? e.message : String(e));
    r.lines.forEach(out);
    return 1;
  }

  const npmResult = await checkNpmVersion({ version, base: npmBase, fetchImpl });
  if (!npmResult.ok) {
    npmResult.lines.forEach(out);
    return 1;
  }

  out(`release-ref: pass (${refName}, ${releaseSha})`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main();
}
