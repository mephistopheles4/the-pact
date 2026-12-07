// Shared drawing helpers for the figure sources. Each returns plain element
// objects that docs/img/build.mjs turns into SVG. Text is never wrapped here:
// a source writes each line out, and the generator fails a line too wide for
// its box.
//
// Element kinds:
//   rect    { x, y, w, h, fill?, stroke?, sw?, dash? }
//   line    { x1, y1, x2, y2, stroke, sw?, dash? }
//   diamond { cx, cy, r, fill?, stroke?, sw? }
//   arrow   { x, y1, y2, stroke }            a downward arrow
//   grid    { x?, y?, w, h }                  the drafting field + réseau crosses
//   text    { x, y, size, lines, max, weight?, color?, track?, anchor?, lh? }
// Colours are token names from tokens.mjs. A text's y is the baseline of its
// first line, `max` the width its box gives it, and `track` its letter
// spacing in em.

export const W = 800;
export const PAD = 16; // the cotton paper margin around the sheet
export const LEFT = 44; // the content's left edge, inside the sheet
export const RIGHT = W - 44;
export const CAPS = 0.16; // caps tracking, in em

// A character's widest advance, in em: 0.6 em, the advance of the monospace
// faces in the stack, plus 15% slack for the widest of them.
export const EM = 0.6 * 1.15;

/** The widest a line of text can set: `size` px, tracked by `track` em. */
export function measure(line, size, track = 0) {
  return [...line].length * size * (EM + track);
}

/** The height of one line of text at `size`. */
export const lh = size => Math.round(size * 1.5);

/** A text block whose first line's box starts at `top`; returns the element and the block's height. */
export function block(o) {
  const step = o.lh ?? lh(o.size);
  const y = o.top + step / 2 + o.size * 0.35;
  const { top, ...rest } = o;
  return { el: { kind: 'text', ...rest, y, lh: step }, height: o.lines.length * step };
}

/** A small caps label: 11 px, tracked, bold (600) unless `weight` is set, in `color` (ink70 by default). Pass `weight: undefined` for regular. */
export function label(o) {
  return block({ size: 11, weight: 600, track: CAPS, color: 'ink70', ...o, lines: o.lines.map(l => l.toUpperCase()) });
}

/** The Vellum drafting frame, réseau ground and titled sheet. Returns the elements and the y the content starts at. */
export function sheet({ height, title, aside }) {
  const sx = PAD + 1;
  const sy = PAD + 1;
  const sw = W - 2 * PAD - 2;
  const sh = height - 2 * PAD - 2;
  const bar = PAD + 2;
  const barH = 42;
  const badgeW = 200;
  const els = [
    { kind: 'grid', w: W, h: height },
    { kind: 'rect', x: sx + 4, y: sy + 4, w: sw, h: sh, fill: 'shadow' },
    { kind: 'rect', x: sx, y: sy, w: sw, h: sh, fill: 'surface', stroke: 'ink', sw: 2 },
    { kind: 'rect', x: sx + 1, y: sy + 1, w: sw - 2, h: barH, fill: 'paper' },
    { kind: 'rect', x: RIGHT - badgeW, y: bar + 7, w: badgeW, h: 26, fill: 'deep' },
    block({ top: bar + 9, x: LEFT, size: 12, weight: 600, track: CAPS, lines: [title.toUpperCase()], max: 470 }).el,
    block({ top: bar + 10, x: RIGHT - badgeW / 2, anchor: 'middle', size: 11, weight: 600, track: 0.12, color: 'deepInk', lines: [aside.toUpperCase()], max: badgeW - 16 }).el,
    { kind: 'line', x1: sx, y1: bar + barH, x2: W - sx, y2: bar + barH, stroke: 'ink', sw: 1.5 },
  ];
  return { els, top: bar + barH };
}

/**
 * A card with a caps label notched into its top border.
 * @param {{ x: number, y: number, w: number, h: number, text: string, stroke?: string, sw?: number, dash?: string, color?: string, wash?: string }} card
 */
export function notched({ x, y, w, h, text, stroke = 'ink30', sw = 1, dash, color = 'ink', wash }) {
  const t = text.toUpperCase();
  const gap = Math.round([...t].length * 11 * (0.6 + CAPS) + 14);
  return [
    { kind: 'rect', x, y, w, h, fill: 'paper', stroke, sw, dash },
    ...(wash ? [{ kind: 'rect', x, y, w, h, fill: wash, stroke, sw, dash }] : []),
    { kind: 'rect', x: x + 10, y: y - 3, w: gap, h: 6, fill: 'surface' },
    { kind: 'text', x: x + 16, y: y + 4, size: 11, weight: 600, track: CAPS, color, lines: [t], max: w - 32 },
  ];
}
