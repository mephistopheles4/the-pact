// The gate tests' hygiene lint (PACT-319): runs Oxlint with gates/testlint/oxlint.config.mts over gates/tests, and never
// fixes a file.
//
//   npm ci --prefix gates --ignore-scripts --no-bin-links --no-audit --no-fund
//   node gates/testlint/check.mts        exits 0 when clean, 1 on anything else
//
// It takes no argument. One Oxlint run reads the canary in gates/testlint/canary/ and every script in gates/tests/. The
// check refuses unless each canary file reports exactly what CANARY expects: each rule's planted case caught, through a
// cast too, and the clean cases, the shared wait, the pins file and the listed file left alone. Then it
// refuses on any finding in gates/tests/.
//
// Oxlint obeys its own disable comments and a suppressions file, and has no setting against either. So this check
// refuses the comments itself, by their words anywhere in a file, a string included, and refuses to run beside the file.
//
// CI's gate job fetches the package after the suite, so it is never on disk while the dry run and the suite run,
// where a bad package could fake their results; the type checker and the Markdown linter are fetched late too.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = dirname(dirname(HERE));
const OXLINT = join(REPO, 'gates', 'node_modules', 'oxlint', 'bin', 'oxlint');
const CANARY_DIR = 'gates/testlint/canary/gates/tests';
/** Oxlint reads this file from the folder it runs in, and drops the findings the file lists. */
const SUPPRESSIONS = 'oxlint-suppressions.json';

/** What each canary file reports, as "line rule" pairs; the rule is the message's test-hygiene/<rule>. */
export const CANARY = Object.freeze({
  'bad.test.mts': ['2 timer', '3 timer', '4 timer', '5 stopwatch', '6 stopwatch', '7 stopwatch', '8 limit', '9 timeout', '10 timeout', '11 copy', '12 source', '13 comment', '13 timer', '14 comment', '16 comment', '17 comment', '18 comment', '19 comment', '20 timer', '21 timer', '22 source', '23 comment', '25 program', '26 program', '27 program', '28 program'],
  'cast.mts': ['3 timer', '4 timer', '5 timer', '6 timer', '7 stopwatch', '8 stopwatch', '9 limit', '10 limit', '11 timeout', '12 timeout', '13 copy', '14 source', '15 source', '16 timer', '17 timer', '18 timer', '19 timer', '20 timer', '21 stopwatch', '22 timer', '23 timer', '24 timer', '25 timer', '26 timer', '27 timer', '28 stopwatch', '29 timeout', '30 timer', '31 timer'],
  'clean.mts': [],
  'wait.mts': [],
  'source-pins.test.mts': [],
  'hang-limits.test.mts': [],
});

const NEXT = {
  missing: 'NEXT: fetch the linter first: npm ci --prefix gates --ignore-scripts --no-bin-links --no-audit --no-fund',
  argument: 'NEXT: run node gates/testlint/check.mts with no argument; it never fixes, so fix each finding by hand.',
  suppressions: `NEXT: delete ${SUPPRESSIONS}, and fix each finding it held.`,
  scope: 'NEXT: make this check list gates/tests/ again, or move the nested file: a second gates/tests/ in a path would take an exemption.',
  failed: "NEXT: read what Oxlint said above. If a platform package is missing, fetch again without leaving out npm's optional packages; if a count or the exit is off, check the config and the pinned version.",
  canary: `NEXT: a rule no longer reports what ${CANARY_DIR} expects (a package bump, a config edit or a line gone from program-files.txt changes rules). Read the canary lines above; change CANARY only for a change you mean.`,
  findings: 'NEXT: fix each finding above as its own NEXT says; no comment lifts a rule.',
};

type Finding = { file: string; line: number; rule: string; text: string };
type Run = { status: number | null; stdout: string; stderr: string; error?: Error };

/** Each comment that sets a linter, Oxlint's or ESLint's. */
const COMMENT = /\b(?:oxlint|eslint)-(?:disable|enable)|\/\*\s*(?:eslint|eslint-env|globals?|exported)\s/g;
export function commentsIn(file: string, text: string): Finding[] {
  // The line a comment opens on; one that names its setting on a later line counts too.
  const lines = new Set([...text.matchAll(COMMENT)].map(m => text.slice(0, m.index).split('\n').length));
  return [...lines].map(line => ({ file, line, rule: 'comment', text: 'test-hygiene/comment: words that set the linter. NEXT: delete the comment and fix what it hid; if the words are in a string, split the string.' }));
}

/** What Oxlint found in `files`, or why its output can't be trusted. */
export function readRun({ status, stdout, stderr, error }: Run, files: string[]): { found: Finding[] } | { broken: string[] } {
  const broken = (why: string) => ({ broken: [why, ...[stdout, stderr].map(s => (s ?? '').trim().slice(0, 2000)).filter(Boolean)] });
  if (error) return broken(error.message);
  let out: { diagnostics: { message: string; code?: string; filename: string; labels: { span: { line: number } }[] }[]; number_of_files: number };
  try {
    out = JSON.parse(stdout);
  } catch {
    return broken(`Oxlint ended with exit ${status} and no JSON`);
  }
  if (out.number_of_files !== files.length) return broken(`Oxlint read ${out.number_of_files} of the ${files.length} files it was given`);
  if (status !== (out.diagnostics.length ? 1 : 0)) return broken(`Oxlint ended with exit ${status} and ${out.diagnostics.length} finding(s)`);
  return {
    // A message with no rule of ours is Oxlint's own, such as a file it can't parse.
    found: out.diagnostics.map(d => ({ file: d.filename.replaceAll('\\', '/'), line: d.labels[0]?.span.line ?? 0, rule: /test-hygiene\/(\w+):/.exec(d.message)?.[1] ?? d.code ?? 'parse', text: d.message })),
  };
}

/** Where the canary's findings differ from CANARY: one line per file that differs. */
export function canaryProblems(found: Finding[]) {
  return Object.entries(CANARY).flatMap(([name, want]) => {
    const got = found.filter(f => f.file === `${CANARY_DIR}/${name}`).map(f => `${f.line} ${f.rule}`).sort();
    return JSON.stringify(got) === JSON.stringify([...want].sort()) ? [] : [`canary ${name}: expected [${want.join(', ')}], got [${got.join(', ')}]`];
  });
}

const fail = (out: string[], why: keyof typeof NEXT) => ({ ok: false, out: [...out, NEXT[why]] });

/** One Oxlint run over `files`. Each file is named, so no ignore file or folder default leaves one out. */
const lint = (files: string[]): Run => spawnSync(process.execPath, [OXLINT, '-c', join(HERE, 'oxlint.config.mts'), '--disable-nested-config', '--no-ignore', '--format=json', ...files], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26, windowsHide: true });

/** Every script under gates/tests/, one whose name starts with a dot too, which a glob would skip. */
export function list(root = REPO) {
  const dir = join(root, 'gates', 'tests');
  const entries = existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }) : [];
  return entries.filter(e => !e.isDirectory() && /\.m[jt]s$/.test(e.name)).map(e => relative(root, join(e.parentPath, e.name)).replaceAll('\\', '/')).sort();
}

/** The whole check; returns what to print and whether it passed. A test hands in its own `run`, `exists` and `tests`. */
export function check(args: string[], { run = lint, exists = existsSync as (path: string) => boolean, tests = list() } = {}) {
  if (args.length) return fail([`REFUSED testlint/argument: this check takes no argument (got ${args.join(' ')})`], 'argument');
  if (exists(join(REPO, SUPPRESSIONS))) return fail([`REFUSED testlint/suppressions: ${SUPPRESSIONS} hides findings from this check`], 'suppressions');
  if (!exists(OXLINT)) return fail(['REFUSED testlint/missing: oxlint is not in gates/node_modules'], 'missing');
  if (!tests.some(f => f.endsWith('.mts'))) return fail(['REFUSED testlint/scope: no .mts test to lint'], 'scope');
  const nested = tests.filter(f => f.lastIndexOf('gates/tests/') > 0);
  if (nested.length) return fail([...nested, 'REFUSED testlint/scope: a second gates/tests/ in a path'], 'scope');
  const files = [...Object.keys(CANARY).map(n => `${CANARY_DIR}/${n}`), ...tests];
  const result = readRun(run(files), files);
  if ('broken' in result) return fail([...result.broken, 'REFUSED testlint/failed: Oxlint did not finish the lint'], 'failed');
  const all = [...result.found, ...files.flatMap(f => commentsIn(f, readFileSync(join(REPO, f), 'utf8')))];
  const problems = canaryProblems(all);
  if (problems.length) return fail([...problems, 'REFUSED testlint/canary: the canary did not report what it should'], 'canary');
  const found = all.filter(f => !f.file.startsWith(`${CANARY_DIR}/`));
  if (!found.length) return { ok: true, out: [`${tests.length} files.`, 'testlint: pass'] };
  return fail([...found.map(f => `${f.file}:${f.line} ${f.text}`), `REFUSED testlint/findings: ${found.length} finding(s)`], 'findings');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { ok, out } = check(process.argv.slice(2));
  process.stdout.write(out.join('\n') + '\n');
  process.exitCode = ok ? 0 : 1;
}
