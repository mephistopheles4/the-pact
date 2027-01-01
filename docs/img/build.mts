#!/usr/bin/env node
// Renders the README's figures from their sources in src/, each as a wide SVG
// and a narrow one for a phone.
//
//   node docs/img/build.mts     write the SVGs into docs/img/
//
// render() returns a map from file name to SVG text and touches no file.
// Importing this module writes nothing. gates/tests/readme-figures.test.mts
// fails while a committed SVG differs from render()'s output.
//
// Words are drawn as outlines, since a picture on GitHub can't load a font.
// Each line's text stays in its aria-label, so a diff shows a changed word.
//
// Node 24.15 or later, ESM.
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import moves from './src/moves.mts';
import path from './src/path.mts';
import { TOKENS } from './src/tokens.mts';
import { drawn } from './src/draw.mts';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIGURES = [path, moves];

const num = v => String(Math.round(v * 100) / 100);
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function paint(attr, name) {
  if (!name) return attr === 'fill' ? ' fill="none"' : '';
  const token = TOKENS[name];
  if (!token) throw new Error(`unknown colour token: ${name}`);
  const [hex, alpha] = token;
  return ` ${attr}="${hex}"${alpha < 1 ? ` ${attr}-opacity="${alpha}"` : ''}`;
}

function stroke(e) {
  if (!e.stroke) return '';
  return `${paint('stroke', e.stroke)} stroke-width="${num(e.sw ?? 1)}"${e.dash ? ` stroke-dasharray="${e.dash}"` : ''}`;
}

function element(e, file) {
  switch (e.kind) {
    case 'rect':
      return [`<rect x="${num(e.x)}" y="${num(e.y)}" width="${num(e.w)}" height="${num(e.h)}"${paint('fill', e.fill)}${stroke(e)}/>`];
    case 'line':
      return [`<line x1="${num(e.x1)}" y1="${num(e.y1)}" x2="${num(e.x2)}" y2="${num(e.y2)}"${stroke(e)}/>`];
    case 'diamond': {
      const { cx, cy, r } = e;
      const d = `M${num(cx)} ${num(cy - r)}L${num(cx + r)} ${num(cy)}L${num(cx)} ${num(cy + r)}L${num(cx - r)} ${num(cy)}Z`;
      return [`<path d="${d}"${paint('fill', e.fill)}${stroke(e)}/>`];
    }
    case 'circle':
      return [`<circle cx="${num(e.cx)}" cy="${num(e.cy)}" r="${num(e.r)}"${paint('fill', e.fill)}${stroke(e)}/>`];
    case 'path':
      return [`<path d="${e.d}"${paint('fill', e.fill)}${stroke(e)}${e.cap ? ` stroke-linecap="${e.cap}"` : ''}/>`];
    case 'group':
      return [`<g transform="translate(${num(e.x)} ${num(e.y)})${e.s ? ` scale(${num(e.s)})` : ''}">`, ...e.els.flatMap(c => element(c, file)), '</g>'];
    case 'words':
      return e.lines.map((line, i) => {
        const { d, width } = drawn(line, e.size, e.face);
        if (!(width <= e.max)) throw new Error(`${file}: "${line}" is ${num(width)} px, too wide for its ${num(e.max)} px box`);
        const x = e.x - (e.anchor === 'middle' ? width / 2 : 0);
        return `<path aria-label="${esc(line)}" transform="translate(${num(x)} ${num(e.y + i * (e.lh ?? 0))})" d="${d}"${paint('fill', e.color ?? 'ink')}/>`;
      });
    default:
      throw new Error(`${file}: unknown element kind: ${e.kind}`);
  }
}

/** One view of a figure, as SVG text. */
export function renderView(file, { width, height, elements }) {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">`,
    ...elements.flatMap(e => element(e, file)),
    '</svg>\n',
  ].join('\n');
}

/** Every figure's two views: a map from file name to SVG text. */
export function render() {
  const out: Record<string, string> = {};
  for (const { file, wide, phone } of FIGURES) {
    out[`${file}.svg`] = renderView(file, wide);
    out[`${file}-phone.svg`] = renderView(`${file}-phone`, phone);
  }
  return out;
}

const run = process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (run) {
  for (const [name, svg] of Object.entries(render())) {
    writeFileSync(join(HERE, name), svg);
    console.log(`wrote docs/img/${name}`);
  }
}
