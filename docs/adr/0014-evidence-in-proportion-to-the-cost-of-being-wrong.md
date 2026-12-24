# Evidence in proportion to the cost of being wrong

A change to an agent or a rule is proved by review and by use. It needs a planted probe only when the owner asks for one by name. Depth is the owner's dial: they may ask for a probe, a security pair read or a closer look on any change, and silence means review and use. [Probes](../../evals/README.md#probes) says how one is run.

Where a miss is expensive or silent, the evidence is a second read or a bad case, not a probe:

- **Work on the sensitive list** is recommended the sensitive route, which offers the security pair ([ADR 0065](0065-lenses-are-offers-and-the-sensitive-route-is-recommended.md)).
- **The gate's code** needs one bad case it is seen to catch for each family of checks a change adds or tightens, as [`AGENTS.md`](../../AGENTS.md) says under "Reviewing a change here".

## Why

- **The old rule spent its heaviest evidence where being wrong is cheap.** When a session misbehaves after a rule change, the usual cost is one wasted session that the owner restarts. #45, #50 and #52 each needed a planted probe with a control. #45's took a design session and two review rounds before the owner stopped it.
- **A security hole does not announce itself** the way a bad session does, so that is where a second read goes.
- **Probabilistic behaviour can't be enumerated.** The owner: "we're never going to find every case out there especially when it comes to AI and how probabilistic it is".
- **Depth is the owner's choice.** Someone can delegate everything, and someone can dig as deep as they like.

Why probes stopped being the proof for the security floor is in [ADR 0045](0045-agent-and-rule-changes-are-proved-by-review-not-by-probe.md).

## How this was decided

- **2026-10-05.** Decided in mephistopheles4/the-pact#67. The first form kept a floor of security changes that needed a planted probe.
- **2026-12-23.** PACT-404: the page still described that floor, and a rule that doubt about it fell to the floor. Both are gone.
