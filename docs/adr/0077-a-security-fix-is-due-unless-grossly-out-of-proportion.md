# A security fix is due unless its cost is grossly out of proportion

The security lenses hold an ALARP bar: a security fix is due unless its cost is grossly out of proportion to the risk it closes, and the owner sees both. The threat-model guide says what a security finding is, and accepted risks live only in a project's threat model (#278, #289; the owner approved the spec on 2026-10-15).

## What changed

- **The bar.** No cost row, Enough level or limit text lowers it. A cost can route a finding, never remove it.
- **What counts as security.** The sorting session, which holds the threat model, decides by the steps of [the threat-model guide](../../pact/references/threat-model.md). A secret or a personal detail is no security finding by that alone ([ADR 0126](0126-secrets-are-held-by-a-read-not-by-the-poster.md)). A lens outside the security pair marks an unsure one `security?`, and `pact/review.md` says when that row may be `auto`.
- **Accepted risks.** The threat model holds them as classes ([ADR 0132](0132-the-threat-model-holds-accepted-threat-classes.md)). A finding that fits a class needs nothing. One that fits none comes to the owner as a checkpoint, and so does a change that removes or weakens a control, or changes the scope or a class.
- **The detail level.** A class names the class of path and why it is accepted, never the steps, because a threat model is committed text that may be public.

## Why

- **Limits must not quietly trade security away.** A lens that never sees a limit pushes without bound; a limit with no floor lets a cost row hide a real defect.
- **A threat model a change can edit must not accept its own risk.** The security pair reads the guide and the project's threat model as they stood at the base, and a change to a class comes to the owner.

## What was weighed

- **A store for accepted risks outside the threat model.** Not taken: the pact forces no file on a project.

Builds on [ADR 0068](0068-qualities-a-list-each-lens-checks-against.md).

## How this was decided

- **2026-12-24.** PACT-434: a `security?` row may be `auto` after a second look, on the owner's word that doubt alone never comes to them.
- **2026-12-24.** PACT-409: the page says what counts as a security finding and an accepted risk today. ADR 0132 replaced the dated entries, and the line a lens wrote for each finding that matched one. A change that weakens a control counts like one that removes it, and the security pair reads the project's own threat model at the base too, as the guide says.
