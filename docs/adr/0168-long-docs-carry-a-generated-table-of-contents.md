# Long reference docs carry a generated table of contents

In this repo, each tracked Markdown reference doc of over 100 lines, not counting its table, carries a table of contents. The table sits between `<!-- toc -->` and `<!-- /toc -->`, just before the doc's first H2. `docs/toc.mjs` writes it from the doc's H2 and H3 headings and links each by its GitHub anchor.

- **Left out:** `docs/log/`, `docs/adr/` and `gates/tests/fixtures/`; the files sessions load whole, which are the rules file (`pact/rules.md`), `AGENTS.md`, `pact/agents/`, `pact/commands/` and `pact/workflows/`; `README.md`, written for people; and `CHANGELOG.md`.
- **A heading change** in a covered doc needs `node docs/toc.mjs` in the same change.
- **CI checks it.** The `gate` job runs `docs/toc.mjs --check`, which fails on a missing or stale table, and on a table in a file that isn't covered. The Markdown lint's MD051 checks each link to an anchor in the same file. Links into another file's anchors are not checked.
- **This is this repo's own choice.** It sets no rule for other repos, and the pact text carries none.

## Why

- **The source.** Anthropic's [Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) (read 2026-11-23): "For reference files longer than 100 lines, include a table of contents at the top. This ensures Claude can see the full scope of available information even when previewing with partial reads." It gives the reason: Claude "might use commands such as `head -100` to preview content rather than reading entire files." That is the only threshold the sources give, and no published evaluation stands behind it.
- **Files loaded whole don't get a partial preview.** Claude Code [loads each CLAUDE.md and its imports whole](https://code.claude.com/docs/en/memory) (read 2026-11-23), and a triggered skill's SKILL.md is read whole. The stated reason doesn't apply to them, and a table there would cost every session context.
- **Docs for people.** The sources are silent on them, so this leans to less. GitHub renders its own outline for a README.
- **Generated, so it never drifts.** A table written by hand goes stale with the first renamed heading. The check catches that in CI, and the script fixes it.

## Not chosen

- **Every file over 100 lines, including those loaded whole:** see Why. Adding one back is one line in `docs/toc.config.json`.
- **A rule in the pact text or for every repo.** The owner: "Please don't overcorrect this as if it's a blanket rule".
- **A table in SKILL.md bodies,** which are loaded whole.
- **Handing the script out to other repos.** The check is a test of one repo's own docs, so each repo owns its own.

## How this was decided

- **2026-11-23.** PACT-78, standard tier. PACT-84 let other repos take a copy.
- **2026-11-26.** PACT-114 cut the gate test that checked the tables.
- **2026-12-19.** PACT-316 put the check of tables and anchors in CI.
- **2026-12-23.** PACT-406 rewrote the page to say what holds.
- **2026-12-24.** PACT-457: the owner decided that each repo owns its own check. The list of repos with a copy, the copying steps and the script's code for copies went.
- **2026-12-30.** PACT-513: the playbooks are left out, once one passed 100 lines. A session reads its playbook whole, and each must equal what the builder compiles.
