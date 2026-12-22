// PACT-238 C3: pull request title and version-move check rules and pagination.
// Promote tests were removed with the deleted promote helper in PACT-238 T3.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { judge, main as prTitleMain, makeApi } from '../../.github/scripts/check-pr-title.mjs';
import { checkNpmVersion, main as releaseRefMain, makeApi as releaseRefMakeApi, NEXT_FOR as RELEASE_REF_NEXT, verifyManifests } from '../../.github/scripts/check-release-ref.mjs';
import { REPO } from './text.mjs';

const sha = c => c.repeat(40);

// PACT-238 C3: pull request title and version-move check rules and pagination.
const OWNER_ID = 100;
const BOT_ID = 200;
const OTHER_ID = 300;
const WEB_FLOW_ID = 19864447;
const verifiedCommit = (authorId = BOT_ID, committerId = WEB_FLOW_ID, message = 'chore(main): release 1.1.0', verified = true) => ({
  sha: sha('1'),
  author: authorId === undefined ? null : { id: authorId },
  committer: committerId === undefined ? null : { id: committerId },
  commit: { message, verification: { verified } },
});

test('check-pr-title: accepts Conventional Commit titles and rejects non-conventional ones', () => {
  const ok = judge({
    pull: { title: 'feat(PACT-238): add release-please', body: '', user: { id: OTHER_ID, login: 'dev' }, head: { ref: 'feat' } },
    files: [{ filename: 'README.md' }],
    commits: [verifiedCommit(OTHER_ID, WEB_FLOW_ID, 'feat(PACT-238): add release-please')],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
  });
  assert.equal(ok.ok, true);
  const bad = judge({
    pull: { title: 'PACT-238: old format', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.rule, 'pr-title/format');
  assert.match(bad.lines[1], /^NEXT: /);
});

test('check-pr-title: restricts "!" titles and release-please-config.json edits/renames to the owner', () => {
  const nonOwnerBang = judge({
    pull: { title: 'feat(PACT-238)!: breaking', body: '', user: { id: OTHER_ID, login: 'dev' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
  });
  assert.equal(nonOwnerBang.rule, 'pr-title/breaking-owner');
  const ownerAuthoredRenamedByOther = judge({
    pull: { title: 'feat(PACT-238)!: breaking', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    events: [{ event: 'renamed', actor: { id: OTHER_ID } }],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(ownerAuthoredRenamedByOther.rule, 'pr-title/breaking-owner');
  const ownerBang = judge({
    pull: { title: 'feat(PACT-238)!: breaking', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    events: [{ event: 'renamed', actor: { id: OWNER_ID } }],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(ownerBang.ok, true);
  const renameCfg = judge({
    pull: { title: 'chore(PACT-238): move config', body: '', user: { id: OTHER_ID, login: 'dev' }, head: { ref: 'feat' } },
    files: [{ filename: 'other.json', previous_filename: 'release-please-config.json' }],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
  });
  assert.equal(renameCfg.rule, 'pr-title/config-owner');
  const nonOwnerTriggerCfg = judge({
    pull: { title: 'chore(PACT-238): edit config', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [{ filename: 'release-please-config.json' }],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
  });
  assert.equal(nonOwnerTriggerCfg.rule, 'pr-title/config-owner');
});

test('check-pr-title: blocks forcing footers except verified release-please PR body', () => {
  const bodyFooter = judge({
    pull: { title: 'feat(PACT-238): change', body: 'Notes\n\nBREAKING CHANGE: drops flag', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(bodyFooter.rule, 'pr-title/forcing-footer');
  const commitReleaseAs = judge({
    pull: { title: 'feat(PACT-238): change', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [verifiedCommit(OWNER_ID, OWNER_ID, 'feat(PACT-238): change\n\nRelease-As: 2.0.0')],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(commitReleaseAs.rule, 'pr-title/forcing-footer');
  const unverifiedRpBody = judge({
    pull: {
      title: 'chore(main): release 2.0.0',
      body: '## 2.0.0\n\nBREAKING CHANGE: prior change',
      user: { id: BOT_ID, login: 'github-actions[bot]' },
      head: { ref: 'release-please--branches--main' },
    },
    files: [{ filename: 'package.json' }],
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 2.0.0', false)],
    ownerId: OWNER_ID,
    actorId: BOT_ID,
    baseVersions: { 'package.json': '1.1.0', '.release-please-manifest.json': '1.1.0' },
    headVersions: { 'package.json': '2.0.0', '.release-please-manifest.json': '2.0.0' },
  });
  assert.equal(unverifiedRpBody.rule, 'pr-title/forcing-footer');
  const rpBody = judge({
    pull: {
      title: 'chore(main): release 2.0.0',
      body: '## 2.0.0\n\nBREAKING CHANGE: prior change',
      user: { id: BOT_ID, login: 'github-actions[bot]' },
      head: { ref: 'release-please--branches--main' },
    },
    files: [{ filename: 'package.json' }, { filename: '.release-please-manifest.json' }],
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 2.0.0')],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
    baseVersions: { 'package.json': '1.1.0', '.release-please-manifest.json': '1.1.0' },
    headVersions: { 'package.json': '2.0.0', '.release-please-manifest.json': '2.0.0' },
  });
  assert.equal(rpBody.ok, true);
});

test('check-pr-title: allows single-step verified release-please version bumps and rejects all others', () => {
  const rpPull = ver => ({ title: `chore(main): release ${ver}`, body: '', user: { id: BOT_ID, login: 'github-actions[bot]' }, head: { ref: 'release-please--branches--main' } });
  const bothFiles = [{ filename: 'package.json' }, { filename: '.release-please-manifest.json' }];
  // Patch and minor pass.
  assert.equal(judge({
    pull: rpPull('1.0.1'),
    files: bothFiles,
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.0.1')],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
    baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
    headVersions: { 'package.json': '1.0.1', '.release-please-manifest.json': '1.0.1' },
  }).ok, true);
  assert.equal(judge({
    pull: rpPull('1.1.0'),
    files: bothFiles,
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.1.0')],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
    baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
    headVersions: { 'package.json': '1.1.0', '.release-please-manifest.json': '1.1.0' },
  }).ok, true);
  const nonRelease = judge({
    pull: { title: 'feat(PACT-238): bump', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [{ filename: 'package.json' }],
    commits: [verifiedCommit(OWNER_ID, OWNER_ID, 'feat(PACT-238): bump')],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
    baseVersions: { 'package.json': '1.0.0' },
    headVersions: { 'package.json': '1.0.1' },
  });
  assert.equal(nonRelease.rule, 'pr-title/version-not-release');
  // Unverified, empty commits, bad author alone, bad committer alone, missing ids.
  for (const commits of [
    [],
    [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.1.0', false)],
    [verifiedCommit(OTHER_ID, WEB_FLOW_ID, 'chore(main): release 1.1.0')],
    [verifiedCommit(BOT_ID, OTHER_ID, 'chore(main): release 1.1.0')],
    [verifiedCommit(null, WEB_FLOW_ID, 'chore(main): release 1.1.0')],
  ]) {
    assert.equal(judge({
      pull: rpPull('1.1.0'),
      files: bothFiles,
      commits,
      ownerId: OWNER_ID,
      actorId: BOT_ID,
      baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
      headVersions: { 'package.json': '1.1.0', '.release-please-manifest.json': '1.1.0' },
    }).rule, 'pr-title/version-commit');
  }
  const badStep = judge({
    pull: rpPull('1.2.0'),
    files: [{ filename: 'package.json' }],
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.2.0')],
    ownerId: OWNER_ID,
    actorId: BOT_ID,
    baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
    headVersions: { 'package.json': '1.2.0', '.release-please-manifest.json': '1.2.0' },
  });
  assert.equal(badStep.rule, 'pr-title/version-step');
  const titleMismatch = judge({
    pull: rpPull('1.1.0'),
    files: bothFiles,
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.1.0')],
    ownerId: OWNER_ID,
    actorId: BOT_ID,
    baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
    headVersions: { 'package.json': '1.0.1', '.release-please-manifest.json': '1.0.1' },
  });
  assert.equal(titleMismatch.rule, 'pr-title/version-step');
  const partialBump = judge({
    pull: rpPull('1.1.0'),
    files: [{ filename: 'package.json' }],
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.1.0')],
    ownerId: OWNER_ID,
    actorId: BOT_ID,
    baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
    headVersions: { 'package.json': '1.1.0', '.release-please-manifest.json': '1.0.0' },
  });
  assert.equal(partialBump.rule, 'pr-title/version-step');
});

test('check-pr-title main: passes a reopened release-please PR end to end and refuses head-SHA drift', async () => {
  const headSha = sha('a');
  const baseSha = sha('b');
  const makeFetch = (pullHeadAt = () => headSha) => async url => {
    const u = new URL(url);
    const json = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body });
    if (u.pathname === '/repos/o/r/pulls/7') {
      return json(200, {
        title: 'chore(main): release 1.1.0',
        body: '## 1.1.0\n\nBREAKING CHANGE: from changelog',
        user: { id: BOT_ID, login: 'github-actions[bot]' },
        base: { sha: baseSha },
        head: { ref: 'release-please--branches--main', sha: pullHeadAt() },
        changed_files: 2,
        commits: 1,
      });
    }
    if (u.pathname === '/repos/o/r/pulls/7/files') return json(200, [{ filename: 'package.json' }, { filename: '.release-please-manifest.json' }]);
    if (u.pathname === '/repos/o/r/pulls/7/commits') return json(200, [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.1.0')]);
    if (u.pathname === '/repos/o/r/issues/7/events') return json(200, [{ event: 'reopened', actor: { id: OWNER_ID } }]);
    if (u.pathname === '/repos/o/r/contents/package.json') {
      const v = u.searchParams.get('ref') === baseSha ? '1.0.0' : '1.1.0';
      return json(200, { encoding: 'base64', content: Buffer.from(JSON.stringify({ version: v })).toString('base64') });
    }
    if (u.pathname === '/repos/o/r/contents/.release-please-manifest.json') {
      const v = u.searchParams.get('ref') === baseSha ? '1.0.0' : '1.1.0';
      return json(200, { encoding: 'base64', content: Buffer.from(JSON.stringify({ '.': v })).toString('base64') });
    }
    return json(404, {});
  };
  const baseEnv = { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r', OWNER_ID: String(OWNER_ID), ACTOR_ID: String(OWNER_ID), PR_NUMBER: '7', DISPATCH_SHA: headSha };
  const okLines = [];
  assert.equal(await prTitleMain({ env: baseEnv, fetchImpl: makeFetch(), out: l => okLines.push(l) }), 0, okLines.join('\n'));
  const movedLines = [];
  let calls = 0;
  assert.equal(await prTitleMain({ env: baseEnv, fetchImpl: makeFetch(() => (calls++ === 0 ? headSha : sha('c'))), out: l => movedLines.push(l) }), 1);
  assert.match(movedLines[0], /^REFUSED pr-title\/head-moved:/);
  const emptyLines = [];
  assert.equal(await prTitleMain({ env: { ...baseEnv, OWNER_ID: '' }, fetchImpl: makeFetch(), out: l => emptyLines.push(l) }), 1);
  assert.match(emptyLines[0], /^REFUSED pr-title\/env:/);
});

test('check-pr-title makeApi: follows pagination, refuses cross-origin links, reads files, and flags short lists', async t => {
  const server = createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.url === '/repos/o/r/pulls/1/files?per_page=100') {
      res.writeHead(200, { 'content-type': 'application/json', link: `<${base}/repos/o/r/pulls/1/files?page=2>; rel="next"` });
      res.end(JSON.stringify([{ filename: 'a' }]));
      return;
    }
    if (req.url === '/repos/o/r/pulls/1/files?page=2') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify([{ filename: 'b' }]));
      return;
    }
    if (req.url === '/repos/o/r/pulls/2/files?per_page=100') {
      res.writeHead(200, { 'content-type': 'application/json', link: '<https://evil.example/next>; rel="next"' });
      res.end(JSON.stringify([{ filename: 'a' }]));
      return;
    }
    if (req.url === '/repos/o/r/contents/package.json?ref=abc') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ encoding: 'base64', content: Buffer.from('{"version":"1.0.0"}').toString('base64') }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const api = makeApi({ token: 't', repo: 'o/r', base: `http://127.0.0.1:${server.address().port}` });
  const ok = await api.listFiles(1, 2);
  assert.equal(ok.incomplete, false);
  assert.equal(ok.items.length, 2);
  const short = await api.listFiles(1, 3);
  assert.equal(short.incomplete, true);
  await assert.rejects(() => api.listFiles(2, 1), /cross-origin/);
  assert.equal(await api.getFileText('package.json', 'abc'), '{"version":"1.0.0"}');
  assert.equal(await api.getFileText('missing.json', 'abc'), null);
});

// PACT-238 C4: release ref, owner, ancestry, gate status, manifest, and npm checks.
test('check-release-ref verifyManifests: accepts matching zero-dep package and rejects mismatches or deps', () => {
  const okPkg = { name: '@mephistopheles4/the-pact', version: '1.1.0' };
  const okManifest = { '.': '1.1.0' };
  assert.equal(verifyManifests({ version: '1.1.0', pkg: okPkg, manifest: okManifest }).ok, true);
  assert.equal(verifyManifests({ version: '1.1.0', pkg: null, manifest: okManifest }).rule, 'release-ref/package');
  assert.equal(verifyManifests({ version: '1.1.0', pkg: { ...okPkg, name: 'other' }, manifest: okManifest }).rule, 'release-ref/package');
  for (const key of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies', 'workspaces', 'scripts']) {
    assert.equal(verifyManifests({ version: '1.1.0', pkg: { ...okPkg, [key]: {} }, manifest: okManifest }).rule, 'release-ref/package', key);
  }
  assert.equal(verifyManifests({ version: '1.1.0', pkg: { ...okPkg, version: '1.0.0' }, manifest: okManifest }).rule, 'release-ref/version');
  assert.equal(verifyManifests({ version: '1.1.0', pkg: okPkg, manifest: { '.': '1.0.0' } }).rule, 'release-ref/version');
});

test('check-release-ref makeApi: enforces https, repo format, redirect error, and JSON handling', async () => {
  assert.throws(() => releaseRefMakeApi({ token: 't', repo: 'bad/repo/extra' }), /invalid repository/);
  assert.throws(() => releaseRefMakeApi({ token: 't', repo: 'o/r', base: 'http://evil.example' }), /non-https/);
  let seenRedirect = null;
  const api = releaseRefMakeApi({
    token: 't',
    repo: 'o/r',
    fetchImpl: async (_url, opts) => {
      seenRedirect = opts.redirect;
      return { ok: true, status: 200, json: async () => ({ status: 'ahead' }) };
    },
  });
  assert.equal((await api.compareToMain(sha('1'))).status, 'ahead');
  assert.equal(seenRedirect, 'error');
  const badJsonApi = releaseRefMakeApi({
    token: 't',
    repo: 'o/r',
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new Error('boom'); } }),
  });
  await assert.rejects(() => badJsonApi.compareToMain(sha('1')), /invalid JSON/);
});

test('check-release-ref checkNpmVersion: handles new, existing, missing, malformed docs, and bad HTTP responses', async () => {
  const pkgName = '@mephistopheles4/the-pact';
  let seenRedirect = null;
  const makeFetch = (status, body) => async (_url, opts) => {
    seenRedirect = opts.redirect;
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  assert.equal((await checkNpmVersion({ version: '1.1.1', fetchImpl: makeFetch(200, { name: pkgName, versions: { '1.1.0': {} } }) })).ok, true);
  assert.equal(seenRedirect, 'error');
  assert.equal((await checkNpmVersion({ version: '1.1.0', fetchImpl: makeFetch(200, { name: pkgName, versions: { '1.1.0': {} } }) })).rule, 'release-ref/npm-exists');
  assert.equal((await checkNpmVersion({ version: '1.1.0', fetchImpl: makeFetch(404, {}) })).rule, 'release-ref/npm-missing');
  assert.equal((await checkNpmVersion({ version: '1.1.0', fetchImpl: makeFetch(500, {}) })).rule, 'release-ref/npm-api');
  assert.equal((await checkNpmVersion({ version: '1.1.0', fetchImpl: makeFetch(200, {}) })).rule, 'release-ref/npm-api');
  assert.equal((await checkNpmVersion({ version: '1.1.0', fetchImpl: makeFetch(200, { name: 'other', versions: {} }) })).rule, 'release-ref/npm-api');
  assert.equal((await checkNpmVersion({ version: '1.1.0', base: 'http://evil.example' })).rule, 'release-ref/npm-api');
});

test('check-release-ref main: passes valid owner tag on main with green gate and refuses bad actor, ordering, ancestry, or gate', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'pact-release-ref-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@mephistopheles4/the-pact', version: '1.1.1' }));
  writeFileSync(join(dir, '.release-please-manifest.json'), JSON.stringify({ '.': '1.1.1' }));
  const releaseSha = sha('d');
  const makeFetch = ({
    compareStatus = 'ahead',
    runs = [{ head_sha: releaseSha, event: 'push', head_branch: 'main', run_number: 10, id: 1, status: 'completed', conclusion: 'success' }],
    npmVersions = { '1.1.0': {} },
  } = {}) => async url => {
    const u = new URL(url);
    const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    if (u.pathname.includes('/compare/')) return json(200, { status: compareStatus });
    if (u.pathname.includes('/actions/workflows/gate.yml/runs')) return json(200, { workflow_runs: runs });
    if (u.hostname === 'registry.npmjs.org') return json(200, { name: '@mephistopheles4/the-pact', versions: npmVersions });
    return json(404, {});
  };
  const baseEnv = {
    GITHUB_TOKEN: 't',
    GITHUB_REPOSITORY: 'o/r',
    OWNER_ID: '100',
    ACTOR_ID: '100',
    TRIGGERING_ACTOR_ID: '100',
    REF_NAME: 'v1.1.1',
    RELEASE_SHA: releaseSha,
  };
  const okOut = [];
  assert.equal(await releaseRefMain({ env: baseEnv, cwd: dir, fetchImpl: makeFetch(), out: l => okOut.push(l) }), 0, okOut.join('\n'));
  const identicalOut = [];
  assert.equal(await releaseRefMain({ env: baseEnv, cwd: dir, fetchImpl: makeFetch({ compareStatus: 'identical' }), out: l => identicalOut.push(l) }), 0, identicalOut.join('\n'));
  for (const [envPatch, rule] of [
    [{ ACTOR_ID: '200' }, 'release-ref/actor'],
    [{ TRIGGERING_ACTOR_ID: '200' }, 'release-ref/actor'],
    [{ OWNER_ID: '0x64' }, 'release-ref/env'],
    [{ REF_NAME: 'v1.1.1-beta.1' }, 'release-ref/tag'],
  ]) {
    const out = [];
    assert.equal(await releaseRefMain({ env: { ...baseEnv, ...envPatch }, cwd: dir, fetchImpl: makeFetch(), out: l => out.push(l) }), 1);
    assert.match(out[0], new RegExp(`^REFUSED ${rule}:`));
    assert.equal(out.at(-1), RELEASE_REF_NEXT[rule]);
  }
  const ancOut = [];
  assert.equal(await releaseRefMain({ env: baseEnv, cwd: dir, fetchImpl: makeFetch({ compareStatus: 'diverged' }), out: l => ancOut.push(l) }), 1);
  assert.match(ancOut[0], /^REFUSED release-ref\/ancestry:/);
  assert.equal(ancOut.at(-1), RELEASE_REF_NEXT['release-ref/ancestry']);
  const emptyRunsOut = [];
  assert.equal(await releaseRefMain({ env: baseEnv, cwd: dir, fetchImpl: makeFetch({ runs: [] }), out: l => emptyRunsOut.push(l) }), 1);
  assert.match(emptyRunsOut[0], /^REFUSED release-ref\/gate:/);
  const outOfOrderRuns = [
    { head_sha: releaseSha, event: 'push', head_branch: 'main', run_number: 10, id: 1, status: 'completed', conclusion: 'success' },
    { head_sha: releaseSha, event: 'push', head_branch: 'main', run_number: 11, id: 2, status: 'completed', conclusion: 'failure' },
  ];
  const gateOut = [];
  assert.equal(await releaseRefMain({ env: baseEnv, cwd: dir, fetchImpl: makeFetch({ runs: outOfOrderRuns }), out: l => gateOut.push(l) }), 1);
  assert.match(gateOut[0], /^REFUSED release-ref\/gate:/);
  assert.equal(gateOut.at(-1), RELEASE_REF_NEXT['release-ref/gate']);
});

const gitBash = () => join(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '..', '..', '..', 'bin', 'bash.exe');
const BASH = process.platform === 'win32' ? gitBash() : 'bash';

const makeTarGz = entries => {
  const blocks = [];
  for (const { name, content = '', type = '0', linkname = '' } of entries) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const hdr = Buffer.alloc(512, 0);
    hdr.write(name, 0, Math.min(100, Buffer.byteLength(name)), 'utf8');
    hdr.write('0000644\0', 100, 8, 'ascii');
    hdr.write(data.length.toString(8).padStart(11, '0'), 124, 11, 'ascii');
    hdr.write(type, 156, 1, 'ascii');
    if (linkname) hdr.write(linkname, 157, Math.min(100, Buffer.byteLength(linkname)), 'utf8');
    hdr.fill(0x20, 148, 156);
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += hdr[i];
    hdr.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    blocks.push(hdr);
    if (data.length > 0) {
      const pad = Math.ceil(data.length / 512) * 512;
      const body = Buffer.alloc(pad, 0);
      data.copy(body);
      blocks.push(body);
    }
  }
  blocks.push(Buffer.alloc(1024, 0));
  return gzipSync(Buffer.concat(blocks));
};

const stepRun = (wf, stepName) => {
  const lines = wf.split('\n');
  const start = lines.findIndex(l => l.trim() === `- name: ${stepName}`);
  assert.ok(start >= 0, `step ${stepName} found`);
  const runLine = lines.findIndex((l, i) => i > start && /^\s+run: \|$/.test(l));
  assert.ok(runLine >= 0, `run block for ${stepName} found`);
  const indent = lines[runLine].length - lines[runLine].trimStart().length;
  const body = [];
  for (let i = runLine + 1; i < lines.length; i += 1) {
    if (lines[i].trim() !== '' && lines[i].length - lines[i].trimStart().length <= indent) break;
    body.push(lines[i]);
  }
  while (body.length && body[body.length - 1].trim() === '') body.pop();
  const cut = Math.min(...body.filter(l => l.trim() !== '').map(l => l.length - l.trimStart().length));
  return body.map(l => l.slice(cut)).join('\n') + '\n';
};

test('release workflow tar/manifest checks: accepts valid 4-file tarball and refuses extra member, link, wrong hash, and wrong manifest', t => {
  const wf = readFileSync(join(REPO, '.github', 'workflows', 'release.yml'), 'utf8').replace(/\r\n/g, '\n');
  const checkScript = stepRun(wf, 'Pack and verify tarball')
    .replace('env -u NODE_OPTIONS npm pack --ignore-scripts --pack-destination "$RUNNER_TEMP/release"', ':');
  const verifyScript = stepRun(wf, 'Verify artifact and manifest');
  const root = mkdtempSync(join(tmpdir(), 'pact-tar-check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const releaseDir = join(root, 'release');
  mkdirSync(releaseDir);
  const file = 'mephistopheles4-the-pact-1.1.0.tgz';
  const summary = join(root, 'summary');
  const output = join(root, 'output');
  const validEntries = [
    { name: 'package/LICENSE', content: 'MIT' },
    { name: 'package/README.md', content: '# pact' },
    { name: 'package/bin/pact.mjs', content: '#!/usr/bin/env node\n' },
    { name: 'package/package.json', content: JSON.stringify({ name: '@mephistopheles4/the-pact', version: '1.1.0' }) },
  ];
  const runCheck = entries => {
    const raw = makeTarGz(entries);
    writeFileSync(join(releaseDir, file), raw);
    writeFileSync(summary, '');
    writeFileSync(output, '');
    const res = spawnSync(BASH, ['-c', checkScript], {
      cwd: root,
      env: { ...process.env, RUNNER_TEMP: '.', GITHUB_SHA: sha('1'), GITHUB_STEP_SUMMARY: 'summary', GITHUB_OUTPUT: 'output' },
      encoding: 'utf8',
      timeout: 60000,
    });
    return { res, sha256: createHash('sha256').update(raw).digest('hex') };
  };
  const runVerify = (entries, { overrideSha = null } = {}) => {
    const raw = makeTarGz(entries);
    writeFileSync(join(releaseDir, file), raw);
    writeFileSync(summary, '');
    const sha256 = overrideSha ?? createHash('sha256').update(raw).digest('hex');
    return spawnSync(BASH, ['-c', verifyScript], {
      cwd: releaseDir,
      env: { ...process.env, EXPECTED_SHA256: sha256, REF_NAME: 'v1.1.0', GITHUB_STEP_SUMMARY: '../summary' },
      encoding: 'utf8',
      timeout: 60000,
    });
  };
  const okCheck = runCheck(validEntries);
  assert.equal(okCheck.res.status, 0, okCheck.res.stdout + okCheck.res.stderr);
  assert.match(readFileSync(output, 'utf8'), new RegExp(`tarball_sha256=${okCheck.sha256}`));
  const okVerify = runVerify(validEntries);
  assert.equal(okVerify.status, 0, okVerify.stdout + okVerify.stderr);

  const extra = runCheck([...validEntries, { name: 'package/extra.txt', content: 'x' }]);
  assert.notEqual(extra.res.status, 0);
  assert.match(extra.res.stderr, /tarball members mismatch/);

  const link = runCheck([validEntries[0], validEntries[1], { name: 'package/bin/pact.mjs', type: '2', linkname: 'LICENSE' }, validEntries[3]]);
  assert.notEqual(link.res.status, 0);
  assert.match(link.res.stderr, /non-regular entry/);

  const badHash = runVerify(validEntries, { overrideSha: '0'.repeat(64) });
  assert.notEqual(badHash.status, 0);
  assert.match(badHash.stderr, /tarball_sha256 mismatch/);

  const badManifest = runVerify([...validEntries.slice(0, 3), { name: 'package/package.json', content: JSON.stringify({ name: '@mephistopheles4/the-pact', version: '1.1.0', scripts: { postinstall: 'x' } }) }]);
  assert.notEqual(badManifest.status, 0);
  assert.match(badManifest.stderr, /invalid package\/package\.json/);
});
