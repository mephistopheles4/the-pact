// The canary: one planted case per rule, on the line gates/checks/eslint/check.mjs expects it. Never imported or run.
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
assert.match(readFileSync(join(REPO, 'pact', 'tools', 'cleaner.mjs'), 'utf8'), /walk/);
// eslint-disable-next-line no-restricted-globals -- a comment lifts no rule
setInterval(() => {}, 10);
