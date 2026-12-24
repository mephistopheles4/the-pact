# Threat models are boundaries first, and the machine is out of scope

The pact holds one guide to sorting a finding as security, `pact/references/threat-model.md`. The security pair is always handed it, and a session reads it before it sorts a finding as security, writes a guard, or brings the owner a security ruling.

- **The guide's steps:** read the project's threat model; place the finding on a boundary; name the control that holds that boundary against this path; check what gets past against the accepted classes; and bring the owner what is left: a new boundary, a residual no class covers, a removed or weakened control, or a change to the scope or the classes. Any finding that is security after those steps comes too, if it is above `low` or has an open path. Doubt alone never brings one: the reviewer takes a second look, and what stays unclear is an ordinary checkpoint.
- **The machine is out of scope.** What starts and ends on the machine is the machine's, and no finding, unless the project's threat model holds it in scope or it touches the workflow's sensitive-work list.
- **Outside input stays outside.** Where input came from decides, not where it sits: a cloned repo's file, an installed plugin, and what anything on the machine makes from outside input are not the machine's.
- **Each project's threat model lists its boundaries first,** then its accepted classes. [ADR 0132](0132-the-threat-model-holds-accepted-threat-classes.md) says why it holds classes. A class is one sentence of at most 40 words, as [`CONTEXT.md`](../../CONTEXT.md) defines it.
- **The security lenses' first step** reads the guide, so its machine exception reaches them.

[ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md) says what trusting the machine means for the pact's own guards.

## Why

Security rulings kept coming back to the owner because the rules said what to fear, not which control already holds each boundary.

The owner's words, in chat with the session leading the work: "anything inside the machine or processed by the machine is the machine's problem", and "I think that updating the threat model is probably not going to be enough ... we need a piece that explains to agents how the threat model works and how to work with the boundaries."

## What was weighed

- **Rewrite the threat models only.** Rejected: the boundaries already existed and sessions still proposed them again, so the gap is how a session works with them.
- **Put the guide in the rules file.** Rejected at the time to keep that file inside its word budget. The budget is gone; what holds is that every session loads the file, and only one that sorts a security finding needs the guide.
- **Guard the machine too.** Rejected: nothing on the owner's computer is outside it, and the machine's own controls (account isolation, disk encryption, antivirus) hold it.

Nothing measures whether the guide changes behaviour; that gap is noted, and no measure is built.

## How this was decided

- **2026-11-12.** #542 and #543, with the threat models rewritten in #544 and its sibling repos' tickets.
- **2026-12-23.** PACT-403: the page points at the guide's own file. It drops the cap of 3,000 words on a threat model, whose test PACT-114 cut (2026-11-26); the owner had asked for the cap because "a lot of them avoid reading it when it becomes too large". It also drops the rule on publishing a weakness in someone else's software, which left the pact's text with PACT-42 (2026-11-22), and the protected set. Its file is renamed to match.
- **2026-12-24.** PACT-434: a finding someone is only unsure about no longer goes to the owner, on the owner's word. Confirmed findings keep their rule.
