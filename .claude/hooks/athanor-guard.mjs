#!/usr/bin/env node
// The hook behind .claude/settings.json (#383, ADR 0104) and .agents/hooks.json
// (PACT-146). Claude Code runs it before every Bash and PowerShell call, and
// Antigravity runs it before run_command, manage_task send_input, and
// send_command_input calls, with the call as JSON on standard input. AGENTS.md makes athanor the default for local runs of the
// gate's tests (ADR 0099): `athanor run fast` while building, `athanor run` for
// the full suite. The host runs `fast` and `full` only when athanor can't
// run. Sessions still skipped that order and
// nothing showed it, so this refuses a host `fast` or `full` run while athanor
// is on the machine, and says how to name the fallback:
// `--host-fallback=<reason>` on the same command, which the runner prints.
// A host `changed` run is refused too (#550) and has no fallback: the runner
// rejects the flag on `changed`. `athanor run changed` runs it in the
// container, with `origin/main` carried as its base (PACT-171).
// A direct `node --test` over files under gates/tests is refused the same way
// (PACT-54), also behind `mise x --` and `npx`; the fallback is one more word
// after the files. A bare `node --test` is out of reach (ADR 0104).
// Ported from grimoire's agent check guard (grimoire issue 377).
//
// It reads the command as data, never runs it, and never changes it. It runs
// one program, `athanor --version`, and only when the command is a guarded
// host run. It writes nothing and sends nothing.
//
// Everything that is not a refusal is silence: exit 0, nothing on standard
// output, nothing on standard error. A hook that answers with an explicit
// allow skips the owner's permission prompt for the call, and silence leaves
// their rules in force. A bug in this file fails the same way, because a guard
// that fails closed would block all work in the repo. It is a nudge that makes
// a skip visible, not a control against running code on the host.

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { delimiter, join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';

// The refusal. Fixed text: nothing from the command is echoed into it, so a
// token in the command cannot come back out through it.
const REFUSAL = [
  "Run the gate's tests through athanor: `athanor run fast` while building, `athanor run` for the full suite.",
  'A host run of `fast` or `full` is the fallback only when athanor can\'t run (no Docker, a copy older than 0.2.0, or a run that ends 124, 125 or 137).',
"If that is why you are here, rerun the same command with `--host-fallback='<reason>'`, the reason quoted, so PowerShell keeps it one argument, and short, in your own plain words (no path, token or pasted error text), and say in your report that you used the fallback.",
  'A host `changed` run is refused while athanor works and has no fallback: run it as `athanor run changed`, with `"--" --list` to list its pick, and let CI\'s three jobs be the evidence. `--list` runs on the host as it is. AGENTS.md, "Running the gate\'s tests", has the rest.',
].join(' ');

const FLAG = '--host-fallback=';

// The command as segments of tokens. Quotes are read first, so text inside
// them is one token of data; the body of a heredoc or a PowerShell here-string
// is skipped as data; and only then do `;`, `|`, `&&`, `||`, a lone `&`, a
// parenthesis, a brace and a line break end a segment. A backslash is a path
// character, not an escape, except before a double quote inside double quotes
// in Bash; PowerShell escapes with a backtick, so a path ending in a backslash
// inside double quotes closes there. A line continuation (a backslash in Bash,
// a backtick in PowerShell, then a line break) joins the two lines. An unclosed
// quote runs to the end of the command.
function segmentsOf(command, bash) {
  command = command.replace(bash ? /\\\r?\n/g : /`\r?\n/g, ' ');
  const segments = [];
  let tokens = [];
  let current = '';
  let started = false;
  let heredocs = [];
  const endToken = () => {
    if (started) tokens.push(current);
    current = '';
    started = false;
  };
  const endSegment = () => {
    endToken();
    if (tokens.length) segments.push(tokens);
    tokens = [];
  };
  const n = command.length;
  let i = 0;
  while (i < n) {
    const c = command[i];
    if (c === "'") {
      started = true;
      i++;
      while (i < n && command[i] !== "'") current += command[i++];
      i++;
    } else if (c === '"') {
      started = true;
      i++;
      while (i < n) {
        if (bash) {
          if (command[i] === '"') break;
          if (command[i] === '\\' && (command[i + 1] === '"' || command[i + 1] === '\\')) {
            current += command[i + 1];
            i += 2;
            continue;
          }
        } else {
          if (command[i] === '`' && i + 1 < n) {
            current += command[i + 1];
            i += 2;
            continue;
          }
          if (command[i] === '"') {
            if (command[i + 1] === '"') {
              current += '"';
              i += 2;
              continue;
            }
            break;
          }
        }
        current += command[i++];
      }
      i++;
    } else if (!bash && !started && (c === '@' && (command[i + 1] === "'" || command[i + 1] === '"')) && /^[ \t]*\r?\n/.test(command.slice(i + 2))) {
      // A PowerShell here-string: its body runs to a line that opens with the
      // same quote and `@`.
      const close = command.indexOf(`\n${command[i + 1]}@`, i + 2);
      started = true;
      current += '@';
      i = close === -1 ? n : close + 3;
    } else if (c === '<' && command.startsWith('<<', i) && !command.startsWith('<<<', i)) {
      let j = i + 2;
      const strip = command[j] === '-';
      if (strip) j++;
      while (command[j] === ' ' || command[j] === '\t') j++;
      const quote = command[j] === "'" || command[j] === '"' ? command[j++] : '';
      let delimiter_ = '';
      while (j < n && !/[\s;|&()<>]/.test(command[j]) && command[j] !== quote) delimiter_ += command[j++];
      if (quote && command[j] === quote) j++;
      if (delimiter_) heredocs.push({ word: delimiter_, strip });
      endToken();
      tokens.push('<<');
      i = j;
    } else if (c === '\n') {
      endSegment();
      i++;
      // The bodies of the heredocs this line opened, in order.
      for (const { word, strip } of heredocs) {
        while (i < n) {
          const eol = command.indexOf('\n', i);
          const line = command.slice(i, eol === -1 ? n : eol).replace(/\r$/, '');
          i = eol === -1 ? n : eol + 1;
          if ((strip ? line.replace(/^\t+/, '') : line) === word) break;
        }
      }
      heredocs = [];
    } else if (!bash && command.startsWith('<#', i) && !started) {
      // A PowerShell block comment runs to its `#>`.
      const close = command.indexOf('#>', i + 2);
      i = close === -1 ? n : close + 2;
    } else if (c === '#' && !started) {
      // A comment, in either shell, runs to the end of its line: its text,
      // an apostrophe or a flag included, never reaches the command.
      while (i < n && command[i] !== '\n') i++;
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endToken();
      i++;
    } else if (c === ';' || c === '|' || c === '(' || c === ')' || c === '{' || c === '}') {
      endSegment();
      i += command.startsWith('||', i) ? 2 : 1;
    } else if (c === '&') {
      if (current.endsWith('>') || command[i + 1] === '>') {
        // A redirect, `2>&1` or `&>`, is part of the word it sits in.
        started = true;
        current += c;
        i++;
      } else if (command.startsWith('&&', i)) {
        endSegment();
        i += 2;
      } else if (tokens.length === 0 && !started) {
        // PowerShell's call operator opens a command; it wraps, it does not end.
        tokens.push('&');
        i++;
      } else {
        endSegment();
        i++;
      }
    } else {
      started = true;
      current += c;
      i++;
    }
  }
  endSegment();
  return segments;
}

// Words that only wrap the command that follows them. `env` takes options of
// its own first: `-u NAME`, `--unset NAME` or `--unset=NAME`, `-uNAME`, `-i`.
const WRAPPERS = new Set(['&', 'time', 'call']);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const NODE = /^node(?:\.exe)?$/i;
const RUNNER = /(?:^|\/)gates\/tests\/run\.mjs$/i;
const GUARDED = new Set(['fast', 'full', 'changed']);
// node's options that take their value as the next word, and those that run
// code of their own in place of a script.
const VALUED = new Set(['-r', '--require', '--import', '--loader', '--experimental-loader', '-C', '--conditions', '--test-reporter', '--test-reporter-destination', '--test-name-pattern', '--test-skip-pattern']);
const EVAL = new Set(['-e', '--eval', '-p', '--print']);
// A direct run of the gate's tests: node's own `--test`, with a word that names
// `gates/tests` as whole path parts, in either slash, a glob or a file under it.
const TEST_DIR = /(?:^|\/)gates\/tests(?:\/|$)/i;
const MISE = /^mise(?:\.exe)?$/i;
const NPX = /^npx(?:\.cmd|\.exe)?$/i;
const base = t => t.replace(/\\/g, '/').split('/').pop();

// What one segment is: not a guarded host run, a guarded host run, or one
// with a named fallback. A guarded run is node on a path ending in
// gates/tests/run.mjs as whole path parts, in either slash, with the tier fast
// full or changed after it and no --list; or node with its own `--test` option
// and a word that names gates/tests (PACT-54). The runner takes the flag in its
// = form only, so the space form frees nothing, and it rejects the flag on
// changed, so a named fallback frees only fast and full. `node --test` takes
// the flag as one more word after the files, and a bare `node --test` stays out
// of reach (ADR 0104). `mise x|exec [tool@ver] -- ` and `npx [options]` wrap
// the command like `env` does.
function classify(tokens) {
  let i = 0;
  for (;;) {
    const t = tokens[i];
    if (t === undefined) return 'other';
    if (WRAPPERS.has(t) || ASSIGNMENT.test(t)) i++;
    else if (t === 'env') {
      i++;
      while (tokens[i] !== undefined && (tokens[i].startsWith('-') || ASSIGNMENT.test(tokens[i]))) i += tokens[i] === '-u' || tokens[i] === '--unset' ? 2 : 1;
    } else if (t.startsWith('$') && tokens[i + 1] === '=') i += 2;
    else if (t === 'timeout') {
      i++;
      if (/^[\d.]+[smhd]?$/.test(tokens[i] ?? '')) i++;
    } else if (MISE.test(base(t)) && /^(?:x|exec)$/.test(tokens[i + 1] ?? '')) {
      // The command is what follows mise's own `--`; without one, it follows
      // the options and the tool@version words.
      i += 2;
      const dashes = tokens.indexOf('--', i);
      if (dashes !== -1) i = dashes + 1;
      else while (tokens[i] !== undefined && (tokens[i].startsWith('-') || tokens[i].includes('@'))) i++;
    } else if (NPX.test(base(t))) {
      i++;
      while (tokens[i]?.startsWith('-')) i += (tokens[i] === '-p' || tokens[i] === '--package') ? 2 : 1;
    } else break;
  }
  if (tokens[i] === undefined) return 'other';
  // `npx node@24` names the package; the program is the part before the @.
  const program = base(tokens[i]).replace(/@[^@]*$/, '');
  if (!NODE.test(program)) return 'other';
  // The script is node's first word that is no option or an option's value;
  // a runner path later on is only an argument to another script.
  // An option VALUED doesn't list may still take the next word as its value
  // (`--title t`), so when the word after a bare option isn't the runner, the
  // one after it is tried too.
  let at = i + 1;
  let bare = false;
  let test = false;
  while (tokens[at]?.startsWith('-')) {
    if (EVAL.has(tokens[at])) return 'other';
    if (tokens[at] === '--test') test = true;
    bare =!VALUED.has(tokens[at]) && !tokens[at].includes('=');
    at += VALUED.has(tokens[at]) ? 2 : 1;
  }
  if (test) {
    const words = tokens.slice(i + 1);
    if (!words.some(t => TEST_DIR.test(t.replace(/\\/g, '/')))) return 'other';
    return words.some(t => t.startsWith(FLAG) && t.slice(FLAG.length).trim() !== '') ? 'named' : 'run';
  }
  const runner = t => t !== undefined && RUNNER.test(t.replace(/\\/g, '/'));
  if (!runner(tokens[at]) && bare && runner(tokens[at + 1])) at++;
  if (!runner(tokens[at])) return 'other';
  const args = tokens.slice(at + 1);
  if (!args.some(t => GUARDED.has(t)) || args.includes('--list')) return 'other';
  if (args.includes('changed')) return 'run';
  return args.some(t => t.startsWith(FLAG) && t.slice(FLAG.length).trim() !== '') ? 'named' : 'run';
}

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

function antigravityCommand(toolCall, platform) {
  if (!isPlainObject(toolCall) || !isPlainObject(toolCall.args)) return null;
  const { name, args } = toolCall;
  if (name === 'run_command') return typeof args.CommandLine === 'string' ? [args.CommandLine, [platform !== 'win32']] : null;
  if (name === 'manage_task') return args.Action === 'send_input' && typeof args.Input === 'string' ? [args.Input, [true, false]] : null;
  if (name === 'send_command_input') return typeof args.Input === 'string' ? [args.Input, [true, false]] : null;
  return null;
}

// The seam. Returns { format, reason } to refuse the call, and null for
// everything else. `athanorPresent` is called, and awaited, only after a
// segment of the command is a guarded host run without a named fallback.
/**
 * @param {any} input
 * @param {{ athanorPresent?: () => boolean | Promise<boolean>, platform?: NodeJS.Platform }} [opts]
 */
export async function decide(input, { athanorPresent, platform = process.platform } = {}) {
  try {
    if (!isPlainObject(input)) return null;
    let format = null;
    let matched = false;
    if ((input.tool_name === 'Bash' || input.tool_name === 'PowerShell') && typeof input.tool_input?.command === 'string') {
      format = 'claude';
      matched = segmentsOf(input.tool_input.command, input.tool_name === 'Bash').some(s => classify(s) === 'run');
    } else {
      const agy = antigravityCommand(input.toolCall, platform);
      if (!agy) return null;
      format = 'antigravity';
      const [command, shells] = agy;
      matched = shells.some(bash => segmentsOf(command, bash).some(s => classify(s) === 'run'));
    }
    if (!matched) return null;
    return (await athanorPresent()) ? { format, reason: REFUSAL } : null;
  } catch {
    return null;
  }
}

const LIMIT_MS = 5000;

// True when `athanor --version` exits 0 and prints a version, within the time
// limit. A shim that dangles (mise says "athanor is not a valid shim" and
// exits 1), a missing program and a hang all mean athanor is missing, and the
// host is the only place to run the tests.
//
// The child inherits the session's environment, so it must be athanor. On
// Windows an npm install leaves a .cmd shim, which only a shell runs, so it
// goes through cmd.exe by absolute path, from the system folder, with the
// lookup in the current folder switched off: cmd would otherwise run a file of
// that name found in the working folder before it searched PATH. Elsewhere a
// PATH with an empty or relative entry means the same lookup, so it counts as
// missing and nothing runs. On the limit the child and the tree under it die.
// `cwd` and `lookupOff` exist so a test can take away one Windows defence at a
// time; the hook itself never passes them.
export function probeAthanor({ env = process.env, platform = process.platform, limitMs = LIMIT_MS, cwd: folder = null, lookupOff = true } = {}) {
  return new Promise(resolve => {
    const win = platform === 'win32';
    let file;
    let args;
    let cwd;
    let childEnv;
    let taskkill;
    if (win) {
      const named = Object.keys(env).find(k => k.toLowerCase() === 'systemroot');
      const system = join(named ? env[named] : 'C:\\Windows', 'System32');
      file = join(system, 'cmd.exe');
      taskkill = join(system, 'taskkill.exe');
      args = ['/d', '/s', '/c', 'athanor --version'];
      cwd = folder ?? system;
      childEnv = lookupOff ? { ...env, NoDefaultCurrentDirectoryInExePath: '1' } : env;
    } else {
      if ((env.PATH ?? '').split(delimiter).some(d => d === '' || !posix.isAbsolute(d))) return resolve(false);
      file = 'athanor';
      args = ['--version'];
      cwd = '/';
      childEnv = env;
    }
    let child;
    try {
      child = spawn(file, args, { cwd, env: childEnv, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, detached: !win });
    } catch {
      return resolve(false);
    }
    let out = '';
    let settled = false;
    const settle = verdict => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.stdout?.destroy();
      child.unref();
      resolve(verdict);
    };
    const timer = setTimeout(() => {
      try {
        if (win) spawnSync(taskkill, ['/t', '/f', '/pid', String(child.pid)], { stdio: 'ignore', windowsHide: true });
        else process.kill(-child.pid, 'SIGKILL');
      } catch {
        // Nothing left to kill.
      }
      settle(false);
    }, limitMs);
    child.stdout.on('data', d => { if (out.length < 4096) out += d; });
    child.on('error', () => settle(false));
    child.on('close', code => settle(code === 0 && /^\d/.test(out.trim())));
  });
}

export async function main() {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    const refusal = await decide(input, { athanorPresent: () => probeAthanor() });
    if (refusal?.format === 'antigravity') {
      process.stdout.write(`${JSON.stringify({ decision: 'deny', reason: refusal.reason })}\n`);
    } else if (refusal) {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: refusal.reason },
      }));
    }
  } catch {
    // Silence, whatever went wrong.
  }
  process.exitCode = 0;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
