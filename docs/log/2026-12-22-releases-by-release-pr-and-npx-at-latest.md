# Releases by release pull request, and npx at latest

PACT-238. The owner asked to stop the beta tag on every merge and to install the pact at its latest release with one `npx` command.

- **Beta tagging stopped** (pull request 964). The owner had deleted the old beta and release-candidate tags.
- **Release pull requests** (965): `release-please`, the `pr-title` check, and `CHANGELOG.md`.
- **The package and the bootstrap** (971): `@mephistopheles4/the-pact`, the dry run's `Prompt:` line, and one question before apply. The owner loosened the spec there: `y` or `yes`, and no draining of typed-ahead input.
- **Staged publishing** (973): `release.yml` stages on a tag; the owner approves with 2FA.
- **Documents** (this change): the runbook, the install guide, the threat model, [ADR 0223](../adr/0223-releases-by-release-pr-and-staged-npm-publish.md).

The first version, 1.1.0, is published by hand, since npm sets a trusted publisher only on a package that exists.

## Record

- PACT-238: the spec (V1, rev 5, a document on the item), its Design rounds, the lead's approval, decision 863, and the Test round comments for 964, 965, 971, 973 and the documents' pull request.
