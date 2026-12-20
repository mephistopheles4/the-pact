#!/usr/bin/env node
// The audit gate (PACT-290): known vulnerabilities in every npm lockfile in the
// repo: pact/deps (what the pact runs), typecheck (the type checker), mdlint
// (the Markdown linter), eslint (the test-hygiene linter) and site (the website).
//
//   node gate/audit.mjs                     run npm audit over each lockfile and judge it
//   node gate/audit.mjs --from <report>     judge a recorded `npm audit --json` instead
//     [--ignore <file>] [--today YYYY-MM-DD]
//
// It fails on every high or critical advisory unless pact/deps/audit-ignore.json,
// the one home for exceptions, lists its GHSA id with a reason and an expiry at
// most 30 days after it was added. An expired exception fails, and so does one
// that matches no current advisory, since a stale exception is a decision nobody
// revisits. This is the one gate whose result can change without the code
// changing: an advisory published tomorrow turns today's green commit red.
// CI runs it as its own job. Node 24, ESM, node: built-ins only.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEPS_DIR_REL, findNpm } from './deps.mjs';

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
const IGNORE_FILE = join(REPO, ...DEPS_DIR_REL.split('/'), 'audit-ignore.json');
const BLOCKING = ['high', 'critical'];
/** Every folder in the repo with an npm lockfile; a test holds this to git's own listing. */
export const LOCK_DIRS = Object.freeze([DEPS_DIR_REL, 'typecheck', 'mdlint', 'eslint', 'site']);
const GHSA_RE = /^GHSA(?:-[23456789cfghjmpqrvwx]{4}){3}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 30;
const DAY_MS = 86400000;

/**
 * @typedef {{ ghsa: string, reason: string, added: string, expires: string }} Exception
 * @typedef {{ rule: string, ghsa?: string, pkg?: string, severity?: string, index?: number }} Problem
 */

/** Each advisory a v2 report names, once, by GHSA id: its package and severity. */
function advisories(/** @type {any} */ report) {
  /** @type {Map<string, { pkg: string, severity: string }>} */
  const out = new Map();
  for (const v of Object.values(report?.vulnerabilities ?? {})) {
    for (const via of v.via ?? []) {
      if (typeof via !== 'object' || via === null) continue;
      const ghsa = /\/(GHSA-[^/?#]+)$/.exec(String(via.url ?? ''))?.[1];
      if (ghsa && !out.has(ghsa)) out.set(ghsa, { pkg: String(via.name ?? v.name), severity: String(via.severity ?? v.severity) });
    }
  }
  return out;
}

const day = (/** @type {string} */ s) => (DATE_RE.test(s) ? Date.parse(`${s}T00:00:00Z`) : NaN);

/**
 * What fails: each blocking advisory with no current exception, and each
 * exception that is malformed, runs past 30 days, has expired or matches nothing.
 * @param {any} report @param {{ exceptions?: Exception[] }} ignore @param {string} today
 * @returns {Problem[]}
 */
export function auditProblems(report, ignore, today) {
  /** @type {Problem[]} */
  const out = [];
  const found = advisories(report);
  const excepted = new Set();
  (ignore?.exceptions ?? []).forEach((e, index) => {
    const ok = e && GHSA_RE.test(e.ghsa) && typeof e.reason === 'string' && e.reason.trim() !== '' && !Number.isNaN(day(e.added)) && !Number.isNaN(day(e.expires));
    if (!ok) return out.push({ rule: 'shape', index });
    if (day(e.added) > day(today)) return out.push({ rule: 'future', ghsa: e.ghsa });
    if (day(e.expires) - day(e.added) > MAX_DAYS * DAY_MS) return out.push({ rule: 'too-long', ghsa: e.ghsa });
    if (day(e.expires) < day(today)) return out.push({ rule: 'expired', ghsa: e.ghsa });
    if (!found.has(e.ghsa)) return out.push({ rule: 'stale', ghsa: e.ghsa });
    excepted.add(e.ghsa);
  });
  for (const [ghsa, { pkg, severity }] of found) {
    if (BLOCKING.includes(severity) && !excepted.has(ghsa)) out.push({ rule: 'advisory', ghsa, pkg, severity });
  }
  return out;
}

const NEXT = {
  advisory: 'NEXT: update the package to a fixed version in the lockfile that holds it (or override it, as site/package.json does), or add an exception with its reason to pact/deps/audit-ignore.json, expiring within 30 days.',
  shape: 'NEXT: give each exception in pact/deps/audit-ignore.json a GHSA id, a reason, and added and expires dates as YYYY-MM-DD.',
  'too-long': 'NEXT: set the exception to expire at most 30 days after it was added; renew it then with a fresh reason.',
  future: 'NEXT: date the exception the day it is added, so its 30 days start then.',
  expired: 'NEXT: update the package if a fix is out; otherwise renew the exception with a fresh reason and dates.',
  stale: 'NEXT: delete the exception from pact/deps/audit-ignore.json: the advisory no longer applies.',
  run: 'NEXT: run this again; if npm still fails, run npm audit --prefix <folder> --package-lock-only by hand to see why.',
  args: 'NEXT: run node gate/audit.mjs with no options, or --from <report> [--ignore <file>] [--today YYYY-MM-DD].',
};

/** @param {Problem} p */
function line(p) {
  if (p.rule === 'advisory') return `FAIL advisory: ${p.ghsa} (${p.severity}) in ${p.pkg} has no exception`;
  if (p.rule === 'shape') return `FAIL shape: exception ${p.index} in audit-ignore.json is not well formed`;
  return `FAIL ${p.rule}: the exception for ${p.ghsa}`;
}

/** @param {string} why @param {string} next */
function refuse(why, next) {
  process.stdout.write(`REFUSED: ${why}\n${next}\nRESULT: fail\n`);
  process.exit(1);
}

function main() {
  const argv = process.argv.slice(2);
  /** @type {Record<string, string>} */
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!['--from', '--ignore', '--today'].includes(argv[i]) || argv[i + 1] === undefined || Object.hasOwn(opts, argv[i])) refuse('the audit gate takes only --from, --ignore and --today, each once with a value.', NEXT.args);
    opts[argv[i]] = argv[i + 1];
  }
  const today = opts['--today'] ?? new Date().toISOString().slice(0, 10);
  /** @type {any} */
  let report = { vulnerabilities: {} };
  if (opts['--from']) report = JSON.parse(readFileSync(opts['--from'], 'utf8'));
  else for (const dir of LOCK_DIRS) {
    const { cli } = findNpm(process.execPath);
    if (!cli) refuse("Node's own npm was not found beside this node.", NEXT.run);
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^node_options$/i.test(k)));
    // Dev packages count too: the type checker and the site's build run them. npm audit reads the lockfile alone, so nothing need be installed.
    const r = spawnSync(process.execPath, [/** @type {string} */ (cli), 'audit', '--prefix', join(REPO, ...dir.split('/')), '--package-lock-only', '--json', '--no-update-notifier', '--logs-max=0'], { encoding: 'utf8', env, maxBuffer: 1 << 26, windowsHide: true });
    // npm audit exits 1 when it finds anything; its JSON is still the answer.
    let one;
    try {
      one = JSON.parse(r.stdout);
    } catch {
      refuse(`npm audit gave no report for ${dir} (exit ${r.status}).`, NEXT.run);
    }
    if (one?.error) refuse(`npm audit failed for ${dir}: ${String(one.error.code ?? 'unknown').replace(/[^A-Z0-9_]/gi, '')}.`, NEXT.run);
    for (const [name, v] of Object.entries(one.vulnerabilities ?? {})) report.vulnerabilities[`${dir}:${name}`] = v;
  }
  const ignore = JSON.parse(readFileSync(opts['--ignore'] ?? IGNORE_FILE, 'utf8'));
  const problems = auditProblems(report, ignore, today);
  for (const p of problems) process.stdout.write(`${line(p)}\n${NEXT[/** @type {keyof typeof NEXT} */ (p.rule)]}\n`);
  process.stdout.write(`RESULT: ${problems.length ? 'fail' : 'pass'}\n`);
  process.exitCode = problems.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
