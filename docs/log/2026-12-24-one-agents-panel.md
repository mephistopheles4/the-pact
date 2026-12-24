# One Agents panel, and a light effort

PACT-429. [ADR 0237](../adr/0237-one-agents-panel-sets-every-model-and-effort.md) holds the decision.

- **Scriptorium:** the Agents dialog sets each app's models and efforts; the Harnesses dialog is gone; Settings is shorter, and starts from the settings on the machine.
- **The renderer** (`gates/harness-render.mjs`) reads a tier table with a Light column, and each app's effort in it.
- **The tier table** (`builder/parts.mjs`) gets the Light column only when a stage runs on the light model or a light effort is set. The default has neither, so the rules file is the same as before.
- **`builder.json`** gets a `skills` list only when the page has skills or the file had a list of its own. Before, a workflow stage's skills counted as that list, and a save added an empty one.

**Rolling back:** take out what [Roll back to an older version](../install.md#roll-back-to-an-older-version) names, then revert the merge commit and install.

## Record

- PACT-429: the decisions, the review round and the Test record.
