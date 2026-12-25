// The canary's casts: a type over the name hides nothing. The first bad case is on line 3. Never imported or run.
type Fake = { setTimeout: (done: () => void, ms: number) => void };
(globalThis as unknown as Fake).setTimeout(() => {}, 50);
const { setTimeout: later } = globalThis as any;
AbortSignal!.timeout(5);
(require as any)('node:timers');
performance!.now();
const clock = { now: (Date as any).now };
assert.ok((Date.now() as number) - started! < 2000);
assert.ok(limit > (Date.now() satisfies number));
(spawnSync as any)('git', ['status'], { timeout: 5000 } as object);
test('x', { timeout: 2_000 as number }, () => {});
const until = (async (check: () => boolean) => check()) as any;
assert.match(readFileSync(join(REPO, 'pact', 'tools', 'cleaner.mts'), 'utf8') as string, /walk/);
(readFileSync(join(REPO, 'pact', 'tools', 'cleaner.mts'), 'utf8') as string).includes('walk');
