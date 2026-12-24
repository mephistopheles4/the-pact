// PACT-238 C3: pull request title and version-move check rules and pagination.
// Promote tests were removed with the deleted promote helper in PACT-238 T3.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { judge, main as prTitleMain, makeApi } from '../../.github/scripts/check-pr-title.mjs';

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

test('check-pr-title: restricts "!" titles to the owner', () => {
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
  const ownerAuthoredRunByOther = judge({
    pull: { title: 'feat(PACT-238)!: breaking', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
  });
  assert.equal(ownerAuthoredRunByOther.rule, 'pr-title/breaking-owner');
  const ownerBang = judge({
    pull: { title: 'feat(PACT-238)!: breaking', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    events: [{ event: 'renamed', actor: { id: OWNER_ID } }],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(ownerBang.ok, true);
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
  const renamedAway = judge({
    pull: { title: 'chore(PACT-412): move manifest', body: '', user: { id: OTHER_ID, login: 'dev' }, head: { ref: 'feat' } },
    files: [{ filename: 'other.json', previous_filename: '.release-please-manifest.json' }],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
    baseVersions: { '.release-please-manifest.json': '1.0.0' },
    headVersions: { '.release-please-manifest.json': null },
  });
  assert.equal(renamedAway.rule, 'pr-title/version-not-release');
  // The release pull request's title and branch, by someone other than the bot.
  const lookAlike = judge({
    pull: { ...rpPull('1.1.0'), user: { id: OTHER_ID, login: 'dev' } },
    files: bothFiles,
    commits: [verifiedCommit(OTHER_ID)],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
    baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
    headVersions: { 'package.json': '1.1.0', '.release-please-manifest.json': '1.1.0' },
  });
  assert.equal(lookAlike.rule, 'pr-title/version-not-release');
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
