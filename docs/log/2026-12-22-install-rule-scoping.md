# The pact's install rule stops holding up every other install

PACT-373. The owner noted that being strict about dry-run installs bled into every install, causing sessions to ask for confirmation when the owner had already asked to install something.

- `pact/rules.md`: removed "an install's apply, or" from the Easy asks "Never easy" sentence. The rest of the sentence stays, with no new rule in its place.
- `AGENTS.md`: retitled `Installing` to `Installing the pact` and stated it covers installing the pact only. Asking for a pact install is the go-ahead: run the dry run, and when it is clean, apply with the command it printed, check it exits zero, and report. `--fetch` runs without a second yes when the owner asked for the install, reporting which registry it used. Drift, a checkout behind the last install, and an install a session decides on its own still stop and ask.
- `docs/agents/install.md`, `CONTEXT.md`, `docs/rule-reasons.md`, and `docs/threat-model.md`: updated the matching wording.
- `builder/default-config/` and `builder/scriptorium.html`: refreshed to match `pact/rules.md`.
- `gate/`, `bin/`, and `package.json`: left untouched for PACT-238 (PR 971).

## Record

- Issue: PACT-373 (decision 864; the owner approves the change on the pull request).
