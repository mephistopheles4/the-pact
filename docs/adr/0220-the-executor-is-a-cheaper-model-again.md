# The executor is a cheaper model again, and every tier builds at medium

Amended by [ADR 0226](0226-each-harness-builds-on-the-model-and-effort-public-data-favours.md): the Claude Code executor, the Codex models, Antigravity's `light` and the one Build effort for every harness no longer hold. Amended by [ADR 0227](0227-antigravitys-rules-name-its-agents-models.md): on Antigravity, `scout` leaves `flash` and a lens no longer inherits its session's model.

Amends [ADR 0182](0182-subscription-harnesses-build-on-the-flagship-and-the-roles-stay.md): its executor models, its Antigravity `light` model and its default Build efforts no longer hold. Its roles, lens pins, `agentModels` and effort clamping stay.

## Decision

- **Claude Code.** Planning stays `opus`, the executor becomes `sonnet`, and `light` stays `haiku`. The names follow the newest model, which is 5.6 from Claude Code 2.1.354 on; an older Claude Code gives 5.5.
- **Antigravity.** The executor becomes `gemini-helium-<effort>` and `light` becomes `gemini-helium-low`. Planning stays `gemini-4-neon-<effort>`.
- **Codex** keeps its models.
- **Build effort.** Every tier builds at `medium` in the default configuration. The tier table is shared, so this holds on all three harnesses.
- **`scout` stays on `flash`.** An Antigravity agent file takes only tier aliases, so it can't name Helium. `agy 1.6.1` ran `scout`'s `flash` on `gemini-4-hydrogen-tiered-high`.

## Why

The owner asked for Opus and Sonnet as the pact's defaults with the 5.6 models, and for Helium as the builder. ADR 0182's measurements were made on the 5.5 models, and the owner set them aside.

Neon planning, Helium for `light` and the Build effort are picks of the lead session that briefed this change. The owner accepted the effort for their own machine.

- **Effort.** On FrontierCode 2.0, Sonnet 5.6 scores 47% at medium for $0.59 a run, and 42% at low for $0.48.
- **Helium.** It came out on 2026-12-18 at Hydrogen's price, and secondary sources give it 55 on Artificial Analysis's index against Hydrogen's 50. Google's own post was not read.

These figures are as PACT-366 records them; this change did not check them again. PACT-365 trials the new models and may change the efforts.

## What it costs

- A Quick or Standard build spends more at `medium` than at `low`, in Codex and Antigravity too, where no figure for the gain was taken.
- `scout` runs on a different model from the other light work on Antigravity.
- On Antigravity a lens inherits its session's model. ADR 0182 chose that so lenses ran on Neon, which planner and builder then shared. Now a lens started from a session on Helium runs on Helium, the security pair included. An agent file can't name Neon; start the lenses from a Neon session to keep them on the planning model.
