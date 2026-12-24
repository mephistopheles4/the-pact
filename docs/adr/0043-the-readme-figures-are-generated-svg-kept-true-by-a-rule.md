# The README's figures are generated SVG, kept current by a test

The README's three explanation figures (four moves, process tiers, review lenses) are light cotton-vellum SVG files generated from one source each in the repo. `docs/img/build.mts` renders each source in `docs/img/src/` as a single light SVG (`fig-01-moves.svg`, `fig-02-tiers.svg`, `fig-03-lenses.svg`), and the README embeds each directly without a `<picture>` dark switch. A test fails while a committed SVG differs from its source. No test and no rule checks the figures' words against the pact's rules ([ADR 0134](0134-records-are-written-only-when-due-and-the-push-hold-goes.md)).

- **One source, light-only Vellum sheet.** Each figure is a plain JavaScript module of boxes, lines and text, with every text line written out. The colours are Vellum light `sheet` tokens (`tokens.mts`), each a hex value and an opacity.
- **Text stays text.** The SVGs use `<text>` in one monospace stack (`Chivo Mono` first), with no font embedded, so a diff shows a changed word. The generator measures each line at its widest, 0.6 em a character plus 15% slack plus its letter spacing, and fails a line too wide for its box.
- **Self-contained.** No style sheet, script, foreign object or outside link. Each SVG paints its own light cotton-vellum frame (`#f7f8f5` / `#f1f2ee`) so it stays high-contrast and readable on both light and dark GitHub pages.
- **Kept current by a test.** `gates/tests/readme-figures.test.mts`, in the `fast` tier, compares each committed SVG with `render()`'s output and names the command that fixes it. It also checks that every image the README shows exists.
- **The hero is a picture, not a figure.** The illustration at the top is one image file for both schemes, kept on its own light paper in dark mode. It is not generated.

## Why

- **The owner's call.** On #202 the owner chose SVG from one source over image exports, and no test for the words.
- **Exports can't be regenerated or reviewed.** A PNG exported from a design canvas changes as a binary blob. A source in the repo changes as text, renders the same on every run, and anyone with Node can rebuild it.
- **A test is cheaper than discipline, for staleness.** ADR 0038 weighed this for the cloud copy. Here too a fast test catches a source edited without a rebuild, which costs nothing to check.
- **A content test would be too brittle for words.** The figures' words are a summary of `pact/rules.md`. A test that matched them against the rules would fail on every rewording of either, and pass a figure that is wrong in a way no pattern names.

## Accepted limits

- **The words can drift.** Nothing fails when a rule changes and the figure doesn't. The reviewers are the only guard.
- **The font varies by reader.** Chivo Mono shows only where it is installed; elsewhere the system's monospace face does. The 15% slack keeps every line inside its box in the faces the stack names, not in every face a reader could set.

## How this was decided

- **2026-12-24.** PACT-409: the `AGENTS.md` rule that kept the figures' words true went with ADR 0134, so the page no longer rests on it. The owner had first chosen a rule over a test.
