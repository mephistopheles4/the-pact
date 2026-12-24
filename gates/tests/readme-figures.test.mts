// The README's figures (#202, PACT-158): docs/img/build.mjs renders each
// figure's source in docs/img/src/ to a single light cotton-vellum SVG. These
// tests fail when a committed SVG is stale, when a dark variant still sits in
// docs/img/, and when a figure's text line would overflow its box. Nothing here
// checks that the README points only at images that exist. These tests don't
// check the figures' words against the rules: the "Keep the README in step with the rules" rule
// does that (owner decision on #202).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { FILES, renderFigure, render } from '../../docs/img/build.mjs';
import { REPO } from './text.mts';

const FIX = 'node docs/img/build.mjs';
const THREE = [
  'fig-01-moves.svg',
  'fig-02-tiers.svg',
  'fig-03-lenses.svg',
];
const REMOVED_DARK = [
  'fig-01-moves-dark.svg',
  'fig-02-tiers-dark.svg',
  'fig-03-lenses-dark.svg',
];

test('render() returns exactly the three light cotton-vellum figure files', () => {
  assert.deepEqual(Object.keys(render()).sort(), [...THREE].sort());
  assert.deepEqual([...FILES].sort(), [...THREE].sort());
  for (const name of REMOVED_DARK) {
    assert.equal(existsSync(join(REPO, 'docs', 'img', name)), false, `docs/img/${name} must not exist`);
  }
});

test('every committed figure matches its source', () => {
  for (const [name, svg] of Object.entries(render())) {
    const path = join(REPO, 'docs', 'img', name);
    assert.ok(existsSync(path), `docs/img/${name} is missing: run ${FIX}`);
    assert.equal(readFileSync(path, 'utf8'), svg, `docs/img/${name} is stale: run ${FIX}`);
  }
});

test('render() is the same on every call', () => {
  assert.deepEqual(render(), render());
});

test('each figure is a self-contained SVG: no style sheet, script, foreign object or outside link', () => {
  for (const [name, svg] of Object.entries<any>(render())) {
    assert.doesNotMatch(svg, /<style|<script|<foreignObject|<image|href=|url\((?!#)|@import|\r/i, name);
    const outside = svg.replace('xmlns="http://www.w3.org/2000/svg"', '');
    assert.doesNotMatch(outside, /https?:/, `${name} names an outside address`);
  }
});

test('a text line too wide for its box fails the render, naming the figure and the line', () => {
  const fig = {
    file: 'fig-test',
    height: 100,
    elements: [{ kind: 'text', x: 0, y: 20, size: 12, lines: ['short', 'a line that is far too long for its box'], max: 100 }],
  };
  assert.throws(() => renderFigure(fig), /fig-test: "a line that is far too long for its box" .*too wide/);
  const tracked = { ...fig, elements: [{ kind: 'text', x: 0, y: 20, size: 11, track: 0.16, lines: ['TEN CHARS!'], max: 85 }] };
  assert.throws(() => renderFigure(tracked), /too wide/, 'letter spacing is not counted');
  const fits = { ...fig, elements: [{ kind: 'text', x: 0, y: 20, size: 12, lines: ['ten chars!'], max: 100 }] };
  assert.doesNotThrow(() => renderFigure(fits));
  // The slack is 15%, no less and no more: ten characters at 10 px take 69 px
  // at 0.6 em plus 15%. A box of 68.5 px (what 14% would need) must fail, and
  // a box of 69.05 px (under what 16% would need) must fit.
  const at = max => ({ ...fig, elements: [{ kind: 'text', x: 0, y: 20, size: 10, lines: ['0123456789'], max }] });
  assert.throws(() => renderFigure(at(68.5)), /too wide/, 'the slack is under 15%');
  assert.doesNotThrow(() => renderFigure(at(69.05)), 'the slack is over 15%');
});
