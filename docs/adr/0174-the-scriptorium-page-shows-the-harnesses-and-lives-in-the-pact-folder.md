# The Scriptorium page shows the harnesses, from the pact folder

Amends [ADR 0171](0171-the-scriptorium-page-has-a-fixed-path.md) (spec 0007 S11). The fixed page path is `~/.pact/scriptorium.html`; no environment variable moves it. 0171's refusals stand, read for the pact folder: only that path is let in, as a plain file, replaced by a rename; `--out` keeps every refusal; the clone, builder-file and git-work-tree refusals hold.

## What changed

- **The bootstrap writes it before any install.** Its builder choice runs the clone's `build.mts`, on `~/.pact/builder.json` when there is one, else the example file, and installs nothing.
- **The Agents dialog holds the harnesses,** shown as apps. Each one's place in the install list and three models, a form for a harness of the person's own, and, read only, the rules, agents, commands and skills each would receive.
- **The page runs the installer's harness code.** The page's script imports `gates/harnesses.mts` and `gates/harness-render.mts`, and the build bundles them ([ADR 0218](0218-the-scriptorium-page-script-is-bundled-with-esbuild-wasm.md)), so the page chooses, checks and renders as the install does. A test holds what the page shows to what the renderer writes.
- **The builder kit grows.** It gains `gates/install-core.mts`, `gates/harnesses.mts`, `gates/harness-render.mts` and `harnesses/known.json`.
- **The builder reads the machine only when it writes the fixed-path page.** It reads `config.json`'s `harnesses`, `settings`, `agents`, `commands`, `commandsOff`, `tools` and `decision-model`, the harness ids in `install.json`, and which detect folders exist. Own-harness paths go in as `~/` paths. What the install would refuse is a finding naming its rule, never the file's text. For the committed page and an `--out` page it reads none of it.
- **A save keeps `harnesses`.** It applies each change made on the page, a harness taken in or out, one model, one harness added or removed, over what the folder's `config.json` holds.

## Why

- **The page must not drift from the install.** A second renderer written for the page would show text the install does not write.
- **The rows need the machine.** "The harnesses the dry run would see" depends on folders and a record the page, opened from disk, cannot read.

## What it costs

- **The install core is now installed, into the kit.** It runs nothing on import, but it is a file under the home folder that the kit's builder imports. The copy-set check still lets a gate file install only into the kit.
- **The page holds more of the pact folder.** Harness descriptions and model names, which may name a provider account or project, sit in the page in plain text beside `config.json`, which already holds them. The page stays on the machine, which the threat model's scope leaves out.
- **The view is not the install.** The line naming the configuration is a placeholder, since only the install computes its fingerprint; settings keys, hooks, tools and the review procedure are not shown. The install stays the authority on what a save installs.

## The page guides a new reader (2026-12-01, PACT-143)

This gathers the reasons of [spec 0021](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0021-scriptorium-visual-guidance.md), which the repo no longer holds (PACT-269). How the page works is in [Scriptorium](../scriptorium.md).

- **The Inspect panel does one thing.** It shows the selected node. Whole-page lists, the skills among them, open in a dialog, like Settings and Agents.
- **The step-by-step reading sits beside the table, under the canvas.**
- **Dismissing the short guide lasts until a reload.** The page's own script writes nothing to browser storage.

**Not chosen:**

- **A Preview button and dialog.** It would repeat the run button beside it.
- **Skills as a tab of the Inspect panel.** Clicking a node switched tabs under the reader.
- **Remembering the dismissal across reloads.** It would need browser storage.

## How this was decided

- **2026-12-24.** PACT-429: the Harnesses dialog's controls moved into Agents, and the page also reads the saved settings, so a save no longer drops them ([ADR 0237](0237-one-agents-panel-sets-every-model-and-effort.md)).
- **2026-12-24.** PACT-409: the build bundles the harness code, as ADR 0218 set, instead of copying it.
- **2026-12-24.** PACT-154: the page sends its setup to the agent, and a script saves it ([ADR 0240](0240-the-scriptorium-page-sends-its-setup-to-the-agent.md)).
