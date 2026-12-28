// The pact's one hook entry (PACT-361): run.mjs, copied under a temp home with
// both hooks as the install puts them, run on one stdin. Its texts are held to
// what each hook gives when it is called directly.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { copyInstalled } from './gate-files.mts';
import { tempDir } from './tree.mts';

const SID = 'abc-123';
const HANDOFF = ['--handoff', '400000'];
const HOOKS = ['run', 'compact-handoff', 'usage-pause'];
const USAGE = ['--weekly', '75', '--session', 'off'];

/** A temp home with the three scripts, a transcript past the hand-off line and a snapshot past the weekly line. */
function setup(t) {
  const h = tempDir(t, 'pact-run-home-');
  const hooks = join(h, '.pact', 'hooks');
  for (const name of HOOKS) copyInstalled(`pact/hooks/${name}.mjs`, join(hooks, `${name}.mjs`));
  const transcript = join(h, 'transcript.jsonl');
  writeFileSync(transcript, `${JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 390000 } } })}\n`);
  mkdirSync(join(h, '.pact', 'usage'));
  const now = Math.floor(Date.now() / 1000);
  writeFileSync(join(h, '.pact', 'usage', 'claude.json'), JSON.stringify({ schema: 1, harness: 'claude', at: now, five_hour: null, weekly: { used_pct: 80, resets_at: now + 86400 }, unknown: [] }));
  return { h, hooks, transcript, turn: join(h, '.pact', 'handoffs', `${SID}.turn`), heard: join(h, '.pact', 'usage', 'sessions', `claude-${SID}.json`) };
}
function node(args, input) {
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
  const r = spawnSync(process.execPath, args, { input, encoding: 'utf8', env });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const payload = (ctx, event) => JSON.stringify({ session_id: SID, transcript_path: ctx.transcript, hook_event_name: event });
const start = (ctx, script, args, event = 'PostToolBatch') => node([join(ctx.hooks, script), ...args], payload(ctx, event));
const context = r => JSON.parse(r.out).hookSpecificOutput;
const QUIET = { code: 0, out: '', err: '' };

test('PACT-361 C4: with both hooks past their lines, one JSON object holds both of today\'s texts, the hand-off\'s first', t => {
  for (const event of ['PostToolBatch', 'PostToolUse', 'UserPromptSubmit']) {
    const ctx = setup(t);
    const both = start(ctx, 'run.mjs', [...HANDOFF, ...USAGE], event);
    assert.equal(both.code, 0, both.err);
    assert.equal(JSON.parse(readFileSync(ctx.turn, 'utf8')).turn, 'nudged');
    assert.ok(existsSync(ctx.heard));
    // The same home and state again, each hook called directly, as the entries before PACT-361 did.
    rmSync(ctx.turn);
    writeFileSync(ctx.heard, '{}');
    const handoff = context(start(ctx, 'compact-handoff.mjs', ['400000'], event));
    const usage = context(start(ctx, 'usage-pause.mjs', ['hook', ...USAGE], event));
    assert.match(handoff.additionalContext, /^Your context is nearing/);
    assert.match(usage.additionalContext, /^Your weekly usage is at 80% used/);
    assert.deepEqual(context(both), { hookEventName: event, additionalContext: `${handoff.additionalContext}\n\n${usage.additionalContext}` });
  }
});

test('PACT-361 C4: each hook runs only when its arguments are there, and PreCompact\'s plain text passes through', t => {
  const ctx = setup(t);
  assert.match(context(start(ctx, 'run.mjs', USAGE)).additionalContext, /^Your weekly usage/);
  assert.equal(existsSync(ctx.turn), false, 'no --handoff, so no hand-off hook');
  assert.match(context(start(ctx, 'run.mjs', HANDOFF)).additionalContext, /^Your context is nearing/);
  writeFileSync(join(ctx.h, '.pact', 'handoffs', `${SID}.md`), 'notes\n');
  const plain = start(ctx, 'run.mjs', HANDOFF, 'PreCompact');
  assert.match(plain.out, /^When you summarise, name the hand-off file /);
  assert.deepEqual(plain, start(ctx, 'compact-handoff.mjs', ['400000'], 'PreCompact'));
  assert.deepEqual(start(ctx, 'run.mjs', []), QUIET);
  assert.deepEqual(node([join(ctx.hooks, 'run.mjs'), ...HANDOFF, ...USAGE], 'not json'), QUIET);
});

test('PACT-361 C5: one hook throwing, or its file gone, leaves the other\'s output whole and the exit code 0', t => {
  for (const [broken, args, text] of [['compact-handoff.mjs', USAGE, /^Your weekly usage/], ['usage-pause.mjs', HANDOFF, /^Your context is nearing/]] as [string, string[], RegExp][]) {
    const alone = context(start(setup(t), 'run.mjs', args)).additionalContext;
    assert.match(alone, text);
    const ctx = setup(t);
    if (broken === 'usage-pause.mjs') rmSync(join(ctx.hooks, broken));
    else writeFileSync(join(ctx.hooks, broken), 'export function hook() { throw new Error("broken"); }\n');
    const r = start(ctx, 'run.mjs', [...HANDOFF, ...USAGE]);
    assert.deepEqual([r.code, r.err], [0, '']);
    assert.match(context(r).additionalContext, text);
    assert.doesNotMatch(context(r).additionalContext, /\n\n/, 'the one text alone');
  }
});

test('PACT-361 C5: what a hook told is written down only after the output', t => {
  const ctx = setup(t);
  // Stopped inside the first state write, as a harness stops a hook past its timeout: the text must be out already.
  writeFileSync(join(ctx.hooks, 'compact-handoff.mjs'), "import { writeFileSync } from 'node:fs';\nexport const hook = () => ({ out: null, done: () => { writeFileSync(new URL('./done', import.meta.url), ''); process.kill(process.pid, 'SIGKILL'); } });\n");
  const r = start(ctx, 'run.mjs', [...HANDOFF, ...USAGE]);
  assert.notEqual(r.code, 0, 'the process was stopped');
  assert.ok(existsSync(join(ctx.hooks, 'done')), 'the state write started');
  assert.match(context(r).additionalContext, /^Your weekly usage/);
  assert.equal(existsSync(ctx.heard), false, 'the usage hook has not written that it told');
});

test('PACT-361 C4: importing a hook prints nothing and leaves stdin unread', t => {
  const ctx = setup(t);
  for (const [name, args] of [['compact-handoff.mjs', ['400000']], ['usage-pause.mjs', ['hook', ...USAGE]]] as [string, string[]][]) {
    const probe = join(ctx.h, 'probe.mjs');
    writeFileSync(probe, `import { readFileSync } from 'node:fs';\nawait import(${JSON.stringify(pathToFileURL(join(ctx.hooks, name)).href)});\nprocess.stdout.write(readFileSync(0, 'utf8'));\n`);
    assert.deepEqual(node([probe, ...args], payload(ctx, 'PostToolBatch')), { code: 0, out: payload(ctx, 'PostToolBatch'), err: '' }, name);
  }
  assert.equal(existsSync(ctx.turn) || existsSync(ctx.heard), false);
});

test('PACT-360 C5: Antigravity dual-hook merge combines injectSteps with hand-off text first', t => {
  const h = tempDir(t, 'pact-run-ag-');
  const hooks = join(h, '.pact', 'hooks');
  for (const name of HOOKS) copyInstalled(`pact/hooks/${name}.mjs`, join(hooks, `${name}.mjs`));
  const transcript = join(h, 'transcript.jsonl');
  writeFileSync(transcript, `${JSON.stringify({ type: 'PLANNER_RESPONSE', input_tokens: 350000, cache_read_tokens: 10000 })}\n`);
  mkdirSync(join(h, '.pact', 'usage'));
  const now = Math.floor(Date.now() / 1000);
  writeFileSync(join(h, '.pact', 'usage', 'antigravity.json'), JSON.stringify({ schema: 1, harness: 'antigravity', at: now, five_hour: null, weekly: { used_pct: 80, resets_at: now + 86400 }, unknown: [] }));
  const input = JSON.stringify({ hookEventName: 'PreInvocation', conversationId: SID, rootConversationId: SID, transcriptPath: transcript, invocationNum: 1 });
  const r = node([join(hooks, 'run.mjs'), ...HANDOFF, ...USAGE], input);
  assert.deepEqual([r.code, r.err], [0, '']);
  const parsed = JSON.parse(r.out);
  assert.equal(parsed.injectSteps.length, 1);
  const msg = parsed.injectSteps[0].systemMessage.systemMessage;
  assert.match(msg, /^Your context is nearing/);
  assert.match(msg, /\n\nYour weekly usage is at 80% used/);
});
