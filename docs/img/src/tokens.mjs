// Light-only cotton vellum palette copied from Vellum's tokens.json
// (themes.sheet). Each token is [hex, opacity] so SVG 1.1 viewers draw it
// reliably with zero CSS dependencies.

const INK = '#14171c';

export const TOKENS = Object.freeze({
  paper: ['#f7f8f5', 1],
  ground: ['#f1f2ee', 1],
  surface: ['#fdfdfb', 1],
  paperTech: ['#eaf0f6', 1],
  ink: [INK, 1],
  ink80: [INK, 0.8],
  ink70: [INK, 0.7],
  ink55: [INK, 0.55],
  ink30: [INK, 0.3],
  ink12: [INK, 0.12],
  grid: [INK, 0.18],
  shadow: [INK, 0.08],
  structure: ['#1b5788', 1],
  caution: ['#a1500c', 1],
  normal: ['#1a6d3d', 1],
  deep: ['#0d2636', 1],
  deepInk: ['#d8e8ee', 1],
  washStructure: ['#1b5788', 0.07],
  washCaution: ['#a1500c', 0.07],
  washNormal: ['#1a6d3d', 0.07],
});
