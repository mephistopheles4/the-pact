# The lenses go back to medium, and the security pair to high

PACT-391. Amends [ADR 0182](0182-subscription-harnesses-build-on-the-flagship-and-the-roles-stay.md): its lens efforts no longer hold. Its roles, `scout`'s pin and its effort clamping stay.

## Decision

| Agent | Before | Now |
| --- | --- | --- |
| `adversarial-lens`, `data-lens` | medium | high |
| `behaviour-lens`, `integrity-lens`, `executability-lens`, `unstated-lens`, `conventions-lens`, `reader-lens` | low | medium |
| `scout` | low | low |

- **One effort per agent, for every harness.** Claude Code and Codex read it from the agent file. Antigravity gets it from the line in its rules that names each agent's model ([ADR 0227](0227-antigravitys-rules-name-its-agents-models.md)).
- **A person's own effort stays.** An effort saved in `config.json` still goes over the default.

## Why

- **The drop was not meant to last.** ADR 0182 lowered the lenses along with the builders to save usage. Its trial compared builders, never reviewers. The owner said the change slipped, and asked for the efforts the lenses had before it.
- **The same model was checking its own work at the same effort.** Since [ADR 0226](0226-each-harness-builds-on-the-model-and-effort-public-data-favours.md), Claude Code builds Quick and Standard work on Opus at low. The lenses ran on Opus at low too.
- **`scout` stays at low.** It searches and gives no verdicts, and the owner spoke only of the reviewers.

## What it costs

Each review uses more of the subscription. How much more has not been measured, and neither has what the higher effort finds.
