// The renderer's command, run as a program: its output and its exit code are
// the check's own. Every other test of the renderer's decisions calls that
// check in its own process, so this one holds the command to it (PACT-517).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { childEnv, runCore } from './gate-run.mts';
import { RENDER, REPO } from './text.mts';
import { tempDir } from './tree.mts';

// Writing a gate test: a test about the program itself is a real run, apart from the tests of decisions.
test("the command prints the check's lines and exits 0 on a pass, 1 on a refusal", t => {
  const missing = join(tempDir(t, 'pact-render-src-'), 'none.md');
  for (const [src, code] of [[join(REPO, 'pact', 'rules.md'), 0], [missing, 1]] as const) {
    const home = tempDir(t, 'pact-render-home-');
    const real = spawnSync(process.execPath, [RENDER, src, tempDir(t, 'pact-render-out-'), home], { encoding: 'utf8', env: childEnv() });
    const here = runCore('render', [src, tempDir(t, 'pact-render-out-'), home]);
    assert.deepEqual([real.status, real.stdout, real.stderr], [code, here.stdout, '']);
    assert.equal(here.code, code);
  }
});
