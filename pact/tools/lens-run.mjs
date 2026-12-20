#!/usr/bin/env node
// The lens launcher (PACT-344). On Codex, each lens and each scout pass runs
// as its own `codex exec` with a read-only sandbox:
//
//   node lens-run.mjs <agent> <input-dir>
//
// A Codex session can only start it through an allow rule, which runs it
// outside the session's sandbox. So it takes no flag of the caller's: it
// builds the whole `codex exec` command itself, runs only the Codex program
// whose full path the install pinned in ~/.pact/lens-run.json, and refuses
// NODE_OPTIONS. --ignore-user-config, --disable apps and --disable plugins
// keep MCP servers, apps and plugins, which run outside the sandbox, off.
// Web search is on for adversarial-lens alone.
//
// It prints Codex's final message, the lens's report. A refusal prints
// `REFUSED <rule> <where>`, a NEXT: line and a RESULT: line, exit code 2.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProgram } from './program.mjs';
import { depsRequire } from '../deps-load.mjs';

export const WEB_AGENTS = Object.freeze(['adversarial-lens']);
const LIMIT_MS = 30 * 60 * 1000;
const UNABLE = "If that can't be done now, report this lens pass as unable to run; never run the lens as a Codex subagent instead.";
const next = (/** @type {string} */ fix) => `NEXT: ${fix} ${UNABLE}`;

export const NEXT_FOR = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({
  'usage/args': next("Run the command review.md gives, with exactly two arguments: the agent's name and the input folder."),
  'env/node-options': next('Run the launcher from a shell with NODE_OPTIONS unset.'),
  'agent/file': next("The first argument is one of the pact's agents, rendered by the install into ~/.codex/agents/; ask the owner to run the install."),
  'config/file': next('On Windows, ~/.codex/config.toml needs a [windows] sandbox setting; ask the owner to set it.'),
  'pin/codex': next('~/.pact/lens-run.json names no Codex program that exists, by its full path; ask the owner to run the install, which pins it.'),
  'input/folder': next('The second argument is a folder holding the lens inputs as files.'),
  'run/exit': next('Codex ended with an error or ran past 30 minutes: run it once more.'),
}));

/** @typedef {{ code: number, lines: string[] }} Outcome */

const refused = (/** @type {string} */ rule, /** @type {string} */ where) => ({ code: 2, lines: [`REFUSED ${rule} ${where}`, NEXT_FOR[rule], 'RESULT: refused 1'] });

/** A TOML file's table, or null when it is missing or doesn't parse. */
function readToml(/** @type {string} */ file) {
  try {
    return /** @type {Record<string, any>} */ (depsRequire('smol-toml').parse(readFileSync(file, 'utf8')));
  } catch {
    return null;
  }
}

function isFile(/** @type {string} */ p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * The `codex exec` arguments, all fixed but the agent's model and effort, the
 * owner's Windows sandbox, and web search; the prompt comes on stdin.
 * @param {{ agent: string, model?: unknown, effort?: unknown, windowsSandbox?: unknown }} o
 */
export function codexArgs({ agent, model, effort, windowsSandbox }) {
  const set = (/** @type {string} */ key, /** @type {unknown} */ v) => (typeof v === 'string' ? ['-c', `${key}=${JSON.stringify(v)}`] : []);
  return [
    'exec', '--sandbox', 'read-only', '--ephemeral', '--ignore-rules', '--ignore-user-config',
    '--disable', 'apps', '--disable', 'plugins', '-c', 'approval_policy="never"',
    ...set('model', model), ...set('model_reasoning_effort', effort), ...set('windows.sandbox', windowsSandbox),
    '-c', `web_search=${JSON.stringify(WEB_AGENTS.includes(agent) ? 'live' : 'disabled')}`,
    '-',
  ];
}

/**
 * One run. `io` holds the environment, home and working folder, and in tests
 * the platform.
 * @param {string[]} argv
 * @param {{ env: Record<string, string | undefined>, home: string, cwd: string, platform?: string }} io
 * @returns {Outcome}
 */
export function lensRun(argv, io) {
  const platform = io.platform ?? process.platform;
  if (argv.length !== 2) return refused('usage/args', 'arguments');
  if (Object.keys(io.env).some(k => k.toUpperCase() === 'NODE_OPTIONS' && io.env[k])) return refused('env/node-options', 'NODE_OPTIONS');
  const [agent, inputArg] = argv;
  const spec = /^[a-z][a-z-]{0,63}$/.test(agent) ? readToml(join(io.home, '.codex', 'agents', `${agent}.toml`)) : null;
  if (typeof spec?.developer_instructions !== 'string') return refused('agent/file', 'argument 1');
  const config = readToml(join(io.home, '.codex', 'config.toml')) ?? {};
  if (platform === 'win32' && typeof config.windows?.sandbox !== 'string') return refused('config/file', '~/.codex/config.toml');

  // The pinned path, never a PATH lookup: a session can point PATH at a folder it writes.
  let codex;
  try {
    codex = JSON.parse(readFileSync(join(io.home, '.pact', 'lens-run.json'), 'utf8')).codex;
  } catch {
    codex = null;
  }
  if (typeof codex !== 'string' || !isAbsolute(codex) || !isFile(codex)) return refused('pin/codex', '~/.pact/lens-run.json');

  const input = resolve(io.cwd, inputArg);
  /** @type {string[]} */
  let names = [];
  try {
    names = readdirSync(input).filter(n => isFile(join(input, n)));
  } catch {
    names = [];
  }
  if (names.length === 0) return refused('input/folder', 'argument 2');

  const prompt = `${spec.developer_instructions.trimEnd()}\n\n---\n\nYour inputs are these files. Read each one before you start, and give your report as your final message:\n${names.map(n => `- ${join(input, n)}`).join('\n')}\n`;
  // Codex's npm shim runs `node` from PATH: the node running this launcher comes first.
  /** @type {Record<string, string | undefined>} */
  const env = { ...io.env, PATH: [dirname(process.execPath), io.env.PATH ?? io.env.Path ?? ''].join(delimiter) };
  if (platform === 'win32') env.NoDefaultCurrentDirectoryInExePath = '1';
  const r = runProgram(codex, codexArgs({ agent, model: spec.model, effort: spec.model_reasoning_effort, windowsSandbox: config.windows?.sandbox }), {
    cwd: io.cwd, env, input: prompt, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, timeout: LIMIT_MS, maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error || r.status !== 0) return refused('run/exit', 'codex exec');
  return { code: 0, lines: [String(r.stdout).trimEnd()] };
}

function isEntry() {
  try {
    return import.meta.main ?? resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isEntry()) {
  const r = lensRun(process.argv.slice(2), { env: { ...process.env }, home: homedir(), cwd: process.cwd() });
  process.stdout.write(`${r.lines.join('\n')}\n`);
  process.exitCode = r.code;
}
