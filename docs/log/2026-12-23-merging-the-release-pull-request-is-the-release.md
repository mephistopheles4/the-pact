# 2026-12-23: Merging the release pull request is the release (PACT-412)

The pact now releases as Grimoire does: the merge of the release pull request the owner approved makes the tag and the GitHub release. [ADR 0223](../adr/0223-releases-by-release-pr-and-a-launcher-published-once.md) gives the reasons.

- **`release-please.yml`** is one job with one step. The `draft` job, the label step, the `release: published` trigger, `queue: max` and the workflow's `skip-github-release` went.
- **`workflow.test.mjs`** holds the new file exactly, but for the action's pin, which may be any full commit, so Dependabot can move it. It refuses one more step, a tag or another action. The tests of the draft and label steps went with them.
- **`releasing.md`, the install guides and the threat model** say how a release goes out now, and what is accepted: anyone who can write to the repository can make a version tag.
- **ADR 0231** is folded into ADR 0223 and deleted.
- **The owner's steps on GitHub,** not in this change: take `skip-github-release` out of `release-please-config.json`, and delete the ruleset "tags: only the owner creates".
- **Not shown yet:** a real release this way. 1.2.0 goes out the old way, so the release after it is the first.

## Record

- `PACT-412`: the spec, the owner's words and the Test record.
