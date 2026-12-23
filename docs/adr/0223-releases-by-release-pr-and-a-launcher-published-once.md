# Releases are release pull requests, and npm carries a launcher published once

PACT-238. Supersedes [0208](0208-releases-are-tags-and-the-owner-makes-the-stable-ones.md). Amended by [0231](0231-a-release-waits-as-a-draft.md): the workflow drafts the release once the gate is green. How it works today is in [Release the pact](../releasing.md) and [Install from a release](../install.md#install-from-a-release).

## Decision

- **A merge releases nothing.** `release-please` keeps one release pull request; a release is the owner merging it and publishing a GitHub release, which creates the `vX.Y.Z` tag. Beta tags and promotion are gone.
- **npm carries a thin launcher,** `@mephistopheles4/the-pact`, with no dependencies and no scripts, published by hand and only when it changes. It clones the newest stable tag and runs that clone's install, so a later release keeps what it relies on ([the list](../releasing.md#what-the-launcher-relies-on)).
- **A normal install is one command.** In a terminal, after a clean dry run, the launcher asks once and applies the reviewed commit on `y` or `yes`.
- **Only the owner's login publishes to npm.** No trusted publisher and no publish workflow; the package disallows tokens.

## Why

A beta tag for every merge made many tags nobody asked for. `npx <package>@latest` is the command the owner asked for. On publishing once, the owner: "the moment I allow npm to take the latest thing on GitHub, then my GitHub becomes the boundary. But my GitHub is also already the boundary because anyone could just install from GitHub, right?"

## What was weighed

- **A staged publish on every release, with OIDC and provenance.** Not taken: it was much machinery and owner work for a launcher that rarely changes, and a clone install already trusts GitHub.
- **`npx github:...#semver:^1`.** Not taken: the owner asked for `@latest` from a package.
- **The whole pact in the npm tarball.** Deferred: the install checks git blobs and history, which needs a clone.
- **A stored token or app key, so the release pull request starts its own checks.** Not taken: the owner closes and reopens it.
- **Stopping the question on every warning.** Not taken: the default configuration always warns.
- **Draining typed-ahead input, and asking for exactly `yes`.** Not taken: the owner found it too strict.

## What it costs

The newest tag's code runs on `npx` before any question, so the owner's GitHub account and the owner-only tags are the whole boundary for a release. Nothing checks that `gate.yml` passed on the commit the owner releases. The [threat model](../threat-model.md) holds these.
