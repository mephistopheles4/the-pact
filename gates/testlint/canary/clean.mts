// The canary's clean cases: program text in strings, hook timeouts in data, a mocked clock. Never imported or run.
edit(root, 'gates/install-run.mjs', 'async function main() {', 'async function main() {\n  setInterval(() => {}, 1000);');
const child = `setTimeout(() => process.exit(1), ${ms});`;
const hook = { type: 'command', command: 'echo mine', timeout: 5 };
t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
const old = new Date(Date.now() - 60_000);
// performance.now() in a comment
const re = /setTimeout\(/;
const r = spawnSync('git', ['status'], { timeout: 60_000 });
const copy = readFileSync(join(root, 'gates', 'install.mjs'), 'utf8');
writeTree(home, { 'args.mjs': readFileSync(join(REPO, 'pact', 'tools', 'args.mts'), 'utf8') });
const fake = { setTimeout: () => {} } as unknown as typeof globalThis;
const typed = spawnSync('git', ['status'], { timeout: 60_000 } as object);
