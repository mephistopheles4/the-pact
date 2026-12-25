// Proof that a move to TypeScript changed no code (PACT-210): each script a
// branch renamed from .mjs to .mts, or changed in place, against its version at
// the merge base, with types, comments and layout out and a relative load of a
// .mts read as .mjs. The last pull request of the move deletes this file.
//
//   npm ci --prefix pact/deps --ignore-scripts --no-bin-links
//   node gates/typecheck/same-code.mts [<base>]     base: origin/main
//
// It reads commits, never the working tree. It exits 0 when every pair is the
// same code and nothing old went without a pair. It exits 1 on an error, when a
// pair differs, with its lines, and when a script was deleted, or became a link,
// with nothing to compare it with. An added script has no old version: it is named.
//
// When the branch cuts gates/install-core.mts into modules (PACT-451), it also
// compares the old file with all of them together, and prints `moved: pass` or
// `moved: fail`, which the exit code leaves out: a cut file always differs.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { depsRequire } from '../../pact/deps-load.mts';

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const SCRIPT = /^(?!site\/)[^]*\.[cm]?[jt]sx?$/;
// A relative load of a .mts as esbuild prints it, or a whole string or template, which is stepped over: a load inside
// one is data, so its ending counts. A quote in a regular expression can put the reading out of step, up to the line's
// end for ' and ", and up to the next template for a backtick.
const LOAD = /(\bfrom |\bimport |\bimport\(|\bcreateRequire\(import\.meta\.url\)\()"(\.{1,2}\/[^"\n]+)\.mts"|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\[^])*`/g;

type Script = { path: string; text: string };

const esbuild = () => depsRequire('esbuild-wasm');

/** Ends esbuild's service, which would keep the process alive. */
export const stop = async (): Promise<void> => esbuild().stop();

/** A script's code alone, laid out afresh, one statement or part of one per line. */
async function codeOf({ path, text }: Script): Promise<string> {
  const options = { target: 'esnext', legalComments: 'none', charset: 'utf8', logLevel: 'silent' };
  // verbatimModuleSyntax keeps an import nothing uses, which esbuild would drop from TypeScript alone.
  const tsconfigRaw = { compilerOptions: { verbatimModuleSyntax: true } };
  const bare = await esbuild().transform(text, { ...options, tsconfigRaw, loader: /ts$/.test(path) ? 'ts' : 'js', minifyWhitespace: true });
  const { code } = await esbuild().transform(bare.code, { ...options, loader: 'js' });
  return code.replace(LOAD, (all: string, load?: string, path?: string) => (load ? `${load}"${path}.mjs"` : all));
}

/** The lines that differ between two versions of a script, `-` old and `+` new; empty when the code is the same. */
export async function differences(before: Script, after: Script): Promise<string[]> {
  const [was, is] = await Promise.all([codeOf(before), codeOf(after)]);
  if (was === is) return [];
  const parts: { added?: boolean; removed?: boolean; value: string }[] = depsRequire('diff').diffLines(was, is);
  return parts.filter(p => p.added || p.removed).flatMap(p => p.value.trimEnd().split('\n').map(l => `${p.added ? '+' : '-'} ${l}`));
}

/**
 * What `git diff --no-renames --name-status -z` says of the scripts: the pairs to compare, those only added, and those
 * that were there before and have nothing to be compared with, each with git's status letter.
 */
export function pairsOf(nameStatus: string): { pairs: [string, string][]; added: string[]; unpaired: string[] } {
  // As status, path, status, path: with --no-renames, a rename is a D and an A.
  const fields = nameStatus.split('\0');
  const scripts = fields.flatMap((status, i) => (i % 2 === 0 && SCRIPT.test(fields[i + 1] ?? '') ? [{ status, path: fields[i + 1] }] : []));
  const added = new Set(scripts.filter(s => s.status === 'A').map(s => s.path));
  const pairs: [string, string][] = [];
  const unpaired: string[] = [];
  for (const { status, path } of scripts) {
    const to = path.replace(/\.[cm]?js$/, '.mts');
    if (status === 'M') pairs.push([path, path]);
    else if (status === 'D' && added.delete(to)) pairs.push([path, to]);
    else if (status !== 'A') unpaired.push(`${status} ${path}`);
  }
  return { pairs, added: [...added], unpaired };
}

// ------------------------------------------------------------ the installer's split (PACT-451)

const SPLIT = 'gates/install-core.mts';
// The scripts that read the split file as `core`, and now read each new module under a name that ends in Part.
const READERS = ['gates/install-run.mts', 'gates/install-io.mts', 'gates/install-identity.mts'];
const isPart = (path: string) => /^gates\/install-[a-z-]+\.mts$/.test(path) && !READERS.includes(path);

/** A script's code as its top-level pieces, each from one declaration's first line to the next's, and its imports apart. */
async function pieces(script: Script): Promise<{ imports: string[]; code: string[] }> {
  const all = (await codeOf(script)).split(/^(?=(?:export |import |const |let |var |class |function |async function ))/m).filter(p => p.trim());
  return { imports: all.filter(p => p.startsWith('import ')).map(p => p.trimEnd()), code: all.filter(p => !p.startsWith('import ')).map(p => p.trimEnd()) };
}
const bare = (piece: string) => piece.replace(/^export /, '');
const nameOf = (piece: string) => /^(?:async )?(?:const|let|var|class|function)\*? ([\w$]+)/.exec(bare(piece))?.[1] ?? piece.slice(0, 40);

/** What each import line takes, as `name from path`; a renamed or a whole-module import keeps its line, which matches no other. */
const taken = (imports: string[]) => imports.flatMap(line => {
  const m = /^import \{ ([^}]*) \} from "([^"]+)";$/.exec(line);
  return m && !/ as /.test(m[1]) ? m[1].split(', ').map(name => ({ name, from: m[2] })) : [{ name: line, from: '' }];
});

/**
 * How a file cut into modules differs from its old self: empty in `lines` when every top-level declaration stands exactly
 * once across `after` with the same code, and each name a module imports is one the old file imported from the same
 * place, or one of its declarations, taken from the module that holds it. `exported` lists the ones that only gained `export`.
 */
export async function movedDifferences(before: Script, after: Script[]): Promise<{ lines: string[]; exported: string[]; count: number }> {
  const was = await pieces(before);
  // esbuild renames a local that shares a name with the file's top level, so each module is read with every top-level name
  // the old file had: the ones it lacks are declared at its end, and those lines dropped again.
  const names = [...was.code.map(nameOf), ...taken(was.imports).map(t => t.name)];
  const now = await Promise.all(after.map(async ({ path, text }) => {
    const { imports, code } = await pieces({ path, text });
    const has = new Set([...code.map(nameOf), ...taken(imports).map(t => t.name), ...imports.flatMap(l => [...l.matchAll(/ as ([\w$]+)/g)].map(m => m[1]))]);
    const extra = names.filter(n => !has.has(n)).map(n => `var ${n};`);
    const whole = await pieces({ path, text: `${text}\n${extra.join('\n')}\n` });
    return { path, imports, code: whole.code.filter(c => !extra.includes(c)) };
  }));
  const lines: string[] = [];
  const exported: string[] = [];
  const left = now.flatMap(m => m.code.map(code => ({ code, path: m.path })));
  const home = new Map<string, string>();
  for (const code of was.code) {
    const same = left.filter(p => bare(p.code) === bare(code));
    if (same.length !== 1) lines.push(`${same.length ? `${same.length} times` : 'not found'}: ${nameOf(code)}`);
    for (const p of same) left.splice(left.indexOf(p), 1);
    if (!same.length) continue;
    home.set(nameOf(code), same[0].path);
    if (code.startsWith('export ') && !same[0].code.startsWith('export ')) lines.push(`no longer exported: ${nameOf(code)}`);
    if (!code.startsWith('export ') && same[0].code.startsWith('export ')) exported.push(nameOf(code));
  }
  for (const p of left) lines.push(`new in ${p.path}: ${nameOf(p.code)}`);
  const old = taken(was.imports);
  for (const m of now) {
    for (const { name, from } of taken(m.imports)) {
      const at = home.get(name);
      const right = at !== undefined ? from === `./${at.split('/').at(-1)?.replace(/\.mts$/, '.mjs')}` : old.some(o => o.name === name && o.from === from);
      if (!right) lines.push(`imported in ${m.path}, but not as before: ${name}${from ? ` from ${from}` : ''}`);
    }
  }
  return { lines, exported, count: was.code.length };
}

/** A script with each new module read as `core`: its `…Part` import goes, and every use of that name says `core`. */
export function asCore({ path, text }: Script): Script {
  const names: string[] = [];
  const rest = text.replace(/^import \* as ([a-z]+Part) from '\.\/install-[a-z-]+\.mts';\n/gm, (_, name) => (names.push(name), ''));
  return { path, text: names.length ? rest.replace(new RegExp(`\\b(?:${names.join('|')})\\.`, 'g'), 'core.') : rest };
}

/** The installer's split, compared: its own lines, then `moved: pass` or `moved: fail`, or nothing when this branch splits nothing. */
async function moved(mergeBase: string, head: string, changed: string[], added: string[]): Promise<string[]> {
  const parts = added.filter(isPart);
  if (!changed.includes(SPLIT) || !parts.length) return [];
  const at = (commit: string, path: string): Script => ({ path, text: git('show', `${commit}:${path}`) });
  const { lines, exported, count } = await movedDifferences(at(mergeBase, SPLIT), [SPLIT, ...parts].map(p => at(head, p)));
  for (const path of READERS) lines.push(...(await differences(at(mergeBase, path), asCore(at(head, path)))).map(l => `${path}: ${l}`));
  return [`${SPLIT}: ${count} declarations, now in ${parts.length + 1} files; gained export: ${exported.join(', ') || 'none'}`, ...lines.map(l => `  ${l}`), `moved: ${lines.length ? 'fail' : 'pass'}`];
}

const git = (...args: string[]): string => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26, windowsHide: true });

async function main([base = 'origin/main', ...rest]: string[]): Promise<boolean> {
  if (rest.length || base.startsWith('-')) throw new Error('it takes one argument, the base to compare with');
  const mergeBase = git('merge-base', base, 'HEAD').trim();
  const head = git('rev-parse', 'HEAD').trim();
  const { pairs, added, unpaired } = pairsOf(git('diff', '--no-renames', '--name-status', '-z', mergeBase, head));
  console.log(`same-code: ${head} against ${mergeBase}`);
  let differ = 0;
  for (const [from, to] of pairs) {
    const lines = await differences({ path: from, text: git('show', `${mergeBase}:${from}`) }, { path: to, text: git('show', `${head}:${to}`) });
    if (lines.length) differ += 1;
    console.log([`${lines.length ? 'differs' : 'same'}: ${from}${to === from ? '' : ` -> ${to}`}`, ...lines.map(l => `  ${l}`)].join('\n'));
  }
  for (const p of added) console.log(`added, not compared: ${p}`);
  for (const p of unpaired) console.log(`not compared (git status and path): ${p}`);
  for (const l of await moved(mergeBase, head, pairs.map(([, to]) => to), added)) console.log(l);
  const ok = !differ && !unpaired.length;
  if (!ok) console.log('NEXT: undo each difference, and give a renamed script its old name with the ending .mts; or list it with its reason in the pull request.');
  console.log(`RESULT: ${pairs.length - differ} the same, ${differ} differ, ${unpaired.length} not compared`);
  return ok;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = (await main(process.argv.slice(2))) ? 0 : 1;
  } catch (e) {
    console.log(`REFUSED: ${(e as Error).message}\nNEXT: run node gates/typecheck/same-code.mts [<base>] from a clone whose pact/deps is installed and whose base is fetched.`);
    process.exitCode = 1;
  } finally {
    // What the run said stands, whether or not esbuild was there to end.
    await stop().catch(() => {});
  }
}
