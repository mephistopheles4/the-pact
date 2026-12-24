// The install's plain copy (PACT-210): what lands under the home folder is
// plain JavaScript, whatever ending the repo's script has. The runner
// (gates/install-run.mts) hands each staged file here once its bytes match the
// commit, and writes what comes back to a second folder, which the checks, the
// renders and the copy step read. The stage stays as committed, since the
// install's own code runs from it. Nothing here runs on import.
import { isUtf8 } from 'node:buffer';
import { stripTypeScriptTypes } from 'node:module';
import { stops } from './install-core.mts';

// Both patterns match text, not syntax: a string or a comment worded as a load counts as one, and a load whose path is
// worked out as it runs is not seen. Nor is a load
// through a function under another name. The gate's tests load every installed tool, hook and guard script, which catches a
// miss that fails as the script loads; one in the builder kit, or one that runs later, they don't catch.
// The loads the copy points at .mjs: import and export from, import(), and createRequire(...)('...').
const LOAD = /(\bfrom\s*|\bimport\s*(?:\(\s*)?|\bcreateRequire\((?:[^()\n]|\([^()\n]*\))*\)\(\s*)(['"])(\.{1,2}\/[^'"\n]+)\.mts\2/g;
// White space and comments, each of which ends at its own end.
const GAP = String.raw`(?:\s|/\*(?:[^*]|\*(?!/))*\*/|//[^\n]*\n)*`;
// A function createRequire made under a name of its own.
const LOADER = /([\w$]+)\s*=\s*(?:[\w$]+\.)*createRequire\s*\(/g;

/** Whether `text` holds a load in another form that still names a .mts: the copy would name a file that isn't there. */
function leftLoad(text: string): boolean {
  const loaders = [...text.matchAll(LOADER)].map(m => m[1].replaceAll('$', '\\$'));
  const calls = [String.raw`\brequire`, String.raw`\bnew\s+URL`, String.raw`\b(?:require|import\.meta)\.resolve`, String.raw`\)`, ...loaders.map(name => String.raw`(?<![\w$.])${name}`)];
  return new RegExp(String.raw`(?:\bfrom|\bimport|(?:\bimport|${calls.join('|')})${GAP}\((?:${GAP}\()*)${GAP}(['"\`])\.{1,2}/[^'"\`\n]*\.mts\1`).test(text);
}

/** One staged file as it installs: its path and bytes, a script's with the types blanked out and its loads pointed at .mjs. */
export function plainFile(rel: string, bytes: Buffer): { rel: string; bytes: Buffer } {
  const typed = rel.endsWith('.mts');
  if (!typed && !rel.endsWith('.mjs')) return { rel, bytes };
  if (!isUtf8(bytes)) stops.plainStrip(rel);
  const text = bytes.toString('utf8');
  let bare = text;
  if (typed) {
    try {
      // Every line and column stays where it was.
      bare = stripTypeScriptTypes(text, { mode: 'strip' });
    } catch {
      stops.plainStrip(rel);
    }
  }
  const plain = bare.replace(LOAD, '$1$2$3.mjs$2');
  if (leftLoad(plain)) stops.plainLoad(rel);
  return { rel: typed ? rel.replace(/\.mts$/, '.mjs') : rel, bytes: plain === text ? bytes : Buffer.from(plain, 'utf8') };
}

/** Every staged file as it installs, by path; two that would get one name refuse. */
export function plainFiles(files: Iterable<[string, Buffer]>): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const taken = new Set<string>();
  for (const [from, was] of files) {
    const { rel, bytes } = plainFile(from, was);
    if (taken.has(rel.toLowerCase())) stops.plainTwice(rel);
    taken.add(rel.toLowerCase());
    out.set(rel, bytes);
  }
  return out;
}
