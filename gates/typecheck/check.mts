// The type check: runs the pinned tsc over the repo's scripts and compares its
// complaints, counted by file and error code, with baseline.json. Any
// difference fails, a lower count too, so a fixed complaint can't come back
// unseen.
//
//   npm ci --prefix gates --ignore-scripts --no-bin-links --no-audit --no-fund
//   node gates/typecheck/check.mts            exits 0 on a match, 1 on anything else
//   node gates/typecheck/check.mts --lower    writes lower counts, never higher ones;
//                                              with no baseline.json, writes the first
//
// tsc runs twice: on the root tsconfig.json, with Node's types, and on
// tsconfig.page.json, which adds the browser's types for Scriptorium's page
// script alone. The page run counts only that script's complaints, so a file
// both runs reach is counted once, from the root run.
//
// A test in TypeScript is checked like any script, unless unchecked-tests.txt
// names it: a test that moved with complaints it had all along (PACT-210). That
// list only shrinks: a file on it with no complaint left fails the check. A test
// that has not moved is not checked.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const TSC = join(dirname(HERE), 'node_modules', 'typescript', 'bin', 'tsc');
const BASELINE = join(HERE, 'baseline.json');
const UNCHECKED = join(HERE, 'unchecked-tests.txt');
// What noImplicitAny says where a type isn't written down. The option is on
// because without it tsc lets any property be read from a plain object in a
// JavaScript file, a removed one too; the scripts carry few types yet, so these are left out.
const NO_TYPE_WRITTEN = new Set(['TS7005', 'TS7006', 'TS7008', 'TS7011', 'TS7018', 'TS7019', 'TS7023', 'TS7024', 'TS7031', 'TS7034', 'TS7053']);
const COMPLAINT = /^(.+?)\(\d+,\d+\): error (TS\d+): /;
// The two projects, from the repo root, and the files the page project counts.
const ROOT_PROJECT = 'tsconfig.json';
const PAGE_PROJECT = 'gates/typecheck/tsconfig.page.json';
const PAGE_FILES = new Set(['builder/scriptorium.mjs']);
/** A test in TypeScript: the only kind of file unchecked-tests.txt may name. */
const TS_TEST = /^gates\/tests\/[\w./-]+\.mts$/;

/** What tsc complained about, or why its output can't be trusted. */
function readResult({ error, signal, status, stdout, stderr }) {
  const found = [];
  const unread = [];
  for (const line of (stdout ?? '').split(/\r?\n/)) {
    const m = COMPLAINT.exec(line);
    if (m) found.push({ file: m[1], code: m[2], line });
    // An indented line explains the complaint above it.
    else if (line && !/^\s/.test(line)) unread.push(line);
  }
  // tsc exits 0 with no complaint, and 1 or 2 with some.
  const ended = status === 0 ? !found.length : (status === 1 || status === 2) && found.length > 0;
  if (!error && !signal && !unread.length && ended) return { found: found.filter(f => !NO_TYPE_WRITTEN.has(f.code)) };
  const why = error?.message ?? signal ?? `exit ${status}`;
  return { broken: [`tsc did not finish a check (${why}).`, ...unread, ...(stderr ? [stderr.trim()] : [])] };
}

/** The complaints as counts, file then code, in a fixed order. */
function countsOf(found) {
  const counts = {};
  const keys = found.map(f => [f.file, f.code]).sort((a, b) => (a.join(' ') < b.join(' ') ? -1 : 1));
  for (const [file, code] of keys) {
    counts[file] ??= {};
    counts[file][code] = (counts[file][code] ?? 0) + 1;
  }
  return counts;
}

/**
 * One run of the check. `compile` returns spawnSync's result, `baseline` is the
 * file's text or null, `unchecked` is unchecked-tests.txt's text, and `write`
 * takes the baseline's new text.
 */
export function check({ args, compile, baseline, unchecked, write }) {
  const fail = (...lines) => ({ ok: false, lines: [...lines, 'typecheck: fail'] });
  const lower = args[0] === '--lower';
  if (args.length > (lower ? 1 : 0)) return fail(`Unknown arguments: ${args.join(' ')}. The only one is --lower.`);

  let want = null;
  if (baseline !== null) {
    try {
      want = JSON.parse(baseline);
    } catch (e) {
      return fail(`gates/typecheck/baseline.json is not JSON: ${e.message}`);
    }
    // null below means there is no baseline yet, so one that says null can't stand.
    if (want === null || typeof want !== 'object' || Array.isArray(want)) return fail('gates/typecheck/baseline.json does not hold an object.');
  } else if (!lower) return fail('gates/typecheck/baseline.json is missing.');

  const listed = new Set<string>(unchecked.split(/\r?\n/).filter(l => l && !l.startsWith('#')));
  const misplaced = [...listed].filter(l => !TS_TEST.test(l));
  if (misplaced.length) return fail('gates/typecheck/unchecked-tests.txt may name only .mts files under gates/tests/:', ...misplaced, 'NEXT: take the line off the list, and fix what the check then says.');

  const root = readResult(compile(ROOT_PROJECT));
  if (root.broken) return fail(...root.broken);
  const page = readResult(compile(PAGE_PROJECT));
  if (page.broken) return fail(`${PAGE_PROJECT}:`, ...page.broken);
  const clean = [...listed].filter(l => !root.found.some(f => f.file === l));
  if (clean.length) return fail('gates/typecheck/unchecked-tests.txt names a file that is gone or has no complaint left:', ...clean, 'NEXT: take the line off the list, so the file stays clean.');
  // Only a listed test and one that has not moved are left out, so no other name escapes the count.
  const counted = f => !listed.has(f.file) && !/^gates\/tests\/.*\.[cm]?js$/.test(f.file);
  const found = [...root.found.filter(counted), ...page.found.filter(f => PAGE_FILES.has(f.file))];
  const got = countsOf(found);

  const above = [];
  const below = [];
  if (want) {
    for (const file of new Set([...Object.keys(got), ...Object.keys(want)])) {
      for (const code of new Set([...Object.keys(got[file] ?? {}), ...Object.keys(want[file] ?? {})])) {
        const now = got[file]?.[code] ?? 0;
        const then = want[file]?.[code] ?? 0;
        if (now === then) continue;
        const says = `${file}: ${code} ${now}, baseline ${then}`;
        if (now < then) below.push(says);
        else above.push(says, ...found.filter(f => f.file === file && f.code === code).map(f => `  ${f.line}`));
      }
    }
  }
  if (above.length) return fail('More complaints than the baseline. Fix the new one; the lines below may hold old ones too.', ...above);
  if (lower) {
    write(`${JSON.stringify(got, null, 2)}\n`);
    return { ok: true, lines: ['Wrote gates/typecheck/baseline.json.', 'typecheck: pass'] };
  }
  if (below.length) return fail('Fewer complaints than the baseline. Run node gates/typecheck/check.mts --lower and commit the result.', ...below);
  return { ok: true, lines: [`${found.length} known complaints, none new.`, 'typecheck: pass'] };
}

/** One tsc run over `project`, a tsconfig file's path from the repo root. */
function compile(project) {
  if (!existsSync(TSC)) return { status: null, error: new Error('it is not installed; run npm ci --prefix gates --ignore-scripts --no-bin-links --no-audit --no-fund') };
  return spawnSync(process.execPath, [TSC, '-p', project, '--pretty', 'false'], { cwd: dirname(dirname(HERE)), encoding: 'utf8', maxBuffer: 1 << 26, windowsHide: true });
}

function main() {
  const { ok, lines } = check({
    args: process.argv.slice(2),
    compile,
    baseline: existsSync(BASELINE) ? readFileSync(BASELINE, 'utf8') : null,
    unchecked: readFileSync(UNCHECKED, 'utf8'),
    write: text => writeFileSync(BASELINE, text),
  });
  console.log(lines.join('\n'));
  return ok ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
