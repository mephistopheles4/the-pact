// The rules load by situation (PACT-382): every text a session reads is
// reachable from the rules file's table, every pact file a text names is one
// the install writes, and no file but the rules file words a checkpoint as a
// wait. These run over what the three harnesses receive from the repo's own
// payload. The last holds the public texts too (PACT-386): the README, the
// install guide, the website, Scriptorium and the scripts' messages. Each check
// is seen to fail on a planted case.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { renderHarnesses } from '../harness-render.mjs';
import { parseKnown, resolveHarnesses } from '../harnesses.mjs';
import { expectedCopySet } from '../install-core.mjs';
import { runCore } from './gate-run.mjs';
import { realAgents } from './payload.mjs';
import { REPO, assertPasses, moduleResult } from './text.mjs';
import { read, tempDir } from './tree.mjs';

// Names of a project's or a skill's own files, which the pact's texts name and the install never writes.
const NOT_PACT = new Set(['AGENTS.md', 'CLAUDE.md', 'CONTEXT.md', 'SKILL.md', 'DESIGN.md', 'CONTRIBUTING.md']);
// Wording that says who a checkpoint waits for, or that none does: only the rules file says that.
const SHARED = 'I decide|I answer|I say yes|I pick|I take it or not|comes to me|never waits?|checkpoints? (?:never |no longer )?waits?|waits (?:for|on) (?:me|my)|waits as|waits above|no stop of (?:its|their) own';
// In a session's text "you" is the session, and in a public one it is the owner. A script's "stop and tell the owner" is a stop the rules have.
const SESSION_WAITS = new RegExp(`\\b(?:${SHARED}|stop and ask|stop and tell|is mine)\\b`, 'i');
const PUBLIC_WAITS = new RegExp(`\\b(?:${SHARED}|you decide|you answer|you say yes|comes to you|waits (?:for|on) your?|do(?:es)?n['’]t wait for you|decides at every seam)\\b`, 'i');
const RULE = '"Checkpoints" and "What waits" in pact/rules.md';
// A public text's right uses of that wording: the file, the exact words, and why they are right.
const RIGHT_USES = [
  ['site/src/pages/workflows.astro', 'the change waits for your next install', 'an edit to a workflow, not a checkpoint'],
  ['builder/scriptorium.mjs', 'the pact suggests, you decide', "an agent's model and effort, which the owner sets"],
  ['docs/install.md', 'Read it before you decide', 'whether to install'],
];

/** Every text a session reads, by its path under ~/.pact/, as each known harness receives it; the rules file as `rules.md`. */
function sessionTexts(t) {
  const out = tempDir(t, 'pact-routes-out-');
  const made = runCore('render', [join(REPO, 'pact', 'rules.md'), out, tempDir(t, 'pact-routes-home-'), join(REPO, 'builder', 'default-config')]);
  assertPasses(moduleResult(made.code, made.stdout, made.stderr));
  const known = parseKnown(read(join(REPO, 'harnesses', 'known.json')));
  const harnesses = resolveHarnesses({ known, home: '/home/user', platform: 'linux', inWorkTree: null });
  const staged = readdirSync(join(REPO, 'pact'), { recursive: true, withFileTypes: true })
    .filter(e => e.isFile())
    .map(e => relative(REPO, join(e.parentPath, e.name)).replaceAll('\\', '/'));
  const installed = expectedCopySet(staged, [], [], false, harnesses)
    .filter(([, dest]) => /^\.pact\/(?:(?:workflows|references)\/)?[^/]+\.md$/.test(dest ?? ''));
  return harnesses.map(h => {
    const { files } = renderHarnesses({ rules: read(join(out, 'CLAUDE.md')), agents: new Map(), commands: new Map(), harnesses: [h] });
    const texts = new Map([['rules.md', files.get(`rendered/${h.id}/rules.md`)], ['work.md', files.get('rendered/work.md')]]);
    for (const [rel, dest] of installed) {
      const made = dest === '.pact/workflows/software-delivery.md' ? join(out, 'workflow-software-delivery.md') : join(REPO, rel);
      texts.set(dest.slice('.pact/'.length), read(made));
    }
    return { id: h.id, texts };
  });
}

/** The pact files `text`, at `from`, names: each ~/.pact/ path, and each bare file name in backticks. */
function namesIn(from, text, texts) {
  const paths = [...text.matchAll(/~\/\.pact\/([A-Za-z0-9._/-]+\.md)\b/g)].map(m => m[1]);
  const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : '';
  const bare = [...text.matchAll(/`([A-Za-z0-9._-]+\.md)`/g)]
    .map(m => m[1])
    .filter(n => !NOT_PACT.has(n))
    .map(n => [`${dir}${n}`, n, `references/${n}`].find(p => texts.has(p)) ?? n);
  return [...paths, ...bare];
}

/** What is wrong with `texts`' routes: a file the rules file never leads to, and a name that leads nowhere. */
function routeProblems(texts, agents) {
  const problems = [];
  const seen = new Set(['rules.md']);
  // A lens's reference may be named by that lens's agent file alone.
  for (const [path, text] of Object.entries(agents)) {
    for (const n of namesIn('', text, texts)) if (n.startsWith('references/')) seen.add(n);
    for (const n of namesIn('', text, texts)) if (!texts.has(n)) problems.push(`${path} names ${n}, which no install writes`);
  }
  for (const from of seen) {
    for (const n of namesIn(from, texts.get(from) ?? '', texts)) {
      if (!texts.has(n)) problems.push(`${from} names ${n}, which no install writes`);
      else seen.add(n);
    }
  }
  for (const n of texts.keys()) if (!seen.has(n)) problems.push(`nothing leads to ${n}`);
  return problems;
}

/** Each file but the rules file that words a checkpoint as a wait. */
function waitProblems(texts, waits = SESSION_WAITS) {
  return [...texts].flatMap(([name, text]) => {
    const found = name === 'rules.md' ? null : waits.exec(text.replace(/\s+/g, ' '));
    return found ? [`${name} says "${found[0]}": match ${RULE}, or cut it`] : [];
  });
}

/** The public texts that speak of checkpoints, by repo path. The built Scriptorium page holds the rules file, so its sources stand for it. */
function publicTexts() {
  const under = (dir, ext, recursive = false) => readdirSync(join(REPO, dir), { recursive, withFileTypes: true })
    .filter(e => e.isFile() && ext.test(e.name))
    .map(e => relative(REPO, join(e.parentPath, e.name)).replaceAll('\\', '/'));
  const paths = [
    'README.md', 'docs/install.md', 'builder/scriptorium.mjs', 'builder/parts.mjs', 'bin/pact.mjs',
    ...under('docs/img', /\.svg$/), ...under('site/src', /\.(?:astro|js|css)$/, true), ...under('builder/presets', /\.json$/),
    ...under('gate', /\.mjs$/), ...under('pact/hooks', /\.mjs$/),
  ];
  return new Map(paths.map(p => [p, read(join(REPO, p))]));
}

/**
 * What is wrong in the public texts: a checkpoint worded as a wait outside RIGHT_USES, and a right use no text holds.
 * Each text is read as written, then without its tags, so an `alt` and a phrase split by markup both count.
 */
function publicProblems(texts) {
  const problems = [];
  const left = new Map([...texts].map(([p, text]) => [p, text.replace(/\s+/g, ' ')]));
  for (const [path, words] of RIGHT_USES) {
    const text = left.get(path) ?? '';
    if (!text.includes(words)) problems.push(`${path} no longer says "${words}": take it out of RIGHT_USES`);
    left.set(path, text.replace(words, ''));
  }
  const bare = new Map([...left].map(([p, text]) => [p, text.replace(/<\/?[a-z][^<>]*>/gi, '')]));
  return [...new Set([...problems, ...waitProblems(left, PUBLIC_WAITS), ...waitProblems(bare, PUBLIC_WAITS)])];
}

const ROUTED = ['work.md', 'review.md', 'posting.md'];

/** The rows of the rules file's "Where to go next" table. */
function table(texts) {
  const after = texts.get('rules.md').split('## Where to go next')[1] ?? '';
  return after.split('\n## ')[0].split('\n').filter(l => l.startsWith('|')).join('\n');
}

test('every text a session reads is reachable from the rules file, and every pact file named exists', t => {
  for (const { id, texts } of sessionTexts(t)) {
    assert.ok(texts.size > 10, `${id}: the texts were found`);
    assert.deepEqual(routeProblems(texts, realAgents()), [], id);
    for (const n of ROUTED) assert.ok(table(texts).includes(`~/.pact/${n}`), `${id}: the table names ${n}`);
  }
});

test('no file but the rules file words a checkpoint as a wait', t => {
  for (const { id, texts } of sessionTexts(t)) assert.deepEqual(waitProblems(texts), [], id);
});

test('bad case: a file taken out of the table is one nothing leads to', t => {
  const [{ texts }] = sessionTexts(t);
  texts.set('rules.md', texts.get('rules.md').split('\n').filter(l => !l.includes('~/.pact/review.md')).join('\n'));
  // The files that name it too, so nothing is left to lead there.
  for (const [name, text] of texts) if (name !== 'review.md') texts.set(name, text.replaceAll('~/.pact/review.md', 'it').replaceAll('`review.md`', 'it'));
  assert.ok(routeProblems(texts, {}).includes('nothing leads to review.md'));
});

test('bad case: a name that leads nowhere', t => {
  const [{ texts }] = sessionTexts(t);
  texts.set('work.md', `${texts.get('work.md')}\nRun \`~/.pact/gone.md\` and \`lost.md\`.\n`);
  assert.deepEqual(routeProblems(texts, {}).filter(p => p.startsWith('work.md')), ['work.md names gone.md, which no install writes', 'work.md names lost.md, which no install writes']);
});

test('bad case: a wait split over two lines', t => {
  const [{ texts }] = sessionTexts(t);
  texts.set('work.md', 'A finding comes\n  to me.\n');
  assert.deepEqual(waitProblems(texts), [`work.md says "comes to me": match ${RULE}, or cut it`]);
});

test('no public text words a checkpoint as a wait', () => {
  const texts = publicTexts();
  for (const p of ['site/src/pages/moves.astro', 'site/src/components/Talk.astro', 'gate/install-core.mjs', 'pact/hooks/usage-pause.mjs', 'docs/img/fig-03-lenses.svg']) assert.ok(texts.has(p), `${p} is read`);
  assert.deepEqual(publicProblems(texts), []);
});

test('bad case: each old sentence put back in its public text is named, with the rule to match', () => {
  const old = [
    ['site/src/pages/moves.astro', 'No checkpoint waits for you; Claude Code’s own permission prompts and blocks are what stop a session.', 'checkpoint waits'],
    ['gate/install-core.mjs', "NOTE: checkpoints never wait; each is the session's own logged pick (ADR 0157).", 'checkpoints never wait'],
    ['README.md', 'past that another pair waits as a trade-off for me', 'waits as'],
    ['builder/scriptorium.mjs', 'gives the session figure before anything expensive and waits above this line', 'waits above'],
    ['site/src/pages/tools.astro', 'it doesn’t <em>wait</em> for you', 'doesn’t wait for you'],
  ];
  for (const [path, sentence, phrase] of old) {
    const texts = publicTexts();
    texts.set(path, `${texts.get(path)}\n${sentence}\n`);
    assert.deepEqual(publicProblems(texts), [`${path} says "${phrase}": match ${RULE}, or cut it`]);
  }
});

test('bad case: a right use counts once, in its own file, and one no text holds is named', () => {
  const [path, words] = RIGHT_USES[0];
  const planted = (at, change) => {
    const texts = publicTexts();
    texts.set(at, change(texts.get(at)));
    return publicProblems(texts);
  };
  const add = text => `${text}\n${words}\n`;
  assert.deepEqual(planted(path, add), [`${path} says "waits for your": match ${RULE}, or cut it`], 'a second use');
  assert.deepEqual(planted('README.md', add), [`README.md says "waits for your": match ${RULE}, or cut it`], 'another file');
  assert.deepEqual(planted(path, text => text.replace(words, '')), [`${path} no longer says "${words}": take it out of RIGHT_USES`]);
});
