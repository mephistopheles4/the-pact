// The Markdown lint (PACT-316): holds the repo's tracked Markdown to the
// allowlist in .markdownlint-cli2.jsonc, and never fixes a file.
//
//   npm ci --prefix gates/checks --ignore-scripts --no-bin-links --no-audit --no-fund
//   node gates/checks/mdlint/check.mjs        exits 0 when clean, 1 on anything else
//
// It takes no argument. In order, it:
//   1. lints the canary files in gates/checks/mdlint/canary/ and refuses unless each reports
//      exactly what CANARY expects: the bad case it is seen to catch, on every
//      run, and the proof that the defaults stay off;
//   2. refuses unless the config file is RULES and TOP_KEYS key for key, and
//      so enables exactly the rules in ALLOWLIST;
//   3. lints the repo's Markdown with the config's own globs.
// Every run goes through markdownlint-cli2's main with fix forced off and no
// config module imported, and the canary's bytes are compared before and
// after, so no run writes a file.
//
// CI's gate job fetches the package after the suite, so it is never on disk
// while the dry run and the suite run, where a bad package could fake their
// results; the type checker is fetched late for the same reason.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = dirname(dirname(dirname(HERE)));
const CONFIG = '.markdownlint-cli2.jsonc';
const CANARY_DIR = 'gates/checks/mdlint/canary';

/** The rules the config enables, exactly. */
export const ALLOWLIST = Object.freeze(['MD001', 'MD012', 'MD022', 'MD024', 'MD032', 'MD033', 'MD040', 'MD047', 'MD051', 'MD056']);
/**
 * The config, key for key, options included. markdownlint also takes a rule's
 * long name ("heading-increment") or a tag ("headings") as a key, and a rule's
 * options can loosen it, so the check compares the whole object, not only the
 * MDnnn keys.
 */
export const RULES = Object.freeze({
  default: false,
  MD001: true, MD012: true, MD022: true, MD024: { siblings_only: true }, MD032: true,
  MD033: { allowed_elements: ['p', 'img', 'b', 'details', 'summary', 'div'] }, MD040: true, MD047: true, MD051: true, MD056: true,
  MD013: false, MD018: false, MD034: false, MD036: false, MD038: false, MD041: false, MD049: false, MD060: false,
});
/** The config file's top-level keys, exactly. */
export const TOP_KEYS = Object.freeze(['config', 'fix', 'gitignore', 'globs']);
/** The files the repo run lints; a narrower glob would let it pass on nothing. */
export const GLOBS = Object.freeze(['**/*.md', '!CHANGELOG.md']);
/** What each canary file reports, as sorted "line rule" pairs. */
export const CANARY = Object.freeze({
  'bad.markdown': ['5 MD056', '7 MD051'],
  'off.markdown': [],
  'fixable.markdown': ['3 MD012', '5 MD032'],
});

const NEXT = {
  missing: 'NEXT: fetch the linter first: npm ci --prefix gates/checks --ignore-scripts --no-bin-links --no-audit --no-fund',
  argument: 'NEXT: run node gates/checks/mdlint/check.mjs with no argument; it never fixes, so fix each finding by hand.',
  canary: 'NEXT: a rule no longer reports what gates/checks/mdlint/canary expects (a package bump changes rules). Read the canary lines above and the package changelog; change CANARY only for a change you mean.',
  config: `NEXT: make ${CONFIG} match RULES, TOP_KEYS and ALLOWLIST in gates/checks/mdlint/check.mjs, changing both together; turn a rule on only after measuring it on this tree, with its count and reason beside it.`,
  findings: `NEXT: fix each finding above by hand; each rule's reason is beside it in ${CONFIG}. Widen or narrow the list only on a measurement.`,
  failed: 'NEXT: the linter itself failed (exit 2); read its message above and run it again.',
};

/** Each finding line markdownlint-cli2's default formatter wrote, as { file, line, rule }. */
export function findingsIn(/** @type {string[]} */ lines) {
  return lines.flatMap(l => {
    const m = /^(.+?):(\d+)(?::\d+)? (?:error |warning )?(MD\d{3})\//.exec(l);
    return m ? [{ file: m[1], line: Number(m[2]), rule: m[3] }] : [];
  });
}

/** The rules a config object turns on, sorted. */
export function enabledRules(/** @type {Record<string, unknown>} */ config) {
  return Object.keys(config).filter(k => /^MD\d{3}$/.test(k) && config[k] !== false).sort();
}

/** Where a parsed config file differs from TOP_KEYS, RULES and ALLOWLIST: one line each. */
export function configProblems(/** @type {Record<string, any>} */ file) {
  const out = [];
  const top = Object.keys(file).sort();
  if (JSON.stringify(top) !== JSON.stringify(TOP_KEYS)) out.push(`top-level keys are [${top.join(', ')}], not [${TOP_KEYS.join(', ')}]`);
  if (file.fix !== false) out.push('"fix" is not false');
  if (file.gitignore !== true) out.push('"gitignore" is not true');
  if (JSON.stringify(file.globs) !== JSON.stringify(GLOBS)) out.push(`"globs" is ${JSON.stringify(file.globs)}, not ${JSON.stringify(GLOBS)}`);
  const config = file.config ?? {};
  for (const k of new Set([...Object.keys(config), ...Object.keys(RULES)])) {
    if (JSON.stringify(config[k]) !== JSON.stringify(/** @type {Record<string, unknown>} */ (RULES)[k])) out.push(`"${k}" is ${JSON.stringify(config[k])}, not ${JSON.stringify(/** @type {Record<string, unknown>} */ (RULES)[k])}`);
  }
  const enabled = enabledRules(config);
  if (JSON.stringify(enabled) !== JSON.stringify(ALLOWLIST)) out.push(`it enables [${enabled.join(', ')}], not [${ALLOWLIST.join(', ')}]`);
  return out;
}

/** Where the canary's findings differ from CANARY: one line per file that differs. */
export function canaryProblems(/** @type {{ file: string, line: number, rule: string }[]} */ found) {
  return Object.entries(CANARY).flatMap(([name, want]) => {
    const got = found.filter(f => f.file === `${CANARY_DIR}/${name}`).map(f => `${f.line} ${f.rule}`).sort();
    return JSON.stringify(got) === JSON.stringify([...want].sort()) ? [] : [`canary ${name}: expected [${want.join(', ')}], got [${got.join(', ')}]`];
  });
}

// By bare name, which Node resolves from gates/checks/node_modules first; markdownlint-cli2.d.ts beside this file types both.
async function load() {
  try {
    const cli = await import('markdownlint-cli2');
    // The JSONC parser markdownlint-cli2 itself reads the config with.
    const jsonc = await import('markdownlint-cli2/parsers/jsonc');
    return { main: cli.main, parse: jsonc.default };
  } catch {
    return null;
  }
}

/** One markdownlint-cli2 run from the repo root: its exit code and the lines it wrote. */
async function run(main, argv, noGlobs) {
  const lines = [];
  const log = (/** @type {string} */ s) => lines.push(...String(s).split('\n'));
  const code = await main({ directory: REPO, argv, noGlobs, noImport: true, optionsOverride: { fix: false }, logMessage: () => {}, logError: log });
  return { code, lines };
}

const fail = (/** @type {string[]} */ out, /** @type {keyof typeof NEXT} */ why) => ({ ok: false, out: [...out, NEXT[why]] });

/** The whole check; returns what to print and whether it passed. */
export async function check(/** @type {string[]} */ args) {
  if (args.length) return fail([`REFUSED mdlint/argument: this check takes no argument (got ${args.join(' ')})`], 'argument');
  const pkg = await load();
  if (!pkg) return fail(['REFUSED mdlint/missing: markdownlint-cli2 is not in gates/checks/node_modules'], 'missing');

  const canaryFiles = Object.keys(CANARY).map(n => join(REPO, ...CANARY_DIR.split('/'), n));
  const before = canaryFiles.map(f => readFileSync(f));
  const canary = await run(pkg.main, Object.keys(CANARY).map(n => `${CANARY_DIR}/${n}`), true);
  const problems = canaryProblems(findingsIn(canary.lines));
  canaryFiles.forEach((f, i) => { if (!readFileSync(f).equals(before[i])) problems.push(`canary ${f.slice(REPO.length + 1)}: changed by the run`); });
  if (canary.code === 2) return fail([...canary.lines, 'REFUSED mdlint/failed: the canary run failed'], 'failed');
  if (problems.length) return fail([...problems, 'REFUSED mdlint/canary: the canary did not report what it should'], 'canary');

  const drift = configProblems(pkg.parse(readFileSync(join(REPO, CONFIG), 'utf8')));
  if (drift.length) return fail([...drift.map(d => `${CONFIG}: ${d}`), `REFUSED mdlint/config: ${CONFIG} is not the config check.mjs pins`], 'config');

  const repo = await run(pkg.main, [], false);
  if (repo.code === 0) return { ok: true, out: ['mdlint: pass'] };
  if (repo.code === 2) return fail([...repo.lines, 'REFUSED mdlint/failed: the lint failed'], 'failed');
  return fail([...repo.lines.filter(Boolean), `REFUSED mdlint/findings: ${findingsIn(repo.lines).length} finding(s)`], 'findings');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { ok, out } = await check(process.argv.slice(2));
  process.stdout.write(out.join('\n') + '\n');
  process.exitCode = ok ? 0 : 1;
}
