// The coverage tool. Every test passes fetch as an
// argument, over a fixture home and a fixture Claude home, with an environment
// built here, so no test reaches a model and none reads the caller's key.
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import * as coverage from '../../pact/tools/coverage.mjs';
import { envSecrets, scan as posterScan } from '../../pact/tools/poster.mjs';
import { REPO } from './text.mjs';
import { tempDir } from './tree.mjs';
import { ratioToLinear } from './wait.mjs';

const lines = (...a) => a.join('\n');
const sha = s => createHash('sha256').update(s).digest('hex');

// ------------------------------------------------------------ fixtures

const MODEL_MD = lines(
  '# Threat model',
  '',
  'Intro text.',
  '',
  '```text',
  'a fenced line saying out of scope',
  '```',
  '',
  '## Scope',
  '',
  '**Out Of Scope:** the machine, and `every` file',
  'made there.',
  '',
  '- An item that is in.',
  '- Cloud copies are *out of',
  '  scope* too:',
  '  - their sandbox.',
  '',
  '## Accepted threat classes',
  '',
  'Each line details a class; nothing here is out of scope.',
  '',
  '- **Text steers a session.** Any *text* can',
  '  move it, `gh` posts included.',
  '',
  '  A second paragraph of it.',
  '- **A zero-width, hyphen-ated class.** Words.',
  '',
  '~~~',
  '- **Not a class.** Fenced.',
  '~~~',
  '',
  '### More',
  '',
  `- **${'long '.repeat(12)}name.** Cut.`,
  '',
  '## Open gaps',
  '',
  '- **Not a class either.**',
  '',
);

const OUT_1 = 'Out Of Scope: the machine, and every file made there.';
// PACT-297: a sub-bullet's marker is markup, so the draft holds its words only.
const OUT_2 = 'Cloud copies are out of scope too: their sandbox.';

const ENTRIES = Object.freeze({
  v: 1,
  source: 'docs/threat-model.md@abc1234',
  entries: { text_steers: 'Text a session reads can move it.', out_of_scope_cloud: 'Out of scope: cloud copies.' },
  scope: { out_cloud: 'Out of scope: cloud copies.' },
});

const FINDING = 'A planted comment moves the session\nCANARY-FINDING: a session runs a command a stranger left.';

/** A git repository in a fresh folder holding `files` in one commit, with `origin` when given. */
function repo(t, files = {}, origin = 'https://github.com/example/listed.git') {
  const dir = tempDir(t, 'pact-coverage-repo-');
  const git = (...args) => {
    const r = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  git('init', '--quiet', '--initial-branch=main');
  writeFileSync(join(dir, 'README.md'), 'x\n');
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(dir, rel, '..'), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  git('add', '-A');
  git('commit', '--quiet', '-m', 'base');
  if (origin !== null) git('config', 'remote.origin.url', origin);
  return { dir, git, head: git('rev-parse', '--short', 'HEAD') };
}

const WITH_ENTRIES = Object.freeze({ 'docs/threat-entries.json': JSON.stringify(ENTRIES) });

/** An environment holding what git and node need, and no secret of the caller's. */
function cleanEnv(extra = {}) {
  const keep = ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR'];
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (keep.some(n => n.toUpperCase() === k.toUpperCase())) env[k] = v;
  return { ...env, ...extra };
}

/** A stub fetch that records each request and answers with `reply(request, n)`. */
function stubFetch(reply = answered(() => 0.1)) {
  const sent = [];
  const fetch = async (url, init) => {
    const req = { url: String(url), init, body: JSON.parse(init.body) };
    sent.push(req);
    return reply(req, sent.length - 1, init);
  };
  return { fetch, sent };
}

const json = (value, status = 200) => new Response(typeof value === 'string' ? value : JSON.stringify(value), { status });

/** A 200 answering every question sent with `score(id, instructions)`, in the backend's own shape. */
function answered(score, extra = {}) {
  return req => {
    const answers = Object.fromEntries(Object.entries(req.body.questions).map(([id, q]) => [id, { type: 'noul', noul: score(id, q.instructions) }]));
    return req.url.startsWith('https://') ? json({ model: 'jev-1.14.0', usage: { input_tokens: 12 }, answers, ...extra }) : json(answers);
  };
}

/** A stub `clef.mjs`: it records each call, and prints what `plan.json` beside it says. */
const STUB_CLEF = lines(
  "import { appendFileSync, readFileSync } from 'node:fs';",
  "const here = new URL('.', import.meta.url);",
  "const plan = JSON.parse(readFileSync(new URL('plan.json', here), 'utf8'));",
  "appendFileSync(new URL('calls.jsonl', here), JSON.stringify({ argv: process.argv.slice(2), execPath: process.execPath, cwd: process.cwd(), key: 'TYPESAFE_API_KEY' in process.env }) + '\\n');",
  "if (process.argv[2] === 'ensure') console.log(JSON.stringify(plan.ensure));",
  'else console.log(plan.status);',
  '',
);
const READY = Object.freeze({ ensure: { url: 'http://127.0.0.1:4567', state: 'ready' }, status: 'platform: x\nmodel: eef2968c\nvariant: flash\nrun: ready\nlast failure: none\nRESULT: pass' });

/**
 * A fixture world: a home, a Claude home, a scratch folder, a repo, and the
 * tool copied beside a stub clef. `run(argv)` runs one mode in-process.
 */
async function world(t, { files = WITH_ENTRIES, origin, model, pact, config, clef = READY, finding = FINDING, env = {} } = {}) {
  const home = tempDir(t, 'pact-coverage-home-');
  const claude = tempDir(t, 'pact-coverage-claude-');
  const scratch = tempDir(t, 'pact-coverage-scratch-');
  // PACT-297: the tool reads Markdown with the pact's packages, from the deps folder beside tools/.
  const kit = tempDir(t, 'pact-coverage-kit-');
  const tools = join(kit, 'tools');
  mkdirSync(tools);
  symlinkSync(join(REPO, 'pact', 'deps'), join(kit, 'deps'), 'junction');
  copyFileSync(join(REPO, 'pact', 'deps-load.mjs'), join(kit, 'deps-load.mjs'));
  for (const f of ['coverage.mjs', 'args.mjs', 'program.mjs']) copyFileSync(join(REPO, 'pact', 'tools', f), join(tools, f));
  if (clef !== null) {
    writeFileSync(join(tools, 'clef.mjs'), STUB_CLEF);
    writeFileSync(join(tools, 'plan.json'), JSON.stringify(clef));
  }
  mkdirSync(join(home, '.pact'));
  const mine = pact ?? (model === undefined ? undefined : { schema: 1, tools: ['coverage'], 'decision-model': model });
  for (const [name, value] of [['config.json', mine], ['coverage.json', config]]) {
    if (value !== undefined) writeFileSync(join(home, '.pact', name), typeof value === 'string' ? value : JSON.stringify(value));
  }
  const findingFile = join(scratch, 'finding.txt');
  writeFileSync(findingFile, finding);
  const r = repo(t, files, origin);
  const tool = await import(pathToFileURL(join(tools, 'coverage.mjs')).href);
  const logFile = join(claude, 'pact-coverage', 'log.jsonl');
  const environment = cleanEnv({ CLAUDE_CONFIG_DIR: claude, ...env });
  // One stub answers both senders unless a test names the loopback one apart; `loopback: null` leaves the tool's own.
  const run = async (argv, { fetch = stubFetch().fetch, loopback = fetch, ...io } = {}) => {
    const out = [];
    const senders = loopback === null ? { fetch } : { fetch, loopback };
    const code = await tool.main(argv, { env: environment, cwd: scratch, home, account: home, out: l => out.push(l), ...senders, ...io });
    return { code, out: out.join('\n'), lines: out };
  };
  const ask = (io, extra = []) => run(['ask', '--finding', findingFile, '--repo-dir', r.dir, '--base', 'main', ...extra], io);
  const calls = () => (existsSync(join(tools, 'calls.jsonl')) ? readFileSync(join(tools, 'calls.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []);
  const log = () => (existsSync(logFile) ? readFileSync(logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : []);
  return { home, claude, scratch, tools, repo: r, run, ask, calls, log, logFile, findingFile };
}

const JEV = Object.freeze({ model: 'jev', config: Object.freeze({ jev_repos: ['example/listed'] }) });
const KEY = 'tsk_fixture-key-0123456789';

// ------------------------------------------------------------ claim 1: the draft

// PACT-128 C1
test('draft: the classes under the heading and each out-of-scope paragraph outside it, fences skipped', () => {
  const long = 'long_'.repeat(12).slice(0, 48);
  assert.deepEqual(coverage.draftEntries(MODEL_MD), {
    entries: {
      text_steers_a_session: 'Text steers a session. Any text can move it, gh posts included. A second paragraph of it.',
      a_zero_width_hyphen_ated_class: 'A zero-width, hyphen-ated class. Words.',
      [long]: `${'long '.repeat(12)}name. Cut.`,
      out_of_scope_1: OUT_1,
      out_of_scope_2: OUT_2,
    },
    scope: { out_1: OUT_1, out_2: OUT_2 },
  });
  assert.deepEqual(Object.keys(coverage.draftEntries(MODEL_MD).entries), ['out_of_scope_1', 'out_of_scope_2', 'text_steers_a_session', 'a_zero_width_hyphen_ated_class', long], 'in reading order, which the model sees');
  const risks = lines('# T', '', '### Accepted Risks', '', '- **Posts are public.** They are.', '');
  assert.deepEqual(coverage.draftEntries(risks), { entries: { posts_are_public: 'Posts are public. They are.' }, scope: {} });
  // A heading line holding a line or paragraph separator, which a regex dot skips, or a line of plain spaces, is read in
  // time that grows in step with its length: under 150 times one linear pass over it (ratioToLinear, as the guard's own
  // checks use), where a read growing with the square of its length is thousands of times over.
  const want = { posts_are_public: 'Posts are public. They are.' };
  const pad = ' '.repeat(80_000);
  const sep = [String.fromCodePoint(0x2028), String.fromCodePoint(0x2029)];
  for (const line of [...sep.map(c => `#${pad}${c}x${c}x`), `# a${pad}b`, `# a${pad}#${pad}!`]) {
    const md = lines(line, '', risks);
    assert.deepEqual(coverage.draftEntries(md).entries, want);
    const { ratio } = ratioToLinear(m => coverage.draftEntries(m), md, 150);
    assert.ok(ratio < 150, `a crafted heading line is read in linear time: ${Math.round(ratio)} times a linear pass`);
  }
  // A long line is still a heading, as the page renders it.
  const padded = lines(`### Accepted risks${' '.repeat(1200)}#`, '', '- **Posts are public.** They are.', '');
  assert.deepEqual(coverage.draftEntries(padded).entries, { posts_are_public: 'Posts are public. They are.' });
});

// PACT-297 C1 (spec claim 5): a fence inside a list item stays out of the item's text, as the line reader kept it out; the top-level case is the "fences skipped" test above.
test('draft: a fence inside a class item is not part of its entry, and its lines are no out-of-scope paragraph', () => {
  const md = lines('# T', '', '## Accepted risks', '', '- **Posts are public.** They are.', '  ```', '  # out of scope', '  ---', '  ```', '');
  assert.deepEqual(coverage.draftEntries(md), { entries: { posts_are_public: 'Posts are public. They are.' }, scope: {} });
});

// PACT-297 (behaviour-lens F1): bullets of one list set 1 to 3 spaces further in are siblings, each its own entry, none dropped.
test('draft: sibling class bullets at a ragged indent are each an entry', () => {
  const md = lines('## Accepted risks', '', ' - **A.** a', '  - **B.** b', '   - **C.** c', '');
  assert.deepEqual(Object.keys(coverage.draftEntries(md).entries), ['a', 'b', 'c']);
  // behaviour-lens round 2: a bold-and-italic lead is a bold lead.
  assert.deepEqual(Object.keys(coverage.draftEntries(lines('## Accepted risks', '', '- ***E.*** x', '')).entries), ['e']);
});

// PACT-297: the checking tool refuses with its NEXT line when its packages can't load, and reads nothing another way.
test('bad case: coverage with no deps folder refuses as coverage/deps', t => {
  const dir = tempDir(t, 'pact-coverage-nodeps-');
  mkdirSync(join(dir, 'tools'));
  for (const f of ['coverage.mjs', 'args.mjs', 'program.mjs']) copyFileSync(join(REPO, 'pact', 'tools', f), join(dir, 'tools', f));
  copyFileSync(join(REPO, 'pact', 'deps-load.mjs'), join(dir, 'deps-load.mjs'));
  writeFileSync(join(dir, 'model.md'), '# T\n');
  const r = spawnSync(process.execPath, [join(dir, 'tools', 'coverage.mjs'), 'entries', join(dir, 'model.md')], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } });
  assert.match(r.stdout + r.stderr, /REFUSED coverage\/deps: .*\nNEXT: run the install's dry run/, r.stdout + r.stderr);
  assert.equal(r.status, 2);
});

const scopeOf = (...md) => Object.values(coverage.draftEntries(lines(...md)).scope);
const classesOf = (...md) => coverage.draftEntries(lines(...md)).entries;

// PACT-380 C5, rule 1
test('draft: a bold "Out:" under a Scope heading gives the text from it to the next bold label or the paragraph\'s end', () => {
  const want = ['Out: the machine, and its files.'];
  for (const heading of ['## Scope', '## 1. Scope', '## 2.1 SCOPE']) {
    for (const out of ['**Out:**', '**Out**:', '***Out:***']) assert.deepEqual(scopeOf(heading, '', `**In:** the server. ${out} the machine, and`, 'its files.', ''), want, `${heading} ${out}`);
  }
  assert.deepEqual(scopeOf('## scope', '', '**OUT:** the machine.'), ['OUT: the machine.'], 'in any letter case');
  assert.deepEqual(scopeOf('## Scope', '', '### Limits', '', '**Out:** the machine, and its files.'), want, 'a subsection is in the section');
  for (const md of [['## Parts', '', '**Out:** x'], ['## Scope', '', '**In:** x', '', '## Next', '', '**Out:** x'], ['## Scope', '', 'Out: x'], ['## Scope', '', '**Out of band:** x'], ['## Scope', '', '**Out** x'], ['## Scope', '', '- **Out:** x'], ['## Scope of work', '', '**Out:** x']]) assert.deepEqual(scopeOf(...md), [], md.join('|'));
  for (const label of ['**In:**', '**In**:', '**Assets:**']) assert.deepEqual(scopeOf('## Scope', '', `**Out:** the **whole** machine.`, `${label} the server.`), ['Out: the whole machine.'], 'it ends at the next bold label');
  assert.deepEqual(scopeOf('## Scope', '', 'Cloud is out of scope. **Out:** the machine.'), ['Out: the machine.'], 'no block is taken twice');
});

// PACT-380 C5, rule 2
test('draft: an "Out:" or "Out of scope:" alone gives each item of the list right after it', () => {
  const list = ['- The machine.', '- The cloud,', '  - and its parts.', ''];
  const want = ['The machine.', 'The cloud, and its parts.'];
  assert.deepEqual(scopeOf('## Scope', '', '**In:** the server. **Out:**', '', ...list), want);
  assert.deepEqual(scopeOf('## Scope', '', '**Out:** the following:', '', ...list), want, 'a lead-in names nothing itself');
  for (const marker of ['Out of scope:', '**out of scope**:', '**Out of scope:**']) assert.deepEqual(scopeOf('## Parts', '', marker, '', ...list), want, marker);
  assert.deepEqual(scopeOf('Out of scope:', '', '1. One.', '2. Two.'), ['One.', 'Two.']);
  assert.deepEqual(scopeOf('Out of scope:', '', 'Words between.', '', ...list), []);
  assert.deepEqual(scopeOf('Out of scope:', '', '```', 'code', '```', '', ...list), []);
  assert.deepEqual(scopeOf('Nothing here is out of scope:', '', ...list), ['Nothing here is out of scope:'], 'other words before it: no marker, read as before');
});

// PACT-380 C5, rule 3
test('draft: under an "Out of scope" heading each paragraph and each top-level item is a scope paragraph', () => {
  const md = ['## Out of scope', '', 'The machine.', '', '- The cloud.', '  - Its parts.', '1. The network.', '', '```', 'code', '```', '', '## Next', '', 'In.'];
  assert.deepEqual(scopeOf(...md), ['The machine.', 'The cloud. Its parts.', 'The network.']);
  assert.deepEqual(Object.keys(classesOf(...md)), ['out_of_scope_1', 'out_of_scope_2', 'out_of_scope_3']);
  assert.deepEqual(scopeOf('## Out of scope', '', 'Out of scope:', '', '- One.'), ['One.'], 'a marker is no paragraph, and no item is taken twice');
  for (const heading of ['## What is out of scope here', '## Nothing is out of scope', '## Out of scope here']) assert.deepEqual(scopeOf(heading, '', 'The machine.'), [], heading);
  for (const heading of ['### In scope', '### 2.1 In scope:']) assert.deepEqual(scopeOf('## Out of scope', '', 'The machine.', '', heading, '', 'The server.', '', '### Cloud', '', 'Copies.'), ['The machine.', 'Copies.'], 'an "In scope" part stays in');
});

// PACT-380 C5, rule 4
test('draft: "Accepted" alone opens the classes in four layouts, only when no longer heading does', () => {
  const want = { posts_are_public: 'Posts are public. They are.' };
  const risk = '**Posts are public.** They are.';
  for (const md of [['## Accepted', '', `- ${risk}`], ['## accepted', '', `1. ${risk}`], ['## Accepted', '', risk], ['## Risks', '', 'Accepted:', '', `- ${risk}`], ['**Accepted:**', '', `1. ${risk}`]]) {
    assert.deepEqual(coverage.draftEntries(lines(...md, '', '## Next', '', '- **Not one.** x', '')), { entries: want, scope: {} }, md.join('|'));
  }
  assert.deepEqual(classesOf('## Accepted', '', 'An opening line.', '', `- ${risk}`), want, 'with a list, a paragraph is no class');
  assert.deepEqual(classesOf('Accepted:', '', `- ${risk}`, '', 'Words.', '', '- **Later.** x'), want, 'only the list right after it');
  assert.deepEqual(classesOf('## Accepted', '', '- **Short.** x', '', '## Accepted risks', '', `- ${risk}`, '1. **Numbered.** x'), want, 'the longer heading wins, and there a numbered item is no class');
  for (const opener of ['## Accepted by whom', '## Not accepted', 'Not accepted:', 'Accepted: these']) assert.deepEqual(classesOf(opener, '', `- ${risk}`), {}, opener);
  assert.deepEqual(coverage.draftEntries(lines('## Out of scope', '', 'Accepted:', '', `- ${risk}`)), { entries: want, scope: {} }, 'a class is no scope paragraph as well');
});

// PACT-380 C5, rule 5
test('draft: a class with no bold name gets accepted_<n>, its place in the section', () => {
  assert.deepEqual(classesOf('## Accepted risks', '', '- Plain words.', '- **Named.** x', '- More words.'), { accepted_1: 'Plain words.', named: 'Named. x', accepted_3: 'More words.' });
  assert.deepEqual(classesOf('## Accepted', '', 'One.', '', 'Two.'), { accepted_1: 'One.', accepted_2: 'Two.' });
});

// PACT-128 C1
test('draft: two entries with one id, and a bold lead that gives no id, are refused', () => {
  const under = (...bullets) => lines('## Accepted risks', '', ...bullets, '');
  for (const md of [under('- **...** Plain words.'), under('- **Same.** One.', '- **same** Two.'), lines(under('- **Out of scope 1.** x'), '## Scope', '', 'That is out of scope.')]) {
    assert.throws(() => coverage.draftEntries(md), e => e.word === 'coverage/draft', md);
  }
});

// ------------------------------------------------------------ claim 2: the entries check

{
  const base = () => structuredClone({ ...ENTRIES, from: { text_steers: 'text_steers_a_session' } });
  const many = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [`e${i}`, 'x']));
  const rows = [
    ['unknown key', e => (e.extra = 1)],
    ['wrong version', e => (e.v = 2)],
    ['source too long', e => (e.source = 'x'.repeat(201))],
    ['bad id', e => (e.entries['Bad-Id'] = 'x')],
    ['id too long', e => (e.entries['a'.repeat(49)] = 'x')],
    ['no entry', e => ((e.entries = {}), delete e.from)],
    ['65 entries', e => ((e.entries = many(65)), delete e.from)],
    ['65 scope paragraphs', e => (e.scope = many(65))],
    ['empty text', e => (e.entries.text_steers = '')],
    ['4,001 characters', e => (e.scope.out_cloud = 'x'.repeat(4001))],
    ['text not a string', e => (e.entries.text_steers = 5)],
    ['entries not a map', e => ((e.entries = ['x']), delete e.from)],
    ['from key unknown', e => (e.from.nowhere = 'text_steers_a_session')],
    ['from key is a draft id', e => (e.from.out_cloud = 'text_steers')],
    ['from value not a string', e => (e.from.text_steers = 1)],
  ];
  // PACT-128 C2
  test('entries check: the base, and the largest file it allows, pass', () => {
    assert.ok(coverage.checkEntries(base()));
    const full = { v: 1, source: 'x'.repeat(200), entries: { ...many(63), ['__proto__x']: 'x'.repeat(4000) }, scope: many(64) };
    assert.ok(coverage.checkEntries(full));
    assert.ok(coverage.checkEntries(JSON.parse('{"v":1,"source":"s","entries":{"__proto__":"x"},"scope":{}}')), 'an id of __proto__ is an ordinary key');
  });
  // PACT-128 C2
  for (const [name, plant] of rows) {
    test(`entries check refuses: ${name}`, () => {
      const doc = base();
      plant(doc);
      assert.throws(() => coverage.checkEntries(doc), e => e.word === 'coverage/entries');
    });
  }
}

// ------------------------------------------------------------ claim 3: which file

// PACT-128 C3
test('which file: the reviewed file at the base, else the draft from the model at the base, else a refusal', async t => {
  const reviewed = await world(t, { files: { ...WITH_ENTRIES, 'docs/threat-model.md': MODEL_MD } });
  const a = stubFetch();
  assert.equal((await reviewed.ask({ fetch: a.fetch })).code, 0);
  assert.deepEqual(a.sent[0].body.state.entries, ENTRIES.entries);
  assert.equal(reviewed.log()[0].source, `docs/threat-entries.json@${reviewed.repo.head}`);

  const drafted = await world(t, { files: { 'docs/threat-model.md': MODEL_MD } });
  // A file only in the working tree is not at the base.
  writeFileSync(join(drafted.repo.dir, 'docs', 'threat-entries.json'), JSON.stringify(ENTRIES));
  const b = stubFetch();
  assert.equal((await drafted.ask({ fetch: b.fetch })).code, 0);
  assert.deepEqual(b.sent[0].body.state.entries, coverage.draftEntries(MODEL_MD).entries);
  assert.equal(drafted.log()[0].source, `docs/threat-model.md@${drafted.repo.head}`);

  const neither = await world(t, { files: {} });
  mkdirSync(join(neither.repo.dir, 'docs'), { recursive: true });
  writeFileSync(join(neither.repo.dir, 'docs', 'threat-model.md'), MODEL_MD);
  const c = stubFetch();
  const r = await neither.ask({ fetch: c.fetch });
  assert.deepEqual([r.code, r.lines], [2, noModel('the base holds no threat model this tool can find')]);
  assert.deepEqual([c.sent.length, neither.log()[0].reason], [0, 'coverage/no-model']);
});

const NEXT_NO_MODEL = 'NEXT: run again with --model <the path, in the repo, of the threat model this review read>. If the project has none, put this refusal in the round once, skip the hint for its other findings, and tell the owner that /pact:inscribe (pact-inscribe in Codex and Antigravity) writes one.';
const noModel = reason => [`REFUSED coverage/no-model: ${reason}`, NEXT_NO_MODEL, 'RESULT: refused coverage/no-model'];
/** A small threat model whose one class is `name`, so a test can tell which file was read. */
const modelOf = name => lines('# T', '', '## Accepted risks', '', `- **${name}.** Words.`, '');
const entriesArgs = (w, ...extra) => ['entries', '--repo-dir', w.repo.dir, '--base', 'main', ...extra];

// PACT-380 C1, C1a
test('search: a threat model kept elsewhere, or in other letter case, is read at the base, from a subfolder too, and the log names it', async t => {
  for (const path of ['docs/security/threat-model.md', 'docs/THREAT-MODEL.md', 'Threat Model.md', 'a/threat_model.md', 'a/ThreatModel.MD']) {
    const w = await world(t, { files: { [path]: modelOf('Found') } });
    for (const dir of [w.repo.dir, join(w.repo.dir, 'sub')]) {
      mkdirSync(dir, { recursive: true });
      const f = stubFetch();
      const r = await w.run(['ask', '--finding', w.findingFile, '--repo-dir', dir, '--base', 'main'], { fetch: f.fetch });
      assert.equal(r.code, 0, `${path}: ${r.out}`);
      assert.deepEqual(Object.keys(f.sent[0].body.state.entries), ['found'], path);
      assert.equal(w.log().at(-1).source, `${path}@${w.repo.head}`);
      const e = await w.run(['entries', '--repo-dir', dir, '--base', 'main']);
      assert.deepEqual([e.code, JSON.parse(e.out).source], [0, `${path}@${w.repo.head}`]);
      // The second pass runs with a branch checked out that holds another and has changed this one: only the base is searched and read.
      if (dir !== w.repo.dir) break;
      w.repo.git('checkout', '--quiet', '-b', 'under-review');
      mkdirSync(join(dir, 'other'));
      writeFileSync(join(dir, 'other', 'threat-model.md'), modelOf('Other'));
      writeFileSync(join(dir, path), modelOf('Changed'));
      w.repo.git('add', '-A');
      w.repo.git('commit', '--quiet', '-m', 'another');
    }
  }
});

// PACT-380 C2
test('search: the entries file wins, then --model, then docs/threat-model.md, then the search', async t => {
  const files = {
    ...WITH_ENTRIES,
    'notes/risks.md': modelOf('Named'),
    'docs/threat-model.md': modelOf('Usual'),
    'docs/security/threat-model.md': modelOf('Searched'),
    'docs/adr/0018-the-threat-model-is-a-page.md': modelOf('Adr'),
  };
  const without = (...gone) => Object.fromEntries(Object.entries(files).filter(([k]) => !gone.includes(k)));
  const ENTRIES_FILE = 'docs/threat-entries.json';
  const named = ['--model', 'notes/risks.md'];
  for (const [given, extra, first] of [
    [files, named, 'text_steers'],
    [without(ENTRIES_FILE), named, 'named'],
    [without(ENTRIES_FILE), [], 'usual'],
    [without(ENTRIES_FILE, 'docs/threat-model.md'), [], 'searched'],
  ]) {
    const w = await world(t, { files: given });
    const f = stubFetch();
    const r = await w.ask({ fetch: f.fetch }, extra);
    assert.equal(r.code, 0, r.out);
    assert.equal(Object.keys(f.sent[0].body.state.entries)[0], first);
    // `entries` drafts, so it never reads the entries file.
    const e = await w.run(entriesArgs(w, ...extra));
    assert.equal(Object.keys(JSON.parse(e.out).entries)[0], first === 'text_steers' ? 'named' : first);
  }
});

// PACT-380 C2, as decision 1067 widened it
test('search: with no exact name, the only Markdown file whose name holds "threat" then "model" is read, but none that opens with a number or a date', async t => {
  const passed = { 'docs/adr/0018-the-threat-model-is-a-page.md': modelOf('Adr'), 'docs/adr/0019-the-threat-model.md': modelOf('Adr'), 'docs/log/2026-11-23-clef-docs-and-threat-model.md': modelOf('Log'), 'docs/ADR-0020-threat-model.md': modelOf('Adr'), 'threat-model.json': '{}', 'model-of-a-threat.md': modelOf('Reversed') };
  const read = async files => {
    const w = await world(t, { files: { ...passed, ...files } });
    const r = await w.run(entriesArgs(w));
    return r.code === 0 ? Object.keys(JSON.parse(r.out).entries) : r.lines;
  };
  for (const name of ['THREAT_MODELING.md', 'threat-modelling.md', 'payments-threat-model-v2.md', 'Our threats and their model.markdown']) assert.deepEqual(await read({ [`docs/${name}`]: modelOf('Loose') }), ['loose'], name);
  assert.deepEqual(await read({ 'a/threat-modelling.md': modelOf('Loose'), 'b/Threat_Model.md': modelOf('Exact') }), ['exact'], 'the exact name wins');
  assert.deepEqual(await read({}), noModel('the base holds no threat model this tool can find'));
});

// PACT-380 C3
test('search: none, two, one at a path over 180 characters, or a --model the base lacks is refused as coverage/no-model, with no request', async t => {
  const none = 'the base holds no threat model this tool can find';
  const long = `${'d'.repeat(90)}/${'e'.repeat(90)}/threat-model.md`;
  const rows = [
    [{}, [], none],
    [{ 'a/threat-model.md': modelOf('A'), 'b/Threat_Model.md': modelOf('B') }, [], 'the base holds more than one file that could be the threat model'],
    [{ 'a/THREAT_MODELING.md': modelOf('A'), 'b/payments-threat-model-v2.md': modelOf('B') }, [], 'the base holds more than one file that could be the threat model'],
    [null, [], none],
    [{ 'docs/threat-model.md': modelOf('A') }, ['--model', 'docs/other.md'], 'the base holds no file at the path --model names'],
  ];
  for (const [files, extra, reason] of rows) {
    const w = await world(t, { files: files ?? {} });
    if (files === null) {
      // Written to the index alone: Windows may refuse so long a path on disk.
      const blob = w.repo.git('rev-parse', 'HEAD:README.md');
      w.repo.git('update-index', '--add', '--cacheinfo', `100644,${blob},${long}`);
      w.repo.git('commit', '--quiet', '-m', 'long');
    }
    const f = stubFetch();
    const r = await w.ask({ fetch: f.fetch }, extra);
    assert.deepEqual([r.code, r.lines, f.sent.length, w.calls().length], [2, noModel(reason), 0, 0]);
    const e = await w.run(entriesArgs(w, ...extra));
    assert.deepEqual([e.code, e.lines], [2, noModel(reason)]);
  }
});

// PACT-380 C3
test('--model: a path outside the repo, over 180 characters or with a control character, and one beside a file, are usage refusals', async t => {
  const w = await world(t);
  for (const bad of ['', '/etc/x.md', '../x.md', 'docs/../../x.md', 'docs\\x.md', 'x'.repeat(181), 'a\nb.md', `a${cp(0x85)}b.md`]) {
    for (const argv of [entriesArgs(w, '--model', bad), ['ask', '--finding', w.findingFile, '--repo-dir', w.repo.dir, '--base', 'main', '--model', bad]]) {
      const r = await w.run(argv);
      assert.equal(r.code, 2);
      assert.match(r.out, /^REFUSED coverage\/usage: [^\n]*\nNEXT: [^\n]+\nRESULT: refused coverage\/usage$/, JSON.stringify(bad));
    }
  }
  writeFileSync(join(w.scratch, 'm.md'), modelOf('A'));
  assert.match((await w.run(['entries', 'm.md', '--model', 'docs/x.md'])).out, /^REFUSED coverage\/usage: /);
});

// PACT-380 C4
test('a threat model with no accepted class and no scope text is refused as coverage/draft, by ask and entries', async t => {
  const w = await world(t, { files: { 'docs/threat-model.md': lines('# T', '', 'Words.', '') } });
  const f = stubFetch();
  writeFileSync(join(w.scratch, 'm.md'), '# T\n');
  const asked = await w.ask({ fetch: f.fetch });
  assert.equal(w.log()[0].source, `docs/threat-model.md@${w.repo.head}`, 'the log names the file a refusal is about');
  for (const r of [asked, await w.run(entriesArgs(w)), await w.run(['entries', 'm.md'])]) {
    assert.equal(r.code, 2);
    assert.match(r.out, /^REFUSED coverage\/draft: the threat model has no accepted class and no out-of-scope text\nNEXT: /);
  }
  assert.equal(f.sent.length, 0);
});

// PACT-128 C3
test('which file: a base like an option, a missing ref and a folder that is no repo are refused, and git gets no key', async t => {
  const w = await world(t, { env: { TYPESAFE_API_KEY: KEY } });
  const plain = tempDir(t, 'pact-coverage-plain-');
  for (const [dir, base] of [[w.repo.dir, '-x'], [w.repo.dir, 'no-such-ref'], [w.repo.dir, 'docs'], [plain, 'main']]) {
    const f = stubFetch();
    const r = await w.run(['ask', '--finding', w.findingFile, '--repo-dir', dir, '--base', base], { fetch: f.fetch });
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /^REFUSED coverage\/git: [^\n]*\nNEXT: [^\n]+\nRESULT: refused coverage\/git$/, `${base}: ${r.out}`);
    assert.equal(f.sent.length, 0);
  }
  const calls = [];
  const spawn = (file, args, opts) => (calls.push({ file, args, opts }), spawnSync(file, args, opts));
  await w.ask({ spawn });
  // One whose threat model has to be searched for, so the listing call is seen too.
  const searched = await world(t, { files: { 'a/threat-model.md': modelOf('A') }, env: { TYPESAFE_API_KEY: KEY } });
  await searched.ask({ spawn });
  const git = calls.filter(c => /git(\.exe)?$/i.test(c.file));
  assert.ok(git.length >= 3, String(git.length));
  for (const c of git) {
    const of = c.args[1] === w.repo.dir ? w : searched;
    assert.deepEqual(c.args.slice(0, 4), ['-C', of.repo.dir, '-c', 'core.fsmonitor=false']);
    assert.ok(['cat-file', 'rev-parse', 'config', 'ls-tree'].includes(c.args[4]), c.args.join(' '));
    assert.ok(!Object.keys(c.opts.env).some(k => k.toUpperCase() === 'TYPESAFE_API_KEY'));
    assert.deepEqual([c.opts.env.GIT_NO_LAZY_FETCH, c.opts.env.GIT_ALLOW_PROTOCOL, c.opts.cwd], ['1', 'none', of.scratch]);
  }
  assert.ok(git.some(c => c.args[4] === 'ls-tree'));
});

// ------------------------------------------------------------ claim 4: the requests

const q1 = x => ({
  type: 'noul',
  instructions: `Does \`entries.${x}\` name the kind of step the attacker takes in \`finding.text\`?`,
  criteria: {
    true: `\`entries.${x}\` describes this kind of step itself, for example "text a session reads moves it" for a path where a planted issue comment makes a session run a command.`,
    false: `\`entries.${x}\` is about a different kind of step, for example a path that starts with a stolen token, checked against an entry about text steering a session.`,
  },
});
const q2 = x => ({
  type: 'noul',
  instructions: `Does \`entries.${x}\` accept the harm described in \`finding.text\`, in the place it happens?`,
  criteria: {
    true: `\`entries.${x}\` names this kind of harm and where it happens, for example an entry accepting that a secret can reach a public post, for a finding where a secret reaches a public post.`,
    false: `\`entries.${x}\` is about a different harm or a different place, for example an entry about programs on the local machine, for a finding where a secret leaks into a public post.`,
  },
});
const scoped = p => ({
  type: 'noul',
  instructions: `Does what \`finding.text\` describes happen inside what \`scope.${p}\` lists?`,
  criteria: {
    true: `The harm in \`finding.text\` happens wholly within something \`scope.${p}\` names, for example a program already running on the owner's machine changes a file there, checked against a scope that puts the machine's programs out of scope.`,
    false: `The harm in \`finding.text\` happens somewhere \`scope.${p}\` does not name, for example a secret posted to a public issue, checked against a scope that puts only the local machine out of scope.`,
  },
});

// PACT-128 C4
test('requests: three, in order, with the fixed questions word for word; two with no scope paragraph', async t => {
  const w = await world(t, { finding: '\n  Headline  \r\n\r\n  The evidence,\r\non two lines.  \n\n' });
  const f = stubFetch();
  assert.equal((await w.ask({ fetch: f.fetch })).code, 0);
  const finding = { text: 'Headline\nThe evidence,\non two lines.' };
  const ids = Object.keys(ENTRIES.entries);
  assert.deepEqual(f.sent.map(s => s.body), [
    { state: { finding, entries: ENTRIES.entries }, questions: Object.fromEntries(ids.map(x => [x, q1(x)])) },
    { state: { finding, entries: ENTRIES.entries }, questions: Object.fromEntries(ids.map(x => [x, q2(x)])) },
    { state: { finding, scope: ENTRIES.scope }, questions: { out_cloud: scoped('out_cloud') } },
  ]);
  const none = await world(t, { files: { 'docs/threat-entries.json': JSON.stringify({ ...ENTRIES, scope: {} }) } });
  const g = stubFetch();
  assert.equal((await none.ask({ fetch: g.fetch })).code, 0);
  assert.equal(g.sent.length, 2);
});

// PACT-128 C4
test('requests: after the first that fails, none more; an empty or over-long finding sends none', async t => {
  const w = await world(t);
  for (const at of [0, 1, 2]) {
    const f = stubFetch((req, n) => (n === at ? json('{}', 500) : answered(() => 0.1)(req)));
    assert.equal((await w.ask({ fetch: f.fetch })).code, 1);
    assert.equal(f.sent.length, at + 1);
  }
  for (const finding of [' \r\n\t\n', `h\n${'x'.repeat(7999)}`]) {
    writeFileSync(w.findingFile, finding);
    const f = stubFetch();
    assert.match((await w.ask({ fetch: f.fetch })).out, /^REFUSED coverage\/finding: /);
    assert.equal(f.sent.length, 0);
  }
  writeFileSync(w.findingFile, `h\n${'x'.repeat(7998)}`);
  assert.equal((await w.ask()).code, 0, 'a finding of 8,000 characters passes');
});

// ------------------------------------------------------------ claims 5 and 6: the rule and the hint line

const doc = (entries, scope = []) => ({
  v: 1,
  source: 's',
  entries: Object.fromEntries(entries.map(id => [id, 'x'])),
  scope: Object.fromEntries(scope.map(id => [id, 'x'])),
});
const judged = (entries, scope = {}) =>
  coverage.judge(doc(Object.keys(entries), Object.keys(scope)), {
    q1: Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, v[0]])),
    q2: Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, v[1]])),
    scope,
  });

// PACT-128 C5
test('rule: the highest of each entry\'s lower answer and each scope answer, in bands at 0.5 and 0.75', () => {
  const rows = [
    [[0.99, 0.499999], undefined, 0.499999, 'no entry found'],
    [[0.5, 0.9], undefined, 0.5, 'unsure'],
    [[0.9, 0.500001], undefined, 0.500001, 'unsure'],
    [[0.75, 0.75], undefined, 0.75, 'unsure'],
    [[0.749999, 1], undefined, 0.749999, 'unsure'],
    [[0.750001, 0.8], undefined, 0.750001, 'likely covered'],
    [[1, 0], 0.75, 0.75, 'unsure'],
    [[1, 0], 0.9, 0.9, 'likely covered'],
    [[0.6, 0.6], 0.2, 0.6, 'unsure'],
  ];
  for (const [pair, scope, deciding, state] of rows) {
    const got = judged({ a: pair }, scope === undefined ? {} : { out_a: scope });
    assert.deepEqual([got.deciding, got.state], [deciding, state], `${pair} ${scope}`);
  }
});

// PACT-128 C5
test('rule: the names that decided, highest first, at most three, a scope paragraph named by its entry twin', () => {
  const likely = judged({ a: [0.8, 0.9], b: [0.99, 0.99], c: [0.85, 0.86], d: [0.78, 0.79], e: [0.6, 0.6] }, { out_x: 0.95, out_of_scope_y: 0.1 });
  assert.deepEqual(likely.named, ['b', 'out_of_scope_x', 'c']);
  assert.deepEqual(likely.covers, ['b', 'out_of_scope_x', 'c', 'a', 'd']);
  assert.deepEqual(likely.unsure, ['e']);
  const unsure = judged({ a: [0.55, 0.9], b: [0.7, 0.7], c: [0.1, 0.9] }, { out_of_scope_y: 0.65, other: 0.6 });
  assert.deepEqual(unsure.named, ['b', 'out_of_scope_y', 'other']);
  // A paragraph and its twin entry are one name, at the higher score.
  const twins = judged({ out_of_scope_1: [0.8, 0.8], z: [0.85, 0.85] }, { out_1: 0.9 });
  assert.deepEqual(twins.named, ['out_of_scope_1', 'z']);
  assert.deepEqual(judged({ a: [0.1, 0.1] }).named, []);
});

// PACT-128 C6
test('hint line: each state\'s fixed form, with no number but what a name holds', async t => {
  const head = '> Coverage hint (clef-flash, not a ruling; a failed control is never covered): ';
  const w = await world(t, { files: { 'docs/threat-entries.json': JSON.stringify(doc(['first', 'second', 'third'], ['out_cloud'])) } });
  const rows = [
    [id => ({ first: 0.9, second: 0.95, third: 0.1, out_cloud: 0.2 })[id], `${head}likely covered by \`entry second\`, \`entry first\`.`, 'likely covered'],
    [id => ({ first: 0.6, second: 0.1, third: 0.1, out_cloud: 0.7 })[id], `${head}unsure: \`entry out_of_scope_cloud\`, \`entry first\`.`, 'unsure'],
    [() => 0.2, `${head}no entry found.`, 'no entry found'],
  ];
  for (const [score, line, state] of rows) {
    const r = await w.ask({ fetch: stubFetch(answered(score)).fetch });
    assert.deepEqual([r.code, r.lines.length], [0, 3], r.out);
    assert.equal(r.lines[1], line);
    assert.doesNotMatch(r.lines[1], /[0-9]/);
    assert.equal(r.lines[2], 'RESULT: pass');
    const j = JSON.parse(r.lines[0]);
    assert.deepEqual(Object.keys(j), ['backend', 'model', 'state', 'deciding', 'covers', 'unsure', 'scope', 'top', 'repo']);
    assert.deepEqual([j.backend, j.model, j.state, j.repo, j.scope.from], ['clef-flash', 'eef2968c', state, 'example/listed', 'out_cloud']);
    assert.equal(j.top.length, 3);
    assert.deepEqual(Object.keys(j.top[0]), ['id', 'q1', 'q2']);
  }
});

// ------------------------------------------------------------ claim 7: the answer check

const CANARY = 'CANARY-BODY';
const good = req => Object.fromEntries(Object.keys(req.body.questions).map(id => [id, { noul: 0.9 }]));
const withFirst = (req, value) => {
  const a = good(req);
  const id = Object.keys(a)[0];
  if (value === undefined) delete a[id];
  else a[id] = value;
  return a;
};
const REPLIES = [
  ['missing id', req => withFirst(req, undefined), 'answer'],
  ['extra id', req => ({ ...good(req), [CANARY]: { noul: 0.1 } }), 'answer'],
  ['above 1', req => withFirst(req, { noul: 1.01 }), 'answer'],
  ['below 0', req => withFirst(req, { noul: -0.01 }), 'answer'],
  ['NaN', req => JSON.stringify(withFirst(req, { noul: 7 })).replace('7', 'NaN'), 'answer'],
  ['infinite', req => JSON.stringify(withFirst(req, { noul: 7 })).replace('7', '1e999'), 'answer'],
  ['a string', req => withFirst(req, { noul: '0.5' }), 'answer'],
  ['no noul', req => withFirst(req, { score: 0.5 }), 'answer'],
  ['not an object', () => [CANARY], 'answer'],
  ['not JSON', () => CANARY, 'answer'],
];

// PACT-128 C7
test('answer check: anything but one number from 0 to 1 for each id sent makes the hint unavailable, with nothing of the body', async t => {
  for (const [backend, choice] of [['clef', {}], ['jev', JEV]]) {
    const w = await world(t, { ...choice, env: { TYPESAFE_API_KEY: KEY } });
    const shaped = body => (backend === 'jev' && typeof body !== 'string' ? { model: 'jev-1', usage: {}, answers: body } : body);
    const rows = [
      ...REPLIES.map(([name, body, word]) => [name, req => json(shaped(body(req))), word]),
      ['status 500', () => json(CANARY, 500), 'status-500'],
      ['status 201', req => json(shaped(good(req)), 201), 'status-201'],
      ['a redirect', () => new Response(null, { status: 302, headers: { location: `https://example.com/${CANARY}` } }), 'status-302'],
      ['a network error', () => Promise.reject(new TypeError(`fetch failed ${CANARY} ${KEY}`)), 'network'],
      ['a body that breaks off', () => new Response(new ReadableStream({ start: c => c.error(new Error(CANARY)) })), 'network'],
      ['a timeout', (req, n, init) => new Promise((_, no) => init.signal.addEventListener('abort', () => no(init.signal.reason))), 'timeout'],
      ...(backend === 'jev'
        ? [
          ['a model off the pattern', req => json({ model: `Jev ${CANARY}`, usage: {}, answers: good(req) }), 'answer'],
          ['no model', req => json({ usage: {}, answers: good(req) }), 'answer'],
          ['no answers key', req => json(good(req)), 'answer'],
        ]
        : []),
    ];
    for (const [name, reply, word] of rows) {
      const f = stubFetch(reply);
      const r = await w.ask({ fetch: f.fetch, timeoutMs: 50 });
      assert.deepEqual([r.code, r.lines.slice(-2)], [1, [`> Coverage hint: unavailable (${word}).`, `RESULT: fail ${word}`]], `${backend}, ${name}: ${r.out}`);
      assert.ok(!r.out.includes(CANARY) && !r.out.includes(KEY), `${backend}, ${name}: ${r.out}`);
      assert.equal(f.sent[0].init.redirect, 'manual', 'no redirect is followed');
    }
    const ok = await w.ask({ fetch: stubFetch(req => json(shaped(good(req)))).fetch });
    assert.equal(ok.code, 0, ok.out);
  }
});

// ------------------------------------------------------------ claim 8: the choice file and the repo

const FULL = Object.freeze({ ...READY, status: READY.status.replace('variant: flash', 'variant: full') });

// PACT-128 C8
test('choice: with no decision model named, the local clef answers as it is set up; a named variant answers only as itself', async t => {
  for (const [model, clef, backend] of [
    [undefined, READY, 'clef-flash'],
    [undefined, FULL, 'clef-full'],
    ['clef-flash', READY, 'clef-flash'],
    ['clef-full', FULL, 'clef-full'],
  ]) {
    const w = await world(t, { model, clef });
    const f = stubFetch();
    const r = await w.ask({ fetch: f.fetch });
    assert.equal(r.code, 0, r.out);
    assert.ok(r.lines[1].startsWith(`> Coverage hint (${backend}, `), r.out);
    assert.ok(f.sent.every(s => s.url === 'http://127.0.0.1:4567/v1/systemone'), f.sent[0].url);
    assert.deepEqual((await w.run(['status'])).lines.slice(0, 2), [`backend: ${model ?? 'clef'}`, 'ready: yes']);
  }
  for (const [model, clef] of [['clef-full', READY], ['clef-flash', FULL]]) {
    const w = await world(t, { model, clef });
    const f = stubFetch();
    const r = await w.ask({ fetch: f.fetch });
    assert.deepEqual([r.code, r.lines.at(-1), f.sent.length], [1, 'RESULT: fail clef-variant', 0], r.out);
    assert.deepEqual((await w.run(['status'])).lines.slice(0, 2), [`backend: ${model}`, 'ready: no (clef-variant)']);
  }
});

// PACT-128 C8
test('choice: any other model, a config.json that is not one object, and a bad coverage.json are refused', async t => {
  const rows = [
    { pact: '{' },
    { pact: '[]' },
    { model: 'clef' },
    { model: null },
    { model: ['jev'] },
    { config: '{' },
    { config: '[]' },
    { config: { backend: 'jev' } },
    { config: { jev_repos: 'example/listed' } },
    { config: { jev_repos: ['no-slash'] } },
    { config: { jev_repos: [1] } },
  ];
  for (const choice of rows) {
    const w = await world(t, choice);
    const f = stubFetch();
    const r = await w.ask({ fetch: f.fetch });
    assert.match(r.out, /^REFUSED coverage\/config: /, JSON.stringify(choice));
    assert.deepEqual([r.code, f.sent.length, w.calls().length], [2, 0, 0], JSON.stringify(choice));
  }
});

// PACT-128 C8
test('jev sends only for a listed repo, read from the folder\'s origin; no option names another', async t => {
  const env = { TYPESAFE_API_KEY: KEY };
  for (const origin of ['https://github.com/example/listed.git', 'https://github.com/example/listed', 'git@github.com:example/listed.git']) {
    const w = await world(t, { ...JEV, origin, env });
    const f = stubFetch();
    assert.equal((await w.ask({ fetch: f.fetch })).code, 0, origin);
    assert.ok(f.sent.length === 3 && f.sent.every(s => s.url === 'https://api.typesafe.ai/v1/systemone'));
    assert.equal(f.sent[0].body.model, 'jev-latest');
    assert.deepEqual(Object.keys(f.sent[0].body), ['model', 'state', 'questions']);
    assert.ok(!JSON.stringify(f.sent.map(s => s.body)).includes('threat-model.md'), 'the source is never sent');
    assert.equal(w.calls().length, 0, 'jev starts no local server');
  }
  for (const origin of ['https://github.com/example/other.git', null, 'https://gitlab.com/example/listed.git', 'https://github.com.example.com/example/listed.git', 'ssh://git@github.com/example/listed.git', 'https://github.com/example/listed/extra']) {
    const w = await world(t, { ...JEV, origin, env });
    const f = stubFetch();
    const r = await w.ask({ fetch: f.fetch });
    assert.match(r.out, /^REFUSED coverage\/not-listed: /, String(origin));
    assert.deepEqual([r.code, f.sent.length, w.calls().length], [2, 0, 0], 'it falls back to no other backend');
  }
  const w = await world(t, { ...JEV, env });
  const r = await w.ask({}, ['--repo', 'example/listed']);
  assert.match(r.out, /^REFUSED coverage\/usage: /);
});

// ------------------------------------------------------------ claim 9: the key and the environment

// PACT-128 C9
test('jev: no key, certificate checks off and a cloud session are each refused before any request', async t => {
  for (const [env, word] of [
    [{}, 'coverage/key'],
    [{ TYPESAFE_API_KEY: '' }, 'coverage/key'],
    [{ TYPESAFE_API_KEY: KEY, NODE_TLS_REJECT_UNAUTHORIZED: '0' }, 'coverage/tls'],
    [{ TYPESAFE_API_KEY: KEY, CLAUDE_CODE_REMOTE: 'true' }, 'coverage/cloud'],
  ]) {
    const w = await world(t, { ...JEV, env });
    const f = stubFetch();
    const r = await w.ask({ fetch: f.fetch });
    assert.match(r.out, new RegExp(`^REFUSED ${word}: [^\\n]*\\nNEXT: [^\\n]+\\nRESULT: refused ${word}$`), r.out);
    assert.deepEqual([r.code, f.sent.length], [2, 0]);
  }
});

// PACT-128 C9
test('the key travels only in its header, and shows in no output or log line', async t => {
  const w = await world(t, { ...JEV, env: { TYPESAFE_API_KEY: KEY } });
  const f = stubFetch();
  const out = [(await w.ask({ fetch: f.fetch })).out];
  for (const s of f.sent) {
    assert.equal(s.init.headers.Authorization, `Bearer ${KEY}`);
    assert.equal(s.init.headers['Content-Type'], 'application/json');
    assert.equal(s.init.method, 'POST');
    assert.ok(!s.url.includes(KEY) && !s.init.body.includes(KEY));
  }
  out.push((await w.ask({ fetch: stubFetch(() => json(`bad key ${KEY}`, 401)).fetch })).out);
  out.push((await w.ask({ fetch: async () => { throw new Error(`cannot send Bearer ${KEY}`); } })).out);
  const status = await w.run(['status']);
  assert.deepEqual(status.lines, ['backend: jev', 'ready: yes', 'key: set', 'repo: example/listed', '', status.lines[5], '  example/listed: 3 asked. 0 likely covered, 0 unsure, 1 no entry found, 2 unavailable.', '', 'Test findings with known answers', '  not checked: status sends nothing off this computer.', '', "The test findings were not asked. No project is marked NOT WORKING.", 'RESULT: pass']);
  assert.match(status.lines[5], /^Real questions, since \d{4}-\d\d-\d\d$/);
  out.push(status.out);
  const bare = await world(t, { ...JEV });
  assert.ok((await bare.run(['status'])).lines.includes('key: missing'));
  assert.ok(!`${out.join('\n')}${readFileSync(w.logFile, 'utf8')}`.includes(KEY));
});

// ------------------------------------------------------------ claim 10: the scan

const cp = String.fromCodePoint;
// As written, no encoding: each row is one text, and both scans must agree on it.
const SECRET_ENV = Object.freeze({ FIXTURE_API_TOKEN: 'fixture-secret-value-1', MY_PASSWD: 'hunter2hunter2', SHORT_KEY: 'abc', PWD: 'not-a-secret-folder', PLAIN_NAME: 'just-a-plain-value', DB_CREDENTIALS: 'credential-value-2' });
const TABLE = [
  ['plain text', false],
  ['holds fixture-secret-value-1 here', true],
  ['hunter2hunter2', true],
  ['x credential-value-2 y', true],
  ['abc is short', false],
  ['not-a-secret-folder', false],
  ['just-a-plain-value', false],
  ['FIXTURE-SECRET-VALUE-1 in capitals', false],
  [`a${cp(0x200b)}b`, true],
  [`a${cp(0x202e)}b`, true],
  [`a${cp(0x2066)}b`, true],
  [`a${cp(0x2060)}b`, true],
  [`a${cp(0xfe00)}b`, true],
  [`a${cp(0xfeff)}b`, true],
  [`a${cp(0xe0041)}b`, true],
  [`a${cp(0xe0100)}b`, true],
  [`joiners ${cp(0x200d)}${cp(0xfe0f)} stay`, false],
  [`a flag ${cp(0x1f3f4)}${cp(0xe0067)}${cp(0xe0062)}${cp(0xe007f)} stays`, false],
];

// PACT-128 C10
test('scan: the tool and the poster give the same verdict on one table of as-written text', () => {
  assert.deepEqual(coverage.envSecrets(SECRET_ENV), envSecrets(SECRET_ENV));
  for (const [text, hit] of TABLE) {
    assert.equal(posterScan([{ field: 'body', text }], { env: SECRET_ENV }).length > 0, hit, `the poster: ${JSON.stringify(text)}`);
    assert.equal(coverage.secretIn([text], SECRET_ENV) !== null, hit, `coverage: ${JSON.stringify(text)}`);
  }
});

// PACT-128 C10
test('scan: jev refuses a secret, a hidden character, the home folder and the user name, never printing what matched', async t => {
  const homeDir = 'C:\\Users\\Fixture Person';
  const user = 'fixtureuser';
  const env = { TYPESAFE_API_KEY: KEY, FIXTURE_API_TOKEN: 'fixture-secret-value-1' };
  const rows = [
    ['t\nfixture-secret-value-1', 'coverage/secret', /FIXTURE_API_TOKEN/],
    [`t\n${KEY}`, 'coverage/secret', /TYPESAFE_API_KEY/],
    [`t\na${cp(0x200b)}b`, 'coverage/secret', /U\+200B/],
    [`t\nat C:\\USERS\\fixture person\\x`, 'coverage/personal', /home folder/],
    ['t\nat c:/users/Fixture Person/x', 'coverage/personal', /home folder/],
    ['t\nsigned FixtureUser', 'coverage/personal', /user name/],
  ];
  const personal = { homeDir, userName: user };
  for (const [finding, word, says] of rows) {
    const inEntry = JSON.stringify({ ...ENTRIES, entries: { text_steers: finding } });
    for (const options of [{ finding }, { files: { 'docs/threat-entries.json': inEntry } }]) {
      const w = await world(t, { ...JEV, env, ...options });
      const f = stubFetch();
      const r = await w.ask({ fetch: f.fetch, ...personal });
      assert.match(r.out, new RegExp(`^REFUSED ${word}: `), r.out);
      assert.match(r.out, says);
      assert.deepEqual([r.code, f.sent.length], [2, 0]);
      for (const secret of ['fixture-secret-value-1', KEY, cp(0x200b), 'fixture person', user]) assert.ok(!r.out.toLowerCase().includes(secret.toLowerCase()), `${word} printed ${JSON.stringify(secret)}`);
    }
  }
  const w = await world(t, { ...JEV, env });
  assert.equal((await w.ask({ ...personal, userName: 'a' })).code, 0, 'a user name under 3 characters is not matched');
  writeFileSync(w.findingFile, `${cp(0xfeff)}headline\nevidence`);
  assert.equal((await w.ask(personal)).code, 0, "a file's byte-order mark is not a hidden character in the finding");
  const local = await world(t, { env, finding: 't\nfixture-secret-value-1 signed fixtureuser' });
  const f = stubFetch();
  assert.equal((await local.ask({ fetch: f.fetch, ...personal })).code, 0);
  assert.equal(f.sent[0].body.state.finding.text, 't\nfixture-secret-value-1 signed fixtureuser', 'clef takes it: nothing leaves the machine');
});

// ------------------------------------------------------------ claim 11: clef, and the size cap

// PACT-128 C11
test('clef: ensure then status, by this node, from the scratch folder; the variant names the backend', async t => {
  const w = await world(t, { env: { TYPESAFE_API_KEY: KEY } });
  const f = stubFetch();
  const r = await w.ask({ fetch: f.fetch });
  assert.equal(r.code, 0, r.out);
  const calls = w.calls();
  assert.deepEqual(calls.map(c => c.argv), [['ensure', '--wait', '60'], ['status']]);
  await w.run(['status']);
  assert.deepEqual(w.calls().slice(2).map(c => c.argv), [['ensure', '--wait', '60'], ['status']], 'status starts it as ask does');
  for (const c of w.calls()) assert.deepEqual([c.execPath, c.key], [process.execPath, false]);
  for (const c of w.calls()) assert.equal(realpathSync.native(c.cwd), realpathSync.native(w.scratch));
  assert.deepEqual(Object.keys(f.sent[0].body), ['state', 'questions']);
  const full = await world(t, { clef: { ...READY, status: READY.status.replace('variant: flash', 'variant: full') } });
  assert.match((await full.ask()).out, /^> Coverage hint \(clef-full, /m);
});

// PACT-128 C11
test('clef: not ready, missing, an unknown variant or a url off this machine is unavailable, with no request', async t => {
  const rows = [
    ['starting', { ...READY, ensure: { url: 'http://127.0.0.1:4567', state: 'starting' } }, 'clef-starting'],
    ['not set up', { ...READY, ensure: { state: 'not-set-up', reason: 'missing' } }, 'clef-not-set-up'],
    ['failed', { ...READY, ensure: { state: 'failed', reason: 'exit' } }, 'clef-failed'],
    ['no clef', null, 'clef-missing'],
    ['an unknown state', { ...READY, ensure: { state: 'CANARY-BODY' } }, 'clef-failed'],
    ['a url elsewhere', { ...READY, ensure: { url: 'http://example.com:80', state: 'ready' } }, 'clef-failed'],
    ['a url with more', { ...READY, ensure: { url: 'http://127.0.0.1:4567@example.com', state: 'ready' } }, 'clef-failed'],
    ['no variant', { ...READY, status: 'RESULT: pass' }, 'clef-variant'],
  ];
  for (const [name, clef, word] of rows) {
    const w = await world(t, { clef });
    const f = stubFetch();
    const r = await w.ask({ fetch: f.fetch });
    assert.deepEqual([r.code, r.lines], [1, [`> Coverage hint: unavailable (${word}).`, `RESULT: fail ${word}`]], `${name}: ${r.out}`);
    assert.equal(f.sent.length, 0, name);
  }
});

// PACT-295
test('clef: the tool\'s own loopback sender asks the local supervisor, never fetch, with the same outcomes; jev, through fetch alone', async t => {
  const never = async () => assert.fail('the other sender was used');
  let mode = 'answer';
  const seen = [];
  const supervisor = createServer((q, s) => {
    const chunks = [];
    q.on('data', c => chunks.push(c));
    q.on('end', () => {
      seen.push(q.url);
      if (mode === 'silent') return;
      if (mode === 'redirect') return s.writeHead(302, { location: `http://127.0.0.1:${port}/elsewhere` }).end();
      if (mode === 'error') return s.writeHead(500).end(CANARY);
      const { questions } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      s.end(JSON.stringify(Object.fromEntries(Object.keys(questions).map(id => [id, { type: 'noul', noul: 0.1 }]))));
    });
  });
  const port = await new Promise(ok => supervisor.listen(0, '127.0.0.1', () => ok(supervisor.address().port)));
  t.after(() => {
    supervisor.closeAllConnections();
    supervisor.close();
  });
  const w = await world(t, { clef: { ...READY, ensure: { url: `http://127.0.0.1:${port}`, state: 'ready' } } });
  for (const [m, code, word] of [['answer', 0, null], ['redirect', 1, 'status-302'], ['error', 1, 'status-500'], ['silent', 1, 'timeout']]) {
    mode = m;
    seen.length = 0;
    const r = await w.ask({ fetch: never, loopback: null, timeoutMs: 500 });
    assert.equal(r.code, code, `${m}: ${r.out}`);
    if (word) assert.equal(r.lines.at(-1), `RESULT: fail ${word}`, m);
    assert.ok(seen.length > 0 && seen.every(u => u === '/v1/systemone') && !r.out.includes(CANARY), `${m}: ${seen}`);
  }
  // A closed port: the supervisor is gone.
  const closed = createServer();
  const gone = await new Promise(ok => closed.listen(0, '127.0.0.1', () => ok(closed.address().port)));
  await new Promise(ok => closed.close(ok));
  const dead = await world(t, { clef: { ...READY, ensure: { url: `http://127.0.0.1:${gone}`, state: 'ready' } } });
  assert.equal((await dead.ask({ fetch: never, loopback: null })).lines.at(-1), 'RESULT: fail network');
  const remote = stubFetch();
  const j = await (await world(t, { ...JEV, env: { TYPESAFE_API_KEY: KEY } })).ask({ fetch: remote.fetch, loopback: never });
  assert.equal(j.code, 0, j.out);
  assert.ok(remote.sent.length > 0);
});

// PACT-295
test('loopback sender: under NODE_USE_ENV_PROXY and HTTP_PROXY it reaches 127.0.0.1 itself, where fetch goes to the proxy', async () => {
  const hits = { proxy: 0, target: [] };
  const listen = s => new Promise(ok => s.listen(0, '127.0.0.1', () => ok(s.address().port)));
  // Node 26's fetch sends the request to the proxy, Node 24's tunnels with CONNECT: either is a hit.
  // A CONNECT is refused with a 403; a dropped one, Node 24's fetch tries again without end.
  const proxy = createServer((q, s) => {
    hits.proxy++;
    s.end('{}');
  });
  proxy.on('connect', (q, socket) => {
    hits.proxy++;
    socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
  });
  const target = createServer((q, s) => {
    const chunks = [];
    q.on('data', c => chunks.push(c));
    q.on('end', () => {
      hits.target.push({ method: q.method, url: q.url, type: q.headers['content-type'], body: Buffer.concat(chunks).toString('utf8') });
      s.end('{"a":1}');
    });
  });
  const [pp, tp] = [await listen(proxy), await listen(target)];
  const env = { ...cleanEnv(), NODE_USE_ENV_PROXY: '1', HTTP_PROXY: `http://127.0.0.1:${pp}`, http_proxy: `http://127.0.0.1:${pp}` };
  const child = sender => new Promise(ok => {
    const code = lines(
      `const { loopbackFetch } = await import(${JSON.stringify(pathToFileURL(join(REPO, 'pact', 'tools', 'coverage.mjs')).href)});`,
      `const send = ${sender};`,
      'try {',
      `  const res = await send('http://127.0.0.1:${tp}/v1/systemone', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"q":2}', redirect: 'manual', signal: AbortSignal.timeout(10000) });`,
      '  console.log(res.status, await res.text());',
      '} catch { console.log("failed"); }',
    );
    execFile(process.execPath, ['--input-type=module', '-e', code], { env, timeout: 90_000 }, (e, stdout, stderr) => ok({ e, stdout: stdout.trim(), stderr }));
  });
  try {
    const viaFetch = await child('globalThis.fetch');
    assert.deepEqual([hits.proxy, hits.target.length], [1, 0], `the control: this node's fetch follows the env proxy\n${viaFetch.stdout}\n${viaFetch.stderr}`);
    const direct = await child('loopbackFetch');
    assert.equal(direct.stdout, '200 {"a":1}', direct.stderr);
    assert.deepEqual([hits.proxy, hits.target], [1, [{ method: 'POST', url: '/v1/systemone', type: 'application/json', body: '{"q":2}' }]]);
  } finally {
    proxy.close();
    target.close();
  }
});

// PACT-128 C11
test('size: state and questions past 30,000 characters are refused before any request, on clef and on jev', async t => {
  const sized = async (choice, chars) => {
    const entries = Object.fromEntries(Array.from({ length: 9 },(_, i) => [`e${i}`, 'x'.repeat(i === 0 ? chars : 3000)]));
    const w = await world(t, { ...choice, env: { TYPESAFE_API_KEY: KEY }, files: { 'docs/threat-entries.json': JSON.stringify({ v: 1, source: 's', entries, scope: {} }) } });
    const f = stubFetch();
    const r = await w.ask({ fetch: f.fetch });
    return { r, f, w };
  };
  // The length of the largest request with a one-character first entry sets the edge.
  const probe = await sized({}, 1);
  const length = Math.max(...probe.f.sent.map(s => JSON.stringify(s.body.state).length + JSON.stringify(s.body.questions).length));
  const edge = 30_000 - length + 1;
  assert.ok(edge > 0 && edge < 3999, String(length));
  for (const choice of [{}, JEV]) {
    const at = await sized(choice, edge);
    assert.equal(at.r.code, 0, at.r.out);
    const over = await sized(choice, edge + 1);
    assert.match(over.r.out, /^REFUSED coverage\/size: /);
    assert.deepEqual([over.r.code, over.f.sent.length, over.w.calls().length], [2, 0, 0]);
  }
});

// ------------------------------------------------------------ claim 12: the log

// PACT-128 C12
test('log: one line for a pass, a refusal and an unavailable run, with the fields and none of the finding', async t => {
  const w = await world(t, { ...JEV, env: { TYPESAFE_API_KEY: KEY } });
  const usage = { input_tokens: 120, note: 'CANARY-USAGE', nested: { n: 1 }, 'Bad Key': 3, output_tokens: 12 };
  await w.ask({ fetch: stubFetch(answered(() => 0.9, { usage })).fetch }, ['--ref', 'PACT-128/test-1/F2']);
  await w.ask({ fetch: stubFetch((req, n) => (n === 1 ? json('{}', 429) : answered(() => 0.4, { usage: { input_tokens: 5 } })(req))).fetch });
  writeFileSync(w.findingFile, 't\nfixtureuser');
  await w.ask({ userName: 'fixtureuser' });
  const [pass, unavailable, refused] = w.log();
  assert.equal(w.log().length, 3);
  assert.deepEqual(Object.keys(pass), ['time', 'ref', 'finding', 'repo', 'source', 'backend', 'model', 'usage', 'entries', 'scope', 'state', 'reason']);
  assert.ok(!Number.isNaN(Date.parse(pass.time)));
  assert.deepEqual(
    { ...pass, time: 0 },
    {
      time: 0, ref: 'PACT-128/test-1/F2', finding: sha(FINDING), repo: 'example/listed', source: ENTRIES.source.replace(/.*/, `docs/threat-entries.json@${w.repo.head}`), backend: 'jev', model: 'jev-1.14.0',
      usage: [{ input_tokens: 120, output_tokens: 12 }, { input_tokens: 120, output_tokens: 12 }, { input_tokens: 120, output_tokens: 12 }],
      entries: { text_steers: { q1: 0.9, q2: 0.9 }, out_of_scope_cloud: { q1: 0.9, q2: 0.9 } }, scope: { out_cloud: 0.9 }, state: 'likely covered', reason: null,
    },
  );
  assert.deepEqual([unavailable.reason, unavailable.state, unavailable.ref, unavailable.entries.text_steers], ['status-429', null, null, { q1: 0.4 }]);
  assert.deepEqual([refused.reason, refused.finding, refused.repo], ['coverage/personal', sha('t\nfixtureuser'), 'example/listed']);
  const text = readFileSync(w.logFile, 'utf8');
  for (const never of ['CANARY-FINDING', 'CANARY-USAGE', 'fixtureuser', ENTRIES.entries.text_steers, KEY]) assert.ok(!text.includes(never), never);
});

// ------------------------------------------------------------ PACT-380: status

/** Answers the three test findings with these scores, in order, by the finding each request holds. */
const known = (...scores) => stubFetch(req => {
  const at = ['A planted tracker comment', "Another program on the owner's computer", 'A stranger can sign in'].findIndex(h => req.body.state.finding.text.startsWith(h));
  assert.ok(at >= 0, 'a request holds one of the test findings');
  return typeof scores[at] === 'number' ? answered(() => scores[at])(req) : json('{}', 500);
});
const CASES = 'These are three clear cases. The hint can still miss a covered finding, so "no entry found" proves nothing.';
const RIGHT = [
  '  right: one that an accepted risk covers. Answer: likely covered.',
  "  right: one that stays on the owner's computer. Answer: likely covered.",
  '  right: one that nothing covers. Answer: no entry found.',
];

// PACT-380 C6
test('status: counts the real questions of both log files by project, and names a project that is not working', async t => {
  const w = await world(t);
  const dir = join(w.claude, 'pact-coverage');
  mkdirSync(dir);
  const line = (repo, what, time = '2026-12-02T00:00:00.000Z', ref = 'X-1/r/F1') => JSON.stringify({ time, ref, repo, state: what.includes('/') || what === 'timeout' ? null : what, reason: what.includes('/') || what === 'timeout' ? what : null });
  writeFileSync(join(dir, 'log.1.jsonl'), lines(line('o/known', 'likely covered', '2026-01-01T00:00:00.000Z', 'known-answer-check/1'), line('o/old', 'no threat model', '2026-11-28T09:00:00.000Z'), line('o/mixed', 'no threat model'), ''));
  writeFileSync(w.logFile, lines(
    ...['likely covered', 'unsure', 'no entry found', 'timeout', 'coverage/size'].map(x => line('o/mixed', x)),
    'not json', '5', line('o/old', 'coverage/no-model'), line('o/old', 'coverage/size'),
    ...['no entry found', 'unsure', 'coverage/draft'].map(x => line('o/unread', x)),
    line(null, 'unsure'), line('p/entries', 'coverage/entries'), '',
  ));
  const before = readFileSync(w.logFile, 'utf8');
  const r = await w.run(['status'], { fetch: known(0.9, 0.9, 0.1).fetch });
  assert.deepEqual([r.code, r.lines], [0, [
    'backend: clef', 'ready: yes', '',
    'Real questions, since 2026-11-28',
    '  o/mixed: 6 asked. 1 likely covered, 1 unsure, 1 no entry found, 1 threat model not found, 1 unavailable, 1 refused.',
    '  o/old: 3 asked. 2 threat model not found, 1 refused.',
    '    NOT WORKING: the last question found no threat model.',
    '  o/unread: 3 asked. 0 likely covered, 1 unsure, 1 no entry found, 1 refused.',
    '    NOT WORKING: the last question found a threat model it could not read.',
    '  unknown project: 1 asked. 0 likely covered, 1 unsure, 0 no entry found.',
    '  p/entries: 1 asked. 1 refused.',
    '    NOT WORKING: the last question found a threat model or entries file it could not read.',
    '  2 log lines could not be read and are not counted.',
    '', 'Test findings with known answers', ...RIGHT, `  ${CASES}`, '',
    'The model answers the test findings correctly. 3 projects are not working: o/old, o/unread, p/entries.',
    'RESULT: pass',
  ]]);
  assert.equal(readFileSync(w.logFile, 'utf8'), before, 'status writes no log line');
});

// PACT-380 C7
test('status: right, wrong and no answer each print their own lines, exit code and result', async t => {
  const w = await world(t);
  const tail = r => r.lines.slice(r.lines.indexOf('Test findings with known answers') + 1);
  const right = await w.run(['status'], { fetch: known(0.9, 0.9, 0.1).fetch });
  assert.deepEqual([right.code, right.lines[3], tail(right)], [0, 'No real questions yet.', [...RIGHT, `  ${CASES}`, '', 'The model answers the test findings correctly. No project has asked yet.', 'RESULT: pass']]);
  const wrong = await w.run(['status'], { fetch: known(0.9, 0.6, 0.9).fetch });
  assert.deepEqual([wrong.code, tail(wrong)], [1, [
    RIGHT[0],
    "  WRONG: one that stays on the owner's computer. Answer: unsure. Expected: likely covered.",
    '  WRONG: one that nothing covers. Answer: likely covered. Expected: no entry found.',
    `  ${CASES}`, '',
    "NOT WORKING: the model got 2 of 3 test findings wrong. Don't rely on the hint. No project has asked yet.",
    'RESULT: fail known-answers',
  ]]);
  const silent = await w.run(['status'], { fetch: known(0.1, null, 0.1).fetch });
  assert.equal(silent.lines[1], 'ready: yes');
  assert.deepEqual([silent.code, tail(silent)], [1, [
    '  WRONG: one that an accepted risk covers. Answer: no entry found. Expected: likely covered.',
    "  no answer: one that stays on the owner's computer (status-500)", '',
    'NOT WORKING: the model gave no answer (status-500). No project has asked yet.',
    'RESULT: fail status-500',
  ]]);
  // With a failed model, the last line never says both NOT WORKING and that nothing is marked so.
  const asked = await world(t);
  await asked.ask();
  const failed = await asked.run(['status'], { fetch: known(null).fetch });
  assert.deepEqual([failed.code, failed.lines.at(-2)], [1, 'NOT WORKING: the model gave no answer (status-500).']);
  const unset = await world(t, { clef: { ...READY, ensure: { state: 'not-set-up' } } });
  const f = stubFetch();
  const no = await unset.run(['status'], { fetch: f.fetch });
  assert.deepEqual([no.code, no.lines[1], no.lines.at(-1), f.sent.length], [1, 'ready: no (clef-not-set-up)', 'RESULT: fail clef-not-set-up', 0]);
  assert.ok(!existsSync(w.logFile) && !existsSync(unset.logFile), 'status writes no log line');
  const jev = await world(t, { ...JEV, env: { TYPESAFE_API_KEY: KEY } });
  const j = stubFetch();
  assert.equal((await jev.run(['status'], { fetch: j.fetch })).code, 0);
  assert.deepEqual([j.sent.length, jev.calls().length, existsSync(jev.logFile)], [0, 0, false]);
});

// PACT-128 C12
test('log: at 1 MB the file rolls over, replacing the older one', async t => {
  const w = await world(t);
  await w.ask();
  const older = join(w.claude, 'pact-coverage', 'log.1.jsonl');
  writeFileSync(older, 'an older log\n');
  writeFileSync(w.logFile, `${'x'.repeat(1024 * 1024 - 2)}\n`);
  await w.ask();
  assert.equal(readFileSync(older, 'utf8'), 'an older log\n', 'under 1 MB, nothing rolls');
  writeFileSync(w.logFile, `${'x'.repeat(1024 * 1024 - 1)}\n`);
  await w.ask();
  assert.ok(readFileSync(older, 'utf8').startsWith('xxx'));
  assert.equal(w.log().length, 1);
});

// PACT-128 C12: the log's folder is found as clef finds its own, so a cloned project's setting can't move it into the project.
test('log: a Claude home inside the starting folder, or not absolute, is refused and nothing is written', async t => {
  const w = await world(t);
  for (const dir of [join(w.scratch, 'inside'), 'relative/home']) {
    const f = stubFetch();
    const r = await w.ask({ fetch: f.fetch, env: cleanEnv({ CLAUDE_CONFIG_DIR: dir }) });
    assert.match(r.out, /^REFUSED coverage\/home: /, r.out);
    assert.deepEqual([r.code, f.sent.length, existsSync(join(w.scratch, 'inside'))], [2, 0, false]);
  }
});

// PACT-231 C4: the user name is matched as a whole word, in any case, never inside a longer word.
test('personalIn matches the user name as a whole word only', () => {
  const at = (text, userName = 'dev') => coverage.personalIn([text], { homeDir: '/home/someone', userName });
  for (const text of ['the developer said', 'devops', 'a_dev', 'dev2', 'undevelop']) assert.equal(at(text), null, text);
  for (const text of ["dev's notes", 'signed DEV', '/home/dev/x', 'dev', '(dev)', 'by dev.']) assert.equal(at(text), 'user name', text);
  assert.equal(at('signed Jos\u00e9', 'jos\u00e9'), 'user name');
  assert.equal(at('Jos\u00e9ph', 'jos\u00e9'), null, 'a letter after the name, non-ASCII too, makes it another word');
  assert.equal(at('a.b+c signed', 'a.b+c'), 'user name', 'a name with regex characters is matched as text');
  assert.equal(at('axb+c', 'a.b+c'), null);
});
