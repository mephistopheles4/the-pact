#!/usr/bin/env node
// Renders the README's figures (#202, PACT-158) from their sources in src/,
// each as a single light cotton-vellum SVG.
//
//   node docs/img/build.mts     write the three SVGs into docs/img/
//
// render() returns a map from file name to SVG text and touches no file.
// Importing this module starts no process and writes nothing. Run as a
// script, it writes that map into its own folder, wherever it is run from,
// and writes nothing else. gates/tests/readme-figures.test.mts fails while a
// committed SVG differs from render()'s output.
//
// Text stays text, in one monospace stack, with no font embedded. A line is
// measured by measure() in src/draw.mts: 0.6 em a character plus 15% slack,
// for the widest face in the stack, plus its letter spacing. A line wider than
// its box fails the render.
//
// Node 24.15 or later, ESM.
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import lenses from './src/fig-03-lenses.mts';
import moves from './src/fig-01-moves.mts';
import tiers from './src/fig-02-tiers.mts';
import { TOKENS } from './src/tokens.mts';
import { W, lh, measure } from './src/draw.mts';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIGURES = [moves, tiers, lenses];
const FONT = "'Chivo Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

export const FILES = Object.freeze(FIGURES.map(f => `${f.file}.svg`));

const num = v => String(Math.round(v * 100) / 100);
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function paint(attr, name, t) {
  if (!name) return attr === 'fill' ? ' fill="none"' : '';
  const token = t[name];
  if (!token) throw new Error(`unknown colour token: ${name}`);
  const [hex, alpha] = token;
  return ` ${attr}="${hex}"${alpha < 1 ? ` ${attr}-opacity="${alpha}"` : ''}`;
}

function stroke(e, t) {
  if (!e.stroke) return '';
  return `${paint('stroke', e.stroke, t)} stroke-width="${num(e.sw ?? 1)}"${e.dash ? ` stroke-dasharray="${e.dash}"` : ''}`;
}

function element(e, t, file) {
  switch (e.kind) {
    case 'rect':
      return [`<rect x="${num(e.x)}" y="${num(e.y)}" width="${num(e.w)}" height="${num(e.h)}"${paint('fill', e.fill, t)}${stroke(e, t)}/>`];
    case 'line':
      return [`<line x1="${num(e.x1)}" y1="${num(e.y1)}" x2="${num(e.x2)}" y2="${num(e.y2)}"${stroke(e, t)}/>`];
    case 'diamond': {
      const { cx, cy, r } = e;
      const d = `M${num(cx)} ${num(cy - r)}L${num(cx + r)} ${num(cy)}L${num(cx)} ${num(cy + r)}L${num(cx - r)} ${num(cy)}Z`;
      return [`<path d="${d}"${paint('fill', e.fill, t)}${stroke(e, t)}/>`];
    }
    case 'arrow': {
      const { x, y1, y2 } = e;
      return [
        `<line x1="${num(x)}" y1="${num(y1)}" x2="${num(x)}" y2="${num(y2 - 5)}"${stroke({ stroke: e.stroke, sw: 1.5 }, t)}/>`,
        `<path d="M${num(x - 4)} ${num(y2 - 6)}L${num(x + 4)} ${num(y2 - 6)}L${num(x)} ${num(y2)}Z"${paint('fill', e.stroke, t)}/>`,
      ];
    }
    case 'grid': {
      const x = e.x ?? 0;
      const y = e.y ?? 0;
      return [
        `<rect x="${num(x)}" y="${num(y)}" width="${num(e.w)}" height="${num(e.h)}"${paint('fill', 'ground', t)}/>`,
        '<defs><pattern id="grid" x="8" y="8" width="48" height="48" patternUnits="userSpaceOnUse">' +
          `<path d="M19.5 24H28.5M24 19.5V28.5" fill="none"${paint('stroke', 'grid', t)} stroke-width="1"/></pattern></defs>`,
        `<rect x="${num(x)}" y="${num(y)}" width="${num(e.w)}" height="${num(e.h)}" fill="url(#grid)"/>`,
      ];
    }
    case 'text': {
      const out = [];
      const step = e.lh ?? lh(e.size);
      e.lines.forEach((line, i) => {
        const width = measure(line, e.size, e.track ?? 0);
        if (!(width <= e.max)) throw new Error(`${file}: "${line}" is ${num(width)} px at its widest, too wide for its ${num(e.max)} px box`);
        const attrs =
          ` x="${num(e.x)}" y="${num(e.y + i * step)}" font-size="${num(e.size)}"` +
          (e.weight ? ` font-weight="${e.weight}"` : '') +
          (e.track ? ` letter-spacing="${num(e.track * e.size)}"` : '') +
          (e.anchor ? ` text-anchor="${e.anchor}"` : '') +
          paint('fill', e.color ?? 'ink', t);
        out.push(`<text${attrs}>${esc(line)}</text>`);
      });
      return out;
    }
    default:
      throw new Error(`${file}: unknown element kind: ${e.kind}`);
  }
}

/** One figure's light cotton-vellum SVG. */
export function renderFigure(fig) {
  const t = TOKENS;
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${fig.height}" viewBox="0 0 ${W} ${fig.height}" font-family="${esc(FONT)}" role="img">`,
    `<rect width="${W}" height="${fig.height}"${paint('fill', 'paper', t)}/>`,
  ];
  for (const e of fig.elements) lines.push(...element(e, t, fig.file));
  lines.push('</svg>');
  return `${lines.join('\n')}\n`;
}

/** Every figure in light cotton vellum: a map from file name to SVG text. */
export function render() {
  const out: Record<string, string> = {};
  for (const fig of FIGURES) {
    out[`${fig.file}.svg`] = renderFigure(fig);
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
