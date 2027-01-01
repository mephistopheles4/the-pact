// The four moves: four rooms with one blue line through them, in a row, or
// stacked on a phone. Copied from the drawing in the Human and AI Collaboration
// Playbook (aymandiab.com, src/components/drawings/Moves.astro), with its
// pictures, its order and its words.

const ink = { stroke: 'ink', sw: 6 };
const p = (d, o = {}) => ({ kind: 'path', d, fill: 'paper', ...ink, ...o });
const DOUGH = { fill: 'deepLine' };

// Each picture stands on a 200 by 140 field.
const ROOMS = [
  { // a small pizza and a big loaf
    name: 'Sense the work.',
    lines: ['How big is it, and', 'how risky?'],
    pic: [p('M12 128C12 104 78 104 78 128Z', DOUGH), p('M92 128V72C76 66 78 24 112 24H156C190 24 192 66 176 72V128Z', DOUGH), p('M4 131H196')],
  },
  { // a clock and a thermometer
    name: 'Think before doing.',
    lines: ['Decide what good', 'enough means.'],
    pic: [
      { kind: 'circle', cx: 70, cy: 78, r: 50, fill: 'paper', ...ink },
      p('M70 46V78L94 92', { fill: undefined }),
      p('M146 24h20v64a20 20 0 1 1 -20 0z'),
      p('M156 58v44', { stroke: 'structure' }),
      { kind: 'circle', cx: 156, cy: 106, r: 10, fill: 'structure' },
    ],
  },
  { // dough at the mark in its tin
    name: 'Checkpoint the seams.',
    lines: ['Stop before what', 'you can’t undo.'],
    pic: [
      p('M44 128V66C44 36 156 36 156 66V128Z', { ...DOUGH, stroke: undefined }),
      p('M40 56V131H160V56', { fill: undefined }),
      p('M14 44H186', { stroke: 'structure', sw: 5, dash: '12 9' }),
    ],
  },
  { // a loaf cut open
    name: 'Stay the owner.',
    lines: ['Cut it open', 'yourself.'],
    pic: [
      p('M22 128V72C6 66 8 24 42 24H98V128Z', DOUGH),
      p('M118 128V72C102 66 104 24 138 24H158C192 24 194 66 178 72V128Z'),
      p('M134 60h.1M156 52h.1M146 82h.1M164 90h.1M136 106h.1M158 112h.1', { sw: 8, cap: 'round' }),
    ],
  },
];

// Where the line starts is a dot; at each later room it meets a gate.
const stop = (i, x, y) =>
  i === 0 ? { kind: 'circle', cx: x, cy: y, r: 8.5, fill: 'structure' } : { kind: 'diamond', cx: x, cy: y, r: 11, fill: 'structure' };

function wide() {
  const width = 800;
  const height = 276;
  const room = width / 4;
  const y = height - 30;
  const els: any[] = [{ kind: 'rect', x: 0, y: 0, w: width, h: height, fill: 'paper' }];
  ROOMS.forEach((r, i) => {
    const x = i * room;
    els.push(
      { kind: 'group', x: x + 16, y: 14, s: 0.84, els: r.pic },
      { kind: 'words', x: x + 14, y: 168, size: 16, face: 'heading', lines: [r.name], max: room - 22 },
      { kind: 'words', x: x + 14, y: 192, size: 16, lh: 21, color: 'ink80', lines: r.lines, max: room - 24 },
    );
  });
  for (let i = 1; i < 4; i++) els.push({ kind: 'line', x1: i * room, y1: 0, x2: i * room, y2: height, stroke: 'ink', sw: 4 });
  els.push({ kind: 'line', x1: 4, y1: y, x2: width - 4, y2: y, stroke: 'structure', sw: 6 });
  ROOMS.forEach((_, i) => els.push(stop(i, (i + 0.5) * room, y)));
  els.push({ kind: 'rect', x: 2, y: 2, w: width - 4, h: height - 4, stroke: 'ink', sw: 4 });
  return { width, height, elements: els };
}

function phone() {
  const width = 340;
  const room = 104;
  const height = room * 4;
  const x = 20;
  const els: any[] = [{ kind: 'rect', x: 0, y: 0, w: width, h: height, fill: 'paper' }];
  ROOMS.forEach((r, i) => {
    const y = i * room;
    els.push(
      { kind: 'group', x: 40, y: y + 20, s: 0.45, els: r.pic },
      { kind: 'words', x: 144, y: y + 38, size: 17, face: 'heading', lines: [r.name], max: width - 152 },
      { kind: 'words', x: 144, y: y + 61, size: 16, lh: 21, color: 'ink80', lines: r.lines, max: width - 154 },
    );
  });
  for (let i = 1; i < 4; i++) els.push({ kind: 'line', x1: 0, y1: i * room, x2: width, y2: i * room, stroke: 'ink', sw: 4 });
  els.push({ kind: 'line', x1: x, y1: 4, x2: x, y2: height - 4, stroke: 'structure', sw: 6 });
  ROOMS.forEach((_, i) => els.push(stop(i, x, (i + 0.5) * room)));
  els.push({ kind: 'rect', x: 2, y: 2, w: width - 4, h: height - 4, stroke: 'ink', sw: 4 });
  return { width, height, elements: els };
}

export default { file: 'moves', wide: wide(), phone: phone() };
