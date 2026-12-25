# One Agents panel sets every model and effort

PACT-429, from PACT-384's spec. Scriptorium set models and efforts in four places: Settings, Agents, the Harnesses dialog and the canvas.

## Decision

- **Each model and effort has one control, in the Agents dialog.** The Harnesses dialog, the Models list and the canvas's per-tier efforts are gone. Settings keeps the tiers' names, order and number.
- **A changed effort is written for every app,** as in `executor model, medium (claude: low, codex: medium, antigravity: high)`. An app added later takes the effort before the brackets, the most common one.
- **A tier has a third effort, light,** for a stage that runs on the light model. The rules file's tier table gets the Light column only when a stage uses it or a light effort is set, so every table without one is unchanged.
- **The page starts from the settings on the machine,** and a save keeps each one the person didn't change. Before, a save dropped them, and turned agent identity off. A later save from the same page goes over what its first save found there ([ADR 0241](0241-the-scriptorium-page-sends-its-setup-to-the-agent.md)), so a change undone in between leaves nothing behind. When something else changed the folder's files in between, the save goes over them as they stand, and the save says so.
- **What the page no longer edits, it still keeps:** one agent's model in one app, a tier with no plan, a tier on a model of its own. Each is shown where it applies, with a way to end it. The `models` list is kept too: its models are offered in the menus, and it is edited in `builder.json`.

## Why

A person who changed an effort in one place could find it unchanged in another, and one app's effort could move another's. A value the page can't show must never be lost by a save, since nobody would see it go.

## What it costs

- **An older pact refuses the light effort.** [Rolling back](../install.md#roll-back-to-an-older-version) says what to take out first.
- **A model for one agent in one app is set by hand,** in `config.json`.
- **Cells are longer** once an effort is changed, since each names every app.

## How this was decided

- **2026-12-24.** PACT-154: the page sends its setup, and a script saves it with the same merge ([ADR 0241](0241-the-scriptorium-page-sends-its-setup-to-the-agent.md)).
