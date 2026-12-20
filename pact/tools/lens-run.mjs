#!/usr/bin/env node
// The lens launcher (PACT-344). On Codex, each lens and each scout pass runs
// as its own `codex exec` process with a read-only sandbox, so the operating
// system refuses its writes, and with no route around that sandbox: no allow
// rules, no MCP servers, apps or plugins, no project or user config.
//
//   node lens-run.mjs <agent> <input-dir>
//
// <agent> is one of the pact's agents, rendered at ~/.codex/agents/<agent>.toml.
// <input-dir> is a folder directly under the OS temp folder, never inside the
// work tree, holding the lens's inputs as plain files, 16 MiB at most in all.
// The work tree is git's top level for the working folder.
//
// The launcher copies the inputs into a fresh run folder under
// ~/.pact/lens-runs/, starts `codex exec` with the agent's instructions and the
// inputs' paths on stdin, reads its JSONL events, takes the last agent message
// as the report, writes it to the run folder with `wx`, and prints it between
// two marker lines. It deletes the run folder in every outcome.
//
// Output is fixed words, rule ids, counts, and the report. No input name, path,
// argument or parser message is printed; from a failed run, at most three
// lines of Codex's error events, each cut, escaped and quoted. The last line
// is a RESULT line:
//   0  RESULT: report <n> lines
//   2  RESULT: refused 1        an argument, input, agent file or config fault
//   4  RESULT: unavailable      git or Codex missing or too old, the host can't
//                               run the sandbox, or the run itself failed
// Each refusal is `REFUSED <rule> <where>`, then a NEXT: line, which always
// says to report the lens pass as unable to run when the fix isn't possible,
// and never to run the lens as a Codex subagent.
//
// Node 24 or later, ESM. Every rule is an exported function that takes what it
// needs as parameters; only main reads the real values, and main runs only
// when this file is the entry script.

import { closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findProgram, runProgram, startProgram } from './program.mjs';
import { depsRequire } from '../deps-load.mjs';

// The pact's agents: a copy of AGENT_NAMES in gate/install-core.mjs, which an
// installed tool can't import. A gate test holds the two equal.
export const AGENT_NAMES = Object.freeze(['adversarial-lens', 'behaviour-lens', 'conventions-lens', 'data-lens', 'executability-lens', 'integrity-lens', 'reader-lens', 'scout', 'unstated-lens']);
// The agents whose `tools:` in pact/agents/ names WebSearch or WebFetch. A gate test holds this list to those files.
export const WEB_AGENTS = Object.freeze(['adversarial-lens']);
// A model, effort or provider value: one plain word.
export const TOKEN_RE = /^[A-Za-z0-9._:-]{1,64}$/;
// The values Codex 0.173 takes for [windows] sandbox.
export const WINDOWS_SANDBOXES = Object.freeze(['elevated', 'unelevated', 'mxc']);
// web_search, least to most open.
export const WEB_ORDER = Object.freeze(['disabled', 'cached', 'live']);
export const CODEX_FLOOR = Object.freeze([0, 173, 0]);
export const LIMIT_MS = 30 * 60 * 1000;
export const MAX_INPUT_BYTES = 16 * 1024 * 1024;
export const REPORT_BEGIN = '----- lens report begins -----';
export const REPORT_END = '----- lens report ends -----';
const ERROR_LINES = 3;
const ERROR_CUT = 300;
const VERSION_MS = 30000;
const GIT_VARS = new Set(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']);
// S2a: the setting that restricts unprivileged user namespaces, the kernel's
// list of loaded AppArmor profiles, and the profile file Ubuntu ships for the
// system bwrap. The list names profiles by what they declare (bwrap,
// unpriv_bwrap), not by the file's name, and only root can read it, so the
// file in /etc/apparmor.d stands in when the list can't be read.
export const USERNS_SYSCTL = '/proc/sys/kernel/apparmor_restrict_unprivileged_userns';
export const APPARMOR_PROFILES = '/sys/kernel/security/apparmor/profiles';
export const ROUTE_PROFILE_FILE = '/etc/apparmor.d/bwrap-userns-restrict';
export const ROUTE_PROFILES = Object.freeze(['bwrap-userns-restrict', 'unpriv_bwrap', 'bwrap']);
const ROUTE_COMMANDS = '`sudo apt-get install bubblewrap apparmor-profiles`, then `sudo cp /usr/share/apparmor/extra-profiles/bwrap-userns-restrict /etc/apparmor.d/`, then `sudo apparmor_parser -r /etc/apparmor.d/bwrap-userns-restrict`';

// ---------------------------------------------------------------- refusals

const UNABLE = "If that can't be done now, report this lens pass as unable to run; never run the lens as a Codex subagent instead.";
const next = (/** @type {string} */ fix) => `NEXT: ${fix} ${UNABLE}`;

/**
 * The one NEXT line each refusal earns: what to do instead, in fixed words. It
 * names no argument, path or value, so a refusal's output still carries none.
 */
export const NEXT_FOR = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({
  'usage/args': next("The launcher takes exactly two arguments, the agent's name and the input folder, as review.md's rendered command gives them. Run that command as written."),
  'env/node-options': next('Run the launcher from a shell with NODE_OPTIONS unset.'),
  'agent/unknown': next("The first argument is one of the pact's agents (the lenses, or scout), by the name the rules give it."),
  'agent/missing': next("The pact's install renders each agent into ~/.codex/agents/; ask the owner to run the install's dry run and its apply."),
  'agent/malformed': next("The agent file is the install's own; ask the owner to run the install again, which renders it afresh."),
  'agent/model': next("The agent's model and effort are each one plain word (letters, digits, dot, underscore, colon, dash, at most 64); ask the owner to set them so in the pact configuration and install again."),
  'config/malformed': next('~/.codex/config.toml does not parse at the line given; ask the owner to fix it.'),
  'config/windows-sandbox': next(`On Windows, ~/.codex/config.toml needs [windows] sandbox set to ${WINDOWS_SANDBOXES.join(', ')}; ask the owner to set it.`),
  'config/model-provider': next('Codex lenses run only with model_provider unset or `openai` in ~/.codex/config.toml; the owner decides whether to change it.'),
  'config/web-search': next(`web_search in ~/.codex/config.toml is one of ${WEB_ORDER.join(', ')}; ask the owner to fix it.`),
  'config/shell-policy': next('shell_environment_policy in ~/.codex/config.toml is a table of plain values the launcher can carry whole; ask the owner to fix it.'),
  'git/missing': next('Git must be on PATH, in an absolute entry; ask the owner to install it or fix PATH.'),
  'git/no-work-tree': next('Run the launcher from inside the git work tree under review.'),
  'input/not-folder': next('The second argument is an existing folder: write the inputs to a new folder directly under the OS temp folder and pass that folder.'),
  'input/outside-temp': next('Write the inputs to a new folder directly under the OS temp folder (not deeper), and pass that folder.'),
  'input/in-work-tree': next('Write the inputs to a new folder directly under the OS temp folder, never inside the work tree, and pass that folder.'),
  'input/link': next('The input folder holds plain files only: put a copy of each linked file there in place of the link.'),
  'input/subfolder': next('The input folder holds plain files only, with no subfolders: move each file to the top of the folder.'),
  'input/not-file': next('The input folder holds plain files only: remove anything else from it.'),
  'input/empty': next('Write the lens inputs (the brief and what it reviews) as files in the input folder.'),
  'input/too-big': next(`The inputs together are at most ${MAX_INPUT_BYTES / 1024 / 1024} MiB: cut them down, as a diff or excerpts.`),
  'input/unreadable': next('Each input file must be readable by the launcher: write the inputs again.'),
  'codex/missing': next('Codex CLI 0.173.0 or later must be on PATH, in an absolute entry; ask the owner to install it.'),
  'codex/old': next('Codex CLI must be 0.173.0 or later; ask the owner to update it.'),
  'host/userns': next(`This Linux host restricts unprivileged user namespaces and has no AppArmor profile for the system bwrap, so Codex's sandbox can't start. Ask the owner to run, once: ${ROUTE_COMMANDS}. Never turn the restriction off.`),
  'run/folder': next('The launcher could not make its run folder under ~/.pact/lens-runs/; ask the owner to check that folder.'),
  'run/start': next('Codex did not start; ask the owner to check the Codex install.'),
  'run/time-limit': next(`The lens ran past the ${LIMIT_MS / 60000}-minute limit and was stopped: cut the inputs down and run it once more.`),
  'run/exit': next('Codex ended with an error (its error lines are above, if it gave any): fix what they name and run it once more.'),
  'run/no-message': next('Codex ended with no report: run it once more.'),
  'run/report': next('The run folder already held an entry named report.md, so no report was written: rename that input and run it once more.'),
}));

/** Refusals that mean the launcher can't run here, rather than a fault in what it was given. */
const UNAVAILABLE = new Set(['git/missing', 'codex/missing', 'codex/old', 'host/userns', 'run/folder', 'run/start', 'run/time-limit', 'run/exit', 'run/no-message', 'run/report']);

/**
 * @typedef {{ rule: string, where: string, said?: string[] }} Refusal
 * @typedef {{ code: number, lines: string[] }} Outcome
 */

/** The lines a refusal prints: what failed, any error lines Codex gave, the NEXT line, the RESULT line. */
export function refusalOutcome(/** @type {Refusal} */ r) {
  const unavailable = UNAVAILABLE.has(r.rule);
  return {
    code: unavailable ? 4 : 2,
    lines: [`REFUSED ${r.rule} ${r.where}`, ...(r.said ?? []).map(s => `  codex said: ${quoted(s)}`), NEXT_FOR[r.rule], unavailable ? 'RESULT: unavailable' : 'RESULT: refused 1'],
  };
}

// ---------------------------------------------------------------- output

const ESCAPED_RE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Zs}\\"]/gu;

/**
 * Text as printed, in one pass, as the cleaner prints a name: a backslash
 * doubled, a quote escaped when the text goes in quotes, and every control,
 * separator, format or direction character but the space as \u{hex}.
 */
export function esc(/** @type {string} */ s, inQuotes = false) {
  return s.replace(ESCAPED_RE, ch => {
    if (ch === ' ') return ' ';
    if (ch === '\\') return '\\\\';
    if (ch === '"') return inQuotes ? '\\"' : '"';
    return `\\u{${/** @type {number} */ (ch.codePointAt(0)).toString(16)}}`;
  });
}

/** Text in quotes, a quote inside it escaped, so it can't pass for the launcher's own words. */
export const quoted = (/** @type {string} */ s) => `"${esc(s, true)}"`;

// ---------------------------------------------------------------- the inputs

/**
 * The argument and environment faults, before anything is read.
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 * @returns {Refusal | null}
 */
export function checkStart(argv, env) {
  if (argv.length !== 2) return { rule: 'usage/args', where: argv.length > 2 ? 'argument 3' : 'arguments' };
  if (Object.keys(env).some(k => k.toUpperCase() === 'NODE_OPTIONS' && env[k] !== undefined)) return { rule: 'env/node-options', where: 'NODE_OPTIONS' };
  if (!AGENT_NAMES.includes(argv[0])) return { rule: 'agent/unknown', where: 'argument 1' };
  return null;
}

/** smol-toml's parse, with a refusal naming the file and at most a line number: the parser's message quotes source lines. */
function parseToml(/** @type {string} */ text, /** @type {string} */ label, /** @type {string} */ rule) {
  try {
    return { value: /** @type {Record<string, unknown>} */ (depsRequire('smol-toml').parse(text)) };
  } catch (e) {
    const line = /** @type {{ line?: unknown }} */ (e)?.line;
    return { refusal: { rule, where: Number.isInteger(line) ? `${label} line ${line}` : label } };
  }
}

/**
 * The rendered agent file's instructions, model and effort.
 * @param {string} text
 * @param {string} label the file as printed
 * @returns {{ refusal: Refusal } | { instructions: string, model: string | null, effort: string | null }}
 */
export function readAgent(text, label) {
  const parsed = parseToml(text, label, 'agent/malformed');
  if (parsed.refusal) return { refusal: parsed.refusal };
  const agent = /** @type {Record<string, unknown>} */ (parsed.value);
  const instructions = agent.developer_instructions;
  if (typeof instructions !== 'string' || instructions.trim() === '') return { refusal: { rule: 'agent/malformed', where: `${label} developer_instructions` } };
  for (const key of ['model', 'model_reasoning_effort']) {
    const v = agent[key];
    if (v !== undefined && (typeof v !== 'string' || !TOKEN_RE.test(v))) return { refusal: { rule: 'agent/model', where: key } };
  }
  return { instructions, model: /** @type {string | undefined} */ (agent.model) ?? null, effort: /** @type {string | undefined} */ (agent.model_reasoning_effort) ?? null };
}

const isTable = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date);

/**
 * A table as one TOML inline table, by smol-toml's own stringify, or null when
 * it can't be: an array that mixes a number with the table makes stringify
 * write the table inline, and the text must parse back to the same value.
 * @param {Record<string, unknown>} table
 */
export function inlineTable(table) {
  const toml = depsRequire('smol-toml');
  const head = 'v = [ 0, ';
  const tail = ' ]\n';
  let text;
  try {
    text = toml.stringify({ v: [0, table] });
  } catch {
    return null;
  }
  if (typeof text !== 'string' || !text.startsWith(head) || !text.endsWith(tail)) return null;
  const inline = text.slice(head.length, -tail.length);
  if (/[\r\n]/.test(inline)) return null;
  try {
    if (JSON.stringify(toml.parse(`v = ${inline}\n`).v) !== JSON.stringify(table)) return null;
  } catch {
    return null;
  }
  return inline;
}

/**
 * The owner's settings the launcher carries, since --ignore-user-config drops
 * them, as `-c` pairs: [windows] sandbox on Windows, model_provider (openai when
 * unset), shell_environment_policy whole, and web_search: the owner's value
 * (live when unset) for a web agent, disabled for any other.
 * @param {string | null} text ~/.codex/config.toml, or null when there is none
 * @param {{ agent: string, platform: string }} opts
 * @returns {{ refusal: Refusal } | { carried: string[] }}
 */
export function readConfig(text, { agent, platform }) {
  const label = '~/.codex/config.toml';
  let config = /** @type {Record<string, unknown>} */ ({});
  if (text !== null) {
    const parsed = parseToml(text, label, 'config/malformed');
    if (parsed.refusal) return { refusal: parsed.refusal };
    config = /** @type {Record<string, unknown>} */ (parsed.value);
  }
  const carried = [];
  if (platform === 'win32') {
    const windows = config.windows;
    const sandbox = isTable(windows) ? /** @type {Record<string, unknown>} */ (windows).sandbox : undefined;
    if (typeof sandbox !== 'string' || !WINDOWS_SANDBOXES.includes(sandbox)) return { refusal: { rule: 'config/windows-sandbox', where: 'windows.sandbox' } };
    carried.push('-c', `windows.sandbox=${JSON.stringify(sandbox)}`);
  }
  const provider = config.model_provider ?? 'openai';
  if (provider !== 'openai') return { refusal: { rule: 'config/model-provider', where: 'model_provider' } };
  carried.push('-c', `model_provider=${JSON.stringify(provider)}`);
  const policy = config.shell_environment_policy;
  if (policy !== undefined) {
    const inline = isTable(policy) ? inlineTable(/** @type {Record<string, unknown>} */ (policy)) : null;
    if (inline === null) return { refusal: { rule: 'config/shell-policy', where: 'shell_environment_policy' } };
    carried.push('-c', `shell_environment_policy=${inline}`);
  }
  let web = 'disabled';
  if (WEB_AGENTS.includes(agent)) {
    const own = config.web_search ?? 'live';
    if (typeof own !== 'string' || !WEB_ORDER.includes(own)) return { refusal: { rule: 'config/web-search', where: 'web_search' } };
    web = WEB_ORDER[Math.min(WEB_ORDER.indexOf(own), WEB_ORDER.indexOf('live'))];
  }
  carried.push('-c', `web_search=${JSON.stringify(web)}`);
  return { carried };
}

/**
 * The `codex exec` arguments: every flag fixed, then the model and effort, the
 * carried settings, the work tree, and `-`, so the prompt comes on stdin.
 * @param {{ model: string | null, effort: string | null, carried: string[], workTree: string }} opts
 */
export function codexArgs({ model, effort, carried, workTree }) {
  return [
    'exec',
    '--sandbox', 'read-only',
    '--ephemeral',
    '--ignore-rules',
    '--ignore-user-config',
    '--disable', 'apps',
    '--disable', 'plugins',
    '--json',
    '-c', 'approval_policy="never"',
    ...(model === null ? [] : ['-c', `model=${JSON.stringify(model)}`]),
    ...(effort === null ? [] : ['-c', `model_reasoning_effort=${JSON.stringify(effort)}`]),
    ...carried,
    '-C', workTree,
    '-',
  ];
}

/** What goes on stdin: the agent's instructions whole, then the inputs' paths. */
export function promptOf(/** @type {string} */ instructions, /** @type {string[]} */ paths) {
  return `${instructions.replace(/\s+$/, '')}\n\n---\n\nYour inputs are these files. Read each one before you start, and give your report as your final message:\n${paths.map(p => `- ${p}`).join('\n')}\n`;
}

/** Whether `codex --version`'s output names 0.173.0 or later. */
export function versionOk(/** @type {string} */ out) {
  const m = /^codex-cli (\d+)\.(\d+)\.(\d+)/m.exec(out);
  if (!m) return false;
  const v = m.slice(1, 4).map(Number);
  for (let i = 0; i < 3; i += 1) if (v[i] !== CODEX_FLOOR[i]) return v[i] > CODEX_FLOOR[i];
  return true;
}

/**
 * S2a: whether this is a Linux host whose user-namespace restriction is on
 * with no AppArmor route for the system bwrap. Each reader returns the text,
 * or null when it can't be read.
 * @param {{ platform: string, readSysctl: () => string | null, readProfiles: () => string | null, hasRouteFile: () => boolean }} io
 */
export function userNsBlocked({ platform, readSysctl, readProfiles, hasRouteFile }) {
  if (platform !== 'linux') return false;
  if ((readSysctl() ?? '').trim() !== '1') return false;
  const list = readProfiles();
  if (list !== null) {
    const names = list.split('\n').map(l => l.replace(/\s+\([^)]*\)\s*$/, '').trim());
    if (names.some(n => ROUTE_PROFILES.includes(n))) return false;
  }
  return !hasRouteFile();
}

/**
 * Where the input folder may be: after realpath, directly under the OS temp
 * folder, and not inside the work tree.
 * @param {string} real the input folder's real path
 * @param {{ tmp: string, workTree: string, platform: string }} opts tmp and workTree as real paths
 * @returns {Refusal | null}
 */
export function checkInputPlace(real, { tmp, workTree, platform }) {
  const fold = (/** @type {string} */ p) => (platform === 'win32' || platform === 'darwin' ? p.toLowerCase() : p).replace(/[\\/]+$/, '');
  const inside = (/** @type {string} */ root) => {
    const rel = relative(fold(root), fold(real));
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
  };
  if (inside(workTree)) return { rule: 'input/in-work-tree', where: 'argument 2' };
  if (fold(dirname(real)) !== fold(tmp)) return { rule: 'input/outside-temp', where: 'argument 2' };
  return null;
}

/**
 * Copies the input folder's regular files into `dest`, refusing a link, a
 * subfolder, anything else, an empty folder, or more than MAX_INPUT_BYTES in
 * all. Each file is opened without following a link where the OS can, and
 * checked again by its open handle; each copy is written with `wx`.
 * @param {string} src
 * @param {string} dest
 * @returns {{ refusal: Refusal } | { names: string[] }}
 */
export function copyInputs(src, dest) {
  const where = 'input folder';
  let entries;
  try {
    entries = readdirSync(src).sort();
  } catch {
    return { refusal: { rule: 'input/unreadable', where } };
  }
  /** @type {Array<{ name: string, size: number }>} */
  const files = [];
  let total = 0;
  for (const name of entries) {
    let st;
    try {
      st = lstatSync(join(src, name));
    } catch {
      return { refusal: { rule: 'input/unreadable', where } };
    }
    if (st.isSymbolicLink()) return { refusal: { rule: 'input/link', where } };
    if (st.isDirectory()) return { refusal: { rule: 'input/subfolder', where } };
    if (!st.isFile()) return { refusal: { rule: 'input/not-file', where } };
    total += st.size;
    if (total > MAX_INPUT_BYTES) return { refusal: { rule: 'input/too-big', where } };
    files.push({ name, size: st.size });
  }
  if (files.length === 0) return { refusal: { rule: 'input/empty', where } };
  total = 0;
  for (const { name } of files) {
    let fd;
    try {
      fd = openSync(join(src, name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    } catch (e) {
      const code = /** @type {{ code?: string }} */ (e)?.code;
      return { refusal: { rule: code === 'ELOOP' ? 'input/link' : 'input/unreadable', where } };
    }
    try {
      const st = fstatSync(fd);
      if (!st.isFile()) return { refusal: { rule: 'input/not-file', where } };
      total += st.size;
      if (total > MAX_INPUT_BYTES) return { refusal: { rule: 'input/too-big', where } };
      const bytes = readFileSync(fd);
      if (bytes.length !== st.size) return { refusal: { rule: 'input/unreadable', where } };
      writeFileSync(join(dest, name), bytes, { flag: 'wx', mode: 0o600 });
    } catch {
      return { refusal: { rule: 'input/unreadable', where } };
    } finally {
      closeSync(fd);
    }
  }
  return { names: files.map(f => f.name) };
}

/**
 * The report and the error lines in Codex's JSONL events: the last
 * agent_message's text, and the messages of the first three error events
 * (`error`, or `turn.failed`'s error), each cut to 300 characters.
 * @param {string[]} lines
 */
export function readEvents(lines) {
  /** @type {string | null} */
  let report = null;
  /** @type {string[]} */
  const errors = [];
  for (const line of lines) {
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isTable(ev)) continue;
    if (ev.type === 'item.completed' && isTable(ev.item) && ev.item.type === 'agent_message' && typeof ev.item.text === 'string') report = ev.item.text;
    const message = ev.type === 'error' ? ev.message : ev.type === 'turn.failed' && isTable(ev.error) ? ev.error.message : undefined;
    if (typeof message === 'string' && errors.length < ERROR_LINES) errors.push(message.slice(0, ERROR_CUT));
  }
  return { report, errors };
}

// ---------------------------------------------------------------- running

/** The environment git runs with: the caller's, without the variables that point git elsewhere. */
export function gitEnv(/** @type {Record<string, string | undefined>} */ env) {
  return Object.fromEntries(Object.entries(env).filter(([k, v]) => typeof v === 'string' && !GIT_VARS.has(k.toUpperCase())));
}

/** The environment Codex runs with: the caller's, and on Windows, cmd.exe told never to look in the working folder for a program. */
function codexEnv(/** @type {Record<string, string | undefined>} */ env, /** @type {string} */ platform) {
  const out = Object.fromEntries(Object.entries(env).filter(([, v]) => typeof v === 'string'));
  if (platform === 'win32') out.NoDefaultCurrentDirectoryInExePath = '1';
  return out;
}

/**
 * Ends the child and everything it started: taskkill /T on Windows, found as
 * every program here is; the child's own process group elsewhere.
 * @param {import('node:child_process').ChildProcess} child
 * @param {{ env: Record<string, string | undefined>, platform: string }} io
 */
function killTree(child, { env, platform }) {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (platform === 'win32') {
      const taskkill = findProgram('taskkill', { env, platform });
      if (taskkill) runProgram(taskkill, ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore', windowsHide: true, timeout: VERSION_MS });
      else child.kill();
    } else process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

/**
 * Runs Codex once: the prompt on stdin, JSONL events from stdout, stderr
 * dropped, and the whole process tree ended at the time limit.
 * @param {{ codex: string, args: string[], prompt: string, cwd: string, env: Record<string, string | undefined>, platform: string, limitMs: number }} opts
 * @returns {Promise<{ started: boolean, status: number | null, timedOut: boolean, lines: string[] }>}
 */
function runCodex({ codex, args, prompt, cwd, env, platform, limitMs }) {
  return new Promise(done => {
    /** @type {string[]} */
    const lines = [];
    let pending = '';
    let timedOut = false;
    let child;
    try {
      child = startProgram(codex, args, { cwd, env: codexEnv(env, platform), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, detached: platform !== 'win32' });
    } catch {
      done({ started: false, status: null, timedOut, lines });
      return;
    }
    const stop = () => killTree(child, { env, platform });
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, limitMs);
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    const keep = (/** @type {string} */ line) => {
      // Only event lines are kept, and only those that can hold the report or an error.
      if (/"(?:agent_message|error|turn\.failed)"/.test(line)) lines.push(line);
    };
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (/** @type {string} */ chunk) => {
      pending += chunk;
      const parts = pending.split('\n');
      pending = /** @type {string} */ (parts.pop());
      for (const l of parts) keep(l);
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end(prompt);
    let started = true;
    child.on('error', () => {
      started = false;
    });
    child.on('close', status => {
      clearTimeout(timer);
      process.removeListener('SIGINT', stop);
      process.removeListener('SIGTERM', stop);
      if (pending) keep(pending);
      done({ started, status, timedOut, lines });
    });
  });
}

/** The real path, or null. */
function real(/** @type {string} */ p) {
  try {
    return realpathSync.native(p);
  } catch {
    return null;
  }
}

/** A file's text, null when there is none, or undefined when it can't be read. */
function readMaybe(/** @type {string} */ p) {
  try {
    return readFileSync(p, 'utf8');
  } catch (e) {
    return /** @type {{ code?: string }} */ (e)?.code === 'ENOENT' ? null : undefined;
  }
}

const readOrNull = (/** @type {string} */ p) => {
  try {
    return readFileSync(p, 'utf8');
  } catch {
    return null;
  }
};

/**
 * @typedef {{
 *   env: Record<string, string | undefined>, home: string, cwd: string, platform?: string, tmp?: string, limitMs?: number,
 *   readSysctl?: () => string | null, readProfiles?: () => string | null, hasRouteFile?: () => boolean,
 * }} Io
 */

/**
 * One run: `argv` after the script's name. `io` holds env, home and cwd, and
 * optionally platform, the temp folder, the time limit and S2a's readers, which
 * stand in for the real ones in tests.
 * @param {string[]} argv
 * @param {Io} io
 * @returns {Promise<Outcome>}
 */
export async function lensRun(argv, io) {
  const platform = io.platform ?? process.platform;
  const { env, home } = io;
  const start = checkStart(argv, env);
  if (start) return refusalOutcome(start);
  const [agent, inputArg] = argv;

  const agentLabel = `~/.codex/agents/${agent}.toml`;
  const agentText = readMaybe(join(home, '.codex', 'agents', `${agent}.toml`));
  if (agentText === null || agentText === undefined) return refusalOutcome({ rule: 'agent/missing', where: agentLabel });
  const spec = readAgent(agentText, agentLabel);
  if ('refusal' in spec) return refusalOutcome(spec.refusal);
  const configText = readMaybe(join(home, '.codex', 'config.toml'));
  if (configText === undefined) return refusalOutcome({ rule: 'config/malformed', where: '~/.codex/config.toml' });
  const config = readConfig(configText, { agent, platform });
  if ('refusal' in config) return refusalOutcome(config.refusal);

  const git = findProgram('git', { env, platform });
  if (!git) return refusalOutcome({ rule: 'git/missing', where: 'git' });
  const top = runProgram(git, ['rev-parse', '--show-toplevel'], { cwd: io.cwd, env: gitEnv(env), encoding: 'utf8', windowsHide: true, timeout: VERSION_MS });
  const topText = typeof top.stdout === 'string' ? top.stdout.trim() : '';
  const workTree = !top.error && top.status === 0 && topText ? real(resolve(topText)) : null;
  if (workTree === null) return refusalOutcome({ rule: 'git/no-work-tree', where: 'working folder' });

  const input = real(resolve(io.cwd, inputArg));
  let isDir = false;
  try {
    isDir = input !== null && statSync(input).isDirectory();
  } catch {
    isDir = false;
  }
  if (input === null || !isDir) return refusalOutcome({ rule: 'input/not-folder', where: 'argument 2' });
  const tmp = io.tmp ?? real(tmpdir()) ?? tmpdir();
  const place = checkInputPlace(input, { tmp, workTree, platform });
  if (place) return refusalOutcome(place);

  const codex = findProgram('codex', { env, platform, exts: ['.EXE', '.CMD'] });
  if (!codex) return refusalOutcome({ rule: 'codex/missing', where: 'codex' });
  const version = runProgram(codex, ['--version'], { env: codexEnv(env, platform), encoding: 'utf8', windowsHide: true, timeout: VERSION_MS, stdio: ['ignore', 'pipe', 'ignore'] });
  if (version.error || version.status !== 0 || !versionOk(String(version.stdout ?? ''))) return refusalOutcome({ rule: 'codex/old', where: 'codex --version' });
  const blocked = userNsBlocked({
    platform,
    readSysctl: io.readSysctl ?? (() => readOrNull(USERNS_SYSCTL)),
    readProfiles: io.readProfiles ?? (() => readOrNull(APPARMOR_PROFILES)),
    hasRouteFile: io.hasRouteFile ?? (() => {
      try {
        return statSync(ROUTE_PROFILE_FILE).isFile();
      } catch {
        return false;
      }
    }),
  });
  if (blocked) return refusalOutcome({ rule: 'host/userns', where: 'kernel.apparmor_restrict_unprivileged_userns' });

  let runDir;
  try {
    const runs = join(home, '.pact', 'lens-runs');
    mkdirSync(runs, { recursive: true, mode: 0o700 });
    runDir = mkdtempSync(join(runs, 'run-'));
  } catch {
    return refusalOutcome({ rule: 'run/folder', where: '~/.pact/lens-runs' });
  }
  try {
    const copied = copyInputs(input, runDir);
    if ('refusal' in copied) return refusalOutcome(copied.refusal);
    const args = codexArgs({ model: spec.model, effort: spec.effort, carried: config.carried, workTree });
    const prompt = promptOf(spec.instructions, copied.names.map(n => join(runDir, n)));
    const r = await runCodex({ codex, args, prompt, cwd: runDir, env, platform, limitMs: io.limitMs ?? LIMIT_MS });
    if (!r.started) return refusalOutcome({ rule: 'run/start', where: 'codex exec' });
    if (r.timedOut) return refusalOutcome({ rule: 'run/time-limit', where: 'codex exec' });
    const { report, errors } = readEvents(r.lines);
    if (r.status !== 0) return refusalOutcome({ rule: 'run/exit', where: 'codex exec', said: errors });
    if (report === null) return refusalOutcome({ rule: 'run/no-message', where: 'codex exec', said: errors });
    try {
      writeFileSync(join(runDir, 'report.md'), report, { flag: 'wx', mode: 0o600 });
    } catch {
      return refusalOutcome({ rule: 'run/report', where: 'report.md' });
    }
    const body = report.split(/\r?\n/);
    return { code: 0, lines: [REPORT_BEGIN, ...body, REPORT_END, `RESULT: report ${body.length} lines`] };
  } finally {
    try {
      rmSync(runDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // left under ~/.pact/lens-runs; the next uninstall removes it
    }
  }
}

// ---------------------------------------------------------------- main

async function main() {
  const r = await lensRun(process.argv.slice(2), { env: { ...process.env }, home: homedir(), cwd: process.cwd() });
  process.stdout.write(`${r.lines.join('\n')}\n`);
  process.exitCode = r.code;
}

/** Whether this file is the entry script. Node added import.meta.main in 24.2; an earlier Node 24 compares the real paths instead. */
function isEntry() {
  if (typeof import.meta.main === 'boolean') return import.meta.main;
  try {
    return typeof process.argv[1] === 'string' && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) await main();
