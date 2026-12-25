// The rules load by situation (PACT-382): every text a session reads is
// reachable from the rules file's table, every pact file a text names is one
// the install writes, and no file but the rules file words a checkpoint as a
// wait. Each check runs over what the three harnesses receive from the repo's
// own payload, and is seen to fail on a planted case. The public texts are held
// to the last one among the source pins (PACT-386).
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { renderHarnesses } from '../harness-render.mts';
import { parseKnown, resolveHarnesses } from '../harnesses.mts';
import { expectedCopySet } from '../install-files.mts';
import { runCore } from './gate-run.mts';
import { realAgents } from './payload.mts';
import { REPO, WAIT_RULE, assertPasses, moduleResult, waitProblems } from './text.mts';
import { read, tempDir } from './tree.mts';

// Names of a project's or a skill's own files, which the pact's texts name and the install never writes.
const NOT_PACT = new Set(['AGENTS.md', 'CLAUDE.md', 'CONTEXT.md', 'SKILL.md', 'DESIGN.md', 'CONTRIBUTING.md']);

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

// PACT-443 C1: only Claude Code loads the project's settings file by itself, so the work file sends every harness to it.
test('the work file sends a session to the project settings file, in every harness', t => {
  for (const { id, texts } of sessionTexts(t)) assert.ok(texts.get('work.md').includes('`.claude/rules/pact-project.md`'), id);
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
  assert.deepEqual(waitProblems(texts), [`work.md says "comes to me": match ${WAIT_RULE}, or cut it`]);
});
