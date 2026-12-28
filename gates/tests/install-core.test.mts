// The Node install's decisions (#153, T2), in-process: every refusal in
// gates/install-core.mts is a row seen to fail with its rule id, beside a
// base that passes. The rest are plain cases over the pure functions. Nothing
// here installs; install-node.test.mts runs the whole script.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { core } from './install-modules.mts';
import { BUILDER_KIT, RETIRED_SETTINGS } from '../shared.mts';
import { copyInstalled } from './gate-files.mts';
import { type Row, REPO, assertFails, assertPasses } from './text.mts';
import { tempDir } from './tree.mts';

const sha256 = b => createHash('sha256').update(b).digest('hex');
const H = c => c.repeat(64);
const ID = c => c.repeat(40);

/** A decision's result in the table's terms: a pass, or a fail naming the refusal's rule. */
function decided(fn) {
  try {
    fn();
    return { code: 0, fails: [], last: 'RESULT: pass', out: '' };
  } catch (e) {
    if (e instanceof core.Refusal) return { code: 1, fails: [e.rule], last: 'RESULT: fail', out: `REFUSED: ${e.why} ${e.outcome}` };
    throw e;
  }
}
/** What a table's run() is: the rows also hand it the test's `t`, which it leaves alone. */
type Run = (tree: any, t?: any) => any;
/** A plant that replaces `from` with `to` in the tree's one value `key`. */
const rep = (from, to, key = 'in') => t => ({ ...t, [key]: t[key].replace(from, to) });
const set = (v, key = 'in') => t => ({ ...t, [key]: v });
const json = v => JSON.stringify(v);

// ------------------------------------------------------------ the command line (S4, A3 to A6)

const winArgs = () => ({ in: json(['--home', 'C:\\Users\\user\\.claude', '--apply', '--commit', ID('a'), '--rendered-hash', H('b'), '--review-folder', 'D:\\review out']) });
{
  const base = winArgs;
  const run: Run = t => decided(() => core.parseArgs(JSON.parse(t.in), 'win32'));
  const rows: Row[] = [
    { id: 'unknown-word', plant: rep('"--apply"', '"--aply"'), fails: ['args-unread'], says: /holds 1 word the script does not read \(--aply\)/, why: 'a misspelled option is never dropped' },
    { id: 'repeated-option', plant: t => ({ in: json([...JSON.parse(t.in), '--apply']) }), fails: ['args-unread'], why: 'an option given twice' },
    { id: 'repeated-valued-option', plant: t => ({ in: json([...JSON.parse(t.in), '--home', 'C:\\other']) }), fails: ['args-unread'], says: /2 words/, why: 'a second value can never replace the first' },
    { id: 'equals-form', plant: rep('"--commit","', '"--commit=x","'), fails: ['args-unread'], why: 'the --name=value form is not read' },
    { id: 'prefix-match', plant: rep('"--apply"', '"--app"'), fails: ['args-unread'], why: 'no prefix matching' },
    { id: 'single-dash', plant: rep('"--apply"', '"-a"'), fails: ['args-unread'], why: 'no PowerShell-style short name' },
    { id: 'other-case', plant: rep('"--apply"', '"--APPLY"'), fails: ['args-unread'], why: 'case-sensitive' },
    { id: 'en-dash', plant: rep('"--apply"', '"\u2013apply"'), fails: ['args-unread'], why: 'a dash PowerShell would not rewrite for a native command' },
    { id: 'stray-word', plant: t => ({ in: json([...JSON.parse(t.in), H('c')]) }), fails: ['args-unread'], says: /holds 1 word the script does not read\. /, why: 'a hash typed without its option, and its value never shown' },
    { id: 'no-value', plant: t => ({ in: json([...JSON.parse(t.in).filter(w => w !== '--rendered-hash' && w !== H('b')), '--rendered-hash']) }), fails: ['args-no-value'], why: 'an option with nothing after it' },
    { id: 'relative-home', plant: rep('C:\\\\Users\\\\user\\\\.claude', 'claude-home'), fails: ['path-not-full'], why: 'a relative path names a different folder per reader' },
    { id: 'drive-relative', plant: rep('C:\\\\Users\\\\user\\\\.claude', 'C:claude'), fails: ['path-not-full'], why: 'C:foo is relative to a drive' },
    { id: 'root-relative', plant: rep('C:\\\\Users\\\\user\\\\.claude', '\\\\claude'), fails: ['path-not-full'], why: '\\foo is relative to the current drive' },
    { id: 'unc', plant: rep('C:\\\\Users\\\\user\\\\.claude', '\\\\\\\\server\\\\share'), fails: ['path-network'], why: 'a typed network path' },
    { id: 'unc-forward', plant: rep('C:\\\\Users\\\\user\\\\.claude', '//server/share'), fails: ['path-network'], why: 'a typed network path with forward slashes' },
    { id: 'device-question', plant: rep('C:\\\\Users\\\\user\\\\.claude', '\\\\\\\\?\\\\C:\\\\x'), fails: ['path-network'], why: 'a device-namespace path' },
    { id: 'device-dot', plant: rep('C:\\\\Users\\\\user\\\\.claude', '\\\\\\\\.\\\\C:\\\\x'), fails: ['path-network'], why: 'a device-namespace path' },
    { id: 'plain-quote', plant: rep('review out', "review'out"), fails: ['path-chars'], why: 'a quote would break the printed apply line' },
    { id: 'double-quote', plant: rep('review out', 'review\\"out'), fails: ['path-chars'], why: 'a double quote' },
    { id: 'left-single-curly', plant: rep('review out', 'review\u2018out'), fails: ['path-chars'], why: 'PowerShell reads a curly quote as a quote' },
    { id: 'right-single-curly', plant: rep('review out', 'review\u2019out'), fails: ['path-chars'], why: 'PowerShell reads a curly quote as a quote' },
    { id: 'left-double-curly', plant: rep('review out', 'review\u201cout'), fails: ['path-chars'], why: 'a curly double quote' },
    { id: 'right-double-curly', plant: rep('review out', 'review\u201dout'), fails: ['path-chars'], why: 'a curly double quote' },
    { id: 'control-character', plant: rep('review out', 'review\\u0007out'), fails: ['path-chars'], why: 'a control character' },
    { id: 'line-separator', plant: rep('review out', 'review\u2028out'), fails: ['path-chars'], why: 'a line separator' },
    { id: 'semicolon', plant: rep('review out', 'review;out'), fails: ['path-chars'], why: 'a statement separator' },
    { id: 'dollar', plant: rep('review out', 'review$out'), fails: ['path-chars'], why: 'a variable' },
    { id: 'backtick', plant: rep('review out', 'review`out'), fails: ['path-chars'], why: "PowerShell's escape" },
    { id: 'ampersand', plant: rep('review out', 'review&out'), fails: ['path-chars'], why: 'a call operator' },
    { id: 'stream-colon', plant: rep('review out', 'review:out'), fails: ['path-chars'], why: 'a colon past the drive names a stream' },
    { id: 'review-and-project', plant: t => ({ in: json([...JSON.parse(t.in), '--project-folder', 'C:\\proj']) }), fails: ['args-review-project'], why: 'a project install writes no review output' },
    { id: 'apply-without-commit', plant: t => ({ in: json(JSON.parse(t.in).filter(w => w !== '--commit' && w !== ID('a'))) }), fails: ['args-apply-commit'], why: 'every apply is bound to a dry run the owner saw' },
    // PACT-290: --fetch is the dry run's, the owner's checkpoint; the apply installs offline.
    { id: 'fetch-with-apply', plant: t => ({ in: json([...JSON.parse(t.in), '--fetch']) }), fails: ['args-fetch-apply'], why: 'the apply never fetches' },
  ];
  test('command line on windows: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`command line on windows: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('command line on windows: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

const unixArgs = () => ({ in: json(['--home', '/home/user/.claude', '--project-folder', '/work/my project']) });
{
  const base = unixArgs;
  const run: Run = t => decided(() => core.parseArgs(JSON.parse(t.in), 'linux'));
  const rows: Row[] = [
    { id: 'relative', plant: rep('/home/user/.claude', 'home/.claude'), fails: ['path-not-full'], why: 'a relative path' },
    { id: 'windows-drive', plant: rep('/home/user/.claude', 'C:/home'), fails: ['path-not-full'], why: 'a drive path is not full on Unix' },
    { id: 'backslash-root', plant: rep('/home/user/.claude', '\\\\home'), fails: ['path-not-full'], why: 'the Windows rule holds on every OS' },
    { id: 'double-slash', plant: rep('/home/user/.claude', '//server/share'), fails: ['path-network'], why: 'a typed network path' },
    { id: 'shell-metacharacter', plant: rep('my project', 'my|project'), fails: ['path-chars'], why: 'a pipe' },
    { id: 'tilde', plant: rep('/home/user/.claude', '~/.claude'), fails: ['path-not-full'], why: 'a shell expansion is not a full path' },
    { id: 'relative-project', plant: rep('/work/my project', 'work/my project'), fails: ['path-not-full'], why: 'the project folder is held to the same rule as the home folder' },
  ];
  test('command line on unix: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`command line on unix: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('command line on unix: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

test('the command line: the base parses to its values, and an option given without --apply is still read', () => {
  const o = core.parseArgs(JSON.parse(winArgs().in), 'win32');
  assert.equal(o.apply, true);
  assert.equal(o.commit, ID('a'));
  assert.equal(o.renderedHash, H('b'));
  assert.deepEqual(o.paths, [['--home', 'C:\\Users\\user\\.claude'], ['--review-folder', 'D:\\review out']]);
  const dry = core.parseArgs(['--rendered-hash', ''], 'win32');
  assert.equal(dry.renderedHash, '', 'an empty hash is given, so it is compared');
  assert.equal(core.parseArgs([], 'linux').apply, false);
});

test('the command line: a refusal never shows a value, only cleaned option names', () => {
  const r = decided(() => core.parseArgs(['--home', 'C:\\secret-folder', '--x;y', 'C:\\secret-value'], 'win32'));
  assert.equal(r.code, 1);
  assert.ok(!r.out.includes('secret'), r.out);
  assert.match(r.out, /\(--x\?y\)/);
});

test('the command line: a value typed after = in an option word is never shown, only the name before it', () => {
  const r = decided(() => core.parseArgs(['--home=C:\\SECRETMARK\\x'], 'win32'));
  assert.deepEqual(r.fails, ['args-unread']);
  assert.ok(!r.out.includes('SECRETMARK'), r.out);
  assert.match(r.out, /\(--home\)/);
});

test('the apply line quotes each path and carries --project-folder, the commit and the hash (S12)', () => {
  const o = core.parseArgs(['--project-folder', 'C:\\work\\my project', '--home', 'C:\\h'], 'win32');
  assert.equal(core.applyLine(o.paths, ID('a'), H('b'), 'win32'), `$env:NODE_OPTIONS = $null; node gates/install.mjs --home 'C:\\h' --project-folder 'C:\\work\\my project' --apply --commit ${ID('a')} --rendered-hash ${H('b')}`);
  assert.equal(core.applyLine([], ID('a'), null, 'linux'), `env -u NODE_OPTIONS node gates/install.mjs --apply --commit ${ID('a')}`);
});

// ------------------------------------------------------------ the commit's tree (G7, G9)

const rec = (mode, type, id, rel) => `${mode} ${type} ${id}\t${rel}\0`;
const treeBase = () => ({ in: [rec('100644', 'blob', ID('1'), 'AGENTS.md'), rec('100644', 'blob', ID('2'), 'pact/rules.md'), rec('100644', 'blob', ID('3'), 'gates/seam-a.mts'), rec('100755', 'blob', ID('4'), 'scripts/run.sh'), rec('100644', 'blob', ID('5'), 'gates/tests/x.test.mjs')].join('') });
{
  const base = treeBase;
  const run: Run = t => decided(() => core.parseTree(Buffer.from(t.in)));
  const rows: Row[] = [
    { id: 'bad-record', plant: t => ({ in: `${t.in}garbage\0` }), fails: ['tree-record'], why: 'a record git would never print' },
    { id: 'executable-mode', plant: rep(`100644 blob ${ID('2')}`, `100755 blob ${ID('2')}`), fails: ['tree-mode'], why: 'only plain files install' },
    { id: 'symlink-mode', plant: rep(`100644 blob ${ID('3')}`, `120000 blob ${ID('3')}`), fails: ['tree-mode'], why: 'a link in the commit' },
    { id: 'gitlink', plant: t => ({ in: `${t.in}${rec('160000', 'commit', ID('6'), 'pact/sub')}` }), fails: ['tree-mode'], why: 'a submodule in a staged folder' },
    { id: 'space-in-path', plant: rep('pact/rules.md', 'pact/CLAU DE.md'), fails: ['tree-segment'], why: 'a character outside the safe set' },
    { id: 'non-ascii-path', plant: rep('pact/rules.md', 'pact/CL\u00c4UDE.md'), fails: ['tree-segment'], why: 'a non-ASCII name' },
    { id: 'dot-dot-segment', plant: rep('gates/seam-a.mts', 'gates/../seam-a.mjs'), fails: ['tree-segment'], why: 'a parent segment' },
    { id: 'case-collision', plant: t => ({ in: `${t.in}${rec('100644', 'blob', ID('7'), 'pact/Rules.md')}` }), fails: ['tree-case'], why: 'two paths one folding file system writes as one' },
  ];
  test('commit tree: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`commit tree: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('commit tree: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// #280 C2, #PACT-147 C2: the poster stages with the rest of the payload; legacy and unmapped folders stage nothing.
test('the commit tree: only the staged set is checked, and gates/tests is dropped', () => {
  const staged = core.parseTree(Buffer.from(treeBase().in));
  assert.deepEqual([...staged.keys()], ['AGENTS.md', 'pact/rules.md', 'gates/seam-a.mts']);
  assert.ok(core.isStaged('pact/tools/poster.mts') && !core.isStaged('claude/CLAUDE.md') && !core.isStaged('claude/tools/poster.mjs') && !core.isStaged('tools/poster.mjs') && !core.isStaged('docs/x.mjs') && !core.isStaged('gates/tests/a.mjs') && core.isStaged('gates/seam-a.mts'));
});

// PACT-395: over the real tree, so a new folder in gates/ fails here until someone decides whether it ships.
test("the install stages the gate's own files and nothing else git tracks in gates/", () => {
  const tracked = execFileSync('git', ['ls-files', '-z', 'gates'], { cwd: REPO, encoding: 'utf8' }).split('\0').filter(Boolean);
  const own = tracked.filter(p => /^gates\/([a-z-]+\.m[jt]s|settings-allowlist\.json)$/.test(p));
  assert.ok(own.length > 20 && own.length < tracked.length);
  assert.deepEqual(tracked.filter(core.isStaged), own);
});

{
  const base = () => ({ id: ID('a'), actual: ID('a') });
  const run: Run = t => decided(() => core.checkStagedBlob('pact/x.md', t.id, t.actual));
  const rows: Row[] = [{ id: 'bytes-not-blob', plant: set(ID('b'), 'actual'), fails: ['stage-blob'], why: 'a staged file that changed after the bootstrap wrote it' }];
  test('staged blob: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`staged blob: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('staged blob: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// ------------------------------------------------------------ the install record (G5, G6)

const recordBase = () => ({ in: json({ commit: ID('a'), digest: null, config: [], files: [{ path: 'CLAUDE.md', sha256: H('b') }], gate: [] }) });
{
  const base = recordBase;
  const run: Run = t => decided(() => core.parseRecord(t.in));
  const rows: Row[] = [
    { id: 'not-json', plant: rep('{', '{,'), fails: ['record-unreadable'], why: 'a record that does not parse' },
    { id: 'no-commit', plant: rep(`"commit":"${ID('a')}",`, ''), fails: ['record-not-pact'], why: 'a record must name its commit' },
    { id: 'empty-commit', plant: rep(ID('a'), ''), fails: ['record-not-pact'], why: 'an empty commit is no commit' },
    { id: 'no-files', plant: t => ({ in: json({ ...JSON.parse(t.in), files: undefined }) }), fails: ['record-not-pact'], why: 'a record must list its files' },
    { id: 'files-not-a-list', plant: t => ({ in: json({ ...JSON.parse(t.in), files: {} }) }), fails: ['record-not-pact'], why: 'files must be a list, which may be empty' },
    { id: 'keys-differ-in-case', plant: rep('"digest"', '"Commit":"x","digest"'), fails: ['record-unreadable'], why: 'PowerShell refused keys that differ only in case' },
    { id: 'harnesses-not-a-list', plant: t => ({ in: json({ ...JSON.parse(t.in), harnesses: {} }) }), fails: ['record-not-pact'], why: "harnesses must be a list" },
    { id: 'harness-named-pact', plant: t => ({ in: json({ ...JSON.parse(t.in), harnesses: [{ id: 'pact' }] }) }), fails: ['record-not-pact'], why: "the pact's own files are no harness" },
    { id: 'harness-unknown-key', plant: t => ({ in: json({ ...JSON.parse(t.in), harnesses: [{ id: 'claude', hooks: 'x' }] }) }), fails: ['record-not-pact'], why: "only the four targets" },
    { id: 'target-not-text', plant: t => ({ in: json({ ...JSON.parse(t.in), harnesses: [{ id: 'claude', rules: 5 }] }) }), fails: ['record-not-pact'], why: "a target is a path" },
    { id: 'target-in-neutral-home', plant: t => ({ in: json({ ...JSON.parse(t.in), harnesses: [{ id: 'claude', agents: '.pact/tools' }] }) }), fails: ['record-not-pact'], why: "a harness never holds the neutral home" },
    { id: 'target-secret-store', plant: t => ({ in: json({ ...JSON.parse(t.in), harnesses: [{ id: 'claude', agents: '.ssh' }] }) }), fails: ['record-not-pact'], why: "another program's keys" },
    { id: 'target-not-canonical', plant: t => ({ in: json({ ...JSON.parse(t.in), harnesses: [{ id: 'claude', agents: '.claude/../x' }] }) }), fails: ['record-not-pact'], why: "a plain path only" },
    { id: 'rules-not-md', plant: t => ({ in: json({ ...JSON.parse(t.in), harnesses: [{ id: 'claude', rules: '.config/shell/profile' }] }) }), fails: ['record-not-pact'], why: "a rules file is Markdown" },
    { id: 'settings-not-json', plant: t => ({ in: json({ ...JSON.parse(t.in), harnesses: [{ id: 'claude', settings: '.zshenv' }] }) }), fails: ['record-not-pact'], why: "a settings file is JSON" },
    { id: 'shell-policy-mark-not-a-boolean', plant: t => ({ in: json({ ...JSON.parse(t.in), shellPolicy: 'true' }) }), fails: ['record-not-pact'], why: 'the mark that lets the install edit config.toml is true or false, never the word' },
  ];
  test('install record: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`install record: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('install record: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

test('the install record: keys are read without regard to case, a BOM is dropped, and ill-typed configuration entries are ignored', () => {
  const r = core.parseRecord(`\ufeff${json({ COMMIT: ID('a'), Files: [{ Path: 'x', SHA256: 'AB' }, 'junk'], config: [{ kind: 'user', sha256: H('c') }, { kind: 'block', sha256: H('d') }, { kind: 5, sha256: H('e') }], digest: 'ABCDEF012345', gate: [{ path: 'gates/a.mjs', sha256: H('f') }] })}`);
  assert.equal(r.commit, ID('a'));
  assert.deepEqual(r.files, [{ harness: null, path: 'x', sha256: 'AB' }, { harness: null, path: null, sha256: '' }]);
  assert.deepEqual([...r.config], [['user', H('c')]]);
  assert.equal(r.digest, null, 'a digest in capitals is not one');
  assert.deepEqual(r.gate, [['gates/a.mjs', H('f')]]);
  assert.equal(core.parseRecord(null), null);
  assert.deepEqual(core.parseRecord(json({ commit: ID('a'), files: [] })).files, [], 'an install into no harness lists no file');
});

test('the record the install writes keeps today\'s shape and order', () => {
  const claude = { id: 'claude', rules: '.claude/CLAUDE.md' };
  const files = new Map([['.claude/CLAUDE.md', { harness: 'claude', sha256: H('b') }]]);
  const text = core.recordText({ commit: ID('a'), digest: null, harnesses: [claude], userHash: null, blockHashes: new Map(), files, entries: [], gateNow: new Map([['gates/x.mjs', H('c')]]) });
  assert.deepEqual(JSON.parse(text), { commit: ID('a'), digest: null, harnesses: [claude], config: [], files: [{ harness: 'claude', path: '.claude/CLAUDE.md', sha256: H('b') }], entries: [], gate: [{ path: 'gates/x.mjs', sha256: H('c') }] });
  assert.ok(text.endsWith('}\n'));
  const back = core.parseRecord(core.recordText({ commit: ID('a'), digest: 'abcdef012345', harnesses: [], userHash: H('1'), blockHashes: new Map([['a.md', H('2')]]), files: new Map([['x', { harness: 'claude', sha256: H('3') }]]), entries: [], gateNow: new Map() }));
  assert.deepEqual([...back.config], [['user', H('1')], ['block a.md', H('2')]]);
  assert.equal(back.digest, 'abcdef012345');
});

// ------------------------------------------------------------ the checkout behind the last install (#407)

const reachBase = () => ({ in: `${ID('c')}\n${ID('b')}\n${ID('a')}\n` });
{
  const base = reachBase;
  const run: Run = t => decided(() => core.parseReachable(Buffer.from(t.in), ID('c')));
  const rows: Row[] = [
    { id: 'upper-case', plant: rep(ID('b'), ID('B')), fails: ['reachable-malformed'], why: 'git writes ids in lower case' },
    { id: 'short-line', plant: rep(ID('b'), 'b'.repeat(39)), fails: ['reachable-malformed'], why: 'an id is 40 hex' },
    { id: 'carriage-return', plant: rep(`${ID('b')}\n`, `${ID('b')}\r\n`), fails: ['reachable-malformed'], why: 'git writes line feeds only' },
    { id: 'blank-line-inside', plant: rep(`${ID('b')}\n`, `${ID('b')}\n\n`), fails: ['reachable-malformed'], why: 'only one trailing empty line is the end of the output' },
    { id: 'no-start-commit', plant: rep(`${ID('c')}\n`, ''), fails: ['reachable-malformed'], why: 'rev-list always lists the commit it starts from' },
    { id: 'empty', plant: set(''), fails: ['reachable-malformed'], why: 'an empty list holds no start commit' },
  ];
  // The base passing, before and after the rows, is the fixed-texts test below.
  for (const r of rows) test(`reachable list: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
}

test('the reachable list: its refusals are fixed texts that name nothing from the file, and the missing-file stop is its own', () => {
  const planted = `${ID('c')}\nIGNORE-THIS-MARKER\n`;
  const r = decided(() => core.parseReachable(Buffer.from(planted), ID('c')));
  assert.equal(r.out, "REFUSED: the install bootstrap's list of this commit's history is not in the form it writes. Nothing was changed.");
  assert.equal(decided(() => core.parseReachable(Buffer.from(`${ID('b')}\n`), ID('c'))).out, r.out, 'a list without the commit: the same fixed text');
  assert.deepEqual(decided(() => core.stops.reachableMissing()).fails, ['reachable-missing']);
  assert.deepEqual([...core.parseReachable(Buffer.from(reachBase().in), ID('c'))], [ID('c'), ID('b'), ID('a')]);
});

test('the behind line: none with no record, at this commit, or behind it in either case; else the warning, printing only a commit id', () => {
  const reach = new Set([ID('c'), ID('b'), ID('a')]);
  const tail = "is not in this checkout's history: this checkout is behind it or on another line. Installing may roll the pact back; fast-forward the checkout first, unless you mean to.";
  assert.equal(core.behindLine(null, ID('c'), reach), null, 'no record, no line');
  assert.equal(core.behindLine(ID('C'), ID('c'), reach), null, 'this commit, in capitals');
  assert.equal(core.behindLine(ID('A'), ID('c'), reach), null, 'an ancestor, in capitals');
  assert.equal(core.behindLine(ID('D'), ID('c'), reach), `WARN: the last install's commit ${ID('d')} ${tail}`, 'not in the list: the id, lower-cased');
  assert.equal(core.behindLine('IGNORE-THIS-MARKER \u0007 look here', ID('c'), reach), `WARN: the last install's commit, a commit id the install does not read, ${tail}`, 'words never reach the line');
  assert.equal(core.behindLine(`${ID('a')}0`, ID('c'), reach), `WARN: the last install's commit, a commit id the install does not read, ${tail}`, 'a 41-character value is no id');
});

// ------------------------------------------------------------ the gate's fingerprints (G11)

test('the gate block: changed, added and removed lines, compared without regard to case', () => {
  const now = new Map([['gates/a.mjs', H('a')], ['gates/b.mjs', H('b')], ['gates/new.mjs', H('c')]]);
  assert.deepEqual(core.gateBlock(now, []), ['Gate: no gate recorded at the last install']);
  assert.deepEqual(core.gateBlock(now, [['gates/a.mjs', H('A')], ['gates/b.mjs', H('d')], ['gates/old\u0007.mjs', H('e')]]), ['Gate: CHANGED since the last install', '  changed gates/b.mjs', '  added gates/new.mjs', '  removed gates/old?.mjs']);
  assert.deepEqual(core.gateBlock(now, [...now]), ['Gate: unchanged since the last install']);
});

// ------------------------------------------------------------ a check's verdict (R4, S-1, control 4)

{
  const base = () => ({ in: json({ lines: ['PASS x', 'RESULT: pass'], failed: false }) });
  const run: Run = t => decided(() => core.checkVerdict(JSON.parse(t.in), 'the check'));
  const rows: Row[] = [
    { id: 'failed-with-pass-line', plant: rep('"failed":false', '"failed":true'), fails: ['verdict-failed'], why: 'a non-zero exit refuses even with a RESULT: pass line' },
    { id: 'failed-on-the-configuration', plant: t => ({ in: t.in.replace('"PASS x"', '"FAIL config-value: .pact/config.json: x"').replace('"failed":false', '"failed":true') }), fails: ['verdict-config'], why: 'the mistake is in the person\'s own file, so its next step is to fix that file' },
    { id: 'failed-on-a-project-file', plant: t => ({ in: t.in.replace('"PASS x"', '"FAIL project-json: .claude/pact-config.json: x"').replace('"failed":false', '"failed":true') }), fails: ['verdict-config'], why: 'a project\'s own configuration is the person\'s file too' },
    { id: 'failed-on-the-default-configuration', plant: t => ({ in: t.in.replace('"PASS x"', '"FAIL config-value: builder/default-config/config.json: x"').replace('"failed":false', '"failed":true') }), fails: ['verdict-failed'], why: 'the pact\'s own default is no file of the person\'s, whatever the id' },
    { id: 'no-result-line', plant: rep('"RESULT: pass"', '"done"'), fails: ['verdict-last-line'], why: 'no RESULT line' },
    { id: 'result-not-last', plant: rep('"RESULT: pass"]', '"RESULT: pass","x"]'), fails: ['verdict-last-line'], why: 'anything after the pass' },
    { id: 'pass-line-split', plant: rep('"RESULT: pass"', '"RESULT: pass\\nRESULT: fail"'), fails: ['verdict-last-line'], why: 'a line holding a newline is read as two, as the wrapper prints it' },
  ];
  test('check verdict: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`check verdict: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('check verdict: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// ------------------------------------------------------------ the renderer's lines (R5 to R8)

const U = H('7');
const digestOf = text => sha256(Buffer.from(text, 'ascii')).slice(0, 12);
const D = digestOf(`user ${U}\nblock a.md ${H('e')}\n`);
const renderBase = () => ({ in: [`RENDERED ${H('a')}`, `DIFF ${H('d')}`, `CONFIG user ${U}`, `EDIT moves replace ${H('e')} a.md`, `DIGEST ${D}`, 'VALUE usage-pause 90', `AGENT data-lens sonnet high ${H('f')} security-set override local`, 'COMMANDS finis', 'COMMANDS_OFF none', 'TOOLS poster', 'RESULT: pass'].join('\n') });
const renderRun = (project = false) => t => decided(() => core.parseRenderLines(t.in.split('\n'), { project, hash: sha256 }));
const noConfig = t => ({ in: t.in.replace(`CONFIG user ${U}`, 'CONFIG none').replace('COMMANDS finis', 'COMMANDS none').replace('TOOLS poster', 'TOOLS none') });
const noneBase = () => ({ in: [`RENDERED ${H('a')}`, `DIFF ${H('d')}`, 'CONFIG none', 'COMMANDS none', 'COMMANDS_OFF none', 'TOOLS none', 'RESULT: pass'].join('\n') });
// #261 C4
{
  const base = renderBase;
  const run: Run = renderRun();
  const rows: Row[] = [
    { id: 'two-output-hashes', plant: rep('DIFF', `RENDERED ${H('b')}\nDIFF`), fails: ['render-two-hashes'], why: 'two output hashes' },
    // #302 C3: a retired name in a block is a warning line the install reads, once per part and only for a retired agent.
    { id: 'retired-name-twice', plant: rep('RESULT', 'RETIRED-NAME block moves good-enough-lens\nRETIRED-NAME block moves good-enough-lens\nRESULT'), fails: ['render-retired-twice'], why: 'one retired name reported twice for one part' },
    { id: 'retired-name-not-retired', plant: rep('RESULT', 'RETIRED-NAME block moves scout\nRESULT'), fails: ['render-unknown-line'], why: 'a live agent is no retired name' },
    { id: 'retired-name-no-block', plant: rep('RESULT', 'RETIRED-NAME block tiers good-enough-lens\nRESULT'), fails: ['render-retired-no-block'], why: 'a part with no edit block cannot name a retired agent' },
    { id: 'hash-line-with-more', plant: rep(`RENDERED ${H('a')}`, `RENDERED ${H('a')} x`), fails: ['render-unknown-line'], why: 'anything after the hash' },
    { id: 'two-diff-hashes', plant: rep('CONFIG', `DIFF ${H('c')}\nCONFIG`), fails: ['render-two-diffs'], why: 'two diff hashes' },
    { id: 'no-diff-hash', plant: rep(`DIFF ${H('d')}\n`, ''), fails: ['render-counts'], why: 'no diff hash' },
    { id: 'no-output-hash', plant: rep(`RENDERED ${H('a')}\n`, ''), fails: ['render-counts'], why: 'no output hash' },
    { id: 'no-config-line', plant: rep(`CONFIG user ${U}\n`, ''), fails: ['render-counts'], why: 'no configuration line' },
    { id: 'two-config-lines', plant: rep('DIGEST', 'CONFIG none\nDIGEST'), fails: ['render-counts'], why: 'a user and a none configuration line' },
    { id: 'unknown-line', plant: rep('VALUE', 'INSTALL x y z\nVALUE'), fails: ['render-unknown-line'], why: 'a line that could feed another parse' },
    { id: 'edit-twice', plant: rep('DIGEST', 'EDIT moves remove\nDIGEST'), fails: ['render-edit-twice'], why: 'one open part edited twice' },
    { id: 'block-dot-dot', plant: rep(' a.md', ' ../a.md'), fails: ['render-block-path'], why: 'a block path with a .. segment' },
    { id: 'block-trailing-dot', plant: rep(' a.md', ' a.md.'), fails: ['render-block-path'], why: 'a block path ending in a dot' },
    { id: 'block-two-hashes', plant: rep('DIGEST', `EDIT tiers replace ${H('9')} a.md\nDIGEST`), fails: ['render-block-changed'], why: 'a block that changed while it was read' },
    { id: 'part-not-open', plant: rep('EDIT moves', 'EDIT move-5'), fails: ['render-unknown-line'], why: 'an edit to a part that is not open' },
    { id: 'gated-clause', plant: rep('EDIT moves', 'EDIT stop-and-escalate'), fails: ['render-unknown-line'], why: 'an edit to a pinned block' },
    { id: 'remove-names-file', plant: rep(`replace ${H('e')} a.md`, 'remove a.md'), fails: ['render-unknown-line'], why: 'a remove that names a file' },
    { id: 'block-left-out-of-digest', plant: rep(`DIGEST ${D}`, `DIGEST ${digestOf(`user ${U}\n`)}`), fails: ['render-digest'], why: 'a digest that leaves a block out' },
    { id: 'digest-not-the-hashes', plant: rep(`DIGEST ${D}`, 'DIGEST 0123456789ab'), fails: ['render-digest'], why: "a digest that is not the reported hashes'" },
    { id: 'no-digest', plant: rep(`DIGEST ${D}\n`, ''), fails: ['render-digest'], why: 'no digest with a configuration' },
    { id: 'two-digests', plant: rep('VALUE', `DIGEST ${D}\nVALUE`), fails: ['render-two-digests'], why: 'two digests' },
    { id: 'digest-wrong-length', plant: rep(`DIGEST ${D}`, `DIGEST ${D}0`), fails: ['render-unknown-line'], why: 'a digest of the wrong length' },
    { id: 'value-twice', plant: rep('VALUE usage-pause 90', 'VALUE usage-pause 90\nVALUE usage-pause 80'), fails: ['render-value-twice'], why: 'one setting twice' },
    { id: 'value-unknown-setting', plant: rep('VALUE usage-pause', 'VALUE other-thing'), fails: ['render-unknown-line'], why: 'a value for no known setting' },
    // #501: the home parser takes the word off for the weekly limit only; every other spelling stays refused.
    { id: 'value-session-off', plant: rep('VALUE usage-pause 90', 'VALUE usage-pause-session off'), fails: ['render-unknown-line'], why: 'off for the session limit' },
    { id: 'value-compact-off', plant: rep('RESULT', 'VALUE auto-compact-window off\nRESULT'), fails: ['render-unknown-line'], why: 'off for the auto-compact window' },
    // #564 C6, S7.2d: the retired setting is no VALUE; its RETIRED-SETTING line takes the retired name with true or false, once.
    { id: 'value-checkpoint-on', plant: rep('RESULT', 'VALUE checkpoint-stops on\nRESULT'), fails: ['render-unknown-line'], why: 'the retired setting as a value (on)' },
    { id: 'value-checkpoint-off', plant: rep('RESULT', 'VALUE checkpoint-stops off\nRESULT'), fails: ['render-unknown-line'], why: 'the retired setting as a value (off)' },
    { id: 'retired-setting-other-name', plant: rep('RESULT', 'RETIRED-SETTING other-thing true\nRESULT'), fails: ['render-unknown-line'], why: 'a retired-setting line for another name' },
    { id: 'retired-setting-word-value', plant: rep('RESULT', 'RETIRED-SETTING checkpoint-stops on\nRESULT'), fails: ['render-unknown-line'], why: 'the retired setting with a word the render never prints' },
    { id: 'retired-setting-capitals', plant: rep('RESULT', 'RETIRED-SETTING checkpoint-stops TRUE\nRESULT'), fails: ['render-unknown-line'], why: 'true in capitals' },
    { id: 'retired-setting-two-words', plant: rep('RESULT', 'RETIRED-SETTING checkpoint-stops true false\nRESULT'), fails: ['render-unknown-line'], why: 'two words after the setting' },
    { id: 'retired-setting-twice', plant: rep('RESULT', 'RETIRED-SETTING checkpoint-stops true\nRETIRED-SETTING checkpoint-stops false\nRESULT'), fails: ['render-retired-setting-twice'], why: 'the retired setting twice' },
    { id: 'value-off-capitals', plant: rep('usage-pause 90', 'usage-pause OFF'), fails: ['render-unknown-line'], why: 'off in capitals' },
    { id: 'value-off-twice-on-line', plant: rep('usage-pause 90', 'usage-pause off off'), fails: ['render-unknown-line'], why: 'two words after the setting' },
    { id: 'value-raw-false', plant: rep('usage-pause 90', 'usage-pause false'), fails: ['render-unknown-line'], why: 'the raw false the renderer must not print' },
    { id: 'value-out-of-range', plant: rep('usage-pause 90', 'usage-pause 101'), fails: ['render-unknown-line'], why: 'a value out of range' },
    { id: 'agent-twice', plant: rep('RESULT', `AGENT data-lens opus high ${H('f')} security-set override local\nRESULT`), fails: ['render-agent-twice'], why: 'one agent setting twice' },
    { id: 'agent-not-configurable', plant: rep('AGENT data-lens', 'AGENT my-reviewer'), fails: ['render-unknown-line'], why: 'an agent the configuration cannot set' },
    // #262 C14: the install's AGENT parser takes the renderer's model shape and five efforts, and nothing else.
    { id: 'agent-model-too-long', plant: rep('AGENT data-lens sonnet', `AGENT data-lens ${'a'.repeat(129)}`), fails: ['render-unknown-line'], why: 'a model over 128 characters' },
    { id: 'agent-effort-unknown', plant: rep('sonnet high', 'sonnet ultra'), fails: ['render-unknown-line'], why: 'an effort outside the five' },
    { id: 'agent-in-capitals', plant: rep('AGENT data-lens', 'AGENT Data-lens'), fails: ['render-unknown-line'], why: 'names are matched case-sensitively' },
    { id: 'digest-with-no-config', plant: t => noConfig(t), fails: ['render-none-extras'], why: 'a digest, value, edit or agent with no configuration' },
    { id: 'no-commands-line', plant: rep('COMMANDS finis\n', ''), fails: ['render-commands-missing'], why: 'the renderer must say which commands are on (#203)' },
    { id: 'two-commands-lines', plant: rep('COMMANDS finis', 'COMMANDS finis\nCOMMANDS none'), fails: ['render-commands-twice'], why: 'exactly one commands line' },
    { id: 'commands-unknown-name', plant: rep('COMMANDS finis', 'COMMANDS ship-it'), fails: ['render-unknown-line'], why: 'a name that is not a pact command' },
    { id: 'commands-repeat', plant: rep('COMMANDS finis', 'COMMANDS finis,finis'), fails: ['render-unknown-line'], why: 'one name twice' },
    { id: 'commands-out-of-order', plant: rep('COMMANDS finis', 'COMMANDS make-it-so,finis'), fails: ['render-unknown-line'], why: 'names in PACT_COMMANDS order only' },
    { id: 'commands-none-and-name', plant: rep('COMMANDS finis', 'COMMANDS none,finis'), fails: ['render-unknown-line'], why: 'none stands alone' },
    { id: 'commands-spaced', plant: rep('COMMANDS finis', 'COMMANDS finis, make-it-so'), fails: ['render-unknown-line'], why: 'commas alone between names' },
    // #PACT-141 C3: COMMANDS_OFF straight after COMMANDS, before TOOLS.
    { id: 'no-commands-off-line', plant: rep('COMMANDS_OFF none\n', ''), fails: ['render-commands-off-missing'], why: 'the renderer must report commandsOff' },
    { id: 'two-commands-off-lines', plant: rep('COMMANDS_OFF none', 'COMMANDS_OFF none\nCOMMANDS_OFF empty'), fails: ['render-commands-off-twice'], why: 'exactly one commandsOff line' },
    { id: 'commands-off-scriptorium', plant: rep('COMMANDS_OFF none', 'COMMANDS_OFF scriptorium'), fails: ['render-unknown-line'], why: 'scriptorium cannot be turned off' },
    { id: 'commands-off-make-it-so', plant: rep('COMMANDS_OFF none', 'COMMANDS_OFF make-it-so'), fails: ['render-unknown-line'], why: 'make-it-so cannot be in commandsOff' },
    { id: 'commands-off-unknown', plant: rep('COMMANDS_OFF none', 'COMMANDS_OFF ship-it'), fails: ['render-unknown-line'], why: 'unknown name in commandsOff' },
    { id: 'commands-off-overlap', plant: rep('COMMANDS_OFF none', 'COMMANDS_OFF finis'), fails: ['render-unknown-line'], why: 'overlap between COMMANDS and COMMANDS_OFF' },
    // #280 C3: the TOOLS line, as the COMMANDS line, and always straight after COMMANDS_OFF.
    { id: 'no-tools-line', plant: rep('TOOLS poster\n', ''), fails: ['render-tools-missing'], why: 'the renderer must say which tools are on' },
    { id: 'two-tools-lines', plant: rep('TOOLS poster', 'TOOLS poster\nTOOLS none'), fails: ['render-tools-twice'], why: 'exactly one tools line' },
    { id: 'tools-unknown-name', plant: rep('TOOLS poster', 'TOOLS sender'), fails: ['render-unknown-line'], why: 'a name that is not a pact tool' },
    { id: 'tools-repeat', plant: rep('TOOLS poster', 'TOOLS poster,poster'), fails: ['render-unknown-line'], why: 'one name twice' },
    { id: 'tools-none-and-name', plant: rep('TOOLS poster', 'TOOLS none,poster'), fails: ['render-unknown-line'], why: 'none stands alone' },
    { id: 'two-decision-models', plant: rep('TOOLS poster', 'TOOLS poster\nDECISION-MODEL clef-full\nDECISION-MODEL clef-full'), fails: ['render-unknown-line'], why: 'one model line at most' },
    // PACT-392
    { id: 'hint-gone-twice', plant: rep('TOOLS poster', 'TOOLS poster\nHINT-GONE jev\nHINT-GONE jev'), fails: ['render-unknown-line'], why: 'each name of the removed hint once' },
    { id: 'hint-gone-unknown', plant: rep('TOOLS poster', 'TOOLS poster\nHINT-GONE sender'), fails: ['render-unknown-line'], why: 'only the removed hint\'s two names' },
    { id: 'line-between-commands-and-tools', plant: t => ({ in: t.in.replace(`AGENT data-lens sonnet high ${H('f')} security-set override local\n`, '').replace('COMMANDS_OFF none\n', `COMMANDS_OFF none\nAGENT data-lens sonnet high ${H('f')} security-set override local\n`) }), fails: ['render-unknown-line'], says: /COMMANDS_OFF and TOOLS lines do not follow its COMMANDS line in order/, why: 'straight after, not merely later' },
    { id: 'tools-line-out-of-order', plant: t => ({ in: t.in.replace('COMMANDS finis\nCOMMANDS_OFF none\nTOOLS poster', 'TOOLS poster\nCOMMANDS finis\nCOMMANDS_OFF none') }), fails: ['render-unknown-line'], why: 'the TOOLS line comes straight after COMMANDS_OFF' },
    // #183 T4a C5: SKILL lines, one per skill path, only after the TOOLS line, each name once, 100 at most.
    { id: 'skill-before-tools', plant: rep('COMMANDS finis', 'SKILL a/b cccccccccccccccccccccccccccccccccccccccc skills/x\nCOMMANDS finis'), fails: ['render-unknown-line'], why: 'a skill line before the TOOLS line' },
    { id: 'skill-dot-dot', plant: rep('RESULT', 'SKILL a/b cccccccccccccccccccccccccccccccccccccccc skills/../x\nRESULT'), fails: ['render-unknown-line'], why: 'a .. segment in a skill path' },
    { id: 'skill-dot-segment', plant: rep('RESULT', 'SKILL a/b cccccccccccccccccccccccccccccccccccccccc skills/./x\nRESULT'), fails: ['render-unknown-line'], why: 'a . segment in a skill path' },
    { id: 'skill-inner-dash', plant: rep('RESULT', 'SKILL a/b cccccccccccccccccccccccccccccccccccccccc -skills/x\nRESULT'), fails: ['render-unknown-line'], why: 'a segment a git command could read as an option' },
    { id: 'skill-repo-dots', plant: rep('RESULT', 'SKILL a/.. cccccccccccccccccccccccccccccccccccccccc skills/x\nRESULT'), fails: ['render-unknown-line'], why: 'a repo name of only dots' },
    { id: 'skill-repo-dot-git', plant: rep('RESULT', 'SKILL a/b.git cccccccccccccccccccccccccccccccccccccccc skills/x\nRESULT'), fails: ['render-unknown-line'], why: 'a repo name ending in .git' },
    { id: 'skill-name-dash', plant: rep('RESULT', 'SKILL a/b cccccccccccccccccccccccccccccccccccccccc skills/-x\nRESULT'), fails: ['render-unknown-line'], why: 'a skill name that starts with a dash' },
    { id: 'skill-short-commit', plant: rep('RESULT', 'SKILL a/b ccccccccccccccccccccccccccccccccccccccc skills/x\nRESULT'), fails: ['render-unknown-line'], why: 'a commit that is not 40 hex' },
    { id: 'skill-name-twice', plant: rep('RESULT', 'SKILL a/b cccccccccccccccccccccccccccccccccccccccc skills/x\nSKILL a/c cccccccccccccccccccccccccccccccccccccccc other/X\nRESULT'), fails: ['render-skill-twice'], why: 'two paths that install under one name, in any case' },
    { id: 'skill-count', plant: t => ({ in: t.in.replace('RESULT', `${Array.from({ length: 101 }, (_, i) => `SKILL a/b cccccccccccccccccccccccccccccccccccccccc s/k${i}`).join('\n')}\nRESULT`) }), fails: ['render-skill-count'], why: 'more than 100 skill paths' },
    { id: 'default-digest-over-user', plant: rep(`CONFIG user ${U}`, `CONFIG default ${U}`), fails: ['render-digest'], why: "the default's digest is taken over \"default\", so a user digest does not stand in" },
  ];
  // #PACT-141 C3
  test('renderer lines: base passes', async t => assertPasses(await run(base(), t)));
  // #PACT-141 C3
  for (const r of rows) test(`renderer lines: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  // #PACT-141 C3
  test('renderer lines: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

{
  const base = noneBase;
  const run: Run = renderRun();
  const rows: Row[] = [
    { id: 'digest', plant: rep('RESULT', `DIGEST ${D}\nRESULT`), fails: ['render-none-extras'], why: 'a digest with no configuration' },
    { id: 'value', plant: rep('RESULT', 'VALUE usage-pause 90\nRESULT'), fails: ['render-none-extras'], why: 'a value with no configuration' },
    { id: 'edit', plant: rep('RESULT', 'EDIT moves remove\nRESULT'), fails: ['render-none-extras'], why: 'an edit with no configuration' },
    { id: 'retired-name', plant: rep('RESULT', 'RETIRED-NAME block moves good-enough-lens\nRESULT'), fails: ['render-none-extras'], why: 'a retired name in a block with no configuration (#302 C3)' },
    { id: 'retired-setting', plant: rep('RESULT', 'RETIRED-SETTING checkpoint-stops true\nRESULT'), fails: ['render-none-extras'], why: 'a retired setting with no configuration (#564 C6)' },
    { id: 'agent', plant: rep('RESULT', `AGENT data-lens opus high ${H('f')} security-set override local\nRESULT`), fails: ['render-none-extras'], why: 'an agent setting with no configuration' },
    { id: 'no-config-line', plant: rep('CONFIG none\n', ''), fails: ['render-counts'], why: 'no configuration line at all' },
    { id: 'two-none-lines', plant: rep('CONFIG none', 'CONFIG none\nCONFIG none'), fails: ['render-counts'], why: 'two configuration lines, both none' },
    { id: 'command-on', plant: rep('COMMANDS none', 'COMMANDS finis'), fails: ['render-none-extras'], says: /a pact command with no configuration/, why: 'a named list with CONFIG none (#203)' },
    { id: 'commands-empty-none', plant: rep('COMMANDS none', 'COMMANDS empty'), fails: ['render-none-extras'], says: /a pact command with no configuration/, why: 'COMMANDS empty with CONFIG none' },
    { id: 'commands-off-none-extras', plant: rep('COMMANDS_OFF none', 'COMMANDS_OFF empty'), fails: ['render-none-extras'], says: /a pact command with no configuration/, why: 'COMMANDS_OFF empty with CONFIG none' },
    { id: 'no-commands-line', plant: rep('COMMANDS none\n', ''), fails: ['render-commands-missing'], why: 'COMMANDS none is still printed' },
    // #280 C3
    { id: 'tool-on', plant: rep('TOOLS none', 'TOOLS poster'), fails: ['render-none-extras'], says: /a pact tool with no configuration/, why: 'a named tool with CONFIG none' },
    { id: 'no-tools-line', plant: rep('TOOLS none\n', ''), fails: ['render-tools-missing'], why: 'TOOLS none is still printed' },
    { id: 'decision-model', plant: rep('TOOLS none', 'TOOLS none\nDECISION-MODEL clef-full'), fails: ['render-none-extras'], says: /a decision model with no configuration/, why: 'a named model with CONFIG none' },
    // PACT-392
    { id: 'hint-gone', plant: rep('TOOLS none', 'TOOLS none\nHINT-GONE coverage'), fails: ['render-none-extras'], says: /the removed coverage hint with no configuration/, why: 'a name of the removed hint with CONFIG none' },
    // #183 T4a C5
    { id: 'skill', plant: rep('RESULT', 'SKILL a/b cccccccccccccccccccccccccccccccccccccccc skills/x\nRESULT'), fails: ['render-none-extras'], says: /a skill source with no configuration/, why: 'a skill path with CONFIG none' },
    // #PACT-142 C3
    { id: 'workflow-none', plant: rep('RESULT', `WORKFLOW software-delivery workflow-software-delivery.md ${H('e')} ${H('f')}\nRESULT`), fails: ['render-none-extras'], says: /workflow/, why: 'a workflow line with CONFIG none' },
  ];
  // #PACT-141 C3
  test('renderer lines with no configuration: base passes', async t => assertPasses(await run(base(), t)));
  // #PACT-141 C3
  for (const r of rows) test(`renderer lines with no configuration: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  // #PACT-141 C3
  test('renderer lines with no configuration: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

{
  const base = noneBase;
  const run: Run = renderRun(true);
  const rows: Row[] = [{ id: 'stage-render-read-config', plant: () => renderBase(), fails: ['render-project-config'], why: "the stage's render must read no configuration" }];
  test('renderer lines on a project install: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`renderer lines on a project install: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('renderer lines on a project install: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// #183 T4a C6: the pact's default parses with its skill paths, and the skills block says the install fetches none of them.
test('the renderer lines: the pact\'s default parses with its skill paths, and the skills block counts them by repo and fetches none', () => {
  const text = renderBase().in.replace(`CONFIG user ${U}`, `CONFIG default ${U}`).replace(`DIGEST ${D}`, `DIGEST ${digestOf(`default ${U}\nblock a.md ${H('e')}\n`)}`).replace('RESULT', 'SKILL a/b cccccccccccccccccccccccccccccccccccccccc skills/x\nSKILL a/b cccccccccccccccccccccccccccccccccccccccc skills/y\nSKILL c/d dddddddddddddddddddddddddddddddddddddddd z\nRESULT');
  const p = core.parseRenderLines(text.split('\n'), { project: false, hash: sha256 });
  assert.equal(p.config.kind, 'default');
  assert.deepEqual(p.skills.map(k => [k.repo, k.path, k.name]), [['a/b', 'skills/x', 'x'], ['a/b', 'skills/y', 'y'], ['c/d', 'z', 'z']]);
  assert.deepEqual(core.skillsBlock(p), [
    'skills: 3 paths from 2 repos, which nothing fetches',
    '  a/b at cccccccccccc: 2 paths',
    '  c/d at dddddddddddd: 1 path',
    '  This install fetches and installs none of them; a session here uses one only if you installed it yourself, or if a repo you work in carries a skill of that name, which it then uses.',
  ]);
  assert.deepEqual(core.skillsBlock(core.parseRenderLines(renderBase().in.split('\n'), { project: false, hash: sha256 })), []);
});

// The bound hash of two or more harnesses is no one file's, and its line says so.
test('the configuration block: the hash line names every harness it covers, one or more', () => {
  const parse = text => core.parseRenderLines(text.split('\n'), { project: false, hash: sha256 });
  const asDefault = text => text.replace(`CONFIG user ${U}`, `CONFIG default ${U}`).replace(`DIGEST ${D}`, `DIGEST ${digestOf(`default ${U}\nblock a.md ${H('e')}\n`)}`);
  const hashLines = b => b.filter(l => l.includes(H('9')));
  for (const text of [renderBase().in, asDefault(renderBase().in)]) {
    assert.deepEqual(hashLines(core.configBlock(parse(text), H('9'), null, ['claude'])), [`  rendered rules of claude and the work file, one hash over them all: sha256 ${H('9')}`]);
    assert.deepEqual(hashLines(core.configBlock(parse(text), H('9'), null, ['antigravity', 'claude'])), [`  rendered rules of antigravity, claude and the work file, one hash over them all: sha256 ${H('9')}`]);
  }
});

// #262 C4 (#142): the session limit's value line reaches both parses, home and project.
test('the renderer lines: a usage-pause-session value parses beside the weekly one, in a home and a project render', () => {
  const home = core.parseRenderLines(renderBase().in.replace('VALUE usage-pause 90', 'VALUE usage-pause 90\nVALUE usage-pause-session 80').split('\n'), { project: false, hash: sha256 });
  assert.deepEqual([...home.values], [['usage-pause', '90'], ['usage-pause-session', '80']]);
  const proj = core.parseProjectRenderLines(projRenderBase().in.replace('VALUE usage-pause 60', 'VALUE usage-pause-session 70').split('\n'), sha256);
  assert.deepEqual([...proj.values], [['usage-pause-session', '70']]);
});

// #501 C5
test('the renderer lines: a home render takes usage-pause off, and the dry run says so once', () => {
  const home = core.parseRenderLines(renderBase().in.replace('VALUE usage-pause 90', 'VALUE usage-pause off').split('\n'), { project: false, hash: sha256 });
  assert.deepEqual([...home.values], [['usage-pause', 'off']]);
  const block = core.configBlock(home, H('9'), null);
  assert.equal(block.filter(l => /usage-pause/.test(l)).length, 1);
  assert.ok(block.includes('  WARN: the user configuration turns usage-pause off.'));
});

// #564 C6: the home and project parsers read RETIRED-SETTING for the retired name, true or false, and no VALUE line for it.
test('the renderer lines: RETIRED-SETTING checkpoint-stops true and false parse on a home and a project render, and change no value', () => {
  const home = text => core.parseRenderLines(text.split('\n'), { project: false, hash: sha256 });
  for (const word of ['true', 'false']) {
    const h = home(renderBase().in.replace('RESULT', `RETIRED-SETTING checkpoint-stops ${word}\nRESULT`));
    assert.equal(h.retiredSettings.get('checkpoint-stops'), word);
    assert.equal(h.values.has('checkpoint-stops'), false);
    const proj = core.parseProjectRenderLines(projRenderBase().in.replace('RESULT', `RETIRED-SETTING checkpoint-stops ${word}\nRESULT`).split('\n'), sha256);
    assert.equal(proj.retiredSettings.get('checkpoint-stops'), word);
    assert.equal(proj.values.get('usage-pause'), '60');
  }
  assert.equal(home(renderBase().in).retiredSettings.size, 0);
  assert.deepEqual([...RETIRED_SETTINGS], ['checkpoint-stops', 'setup-offer']);
});

// #564 C4, S3.3: a project render holding only the retired setting still counts as content.
test('the project render lines: a project whose only content is the retired setting passes, and one with nothing is refused', () => {
  const onlyRetired = projRenderBase().in.replace('VALUE usage-pause 60', 'RETIRED-SETTING checkpoint-stops false');
  const p = core.parseProjectRenderLines(onlyRetired.split('\n'), sha256);
  assert.equal(p.values.size, 0);
  assert.equal(p.retiredSettings.get('checkpoint-stops'), 'false');
  assert.throws(() => core.parseProjectRenderLines(projRenderBase().in.replace('VALUE usage-pause 60\n', '').split('\n'), sha256), (e: any) => e.rule === 'project-render-counts');
});

// #564 C3, S4.3: the WARN for a user, a default and a project configuration, each value, in the spec's words.
test('the dry run: a retired checkpoint-stops draws the WARN in the spec\'s words, for a user, the default and a project, true and false', () => {
  const parse = text => core.parseRenderLines(text.split('\n'), { project: false, hash: sha256 });
  const warns = b => b.filter(l => l.includes('checkpoint-stops'));
  const asDefault = text => text.replace(`CONFIG user ${U}`, `CONFIG default ${U}`).replace(`DIGEST ${D}`, `DIGEST ${digestOf(`default ${U}\nblock a.md ${H('e')}\n`)}`);
  const withRetired = (text, word) => text.replace('RESULT', `RETIRED-SETTING checkpoint-stops ${word}\nRESULT`);
  assert.deepEqual(warns(core.configBlock(parse(withRetired(renderBase().in, 'true')), H('a'), null)), ['  WARN: the user configuration sets checkpoint-stops, which the pact retired: the setting has no effect, and the rules file says what a session waits for. Take the key out.']);
  assert.deepEqual(warns(core.configBlock(parse(withRetired(renderBase().in, 'false')), H('a'), null)), ['  WARN: the user configuration sets checkpoint-stops, which the pact retired; false changes nothing. Take the key out.']);
  assert.deepEqual(warns(core.configBlock(parse(asDefault(withRetired(renderBase().in, 'true'))), H('a'), null)), ["  WARN: the pact's default configuration sets checkpoint-stops, which the pact retired: the setting has no effect, and the rules file says what a session waits for. Take the key out."]);
  // PACT-375: a retired setup-offer says what it did, not what checkpoints do.
  assert.ok(core.configBlock(parse(withRetired(renderBase().in, 'true').replace('checkpoint-stops', 'setup-offer')), H('a'), null).includes('  WARN: the user configuration sets setup-offer, which the pact retired: sessions no longer offer project setup. Take the key out.'));
  const proj = word => core.parseProjectRenderLines(withRetired(projRenderBase().in, word).split('\n'), sha256);
  assert.deepEqual(warns(core.projectBlock({ kind: 'new' }, proj('true'))), ['  WARN: the project configuration sets checkpoint-stops, which the pact retired: the setting has no effect, and the rules file says what a session waits for. Take the key out.']);
  assert.deepEqual(warns(core.projectBlock({ kind: 'new' }, proj('false'))), ['  WARN: the project configuration sets checkpoint-stops, which the pact retired; false changes nothing. Take the key out.']);
  // Only the key in the file: the WARN adds the remove-the-file sentence.
  const only = core.parseProjectRenderLines(projRenderBase().in.replace('VALUE usage-pause 60', 'RETIRED-SETTING checkpoint-stops true').split('\n'), sha256);
  assert.deepEqual(warns(core.projectBlock({ kind: 'new' }, only)), ["  WARN: the project configuration sets checkpoint-stops, which the pact retired: the setting has no effect, and the rules file says what a session waits for. Take the key out. It is the file's only setting, so remove the file."]);
  // A file that holds the key and a qualities or a cost-limits list, but no value line, is not "only the key": the sentence stays off.
  for (const other of ['QUALITIES 3', 'COST-LIMITS 2']) {
    const beside = core.parseProjectRenderLines(projRenderBase().in.replace('VALUE usage-pause 60', `RETIRED-SETTING checkpoint-stops true\n${other}`).split('\n'), sha256);
    assert.deepEqual(warns(core.projectBlock({ kind: 'new' }, beside)), ['  WARN: the project configuration sets checkpoint-stops, which the pact retired: the setting has no effect, and the rules file says what a session waits for. Take the key out.'], other);
  }
});


// PACT-169: a configuration with a base, the pact's default. Its lines name each section the default gave, the digest takes the
// default's lines after the person's, and a section from the default needs a base in a person's file.
const DB = H('5');
const DD = digestOf(`user ${U}\nblock a.md ${H('e')}\ndefault ${DB}\nblock tiers.md ${H('b')}\nworkflow software-delivery workflow-software-delivery.md ${H('c')}\n`);
const baseRender = () => ({ in: [`RENDERED ${H('a')}`, `DIFF ${H('d')}`, `CONFIG user ${U}`, `EDIT moves replace ${H('e')} a.md`, `EDIT tiers replace ${H('b')} tiers.md default`, `DIGEST ${DD}`, 'SAME-AS-DEFAULT moves', 'SENSITIVE set default', `BASE default ${DB}`, 'COMMANDS none', 'COMMANDS_OFF none', 'TOOLS none', `WORKFLOW software-delivery workflow-software-delivery.md ${H('c')} ${H('c')} default`, 'RESULT: pass'].join('\n') });
{
  const base = baseRender;
  const run: Run = renderRun();
  const rows: Row[] = [
    { id: 'default-edit-no-base', plant: rep(`BASE default ${DB}\n`, ''), fails: ['render-base'], why: "a section from the default with no base" },
    { id: 'base-twice', plant: rep('COMMANDS none', `BASE default ${DB}\nCOMMANDS none`), fails: ['render-base'], why: 'one base' },
    { id: 'base-on-the-default', plant: rep(`CONFIG user ${U}`, `CONFIG default ${U}`), fails: ['render-base'], why: "the pact's default takes no base of its own" },
    { id: 'base-left-out-of-digest', plant: rep(`DIGEST ${DD}`, `DIGEST ${digestOf(`user ${U}\nblock a.md ${H('e')}\n`)}`), fails: ['render-digest'], why: "a digest that leaves the default's lines out" },
    { id: 'same-as-default-for-the-default', plant: rep('SAME-AS-DEFAULT moves', 'SAME-AS-DEFAULT tiers'), fails: ['render-same-as-default'], why: "only a person's own replace block can match the default" },
    { id: 'same-as-default-twice', plant: rep('SAME-AS-DEFAULT moves', 'SAME-AS-DEFAULT moves\nSAME-AS-DEFAULT moves'), fails: ['render-same-as-default'], why: 'one part named once' },
    { id: 'base-with-no-config', plant: t => ({ in: noneBase().in.replace('RESULT', `BASE default ${DB}\nRESULT`) }), fails: ['render-none-extras'], why: 'a base beside no configuration' },
  ];
  test('renderer lines with a base: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`renderer lines with a base: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('renderer lines with a base: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// PACT-169 C1, C5, C6: with a base the default's files are part of the configuration the install records and compares, the dry run
// names the base and each section's source, the security-defaults line names its parts by source, and a copied block gets a note.
test('with a base, the record and the change check take the default, and the dry run names the base, each source and a copied block', () => {
  const parse = text => core.parseRenderLines(text.split('\n'), { project: false, hash: sha256 });
  const p = parse(baseRender().in);
  assert.equal(p.base, DB);
  assert.deepEqual([...p.blockHashes], [['a.md', H('e')]]);
  assert.deepEqual([...p.defaultBlockHashes], [['tiers.md', H('b')], ['workflow-software-delivery.md', H('c')]]);
  assert.deepEqual([...core.configNow(p)], [['user', U], ['block a.md', H('e')], ['default', DB], ['default-block tiers.md', H('b')], ['default-block workflow-software-delivery.md', H('c')]]);
  const record = core.parseRecord(core.recordText({ commit: 'x', digest: DD, harnesses: [], userHash: U, blockHashes: p.blockHashes, baseHash: p.base, defaultBlockHashes: p.defaultBlockHashes, files: new Map(), entries: [], gateNow: new Map() }));
  assert.equal(core.configStale(core.configNow(p), record.config), false, 'the same files are unchanged');
  // A change to the default's block alone is a change.
  const moved = parse(baseRender().in.replace(`${H('b')} tiers.md default`, `${H('9')} tiers.md default`).replace(`DIGEST ${DD}`, `DIGEST ${digestOf(`user ${U}\nblock a.md ${H('e')}\ndefault ${DB}\nblock tiers.md ${H('9')}\nworkflow software-delivery workflow-software-delivery.md ${H('c')}\n`)}`));
  assert.equal(core.configStale(core.configNow(moved), record.config), true);
  assert.match(core.securityDefaultsLine(moved, record), / The configuration CHANGED since the last install\.$/);
  assert.equal(
    core.securityDefaultsLine(p, null),
    `WARN: SECURITY DEFAULTS: the user configuration, with the pact's default (${core.DEFAULT_CONFIG_NAME}) as its base, edits tiers (default), sensitive (default), workflow (default), which changes the pact's security defaults; read workflow in the rendered rules file, and tiers in the work file, and the workflow files' changes in config.diff, before you install. No install is recorded to compare with.`,
  );
  const block = core.configBlock(p, H('9'), record);
  assert.ok(block.includes(`  base: the pact's default, ${core.DEFAULT_CONFIG_NAME}: sha256 ${DB}, unchanged since the last install`), block.join('\n'));
  assert.ok(block.includes(`  default block file ${core.DEFAULT_CONFIG_DIR}/blocks/tiers.md: sha256 ${H('b')}, unchanged since the last install`), block.join('\n'));
  assert.ok(block.includes("  WARN: the pact's default configuration, your base, edits tiers (replace), in the work file."), block.join('\n'));
  assert.ok(block.includes('  WARN: the user configuration edits moves (replace), in the rules file.'), block.join('\n'));
  assert.ok(block.includes("  WARN: the pact's default configuration, your base, sets the sensitive list and route."), block.join('\n'));
  assert.ok(block.includes("  WARN: the pact's default configuration, your base, sets workflow playbook software-delivery."), block.join('\n'));
  assert.ok(block.includes("  NOTE: moves: your block is a copy of the pact's default, so the default's later changes don't reach it; send from your Scriptorium page to follow the default instead."), block.join('\n'));
  // Without a base, no base line and no default keys; the note still shows for a copied block.
  const plain = parse(renderBase().in.replace('RESULT', 'SAME-AS-DEFAULT moves\nRESULT'));
  assert.equal(plain.base, null);
  assert.deepEqual([...core.configNow(plain)], [['user', U], ['block a.md', H('e')]]);
  const plainBlock = core.configBlock(plain, H('9'), null);
  assert.ok(!plainBlock.some(l => l.startsWith('  base: ')), plainBlock.join('\n'));
  assert.ok(plainBlock.some(l => l.startsWith("  NOTE: moves: your block is a copy of the pact's default")), plainBlock.join('\n'));
});

// #PACT-141 C3
test('the renderer lines: the parse gives the hashes, the configuration, the edits, the values and the agent settings', () => {
  const p = core.parseRenderLines(renderBase().in.split('\n'), { project: false, hash: sha256 });
  assert.equal(p.renderHash, H('a'));
  assert.equal(p.digest, D);
  assert.deepEqual([...p.blockHashes], [['a.md', H('e')]]);
  assert.deepEqual(p.agentSets.get('data-lens'), { model: 'sonnet', effort: 'high', sha256: H('f'), security: true, override: true, egress: false });
  assert.deepEqual([...core.configNow(p)], [['user', U], ['block a.md', H('e')]]);
  assert.deepEqual(p.commands, ['finis']);
  assert.deepEqual(core.parseRenderLines(noneBase().in.split('\n'), { project: false, hash: sha256 }).commands, []);
  assert.deepEqual(core.parseRenderLines(renderBase().in.replace('COMMANDS finis', 'COMMANDS scriptorium,finis,make-it-so').split('\n'), { project: false, hash: sha256 }).commands, ['scriptorium', 'finis', 'make-it-so']);
});

// ------------------------------------------------------------ the project install (J1 to J4)

const projCheckBase = () => ({ in: json({ lines: ['ROOT C:\\work\\proj', 'STATE new', 'RESULT: pass'], failed: false }) });
{
  const base = projCheckBase;
  const run: Run = t => decided(() => core.parseProjectCheck(JSON.parse(t.in), 'win32'));
  const rows: Row[] = [
    { id: 'failed', plant: rep('"failed":false', '"failed":true'), fails: ['project-check'], why: 'the project module refused the folder' },
    { id: 'no-pass-line', plant: rep('"RESULT: pass"', '"RESULT: fail"'), fails: ['project-check-lines'], why: 'both parts of the verdict' },
    { id: 'extra-line', plant: rep('"STATE new",', '"STATE new","NOTE x",'), fails: ['project-check-lines'], why: 'exactly three lines' },
    { id: 'no-root-line', plant: rep('"ROOT C:\\\\work\\\\proj"', '"PATH C:\\\\work\\\\proj"'), fails: ['project-check-lines'], why: 'the folder first' },
    { id: 'root-not-full', plant: rep('ROOT C:\\\\work', 'ROOT work'), fails: ['project-check-root'], why: 'a real path is a full path' },
    { id: 'unknown-state', plant: rep('STATE new', 'STATE old'), fails: ['project-check-state'], why: 'new or update with a hash' },
    { id: 'update-short-hash', plant: rep('STATE new', `STATE update ${'a'.repeat(63)}`), fails: ['project-check-state'], why: 'a full hash' },
  ];
  test('project check: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`project check: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('project check: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

test('the project check: the root is parsed, never shown, and the state read', () => {
  assert.deepEqual(core.parseProjectCheck({ lines: ['ROOT /w/p', `STATE update ${H('a')}`, 'RESULT: pass'], failed: false }, 'linux'), { root: '/w/p', state: { kind: 'update', sha256: H('a') } });
  assert.equal(decided(() => core.checkProjectLinks(null)).code, 0);
  assert.deepEqual(decided(() => core.checkProjectLinks('.claude/rules')).fails, ['project-link']);
});

const PF = H('3');
const PD = digestOf(`user ${U}\nproject ${PF}\n`);
const projRenderBase = () => ({ in: [`RENDERED ${H('a')}`, `CONFIG user ${U}`, `PROJECT ${PF}`, `DIGEST ${PD}`, 'VALUE usage-pause 60', 'RESULT: pass'].join('\n') });
{
  const base = projRenderBase;
  const run: Run = t => decided(() => core.parseProjectRenderLines(t.in.split('\n'), sha256));
  const rows: Row[] = [
    { id: 'two-output-hashes', plant: rep('CONFIG', `RENDERED ${H('b')}\nCONFIG`), fails: ['project-render-two-hashes'], why: 'two output hashes' },
    { id: 'two-user-lines', plant: rep('PROJECT', 'CONFIG none\nPROJECT'), fails: ['project-render-two-users'], why: 'two user configuration lines' },
    { id: 'two-project-hashes', plant: rep('DIGEST', `PROJECT ${H('4')}\nDIGEST`), fails: ['project-render-two-files'], why: 'two project file hashes' },
    { id: 'two-digests', plant: rep('VALUE', `DIGEST ${PD}\nVALUE`), fails: ['project-render-two-digests'], why: 'two digests' },
    { id: 'value-twice', plant: rep('RESULT', 'VALUE usage-pause 50\nRESULT'), fails: ['project-render-value-twice'], why: 'one setting twice' },
    // #501: a project render never reports the weekly limit as off, or as a raw false.
    { id: 'value-off', plant: rep('usage-pause 60', 'usage-pause off'), fails: ['project-render-unknown-line'], why: 'off in a project render' },
    { id: 'value-raw-false', plant: rep('usage-pause 60', 'usage-pause false'), fails: ['project-render-unknown-line'], why: 'a raw false in a project render' },
    { id: 'unknown-line', plant: rep('RESULT', 'DIFF x\nRESULT'), fails: ['project-render-unknown-line'], why: 'a line the install does not read' },
    { id: 'no-value', plant: rep('VALUE usage-pause 60\n', ''), fails: ['project-render-counts'], why: 'a project configuration sets a value' },
    { id: 'no-project-hash', plant: rep(`PROJECT ${PF}\n`, ''), fails: ['project-render-counts'], why: 'the project file is named' },
    { id: 'digest-wrong', plant: rep(`DIGEST ${PD}`, `DIGEST ${digestOf(`project ${PF}\n`)}`), fails: ['project-render-digest'], why: 'the digest leaves the user file out' },
    { id: 'no-digest', plant: rep(`DIGEST ${PD}\n`, ''), fails: ['project-render-digest'], why: 'a digest is required' },
    // #262 C21: a project's own qualities list is reported once, as a row count of 1 to 9.
    { id: 'qualities-twice', plant: rep('RESULT', 'QUALITIES 3\nQUALITIES 3\nRESULT'), fails: ['project-render-two-qualities'], why: 'one qualities list' },
    // #302 C3: a retired name in a qualities list is a warning line, once, and only for a retired agent.
    { id: 'retired-name-twice', plant: rep('RESULT', 'RETIRED-NAME qualities good-enough-lens\nRETIRED-NAME qualities good-enough-lens\nRESULT'), fails: ['project-render-two-retired'], why: 'one retired name reported twice' },
    { id: 'retired-name-not-retired', plant: rep('RESULT', 'RETIRED-NAME qualities scout\nRESULT'), fails: ['project-render-unknown-line'], why: 'a live agent is no retired name' },
    { id: 'value-checkpoint', plant: rep('RESULT', 'VALUE checkpoint-stops on\nRESULT'), fails: ['project-render-unknown-line'], why: 'the retired setting as a value in a project render (#564 C6)' },
    { id: 'retired-setting-other-name', plant: rep('RESULT', 'RETIRED-SETTING other-thing true\nRESULT'), fails: ['project-render-unknown-line'], why: 'a retired-setting line for another name' },
    { id: 'retired-setting-bad-value', plant: rep('RESULT', 'RETIRED-SETTING checkpoint-stops on\nRESULT'), fails: ['project-render-unknown-line'], why: 'the retired setting with a word the render never prints' },
    { id: 'retired-setting-twice', plant: rep('RESULT', 'RETIRED-SETTING checkpoint-stops true\nRETIRED-SETTING checkpoint-stops false\nRESULT'), fails: ['project-render-retired-setting-twice'], why: 'the retired setting twice' },
    { id: 'retired-name-no-qualities', plant: rep('RESULT', 'RETIRED-NAME qualities good-enough-lens\nRESULT'), fails: ['project-render-retired-no-qualities'], why: 'no qualities list to name it in' },
    { id: 'qualities-zero', plant: rep('RESULT', 'QUALITIES 0\nRESULT'), fails: ['project-render-unknown-line'], why: 'a list holds a row' },
    { id: 'qualities-too-many', plant: rep('RESULT', 'QUALITIES 10\nRESULT'), fails: ['project-render-unknown-line'], why: 'at most nine rows, one per quality' },
    // #288 C8: a project's own Cost limits are reported once, as a row count of 1 to 9.
    { id: 'cost-limits-twice', plant: rep('RESULT', 'COST-LIMITS 2\nCOST-LIMITS 2\nRESULT'), fails: ['project-render-two-cost-limits'], why: 'one Cost limits list' },
    { id: 'cost-limits-zero', plant: rep('RESULT', 'COST-LIMITS 0\nRESULT'), fails: ['project-render-unknown-line'], why: 'a list holds a row' },
    { id: 'cost-limits-too-many', plant: rep('RESULT', 'COST-LIMITS 10\nRESULT'), fails: ['project-render-unknown-line'], why: 'at most nine rows, as the render caps them' },
    // #299 C4: the places of the cost rows no quality names: once, with a Cost limits list, ascending, within its count.
    { id: 'unnamed-twice', plant: rep('RESULT', 'COST-LIMITS 4\nCOST-LIMITS-UNNAMED 2\nCOST-LIMITS-UNNAMED 3\nRESULT'), fails: ['project-render-two-unnamed'], why: 'one unnamed-rows line' },
    { id: 'unnamed-no-cost-limits', plant: rep('RESULT', 'COST-LIMITS-UNNAMED 1\nRESULT'), fails: ['project-render-unnamed-no-cost-limits'], why: 'no Cost limits list to point into' },
    { id: 'unnamed-out-of-order', plant: rep('RESULT', 'COST-LIMITS-UNNAMED 3 2\nCOST-LIMITS 4\nRESULT'), fails: ['project-render-unnamed-order'], why: 'ascending, whatever the line order' },
    { id: 'unnamed-repeated', plant: rep('RESULT', 'COST-LIMITS 4\nCOST-LIMITS-UNNAMED 2 2\nRESULT'), fails: ['project-render-unnamed-order'], why: 'a position once' },
    { id: 'unnamed-past-count', plant: rep('RESULT', 'COST-LIMITS 2\nCOST-LIMITS-UNNAMED 1 3\nRESULT'), fails: ['project-render-unnamed-range'], why: 'no position past the last cost row' },
    { id: 'unnamed-zero', plant: rep('RESULT', 'COST-LIMITS 2\nCOST-LIMITS-UNNAMED 0\nRESULT'), fails: ['project-render-unknown-line'], why: 'positions start at 1' },
    { id: 'unnamed-two-spaces', plant: rep('RESULT', 'COST-LIMITS 4\nCOST-LIMITS-UNNAMED 2  4\nRESULT'), fails: ['project-render-unknown-line'], why: 'single spaces between positions' },
    { id: 'unnamed-empty', plant: rep('RESULT', 'COST-LIMITS 2\nCOST-LIMITS-UNNAMED\nRESULT'), fails: ['project-render-unknown-line'], why: 'a line with no positions is not the line' },
  ];
  test('project render lines: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`project render lines: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('project render lines: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// #288 C8, C10, C11: the Cost limits line is read, counts toward "the render set something", and the dry run names it.
test('the project render with Cost limits and no value passes; the security-defaults line names them with their row count, and a qualities list without them gets a note', () => {
  const lines = (...extra) => [`RENDERED ${H('a')}`, 'CONFIG none', `PROJECT ${PF}`, `DIGEST ${digestOf(`project ${PF}\n`)}`, ...extra, 'RESULT: pass'];
  const both = core.parseProjectRenderLines(lines('QUALITIES 3', 'COST-LIMITS 2'), sha256);
  assert.equal(both.costLimits, 2);
  assert.equal(core.projectSecurityLine(both), "WARN: SECURITY DEFAULTS: the project configuration sets its own qualities list (3 rows) and its own Cost limits (2 rows), which take the place of yours in this project; read its rows in the project's .claude/pact-config.json before you install.");
  assert.equal(core.projectNoteLine(both), null, 'Cost limits are set: no note');
  assert.equal(core.parseProjectRenderLines(lines('QUALITIES 9', 'COST-LIMITS 9'), sha256).costLimits, 9, 'nine rows, the top of the range');
  // The render refuses Cost limits without qualities; if one ever reported them alone, the line would still print.
  const alone = core.parseProjectRenderLines(lines('COST-LIMITS 1'), sha256);
  assert.equal(alone.costLimits, 1, 'a Cost limits line alone is something the render set');
  assert.equal(core.projectSecurityLine(alone), "WARN: SECURITY DEFAULTS: the project configuration sets its own Cost limits (1 row), which takes the place of yours in this project; read its rows in the project's .claude/pact-config.json before you install.");
  assert.equal(core.projectSecurityLine(core.parseProjectRenderLines(lines('QUALITIES 1', 'COST-LIMITS 1'), sha256)).includes('(1 row) and its own Cost limits (1 row)'), true);
  // A pre-#278 project configuration: the same line and no Cost limits.
  const old = core.parseProjectRenderLines(lines('QUALITIES 3'), sha256);
  assert.equal(old.costLimits, 0);
  assert.equal(core.projectSecurityLine(old), "WARN: SECURITY DEFAULTS: the project configuration sets its own qualities list (3 rows), which takes the place of yours in this project; read its rows in the project's .claude/pact-config.json before you install.");
  assert.equal(core.projectNoteLine(old), "NOTE: the project configuration sets its own qualities list and no Cost limits, so none of its qualities names your Cost limits and they limit the review itself there; add costLimits, and name them in the enoughCosts of each quality they should hold back.");
  assert.equal(core.projectNoteLine(core.parseProjectRenderLines(projRenderBase().in.split('\n'), sha256)), null, 'no qualities list: no note');
});

// #299 C3, C5, #377 C5: the unnamed places are read as a list, and the Project block notes them once, worded by the count.
test('the project render reads the unnamed cost rows as a list, and the Project block prints one NOTE line worded by how many', () => {
  const lines = (...extra) => [`RENDERED ${H('a')}`, 'CONFIG none', `PROJECT ${PF}`, `DIGEST ${digestOf(`project ${PF}\n`)}`, ...extra, 'RESULT: pass'];
  const parse = (...extra) => core.parseProjectRenderLines(lines(...extra), sha256);
  assert.deepEqual(parse('QUALITIES 1', 'COST-LIMITS 4', 'COST-LIMITS-UNNAMED 2 4').unnamedCosts, [2, 4]);
  assert.deepEqual(parse('QUALITIES 1', 'COST-LIMITS 4').unnamedCosts, [], 'no line: an empty list');
  assert.deepEqual(parse('QUALITIES 1', 'COST-LIMITS 9', 'COST-LIMITS-UNNAMED 1 2 3 4 5 6 7 8 9').unnamedCosts, [1, 2, 3, 4, 5, 6, 7, 8, 9], 'up to the count');
  const warns = (...extra) => core.projectBlock({ kind: 'new' }, parse('QUALITIES 1', ...extra)).filter(l => l.includes('named by no quality'));
  // #377 C5: a NOTE, not a WARN: such a row limits the review itself in that project.
  const tail = "named by no quality's enoughCosts, so ";
  assert.deepEqual(warns('COST-LIMITS 4', 'COST-LIMITS-UNNAMED 2'), [`  NOTE: the project configuration's Cost limits row 2 is ${tail}it limits the review itself in this project; to hold back a quality's lenses instead, name it in that quality's enoughCosts in the project's .claude/pact-config.json.`]);
  assert.deepEqual(warns('COST-LIMITS 4', 'COST-LIMITS-UNNAMED 2 4'), [`  NOTE: the project configuration's Cost limits rows 2 and 4 are ${tail}they limit the review itself in this project; to hold back a quality's lenses instead, name each in that quality's enoughCosts in the project's .claude/pact-config.json.`]);
  assert.deepEqual(warns('COST-LIMITS 7', 'COST-LIMITS-UNNAMED 2 4 7'), [`  NOTE: the project configuration's Cost limits rows 2, 4 and 7 are ${tail}they limit the review itself in this project; to hold back a quality's lenses instead, name each in that quality's enoughCosts in the project's .claude/pact-config.json.`]);
  assert.deepEqual(warns('COST-LIMITS 4'), [], 'none unnamed: no line');
  const block = core.projectBlock({ kind: 'new' }, parse('QUALITIES 1', 'RETIRED-NAME qualities good-enough-lens', 'COST-LIMITS 4', 'COST-LIMITS-UNNAMED 2'));
  const at = block.findIndex(l => l.includes('row 2 is'));
  assert.ok(block.findIndex(l => l.includes('retired')) < at && at < block.length - 1, 'after the retired-name warnings, before the closing line');
});

// #262 C21, C22: a project with only a qualities list renders, and its dry run leads with the security-defaults line.
test('the project render with a qualities list and no value passes, and the project security-defaults line names it; with no list there is none', () => {
  const p = core.parseProjectRenderLines([`RENDERED ${H('a')}`, 'CONFIG none', `PROJECT ${PF}`, `DIGEST ${digestOf(`project ${PF}\n`)}`, 'QUALITIES 3', 'RESULT: pass'], sha256);
  assert.equal(p.qualities, 3);
  assert.equal(core.projectSecurityLine(p), "WARN: SECURITY DEFAULTS: the project configuration sets its own qualities list (3 rows), which takes the place of yours in this project; read its rows in the project's .claude/pact-config.json before you install.");
  assert.equal(core.projectSecurityLine(core.parseProjectRenderLines(projRenderBase().in.split('\n'), sha256)), null);
});

// PACT-443 C3
test('the project render with no user file: the digest is the project file\'s alone', () => {
  const p = core.parseProjectRenderLines([`RENDERED ${H('a')}`, 'CONFIG none', `PROJECT ${PF}`, `DIGEST ${digestOf(`project ${PF}\n`)}`, 'VALUE usage-pause 60', 'RESULT: pass'], sha256);
  assert.equal(p.user, null);
  const block = core.projectBlock({ kind: 'update', sha256: H('a') }, p);
  assert.ok(block.includes('  rules file .claude/rules/pact-project.md: unchanged'));
  assert.ok(block.includes("  user configuration .pact/config.json: none (the defaults bound the project's values)"));
  assert.ok(block.some(l => /^ {2}Claude Code loads the rules file by itself\. Codex, Antigravity .*~\/\.pact\/work\.md.*update the home install/.test(l)), 'how each harness gets the file');
  // A record names a file by its hash, which anyone can write: a hash that differs is never called the pact's.
  const other = core.projectBlock({ kind: 'update', sha256: H('b') }, p);
  assert.ok(other.includes(`  rules file .claude/rules/pact-project.md: would replace the existing file its record names (sha256 ${H('b')}); the record is a file in the project, not proof the pact wrote it`));
  assert.ok(!other.join('\n').includes('the pact recorded'));
});

{
  const base = () => ({ in: json([{ name: 'pact-project.md', file: true, link: false, size: 100 }]), hash: H('a') });
  const run: Run = t => decided(() => core.checkProjectOutput(JSON.parse(t.in), t.hash, H('a')));
  const rows: Row[] = [
    { id: 'second-file', plant: t => ({ ...t, in: json([...JSON.parse(t.in), { name: 'x', file: true, link: false, size: 1 }]) }), fails: ['project-output'], why: 'exactly the rules file' },
    { id: 'other-name', plant: rep('pact-project.md', 'pact.md'), fails: ['project-output'], why: 'by its exact name' },
    { id: 'a-link', plant: rep('"link":false', '"link":true'), fails: ['project-output'], why: 'a plain file' },
    { id: 'over-64kib', plant: rep('"size":100', `"size":${64 * 1024 + 1}`), fails: ['project-output'], why: 'at most 64 KiB' },
    { id: 'hash-not-reported', plant: set(H('b'), 'hash'), fails: ['project-rules-hash'], why: 'the reported bytes' },
  ];
  test('project output: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`project output: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('project output: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

{
  const base = () => ({ in: json({ lines: [`WROTE ${H('a')} ${H('b')}`, 'RESULT: pass'], failed: false }) });
  const run: Run = t => decided(() => core.parseProjectWrite(JSON.parse(t.in), H('a')));
  const rows: Row[] = [
    { id: 'other-hash', plant: rep(`WROTE ${H('a')}`, `WROTE ${H('c')}`), fails: ['project-write'], why: 'the bytes the dry run showed' },
    { id: 'extra-line', plant: rep('"RESULT: pass"', '"x","RESULT: pass"'), fails: ['project-write'], why: 'exactly two lines' },
    { id: 'failed', plant: rep('"failed":false', '"failed":true'), fails: ['project-write'], says: /may hold what the write left/, why: 'both parts of the verdict, and the refusal says what may be left' },
  ];
  test('project write: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`project write: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('project write: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// ------------------------------------------------------------ the render output (R9, R10)

const outBase = () => ({ in: json([{ name: 'CLAUDE.md', file: true, link: false, size: 10 }, { name: 'config.diff', file: true, link: false, size: 0 }, { name: 'agent-data-lens.md', file: true, link: false, size: 5 }]) });
{
  const base = outBase;
  const run: Run = t => decided(() => core.checkRenderOutput(JSON.parse(t.in), ['data-lens']));
  const rows: Row[] = [
    { id: 'second-file', plant: t => ({ in: json([...JSON.parse(t.in), { name: 'extra', file: true, link: false, size: 1 }]) }), fails: ['render-output'], why: 'a file the renderer should not leave' },
    { id: 'no-diff', plant: t => ({ in: json(JSON.parse(t.in).filter(e => e.name !== 'config.diff')) }), fails: ['render-output'], why: 'no diff file' },
    { id: 'no-agent-file', plant: t => ({ in: json(JSON.parse(t.in).filter(e => e.name !== 'agent-data-lens.md')) }), fails: ['render-output'], why: 'an AGENT line with no file' },
    { id: 'rules-is-folder', plant: rep('"name":"CLAUDE.md","file":true', '"name":"CLAUDE.md","file":false'), fails: ['render-output'], why: 'a folder in place of the rules file' },
    { id: 'diff-is-link', plant: rep('"name":"config.diff","file":true,"link":false', '"name":"config.diff","file":true,"link":true'), fails: ['render-output'], why: 'a link in the output' },
    { id: 'rules-over-1mib', plant: rep('"size":10', `"size":${1024 * 1024 + 1}`), fails: ['render-output'], why: 'a rules file over its cap' },
    { id: 'file-over-4mib', plant: rep('"size":0', `"size":${4 * 1024 * 1024 + 1}`), fails: ['render-output'], why: 'any file over 4 MiB' },
  ];
  test('render output: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`render output: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('render output: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

{
  const base = () => ({ rules: H('a'), diff: H('d') });
  const run: Run = t => decided(() => core.checkRenderedHashes(t, { renderHash: H('a'), diffHash: H('d') }));
  const rows: Row[] = [
    { id: 'rules-hash', plant: set(H('b'), 'rules'), fails: ['render-rules-hash'], why: 'a renderer that reports a hash other than its output' },
    { id: 'diff-hash', plant: set(H('b'), 'diff'), fails: ['render-diff-hash'], why: "a diff hash that is not its diff's" },
  ];
  test('rendered hashes: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`rendered hashes: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('rendered hashes: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

const AGENT_OLD = '---\nname: data-lens\ndescription: d\ntools: [Read, Glob, Grep]\nmodel: opus\neffort: high\n---\nBody.\n';
const AGENT_NEW = AGENT_OLD.replace('model: opus', 'model: sonnet');
const agentBase = () => ({ old: AGENT_OLD, new: AGENT_NEW, set: json({ model: 'sonnet', effort: 'high', security: true, override: true, egress: false }) });
const agentRun = t => {
  const s = JSON.parse(t.set);
  const neu = Buffer.from(t.new, 'latin1');
  return decided(() => core.checkAgentFile('data-lens', { ...s, sha256: sha256(neu) }, t.old === 'NONE' ? null : Buffer.from(t.old, 'latin1'), t.size ? Buffer.alloc(Number(t.size)) : neu, t.hash ?? sha256(neu)));
};
{
  const base = agentBase;
  const run: Run = agentRun;
  const rows: Row[] = [
    { id: 'not-committed', plant: set('NONE', 'old'), fails: ['agent-not-committed'], why: 'a setting for an agent the commit lacks' },
    { id: 'over-1mib', plant: t => ({ ...t, size: String(1024 * 1024 + 1) }), fails: ['agent-too-big'], why: 'a rendered agent over its cap' },
    { id: 'hash-not-reported', plant: t => ({ ...t, hash: H('0') }), fails: ['agent-hash'], why: 'a rendered agent file other than the reported one' },
    { id: 'rendered-not-utf8', plant: rep('Body.', 'Body.\xff', 'new'), fails: ['agent-utf8'], why: 'strict UTF-8 only' },
    { id: 'committed-not-utf8', plant: rep('Body.', 'Body.\xff', 'old'), fails: ['agent-utf8'], why: 'strict UTF-8 only' },
    { id: 'body-changed', plant: rep('Body.', 'Bodies.', 'new'), fails: ['agent-lines'], why: 'a change outside the frontmatter' },
    { id: 'description-changed', plant: rep('description: d', 'description: e', 'new'), fails: ['agent-lines'], why: 'a frontmatter line other than model and effort' },
    { id: 'tools-changed', plant: rep('tools: [Read, Glob, Grep]', 'tools: [Read, Glob, Grep, Bash]', 'new'), fails: ['agent-lines'], why: 'a lens gaining a tool through its rendered file' },
    { id: 'model-not-reported', plant: rep('"model":"sonnet"', '"model":"opus"', 'set'), fails: ['agent-lines'], why: 'the file must hold the reported values' },
    { id: 'two-model-lines', plant: t => ({ ...t, old: t.old.replace('description: d', 'model: x'), new: t.new.replace('description: d', 'model: sonnet') }), fails: ['agent-lines'], why: 'exactly one model line' },
    { id: 'line-count-differs', plant: rep('Body.\n', 'Body.\n\n', 'new'), fails: ['agent-lines'], why: 'a line added' },
    { id: 'override-word-false', plant: rep('"override":true', '"override":false', 'set'), fails: ['agent-override'], why: 'a changed file called default' },
    { id: 'override-word-true', plant: t => ({ ...t, new: AGENT_OLD, set: t.set.replace('"model":"sonnet"', '"model":"opus"') }), fails: ['agent-override'], why: 'an unchanged file called override' },
    { id: 'no-tools-line', plant: t => ({ ...t, old: t.old.replace('tools: [Read, Glob, Grep]\n', 'x: y\n'), new: t.new.replace('tools: [Read, Glob, Grep]\n', 'x: y\n') }), fails: ['agent-tools'], why: 'exactly one tools line in the committed file' },
    // #PACT-282 C1
    { id: 'second-disallowed-tools-line', plant: t => ({ ...t, old: t.old.replace('tools: [Read, Glob, Grep]\n', 'disallowedTools: Write\ndisallowedTools: Edit\n'), new: t.new.replace('tools: [Read, Glob, Grep]\n', 'disallowedTools: Write\ndisallowedTools: Edit\n') }), fails: ['agent-tools'], why: 'disallowedTools without tools is read once' },
    { id: 'egress-word-wrong', plant: rep('"egress":false', '"egress":true', 'set'), fails: ['agent-egress'], why: 'a read-only lens called egress' },
    { id: 'egress-not-security', plant: t => ({ ...t, old: t.old.replace('Grep]', 'Grep, Bash]'), new: t.new.replace('Grep]', 'Grep, Bash]'), set: t.set.replace('"security":true', '"security":false').replace('"egress":false', '"egress":true') }), fails: ['agent-egress-security'], why: 'an egress lens is security-set' },
  ];
  test('agent file: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`agent file: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('agent file: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// ------------------------------------------------------------ seam A's copy set and overlay (S-2, S-3)

const staged = new Map([['pact/rules.md', H('1')], ['pact/agents/a.md', H('2')], ['pact/agents/scout.md', H('3')], ['gates/x.mjs', H('6')], ['AGENTS.md', H('7')], [core.OVERLAY_REL, H('8')], ['pact/review.md', H('d')], ['pact/review-diagrams.md', H('e')], ['pact/posting.md', H('f')]]);
/** Claude Code's description, as far as the install core reads it (harnesses/known.json). */
const CLAUDE = { id: 'claude', rules: { path: '.claude/CLAUDE.md' }, agents: { dir: '.claude/agents', format: 'claude-md' }, commands: { dir: '.claude/commands' }, hooks: { file: '.claude/settings.json', format: 'claude' } };
/** The copy set with Claude Code the one harness in. */
const copySet = (rels, commands = [], tools = []) => core.expectedCopySet(rels, commands, tools, false, [CLAUDE]);
const copyBase = () => ({ in: [`INSTALL ${H('1')} pact/rules.md @claude/rules`, `INSTALL ${H('2')} pact/agents/a.md @claude/agents/a.md`, `INSTALL ${H('3')} pact/agents/scout.md @claude/agents/scout.md`, `INSTALL ${H('d')} pact/review.md .pact/review.md`, `INSTALL ${H('e')} pact/review-diagrams.md .pact/review-diagrams.md`, `INSTALL ${H('f')} pact/posting.md .pact/posting.md`, 'RESULT: pass'].join('\n') });
// #261 C3
{
  const base = copyBase;
  const run: Run = t => decided(() => core.matchCopySet(t.in.split('\n'), copySet(staged.keys()), staged, ID('a')));
  const rows: Row[] = [
    { id: 'listed-twice', plant: rep('RESULT', `INSTALL ${H('2')} pact/agents/a.md @claude/agents/a.md\nRESULT`), fails: ['copy-set-twice'], why: 'one file listed twice' },
    { id: 'file-left-off', plant: rep(`INSTALL ${H('2')} pact/agents/a.md @claude/agents/a.md\n`, ''), fails: ['copy-set-mismatch'], why: 'a seam A that leaves a file off its list' },
    { id: 'file-added', plant: rep('RESULT', `INSTALL ${H('7')} AGENTS.md AGENTS.md\nRESULT`), fails: ['copy-set-mismatch'], why: 'a file that never installs' },
    { id: 'other-destination', plant: rep('.pact/review.md', 'agents/review.md'), fails: ['copy-set-mismatch'], why: 'the review file sent to another live path' },
    { id: 'other-hash', plant: rep(`INSTALL ${H('1')}`, `INSTALL ${H('0')}`), fails: ['copy-set-mismatch'], why: 'bytes other than the staged ones' },
    { id: 'case-differs', plant: rep('pact/agents/a.md @claude/agents/a.md', 'pact/agents/A.md @claude/agents/a.md'), fails: ['copy-set-mismatch'], why: 'matched case-sensitively, as seam A matches' },
    { id: 'gate-file', plant: rep('RESULT', `INSTALL ${H('6')} gates/x.mjs .pact/builder/gates/x.mjs\nRESULT`), fails: ['copy-set-gate'], why: 'a gate file installs only as a builder kit entry (#203)' },
    // #261 C3: both readings map the review file to one fixed live path; a seam A that sends it anywhere else disagrees.
    { id: 'review-elsewhere', plant: rep('pact/review.md .pact/review.md', 'pact/review.md review.md'), fails: ['copy-set-mismatch'], why: 'the review file at the top of the home folder, where the general rule would put it' },
    { id: 'diagrams-elsewhere', plant: rep('pact/review-diagrams.md .pact/review-diagrams.md', 'pact/review-diagrams.md review-diagrams.md'), fails: ['copy-set-mismatch'], why: 'the diagram format file at the top of the home folder, not beside review.md' },
    { id: 'posting-elsewhere', plant: rep('pact/posting.md .pact/posting.md', 'pact/posting.md posting.md'), fails: ['copy-set-mismatch'], why: 'the posting file at the top of the home folder, not beside review.md (PACT-335)' },
    { id: 'gate-file-elsewhere', plant: rep('RESULT', `INSTALL ${H('6')} gates/x.mjs .pact/x.mjs\nRESULT`), fails: ['copy-set-gate'], why: 'nor anywhere else' },
  ];
  test('copy set: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`copy set: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('copy set: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// The copy set with pact commands (#203, S8): pairs, each side working out its own.
const cmdStaged = new Map([...staged, ['pact/commands/finis.md', H('9')], ['pact/commands/make-it-so.md', H('b')]]);
const cmdCopyBase = () => ({ in: copyBase().in.replace('RESULT', `INSTALL ${H('9')} pact/commands/finis.md @claude/commands/pact/finis.md\nRESULT`), list: 'finis' });
{
  const base = cmdCopyBase;
  const run: Run = t => {
    const st = t.extra ? new Map([...cmdStaged, [`pact/commands/${t.extra}.md`, H('c')]]) : cmdStaged;
    return decided(() => core.matchCopySet(t.in.split('\n'), copySet(st.keys(), t.list ? t.list.split(',') : []), st, ID('a')));
  };
  const rows: Row[] = [
    { id: 'listed-command-left-off', plant: rep(`INSTALL ${H('9')} pact/commands/finis.md @claude/commands/pact/finis.md\n`, ''), fails: ['copy-set-mismatch'], why: 'seam A must list a command the list names' },
    { id: 'unlisted-command-added', plant: rep('RESULT', `INSTALL ${H('b')} pact/commands/make-it-so.md @claude/commands/pact/make-it-so.md\nRESULT`), fails: ['copy-set-mismatch'], why: 'the two sides read different lists' },
    { id: 'install-side-list-differs', plant: t => ({ ...t, list: 'finis,make-it-so' }), fails: ['copy-set-mismatch'], why: 'the install side names a command seam A did not list' },
    { id: 'extra-pair', plant: rep('RESULT', `INSTALL ${H('9')} pact/commands/finis.md @claude/commands/pact/extra.md\nRESULT`), fails: ['copy-set-mismatch'], why: 'one source to a second live path no rule gives' },
    { id: 'pair-twice', plant: rep('RESULT', `INSTALL ${H('9')} pact/commands/finis.md @claude/commands/pact/finis.md\nRESULT`), fails: ['copy-set-twice'], why: 'a pair listed twice' },
    { id: 'unknown-file-as-null', plant: t => ({ ...t, in: t.in.replace('RESULT', `INSTALL ${H('c')} pact/commands/ship-it.md null\nRESULT`), extra: 'ship-it' }), fails: ['copy-set-mismatch'], why: 'a file of no known kind never matches, even a line naming null' },
    { id: 'other-command-path', plant: rep('commands/pact/finis.md\n', 'agents/finis.md\n'), fails: ['copy-set-mismatch'], why: 'a command goes to commands/pact/<name>.md' },
  ];
  // #PACT-141 C2, C5
  test('copy set with commands: base passes', async t => assertPasses(await run(base(), t)));
  // #PACT-141 C2, C5
  for (const r of rows) test(`copy set with commands: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  // #PACT-141 C2, C5
  test('copy set with commands: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// The copy set with pact tools (#280 C2): a tool pairs to its own live path only when on.
const toolStaged = new Map([...staged, ['pact/tools/poster.mjs', H('9')]]);
const toolCopyBase = () => ({ in: copyBase().in.replace('RESULT', `INSTALL ${H('9')} pact/tools/poster.mjs .pact/tools/poster.mjs\nRESULT`), list: 'poster' });
// #280 C2
{
  const base = toolCopyBase;
  const run: Run = t => decided(() => core.matchCopySet(t.in.split('\n'), copySet(toolStaged.keys(), [], t.list ? t.list.split(',') : []), toolStaged, ID('a')));
  const rows: Row[] = [
    { id: 'listed-tool-left-off', plant: rep(`INSTALL ${H('9')} pact/tools/poster.mjs .pact/tools/poster.mjs\n`, ''), fails: ['copy-set-mismatch'], why: 'seam A must list a tool the list names' },
    { id: 'tool-off-but-listed', plant: t => ({ ...t, list: '' }), fails: ['copy-set-mismatch'], why: 'off, a tool never installs' },
    { id: 'tool-at-home-root', plant: rep('.pact/tools/poster.mjs', 'tools/poster.mjs'), fails: ['copy-set-mismatch'], why: "the general pact/ rule's path is not the tool's" },
  ];
  test('copy set with tools: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`copy set with tools: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('copy set with tools: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// #280 C2
test('the copy set with tools: a listed tool pairs to .pact/tools/, an unlisted one is left out, an unknown one or a subfolder pairs with null', () => {
  const rels = ['pact/rules.md', 'pact/tools/poster.mjs', 'pact/tools/sender.mjs', 'pact/tools/sub/poster.mjs'];
  assert.deepEqual(copySet(rels, [], ['poster']), [['pact/rules.md', '@claude/rules'], ['pact/tools/poster.mjs', '.pact/tools/poster.mjs'], ['pact/tools/sender.mjs', null], ['pact/tools/sub/poster.mjs', null]]);
  assert.deepEqual(copySet(['pact/tools/poster.mjs']), [], 'no list installs no tool');
});

// #PACT-141 C2, C5
test('the copy set with commands: a listed command pairs under commands/pact/, an unlisted pact command is left out, an unknown one pairs with null', () => {
  const e = copySet(['pact/rules.md', 'pact/commands/finis.md', 'pact/commands/make-it-so.md', 'pact/commands/ship-it.md', 'pact/commands/sub/finis.md', 'gates/a.mjs'], ['finis']);
  assert.deepEqual(e, [['pact/rules.md', '@claude/rules'], ['pact/commands/finis.md', '@claude/commands/pact/finis.md'], ['pact/commands/ship-it.md', null], ['pact/commands/sub/finis.md', null]]);
  assert.deepEqual(copySet(['pact/commands/finis.md']), [], 'no list installs no command');
});

// #PACT-141 C5: negative path-boundary checks across resolveDestinations, expectedCopySet, and inTargets.
test('C5: resolveDestinations, expectedCopySet, and inTargets refuse bad command or skill subpaths', () => {
  const staged = ['rendered/claude/commands/other/finis.md', 'rendered/claude/commands/pact/a/b.md', 'rendered/claude/commands/pact/../x.md', 'rendered/skills/pact-../SKILL.md', 'rendered/skills/pact-../x'];
  const e = core.expectedCopySet(staged, ['finis'], [], false, [CLAUDE]);
  assert.deepEqual(e, staged.map(s => [s, null]), 'bad rendered subpaths pair with null');
  for (const badDest of ['@claude/commands/finis.md', '@claude/commands/other/finis.md', '@claude/commands/pact/a/b.md', '@claude/commands/pact/..', '@claude/commands/pact/../x.md']) {
    assert.throws(() => core.resolveDestinations([['x', { dest: badDest, sha256: H('1') }]], [CLAUDE]), (er: any) => er.rule === 'dest-skip', badDest);
  }
  const targets = [{ id: 'claude', rules: '.claude/CLAUDE.md', agents: '.claude/agents', commands: '.claude/commands' }];
  assert.equal(core.inTargets('.claude/commands/pact/finis.md', 'claude', targets), true);
  assert.equal(core.inTargets('.claude/commands/finis.md', 'claude', targets), true, 'legacy flat commands remain cleanable');
  assert.equal(core.inTargets('.claude/commands/other/finis.md', 'claude', targets), false);
  assert.equal(core.inTargets('.claude/commands/pact/a/b.md', 'claude', targets), false);
  assert.equal(core.inTargets('.claude/commands/pact/../x.md', 'claude', targets), false);
});

// #203 S6, S8; #262: the builder kit pairs under .pact/builder/ only with /scriptorium on; the rules source goes only there, and a builder file the kit doesn't list pairs with null.
test('the copy set with the builder kit: each kit file pairs under .pact/builder/ only with scriptorium on, the rules source only there, an unlisted builder file with null', () => {
  const rels = ['pact/rules.md', 'pact/rules.source.md', 'pact/agents/a.md', 'builder/build.mjs', 'builder/presets/p.json', 'builder/notes.txt', 'gates/shared.mjs', 'gates/seam-a.mjs', 'examples/pact-config/builder.json', 'pact/commands/scriptorium.md'];
  assert.deepEqual(copySet(rels, ['scriptorium']), [
    ['pact/rules.md', '@claude/rules'],
    ['pact/rules.source.md', '.pact/builder/pact/rules.source.md'],
    ['pact/agents/a.md', '.pact/builder/pact/agents/a.md'], ['pact/agents/a.md', '@claude/agents/a.md'],
    ['builder/build.mjs', '.pact/builder/builder/build.mjs'],
    ['builder/presets/p.json', '.pact/builder/builder/presets/p.json'],
    ['builder/notes.txt', null],
    ['gates/shared.mjs', '.pact/builder/gates/shared.mjs'],
    ['examples/pact-config/builder.json', '.pact/builder/examples/pact-config/builder.json'],
    ['pact/commands/scriptorium.md', '.pact/builder/pact/commands/scriptorium.md'], ['pact/commands/scriptorium.md', '@claude/commands/pact/scriptorium.md'],
  ]);
  assert.deepEqual(copySet(rels, []), [['pact/rules.md', '@claude/rules'], ['pact/agents/a.md', '@claude/agents/a.md'], ['builder/notes.txt', null]], 'no kit without /scriptorium');
});

// #203 S6: with /scriptorium on, the kit is whole or the install refuses.
test('the builder kit: with scriptorium on, a kit file the commit lacks refuses; with it off, nothing is asked', () => {
  const whole = [...BUILDER_KIT];
  assert.doesNotThrow(() => core.checkKit(['scriptorium'], whole));
  assert.deepEqual(decided(() => core.checkKit(['scriptorium'], whole.filter(r => r !== 'builder/parts.mjs'))).fails, ['kit-incomplete']);
  assert.doesNotThrow(() => core.checkKit(['finis'], []));
});

// #PACT-141 C2, C3: default commands install unless in commandsOff; commandsUpgradeNote handles empty commands and commandsOff suppression.
test('the commands on: defaults install unless in commandsOff, listed ones install, and scriptorium stays on', () => {
  const staged = ['pact/commands/help.md', 'pact/commands/scriptorium.md', 'pact/commands/finis.md', 'pact/commands/make-it-so.md'];
  assert.deepEqual(core.commandsOn([], staged), ['help', 'scriptorium', 'finis']);
  assert.deepEqual(core.commandsOn([], staged, ['finis']), ['help', 'scriptorium']);
  assert.deepEqual(core.commandsOn(['make-it-so'], staged, ['finis']), ['help', 'scriptorium', 'make-it-so']);
  assert.deepEqual(core.commandsOn([], ['pact/commands/scriptorium.md'], ['scriptorium']), ['scriptorium']);
  assert.deepEqual(core.commandsOn(['make-it-so'], ['pact/commands/scriptorium.md']), ['scriptorium', 'make-it-so']);

  const parseRender = text => core.parseRenderLines(text.split('\n'), { project: false, hash: sha256 });
  const emptyRender = parseRender(renderBase().in.replace('COMMANDS finis', 'COMMANDS empty'));
  assert.match(core.commandsUpgradeNote(emptyRender, ['help', 'scriptorium', 'finis']), /^  NOTE: default pact commands now install automatically \(\/pact:help, \/pact:finis\); add any you do not want to "commandsOff" in \.pact\/config\.json\.$/);
  assert.equal(core.commandsUpgradeNote(parseRender(noneBase().in), ['help', 'scriptorium', 'finis']), null);
  assert.equal(core.commandsUpgradeNote(parseRender(renderBase().in.replace('COMMANDS finis', 'COMMANDS none')), ['help', 'scriptorium', 'finis']), null);
  assert.equal(core.commandsUpgradeNote(parseRender(renderBase().in.replace('COMMANDS finis', 'COMMANDS empty').replace('COMMANDS_OFF none', 'COMMANDS_OFF empty')), ['help', 'scriptorium', 'finis']), null);
  assert.equal(core.commandsUpgradeNote(parseRender(renderBase().in.replace('COMMANDS finis', 'COMMANDS empty').replace('COMMANDS_OFF none', 'COMMANDS_OFF finis')), ['help', 'scriptorium']), null);
});

// #261 C3
test('the copy set: the overlay, AGENTS.md and gate files never install; a payload file of no known kind pairs with null; the review file goes to its fixed path', () => {
  const e = copySet(['pact/rules.md', 'pact/review.md', 'pact/review-diagrams.md', 'pact/posting.md', 'pact/tree-check.md', 'pact/settings.overlay.json', 'pact/notes.txt', 'gates/a.mjs', 'AGENTS.md']);
  assert.deepEqual([...e], [['pact/rules.md', '@claude/rules'], ['pact/review.md', '.pact/review.md'], ['pact/review-diagrams.md', '.pact/review-diagrams.md'], ['pact/posting.md', '.pact/posting.md'], ['pact/tree-check.md', '.pact/tree-check.md'], ['pact/notes.txt', null]]);
});

const OVERLAY = json({ permissions: { defaultMode: 'auto', ask: ['PowerShell(x)'] } });
const overlayBase = () => ({ in: [`SETTINGS ${sha256(OVERLAY)} pact/settings.overlay.json`, 'RESULT: pass'].join('\n'), staged: sha256(OVERLAY), text: OVERLAY });
{
  const base = overlayBase;
  const run: Run = t => decided(() => core.checkOverlay(t.in.split('\n'), sha256(t.text), t.staged === 'NONE' ? undefined : t.staged, t.text));
  const rows: Row[] = [
    { id: 'no-settings-line', plant: rep(/^SETTINGS .*\n/, ''), fails: ['overlay-line'], why: 'seam A must report the overlay' },
    { id: 'two-settings-lines', plant: t => ({ ...t, in: `${t.in.split('\n')[0]}\n${t.in}` }), fails: ['overlay-line'], why: 'exactly one overlay hash' },
    { id: 'other-path', plant: rep('pact/settings.overlay.json', 'pact/other.json'), fails: ['overlay-line'], why: 'the overlay at its one path' },
    { id: 'no-overlay', plant: set('NONE', 'staged'), fails: ['overlay-missing'], why: 'a commit with no overlay' },
    { id: 'hash-not-checked', plant: t => ({ ...t, text: t.text.replace('auto', 'plan') }), fails: ['overlay-hash'], why: 'bytes other than the ones seam A passed' },
    { id: 'staged-hash-differs', plant: set(H('0'), 'staged'), fails: ['overlay-hash'], why: 'the commit holds other bytes' },
    { id: 'not-an-object', plant: t => ({ in: `SETTINGS ${sha256('[1]')} pact/settings.overlay.json\nRESULT: pass`, staged: sha256('[1]'), text: '[1]' }), fails: ['overlay-not-object'], why: 'the overlay must be one JSON object' },
  ];
  test('settings overlay: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`settings overlay: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('settings overlay: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// ------------------------------------------------------------ destinations and the plan (L1 to L3)

const noLink = () => false;
{
  const base = () => ({ in: json([['pact/rules.md', '.claude/CLAUDE.md'], ['pact/agents/a.md', '.claude/agents/a.md']]), link: '' });
  const run: Run = t => decided(() => core.installDestinations(new Map(JSON.parse(t.in).map(([rel, dest]) => [rel, { dest, sha256: H('1') }])), rel => rel === t.link));
  const rows: Row[] = [
    { id: 'unsafe', plant: rep('".claude/agents/a.md"', '"../a.md"'), fails: ['dest-skip'], why: 'a destination outside the home folder' },
    { id: 'rooted', plant: rep('".claude/agents/a.md"', '"/etc/a.md"'), fails: ['dest-skip'], why: 'a rooted destination' },
    { id: 'protected', plant: rep('".claude/agents/a.md"', '".claude/settings.json"'), fails: ['dest-skip'], why: "the owner's settings" },
    { id: 'protected-alias', plant: rep('".claude/agents/a.md"', '".claude/Settings.json. "'), fails: ['dest-skip'], why: 'Windows drops trailing dots and spaces' },
    { id: 'non-canonical', plant: rep('".claude/agents/a.md"', '".claude/agents/a.md."'), fails: ['dest-skip'], why: 'a name that is not plain' },
    { id: 'through-link', plant: set('.claude/agents/a.md', 'link'), fails: ['dest-link'], why: 'a live agents folder that is a link' },
    { id: 'two-sources', plant: rep('".claude/agents/a.md"', '".claude/claude.md"'), fails: ['dest-twice'], why: 'two sources for one live path, folded' },
  ];
  test('install destinations: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`install destinations: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('install destinations: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// dest-skip: the reasons behind the rule id the table above checks.
test('skip reasons: unsafe, protected, non-canonical and linked paths', () => {
  for (const p of ['', '../x', 'a/../b', '/x', '\\x', 'C:x', null, 5]) assert.equal(core.skipReason(p, noLink), 'unsafe path', String(p));
  for (const p of ['.claude/settings.json', '.claude/SETTINGS.JSON', '.pact/install.json', '.pact/config.json', '.pact/config.json:stream', 'x/.credentials.json', '.claude/projects/a', '.claude/memory', '.claude/skills/x/y', '.claude/handover/z', '.pact/blocks/b.md', '.pact/presets', '.pact/presets/personal.json', '.Pact/Presets/p.json. ', '.pact/builder.json', '.Pact/Builder.json. ', '.claude.json', '.codex/hooks.json', '.gemini/config/hooks.json', '.pact/github.json', '.pact/linear.json', '.pact/gh-app-claude.gitconfig', '.pact/handoffs/a.md', '.pact/source/x/y.mjs', '.ssh/id', '.SSH/authorized_keys', '.aws/credentials', '.gnupg/x', '.config/gh/hosts.yml', '.codex/auth.json', '.gemini/oauth_creds.json', '.gemini/google_accounts.json', '.git-credentials', '.gitconfig', '.netrc']) assert.equal(core.skipReason(p, noLink), 'protected path', p);
  // An own harness's hooks file is merged into, never copied over.
  assert.equal(core.skipReason('.mine/hooks.json', noLink, ['.mine/hooks.json']), 'protected path');
  // A name may start with a dot at any depth, as a harness's folders do.
  assert.equal(core.skipReason('.claude/agents/.x', noLink), null);
  for (const p of ['.claude/agents/a b.md', '.claude/agents/..x', '.claude/agents/a.', 'a\\b']) assert.equal(core.skipReason(p, noLink), 'non-canonical path', p);
  assert.equal(core.skipReason('.claude/agents/a.md', () => true), 'path through a link');
  assert.equal(core.skipReason('.claude/agents/a.md', noLink), null);
});

test('#272 C8: no install record can make the install write or delete a path under .pact/backups', () => {
  for (const p of ['.pact/backups', '.pact/backups/20261018T143005123Z-addaa8a/.claude/settings.json', '.Pact/Backups/x. ', '.pact/backups:stream']) assert.equal(core.skipReason(p, noLink), 'protected path', p);
  const live = () => ({ exists: true, file: true, sha256: H('1') });
  const record = core.parseRecord(json({ commit: 'x', files: [{ harness: 'pact', path: '.pact/backups/b/CLAUDE.md', sha256: H('1') }] }));
  const p = core.plan(record, new Map(), live, noLink);
  assert.deepEqual(p.delete, []);
  assert.deepEqual(p.warnings, ['protected path in the install record, skipped: .pact/backups/b/CLAUDE.md']);
  // backup-source: a path the backup must copy that is no longer a plain file refuses before anything is made.
  assert.throws(() => core.backupEntries([{ path: '.claude/CLAUDE.md', harness: 'claude', writes: true, was: 'file', sha256: null, looks: [], leftOut: false }]), e => e instanceof core.Refusal && e.rule === 'backup-source');
});

/** Where the record's harness may write, and a record entry under the harness its path belongs to. */
const TARGETS = [core.targetsOf(CLAUDE)];
const kept = (path, sha256) => ({ harness: path.startsWith('.pact/') ? 'pact' : 'claude', path, sha256 });

// A record entry reaches only the folders of its own harness.
test('bad case: a record entry outside its harness\'s folders is warned and never deleted', () => {
  const outside = [['claude', '.bashrc'], ['pact', '.claude/CLAUDE.md'], ['claude', '.claude/agents/sub/x.md'], ['claude', '.claude/notes/x.md'], ['mine', '.claude/agents/x.md']];
  const record = core.parseRecord(json({ commit: 'x', files: outside.map(([harness, path]) => ({ harness, path, sha256: H('1') })) }));
  const p = core.plan(record, new Map(), () => ({ exists: true, file: true, sha256: H('1') }), noLink, TARGETS);
  assert.deepEqual(p.delete, []);
  assert.deepEqual(p.warnings, outside.map(([, path]) => `path outside its harness's folders in the install record, skipped: ${path}`));
});

// #262: an agent file changed since the install, or one the record never listed, is the person's: in yours, never drift, overwrite or delete.
test('the plan: drift, overwrite, add, delete, yours and unchanged; a record hash in capitals is not drift; a first install deletes only the retired agents', () => {
  const liveFiles = new Map([['.claude/CLAUDE.md', H('1')], ['.pact/review.md', H('9')], ['.claude/agents/a.md', H('9')], ['.claude/agents/old.md', H('3')], ['.claude/agents/edited-old.md', H('6')], ['.claude/agents/builder.md', H('4')], ['.claude/agents/mine.md', H('5')]]);
  const live = rel => (liveFiles.has(rel) ? { exists: true, file: liveFiles.get(rel) !== null, sha256: liveFiles.get(rel) } : { exists: false, file: false, sha256: null });
  const repoFiles = new Map([['.claude/CLAUDE.md', H('1')], ['.pact/review.md', H('2')], ['.claude/agents/a.md', H('2')], ['.claude/agents/new.md', H('5')], ['.claude/agents/mine.md', H('4')], ['.claude/agents/missing.md', H('7')], ['.pact/posting.md', H('a')], ['.pact/references/threat-model.md', H('b')], ['.pact/tree-check.md', H('c')]]);
  const record = core.parseRecord(json({ commit: 'x', files: [kept('.claude/CLAUDE.md', H('1').toUpperCase()), kept('.pact/review.md', H('8')), kept('.claude/commands/finis.md', H('7')), kept('.claude/agents/old.md', H('3')), kept('.claude/agents/edited-old.md', H('3')), kept('.claude/agents/a.md', H('8')), kept('.claude/settings.json', H('0')), kept('.claude/agents/missing.md', H('7'))] }));
  const p = core.plan(record, repoFiles, live, noLink, TARGETS);
  assert.deepEqual(p.drift, ['.pact/review.md (changed since the install)', '.claude/commands/finis.md (deleted since the install)']);
  assert.deepEqual(p.yours, ['.claude/agents/edited-old.md', '.claude/agents/a.md', '.claude/agents/mine.md']);
  assert.deepEqual(p.overwrite, ['.pact/review.md']);
  // PACT-335 C3: files an older install never had, with nothing live at their paths, are new, not drift.
  assert.deepEqual(p.add, ['.claude/agents/new.md', '.claude/agents/missing.md', '.pact/posting.md', '.pact/references/threat-model.md', '.pact/tree-check.md']);
  assert.deepEqual(p.delete, ['.claude/agents/old.md']);
  assert.deepEqual(p.warnings, ['protected path in the install record, skipped: .claude/settings.json']);
  assert.equal(p.same, 1);
  assert.deepEqual(core.plan(null, repoFiles, live, noLink, TARGETS).delete, ['.claude/agents/builder.md']);
});

// PACT-446 C3, C4: H('c') is a live file's own hash; the hashes of its text with either line ending say whether the pact's text is still in it.
test("the plan: a file whose line endings alone changed is no drift and is written back, a converted agent stays the pact's, and a real edit still counts", () => {
  const converted = lf => ({ exists: true, file: true, sha256: H('c'), textSha256: [lf, H('e')] });
  const liveFiles = new Map([['.claude/CLAUDE.md', converted(H('1'))], ['.pact/review.md', converted(H('9'))], ['.claude/agents/a.md', converted(H('3'))], ['.claude/agents/b.md', converted(H('9'))], ['.claude/agents/new.md', converted(H('5'))], ['.claude/agents/mine.md', converted(H('9'))], ['.claude/agents/old.md', converted(H('6'))], ['.pact/guard/codex.cmd', { exists: true, file: true, sha256: H('c'), textSha256: [H('c'), H('b')] }]]);
  const live = rel => liveFiles.get(rel) ?? { exists: false, file: false, sha256: null, textSha256: [] };
  const repoFiles = new Map([['.claude/CLAUDE.md', H('1')], ['.pact/review.md', H('2')], ['.claude/agents/a.md', H('3')], ['.claude/agents/b.md', H('4')], ['.claude/agents/new.md', H('5')], ['.claude/agents/mine.md', H('7')], ['.pact/guard/codex.cmd', H('b')]]);
  const record = core.parseRecord(json({ commit: 'x', files: [kept('.claude/CLAUDE.md', H('1').toUpperCase()), kept('.pact/review.md', H('2')), kept('.claude/agents/a.md', H('3')), kept('.claude/agents/b.md', H('4')), kept('.claude/agents/old.md', H('6')), kept('.pact/guard/codex.cmd', H('b'))] }));
  const p = core.plan(record, repoFiles, live, noLink, TARGETS);
  assert.deepEqual(p.drift, ['.pact/review.md (changed since the install)']);
  assert.deepEqual(p.yours, ['.claude/agents/b.md', '.claude/agents/mine.md']);
  assert.deepEqual(p.overwrite, ['.claude/CLAUDE.md', '.pact/review.md', '.claude/agents/a.md', '.claude/agents/new.md', '.pact/guard/codex.cmd']);
  assert.deepEqual(p.delete, ['.claude/agents/old.md']);
  assert.equal(p.same, 0);
});

// #262 C25, from CodeRabbit's review: a recorded agent path that is now a folder is drift, never the person's file.
test('the plan: a recorded agent path that is no longer a file is drift, not yours', () => {
  const live = rel => (rel === '.claude/agents/a.md' ? { exists: true, file: false, sha256: null } : { exists: false, file: false, sha256: null });
  const record = core.parseRecord(json({ commit: 'x', files: [kept('.claude/agents/a.md', H('2'))] }));
  const p = core.plan(record, new Map([['.claude/agents/a.md', H('2')]]), live, noLink, TARGETS);
  assert.deepEqual(p.yours, []);
  assert.deepEqual(p.drift, ['.claude/agents/a.md (deleted since the install)']);
});

test('the plan: a record holding command and kit entries, under a payload without them, deletes them (#203, the rollback row)', () => {
  const liveFiles = new Map([['.claude/CLAUDE.md', H('1')], ['.claude/commands/finis.md', H('2')], ['.pact/builder/builder/build.mjs', H('3')], ['.claude/commands/mine.md', H('4')]]);
  const live = rel => (liveFiles.has(rel) ? { exists: true, file: true, sha256: liveFiles.get(rel) } : { exists: false, file: false, sha256: null });
  const record = core.parseRecord(json({ commit: 'x', files: [kept('.claude/CLAUDE.md', H('1')), kept('.claude/commands/finis.md', H('2')), kept('.pact/builder/builder/build.mjs', H('3'))] }));
  const p = core.plan(record, new Map([['.claude/CLAUDE.md', H('1')]]), live, noLink, TARGETS);
  assert.deepEqual(p.delete, ['.claude/commands/finis.md', '.pact/builder/builder/build.mjs']);
  assert.deepEqual(p.drift, []);
  assert.ok(!p.delete.includes('.claude/commands/mine.md'), "the owner's own command is never deleted");
});

// #264 done-criterion: an install over the current pact deletes the live cross script, which the payload no longer holds.
test('the plan: a record listing the retired cross script, under a payload without it, deletes it', () => {
  // A file at the neutral home's root goes the same way, as a retired tracker file's copy would.
  const liveFiles = new Map([['.claude/CLAUDE.md', H('1')], ['.pact/cross.mjs', H('2')], ['.pact/tracker.md', H('3')]]);
  const live = rel => (liveFiles.has(rel) ? { exists: true, file: true, sha256: liveFiles.get(rel) } : { exists: false, file: false, sha256: null });
  const record = core.parseRecord(json({ commit: 'x', files: [kept('.claude/CLAUDE.md', H('1')), kept('.pact/cross.mjs', H('2')), kept('.pact/tracker.md', H('3'))] }));
  const p = core.plan(record, new Map([['.claude/CLAUDE.md', H('1')]]), live, noLink, TARGETS);
  assert.deepEqual(p.delete, ['.pact/cross.mjs', '.pact/tracker.md']);
  assert.deepEqual(p.drift, []);
});

// ------------------------------------------------------------ pact commands against the live home folder (#203, S8)

{
  const base = () => ({ in: json(['make-it-so', 'finis']), present: json(['.claude/skills/other', '.claude/skills/pact-finis-old', '.claude/commands/pact/finis.md']) });
  const run: Run = t => decided(() => core.checkSkillClash(JSON.parse(t.in), rel => JSON.parse(t.present).includes(rel)));
  const rows: Row[] = [
    { id: 'same-named-skill', plant: t => ({ ...t, present: json(['.claude/skills/pact-finis']) }), fails: ['command-skill-clash'], says: /^REFUSED: \.claude\/skills\/pact-finis exists in your home folder, and Claude Code would run that skill in place of the pact command \/pact:finis\./, why: 'a skill of the same name runs in place of the command' },
    { id: 'first-name-clashes', plant: t => ({ ...t, present: json(['.claude/skills/pact-make-it-so']) }), fails: ['command-skill-clash'], why: 'each listed name is checked' },
  ];
  // #PACT-141 C4
  test('skill clash: base passes', async t => assertPasses(await run(base(), t)));
  // #PACT-141 C4
  for (const r of rows) test(`skill clash: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  // #PACT-141 C4
  test('skill clash: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// #PACT-141 C4
test('skill clash: only listed names are checked, and only by the path the check names', () => {
  const asked = [];
  core.checkSkillClash(['finis'], rel => (asked.push(rel), false));
  assert.deepEqual(asked, ['.claude/skills/pact-finis']);
  assert.doesNotThrow(() => core.checkSkillClash([], () => true), 'no list, no check');
});

const COMMAND_DIRS = [CLAUDE.commands.dir];

// #261 C3
{
  const base = () => ({ files: json([['.claude/CLAUDE.md', H('1')], ['.claude/commands/pact/finis.md', H('2')]]), record: json({ commit: 'x', files: [{ path: '.claude/commands/pact/finis.md', sha256: H('2') }] }), live: json(['.claude/CLAUDE.md', '.claude/commands/pact/finis.md']) });
  const run: Run = t => decided(() => core.checkNewPaths(new Map(JSON.parse(t.files)), t.record === 'null' ? null : core.parseRecord(t.record), rel => ({ exists: JSON.parse(t.live).includes(rel) }), COMMAND_DIRS));
  const rows: Row[] = [
    { id: 'unlisted-live-file', plant: t => ({ ...t, record: json({ commit: 'x', files: [{ path: '.claude/CLAUDE.md', sha256: H('1') }] }) }), fails: ['unlisted-live'], says: /^REFUSED: \.claude\/commands\/pact\/finis\.md already exists, and the install record does not list it/, why: "the owner's own command is never overwritten" },
    { id: 'first-install', plant: t => ({ ...t, record: 'null' }), fails: ['unlisted-live'], why: 'with no record, nothing live at a new command path is the pact\'s' },
    // unlisted-live, #261 C3: the review file is never laid over a live file the pact did not put there.
    { id: 'review-path', plant: t => ({ ...t, files: json([['.pact/review.md', H('4')]]), live: json(['.pact/review.md']) }), fails: ['unlisted-live'], says: /pact\/review\.md already exists, .* Move it out of the way, then install again\./, why: 'the review file has the commands rule, with its own remedy' },
    { id: 'diagrams-path', plant: t => ({ ...t, files: json([['.pact/review-diagrams.md', H('4')]]), live: json(['.pact/review-diagrams.md']) }), fails: ['unlisted-live'], says: /pact\/review-diagrams\.md already exists, .* Move it out of the way, then install again\./, why: 'the diagram format file is never laid over a live file the pact did not put there' },
    { id: 'posting-path', plant: t => ({ ...t, files: json([['.pact/posting.md', H('4')]]), live: json(['.pact/posting.md']) }), fails: ['unlisted-live'], says: /pact\/posting\.md already exists, .* Move it out of the way, then install again\./, why: 'the posting file is never laid over a live file the pact did not put there (PACT-335)' },
    { id: 'search-path', plant: t => ({ ...t, files: json([['.pact/tools/search-mcp.mjs', H('4')]]), live: json(['.pact/tools/search-mcp.mjs']) }), fails: ['unlisted-live'], says: /pact\/tools\/search-mcp\.mjs already exists, .* Move it out of the way, then install again\./, why: 'the search server is on no tools list' },
    { id: 'kit-path', plant: t => ({ ...t, files: json([['.pact/builder/x.mjs', H('3')]]), live: json(['.pact/builder/x.mjs']) }), fails: ['unlisted-live'], says: /pact\/builder\/x\.mjs already exists, .* Move it out of the way, then install again\./, why: 'the kit always installs with the pact, so moving the file is the only remedy' },
    // unlisted-live, #280 C2: a tool is never laid over a live file the pact did not put there.
    { id: 'tool-path', plant: t => ({ ...t, files: json([['.pact/tools/poster.mjs', H('5')]]), live: json(['.pact/tools/poster.mjs']) }), fails: ['unlisted-live'], says: /pact\/tools\/poster\.mjs already exists, .* Move it, or take its name out of the tools list\./, why: 'the remedy names the tools list' },
  ];
  // #PACT-141 C4
  test('new command paths: base passes', async t => assertPasses(await run(base(), t)));
  // #PACT-141 C4
  for (const r of rows) test(`new command paths: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  // #PACT-141 C4
  test('new command paths: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// #PACT-142 C3: workflow output files, WORKFLOW digest lines, checkWorkflowFile, unlisted-live workflow paths, copy-set mapping, and security-defaults warnings for workflows-only configurations.
test('C3: parseRenderLines, checkRenderOutput, checkWorkflowFile, expectedCopySet, checkNewPaths, and securityDefaultsLine cover multi-workflow playbooks', () => {
  // expectedCopySet maps shipped workflow playbooks to their installed destinations and omits subfolders and reserved stems.
  const wfCopy = core.expectedCopySet(['pact/rules.md', 'pact/review.md', 'pact/workflows/software-delivery.md', 'pact/workflows/social-media-post.md', 'pact/workflows/sub/x.md', 'pact/workflows/con.md'], [], [], false, [CLAUDE]);
  assert.deepEqual([...wfCopy], [
    ['pact/rules.md', '@claude/rules'],
    ['pact/review.md', '.pact/review.md'],
    ['pact/workflows/software-delivery.md', '.pact/workflows/software-delivery.md'],
    ['pact/workflows/social-media-post.md', '.pact/workflows/social-media-post.md'],
    ['pact/workflows/sub/x.md', null],
    ['pact/workflows/con.md', null],
  ]);

  // WORKFLOW render line parses after TOOLS, folds into DIGEST, and flags 'workflow' in securityDefaultsLine.
  const wfDigest = digestOf(`user ${U}\nblock a.md ${H('e')}\nworkflow software-delivery workflow-software-delivery.md ${H('1')}\n`);
  const wfLines = renderBase().in
    .replace(`DIGEST ${D}`, `DIGEST ${wfDigest}`)
    .replace('TOOLS poster', `TOOLS poster\nWORKFLOW software-delivery workflow-software-delivery.md ${H('1')} ${H('2')}`);
  const parsed = core.parseRenderLines(wfLines.split('\n'), { project: false, hash: sha256 });
  assert.deepEqual(parsed.workflows, [{ id: 'software-delivery', file: 'workflow-software-delivery.md', blockSha256: H('1'), renderedSha256: H('2') }]);
  assert.equal(parsed.blockHashes.get('workflow-software-delivery.md'), H('1'));
  assert.match(core.securityDefaultsLine(parsed, null), /^WARN: SECURITY DEFAULTS: the user configuration edits workflow,/);

  // Ordering, reserved names, duplicate, count cap, block-hash collision, and DIGEST checks refuse cleanly.
  const beforeTools = renderBase().in.replace('TOOLS poster', `WORKFLOW software-delivery workflow-software-delivery.md ${H('1')} ${H('2')}\nTOOLS poster`);
  assert.deepEqual(decided(() => core.parseRenderLines(beforeTools.split('\n'), { project: false, hash: sha256 })).fails, ['render-unknown-line']);
  const afterSkill = wfLines.replace(`WORKFLOW software-delivery workflow-software-delivery.md ${H('1')} ${H('2')}\n`, '').replace('RESULT', `SKILL owner/skills ${ID('a')} skills/one\nWORKFLOW software-delivery workflow-software-delivery.md ${H('1')} ${H('2')}\nRESULT`);
  assert.deepEqual(decided(() => core.parseRenderLines(afterSkill.split('\n'), { project: false, hash: sha256 })).fails, ['render-unknown-line']);
  const reserved = wfLines.replace('WORKFLOW software-delivery workflow-software-delivery.md', 'WORKFLOW con workflow-con.md');
  assert.deepEqual(decided(() => core.parseRenderLines(reserved.split('\n'), { project: false, hash: sha256 })).fails, ['render-unknown-line']);
  const tooManyWf = Array.from({ length: 13 }, (_, i) => `WORKFLOW wf-${i} wf-${i}.md ${H('1')} ${H('2')}`).join('\n');
  const overCount = wfLines.replace(`WORKFLOW software-delivery workflow-software-delivery.md ${H('1')} ${H('2')}`, tooManyWf);
  assert.deepEqual(decided(() => core.parseRenderLines(overCount.split('\n'), { project: false, hash: sha256 })).fails, ['render-workflow-count']);
  const blkMismatch = wfLines.replace(`WORKFLOW software-delivery workflow-software-delivery.md ${H('1')}`, `WORKFLOW software-delivery a.md ${H('9')}`);
  assert.deepEqual(decided(() => core.parseRenderLines(blkMismatch.split('\n'), { project: false, hash: sha256 })).fails, ['render-block-changed']);
  const dup = wfLines.replace('RESULT', `WORKFLOW software-delivery workflow-software-delivery.md ${H('1')} ${H('2')}\nRESULT`);
  assert.deepEqual(decided(() => core.parseRenderLines(dup.split('\n'), { project: false, hash: sha256 })).fails, ['render-workflow-twice']);
  const badDigest = wfLines.replace(`DIGEST ${wfDigest}`, `DIGEST ${D}`);
  assert.deepEqual(decided(() => core.parseRenderLines(badDigest.split('\n'), { project: false, hash: sha256 })).fails, ['render-digest']);

  // checkWorkflowFile enforces RULES_CAP and renderedSha256 before writing rendered playbooks.
  const wf = parsed.workflows[0];
  assert.equal(decided(() => core.checkWorkflowFile(wf, Buffer.from('ok\n'), H('2'))).code, 0);
  assert.deepEqual(decided(() => core.checkWorkflowFile(wf, Buffer.alloc(core.RULES_CAP + 1), H('2'))).fails, ['workflow-too-big']);
  assert.deepEqual(decided(() => core.checkWorkflowFile(wf, Buffer.from('ok\n'), H('9'))).fails, ['workflow-hash']);

  // checkRenderOutput accepts workflow-<id>.md only when reported and rejects missing or extra workflow files.
  const outEntries = [
    { name: 'CLAUDE.md', file: true, link: false, size: 10 },
    { name: 'config.diff', file: true, link: false, size: 0 },
    { name: 'workflow-software-delivery.md', file: true, link: false, size: 20 },
  ];
  assert.equal(decided(() => core.checkRenderOutput(outEntries, [], ['software-delivery'])).code, 0);
  assert.deepEqual(decided(() => core.checkRenderOutput(outEntries.slice(0, 2), [], ['software-delivery'])).fails, ['render-output']);
  assert.deepEqual(decided(() => core.checkRenderOutput(outEntries, [], [])).fails, ['render-output']);

  // checkNewPaths refuses unlisted live files under the installed workflows directory with its custom remedy.
  const liveWf = decided(() => core.checkNewPaths(new Map([['.pact/workflows/software-delivery.md', H('1')]]), null, rel => ({ exists: rel === '.pact/workflows/software-delivery.md' }), COMMAND_DIRS));
  assert.deepEqual(liveWf.fails, ['unlisted-live']);
  assert.match(liveWf.out, /rename your custom playbook/);
});

// PACT-330 C1: lens references map to .pact/references/, a bad name pairs with null, and a live file the record does not list refuses.
test('PACT-330 C1: expectedCopySet and checkNewPaths take lens references as they take playbooks', () => {
  const copy = core.expectedCopySet(['pact/rules.md', 'pact/review.md', 'pact/references/tests.md', 'pact/references/sub/x.md', 'pact/references/Bad.md', 'pact/references/nul.md'], [], [], false, [CLAUDE]);
  assert.deepEqual([...copy], [
    ['pact/rules.md', '@claude/rules'],
    ['pact/review.md', '.pact/review.md'],
    ['pact/references/tests.md', '.pact/references/tests.md'],
    ['pact/references/sub/x.md', null],
    ['pact/references/Bad.md', null],
    ['pact/references/nul.md', null],
  ]);
  const live = decided(() => core.checkNewPaths(new Map([['.pact/references/tests.md', H('1')]]), null, rel => ({ exists: rel === '.pact/references/tests.md' }), COMMAND_DIRS));
  assert.deepEqual(live.fails, ['unlisted-live']);
  assert.match(live.out, /Move it out of the way, then install again\./);
  assert.doesNotThrow(() => core.checkNewPaths(new Map([['.pact/references/tests.md', H('1')]]), { files: [{ path: '.pact/references/tests.md' }] }, () => ({ exists: true }), COMMAND_DIRS));
});

// #PACT-141 C4
test('new command paths: agents keep their first-install behaviour, and a path not live passes', () => {
  assert.doesNotThrow(() => core.checkNewPaths(new Map([['.claude/agents/a.md', H('1')]]), null, () => ({ exists: true }), COMMAND_DIRS));
  assert.doesNotThrow(() => core.checkNewPaths(new Map([['.claude/commands/pact/finis.md', H('1')]]), null, () => ({ exists: false }), COMMAND_DIRS));
});

// #PACT-141 C2, C3
test('the commands block lists every pact command, on or off, says which this commit lacks, and warns only for opt-in commands', () => {
  const staged = ['pact/rules.md', 'pact/commands/help.md', 'pact/commands/finis.md', 'pact/commands/make-it-so.md'];
  const b = core.commandsBlock(['help', 'finis', 'make-it-so'], staged, ['make-it-so'], ['scry']);
  assert.ok(b.includes('  /pact:help: on (default)'));
  assert.ok(b.includes('  /pact:finis: on (default)'));
  assert.ok(b.includes('  /pact:scry: off (disabled in commandsOff) (not in this commit)'));
  assert.ok(b.includes('  /pact:make-it-so: on (opt-in)'));
  assert.ok(b.some(l => l.includes('under "commandsOff"') && l.includes('under "commands"')));
  assert.deepEqual(
    b.filter(l => l.startsWith('  WARN')),
    ['  WARN: the user configuration turns on the pact command /pact:make-it-so; it installs as commands/pact/make-it-so.md in each harness\'s commands folder, or as skill pact-make-it-so in ~/.pact/skills.'],
  );
  assert.equal(core.commandsBlock([], []).filter(l => l.startsWith('  WARN')).length, 0);
  assert.equal(core.commandsBlock([], ['pact/rules.md']).at(-1), '  No configurable pact command is in this commit.', 'never an example the commit lacks');
  // #262: /pact:scriptorium is always on, with no warning; a list that still names it is told to drop it.
  const always = core.commandsBlock(['scriptorium'], ['pact/commands/scriptorium.md'], ['scriptorium']);
  assert.ok(always.includes('  /pact:scriptorium: on, always: part of the pact, with the builder kit under .pact/builder/'));
  assert.ok(!always.some(l => l.startsWith('  WARN')));
  assert.match(always.at(-1), /^  NOTE: \.pact\/config\.json lists scriptorium, which now always installs; take it out of the list/);
});

// #280 C4: the Tools block, and its WARN line word for word.
test('the tools block lists every pact tool, on or off, says which this commit lacks, how to turn one on, and warns for each tool on', () => {
  assert.deepEqual(core.toolsBlock(['poster', 'cleaner'], ['pact/tools/poster.mjs', 'pact/tools/cleaner.mjs']), [
    'Tools:',
    '  poster: on',
    '  cleaner: on',
    '  clef: off (not in this commit)',
    '  signet: off (not in this commit)',
    '  linear-app: off (not in this commit)',
    '  athanor: off (not in this commit)',
    '  To turn one on, list its name in .pact/config.json, for example: "tools": ["poster"]',
    "  WARN: the user configuration turns on the pact tool poster; it installs to .pact/tools/poster.mjs and posts and edits on GitHub as your gh account. Permission rules on gh commands don't see its calls, and its scan is a backstop, not a guarantee.",
    // #438 S2.4
    "  WARN: the user configuration turns on the pact tool cleaner; it installs to .pact/tools/cleaner.mjs and removes worktrees and local branches in the repository it runs in, and stops a finished background session in a worktree it removes. Its deny rules on raw removal commands are a speed bump, not a gate.",
  ]);
  assert.deepEqual(core.toolsBlock([], ['pact/tools/poster.mjs']).slice(1), ['  poster: off', '  cleaner: off (not in this commit)', '  clef: off (not in this commit)', '  signet: off (not in this commit)', '  linear-app: off (not in this commit)', '  athanor: off (not in this commit)', '  To turn one on, list its name in .pact/config.json, for example: "tools": ["poster"]']);
  assert.deepEqual(core.toolsBlock([], []).slice(1), ['  poster: off (not in this commit)', '  cleaner: off (not in this commit)', '  clef: off (not in this commit)', '  signet: off (not in this commit)', '  linear-app: off (not in this commit)', '  athanor: off (not in this commit)', '  No pact tool that can be turned on is in this commit.']);
  // PACT-168: the agent-identity switch on with signet off gives one INFO line; signet on, or the switch off, gives none.
  const infos = (on, identity) => core.toolsBlock(on, ['pact/tools/signet.mjs'], null, identity).filter(l => /^ {2}INFO: signet, /.test(l)).length;
  assert.deepEqual([infos([], true), infos(['signet'], true), infos([], false)], [1, 0, 0]);
  // PACT-61 S4: clef's WARN line, word for word.
  const clefOn = core.toolsBlock(['clef'], ['pact/tools/clef.mjs']);
  assert.deepEqual(clefOn.at(-2), '  WARN: the user configuration turns on the pact tool clef; it installs to .pact/tools/clef.mjs and, when you run its setup, downloads a llama.cpp server build (about 12–38 MB) and a Clef model (about 6.7 GB, or about 19.5 GB for the full variant) from GitHub and Hugging Face, then runs them on this machine, listening on 127.0.0.1 only.');
  // PACT-81 C1: the line after it names the setup command and the doc.
  assert.deepEqual(clefOn.at(-1), '  clef next step: run `node ~/.pact/tools/clef.mjs setup`, then the same with `--yes`; docs/clef.md says what it does.');
  // signet's WARN line, word for word.
  assert.deepEqual(core.toolsBlock(['signet'], ['pact/tools/signet.mjs']).at(-1), "  WARN: the user configuration turns on the pact tool signet; it installs to .pact/tools/signet.mjs and runs Proton Pass's CLI or 1Password's for each provider, as you set each one up, with that provider's token in the platform's secret store, or a file you chose on Linux; it fetches secrets into one command at a time. With Proton Pass, each use's reason and the items it used go there. With 1Password, the service-account token goes to each `op` call, where a command run through signet can read it, and the reason stays in signet's local log. Its deny rules on direct pass-cli and op use are a speed bump, not a gate.");
  // linear-app's WARN line word for word, and the WARN when signet is off.
  const linearWarn = "  WARN: the user configuration turns on the pact tool linear-app; it installs to .pact/tools/linear-app.mjs and holds each provider's Linear token in the platform's secret store, or a file you chose on Linux, with references to the Linear client in the provider's password manager; it mints through signet, and sends the mint, the revoke of any token it replaces or refuses, and each Linear connector call to Linear. It needs signet.";
  const signetOffWarn = '  WARN: linear-app is on but signet is off: every mint goes through signet, so add `signet` to tools (docs/linear-app.md)';
  const linearAlone = core.toolsBlock(['linear-app'], ['pact/tools/linear-app.mjs']);
  assert.ok(linearAlone.includes(linearWarn) && linearAlone.includes(signetOffWarn), linearAlone.join('\n'));
  assert.ok(!core.toolsBlock(['signet', 'linear-app'], ['pact/tools/signet.mjs', 'pact/tools/linear-app.mjs']).includes(signetOffWarn));
  // With clef off, no next-step line.
  assert.ok(!core.toolsBlock([], ['pact/tools/clef.mjs']).some(l => l.includes('next step')));
});

// PACT-392: either name of the removed hint alone gets the note; only jev had a key.
test('the tools block notes one name of the removed coverage hint on its own', () => {
  const note = names => core.toolsBlock([], [], null, false, names).filter(l => l.includes('coverage hint'));
  assert.deepEqual(note([]), []);
  assert.deepEqual(note(['coverage']), ['  NOTE: the pact removed the coverage hint, so this install skips `coverage` in .pact/config.json; you need not change the file.']);
  assert.deepEqual(note(['jev']), ['  NOTE: the pact removed the coverage hint, so this install skips `jev` in .pact/config.json; you need not change the file. If you set TYPESAFE_API_KEY for it, unset it and revoke the key.']);
});

// PACT-128 C13: clef's step for the full variant.
test('the tools block names the full variant in clef\'s next step when the configuration chose it', () => {
  assert.equal(core.toolsBlock(['clef'], ['pact/tools/clef.mjs'], 'clef-full').at(-1), '  clef next step: run `node ~/.pact/tools/clef.mjs setup --variant full`, then the same with `--yes`; docs/clef.md says what it does.');
});

// ------------------------------------------------------------ settings JSON and the merge (S8, L4 to L9)

test('S8: a number round-trips byte for byte, on the Node running the suite', () => {
  const text = '{"a":12345678901234567890.10,"b":[1e400,-0.0,0.1]}';
  const m = core.readSettings(text);
  assert.equal(core.settingsText(m), `${JSON.stringify(JSON.parse(text), null, 2).replace('12345678901234567000', '12345678901234567890.10').replace('null,\n    0,', '1e400,\n    -0.0,')}\n`);
  assert.match(core.settingsText(m), /"a": 12345678901234567890\.10,/);
  assert.match(core.settingsText(m), /1e400,\n\s+-0\.0,\n\s+0\.1\n/);
});

test('settings are read strictly: comments, trailing commas, another root and more than 64 levels are not an object; a BOM is dropped; the last of two keys wins', () => {
  for (const bad of ['{"a":1,}', '{/*c*/"a":1}', '[1]', '"x"', '1', 'null', '']) assert.equal(core.readSettings(bad), null, bad);
  assert.equal(core.readSettings(`${'['.repeat(64)}${']'.repeat(64)}`), null, 'not an object');
  assert.ok(core.readSettings(`{"a":${'['.repeat(63)}${']'.repeat(63)}}`) instanceof Map, '64 levels');
  assert.equal(core.readSettings(`{"a":${'['.repeat(64)}${']'.repeat(64)}}`), null, '65 levels');
  assert.equal(core.readSettings('\ufeff{"a":"x","a":"y"}').get('a'), 'y');
  assert.equal(core.readSettings('{"Permissions":{}}').has('permissions'), false, 'case-sensitive keys');
});

test('a __proto__ key in the live file or the overlay is a plain key, and pollutes nothing', () => {
  const live = core.readSettings('{"__proto__":{"polluted":true},"permissions":{"allow":["a"]}}');
  const overlay = core.readSettings('{"__proto__":{"also":true},"permissions":{"ask":["x"]}}');
  const merged = core.mergeSettings(live, overlay);
  assert.equal(({} as any).polluted, undefined);
  assert.equal(({} as any).also, undefined);
  const text = core.settingsText(merged);
  assert.deepEqual(Object.keys(JSON.parse(text)), ['__proto__', 'permissions']);
  assert.match(text, /"__proto__": \{\n\s+"polluted": true,\n\s+"also": true/);
});

test('the merge: the overlay wins, objects merge, the plugin keys stay the owner\'s, and rule lists are unioned and sorted ordinally (#110)', () => {
  const live = core.readSettings(json({ enabledPlugins: { mine: true }, env: { MINE: '1' }, model: 'x', permissions: { allow: ['b', 'B', 'a'], ask: ['z'], defaultMode: 'plan' } }));
  const overlay = core.readSettings(json({ enabledPlugins: { theirs: true }, env: { PACT: '1' }, model: 'y', permissions: { defaultMode: 'auto', ask: ['z', 'Y', '\u00e9'] } }));
  const m = JSON.parse(core.settingsText(core.mergeSettings(live, overlay)));
  assert.deepEqual(m.enabledPlugins, { mine: true });
  assert.deepEqual(m.env, { MINE: '1', PACT: '1' });
  assert.equal(m.model, 'y');
  assert.deepEqual(m.permissions, { allow: ['B', 'a', 'b'], ask: ['Y', 'z', '\u00e9'], defaultMode: 'auto' });
});

test('the changes are told from the overlay\'s side, rules escaped, and a live value never printed', () => {
  const live = core.readSettings(json({ env: { SECRET_THING: 'hunter2' }, permissions: { ask: ['a'] }, model: 'secretmodel' }));
  const overlay = core.readSettings(json({ env: { SECRET_THING: 'pact' }, permissions: { ask: ['a', 'PowerShell(*\u2013*)'] }, model: 'opus', other: { k: 1 } }));
  const lines = core.settingsChanges(live, overlay);
  assert.deepEqual(lines, ['  set env.SECRET_THING = "pact"', '  + permissions.ask: PowerShell(*\\u2013*)', '  set model = "opus"', '  set other = {"k":1}']);
  assert.ok(!lines.join('\n').includes('hunter2') && !lines.join('\n').includes('secretmodel'));
  assert.deepEqual(core.settingsChanges(core.readSettings('{"b":{"y":2,"x":1}}'), core.readSettings('{"b":{"x":1,"y":2}}')), [], 'a reorder is no change');
});

// #523 C20: the cleaner's ask plan works as the deny plan does, over the ask list and the cleanerAsk record.
test('the ask plan: on, it adds the rules and records them, a second run adds nothing; off, it drops only rules both recorded and fixed, and the owner\'s identical rule stays', () => {
  const live = core.readSettings(json({ permissions: { ask: ['Bash(mine)'] } }));
  const on = core.cleanerAskPlan(live, ['cleaner'], []);
  assert.deepEqual(on, { add: [...core.CLEANER_ASK], drop: [], record: [...core.CLEANER_ASK] });
  const had = core.readSettings(json({ permissions: { ask: ['Bash(mine)', ...core.CLEANER_ASK] } }));
  assert.deepEqual(core.cleanerAskPlan(had, ['cleaner'], [...core.CLEANER_ASK]), { add: [], drop: [], record: [...core.CLEANER_ASK] }, 'a second run adds nothing');
  // Off drops the recorded rules.
  assert.deepEqual(core.cleanerAskPlan(had, [], [...core.CLEANER_ASK]), { add: [], drop: [...core.CLEANER_ASK], record: [] });
  // The owner's identical rule, never recorded, stays: the bad case.
  const owned = core.readSettings(json({ permissions: { ask: [core.CLEANER_ASK[0]] } }));
  const first = core.cleanerAskPlan(owned, ['cleaner'], []);
  assert.deepEqual(first.add, core.CLEANER_ASK.slice(1));
  assert.deepEqual(first.record, core.CLEANER_ASK.slice(1), 'the rule the owner wrote is not recorded');
  assert.deepEqual(core.cleanerAskPlan(owned, [], first.record), { add: [], drop: [], record: [] }, 'off: the owner\'s rule stays, and the others were never there');
  assert.deepEqual(core.cleanerAskPlan(owned, [], []), { add: [], drop: [], record: [] });
  // The merge puts the added rules in the ask list, sorted, after the retired filter, and drops only the dropped.
  const overlay = core.readSettings(json({ permissions: { defaultMode: 'auto' } }));
  const merged = JSON.parse(core.settingsText(core.mergeSettings(live, overlay, undefined, undefined, on)));
  assert.deepEqual(merged.permissions.ask, ['Bash(mine)', ...core.CLEANER_ASK].sort());
  const dropped = JSON.parse(core.settingsText(core.mergeSettings(had, overlay, undefined, undefined, { add: [], drop: [...core.CLEANER_ASK], record: [] })));
  assert.deepEqual(dropped.permissions.ask, ['Bash(mine)']);
  // The dry run's lines.
  assert.deepEqual(core.settingsChanges(live, overlay, undefined, on).filter(l => l.includes('permissions.ask')), core.CLEANER_ASK.map(r => `  + permissions.ask: ${r}`));
  assert.deepEqual(core.settingsChanges(had, overlay, undefined, { add: [], drop: [...core.CLEANER_ASK], record: [] }).filter(l => l.includes('permissions.ask')), core.CLEANER_ASK.map(r => `  - permissions.ask: ${r}`));
});

// PACT-240: the terminal ask rule is planned as the cleaner's are, on while Claude Code is in, beside them in one record.
test('the terminal ask plan: on, it adds the rule and records it; off, it drops only a recorded copy, so the owner\'s identical rule stays', () => {
  assert.deepEqual(core.TERMINAL_ASK, ['mcp__terminal__run_in_terminal']);
  const live = core.readSettings(json({ permissions: { ask: ['Bash(mine)'] } }));
  const on = core.terminalAskPlan(live, true, []);
  assert.deepEqual(on, { add: [...core.TERMINAL_ASK], drop: [], record: [...core.TERMINAL_ASK] });
  const had = core.readSettings(json({ permissions: { ask: ['Bash(mine)', ...core.TERMINAL_ASK] } }));
  assert.deepEqual(core.terminalAskPlan(had, true, [...core.TERMINAL_ASK]), { add: [], drop: [], record: [...core.TERMINAL_ASK] }, 'a second run adds nothing');
  assert.deepEqual(core.terminalAskPlan(had, false, [...core.TERMINAL_ASK]), { add: [], drop: [...core.TERMINAL_ASK], record: [] });
  // The bad case: the owner's own copy, never recorded, stays when Claude Code goes.
  assert.deepEqual(core.terminalAskPlan(had, true, []), { add: [], drop: [], record: [] }, 'the owner\'s copy is not recorded');
  assert.deepEqual(core.terminalAskPlan(had, false, []), { add: [], drop: [], record: [] });
  // The cleaner's plan, reading the same record, leaves the terminal rule alone, and the terminal plan the cleaner's.
  const both = [...core.CLEANER_ASK, ...core.TERMINAL_ASK];
  const all = core.readSettings(json({ permissions: { ask: both } }));
  assert.deepEqual(core.cleanerAskPlan(all, [], both).drop, [...core.CLEANER_ASK]);
  assert.deepEqual(core.terminalAskPlan(all, false, both).drop, [...core.TERMINAL_ASK]);
  // The two plans as one, as the install hands them to the merge.
  assert.deepEqual(core.joinPlans(core.cleanerAskPlan(live, ['cleaner'], []), on), { add: both, drop: [], record: both });
});

// #523 C20: the record's reader takes the cleaner's ask rules from its settings entries, and refuses entries in any other form.
test('the cleaner\'s ask rules are read from the record\'s entries, a non-string is ignored, and a malformed entries list refuses', () => {
  const rec = extra => json({ commit: 'c', files: [{ path: 'x', sha256: H('a') }], ...extra });
  const entry = value => ({ harness: 'claude', path: '.claude/settings.json', key: 'permissions.ask', value, sha256: H('a') });
  assert.deepEqual(core.parseRecord(rec({ entries: core.CLEANER_ASK.map(entry) })).cleanerAsk, [...core.CLEANER_ASK]);
  assert.deepEqual(core.parseRecord(rec({})).cleanerAsk, []);
  assert.deepEqual(core.parseRecord(rec({ entries: [entry(5)] })).cleanerAsk, [], 'a value that is no string is no rule');
  for (const bad of ['Bash(x)', ['Bash(x)', 5], [{ ...entry('Bash(x)'), sha256: 5 }], [{ ...entry('Bash(x)'), value: undefined }]]) assert.throws(() => core.parseRecord(rec({ entries: bad })), /entries are not a list of settings entries/);
  const write = entries => core.recordText({ commit: 'c', digest: null, harnesses: [], userHash: null, blockHashes: new Map(), files: new Map(), entries, gateNow: new Map() });
  assert.deepEqual(core.parseRecord(write(core.CLEANER_ASK.map(entry))).cleanerAsk, [...core.CLEANER_ASK]);
  assert.deepEqual(core.parseRecord(write([])).cleanerAsk, []);
});

// PACT-427: the patterns on a name an older install wrote, spelled out, as a misspelled one would match nothing.
test('with signet on, the patterns on a name an older install recorded leave Claude Code\'s deny list; one the owner wrote and the program rules stay', () => {
  const names = ['*PROTON_PASS_PERSONAL_ACCESS_TOKEN*', '*OP_SERVICE_ACCOUNT_TOKEN*', '*the-pact-signet*', '*the-pact/signet*', '*signet.mjs setup*', '*.pact*keystore.mjs*', '*.pact*@napi-rs*keyring*'].flatMap(p => [`Bash(${p})`, `PowerShell(${p})`]);
  const programs = ['Bash', 'PowerShell'].flatMap(t => ['pass-cli *', 'pass-cli.exe *', 'op *', 'op.exe *'].map(p => `${t}(${p})`));
  assert.deepEqual([...core.SWITCH_DENY.signet], programs);
  const live = core.readSettings(json({ permissions: { deny: [...programs, ...names] } }));
  const [own, ...recorded] = names;
  const plan = core.switchDenyPlan(live, ['signet', 'agent-identity'], { cleanerDeny: [], signetDeny: [...programs, ...recorded], identityDeny: [] });
  assert.deepEqual(plan.drop.sort(), recorded.sort(), `${own} is the owner's`);
  assert.deepEqual(plan.add, []);
  assert.deepEqual(plan.record, { cleanerDeny: [], signetDeny: programs, identityDeny: [] });
});

// PACT-254 S5.1, PACT-281: the gh environment goes on each taken Claude Code, Codex and Antigravity cell on every OS; the identity rows no longer pass through it (PACT-258).
test('PACT-254 S5.1, PACT-287: agent identity is set up for each taken provider with the switch on, on any OS, but Claude Code cloud and a provider with no gh-app-auth config; the identity rows and their deny rules follow the switch alone (PACT-258)', () => {
  const base = { identityOn: true, taken: ['claude', 'codex', 'antigravity'], remote: undefined, configured: ['claude', 'codex', 'antigravity'] };
  assert.deepEqual(core.identityProviders(base), { providers: ['claude', 'codex', 'antigravity'], missing: [], lines: [] });
  assert.deepEqual(core.identityProviders({ ...base, identityOn: false }), { providers: [], missing: [], lines: [] });
  assert.deepEqual(core.identityProviders({ ...base, taken: ['codex'] }).providers, ['codex']);
  assert.deepEqual(core.identityProviders({ ...base, taken: ['antigravity'] }), { providers: ['antigravity'], missing: [], lines: [] });
  for (const remote of ['1', '']) assert.deepEqual(core.identityProviders({ ...base, remote }), { providers: ['codex', 'antigravity'], missing: [], lines: [{ provider: 'claude', line: 'agent identity: not set up for claude (Claude Code cloud, CLAUDE_CODE_REMOTE is set)' }] });
  const unset = core.identityProviders({ ...base, configured: [] });
  assert.deepEqual(unset.providers, []);
  assert.deepEqual(unset.missing, ['claude'], "Claude Code's config is required");
  assert.deepEqual(unset.lines.map(l => l.provider), ['codex', 'antigravity']);
  assert.equal(unset.lines[0].line, 'agent identity: not set up for codex (no gh-app-auth config at ~/.pact/gh-app-auth/codex.yml; the setup command below makes one)');
  assert.equal(unset.lines[1].line, 'agent identity: not set up for antigravity (no gh-app-auth config at ~/.config/gh/extensions/gh-app-auth/config.yml; the setup command below makes one)');
  // The step's line names each provider, and only the bootstrap's pattern of known providers reads it.
  assert.equal(core.identityStepMark(['claude', 'codex', 'antigravity']), 'IDENTITY: claude,codex,antigravity');
  for (const ok of ['IDENTITY: claude', 'IDENTITY: codex', 'IDENTITY: antigravity', 'IDENTITY: claude,codex', 'IDENTITY: claude,codex,antigravity']) assert.match(ok, core.IDENTITY_STEP_RE);
  for (const bad of ['IDENTITY: ', 'IDENTITY: claude,', 'IDENTITY: other', 'IDENTITY: claude;codex', ' IDENTITY: claude', 'IDENTITY: claude codex', 'REFRESH: claude']) assert.doesNotMatch(bad, core.IDENTITY_STEP_RE, bad);
  // PACT-287: the gh environment is the placeholder login alone; the shim is gone.
  assert.deepEqual(core.GH_ENV_FILES.map(([, d]) => d), ['.pact/gh-config/hosts.yml']);
  // PACT-258: the rows come with the switch alone, for every harness, with no env row; none is a Claude Code deny
  // rule, and an old install's gh auth and --config-env rules are dropped, live and recorded.
  const rows = core.guardRules(['agent-identity']).filter(r => r.id.startsWith('identity-'));
  assert.ok(rows.length > 0 && rows.every(r => !Object.hasOwn(r, 'harness') && !r.id.startsWith('identity-env-') && r.switch === 'agent-identity'));
  assert.deepEqual(core.guardRules(['cleaner']).filter(r => r.switch === 'agent-identity'), [], 'the switch off');
  assert.deepEqual([...core.SWITCH_DENY['agent-identity']], []);
  const old = core.RETIRED_DENY.filter(r => r.includes('gh auth') || r.includes('--config-env'));
  // The patterns an older install wrote, spelled out: a misspelled one would match nothing in a real settings file.
  const wrote = [...['token', 'login', 'logout', 'switch', 'refresh', 'setup-git', 'git-credential'].map(s => `*gh auth* ${s}*`), '*git*--config-env*', '*gh auth*-t*'];
  assert.deepEqual([...old].sort(), ['Bash', 'PowerShell'].flatMap(t => wrote.map(p => `${t}(${p})`)).sort());
  const live = core.readSettings(JSON.stringify({ permissions: { deny: old } }));
  for (const on of [['agent-identity'], []]) assert.deepEqual(core.switchDenyPlan(live, on, { identityDeny: old }).drop, old, `on: ${on}`);
  // PACT-287: the table names the providers set up, and nothing of the old gh environment's.
  assert.deepEqual(JSON.parse(core.guardTableText([], { enabled: true, posterOn: true, providers: { codex: true }, ghEnv: { claude: true } })).identity, { enabled: true, posterOn: true, providers: { codex: true } });
});

// PACT-186 C3: the install's placeholder login equals the guard's.
test('PACT-186 C3: the install\'s placeholder equals the guard\'s; Claude Code\'s launcher names a Node only when asked', async () => {
  const node = 'C:\\Program Files\\nodejs\\node.exe';
  // The guard's copy, which its hook compares hosts.yml with.
  assert.equal((await import('../../pact/guard/guard.mts')).GH_PLACEHOLDER_HOSTS, core.GH_PLACEHOLDER_HOSTS);
  const texts = core.ghEnvTexts();
  assert.deepEqual([...texts.keys()], core.GH_ENV_FILES.map(([, dest]) => dest));
  assert.equal(texts.get('.pact/gh-config/hosts.yml'), core.GH_PLACEHOLDER_HOSTS);
  const launcher = core.guardLauncherText('claude', { node });
  assert.ok(launcher.includes(`call "${node}" "%~dp0claude.mjs"`) && launcher.includes('After a Node upgrade or move, run the install\'s apply from your own terminal.'));
  assert.ok(core.guardLauncherText('claude').includes('call node "%~dp0claude.mjs"') && !core.guardLauncherText('claude').includes('Node upgrade'));
});

// PACT-186 C2, C5, PACT-287: the switch's twelve keys; a key the owner changed stays on off.
test('PACT-186 C2, C5: the plan sets twelve keys, an owner\'s own GIT_ASKPASS or a case twin is a conflict, its dry-run lines hide three values, and leaving drops only the keys still as recorded', () => {
  const live = env => core.readSettings(JSON.stringify({ env }));
  const wanted = core.identityEnvWanted('C:\\Users\\u');
  assert.deepEqual([...wanted.keys()], [...core.IDENTITY_ENV_KEYS]);
  assert.equal(wanted.get('GH_CONFIG_DIR'), 'C:/Users/u/.pact/gh-config');
  const on = core.identityEnvPlan(live({}), true, {}, wanted);
  assert.equal(on.set.size, 12);
  const lines = core.settingsChanges(live({}), new Map(), undefined, undefined, on).join('\n');
  assert.ok(!lines.includes('gh-config') && !lines.includes('gh-app-auth/') && !lines.includes('Users'), lines);
  assert.match(lines, /set env\.GH_TOKEN = ""/);
  assert.match(lines, /set env\.GIT_ASKPASS = ""/);
  // Bad case: an askpass program the owner set stays theirs, and the plan refuses to take it over.
  assert.deepEqual(core.identityEnvPlan(live({ GIT_ASKPASS: '/x/askpass' }), true, {}, wanted).conflicts, ['GIT_ASKPASS']);
  assert.deepEqual(core.identityEnvPlan(live({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_PARAMETERS: "'a.b=c'" }), true, {}, wanted).conflicts, ['GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS']);
  assert.match(lines, /set env\.GH_APP_AUTH_CONFIG \(the provider's gh-app-auth config\)/);
  assert.deepEqual(core.identityEnvPlan(live({ gh_config_dir: 'x' }), true, {}, wanted).conflicts, ['GH_CONFIG_DIR']);
  assert.deepEqual(core.identityEnvPlan(live({ Gh_App_Auth_Config: 'x' }), true, {}, wanted).conflicts, ['GH_APP_AUTH_CONFIG']);
  // Claude Code leaving while the switch stays on (Claude Code cloud): its recorded keys drop; one the owner changed stays.
  const recorded = Object.fromEntries(wanted);
  const moved = { ...recorded, GH_TOKEN: 'mine' };
  assert.deepEqual(core.identityEnvPlan(live(moved), true, recorded, new Map()).drop, core.IDENTITY_ENV_KEYS.filter(k => k !== 'GH_TOKEN'));
  assert.deepEqual(core.identityEnvPlan(live(moved), false, recorded, wanted).drop, core.IDENTITY_ENV_KEYS.filter(k => k !== 'GH_TOKEN'));
});

// PACT-254 S2, PACT-287: the provider names the app in both its keys.
test('PACT-254 S2: Codex\'s wanted keys name its own gitconfig and gh-app-auth config', () => {
  const wanted = core.identityEnvWanted('/h', 'codex');
  assert.deepEqual([...wanted.keys()], [...core.IDENTITY_ENV_KEYS]);
  assert.equal(wanted.get('GIT_CONFIG_GLOBAL'), '/h/.pact/gh-app-codex.gitconfig');
  assert.equal(wanted.get('GH_APP_AUTH_CONFIG'), '/h/.pact/gh-app-auth/codex.yml');
});

// PACT-254 S5.2, C5, C6: Codex's gh environment in config.toml.
const CODEX_WANTED = core.identityEnvWanted('/h', 'codex');
const codexOn = (text, recorded = {}, wanted = CODEX_WANTED) => core.codexEnvPlan(text, { on: true, recorded, wanted });
const TABLE_LINES = [...CODEX_WANTED].map(([k, v]) => `${k} = ${JSON.stringify(v)}`);
const CODEX_KEYS = [...core.IDENTITY_ENV_KEYS, core.CODEX_LOGIN_KEY];
const CODEX_RECORD = { ...Object.fromEntries(CODEX_WANTED), [core.CODEX_LOGIN_KEY]: 'false' };
test('PACT-254 C5, PACT-260: on, the twelve keys go into a new [shell_environment_policy.set] table and allow_login_shell = false goes before the first header, with every other byte kept; a second run changes nothing; off restores the file byte for byte', () => {
  // PACT-315 D2: the BOM is left out of what the parser reads and written back. The parser reads the multi-line note's
  // CRLF as LF where Codex's reader keeps it (TOML lets either); the plan edits by lines, so the note's bytes stay.
  const owner = '\uFEFFmodel = "x" # mine\r\n\r\n[tui]\r\nnote = """\r\n[shell_environment_policy.set]\r\nGH_TOKEN = "no"\r\n"""\r\n';
  const on = codexOn(owner);
  assert.equal(on.refusal, null);
  const withLogin = owner.replace('[tui]', 'allow_login_shell = false\r\n[tui]');
  assert.equal(on.next, `${withLogin}\r\n[shell_environment_policy.set]\r\n${TABLE_LINES.join('\r\n')}\r\n`, 'the owner\'s bytes, the login line before the first header, then the table, in the file\'s line endings');
  assert.deepEqual(on.set, CODEX_KEYS);
  assert.deepEqual(on.record, CODEX_RECORD);
  const again = codexOn(on.next, on.record);
  assert.equal(again.next, undefined);
  assert.deepEqual(again.record, on.record);
  const off = core.codexEnvPlan(on.next, { on: false, recorded: on.record, wanted: new Map() });
  assert.equal(off.next, owner);
  assert.deepEqual(off.drop, CODEX_KEYS);
  assert.deepEqual(off.record, {});
  // Off leaves a recorded key the owner has changed since, and drops the rest.
  const changed = on.next.replace('GH_TOKEN = ""', 'GH_TOKEN = "mine"');
  const offChanged = core.codexEnvPlan(changed, { on: false, recorded: on.record, wanted: new Map() });
  assert.deepEqual(offChanged.drop, CODEX_KEYS.filter(k => k !== 'GH_TOKEN'));
  assert.ok(offChanged.next.includes('[shell_environment_policy.set]\r\nGH_TOKEN = "mine"\r\n'), offChanged.next);
  // No file: the table alone; off with no file does nothing.
  assert.equal(codexOn(null).next, `allow_login_shell = false\n\n[shell_environment_policy.set]\n${TABLE_LINES.join('\n')}\n`);
  // The owner's own allow_login_shell = false stays theirs: not recorded, and off leaves it.
  const own = codexOn('allow_login_shell = false\n');
  assert.deepEqual(own.set, [...core.IDENTITY_ENV_KEYS]);
  assert.ok(!(core.CODEX_LOGIN_KEY in own.record));
  assert.equal(core.codexEnvPlan(own.next, { on: false, recorded: own.record, wanted: new Map() }).next, 'allow_login_shell = false\n');
  assert.equal(core.codexEnvPlan(null, { on: false, recorded: {}, wanted: new Map() }).next, undefined);
});

test('PACT-254 C5: an owner\'s own [shell_environment_policy.set] table gets the keys after its last entry and keeps them on off; a changed config path is rewritten in place', () => {
  const owner = '[shell_environment_policy.set]\nMINE = "1"\n\n[tui]\nx = 1\n';
  const on = codexOn(owner);
  assert.equal(on.next, `allow_login_shell = false\n[shell_environment_policy.set]\nMINE = "1"\n${TABLE_LINES.join('\n')}\n\n[tui]\nx = 1\n`);
  assert.equal(core.codexEnvPlan(on.next, { on: false, recorded: on.record, wanted: new Map() }).next, owner, 'the owner\'s table stays');
  const moved = new Map(CODEX_WANTED).set('GH_APP_AUTH_CONFIG', '/h/other.yml');
  const re = codexOn(on.next, on.record, moved);
  assert.deepEqual(re.set, ['GH_APP_AUTH_CONFIG']);
  assert.equal(re.next, on.next.replace('GH_APP_AUTH_CONFIG = "/h/.pact/gh-app-auth/codex.yml"', 'GH_APP_AUTH_CONFIG = "/h/other.yml"'));
  // A Windows path's backslashes are escaped, and read back as the same value.
  const win = new Map(CODEX_WANTED).set('GH_CONFIG_DIR', 'C:\\Users\\u\\.pact\\gh-config');
  const w = codexOn('', {}, win);
  assert.ok(w.next.includes('GH_CONFIG_DIR = "C:\\\\Users\\\\u\\\\.pact\\\\gh-config"\n'), w.next);
  assert.equal(codexOn(w.next, w.record, win).next, undefined);
});

test('PACT-254 C6: the plan refuses, naming keys only, an owner\'s key or case twin, an include_only that drops a key, a set table it can\'t extend, unreadable TOML and a value with a quote or control character', () => {
  const secret = 'ghp_ownerSecretValue';
  const refused = (r, rule, re) => {
    assert.equal(r.next, undefined);
    assert.equal(r.refusal?.rule, rule, JSON.stringify(r.refusal));
    assert.match(r.refusal.why, re);
    assert.ok(!r.refusal.why.includes(secret), 'no value');
    assert.ok(core.nextFor(rule)?.startsWith('NEXT: '), rule);
  };
  refused(codexOn(`[shell_environment_policy.set]\nGH_TOKEN = "${secret}"\n`), 'codex-env', /already sets shell_environment_policy\.set\.GH_TOKEN;/);
  refused(codexOn(`[shell_environment_policy.set]\ngh_token = "${secret}"\n`), 'codex-env', /set\.GH_TOKEN;/);
  // A recorded key the owner changed since is theirs now.
  const on = codexOn('');
  refused(codexOn(on.next.replace('GH_TOKEN = ""', `GH_TOKEN = "${secret}"`), on.record), 'codex-env', /set\.GH_TOKEN;/);
  refused(codexOn('[shell_environment_policy]\ninclude_only = ["PATH", "GH_*"]\n'), 'codex-env-include', /would drop GIT_CONFIG_GLOBAL and GIT_TERMINAL_PROMPT and GCM_INTERACTIVE and GIT_ASKPASS and GIT_CONFIG_COUNT and GIT_CONFIG_PARAMETERS and GITHUB_TOKEN and GITHUB_ENTERPRISE_TOKEN from/);
  refused(codexOn('shell_environment_policy.include_only = [1]\n'), 'codex-env-include', /not a list of plain strings/);
  // PACT-260: a filters include is an include_only too; a value other than include or exclude can't be read.
  refused(codexOn('[shell_environment_policy.filters]\n"PATH" = "include"\n'), 'codex-env-include', /filters would drop GIT_CONFIG_GLOBAL and/);
  refused(codexOn('[shell_environment_policy.filters]\n"X" = "keep"\n'), 'codex-env-include', /filters is not a table of "include" and "exclude" entries/);
  assert.equal(codexOn('[shell_environment_policy.filters]\n"*" = "include"\n').refusal, null, 'a filters include keeping every key passes');
  // PACT-260: a login shell would run the owner's profile after the keys.
  refused(codexOn(`allow_login_shell = true\n`), 'codex-env-login', /sets allow_login_shell to something other than false/);
  assert.equal(codexOn('[shell_environment_policy]\ninclude_only = [\n  "*", # all\n]\n').refusal, null, 'a pattern keeping every key passes');
  assert.equal(codexOn('[shell_environment_policy]\ninclude_only = []\n').refusal, null, 'an empty list keeps everything');
  refused(codexOn(`shell_environment_policy.set.MINE = "${secret}"\n`), 'codex-env-shape', /other than under a \[shell_environment_policy\.set\] header \(MINE\)/);
  refused(codexOn('[shell_environment_policy]\nset = { MINE = "1" }\n'), 'codex-env-shape', /\(set\)/);
  refused(codexOn('[[shell_environment_policy.set]]\n'), 'codex-env-shape', /\(set\)/);
  // The whole policy as one inline table: a [set] header after it would make the file invalid TOML.
  refused(codexOn('shell_environment_policy = { inherit = "all" }\n'), 'codex-env-shape', /sets shell_environment_policy as one inline table/);
  for (const bad of ['x = [1,\n', 'x = "open\n', 'x = """\nopen\n', '[tui\n', '= 1\n']) refused(codexOn(bad), 'codex-env-unreadable', /can't follow/);
  for (const v of ['/h/it"s', '/h/a\nb', '/h/\u0007']) refused(codexOn('', {}, new Map(CODEX_WANTED).set('GH_APP_AUTH_CONFIG', v)), 'codex-env-value', /value for GH_APP_AUTH_CONFIG holds a quote or a control character/);
});

// PACT-315 T1: the plan reads config.toml through the TOML parser, as the guard does.
test('PACT-315 claims 2, 7, 19: the plan reads escaped keys, multi-line strings and lists and a ] in a comment as TOML does, reads a __proto__ key as an ordinary key that pollutes nothing, and a refusal holds no value', () => {
  const secret = 'ghp_ownerSecretValue';
  // Claim 2: an escaped key is the key it spells, so the owner's token under it is a conflict, never overwritten.
  const escaped = codexOn(`[shell_environment_policy.set]\n"GH\\u005FTOKEN" = "${secret}"\n`);
  assert.equal(escaped.refusal?.rule, 'codex-env');
  assert.match(escaped.refusal.why, /set\.GH_TOKEN;/);
  // A """ string holding a fake table is a string: the plan writes the real table after it.
  const fake = codexOn(`notes = """\n[shell_environment_policy.set]\nGH_TOKEN = "${secret}"\n"""\n`);
  assert.equal(fake.refusal, null);
  assert.ok(fake.next.endsWith(`"""\n\n[shell_environment_policy.set]\n${TABLE_LINES.join('\n')}\n`), fake.next);
  // A multi-line include_only, and a ] in a comment inside or after a list, read as lists.
  assert.equal(codexOn('[shell_environment_policy]\ninclude_only = [\n  "*", # all ]\n]\n').refusal, null);
  assert.equal(codexOn('[shell_environment_policy]\ninclude_only = ["*"] # ]\n').refusal, null);
  assert.equal(codexOn('[shell_environment_policy]\ninclude_only = [\n  "PATH",\n]\n').refusal?.rule, 'codex-env-include');
  // Claim 7: a refused file's reason is the fixed text alone, never the parser's message or the file's text. A carriage
  // return with no line feed refuses the file, as TOML and Codex's reader do.
  for (const bad of [`leak = "${secret}" x\n`, `[shell_environment_policy.set]\nGH_TOKEN = "${secret}"\nGH_TOKEN = "${secret}"\n`, `[shell_environment_policy.set]\n# note\rGH_TOKEN = "${secret}"\n`]) {
    const r = codexOn(bad);
    assert.equal(r.refusal?.rule, 'codex-env-unreadable', bad);
    assert.equal(r.refusal.why, `${core.CODEX_CONFIG_REL} holds TOML the install can't follow (an unclosed string, bracket or key), so it can't place the gh environment's keys in it.`);
  }
  // Claim 19: a key naming a prototype, at any depth, is an ordinary key: the plan places the table, and
  // Object.prototype is left as it was.
  const protoBefore = Object.getOwnPropertyNames(Object.prototype).sort();
  for (const text of [`__proto__.polluted = "${secret}"\n`, `[__proto__]\npolluted = "${secret}"\n`, `"constructor" = { prototype = { polluted = "${secret}" } }\n`, `[shell_environment_policy.set]\n"prototype" = "${secret}"\n`]) {
    const r = codexOn(text);
    assert.equal(r.refusal, null, text);
    assert.ok(r.next.startsWith(`allow_login_shell = false\n${text}`), r.next);
  }
  assert.deepEqual(Object.getOwnPropertyNames(Object.prototype).sort(), protoBefore);
  assert.equal(({} as any).polluted, undefined);
});

test('PACT-315 claims 4, 8: with no pact packages, the builder, the renderers and install-core load, and the Codex plan refuses codex-env-deps', async t => {
  // The builder kit's code as the install copies it, beside no deps folder.
  const root = join(tempDir(t, 'pact-nodeps-'), 'p');
  for (const rel of BUILDER_KIT.filter(r => r.endsWith('.mjs'))) {
    copyInstalled(rel, join(root, rel));
  }
  const builder = await import(pathToFileURL(join(root, 'builder', 'build.mjs')).href);
  assert.ok(Object.keys(builder).length > 0, 'the builder loads');
  const render = await import(pathToFileURL(join(root, 'gates', 'harness-render.mjs')).href);
  assert.equal(typeof render.renderHarnesses, 'function');
  const lone = await import(pathToFileURL(join(root, 'gates', 'install-core.mjs')).href);
  assert.equal(typeof lone.parseRecord, 'function');
  // The Codex plan is no part of the kit: its module, and those it imports that the kit lacks.
  for (const rel of ['gates/install-codex.mjs', 'gates/install-identity-core.mjs', 'gates/install-json.mjs', 'pact/guard/env-glob.mjs']) {
    assert.ok(!BUILDER_KIT.includes(rel), rel);
    copyInstalled(rel, join(root, rel));
  }
  const codex = await import(pathToFileURL(join(root, 'gates', 'install-codex.mjs')).href);
  // Off with nothing recorded, the plan reads nothing, so it neither loads the parser nor refuses a file Codex can't read.
  assert.deepEqual(codex.codexEnvPlan('x = [\n', { on: false, recorded: {}, wanted: new Map() }), { next: undefined, set: [], drop: [], record: {}, refusal: null });
  const r = codex.codexEnvPlan('model = "x"\n', { on: true, recorded: {}, wanted: CODEX_WANTED });
  assert.equal(r.refusal?.rule, 'codex-env-deps');
  assert.equal(r.next, undefined);
  assert.ok(core.nextFor('codex-env-deps').startsWith('NEXT: run the install again'));
});

// PACT-254 S5.2: the record keeps Codex's entries by key, apart from Claude Code's env.
test('PACT-254 S5.2: the record reads Codex\'s config.toml entries as codexEnv, and Claude Code\'s env keys as identityEnv only', () => {
  const entry = (path, key, value) => ({ harness: path.startsWith('.codex') ? 'codex' : 'claude', path, key, value, sha256: H('a') });
  const rec = core.parseRecord(json({ commit: 'c', files: [], entries: [entry('.codex/config.toml', 'shell_environment_policy.set.PATH', '/p'), entry('.codex/config.toml', 'shell_environment_policy.set.OTHER', 'x'), entry('.claude/settings.json', 'env.PATH', '/q')] }));
  assert.deepEqual(rec.codexEnv, { PATH: '/p' });
  assert.deepEqual(rec.identityEnv, { PATH: '/q' });
  assert.ok(core.isCodexEnvEntry({ path: '.codex/config.toml', key: 'shell_environment_policy.set.PATH' }));
  assert.ok(!core.isCodexEnvEntry({ path: '.claude/settings.json', key: 'shell_environment_policy.set.PATH' }));
});

// #265 C3: the merge takes the pact's retired ask rules out of the live list,
// matched exactly, and leaves the owner's own rules, look-alikes included.
test('the merge drops every retired ask rule, exactly, and keeps the owner\'s own', () => {
  const retired = [...core.RETIRED_ASK];
  const own = ['Bash(git push *)', retired[0].toLowerCase(), `${retired[0]} `];
  const live = core.readSettings(json({ permissions: { ask: [...retired, ...own], defaultMode: 'auto' } }));
  const overlay = core.readSettings(json({ permissions: { defaultMode: 'auto' } }));
  const m = JSON.parse(core.settingsText(core.mergeSettings(live, overlay)));
  assert.deepEqual(m.permissions.ask, [...own].sort());
});

// #265 C3
test('the merge wraps a single live ask value, then drops it if retired, and keeps an emptied list as []', () => {
  const overlay = core.readSettings(json({ permissions: { defaultMode: 'auto' } }));
  const one = r => JSON.parse(core.settingsText(core.mergeSettings(core.readSettings(json({ permissions: { ask: r } })), overlay))).permissions;
  assert.deepEqual(one(core.RETIRED_ASK[0]).ask, []);
  assert.deepEqual(one('Bash(mine)').ask, ['Bash(mine)']);
  assert.equal(Object.hasOwn(JSON.parse(core.settingsText(core.mergeSettings(core.readSettings('{}'), overlay))).permissions, 'ask'), false, 'no ask on either side adds none');
});

// #265 C4: one removal line per retired rule found, printed from the pact's
// constant, and no other line about the ask list.
test('the changes list each retired rule the merge removes, and nothing else about the ask list', () => {
  const retired = [...core.RETIRED_ASK];
  const live = core.readSettings(json({ permissions: { ask: ['Bash(CANARYmine)', retired[1], retired[21]], defaultMode: 'auto' } }));
  const overlay = core.readSettings(json({ permissions: { defaultMode: 'auto' } }));
  const lines = core.settingsChanges(live, overlay);
  assert.deepEqual(lines, ['  - permissions.ask: Bash(*--apply*)', '  - permissions.ask: Bash(*nstall.mjs*\\u005c*)']);
  assert.ok(!lines.join('\n').includes('CANARY'));
});

// #265 C4: the retired rules draw a note; the banned-key and mode warnings stay.
test('the live warnings: banned keys at any depth, retired ask rules, a mode not auto, own keys capped, env names only counted', () => {
  const own = Object.fromEntries(Array.from({ length: 22 }, (_, i) => [`k${String(i).padStart(2, '0')}`, 1]));
  const live = core.readSettings(json({ ...own, enabledPlugins: {}, deep: { x: [{ mcpServers: {} }] }, env: { A: 1, B: 2, P: 3 }, permissions: { ask: ['r1', core.RETIRED_ASK[3], core.RETIRED_ASK[40]], defaultMode: 'plan' } }));
  const overlay = core.readSettings(json({ env: { P: '1' }, permissions: { defaultMode: 'auto' } }));
  const lines = core.liveSettingsLines(live, overlay);
  assert.equal(lines[0], 'WARN: settings.json holds mcpServers, a command-running setting the pact never sets.');
  assert.equal(lines[1], "NOTE: settings.json holds 2 of the pact's retired ask rules; --apply removes them.");
  assert.equal(lines[2], 'WARN: settings.json: permissions.defaultMode is not auto; --apply sets it.');
  assert.match(lines[3], /^NOTE: live keys the pact does not set \(yours, not checked\): deep, enabledPlugins, k00, .* and 4 more$/);
  assert.equal(lines[4], 'NOTE: live env names the pact does not set: 2');
  assert.ok(!core.liveSettingsLines(core.readSettings(json({ permissions: { ask: ['r1'], defaultMode: 'auto' } })), overlay).some(l => l.includes('retired')), 'no note without a retired rule');
});

// #265 C3: a look-alike that differs by an invisible character is the owner's
// rule, not the pact's, so it stays (#110).
test('bad case: a live rule that differs from a retired rule only by an invisible character is kept, not dropped', () => {
  const rule = 'Bash(*nstall.mjs*)';
  assert.ok(core.RETIRED_ASK.includes(rule));
  const overlay = core.readSettings(json({ permissions: { defaultMode: 'auto' } }));
  for (const c of ['\u00ad', '\u200b', '\u2060']) {
    const near = rule.replace('nstall', `ns${c}tall`);
    const live = core.readSettings(json({ permissions: { ask: [near], defaultMode: 'auto' } }));
    assert.deepEqual(JSON.parse(core.settingsText(core.mergeSettings(live, overlay))).permissions.ask, [near], JSON.stringify(c));
    assert.ok(core.guardHolds(live), JSON.stringify(c));
  }
});

// #265 C6
test('the guard after an apply: auto mode, and no retired ask rule left', () => {
  const s = p => core.readSettings(json({ permissions: p }));
  assert.ok(core.guardHolds(s({ defaultMode: 'auto' })), 'no ask list holds');
  assert.ok(core.guardHolds(s({ defaultMode: 'auto', ask: [] })));
  assert.ok(core.guardHolds(s({ defaultMode: 'auto', ask: ['Bash(mine)'] })));
  assert.ok(!core.guardHolds(s({ defaultMode: 'auto', ask: ['Bash(mine)', core.RETIRED_ASK[55]] })), 'a retired rule remains');
  assert.ok(!core.guardHolds(s({ defaultMode: 'auto', ask: 'Bash(mine)' })), 'a non-list ask');
  assert.ok(!core.guardHolds(s({ defaultMode: 'Auto' })));
  assert.ok(!core.guardHolds(core.readSettings('{}')));
  assert.ok(!core.guardHolds(null));
});

// ------------------------------------------------------------ binding and apply (H1, X1)

{
  const base = () => ({ in: json({ renderedHash: H('a'), commit: ID('c') }) });
  const run: Run = t => decided(() => core.checkBinding(JSON.parse(t.in), H('a'), ID('c')));
  const rows: Row[] = [
    { id: 'wrong-hash', plant: rep(H('a'), H('b')), fails: ['hash-mismatch'], why: 'a configuration changed since the dry run' },
    { id: 'first-63', plant: rep(H('a'), 'a'.repeat(63)), fails: ['hash-mismatch'], why: 'a hash cut short' },
    { id: 'digest-length', plant: rep(H('a'), 'a'.repeat(12)), fails: ['hash-mismatch'], why: 'the digest is not the hash' },
    { id: 'capitals', plant: rep(H('a'), 'A'.repeat(64)), fails: ['hash-mismatch'], why: 'compared exactly' },
    { id: 'trailing-space', plant: rep(H('a'), `${H('a')} `), fails: ['hash-mismatch'], why: 'compared exactly' },
    { id: 'empty-hash', plant: rep(H('a'), ''), fails: ['hash-mismatch'], why: 'a hash given is compared even when empty' },
    { id: 'wrong-commit', plant: rep(ID('c'), ID('d')), fails: ['commit-mismatch'], why: 'the clone changed since the dry run' },
    { id: 'short-commit', plant: rep(ID('c'), 'c'.repeat(7)), fails: ['commit-mismatch'], why: 'the full id only' },
  ];
  test('hash and commit binding: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`hash and commit binding: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('hash and commit binding: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

test('the binding: nothing given is nothing compared', () => {
  assert.equal(decided(() => core.checkBinding({ renderedHash: null, commit: null }, H('a'), ID('c'))).code, 0);
});

const applyBase = () => ({ in: json({ configApplies: true, hashGiven: true, drift: false, dirty: false, settingsObject: true }) });
{
  const base = applyBase;
  const run: Run = t => decided(() => core.checkApply(JSON.parse(t.in)));
  const rows: Row[] = [
    { id: 'no-hash-with-config', plant: rep('"hashGiven":true', '"hashGiven":false'), fails: ['apply-needs-hash'], why: 'a configuration applies' },
    { id: 'drift', plant: rep('"drift":false', '"drift":true'), fails: ['apply-drift'], says: /owner's decision/, why: 'live files changed since the last install' },
    { id: 'dirty', plant: rep('"dirty":false', '"dirty":true'), fails: ['apply-dirty'], why: 'the working tree is not clean' },
    { id: 'settings-not-object', plant: rep('"settingsObject":true', '"settingsObject":false'), fails: ['apply-settings'], why: "the guard can't be merged" },
  ];
  test('apply refusals: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`apply refusals: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('apply refusals: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

test('apply: no configuration needs no hash', () => {
  assert.equal(decided(() => core.checkApply({ configApplies: false, hashGiven: false, drift: false, dirty: false, settingsObject: true })).code, 0);
});

// ------------------------------------------------------------ the runner's start and its review (S3, V1)

const workBase = () => ({ in: json({ parentReal: 'C:\\T', tmpReal: 'c:\\t', name: 'pact-install-Ab12', hasGit: false, runnerReal: 'C:\\T\\pact-install-Ab12\\stage\\gates\\install-run.mts', expectedRunnerReal: 'c:\\t\\pact-install-ab12\\stage\\gates\\install-run.mts', fold: true }) });
{
  const base = workBase;
  const run: Run = t => decided(() => core.checkWorkFolder(JSON.parse(t.in)));
  const rows: Row[] = [
    { id: 'not-in-temp', plant: rep('"parentReal":"C:\\\\T"', '"parentReal":"C:\\\\repo"'), fails: ['run-work-folder'], why: 'run from the clone' },
    { id: 'other-name', plant: rep('"name":"pact-install-Ab12"', '"name":"stage"'), fails: ['run-work-folder'], why: 'a folder the bootstrap did not make' },
    { id: 'holds-git', plant: rep('"hasGit":false', '"hasGit":true'), fails: ['run-work-folder'], why: 'a work folder that is a repo' },
    { id: 'runner-elsewhere', plant: rep('"runnerReal":"C:\\\\T', '"runnerReal":"C:\\\\X'), fails: ['run-work-folder'], why: 'the runner is not the stage copy' },
    { id: 'case-on-unix', plant: rep('"fold":true', '"fold":false'), fails: ['run-work-folder'], why: 'case is folded only where the system folds it' },
  ];
  test('runner work folder: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`runner work folder: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('runner work folder: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

{
  const base = () => ({ in: json(['/tmp/pact-install-x', ID('a'), '3', '--', '--apply']) });
  const run: Run = t => decided(() => core.parseRunnerArgs(JSON.parse(t.in)));
  const rows: Row[] = [
    { id: 'no-separator', plant: rep('"--",', ''), fails: ['run-args'], why: "the bootstrap's shape only" },
    { id: 'short-commit', plant: rep(ID('a'), 'a'.repeat(7)), fails: ['run-args'], why: 'a full commit id' },
    { id: 'bad-count', plant: rep('"3"', '"-1"'), fails: ['run-args'], why: 'a count of paths' },
  ];
  test('runner command line: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`runner command line: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('runner command line: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

{
  const base = () => ({ in: json({ lines: [`REVIEW ${H('a')} ${H('d')}`, 'RESULT: pass'], failed: false }) });
  const run: Run = t => decided(() => core.checkReviewLines(JSON.parse(t.in), H('a'), H('d')));
  const rows: Row[] = [
    { id: 'other-hashes', plant: rep(`REVIEW ${H('a')}`, `REVIEW ${H('b')}`), fails: ['review-failed'], why: 'a review module that reports other hashes than this run rendered' },
    { id: 'extra-line', plant: rep('"RESULT: pass"', '"x","RESULT: pass"'), fails: ['review-failed'], why: 'exactly two lines' },
    { id: 'failed', plant: rep('"failed":false', '"failed":true'), fails: ['review-failed'], why: 'both parts of the verdict' },
  ];
  test('review lines: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`review lines: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
  test('review lines: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// ------------------------------------------------------------ printing (control 5, L8) and pinned lists

test('a check line is cleaned, cut and prefixed; at most 400 are shown', () => {
  assert.equal(core.formatCheckLine('a\u001b[31mb\u202ec\u2028d', 'seam-a'), 'seam-a| a?[31mb?c?d');
  assert.equal(core.formatCheckLine('x'.repeat(301), 'r'), `r| ${'x'.repeat(300)}...`);
  const shown = core.showLines(Array.from({ length: 402 }, (_, i) => `l${i}`), 'p');
  assert.equal(shown.length, 401);
  assert.equal(shown.at(-1), 'p| (2 more lines not shown)');
  assert.deepEqual(core.outputLines(['a\nb', '', 'c']), ['a', 'b', 'c']);
  assert.equal(core.formatRule('Bash(\\ \u2013 x)'), 'Bash(\\u005c \\u2013 x)');
});

test('the configuration block: a removed configuration, changed and new files, and warnings, a security-set lens\'s as plain as any (#262)', () => {
  const record = core.parseRecord(json({ commit: 'x', files: ['f'], config: [{ kind: 'user', sha256: H('0') }, { kind: 'block', path: 'gone.md', sha256: H('9') }] }));
  const none = core.parseRenderLines(noneBase().in.split('\n'), { project: false, hash: sha256 });
  assert.deepEqual(core.configBlock(none, H('a'), record), ['  no configuration', '  the last install had a configuration; this install removes it from the rules file']);
  const p = core.parseRenderLines(renderBase().in.split('\n'), { project: false, hash: sha256 });
  const b = core.configBlock(p, H('a'), record);
  assert.equal(b[0], `  user file .pact/config.json: sha256 ${U}, CHANGED since the last install`);
  assert.equal(b[1], `  block file .pact/blocks/a.md: sha256 ${H('e')}, new since the last install`);
  assert.equal(b[2], '  1 block file(s) the last install read are no longer used');
  assert.equal(b.find(l => l.includes('data-lens')), '  WARN: the user configuration sets data-lens to `sonnet`, high effort.');
  const blockChanged = core.configBlock(p, H('a'), core.parseRecord(json({ commit: 'x', files: ['f'], config: [{ kind: 'user', sha256: U }, { kind: 'block', path: 'a.md', sha256: H('9') }] })));
  assert.equal(blockChanged[0], `  user file .pact/config.json: sha256 ${U}, unchanged since the last install`);
  assert.equal(blockChanged[1], `  block file .pact/blocks/a.md: sha256 ${H('e')}, CHANGED since the last install`);
  assert.ok(core.configStale(core.configNow(p), record.config));
  assert.ok(!core.configStale(new Map([['user', H('0')]]), new Map([['user', H('0')]])));
});

// #262 S8, S9; #287 C4, C7: the security-defaults line names each part Scriptorium builds, says whether the configuration changed, and never shows for the moves.
test('the security-defaults line: each part Scriptorium builds alone shows it, a moves edit does not, and it says whether the configuration changed', () => {
  const withEdit = mark => core.parseRenderLines(renderBase().in.replace('EDIT moves', `EDIT ${mark}`).split('\n'), { project: false, hash: sha256 });
  for (const mark of ['tiers', 'sensitive', 'workflow', 'lenses', 'qualities', 'cost-limits']) {
    const line = core.securityDefaultsLine(withEdit(mark), null);
    assert.match(line, new RegExp(`^WARN: SECURITY DEFAULTS: the user configuration edits ${mark}, which changes the pact's security defaults;`));
    assert.doesNotMatch(line, /a\.md|blocks/, 'it names no block file');
  }
  assert.equal(core.securityDefaultsLine(withEdit('moves'), null), null);
  // PACT-155 C5: the sensitive key shows it as an edit to the part does.
  const set = core.parseRenderLines(renderBase().in.replace('COMMANDS ', 'SENSITIVE set\nCOMMANDS ').split('\n'), { project: false, hash: sha256 });
  assert.match(core.securityDefaultsLine(set, null), /^WARN: SECURITY DEFAULTS: the user configuration edits sensitive, which changes the pact's security defaults; read the workflow files' changes in config\.diff before you install\./);
  const p = withEdit('lenses');
  const same = core.parseRecord(json({ commit: 'x', files: ['f'], config: [{ kind: 'user', sha256: U }, { kind: 'block', path: 'a.md', sha256: H('e') }] }));
  const changed = core.parseRecord(json({ commit: 'x', files: ['f'], config: [{ kind: 'user', sha256: U }, { kind: 'block', path: 'a.md', sha256: H('9') }] }));
  assert.match(core.securityDefaultsLine(p, same), / The configuration is unchanged since the last install\.$/);
  assert.match(core.securityDefaultsLine(p, changed), / The configuration CHANGED since the last install\.$/);
});

// PACT-374 C6, C7: the lines on the sensitive-work list, one bad case per family, and what the dry run says of them.
test('the sensitive-work list: its lines need the key or an edit, a file is reported once and from the commit, and each warning names its way out', () => {
  const S = [`SHIPPED-WORKFLOW website ${H('1')} ${H('2')}`, 'SENSITIVE-KEPT inline', 'SENSITIVE-KEPT workflow mine', 'SENSITIVE-ROUTE unshown'];
  const text = ({ key = 'SENSITIVE set\n', shipped = S[0], rest = S.slice(1).join('\n') } = {}) =>
    renderBase().in.replace('COMMANDS ', `${key}${rest}\nCOMMANDS `).replace('RESULT', `${shipped}\nRESULT`);
  const fails = over => decided(() => core.parseRenderLines(text(over).split('\n'), { project: false, hash: sha256 })).fails;
  const p = core.parseRenderLines(text().split('\n'), { project: false, hash: sha256 });
  assert.deepEqual(p.shippedWorkflows, [{ id: 'website', sourceSha256: H('1'), renderedSha256: H('2') }]);
  assert.deepEqual(fails({ key: '' }), ['render-sensitive']);
  assert.deepEqual(fails({ shipped: `${S[0]}\n${S[0]}` }), ['render-workflow-twice']);
  assert.doesNotThrow(() => core.checkShippedWorkflow(p.shippedWorkflows[0], H('1')));
  for (const committed of [H('3'), undefined]) assert.deepEqual(decided(() => core.checkShippedWorkflow(p.shippedWorkflows[0], committed)).fails, ['workflow-source-hash']);

  const block = core.configBlock(p, H('9'), null);
  assert.ok(block.includes(`  the sensitive-work list changes the shipped workflow playbook website: sha256 ${H('2')}`), block.join('\n'));
  for (const warn of [/don't reach the inline stage table, workflow playbook mine:/, /sets a plan, build or stage that the Software Delivery playbook's stage table doesn't show/]) {
    const at = block.findIndex(l => /^ {2}WARN: /.test(l) && warn.test(l));
    assert.ok(at >= 0, block.join('\n'));
    assert.match(block[at + 1], /^ {2}NEXT: /);
  }
});

// #262: an agent setting never shows the security-defaults line; a person may run any agent on any model.
test('the security-defaults line: a security-set lens off its default alone does not show it, and does not change the parts\' line', () => {
  const lines = (from, to) => core.parseRenderLines(renderBase().in.replace(from, to).split('\n'), { project: false, hash: sha256 });
  assert.match(core.securityDefaultsLine(lines('EDIT moves', 'EDIT tiers'), null), /^WARN: SECURITY DEFAULTS: the user configuration edits tiers, which changes the pact's security defaults; read tiers in the work file before you install\. No install is recorded to compare with\.$/);
});

// #287 C7 (seam 3): the home note line. The shipped cost rows reach a lens only through a quality's Enough, so a
// Qualities edit whose table has no Enough column gets a note; no edit, a shipped table or an Enough column gets none.
test('the Enough note: a Qualities edit with no Enough column shows it; the shipped table, an Enough column and other edits do not', () => {
  const withEdit = mark => core.parseRenderLines(renderBase().in.replace('EDIT moves', `EDIT ${mark}`).split('\n'), { project: false, hash: sha256 });
  const old = '| Quality | Measure | Lens |\n| --- | --- | --- |\n| Functional suitability | the acceptance claims | `behaviour-lens` |\n';
  const note = core.enoughNoteLine(withEdit('qualities'), old);
  assert.match(note, /^NOTE: the user configuration edits qualities, and its table has no Enough column, so the Cost limits limit the review itself rather than any quality's lenses;/);
  const shipped = readFileSync(join(REPO, 'pact', 'rules.md'), 'utf8');
  assert.equal(core.enoughNoteLine(withEdit('qualities'), shipped), null, 'the shipped table has the column');
  assert.equal(core.enoughNoteLine(withEdit('qualities'), `${old}| Quality | Measure | Lens | Enough |\n`), null);
  assert.equal(core.enoughNoteLine(withEdit('lenses'), old), null, 'an edit to another part');
  assert.equal(core.enoughNoteLine(withEdit('moves'), old), null);
  assert.equal(core.enoughNoteLine(withEdit('qualities'), `${old}\nProse that says | Enough | in a sentence.\n`), note, 'prose is no column header');
  assert.equal(core.enoughNoteLine(withEdit('qualities'), '| Quality | Enough | Measure | Lens |\n'), null, 'the column in any position');
  assert.equal(core.enoughNoteLine(withEdit('qualities'), '| Quality | Measure | Lens | Enough | \n'), null, 'a trailing space after the last bar');
  assert.equal(core.enoughNoteLine(withEdit('qualities'), `${old}| Stage | Enough |\n`), note, 'another table that ends in Enough is not the Qualities table');
});

// ------------------------------------------------------------ the usage-pause switch (PACT-152 C12)

// PACT-152 C12: the hook installs while either usage line is set, and its own script and run.mjs follow the switch.
test('the usage switch is on while either line is set, and lists usage-pause.mjs with run.mjs', () => {
  const parse = text => core.parseRenderLines(text.split('\n'), { project: false, hash: sha256 });
  const withValues = (...lines) => parse(renderBase().in.replace(/^VALUE usage-pause[^\n]*\n/gm, '').replace('RESULT', `${lines.map(l => `${l}\n`).join('')}RESULT`));
  assert.equal(core.usageOn(withValues()), true, 'no line: usage-pause keeps its default');
  assert.equal(core.usageOn(withValues('VALUE usage-pause 90')), true);
  assert.equal(core.usageOn(withValues('VALUE usage-pause off')), false, 'the weekly line off, no session line');
  assert.equal(core.usageOn(withValues('VALUE usage-pause off', 'VALUE usage-pause-session 80')), true, 'the session line alone');
  const staged = ['pact/rules.md', 'pact/hooks/compact-handoff.mjs', 'pact/hooks/run.mjs', 'pact/hooks/usage-pause.mjs'];
  const run = ['pact/hooks/run.mjs', '.pact/hooks/run.mjs'];
  const hooks = (compact, usage) => core.expectedCopySet(staged, [], [], compact, [CLAUDE], false, false, usage).filter(([rel]) => rel.startsWith('pact/hooks/'));
  assert.deepEqual(hooks(false, true), [run, ['pact/hooks/usage-pause.mjs', '.pact/hooks/usage-pause.mjs']]);
  assert.deepEqual(hooks(true, false), [['pact/hooks/compact-handoff.mjs', '.pact/hooks/compact-handoff.mjs'], run]);
  assert.deepEqual(hooks(false, false), []);
  // The hook's weekly line when the configuration sets none is the default.
  assert.deepEqual(core.usageLines(withValues()), { weekly: '75', session: 'off' });
  assert.deepEqual(core.usageLines(withValues('VALUE usage-pause off', 'VALUE usage-pause-session 80')), { weekly: 'off', session: '80' });
});

// ------------------------------------------------------------ the agent-identity switch (#603, S7; C5)

// #603 C5: the switch parses as on or off, a project render refuses it, and it puts no tool on the TOOLS line (PACT-287 S3.D12).
// #PACT-232 C1: the password manager's VALUE line is read, a third value is not.
test('the renderer lines: VALUE password-manager takes proton-pass or 1password, and no other value', () => {
  const parse = text => core.parseRenderLines(text.split('\n'), { project: false, hash: sha256 });
  assert.equal(parse(renderBase().in.replace('RESULT', 'VALUE password-manager 1password\nRESULT')).values.get('password-manager'), '1password');
  assert.equal(parse(renderBase().in).values.has('password-manager'), false, 'no line, no value');
  assert.equal(decided(() => parse(renderBase().in.replace('RESULT', 'VALUE password-manager bitwarden\nRESULT'))).fails[0], 'render-unknown-line');
});

test('the renderer lines: the identity switch is on only for VALUE agent-identity on, and no TOOLS line may name gh-app', () => {
  const parse = text => core.parseRenderLines(text.split('\n'), { project: false, hash: sha256 });
  const on = renderBase().in.replace('RESULT', 'VALUE agent-identity on\nRESULT');
  assert.equal(core.identitySwitchOn(parse(renderBase().in)), false, 'no line');
  assert.equal(core.identitySwitchOn(parse(renderBase().in.replace('RESULT', 'VALUE agent-identity off\nRESULT'))), false);
  assert.equal(core.identitySwitchOn(parse(on)), true);
  assert.deepEqual(parse(on).tools, ['poster']);
  assert.equal(decided(() => parse(on.replace('TOOLS poster', 'TOOLS poster,gh-app'))).fails[0], 'render-unknown-line', 'gh-app is no pact tool');
  assert.equal(decided(() => parse(on.replace('VALUE agent-identity on', 'VALUE agent-identity yes'))).fails[0], 'render-unknown-line');
  assert.throws(() => core.parseProjectRenderLines(projRenderBase().in.replace('VALUE usage-pause 60', 'VALUE agent-identity on').split('\n'), sha256), (e: any) => e.rule === 'project-render-unknown-line');
});

// #603 C5: the install owns two env keys, records them, and removes only a key whose live value is the recorded one.
test('the identity env plan: sets the keys, never overwrites the owner\'s, and drops only a recorded key still at its recorded value', () => {
  const all = core.identityEnvWanted('C:\\Users\\u', 'claude');
  assert.deepEqual([...all].slice(0, 2), [['GIT_CONFIG_GLOBAL', 'C:/Users/u/.pact/gh-app-claude.gitconfig'], ['GIT_TERMINAL_PROMPT', '0']]);
  const wanted = new Map([...all].slice(0, 2));
  const live = env => new Map(env === undefined ? [] : [['env', new Map(Object.entries(env))]]);
  const on = core.identityEnvPlan(live({ KEEP: '1' }), true, {}, wanted);
  assert.deepEqual([...on.set], [...wanted]);
  assert.deepEqual(on.record, Object.fromEntries(wanted));
  assert.deepEqual(on.conflicts, []);
  // Already set by the install: nothing to set, still recorded.
  const again = core.identityEnvPlan(live({ ...Object.fromEntries(wanted) }), true, Object.fromEntries(wanted), wanted);
  assert.equal(again.set.size, 0);
  assert.deepEqual(again.record, Object.fromEntries(wanted));
  // The owner's own value, equal or not, is a conflict, and is neither set nor recorded.
  for (const own of [{ GIT_TERMINAL_PROMPT: '1' }, { GIT_TERMINAL_PROMPT: '0' }, { GIT_CONFIG_GLOBAL: 'D:/mine' }]) {
    const p = core.identityEnvPlan(live(own), true, {}, wanted);
    assert.deepEqual(p.conflicts, Object.keys(own), JSON.stringify(own));
    assert.ok(!Object.keys(own).some(k => Object.hasOwn(p.record, k) || p.set.has(k)));
  }
  // A recorded key the owner has since changed is theirs: conflict on, kept off.
  const moved = { GIT_CONFIG_GLOBAL: 'D:/moved', GIT_TERMINAL_PROMPT: '0' };
  assert.deepEqual(core.identityEnvPlan(live(moved), true, Object.fromEntries(wanted), wanted).conflicts, ['GIT_CONFIG_GLOBAL']);
  const off = core.identityEnvPlan(live(moved), false, Object.fromEntries(wanted), wanted);
  assert.deepEqual(off.drop, ['GIT_TERMINAL_PROMPT']);
  assert.deepEqual(off.record, {});
  // Off with no record drops nothing, whatever is live.
  assert.deepEqual(core.identityEnvPlan(live(Object.fromEntries(wanted)), false, {}, wanted).drop, []);
});

// #603 C5: merging puts the keys in beside the owner's, takes them out again, and an emptied env goes with them.
test('the identity env merge keeps the owner\'s env keys, and removes an env the switch emptied', () => {
  const wanted = new Map([...core.identityEnvWanted('/h', 'claude')].slice(0, 2));
  const own = () => new Map([['env', new Map([['KEEP', '1']])]]);
  const plan = core.identityEnvPlan(own(), true, {}, wanted);
  const merged = core.mergeSettings(own(), new Map(), undefined, undefined, undefined, plan);
  assert.deepEqual([...merged.get('env')], [['KEEP', '1'], ...wanted]);
  const out = core.mergeSettings(merged, new Map(), undefined, undefined, undefined, core.identityEnvPlan(merged, false, plan.record, wanted));
  assert.deepEqual([...out.get('env')], [['KEEP', '1']]);
  const only = core.mergeSettings(new Map(), new Map(), undefined, undefined, undefined, plan);
  const gone = core.mergeSettings(only, new Map(), undefined, undefined, undefined, core.identityEnvPlan(only, false, plan.record, wanted));
  assert.equal(gone.has('env'), false);
  assert.deepEqual(core.settingsChanges(new Map(), new Map(), undefined, undefined, plan), ['  set env.GIT_CONFIG_GLOBAL (the agent gitconfig)', '  set env.GIT_TERMINAL_PROMPT = 0']);
});

// #603 C5: the record holds the two keys while the switch is on, and nothing else it holds is read as one of them.
test('the identity keys are read from the record\'s entries, others are ignored, and a malformed entries list refuses', () => {
  const base = { commit: ID('a'), digest: null, harnesses: [], userHash: null, blockHashes: new Map(), files: new Map(), entries: [], gateNow: new Map() };
  assert.deepEqual(core.parseRecord(core.recordText(base)).identityEnv, {});
  const entry = (key, value) => ({ harness: 'claude', path: '.claude/settings.json', key, value, sha256: H('3') });
  const kept = { GIT_CONFIG_GLOBAL: 'C:/x', GIT_TERMINAL_PROMPT: '0' };
  assert.deepEqual(core.parseRecord(core.recordText({ ...base, entries: Object.entries(kept).map(([k, v]) => entry(`env.${k}`, v)) })).identityEnv, kept);
  const doc = entries => json({ commit: ID('a'), files: [{ path: 'x', sha256: H('3') }], entries });
  // Another env key, or a value that is no string, never reaches identityEnv.
  for (const other of [entry('env.NODE_ENV', 'x'), entry('env.GIT_CONFIG_GLOBAL', 1)]) assert.deepEqual(core.parseRecord(doc([other])).identityEnv, {}, JSON.stringify(other));
  for (const bad of [{ GIT_CONFIG_GLOBAL: 'x' }, ['GIT_CONFIG_GLOBAL'], 'x', [{ key: 'env.GIT_CONFIG_GLOBAL', value: 'x' }]]) assert.equal(decided(() => core.parseRecord(doc(bad))).fails[0], 'record-not-pact', JSON.stringify(bad));
});

const APP = { app_id: 2000001, slug: 'example-owner-claude', bot_login: 'example-owner-claude[bot]', bot_id: 3000001 };
const pinJson = (apps: Record<string, any> = { claude: APP }, owner: { login: string, id?: number } = { login: 'example-owner', id: 1000001 }) => json({ owner, apps });

// #603 C5, #PACT-122 #PACT-119 C8: strict pin parsing matches the runtime validator, rejecting BOM, bad logins, zero/negative ids, uppercase slugs, and unknown or malformed provider apps.
test('the identity pin read takes the exact pin shape, and nothing looser', () => {
  const owner = { login: 'example-owner', id: 1000001 };
  const codex = { app_id: 2000002, slug: 'o-codex', bot_login: 'o-codex[bot]', bot_id: 3000002 };
  for (const apps of [{ claude: APP }, { codex }, { claude: APP, codex }]) assert.deepEqual(core.identityPin(pinJson(apps)), { owner, apps });
  // PACT-418 claim 8: a person beside the owner reads, in the owner's shape and no other.
  const withPerson = person => json({ owner, person, apps: { claude: APP } });
  const person = { login: 'jo', id: 1000002 };
  for (const good of [person, { ...person, login: 'jo-b_corp' }, { ...person, login: 'jo_eightchr' }]) assert.deepEqual(core.identityPin(withPerson(good)), { owner, person: good, apps: { claude: APP } });
  for (const bad of [null, 'jo', { login: 'jo' }, { ...person, id: '1000002' }, { ...person, login: 'bad login' }, { ...person, login: 'jo_co' }, { ...person, login: 'jo_ninechars' }, { ...person, login: 'jo--b_corp' }, { login: 'jo_corp' }, { ...person, type: 'User' }]) assert.equal(core.identityPin(withPerson(bad)), null, JSON.stringify(bad));
  for (const [name, text] of [
    ['not json', '{'],
    ['bom before json', `\ufeff${pinJson()}`],
    ['an extra field on the app', pinJson({ claude: { ...APP, extra: 1 } })],
    ['a missing field', pinJson({ claude: { app_id: 1, slug: 'a', bot_login: 'a[bot]' } })],
    ['a bot login that is not the slug', pinJson({ claude: { ...APP, bot_login: 'other[bot]' } })],
    ['a string id', pinJson({ claude: { ...APP, bot_id: '3000001' } })],
    ['an extra top key', json({ owner: { login: 'o', id: 1 }, apps: { claude: APP }, more: 1 })],
    ['an owner with no id', pinJson({ claude: APP }, { login: 'o' })],
    ['an owner login starting with hyphen', pinJson({ claude: APP }, { login: '-owner', id: 1 })],
    ['an owner login only a person may have', pinJson({ claude: APP }, { login: 'jo_corp', id: 1 })],
    ['zero owner id', pinJson({ claude: APP }, { login: 'owner', id: 0 })],
    ['an array for apps', json({ owner: { login: 'o', id: 1 }, apps: [APP] })],
    ['null apps', json({ owner: { login: 'o', id: 1 }, apps: null })],
    ['a slug with a space', pinJson({ claude: { ...APP, slug: 'a b', bot_login: 'a b[bot]' } })],
    ['an uppercase slug', pinJson({ claude: { ...APP, slug: 'Example-App', bot_login: 'Example-App[bot]' } })],
    ['unknown provider key in apps', pinJson({ claude: APP, gemini: { app_id: 2, slug: 'g-app', bot_login: 'g-app[bot]', bot_id: 3 } })],
    ['malformed sibling provider app', pinJson({ claude: APP, codex: { ...APP, bot_id: -5 } })],
    ['a zero app id', pinJson({ claude: { ...APP, app_id: 0 } })],
    ['a negative bot id', pinJson({ claude: { ...APP, bot_id: -1 } })],
    ['a string app id', pinJson({ claude: { ...APP, app_id: '2000001' } })],
  ]) assert.equal(core.identityPin(text), null, name);
});

// #603 C5, PACT-287: a home folder with a line break can't be written into the gitconfig, so the install refuses it.
test('the install\'s gitconfig text refuses a home folder with a line break', () => {
  for (const bad of ['\n', '\r', '\0']) assert.throws(() => core.identityGitconfigText({ userHome: `/home/a${bad}b`, binary: '/usr/local/bin/gh-app-auth', app: APP, xdg: false }), /line break/, JSON.stringify(bad));
});

// PACT-287: the split keeps the owner's lines below the marker; a file with no marker has none.
test('the identity gitconfig split finds the owner\'s lines below the marker, and none without one', () => {
  const want = core.identityGitconfigText({ userHome: 'C:\\Users\\e', binary: 'C:\\x\\gh-app-auth.exe', app: APP, xdg: false });
  assert.ok(want.endsWith(`\n${core.IDENTITY_OWNER_MARKER}\n`));
  assert.deepEqual(core.identityGitconfigSplit(`${want}[alias]\n\tco = checkout\n`), { pact: want, owner: '[alias]\n\tco = checkout\n', marked: true });
  // PACT-446: converted to CRLF, the owner's lines are still found.
  assert.deepEqual(core.identityGitconfigSplit(`${want}[alias]\n\tco = checkout\n`.replaceAll('\n', '\r\n')), { pact: want, owner: '[alias]\n\tco = checkout\n', marked: true });
  assert.equal(core.identityGitconfigSplit('[user]\n\tname = x\n').marked, false);
  assert.equal(core.identityGitconfigSplit('[user]\n\tname = x\n').owner, '');
});

// ------------------------------------------------------------ #PACT-122 #PACT-119 C8, C12

// Bad cases for the command path check inside claudeGuardHookEntry.
{
  const base = () => ({ script: '/home/user/.pact/guard/claude.mjs', platform: 'linux', systemRoot: null });
  const win = (patch) => () => ({ script: 'C:\\Users\\user\\.pact\\guard\\claude.mjs', platform: 'win32', systemRoot: 'C:\\WINDOWS', ...patch });
  const run: Run = t => decided(() => core.claudeGuardHookEntry(t));
  const rows: Row[] = [
    { id: 'posix-relative', plant: set('guard/claude.mjs', 'script'), fails: ['hook-command-path'], why: 'relative POSIX paths fail' },
    { id: 'posix-dot-rel', plant: set('.pact/guard/claude.mjs', 'script'), fails: ['hook-command-path'], why: 'leading-dot relative paths fail' },
    { id: 'posix-ctrl', plant: rep('user', 'user\n', 'script'), fails: ['hook-command-path'], why: 'control chars fail' },
    { id: 'posix-node-relative', plant: set('usr/bin/node', 'node'), fails: ['hook-command-path'], why: 'PACT-260: a Node named by a relative path fails' },
    { id: 'win-relative', plant: win({ script: '.pact\\guard\\claude.mjs' }), fails: ['hook-command-path'], why: 'relative Windows paths fail' },
    { id: 'win-ampersand', plant: win({ script: 'C:\\Users\\user&me\\.pact\\guard\\claude.mjs' }), fails: ['hook-command-path'], why: 'shell metacharacters fail' },
    { id: 'win-unquoted-semi', plant: win({ script: 'C:\\Users\\a;b\\.pact\\guard\\claude.mjs' }), fails: ['hook-command-path'], why: 'unquoted cmd separator without spaces fails' },
    { id: 'win-bad-sysroot', plant: win({ systemRoot: 'C:\\Win dows' }), fails: ['hook-command-path'], why: 'unexpected system root character fails' },
  ];
  test('hook command path entry: base passes', async t => {
    assertPasses(await run(base(), t));
    assertPasses(await run(win({})(), t));
  });
  for (const r of rows) test(`hook command path entry: ${r.id}`, async t => assertFails(await run(r.plant(base())), r.fails, r.says));
  test('hook command path entry: base passes after the rows', async t => {
    assertPasses(await run(base(), t));
    assertPasses(await run(win({})(), t));
  });
}

// Bad cases for the structural hooks object check when adding the hardened entry.
{
  const want = core.claudeGuardHookEntry({ script: '/home/user/.pact/guard/claude.mjs', platform: 'linux', systemRoot: null });
  const base = () => ({ in: json({ hooks: { PreToolUse: [], PostCompact: [] } }) });
  const run: Run = t => decided(() => core.claudeGuardPlan(core.readSettings(t.in), want, { key: '/home/user/.pact/guard/claude.mjs', platform: 'linux' }));
  const rows: Row[] = [
    { id: 'hooks-array', plant: set(json({ hooks: [] })), fails: ['hooks-shape'], says: /hooks is not a JSON object/, why: 'array hooks root refuses' },
    { id: 'hooks-string', plant: set(json({ hooks: 'bad' })), fails: ['hooks-shape'], says: /hooks is not a JSON object/, why: 'scalar hooks root refuses' },
    { id: 'pretooluse-object', plant: set(json({ hooks: { PreToolUse: {} } })), fails: ['hooks-shape'], says: /hooks\.PreToolUse is not a list/, why: 'object PreToolUse refuses' },
    { id: 'pretooluse-string', plant: set(json({ hooks: { PreToolUse: 'echo hi' } })), fails: ['hooks-shape'], says: /hooks\.PreToolUse is not a list/, why: 'scalar PreToolUse refuses' },
  ];
  test('hardened hook shape check: base passes', async t => assertPasses(await run(base(), t)));
  for (const r of rows) test(`hardened hook shape check: ${r.id}`, async t => assertFails(await run(r.plant(base())), r.fails, r.says));
  test('hardened hook shape check: base passes after the rows', async t => assertPasses(await run(base(), t)));
}

// #PACT-122 #PACT-119 C8: exact entry shapes on Windows and POSIX, matcher matching, in-place updates preserving owner hooks, and clean removal.
test('hardened hook entry shapes, planner transitions, and live settings checks behave cleanly across platforms', () => {
  const posix = core.claudeGuardHookEntry({ script: '/home/u/.pact/guard/claude.mjs', platform: 'linux', systemRoot: null });
  assert.deepEqual(JSON.parse(core.settingsText(posix)), { type: 'command', command: '/usr/bin/env', args: ['-u', 'NODE_OPTIONS', 'node', '/home/u/.pact/guard/claude.mjs'], timeout: 15, onFailure: 'block' });
  const win = core.claudeGuardHookEntry({ script: 'C:\\Users\\u\\.pact\\guard\\claude.mjs', platform: 'win32', systemRoot: 'c:\\WINDOWS\\' });
  assert.deepEqual(JSON.parse(core.settingsText(win)), { type: 'command', command: 'C:\\Windows\\System32\\cmd.exe', args: ['/d', '/c', 'call', 'C:\\Users\\u\\.pact\\guard\\claude.cmd'], timeout: 15, onFailure: 'block' });

  const posixKey = '/home/u/.pact/guard/claude.mjs';
  const winKey = 'c:/users/u/.pact/guard/claude.cmd';
  assert.equal(core.isClaudeGuardHook(posix, posixKey, 'linux'), true);
  assert.equal(core.isClaudeGuardHook(win, winKey, 'win32'), true);
  assert.equal(core.isClaudeGuardHook(win, 'C:/Users/U/.pact/guard/claude.cmd', 'win32', 'C:\\Windows\\System32\\cmd.exe'), false, 'raw unnormalized key does not match folded winKey');
  assert.equal(core.isClaudeGuardHook(core.readSettings(json({ type: 'command', command: '/usr/bin/env', args: ['-u', 'NODE_OPTIONS', 'node', posixKey], timeout: 10 })), posixKey, 'linux'), false);
  assert.equal(core.isClaudeGuardHook(core.readSettings(json({ type: 'command', command: '/bin/env', args: ['-u', 'NODE_OPTIONS', 'node', posixKey], timeout: 15 })), posixKey, 'linux'), false);
  // PACT-260: with Claude Code's gh environment off Windows, the entry names the install's Node, and an apply finds the old entry and updates it in place.
  const named = core.claudeGuardHookEntry({ script: posixKey, platform: 'linux', systemRoot: null, node: '/opt/n/bin/node' });
  assert.deepEqual(JSON.parse(core.settingsText(named)).args, ['-u', 'NODE_OPTIONS', '/opt/n/bin/node', posixKey]);
  assert.equal(core.isClaudeGuardHook(named, posixKey, 'linux'), true);
  const toNamed = core.claudeGuardPlan(core.readSettings(json({ hooks: { PreToolUse: [{ matcher: core.CLAUDE_GUARD_MATCHER, hooks: [JSON.parse(core.settingsText(posix))] }] } })), named, { key: posixKey, platform: 'linux' });
  assert.equal(toNamed.op, 'updated');
  assert.equal(core.isClaudeGuardHook(core.readSettings(json({ type: 'command', command: '/usr/bin/env', args: ['-u', 'NODE_OPTIONS', '/usr/bin/python', posixKey], timeout: 15 })), posixKey, 'linux'), false, 'a program other than node');
  assert.deepEqual(JSON.parse(core.settingsText(toNamed.hooks)).PreToolUse, [{ matcher: core.CLAUDE_GUARD_MATCHER, hooks: [JSON.parse(core.settingsText(named))] }]);

  const userHook = { type: 'command', command: 'echo mine', timeout: 5 };
  const liveWithUser = core.readSettings(json({ hooks: { PreToolUse: [{ matcher: 'Edit', hooks: [userHook] }] } }));
  const added = core.claudeGuardPlan(liveWithUser, posix, { key: posixKey, platform: 'linux' });
  assert.equal(added.op, 'added');
  const afterAdd = new Map([['hooks', added.hooks]]);
  assert.equal(added.hooks.get('PreToolUse').length, 2);
  assert.equal(core.claudeGuardPlan(afterAdd, posix, { key: posixKey, platform: 'linux' }).op, null, 'idempotent on second pass');

  // A shared group holding both a user hook and our hook under a wrong matcher splits our hook out to the canonical matcher and keeps the user hook.
  const sharedWrongMatcher = core.readSettings(json({
    hooks: {
      PreToolUse: [{ matcher: 'Bash', hooks: [userHook, JSON.parse(core.settingsText(posix))] }],
    },
  }));
  const fixed = core.claudeGuardPlan(sharedWrongMatcher, posix, { key: posixKey, platform: 'linux' });
  assert.equal(fixed.op, 'updated');
  const preList = fixed.hooks.get('PreToolUse');
  assert.equal(preList.length, 2);
  assert.equal(preList[0].get('matcher'), 'Bash');
  assert.deepEqual(preList[0].get('hooks').map(h => JSON.parse(core.settingsText(h))), [userHook]);
  assert.equal(preList[1].get('matcher'), 'Bash|PowerShell|Agent');

  // #PACT-139 C3: an older install's entry, alone under the matcher without Agent, moves to the new one in place.
  const ours = JSON.parse(core.settingsText(posix));
  const older = core.readSettings(json({ hooks: { PreToolUse: [{ matcher: 'Bash|PowerShell', hooks: [ours] }, { matcher: 'Edit', hooks: [userHook] }] } }));
  const renamed = core.claudeGuardPlan(older, posix, { key: posixKey, platform: 'linux' });
  assert.equal(renamed.op, 'updated');
  assert.deepEqual(JSON.parse(core.settingsText(renamed.hooks)).PreToolUse, [{ matcher: 'Bash|PowerShell|Agent', hooks: [ours] }, { matcher: 'Edit', hooks: [userHook] }]);

  // PACT-356: an entry with no onFailure, as older installs wrote it, or with another one is the pact's: updated in place, and removed.
  for (const onFailure of [undefined, 'continue']) {
    const was = core.readSettings(json({ hooks: { PreToolUse: [{ matcher: core.CLAUDE_GUARD_MATCHER, hooks: [{ ...ours, onFailure }] }] } }));
    const closed = core.claudeGuardPlan(was, posix, { key: posixKey, platform: 'linux' });
    assert.equal(closed.op, 'updated');
    assert.deepEqual(JSON.parse(core.settingsText(closed.hooks)).PreToolUse, [{ matcher: core.CLAUDE_GUARD_MATCHER, hooks: [ours] }]);
    assert.deepEqual(core.claudeGuardPlan(was, null, { key: posixKey, platform: 'linux' }), { hooks: undefined, op: 'removed' });
  }

  // Removal drops only our hook and removes the root hooks map if nothing remains.
  const removed = core.claudeGuardPlan(new Map([['hooks', fixed.hooks]]), null, { key: posixKey, platform: 'linux', command: '/usr/bin/env' });
  assert.equal(removed.op, 'removed');
  assert.equal(removed.hooks.get('PreToolUse').length, 1);
  const removedOnly = core.claudeGuardPlan(afterAdd, null, { key: posixKey, platform: 'linux', command: '/usr/bin/env' });
  assert.equal(removedOnly.op, 'removed');
  assert.equal(removedOnly.hooks.get('PreToolUse').length, 1);
  const pureOurs = core.readSettings(json({ hooks: { PreToolUse: [{ matcher: 'Bash|PowerShell|Agent', hooks: [JSON.parse(core.settingsText(posix))] }] } }));
  assert.deepEqual(core.claudeGuardPlan(pureOurs, null, { key: posixKey, platform: 'linux', command: '/usr/bin/env' }), { hooks: undefined, op: 'removed' });

  // Merge, settings entries, drift, and live warnings handle the hardened hook independently of auto-compact-window.
  const overlay = core.readSettings(json({ permissions: { defaultMode: 'auto' } }));
  const claudeGroup = core.readSettings(json({ matcher: 'Bash|PowerShell|Agent', hooks: [JSON.parse(core.settingsText(posix))] }));
  const guardOpts = { entry: posix, key: posixKey, platform: 'linux', command: '/usr/bin/env' };
  const mergedNoCompact = core.mergeSettings(new Map(), overlay, undefined, { window: 0, scripts: { run: '/h/run.mjs', handoff: '/h/c.mjs', usage: '/h/u.mjs' }, recorded: null, platform: 'linux' }, undefined, undefined, [], guardOpts);
  assert.equal(mergedNoCompact.has('autoCompactWindow'), false);
  assert.equal(mergedNoCompact.get('hooks').get('PreToolUse').length, 1);

  const entries = core.settingsEntries({ harness: 'claude', path: '.claude/settings.json', merged: mergedNoCompact, deny: [], ask: [], identityEnv: {}, window: 0, hooks: new Map(), hash: sha256, overlayKeys: [], claudeGuard: claudeGroup });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].key, 'hooks.PreToolUse');
  assert.deepEqual(core.entryDrift(entries, mergedNoCompact), []);
  // Adding a sibling user hook inside the same group passes drift, whereas changing the matcher drifts.
  const withSibling = core.readSettings(json({ hooks: { PreToolUse: [{ matcher: 'Bash|PowerShell|Agent', hooks: [userHook, JSON.parse(core.settingsText(posix))] }] } }));
  assert.deepEqual(core.entryDrift(entries, withSibling), []);
  const wrongMatcherLive = core.readSettings(json({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [JSON.parse(core.settingsText(posix))] }] } }));
  assert.equal(core.entryDrift(entries, wrongMatcherLive).length, 1);

  assert.equal(core.liveSettingsLines(mergedNoCompact, overlay, { window: 0, scripts: { run: '/h/run.mjs', handoff: '/h/c.mjs', usage: '/h/u.mjs' }, recorded: null, platform: 'linux' }, { key: posixKey, platform: 'linux', command: '/usr/bin/env' }).some(l => l.includes('did not install')), false);
  assert.equal(core.liveSettingsLines(mergedNoCompact, overlay, { window: 0, scripts: { run: '/h/run.mjs', handoff: '/h/c.mjs', usage: '/h/u.mjs' }, recorded: null, platform: 'linux' }, null).some(l => l.includes('did not install: PreToolUse')), true);
  assert.equal(core.liveSettingsLines(withSibling, overlay, { window: 0, scripts: { run: '/h/run.mjs', handoff: '/h/c.mjs', usage: '/h/u.mjs' }, recorded: null, platform: 'linux' }, { key: posixKey, platform: 'linux', command: '/usr/bin/env' }).some(l => l.includes('did not install: PreToolUse')), true);
});

// #PACT-122 #PACT-119 C8: harness selection flags, copy set guard inclusion, rules table shape, and guard summary formatting.
test('harness guard flags, guard copy set, guard table payload, and summary line cover identity combinations', () => {
  const codex = { id: 'codex', rules: { path: '.codex/AGENTS.md' }, hooks: { file: '.codex/hooks.json', format: 'codex' } };
  assert.equal(core.harnessArg([CLAUDE], { guard: false, claudeGuard: false }), 'claude:rules+agents+commands');
  assert.equal(core.harnessArg([CLAUDE], { guard: false, claudeGuard: true }), 'claude:rules+agents+commands+guard');
  assert.equal(core.harnessArg([CLAUDE, codex], { guard: true, claudeGuard: true }), 'claude:rules+agents+commands+guard,codex:rules+guard');
  assert.equal(core.harnessArg([CLAUDE, codex], { guard: true, claudeGuard: false }), 'claude:rules+agents+commands,codex:rules+guard');

  const guardStaged = ['pact/rules.md', 'pact/guard/guard.mjs', 'pact/guard/env-glob.mjs', 'pact/guard/github-commands.mjs', 'pact/guard/claude.mjs', 'pact/guard/codex.mjs', 'pact/guard/antigravity.mjs'];
  assert.equal(core.expectedCopySet(guardStaged, [], [], false, [CLAUDE], false, false).some(([rel]) => rel.startsWith('pact/guard/')), false);
  assert.equal(core.expectedCopySet(guardStaged, [], [], false, [CLAUDE], false, true).filter(([rel]) => rel.startsWith('pact/guard/')).length, 6);

  const tableOff = JSON.parse(core.guardTableText([{ id: 'r', decision: 'deny' }], null));
  assert.deepEqual(tableOff, { rules: [{ id: 'r', decision: 'deny' }] });
  const tableOn = JSON.parse(core.guardTableText([], { enabled: true, posterOn: true }));
  assert.deepEqual(tableOn, { rules: [], identity: { enabled: true, posterOn: true } });

  const checks = 'identity-state (deny), identity-app-auth (deny), identity-token-reach (deny), identity-antigravity-gh (deny), identity-antigravity-git (deny)';
  assert.equal(core.guardRulesLine([{ id: 'worktree-remove', decision: 'deny' }], { identity: true }), `Guard rules (.pact/guard/rules.json): worktree-remove (deny), ${checks}`);
  assert.equal(core.guardRulesLine([{ id: 'worktree-remove', decision: 'deny' }]), 'Guard rules (.pact/guard/rules.json): worktree-remove (deny)');
});

// #PACT-147 C6: kit folder cleanup stays inside builder subdirectories, rejects non-canonical paths, folds case, and plans clean rollback.
test('C6: kitFolders bounds directory cleanup to builder subdirectories and plan deletes pact kit entries on rollback', () => {
  assert.deepEqual(
    core.kitFolders([
      '.pact/builder/claude/rules.source.md',
      '.pact/builder/claude/agents/a.md',
      '.pact/builder/claude/commands/finis.md',
      '.pact/builder/claude/agents/b.md',
      '.Pact/Builder/legacy/sub/x.md',
    ]),
    ['.Pact/Builder/legacy/sub', '.pact/builder/claude/agents', '.pact/builder/claude/commands', '.Pact/Builder/legacy', '.pact/builder/claude'],
  );
  assert.deepEqual(
    core.kitFolders([
      null,
      123,
      '.pact/builder/top.md',
      '.pact/tools/poster.mjs',
      '.pact/skills/pact-x/SKILL.md',
      '.pact/backups/snap/file.md',
      '.claude/commands/finis.md',
      '.claude/commands/sub/finis.md',
      '.pact/builder/claude/../x.md',
      '.pact/builder/./claude/a.md',
      '.pact/builder//claude/a.md',
      '.pact/builder\\claude\\a.md',
      '.pact/builder/claude/a.',
    ]),
    [],
  );

  const pactKitRecord = {
    files: [
      { path: '.pact/builder/pact/rules.source.md', harness: 'pact', sha256: H('1') },
      { path: '.pact/builder/pact/agents/a.md', harness: 'pact', sha256: H('2') },
      { path: '.claude/CLAUDE.md', harness: 'claude', sha256: H('3') },
    ],
  };
  const claudeKitRepo = new Map([
    ['.pact/builder/claude/rules.source.md', H('1')],
    ['.pact/builder/claude/agents/a.md', H('2')],
    ['.claude/CLAUDE.md', H('3')],
  ]);
  const rolledBack = core.plan(
    pactKitRecord,
    claudeKitRepo,
    rel => {
      const f = pactKitRecord.files.find(e => e.path === rel);
      return f ? { exists: true, file: true, sha256: f.sha256 } : { exists: false, file: false, sha256: null };
    },
    () => false,
    [{ id: 'claude', rules: '.claude/CLAUDE.md', agents: '.claude/agents', commands: '.claude/commands' }],
  );
  assert.deepEqual(rolledBack.delete, ['.pact/builder/pact/rules.source.md', '.pact/builder/pact/agents/a.md']);
  assert.deepEqual(rolledBack.add, ['.pact/builder/claude/rules.source.md', '.pact/builder/claude/agents/a.md']);
  assert.deepEqual(rolledBack.drift, []);
});

// PACT-152 C13. A hand edit to the pact's statusLine is drift, which stops --apply; once the owner moves the record
// away, the next install reads the edited line, and it must still know the line as the pact's.
test("PACT-152 C13: the pact's status line edited by hand is still the pact's: a field added is kept, text after --wrap goes, and off puts the owner's back", () => {
  const script = '/h/.pact/hooks/usage-pause.mjs';
  const overlay = core.readSettings('{"statusLine":{"type":"command","command":"node __PACT_USAGE_SCRIPT__ snapshot claude"}}');
  const on = { on: true, script, platform: 'linux' as NodeJS.Platform, weekly: '75', session: 'off' };
  const off = { ...on, on: false };
  const base = `node "${script}" snapshot claude`;
  const plan = (sl: any, u: any) => {
    const p = core.statusLinePlan(core.readSettings(JSON.stringify({ statusLine: sl })), overlay, u);
    return { op: p.op, value: p.value === undefined ? undefined : JSON.parse(core.settingsText(new Map([['v', p.value]]))).v };
  };
  // The pact's own line with a field added: kept, not wrapped; off takes it out rather than leave a dead command.
  assert.deepEqual(plan({ type: 'command', command: base, padding: 0 }, on), { op: 'kept', value: { type: 'command', command: base, padding: 0 } });
  assert.deepEqual(plan({ type: 'command', command: `${base} --x`, padding: 0 }, on), { op: 'updated', value: { type: 'command', command: base, padding: 0 } });
  assert.deepEqual(plan({ type: 'command', command: base, padding: 0 }, off), { op: 'removed', value: undefined });
  // A wrapped line with text added after the --wrap value: the wrap is put back as it was, not nested; off puts the owner's back.
  const wrapped = `${base} --wrap ${Buffer.from('echo mine').toString('base64url')}`;
  assert.deepEqual(plan({ type: 'command', command: `${wrapped} --extra` }, on), { op: 'updated', value: { type: 'command', command: wrapped } });
  assert.deepEqual(plan({ type: 'command', command: `${wrapped} --extra` }, off), { op: 'restored', value: { type: 'command', command: 'echo mine' } });
  // A --wrap value that no longer decodes: the line is still the pact's, and off takes it out.
  assert.deepEqual(plan({ type: 'command', command: `${base} --wrap A` }, off), { op: 'removed', value: undefined });
  // Another script's snapshot command, or a word run on after "claude", is not the pact's.
  assert.equal(plan({ type: 'command', command: 'node "/other/usage-pause.mjs" snapshot claude' }, on).op, 'wrapped');
  assert.equal(plan({ type: 'command', command: `${base}x` }, on).op, 'wrapped');
});

// PACT-264, C3: off Windows, no one has seen the Antigravity CLI run a quoted path, so it goes bare there;
// a path holding a space or a character outside the safe set gets no line.
test('PACT-264 C3: off Windows, an Antigravity status line path with a space or an unsafe character gets no line; a plain one goes bare', () => {
  const plan = (script: string) => core.statusLinePlan(core.readSettings('{}'), null, { on: true, script, platform: 'linux' }, 'antigravity');
  assert.equal(plan('/h/a b/.pact/hooks/usage-pause.mjs').op, 'unsafe-path');
  assert.equal(plan("/h/o'neil/.pact/hooks/usage-pause.mjs").op, 'unsafe-path');
  const ok = plan('/h/.pact/hooks/usage-pause.mjs');
  assert.equal(ok.op, 'set');
  assert.equal(ok.value.get('command'), 'node /h/.pact/hooks/usage-pause.mjs snapshot antigravity');
});

// #PACT-398 C6: agy 1.6.4 ran the quoted path on Windows, one with a space included.
test('PACT-398: on Windows an Antigravity status line path goes in quotes, a bare one an older install wrote is updated, and off takes it out', () => {
  const script = 'C:\\Users\\John Smith\\.pact\\hooks\\usage-pause.mjs';
  const plan = (live: string, on = true, path = script) => core.statusLinePlan(core.readSettings(live), null, { on, script: path, platform: 'win32' }, 'antigravity');
  const set = plan('{}');
  assert.equal(set.op, 'set');
  const command = 'node "C:/Users/John Smith/.pact/hooks/usage-pause.mjs" snapshot antigravity';
  assert.equal(set.value.get('command'), command);
  const line = (c: string) => JSON.stringify({ statusLine: { type: 'command', command: c, stack_with_default: true } });
  assert.equal(plan(line(command)).op, 'kept');
  assert.equal(plan(line(command), false).op, 'removed');
  const plain = 'C:\\h\\.pact\\hooks\\usage-pause.mjs';
  const old = plan(line('node C:/h/.pact/hooks/usage-pause.mjs snapshot antigravity'), true, plain);
  assert.deepEqual([old.op, old.value.get('command')], ['updated', 'node "C:/h/.pact/hooks/usage-pause.mjs" snapshot antigravity']);
  assert.equal(plan('{}', true, 'C:\\a%b\\usage-pause.mjs').op, 'unsafe-path');
});

// PACT-361 C10: the two paths of the installing Node, over a table of what each path resolves to.
test('PACT-361 C10: the hooks take a name that outlives a Node upgrade when one leads to the installing Node, and its real path otherwise', () => {
  const node = (links, { execPath, path = '', platform = 'linux' as NodeJS.Platform }) => core.installNode({
    path, execPath, version: 'v26.1.0', platform,
    realpath: p => { if (!Object.hasOwn(links, p)) throw new Error('ENOENT'); return links[p]; },
    isFile: p => Object.hasOwn(links, p),
  });
  // Homebrew: the PATH's own link comes first, and another Node first on the PATH is passed over.
  const cellar = '/opt/homebrew/Cellar/node/26/bin/node';
  const brew = { [cellar]: cellar, '/opt/homebrew/bin': '/opt/homebrew/bin', '/opt/homebrew/bin/node': cellar, '/usr/bin': '/usr/bin', '/usr/bin/node': '/usr/bin/node' };
  assert.deepEqual(node(brew, { execPath: cellar, path: 'rel:/opt/homebrew/bin/:/usr/bin' }), { real: cellar, stable: '/opt/homebrew/bin/node' }, 'a link that survives an upgrade');
  assert.equal(node(brew, { execPath: cellar, path: '/usr/bin:/opt/homebrew/bin' }).stable, cellar, 'the first node is another Node');
  assert.equal(node(brew, { execPath: cellar, path: '/nowhere' }).stable, cellar, 'no node on the PATH');
  // fnm: a folder link made per shell is resolved, so a reboot that clears it can't stop the hook.
  const fnmBin = '/home/u/.fnm/node-versions/v26/installation/bin';
  const fnm = { '/run/user/1/fnm_multishells/9_1/bin': fnmBin, '/run/user/1/fnm_multishells/9_1/bin/node': `${fnmBin}/node`, [`${fnmBin}/node`]: `${fnmBin}/node` };
  assert.equal(node(fnm, { execPath: `${fnmBin}/node`, path: '/run/user/1/fnm_multishells/9_1/bin' }).stable, `${fnmBin}/node`);
  // Links beside the version folder, on Windows and elsewhere.
  const winAt = name => `C:\\m\\node\\${name}\\node.exe`;
  const posixAt = name => `/m/node/${name}/bin/node`;
  for (const [platform, at] of ([['win32', winAt], ['linux', posixAt], ['darwin', posixAt]] as [NodeJS.Platform, (name: string) => string][])) {
    const real = at('26.1.0');
    const pick = links => node({ [real]: real, ...links }, { execPath: real, platform }).stable;
    assert.equal(pick({}), real, 'no link: the versioned path');
    assert.equal(pick({ [at('26')]: real }), at('26'));
    assert.equal(pick({ [at('26')]: real, [at('latest')]: real, [at('current')]: real, [at('global')]: real }), at('global'), 'the owner\'s own choice first');
    assert.equal(pick({ [at('26')]: real, [at('latest')]: real, [at('current')]: real }), at('current'));
    assert.equal(pick({ [at('26')]: real, [at('latest')]: real }), at('latest'));
    assert.equal(pick({ [at('global')]: at('24.0.0'), [at('26')]: real }), at('26'), 'a link that leads elsewhere is passed over');
    // Node started through the link: the real path is still the real one.
    assert.deepEqual(node({ [real]: real, [at('global')]: real }, { execPath: at('global'), platform }), { real, stable: at('global') });
    // An upgrade moves the link: the entry, and so Codex's trust, stays as it was.
    const next = at('26.2.0');
    assert.equal(node({ [next]: next, [at('global')]: next }, { execPath: next, platform }).stable, at('global'));
  }
  assert.equal(node({ '/m/bun': '/m/bun' }, { execPath: '/m/bun' }).stable, 'node', 'a program of another name is never recorded');
});

// PACT-361 C7, PACT-360 C6: the hooks-file command's Node and switch arguments.
test('PACT-361 C7: a Codex or Antigravity command names the Node bare with forward slashes, or plain node when a shell could misread its path', () => {
  const lines = { weekly: '75', session: 'off' };
  assert.equal(core.hooksFileCommand('C:\\h\\run.mjs', { window: 0, lines }, 'win32', 'C:\\m\\node\\global\\node.exe'), 'C:/m/node/global/node.exe "C:/h/run.mjs" --weekly 75 --session off');
  assert.equal(core.hooksFileCommand('/h/run.mjs', { window: 400000, lines }, 'linux', '/m/bin/node'), '/m/bin/node "/h/run.mjs" --handoff 400000 --weekly 75 --session off');
  assert.equal(core.hooksFileCommand('/h/run.mjs', { window: 400000, lines: null }, 'linux', '/m/bin/node'), '/m/bin/node "/h/run.mjs" --handoff 400000');
  for (const bad of ['a b', 'a&b', 'a(b', 'é']) {
    assert.equal(core.bareNode(`C:\\${bad}\\node.exe`, 'win32'), 'node', bad);
    assert.equal(core.bareNode(`/${bad}/node`, 'linux'), 'node', bad);
  }
});

// PACT-361 C6, PACT-360 C6: the recorded Node is read out of each harness's own entry shape, and one path spelled two ways is named once.
test('PACT-361 C6: a Node that is gone is found in the Claude Code, Codex and Antigravity entries', () => {
  const command = 'C:/m/node.exe "C:/h/.pact/hooks/run.mjs" --handoff 400000 --weekly 75 --session off';
  const claude = { key: 'hooks.PostToolBatch', value: { command: 'C:\\m\\node.exe', args: ['C:\\h\\.pact\\hooks\\run.mjs', '--weekly', '75', '--session', 'off'] } };
  const codex = { key: 'session.codex.PostToolUse', value: { hooks: [{ command }] } };
  const antigravity = { key: 'session.antigravity.PreInvocation', value: { command } };
  const gone = (...entries) => core.missingHookNodes(entries, () => false);
  assert.deepEqual(gone(codex), ['C:/m/node.exe']);
  assert.deepEqual(gone(antigravity), ['C:/m/node.exe']);
  assert.deepEqual(gone(claude, codex, antigravity), ['C:\\m\\node.exe']);
  assert.deepEqual(core.missingHookNodes([claude, codex, antigravity], () => true), []);
});

// PACT-360 (H5, C6): Codex writable_roots planner adds ~/.pact/handoffs, preserves user entries, avoids clobbering, removes cleanly, and refuses bad shapes.
test('PACT-360 C6: codexHandoffsPlan adds, preserves, removes, and refuses unsupported TOML shapes', () => {
  const path = '/home/u/.pact/handoffs';
  const fresh = core.codexHandoffsPlan('model = "gpt-5"\n', { on: true, recorded: null, path });
  assert.equal(fresh.action, 'added');
  assert.equal(fresh.record, path);
  assert.equal(fresh.next, `model = "gpt-5"\n\n[sandbox_workspace_write]\nwritable_roots = ["${path}"]\n`);

  // Preserves existing user entry and removes only the pact's recorded entry.
  const withUser = '[sandbox_workspace_write]\nwritable_roots = ["/tmp/scratch"]\n';
  const merged = core.codexHandoffsPlan(withUser, { on: true, recorded: null, path });
  assert.equal(merged.action, 'added');
  assert.equal(merged.next, `[sandbox_workspace_write]\nwritable_roots = ["/tmp/scratch", "${path}"]\n`);
  const removed = core.codexHandoffsPlan(merged.next, { on: false, recorded: path, path });
  assert.equal(removed.action, 'removed');
  assert.equal(removed.record, null);
  assert.equal(removed.next, withUser);

  // User already listed ~/.pact/handoffs: leave it alone and record null so uninstall never removes it.
  const ownerHas = `[sandbox_workspace_write]\nwritable_roots = ["${path}"]\n`;
  const untouched = core.codexHandoffsPlan(ownerHas, { on: true, recorded: null, path });
  assert.deepEqual([untouched.action, untouched.record, untouched.next], [null, null, undefined]);

  // Empty table created by the pact is removed cleanly on off.
  assert.equal(fresh.createdTable, true);
  const emptyTable = core.codexHandoffsPlan(fresh.next, { on: false, recorded: path, path, createdTable: true });
  assert.equal(emptyTable.action, 'removed');
  assert.equal(emptyTable.next, 'model = "gpt-5"\n');
  assert.equal(emptyTable.createdTable, false);

  // Pre-existing empty [sandbox_workspace_write] header owned by the user is kept on removal.
  const userEmpty = 'model = "gpt-5"\n\n[sandbox_workspace_write]\n';
  const addedIntoUserEmpty = core.codexHandoffsPlan(userEmpty, { on: true, recorded: null, path });
  assert.equal(addedIntoUserEmpty.action, 'added');
  assert.equal(addedIntoUserEmpty.createdTable, false);
  const removedFromUserEmpty = core.codexHandoffsPlan(addedIntoUserEmpty.next, { on: false, recorded: path, path, createdTable: false });
  assert.equal(removedFromUserEmpty.action, 'removed');
  assert.equal(removedFromUserEmpty.next, userEmpty);

  // User entry holding a double quote (single-quoted literal TOML string) is preserved verbatim.
  const quotedUser = `[sandbox_workspace_write]\nwritable_roots = ['/we"ird']\n`;
  const withQuoted = core.codexHandoffsPlan(quotedUser, { on: true, recorded: null, path });
  assert.equal(withQuoted.refusal, null);
  assert.equal(withQuoted.action, 'added');
  assert.equal(withQuoted.next, `[sandbox_workspace_write]\nwritable_roots = ['/we"ird', "${path}"]\n`);
  const withoutQuoted = core.codexHandoffsPlan(withQuoted.next, { on: false, recorded: path, path, createdTable: false });
  assert.equal(withoutQuoted.refusal, null);
  assert.equal(withoutQuoted.next, quotedUser);

  // Multi-line array with comments after entries and after closing bracket preserves every other byte.
  const commented = [
    '[sandbox_workspace_write]',
    'writable_roots = [',
    '  "/tmp/scratch", # keep scratch',
    '  \'/we"ird\' # literal with quote',
    '] # end of list',
    '',
  ].join('\n');
  const addedCommented = core.codexHandoffsPlan(commented, { on: true, recorded: null, path });
  assert.equal(addedCommented.refusal, null);
  assert.equal(addedCommented.action, 'added');
  assert.equal(addedCommented.next, [
    '[sandbox_workspace_write]',
    'writable_roots = [',
    '  "/tmp/scratch", # keep scratch',
    '  \'/we"ird\', # literal with quote',
    `  "${path}",`,
    '] # end of list',
    '',
  ].join('\n'));
  const removedCommented = core.codexHandoffsPlan(addedCommented.next, { on: false, recorded: path, path, createdTable: false });
  assert.equal(removedCommented.refusal, null);
  assert.equal(removedCommented.action, 'removed');
  assert.equal(removedCommented.next, [
    '[sandbox_workspace_write]',
    'writable_roots = [',
    '  "/tmp/scratch", # keep scratch',
    '  \'/we"ird\', # literal with quote',
    '] # end of list',
    '',
  ].join('\n'));

  // Replacing a sole recorded entry (with and without sibling keys) refreshes the parse and does not crash.
  const replacedSole = core.codexHandoffsPlan('[sandbox_workspace_write]\nwritable_roots = ["/old/.pact/handoffs"]\nnetwork_access = true\n', { on: true, recorded: '/old/.pact/handoffs', path, createdTable: false });
  assert.equal(replacedSole.refusal, null);
  assert.equal(replacedSole.action, 'added');
  assert.equal(replacedSole.next, `[sandbox_workspace_write]\nnetwork_access = true\nwritable_roots = ["${path}"]\n`);

  // Empty writable_roots = [] inserts cleanly.
  const fromEmpty = core.codexHandoffsPlan('[sandbox_workspace_write]\nwritable_roots = []\n', { on: true, recorded: null, path });
  assert.equal(fromEmpty.refusal, null);
  assert.equal(fromEmpty.next, `[sandbox_workspace_write]\nwritable_roots = ["${path}"]\n`);

  // Multi-line writable_roots with no newline before closing bracket inserts inline before ']'.
  const noCloseNl = core.codexHandoffsPlan('[sandbox_workspace_write]\nwritable_roots = [\n  "/a"]\n', { on: true, recorded: null, path });
  assert.equal(noCloseNl.refusal, null);
  assert.equal(noCloseNl.next, `[sandbox_workspace_write]\nwritable_roots = [\n  "/a", "${path}"]\n`);

  // Unsupported TOML shapes (including dotted keys at top level) refuse with a rule that has a NEXT: line.
  for (const bad of [
    'sandbox_workspace_write = { writable_roots = [] }\n',
    'sandbox_workspace_write.writable_roots = []\n',
    'sandbox_workspace_write.network_access = true\n',
    '[sandbox_workspace_write]\nwritable_roots = "not-a-list"\n',
  ]) {
    const res = core.codexHandoffsPlan(bad, { on: true, recorded: null, path });
    assert.equal(res.refusal?.rule, 'codex-handoffs-shape', bad);
    assert.ok(core.nextFor(res.refusal.rule)?.startsWith('NEXT: '), res.refusal.rule);
  }
});

// PACT-470 C2, C3
test('PACT-470: the check of Codex\'s config.toml reads the pact\'s keys alone, each present with its value or gone', () => {
  const text = 'allow_login_shell = false\n[shell_environment_policy.set]\nA = "1"\nMINE = "x"\n[sandbox_workspace_write]\nwritable_roots = ["/mine", "/pact"]\n';
  const none = { env: {}, envGone: {}, root: null, rootGone: null, policyGone: false };
  const rows: [Partial<typeof none> & Record<string, unknown>, boolean][] = [
    [{ env: { A: '1', allow_login_shell: 'false' }, root: '/pact' }, true],
    [{ env: { A: '2' } }, false],
    [{ env: { B: '1' } }, false],
    [{ root: '/other' }, false],
    [{ envGone: { A: '1' } }, false],
    [{ envGone: { A: '2', B: '1' } }, true],
    [{ envGone: { allow_login_shell: 'false' } }, false],
    [{ rootGone: '/pact' }, false],
    [{ rootGone: '/other' }, true],
  ];
  for (const [kept, holds] of rows) assert.equal(core.codexConfigHolds(text, { ...none, ...kept } as any), holds, JSON.stringify(kept));
  const policy = 'shell_environment_policy.ignore_default_excludes = false # the pact: secret-named variables stay out of the shells Codex starts\n';
  assert.equal(core.codexConfigHolds(policy, { ...none, policyGone: true }), false);
  assert.equal(core.codexConfigHolds(policy, none), true);
  assert.equal(core.codexConfigHolds('not toml [', none), false);
  assert.equal(core.codexConfigHolds(null, none), true);
});

// PACT-470 C2, C3
test('PACT-470: the check of an Antigravity allow list wants each grant the pact keeps and none it took out, in any order', () => {
  const steps: [string[], (g: unknown) => boolean][] = [[['pact a', 'pact b'], g => String(g).startsWith('pact ')]];
  const rows: [unknown, boolean][] = [
    [['mine', 'pact a', 'pact b'], true],
    [['pact b', 'pact a', 'pact b', 'mine'], true],
    [['mine', 'pact a'], false],
    [['pact a', 'pact b', 'pact old'], false],
    ['pact a', false],
    [undefined, false],
  ];
  for (const [allow, holds] of rows) assert.equal(core.antigravityGrantsHold(JSON.stringify({ permissions: { allow } }), ['permissions', 'allow'], steps), holds, JSON.stringify(allow));
  assert.equal(core.antigravityGrantsHold('{}', ['permissions', 'allow'], [[[], () => true]]), true);
  assert.equal(core.antigravityGrantsHold('{ not json', ['permissions', 'allow'], [[[], () => true]]), false);
});
