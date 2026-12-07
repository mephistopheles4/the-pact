// The usage-pause hook's own install switch (spec 0030 D8, C12), through the
// install: usage-pause.mjs installs while either usage line is set, apart from
// the auto-compact window, and goes when both are off. Seam A's side is in
// settings.test.mjs.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { config } from './compact-harness.mjs';
import { applyBound, home, sharedRepo } from './install-harness.mjs';

const usageScript = h => join(h, '.pact', 'hooks', 'usage-pause.mjs');
const compactScript = h => join(h, '.pact', 'hooks', 'compact-handoff.mjs');
const settings = values => ({ settings: values });

test('spec 0030 C12: usage-pause.mjs installs while a usage line is set, with the window off, and goes when both lines are off', t => {
  const repo = sharedRepo();
  const h = home(t);
  config(h, settings({ 'auto-compact-window': 0 }));
  const on = applyBound(repo, h);
  assert.equal(on.code, 0, on.out);
  assert.equal(existsSync(usageScript(h)), true, 'the default weekly line is on');
  assert.equal(existsSync(compactScript(h)), false, 'the window is off');
  config(h, settings({ 'auto-compact-window': 0, 'usage-pause': false, 'usage-pause-session': 80 }));
  const session = applyBound(repo, h);
  assert.equal(session.code, 0, session.out);
  assert.equal(existsSync(usageScript(h)), true, 'the session line alone keeps it');
  config(h, settings({ 'usage-pause': false }));
  const off = applyBound(repo, h);
  assert.equal(off.code, 0, off.out);
  assert.equal(existsSync(usageScript(h)), false, 'both lines off');
  assert.equal(existsSync(compactScript(h)), true, 'the window, on by default, follows its own switch');
});
