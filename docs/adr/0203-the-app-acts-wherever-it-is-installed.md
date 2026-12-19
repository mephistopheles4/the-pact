# The app acts wherever it is installed, and only git falls back to the owner

Amended by [ADR 0216](0216-agent-identity-comes-from-gh-app-auth.md) (`PACT-287`, 2026-12-18): over HTTPS to github.com, git no longer falls back to the owner, and on a repo the app isn't installed on, `gh` and git both fail. An SSH remote or one of the owner's URL rewrites still pushes as the owner.

PACT-125. This gathers the reasons and the rejected options of spec [0012](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0012-app-wherever-installed.md), which the repo no longer holds (PACT-269). How it works today is in [Agent identity](../agent-identity.md#what-it-does).

## Decision

A session acts as the app on every repo the app is installed on, whoever owns it. Where it isn't installed, `git` falls back to the owner's credential. `gh` and the poster never do.

## Why

The owner asked for it. The guard runs before every call and can't ask GitHub, so the credential helper tests the installation, and the guard sends it every `git` write to github.com.

## What was weighed

- **Scoping by the owner's name.** Not taken: the app may be installed on other owners' repos.
- **Failing a push where the app isn't installed.** Not taken: the owner asked for the fallback.
- **Running `gh` as the owner as a fallback.** Not taken: its other arguments can reach any repo, which the security pair rated high.
- **Denying every `gh` write to github.com.** Not taken: it blocks the repos without the app.
- **Rewriting or refusing SSH remotes.** Not taken: `status` reports one.
