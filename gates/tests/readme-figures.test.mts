// The README's figures (PACT-518): docs/img/build.mts draws each source in
// docs/img/src/ as a wide SVG and a narrow one for a phone. These tests fail
// when a committed SVG is stale and when a line of words would overflow its
// box. No test checks the figures' words against the rules (ADR 0043).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { renderView, render } from '../../docs/img/build.mts';
import { REPO } from './text.mts';

const FIX = 'node docs/img/build.mts';
const FOUR = ['moves-phone.svg', 'moves.svg', 'path-phone.svg', 'path.svg'];

// #PACT-518 C2
test('render() returns exactly the two figures, each wide and for a phone', () => {
  assert.deepEqual(Object.keys(render()).sort(), FOUR);
});

// #PACT-518 C3
test('every committed figure matches its source', () => {
  for (const [name, svg] of Object.entries(render())) {
    const path = join(REPO, 'docs', 'img', name);
    assert.ok(existsSync(path), `docs/img/${name} is missing: run ${FIX}`);
    assert.ok(readFileSync(path, 'utf8') === svg, `docs/img/${name} is stale: run ${FIX}`);
  }
});

// #PACT-518 C4
test('each figure is a self-contained SVG: no text that needs a font, style sheet, script, foreign object or outside link', () => {
  for (const [name, svg] of Object.entries(render())) {
    assert.doesNotMatch(svg, /<text|<style|<script|<foreignObject|<image|href=|url\(|@import|\r/i, name);
    assert.doesNotMatch(svg.replace('xmlns="http://www.w3.org/2000/svg"', ''), /https?:/, `${name} names an outside address`);
  }
});

// #PACT-518 C3, C4, C5
test('a line of words too wide for its box, or with a letter never drawn, fails the render and is named', () => {
  const view = (max: number, last = 'HHHH') => ({
    width: 200,
    height: 40,
    elements: [{ kind: 'words', x: 0, y: 20, size: 10, lines: ['H', last], max }],
  });
  // Public Sans's H is 766 thousandths of an em wide, so four at 10 px take 30.64 px.
  assert.throws(() => renderView('fig-test', view(30.6)), /fig-test: "HHHH" .*too wide/);
  assert.match(renderView('fig-test', view(30.7)), /aria-label="HHHH"/);
  assert.throws(() => renderView('fig-test', view(30.7, 'é')), /no drawn letter for "é"[^]*NEXT:/);
});
