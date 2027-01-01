// #262: the pact manages only the agent files it wrote and still holds as it
// wrote them. An agent file it didn't write, or one changed since the install,
// is the person's: never overwritten, deleted or recorded. Driven through
// the whole install runner, in this process, against a throwaway repo and
// --home folder; never touches ~/.claude.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { applyBoundInProcess, home, installInProcess, sharedRepo, total } from './install-harness.mts';
import { forClaude } from './text.mts';

const MINE = '---\nname: scout\ndescription: My own scout.\nmodel: haiku\n---\n\nFind things, briefly.\n';
const recorded = h => JSON.parse(readFileSync(join(h, '.pact', 'install.json'), 'utf8')).files.map(f => f.path);
const apply = async (repo, h) => {
  const r = await applyBoundInProcess(repo, h);
  assert.equal(r.code, 0, r.out);
  return r;
};

// #262: a pact agent edited in place is the person's from then on, and stays theirs until they delete it.
test('a pact agent edited in place is yours: no drift, left as is, dropped from the record, and the pact\'s comes back once you delete it', async t => {
  const repo = sharedRepo();
  const h = home(t);
  await apply(repo, h);
  writeFileSync(join(h, '.claude', 'agents', 'scout.md'), MINE);
  const dry = await installInProcess(repo, h);
  assert.equal(dry.code, 0, dry.out);
  assert.equal(total(dry, 'Drift'), 0, dry.out);
  assert.equal(total(dry, 'Yours, left as is'), 1, dry.out);
  assert.match(dry.stdout, /^ {2}\.claude\/agents\/scout\.md\r?$/m, dry.out);
  await apply(repo, h);
  assert.equal(readFileSync(join(h, '.claude', 'agents', 'scout.md'), 'utf8'), MINE);
  assert.ok(!recorded(h).includes('.claude/agents/scout.md'), 'the record still lists your agent');
  // The next install leaves it too, though the record no longer lists it.
  await apply(repo, h);
  assert.equal(readFileSync(join(h, '.claude', 'agents', 'scout.md'), 'utf8'), MINE);
  // Deleted: the pact's comes back, recorded again.
  rmSync(join(h, '.claude', 'agents', 'scout.md'));
  await apply(repo, h);
  assert.equal(readFileSync(join(h, '.claude', 'agents', 'scout.md'), 'utf8'), forClaude(readFileSync(join(repo, 'pact', 'agents', 'scout.md'), 'utf8')));
  assert.ok(recorded(h).includes('.claude/agents/scout.md'));
});

// #262: a first install never lays a pact agent over one of the person's with the same name.
test('a first install leaves your agent that shares a pact agent\'s name, and does not record it', async t => {
  const repo = sharedRepo();
  const h = home(t);
  mkdirSync(join(h, '.claude', 'agents'), { recursive: true });
  writeFileSync(join(h, '.claude', 'agents', 'scout.md'), MINE);
  await apply(repo, h);
  assert.equal(readFileSync(join(h, '.claude', 'agents', 'scout.md'), 'utf8'), MINE);
  assert.ok(!recorded(h).includes('.claude/agents/scout.md'));
  assert.ok(existsSync(join(h, '.claude', 'agents', 'data-lens.md')), 'the other pact agents install');
});
