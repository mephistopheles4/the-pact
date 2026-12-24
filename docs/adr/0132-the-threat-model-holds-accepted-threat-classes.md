# The threat model holds accepted threat classes

The threat model, `docs/threat-model.md`, keeps its accepted risks as threat classes, one entry each, and not as an entry per attack path. It opens with the boundaries ([ADR 0154](0154-threat-models-are-boundaries-first.md)), and ends with the scope, the classes and the open gaps. A finding that fits a class needs nothing, though a session may still fix one in passing if it's cheap. A finding that fits none comes to the owner as a checkpoint, and so does a change that removes or weakens a control, or changes the scope or a class. The sensitive-list check, the per-entry rules and the periodic revision are gone. This replaces ADR 0130, which kept each risk's own entry under nine classes, and the rule on accepted risks in ADR 0129's table of reasons.

## Why

The owner's words: "i think if something fits the accepted threat classes then we dont need to do anything" and "we dont need to granularly manage each threat path". The page had reached about 2,000 lines and 61 entries, and each new path cost a labelled entry, a provenance line and a notice to an owner who rarely overrode one.

## Considered options

- **One line per live risk, about 52 lines.** The plan's first shape. It keeps the bookkeeping per path, so it was replaced.
- **Classes with no exception.** Rejected: a change that removes a guard inside a class would then reach nobody, so that one clause stays.

## Consequences

- A hole inside a class draws no report, so a cheap fix can go unseen, and the security bar no longer reaches it.
- The session decides what fits a class, and nothing checks that.
- The fold accepts paths no entry named, in every project with a threat model.
- A new or wider class is a checkpoint, so the session logs it as its own pick and the owner weighs in after.
- Entry detail and history stay in git, at the commit before this change. Dated ADRs and logs keep their R-citations as written.

## How this was decided

- **2026-12-23.** PACT-401: the page described the threat model of the day it was written. It now says what the page holds today, and that a new class is a checkpoint, as the threat-model guide's step 5 has it.
- **2026-12-24.** PACT-409: a change that weakens a control comes to the owner too, as the threat-model guide says.
