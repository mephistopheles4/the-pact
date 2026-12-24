# The coverage hint goes

PACT-392. The owner ended the hint's trial early and asked for it to be removed. [ADR 0235](../adr/0235-the-coverage-hint-is-removed.md) holds the decision and what the log showed.

- **Gone:** `pact/tools/coverage.mjs`, `docs/coverage.md`, `docs/threat-entries.json` and their tests; the hint's rule in `pact/posting.md`; its box and Jev in Scriptorium; its line on the site's tools page; ADR 0178.
- **The threat model** loses its lines on the hint and on TypeSafe. The line on a decision model's steering stays, for the placement call.
- **The renderer** (`gates/render-core.mjs`) takes `coverage` and `jev` in a configuration, turns nothing on and prints a `HINT-GONE` line for each. The install shows one `NOTE:` line and deletes the script it had installed.
- **Left on a machine that used it:** `pact-coverage/` in the Claude home folder, `~/.pact/coverage.json` and the `TYPESAFE_API_KEY` variable.

**Rolling back:** revert the merge commit and install. A configuration that still names the hint turns it on again.

## Record

- PACT-392: the owner's decision, the review round and the Test record.
