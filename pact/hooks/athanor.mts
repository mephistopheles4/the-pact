// athanor.mjs (PACT-497): reminds a session to run a repo's tests through
// athanor, so test runs queue instead of crashing the machine. run.mjs starts
// it before each shell call, only while the athanor tool is on. It gives
// control over test runs and is no protection, so it fails open: with no
// athanor settings, no match or any error it says nothing, and the call goes
// ahead. Nothing it reads is run or repeated: every text it prints is fixed.
//
// Node 24.15 or later, ESM.

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { programAt, readRegular, segmentsOf } from '../guard/guard.mts';

const SETTINGS_MAX = 64 * 1024;
const DOCKER_MS = 5000;
const HERE = dirname(fileURLToPath(import.meta.url));
const PROGRAM = join(HERE, '..', 'deps', 'node_modules', '@mephistopheles4', 'athanor', 'bin', 'athanor.mjs');

const ROUTE = '`node ~/.pact/tools/athanor.mjs run <command>` (PowerShell: `node "$HOME/.pact/tools/athanor.mjs" run <command>`), where <command> is its name in the repo\'s athanor settings, or `"--" <the same command>` for a single file. For `npm test` or another package.json script, that is the name of the athanor command the script runs.';
const WAY_OUT_TEXT = 'with ` # host-fallback: <why, in a few plain words; no path, token or pasted error>` at the end, and say so in your report.';
const REFUSAL = [
  `This would run straight on the machine, where several test runs at once can crash it. NEXT: run it through athanor, so test runs queue: ${ROUTE}`,
  'In Codex, ask to run it outside the sandbox.',
  "If it ran too long (exit 124) or out of memory (exit 137), run a smaller part, or raise `timeoutMinutes` or `memory` in the repo's athanor settings, and say so.",
  'If athanor itself fails (exit 125), do what its message says.',
  `If this isn't a test run, or it needs something athanor's Linux container can't do, run your command again ${WAY_OUT_TEXT} That is not for a whole suite athanor could run.`,
].join(' ');

// Each start leaves Docker outside the app that asks for it. On Windows, a plain
// `docker desktop start` can put it in the app's job, and it then ends with the app.
// The rules line in gates/render-core.mjs gives the same commands.
export const START: Partial<Record<NodeJS.Platform, string>> & { linux: string } = {
  win32: '`powershell -NoProfile -Command "Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine=\'docker desktop start\'}"`',
  darwin: '`open -a Docker`',
  linux: '`systemctl --user start docker-desktop` (Docker Desktop) or `sudo systemctl start docker`',
};
const WITHOUT_DOCKER = `Leave whole suites to CI. Meanwhile one test file may run here: the repo's own test command with that one file named, such as \`node --test <file>\` or \`npx vitest run <file>\`, ${WAY_OUT_TEXT} A reason frees nothing more while Docker is down.`;
const DOCKER_DOWN = `Docker isn't answering, so athanor can't run this, and your command was not run. NEXT: start Docker with ${START[process.platform] ?? START.linux}, wait until \`docker version\` answers, then run it through athanor: ${ROUTE} If Docker won't start, tell your lead or the owner. ${WITHOUT_DOCKER}`;
const DOCKER_MISSING = `There is no \`docker\` program here, so athanor can't run this, and your command was not run. NEXT: tell your lead or the owner, who can install Docker, or untick athanor in Scriptorium and install the pact again. ${WITHOUT_DOCKER}`;

// Read from the raw text, since the parser drops comments. Any reason will do.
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

/** A package.json's scripts and its folder, from the nearest one at `from` or above it, up to the folder that holds `.git`; null for none, or one it can't read. */
function scriptsFrom(from: string): { dir: string, scripts: any } | null {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    const file = join(dir, 'package.json');
    if (lstatSync(file, { throwIfNoEntry: false }) !== undefined) {
      try {
        return { dir, scripts: JSON.parse(readRegular(file, SETTINGS_MAX)?.toString('utf8').replace(/^\uFEFF/, '') ?? 'null')?.scripts };
      } catch {
        return null;
      }
    }
    if (existsSync(join(dir, '.git')) || dirname(dir) === dir) return null;
  }
}

// A flag that runs the script of another package.
const ELSEWHERE = /^(?:-[CFrw]|-ws|--(?:cwd|dir|filter|prefix|recursive|workspaces?)(?:=.*)?)$/;

/** The package.json script a package manager's call runs, such as `npm test` or `yarn run lint`, and the words after it; null for any other call, or one aimed at another package. A flag with a value before the script isn't read. */
function scriptCall(words: string[]): { name: string, args: string[] } | null {
  const manager = /^(?:.*\/)?(npm|pnpm|yarn|bun)(?:\.(?:cmd|exe|ps1))?$/i.exec(words[0] ?? '')?.[1].toLowerCase();
  const own = words.includes('--') ? words.slice(0, words.indexOf('--')) : words;
  if (manager === undefined || own.some(w => ELSEWHERE.test(w))) return null;
  const [verbAt = -1, nameAt = -1] = words.flatMap((w, i) => (i === 0 || /^-[^=]*$/.test(w) ? [] : [i]));
  const verb = words[verbAt] ?? '';
  const call = (name: string | undefined, at: number) => (name === undefined ? null : { name, args: words.slice(at + 1).filter(w => w !== '--') });
  if (/^run(?:-script)?$/.test(verb)) return call(words[nameAt], nameAt);
  if (/npm$/.test(manager) && /^te?st$|^t$/.test(verb)) return call('test', verbAt);
  // pnpm and yarn run a script by its bare name; `bun test` is Bun's own runner.
  return /^(?:pnpm|yarn)$/.test(manager) ? call(words[verbAt], verbAt) : null;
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

/** What a held step runs: one test file, or anything more. */
type Held = 'file' | 'more';

// A step that changes folder, in either shell.
const MOVES = /^(?:cd|chdir|pushd|sl|set-location|push-location)$/i;

/** Where a step runs: its folder, the repo's root, and whether an earlier step changed folder. */
type Place = { cwd: string, root: string, moved: boolean };

/** The words that are no option, no option's value and no redirection. */
function plainWords(words: string[], isValued: (w: string) => boolean): string[] {
  const plain: string[] = [];
  for (let i = 0; i < words.length; i++) {
    // A redirection names no test; a bare `>` takes the next word with it.
    if (/^[\d&*]?[<>]/.test(words[i])) i += /^[\d&*]?(?:>>?|<)$/.test(words[i]) ? 1 : 0;
    else if (isValued(words[i])) i++;
    else if (!words[i].startsWith('-')) plain.push(words[i]);
  }
  return plain;
}

const isGlob = (w: string) => /[*?{]/.test(w);
const isInside = (w: string, { cwd, root }: Place) => {
  const rel = relative(root, resolve(cwd, w));
  return rel !== '..' && !/^\.\.[\\/]/.test(rel) && !isAbsolute(rel);
};
const isThere = (w: string, at: Place) => isInside(w, at) && (isGlob(w) || existsSync(resolve(at.cwd, w)));
const isOneFile = (named: string[], at: Place) => named.length === 1 && !isGlob(named[0]) && isThere(named[0], at) && statSync(resolve(at.cwd, named[0])).isFile();

/**
 * Node's own `--test`, before any script, with a file, folder or glob inside the repo, or with none named, which runs
 * every test below its folder; null for any other call. After a change of folder, one that names none is let through,
 * since where it runs isn't known.
 */
function nodeTest(words: string[], at: Place): Held | null {
  const flag = words.indexOf('--test');
  const isValued = (w: string) => VALUED.test(w);
  if (words[0]?.replace(/@.*/, '') !== 'node' || flag < 0 || plainWords(words.slice(1, flag), isValued).length > 0) return null;
  const named = plainWords(words.slice(flag + 1), isValued);
  if (named.length === 0) return at.moved ? null : 'more';
  if (!named.some(w => isThere(w, at))) return null;
  return isOneFile(named, at) ? 'file' : 'more';
}

// The test runners held when a call starts one: the word each needs first, if any, and its short options that take a
// value. A runner that isn't here is held only as one of the repo's athanor commands.
const RUNNERS: Record<string, { verb?: string, short: string }> = {
  vitest: { short: 'crt' },
  jest: { short: 'ctw' },
  mocha: { short: 'fgjRrstu' },
  playwright: { verb: 'test', short: 'cgj' },
  pytest: { short: 'ckmnopW' },
  bun: { verb: 'test', short: 'rt' },
  deno: { verb: 'test', short: 'cL' },
};
const LONG_VALUED = /^--(?:config|coverageDirectory|cov-config|cov-report|dir|env|environment|fgrep|filter|grep|grep-invert|import|junitxml|mode|output|outputFile|pool|preload|projects?|reporters?|require|root|rootDir|rootdir|shard|tb|test-name-pattern|testNamePattern)$/;
// Options that only print something.
const PRINTS = /^(?:-h|--(?:help|version|list|listTests|collect-only|co|showConfig|clearCache))$/;

// Programs that start another one by its name: the words that may, or must, come between.
const LAUNCHERS: Record<string, { words: RegExp, needed: boolean }> = {
  bun: { words: /^(?:x|run)$/, needed: true },
  bunx: { words: /^$/, needed: false },
  npm: { words: /^(?:exec|x)$/, needed: true },
  pnpm: { words: /^(?:exec|dlx|run)$/, needed: false },
  yarn: { words: /^(?:exec|dlx|run)$/, needed: false },
  uv: { words: /^run$/, needed: true },
  poetry: { words: /^run$/, needed: true },
};
const baseName = (w = '') => w.replace(/^.*\//, '').replace(/(?<=.)@.*$/, '').replace(/\.(?:cmd|exe|ps1)$/i, '').toLowerCase();

/** The words from a test runner on, past what launches it; null when the call starts none. */
function runnerWords(words: string[]): string[] | null {
  for (let rest = words; rest.length > 0;) {
    const name = baseName(rest[0]);
    const plain = rest.findIndex((w, i) => i > 0 && !w.startsWith('-'));
    if (Object.hasOwn(RUNNERS, name) && (RUNNERS[name].verb === undefined || rest[plain] === RUNNERS[name].verb)) return [name, ...rest.slice(1)];
    if (/^python[\d.]*$|^py$/.test(name) && rest[1] === '-m') rest = rest.slice(2);
    else if (Object.hasOwn(LAUNCHERS, name)) {
      let i = 1;
      let launched = !LAUNCHERS[name].needed;
      // A flag that names another package may take the next word with it.
      for (; i < rest.length && (rest[i].startsWith('-') || (!launched || i === plain) && LAUNCHERS[name].words.test(rest[i])); i++) {
        if (/^(?:-[CF]|--(?:cwd|dir|filter|prefix))$/.test(rest[i])) i++;
        else if (!rest[i].startsWith('-')) launched = true;
      }
      if (!launched) return null;
      rest = rest.slice(i);
    } else return null;
  }
  return null;
}

/** One of the test runners above, started whole or on something in the repo; null for any other call. */
function runnerTest(words: string[], at: Place): Held | null {
  const [name, ...rest] = runnerWords(words) ?? [];
  if (name === undefined || rest.some(w => PRINTS.test(w))) return null;
  const { verb, short } = RUNNERS[name];
  const named = plainWords(rest, w => LONG_VALUED.test(w) || (/^-[A-Za-z]$/.test(w) && short.includes(w[1])));
  if (verb !== undefined) named.shift();
  if (name === 'vitest') {
    if (/^(?:init|list)$/.test(named[0])) return null;
    if (named[0] === 'related') return 'more';
    if (/^(?:bench|dev|run|watch)$/.test(named[0])) named.shift();
  }
  if (rest.includes('--findRelatedTests')) return 'more';
  return namedTests(named, at);
}

/** What a runner's or a script's arguments come to. A word that is no file in the repo is a name filter, which can match many. */
function namedTests(words: string[], at: Place): Held | null {
  // A number is an option's value. A place inside a file, as in `a.spec.ts:12` or `test_a.py::test_b`, is that file.
  const named = words.filter(w => !/^\d+$/.test(w)).map(w => w.replace(/::.*$|(?::\d+){1,2}$/, ''));
  if (at.moved && !named.some(w => isThere(w, at))) return null;
  if (named.length > 0 && named.every(w => !isInside(w, at))) return null;
  return isOneFile(named, at) && /test|spec/i.test(relative(at.root, resolve(at.cwd, named[0]))) ? 'file' : 'more';
}

/** The shell command, its folder and whether Antigravity asks; null for a call this hook doesn't read. */
function callOf(input: any) {
  const agy = isObject(input?.toolCall);
  const command = agy ? input.toolCall.name === 'run_command' && input.toolCall.args?.CommandLine : /^(?:Bash|PowerShell)$/.test(input?.tool_name) && input.tool_input?.command;
  const folder = agy ? input.toolCall.args?.Cwd ?? input.workspacePaths?.[0] : input?.cwd;
  return typeof command === 'string' ? { agy, command, powershell: input.tool_name === 'PowerShell', cwd: typeof folder === 'string' ? folder : process.cwd() } : null;
}

/** Whether Docker's engine answers. Started from this script's own folder, since Windows looks for a program in the current one first. */
function dockerState(): 'up' | 'down' | 'missing' {
  const r = spawnSync('docker', ['version'], { cwd: HERE, stdio: 'ignore', timeout: DOCKER_MS, killSignal: 'SIGKILL', windowsHide: true });
  if (r.status === 0) return 'up';
  return (r.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT' ? 'missing' : 'down';
}

/** The hook's answer to one shell call, or null to say nothing. */
export function hook(input: any): { out: any } | null {
  const call = callOf(input);
  if (call === null) return null;
  const found = settingsFrom(call.cwd);
  if (found === null) return null;
  const starts = heldStarts(found.commands);
  if (starts.length === 0) return null;
  const startsHeld = (words: string[]) => starts.some(s => s.every((w, i) => words[i] === w));
  const testRun = (words: string[], at: Place): Held | null => nodeTest(words, at) ?? runnerTest(words, at);
  const heldAs = (tokens: string[], i: number, steps: string[][]): Held | null => {
    const words = wordsOf(tokens);
    const at = { cwd: call.cwd, root: found.root, moved: steps.slice(0, i).some(s => MOVES.test(wordsOf(s)[0] ?? '')) };
    return testRun(words, at) ?? scriptRun(words) ?? (startsHeld(words) ? 'more' : null);
  };
  /** A package.json script that starts a test run or an athanor command, or is one. One lookup: a script that calls another script isn't followed. */
  const scriptRun = (words: string[]): Held | null => {
    const run = scriptCall(words);
    const pkg = run && scriptsFrom(call.cwd);
    const script = run && pkg?.scripts?.[run.name];
    if (!run || !pkg || typeof script !== 'string') return null;
    const at = { cwd: pkg.dir, root: found.root, moved: false };
    const steps = segmentsOf(script, true).map(wordsOf);
    const holds = (step: string[]) => testRun(step, at) !== null || startsHeld(step);
    if (!startsHeld(words) && !steps.some(holds)) return null;
    // The call's arguments go to the last step alone.
    const last = steps.at(-1) ?? [];
    if (steps.slice(0, -1).some(holds)) return 'more';
    return testRun([...last, ...run.args], at) ?? namedTests(plainWords(run.args, w => LONG_VALUED.test(w)), at) ?? 'more';
  };
  // On Windows a call may be either shell's, since Codex names both Bash: read as both there.
  const readings = (call.powershell ? [false] : process.platform === 'win32' ? [true, false] : [true])
    .map(bash => segmentsOf(call.command, bash).map(heldAs).filter(h => h !== null)).filter(held => held.length > 0);
  if (readings.length === 0 || !existsSync(PROGRAM)) return null;
  const hasReason = WAY_OUT.test(call.command);
  if (hasReason && readings.every(held => held.length === 1 && held[0] === 'file')) return null;
  const state = dockerState();
  if (hasReason && state === 'up') return null;
  const reason = { up: REFUSAL, down: DOCKER_DOWN, missing: DOCKER_MISSING }[state];
  if (call.agy) return { out: { decision: 'deny', reason } };
  return { out: { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } } };
}
