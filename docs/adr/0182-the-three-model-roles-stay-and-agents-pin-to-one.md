# The three model roles stay, and agents pin to one

The pact names models by role: planning, executor and light. `harnesses/known.json` says which model each role is in each harness. The roles stay separate even where two of them are the same model, as planning and executor are in Claude Code and Codex. Which models, and the Build efforts, are in [ADR 0226](0226-each-harness-builds-on-the-model-and-effort-public-data-favours.md).

## The decision

- **Agents pin to roles by the kind of task.** All eight lenses run on `planning`, and `scout` on `light`. Their efforts are in [ADR 0228](0228-the-lenses-go-back-to-medium-and-the-security-pair-to-high.md), and how Antigravity gets both in [ADR 0227](0227-antigravitys-rules-name-its-agents-models.md).
- **Claude Code builds on its planning model, `opus`,** and changes the effort with the tier, not the model.
- **An effort a harness lacks is clamped, not refused.** When a role's model takes its effort in its name (`<effort>`) and an agent asks for a known effort outside the harness's `efforts`, such as `max` on Antigravity, `gates/harness-render.mjs` takes the highest supported effort below it, or the lowest supported one when there is none below. The dry run warns, naming the agent and the clamped effort. A missing or unknown effort still refuses `agent-effort`.

## Why the roles stay

- **What a subscription gives can change.** On flat-rate subscriptions, Opus used far less quota than its API price implies. If that shifts back, moving the executor is a one-line change to `harnesses/known.json`, with no rule or schema edit.
- **Harnesses differ.** Antigravity plans on one model and builds on another.

## Why Claude Code builds on its planning model

- **Subscriptions subsidise it more.** The owner's quota readings, on the 5.5 models, showed Opus costing around 1.3 times Sonnet's quota per token, where API pricing implies 2 times.
- **Thinking tokens dominate.** A mid-tier model at medium or high effort can spend more quota than the flagship at low, and misses more of what sends work back from Test. A paired trial on four grimoire items (PACT-135) found Opus at `low` roughly even with Sonnet at `medium` on quality, 18% cheaper in quota and about a third faster. ADR 0226 sets this beside the public data, which agrees on quality and not on cost.

## What it costs

- **Opus at `low` under-tests hard, sensitive work.** In the paired trial it left a claim without a failing test and used weaker tool paths. So Thorough and the sensitive route build at `medium`, and `integrity-lens` and, on the sensitive route, the security pair review that work.
- **Test runs at the Build effort.** The builder gives a tier one Build effort, and the Test stage takes it. Separating them would need a builder schema change.
- **A clamped effort warns rather than blocks,** so an agent can run in one harness at a lower effort than its file asks for.

## Not taken

- **Merging the roles,** for the reasons above.
- **Moving `integrity-lens`, `conventions-lens` or `reader-lens` to `light`:** every lens keeps the planning model's reasoning.
- **Spawning lenses through headless `agy -p` or `ConversationService`:** both drop Antigravity's own subagent isolation, tool allow-lists and wake-up.
- **An effort per agent per harness:** a model's name has one `<effort>` slot, so it isn't listed once per effort.

## How this was decided

- **2026-12-02.** PACT-135 moved the Claude Code and Antigravity executors onto the planning model and lowered the default Build efforts.
- **2026-12-23.** PACT-408 rewrote the page to say what holds, and renamed its file, which said that subscription harnesses build on the flagship. Antigravity no longer does (ADR 0226), its agents' models moved to its rules (ADR 0227), and the lens efforts went back up (ADR 0228).
