# 2026-12-23: A release waits as a draft (PACT-393)

Merging the release pull request now prepares the release, and the owner publishes it. [ADR 0231](../adr/0231-a-release-waits-as-a-draft.md) gives the reasons.

- **`release-please.yml`** gains a `draft` job. It waits up to 40 minutes for the gate on the merge commit, then makes one draft release there with that version's notes. `queue: max` keeps a later merge from cancelling a waiting run.
- **`workflow.test.mjs`** holds the new job to the exact allow-list and its step to a hash. `release-job.test.mjs` runs the step against a stand-in `gh`.
- **`releasing.md`** says what the owner checks in a draft, and what to do when none appears.
- **`SECURITY.md`** no longer says there are no releases.
- **Not shown yet:** a real draft. The first release after this merge is the test.

## Record

- `PACT-393`: the spec, its review rounds and the comments.
