# The rules file stops holding pact-install and easy-ask rules

PACT-373. The owner noted that being strict about dry-run installs bled into every install, that the `Easy asks` bullet in `pact/rules.md` explained pact maintenance instead of speaking to any kind of work, and that `Checkpoints` should not override a skill's request for approval unless the owner told the session to go on without them.

- `pact/rules.md`: deleted the `Easy asks` bullet (nothing put in its place) and rewrote the `Checkpoints` bullet to plain guidance for any kind of work, dropping the duplicate secret sentence covered by `Secrets through signet` and the sentence about the harness's own prompts and blocks. A skill's request for approval now waits unless the owner told the session to go on without them, reversing PACT-275's wording.
- `AGENTS.md`: retitled `Installing` to `Installing the pact` and stated it covers installing the pact only. Asking for a pact install is the go-ahead: run the dry run, and when it is clean, apply with the command it printed, check it exits zero, and report. `--fetch` runs without a second yes when the owner asked for the install, reporting which registry it used. Drift, a checkout behind the last install, and an install a session decides on its own still stop and ask.
- `CONTEXT.md`, `docs/rule-reasons.md`, `docs/threat-model.md`, `docs/agents/install.md`, `docs/install.md`, and `docs/signet.md`: removed `Easy ask` / `Easy asks` entries and updated matching `Checkpoints` and install wording.
- `docs/adr/0221-easy-asks-are-removed-from-the-rules.md` (indexed in `docs/adr/README.md`): records the removal, notes the reversal of PACT-275's wording, and supersedes ADR 0212.
- `builder/default-config/` and `builder/scriptorium.html`: refreshed to match `pact/rules.md`.
- Merged `origin/main` (PR 971, `89bfe382`).

## Record

- Issue: PACT-373 (decisions 864, 882, 883, and 897; the owner approves the wording on the pull request).
