#!/usr/bin/env node
// The release bootstrap, which npx fetches and runs:
//   pact [--default | --builder] [--fetch] [--home <path>] [--release vX.Y.Z | --main]
// It takes the highest stable tag vX.Y.Z, by number, or with --release exactly
// the stable tag named, or with --main the newest commit on main, clones it under
// ~/.pact/source/<commit>, checks the clone's head, and runs the clone's
// install as a dry run, or, on the builder choice, only the clone's builder,
// which writes Scriptorium to ~/.pact/scriptorium.html. On a home dry
// run in an interactive terminal whose fixed Prompt: line reports ready, it
// asks once (naming the warning count, SECURITY DEFAULTS when present, and
// agent-identity when on), and on y or yes applies that exact reviewed commit
// and rendered hash. --fetch is passed to
// the dry run or the clone's builder, never to apply. Node's built-ins and git only. git is
// found by walking PATH's full entries, never by bare name and never in a
// package folder npx put on PATH, and runs from the home folder, so a git
// planted in the folder npx ran from never runs. With --main it runs the clone's
// install as a checkout, with no --release, and says that main is untested.
//
// This file is published to npm once and changes rarely, so every later release
// must keep what an old copy relies on; a release may add to it, never change it:
// gates/install.mjs takes --release, --fetch, --home, --apply, --commit and
// --rendered-hash; gates/launch-builder.mjs takes --fetch and --home; a dry run ends in `RESULT: pass`, an
// apply in `RESULT: pass` or `RESULT: refused`; and the question is asked only
// on the lines planInteractiveApply reads, so any other output stays a dry run.
// For --main, gates/install.mjs without --release is a checkout's install, whose
// dry run prints the Prompt: line and an apply line that names no release.
import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const REPO_URL = 'https://github.com/mephistopheles4/the-pact.git';
const KEEP_CLONES = 3;
const LIMIT_MS = 300000;
const STABLE_TAG = /^v([1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const TAG_LINE = /^([0-9a-f]{40})\trefs\/tags\/(v[1-9]\d{0,8}\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8}))(\^\{\})?$/;
const PROMPT_READY_RE = /^Prompt: ready \(warnings: (0|[1-9]\d*), security-defaults: (yes|no), identity: (yes|no)\)$/;
const APPLY_LINE_RE = /\s--release (v[1-9]\d{0,8}\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})) --apply --commit ([0-9a-f]{40})(?: --rendered-hash ([0-9a-f]{64}))?$/;
// What a checkout's dry run prints: no --release.
const MAIN_APPLY_LINE_RE = /\snode gates\/install\.mjs(?: --home '[^']*')? --apply --commit ([0-9a-f]{40})(?: --rendered-hash ([0-9a-f]{64}))?$/;
const MAIN_LINE = /^([0-9a-f]{40})\trefs\/heads\/main$/;
const COMMIT = /^[0-9a-f]{40}$/;
const WIN = process.platform === 'win32';

class Refusal extends Error {
  constructor(rule, why) {
    super(why);
    this.rule = rule;
  }
}
const refuse = (rule, why) => {
  throw new Refusal(rule, why);
};

// The next step each refusal names (PACT-209): fixed words on a NEXT: line straight after the REFUSED line.
const AGAIN = 'NEXT: run the command again; if it refuses the same way, tell the owner.';
export const NEXT_FOR = Object.freeze({
  'bootstrap-args': 'NEXT: fix the command line as the line above says (docs/install.md lists the options) and run it again.',
  'bootstrap-apply-interrupted': 'NEXT: stop and tell the owner: the install apply was interrupted; check docs/install.md ("Roll back to an older version") before running the dry run again.',
  'bootstrap-git': 'NEXT: install git, or put its folder on PATH as a full path, and run the command again.',
  'bootstrap-choice': 'NEXT: run the command again with --default or --builder.',
  'home-path': 'NEXT: give --home the full path of a folder that exists on this machine, and run the command again.',
  'home-work-tree': 'NEXT: give --home a folder outside any repository, and run the command again.',
  'release-builder': 'NEXT: run the command again with --builder and a later release, or with --default.',
  'release-head': AGAIN,
  'release-clone': 'NEXT: check that GitHub answers and the folder ~/.pact/source may be written, then run the command again.',
  'release-list': 'NEXT: check that GitHub answers, then run the command again.',
  'release-none': 'NEXT: check the releases page for the tags that exist; drop --release, or name one of them, and run the command again.',
});

function parseArgs(argv) {
  const out = { choice: null, fetch: false, home: null, release: null, main: false };
  const usage = () => refuse('bootstrap-args', 'the command takes --default or --builder, --fetch, --home <path>, and --release v<major>.<minor>.<patch> or --main, each once. --channel, --apply, --yes and -y are refused.');
  for (let i = 0; i < argv.length; i += 1) {
    const w = argv[i];
    if ((w === '--default' || w === '--builder') && out.choice === null) out.choice = w.slice(2);
    else if (w === '--fetch' && !out.fetch) out.fetch = true;
    else if (w === '--main' && !out.main) out.main = true;
    else if (w === '--home' && out.home === null && i + 1 < argv.length) out.home = argv[(i += 1)];
    else if (w === '--release' && out.release === null && i + 1 < argv.length && STABLE_TAG.test(argv[i + 1])) out.release = argv[(i += 1)];
    else usage();
  }
  if (out.main && out.release !== null) usage();
  return out;
}

/**
 * The environment git and the install run with: this one, with PATH cut to its
 * full entries outside any node_modules folder (npx puts the running folder's
 * node_modules/.bin first), no GIT_ variable, and no NODE_OPTIONS.
 */
function childEnv(env) {
  const out = {};
  let path = '';
  for (const [k, v] of Object.entries(env)) {
    if (/^path$/i.test(k)) path = v;
    else if (!/^(git_|node_options$)/i.test(k)) out[k] = v;
  }
  const full = dir => (WIN ? /^"?[A-Za-z]:[\\/]/.test(dir) : dir.startsWith('/'));
  out.PATH = path.split(delimiter).filter(d => full(d) && !/(^|[\\/])node_modules([\\/"]|$)/i.test(d)).join(delimiter);
  if (WIN) out.NoDefaultCurrentDirectoryInExePath = '1';
  return out;
}

function findGit(path) {
  for (const raw of path.split(delimiter)) {
    const p = join(raw.replace(/^"(.*)"$/, '$1'), WIN ? 'git.exe' : 'git');
    try {
      if (statSync(p).isFile()) {
        if (!WIN) accessSync(p, constants.X_OK);
        return p;
      }
    } catch {}
  }
  return refuse('bootstrap-git', 'no git found on PATH.');
}

/**
 * The release among `ls-remote --tags` lines, as { tag, commit }, or null: the
 * tag `release` names, or with none the highest stable tag by number. Prefers
 * the peeled line `^{}` for an annotated tag.
 */
export function pickRelease(listing, { release }) {
  const found = new Map();
  for (const line of listing.split('\n')) {
    const m = TAG_LINE.exec(line.replace(/\r$/, ''));
    if (m && (m[3] || !found.has(m[2]))) found.set(m[2], m[1]);
  }
  const numbers = tag => tag.slice(1).split('.').map(Number);
  const higherFirst = (a, b) => {
    const [x, y] = [numbers(a), numbers(b)];
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
  };
  const tag = release ?? [...found.keys()].sort(higherFirst)[0];
  return tag !== undefined && found.has(tag) ? { tag, commit: found.get(tag) } : null;
}

/** The commit main stands at among `ls-remote` lines, by the branch's exact name, or null. */
export function pickMain(listing) {
  for (const line of listing.split('\n')) {
    const m = MAIN_LINE.exec(line.replace(/\r$/, ''));
    if (m) return m[1];
  }
  return null;
}

/**
 * Splits stdout into non-empty lines with trailing CR removed.
 * @param {string} stdout
 * @returns {string[]}
 */
const nonEmptyLines = stdout =>
  String(stdout ?? '')
    .split('\n')
    .map(l => l.replace(/\r$/, ''))
    .filter(l => l.length > 0);

/**
 * Decides whether a passing dry run is eligible for the interactive TTY apply
 * prompt. Fails closed unless the exact 4-line tail, fixed Prompt: ready line,
 * cross-checks, and Linux D-Bus prerequisite all pass. A null tag is main,
 * whose apply line names no release; each kind declines the other's line.
 * @param {string} stdout
 * @param {{ tag: string | null, commit: string }} release
 * @param {{ platform?: NodeJS.Platform, env?: NodeJS.ProcessEnv }} [opts]
 * @returns {{ eligible: true, renderedHash: string | null, warnings: number, securityDefaults: boolean, identity: boolean } | { eligible: false }}
 */
export function planInteractiveApply(stdout, release, { platform = process.platform, env = process.env } = {}) {
  const lines = nonEmptyLines(stdout);
  if (lines.length < 4) return { eligible: false };
  if (lines[lines.length - 1] !== 'RESULT: pass') return { eligible: false };
  const line = lines[lines.length - 2];
  const [, tag, commit, hash] = APPLY_LINE_RE.exec(line) ?? [];
  const [, mainCommit, mainHash] = MAIN_APPLY_LINE_RE.exec(line) ?? [];
  if (release.tag === null ? mainCommit !== release.commit : tag !== release.tag || commit !== release.commit) return { eligible: false };
  if (lines[lines.length - 3] !== "Dry run only. After the owner's go-ahead, run:") return { eligible: false };
  const promptMatch = PROMPT_READY_RE.exec(lines[lines.length - 4]);
  if (!promptMatch) return { eligible: false };
  if (!lines.includes(`Check: passed on commit ${release.commit}`)) return { eligible: false };
  if (!lines.includes('Working tree: clean')) return { eligible: false };
  const drifts = lines.filter(l => /^Drift: (\d+)$/.test(l));
  if (drifts.length === 0 || !drifts.every(l => l === 'Drift: 0')) return { eligible: false };
  if (lines.some(l => /^\s*REFUSED:/.test(l))) return { eligible: false };
  if (lines.includes('Nothing to do.')) return { eligible: false };
  const identity = promptMatch[3] === 'yes';
  if (identity && platform === 'linux' && !env.DBUS_SESSION_BUS_ADDRESS) return { eligible: false };
  return {
    eligible: true,
    renderedHash: (release.tag === null ? mainHash : hash) ?? null,
    warnings: Number(promptMatch[1]),
    securityDefaults: promptMatch[2] === 'yes',
    identity,
  };
}

/**
 * Formats the one-shot interactive apply confirmation question.
 * @param {{ tag: string | null, commit: string }} release
 * @param {{ warnings: number, securityDefaults: boolean, identity: boolean }} plan
 * @returns {string}
 */
function applyPromptText(release, plan) {
  const parts = [];
  if (plan.warnings > 0) parts.push(`${plan.warnings} warning${plan.warnings === 1 ? '' : 's'} shown above${plan.securityDefaults ? ', including SECURITY DEFAULTS' : ''}`);
  if (plan.identity) parts.push('apply also runs the agent-identity step using your gh login');
  const note = parts.join('; ');
  const what = release.tag === null ? 'untested main' : `release ${release.tag}`;
  return note
    ? `Apply ${what} (commit ${release.commit}) now? (${note}.) Type y or yes to apply (anything else keeps this a dry run): `
    : `Apply ${what} (commit ${release.commit}) now? Type y or yes to apply (anything else keeps this a dry run): `;
}

/** The clones this bootstrap made, oldest first, as the list beside them holds them. */
function readList(file) {
  try {
    const list = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(list) ? list.filter(c => typeof c === 'string' && COMMIT.test(c)) : [];
  } catch {
    return [];
  }
}

/**
 * The release's or main's clone under the home folder, made if it is missing, with its head checked, and older clones of its own deleted.
 * A release's holds one commit. Main's holds the whole history, since the install looks there for the last install's commit.
 */
function cloneRelease(git, home, url, { tag, commit }) {
  const source = join(home, '.pact', 'source');
  mkdirSync(source, { recursive: true });
  const dest = join(source, commit);
  const headIs = dir => {
    const r = git(['--git-dir', join(dir, '.git'), 'rev-parse', '--verify', 'HEAD']);
    return r.status === 0 && r.stdout.trim() === commit;
  };
  const ref = tag ?? 'main';
  const wrongHead = dir => {
    rmSync(dir, { recursive: true, force: true });
    refuse('release-head', `the clone's head is not the commit ${ref} names; the clone was deleted. Run the command again.`);
  };
  const list = readList(join(source, 'clones.json'));
  let mine = list.includes(commit);
  const there = existsSync(dest);
  if (there && !headIs(dest)) wrongHead(dest);
  // The plain command may have left a one-commit clone of the commit main is at now.
  const cutDown = there && tag === null && git(['--git-dir', join(dest, '.git'), 'rev-parse', '--is-shallow-repository']).stdout?.trim() !== 'false';
  if (!there || cutDown) {
    // Cloned beside its place and moved in once checked, so a stopped run leaves no half clone under the commit's name.
    const part = `${dest}.part`;
    rmSync(part, { recursive: true, force: true });
    const r = git(['clone', '--quiet', ...(tag === null ? ['--single-branch'] : ['--depth', '1']), '--branch', ref, '-c', 'core.autocrlf=false', '-c', 'core.eol=lf', '--', url, part]);
    if (r.status !== 0) {
      rmSync(part, { recursive: true, force: true });
      refuse('release-clone', `${tag === null ? 'main' : `the release ${tag}`} could not be cloned.`);
    }
    if (!headIs(part)) wrongHead(part);
    if (cutDown) rmSync(dest, { recursive: true, force: true });
    renameSync(part, dest);
    mine = true;
  }
  if (mine) {
    const kept = [...list.filter(c => c !== commit), commit];
    while (kept.length > KEEP_CLONES) {
      const old = join(source, kept.shift());
      if (existsSync(old) && lstatSync(old).isDirectory()) rmSync(old, { recursive: true, force: true });
    }
    writeFileSync(join(source, 'clones.json'), `${JSON.stringify(kept)}\n`, { mode: 0o600 });
  }
  return dest;
}

/** @param {string} prompt @param {import('node:stream').Readable} input @param {import('node:stream').Writable} output */
async function askTerminal(prompt, input, output) {
  if (input.readableEnded || input.destroyed) return '';
  const rl = createInterface({ input, output });
  try {
    return await rl.question(prompt);
  } catch {
    return '';
  } finally {
    rl.close();
  }
}

const CHOICE_PROMPT = '1) Install the default configuration\n2) Build your own configuration in Scriptorium first (installs nothing)\nChoose 1 or 2: ';

/** Relays every line of captured stdout through say, without trailing newline noise. */
function relayStdout(stdout, say) {
  if (!stdout) return;
  const text = String(stdout).replace(/\r?\n$/, '');
  if (!text) return;
  for (const line of text.split(/\r?\n/)) say(line);
}

/**
 * One run. Returns the exit code. The options are the command's own; a test hands in the rest.
 * @param {{ argv?: string[], env?: NodeJS.ProcessEnv, url?: string, tty?: boolean, ask?: (prompt: string) => Promise<string>, say?: (line: string) => void, stdio?: import('node:child_process').StdioOptions, startGit?: typeof spawnSync }} [opts]
 */
export async function main({
  argv = process.argv.slice(2),
  env = process.env,
  url = REPO_URL,
  tty = Boolean(process.stdin.isTTY && process.stdout.isTTY),
  ask = prompt => askTerminal(prompt, process.stdin, process.stdout),
  say = line => process.stdout.write(`${line}\n`),
  stdio = 'inherit',
  startGit = spawnSync,
} = {}) {
  const promptUser = ask;
  try {
    const opts = parseArgs(argv);
    const noChoice = () => refuse('bootstrap-choice', 'choose what to install: run again with --default or --builder, or on a terminal answer 1 or 2.');
    if (opts.choice === null && !tty) noChoice();
    const home = opts.home ?? homedir();
    if (!isAbsolute(home) || /^[\\/]{2}/.test(home)) refuse('home-path', '--home must be a full path on this machine.');
    if (!existsSync(home) || !statSync(home).isDirectory()) refuse('home-path', 'the home folder does not exist.');
    const run = childEnv(env);
    const gitPath = findGit(run.PATH);
    const git = args => startGit(gitPath, ['-c', 'core.fsmonitor=false', ...args], { cwd: home, env: { ...run, GIT_TERMINAL_PROMPT: '0' }, encoding: 'utf8', timeout: LIMIT_MS, maxBuffer: 1 << 26, windowsHide: true, shell: false });
    if (opts.home !== null && git(['rev-parse', '--is-inside-work-tree']).stdout?.trim() === 'true') refuse('home-work-tree', '--home is inside a git work tree; give a folder outside any repository.');
    let release;
    if (opts.main) {
      const listed = git(['ls-remote', url, 'refs/heads/main']);
      const commit = listed.status === 0 ? pickMain(listed.stdout) : null;
      if (commit === null) refuse('release-list', "the pact's main branch could not be read.");
      release = { tag: null, commit };
      say(`Main: commit ${commit}. This is untested main, not a release: its checks may have failed or still be running.`);
    } else {
      const listed = git(['ls-remote', '--tags', url]);
      if (listed.status !== 0) refuse('release-list', "the pact's release tags could not be read.");
      release = pickRelease(listed.stdout, { release: opts.release });
      if (!release) refuse('release-none', `the repository holds no release tag ${opts.release ?? 'vX.Y.Z'}.`);
      say(`Release: ${release.tag} (commit ${release.commit})`);
    }
    const name = release.tag ?? 'main';
    const releaseArgs = release.tag === null ? [] : ['--release', release.tag];
    const clone = cloneRelease(git, home, url, release);
    const choice = opts.choice ?? { 1: 'default', 2: 'builder' }[((await promptUser(CHOICE_PROMPT)) ?? '').trim()] ?? noChoice();
    // Scriptorium before any install. The builder writes the page under the home folder it runs with.
    if (choice === 'builder') {
      const builder = join(clone, 'gates', 'launch-builder.mjs');
      if (!existsSync(builder)) refuse('release-builder', `${name} does not hold the file this command's Scriptorium choice runs.`);
      const b = spawnSync(process.execPath, [builder, ...(opts.fetch ? ['--fetch'] : []), ...(opts.home === null ? [] : ['--home', home])], { cwd: home, env: run, stdio, windowsHide: true, shell: false });
      if (b.stdout) say(String(b.stdout).trimEnd());
      if (b.status !== 0) return 1;
      say('Nothing is installed yet. Open the page named above in a browser and press Send to your agent. Once your agent has saved the setup into your .pact folder, run this command again, with the same --home and --main if you gave them, and choose 1 or pass --default: it shows the dry run of what was saved.');
      return 0;
    }
    // The default is only the dry run's input: the install keeps an existing ~/.pact/config.json and uses it.
    // Omit timeout so gates/install.mjs owns its own CHECKS DONE timer.
    say(`Running dry run for ${name}; this can take a few minutes...`);
    // A release from before gates/ holds its install in gate/.
    const installer = join(clone, existsSync(join(clone, 'gates')) ? 'gates' : 'gate', 'install.mjs');
    const dryArgs = [installer, ...releaseArgs, ...(opts.fetch ? ['--fetch'] : []), ...(opts.home === null ? [] : ['--home', opts.home])];
    const dry = spawnSync(process.execPath, dryArgs, { cwd: home, env: run, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 1 << 24, windowsHide: true, shell: false });
    relayStdout(dry.stdout, say);
    const dryLines = nonEmptyLines(dry.stdout);
    if (dry.error || dry.signal || dry.status !== 0) {
      if (!dryLines.some(l => /^\s*REFUSED:/.test(l))) {
        say('REFUSED: the install dry run did not complete cleanly.');
        say(AGAIN);
        say('RESULT: refused');
      }
      return 1;
    }
    if (dryLines[dryLines.length - 1] !== 'RESULT: pass') return 1;
    const plan = tty ? planInteractiveApply(dry.stdout, release, { platform: process.platform, env: run }) : null;
    // A checkout's apply line runs from its own folder.
    const sayFolder = () => {
      if (release.tag === null && !dryLines.includes('Nothing to do.')) say(`The apply line above runs from this folder: ${clone}`);
    };
    if (!plan?.eligible) {
      sayFolder();
      return 0;
    }
    const answer = await promptUser(applyPromptText(release, plan));
    if (typeof answer !== 'string' || !/^(?:y|yes)$/i.test(answer.trim())) {
      say('Dry run only. Nothing was changed.');
      sayFolder();
      return 0;
    }
    // Pinned offline apply: always omits --fetch and never runs through a shell or overriding timeout.
    say(`Applying ${name} (commit ${release.commit}); this can take a few minutes...`);
    const applyArgs = [
      installer,
      ...releaseArgs,
      '--apply',
      '--commit',
      release.commit,
      ...(plan.renderedHash ? ['--rendered-hash', plan.renderedHash] : []),
      ...(opts.home === null ? [] : ['--home', opts.home]),
    ];
    const applied = spawnSync(process.execPath, applyArgs, { cwd: home, env: run, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 1 << 24, windowsHide: true, shell: false });
    relayStdout(applied.stdout, say);
    const applyLines = nonEmptyLines(applied.stdout);
    const applyLast = applyLines[applyLines.length - 1];
    if (applied.error || applied.signal || (applyLast !== 'RESULT: pass' && applyLast !== 'RESULT: refused')) {
      say('REFUSED: the install apply was interrupted. [bootstrap-apply-interrupted]');
      say(NEXT_FOR['bootstrap-apply-interrupted']);
      say('RESULT: refused');
      return 1;
    }
    return applied.status === 0 && applyLast === 'RESULT: pass' ? 0 : 1;
  } catch (e) {
    say(`REFUSED: ${e instanceof Refusal ? `${e.message} [${e.rule}]` : 'the bootstrap failed.'}`);
    say((e instanceof Refusal && NEXT_FOR[/** @type {keyof typeof NEXT_FOR} */ (e.rule)]) || AGAIN);
    say('RESULT: refused');
    return 1;
  }
}

// Run only as the command, by its own path or a link to it, never on import.
const invoked = () => {
  try {
    return realpathSync.native(process.argv[1]) === realpathSync.native(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};
if (invoked()) process.exitCode = await main();
