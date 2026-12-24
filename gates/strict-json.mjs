// The gate's strict JSON reader. It loads jsonc-parser through the pact's
// package loader, so it lives apart from gates/shared.mjs, which the
// Scriptorium page bundles and which must load no package (PACT-320).
//
// Nothing here runs on import, and nothing here echoes a file's content.
// Node 24.15 or later, ESM.

import { depsRequire } from '../pact/deps-load.mjs';
import { JSON_DEPTH_MAX, MAX_BYTES, Refused } from './shared.mjs';

/**
 * JSON read strictly, so every reader sees the same keys: no byte-order mark,
 * and no key twice in one object, compared after decoding its escapes and also
 * case-folded (PowerShell folds case; JSON.parse keeps the last). Throws
 * Refused with rule 'read' or 'duplicate'.
 */
function readStrictJson(buf) {
  if (buf.length > MAX_BYTES) throw new Refused('read', 'larger than 1 MiB');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
  } catch {
    throw new Refused('read', 'not valid UTF-8');
  }
  if (text.charCodeAt(0) === 0xfeff) throw new Refused('read', 'a byte-order mark');
  const notJson = () => new Refused('read', 'not valid JSON');
  // jsonc-parser walks the text as strict JSON: no comment, no trailing comma.
  // The walk holds the depth cap and the duplicate-key test; JSON.parse then
  // reads the value, the last word on numbers, strings and what follows.
  /** @type {Set<string>[]} */
  const seen = [];
  let depth = 0;
  const deeper = () => {
    if (depth > JSON_DEPTH_MAX) throw new Refused('read', 'nested too deeply');
  };
  depsRequire('jsonc-parser').visit(
    text,
    {
      onObjectBegin: () => {
        deeper();
        depth += 1;
        seen.push(new Set());
      },
      onObjectEnd: () => {
        depth -= 1;
        seen.pop();
      },
      onArrayBegin: () => {
        deeper();
        depth += 1;
      },
      onArrayEnd: () => {
        depth -= 1;
      },
      onLiteralValue: deeper,
      onObjectProperty: (/** @type {string} */ property) => {
        const k = property.toLowerCase();
        const keys = seen.at(-1);
        if (keys.has(k)) throw new Refused('duplicate', 'a key seen twice in one object (compared exactly and case-folded)');
        keys.add(k);
      },
      onComment: () => {
        throw notJson();
      },
      onError: () => {
        throw notJson();
      },
    },
    { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false },
  );
  try {
    return JSON.parse(text);
  } catch {
    throw notJson();
  }
}

export { readStrictJson };
