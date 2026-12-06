// Claude Code's wrapper for the pact's shared guard (spec 0010 S4). The
// PreToolUse hook runs it, the call as JSON on standard input, before Bash,
// PowerShell or Agent calls. Of the Agent calls it refuses only a lens's that
// names a model, which would override the lens file's own. Bash and PowerShell
// calls meet the rule table (signet's rows, and the cleaner's where it is on) and
// the identity rules. An answer is a PreToolUse hookSpecificOutput JSON deny, or an
// ask for a table ask row, on standard output with exit 0; a call no rule matches
// gets no answer at all.
//
// It fails closed: whatever goes wrong once it runs, the answer is `deny` with
// fixed text, and every path exits 0. Nothing from the call or from an error is
// ever printed.

import { writeSync } from 'node:fs';

const FAILURES = ['input', 'size', 'call', 'table', 'guard', 'pin', 'internal'];
const INPUT_MAX = 8 * 1024 * 1024;
const LENS_MODEL = 'A lens runs on the model its own file sets. Make the same Agent call again without `model`.';
const TABLE = new URL('./rules.json', import.meta.url);

const ID_RE = /^[a-z0-9-]{1,64}$/;

let answered = false;
/** @param {'deny' | 'ask'} decision @param {string} reason */
function answer(decision, reason) {
  if (answered) return;
  answered = true;
  writeSync(1, `${JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: decision,
      permissionDecisionReason: reason,
    },
  })}\n`);
}
const deny = (/** @type {string} */ reason) => answer('deny', reason);
const failed = code => deny(`The pact's guard failed (${FAILURES.includes(code) ? code : 'internal'}); run the pact's dry run.`);

for (const event of ['uncaughtException', 'unhandledRejection']) {
  process.on(event, () => {
    failed('internal');
    process.exit(0);
  });
}

const isPlainObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);

let code = 'input';
try {
  // Read to the end even when it is too long, so the harness's write never fails.
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size <= INPUT_MAX) chunks.push(chunk);
  }
  if (size > INPUT_MAX) failed('size');
  else {
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    code = 'call';
    if (isPlainObject(input) && input.tool_name === 'Agent' && isPlainObject(input.tool_input)) {
      const { subagent_type: agent } = input.tool_input;
      if (typeof agent === 'string' && agent.endsWith('-lens') && Object.hasOwn(input.tool_input, 'model')) deny(LENS_MODEL);
    } else if (
      !isPlainObject(input) ||
      (input.tool_name !== 'Bash' && input.tool_name !== 'PowerShell') ||
      !isPlainObject(input.tool_input) ||
      typeof input.tool_input.command !== 'string' ||
      (Object.hasOwn(input, 'cwd') && typeof input.cwd !== 'string')
    ) {
      failed('call');
    } else {
      code = 'guard';
      const guard = await import('./guard.mjs');
      code = 'internal';
      const met = guard.answerCall({
        command: input.tool_input.command,
        provider: 'claude',
        cwd: Object.hasOwn(input, 'cwd') ? input.cwd : undefined,
        canOverwrite: false,
        // PACT-187 T4b: on win32 with the gh environment, outside the cloud, the rows alone answer.
        parser: 'cell',
        env: process.env,
        tableFile: TABLE,
        shell: input.tool_name === 'PowerShell' ? 'powershell' : 'bash',
      });
      // An identity deny brings its own reason. A table row's answer has none; its
      // reason is fixed text and the rule id, never the command.
      const tableRow = met !== null && !Object.hasOwn(met, 'reason') && typeof met.id === 'string' && ID_RE.test(met.id);
      if (met?.decision === 'deny' && typeof met.reason === 'string' && met.reason.length > 0) deny(met.reason);
      else if (tableRow && met.decision === 'deny') deny(`The pact's guard blocks this command (rule ${met.id}).`);
      else if (tableRow && met.decision === 'ask') answer('ask', `The pact's guard asks the owner before this command (rule ${met.id}).`);
      else if (met !== null) failed('internal');
    }
  }
} catch (e) {
  failed(e?.code && FAILURES.includes(e.code) ? e.code : code);
}
