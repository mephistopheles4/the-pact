// One task's path, from the home page of pact.aymandiab.com
// (site/src/drawings.js and site/src/components/Route.astro), as a still
// picture: the task stands at the gate, and the rest of the line is dashed.
// The words follow pact/rules.md: the agent logs its picks and carries on, and
// waits only for an answer or for a step kept for its owner.

const INK = { stroke: 'ink', sw: 1.5 };
const p = (d, o = {}) => ({ kind: 'path', d, ...o });

const slab = (y, c) => [
  p(`M-56 ${y}v18L0 ${y + 44}V${y + 26}Z`, { fill: c, ...INK }),
  p(`M56 ${y}v18L0 ${y + 44}V${y + 26}Z`, { fill: `${c}Side`, ...INK }),
  p(`M0 ${y - 26}L56 ${y}L0 ${y + 26}L-56 ${y}Z`, { fill: c, ...INK }),
];
const stack = [...slab(-48, 'pine'), ...slab(-74, 'blue'), ...slab(-100, 'paper')];
const wire = y => [
  p(`M0 ${y - 26}L56 ${y}v18L0 ${y + 44}L-56 ${y + 18}v-18Z`, { fill: 'ground', stroke: 'structure', sw: 2 }),
  p(`M-56 ${y}L0 ${y + 26}L56 ${y}M0 ${y + 26}v18`, { stroke: 'structure', sw: 2 }),
];
const LENS = [
  { kind: 'circle', cx: 0, cy: 0, r: 42, fill: 'glass', stroke: 'ink', sw: 3 },
  p('M30 30l30 30', { stroke: 'ink', sw: 6 }),
  p('M-42 0h84M0 -42v84', { stroke: 'ink55', sw: 1 }),
];
const ART = {
  plan: [...wire(-48), ...wire(-74), ...wire(-100), p('M-64 -100H-82M-73 -100V-30M-64 -30H-82', { stroke: 'structure', sw: 1.5 })],
  build: stack,
  test: [...stack, { kind: 'group', x: 6, y: -84, els: LENS }],
  gate: [
    p('M-46 0V-84M46 0V-60', { stroke: 'ink', sw: 3 }),
    p('M-46 -76H50v14H-46Z', { fill: 'caution', ...INK }),
    p('M-22 -76l-10 14M2 -76l-10 14M26 -76l-10 14', { stroke: 'paper', sw: 5 }),
    { kind: 'circle', cx: -46, cy: -69, r: 7, fill: 'paper', ...INK },
  ],
  done: [...stack, p('M-16 -100l11 13l22 -28', { stroke: 'normal', sw: 6 })],
};
const STOPS = [
  { key: 'you', name: 'You ask', lines: ['In plain words.'] },
  { key: 'plan', name: 'It plans', lines: ['It sizes the work,', 'logs its picks', 'and carries on.'] },
  { key: 'build', name: 'It builds', lines: ['A test first,', 'then the code.'] },
  { key: 'test', name: 'It checks', lines: ['A fresh agent,', 'called a lens,', 'reads the result.'] },
  { key: 'gate', name: 'It waits', lines: ['Only for an', 'answer, or a step', 'you kept.'] },
  { key: 'done', name: 'It’s done', lines: ['Once you’ve', 'checked it.'] },
];
const ASK = ['Add a --json', 'option to the', 'list command.'];

// The speech sheet, its tail's tip at 0,0.
const bubble = [
  p('M-56 -98H56V-18H12L0 0L-12 -18H-56Z', { fill: 'paper', ...INK }),
  { kind: 'words', x: 0, y: -74, size: 14, lh: 20, face: 'strong', anchor: 'middle', lines: ASK, max: 104 },
];
// The gate's plate, its middle at 0,0.
const plate = [
  { kind: 'rect', x: -54, y: -14, w: 108, h: 28, fill: 'ink' },
  { kind: 'words', x: 0, y: 5, size: 14, face: 'strong', anchor: 'middle', color: 'paper', lines: ['Your turn'], max: 96 },
];
const node = (cx, cy) => ({ kind: 'circle', cx, cy, r: 5.5, fill: 'paper', stroke: 'ink', sw: 2 });
const task = (x, y) => ({ kind: 'rect', x: x - 9, y: y - 9, w: 18, h: 18, fill: 'ink', stroke: 'paper', sw: 2 });
const art = (key, x, y, s) => ({ kind: 'group', x, y, s, els: ART[key] });

function wide() {
  const width = 800;
  const height = 256;
  const y = 144;
  const at = STOPS.map((_, i) => 68 + i * 132.8);
  const halt = at[4] - 56;
  const els: any[] = [
    { kind: 'rect', x: 0, y: 0, w: width, h: height, fill: 'ground' },
    { kind: 'line', x1: at[0], y1: y, x2: halt, y2: y, stroke: 'structure', sw: 5 },
    { kind: 'line', x1: halt, y1: y, x2: at[5], y2: y, stroke: 'ink55', sw: 2, dash: '6 6' },
  ];
  STOPS.forEach(({ key, name, lines }, i) => {
    const x = at[i];
    els.push(node(x, y));
    if (key === 'you') els.push({ kind: 'group', x, y: y - 16, els: bubble });
    else els.push(art(key, x, key === 'gate' ? y + 16 : y - 12, 0.86));
    if (key === 'gate') els.push({ kind: 'group', x, y: y - 92, els: plate }, p(`M${x} ${y - 78}V${y - 49}`, { stroke: 'ink', sw: 2 }));
    els.push(
      { kind: 'words', x, y: y + 38, size: 18, face: 'heading', anchor: 'middle', lines: [name], max: 126 },
      { kind: 'words', x, y: y + 60, size: 15, lh: 19, anchor: 'middle', color: 'ink80', lines, max: 128 },
    );
  });
  els.push(task(halt, y), { kind: 'rect', x: 1, y: 1, w: width - 2, h: height - 2, stroke: 'ink', sw: 2 });
  return { width, height, elements: els };
}

function phone() {
  const width = 340;
  const pitch = 128;
  const height = pitch * 6 + 8;
  const x = 26;
  const at = STOPS.map((_, i) => 68 + i * pitch);
  const halt = at[4] - 34;
  const els: any[] = [
    { kind: 'rect', x: 0, y: 0, w: width, h: height, fill: 'ground' },
    { kind: 'line', x1: x, y1: at[0], x2: x, y2: halt, stroke: 'structure', sw: 5 },
    { kind: 'line', x1: x, y1: halt, x2: x, y2: at[5], stroke: 'ink55', sw: 2, dash: '6 6' },
  ];
  STOPS.forEach(({ key, name, lines }, i) => {
    const y = at[i];
    els.push(node(x, y));
    if (key === 'you') els.push({ kind: 'group', x: 112, y: y + 50, els: bubble });
    else els.push(art(key, 112, y + (key === 'gate' ? 50 : 54), 0.8));
    if (key === 'gate') els.push({ kind: 'group', x: 112, y: y - 42, els: plate }, p(`M112 ${y - 28}V${y - 11}`, { stroke: 'ink', sw: 2 }));
    els.push(
      { kind: 'words', x: 188, y: y - 20, size: 18, face: 'heading', lines: [name], max: 146 },
      { kind: 'words', x: 188, y: y + 4, size: 16, lh: 21, color: 'ink80', lines, max: 146 },
    );
  });
  els.push(task(x, halt), { kind: 'rect', x: 1, y: 1, w: width - 2, h: height - 2, stroke: 'ink', sw: 2 });
  return { width, height, elements: els };
}

export default { file: 'path', wide: wide(), phone: phone() };
