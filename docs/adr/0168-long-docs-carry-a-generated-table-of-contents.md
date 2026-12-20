# Long reference docs carry a generated table of contents

**No longer true below:** `gate/tests/toc.test.mjs` was cut in PACT-114, so no gate test catches a missing or stale table, or a broken anchor. Since PACT-316, CI's `gate` job runs `docs/toc.mjs --check` and the Markdown lint's MD051, which catch both.

PACT-78, standard tier. It amends [0153](0153-the-agent-facing-docs-keep-no-history-and-a-word-budget.md): a doc's word budget now counts the doc without its table of contents.

## Decision

In this repo, each tracked Markdown reference doc of over 100 lines, not counting its table, carries a table of contents. The table sits between `<!-- toc -->` and `<!-- /toc -->`, just before the doc's first H2. `docs/toc.mjs` writes it from the doc's H2 and H3 headings and links each heading by its GitHub anchor. `gate/tests/toc.test.mjs` fails while a table is missing or stale, and while a file that isn't covered holds one. The word budgets and the threat model's cap count each doc without its table.

Left out: `docs/log/`, `docs/adr/` and `gate/tests/fixtures/`. Also left out are the files sessions load whole: the rules file (`claude/CLAUDE.md`) with its cloud copy, `AGENTS.md` (which `CLAUDE.md` imports), `claude/agents/` and `claude/commands/`. And `README.md`, written for people.

This is this repo's own choice. It sets no rule for other repos, and the pact text carries none.

## Why

- **The source.** Anthropic's [Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) (read 2026-11-23): "For reference files longer than 100 lines, include a table of contents at the top. This ensures Claude can see the full scope of available information even when previewing with partial reads." It gives the reason: Claude "might use commands such as `head -100` to preview content rather than reading entire files." That is the only threshold the sources give, and no published evaluation stands behind it.
- **Files loaded whole don't get a partial preview.** Claude Code [loads each CLAUDE.md and its imports whole](https://code.claude.com/docs/en/memory) (read 2026-11-23), and a triggered skill's SKILL.md is read whole. The stated reason doesn't apply to them, and a table there would cost every session context.
- **Docs for people.** The sources are silent on them, so this leans to less. GitHub renders its own outline for a README.
- **Generated, so it never drifts.** A table written by hand goes stale with the first renamed heading. The check catches that in CI, and the script fixes it.

## What it constrains

- A heading change in a covered doc needs `node docs/toc.mjs` in the same change.
- Anchors follow GitHub's rules as `docs/toc.mjs` computes them. CI's `gate` job runs `docs/toc.mjs --check` on each covered doc's own table, and the Markdown lint's MD051 checks each in-file `#anchor` link (PACT-316). Links into another file's anchors are not checked.

## What was weighed

- **Every file over 100 lines, including those loaded whole.** Not taken: see Why. Adding one back is one line in `EXCLUDED`.
- **The table inside the word budgets.** Not taken: the issue asked for the table to be left out, so a long doc isn't pushed to cut text to fit its own table.

## Added from spec 0004: other repos take a copy by choice

PACT-84. The spec file is gone (PACT-269); these are its reasons. How a repo takes a copy is in [the reference](../reference.md#repos-that-vendor-docstocmjs).

- **Each repo commits its own copy and a small config.** Nothing fetches across repos, so its check runs offline. The cost is that a copy can fall behind.
- **A copy with no config exits 2.** Otherwise a deleted config would fall back to this repo's exclusions and could write a table into, say, a SKILL.md.
- **Rejected:** a rule in the pact text or for every repo (the owner: "Please don't overcorrect this as if it's a blanket rule"); a table in SKILL.md bodies, which are loaded whole; a drift check across repos; an anchor check in the copies.
