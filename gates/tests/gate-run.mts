// The in-process runner (#140, T10): runs a gate module's core in this
// process, through its check(argv), and returns what a child run of the
// module's wrapper gives: the exit code, stdout and stderr. The test helpers'
// gate-module runners call it. A case stays a child run
// when it varies the environment, runs a planted copy of a module, or runs
// under a test preload; childSeamA starts seam A's.
//
// The test helpers' gate-module runners live here too (#151): renderStage,
// runSeamA and childSeamA; runGate runs any other gate script as a program.
//
// Importing this file loads the four cores, which do nothing when imported
// (#155); it touches no file and starts no process. Ordinary test code
// since #189, proved by use; weakening it could let every in-process case pass.
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check as project } from '../project-core.mts';
import { check as render } from '../render-core.mjs';
import { check as review } from '../review-core.mts';
import { check as seamA } from '../seam-a-core.mts';
import { SEAM_A, lastLine } from './text.mts';

const CORES = Object.freeze({ project, render, review, 'seam-a': seamA });

/** Call `fn` with this process's stdout and stderr writes caught: { value, stdout, stderr }. Restored even on a throw. */
function catchingWrites(fn) {
  const caught = { stdout: '', stderr: '' };
  const restore = [];
  for (const name of ['stdout', 'stderr']) {
    const stream = process[name];
    const write = stream.write;
    stream.write = (chunk, enc, cb) => {
      caught[name] += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      const done = typeof enc === 'function' ? enc : cb;
      if (typeof done === 'function') done();
      return true;
    };
    restore.push(() => {
      stream.write = write;
    });
  }
  try {
    return { value: fn(), ...caught };
  } finally {
    for (const r of restore) r();
  }
}

/**
 * One call of a core's `check`, as a child run of its wrapper reports it: the
 * lines joined with a line feed after each, exit 1 when it failed. Anything
 * the check, or a module it calls, writes to stdout or stderr while it runs is
 * caught, as a child run would show it: stdout writes ahead of the lines, and
 * stderr writes as stderr, so a test that reads `out` still sees a leak there.
 * A throw is not caught: it fails the test, never passes as a code.
 */
export function runCheck(check, argv) {
  const run = catchingWrites(() => check(argv));
  const { lines, failed } = run.value ?? {};
  if (!Array.isArray(lines) || lines.some(l => typeof l !== 'string') || typeof failed !== 'boolean') throw new Error('a core returned no { lines, failed }');
  const stdout = `${run.stdout}${lines.join('\n')}\n`;
  return { code: failed ? 1 : 0, stdout, stderr: run.stderr, out: stdout + run.stderr, lines, failed };
}

/** Gate module `name`'s core, run in this process on `argv`. */
export function runCore(name, argv) {
  if (!Object.hasOwn(CORES, name)) throw new Error(`no gate core named ${JSON.stringify(name)}`);
  return runCheck(CORES[name], argv);
}

/**
 * This process's environment for a child gate run: no NODE_OPTIONS, and no
 * test-runner context, in any letter case (Windows reads names either way).
 */
export function childEnv(env = process.env) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (!/^(?:NODE_OPTIONS|NODE_TEST_CONTEXT)$/i.test(k)) out[k] = v;
  return out;
}

/** A gate script, such as a planted copy, started as a program: its exit code, stdout and stderr, and both joined as `out`. */
export function runGate(script: string, args: string[]) {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: childEnv() });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: r.stdout + r.stderr };
}

// ------------------------------------------------------------ the test helpers' runners (#151)

/**
 * Run the real renderer on the stage's rules file and put its output in its
 * place, as the install script does before seam A. With no `claudeHome`, it
 * renders against an empty home folder, so no configuration applies. A
 * stage with no rules file, or one that is not a regular file, is left as it
 * is for seam A to judge. Throws when the renderer refuses, since the install
 * would stop there.
 */
export function renderStage(root, claudeHome?) {
  const md = join(root, 'pact', 'rules.md');
  let st;
  try {
    st = lstatSync(md);
  } catch {
    return;
  }
  if (!st.isFile()) return;
  // The temp folder by its long name, as tree.mts's tempDir makes it (#351).
  const tmp = realpathSync.native(tmpdir());
  const out = mkdtempSync(join(tmp, 'pact-render-'));
  const empty = claudeHome ? null : mkdtempSync(join(tmp, 'pact-render-home-'));
  try {
    // In-process through the renderer's core (#140, T10).
    const r = runCore('render', [md, out, claudeHome ?? empty]);
    if (r.code !== 0 || lastLine(r.stdout) !== 'RESULT: pass') throw new Error(`the renderer refused the stage:\n${r.out}`);
    writeFileSync(md, readFileSync(join(out, 'CLAUDE.md')));
  } finally {
    rmSync(out, { recursive: true, force: true });
    if (empty) rmSync(empty, { recursive: true, force: true });
  }
}

/** Seam A's --harness value for an install into Claude Code alone, as the install passes it. */
export const CLAUDE_ARG = 'claude:rules+agents+commands';

/**
 * Seam A on a stage, after rendering its rules file. The real seam A runs in-process
 * through its core (#140, T10); a `script` other than the real one is a
 * planted copy, so it runs as a child (childSeamA). `commands` is the
 * --commands value and `tools` the --tools value, none by default, as the
 * install passes them with no configuration (#203, #280). `compact` is the
 * --compact value, off by default, unlike the install, which passes on with
 * no configuration (#482).
 */
export function runSeamA(root, script = SEAM_A, { commands = 'none', tools = 'none', compact = 'off', usage = 'off', harness = CLAUDE_ARG } = {}) {
  if (script !== SEAM_A) return childSeamA(root, script, { commands, tools, compact, usage, harness });
  renderStage(root);
  const { code, stdout, stderr, out } = runCore('seam-a', [root, '--commands', commands, '--tools', tools, '--compact', compact, '--usage', usage, '--harness', harness]);
  return { code, stdout, stderr, out };
}

/**
 * Seam A's wrapper `script` on a stage, as a child, rendered as
 * runSeamA does: for a planted copy, and for the wrapper tests that keep a
 * child run of the real one (#155).
 */
export function childSeamA(root, script = SEAM_A, { commands = 'none', tools = 'none', compact = 'off', usage = 'off', harness = CLAUDE_ARG } = {}) {
  renderStage(root);
  const r = spawnSync(process.execPath, [script, root, '--commands', commands, '--tools', tools, '--compact', compact, '--usage', usage, '--harness', harness], { encoding: 'utf8', env: childEnv() });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: r.stdout + r.stderr };
}

