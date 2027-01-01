// The canary: one planted case per rule, on the line gates/testlint/check.mts expects it. Never imported or run.
await new Promise(r => setTimeout(r, 50));
import * as timers from 'node:timers/promises';
Atomics.wait(cell, 0, 0, 20);
const started = performance.now();
const t0 = process.hrtime.bigint();
const clock = { now: Date.now };
assert.ok(Date.now() - started < 2000);
const r = spawnSync('git', ['status'], { timeout: 5000 });
test('x', { timeout: 2_000 }, () => {});
async function until(check) { for (;;) if (await check()) return; }
assert.match(readFileSync(join(REPO, 'pact', 'tools', 'cleaner.mts'), 'utf8'), /walk/);
setInterval(() => {}, 1); // eslint-disable-line -- not obeyed, and refused
// oxlint-disable-next-line -- obeyed: Oxlint drops the timer below, so the comment itself is the finding
setInterval(() => {}, 10);
/* oxlint-disable eslint-js/no-restricted-globals */ setImmediate(() => {});
/* oxlint-enable eslint-js/no-restricted-globals */
/* eslint no-restricted-globals: off */
/* global setTimeout */
setImmediate(() => {});
await import('node:timers');
assert.match(readFileSync(join(REPO, 'gates', 'install.mjs'), 'utf8'), /walk/);
/*
 global setTimeout */
import { spawnSync } from 'child_process';
const cp = (require as any)('child_process');
const fork = (await import('node:child_process')).fork;
(process as any).getBuiltinModule('node:child_process' as string);
