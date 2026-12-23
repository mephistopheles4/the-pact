// PACT-238 C3: pull request title and version-move check rules and pagination.
// Promote tests were removed with the deleted promote helper in PACT-238 T3.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { judge, main as prTitleMain, makeApi } from '../../.github/scripts/check-pr-title.mjs';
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

const gitBash = () => join(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '..', '..', '..', 'bin', 'bash.exe');
const BASH = process.platform === 'win32' ? gitBash() : 'bash';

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

// A stand-in gh: it records each call, and its pull request list answers with 967 when the query names the 1.1.0 title.
const FAKE_GH = `gh() {
  printf '%s ' "$@" >> "$GH_LOG"; printf '\\n' >> "$GH_LOG"
  if [ "$1 $2" = 'pr list' ]; then
    case "$*" in *'"chore(main): release 1.1.0"'*) echo 967 ;; esac
  fi
}
`;

// PACT-238 R3: publishing a GitHub release moves that release pull request's label.
test('release-please workflow: publishing vX.Y.Z relabels its release pull request, and another tag relabels none', t => {
  const script = stepRun(readFileSync(join(REPO, '.github', 'workflows', 'release-please.yml'), 'utf8').replace(/\r\n/g, '\n'), 'Mark the published release pull request as tagged');
  const dir = mkdtempSync(join(tmpdir(), 'pact-label-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const calls = (tag, name) => {
    const log = join(dir, name);
    writeFileSync(log, '');
    const r = spawnSync(BASH, ['-e', '-c', FAKE_GH + script], { env: { ...process.env, TAG: tag, GH_LOG: log.replaceAll('\\', '/') }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return readFileSync(log, 'utf8');
  };
  assert.match(calls('v1.1.0', 'a'), /^pr edit 967 --remove-label autorelease: pending --add-label autorelease: tagged $/m);
  assert.doesNotMatch(calls('v1.2.0', 'b'), /^pr edit/m);
  assert.equal(calls('v1.1.0"', 'c'), '');
});

// A stand-in gh for the draft step. The gate's answers are taken from a file, one a call, the last one kept; `fail` is a failed call.
// The by-tag lookup shows no draft, as on GitHub. sleep moves bash's own clock, SECONDS, and waits for nothing.
const FAKE_DRAFT_GH = `sleep() { SECONDS=$((SECONDS + $1)); }
gh() {
  printf '%s ' "$@" >> "$FAKE/log"; printf '\\n' >> "$FAKE/log"
  case "$*" in
    'release create '*)
      while [ "$1" != --notes-file ]; do shift; done
      cp "$2" "$FAKE/notes"; echo https://github.com/o/r/releases/tag/untagged-1 ;;
    'run list '*"--workflow gate.yml --commit $COMMIT --event push --branch main "*)
      IFS= read -r answer < "$FAKE/gate"
      if [ "$(wc -l < "$FAKE/gate")" -gt 1 ]; then tail -n +2 "$FAKE/gate" > "$FAKE/rest"; mv "$FAKE/rest" "$FAKE/gate"; fi
      if [ "$answer" = fail ]; then echo '{"message":"Server Error"}'; return 1; fi
      echo "$answer" ;;
    *"/contents/package.json?ref=$COMMIT "*) echo 1.2.0 ;;
    *"/contents/CHANGELOG.md?ref=$COMMIT") cat "$FAKE/changelog" ;;
    *'/releases?per_page=100 '*'.tag_name == "v1.2.0"'*) if [ "$(cat "$FAKE/releases")" = fail ]; then echo '{"message":"Server Error"}'; return 1; fi; cat "$FAKE/releases" ;;
    *) echo '{"message":"Not Found"}'; return 1 ;;
  esac
}
`;
const NOTES = '## [1.2.0](https://github.com/o/r/compare/v1.1.0...v1.2.0) (2026-12-24)\n\n\n### Features\n\n* **PACT-1:** the new part ([#2](https://github.com/o/r/issues/2))\n\n';
const OLDER = '## [1.1.0](https://github.com/o/r/compare/v1.0.0...v1.1.0) (2026-12-23)\n\n\n### Features\n\n* **PACT-0:** the old part\n';

/** Runs the draft step of release-please.yml against the stand-in, and answers its exit, output, `gh release create` calls and notes. */
const runDraft = (t, { gate = ['completed success'], message = 'chore(main): release 1.2.0 (#990)\n\nbody', releases = '', changelog = `# Changelog\n\n${NOTES}${OLDER}` } = {}) => {
  const script = stepRun(readFileSync(join(REPO, '.github', 'workflows', 'release-please.yml'), 'utf8').replace(/\r\n/g, '\n'), 'Draft the release once the gate is green');
  const dir = mkdtempSync(join(tmpdir(), 'pact-draft-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries({ gate: `${gate.join('\n')}\n`, releases, changelog, log: '' })) writeFileSync(join(dir, name), text);
  const slashed = dir.replaceAll('\\', '/');
  const r = spawnSync(BASH, ['-e', '-c', FAKE_DRAFT_GH + script], { env: { ...process.env, FAKE: slashed, RUNNER_TEMP: slashed, GH_REPO: 'o/r', COMMIT: sha('a'), MESSAGE: message }, encoding: 'utf8', timeout: 120000 });
  const calls = readFileSync(join(dir, 'log'), 'utf8').split('\n');
  return { status: r.status, out: r.stdout + r.stderr, created: calls.filter(l => l.startsWith('release create ')), gateReads: calls.filter(l => l.startsWith('run list ')).length, notes: () => readFileSync(join(dir, 'notes'), 'utf8') };
};

// PACT-393 C2: the draft step makes one draft, once the gate is green.
test('release-please draft: waits out a missing run, a failed call and a running gate, then makes one draft at the commit with that version\'s notes only', t => {
  const r = runDraft(t, { gate: ['', 'fail', 'in_progress ', 'completed success'] });
  assert.equal(r.status, 0, r.out);
  assert.equal(r.gateReads, 4);
  assert.equal(r.created.length, 1);
  assert.match(r.created[0], new RegExp(`^release create v1\\.2\\.0 --draft --target ${sha('a')} --title v1\\.2\\.0 --notes-file \\S+ $`));
  assert.equal(r.notes(), NOTES);
  assert.match(r.out, new RegExp(`https://github\\.com/o/r/releases/tag/untagged-1[^]*${sha('a')}[^]*the owner checks and publishes it`));
});

// PACT-393 C2: a re-run makes no second draft.
test('release-please draft: a draft for the version at this commit passes and makes no second', t => {
  const r = runDraft(t, { releases: `true\t${sha('a')}\thttps://github.com/o/r/releases/tag/untagged-1\n` });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.created, []);
  assert.match(r.out, new RegExp(`untagged-1[^]*${sha('a')}`));
});

// Reads: the fewest and the most times the step may ask for the gate. Real time counts towards the 40 minutes too, so the deadline takes a range.
for (const [name, given, says, reads = [0, 1]] of [
  ['a red gate at its first red answer', { gate: ['in_progress ', 'completed failure'] }, /gates/, [2, 2]],
  ['a gate still running after 40 minutes of asking every 30 seconds', { gate: ['in_progress '] }, /40 minutes/, [75, 81]],
  ['a version that differs from package.json', { message: 'chore(main): release 1.3.0 (#990)' }, /package\.json/],
  ['a message that names no version', { message: 'chore(main): release soon' }, /merge commit/],
  ['a changelog without the version', { changelog: `# Changelog\n\n${OLDER}` }, /CHANGELOG\.md/],
  ['a changelog section with no text', { changelog: `# Changelog\n\n${NOTES.split('\n')[0]}\n\n${OLDER}` }, /CHANGELOG\.md/],
  ['a draft at another commit', { releases: `true\t${sha('b')}\thttps://github.com/o/r/releases/tag/untagged-1\n` }, /already/],
  ['a second draft beside the right one', { releases: `true\t${sha('a')}\tu1\ntrue\t${sha('b')}\tu2\n` }, /already/],
  ['a list of releases it could not read', { releases: 'fail' }, /listed/],
  ['a published release', { releases: `false\t${sha('a')}\tu1\n` }, /already/],
]) {
  // PACT-393 C2: each refusal names its way out and makes no draft.
  test(`release-please draft: refuses ${name}, names the way out and makes none`, t => {
    const r = runDraft(t, given);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /^REFUSED: .+\nNEXT: .+$/m);
    assert.match(/^REFUSED: .+$/m.exec(r.out)[0], says);
    assert.ok(r.gateReads >= reads[0] && r.gateReads <= reads[1], `${r.gateReads} gate reads`);
    assert.deepEqual(r.created, []);
  });
}
