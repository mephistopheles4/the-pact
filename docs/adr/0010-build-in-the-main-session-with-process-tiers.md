# Build in the main session, and choose the work's tier up front

Builds run in a main session the owner can watch. The pact ships no agent that builds: its agents are the lenses and `scout`, which read, run checks and report. Every piece of work has a tier, picked at the start, that says how much checking it needs. The tier is not the model's effort setting.

The tiers are quick, standard and thorough by default. [`pact/rules.md`](../../pact/rules.md), under "How much checking", says what each one fits, and each workflow file's stage table says what each sets per stage. In this repo the tier is also a `tier:*` label on the issue ([triage labels](../agents/triage-labels.md)). Work on the sensitive list is recommended the thorough tier, as [ADR 0065](0065-lenses-are-offers-and-the-sensitive-route-is-recommended.md) says.

A session opened on an approved spec or ticket starts building, with no hand-off first, and ends with the Test stage in the same session.

## Why

- **The human stays above the loop.** The owner owns the work and is satisfied with their understanding of it. Sometimes they don't want to understand a piece of work, and that is fine too. So the pact offers depth and never forces it.
- **The owner could not see or stop a build.** A builder subagent worked for up to an hour in a context the owner never saw. In #11's probes every builder run either hid its work or stalled on a permission it could not ask for, and each cost a relay and two checks. About half of the build rules existed only because a subagent cannot reach the owner.
- **Reading agents keep their value.** It comes from a fresh context that did not build the thing. A build session that ends with lenses still has that independence, so a separate verify session would add a hand-off and no independence.
- **The pact could not tell how much rigour work needed.** It had two levels, "fits in one sentence" or everything. "Build this issue" did not say which, and one session guessed from an approved ticket that the work was nearly done, and skipped the planning.

## How this was decided

- **2026-09-29.** Raised by the owner while probing the hand-over-the-trigger work (#11). Specified in mephistopheles4/the-pact#12. It replaced ADR 0004 and ADR 0005, which governed hand-offs to builders.
- **2026-09-30.** #14 dropped the builders and #15 wrote the tiers.
- **2026-12-23.** PACT-404: the page still named the four old reviewers, a risk floor that forced the thorough tier, a first line that checked the session's model and effort, and security builds on Opus at high. None of those hold.
