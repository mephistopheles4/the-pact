// run.mjs (PACT-361): the one entry the harnesses start for the pact's hooks,
// so an event costs one Node start, not one for each hook.
//
//   node run.mjs [--handoff <window>] [--weekly <line> --session <line>]
//   node run.mjs --athanor
//
// `--handoff` runs compact-handoff.mjs with that window, `--athanor`, always
// alone, runs athanor.mjs, and any other argument goes to usage-pause.mjs. The install leaves out the arguments of a hook that
// is off, and a hook with none here is never loaded.
//
// Each hook runs on the one parsed stdin and answers { out, done }: `out` is
// what it prints (an object for JSON, a string for plain text, null for
// nothing) and `done` writes what it must remember. When both have something
// to say, one JSON object holds both texts, the hand-off's first, since Claude
// Code reads stdout as JSON only when it is a single object. Every `done` runs
// after the print, so a hook that hangs never leaves the other marked as told.
//
// One hook failing never stops the other, and the exit code is always 0.
//
// Node 24.15 or later, ESM.

import { readFileSync } from 'node:fs';

type Answer = { out: any, done?: () => void };

const args = process.argv.slice(2);
const at = args.indexOf('--handoff');
const usageArgs = at < 0 ? args : args.toSpliced(at, 2);
const jobs: (() => Promise<Answer | null>)[] = [];
let input: any;
const athanor = args[0] === '--athanor';
if (athanor) jobs.push(async () => (await import('./athanor.mts')).hook(input));
if (at >= 0) jobs.push(async () => (await import('./compact-handoff.mts')).hook(input, args[at + 1]));
if (usageArgs.length && !athanor) jobs.push(async () => (await import('./usage-pause.mts')).hook(input, usageArgs));

const answers: Answer[] = [];
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
  for (const job of jobs) {
    try {
      const a = await job();
      if (a) answers.push(a);
    } catch {
      // The other hook still speaks.
    }
  }
  const outs = answers.map(a => a.out).filter(o => o !== null);
  if (outs.length) {
    let [out] = outs;
    if (outs.length > 1) {
      out = Array.isArray(out.injectSteps)
        ? { injectSteps: [{ systemMessage: { systemMessage: outs.map(o => o.injectSteps[0].systemMessage.systemMessage).join('\n\n') } }] }
        : { hookSpecificOutput: { ...out.hookSpecificOutput, additionalContext: outs.map(o => o.hookSpecificOutput.additionalContext).join('\n\n') } };
    }
    const text = typeof out === 'string' ? out : `${JSON.stringify(out)}\n`;
    // Waited for: a pipe write is asynchronous on some systems.
    await new Promise(resolve => process.stdout.write(text, resolve));
  }
  for (const a of answers) {
    try {
      a.done?.();
    } catch {
      // The next hook's state is still written.
    }
  }
} catch {
  // Never block, never print an error: a session goes on without the hooks.
}
process.exitCode = 0;
