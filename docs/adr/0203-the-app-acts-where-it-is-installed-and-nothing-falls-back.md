# The app acts where it is installed, and nothing falls back to the owner

With `agent-identity` on and its provider's app set up, a session acts as that app. Where the app isn't installed, `gh`, the poster and a git push over HTTPS to github.com all fail, and none of them uses the owner's credential instead. [ADR 0216](0216-agent-identity-comes-from-gh-app-auth.md) has the mechanism. How it works today is in [Agent identity](../agent-identity.md#what-it-does).

An SSH remote, or one of the owner's own URL rewrites, still pushes as the owner. [What it doesn't stop](../agent-identity.md#what-it-doesnt-stop) lists the rest.

## Why

The owner asked for the app to act on every repo it is installed on. The installation decides, since GitHub gives a token only where the app is installed. So the pact keeps no list of repos or accounts.

## What was weighed

- **Falling back to the owner's git credential where the app isn't installed.** Dropped: the pact first did this, at the owner's request. The git config the install writes for agents now clears every other credential helper, so that git over HTTPS never falls back to the owner.
- **Running `gh` as the owner as a fallback.** Not taken: its other arguments can reach any repo, which the security pair rated high.
- **Rewriting or refusing SSH remotes.** Not taken. A session says that its pushes go as the owner when its remote is one ([agent apps](../agents/agent-apps.md)), and the dry run warns of a URL rewrite.

## How this was decided

- **2026-11-28.** PACT-125, by [spec 0012](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0012-app-wherever-installed.md), which the repo no longer holds.
- **2026-12-18.** PACT-287: git stopped falling back to the owner over HTTPS.
- **2026-12-23.** PACT-407 rewrote the page to say what holds. The title said that git falls back to the owner, and the file is renamed to match.
- **2026-12-24.** PACT-409: the page no longer says the app's config limits the accounts. ADR 0216 has one entry for all of github.com.
