// The gate tests' hygiene lint (PACT-319): runs ESLint with gates/eslint/eslint.config.mjs over gates/tests, and never
// fixes a file.
//
//   npm ci --prefix gates --ignore-scripts --no-bin-links --no-audit --no-fund
//   node gates/eslint/check.mjs        exits 0 when clean, 1 on anything else
//
// It takes no argument. It first lints the canary in gates/eslint/canary/ and refuses unless each file reports exactly
// what CANARY expects: each rule's planted case caught, a disable comment reported and not obeyed, and the clean
// cases, the shared wait and the pins file left alone. Each canary file is linted a second time as a TypeScript test:
// under gates/tests/ and its .mts name, with a type on its first line and the shipped script it reads named .mts. It must
// report the same. Then it lints gates/tests/, and refuses on any finding and when no .mts test was among the files.
//
// CI's gate job fetches the package after the suite, so it is never on disk while the dry run and the suite run,
// where a bad package could fake their results; the type checker and the Markdown linter are fetched late too.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = dirname(dirname(HERE));

/** What each canary file reports, as sorted "line rule" pairs; the rule is the message's test-hygiene/<rule>. */
export const CANARY = Object.freeze({
  'bad.mjs': ['2 timer', '3 timer', '4 timer', '5 stopwatch', '6 stopwatch', '7 stopwatch', '8 limit', '9 timeout', '10 timeout', '11 copy', '12 source', '13 inline-config', '14 timer'],
  'clean.mjs': [],
  'wait.mjs': [],
  'source-pins.test.mjs': [],
});

const NEXT = {
  missing: 'NEXT: fetch the linter first: npm ci --prefix gates --ignore-scripts --no-bin-links --no-audit --no-fund',
  scope: 'NEXT: make the lint in gates/eslint/check.mjs take gates/tests/**/*.mts again.',
  argument: 'NEXT: run node gates/eslint/check.mjs with no argument; it never fixes, so fix each finding by hand.',
  canary: 'NEXT: a rule no longer reports what gates/eslint/canary expects (a package bump or a config edit changes rules). Read the canary lines above; change CANARY only for a change you mean.',
  findings: 'NEXT: fix each finding above as its own NEXT says; no comment lifts a rule.',
};

/** Each message of ESLint's results as { file, line, rule, text }, the file relative to the repo with / separators. */
export function findingsIn(/** @type {{ filePath: string, messages: { line: number, ruleId: string | null, message: string }[] }[]} */ results) {
  return results.flatMap(r => r.messages.map(m => ({
    file: r.filePath.slice(REPO.length + 1).split(/[\\/]/).join('/'),
    line: m.line,
    // ESLint puts its own words before the message of no-restricted-globals, -imports and -properties.
    // A message with no rule is ESLint's own, such as a disable comment it ignores.
    rule: /test-hygiene\/(\w+):/.exec(m.message)?.[1] ?? m.ruleId ?? 'inline-config',
    text: m.message,
  })));
}

/** Where the canary's findings differ from CANARY, for the files in `folder` with the ending `as`: one line per file that differs. */
export function canaryProblems(/** @type {{ file: string, line: number, rule: string }[]} */ found, folder = 'gates/eslint/canary', as = '.mjs') {
  return Object.entries(CANARY).flatMap(([mjs, want]) => {
    const name = mjs.replace(/\.mjs$/, as);
    const got = found.filter(f => f.file === `${folder}/${name}`).map(f => `${f.line} ${f.rule}`).sort();
    return JSON.stringify(got) === JSON.stringify([...want].sort()) ? [] : [`canary ${folder}/${name}: expected [${want.join(', ')}], got [${got.join(', ')}]`];
  });
}

const fail = (/** @type {string[]} */ out, /** @type {keyof typeof NEXT} */ why) => ({ ok: false, out: [...out, NEXT[why]] });

/** The whole check; returns what to print and whether it passed. */
export async function check(/** @type {string[]} */ args) {
  if (args.length) return fail([`REFUSED eslint/argument: this check takes no argument (got ${args.join(' ')})`], 'argument');
  let ESLint;
  try {
    ({ ESLint } = await import('eslint'));
  } catch {
    return fail(['REFUSED eslint/missing: eslint is not in gates/node_modules'], 'missing');
  }
  const lint = new ESLint({ cwd: REPO, overrideConfigFile: join(HERE, 'eslint.config.mjs'), fix: false, warnIgnored: true });
  const canary = findingsIn(await lint.lintFiles(Object.keys(CANARY).map(n => `gates/eslint/canary/${n}`)));
  // The type goes before the file's first comment, so a line keeps its number only if the types are blanked out in place.
  const asTest = (/** @type {string} */ n) => {
    const text = readFileSync(join(HERE, 'canary', n), 'utf8').replaceAll('cleaner.mjs', 'cleaner.mts');
    return lint.lintText(`type Canary = string; ${text}`, { filePath: join(REPO, 'gates', 'tests', n.replace(/\.mjs$/, '.mts')) });
  };
  const typed = findingsIn((await Promise.all(Object.keys(CANARY).map(asTest))).flat());
  const problems = [...canaryProblems(canary), ...canaryProblems(typed, 'gates/tests', '.mts')];
  if (problems.length) return fail([...problems, 'REFUSED eslint/canary: the canary did not report what it should'], 'canary');
  const linted = await lint.lintFiles(['gates/tests/**/*.{mjs,mts}']);
  if (!linted.some(r => r.filePath.endsWith('.mts'))) return fail(['REFUSED eslint/scope: no .mts test was linted'], 'scope');
  const found = findingsIn(linted);
  if (!found.length) return { ok: true, out: ['eslint: pass'] };
  return fail([...found.map(f => `${f.file}:${f.line} ${f.text}`), `REFUSED eslint/findings: ${found.length} finding(s)`], 'findings');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { ok, out } = await check(process.argv.slice(2));
  process.stdout.write(out.join('\n') + '\n');
  process.exitCode = ok ? 0 : 1;
}
