# A reviewer asks who wanted a new rule

PACT-496. The owner kept finding rules, guards and limits in the pact that no person had asked for. `behaviour-lens` now asks, of each one a change adds, who asked for it, which failure led to it, or which reason the project had already recorded. One with no answer is a finding, and the usual fix is to take it out.

- **Why this lens.** It runs at Test on every build, at every tier, and already judges the change against what the owner asked for. `unstated-lens` is offered on the spec, and `conventions-lens` starts at Standard.
- **Nothing was replaced.** No lens asked this. "A guard names its attacker" stays, and a guard that passes it is no finding.
- **The wording was tried by reading past changes.** The first draft accepted "the failure it prevents". The stop switch ([ADR 0176](../adr/0176-the-stop-switch-is-removed.md)), which the owner later threw out, would have passed that, since any guard can name a failure it might prevent. It now has to be a failure that led to the rule. A second draft let any rule pass by naming an attacker in the threat model, which would have let the switch through again, so only a guard may, by the threat model as it stood before the change.

**Rolling back:** revert the merge and reinstall from the dry run.

## Record

- PACT-496: the plan, the reading try and the Test record.
