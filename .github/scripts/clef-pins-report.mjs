// The clef-pins workflow's checker (PACT-314): reads the report Renovate
// writes in lookup mode and says whether a clef pin, or the Renovate image the
// workflow runs, has fallen behind. It updates nothing.
//
// - The llama.cpp server is report only: llama.cpp ships builds daily, and
//   git-tags gives no dates, so a newer build is listed and never fails the run.
//   The bump pull request picks a build at least 14 days old (ADR 0166).
// - A model or the image with an update fails the run (exit 1), with a STALE
//   line and a NEXT line, until a bump merges. An image update Renovate holds
//   back as under 14 days old (pendingChecks) is listed and doesn't count.
// - A report that can't be read, that names other than the four deps, or that
//   carries a skip, a warning or a problem is refused (exit 2), so an outage or
//   a lookup that needs a token never reads as current.
//
// usage: node .github/scripts/clef-pins-report.mjs <report.json>
// It also appends its lines to $GITHUB_STEP_SUMMARY when that is set.

import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SERVER = 'ggml-org/llama.cpp';
export const MODELS = Object.freeze(['ggml-org/Clef-Flash-GGUF', 'ggml-org/Clef-GGUF']);
export const IMAGE = 'ghcr.io/renovatebot/renovate';
/** The four deps a report must name, each once. */
export const EXPECTED = Object.freeze([SERVER, ...MODELS, IMAGE]);

/** @typedef {{ newValue?: string, newDigest?: string, pendingChecks?: boolean }} Update */
/** @typedef {{ depName?: string, datasource?: string, currentValue?: string, currentDigest?: string, skipReason?: string, warnings?: any[], updates?: Update[] }} Dep */
/** @typedef {{ code: number, lines: string[] }} Verdict */
/** @typedef {keyof typeof NEXT_FOR} RefusalId */

/** What to do after each refusal. */
export const NEXT_FOR = Object.freeze({
  usage: 'NEXT: run it as `node .github/scripts/clef-pins-report.mjs <report.json>`.',
  report: 'NEXT: run the workflow again by hand; if it fails again, read the "Look up the pins" step\'s log for Renovate\'s own error.',
  deps: 'NEXT: fix renovate.json\'s matchStrings so each pin in pact/tools/clef.mjs and the image in .github/workflows/clef-pins.yml matches once, then run the workflow again.',
  lookup: 'NEXT: run the workflow again by hand; if it repeats, check the datasource the line names. Never add a token or secret to the workflow (PACT-314 spec S7).',
});

const STALE_NEXT = Object.freeze({
  model: "NEXT: make a model pin PR as docs/clef.md's pin steps say (ADR 0166: the pinned file at least 14 days old).",
  image: 'NEXT: bump the image tag and digest in .github/workflows/clef-pins.yml in a PR.',
});

/**
 * A refusal's lines: what failed, its next step, and the result.
 * @param {RefusalId} id
 * @param {string[]} reasons
 * @returns {Verdict}
 */
const refuse = (id, reasons) => ({ code: 2, lines: [...reasons.map(r => `REFUSED: ${r}`), NEXT_FOR[id], 'RESULT: refused'] });

/**
 * Each dep in the report, flattened from every package file.
 * @param {any} report
 * @returns {Dep[] | null}
 */
function depsOf(report) {
  const repo = report?.repositories?.local;
  const files = repo?.packageFiles;
  if (!files || typeof files !== 'object') return null;
  /** @type {Dep[]} */
  const out = [];
  for (const list of Object.values(files)) for (const file of Array.isArray(list) ? list : []) for (const d of Array.isArray(file?.deps) ? file.deps : []) out.push(d);
  return out;
}

/** What the version a dep stands at reads as. @param {Dep} d */
const at = d => d.currentDigest ? `${d.currentValue ?? ''}@${d.currentDigest}`.replace(/^@/, '') : String(d.currentValue);
/** What an update moves to. @param {Update} u */
const to = u => u.newDigest && u.newValue && u.newValue !== 'main' ? `${u.newValue}@${u.newDigest}` : u.newDigest ?? u.newValue;

/**
 * Judges a parsed report: `{ code, lines }`, code 0 when nothing stale counts,
 * 1 when a model or the image is stale, 2 when the report is refused.
 * @param {any} report
 * @returns {Verdict}
 */
export function judge(report) {
  const deps = depsOf(report);
  if (!deps) return refuse('report', ['the report holds no local repository with package files']);
  const problems = [...(Array.isArray(report.problems) ? report.problems : []), ...(Array.isArray(report.repositories.local.problems) ? report.repositories.local.problems : [])];
  const names = deps.map(d => d?.depName);
  /** @type {string[]} */
  const wrong = [];
  for (const n of EXPECTED) {
    const count = names.filter(x => x === n).length;
    if (count !== 1) wrong.push(`${n} appears ${count} times, not once`);
  }
  for (const n of new Set(names)) if (!EXPECTED.includes(n)) wrong.push(`an unexpected dep: ${String(n)}`);
  if (wrong.length) return refuse('deps', wrong);
  const failed = problems.map(p => `a lookup problem: ${String(p?.msg ?? 'no message')}`);
  for (const d of deps) {
    if (d.skipReason) failed.push(`${d.depName} was skipped (${d.skipReason}, datasource ${d.datasource})`);
    for (const w of Array.isArray(d.warnings) ? d.warnings : []) failed.push(`${d.depName} warned (datasource ${d.datasource}): ${String(w?.message ?? w)}`);
  }
  if (failed.length) return refuse('lookup', failed);
  /** @type {string[]} */
  const lines = [];
  /** @type {Set<string>} */
  const next = new Set();
  for (const name of EXPECTED) {
    const d = /** @type {Dep} */ (deps.find(x => x.depName === name));
    const updates = Array.isArray(d.updates) ? d.updates : [];
    const ready = updates.filter(u => !u.pendingChecks);
    const held = updates.filter(u => u.pendingChecks);
    if (name === SERVER) {
      const newest = updates.at(-1);
      lines.push(newest ? `NEWER: ${name} ${at(d)} -> ${to(newest)} (report only: the bump PR picks a build at least 14 days old, ADR 0166)` : `current: ${name} ${at(d)}`);
      continue;
    }
    for (const u of held) lines.push(`held: ${name} ${at(d)} -> ${to(u)} (under 14 days)`);
    if (ready.length) {
      for (const u of ready) lines.push(`STALE: ${name} ${at(d)} -> ${to(u)}`);
      next.add(name === IMAGE ? STALE_NEXT.image : STALE_NEXT.model);
    } else if (!held.length) lines.push(`current: ${name} ${at(d)}`);
  }
  const code = next.size ? 1 : 0;
  return { code, lines: [...lines, ...next, `RESULT: ${code ? 'stale' : 'current'}`] };
}

/**
 * Reads the report at `path` and judges it; an unreadable file is refused.
 * @param {string} path
 * @param {(path: string, enc: 'utf8') => string} [read]
 * @returns {Verdict}
 */
export function judgeFile(path, read = readFileSync) {
  let report;
  try {
    report = JSON.parse(read(path, 'utf8'));
  } catch (e) {
    return refuse('report', [`the report at ${path} can't be read as JSON: ${/** @type {Error} */ (e).message}`]);
  }
  return judge(report);
}

/**
 * The command: prints the lines, writes them to the job summary, and returns the exit code.
 * @param {string[]} [argv]
 * @param {NodeJS.ProcessEnv} [env]
 * @param {(line: string) => void} [print]
 */
export function main(argv = process.argv.slice(2), env = process.env, print = console.log) {
  const result = argv.length === 1 ? judgeFile(argv[0]) : refuse('usage', ['give the report file as the one argument']);
  for (const l of result.lines) print(l);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, ['## clef pins', '', ...result.lines.map(l => `- ${l}`), ''].join('\n'));
  return result.code;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main();
