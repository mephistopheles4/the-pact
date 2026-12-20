// PACT-314: the clef-pins checker reads Renovate's lookup report. Its fixtures
// keep the shape of the real report from run 50560409715 on PR #912: the server
// through git-tags, the models through git-refs, the image through docker.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NEXT_FOR, judge, judgeFile } from '../../.github/scripts/clef-pins-report.mjs';

const dep = (depName, datasource, currentValue, currentDigest, updates = []) => ({ depName, datasource, currentValue, ...(currentDigest ? { currentDigest } : {}), updates, warnings: [] });
const IMAGE_DIGEST = 'sha256:f4c70585410bf5dde200c00985dd518991257dad21d55e455e071269a0fbe726';

/** A report in the real shape; `edit` changes its deps before it is built. */
function report(edit = deps => deps) {
  const deps = {
    server: dep('ggml-org/llama.cpp', 'git-tags', 'b12211'),
    flash: dep('ggml-org/Clef-Flash-GGUF', 'git-refs', 'main', 'c3d925454595d792d5333da8b35f3c09911f7568'),
    full: dep('ggml-org/Clef-GGUF', 'git-refs', 'main', '415c1d23f2355fb087cfd4cdb2c04ff6422f4970'),
    image: dep('ghcr.io/renovatebot/renovate', 'docker', '45.15.3', IMAGE_DIGEST),
  };
  edit(deps);
  const files = [
    { packageFile: 'pact/tools/clef.mjs', deps: [deps.server] },
    { packageFile: 'pact/tools/clef.mjs', deps: [deps.flash, deps.full].filter(Boolean) },
    { packageFile: '.github/workflows/clef-pins.yml', deps: [deps.image].filter(Boolean) },
  ];
  return { problems: [], repositories: { local: { problems: [], branches: [], packageFiles: { regex: files } } } };
}

/** The lines before RESULT, as `<first word> <dep>`. */
const shape = r => r.lines.filter(l => !l.startsWith('RESULT')).map(l => l.split(' ').slice(0, 2).join(' '));

test('C2: a newer server build and an image update under 14 days each leave the run green', () => {
  const server = judge(report(d => { d.server.updates = [{ newValue: 'b12711', updateType: 'major' }]; }));
  assert.equal(server.code, 0, server.lines.join('\n'));
  assert.ok(server.lines.includes('NEWER: ggml-org/llama.cpp b12211 -> b12711 (report only: the bump PR picks a build at least 14 days old, ADR 0166)'), server.lines.join('\n'));
  const held = judge(report(d => { d.image.updates = [{ newValue: '45.44.0', newDigest: 'sha256:6bc7', pendingChecks: true }]; }));
  assert.equal(held.code, 0, held.lines.join('\n'));
  assert.ok(shape(held).includes('held: ghcr.io/renovatebot/renovate'), held.lines.join('\n'));
});

test('C1: a model or the image that moved fails the run, each with its STALE line and its own NEXT', () => {
  const r = judge(report(d => { d.flash.updates = [{ newValue: 'main', newDigest: 'aaaa' }]; }));
  assert.equal(r.code, 1, r.lines.join('\n'));
  assert.ok(r.lines.includes('STALE: ggml-org/Clef-Flash-GGUF main@c3d925454595d792d5333da8b35f3c09911f7568 -> aaaa'), r.lines.join('\n'));
  assert.match(r.lines.at(-2), /^NEXT: make a model pin PR/);
  const image = judge(report(d => { d.image.updates = [{ newValue: '45.20.0', newDigest: 'sha256:bbbb' }]; }));
  assert.equal(image.code, 1, image.lines.join('\n'));
  assert.ok(image.lines.includes(`STALE: ghcr.io/renovatebot/renovate 45.15.3@${IMAGE_DIGEST} -> 45.20.0@sha256:bbbb`), image.lines.join('\n'));
  assert.match(image.lines.at(-2), /^NEXT: bump the image tag and digest/);
});

test('C3 bad cases: a report missing a dep, and one with a skipped lookup, are refused with a NEXT line', () => {
  const missing = judge(report(d => { delete d.full; }));
  assert.equal(missing.code, 2);
  assert.deepEqual(missing.lines, ['REFUSED: ggml-org/Clef-GGUF appears 0 times, not once', NEXT_FOR.deps, 'RESULT: refused']);
  const skipped = judge(report(d => { d.server.skipReason = 'github-token-required'; }));
  assert.equal(skipped.code, 2);
  assert.deepEqual(skipped.lines, ['REFUSED: ggml-org/llama.cpp was skipped (github-token-required, datasource git-tags)', NEXT_FOR.lookup, 'RESULT: refused']);
  const twice = judge(report(d => { d.full = { ...d.flash }; }));
  assert.deepEqual(twice.lines, ['REFUSED: ggml-org/Clef-Flash-GGUF appears 2 times, not once', 'REFUSED: ggml-org/Clef-GGUF appears 0 times, not once', NEXT_FOR.deps, 'RESULT: refused']);
  const warned = judge(report(d => { d.flash.warnings = [{ message: 'lookup failed' }]; }));
  assert.deepEqual(warned.lines, ['REFUSED: ggml-org/Clef-Flash-GGUF warned (datasource git-refs): lookup failed', NEXT_FOR.lookup, 'RESULT: refused']);
});

test('C3: an unreadable report is refused with its NEXT line', () => {
  const r = judgeFile('report.json', () => 'not json');
  assert.equal(r.code, 2);
  assert.deepEqual(r.lines.slice(1), [NEXT_FOR.report, 'RESULT: refused']);
});
