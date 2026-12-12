# Releases are tags, and the owner makes the stable ones

PACT-105 and PACT-117. This gathers the reasons and the rejected options of specs [0007](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0007-harness-agnostic-pact.md) and [0009](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0009-beta-tags.md), which the repo no longer holds (PACT-269). How it works today is in [Install from a release](../install.md#install-from-a-release).

## Decision

- **Each green push to `main` tags a beta,** with the job's own token. The owner alone promotes one to stable.
- **The release command takes the newest stable by default,** so a change doesn't reach people at once.
- **The order is the pact's own:** the minor version first, then `-rc` below `-beta` below stable, then the number at the end. Semver puts `rc` above `beta`, so no semver library ranks these tags.

## What was weighed

- **Installing straight from `main`.** Not taken; no reason was recorded.
- **A release app with a key and two deployment environments.** Not taken: the job's own token is enough.
- **Finding the newest passing commit through GitHub's API.** Not taken: the owner picked tags, which can't move under the ruleset. The cost is a CI token that can write.
- **A job that makes stable tags.** Not taken. npm resolves any tag that ends in a version, so every tag but a beta is the owner's.
