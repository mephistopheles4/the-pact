# The rules load by situation, and a session follows its lead

PACT-382. Replaces [0055](0055-the-pact-is-silent-on-messages-between-sessions.md)'s D6, and the part of its D1 that adds no rule about messages; D2 to D5 hold. Amends [0101](0101-every-lens-runs-in-a-pair-and-a-cost-can-limit-the-review.md) (the security pair, required lenses and a typed skill's lenses don't count toward Lens pairs), [0128](0128-the-pact-names-no-lead-session-and-keeps-chat-only-where-it-closes-a-gap.md) (the pact names a lead again, and a lead can pass on the owner's word), [0147](0147-review-rounds-stop-at-two-a-stage.md) (reopening a stage is a checkpoint, once) and [0165](0165-every-checkpoint-is-one-kind.md) (the pact adds stops of its own again).

## Decision

- **One source, cut when installed.** `pact/rules.md` holds one `<!-- pact:work -->` line. What stands above it is each harness's rules file, loaded in every session; what stands below installs as `~/.pact/work.md`.
- **One table routes.** The rules file's "Where to go next" names what to read per situation. A question reads nothing more.
- **Who leads.** A session answers to the owner, to the session that started it or one that session hands over to, or to one the owner put in charge. A lead's answer settles a checkpoint and is logged as the lead's.
- **The rules add few stops:** a question to whoever leads, and a step kept for the owner.
- **Each question has one home.** Another text may name a checkpoint, and never says who decides it or that it waits. The playbooks, `posting.md` and the cost limits lose their copies.
- **Judgment first.** A rule that would defeat its purpose is not followed, and the session says which and why.
- **A missing file stops nothing.** The session says so and goes on.
- **The security pair, a repository's required lenses and a typed skill's lenses don't count toward a limit.**

## Why

Rules for posting, reviewing and tiers loaded in every session and contradicted each other, and sessions followed the most concrete one. A member also sat waiting for the owner after its lead had answered, because neither the pact nor the lead's skill said its answer counts.

Separate source files were rejected: Brigade reads the tier table from the installed copy of the source. Importing the work file, or a skill per situation, would load it at every start or leave the routing to each harness.

## The cost

A session may not read a file it should, so what must hold everywhere stays in the rules file. A misled lead reaches all its members.
