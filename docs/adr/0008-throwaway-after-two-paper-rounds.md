# After two paper review rounds that don't converge, build a throwaway and use it

When a plan has gone through two paper review rounds and still has not converged, one of the options is to stop reviewing on paper, build a throwaway version, and use it. What the throwaway shows then feeds the plan.

## Why

- **Some faults only show in use.** A paper review reads the plan's text against the rules. It finds a fault only once someone imagines the case that triggers it, so each round tends to find one more. A throwaway in use meets real cases directly, instead of waiting for a reviewer to imagine each one.
- **The 2026-09-27 gate plan went five paper rounds for that reason.** Each round of `plan-reviewer`, the plan reviewer of that day, found one more rule that, read literally, fired on routine work: the relay on every read-only return, then the gate on `builder`'s own design calls, on auth changes, on reviewer dispatches, and finally on the re-task that carries the owner's answer. With no throwaway on offer, the choices after round two were to keep going, ask `fable`, or stop, and after round 4 the owner chose to keep going. See [the human-in-the-loop gate log](../log/older.md#the-human-in-the-loop-gate-five-review-rounds-and-a-probe-that-failed-on-its-first-run).
- **Two rounds is where the pact already draws the line.** "Work that won't converge after two rounds" is a checkpoint in the rules file's Guards, and a throwaway prototype is one of the options it names.
- **From the owner's private research,** where it is settled. It predates this repo.

## How this was decided

- **2026-09-27** — The coherence check between the pact and the owner's private research found this rule settled there and not reflected in `claude/CLAUDE.md`. The owner decided that this ADR records it now, and the `claude/CLAUDE.md` change is queued as follow-up F1, with its own plan. Recorded in the ADR/log plan in `c115eee`.
- **2026-09-27** — The check and the owner's call are told in [the ADR and log entry](../log/older.md#decisions-to-adrs-work-to-logs-and-a-check-against-the-owners-private-research).
- **2026-09-27** — Landed in `claude/CLAUDE.md` by the playbook-framing plan, as an option under 'When to stop or escalate' (F1 closed).
- **2026-12-24.** PACT-409: the page quotes today's rule. The `plan-reviewer` agent is gone.
