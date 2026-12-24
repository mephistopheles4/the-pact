# Releases are release pull requests, and npm carries a launcher published once

PACT-238, PACT-393 and PACT-412. How it works today is in [Release the pact](../releasing.md) and [Install from a release](../install.md#install-from-a-release).

## Decision

- **Merging the release pull request is the release.** `release-please` keeps one release pull request open. The owner's approval of it is the sign-off; its merge makes the `vX.Y.Z` tag and the GitHub release, with no other step. Any other merge releases nothing.
- **The workflow uses its own token.** No stored key, app or environment, and no wait for main's checks: the release goes out on the checks its pull request passed.
- **No ruleset limits who makes a tag.** No tag can be moved or deleted.
- **npm carries a thin launcher,** `@mephistopheles4/the-pact`, with no dependencies and no scripts, published by hand and only when it changes. It clones the newest stable tag and runs that clone's install, so a later release keeps what it relies on ([the list](../releasing.md#what-the-launcher-relies-on)).
- **A normal install is one command.** In a terminal, after a clean dry run, the launcher asks once and applies the reviewed commit on `y` or `yes`.
- **`npx @mephistopheles4/the-pact@latest --main` installs main's newest commit.** It reuses the release path: one more flag in the launcher, and the installer prints its `Prompt:` line for a checkout too. It says that main is untested, and doesn't look at main's checks.
- **Only the owner's login publishes to npm.** No trusted publisher and no publish workflow; the package disallows tokens. The first npm publish waits for the release that holds `--main`, so npm needs one publish and not two.

## Why

The owner wanted the pact to release as Grimoire does: "approving the pull request to let it go past the gate of approval and merge is me making the relief signed off" (a voice transcript; "relief" is read as "release"). And, on waiting for main's checks: "Everything on the CI passes on every pull request before it gets merged to main."

A beta tag for every merge made many tags nobody asked for. `npx <package>@latest` is the command the owner asked for. On publishing once, the owner: "the moment I allow npm to take the latest thing on GitHub, then my GitHub becomes the boundary. But my GitHub is also already the boundary because anyone could just install from GitHub, right?"

They also wanted the latest main for themselves and for anyone who wants to test it, as "a single command", without "a lot of baggage and maintenance".

## What was weighed

- **A draft release the owner publishes,** made once main's gate is green. Built in PACT-393 and dropped: the owner counts the approval as the sign-off and wants no second step.
- **A rule that only the owner creates tags.** Dropped: it refuses the workflow's own token, and getting past it takes a stored key. On Grimoire, the owner: "I didn't want tokens in the repository secrets that could leak."
- **A check in the launcher that a version is on main.** Not taken: the owner asked to keep it simple.
- **A staged publish on every release, with OIDC and provenance.** Not taken: it was much machinery and owner work for a launcher that rarely changes, and a clone install already trusts GitHub.
- **`npx github:...#semver:^1`.** Not taken: the owner asked for `@latest` from a package.
- **The whole pact in the npm tarball.** Deferred: the install checks git blobs and history, which needs a clone.
- **A stored token or app key, so the release pull request starts its own checks.** Not taken: the owner approves the held runs on the pull request.
- **Stopping the question on every warning.** Not taken: the default configuration always warns.
- **Draining typed-ahead input, and asking for exactly `yes`.** Not taken: the owner found it too strict.
- **A channel, a setting or an npm tag for main.** Not taken: each is one more thing to keep.
- **Checking main's gate in the launcher.** Not taken: it would call GitHub's API, with its limits and failures, to settle what the person asking for main has already accepted.

## What it costs

- **Anyone who can write to the repository, a session included, can make a version tag,** and `npx` installs the highest one. Its code runs before any question. What limits it is who has write access, and the rule that sessions make no tags.
- **No last look.** Nothing checks main again between the merge and the release.
- **`--main` rests on main's ruleset,** and main's code runs before the question.
- **A full clone for `--main`:** 31 MB and 5 seconds when measured, against 15 MB and 1 for a release. The install needs the history to see that main is ahead of the last install.

The [threat model](../threat-model.md) holds these.

## How this was decided

- **2026-12-22.** PACT-238. Release pull requests and the launcher came in, in place of a beta tag for every green push (ADR 0208).
- **2026-12-23.** PACT-393. The workflow drafted the release for the owner to publish, and `--main` came in.
- **2026-12-23.** PACT-412. The draft and the owner-only tag rule went, on the owner's words above, and ADR 0231 was folded in here.
