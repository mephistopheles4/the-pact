# Releases by release pull request, and npx at latest

PACT-238. The owner asked to stop the beta tag on every merge and to install the pact at its latest release with one `npx` command.

- **Beta tagging stopped** (pull request 964). The owner had deleted the old beta and release-candidate tags.
- **Release pull requests** (965): `release-please`, the `pr-title` check, and `CHANGELOG.md`.
- **The package and the bootstrap** (971): `@mephistopheles4/the-pact`, the dry run's `Prompt:` line, and one question before apply. The owner loosened the spec there: `y` or `yes`, and no draining of typed-ahead input.
- **Staged publishing** (973), then removed here: the owner chose to publish to npm once, with a launcher that takes the newest release.
- **The launcher and the label** (this change): no `--release` means the newest stable tag, and publishing a GitHub release relabels its release pull request.
- **Documents** (this change): the runbook, the install guide, the threat model, [ADR 0223](../adr/0223-releases-by-release-pr-and-a-launcher-published-once.md).

The owner publishes the launcher to npm by hand, after publishing the GitHub release 1.1.0.

## Record

- PACT-238: the spec (V1, rev 6, a document on the item), its Design rounds, the lead's approval, decisions 863, 930 and 931, and the Test round comments for 964, 965, 971, 973 and the documents' pull request.
