// PACT-497 C9: this repo has no session hooks of its own. The pact's athanor
// hook, installed on the machine, reminds sessions here. A tracked file at one
// of these paths would run in every session opened here, before the permission
// check, and a settings file can hold keys. The whole folders are checked,
// since a skill or an agent file can declare a hook too.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { REPO } from './text.mts';

test('git tracks no session hook or settings file of this repo', () => {
  const tracked = (...paths: string[]) => execFileSync('git', ['ls-files', '--', ...paths], { cwd: REPO, encoding: 'utf8' });
  assert.equal(tracked('gates/tests/run.mjs'), 'gates/tests/run.mjs\n', 'the control: git lists what it tracks');
  assert.equal(tracked(':(icase).claude', ':(icase).agents', ':(icase).codex'), '');
});
