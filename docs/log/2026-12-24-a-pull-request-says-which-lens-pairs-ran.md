# 2026-12-24: A pull request says which lens pairs ran (PACT-73)

Four pull requests merged in November without the standards pair, and nobody noticed. Now a pull request's body has one line for each of the four lens pairs, saying where the review's record is or why the pair was skipped, and `pr-title` refuses a ready pull request that leaves one out.

- **Where it lives:** the block is in the pull request template, the rule in `AGENTS.md`, and the check in `.github/scripts/check-pr-title.mjs`. The `pr-title` job was already required on `main`, so no ruleset changed. Nothing in `pact/` changed, so no other repository has the duty.
- **What it doesn't do:** it doesn't know which pairs a tier calls for, it can't tell a false "ran", and it doesn't judge a reason. The person merging does.
- **Exempt:** drafts, the release pull request, and Dependabot's, since the two bots write their own bodies.
- **When it starts:** `pr-title` runs the base commit's script, so a pull request opened before this one merged keeps the old check until its branch takes in `main`.
- **To undo it:** revert it, with a filled block in the revert's own body. If the check ever refuses a good body, the owner takes `pr-title` out of the required checks, merges the revert, and puts it back.

## Record

- `PACT-73`: the spec, its review round, the lead's decision and the Test record.
