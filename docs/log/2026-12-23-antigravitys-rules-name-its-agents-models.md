# 2026-12-23: Antigravity's rules name its agents' models (PACT-384)

Antigravity's agent files no longer hold a model line, and its rules gain one line that tells a session which model and effort to name for each agent. [ADR 0227](../adr/0227-antigravitys-rules-name-its-agents-models.md) gives the test and the reasons.

- **Descriptions.** `harnesses/known.json`: Antigravity's `agentModels` goes, and `agentModelNames` gives 15 models their display names. `gate/harnesses.mjs` checks the new field and refuses a bad one with `harness-shape`.
- **Renderer.** `gate/harness-render.mjs` leaves a role's model out of an agent file in Antigravity's format and writes the line. It warns for each agent whose model has no display name. A person's own `agentModels` value, or a model named outright, still goes in the file.
- **Builder.** The page's tables and `build.mjs --overview` show the models the line names. The page's note that Antigravity has no effort setting for an agent goes, and a note names the agents that run on the session's model.
- **Going back.** An older installer refuses an entry that holds `agentModelNames`; [the install guide](../install.md#roll-back-to-an-older-version) says to take it out first.

## Record

- `PACT-384`: the issue, its spec document and its comments.
