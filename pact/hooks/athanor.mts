// athanor.mjs (PACT-497): reminds a session to run a repo's tests through
// athanor, so test runs queue instead of crashing the machine. run.mjs starts
// it before each shell call, only while the athanor tool is on. It gives
// control over test runs and is no protection, so it fails open: with no
// athanor settings, no match or any error it says nothing, and the call goes
// ahead. Nothing it reads is run or repeated: every text it prints is fixed.
//
// Node 24.15 or later, ESM.

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { programAt, readRegular, segmentsOf } from '../guard/guard.mts';

const SETTINGS_MAX = 64 * 1024;
const DOCKER_MS = 5000;
const HERE = dirname(fileURLToPath(import.meta.url));
const PROGRAM = join(HERE, '..', 'deps', 'node_modules', '@mephistopheles4', 'athanor', 'bin', 'athanor.mjs');

const REFUSAL = [
  'Run this through athanor, so test runs queue instead of crashing the machine: `node ~/.pact/tools/athanor.mjs run <command>`, with its name in the repo\'s athanor settings, or `run "--" <the same command>` for a single file. For `npm test` or another package.json script, that is the name of the athanor command the script runs.',
  'In Codex, ask to run it outside the sandbox.',
  "If it ran too long (exit 124) or out of memory (exit 137), run a smaller part, or raise `timeoutMinutes` or `memory` in the repo's athanor settings, and say so.",
  "If this isn't a test run, or athanor can't run it (exit 125), run your command again with ` # host-fallback: <why, in a few plain words; no path, token or pasted error>` at the end, and say so in your report.",
].join(' ');
const DOCKER_OFF = "athanor: Docker isn't answering here, so this test run goes ahead on the machine itself.";

// Read from the raw text, since the parser drops comments. Any reason frees the call.
const WAY_OUT = /#\s*host-fallback:\s*\S|--host-fallback=["']?[^\s"']/;

const isObject = (v: any) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The nearest athanor settings from `from` up to the folder that holds `.git`, with that folder; null for none. */
function settingsFrom(from: string): { root: string, commands: any } | null {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    // Asked without following a link: a clone's could lead to a network share.
    const own = lstatSync(join(dir, 'athanor.json'), { throwIfNoEntry: false }) !== undefined;
    const bytes = readRegular(join(dir, own ? 'athanor.json' : 'package.json'), SETTINGS_MAX);
    const doc = bytes === null ? null : JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
    const settings = own ? doc : doc?.athanor;
    if (own || settings !== undefined) return isObject(settings?.commands) ? { root: dir, commands: settings.commands } : null;
    if (existsSync(join(dir, '.git')) || dirname(dir) === dir) return null;
  }
}

/** A package.json's scripts, from the nearest one at `from` or above it, up to the folder that holds `.git`; null for none, or one it can't read. */
function scriptsFrom(from: string): any {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    const file = join(dir, 'package.json');
    if (lstatSync(file, { throwIfNoEntry: false }) !== undefined) {
      try {
        return JSON.parse(readRegular(file, SETTINGS_MAX)?.toString('utf8').replace(/^\uFEFF/, '') ?? 'null')?.scripts;
      } catch {
        return null;
      }
    }
    if (existsSync(join(dir, '.git')) || dirname(dir) === dir) return null;
  }
}

// A flag that runs the script of another package.
const ELSEWHERE = /^(?:-[CFrw]|-ws|--(?:cwd|dir|filter|prefix|recursive|workspaces?)(?:=.*)?)$/;

/** The package.json script a package manager's call runs, such as `npm test` or `yarn run lint`; null for any other call, or one aimed at another package. A flag with a value before the script isn't read. */
function scriptName(words: string[]): string | null {
  const manager = /^(?:.*\/)?(npm|pnpm|yarn|bun)(?:\.(?:cmd|exe|ps1))?$/i.exec(words[0] ?? '')?.[1].toLowerCase();
  const own = words.includes('--') ? words.slice(0, words.indexOf('--')) : words;
  if (manager === undefined || own.some(w => ELSEWHERE.test(w))) return null;
  const [verb, name] = words.slice(1).filter(w => !/^-[^=]*$/.test(w));
  if (/^run(?:-script)?$/.test(verb)) return name ?? null;
  if (/npm$/.test(manager) && /^te?st$|^t$/.test(verb)) return 'test';
  // pnpm and yarn run a script by its bare name; `bun test` is Bun's own runner.
  return /^(?:pnpm|yarn)$/.test(manager) ? verb ?? null : null;
}

/** A command's words from its program on: wrappers off, forward slashes, and Node by its bare name. */
const wordsOf = (tokens: string[]): string[] => tokens.slice(programAt(tokens)).map(w => w.replaceAll('\\', '/').replace(/^(?:.*\/)?node(?:\.exe)?$/i, 'node'));

// Steps that only move files or report, in an `sh -c` around the test run.
const HELPER = /^(?:cd|cp|echo|exit|find|git|mkdir|mv|printf|rm|true)$/;

/** Whether a step runs a script file: a runtime with a word that is no option, or a program named by its path in the repo. */
const runsScript = (words: string[]): boolean => /^(?:node|bun|deno|tsx|python3?|ruby|perl|php|(?:ba|z|da)?sh)$/.test(words[0]) ? words.slice(1).some(w => !w.startsWith('-')) : /^(?!\/).+\//.test(words[0] ?? '');

/**
 * What a held call begins with: each athanor command of the repo, whole or its last two or more words. Of an `sh -c`
 * it is each step that runs a script, and the last one unless it is a helper, such as a closing `echo`.
 */
function heldStarts(commands: any): string[][] {
  return Object.values<any>(commands).flatMap(v => {
    let argv = Array.isArray(v) ? v : v?.argv;
    if (!Array.isArray(argv) || !argv.every(w => typeof w === 'string')) return [];
    argv = argv.slice(programAt(argv));
    const steps: string[][] = /^(?:.*\/)?(?:ba|z|da)?sh$/.test(argv[0]) && /^-[a-z]*c$/.test(argv[1])
      ? segmentsOf(argv[2] ?? '', true).filter((step, i, all) => runsScript(wordsOf(step)) || (i === all.length - 1 && !HELPER.test(wordsOf(step)[0] ?? '')))
      : [argv];
    return steps.flatMap(step => {
      const words = step.at(-2) === '--base' ? step.slice(0, -2) : step;
      return words.map((_, i) => words.slice(i)).filter((tail, i) => i === 0 || tail.length > 1).map(wordsOf).filter(w => w.length > 0);
    });
  });
}

// Node's options that take the next word as their value.
const VALUED = /^(?:-r|-C|--(?:import|require|loader|experimental-loader|env-file|conditions|test-(?!only$|force-exit$|update-snapshots$)[a-z-]+))$/;

/** Node's own `--test`, before any script, with a file, folder or glob inside the repo. A bare `node --test` is let through. */
function runsNodeTest(words: string[], cwd: string, root: string): boolean {
  if (words[0]?.replace(/@.*/, '') !== 'node') return false;
  const inRepo = (w: string) => {
    const rel = relative(root, resolve(cwd, w));
    return rel !== '..' && !/^\.\.[\\/]/.test(rel) && !isAbsolute(rel) && (/[*?{]/.test(w) || existsSync(resolve(cwd, w)));
  };
  let test = false;
  for (let i = 1; i < words.length; i++) {
    if (words[i] === '--test') test = true;
    else if (VALUED.test(words[i])) i++;
    else if (!words[i].startsWith('-')) {
      if (!test) return false;
      if (inRepo(words[i])) return true;
    }
  }
  return false;
}

/** The shell command, its folder and whether Antigravity asks; null for a call this hook doesn't read. */
function callOf(input: any) {
  const agy = isObject(input?.toolCall);
  const command = agy ? input.toolCall.name === 'run_command' && input.toolCall.args?.CommandLine : /^(?:Bash|PowerShell)$/.test(input?.tool_name) && input.tool_input?.command;
  const folder = agy ? input.toolCall.args?.Cwd ?? input.workspacePaths?.[0] : input?.cwd;
  return typeof command === 'string' ? { agy, command, powershell: input.tool_name === 'PowerShell', cwd: typeof folder === 'string' ? folder : process.cwd() } : null;
}

/** Whether Docker's engine answers. Started from this script's own folder, since Windows looks for a program in the current one first. */
const dockerAnswers = () => spawnSync('docker', ['version'], { cwd: HERE, stdio: 'ignore', timeout: DOCKER_MS, killSignal: 'SIGKILL', windowsHide: true }).status === 0;

/** The hook's answer to one shell call, or null to say nothing. */
export function hook(input: any): { out: any } | null {
  const call = callOf(input);
  if (call === null || WAY_OUT.test(call.command)) return null;
  const found = settingsFrom(call.cwd);
  if (found === null) return null;
  const starts = heldStarts(found.commands);
  // On Windows a call may be either shell's, since Codex names both Bash: read as both there.
  const readings = call.powershell ? [false] : process.platform === 'win32' ? [true, false] : [true];
  const startsHeld = (words: string[]) => starts.some(s => s.every((w, i) => words[i] === w));
  const held = readings.some(bash => segmentsOf(call.command, bash).some((tokens: string[]) => {
    const words = wordsOf(tokens);
    if (startsHeld(words) || runsNodeTest(words, call.cwd, found.root)) return true;
    // One lookup: a script that calls another script isn't followed.
    const name = scriptName(words);
    const script = name === null ? null : scriptsFrom(call.cwd)?.[name];
    return typeof script === 'string' && segmentsOf(script, true).some((step: string[]) => startsHeld(wordsOf(step)));
  }));
  if (!held || !existsSync(PROGRAM)) return null;
  const up = dockerAnswers();
  if (call.agy) return { out: up ? { decision: 'deny', reason: REFUSAL } : { decision: 'allow', reason: DOCKER_OFF } };
  return { out: { hookSpecificOutput: { hookEventName: 'PreToolUse', ...(up ? { permissionDecision: 'deny', permissionDecisionReason: REFUSAL } : { additionalContext: DOCKER_OFF }) } } };
}
