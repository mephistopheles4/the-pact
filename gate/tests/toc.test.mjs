// docs/toc.mjs reads headings with mdast and makes anchors with github-slugger
// (PACT-298, acceptance claim 6 of the PACT-290 spec). Each expected anchor
// below is the id GitHub gave that heading when it rendered the doc it comes
// from: punctuation, a code span, and repeats.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headings, tocBlock } from '../../docs/toc.mjs';

test("PACT-298: anchors match GitHub's for punctuation, code spans and repeats, and a heading line in a fence is text", () => {
  const doc = [
    '# Title',
    '## With `--recoverable`',
    '## After exit 3: did it land?',
    '## When a skill says "publish to the issue tracker"',
    "## What's here",
    '## Repos that vendor `docs/toc.mjs`',
    '### Record',
    '### Record',
    '### Record',
    '```md',
    '## Not a heading',
    '```',
    '',
  ].join('\n');
  assert.deepEqual(
    headings(doc).map(h => h.anchor),
    ['title', 'with---recoverable', 'after-exit-3-did-it-land', 'when-a-skill-says-publish-to-the-issue-tracker', 'whats-here', 'repos-that-vendor-docstocmjs', 'record', 'record-1', 'record-2'],
  );
  assert.equal(tocBlock(doc)[2], '- [With `--recoverable`](#with---recoverable)');
});
