// FIG. 02: how much checking. What each tier fits, its models, and the
// sensitive route. The tiers and models are the pact's default configuration's
// (builder/default-config/); the other words are from pact/workflows/software-delivery.md.
import { LEFT, PAD, RIGHT, block, label, notched, sheet } from './draw.mjs';

const COLS = [102, 300, 132, 178];
const HEAD = [['Tier'], ['Fits'], ['Plan'], ['Build']];
const build = claude => ['executor model', `Claude Code: ${claude}`, 'Codex: medium', 'Antigravity: high', 'any other: medium'];
const ROWS = [
  ['Quick', ['Small, one session, no plan needed'], ['planning', 'model, low'], build('low')],
  ['Standard', ['Needs a short spec'], ['planning', 'model, medium'], build('low')],
  ['Thorough', ['Too big for one session, or risky;', 'cut into tickets, each its own', 'session'], ['planning', 'model, high'], build('medium')],
];
const FLOOR = [
  'By default, sensitive work is auth, crypto and data migrations',
  '(narrowly read). The sensitive route: thorough, planned on the',
  'planning model at high and built on the executor model at medium,',
  'or high in Antigravity, with the security pair on the spec and diff.',
];
const ROUTE = [
  'The agent recommends the route, with its why, in its tier proposal,',
  "a checkpoint. If the route isn't taken, the security pair is offered",
  'once more at Test on a list match.',
];
const MODELS = [
  ['Plans', 'Planning model'],
  ['Builds', 'Executor model'],
  ['Sensitive route', 'Executor model'],
];

const CONTENT_W = RIGHT - LEFT;
const colX = i => LEFT + COLS.slice(0, i).reduce((a, b) => a + b, 0);
const els = [];
let y = 80;

// The table: a header row on Vellum paperTech, then one row per tier.
const headH = 10 + 2 * 17 + 10;
const rowH = ROWS.map(r => 12 + Math.max(1, ...r.slice(1).map(c => c.length)) * 18 + 12);
const tableH = headH + rowH.reduce((a, b) => a + b, 0);
els.push({ kind: 'rect', x: LEFT, y, w: CONTENT_W, h: tableH, fill: 'paper', stroke: 'ink', sw: 2 });
els.push({ kind: 'rect', x: LEFT + 1, y: y + 1, w: CONTENT_W - 2, h: headH - 1, fill: 'paperTech' });
HEAD.forEach((lines, i) => {
  els.push(label({ top: y + 10, x: colX(i) + 8, lines, max: COLS[i] - 16, weight: undefined }).el);
});
let rowTop = y + headH;
els.push({ kind: 'line', x1: LEFT, y1: rowTop, x2: RIGHT, y2: rowTop, stroke: 'ink30', sw: 1 });
ROWS.forEach(([tier, ...cells], r) => {
  els.push(block({ top: rowTop + 12, x: LEFT + 8, size: 15, weight: 600, lh: 18, lines: [tier], max: COLS[0] - 16 }).el);
  cells.forEach((lines, c) => {
    els.push(block({ top: rowTop + 12, x: colX(c + 1) + 8, size: 12, lh: 18, color: 'ink', lines, max: COLS[c + 1] - 16 }).el);
  });
  rowTop += rowH[r];
  if (r < ROWS.length - 1) els.push({ kind: 'line', x1: LEFT, y1: rowTop, x2: RIGHT, y2: rowTop, stroke: 'ink12', sw: 1 });
});
COLS.slice(1).forEach((_, i) => {
  const x = colX(i + 1);
  els.push({ kind: 'line', x1: x, y1: y + 1, x2: x, y2: y + tableH - 1, stroke: i === 0 ? 'ink30' : 'ink12', sw: 1 });
});
y += tableH + 24;

// Sensitive work.
const floorH = 22 + FLOOR.length * 21 + 6 + ROUTE.length * 20 + 14;
els.push(...notched({ x: LEFT, y, w: CONTENT_W, h: floorH, text: 'Sensitive work · when I choose it', stroke: 'caution', sw: 2, color: 'caution', wash: 'washCaution' }));
const f = block({ top: y + 22, x: LEFT + 16, size: 14, lh: 21, lines: FLOOR, max: CONTENT_W - 32 });
els.push(f.el);
els.push(block({ top: y + 22 + f.height + 6, x: LEFT + 16, size: 13, lh: 20, color: 'ink80', lines: ROUTE, max: CONTENT_W - 32 }).el);
y += floorH + 22;

// The models.
const third = CONTENT_W / 3;
els.push({ kind: 'line', x1: LEFT, y1: y, x2: RIGHT, y2: y, stroke: 'ink30', sw: 1 });
MODELS.forEach(([name, value], i) => {
  const x = LEFT + i * third;
  const inset = i === 0 ? 0 : 12;
  if (i > 0) els.push({ kind: 'line', x1: x, y1: y, x2: x, y2: y + 47, stroke: 'ink12', sw: 1 });
  els.push(label({ top: y + 10, x: x + inset, lines: [name], max: third - 24, weight: undefined }).el);
  els.push(block({ top: y + 27, x: x + inset, size: 13, lh: 20, weight: 500, lines: [value], max: third - 24 }).el);
});
y += 47;

const height = y + 22 + PAD + 2;
const frame = sheet({ height, title: 'FIG. 02 — Rigour follows risk', aside: 'How much checking' });

export default { file: 'fig-02-tiers', height, elements: [...frame.els, ...els] };
