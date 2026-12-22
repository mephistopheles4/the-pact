# Releases are release pull requests, and npm serves the bootstrap

PACT-238. Supersedes [0208](0208-releases-are-tags-and-the-owner-makes-the-stable-ones.md). How it works today is in [Release the pact](../releasing.md) and [Install from a release](../install.md#install-from-a-release).

## Decision

- **A merge releases nothing.** `release-please` keeps one release pull request; a release is the owner merging it and pushing a `vX.Y.Z` tag. Beta tags and promotion are gone.
- **npm serves a thin bootstrap,** `@mephistopheles4/the-pact`, with no dependencies and no scripts. It clones the tag of its own version and runs that clone's install.
- **The workflow only stages.** It publishes through npm's OIDC trusted publishing with provenance, behind a protected `npm` environment, and nothing is installable until the owner approves it with 2FA.
- **A normal install is one command.** In a terminal, after a clean dry run, the bootstrap asks once and applies the reviewed commit on `y` or `yes`.

## Why

A beta tag for every merge made many tags nobody asked for. The owner's other repositories already release this way (GRIM-295, ATH-28), and `npx <package>@latest` is the command the owner asked for.

## What was weighed

- **`npx github:...#semver:^1`, the earlier route.** Not taken: the owner asked for `@latest` from a package.
- **The whole pact in the npm tarball.** Deferred: the install checks git blobs and history, which needs a clone.
- **A stored npm token, or a release app with a key.** Not taken: the job's own token and OIDC hold no secret.
- **Stopping the question on every warning.** Not taken: the default configuration always warns, so a normal install would never be asked.
- **Draining typed-ahead input before the question, and asking for exactly `yes`.** Not taken: the owner found it too strict.

## What it costs

npm now chooses the code that runs first, `npx` checks no provenance before running it, and the question's terminal requirement does not stop a steered session. The [threat model](../threat-model.md) holds these.
