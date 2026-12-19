# The identity guard reads the repo itself and fails closed

Superseded by [ADR 0215](0215-agent-identity-comes-from-gh-app-auth.md) (2026-12-18): the guard checks the identity state the install wrote and Antigravity's exact forms; the parser, the plain-text `.git` readers and the Antigravity rewrite are gone.

PACT-119 and PACT-215. This gathers the reasons and the rejected options of specs [0010](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0010-agent-identity-guard.md) and [0032](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0032-antigravity-identity-invocation.md), which the repo no longer holds (PACT-269). How it works today is in [Agent identity](../agent-identity.md). [ADR 0192](0192-a-sessions-identity-comes-from-its-environment.md) and [ADR 0197](0197-the-gh-environment-holds-on-every-cell.md) say where the gh environment answers in its place.

## Decision

Where no gh environment holds, the guard's parser decides whether a `git` or `gh` write would go out as the owner.

- **It reads `.git/config` as plain text,** and treats a write as guarded when it can't tell which repo it goes to.
- **Its command and option tables are frozen constants in `guard.mjs`.**
- **In Antigravity, each identity call is one literal command** a prefix rule can match: `gh-app.mjs git` and `gh-app.mjs gh`, by full path. The guard rewrites a plain `git` write to it and answers `force_ask`, which always asks the person.
- **A provider with no app pinned passes through.**

## What was weighed

- **Running `git` in the caller's folder to read its config.** Not taken: it runs config the repo controls.
- **The tables in `rules.json`.** Not taken: an edit to the table could weaken them.
- **Plain `ask` in Antigravity, in place of `force_ask`.** Not taken: it ran unprompted in headless `agy -p`. **`allow`** would skip the harness's own check, and a plain deny would stop every write.
- **Refusing every write until an app is pinned.** Not taken: one configuration covers every harness, and an install shouldn't wait until each provider has an app.
- **Deny rules in Claude Code's settings instead of a hook.** Not taken: they can't scope by repo, name the way out, or read the pin.
- **An environment prefix or a `$HOME` path in Antigravity.** Not taken: either defeats its prefix matching, so every write asked again.
- **The install writing Antigravity's allow rules.** Not taken: it loosens a default nobody asked to loosen, in files the pact doesn't manage.

## What it costs

- A new `gh` read command is refused until it joins the list in `guard.mjs`.
- Antigravity's rules file holds the literal home path, and so the user's name.
