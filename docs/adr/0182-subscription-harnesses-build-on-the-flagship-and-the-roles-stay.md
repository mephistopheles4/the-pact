# Subscription harnesses build on the flagship, and the roles stay

Amended by [ADR 0226](0226-each-harness-builds-on-the-model-and-effort-public-data-favours.md): for Codex and Antigravity, the executor models and default Build efforts below no longer hold, nor does Antigravity's `light`. Claude Code's do. Amended by [ADR 0227](0227-antigravitys-rules-name-its-agents-models.md): Antigravity's `agentModels` no longer hold. Amended by [ADR 0228](0228-the-lenses-go-back-to-medium-and-the-security-pair-to-high.md): the lens efforts no longer hold.

On Claude Code and Antigravity the pact runs on flat-rate subscriptions, not metered API prices. PACT-135 moves their executor onto the planning model and lowers default Build efforts (`low` for Quick and Standard, `medium` for Thorough and sensitive). The planning, executor and light roles stay separate.

## The decision

- **The executor is the flagship.** In `harnesses/known.json`, Claude's executor is `opus`, as its planner is. Antigravity's is `gemini-4-neon-<effort>`, as its planner is, with `light` set to `gemini-4-hydrogen-low`. Codex already uses one model (`gpt-6.2-sol`) for both.
- **Effort, not model, scales with the tier.** In the default configuration (`builder/presets/level-3-full.json`): Quick and Standard build at `low`, Thorough and the sensitive route at `medium`. Planning keeps `low`, `medium` and `high`.
- **Agents pin to roles by task kind.** All eight lenses run on `planning`: the security pair (`adversarial-lens`, `data-lens`) at `medium` effort, and the six regular lenses (`behaviour-lens`, `integrity-lens`, `executability-lens`, `unstated-lens`, `conventions-lens`, `reader-lens`) at `low` effort. `scout` stays on `light` at `low` effort.
- **Antigravity keeps `agentModels` at `inherit` and `flash`.** Live smoke testing on `agy 1.5.21` confirmed that Antigravity's agent loader (`~/.gemini/config/agents/*.md`) accepts only tier aliases (`inherit`, `flash_lite`, `flash`, `pro`) and silently drops files naming literal slugs such as `gemini-4-neon-low`. Setting `"agentModels": { "*": "inherit", "scout": "flash" }` lets all lenses inherit the parent Neon session model and effort instead of forcing `flash` (`gemini-4-hydrogen-tiered-high`) or `pro` (`gemini-4-hydrogen-tiered-xhigh`), while keeping `scout` lightweight.
- **Unsupported valid agent efforts clamp instead of refusing.** When a harness maps a role to a `<effort>` slug and an agent asks for a known effort that the harness's `efforts` list does not include (such as `max` on Antigravity's `['low', 'medium', 'high', 'xhigh']`), `gate/harness-render.mjs` clamps to a supported effort — down to the highest supported effort not above the request, or up to the lowest supported effort when below it — and emits a dry-run warning rather than refusing (`agent-effort`). Missing or unrecognised efforts still refuse `agent-effort`.

## Why the executor moves

- **Subscriptions subsidise the flagship more.** Per API dollar, the owner's quota readings show Sonnet draining roughly 1.55 times more weekly quota than Opus, so per token Opus costs around 1.3 times Sonnet's quota rather than the 2 times API pricing implies. Gemini's quota multipliers point the same way for Neon over Hydrogen.
- **Thinking tokens dominate.** A mid-tier model at medium or high effort spends more quota than the flagship at low effort, and misses more of what sends work back from Test. A paired trial on four grimoire items (recorded on PACT-135) found Opus at `low` roughly even with Sonnet at `medium` on quality, 18% cheaper in quota and about a third faster.

## Why the roles stay

- **The subsidy is a pricing choice that can change.** If subscription pricing shifts back, moving the executor is a one-line change to `harnesses/known.json`, with no rule or schema edit.
- **Metered surfaces keep the API gap.** GitHub Actions CI bills at API rates, so `.github/workflows/claude.yml` stays on `claude-sonnet-5-5`. (That workflow is retired by [ADR 0213](0213-the-claude-workflow-is-retired.md).)
- **Codex already shares one model** across both roles and keeps all three role names intact.

## What it costs

- **Opus at `low` under-tests hard, sensitive work.** In the paired trial it left a claim without a failing test and used weaker tool paths. The security pair (at `medium`) and `integrity-lens` still review that work.
- **Test runs at the Build effort.** The builder gives a tier one Build effort, and the Test stage takes it, so Thorough's Test runs at `medium`. Separating Test effort would require a builder schema change.
- **Valid out-of-range agent efforts warn rather than block.** A user setting `effort: max` for Claude Code no longer hits an `agent-effort` refusal when also rendering an Antigravity harness with `<effort>` models; the dry-run warning names the agent and clamped effort without printing any configured model name. Amends spec 0008 D5's `agent-effort` condition for known efforts outside `efforts`.

## Not taken

- **Merging the roles,** for the reasons above.
- **Dropping `agentModels` on Antigravity:** rejected after the `agy 1.5.21` smoke probe showed agent files with literal slugs fail to load.
- **Moving `integrity-lens`, `conventions-lens`, or `reader-lens` to `light`:** kept on `planning` at `low` so reasoning quality stays on the flagship model across every lens.
- **Spawning lenses via headless `agy -p` or `ConversationService`:** rejected because both drop native nested subagent isolation, tool allowlists, and reactive wakeup.
- **Bringing back per-harness tier efforts** (`tierEfforts`): the existing `models` and `<effort>` slot carry the change.
- **An effort per agent per harness:** rejected. A model's name has one `<effort>` slot, so it isn't listed once per effort.
