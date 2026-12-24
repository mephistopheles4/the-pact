// Proof that a move to TypeScript changed no code (PACT-210): each script a
// branch renamed from .mjs to .mts, or changed in place, against its version at
// the merge base, with types, comments and layout out and a relative load of a
// .mts read as .mjs. The last pull request of the move deletes this file.
//
//   npm ci --prefix pact/deps --ignore-scripts --no-bin-links
//   node gates/typecheck/same-code.mts [<base>]     base: origin/main
//
// It reads commits, never the working tree. It exits 0 when every pair is the
// same code, and 1 with the lines that differ when one is not, or on an error.
// A script that was only added or only deleted has no pair, and is named.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { depsRequire } from '../../pact/deps-load.mjs';

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const SCRIPT = /^(?!site\/).*\.m[jt]s$/;
// A load as esbuild prints it with the whitespace out. Program text a test holds in a string has a space there, so it isn't one.
const LOAD = /(\bfrom|\bimport\(?|\bcreateRequire\(import\.meta\.url\)\()"(\.{1,2}\/[^"]+)\.mts"/g;

type Script = { path: string; text: string };

const esbuild = () => depsRequire('esbuild-wasm');

/** Ends esbuild's service, which would keep the process alive. */
export const stop = (): Promise<void> => esbuild().stop();

/** A script's code alone, laid out afresh, one statement or part of one per line. */
async function codeOf({ path, text }: Script): Promise<string> {
  const options = { target: 'esnext', legalComments: 'none', charset: 'utf8', logLevel: 'silent' };
  // verbatimModuleSyntax keeps an import nothing uses, which esbuild would drop from TypeScript alone.
  const tsconfigRaw = { compilerOptions: { verbatimModuleSyntax: true } };
  const bare = await esbuild().transform(text, { ...options, tsconfigRaw, loader: path.endsWith('.mts') ? 'ts' : 'js', minifyWhitespace: true });
  return (await esbuild().transform(bare.code.replace(LOAD, '$1"$2.mjs"'), { ...options, loader: 'js' })).code;
}

/** The lines that differ between two versions of a script, `-` old and `+` new; empty when the code is the same. */
export async function differences(before: Script, after: Script): Promise<string[]> {
  const [was, is] = await Promise.all([codeOf(before), codeOf(after)]);
  if (was === is) return [];
  const parts: { added?: boolean; removed?: boolean; value: string }[] = depsRequire('diff').diffLines(was, is);
  return parts.filter(p => p.added || p.removed).flatMap(p => p.value.trimEnd().split('\n').map(l => `${p.added ? '+' : '-'} ${l}`));
}

const git = (...args: string[]): string => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26, windowsHide: true });

async function main([base = 'origin/main', ...rest]: string[]): Promise<boolean> {
  if (rest.length || base.startsWith('-')) throw new Error('it takes one argument, the base to compare with');
  const mergeBase = git('merge-base', base, 'HEAD').trim();
  const head = git('rev-parse', 'HEAD').trim();
  // As status, path, status, path: with --no-renames, a rename is a D and an A.
  const fields = git('diff', '--no-renames', '--name-status', '-z', mergeBase, head).split('\0');
  const paths = { A: new Set<string>(), D: new Set<string>(), M: new Set<string>() };
  for (let i = 0; i + 1 < fields.length; i += 2) if (SCRIPT.test(fields[i + 1])) paths[fields[i] as keyof typeof paths]?.add(fields[i + 1]);

  const pairs = [...paths.M].map(p => [p, p]);
  for (const from of paths.D) {
    const to = from.replace(/\.mjs$/, '.mts');
    if (paths.A.delete(to)) pairs.push([from, to]), paths.D.delete(from);
  }
  console.log(`same-code: ${head} against ${mergeBase}`);
  let differ = 0;
  for (const [from, to] of pairs.sort()) {
    const lines = await differences({ path: from, text: git('show', `${mergeBase}:${from}`) }, { path: to, text: git('show', `${head}:${to}`) });
    if (lines.length) differ += 1;
    console.log([`${lines.length ? 'differs' : 'same'}: ${from}${to === from ? '' : ` -> ${to}`}`, ...lines.map(l => `  ${l}`)].join('\n'));
  }
  for (const p of paths.A) console.log(`added, not compared: ${p}`);
  for (const p of paths.D) console.log(`deleted, not compared: ${p}`);
  if (differ) console.log('NEXT: undo each difference, or list it with its reason in the pull request.');
  console.log(`RESULT: ${pairs.length - differ} the same, ${differ} differ`);
  return differ === 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = (await main(process.argv.slice(2))) ? 0 : 1;
  } catch (e) {
    console.log(`REFUSED: ${(e as Error).message}\nNEXT: run node gates/typecheck/same-code.mts [<base>] from a clone whose pact/deps is installed and whose base is fetched.`);
    process.exitCode = 1;
  } finally {
    await stop().catch(() => {});
  }
}
