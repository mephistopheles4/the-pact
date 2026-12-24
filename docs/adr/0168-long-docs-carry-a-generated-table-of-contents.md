# Long reference docs carry a generated table of contents

In this repo, each tracked Markdown reference doc of over 100 lines, not counting its table, carries a table of contents. The table sits between `<!-- toc -->` and `<!-- /toc -->`, just before the doc's first H2. `docs/toc/toc.mjs` writes it from the doc's H2 and H3 headings and links each by its GitHub anchor.

- **Left out:** `docs/log/`, `docs/adr/` and `gates/tests/fixtures/`; the files sessions load whole, which are the rules file (`pact/rules.md`), `AGENTS.md`, `pact/agents/` and `pact/commands/`; and `README.md`, written for people.
- **A heading change** in a covered doc needs `node docs/toc/toc.mjs` in the same change.
- **CI checks it.** The `gate` job runs `docs/toc/toc.mjs --check`, which fails on a missing or stale table, and on a table in a file that isn't covered. The Markdown lint's MD051 checks each link to an anchor in the same file. Links into another file's anchors are not checked.
- **This is this repo's own choice.** It sets no rule for other repos, and the pact text carries none.

## Why

- **The source.** Anthropic's [Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) (read 2026-11-23): "For reference files longer than 100 lines, include a table of contents at the top. This ensures Claude can see the full scope of available information even when previewing with partial reads." It gives the reason: Claude "might use commands such as `head -100` to preview content rather than reading entire files." That is the only threshold the sources give, and no published evaluation stands behind it.
- **Files loaded whole don't get a partial preview.** Claude Code [loads each CLAUDE.md and its imports whole](https://code.claude.com/docs/en/memory) (read 2026-11-23), and a triggered skill's SKILL.md is read whole. The stated reason doesn't apply to them, and a table there would cost every session context.
- **Docs for people.** The sources are silent on them, so this leans to less. GitHub renders its own outline for a README.
- **Generated, so it never drifts.** A table written by hand goes stale with the first renamed heading. The check catches that in CI, and the script fixes it.

## Other repos take a copy by choice

How a repo takes a copy, and which have one, is in [the reference](../reference.md#repos-that-vendor-docstoctocmjs).

- **Each repo commits its own copy and a small config.** Nothing fetches across repos. A copy brings only the five packages the script loads, from the repo's own dev packages or from a small list beside the script. The cost is that a copy can fall behind.
- **A copy with no config exits 2.** Otherwise a deleted config would fall back to this repo's exclusions and could write a table into, say, a SKILL.md.

## Not chosen

- **Every file over 100 lines, including those loaded whole:** see Why. Adding one back is one line in `EXCLUDED`.
- **A rule in the pact text or for every repo.** The owner: "Please don't overcorrect this as if it's a blanket rule".
- **A table in SKILL.md bodies,** which are loaded whole.
- **A check across repos for a copy that fell behind,** and an anchor check in the copies.

## How this was decided

- **2026-11-23.** PACT-78, standard tier. PACT-84 let other repos take a copy.
- **2026-11-26.** PACT-114 cut the gate test that checked the tables.
- **2026-12-19.** PACT-316 put the check of tables and anchors in CI.
- **2026-12-23.** PACT-406 rewrote the page to say what holds.
- **2026-12-24.** PACT-457 moved the script to `docs/toc/` and gave it its own package list, so a copy no longer needs all of `pact/deps`.
