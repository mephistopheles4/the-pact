# The rules load by situation, and a session follows its lead

PACT-382. Amends [0101](0101-every-lens-runs-in-a-pair-and-a-cost-can-limit-the-review.md) (the security pair, required lenses and a typed skill's lenses don't count toward Lens pairs) and [0147](0147-review-rounds-stop-at-two-a-stage.md) (reopening a stage is a checkpoint, once). It replaced ADR 0128, under which the pact named no lead.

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

The pact once left messages between sessions to the harness (ADRs 0055 and 0128). Claude Code treats a message sent in from another session as a teammate's request, never the owner's consent. It covers no start or resume prompt, which auto mode can read as the owner's own ask, and no file. Whether it covers messages sent through the desktop session tool is not known. And it says nothing about whose answer settles a question.

Separate source files were rejected: Brigade reads the tier table from the installed copy of the source. Importing the work file, or a skill per situation, would load it at every start or leave the routing to each harness.

## The cost

A session may not read a file it should, so what must hold everywhere stays in the rules file. A misled lead reaches all its members.

## How this was decided

- **2026-12-23.** PACT-404: what Claude Code covers between sessions moved here from ADR 0055, and from ADR 0128, which is deleted.
