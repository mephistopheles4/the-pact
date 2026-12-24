# The moves are the owner's practices, and the pact leans on judgment

The rules file, [`pact/rules.md`](../../pact/rules.md), states the owner's practices once, and how the agent helps with them. It leans on judgment: no check judges its wording. A session that finds a rule would defeat its purpose says so and doesn't follow it, except a step kept for the owner and the rules on secrets, personal details and whose words or code to trust.

- **The moves:** sense the work, think before doing, checkpoint the seams, stay the owner. They are the owner's practices, with or without AI, and carry no number and no order. An agent uses its own judgment in them and helps the owner keep theirs. The first two also say what both sides do ([ADR 0181](0181-judgment-comes-from-both-sides-in-the-first-two-moves.md)).
- **A tier says how much checking the work needs,** not which moves it goes through.
- **A lens is a tool the session offers,** and none runs by default ([ADR 0065](0065-lenses-are-offers-and-the-sensitive-route-is-recommended.md)).

What stays in the file is what no other guardrail covers ([ADR 0129](0129-the-pact-keeps-only-what-no-other-guardrail-covers.md)).

## Separation

The pact, `pact/`, holds only what every project needs. This repo's own rules live in `AGENTS.md` and `docs/`: its tracker, its gate, its review depth and its close-out. When a rule could sit in either place, it goes in the repo.

## Why

- **Rules were standing in for judgment.** The old file grew a rule for each failure seen, and sessions marched through moves the work didn't need. The owner wants the moves as practices a session follows the owner's lead on, not a process it owes.
- **The harness and the model carry more each release.**
- **What is installed still gets a boundary.** The gate keeps checking which files go in, where they go, and which settings they set ([ADR 0069](0069-the-pact-is-vetted-like-a-skill.md)). The checks on wording, and on each agent's tools, went.

## What is accepted

- **Most guards are judgment.** A rule that was cut comes back only when the owner sees a session go wrong in their own use and judges that a line would fix it. The rule on secrets and personal details came back because nothing else looks at a session's own words before a post ([ADR 0126](0126-secrets-are-held-by-a-read-not-by-the-poster.md)).
- **A later change can weaken the text,** and no test judges that. Review reads it.
- **A session may not read a file it is sent to.** So what must hold everywhere stays in the rules file ([ADR 0225](0225-rules-load-by-situation-and-a-session-follows-its-lead.md)).

## How this was decided

- **2026-10-11** in mephistopheles4/the-pact#238. The owner stopped patching a 5,247-word rules file and had the whole file written fresh, then cut its guards by name and accepted each as judgment. They also set the separation principle. Built in #261.
- **2026-12-23.** PACT-404: the page still listed the file's sections of that day, a default set of reviews, and guards that have since come back or gone.
- **2026-12-23.** PACT-406: the page said the gate checks what can run and with what power. It checks what is installed, where, and with which settings.
