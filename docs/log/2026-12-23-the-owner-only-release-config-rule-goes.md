# 2026-12-23: The owner-only rule on the release config goes (PACT-412)

`pr-title` no longer refuses a pull request that edits or renames `release-please-config.json` because someone other than the owner made it. The owner chose this: they still approve every pull request into `main`, and Grimoire has no such rule.

- **Gone:** the `pr-title/config-owner` refusal and its two test cases. One of them was the only test that a renamed file counts as touched, so the version rule now has its own case for that. Two more cases hold parts of the kept rules no test covered: a look-alike release pull request, and an owner's `!` title run by someone else.
- **Kept:** only the owner may mark a breaking change with `!`, and only a verified release pull request may move the version.
- **Next, in its own pull request:** a session deletes the `skip-github-release` line. It comes second because `pr-title` runs from the base commit's script.

## Record

- `PACT-412`: the owner's decision and the Test record.
