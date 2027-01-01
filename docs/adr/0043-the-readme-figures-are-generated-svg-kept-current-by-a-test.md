# The README's figures are generated SVG, kept current by a test

The README's two figures, one task's path and the four moves, are light SVG files drawn from one source each in the repo. `docs/img/build.mts` draws each source in `docs/img/src/` twice: a wide file (`path.svg`, `moves.svg`) and a narrow one for a phone (`path-phone.svg`, `moves-phone.svg`). The README picks between them by screen width alone, in a `<picture>` element. A test fails while a committed SVG differs from its source. No test and no rule checks the figures' words against the pact's rules ([ADR 0134](0134-records-are-written-only-when-due-and-the-push-hold-goes.md)).

- **One source, two views.** Each figure is a plain module of shapes and lines of words, with every line written out. Both views take their words and drawings from the same list, so a changed word reaches both.
- **Light only.** The colours are Vellum's light `sheet` tokens (`tokens.mts`), and tints mixed from them. Each SVG paints its own background, so it reads the same on a light and a dark GitHub page.
- **Words are outlines.** A picture on GitHub can't load a font, so the letters are drawn as shapes and every reader sees the same ones. Each line keeps its text in an `aria-label`, so a diff shows a changed word. The generator measures each line from the letters' own widths and fails one too wide for its box.
- **The letters are data.** `docs/img/src/letters.json` holds the outlines, widths and kerning of the printable ASCII characters, curly quotes and the two dashes, so a changed wording needs no font and no font package. They come from the Latin files Vellum ships at commit `8b57614`: Archivo 2.001 at weight 700, and Public Sans 2.001 at weights 400 and 600. Both are under the SIL Open Font License 1.1, whose text and copyright notices are in `OFL-Archivo.txt` and `OFL-PublicSans.txt` beside it. An accented letter, another weight or another face has to be taken from those fonts again.
- **Self-contained.** No text element, style sheet, script, foreign object or outside link.
- **Kept current by a test.** `gates/tests/readme-figures.test.mts`, in the `fast` tier, compares each committed SVG with `render()`'s output and names the command that fixes it.
- **The pencil drawings are pictures, not figures.** The two cartoons, `golden-brown.webp` and `somewhere-cool.webp`, are one image file each for both schemes. They are not generated.

## Why

- **The owner's call.** On #202 the owner chose SVG from one source over image exports, and no test for the words.
- **Exports can't be regenerated or reviewed.** A PNG exported from a design canvas changes as a binary blob. A source in the repo changes as text, renders the same on every run, and anyone with Node can rebuild it.
- **A test is cheaper than discipline, for staleness.** A fast test catches a source edited without a rebuild, which costs nothing to check.
- **A content test would be too brittle for words.** The figures' words are a summary of `pact/rules.md`. A test that matched them against the rules would fail on every rewording of either, and pass a figure that is wrong in a way no pattern names.
- **The wide file is unreadable on a phone.** GitHub shows a figure about 340 px wide there, where its words come out near 6 px.

## Accepted limits

- **The words can drift.** Nothing fails when a rule changes and the figure doesn't. The reviewers are the only guard.
- **Outlines are heavier than text.** Each SVG is 80 to 120 KB before compression, most of it letters.

## How this was decided

- **2026-12-24.** PACT-409: the `AGENTS.md` rule that kept the figures' words true went with ADR 0134, so the page no longer rests on it. The owner had first chosen a rule over a test. The file is renamed to match.
- **2027-01-01.** PACT-518: the README is rewritten, and two figures replace the three on moves, tiers and lenses. Outlines replace text in a system font, which looked different for each reader. Each figure gains a phone file. The owner saw a dark version of both and kept light only.
