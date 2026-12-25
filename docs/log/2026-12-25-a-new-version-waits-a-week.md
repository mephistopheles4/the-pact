# A new version waits a week

PACT-479. Where the pact makes a new version wait, it now waits 7 days. It was 14. The owner asked for it after the linter move ([ADR 0243](../adr/0243-the-test-hygiene-lint-runs-on-oxlint.md)) was found held for its last week.

- **Only the number changes.** Exact versions, hashes, commit SHAs, the lock file checks and the read of each pin stay.
- **Where it is set:** both of Dependabot's cooldowns. Everywhere else it is a rule that review holds: `clef`'s downloads, the checks' packages in `gates/package.json`, the site's packages and the actions pinned by hand.
- **What has no such wait, before or after:** Dependabot's security updates and the `gh-app-auth` pin.
- **What it gives up:** seven days in which someone could have spotted a bad release. The threat model says so, and that it matters most for `clef`.
- **The test** now reads the file as YAML and looks at each of Dependabot's entries. It fails on one with 14 days, no cooldown, or a shorter wait for some releases.
- **[ADR 0166](../adr/0166-a-pinned-download-waits-before-it-is-taken.md)** has a file name with no number in it, so the next change of the number renames nothing.

## Record

- PACT-479: the plan, the review and the Test record.
