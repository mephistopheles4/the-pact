# Effort follows the tier

Each tier has one effort for planning and one for building, and the sensitive route has its own pair. A build cell may give one harness an effort of its own. The values are in the tier table in [`pact/rules.md`](../../pact/rules.md), under "How much checking", and the reasons for today's are in [ADR 0226](0226-each-harness-builds-on-the-model-and-effort-public-data-favours.md). An agent's effort doesn't follow the tier: each agent file sets its own ([ADR 0228](0228-the-lenses-go-back-to-medium-and-the-security-pair-to-high.md)).

A session takes the effort it was started at as given.

## Why

- **High by habit cost more than it bought.** #35 took seven spec rounds at high that more reasoning did not shorten, while #31 and the #168 research at medium were clean.
- **Changing effort keeps the prompt cache** ([ADR 0011](0011-one-model-per-session.md)), so an effort can move without the cost of a model switch.
- **Copy, don't choose.** A table a session copies from leaves no effort to argue over on each piece of work.
- **Reversible.** The values are defaults a person can change in their configuration, and they can go back up.

## How this was decided

- **2026-10-04.** Decided in mephistopheles4/the-pact#50 and built there.
- **2026-12-23.** PACT-408: the page held a table of its own, with Sonnet building and security builds on Opus at high, and rules on `xhigh`, on a reason for any other value, and on raising a tier after failed builds. The values moved to ADR 0226, and the pact no longer has those rules.
