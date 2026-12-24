// The install's plain copy (PACT-210): what lands under the home folder is
// plain JavaScript, whatever ending the repo's script has. The runner
// (gates/install-run.mjs) hands each staged file here once its bytes match the
// commit, and writes what comes back to a second folder, which the checks, the
// renders and the copy step read. The stage stays as committed, since the
// install's own code runs from it. Nothing here runs on import.
import { isUtf8 } from 'node:buffer';
import { stripTypeScriptTypes } from 'node:module';
import { stops } from './install-core.mjs';

// The loads the copy points at .mjs: import and export from, import(), and createRequire(...)('...').
const LOAD = /(\bfrom\s*|\bimport\s*(?:\(\s*)?|\bcreateRequire\((?:[^()\n]|\([^()\n]*\))*\)\(\s*)(['"])(\.{1,2}\/[^'"\n]+)\.mts\2/g;
// A load in any other form, such as one with a comment or a template in it: the copy would name a file that isn't there.
const GAP = String.raw`(?:\s|/\*[^]*?\*/)*`;
const LEFT = new RegExp(String.raw`(?:\bfrom|\bimport(?:${GAP}\()?|\brequire\w*${GAP}\(|\)${GAP}\()${GAP}(['"\`])\.{1,2}/[^'"\`\n]*\.mts\1`);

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
  if (LEFT.test(plain)) stops.plainLoad(rel);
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
