# 2026-12-23: Each harness builds on its own model and effort (PACT-376)

A tier's cell can give one harness its own effort in brackets, and the default models and Build efforts follow public data per harness. [ADR 0226](../adr/0226-each-harness-builds-on-the-model-and-effort-public-data-favours.md) gives the figures and the reasons.

**Update Grimoire to 0.328.0 or later before you install this.** An older one can't read the new cells in the default tier table.

- **Models.** `harnesses/known.json`: Claude Code's executor is `opus`; Codex plans and builds on `gpt-6.3-astra` with `gpt-6.2-sol` as `light`; Antigravity's `light` is `gemini-helium-<effort>`.
- **Efforts.** `builder/presets/level-3-full.json`: each Build cell names all three harnesses: Claude Code at `low` for Quick and Standard and `medium` for Thorough and the sensitive route, Codex at `medium` and Antigravity at `high` throughout. The first effort, `medium`, is for a harness the cell doesn't name. The default configuration now sets the `sensitive` key.
- **Gate.** `parseChoice` in `gate/shared.mjs` reads a cell for the renderer, the builder and the page. The `sensitive` key refuses a malformed bracket and a name no harness has. The harness renderer adds one sentence for each harness a table names, and warns on an unknown name. When the install refuses what `config.json` holds, its `NEXT:` line now says to fix that file; a refused block file still gets the general line.
- **Builder.** The page keeps a cell's brackets through an edit, refuses a folder save that names an unknown harness, and drops a removed harness from every cell, undo and redo steps included.
- **Checked by hand.** Grimoire's reader, from its merged branch, gave the same model and effort as the rendered rules for every tier, stage and harness: with the default, with `"base": "default"`, and with a saved table without brackets.

## Record

- `PACT-376`: the issue, its spec document and its comments.
