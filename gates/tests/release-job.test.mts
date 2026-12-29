// Pull request title, version-move (PACT-238 C3), lens-block (PACT-73) and ticket (PACT-428) check rules, and pagination.
// Promote tests were removed with the deleted promote helper in PACT-238 T3.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { judge, main as prTitleMain, makeApi, NEXT_FOR } from '../../.github/scripts/check-pr-title.mjs';
import { renderBody } from '../../pact/tools/poster.mts';

const sha = c => c.repeat(40);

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

// PACT-73, PACT-428: a body whose lens block is filled and that closes the tickets these tests name in a title.
const LENSES = [
  '- Spec pair: ran, PACT-73 spec round 1',
  '- QA pair: ran, PACT-73 Test round 1',
  '- Standards pair: skipped, one line of prose changed',
  '- Security pair: skipped, nothing on the sensitive list',
];
const LENS_BLOCK = `## Lenses\n\n${LENSES.join('\n')}\n`;
const LENS_BODY = `Closes PACT-73, PACT-238\n\n${LENS_BLOCK}`;
const TEMPLATE = readFileSync(new URL('../../.github/pull_request_template.md', import.meta.url), 'utf8');

test('check-pr-title: accepts Conventional Commit titles and rejects non-conventional ones', () => {
  const ok: any = judge({
    pull: { title: 'feat(PACT-238): add release-please', body: LENS_BODY, user: { id: OTHER_ID, login: 'dev' }, head: { ref: 'feat' } },
    files: [{ filename: 'README.md' }],
    commits: [verifiedCommit(OTHER_ID, WEB_FLOW_ID, 'feat(PACT-238): add release-please')],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
  });
  assert.equal(ok.ok, true);
  const bad: any = judge({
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
  const nonOwnerBang: any = judge({
    pull: { title: 'feat(PACT-238)!: breaking', body: '', user: { id: OTHER_ID, login: 'dev' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
  });
  assert.equal(nonOwnerBang.rule, 'pr-title/breaking-owner');
  const ownerAuthoredRenamedByOther: any = judge({
    pull: { title: 'feat(PACT-238)!: breaking', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    events: [{ event: 'renamed', actor: { id: OTHER_ID } }],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(ownerAuthoredRenamedByOther.rule, 'pr-title/breaking-owner');
  const ownerAuthoredRunByOther: any = judge({
    pull: { title: 'feat(PACT-238)!: breaking', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OTHER_ID,
  });
  assert.equal(ownerAuthoredRunByOther.rule, 'pr-title/breaking-owner');
  const ownerBang: any = judge({
    pull: { title: 'feat(PACT-238)!: breaking', body: LENS_BODY, user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    events: [{ event: 'renamed', actor: { id: OWNER_ID } }],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(ownerBang.ok, true);
});

// PACT-511: release-please reads this file on every run, and nothing else fails when the line goes.
test('release notes and versions come from the commits, never from the text of a pull request', () => {
  const config = JSON.parse(readFileSync(new URL('../../release-please-config.json', import.meta.url), 'utf8'));
  assert.equal(config['ignore-pull-request-overrides'], true);
});

test('check-pr-title: blocks forcing footers except verified release-please PR body', () => {
  const bodyFooter: any = judge({
    pull: { title: 'feat(PACT-238): change', body: 'Notes\n\nBREAKING CHANGE: drops flag', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(bodyFooter.rule, 'pr-title/forcing-footer');
  const commitReleaseAs: any = judge({
    pull: { title: 'feat(PACT-238): change', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [],
    commits: [verifiedCommit(OWNER_ID, OWNER_ID, 'feat(PACT-238): change\n\nRelease-As: 2.0.0')],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
  });
  assert.equal(commitReleaseAs.rule, 'pr-title/forcing-footer');
  const unverifiedRpBody: any = judge({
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
  const rpBody: any = judge({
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
  const nonRelease: any = judge({
    pull: { title: 'feat(PACT-238): bump', body: '', user: { id: OWNER_ID, login: 'owner' }, head: { ref: 'feat' } },
    files: [{ filename: 'package.json' }],
    commits: [verifiedCommit(OWNER_ID, OWNER_ID, 'feat(PACT-238): bump')],
    ownerId: OWNER_ID,
    actorId: OWNER_ID,
    baseVersions: { 'package.json': '1.0.0' },
    headVersions: { 'package.json': '1.0.1' },
  });
  assert.equal(nonRelease.rule, 'pr-title/version-not-release');
  const renamedAway: any = judge({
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
  const lookAlike: any = judge({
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
    assert.equal((judge({
      pull: rpPull('1.1.0'),
      files: bothFiles,
      commits,
      ownerId: OWNER_ID,
      actorId: BOT_ID,
      baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
      headVersions: { 'package.json': '1.1.0', '.release-please-manifest.json': '1.1.0' },
    }) as any).rule, 'pr-title/version-commit');
  }
  const badStep: any = judge({
    pull: rpPull('1.2.0'),
    files: [{ filename: 'package.json' }],
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.2.0')],
    ownerId: OWNER_ID,
    actorId: BOT_ID,
    baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
    headVersions: { 'package.json': '1.2.0', '.release-please-manifest.json': '1.2.0' },
  });
  assert.equal(badStep.rule, 'pr-title/version-step');
  const titleMismatch: any = judge({
    pull: rpPull('1.1.0'),
    files: bothFiles,
    commits: [verifiedCommit(BOT_ID, WEB_FLOW_ID, 'chore(main): release 1.1.0')],
    ownerId: OWNER_ID,
    actorId: BOT_ID,
    baseVersions: { 'package.json': '1.0.0', '.release-please-manifest.json': '1.0.0' },
    headVersions: { 'package.json': '1.0.1', '.release-please-manifest.json': '1.0.1' },
  });
  assert.equal(titleMismatch.rule, 'pr-title/version-step');
  const partialBump: any = judge({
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

/** The verdict on a pull request that breaks no other rule, with `body` and whatever else `pull` sets. */
const judgeBody = (body, pull = {}, subjects = []): any => judge({
  pull: { title: 'feat(PACT-73): change', body, draft: false, user: { id: OTHER_ID, login: 'dev' }, head: { ref: 'feat' }, ...pull },
  files: [],
  commits: subjects.map(s => verifiedCommit(OTHER_ID, WEB_FLOW_ID, s)),
  ownerId: OWNER_ID,
  actorId: OTHER_ID,
});

// PACT-428: pull request 1013's title and commits, which finished four tickets and closed one.
const FOUR = [
  'fix(PACT-268): the cleaner sees a branch in use in any letter case',
  'fix(PACT-356): a guard hook that fails blocks the call in Claude Code and Codex',
  "test(PACT-300): the guard's work is counted, so a square-time scan fails on every machine",
  "docs(PACT-357): the cleaner's worktree match says why it stays",
];
const FOUR_PULL = { title: 'fix(PACT-357): four small cleaner and guard tickets' };

// PACT-73 C1, C6: a filled block passes as typed, with Windows line ends, with a bracketed link, as the filled template, and as the poster posts it.
test('check-pr-title: a pull request that says ran or skipped for each lens pair passes', () => {
  const posted = renderBody({
    surface: 'pull-request',
    kind: 'pull-request',
    sessionPart: LENS_BODY,
    signer: 'pr-PACT-73',
    quote: [{ text: 'Show me which lenses ran.', source: 'chat', role: 'both', when: '2026-12-24' }],
    intent: { text: 'Name each lens pair.', status: 'pending' },
  });
  assert.match(posted, /Show me which lenses ran\.[\s\S]*Name each lens pair\.[\s\S]*Signed: pr-PACT-73$/);
  const filled = TEMPLATE.replace('Closes PACT-', 'Closes PACT-73').replace(/pair:(?=\r?$)/gm, 'pair: ran, PACT-73 Test round 1');
  const link = LENS_BODY.replace('ran, PACT-73 Test round 1', 'ran, <https://example.com/1>');
  for (const body of [LENS_BODY, LENS_BODY.replaceAll('\n', '\r\n'), link, filled, posted]) assert.equal(judgeBody(body).ok, true, JSON.stringify(body));
});

// PACT-73 C2, C3: each way a pair goes unaccounted for is refused by name, with the format on the NEXT line.
test('bad case: check-pr-title refuses a lens pair that is missing, unfilled or named twice', () => {
  const qa = LENSES[1];
  const all = ['Spec pair', 'QA pair', 'Standards pair', 'Security pair'];
  for (const [label, body, named] of [
    ['no body', null, all],
    ['the unfilled template', TEMPLATE, all],
    ['a missing pair', LENS_BODY.replace(`${qa}\n`, ''), ['QA pair']],
    ['ran with no pointer', LENS_BODY.replace(qa, '- QA pair: ran, '), ['QA pair']],
    ['skipped with no reason', LENS_BODY.replace(qa, '- QA pair: skipped, '), ['QA pair']],
    ['the format copied unfilled', LENS_BODY.replace(qa, '- QA pair: ran, <where its record is>'), ['QA pair']],
    ['another word before ran', LENS_BODY.replace(qa, '- QA pair: not ran, forgot'), ['QA pair']],
    ['a pair named twice', `${LENS_BODY}${qa}\n`, ['QA pair']],
    ['a filled line beside an unfilled one', `${LENS_BODY}  * QA pair:\n`, ['QA pair']],
  ] satisfies [string, string, string[]][]) {
    const r = judgeBody(body);
    assert.equal(r.rule, 'pr-title/lenses', label);
    assert.deepEqual(all.filter(p => r.lines[0].includes(p)), named, label);
    assert.equal(r.lines.at(-1), NEXT_FOR['pr-title/lenses'], label);
  }
  assert.match(NEXT_FOR['pr-title/lenses'], /"- QA pair: ran, <where its record is>" or "- QA pair: skipped, <why>"/);
});

// PACT-73 C4, C7: a draft and the two bots that write their own bodies need no block, and still face the older rules. Neither the release bot's login nor its title and branch is enough alone.
test('check-pr-title: a draft, the release pull request and Dependabot need no lens block or ticket line', () => {
  const release = { title: 'chore(main): release 1.1.0', user: { id: BOT_ID, login: 'github-actions[bot]' }, head: { ref: 'release-please--branches--main' } };
  const dependabot = { user: { id: OTHER_ID, login: 'dependabot[bot]' } };
  for (const pull of [{ draft: true }, release, dependabot]) assert.equal(judgeBody('', pull, FOUR).ok, true, JSON.stringify(pull));
  for (const pull of [{ draft: true }, dependabot]) assert.equal(judgeBody('', { ...pull, title: 'bad title' }).rule, 'pr-title/format', JSON.stringify(pull));
  for (const part of [{ head: { ref: 'feat' } }, { user: { id: OTHER_ID, login: 'dev' } }]) assert.equal(judgeBody('', { ...release, ...part }).rule, 'pr-title/lenses', JSON.stringify(part));
});

test('bad case: check-pr-title refuses a worked-on ticket the body neither closes nor keeps open, and prints both lines ready to paste', () => {
  const judgeFour = line => judgeBody(`${line}\n\n${LENS_BLOCK}`, FOUR_PULL, FOUR);
  for (const [line, left] of [
    ['', 'PACT-357, PACT-268, PACT-356, PACT-300'],
    ['Closes PACT-357', 'PACT-268, PACT-356, PACT-300'],
    ['Closes PACT-357, PACT-268, PACT-356\nPart of PACT-300, which stays open: <why>', 'PACT-300'],
    ['Closes PACT-357, PACT-268, PACT-356\nPart of PACT-300', 'PACT-300'],
    ['Closes PACT-357, PACT-268, PACT-356\nPart of PACT-300, which stays open: ', 'PACT-300'],
    ['Closes PACT-357, PACT-268, PACT-356\nThis never closes PACT-300', 'PACT-300'],
    ['Closes PACT-357, PACT-268, PACT-356, PACT-3000', 'PACT-300'],
  ]) {
    const r = judgeFour(line);
    assert.equal(r.rule, 'pr-title/tickets', line);
    assert.match(r.lines[0], new RegExp(`: ${left}$`), line);
    assert.ok(r.lines[1].startsWith('NEXT: ') && r.lines[1].includes(`"Closes ${left}"`) && r.lines[1].includes(`"Part of ${left}, which stays open: <why>"`), r.lines[1]);
  }
  // Pull request 1012's title names two more tickets after its scope; a ticket counts in any letter case.
  const twelve = judgeBody(`Closes PACT-410\n\n${LENS_BLOCK}`, { title: 'fix(pact-410): a stop waits for a start (PACT-399, pact-217)' });
  assert.match(twelve.lines[0], /: PACT-399, PACT-217$/);
});

test('check-pr-title: a pull request that closes each worked-on ticket or says it stays open passes', () => {
  for (const line of [
    'Closes PACT-357, PACT-268, PACT-356, PACT-300',
    'Closes PACT-357, PACT-268 and PACT-356.\r\nCloses PACT-300',
    '- Closes PACT-268, PACT-356, PACT-300\n- Part of PACT-357, which stays open: six pull requests are left',
  ]) assert.equal(judgeBody(`${line}\n\n${LENS_BLOCK}`, FOUR_PULL, FOUR).ok, true, line);
});

test('check-pr-title: a ticket named only as background, or in no ticket at all, needs no line', () => {
  const background = ['PACT-73: take in main (PACT-362)', "docs(PACT-73): carry PACT-403's text of 0067", "Merge PACT-393's branch (pull request 992)", 'fix: a slip\n\nfix(PACT-9): quoted'];
  assert.equal(judgeBody(`${LENS_BODY}\nFollows PACT-156 and PACT-416.\n`, {}, background).ok, true);
  assert.equal(judgeBody(LENS_BLOCK, { title: 'docs: fix a typo' }).ok, true);
});

test('check-pr-title main: passes a reopened release-please PR end to end and refuses head-SHA drift', async () => {
  const headSha = sha('a');
  const baseSha = sha('b');
  const makeFetch = (pullHeadAt = () => headSha): any => async url => {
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
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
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
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const api = makeApi({ token: 't', repo: 'o/r', base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
  const ok = await api.listFiles(1, 2);
  assert.equal(ok.incomplete, false);
  assert.equal(ok.items.length, 2);
  const short = await api.listFiles(1, 3);
  assert.equal(short.incomplete, true);
  await assert.rejects(() => api.listFiles(2, 1), /cross-origin/);
  assert.equal(await api.getFileText('package.json', 'abc'), '{"version":"1.0.0"}');
  assert.equal(await api.getFileText('missing.json', 'abc'), null);
});
