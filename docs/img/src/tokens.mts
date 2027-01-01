// The figures' colours, from Vellum's light sheet (tokens.json, themes.sheet).
// Each token is [hex, opacity], so a viewer draws it with no CSS.

const INK = '#14171c';

export const TOKENS = Object.freeze({
  paper: ['#f7f8f5', 1],
  ground: ['#f1f2ee', 1],
  ink: [INK, 1],
  ink80: [INK, 0.8],
  ink55: [INK, 0.55],
  structure: ['#1b5788', 1],
  caution: ['#a1500c', 1],
  normal: ['#1a6d3d', 1],
  deepLine: ['#9fc0d6', 1],
  // Vellum has no tint for a slab: a third of structure or normal in paper, and
  // each slab's side a little darker.
  blue: ['#b1c4d2', 1],
  pine: ['#b0ccba', 1],
  paperSide: ['#d7d8d7', 1],
  blueSide: ['#9bacb9', 1],
  pineSide: ['#9ab3a4', 1],
  glass: ['#1b5788', 0.18],
});
