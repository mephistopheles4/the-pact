// The figures' letters. Each figure source returns plain element objects that
// docs/img/build.mts turns into SVG, and writes each line of words out: a line
// too wide for its box fails the render.
//
// Element kinds:
//   rect    { x, y, w, h, fill?, stroke?, sw? }
//   line    { x1, y1, x2, y2, stroke, sw?, dash? }
//   diamond { cx, cy, r, fill?, stroke?, sw? }
//   circle  { cx, cy, r, fill?, stroke?, sw? }
//   path    { d, fill?, stroke?, sw?, dash?, cap? }
//   group   { x, y, s?, els }     els moved to x, y and scaled by s
//   words   { x, y, size, lines, max, face?, color?, anchor?, lh? }
// Colours are token names from tokens.mts. The y of words is the baseline of
// their first line, `max` the width their box gives them, and `lh` the step from
// line to line, needed as soon as there are two.
import { readFileSync } from 'node:fs';

// Vellum's letters as outlines, in thousandths of an em. ADR 0043 names the
// fonts and their versions; their licences are the OFL files beside this one.
// Faces: heading (Archivo 700), prose (Public Sans 400), strong (Public Sans 600).
const LETTERS = JSON.parse(readFileSync(new URL('./letters.json', import.meta.url), 'utf8'));

/** One line in drawn letters: its path, from 0 on the baseline, and its width in px. */
export function drawn(line: string, size: number, face = 'prose') {
  const { glyphs, kern } = LETTERS[face];
  const k = size / 1000;
  const r = (v: number) => String(Math.round(v * 100) / 100);
  let at = 0;
  let d = '';
  const all = [...line];
  all.forEach((c, i) => {
    if (!glyphs[c]) throw new Error(`no drawn letter for "${c}" in ${face}\nNEXT: reword the line with the letters in letters.json, or add the letter from the fonts ADR 0043 names.`);
    const [advance, outline] = glyphs[c];
    const left = at;
    d += outline.replace(/([MLQC])([^MLQCZ]+)/g, (_: string, op: string, nums: string) =>
      op + nums.split(' ').map((v, j) => r(j % 2 ? -v * k : (left + Number(v)) * k)).join(' '));
    at += advance + (kern[c + all[i + 1]] ?? 0);
  });
  return { d, width: at * k };
}
